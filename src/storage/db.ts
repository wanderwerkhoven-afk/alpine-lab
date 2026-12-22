import {dateKey,identifyArea,fetchWeather,type WeatherArea,type CachedWeather} from '../weather/weather.ts';
import {makeSnowModel,mergeSnowSnapshot,readResortReport,snapshotFor,type ResortReport,type SnowSnapshot} from '../weather/snow.ts';
import {hidePause,preservePauseNames,updatePauseNames} from './pauseNames.ts';
import {analyzeSession,type Analysis} from '../analytics/session.ts';
import {cacheable,cacheRecord,matchesCache,summarizeAnalysis,type CacheRecord,type SessionSummary} from './analysisCache.ts';
import {ImuBinner,projectTurnMotion} from '../analytics/imuTurns.ts';
import {readReference,type RestReference} from '../physics/dynamicCalibration.ts';
import type {Sample, Session} from '../sensors/types.ts';
let opening:Promise<IDBDatabase>|null=null;
function db():Promise<IDBDatabase>{
 if(!opening) opening=new Promise((resolve,reject)=>{
  const request=indexedDB.open('alpine-lab',2);
  request.onupgradeneeded=()=>{
   const r=request.result;
   if(!r.objectStoreNames.contains('sessions'))r.createObjectStore('sessions',{keyPath:'id'});
   if(!r.objectStoreNames.contains('samples'))r.createObjectStore('samples',{keyPath:'rowId',autoIncrement:true}).createIndex('sessionId','sessionId');
   if(!r.objectStoreNames.contains('analysisCache'))r.createObjectStore('analysisCache',{keyPath:'id'});
   if(!r.objectStoreNames.contains('sessionSummaries'))r.createObjectStore('sessionSummaries',{keyPath:'id'});
  };
  request.onsuccess=()=>{request.result.onversionchange=()=>{request.result.close();opening=null};resolve(request.result);};
  request.onerror=()=>{opening=null;reject(request.error);};
 });
 return opening;
}
async function write(store:string,run:(s:IDBObjectStore)=>void):Promise<void>{
 const d=await db();
 return new Promise((resolve,reject)=>{
  const t=d.transaction(store,'readwrite');
  t.oncomplete=()=>resolve(); t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error);
  try{run(t.objectStore(store));}catch(e){t.abort();reject(e);}
 });
}
const CACHE_STORES=['analysisCache','sessionSummaries'];
function invalidate(t:IDBTransaction,id:string){for(const store of CACHE_STORES)t.objectStore(store).delete(id);}
async function writeWithCache(stores:string[],run:(t:IDBTransaction)=>void){
 const d=await db();return new Promise<void>((resolve,reject)=>{
  const t=d.transaction([...stores,...CACHE_STORES],'readwrite');
  t.oncomplete=()=>resolve();t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error);
  try{run(t);}catch(e){t.abort();reject(e);}
 });
}
export async function saveSession(s:Session){await writeWithCache(['sessions'],t=>{
 const store=t.objectStore('sessions'),current=store.get(s.id);
 current.onsuccess=()=>{const merged=preservePauseNames(s,current.result);store.put({...merged,snowSnapshots:current.result?.snowSnapshots??merged.snowSnapshots});invalidate(t,s.id);};
});}
export async function getPauseDisplay(id:string){
 const session=await query<Session|undefined>('sessions',o=>o.get(id));
 if(!session)throw Error('Sessie niet gevonden.');
 return {names:session.pauseNames??{},hidden:session.hiddenPauseStarts??[]};
}
export async function renamePause(id:string,start:number,name:string):Promise<Record<string,string>>{
 let updated:Record<string,string>={};
 await write('sessions',store=>{
  const request=store.get(id);
  request.onsuccess=()=>{
   const session:Session|undefined=request.result;
   try{
    if(!session)throw Error('Sessie niet gevonden.');
    updated=updatePauseNames(session,start,name);
    store.put({...session,pauseNames:updated});
   }catch{store.transaction.abort();}
  };
 });
 return updated;
}
export async function removePauseFromOverview(id:string,start:number):Promise<number[]>{
 let hidden:number[]=[];
 await write('sessions',store=>{
  const request=store.get(id);
  request.onsuccess=()=>{
   const session:Session|undefined=request.result;
   try{
    if(!session)throw Error('Sessie niet gevonden.');
    hidden=hidePause(session,start);
    store.put({...session,hiddenPauseStarts:hidden});
   }catch{store.transaction.abort();}
  };
 });
 return hidden;
}
export async function renameSession(id:string,name:string){
 const trimmed=name.trim();
 await write('sessions',store=>{
  const request=store.get(id);
  request.onsuccess=()=>{
   const session:Session|undefined=request.result;
   if(!session){store.transaction.abort();return;}
   if(trimmed)session.name=trimmed;
   else delete session.name;
   store.put(session);
  };
 });
}
export async function appendSamples(items:Sample[]){if(items.length) await writeWithCache(['samples'],t=>{for(const s of items)t.objectStore('samples').add(s);for(const id of new Set(items.map(s=>s.sessionId)))invalidate(t,id);});}
async function query<T>(store:string,select:(o:IDBObjectStore)=>IDBRequest<T>):Promise<T>{
 const d=await db();return new Promise((resolve,reject)=>{
 const req=select(d.transaction(store).objectStore(store));req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
}
export async function sessions():Promise<Session[]>{return (await query<Session[]>('sessions',o=>o.getAll())).sort((a,b)=>b.startedAt-a.startedAt);}
export async function samplesFor(id:string):Promise<Sample[]>{return query<Sample[]>('samples',o=>o.index('sessionId').getAll(id));}
export async function removeSession(id:string):Promise<void>{
 const d=await db();return new Promise((resolve,reject)=>{
 const t=d.transaction(['sessions','samples',...CACHE_STORES],'readwrite');
 t.oncomplete=()=>resolve();t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error);
 t.objectStore('sessions').delete(id);invalidate(t,id);const cursor=t.objectStore('samples').index('sessionId').openCursor(IDBKeyRange.only(id));
 cursor.onsuccess=()=>{const c=cursor.result;if(c){c.delete();c.continue();}};
 });
}

// Cursor reads one committed row rather than loading an entire ski day.
export async function lastSampleFor(id:string):Promise<Sample|null>{
 const d=await db();
 return new Promise((resolve,reject)=>{
  const req=d.transaction('samples','readonly').objectStore('samples').index('sessionId').openCursor(IDBKeyRange.only(id),'prev');
  req.onsuccess=()=>resolve(req.result?.value??null);req.onerror=()=>reject(req.error);
 });
}
export async function closeInterrupted(s:Session){
 const last=await lastSampleFor(s.id);
 const finished:Session={...s,status:'interrupted',endedAt:last?.timestampMs??s.startedAt};
 await saveSession(finished);
 // A cache miss or quota error may never turn a saved session into a failed save.
 const analysis=await getSessionAnalysis(finished).catch(()=>null);if(analysis)void captureSessionSnow(finished,analysis).catch(()=>{});
}

// Read only bounded batches from the existing store, without a schema migration.
export async function sampleBounds(id:string):Promise<{first:number;last:number;count:number}|null>{
 const d=await db();
 return new Promise((resolve,reject)=>{
  const t=d.transaction('samples','readonly'),index=t.objectStore('samples').index('sessionId'),range=IDBKeyRange.only(id);
  const a=index.openKeyCursor(range),b=index.openKeyCursor(range,'prev'),n=index.count(range);
  t.oncomplete=()=>resolve(a.result&&b.result?{first:Number(a.result.primaryKey),last:Number(b.result.primaryKey),count:n.result}:null);
  t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error);
 });
}
export async function sampleBatch(id:string,from:number,last:number,limit:number):Promise<{rows:Sample[];next:number}>{
 if(from>last)return {rows:[],next:last+1};
 const values=await query<(Sample&{rowId:number})[]>('samples',o=>o.getAll(IDBKeyRange.bound(from,last),limit));
 return {rows:values.filter(s=>s.sessionId===id),next:values.length?values.at(-1)!.rowId+1:last+1};
}

