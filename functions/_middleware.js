/**
 * Cloudflare Pages 中间件:session 登录门(替代旧的 token 分享门)。
 * - 读 cookie `lns`(登录 token)→ 转发给 API Worker 的 `/me` 校验(Worker 持有会话 KV;Pages 无需绑 KV)→ 200 才放行;否则返回两步登录页(邮箱→验证码),内容不下发。
 * - 会话由 API Worker(见 worker/feedback-worker.js 的 /auth/* + /me)在验证码校验通过后签发;/me 每次都重查用户状态,禁用/删除即刻在门口挡下。
 * - 放行时追加非 httpOnly 的 cookie `lnrole=<role>`,供前端 JS 判断是否显示 owner 专属功能(如全局反馈按钮);
 *   `lnname` 由 API 的 /auth/verify 已经写过,会话失效时前端自会隐藏问候,这里不重复处理。
 */
const LOGIN_HTML = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Loop News · 登录</title>
<script>try{document.documentElement.setAttribute('data-theme',localStorage.getItem('ln-theme')||'auto')}catch(e){}</script>
<style>:root{color-scheme:light;--bg:#FAFAF8;--card:#FFFFFF;--ink:#17171A;--mut:#6B6B70;--ln:#E7E6E1;--on-ink:#FFFFFF;--hov:#1F5C57;--err:#B0413E;--ok:#1F5C57}
:root[data-theme="dark"]{color-scheme:dark;--bg:#17171A;--card:#202024;--ink:#ECEBE6;--mut:#9A9AA0;--ln:#33333A;--on-ink:#17171A;--hov:#5FB6AC;--err:#E0736F;--ok:#5FB98C}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){color-scheme:dark;--bg:#17171A;--card:#202024;--ink:#ECEBE6;--mut:#9A9AA0;--ln:#33333A;--on-ink:#17171A;--hov:#5FB6AC;--err:#E0736F;--ok:#5FB98C}}
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:var(--bg);color:var(--ink);font:16px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif}
.box{width:90%;max-width:340px;text-align:center;padding:32px 26px;border:1px solid var(--ln);border-radius:12px;background:var(--card)}
h1{font-size:20px;margin:0 0 4px}p{color:var(--mut);font-size:13.5px;margin:0 0 18px}
input{width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid var(--ln);border-radius:8px;font-size:14px;margin-bottom:10px;background:var(--card);color:var(--ink)}
button{width:100%;padding:10px;border:none;border-radius:8px;background:var(--ink);color:var(--on-ink);font-size:14px;font-weight:600;cursor:pointer;transition:background .15s,opacity .15s}
button:hover:not(:disabled){background:var(--hov)}button:disabled{opacity:.55;cursor:wait}
#s2:not([hidden]){animation:fade .25s ease}@keyframes fade{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
.msg{min-height:18px;color:var(--err);font-size:12.5px}.msg.ok{color:var(--ok)}</style></head>
<body><div class="box"><h1>Loop News</h1><p>邮箱验证码登录</p>
<div id="s1"><input id="email" type="email" placeholder="你的邮箱" autofocus>
<button id="send">发送验证码</button></div>
<div id="s2" hidden><input id="code" inputmode="numeric" placeholder="6 位验证码">
<button id="login">登录</button></div>
<div class="msg" id="msg"></div></div>
<script>
var API=%API%;var email=document.getElementById('email'),code=document.getElementById('code'),msg=document.getElementById('msg');
var send=document.getElementById('send'),login=document.getElementById('login');
function post(path,body){return fetch(API+path,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(function(r){return r.json().then(function(j){return{s:r.status,j:j}})})}
function busy(btn,txt){btn.disabled=true;btn.dataset.txt=btn.textContent;btn.textContent=txt;msg.className='msg';msg.textContent=''}
function idle(btn){btn.disabled=false;btn.textContent=btn.dataset.txt}
send.onclick=function(){busy(send,'发送中…');post('/auth/request-code',{email:email.value.trim()}).then(function(x){idle(send);if(x.s!==200){msg.textContent=x.j.error||'失败';return}document.getElementById('s1').hidden=true;document.getElementById('s2').hidden=false;code.focus();if(x.j.dev_code){msg.className='msg ok';msg.textContent='dev 码:'+x.j.dev_code}},function(){idle(send);msg.textContent='网络异常,请重试'})};
login.onclick=function(){busy(login,'登录中…');post('/auth/verify',{email:email.value.trim(),code:code.value.trim()}).then(function(x){if(x.s!==200){idle(login);msg.textContent=x.j.error||'失败';return}msg.className='msg ok';msg.textContent='登录成功,正在进入…';location.reload()},function(){idle(login);msg.textContent='网络异常,请重试'})};
</script></body></html>`;

export async function onRequest(context) {
  const { request, env, next } = context;
  // API 基址:优先 env.SITE_API,否则生产反馈 Worker。
  const api = env.SITE_API || "https://feedback.xdzq.org";
  // 会话校验:把 lns cookie 转发给 API Worker 的 /me(Worker 持有会话 KV)。
  // 这样 Pages【无需绑定 KV】,且每次进站都经 /me 重查用户状态(禁用/删除即刻挡下),更安全;
  // /me 不通(worker 故障)→ sess=null → 返回登录页(fail-closed,不会 500)。
  const tok = (request.headers.get("Cookie") || "").match(/(?:^|;\s*)lns=([^;]+)/);
  let sess = null;
  if (tok) {
    try {
      const r = await fetch(api + "/me", { headers: { Cookie: "lns=" + tok[1] } });
      if (r.ok) sess = await r.json();
    } catch {}
  }
  if (!sess) {
    return new Response(LOGIN_HTML.replace("%API%", JSON.stringify(api)), {
      status: 401, headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }
  const resp = await next();
  const out = new Response(resp.body, resp);
  out.headers.append("Set-Cookie", `lnrole=${sess.role}; Domain=.xdzq.org; Path=/; Secure; SameSite=Lax; Max-Age=2592000`);
  return out;
}
