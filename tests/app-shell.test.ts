import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {runInNewContext} from 'node:vm';
import {webcrypto} from 'node:crypto';
const scope='https://example.test/alpine-lab/';
const shell=scope+'index.html';
const js=scope+'assets/site.js';
function setup(html:string,{lazy=false,missing=false}={}){
 const dir=mkdtempSync(join(tmpdir(),'alpine-app-test-'));
 try{
  mkdirSync(join(dir,'dist/assets'),{recursive:true});writeFileSync(join(dir,'dist/index.html'),'<script src="./assets/site.js"></script>');writeFileSync(join(dir,'dist/assets/site.js'),'app');
  if(lazy){writeFileSync(join(dir,'dist/assets/leaflet.js'),'lazy chunk');writeFileSync(join(dir,'dist/assets/leaflet.css'),'lazy stylesheet');}
  execFileSync(process.execPath,[resolve('scripts/build-sw.mjs')],{cwd:dir});
  const script=readFileSync(join(dir,'dist/sw.js'),'utf8');
  const handlers=new Map<string,(event:any)=>void>();let skip=0,claim=0,network=0;
  const stores=new Map<string,Map<string,string>>();
  const key=(req:any)=>typeof req==='string'?req:req.url;
  const caches={
   keys:async()=>[...stores.keys()],
   delete:async(name:string)=>stores.delete(name),
   open:async(name:string)=>{
    if(!stores.has(name))stores.set(name,new Map());
    const cache=stores.get(name)!;
    return {addAll:async(requests:Request[])=>{for(const r of requests){assert.equal(r.cache,'reload');if(missing&&r.url.endsWith('leaflet.js'))throw Error('Asset not available');cache.set(r.url,r.url===shell?html:r.url.endsWith('leaflet.js')?'lazy chunk':r.url.endsWith('leaflet.css')?'lazy stylesheet':'app');}},match:async(r:any)=>cache.has(key(r))?new Response(cache.get(key(r))):undefined};
   },
   match:async(r:any)=>{for(const store of stores.values())if(store.has(key(r)))return new Response(store.get(key(r)));return undefined;}
  };
  runInNewContext(script,{URL,Request,caches,crypto:webcrypto,fetch:async()=>{network++;return new Response('other release');},self:{registration:{scope},addEventListener:(name:string,handler:any)=>handlers.set(name,handler),skipWaiting:async()=>{skip++;},clients:{claim:async()=>{claim++;}}}});
  const lifecycle=async(name:string,data?:unknown)=>{let p:Promise<unknown>|undefined;handlers.get(name)!({data,waitUntil:(value:Promise<unknown>)=>p=value});return p;};
  const get=async(url:string,mode:string)=>{let p:Promise<Response>|undefined;handlers.get('fetch')!({request:{url,method:'GET',mode},respondWith:(value:Promise<Response>)=>p=value});return p?(await p).text():null;};
  return {lifecycle,get,stores,counts:()=>({skip,claim,network})};
 }finally{rmSync(dir,{recursive:true,force:true});}
}
test('app shell and assets are served coherently, including retry and offline navigations',async()=>{
 const html='<script src="./assets/site.js"></script>',s=setup(html);
 await s.lifecycle('install');
 assert.equal(await s.get(scope+'?retry=1','navigate'),html);
 assert.equal(await s.get(js,'cors'),'app');
 assert.equal(s.counts().network,0);
 assert.equal(await s.get('https://example.test/other/','navigate'),null);
 assert.equal(s.counts().skip,0);
 await s.lifecycle('message',{type:'ACTIVATE_UPDATE'});assert.equal(s.counts().skip,1);
});
test('mismatched release shell rejects installation instead of creating a blank startup',async()=>{
 const s=setup('<script src="./assets/old.js"></script>');
 await assert.rejects(s.lifecycle('install'),/does not match/);
});
test('activation only deletes obsolete app shell caches, retaining a previous release',async()=>{
 const s=setup('<script src="./assets/site.js"></script>');
 s.stores.set('alpine-lab-oldest',new Map());s.stores.set('alpine-lab-previous',new Map());s.stores.set('unrelated-cache',new Map());
 await s.lifecycle('install');await s.lifecycle('activate');
 assert.equal(s.stores.has('alpine-lab-oldest'),false);assert.equal(s.stores.has('alpine-lab-previous'),true);assert.equal(s.stores.has('unrelated-cache'),true);assert.equal(s.counts().claim,1);
});

test('lazy Leaflet chunks and styles do not prevent service worker installation',async()=>{
 const html='<script src="./assets/site.js"></script>',s=setup(html,{lazy:true});
 await s.lifecycle('install');
 assert.equal(await s.get(scope+'assets/leaflet.js','cors'),'lazy chunk');
 assert.equal(await s.get(scope+'assets/leaflet.css','cors'),'lazy stylesheet');
 assert.equal(s.counts().network,0);
});
test('a missing lazy asset still blocks a partial release',async()=>{
 const s=setup('<script src="./assets/site.js"></script>',{lazy:true,missing:true});
 await assert.rejects(s.lifecycle('install'),/Asset not available/);
});