// A recovered live view only needs the stored GPS and session boundaries.
export async function savedGpsForLiveReview(id:string,bounds:Awaited<ReturnType<typeof sampleBounds>>){
 const rows:Sample[]=[];
 if(!bounds)return rows;
 let from=bounds.first;
 while(from<=bounds.last){
  const batch=await sampleBatch(id,from,bounds.last,5000);
  if(batch.next<=from)throw Error('Meetdata lezen mislukt.');
  from=batch.next;
  rows.push(...batch.rows.filter(row=>row.kind==='gps'||row.kind==='marker'));
 }
 return rows;
}

// The analysis needs GPS, markers and G-load, not complete orientation or IMU rows.
export async function samplesForAnalysis(id:string){
 const bounds=await sampleBounds(id);const rows:import('../analytics/session.ts').AnalysisSample[]=[];
 if(!bounds)return {rows,count:0};
 let from=bounds.first,count=0;const binner=new ImuBinner();let bias:RestReference['rotationBias']|undefined;
 const appendBin=(imu:ReturnType<ImuBinner['flush']>)=>{if(imu)rows.push({kind:'imu-bin',elapsedMs:imu.t,imu});};
 while(from<=bounds.last){
  const batch=await sampleBatch(id,from,bounds.last,5000);if(batch.next<=from)throw Error('Meetdata lezen mislukt.');from=batch.next;count+=batch.rows.length;
  for(const s of batch.rows){
   if(s.kind==='motion'){appendBin(binner.push(projectTurnMotion(s,bias,true)));rows.push({kind:s.kind,elapsedMs:s.elapsedMs,gLoad:s.gLoad,phase:s.phase});}
   else if(s.kind!=='orientation'){
    if(s.kind==='marker'){const ref=readReference(s.label);if(ref){appendBin(binner.boundary());bias=ref.rotationBias;}
     if(s.label.startsWith('pocket_placement_start:')||['calibration_failed','calibration_interrupted','calibration_unavailable','pause','resume','recording_recovered','page_hidden','page_visible','stop','start'].includes(s.label)){bias=undefined;appendBin(binner.boundary());}else if(s.label.startsWith('motion_gap_ms_'))appendBin(binner.boundary());}
    rows.push(s);
   }
  }
 }
 appendBin(binner.flush());
 if(count!==bounds.count)throw Error('Meetdata gewijzigd tijdens analyse.');
 return {rows,count};
}


