import type {Coordinate,LiftWay} from './liftMatching.ts';

const CACHE='osm-lift-geometries-v1', TTL=7*24*60*60*1000;
const TYPES='^(gondola|cable_car|chair_lift|mixed_lift|drag_lift|t-bar|j-bar|platter|rope_tow|magic_carpet)$';
const MAX_WAYS=1000;
const memory=new Map<string,{time:number;promise:Promise<LiftWay[]>}>();
// Coarse regional bounds only: no recorded locations, timestamps or identifiers
// are included in the request. Limit queries to a single small region.
export function liftRegion(points:readonly Coordinate[]):string|null{
 let south=90,north=-90,west=180,east=-180;
 for(const p of points){
  if(!Number.isFinite(p.lat)||!Number.isFinite(p.lon)||Math.abs(p.lat)>90||Math.abs(p.lon)>180)continue;
  south=Math.min(south,p.lat);north=Math.max(north,p.lat);west=Math.min(west,p.lon);east=Math.max(east,p.lon);
 }
 if(south>north||west>east)return null;
 const lo=(n:number)=>Math.floor((n-.003)*10)/10,hi=(n:number)=>Math.ceil((n+.003)*10)/10;
 const box=[Math.max(-90,lo(south)),Math.max(-180,lo(west)),Math.min(90,hi(north)),Math.min(180,hi(east))];
 if(box[2]-box[0]>.301||box[3]-box[1]>.301)return null;
 return box.map(n=>n.toFixed(1)).join(',');
}
export function parseLiftWays(payload:unknown):LiftWay[]{
 const body=payload as {elements?:unknown[];remark?:unknown}|null;
 if(!body||body.remark||!Array.isArray(body.elements)||body.elements.length>MAX_WAYS)throw Error('Onvolledige liftgeometrie');
 const ways:LiftWay[]=[];
 for(const row of body.elements){
  const e=row as {type?:string;id?:number;geometry?:{lat:number;lon:number}[];tags?:{aerialway?:string}}|null;
  if(!e||e.type!=='way'||!Number.isFinite(e.id)||!Array.isArray(e.geometry)||e.geometry.length<2||e.geometry.length>5000)continue;
  if(!e.geometry.every(p=>p&&Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&Math.abs(p.lat)<=90&&Math.abs(p.lon)<=180))continue;
  ways.push({id:e.id!,points:e.geometry.map(({lat,lon})=>({lat,lon})),...(typeof e.tags?.aerialway==='string'?{kind:e.tags.aerialway}:{})});
 }
 return ways;
}
export function loadOsmLifts(points:readonly Coordinate[]):Promise<LiftWay[]>{
 const box=liftRegion(points);if(!box)return Promise.resolve([]);
 const recent=memory.get(box);if(recent&&Date.now()-recent.time<60000)return recent.promise;
 const query='[out:json][timeout:10];way["aerialway"~"'+TYPES+'"]('+box+');out geom;';
 const url='https://overpass-api.de/api/interpreter?data='+encodeURIComponent(query);
 const promise=(async()=>{
  let cache:Cache|undefined,stale:LiftWay[]|undefined;
  try{cache=await caches.open(CACHE);const hit=await cache.match(url);
   if(hit){const age=Date.now()-Number(hit.headers.get('x-alpine-cache-time'));const ways=parseLiftWays(await hit.json());
    if(age<TTL)return ways;
    // Keep an older verified map as a fallback for an offline ski area.
    if(age<90*24*60*60*1000)stale=ways;
   }
  }catch{/* cache unavailable; network fallback */}
  // Independent public Overpass instance when the first server is busy.
  // Both receive only the same coarse regional bounding box.
  for(const endpoint of [url,'https://overpass.private.coffee/api/interpreter?data='+encodeURIComponent(query)]){
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
   try{
    const response=await fetch(endpoint,{signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer'});
    if(!response.ok)throw Error('Liftgeometrie niet beschikbaar');
    const body=await response.json(),ways=parseLiftWays(body);
    if(cache)try{await cache.put(url,new Response(JSON.stringify(body),{headers:{'Content-Type':'application/json','x-alpine-cache-time':String(Date.now())}}));}catch{/* optional cache */}
    return ways;
   }catch{/* Try the other instance or the cached map. */}finally{clearTimeout(timer);}
  }
  if(stale)return stale;
  throw Error('Liftgeometrie niet beschikbaar');
 })();
 memory.set(box,{time:Date.now(),promise});
 // Bounded in-memory region cache. Failed requests are retried after cooldown.
 if(memory.size>12)memory.delete(memory.keys().next().value!);
 return promise;
}
