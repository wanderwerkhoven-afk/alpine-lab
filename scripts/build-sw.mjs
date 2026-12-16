import {readdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
async function walk(dir){const out=[];for(const e of await readdir(dir,{withFileTypes:true})){const p=dir+'/'+e.name;if(e.isDirectory())out.push(...await walk(p));else if(e.name!=='sw.js')out.push(p);}return out;}
const paths=(await walk('dist')).sort();const hash=createHash('sha256');for(const file of paths){hash.update(file);hash.update(await readFile(file));}
const version='alpine-lab-'+hash.digest('hex').slice(0,12), assets=paths.map(p=>'./'+p.slice(5));
await writeFile('dist/sw.js',`const CACHE=${JSON.stringify(version)}, ASSETS=${JSON.stringify(assets)};
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(c=>c.addAll(['./',...ASSETS]))));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('alpine-lab-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{const r=event.request;if(r.method!=='GET'||new URL(r.url).origin!==self.location.origin)return;if(r.mode==='navigate'){event.respondWith(fetch(r).catch(()=>caches.open(CACHE).then(c=>c.match('./index.html'))));return;}if(ASSETS.some(p=>new URL(p,self.registration.scope).href===r.url))event.respondWith(caches.open(CACHE).then(c=>c.match(r).then(found=>found||fetch(r))));});
`);
