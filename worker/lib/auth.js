import { getUserByEmail, setUserStatus, setUserPassword, touchLastSeen, kvGetJSON, kvPutJSON, kvDel } from "./store.js";
import { genCode, hashCode, constEq, checkRate } from "./otp.js";
import { hashPassword, verifyPassword, passwordOk } from "./password.js";
import { mintSession, verifySession, revokeSession, revokeAllForUser, parseCookie, sessionCookie, uiCookie, clearCookie } from "./session.js";
import { sendCode } from "./email.js";
import { logActivity } from "./activity.js";

const OTP_TTL = 600;
function J(env, obj, status = 200, extraCookies = []) {
  const h = new Headers({ "Content-Type": "application/json; charset=utf-8" });
  h.set("Access-Control-Allow-Origin", env.SITE_ORIGIN || "https://news.xdzq.org");
  h.set("Access-Control-Allow-Credentials", "true");
  for (const c of extraCookies) h.append("Set-Cookie", c);
  return new Response(JSON.stringify(obj), { status, headers: h });
}
const norm = (e) => String(e || "").trim().toLowerCase();
const emailOk = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);

export async function identify(req, env) {
  const tok = parseCookie(req.headers.get("Cookie"), "lns");
  return await verifySession(env, tok);
}

/** 发验证码:仅注册(首次设密码)/ 重置密码时使用;仍限已被邀请的邮箱。 */
export async function handleRequestCode(req, env) {
  let d; try { d = await req.json(); } catch { return J(env, { error: "bad json" }, 400); }
  const email = norm(d.email);
  if (!emailOk(email)) return J(env, { error: "邮箱格式不对" }, 400);
  const ip = req.headers.get("CF-Connecting-IP") || "0";
  if (!(await checkRate(env, `rl:code:${email}`, 1, 60)).ok) return J(env, { error: "请稍后再试(1 分钟 1 次)" }, 429);
  if (!(await checkRate(env, `rl:ip:${ip}`, 20, 3600)).ok) return J(env, { error: "请求过于频繁" }, 429);
  const user = await getUserByEmail(env, email);
  if (!user || user.status === "disabled") return J(env, { error: "该邮箱未被邀请" }, 403);
  const code = genCode();
  const salt = env.OTP_SALT || "ln";
  await kvPutJSON(env, `otp:${email}`, { hash: await hashCode(code, email, salt), attempts: 0 }, OTP_TTL);
  const r = await sendCode(env, email, code);
  if (r.dev) return J(env, { ok: true, dev_code: code }); // 仅 LN_DEV
  // 发送失败:客户端只给通用提示(不泄露原因),详细已由 sendCode 记入服务端日志。
  if (!r.ok) return J(env, { error: "验证码发送失败,请稍后重试" }, 502);
  return J(env, { ok: true });
}

function sessionCookies(token, user) {
  return [sessionCookie(token), uiCookie("lnrole", user.role), uiCookie("lnname", user.name || "")];
}

/** 注册 / 重置密码:验证码 + 新密码 → 写 password_hash,吊销旧会话,签发新会话。 */
export async function handleRegister(req, env) {
  let d; try { d = await req.json(); } catch { return J(env, { error: "bad json" }, 400); }
  const email = norm(d.email);
  const code = String(d.code || "").trim();
  const password = String(d.password || "");
  if (!passwordOk(password)) return J(env, { error: "密码需 8~128 位" }, 400);
  const rec = await kvGetJSON(env, `otp:${email}`);
  if (!rec) return J(env, { error: "验证码已过期,请重发" }, 400);
  if (rec.attempts >= 5) { await kvDel(env, `otp:${email}`); return J(env, { error: "尝试过多,请重发" }, 400); }
  const salt = env.OTP_SALT || "ln";
  if (!constEq(rec.hash, await hashCode(code, email, salt))) {
    rec.attempts += 1;
    await kvPutJSON(env, `otp:${email}`, rec, OTP_TTL);
    return J(env, { error: "验证码不正确" }, 400);
  }
  await kvDel(env, `otp:${email}`); // 一次性
  const user = await getUserByEmail(env, email);
  if (!user || user.status === "disabled") return J(env, { error: "该邮箱未被邀请" }, 403);
  await setUserPassword(env, user.id, await hashPassword(password));
  if (user.status === "invited") await setUserStatus(env, user.id, "active");
  await revokeAllForUser(env, user.id); // 设/重置密码后吊销全部旧会话
  const token = await mintSession(env, user);
  await touchLastSeen(env, user.id);
  await logActivity(env, user.id, "register");
  return J(env, { ok: true, user: { name: user.name, role: user.role, theme: user.theme } }, 200, sessionCookies(token, user));
}

/** 登录:邮箱 + 密码。未设密码的受邀账号返回 need_register 引导注册。 */
export async function handleLogin(req, env) {
  let d; try { d = await req.json(); } catch { return J(env, { error: "bad json" }, 400); }
  const email = norm(d.email);
  const password = String(d.password || "");
  if (!emailOk(email) || !password) return J(env, { error: "邮箱或密码不正确" }, 400);
  const ip = req.headers.get("CF-Connecting-IP") || "0";
  if (!(await checkRate(env, `rl:pw:${email}`, 10, 600)).ok) return J(env, { error: "尝试过多,请 10 分钟后再试" }, 429);
  if (!(await checkRate(env, `rl:pwip:${ip}`, 60, 3600)).ok) return J(env, { error: "请求过于频繁" }, 429);
  const user = await getUserByEmail(env, email);
  if (!user || user.status === "disabled") return J(env, { error: "邮箱或密码不正确" }, 403);
  if (!user.password_hash) return J(env, { error: "该账号尚未设置密码,请先注册", need_register: true }, 403);
  if (!(await verifyPassword(password, user.password_hash))) return J(env, { error: "邮箱或密码不正确" }, 403);
  const token = await mintSession(env, user);
  await touchLastSeen(env, user.id);
  await logActivity(env, user.id, "login");
  return J(env, { ok: true, user: { name: user.name, role: user.role, theme: user.theme } }, 200, sessionCookies(token, user));
}

export async function handleLogout(req, env) {
  const tok = parseCookie(req.headers.get("Cookie"), "lns");
  const who = await verifySession(env, tok);
  await revokeSession(env, tok);
  if (who) await logActivity(env, who.user_id, "logout");
  return J(env, { ok: true }, 200, [clearCookie("lns"), clearCookie("lnrole"), clearCookie("lnname")]);
}

export async function handleMe(req, env) {
  const who = await identify(req, env);
  if (!who) return J(env, { error: "unauthorized" }, 401);
  const u = await getUserByEmail(env, who.email);
  return J(env, { email: u.email, name: u.name, role: u.role, theme: u.theme });
}

export async function handleSetTheme(req, env) {
  const who = await identify(req, env);
  if (!who) return J(env, { error: "unauthorized" }, 401);
  let d; try { d = await req.json(); } catch { return J(env, { error: "bad json" }, 400); }
  const theme = String(d.theme || "");
  if (!["auto", "light", "dark"].includes(theme)) return J(env, { error: "theme must be auto|light|dark" }, 400);
  await env.DB.prepare("UPDATE users SET theme=? WHERE id=?").bind(theme, who.user_id).run();
  await logActivity(env, who.user_id, "theme", theme);
  return J(env, { ok: true, theme });
}
