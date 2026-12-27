import chromium from '@sparticuz/chromium'; import puppeteer from 'puppeteer-core'; import http from 'http'; import fs from 'fs'; import path from 'path';
const [,, port, sport] = process.argv;
const T={'.html':'text/html','.js':'text/javascript','.jpg':'image/jpeg','.png':'image/png','.webp':'image/webp','.avif':'image/avif'};
const HERE=path.dirname(new URL(import.meta.url).pathname), WORK=path.resolve(process.env.SCANS||'scans-work'), roots=[WORK,HERE,path.join(HERE,'../..')];
http.createServer((q,r)=>{ if(q.method==='POST'){ const f=WORK+'/out'+decodeURIComponent(q.url); fs.mkdirSync(path.dirname(f),{recursive:true}); const o=[]; q.on('data',d=>o.push(d)); q.on('end',()=>{fs.writeFileSync(f,Buffer.concat(o));r.end('ok');}); return; }
 const u=decodeURIComponent(new URL(q.url,'http://x').pathname); for(const k of roots){const p=k+u; if(fs.existsSync(p)&&fs.statSync(p).isFile()){r.setHeader('content-type',T[path.extname(p)]||'application/octet-stream');r.setHeader('cache-control','no-store');fs.createReadStream(p).pipe(r);return;}} r.statusCode=404;r.end(); }).listen(+sport,'127.0.0.1');
const b=await puppeteer.launch({executablePath:await chromium.executablePath(),headless:'shell',protocolTimeout:600000,defaultViewport:{width:1280,height:800},args:[...chromium.args,'--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const g=await b.newPage(); g.on('pageerror',e=>console.log('ERR',e.message.slice(0,600))); g.on('console',m=>console.log('CON',m.text().slice(0,900)));
await g.goto(`http://127.0.0.1:${sport}/bake.html`);
http.createServer((rq,rs)=>{ let s=''; rq.on('data',d=>s+=d); rq.on('end',async()=>{ const u=new URL(rq.url,'http://x'); try{
  if(u.pathname==='/reload'){await g.goto(`http://127.0.0.1:${sport}/bake.html`);rs.end('ok');return;}
  if(u.pathname==='/eval'){const r=await g.evaluate(async c=>{const f=new Function('return (async()=>{'+c+'})()');return JSON.stringify(await f());},s); rs.end(String(r));return;}
  if(u.pathname==='/shot'){await g.screenshot({path:u.searchParams.get('o'),type:'jpeg',quality:92}); rs.end('ok');return;}
 }catch(e){rs.end('ERR '+e.message);} }); }).listen(+port); console.log('up');
