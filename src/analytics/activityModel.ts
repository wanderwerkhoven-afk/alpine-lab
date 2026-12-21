import type {ActivityDuration,LiftInterval} from './activity.ts';
import type {ImuPoint} from './imuTurns.ts';
import type {RecoveryFix} from './skiRecovery.ts';
import {ACTIVITY_MODEL} from './activityModelWeights.ts';

// Offline, fixed non-overlapping windows; never classify unobserved time.
export const MODEL_WINDOW_MS=12000;
export const MODEL_CLASSES=['ski','lift','still'] as const;
export type ModelClass=typeof MODEL_CLASSES[number];
export const MODEL_FEATURES=['speedMedianMps','speedMadMps','verticalMps','logYawRms','logHorizontalRms','gDeviationP90'] as const;
export type ModelFeatures=number[];
export type ModelWindow=LiftInterval&{features:ModelFeatures;baseline:ModelClass|null};
export type ModelPrediction=ModelWindow&{scores:Record<ModelClass,number>;candidate:ModelClass|null;label:ModelClass|null};
export type ActivityModelAnalysis={version:string;windowMs:number;windows:ModelPrediction[];coveredMs:number;confidentMs:number;agreeMs:number;comparedMs:number;noBaselineConsensusMs:number};
const med=(v:number[])=>{const s=[...v].sort((a,b)=>a-b),mid=Math.floor(s.length/2);return s.length%2?s[mid]:(s[mid-1]+s[mid])/2;};
const rms=(v:number[])=>Math.sqrt(v.reduce((a,b)=>a+b*b,0)/v.length);
const overlap=(a:LiftInterval,b:LiftInterval)=>Math.max(0,Math.min(a.end,b.end)-Math.max(a.start,b.start));
const baseline=(a:ActivityDuration,w:LiftInterval):ModelClass|null=>{
 const labels:Record<ModelClass,LiftInterval[]>={ski:a.skiIntervals,lift:a.liftIntervals,still:a.stillIntervals};
 return MODEL_CLASSES.find(k=>labels[k].reduce((n,i)=>n+overlap(i,w),0)>=(w.end-w.start)*.9)??null;
};
export function extractActivityWindows(fixes:readonly RecoveryFix[],imu:readonly ImuPoint[],elapsedMs:number,pauses:readonly LiftInterval[],a:ActivityDuration):ModelWindow[]{
 const out:ModelWindow[]=[];let gi=0,mi=0;
 // Input is sorted by the session pipeline. Iterate the observed time range,
 // not raw sensor frequency, and advance pointers once.
 for(let start=0;start+MODEL_WINDOW_MS<=elapsedMs;start+=MODEL_WINDOW_MS){
  const end=start+MODEL_WINDOW_MS,w={start,end};
  while(gi<fixes.length&&fixes[gi].position.elapsedMs<start)gi++;
  while(mi<imu.length&&imu[mi].t<start)mi++;
  let gj=gi,mj=mi;
  while(gj<fixes.length&&fixes[gj].position.elapsedMs<end)gj++;
  while(mj<imu.length&&imu[mj].t<end)mj++;
  if(pauses.some(p=>overlap(p,w)>0))continue;
  const g=fixes.slice(gi,gj),m=imu.slice(mi,mj);
  if(g.length<9||new Set(m.map(x=>Math.floor(x.t/50))).size<168)continue; // 75% of 1 Hz / 70% of 20 Hz
  if(g[0].position.elapsedMs-start>2000||end-g.at(-1)!.position.elapsedMs>2000||
    m[0].t-start>500||end-m.at(-1)!.t>500)continue;
  if(g.some((x,i)=>i>0&&(x.breakBefore||x.position.elapsedMs-g[i-1].position.elapsedMs>2500||x.position.elapsedMs<=g[i-1].position.elapsedMs))||
     m.some((x,i)=>i>0&&(x.breakBefore||x.t-m[i-1].t>500||x.t<=m[i-1].t)))continue;
  if(g.some(({position:p})=>!['accepted','poor_accuracy'].includes(p.quality??'')||
    !Number.isFinite(p.accuracyM)||p.accuracyM<0||p.accuracyM>45||p.altitudeAccuracyM===null||!Number.isFinite(p.altitudeAccuracyM)||p.altitudeAccuracyM<0||p.altitudeAccuracyM>15||
    !Number.isFinite(p.altitudeM)||!Number.isFinite(p.speedMps)||p.speedMps!<0||p.speedMps!>60))continue;
  if(m.some(p=>![p.yaw,p.horizontal,p.g,p.meanG??p.g].every(Number.isFinite)||p.horizontal<0||p.g<.25||p.g>20))continue;
  const ps=g.map(f=>f.position),v=ps.map(p=>p.speedMps!),z=ps.map(p=>p.altitudeM!),t=ps.map(p=>p.elapsedMs),speed=med(v);
  const dt=(med(t.slice(-3))-med(t.slice(0,3)))/1000;
  if(dt<=0)continue;
  const dev=m.map(p=>Math.abs((p.meanG??p.g)-1)).sort((a,b)=>a-b);
  const features=[speed,med(v.map(x=>Math.abs(x-speed))),(med(z.slice(-3))-med(z.slice(0,3)))/dt,
   Math.log1p(rms(m.map(p=>p.yaw))),Math.log1p(rms(m.map(p=>p.horizontal))),dev[Math.floor(.9*(dev.length-1))]];
  if(features.every(Number.isFinite))out.push({...w,features,baseline:baseline(a,w)});
 }
 return out;
}
/** Uncalibrated softmax scores, not calibrated posterior probabilities.
 * Physics vetoes and abstention protect the shadow experiment. */
