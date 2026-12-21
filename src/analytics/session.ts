import {extractActivityWindows,predictActivityWindows,type ActivityModelAnalysis} from './activityModel.ts';
import {DYNAMIC_MARKER,readReference,type RestReference} from '../physics/dynamicCalibration.ts';
import {activityDuration,activityFix,type ActivityDuration,type ActivityFix,type LiftInterval} from './activity.ts';
import {recoverSkiActivity,recoverSkiRuns,mergePausedRuns,type RecoveryFix} from './skiRecovery.ts';
import {detectValleyCables,applyValleyCables,type CableFix} from './cableTransit.ts';
import {RunDetector,type RunAnalysis} from './runs.ts';
import {VelocityEngine,type SpeedSource} from '../physics/velocity.ts';
import {detectGpsTurns} from './turns.ts';
import {detectImuTurns,ImuBinner,projectTurnMotion,type ImuPoint,type ImuTurnAnalysis} from './imuTurns.ts';
import type {Sample,Motion,Position,Session} from '../sensors/types.ts';
import {segmentDistance,finite,haversine} from '../physics/metrics.ts';
import {gpsQuality,lowPass} from '../physics/pocket.ts';
export type PlotPoint={t:number;y:number;breakBefore?:boolean;fixTimestampMs?:number};
export type RoutePoint={lat:number;lon:number;elapsedMs?:number;breakBefore?:boolean;estimatedBefore?:boolean;liftGapCandidate?:boolean;cableTransit?:boolean;mapLiftContinuation?:boolean;backgroundLiftFromMs?:number;mapLiftGapFromMs?:number;gpsAltitudeM?:number;stationary?:boolean;stationConnector?:boolean;gpsAccuracyM?:number;reportedSpeedMps?:number|null;strongMotion?:boolean;activity?:'lift'|'ski'};
export type Analysis={activityModel?:ActivityModelAnalysis;activity:ActivityDuration;restReferences:RestReference[];count:number;motionCount:number;gpsAccepted:number;gpsRejected:number;distanceM:number|null;descentM:number|null;speedMax:number|null;gMax:number|null;elapsedMs:number;pausedMs:number|null;pauseIntervals:{start:number;end:number;open?:boolean}[];speed:PlotPoint[];distanceTrend:PlotPoint[];descentEvents:PlotPoint[];speedSources:Record<SpeedSource,number>;altitude:PlotPoint[];load:PlotPoint[];filteredLoad:PlotPoint[];pauseReasons:{t:number;reason:string}[];route:RoutePoint[];runAnalysis:RunAnalysis;turnAnalysis:ReturnType<typeof detectGpsTurns>;imuTurns:ImuTurnAnalysis};
export type AnalysisSample=Sample|(Pick<Motion,"kind"|"elapsedMs"|"gLoad"|"phase">)|{kind:"imu-bin";elapsedMs:number;imu:ImuPoint};
const MAX_TERMINAL_PAUSE_MS=10*60*1000;
// Only an explicit stop during a short final pause qualifies. Keep the
// original stop and pause markers in storage/export; trim derived analysis.
function terminalPauseCutoff(session:Session,sorted:readonly AnalysisSample[]):number|null{
 if(session.status!=='stopped')return null;
 let pauseStart:number|null=null,cutoff:number|null=null,stopAt:number|null=null,lastTime:number|null=null;
 for(const sample of sorted){
  const t=sample.elapsedMs;
  if(!Number.isFinite(t)||t<0)continue;
  lastTime=t;
  if(sample.kind!=='marker')continue;
  if(sample.label==='pause'){pauseStart??=t;cutoff=null;stopAt=null;}
  else if(sample.label==='resume'||sample.label==='start'){pauseStart=null;cutoff=null;stopAt=null;}
  else if(sample.label==='stop'){
   stopAt=t;
   cutoff=pauseStart!==null&&t-pauseStart<=MAX_TERMINAL_PAUSE_MS?pauseStart:null;
   pauseStart=null;
  }
 }
 return stopAt===lastTime?cutoff:null;
}
export function analyzeSession(session:Session,samples:AnalysisSample[],totalCount=samples.length):Analysis{
 const a:Analysis={activity:{skiMs:0,liftMs:0,stillMs:0,unknownMs:0,liftIntervals:[],skiIntervals:[],stillIntervals:[]},restReferences:[],count:totalCount,motionCount:0,gpsAccepted:0,gpsRejected:0,distanceM:null,descentM:null,speedMax:null,gMax:null,elapsedMs:0,pausedMs:null,pauseIntervals:[],speed:[],distanceTrend:[],descentEvents:[],speedSources:{system:0,position:0},altitude:[],load:[],filteredLoad:[],pauseReasons:[],route:[],runAnalysis:{runs:[],count:null,incomplete:false},turnAnalysis:{turns:[],comparisons:0},imuTurns:{turns:[],eligibleMs:0,observedMs:0,signSource:'prototype',signCorrelation:null,signSamples:0,rejected:0,available:false}};
 const velocity=new VelocityEngine();
 const imuPoints:ImuPoint[]=[],binner=new ImuBinner();let bias:RestReference['rotationBias']|undefined;
 let runs=new RunDetector();const cableFixes:CableFix[]=[];let cableBreak=true;const runEvents:({t:number;label:string}|Position)[]=[];let filterG:number|null=null,filterT:number|null=null;
 const routeTimes:number[]=[];
 const turnFixes:(Position|null)[]=[];const activityFixes:ActivityFix[]=[];let activityBreak=true,activityPaused=false;
 const recoveryFixes:RecoveryFix[]=[];let recoveryBreak=true;
 let previous:Position|null=null,previousFix:number|null=null,baseline:number|null=null,lastMotion:number|null=null,pauseStart:number|null=null,pausedTime=0,pauseSeen=false,baselineMotion=true,distanceBreak=true,pocketValid=false;
 const sorted=[...samples].sort((a,b)=>a.elapsedMs-b.elapsedMs);
 const cutoff=terminalPauseCutoff(session,sorted);
 for(const sample of sorted){
  if(!Number.isFinite(sample.elapsedMs)||sample.elapsedMs<0||(cutoff!==null&&sample.elapsedMs>cutoff))continue;
  const t=sample.elapsedMs;a.elapsedMs=Math.max(a.elapsedMs,t);
  if(sample.kind==='imu-bin'){if(session.pocket)imuPoints.push(sample.imu);continue;}
  if(sample.kind==='marker'){
   if(sample.label==='pause')activityPaused=true;else if(sample.label==='resume'||sample.label==='start')activityPaused=false;
   if(['pause','resume','page_hidden','page_visible','recording_recovered','stop','start'].includes(sample.label)||sample.label.startsWith('gps_error_')){activityBreak=true;recoveryBreak=true;cableBreak=true;}
   if(sample.label.startsWith(DYNAMIC_MARKER)||sample.label.startsWith('calibration_result:')){const ref=readReference(sample.label);if(ref){const p=binner.boundary();if(p)imuPoints.push(p);bias=ref.rotationBias;if(sample.label.startsWith(DYNAMIC_MARKER))a.restReferences.push(ref);}}
   if(sample.label==='calibration_complete')pocketValid=true;
   if(sample.label.startsWith('pause_reason:')&&pauseStart!==null){try{const reason=JSON.parse(sample.label.slice('pause_reason:'.length));if(typeof reason==='string'){a.pauseReasons=a.pauseReasons.filter(r=>r.t!==pauseStart);if(reason.trim())a.pauseReasons.push({t:pauseStart,reason});}}catch{/* malformed marker */}}
   if(sample.label.startsWith('motion_gap_ms_')||['pause','resume','recording_recovered','page_hidden','page_visible','stop','start'].includes(sample.label)){filterG=null;filterT=null;const p=binner.boundary();if(p)imuPoints.push(p);}

   if(sample.label.startsWith('pocket_placement_start:')||['calibration_failed','calibration_interrupted','calibration_unavailable','pause','resume','recording_recovered','page_hidden'].includes(sample.label)){pocketValid=false;bias=undefined;const p=binner.boundary();if(p)imuPoints.push(p);}
   runEvents.push({t,label:sample.label});
   if(sample.label==='stop'&&session.status==='stopped')runs.finish(t);
   else if(sample.label==='pause')runs.pause(t);
   else if(sample.label==='resume')runs.resume();
   else if(['page_hidden','page_visible','recording_recovered','start','stop'].includes(sample.label)||sample.label.startsWith('gps_error_'))runs.gap();
   if(['pause','resume','page_hidden','page_visible','recording_recovered','stop','start'].includes(sample.label)){previous=null;baseline=null;baselineMotion=true;distanceBreak=true;turnFixes.push(null);velocity.reset();}
   if(sample.label.startsWith('gps_error_'))velocity.reset();
   if(sample.label==='pause'){pauseStart??=t;pauseSeen=true;}
   if((sample.label==='resume'||sample.label==='stop')&&pauseStart!==null){
    if(sample.label==='stop'&&cutoff===pauseStart){a.pauseReasons=a.pauseReasons.filter(r=>r.t!==pauseStart);}
    else{a.pauseIntervals.push({start:pauseStart,end:t});pausedTime+=Math.max(0,t-pauseStart);}
    pauseStart=null;
   }
   continue;
  }
  if(sample.kind==='motion'){
   a.motionCount++;
   if(session.pocket&&'rotation' in sample&&'linear' in sample&&'gravity' in sample){const point=binner.push(projectTurnMotion(sample as Motion,pocketValid?bias:undefined,true));if(point)imuPoints.push(point);}
   const rawG=finite(sample.gLoad);
   if(rawG!==null&&rawG>=0&&(!session.pocket||sample.phase==='tracking'||sample.phase==='unvalidated')){
    const delta=filterT===null?null:t-filterT,breakBefore=delta===null||delta<=0||delta>100;
    filterG=lowPass(breakBefore?null:filterG,rawG,delta,2);
    if(filterG!==null)a.filteredLoad.push({t,y:filterG,breakBefore});
    filterT=t;
   }else{filterG=null;filterT=null;}
   if(session.pocket&&(!pocketValid||sample.phase!=='tracking')){baselineMotion=true;continue;}
   const g=finite(sample.gLoad);
   if(g!==null&&g>=0){a.gMax=Math.max(a.gMax??g,g);a.load.push({t,y:g,breakBefore:baselineMotion||lastMotion===null||t-lastMotion>500});lastMotion=t;baselineMotion=false;}
   else baselineMotion=true;
   continue;
  }
  if(sample.kind!=='gps')continue;
  const quality=sample.quality??gpsQuality(sample,previousFix);
  if(Number.isFinite(sample.fixTimestampMs)&&(previousFix===null||sample.fixTimestampMs>previousFix))previousFix=sample.fixTimestampMs;
  // Keep moderately inaccurate but fresh fixes for classification only.
  const age=sample.timestampMs-sample.fixTimestampMs;
  if(!activityPaused&&(quality==='accepted'||quality==='poor_accuracy')&&
     Number.isFinite(age)&&age>=-1000&&age<=5000&&
     Number.isFinite(sample.accuracyM)&&sample.accuracyM>=0&&sample.accuracyM<=45&&
     Number.isFinite(sample.latitude)&&Math.abs(sample.latitude)<=90&&Number.isFinite(sample.longitude)&&Math.abs(sample.longitude)<=180&&
     sample.altitudeM!==null&&Number.isFinite(sample.altitudeM)&&sample.altitudeAccuracyM!==null&&
     Number.isFinite(sample.altitudeAccuracyM)&&sample.altitudeAccuracyM>=0&&sample.altitudeAccuracyM<=15){
   const prev=recoveryFixes.at(-1)?.position;
   if(!prev||sample.elapsedMs>prev.elapsedMs&&sample.fixTimestampMs>prev.fixTimestampMs){
    recoveryFixes.push({position:{...sample,quality},breakBefore:recoveryBreak});recoveryBreak=false;
   }
  }else if(quality!=='duplicate'&&quality!=='out_of_order')recoveryBreak=true;
  if(!activityPaused&&(quality==='accepted'||quality==='poor_accuracy')&&Number.isFinite(age)&&age>=-1000&&age<=5000&&
   Number.isFinite(sample.accuracyM)&&sample.accuracyM>=0&&Number.isFinite(sample.latitude)&&Math.abs(sample.latitude)<=90&&Number.isFinite(sample.longitude)&&Math.abs(sample.longitude)<=180){
   const prev=cableFixes.at(-1)?.position;
   if(!prev||t>prev.elapsedMs&&sample.fixTimestampMs>prev.fixTimestampMs){cableFixes.push({position:{...sample,quality},breakBefore:cableBreak});cableBreak=false;}
  }else if(quality!=='duplicate'&&quality!=='out_of_order')cableBreak=true;
  runEvents.push({...sample,quality});runs.update({...sample,quality});
  const {reading}=velocity.update({...sample,quality});
  if(reading){a.speed.push({t,y:reading.mps*3.6,fixTimestampMs:reading.fixTimestampMs,breakBefore:reading.breakBefore||a.speed.length===0});a.speedSources[reading.source]++;}
  if(quality!=='accepted'||!Number.isFinite(sample.latitude)||!Number.isFinite(sample.longitude)){a.gpsRejected++;if(quality!=='duplicate'&&quality!=='out_of_order'){turnFixes.push(null);activityBreak=true;}continue;}
  a.gpsAccepted++;
  if(!activityPaused){activityFixes.push(activityFix({...sample,quality},reading?.source==='position'?reading.mps:null,activityBreak));activityBreak=false;}
  turnFixes.push({...sample,quality});
  const d=segmentDistance(previous,sample),connected=d!==null&&Number.isFinite(d);
  if(connected){
   const total=a.distanceM??0;
   if(distanceBreak||!a.distanceTrend.length)a.distanceTrend.push({t:previous!.elapsedMs,y:total,breakBefore:true});
   a.distanceM=total+d!;
   a.distanceTrend.push({t,y:a.distanceM});
   distanceBreak=false;
  }else distanceBreak=true;
  const altitude=finite(sample.altitudeM),accuracy=finite(sample.altitudeAccuracyM);
  if(altitude!==null&&accuracy!==null&&accuracy>=0&&accuracy<=15&&sample.accuracyM<=30){
   a.altitude.push({t,y:altitude,breakBefore:!connected||baseline===null||a.altitude.length===0||a.altitude.at(-1)!.t<t-15000});
   if(baseline!==null&&connected){const drop=baseline-altitude;if(Math.abs(drop)>=5){const descent=Math.max(0,drop);a.descentM=(a.descentM??0)+descent;a.descentEvents.push({t,y:descent});baseline=altitude;}}
   else baseline=altitude;
  }else baseline=null;
  const elapsedGap=previous?t-previous.elapsedMs:0;
  const fixGap=previous?sample.fixTimestampMs-previous.fixTimestampMs:0;
  // Draw a straight visual connection only between nearby observed endpoints.
  const plausibleGap=!!previous&&elapsedGap>5000&&fixGap>0&&
   previous.accuracyM>=0&&previous.accuracyM<=30&&sample.accuracyM>=0&&sample.accuracyM<=30&&
   haversine(previous,sample)/(fixGap/1000)<=60;
  const estimatedBefore=plausibleGap&&elapsedGap<=20000&&fixGap<=20000;
  // Some devices resume reporting with a position jump even though the
  // timestamps are close. Only the lift geometry may bridge that jump.
  const shortPositionJump=!!previous&&!connected&&elapsedGap>0&&elapsedGap<=20000&&fixGap>0&&
   haversine(previous,sample)<=500;
  routeTimes.push(t);
  a.route.push({lat:sample.latitude,lon:sample.longitude,elapsedMs:t,breakBefore:!connected,
   gpsAccuracyM:sample.accuracyM,reportedSpeedMps:sample.speedMps,
   ...(altitude!==null&&accuracy!==null&&accuracy>=0&&accuracy<=15?{gpsAltitudeM:altitude}:{}),
   ...(estimatedBefore?{estimatedBefore:true}:{}),
   ...(plausibleGap||shortPositionJump?{liftGapCandidate:true}:{})});previous=sample;
 }
 if(pauseStart!==null){
  if(cutoff===pauseStart){a.pauseReasons=a.pauseReasons.filter(r=>r.t!==pauseStart);}
  else{a.pauseIntervals.push({start:pauseStart,end:a.elapsedMs,open:true});pausedTime+=Math.max(0,a.elapsedMs-pauseStart);}
 }
 if(pauseSeen)a.pausedMs=pausedTime;
 else if(sorted.some(s=>s.kind==='marker'&&s.label==='start'))a.pausedMs=0;
 a.speedMax=velocity.peakMps===null?null:velocity.peakMps*3.6;
 if(session.status==='paused')a.runAnalysis=runs.preview(a.elapsedMs);
 else{if(session.status==='stopped')runs.finish(a.elapsedMs);else runs.gap();a.runAnalysis=runs.result();}
 const lastImu=binner.flush();if(lastImu)imuPoints.push(lastImu);
 imuPoints.sort((a,b)=>a.t-b.t);
 const baselineActivity=activityDuration(activityFixes,a.elapsedMs,a.runAnalysis.runs);
 const cables=detectValleyCables(cableFixes,imuPoints,a.elapsedMs,baselineActivity.liftIntervals);
 const addsLift=cables.some(c=>baselineActivity.liftIntervals.reduce((n,x)=>n+Math.max(0,Math.min(x.end,c.end)-Math.max(x.start,c.start)),0)<c.end-c.start-1000);
 if(addsLift){
  // Replay the run state machine, closing real descents before a qualified
  // cable and excluding its valley dip from the ski-run candidate.
  const wasEvaluable=a.runAnalysis.count!==null;
  runs=new RunDetector();let ci=0,inside=false;
  for(const event of runEvents){
   const t='label' in event?event.t:event.elapsedMs;
   while(ci<cables.length&&t>cables[ci].end){ci++;inside=false;}
   const c=cables[ci];
   if(c&&t>=c.start&&t<=c.end){if(!inside){runs.finish(t,'ascent');inside=true;}continue;}
   if('label' in event){
    if(event.label==='stop'&&session.status==='stopped')runs.finish(t);
    else if(event.label==='pause')runs.pause(t);
    else if(event.label==='resume')runs.resume();
    else if(['page_hidden','page_visible','recording_recovered','start','stop'].includes(event.label)||event.label.startsWith('gps_error_'))runs.gap();
   }else runs.update(event);
  }
  if(session.status==='paused')a.runAnalysis=runs.preview(a.elapsedMs);
  else{if(session.status==='stopped')runs.finish(a.elapsedMs);else runs.gap();a.runAnalysis=runs.result();}
  if(wasEvaluable&&a.runAnalysis.count===null)a.runAnalysis={...a.runAnalysis,count:a.runAnalysis.runs.length};
 }
 a.activity=recoverSkiActivity(applyValleyCables(addsLift?activityDuration(activityFixes,a.elapsedMs,a.runAnalysis.runs):baselineActivity,cables,a.elapsedMs),recoveryFixes,imuPoints);
 if(session.status==='stopped'||session.status==='interrupted')a.activityModel=predictActivityWindows(extractActivityWindows(recoveryFixes,imuPoints,a.elapsedMs,a.pauseIntervals,a.activity));
 a.runAnalysis=mergePausedRuns(recoverSkiRuns(a.runAnalysis,a.activity,recoveryFixes,imuPoints),a.activity,recoveryFixes,a.pauseIntervals);
 for(const kind of ['lift','ski'] as const){
  const intervals=kind==='lift'?a.activity.liftIntervals:a.activity.skiIntervals;
  let index=0;
  for(let i=1;i<a.route.length&&index<intervals.length;i++){
   const start=routeTimes[i-1],end=routeTimes[i];
   while(index<intervals.length&&intervals[index].end<=start)index++;
   const interval=intervals[index];
   if(!a.route[i].breakBefore&&interval&&start>=interval.start&&end<=interval.end)a.route[i].activity=kind;
  }
 }
 // The transit is observed in raw GPS speed + IMU, even where position
 // accuracy rejects a fix. Only matching OSM geometry may draw the missing
 // position segment; no estimated coordinates or distance are introduced.
 for(let i=1;i<a.route.length;i++){
  const start=routeTimes[i-1],end=routeTimes[i];
  if(cables.some(c=>start>=c.start&&end<=c.end)){
   a.route[i].activity='lift';a.route[i].cableTransit=true;
  }
 }
 // The last GPS fix at a station can precede departure by many seconds,
 // or arrive only after alighting. Permit a MAP-ONLY station extension
 // with continuous quiet IMU and no recording boundary. The OSM matcher
 // still needs an observed endpoint near the actual mapped terminal.
 for(let i=1;i<a.route.length;i++){
  const p=a.route[i],start=routeTimes[i-1],end=routeTimes[i];
  if(p.activity==='ski'||p.cableTransit||end-start<=0||end-start>120000||
     !cables.some(c=>(start<c.start&&c.start<=end&&end<=c.end)||(c.start<=start&&start<=c.end&&c.end<end)))continue;
  if(runEvents.some(e=>'label' in e&&e.t>start&&e.t<=end&&(['pause','resume','page_hidden','page_visible','recording_recovered','stop','start'].includes(e.label)||e.label.startsWith('gps_error_'))))continue;
  const bins=imuPoints.filter(p=>p.t>=start&&p.t<=end);
  if(bins.length<(end-start)/80||!bins.length||bins[0].t-start>500||end-bins.at(-1)!.t>500||
     bins.some((p,j)=>j>0&&p.t-bins[j-1].t>500))continue;
  const rms=(f:(p:ImuPoint)=>number)=>Math.sqrt(bins.reduce((n,p)=>n+f(p)**2,0)/bins.length);
  if(rms(p=>p.yaw)<=15&&rms(p=>p.horizontal)<=1.1)p.mapLiftContinuation=true;
 }
 // A paired page-hidden/page-visible event can explain a missing route
 // when the user changes apps. Do not equate manual pauses, recovery or a
 // general GPS outage with a background lift ride. OSM must independently
 // verify both endpoints before drawing anything.
 const backgrounds:LiftInterval[]=[];let hidden:number|null=null;
 for(const e of runEvents){
  if(!('label' in e))continue;
  if(e.label==='page_hidden')hidden??=e.t;
  else if(e.label==='page_visible'){if(hidden!==null&&e.t>hidden)backgrounds.push({start:hidden,end:e.t});hidden=null;}
  else if(['pause','resume','start','stop','recording_recovered'].includes(e.label))hidden=null;
 }
 for(let i=1,j=0;i<a.route.length&&j<backgrounds.length;i++){
  const start=routeTimes[i-1],end=routeTimes[i];
  while(j<backgrounds.length&&backgrounds[j].end<start)j++;
  const b=backgrounds[j];
  if(b&&a.route[i].breakBefore&&end-start>=20000&&end-start<=1200000&&
     start<=b.start+5000&&b.start-start<=20000&&end>=b.end&&end-b.end<=30000)
   a.route[i].backgroundLiftFromMs=start;
 }
 // A GPS-only discontinuity is eligible for map reconstruction, but not
 // a manual pause, app lifecycle interruption or session recovery.
 // The matcher must still establish measured lift anchors on both sides.
 const barriers=runEvents.filter(e=>'label' in e&&['pause','resume','start','stop','recording_recovered','page_hidden','page_visible'].includes(e.label)).map(e=>'label' in e?e.t:0);
 for(let i=1,j=0;i<a.route.length;i++){
  const start=routeTimes[i-1],end=routeTimes[i],p=a.route[i];
  while(j<barriers.length&&barriers[j]<=start)j++;
  if(!p.cableTransit&&p.breakBefore&&end>start&&end-start<=180000&&(j===barriers.length||barriers[j]>end))
   p.mapLiftGapFromMs=start;
 }
 // Carry the map color through brief joins between classified ski edges.
 // These joins contribute no additional ski time or measured distance.
 let skiEdge=-1;
 for(let i=1;i<a.route.length;i++){
  const point=a.route[i];
  if((point.breakBefore&&!point.estimatedBefore)||point.activity==='lift')skiEdge=-1;
  if(point.activity!=='ski')continue;
  if(skiEdge>=0&&i>skiEdge+1){
   const seconds=(routeTimes[i-1]-routeTimes[skiEdge])/1000;
   const start=a.route[skiEdge],end=a.route[i-1];
   const meters=haversine({latitude:start.lat,longitude:start.lon},{latitude:end.lat,longitude:end.lon});
   if(seconds>0&&seconds<=20&&meters>=seconds*.5){
    for(let j=skiEdge+1;j<i;j++)a.route[j].activity='ski';
   }
  }
  skiEdge=i;
 }
 a.turnAnalysis=detectGpsTurns(turnFixes);
 // Map cleanup can veto a compact GPS cluster when sustained IMU motion
 // supports real movement. Missing IMU is not treated as stillness.
 let imuIndex=0;
 for(let i=1;i<a.route.length;i++){
  const from=routeTimes[i-1],to=routeTimes[i];
  while(imuIndex<imuPoints.length&&imuPoints[imuIndex].t<from)imuIndex++;
  let n=0,strong=0;
  while(imuIndex<imuPoints.length&&imuPoints[imuIndex].t<to){
   const p=imuPoints[imuIndex++];n++;
   if(p.horizontal>=2.5&&p.gyro>=40)strong++;
  }
  if(to-from<=5000&&n>=Math.max(3,(to-from)/100))a.route[i].strongMotion=strong/n>=.5;
 }
 a.imuTurns=detectImuTurns(imuPoints,a.speed,a.runAnalysis.runs,turnFixes);
 return a;
}
