import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { token, hash, ensure } from './common.js';

export function makeAuth({sql,tx},cfg,mailer) {
  const cookieName=(cfg.demo?'tf_demo_':'__Host-tf_')+cfg.key;
  const otpHash=(id,code)=>createHmac('sha256',cfg.secret).update(id+'|'+code).digest('hex');
  const sessionKey=req=>hash(req.headers.cookie?.split(/;\s*/).find(s=>s.startsWith(cookieName+'='))?.split('=')[1]||'');
  function cookie(res, value, seconds) {
    res.setHeader('Set-Cookie',cookieName+'='+value+'; HttpOnly; Path=/; SameSite=Lax; Max-Age='+seconds+(cfg.demo?'':'; Secure'));
  }
  function limit(key,max,ms) {
    const now=Date.now();
    const row=sql(`INSERT INTO throttle VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET
      hits=CASE WHEN throttle.expires_at<=? THEN 1 ELSE hits+1 END,
      expires_at=CASE WHEN throttle.expires_at<=? THEN excluded.expires_at ELSE throttle.expires_at END RETURNING hits`).get(key,now+ms,now,now);
    ensure(row.hits<=max,429,'Too many requests. Please wait a few minutes.');
  }
  function session(req) {
    const key=sessionKey(req);
    const u=sql(`SELECT s.role,s.judge_id,s.email,coalesce(j.name,m.name) AS name,j.domain,m.team_id,m.id AS member_id,m.role AS position FROM sessions s
      LEFT JOIN judges j ON j.id=s.judge_id
      LEFT JOIN team_members m ON s.role='team' AND m.email=s.email COLLATE NOCASE WHERE s.token_hash=? AND s.revoked_at IS NULL
      AND s.expires_at>? AND ((s.role='admin' AND s.email=?) OR (j.active=1 AND s.email=j.email) OR (s.role='team' AND m.id IS NOT NULL))`).get(key,Date.now(),cfg.admin);
    if (!u) return null;
    return {...u, name:u.name||'Event admin', key};
  }
  async function request(b,ip) {
    const email=String(b.email||'').toLowerCase().trim(), role=b.role;
    ensure((role==='admin'||role==='judge'||(cfg.schedule && role==='team')) && email.length<255 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email),400,'Enter a valid registered email.');
    limit('send:'+ip, cfg.ipLimit||1500,60000);
    limit('email:'+hash(email),6,600000);
    const judge=role==='judge'?sql('SELECT id FROM judges WHERE email=? AND active=1').get(email):null;
    const id=token(), now=Date.now(), wait=cfg.demo?5:30;
    const answer={id,wait,expires:300};
    if (role==='judge'?!judge:role==='team'?!sql('SELECT id FROM team_members WHERE email=? COLLATE NOCASE').get(email):email!==cfg.admin) {
      ensure(!cfg.demo,403,'No active '+role+' account matches this email.');
      return answer; // Same response shape for unknown addresses in live mode.
    }
    const code=String(randomInt(1000000)).padStart(6,'0');
    tx(()=>{
      const last=sql('SELECT created_at FROM otp_sessions WHERE email=? AND role=? AND used_at IS NULL ORDER BY created_at DESC LIMIT 1').get(email,role);
      if (last) ensure(now-last.created_at>=wait*1000,429,'Please wait before requesting another code.');
      sql('UPDATE otp_sessions SET used_at=? WHERE email=? AND role=? AND used_at IS NULL').run(now,email,role);
      sql('INSERT INTO otp_sessions(id,email,role,judge_id,otp_hash,expires_at,created_at) VALUES(?,?,?,?,?,?,?)')
        .run(id,email,role,judge?.id??null,otpHash(id,code),now+300000,now);
    });
    try {
      await mailer.deliver(email,'TechFiesta 2027 sign-in code','Your '+role+' sign-in code is '+code+'. It expires in 5 minutes. Do not share this code.',id);
    } catch {
      sql('UPDATE otp_sessions SET used_at=? WHERE id=?').run(Date.now(),id);
      console.warn('OTP mail delivery failed');
      ensure(false,503,'Email delivery failed. Please request a new code.');
    }
    return cfg.demo?{...answer,code}:answer;
  }
  function verify(b,req,res) {
    limit('verify:'+req.socket.remoteAddress,cfg.ipLimit||4000,60000);
    ensure(typeof b.id==='string' && /^[a-f0-9]{64}$/.test(b.id) && typeof b.code==='string' && /^\d{6}$/.test(b.code),400,'Enter all six digits.');
    const now=Date.now(), raw=token();
    const success=tx(()=>{
      // A failed attempt must commit as well. Return false instead of throwing inside tx.
      const c=sql(`UPDATE otp_sessions SET attempts=attempts+1 WHERE id=? AND used_at IS NULL AND
        expires_at>? AND attempts<5 RETURNING *`).get(b.id,now);
      if (!c || !timingSafeEqual(Buffer.from(c.otp_hash),Buffer.from(otpHash(c.id,b.code)))) return false;
      if (c.role==='judge' && !sql('SELECT 1 FROM judges WHERE id=? AND active=1 AND email=?').get(c.judge_id,c.email)) return false;
      if (c.role==='admin' && c.email!==cfg.admin) return false;
      if (c.role==='team' && (!cfg.schedule || !sql('SELECT id FROM team_members WHERE email=? COLLATE NOCASE').get(c.email))) return false;
      sql('UPDATE otp_sessions SET used_at=? WHERE id=?').run(now,c.id);
      sql('UPDATE sessions SET revoked_at=? WHERE token_hash=?').run(now,sessionKey(req));
      sql('INSERT INTO sessions VALUES(?,?,?,?,?,NULL)').run(hash(raw),c.role,c.judge_id,c.email,now+28800000);
      return true;
    });
    ensure(success,401,'Invalid, used or expired code. Request a new one after five failed attempts.');
    cookie(res,raw,28800);
    return {ok:true};
  }
  function logout(req,res) {
    sql('UPDATE sessions SET revoked_at=? WHERE token_hash=?').run(Date.now(),sessionKey(req));
    cookie(res,'',0);
    return {ok:true};
  }
  function clean() {
    const now=Date.now();
    sql('DELETE FROM otp_sessions WHERE expires_at<?').run(now);
    sql('DELETE FROM sessions WHERE expires_at<? OR revoked_at IS NOT NULL').run(now);
    sql('DELETE FROM previews WHERE expires_at<?').run(now);
    sql('DELETE FROM throttle WHERE expires_at<?').run(now);
  }
  return {session,request,verify,logout,clean};
}
