import {ImuBinner,projectTurnMotion} from '../analytics/imuTurns.ts';
import {readReference,type RestReference} from '../physics/dynamicCalibration.ts';
import type {Sample, Session} from '../sensors/types.ts';
let opening:Promise<IDBDatabase>|null=null;
function db():Promise<IDBDatabase>{
 if(!opening) opening=new Promise((resolve,reject)=>{
  const request=indexedDB.open('alpine-lab',1);
  request.onupgradeneeded=()=>{
   const r=request.result;
   r.createObjectStore('sessions',{keyPath:'id'});
   r.createObjectStore('samples',{keyPath:'rowId',autoIncrement:true}).createIndex('sessionId','sessionId');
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
export async function saveSession(s:Session){await write('sessions',o=>o.put(s));}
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
export async function appendSamples(items:Sample[]){if(items.length) await write('samples',o=>{for(const s of items)o.add(s);});}
async function query<T>(store:string,select:(o:IDBObjectStore)=>IDBRequest<T>):Promise<T>{
 const d=await db();return new Promise((resolve,reject)=>{
 const req=select(d.transaction(store).objectStore(store));req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
}
export async function sessions():Promise<Session[]>{return (await query<Session[]>('sessions',o=>o.getAll())).sort((a,b)=>b.startedAt-a.startedAt);}
export async function samplesFor(id:string):Promise<Sample[]>{return query<Sample[]>('samples',o=>o.index('sessionId').getAll(id));}
export async function removeSession(id:string):Promise<void>{
 const d=await db();return new Promise((resolve,reject)=>{
 const t=d.transaction(['sessions','samples'],'readwrite');
 t.oncomplete=()=>resolve();t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error);
 t.objectStore('sessions').delete(id);const cursor=t.objectStore('samples').index('sessionId').openCursor(IDBKeyRange.only(id));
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
 await saveSession({...s,status:'interrupted',endedAt:last?.timestampMs??s.startedAt});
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