export function scoreActivity(features:ModelFeatures,model=ACTIVITY_MODEL):Record<ModelClass,number>|null{
 if(features.length!==MODEL_FEATURES.length||!features.every(Number.isFinite))return null;
 const x=features.map((v,i)=>(v-model.mean[i])/model.scale[i]);
 const logits=model.weights.map((row,k)=>row.reduce((n,w,i)=>n+w*x[i],model.bias[k]));
 const max=Math.max(...logits),exp=logits.map(v=>Math.exp(v-max)),sum=exp.reduce((n,v)=>n+v,0);
 return Object.fromEntries(MODEL_CLASSES.map((k,i)=>[k,exp[i]/sum])) as Record<ModelClass,number>;
}
export function activityCandidate(features:ModelFeatures,scores:Record<ModelClass,number>):ModelClass|null{
 const k=MODEL_CLASSES.reduce((best,c)=>scores[c]>scores[best]?c:best);
 const [speed,,vertical]=features;
 if(scores[k]<.8)return null;
 if(k==='ski'&&(speed<1.2||vertical>.4)||k==='lift'&&(speed<.8||vertical<-.4)||k==='still'&&(speed>.8||Math.abs(vertical)>.35))return null;
 return k;
}
export function predictActivityWindows(windows:readonly ModelWindow[]):ActivityModelAnalysis{
 const scored=windows.flatMap(w=>{const scores=scoreActivity(w.features);return scores?[{...w,scores,candidate:activityCandidate(w.features,scores),label:null as ModelClass|null}]:[];});
 // A candidate must persist into a directly adjacent window; no bridging.
 for(let i=0;i<scored.length;i++){
  const w=scored[i],p=scored[i-1],q=scored[i+1];
  if(w.candidate&&((p?.end===w.start&&p.candidate===w.candidate)||(q?.start===w.end&&q.candidate===w.candidate)))w.label=w.candidate;
 }
 const count=(pred:(w:ModelPrediction)=>boolean)=>scored.filter(pred).length*MODEL_WINDOW_MS;
 return {version:ACTIVITY_MODEL.version,windowMs:MODEL_WINDOW_MS,windows:scored,coveredMs:scored.length*MODEL_WINDOW_MS,
  confidentMs:count(w=>w.label!==null),comparedMs:count(w=>w.label!==null&&w.baseline!==null),agreeMs:count(w=>w.label!==null&&w.baseline===w.label),noBaselineConsensusMs:count(w=>w.label!==null&&w.baseline===null)};
}
