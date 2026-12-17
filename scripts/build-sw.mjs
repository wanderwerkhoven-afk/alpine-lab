import {readdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
async function walk(dir){const out=[];for(const e of await readdir(dir,{withFileTypes:true})){const p=dir+'/'+e.name;if(e.isDirectory())out.push(...await walk(p));else if(e.name!=='sw.js')out.push(p);}return out;}
const paths=(await walk('dist')).sort();const hash=createHash('sha256');for(const file of paths){hash.update(file);hash.update(await readFile(file));}
const version='alpine-lab-'+hash.digest('hex').slice(0,12), assets=paths.map(p=>'./'+p.slice(5));
await writeFile('dist/sw.js',`const CACHE=${JSON.stringify(version)}, ASSETS=${JSON.stringify(assets)};
const scope=self.registration.scope, shell=new URL('index.html',scope).href;
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(CACHE);
 // Request the versioned app shell and all its assets together. Don't activate
 // a partial deploy or an HTML response pointing at another release's bundle.
 await cache.addAll(ASSETS.map(p=>new Request(new URL(p,scope),{cache:'reload'})));
 const html=await (await cache.match(shell)).text();
 const bundles=ASSETS.filter(p=>p.startsWith('./assets/')&&/\\.(js|css)$/.test(p));
 if(!bundles.every(p=>html.includes(p)))throw Error('App shell does not match release assets');
})()));
self.addEventListener('message',event=>{if(event.data?.type==='ACTIVATE_UPDATE')event.waitUntil(self.skipWaiting());});
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 // Retain one prior app shell for tabs still running that version. IndexedDB
 // and all other origin data are untouched.
 const old=(await caches.keys()).filter(k=>k.startsWith('alpine-lab-')&&k!==CACHE);
 await Promise.all(old.slice(0,-1).map(k=>caches.delete(k)));
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 const r=event.request,u=new URL(r.url);
 if(r.method!=='GET'||!r.url.startsWith(scope))return;
 if(r.mode==='navigate'){
  // Serve a coherent, precached release. Updates activate on closing all tabs
  // or after explicit confirmation; don't mix fresh HTML with old bundles.
  event.respondWith(caches.open(CACHE).then(async c=>await c.match(shell)||fetch(r)));
  return;
 }
 if(ASSETS.some(p=>new URL(p,scope).href===r.url)||u.pathname.startsWith(new URL('assets/',scope).pathname)){
  event.respondWith(caches.open(CACHE).then(async c=>await c.match(r)||await caches.match(r)||fetch(r)));
 }
});
`);
