import type {Vec,Motion,Calibration,Position} from '../sensors/types.ts';
import {G0} from './metrics.ts';
export type Vector = {x:number;y:number;z:number};
const complete=(v:Vec):v is Vector=>[v.x,v.y,v.z].every(n=>typeof n==='number'&&Number.isFinite(n));
const norm=(v:Vector)=>Math.hypot(v.x,v.y,v.z);
const dot=(a:Vector,b:Vector)=>a.x*b.x+a.y*b.y+a.z*b.z;
export function motionComponents(inclusive:Vec,linear:Vec):{vertical:number;horizontal:number;up:Vector}|null{
 if(!complete(inclusive)||!complete(linear))return null;
 const grav={x:inclusive.x-linear.x,y:inclusive.y-linear.y,z:inclusive.z-linear.z},n=norm(grav);
 // OS-provided gravity estimate; implausible magnitudes are not used.
 if(n<0.7*G0||n>1.3*G0)return null;
 const up={x:grav.x/n,y:grav.y/n,z:grav.z/n},vertical=dot(linear,up);
 return {vertical,horizontal:Math.sqrt(Math.max(0,norm(linear)**2-vertical**2)),up};
}
export function normalizeInterval(raw:number|null,meanMs:number|null):{ms:number|null;unit:'ms'|'s'|'unknown'}{
 if(raw===null||raw<=0||meanMs===null||meanMs<=0)return {ms:null,unit:'unknown'};
 if(Math.abs(raw-meanMs)/meanMs<0.3)return {ms:raw,unit:'ms'};
 if(Math.abs(raw*1000-meanMs)/meanMs<0.3)return {ms:raw*1000,unit:'s'};
 return {ms:null,unit:'unknown'};
}
// Causal first-order low pass. Reset at pauses/gaps; no phase-zero claim.
export function lowPass(previous:number|null,current:number|null,deltaMs:number|null,cutoffHz=6):number|null{
 if(current===null)return null;
 if(previous===null||deltaMs===null||deltaMs<=0||deltaMs>100)return current;
 return previous+(1-Math.exp(-2*Math.PI*cutoffHz*deltaMs/1000))*(current-previous);
}
export function calibrate(samples:Motion[],elapsedMs:number,minDurationMs=4500):Calibration{
 const fail=(reason:string):Calibration=>({state:'failed',reason,sampleCount:samples.length,elapsedMs});
 if(samples.length<100)return fail('Te weinig motion-metingen.');
 const duration=samples.at(-1)!.elapsedMs-samples[0].elapsedMs;
 if(duration<minDurationMs||samples.some((s,i)=>i>0&&s.elapsedMs-samples[i-1].elapsedMs>150))return fail('Rustvenster is te kort of bevat een meetgat.');
 const valid=samples.filter(s=>complete(s.gravity)&&complete(s.linear)&&[s.rotation.alpha,s.rotation.beta,s.rotation.gamma].every(v=>v!==null&&Number.isFinite(v)));
 if(valid.length<samples.length*.95)return fail('Ontbrekende acceleratie- of rotatiewaarden.');
 const avg=(values:number[])=>values.reduce((a,b)=>a+b,0)/values.length;
 const gravity=Object.fromEntries((['x','y','z'] as const).map(k=>[k,avg(valid.map(s=>s.gravity[k]!))])) as Vector;
 const linearBias=Object.fromEntries((['x','y','z'] as const).map(k=>[k,avg(valid.map(s=>s.linear[k]!))])) as Vector;
 const rotationBias=Object.fromEntries((['alpha','beta','gamma'] as const).map(k=>[k,avg(valid.map(s=>s.rotation[k]!))])) as {alpha:number;beta:number;gamma:number};
 const linearRms=Math.sqrt(avg(valid.map(s=>s.linear.x!**2+s.linear.y!**2+s.linear.z!**2)));
 const gyroRms=Math.sqrt(avg(valid.map(s=>s.rotation.alpha!**2+s.rotation.beta!**2+s.rotation.gamma!**2)));
 const gMean=avg(valid.map(s=>norm(s.gravity as Vector)/G0));
 const gStd=Math.sqrt(avg(valid.map(s=>(norm(s.gravity as Vector)/G0-gMean)**2)));
 // Conservative prototype thresholds, not a sensor certification.
 if(linearRms>0.6||gyroRms>8||gStd>0.05||Math.abs(gMean-1)>0.08)return fail('Te veel beweging tijdens de rustkalibratie.');
 if(Math.abs(gravity.y)<0.6*norm(gravity))return fail('De lange as van de telefoon lijkt niet voldoende verticaal.');
 return {state:'complete',sampleCount:valid.length,elapsedMs,windowStartMs:samples[0].elapsedMs,windowEndMs:samples.at(-1)!.elapsedMs,gravity,linearBias,rotationBias,gMean,gStd,linearRms,gyroRms};
}
export function gpsQuality(s:Position,previousFix:number|null):'accepted'|'stale'|'duplicate'|'out_of_order'|'poor_accuracy'{
 if(previousFix!==null&&s.fixTimestampMs===previousFix)return 'duplicate';
 if(previousFix!==null&&s.fixTimestampMs<previousFix)return 'out_of_order';
 const age=s.timestampMs-s.fixTimestampMs;
 if(!Number.isFinite(age)||age>5000||age< -1000)return 'stale';
 if(!Number.isFinite(s.accuracyM)||s.accuracyM<0||s.accuracyM>30)return 'poor_accuracy';
 return 'accepted';
}
