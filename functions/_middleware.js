/**
 * Cloudflare Pages 中间件:session 登录门(替代旧的 token 分享门)。
 * - 读 cookie `lns`(登录 token)→ 转发给 API Worker 的 `/me` 校验(Worker 持有会话 KV;Pages 无需绑 KV)→ 200 才放行;否则返回登录页,内容不下发。
 * - 登录 = 邮箱 + 密码(/auth/login);首次使用或忘记密码走「注册 / 重置」:邮箱 → 验证码 → 设密码(/auth/request-code + /auth/register)。
 *   验证码只在注册/重置时发;能否收到码仍受邀请制约束(D1 users 表)。
 * - 会话由 API Worker(见 worker/feedback-worker.js 的 /auth/* + /me)签发;/me 每次都重查用户状态,禁用/删除即刻在门口挡下。
 * - 放行时追加非 httpOnly 的 cookie `lnrole=<role>`,供前端 JS 判断是否显示 owner 专属功能(如全局反馈按钮);
 *   `lnname` 由 API 的 /auth/login·register 已经写过,会话失效时前端自会隐藏问候,这里不重复处理。
 */
const LOGIN_HTML = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Loop News · 登录</title>
<script>try{document.documentElement.setAttribute('data-theme',localStorage.getItem('ln-theme')||'auto')}catch(e){}</script>
<link rel="icon" href="data:image/svg+xml,%3Csvg viewBox='0 0 64 64' xmlns='http://www.w3.org/2000/svg'%3E%3Crect width='64' height='64' rx='15' fill='%2317171A'/%3E%3Cpath d='M32 13a19 19 0 0 1 19 19' fill='none' stroke='%23E66258' stroke-width='9' stroke-linecap='round'/%3E%3Cpath d='M51 32a19 19 0 0 1-19 19' fill='none' stroke='%23E5B64B' stroke-width='9' stroke-linecap='round'/%3E%3Cpath d='M32 51a19 19 0 0 1-19-19' fill='none' stroke='%234DB89E' stroke-width='9' stroke-linecap='round'/%3E%3Cpath d='M13 32a19 19 0 0 1 19-19' fill='none' stroke='%236178D2' stroke-width='9' stroke-linecap='round'/%3E%3Ccircle cx='32' cy='32' r='8.5' fill='%2317171A' stroke='%23F8F6F0' stroke-width='2'/%3E%3C/svg%3E">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;0,6..72,600&display=swap">
<style>:root{color-scheme:light;--bg:#FAFAF8;--card:#FFFFFF;--ink:#17171A;--soft:#33333A;--mut:#6B6B70;--ln:#E7E6E1;--on-ink:#FFFFFF;--hov:#1F5C57;--err:#B0413E;--ok:#1F5C57;--fact:#2F6F4E;--infer:#9A6B16;--predict:#5B3FB0}
:root[data-theme="dark"]{color-scheme:dark;--bg:#17171A;--card:#202024;--ink:#ECEBE6;--soft:#C7C6C1;--mut:#9A9AA0;--ln:#33333A;--on-ink:#17171A;--hov:#5FB6AC;--err:#E0736F;--ok:#5FB98C;--fact:#5FB98C;--infer:#D0A24E;--predict:#A98BE6}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){color-scheme:dark;--bg:#17171A;--card:#202024;--ink:#ECEBE6;--soft:#C7C6C1;--mut:#9A9AA0;--ln:#33333A;--on-ink:#17171A;--hov:#5FB6AC;--err:#E0736F;--ok:#5FB98C;--fact:#5FB98C;--infer:#D0A24E;--predict:#A98BE6}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:var(--bg);color:var(--ink);font:16px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif}
.wrap{min-height:100vh;max-width:1140px;margin:0 auto;display:grid;grid-template-columns:1.2fr 400px;padding:0 24px}
.intro{display:flex;flex-direction:column;justify-content:center;padding:64px 64px 64px 16px;border-right:1px solid var(--ln)}
.eyebrow{font-size:11px;font-weight:700;letter-spacing:.24em;text-transform:uppercase;color:var(--mut);margin:0 0 20px}
.logo-lockup{display:flex;align-items:center;gap:16px}.logo-mark{width:48px;height:48px;flex:none}
.headline{font-family:"Newsreader","Songti SC","Noto Serif SC",Georgia,"Times New Roman",serif;font-size:clamp(40px,5vw,64px);font-weight:600;line-height:1.1;letter-spacing:-.015em;margin:0}
.stand{font-family:"Newsreader","Songti SC","Noto Serif SC",Georgia,serif;font-size:19px;line-height:1.68;color:var(--soft);border-top:1px solid var(--ink);margin:28px 0 0;padding-top:20px;max-width:42ch}
.grades{display:flex;flex-wrap:wrap;gap:8px 24px;margin-top:26px;font-size:12.5px;letter-spacing:.1em;color:var(--mut)}
.grades i{font-style:normal}
.grades i::before{content:"";display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:8px}
.grades .gf::before{background:var(--fact)}.grades .gi::before{background:var(--infer)}.grades .gp::before{background:var(--predict)}
.foot{margin-top:44px;font-size:12px;letter-spacing:.04em;color:var(--mut)}
.panel{display:flex;align-items:center;justify-content:center;padding:48px 0 48px 56px}
.box{width:100%;max-width:330px;text-align:center;padding:30px 26px;border:1px solid var(--ln);border-radius:12px;background:var(--card)}
.box p{color:var(--mut);font-size:13.5px;margin:0 0 18px}
input{width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid var(--ln);border-radius:8px;font-size:14px;margin-bottom:10px;background:var(--card);color:var(--ink)}
button{width:100%;padding:10px;border:none;border-radius:8px;background:var(--ink);color:var(--on-ink);font-size:14px;font-weight:600;cursor:pointer;transition:background .15s,opacity .15s}
button:hover:not(:disabled){background:var(--hov)}button:disabled{opacity:.55;cursor:wait}
button.link{background:none;color:var(--mut);font-weight:500;font-size:12.5px;padding:6px 0 0;margin-top:2px}
button.link:hover:not(:disabled){background:none;color:var(--hov)}
#regStep2:not([hidden]),#vReg:not([hidden]),#vLogin:not([hidden]){animation:fade .25s ease}@keyframes fade{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
.msg{min-height:18px;color:var(--err);font-size:12.5px}.msg.ok{color:var(--ok)}
@media(max-width:900px){
  .wrap{display:flex;flex-direction:column;justify-content:center;align-items:center;gap:28px;padding:32px 18px}
  .intro{border:none;padding:0;align-items:center;text-align:center;max-width:430px}
  .logo-lockup{justify-content:center;gap:12px}.logo-mark{width:40px;height:40px}.headline{font-size:36px}
  .stand{font-size:15.5px;line-height:1.62;margin-top:16px;padding-top:14px}
  .grades{justify-content:center;margin-top:18px}
  .foot{display:none}
  .panel{padding:0;width:100%;max-width:430px}
  .box{max-width:none}
}</style></head>
<body><div class="wrap">
<section class="intro">
  <p class="eyebrow">邀请制 · 每日出刊</p>
  <div class="logo-lockup"><svg class="logo-mark" viewBox="0 0 64 64" role="img" aria-label="Loop News"><rect width="64" height="64" rx="15" fill="#17171A"/><path d="M32 13a19 19 0 0 1 19 19" fill="none" stroke="#E66258" stroke-width="9" stroke-linecap="round"/><path d="M51 32a19 19 0 0 1-19 19" fill="none" stroke="#E5B64B" stroke-width="9" stroke-linecap="round"/><path d="M32 51a19 19 0 0 1-19-19" fill="none" stroke="#4DB89E" stroke-width="9" stroke-linecap="round"/><path d="M13 32a19 19 0 0 1 19-19" fill="none" stroke="#6178D2" stroke-width="9" stroke-linecap="round"/><circle cx="32" cy="32" r="8.5" fill="#17171A" stroke="#F8F6F0" stroke-width="2"/></svg><h1 class="headline">Loop News</h1></div>
  <p class="stand">事实新闻汇总:多语种采集、中文呈现、深层关联、每日进化。唯一的彩色,留给认知分级。</p>
  <div class="grades"><i class="gf">事实</i><i class="gi">推断</i><i class="gp">预测</i></div>
  <p class="foot">Loop News · 注册需受邀邮箱</p>
</section>
<main class="panel"><div class="box"><p id="sub">邮箱 + 密码登录</p>
<input id="email" type="email" placeholder="你的邮箱" autofocus autocomplete="username">
<div id="vLogin">
  <input id="pw" type="password" placeholder="密码" autocomplete="current-password">
  <button id="loginBtn">登录</button>
  <button class="link" id="toReg">注册 / 忘记密码</button>
</div>
<div id="vReg" hidden>
  <button id="sendBtn">发送验证码</button>
  <div id="regStep2" hidden>
    <input id="code" inputmode="numeric" placeholder="6 位验证码" autocomplete="one-time-code">
    <input id="newPw" type="password" placeholder="设置密码(8~128 位)" autocomplete="new-password">
    <button id="regBtn">设置密码并登录</button>
  </div>
  <button class="link" id="toLogin">返回登录</button>
</div>
<div class="msg" id="msg"></div></div></main>
</div>
<script>
var API=%API%;function $(id){return document.getElementById(id)}
var email=$('email'),pw=$('pw'),code=$('code'),newPw=$('newPw'),msg=$('msg');
function post(path,body){return fetch(API+path,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(function(r){return r.json().then(function(j){return{s:r.status,j:j}})})}
function busy(btn,txt){btn.disabled=true;btn.dataset.txt=btn.textContent;btn.textContent=txt;msg.className='msg';msg.textContent=''}
function idle(btn){btn.disabled=false;btn.textContent=btn.dataset.txt}
function show(view){$('vLogin').hidden=view!=='login';$('vReg').hidden=view!=='reg';
  $('sub').textContent=view==='login'?'邮箱 + 密码登录':'注册 / 重置密码:先发验证码到邮箱';
  if(view==='login'){$('regStep2').hidden=true}msg.className='msg';msg.textContent=''}
$('toReg').onclick=function(){show('reg')};$('toLogin').onclick=function(){show('login')};
$('loginBtn').onclick=function(){var b=$('loginBtn');busy(b,'登录中…');
  post('/auth/login',{email:email.value.trim(),password:pw.value}).then(function(x){
    if(x.s!==200){idle(b);msg.textContent=x.j.error||'失败';if(x.j.need_register){show('reg');msg.textContent=x.j.error}return}
    msg.className='msg ok';msg.textContent='登录成功,正在进入…';location.reload()
  },function(){idle(b);msg.textContent='网络异常,请重试'})};
$('sendBtn').onclick=function(){var b=$('sendBtn');busy(b,'发送中…');
  post('/auth/request-code',{email:email.value.trim()}).then(function(x){idle(b);
    if(x.s!==200){msg.textContent=x.j.error||'失败';return}
    $('regStep2').hidden=false;code.focus();
    if(x.j.dev_code){msg.className='msg ok';msg.textContent='dev 码:'+x.j.dev_code}
    else{msg.className='msg ok';msg.textContent='验证码已发送,10 分钟内有效'}
  },function(){idle(b);msg.textContent='网络异常,请重试'})};
$('regBtn').onclick=function(){var b=$('regBtn');busy(b,'提交中…');
  post('/auth/register',{email:email.value.trim(),code:code.value.trim(),password:newPw.value}).then(function(x){
    if(x.s!==200){idle(b);msg.textContent=x.j.error||'失败';return}
    msg.className='msg ok';msg.textContent='密码已设置,正在进入…';location.reload()
  },function(){idle(b);msg.textContent='网络异常,请重试'})};
document.addEventListener('keydown',function(e){if(e.key!=='Enter')return;
  if(!$('vLogin').hidden){$('loginBtn').click()}
  else if(!$('regStep2').hidden){$('regBtn').click()}
  else{$('sendBtn').click()}});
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
