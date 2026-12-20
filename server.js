import { createServer } from 'node:http';
import { existsSync,readFileSync,readdirSync } from 'node:fs';
import { resolve,join,extname,relative,sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDB,seed } from './backend/db.js';
import { token,bodyOf,ensure,send } from './backend/common.js';
import { makeAuth } from './backend/auth.js';
import { makeMailer } from './backend/mail.js';
import { makeAssignments } from './backend/assignments.js';
import { makeEvents } from './backend/events.js';
import { makeJudge } from './backend/judge.js';

import { product } from './product.js';
const scheduleModule=product.schedule ? await import('./backend/schedule.js') : null;
const scoreModule=product.scores ? null : null;
const root=fileURLToPath(new URL('.',import.meta.url));
export function settings(env={}) {
  const demo=(env.DEMO_MODE??'true')==='true';
  const host=env.HOST||'127.0.0.1';
  const admin=(env.ADMIN_EMAIL||'admin@techfiesta.test').toLowerCase().trim();
  if (demo && !['127.0.0.1','localhost','::1'].includes(host))
    throw Error('Demo codes are visible. Run on loopback only.');
  if (!demo && (!env.RESEND_API_KEY || !env.MAIL_FROM || !env.ADMIN_EMAIL || admin.endsWith('.test') ||
    !env.APP_ORIGIN?.startsWith('https://') || new URL(env.APP_ORIGIN).origin!==env.APP_ORIGIN || !(env.APP_SECRET?.length>=32)))
    throw Error('Live mode requires a real ADMIN_EMAIL, HTTPS APP_ORIGIN (no final slash), APP_SECRET (32+ chars), RESEND_API_KEY and MAIL_FROM.');
  const rules=JSON.parse(env.DOMAIN_RULES||'{}');
  if (!rules || Array.isArray(rules) || typeof rules!=='object' || Object.values(rules).some(v=>!Array.isArray(v)||v.some(x=>typeof x!=='string'))) throw Error('Invalid DOMAIN_RULES');
  const dailyLimit=Number(env.MAIL_DAILY_LIMIT||3000);
  if(!Number.isSafeInteger(dailyLimit)||dailyLimit<1) throw Error('Set a positive MAIL_DAILY_LIMIT');
  return {...product,demo,host,port:Number(env.PORT||product.port),dailyLimit,admin,
    googleId:env.GOOGLE_CLIENT_ID,googleSecret:env.GOOGLE_CLIENT_SECRET,
    calendar:env.GOOGLE_CALENDAR_ID||'primary',secret:env.APP_SECRET||token(),rules,
    apiKey:env.RESEND_API_KEY,from:env.MAIL_FROM,origin:env.APP_ORIGIN,
    database:resolve(root,env.DB_PATH||'var/portal.sqlite'),seedPath:resolve(root,env.SEED_PATH||'seed/records.json'),
    files:resolve(root,env.FILE_ROOT||'seed/files'),autoSeed:(env.SEED_ON_START??String(demo))==='true'};
}

function staticFiles() {
  const folder=join(root,'frontend'), files=new Map();
  const types={'.css':'text/css','.js':'text/javascript','.html':'text/html','.woff':'font/woff','.svg':'image/svg+xml','.webp':'image/webp'};
  for (const entry of readdirSync(folder,{recursive:true,withFileTypes:true})) {
    const type=types[extname(entry.name)];
    if (!entry.isFile() || !type) continue;
    const path=join(entry.parentPath,entry.name);
    files.set('/'+relative(folder,path).split(sep).join('/'),{type,bytes:readFileSync(path)});
  }
  files.set('/',files.get('/index.html'));
  return files;
}

