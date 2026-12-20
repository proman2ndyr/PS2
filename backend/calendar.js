import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto';
import {token,ensure} from './common.js';

// One organizer per deployment. Only the server ever sees Google credentials.
export function calendarClient({sql},cfg){
  const callback=cfg.origin+'/api/schedule/callback';
  const ready=!!(cfg.googleId&&cfg.googleSecret&&!cfg.demo);
  const stored=()=>sql('SELECT encrypted FROM organizer WHERE id=1').get()?.encrypted;
  const status=()=>({demo:cfg.demo,configured:ready,connected:ready&&!!stored()});
  const key=createHash('sha256').update('calendar-v1:'+cfg.secret).digest();
  const http=cfg.googleFetch||fetch;
  let access,expires=0;
  function encrypt(plain){
    const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);
    const data=Buffer.concat([c.update(plain,'utf8'),c.final()]);
    return Buffer.concat([iv,c.getAuthTag(),data]).toString('base64');
  }
  function decrypt(blob){
    const b=Buffer.from(blob,'base64');
    const d=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));
    d.setAuthTag(b.subarray(12,28));
    return Buffer.concat([d.update(b.subarray(28)),d.final()]).toString('utf8');
  }
  function start(u) {
    ensure(ready,409,'Configure the Google OAuth client and live HTTPS origin first.');
    const state=token();
    sql('DELETE FROM oauth_states WHERE expires_at<? OR session_key=?').run(Date.now(),u.key);
    sql('INSERT INTO oauth_states VALUES(?,?,?)').run(state,u.key,Date.now()+600000);
    return {url:'https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({
      client_id:cfg.googleId,redirect_uri:callback,response_type:'code',state,
      scope:'https://www.googleapis.com/auth/calendar.events.owned',access_type:'offline',prompt:'consent'
    })};
  }
  async function exchange(params){
    const r=await http('https://oauth2.googleapis.com/token',{method:'POST',signal:AbortSignal.timeout(12000),
      body:new URLSearchParams({...params,client_id:cfg.googleId,client_secret:cfg.googleSecret})});
    ensure(r.ok,502,'Google authorization failed. Reconnect the organizer.');
    const v=await r.json();
    ensure(v.access_token,502,'Google did not grant access.');
    access=v.access_token;expires=Date.now()+(Number(v.expires_in||3600)-90)*1000;
    return v;
  }
  async function finish(u,q) {
    ensure(ready && sql('DELETE FROM oauth_states WHERE state=? AND session_key=? AND expires_at>? RETURNING state')
      .get(q.get('state')||'',u.key,Date.now()),403,'Expired or invalid authorization request.');
    ensure(q.get('code'),400,'Google access was not granted.');
    const v=await exchange({code:q.get('code'),redirect_uri:callback,grant_type:'authorization_code'});
    ensure(v.refresh_token,502,'No offline credential received. Reconnect the organizer.');
    sql('INSERT OR REPLACE INTO organizer VALUES(1,?,?)').run(encrypt(v.refresh_token),Date.now());
  }
  async function api(url,method='GET',body,allow=[]){
    if(!access||Date.now()>=expires){
      ensure(ready && stored(),409,'Connect the organizer calendar.');
      await exchange({grant_type:'refresh_token',refresh_token:decrypt(stored())});
    }
    const r=await http(url,{method,signal:AbortSignal.timeout(15000),
      headers:{Authorization:'Bearer '+access,'Content-Type':'application/json'},
      body:body&&JSON.stringify(body)});
    if(r.status===401)expires=0;
    if(allow.includes(r.status))return {httpCode:r.status};
    ensure(r.ok,502,'Calendar returned HTTP '+r.status+'. Check access and retry.');
    return r.status===204?{}:r.json();
  }
  async function sync(m){
    if(cfg.demo)return {state:'Simulated',link:null};
    const base='https://www.googleapis.com/calendar/v3/calendars/'+encodeURIComponent(m.calendar_id)+'/events';
    const path=base+'/'+encodeURIComponent(m.google_event_id);
    const params='?conferenceDataVersion=1&sendUpdates=all';
    if(m.operation==='cancel'){
      await api(path+'?sendUpdates=all','DELETE',undefined,[404,410]);
      return {state:'Synced',link:null};
    }
    const event={
      summary:'TechFiesta 2027 · '+m.team+' · '+m.round,description:'Team presentation and judge Q&A. Please join five minutes early.',
      start:{dateTime:new Date(m.starts_at).toISOString(),timeZone:'Asia/Kolkata'},
      end:{dateTime:new Date(m.ends_at).toISOString(),timeZone:'Asia/Kolkata'},
      attendees:JSON.parse(m.attendees).map(email=>({email})),guestsCanInviteOthers:false,
      extendedProperties:{private:{tfRevision:String(m.revision),tfEvent:m.google_event_id}}
    };
    const conferenceData={createRequest:{requestId:m.request_id,conferenceSolutionKey:{type:'hangoutsMeet'}}};
    let v;
    if(m.operation==='create'){
      v=await api(base+params,'POST',{...event,id:m.google_event_id,conferenceData},[409]);
      if(v.httpCode===409)v=await api(path);
    }else if(['patch','conference'].includes(m.operation)){
      v=await api(path+params,'PATCH',m.operation==='conference'?{...event,conferenceData}:event);
    }else v=await api(path,'GET',undefined,[404,410]);
    const addresses=xs=>(xs||[]).map(a=>a.email?.toLowerCase()).sort().join(',');
    if(v.httpCode||v.status==='cancelled'||v.id!==m.google_event_id||Date.parse(v.start?.dateTime)!==m.starts_at||
      Date.parse(v.end?.dateTime)!==m.ends_at||addresses(v.attendees)!==addresses(event.attendees))
      return {state:'Discrepancy',error:'Google time, attendees or event differ. Review the organizer calendar.'};
    const conf=v.conferenceData,code=conf?.createRequest?.status?.statusCode;
    if(code==='failure')return {state:'Failed',error:'Google could not create a conference.',retryConference:true};
    const link=conf?.entryPoints?.find(e=>e.entryPointType==='video')?.uri||v.hangoutLink;
    if(code==='pending'||!link)return {state:'Pending',link:null};
    ensure(/^https:\/\/meet\.google\.com\/[a-z0-9-]+(?:[?/].*)?$/i.test(link),502,'Unexpected conference URL.');
    return {state:'Synced',link};
  }
  return {status,start,finish,sync};
}
