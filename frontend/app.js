import {$,main,modal,icon,esc,initials,dialog,api,busy,toast,blank} from './ui.js';
import {dashboard,team} from './judge.js';


let stream;
function changes(){
  if(stream || !window.EventSource)return;
  stream=new EventSource('/api/judge/events');
  let connected=false;
  stream.onopen=()=>{if(connected)route();connected=true};
  stream.onmessage=e=>{
    if(e.data==='expired'){stream.close();location.replace('/');return}
    toast('Your assignments changed. Updating teams.');route();
  };
}
let me,role='judge',challenge,email='',interval,version=0;
function chrome() {
  const u=me.user;
  $('header').innerHTML=`<div class="wrap top row between">
    <a href="/" class="brand"><img src="/assets/mark.svg" width="42" height="42" alt=""><span>TechFiesta <em>’27</em></span></a>
    ${u?`<div class="row account"><span class="avatar">${initials(u.name)}</span><div><b>${esc(u.name)}</b><small>${u.role==='judge'?'Judge · '+esc(u.domain):u.role==='team'?'Team · '+esc(u.position):'Administrator'}</small></div>
      <button class="outline" id="logout">${icon('LogOut',16)}<span>Sign out</span></button></div>`
      :`<button class="plain" id="help">${icon('CircleHelp')}Sign-in help</button>`}</div>`;
  if(u){
    const p=me.product,links=[],admin=u.role==='admin',judge=u.role==='judge';
    if(p.assignments&&admin)links.push(['assignments','Assignments','Users']);
    if(p.assignments&&judge)links.push(['teams','My teams','LayoutGrid']);
    if(p.schedule)links.push(['calendar','Calendar','Clock3'],['availability',admin?'Responses':'Availability','ClipboardList']);
    if(p.schedule&&admin)links.push(['plan','Schedule','ListChecks'],['notifications','Mail & activity','Mail']);
    if(p.scores&&(admin||judge))links.push(['scores',admin?'Progress':'Evaluations','Gavel']);
    if(p.scores&&admin)links.push(['rubrics','Rubrics','BookOpen']);
    let active=location.hash.slice(1).split('/')[0]||links[0][0];
    active=({team:'teams',score:'scores',history:'assignments',archive:'scores'})[active]||active;
    $('header').insertAdjacentHTML('beforeend',`<nav class="wrap appnav">${links.map(([path,label,ic])=>`<a href="#${path}" class="row ${active===path?'current':''}">${icon(ic,16)}${label}</a>`).join('')}</nav>`);
    $('.appnav .current')?.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  $('footer').innerHTML=`<div class="wrap row between"><span>© 2027 Pune Institute of Computer Technology</span><span class="row">${icon('ShieldCheck',16)}${me.demo?'Local demo · Simulated email':'Secure access'}</span></div>`;
  if(u) $('#logout').onclick=e=>busy(e.currentTarget,async()=>{await api('logout',{});location.replace('/')});
  else $('#help').onclick=()=>dialog('Sign-in help',`<p>Choose your role and enter the email registered with the event. The newest code works once and expires in five minutes.</p>
    ${me.demo?`<h3>Demo accounts</h3><p>Choose an account to fill the sign-in form. The code will appear on the next screen.</p>
    ${[['ananya@techfiesta.test','Judge · 3 teams'],['vikram@techfiesta.test','Judge · 2 teams'],['nikhil@techfiesta.test','Judge · Empty dashboard'],...(me.product.schedule?[['tf27-001.member1@example.test','Team · CardioFive']]:[]),[me.exampleAdmin,'Admin']].map(([mail,desc])=>`<button class="choice" data-mail="${esc(mail)}"><b>${desc}</b><small>${esc(mail)}</small></button>`).join('')}`
    :'<p>Check spam, then use Resend code. If your account is inactive or you cannot access the registered email, contact your TechFiesta coordinator.</p>'}`);
}
modal.addEventListener('click',e=>{
  const el=e.target.closest('[data-mail]');
  if(!el)return;
  email=el.dataset.mail; role=email===me.exampleAdmin?'admin':email.endsWith('@example.test')?'team':'judge';challenge=null;
  modal.close();login();
});
function login() {
  clearInterval(interval);
  const admin=role==='admin',example=admin?me.exampleAdmin:role==='team'?'tf27-001.member1@example.test':'ananya@techfiesta.test';
  document.title='Sign in · TechFiesta ’27';
  main.className='login';
  main.innerHTML=`<div class="loginGrid">
    <div class="art"><img src="/assets/trophy.webp" alt="" fetchpriority="high"></div>
    <section class="auth panel">
      <div class="eyebrow"><i></i> ${me.product.title}</div>
      <h1>${challenge?(me.demo?'Enter your code':'Check your email'):'Welcome back'}</h1>
      <p>${challenge?(me.demo?'Use the local demo code for ':'Enter the six-digit code sent to ')+`<strong>${esc(email)}</strong>.`:
        (role==='team'?'Share availability and view your meetings.':admin?'Manage '+(me.product.assignments?'the event, assignments and rounds.':me.product.schedule?'availability and Google Meet bookings.':'rubrics and scoring progress.'):me.product.assignments?'Open your teams, meetings and evaluations.':me.product.schedule?'Share availability and join scheduled meetings.':'Review submissions and score your teams.')}</p>
      ${!challenge?`<div class="switch" aria-label="Select role">
        <button data-role="judge" aria-pressed="${role==='judge'}">${icon('Gavel')}Judge</button>
        ${me.product.schedule?`<button data-role="team" aria-pressed="${role==='team'}">${icon('Users',17)}Team</button>`:''}
        <button data-role="admin" aria-pressed="${admin}">${icon('ShieldCheck')}Admin</button></div>`:''}
      <form>
        ${challenge?`${me.demo?`<div class="demo row between"><span>Demo code <b>${challenge.code}</b></span><button type="button" class="text" id="fill">Use code</button></div>`:''}
          <label for="code">Verification code</label><input name="code" id="code" autocomplete="one-time-code" inputmode="numeric" maxlength="6" pattern="[0-9]{6}" placeholder="000000" required>
          <div class="row between resend"><button class="text" id="change" type="button">Change email</button><button type="button" class="text" id="resend">Resend code</button></div>`:
          `<div class="between row"><label for="email">Registered email</label>${me.demo?'<button class="text" id="fill" type="button">Use demo email</button>':''}</div>
            <div class="field">${icon('Mail',20)}<input id="email" name="email" type="email" placeholder="you@example.com" autocomplete="email" required value="${esc(email)}"></div>`}
        <div class="error" role="alert"></div>
        <button type="submit" class="primary full">${challenge?'Verify and sign in':'Send verification code'}</button>
      </form>
      <div class="security row">${icon('LockKeyhole',15)}${challenge?'Your code expires in 5 minutes.':'Access is limited to registered '+ (admin?'admins.':role==='judge'?'judges.':'members.')}</div>
    </section>
  </div>`;
  main.querySelectorAll('[data-role]').forEach(el=>el.onclick=()=>{
    if(role!==el.dataset.role){role=el.dataset.role;email='';login()}
  });
  const request=async()=>{
    const selected=role, input=$('#email')?.value.trim()||email;
    const next=await api('auth/request',{email:input,role:selected});
    if(role!==selected||me.user)return;
    email=input;challenge=next;challenge.until=Date.now()+next.wait*1000;login();
  };
  if(me.demo)$('#fill').onclick=()=>{
    const field=$(challenge?'#code':'#email');
    field.value=challenge?challenge.code:example;field.focus();
  };
  if(challenge){
    $('#code').focus();
    $('#change').onclick=()=>{challenge=null;login()};
    const resend=$('#resend');
    const tick=()=>{
      const s=Math.ceil((challenge.until-Date.now())/1000);
      resend.disabled=s>0;resend.textContent='Resend code'+(s>0?' ('+s+'s)':'');
      if(s<=0)clearInterval(interval);
    };
    interval=setInterval(tick,500);tick();
    resend.onclick=()=>busy(resend,request,$('.error'));
  }
  $('form').onsubmit=e=>{
    e.preventDefault();
    busy($('[type=submit]'),async()=>{
      if(!challenge)return request();
      await api('auth/verify',{id:challenge.id,code:$('#code').value});
      challenge=null;clearInterval(interval);location.reload();
    },$('.error'));
  };
}
async function route() {
  const id=++version;
  if(modal.open)modal.close();
  try {
    me=await api('me');
    if(id!==version)return;
    chrome();
    if(!me.user){stream?.close();login();return}
    if(me.user.role==='judge')changes();
    main.className='wrap workspace';
    const path=location.hash.slice(1),active=()=>id===version;
    const p=me.product,admin=me.user.role==='admin',judge=me.user.role==='judge';
    const current=path||((admin||judge)&&p.assignments?(admin?'assignments':'teams'):p.schedule?'calendar':'scores');
    const part=current.split('/')[0];
    if(p.schedule&&['calendar','availability','plan','notifications'].includes(part)){
      const {schedulePage}=await import('./schedule.js');
      if(active())await schedulePage(me,current,active,route);
    }else if(p.scores&&(admin||judge)&&['scores','score','rubrics','archive'].includes(part)){
      const {scorePage}={};
      if(active())await scorePage(me,current,active,route);
    }else if(judge&&/^team\/\d+$/.test(current))await team(+current.slice(5),active,p);
    else if(admin&&p.assignments){
      const {historyPage,assignments}={};
      if(active())await (current==='history'?historyPage:assignments)(active);
    }else if(judge&&p.assignments)await dashboard(active);
    else location.replace('/');
    if(active)window.scrollTo(0,0);
  } catch(e) {
    if(id!==version)return;
    main.innerHTML=blank('Unable to open this page',e.message,'CircleAlert')+'<a class="outline center" href="/">Return to portal</a>';
  }
}
window.addEventListener('hashchange',route);
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
window.addEventListener('unhandledrejection',e=>toast(e.reason?.message||'Please try again.'));
route();