// Small records for the library; never load all graphs or raw samples for cards.
export async function cachedSessionSummaries(sessions:readonly Session[]):Promise<Record<string,SessionSummary>>{
 const entries=await query<CacheRecord<SessionSummary>[]>('sessionSummaries',o=>o.getAll());
 const lookup=new Map(entries.map(r=>[r.id,r]));
 const result:Record<string,SessionSummary>={};
 for(const session of sessions){const r=lookup.get(session.id);if(matchesCache(r,session))result[session.id]=r.value;}
 return result;
}
async function storeDerived<T>(store:string,session:Session,count:number,value:T):Promise<void>{
 const d=await db();
 // Commit only if the session still exists, is unchanged, and the sample count
 // still matches the analysis. This transaction serializes with append/delete.
 return new Promise((resolve,reject)=>{
  const tr=d.transaction(['sessions','samples',store],'readwrite');
  tr.oncomplete=()=>resolve();tr.onerror=()=>reject(tr.error);tr.onabort=()=>reject(tr.error);
  const current=tr.objectStore('sessions').get(session.id);
  const n=tr.objectStore('samples').index('sessionId').count(IDBKeyRange.only(session.id));
  let written=false;
  const check=()=>{
   if(written||current.readyState!=='done'||n.readyState!=='done')return;
   written=true;const record=cacheRecord(session,count,value);
   if(current.result&&matchesCache(record,current.result)&&n.result===count)tr.objectStore(store).put(record);
  };
  current.onsuccess=check;n.onsuccess=check;
 });
}
const inFlight=new Map<string,Promise<Analysis>>();
export async function getSessionAnalysis(session:Session):Promise<Analysis>{
 if(!cacheable(session)){
  const {rows,count}=await samplesForAnalysis(session.id);
  return analyzeSession(session,rows,count);
 }
 const key=JSON.stringify([session.id,session.status,session.endedAt]);
 const existing=inFlight.get(key);if(existing)return existing;
 const task=(async()=>{
  const saved=await query<CacheRecord<Analysis>|undefined>('analysisCache',o=>o.get(session.id)).catch(()=>undefined);
  if(matchesCache(saved,session)){const preview=await query<CacheRecord<SessionSummary>|undefined>('sessionSummaries',o=>o.get(session.id)).catch(()=>undefined);if(!matchesCache(preview,session))await storeDerived('sessionSummaries',session,saved.sampleCount,summarizeAnalysis(saved.value)).catch(()=>{});return saved.value;}
  const {rows,count}=await samplesForAnalysis(session.id);
  const analysis=analyzeSession(session,rows,count);
  // Persist the lightweight preview first; full analysis can exceed quota.
  await storeDerived('sessionSummaries',session,count,summarizeAnalysis(analysis)).catch(()=>{});
  await storeDerived('analysisCache',session,count,analysis).catch(()=>{});
  return analysis;
 })();
 inFlight.set(key,task);
 try{return await task;}finally{if(inFlight.get(key)===task)inFlight.delete(key);}
}
export async function getSessionSummary(session:Session):Promise<SessionSummary|null>{
 if(!cacheable(session))return null;
 const cached=await query<CacheRecord<SessionSummary>|undefined>('sessionSummaries',o=>o.get(session.id)).catch(()=>undefined);
 if(matchesCache(cached,session))return cached.value;
 return summarizeAnalysis(await getSessionAnalysis(session));
}