export function portal(cfg) {
  const store=openDB(cfg.database);
  if(cfg.autoSeed) seed(store,cfg.seedPath);
  if(store.sql('SELECT 1 FROM judges WHERE email=?').get(cfg.admin)) throw Error('The admin must have a separate email.');
  const mail=makeMailer(store,cfg), auth=makeAuth(store,cfg,mail);
  const events=makeEvents(auth);
  const schedule=scheduleModule?.makeSchedule(store,cfg,mail);
  const scores=scoreModule?.makeScores(store,cfg);
  const admin=makeAssignments(store,cfg,mail,events,schedule,scores), judge=makeJudge(store,cfg);
  const assets=staticFiles();
  const server=createServer(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('Content-Security-Policy',"default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    try {
      const url=new URL(req.url,'http://localhost'), path=url.pathname, method=req.method;
      if(cfg.demo && !cfg.preview) ensure(/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.host||''),403,'Local demo only.');
      const asset=assets.get(path);
      if(asset && method==='GET') {
        res.writeHead(200,{'Content-Type':asset.type,'Content-Length':asset.bytes.length,
          'Cache-Control':path.startsWith('/assets/')?'public, max-age=86400':'no-cache'});
        return res.end(asset.bytes);
      }
      const route=method+' '+path;
      if(route==='GET /api/health') return send(res,{ok:!!store.sql('SELECT 1').get()});
      if(method==='POST' && req.headers.origin) {
        const expected=cfg.demo?'http://'+req.headers.host:cfg.origin;
        ensure(req.headers.origin===expected || (cfg.preview && req.headers['sec-fetch-site']==='same-origin'),403,'Invalid request origin.');
      }
      const b=method==='POST'?await bodyOf(req):null;
      if(route==='POST /api/auth/request') return send(res,await auth.request(b,req.socket.remoteAddress));
      if(route==='POST /api/auth/verify') return send(res,auth.verify(b,req,res));
      if(route==='POST /api/logout') return send(res,auth.logout(req,res));
      const u=auth.session(req);
      if(route==='GET /api/me') return send(res,{user:u?{role:u.role,name:u.name,email:u.email,domain:u.domain,position:u.position}:null,product,
        demo:cfg.demo,exampleAdmin:cfg.demo?cfg.admin:undefined});
      ensure(u,401,'Please sign in again.');
      if(schedule && path.startsWith('/api/schedule/'))
        return await schedule.handle(u,method,path.slice(14),url.searchParams,b,res);
      if(scores && path.startsWith('/api/scores/'))
        return scores.handle(u,method,path.slice(12),url.searchParams,b,res);
      if(product.assignments && path.startsWith('/api/admin/')) {
        ensure(u.role==='admin',403,'Admin access required.');
        if(route==='GET /api/admin/board') return send(res,admin.board());
        if(route==='POST /api/admin/preview') return send(res,admin.preview(u,b));
        if(route==='POST /api/admin/confirm') return send(res,admin.commit(u,b));
        if(route==='GET /api/admin/history') return send(res,admin.history(url.searchParams.get('before')));
        if(route==='POST /api/admin/retry') return send(res,admin.retry(b));
      }
      if(method==='GET' && path.startsWith('/api/judge/')) {
        ensure(u.role==='judge',403,'Judge access required.');
        if(path==='/api/judge/events') return events.subscribe(req,res,u);
        if(path==='/api/judge/teams') return send(res,judge.list(u));
        const match=path.match(/^\/api\/judge\/(teams|files)\/(\d{1,14})$/);
        if(match) return match[1]==='teams'? send(res,judge.detail(u,+match[2])) : judge.download(u,+match[2],res);
      }
      send(res,{error:'Not found.'},404);
    } catch(e) {
      if (res.headersSent) return res.destroy();
      if (!e.status) console.error(e);
      send(res,{error:e.status?e.message:'Unexpected server error. Please retry.'},e.status||500);
    }
  });
  server.keepAliveTimeout=15000;
  server.headersTimeout=20000;
  const timer=setInterval(()=>{auth.clean();events.heartbeat();schedule?.tick();void mail.drain();},20000).unref();
  void mail.drain();
  server.once('close',()=>{clearInterval(timer);store.db.close();});
  return {server,store,mail,schedule,scores};
}

if (process.argv[1]===fileURLToPath(import.meta.url)) {
  if(existsSync(join(root,'.env'))) process.loadEnvFile(join(root,'.env'));
  const cfg=settings(process.env);
  if (process.argv.includes('--migrate') || process.argv.includes('--seed')) {
    const store=openDB(cfg.database);
    if(process.argv.includes('--seed')) console.log(seed(store,cfg.seedPath)?'Seeded.':'Database already populated. Skipped.');
    store.db.close();
    console.log('Migrations complete.');
  } else {
    if(process.argv.includes('--preview') && cfg.demo) cfg.preview=true;
    const {server}=portal(cfg);
    server.on('error',e=>{console.error(e.code==='EADDRINUSE'?'Port in use. Change PORT in .env.':e.message);process.exitCode=1;});
    server.listen({host:cfg.host,port:cfg.port,backlog:4096},()=>{
      console.log('TechFiesta 2027 | '+(cfg.demo?'LOCAL DEMO - simulated email':'LIVE')+' | '+(cfg.origin||'http://'+cfg.host+':'+cfg.port));
    });
  }
}
