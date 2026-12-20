// Generate a portable, read-only walkthrough from the same UI templates and fixture API.
import {readFileSync,writeFileSync} from 'node:fs';
import {product} from '../product.js';
export function buildTour(steps){
  const file=name=>readFileSync(new URL('../frontend/'+name,import.meta.url),'utf8');
  const strip=s=>s.replace(/^import .*$/gm,'').replace(/^export /gm,'');
  const load=n=>strip(file(n+'.js'));
  const wrap=(n,items)=>`const {${items}}=(()=>{${load(n)};return {${items}}})();`;
  const embed=s=>s.replace(/\/assets\/([a-z0-9_-]+\.(woff|svg|webp))/gi,(_,n,ext)=>
    'data:'+({svg:'image/svg+xml',webp:'image/webp',woff:'font/woff'})[ext]+';base64,'+readFileSync(new URL('../frontend/assets/'+n,import.meta.url)).toString('base64'));
  const code=embed([
    load('icons'),load('ui').replace(/async function api\(path,body\)[\s\S]*?async function busy/,'async function api(path){if(!(path in sample.data))throw Error(path);return structuredClone(sample.data[path])}\nasync function busy'),
    load('shared'),wrap('judge','dashboard,preview'),product.assignments?wrap('admin','assignments'):'',
    product.schedule?wrap('schedule','schedulePage'):'',product.scores?wrap('scores','scorePage'):'',
    load('app').split('async function route()')[0]
  ].join('\n'));
  const finish=`me=sample.data.me;chrome();
  if(sample.page==='login')login();else{
    main.className='wrap workspace';
    if(sample.page==='assignments')await assignments(()=>true);
    else if(sample.page==='teams')await dashboard(()=>true);
    else if(/^(score|rubrics)/.test(sample.page))await scorePage(me,sample.page,()=>true,()=>{});
    else await schedulePage(me,sample.page,()=>true,()=>{});
    for(const el of all('.appnav a',document))el.classList.toggle('current',el.getAttribute('href')==='#'+sample.page.split('/')[0]);
  }`;
  const prefix=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${embed(file('style.css'))}</style><body><header inert></header><main inert></main><footer inert></footer><dialog></dialog><div id="toast" hidden></div><script type="module">const sample=`;
  const suffix=';\n'+code+'\n'+finish+'</script></body></html>';
  // Only the synthetic fixtures are included. No environment variables or live sessions.
  const pages=JSON.stringify({prefix,suffix,steps}).replaceAll('<','\\u003c');
  const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${product.title} · Offline tour</title><style>*{box-sizing:border-box}body{margin:0;background:#05070f;color:#efe6d6;font:15px/1.5 system-ui;display:grid;grid-template-rows:auto minmax(0,1fr);height:100dvh}
  nav{display:flex;align-items:center;gap:22px;background:#121a32;border-bottom:1px solid #805e28;padding:16px 4vw}b{color:#e2b85a;white-space:nowrap}h1{font-size:20px;margin:0}p{font-size:14px;color:#c3cbe3;margin:3px 0 0}nav div:last-child{display:flex;gap:9px;margin-left:auto}button{padding:10px 16px;border:0;border-radius:9px;font:700 14px system-ui;color:#efe6d6;background:#1d2a55;cursor:pointer;white-space:nowrap}button:disabled{opacity:.45}#next{color:#070a18;background:#e2b85a}
  iframe{display:block;width:100%;height:100%;border:0;margin:auto}iframe.phone{max-width:390px;border-inline:1px solid #364568}
  @media(max-width:780px){nav{flex-wrap:wrap;gap:8px}nav div:nth-child(2){order:3;width:100%}p{font-size:12px}h1{font-size:17px}#size{display:none}button{padding:8px 12px}}</style></head>
  <body><nav><b></b><div><h1></h1><p></p></div><div><button id="prev">Back</button><button id="size">Phone view</button><button id="next">Next</button></div></nav>
  <iframe title="Read-only preview" sandbox="allow-scripts"></iframe><script>
  const {prefix,suffix,steps}=${pages},el=q=>document.querySelector(q),f=el('iframe');
  let n=0;function draw(){
    el('b').textContent='Read-only · '+(n+1)+' / '+steps.length;
    el('h1').textContent=steps[n].title;el('p').textContent=steps[n].hint;
    el('#prev').disabled=n===0;el('#next').textContent=n===steps.length-1?'Restart':'Next';
    f.srcdoc=prefix+JSON.stringify(steps[n]).replaceAll('<','\\\\u003c')+suffix;
  }
  el('#prev').onclick=()=>{n--;draw()};el('#next').onclick=()=>{n=(n+1)%steps.length;draw()};
  el('#size').onclick=e=>e.target.textContent=f.classList.toggle('phone')?'Full view':'Phone view';draw();
  </script></body></html>`;
  writeFileSync(new URL('../docs/Demo.html',import.meta.url),html);
}
