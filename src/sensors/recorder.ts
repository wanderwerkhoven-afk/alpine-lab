import type {Session,Sample,Motion,Orientation,Position,SensorStatus,Vec} from './types.ts';
import {finite,gLoad,sampleRate,segmentDistance} from '../physics/metrics.ts';
import {appendSamples,saveSession} from '../storage/db.ts';

type PermissionConstructor={requestPermission?:()=>Promise<string>};
export type Snapshot={
 session:Session|null; motion:Motion|null; orientation:Orientation|null; gps:Position|null;
 statuses:{motion:SensorStatus;orientation:SensorStatus;gps:SensorStatus};count:number;gMax:number|null;
 rate:number|null;distanceM:number;distanceSegments:number;descentM:number;descentSegments:number;altitudeBaseline:number|null;gHistory:{t:number;y:number}[];
 elapsedMs:number;gaps:number;pending:number;error:string|null;hidden:boolean;
};
const initial=():Snapshot=>({session:null,motion:null,orientation:null,gps:null,statuses:{motion:'idle',orientation:'idle',gps:'idle'},count:0,gMax:null,rate:null,distanceM:0,distanceSegments:0,descentM:0,descentSegments:0,altitudeBaseline:null,gHistory:[],elapsedMs:0,gaps:0,pending:0,error:null,hidden:document.hidden});
const vec=(v:DeviceMotionEventAcceleration|null):Vec=>({x:finite(v?.x),y:finite(v?.y),z:finite(v?.z)});
const permission=(ctor:PermissionConstructor|undefined):Promise<SensorStatus>=>{
 if(!ctor)return Promise.resolve('unavailable');
 try{return ctor.requestPermission?ctor.requestPermission().then(x=>x==='granted'?'waiting':'denied',()=> 'error'):Promise.resolve('waiting');}
 catch{return Promise.resolve('error');}
};
export class Recorder{
 state=initial();private buffer:Sample[]=[];private queue:Promise<void>=Promise.resolve();private listeners=new Set<()=>void>();private monoStart=0;private lastMotion:number|null=null;private rates:number[]=[];private lastGps:Position|null=null;private watch:number|null=null;private timer:number|null=null;private busy=false;private prevEmit=0;
 subscribe=(f:()=>void)=>{this.listeners.add(f);return()=>{this.listeners.delete(f);};};
 getSnapshot=()=>this.state;
 private emit(force=false){if(!force&&performance.now()-this.prevEmit<160)return;this.prevEmit=performance.now();this.state={...this.state,elapsedMs:this.state.session?(this.state.session.endedAt!==null?Math.max(0,this.state.session.endedAt-this.state.session.startedAt):Math.max(0,performance.now()-this.monoStart)):0,pending:this.buffer.length};for(const f of this.listeners)f();}
 private active(){return this.state.session?.status==='recording'&&!this.busy;}
 private base(){return {sessionId:this.state.session!.id,timestampMs:Date.now(),elapsedMs:performance.now()-this.monoStart};}
 private push(s:Sample){this.buffer.push(s);this.state.count++;if(this.buffer.length>=10000){this.state.error='Opslagbuffer vol. Opname gepauzeerd; probeer lokaal op te slaan.';void this.pause();}this.emit();}
 private marker(label:string){if(this.state.session)this.push({...this.base(),kind:'marker',label});}
 private status(key:keyof Snapshot['statuses'],value:SensorStatus){this.state.statuses={...this.state.statuses,[key]:value};this.emit(true);}
 async start(motionEnabled:boolean,gpsEnabled:boolean){
  if(this.busy||this.state.session?.status==='recording'||this.state.session?.status==='paused')return;
  if(!motionEnabled&&!gpsEnabled)throw Error('Selecteer minimaal één sensor.');
  if(!window.isSecureContext)throw Error('Open via HTTPS of localhost voor sensortoegang.');
  if(this.buffer.length)throw Error('Niet opgeslagen meetdata is nog aanwezig. Sla de vorige sessie eerst op.');
  this.busy=true;
  // Both permission requests originate synchronously from the click.
  const motionPermission=motionEnabled?permission(window.DeviceMotionEvent as unknown as PermissionConstructor|undefined):Promise.resolve<SensorStatus>('idle');
  const orientationPermission=motionEnabled?permission(window.DeviceOrientationEvent as unknown as PermissionConstructor|undefined):Promise.resolve<SensorStatus>('idle');
  this.state=initial();this.monoStart=performance.now();this.lastMotion=null;this.lastGps=null;this.rates=[];
  const session:Session={id:crypto.randomUUID(),startedAt:Date.now(),endedAt:null,status:'recording',motionEnabled,gpsEnabled};
  this.state.session=session;this.state.statuses={motion:motionEnabled?'waiting':'idle',orientation:motionEnabled?'waiting':'idle',gps:gpsEnabled?'waiting':'idle'};this.emit(true);
  try{
   await saveSession(session);
   const [m,o]=await Promise.all([motionPermission,orientationPermission]);this.status('motion',m);this.status('orientation',o);
   this.busy=false;this.attach();this.marker('start');
  }catch(e){this.busy=false;this.state.session=null;this.state.error='Start mislukt: '+String(e);this.emit(true);}
 }
 private attach(){
  if(this.state.statuses.motion==='waiting'||this.state.statuses.motion==='active')window.addEventListener('devicemotion',this.onMotion);
  if(this.state.statuses.orientation==='waiting'||this.state.statuses.orientation==='active')window.addEventListener('deviceorientation',this.onOrientation);
  if(this.state.session?.gpsEnabled&&this.state.statuses.gps!=='denied'){
   if(!navigator.geolocation){this.status('gps','unavailable');}
   else{this.status('gps','waiting');try{this.watch=navigator.geolocation.watchPosition(this.onGps,e=>{if(this.active()){this.status('gps',e.code===1?'denied':'error');this.marker('gps_error_'+e.code);}}, {enableHighAccuracy:true,maximumAge:0,timeout:15000});}catch{this.status('gps','error');}}
  }
  document.addEventListener('visibilitychange',this.onVisibility);this.timer=window.setInterval(()=>{this.emit(true);void this.flush().catch(()=>{});},750);
 }
 private detach(){
  window.removeEventListener('devicemotion',this.onMotion);window.removeEventListener('deviceorientation',this.onOrientation);document.removeEventListener('visibilitychange',this.onVisibility);
  if(this.watch!==null)navigator.geolocation.clearWatch(this.watch);this.watch=null;
  if(this.timer!==null)clearInterval(this.timer);this.timer=null;
 }
 private onMotion=(e:DeviceMotionEvent)=>{
  if(!this.active())return;const now=performance.now(),delta=this.lastMotion===null?null:now-this.lastMotion;this.lastMotion=now;
  if(delta!==null && delta>500){this.state.gaps++;this.rates=[];this.marker('motion_gap_ms_'+Math.round(delta));}
  else if(delta!==null&&delta>0){this.rates.push(delta);if(this.rates.length>80)this.rates.shift();}
  const gravity=vec(e.accelerationIncludingGravity),linear=vec(e.acceleration),rotation={alpha:finite(e.rotationRate?.alpha),beta:finite(e.rotationRate?.beta),gamma:finite(e.rotationRate?.gamma)},g=gLoad(gravity);
  const s:Motion={...this.base(),kind:'motion',gravity,linear,rotation,intervalMs:finite(e.interval),deltaMs:delta,gLoad:g};
  this.state.motion=s;this.state.rate=sampleRate(this.rates);
  if(g!==null){this.state.gMax=this.state.gMax===null?g:Math.max(this.state.gMax,g);if(!this.state.gHistory.length||s.elapsedMs-this.state.gHistory.at(-1)!.t>=80){this.state.gHistory=[...this.state.gHistory.filter(p=>s.elapsedMs-p.t<=30000),{t:s.elapsedMs,y:g}];}}
  if([gravity.x,gravity.y,gravity.z,linear.x,linear.y,linear.z,rotation.alpha,rotation.beta,rotation.gamma].some(n=>n!==null)&&this.state.statuses.motion!=='active')this.status('motion','active');
  this.push(s);
 };
 private onOrientation=(e:DeviceOrientationEvent)=>{
  if(!this.active())return;const s:Orientation={...this.base(),kind:'orientation',alpha:finite(e.alpha),beta:finite(e.beta),gamma:finite(e.gamma),absolute:e.absolute};this.state.orientation=s;
  if([s.alpha,s.beta,s.gamma].some(x=>x!==null)&&this.state.statuses.orientation!=='active')this.status('orientation','active');this.push(s);
 };
 private onGps=(e:GeolocationPosition)=>{
  if(!this.active())return;const c=e.coords,s:Position={...this.base(),kind:'gps',latitude:c.latitude,longitude:c.longitude,accuracyM:c.accuracy,altitudeM:finite(c.altitude),altitudeAccuracyM:finite(c.altitudeAccuracy),speedMps:finite(c.speed),headingDeg:finite(c.heading),fixTimestampMs:e.timestamp};
  const d=segmentDistance(this.lastGps,s);if(d!==null){this.state.distanceM+=d;this.state.distanceSegments++;}
  // Use well-qualified consecutive altitude measurements; report a rough estimate only.
  if(s.altitudeM!==null&&s.altitudeAccuracyM!==null&&s.altitudeAccuracyM<=15&&s.accuracyM<=30){
   if(this.state.altitudeBaseline!==null && d!==null){const drop=this.state.altitudeBaseline-s.altitudeM;if(Math.abs(drop)>=5){this.state.descentM+=Math.max(0,drop);this.state.descentSegments++;this.state.altitudeBaseline=s.altitudeM;}}
   else this.state.altitudeBaseline=s.altitudeM;
  }else this.state.altitudeBaseline=null;
  this.lastGps=s;this.state.gps=s;if(this.state.statuses.gps!=='active')this.status('gps','active');this.push(s);
 };
 private onVisibility=()=>{this.state.hidden=document.hidden;this.marker(document.hidden?'page_hidden':'page_visible');this.lastGps=null;this.state.altitudeBaseline=null;void this.flush().catch(()=>{});this.emit(true);};
 async flush(){
  // Serialize writes. Retain uncommitted samples on failure.
  const task=this.queue.catch(()=>{}).then(async()=>{
   if(!this.buffer.length)return;const batch=this.buffer.splice(0);
   try{await appendSamples(batch);this.state.error=null;}catch(e){this.buffer.unshift(...batch);this.state.error='Lokale opslag mislukt: '+String(e);throw e;}finally{this.emit(true);}
  });this.queue=task;return task;
 }
 private async transition(status:'paused'|'stopped'){
  if(this.busy||!this.state.session)return;this.busy=true;
  try{
   this.detach();this.marker(status==='paused'?'pause':'stop');
   const session={...this.state.session,status,endedAt:status==='stopped'?Date.now():null};this.state.session=session;this.lastMotion=null;this.lastGps=null;this.state.altitudeBaseline=null;this.rates=[];
   await saveSession(session);await this.flush();
  }catch(e){this.state.error='Opslaan mislukt: '+String(e);}finally{this.busy=false;this.emit(true);}
 }
 pause(){if(this.state.session?.status==='recording')return this.transition('paused');}
 stop(){if(this.state.session?.status==='recording'||this.state.session?.status==='paused')return this.transition('stopped');}
 async resume(){
  if(this.busy||this.state.session?.status!=='paused')return;
  this.busy=true;const session={...this.state.session,status:'recording' as const};
  try{await saveSession(session);this.state.session=session;this.busy=false;this.attach();this.marker('resume');this.emit(true);}catch(e){this.busy=false;this.state.error=String(e);this.emit(true);}
 }
}
