// The outbox is written in the same transaction as each assignment change.
// The HTTPS call is made only after commit. An interrupted send can be reclaimed.
export function makeMailer(store, cfg) {
  const {sql,tx} = store;
  async function deliver(to, subject, text, id) {
    const day=new Date().toISOString().slice(0,10);
    if(!cfg.demo || cfg.enforceQuota){
      const n=sql(`INSERT INTO mail_quota VALUES(?,1) ON CONFLICT(day) DO UPDATE SET used=used+1
        WHERE used<? RETURNING used`).get(day,cfg.dailyLimit);
      if(!n) throw Error('Mail service daily limit reached. Retry tomorrow.');
    }
    if (cfg.transport) return cfg.transport({to,subject,text,id});
    if (cfg.demo) return;
    const r = await fetch('https://api.resend.com/emails', {
      method:'POST', signal:AbortSignal.timeout(10000),
      headers:{Authorization:'Bearer '+cfg.apiKey,'Content-Type':'application/json','Idempotency-Key':id},
      body:JSON.stringify({from:cfg.from,to:[to],subject,text})
    });
    if (!r.ok) throw Error('Mail service returned HTTP '+r.status);
    if (!(await r.json()).id) throw Error('Mail service did not confirm acceptance');
  }
  let running=false;
  async function drain() {
    if (running) return;
    running=true;
    try {
      for (let i=0;i<50;i++) {
        const job=tx(()=>sql(`UPDATE email_jobs SET status='sending', attempts=attempts+1,updated_at=?
          WHERE id=(SELECT id FROM email_jobs WHERE status='pending' OR
          (status='sending' AND updated_at<?) ORDER BY id LIMIT 1) RETURNING *`).get(Date.now(),Date.now()-60000));
        if (!job) break;
        let status=cfg.demo?'simulated':'sent', error=null;
        try { await deliver(job.recipient,job.subject,job.body,job.dedupe_key); }
        catch (e) {
          status='failed';
          error=/^Mail service /.test(e.message)?e.message:'Mail connection failed or timed out.';
          console.warn('Delivery failed for job',job.id,error);
        }
        sql('UPDATE email_jobs SET status=?,last_error=?,updated_at=?,sent_at=? WHERE id=?').run(status,error,Date.now(),error?null:Date.now(),job.id);
      }
    } catch(e) { console.error('Outbox error', e.message); }
    finally { running=false; }
  }
  return {deliver,drain};
}
