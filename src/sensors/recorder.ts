import {activityDuration,activityFix,type ActivityFix} from '../analytics/activity.ts';
import {liveGpsPoint,type LiveGapEvent} from '../visualization/liveGpsRoute.ts';
import {analyzeSession,type RoutePoint} from '../analytics/session.ts';
import {PocketCalibration,type PocketPhase,type CalibrationProgress} from '../physics/pocketCalibration.ts';
import {DynamicCalibration,DYNAMIC_MARKER} from '../physics/dynamicCalibration.ts';
import type {Calibration} from './types.ts';
import {RunDetector} from '../analytics/runs.ts';
import {VelocityEngine,type SpeedReading} from '../physics/velocity.ts';
import type {Session,Sample,Motion,Orientation,Position,SensorStatus,Vec} from './types.ts';
import {finite,gLoad,sampleRate,segmentDistance} from '../physics/metrics.ts';
import {motionComponents,normalizeInterval,lowPass,gpsQuality} from '../physics/pocket.ts';
import {recoveryElapsed} from './recovery.ts';
import {appendSamples,saveSession,lastSampleFor,sampleBounds,savedGpsForLiveReview,getSessionAnalysis,captureSessionSnow} from '../storage/db.ts';

type PermissionConstructor={requestPermission?:()=>Promise<string>};
export type Snapshot={
 session:Session|null; motion:Motion|null; orientation:Orientation|null; gps:Position|null; liveRoute:RoutePoint[]; speedMax:number|null; liveHistory:'ready'|'loading'|'failed';
 statuses:{motion:SensorStatus;orientation:SensorStatus;gps:SensorStatus};count:number;gMax:number|null;
 rate:number|null;distanceM:number;distanceSegments:number;descentM:number;descentSegments:number;altitudeBaseline:number|null;gHistory:{t:number;y:number}[];
 elapsedMs:number;gaps:number;pending:number;error:string|null;hidden:boolean; filteredMax:number|null; trackingMax:number|null; pocketPhase:'idle'|PocketPhase; phaseRemaining:number;calibrationReason:string|null; wake:'off'|'active'|'unavailable'|'released'; gpsSeen:number; gpsRejected:number; gpsLastIssue:string|null; gpsAgeMs:number|null;velocity:SpeedReading|null;runCount:number|null; dynamicCalibrationCount:number; recovered:boolean;preparingAnalysis:boolean;
};
const initial=():Snapshot=>({session:null,motion:null,orientation:null,gps:null,liveRoute:[],speedMax:null,liveHistory:'ready',statuses:{motion:'idle',orientation:'idle',gps:'idle'},count:0,gMax:null,rate:null,distanceM:0,distanceSegments:0,descentM:0,descentSegments:0,altitudeBaseline:null,gHistory:[],elapsedMs:0,gaps:0,pending:0,error:null,hidden:document.hidden,filteredMax:null,trackingMax:null,pocketPhase:'idle',phaseRemaining:0,calibrationReason:null,wake:'off',gpsSeen:0,gpsRejected:0,gpsLastIssue:null,gpsAgeMs:null,velocity:null,runCount:null,dynamicCalibrationCount:0,recovered:false,preparingAnalysis:false});
const vec=(v:DeviceMotionEventAcceleration|null):Vec=>({x:finite(v?.x),y:finite(v?.y),z:finite(v?.z)});
const permission=(ctor:PermissionConstructor|undefined):Promise<SensorStatus>=>{
 if(!ctor)return Promise.resolve('unavailable');
 try{return ctor.requestPermission?ctor.requestPermission().then(x=>x==='granted'?'waiting':'denied',()=> 'error'):Promise.resolve('waiting');}
 catch{return Promise.resolve('error');}
};
export class Recorder{
 private liveActivityFixes:ActivityFix[]=[];
 private liveGapEvents:LiveGapEvent[]=[];
 private liveActivityAt=-Infinity;
 state=initial();private earlierRuns:number|null=null;private earlierSpeed:number|null=null;private dynamicCalibration=new DynamicCalibration();private velocity=new VelocityEngine();private runs=new RunDetector();private buffer:Sample[]=[];private queue:Promise<void>=Promise.resolve();private listeners=new Set<()=>void>();private monoStart=0;private lastMotion:number|null=null;private rates:number[]=[];private lastGps:Position|null=null;private watch:number|null=null;private timer:number|null=null;private busy=false;private prevEmit=0;private calibration: PocketCalibration|null=null;private calibrationAudio:AudioContext|null=null;private filtered:number|null=null;private lastFix:number|null=null;private wakeLock:WakeLockSentinel|null=null;private wakeWanted=false;private wakeRequest=0;private wakePending=false;private wakeAttempt=-Infinity;private autoRecovery=false;
 subscribe=(f:()=>void)=>{this.listeners.add(f);return()=>{this.listeners.delete(f);};};
 getSnapshot=()=>this.state;
 private emit(force=false){if(!force&&performance.now()-this.prevEmit<160)return;this.prevEmit=performance.now();this.state={...this.state,elapsedMs:this.state.session?(this.state.session.endedAt!==null?Math.max(0,this.state.session.endedAt-this.state.session.startedAt):Math.max(0,performance.now()-this.monoStart)):0,pending:this.buffer.length,runCount:this.earlierRuns===null?this.runs.count:this.earlierRuns+(this.runs.count??0),speedMax:this.velocity.peakMps===null?this.earlierSpeed:Math.max(this.earlierSpeed??0,this.velocity.peakMps*3.6),velocity:this.velocity.current(this.state.session?.endedAt??Date.now()),gpsAgeMs:this.state.gps?((this.state.session?.endedAt??Date.now())-this.state.gps.fixTimestampMs):null};for(const f of this.listeners)f();}
 private active(){return this.state.session?.status==='recording'&&!this.busy;}
 private base(){return {sessionId:this.state.session!.id,timestampMs:Date.now(),elapsedMs:performance.now()-this.monoStart};}
 private push(s:Sample){if(s.kind==='marker'&&['start','stop','pause','resume','recording_recovered','page_hidden','page_visible'].includes(s.label))this.liveGapEvents.push({label:s.label,t:s.elapsedMs});this.buffer.push(s);this.state.count++;if(this.buffer.length>=10000){this.state.error='Opslagbuffer vol. Opname gepauzeerd; probeer lokaal op te slaan.';void this.pause();}this.emit();}
 private marker(label:string){if(this.state.session)this.push({...this.base(),kind:'marker',label});}
 private status(key:keyof Snapshot['statuses'],value:SensorStatus){this.state.statuses={...this.state.statuses,[key]:value};this.emit(true);}
 async start(motionEnabled:boolean,gpsEnabled:boolean,pocket=false,recover?:Session){
  if(this.busy||this.state.session?.status==='recording'||this.state.session?.status==='paused')return;
  if(pocket&&!motionEnabled)throw Error('Pocket Mode vereist bewegingssensoren.');
  if(!motionEnabled&&!gpsEnabled)throw Error('Selecteer minimaal één sensor.');
  if(!window.isSecureContext)throw Error('Open via HTTPS of localhost voor sensortoegang.');
  if(this.buffer.length)throw Error('Niet opgeslagen meetdata is nog aanwezig. Sla de vorige sessie eerst op.');
  this.busy=true;
  // Both permission requests originate synchronously from the click.
  const motionPermission=motionEnabled?permission(window.DeviceMotionEvent as unknown as PermissionConstructor|undefined):Promise.resolve<SensorStatus>('idle');
  const orientationPermission=motionEnabled?permission(window.DeviceOrientationEvent as unknown as PermissionConstructor|undefined):Promise.resolve<SensorStatus>('idle');
  this.state=initial();this.liveGapEvents=[];this.liveActivityFixes=[];this.liveActivityAt=-Infinity;this.earlierRuns=null;this.earlierSpeed=null;this.autoRecovery=false;this.dynamicCalibration.reset();this.velocity=new VelocityEngine();this.runs=new RunDetector();this.monoStart=performance.now();this.lastMotion=null;this.lastGps=null;this.rates=[];this.filtered=null;this.lastFix=null;this.calibration=null;this.wakeWanted=pocket;if(pocket)this.prepareCalibrationTone();
  const session:Session=recover?{...recover,status:'recording',endedAt:null,calibration:undefined,pauseReason:undefined,pauseElapsedMs:undefined}:{id:crypto.randomUUID(),startedAt:Date.now(),endedAt:null,status:'recording',motionEnabled,gpsEnabled,pocket,...(pocket?{placement:'right-pocket-screen-in-upright' as const}:{})};
  this.state.session=session;this.state.recovered=!!recover;this.state.liveHistory=recover&&gpsEnabled?'loading':'ready';this.state.statuses={motion:motionEnabled?'waiting':'idle',orientation:motionEnabled?'waiting':'idle',gps:gpsEnabled?'waiting':'idle'};this.emit(true);
  try{
   let savedBounds:Awaited<ReturnType<typeof sampleBounds>>=null;
   if(recover){
    const last=await lastSampleFor(recover.id);this.monoStart=performance.now()-recoveryElapsed(recover,last,Date.now());
    if(gpsEnabled)try{savedBounds=await sampleBounds(recover.id);}catch{this.state.liveHistory='failed';}
   }
   await saveSession(session);
   const [m,o]=await Promise.all([motionPermission,orientationPermission]);this.status('motion',m);this.status('orientation',o);
   this.busy=false;if(recover){this.marker('recording_recovered');this.marker('resume');}else this.marker('start');if(pocket){if(m==='waiting'){this.beginCalibration();}else{this.invalidateCalibration('Bewegingssensor niet beschikbaar.');}void this.requestWake();}this.attach();void this.flush().catch(()=>{});try{if(navigator.storage?.persist)void navigator.storage.persist().catch(()=>{});}catch{/* Persistence request is optional. */}
   if(recover&&this.state.liveHistory==='loading')void this.restoreLiveHistory(session,savedBounds);
  }catch(e){this.closeCalibrationTone();this.busy=false;this.state.session=null;this.state.error='Start mislukt: '+String(e);this.emit(true);}
 }
 private async restoreLiveHistory(session:Session,bounds:Awaited<ReturnType<typeof sampleBounds>>){
  try{
   const stored=await savedGpsForLiveReview(session.id,bounds);
   if(this.state.session?.id!==session.id)return;
   const earlier=analyzeSession(session,stored);
   this.earlierRuns=earlier.runAnalysis.count;
   this.earlierSpeed=earlier.speedMax;
   if(earlier.distanceM!==null){this.state.distanceM+=earlier.distanceM;this.state.distanceSegments++;}
   if(earlier.descentM!==null){this.state.descentM+=earlier.descentM;this.state.descentSegments++;}
   this.state.liveRoute=[...earlier.route,...this.state.liveRoute];
   this.state.liveHistory='ready';
  }catch{
   if(this.state.session?.id!==session.id)return;
   this.state.liveHistory='failed';
  }
  this.emit(true);
 }
 recover(session:Session){return this.start(session.motionEnabled,session.gpsEnabled,!!session.pocket,session);}
 private attach(){
  if(this.state.statuses.motion==='waiting'||this.state.statuses.motion==='active')window.addEventListener('devicemotion',this.onMotion);
  if(this.state.statuses.orientation==='waiting'||this.state.statuses.orientation==='active')window.addEventListener('deviceorientation',this.onOrientation);
  if(this.state.session?.gpsEnabled&&this.state.statuses.gps!=='denied'){
   if(!navigator.geolocation){this.status('gps','unavailable');}
   else{this.status('gps','waiting');try{this.watch=navigator.geolocation.watchPosition(this.onGps,e=>{if(this.active()){this.velocity.reset();this.dynamicCalibration.reset(!this.autoRecovery);this.runs.gap();this.status('gps',e.code===1?'denied':'error');this.state.gpsLastIssue=e.code===1?'Locatietoestemming geweigerd':e.code===2?'Positie niet beschikbaar':'GPS time-out';this.marker('gps_error_'+e.code);this.emit(true);}}, {enableHighAccuracy:true,maximumAge:0,timeout:30000});}catch{this.status('gps','error');}}
  }
  document.addEventListener('visibilitychange',this.onVisibility);window.addEventListener('pagehide',this.onPageHide);window.addEventListener('pageshow',this.onPageShow);this.timer=window.setInterval(()=>{this.tickCalibration();if(this.wakeWanted&&this.state.wake!=='active'&&performance.now()-this.wakeAttempt>15000)void this.requestWake();this.emit(true);void this.flush().catch(()=>{});},500);
 }
 private detach(){
  window.removeEventListener('devicemotion',this.onMotion);window.removeEventListener('deviceorientation',this.onOrientation);document.removeEventListener('visibilitychange',this.onVisibility);window.removeEventListener('pagehide',this.onPageHide);window.removeEventListener('pageshow',this.onPageShow);
  if(this.watch!==null)navigator.geolocation.clearWatch(this.watch);this.watch=null;
  if(this.timer!==null)clearInterval(this.timer);this.timer=null;
 }
 private async requestWake(){
  if(!this.wakeWanted||document.hidden||!this.active()||this.wakePending)return;
  if(this.wakeLock&&!this.wakeLock.released)return;
  this.wakeAttempt=performance.now();
  if(!('wakeLock' in navigator)){this.state.wake='unavailable';this.emit(true);return;}
  const request=++this.wakeRequest;this.wakePending=true;this.wakeAttempt=performance.now();
  try{
   const lock=await navigator.wakeLock.request('screen');
   if(request!==this.wakeRequest||!this.wakeWanted||!this.active()){await lock.release();return;}
   this.wakeLock=lock;this.state.wake='active';this.emit(true);
   lock.addEventListener('release',()=>{if(this.wakeLock===lock){this.wakeLock=null;this.state.wake='released';this.emit(true);}});
  }catch{this.state.wake='unavailable';this.emit(true);}finally{this.wakePending=false;}
 }
 private releaseWake(){this.wakeRequest++;const l=this.wakeLock;this.wakeLock=null;this.state.wake='off';if(l)void l.release().catch(()=>{});}
 private prepareCalibrationTone(){
  try{if(!this.calibrationAudio)this.calibrationAudio=new AudioContext();void this.calibrationAudio.resume().catch(()=>{});}catch{/* Audio is optional. */}
 }
 private calibrationTone(){
  const c=this.calibrationAudio;if(!c||c.state!=='running')return;
  try{for(const [i,hz] of [440,660].entries()){const osc=c.createOscillator(),gain=c.createGain(),t=c.currentTime+i*.14;osc.frequency.value=hz;gain.gain.setValueAtTime(0,t);gain.gain.linearRampToValueAtTime(.12,t+.02);gain.gain.exponentialRampToValueAtTime(.001,t+.12);osc.connect(gain);gain.connect(c.destination);osc.start(t);osc.stop(t+.13);}}catch{/* Visual status remains available. */}
 }
 private closeCalibrationTone(){const c=this.calibrationAudio;this.calibrationAudio=null;if(c)void c.close().catch(()=>{});}
 private saveCalibration(result:Calibration|undefined){
  if(!this.state.session)return;this.state.session={...this.state.session,calibration:result};
  void saveSession(this.state.session).catch(e=>{this.state.error='Kalibratie opslaan mislukt: '+String(e);this.emit(true);});
 }
 private beginCalibration(){
  this.autoRecovery=false;this.dynamicCalibration.reset();
  this.calibration=new PocketCalibration(this.base().elapsedMs);
  this.state.pocketPhase='placement';this.state.phaseRemaining=10;this.state.calibrationReason=null;
  this.filtered=null;this.saveCalibration(undefined);
  this.marker('pocket_placement_start:right-pocket-screen-in-upright');this.emit(true);
 }
 retryCalibration(){if(this.active()&&this.state.session?.pocket){this.prepareCalibrationTone();this.beginCalibration();}}
 private invalidateCalibration(reason:string){
  this.autoRecovery=false;this.dynamicCalibration.reset();
  this.calibration=null;this.state.pocketPhase='failed';this.state.phaseRemaining=0;this.state.calibrationReason=reason;this.filtered=null;
  const result:Calibration={state:'failed',reason,sampleCount:0,elapsedMs:this.base().elapsedMs};
  this.saveCalibration(result);this.marker('calibration_interrupted');this.marker('calibration_result:'+JSON.stringify(result));this.emit(true);
 }
 private applyCalibration(progress:CalibrationProgress){
  const before=this.state.pocketPhase;
  this.state.pocketPhase=progress.phase;this.state.phaseRemaining=progress.remaining;this.state.calibrationReason=progress.reason;
  if(progress.resetReason)this.marker('calibration_reset:'+progress.resetReason);
  if(progress.phase==='calibration'&&(before!=='calibration'||progress.resetReason))this.marker('calibration_begin');
  if(progress.result){
   this.calibration=null;this.filtered=null;
   this.saveCalibration(progress.result);
   this.marker(progress.result.state==='complete'?'calibration_complete':'calibration_failed');
   this.marker('calibration_result:'+JSON.stringify(progress.result));
   if(progress.result.state==='complete'){this.autoRecovery=false;this.calibrationTone();}else this.armAutomaticRecovery();
   this.emit(true);
  }
 }
 private armAutomaticRecovery(){
  if(!this.state.session?.pocket||!this.state.session.gpsEnabled)return;
  this.autoRecovery=true;this.dynamicCalibration.reset(false);
  this.state.calibrationReason='Voorlopige opname actief; herstel automatisch bij stabiele stilstand met GPS.';
 }
 private tickCalibration(){
  if(!this.calibration||!this.active())return;
  this.applyCalibration(this.calibration.update(this.base().elapsedMs));
 }
 private onMotion=(e:DeviceMotionEvent)=>{
  if(!this.active())return;const now=performance.now(),delta=this.lastMotion===null?null:now-this.lastMotion;this.lastMotion=now;
  if(delta!==null && delta>500){this.state.gaps++;this.rates=[];this.filtered=null;this.marker('motion_gap_ms_'+Math.round(delta));if(this.state.session?.pocket&&!document.hidden&&this.state.pocketPhase==='tracking'){this.invalidateCalibration('Meetonderbreking: nieuwe rustreferentie nodig.');this.armAutomaticRecovery();}}
  else if(delta!==null&&delta>0){this.rates.push(delta);if(this.rates.length>80)this.rates.shift();}
  const gravity=vec(e.accelerationIncludingGravity),linear=vec(e.acceleration),rotation={alpha:finite(e.rotationRate?.alpha),beta:finite(e.rotationRate?.beta),gamma:finite(e.rotationRate?.gamma)},g=gLoad(gravity);
  const rawInterval=finite(e.interval),rate=sampleRate(this.rates),interval=normalizeInterval(rawInterval,rate?1000/rate:null);
  const component=motionComponents(gravity,linear);this.filtered=lowPass(this.filtered,g,delta,2);
  const phase:Motion['phase']=!this.state.session?.pocket?'tracking':this.state.pocketPhase==='tracking'?'tracking':this.state.pocketPhase==='calibration'?'calibration':this.state.pocketPhase==='failed'?'unvalidated':'placement';
  const s:Motion={...this.base(),kind:'motion',gravity,linear,rotation,intervalMs:interval.ms,reportedIntervalRaw:rawInterval,reportedIntervalUnit:interval.unit,deltaMs:delta,gLoad:g,filteredG:this.filtered,verticalMps2:component?.vertical??null,horizontalMps2:component?.horizontal??null,phase};

  if(this.filtered!==null)this.state.filteredMax=this.state.filteredMax===null?this.filtered:Math.max(this.state.filteredMax,this.filtered);
  if(g!==null&&phase==='tracking')this.state.trackingMax=this.state.trackingMax===null?g:Math.max(this.state.trackingMax,g);
  this.state.motion=s;this.state.rate=sampleRate(this.rates);
  if(g!==null){this.state.gMax=this.state.gMax===null?g:Math.max(this.state.gMax,g);if(!this.state.gHistory.length||s.elapsedMs-this.state.gHistory.at(-1)!.t>=80){this.state.gHistory=[...this.state.gHistory.filter(p=>s.elapsedMs-p.t<=30000),{t:s.elapsedMs,y:g}];}}
  if([gravity.x,gravity.y,gravity.z,linear.x,linear.y,linear.z,rotation.alpha,rotation.beta,rotation.gamma].some(n=>n!==null)&&this.state.statuses.motion!=='active')this.status('motion','active');
  this.push(s);
  if(this.calibration&&this.active())this.applyCalibration(this.calibration.update(s.elapsedMs,s));
  else if(this.active()&&!document.hidden&&this.state.session?.pocket&&(phase==='tracking'||this.autoRecovery)){
   const reference=this.dynamicCalibration.update(s);
   if(reference){if(this.autoRecovery){this.applyCalibration({phase:'tracking',remaining:0,reason:null,result:reference});}else{this.state.dynamicCalibrationCount++;this.marker(DYNAMIC_MARKER+JSON.stringify(reference));this.emit(true);}}
  }
 };
 private onOrientation=(e:DeviceOrientationEvent)=>{
  if(!this.active())return;const s:Orientation={...this.base(),kind:'orientation',alpha:finite(e.alpha),beta:finite(e.beta),gamma:finite(e.gamma),absolute:typeof e.absolute==='boolean'?e.absolute:null};this.state.orientation=s;
  if([s.alpha,s.beta,s.gamma].some(x=>x!==null)&&this.state.statuses.orientation!=='active')this.status('orientation','active');this.push(s);
 };
 private onGps=(e:GeolocationPosition)=>{
  if(!this.active())return;const c=e.coords,s:Position={...this.base(),kind:'gps',latitude:c.latitude,longitude:c.longitude,accuracyM:c.accuracy,altitudeM:finite(c.altitude),altitudeAccuracyM:finite(c.altitudeAccuracy),speedMps:finite(c.speed),headingDeg:finite(c.heading),fixTimestampMs:e.timestamp};
  this.state.gpsSeen++;s.quality=gpsQuality(s,this.lastFix);s.fixAgeMs=s.timestampMs-s.fixTimestampMs;this.runs.update(s);
  if(this.state.session?.pocket&&(this.state.pocketPhase==='tracking'||this.autoRecovery)&&!document.hidden)this.dynamicCalibration.gpsUpdate(s);
  const speed=this.velocity.update(s);s.estimatedSpeedMps=speed.reading?.mps??null;s.speedSource=speed.reading?.source??null;
  if(this.lastFix===null||s.fixTimestampMs>this.lastFix)this.lastFix=s.fixTimestampMs;
  if(s.quality!=='accepted'){this.state.gpsRejected++;this.state.gpsLastIssue=s.quality;this.push(s);return;}
  this.state.gpsLastIssue=null;
  const d=segmentDistance(this.lastGps,s);if(d!==null){this.state.distanceM+=d;this.state.distanceSegments++;}
  // Use well-qualified consecutive altitude measurements; report a rough estimate only.
  if(s.altitudeM!==null&&s.altitudeAccuracyM!==null&&s.altitudeAccuracyM<=15&&s.accuracyM<=30){
   if(this.state.altitudeBaseline!==null && d!==null){const drop=this.state.altitudeBaseline-s.altitudeM;if(Math.abs(drop)>=5){this.state.descentM+=Math.max(0,drop);this.state.descentSegments++;this.state.altitudeBaseline=s.altitudeM;}}
   else this.state.altitudeBaseline=s.altitudeM;
  }else this.state.altitudeBaseline=null;
  this.liveActivityFixes.push(activityFix(s,speed.reading?.source==='position'?speed.reading.mps:null,d===null));
  const route=this.state.liveRoute;
  this.state.liveRoute=[...route,liveGpsPoint(s,route.at(-1),d===null,this.liveGapEvents)];
  this.liveGapEvents=[];
  if(s.elapsedMs-this.liveActivityAt>=5000){
   this.liveActivityAt=s.elapsedMs;
   const liveActivity=activityDuration(this.liveActivityFixes,s.elapsedMs,this.runs.preview(s.elapsedMs).runs);
   const firstLiveTime=this.liveActivityFixes[0].t;
   const {liftIntervals,skiIntervals}=liveActivity;
   let liftIndex=0,skiIndex=0;
   this.state.liveRoute=this.state.liveRoute.map((point,index,points)=>{
    const end=point.elapsedMs,start=points[index-1]?.elapsedMs;
    if(end===undefined||end<firstLiveTime||start===undefined||point.breakBefore)return point;
    while(liftIndex<liftIntervals.length&&liftIntervals[liftIndex].end<end)liftIndex++;
    while(skiIndex<skiIntervals.length&&skiIntervals[skiIndex].end<end)skiIndex++;
    const lift=liftIntervals[liftIndex],ski=skiIntervals[skiIndex];
    const activity=lift&&start>=lift.start?'lift':ski&&start>=ski.start?'ski':undefined;
    return activity===point.activity?point:{...point,activity};
   });
  }
  this.lastGps=s;this.state.gps=s;if(this.state.statuses.gps!=='active')this.status('gps','active');this.push(s);
 };
 private onVisibility=()=>this.visibility(document.hidden);
 private onPageHide=()=>{this.visibility(true);void this.flush().catch(()=>{});};
 private onPageShow=()=>this.visibility(document.hidden);
 private visibility(hidden:boolean){
  if(!this.active()||this.state.hidden===hidden)return;
  this.state.hidden=hidden;this.marker(hidden?'page_hidden':'page_visible');
  this.lastGps=null;this.velocity.reset();this.runs.gap();this.state.altitudeBaseline=null;
  if(hidden){this.filtered=null;if(this.state.session?.pocket)this.invalidateCalibration('Scherm of achtergrond: sensorregistratie kan onderbroken zijn.');}
  else {if(this.state.session?.pocket&&this.state.statuses.motion!=='denied'&&this.state.statuses.motion!=='unavailable')this.armAutomaticRecovery();void this.requestWake();}
  void this.flush().catch(()=>{});this.emit(true);
 }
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
   this.detach();this.releaseWake();this.dynamicCalibration.reset();if(this.calibration)this.invalidateCalibration('Kalibratie onderbroken door pauze of stoppen.');if(status==='stopped')this.closeCalibrationTone();if(status==='stopped')this.runs.finish(this.base().elapsedMs);else this.runs.pause(this.base().elapsedMs);const transitionBase=this.base();this.push({...transitionBase,kind:'marker',label:status==='paused'?'pause':'stop'});
   const session={...this.state.session,status,endedAt:status==='stopped'?Date.now():null,...(status==='paused'?{pauseReason:undefined,pauseElapsedMs:transitionBase.elapsedMs}:{})};this.state.session=session;this.lastMotion=null;this.lastGps=null;this.velocity.reset();this.state.altitudeBaseline=null;this.rates=[];this.filtered=null;
   await this.flush();await saveSession(session);
   if(status==='stopped'){this.state.preparingAnalysis=true;this.emit(true);try{const analysis=await getSessionAnalysis(session);void captureSessionSnow(session,analysis).catch(()=>{});}catch{/* Raw session is already saved. Retry from the library. */}finally{this.state.preparingAnalysis=false;}}
  }catch(e){this.state.error='Opslaan mislukt: '+String(e);}finally{this.busy=false;this.emit(true);}
 }
 pause(){if(this.state.session?.status==='recording')return this.transition('paused');}
 async setPauseReason(reason:string){
  const session=this.state.session;if(this.busy||session?.status!=='paused')return;
  const clean=reason.trim().slice(0,200);
  if(session.pauseElapsedMs===undefined)throw Error('Pauzebegin niet bekend voor deze oude sessie.');
  if(clean===(session.pauseReason??''))return;
  this.busy=true;
  try{
   this.push({kind:'marker',sessionId:session.id,elapsedMs:session.pauseElapsedMs,timestampMs:session.startedAt+session.pauseElapsedMs,label:'pause_reason:'+JSON.stringify(clean)});
   await this.flush();const updated={...session,pauseReason:clean};await saveSession(updated);this.state.session=updated;
  }finally{this.busy=false;this.emit(true);}
 }

 stop(){if(this.state.session?.status==='recording'||this.state.session?.status==='paused')return this.transition('stopped');}
 async resume(){
  if(this.busy||this.state.session?.status!=='paused')return;
  this.busy=true;const session={...this.state.session,status:'recording' as const,pauseReason:undefined,pauseElapsedMs:undefined};if(session.pocket)this.prepareCalibrationTone();
  try{await saveSession(session);this.state.session=session;this.busy=false;this.runs.resume();this.attach();this.marker('resume');if(session.pocket){this.prepareCalibrationTone();if(this.state.statuses.motion==='active'||this.state.statuses.motion==='waiting')this.beginCalibration();void this.requestWake();}this.emit(true);}catch(e){this.busy=false;this.state.error=String(e);this.emit(true);}
 }
}