export async function getSessionSnow(id:string,areaId:string):Promise<SnowSnapshot|undefined>{
 return (await query<Session|undefined>('sessions',o=>o.get(id)))?.snowSnapshots?.[areaId];
}
export async function saveSessionSnow(session:Session,snapshot:SnowSnapshot):Promise<SnowSnapshot|undefined>{
 let result:SnowSnapshot|undefined;
 await write('sessions',store=>{
  const req=store.get(session.id);
  req.onsuccess=()=>{const current:Session|undefined=req.result;
   if(!current||!cacheable(current)||current.startedAt!==session.startedAt||current.endedAt!==session.endedAt||snapshot.sessionDate!==dateKey(current.startedAt))return;
   result=mergeSnowSnapshot(current.snowSnapshots?.[snapshot.areaId],snapshot);
   store.put({...current,snowSnapshots:{...current.snowSnapshots,[snapshot.areaId]:result}});
  };
 });
 return result;
}
export async function captureSessionSnow(session:Session,analysis:Analysis,area=identifyArea(analysis.route),cached?:CachedWeather,allowFetch=true):Promise<SnowSnapshot|undefined>{
 if(!cacheable(session)||!area||analysis.elapsedMs<=0)return;
 const existing=await getSessionSnow(session.id,area.id);
 if(existing?.model)return existing;
 const report=readResortReport(area,dateKey(session.startedAt));
 const manual=snapshotFor(area,session.startedAt,undefined,report);
 if(manual)await saveSessionSnow(session,manual);
 const c=cached??(allowFetch?await fetchWeather({area,start:session.startedAt,end:session.startedAt+analysis.elapsedMs}).catch(()=>undefined):undefined);
 const model=c?makeSnowModel(c,session.startedAt):undefined;
 const snapshot=snapshotFor(area,session.startedAt,model,report);
 return snapshot?await saveSessionSnow(session,snapshot):existing;
}
export async function saveSessionResortReport(session:Session,area:WeatherArea,report:ResortReport):Promise<SnowSnapshot|undefined>{
 const snapshot=snapshotFor(area,session.startedAt,undefined,report);
 return snapshot?saveSessionSnow(session,snapshot):undefined;
}
