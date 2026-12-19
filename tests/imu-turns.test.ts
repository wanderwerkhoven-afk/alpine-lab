import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectTurnMotion,ImuBinner,detectImuTurns,measuredSpeedAt,headingSign,type ImuPoint} from '../src/analytics/imuTurns.ts';
import type {Motion,Position} from '../src/sensors/types.ts';
const motion:Motion={kind:'motion',sessionId:'test',timestampMs:0,elapsedMs:0,phase:'tracking',gLoad:1.2,linear:{x:6,y:0,z:0},gravity:{x:6,y:9.80665,z:0},rotation:{alpha:0,beta:0,gamma:-40},intervalMs:16.7,deltaMs:16.7};
const run={startMs:0,endMs:7000,distanceM:200,dropM:50,endReason:'ascent' as const};
const point=(t:number,yaw:number,other:Partial<ImuPoint>={}):ImuPoint=>({t,yaw,upright:1,gyro:Math.abs(yaw),horizontal:7,g:1.2,...other});
const points=Array.from({length:141},(_,i)=>{const t=i*50;return point(t,t>=500&&t<2500?-40:t>=3500&&t<5500?40:0);});
const speed=Array.from({length:8},(_,i)=>({t:i*1000,y:36}));
test('projects all three gyro axes onto gravity, corrects bias, rejects uncalibrated measurements',()=>{
 assert.equal(projectTurnMotion(motion)?.yaw,-40);
 assert.equal(projectTurnMotion(motion,{alpha:0,beta:0,gamma:-2})?.yaw,-38);
 const rotated={...motion,gravity:{x:6,y:0,z:9.80665},rotation:{alpha:-40,beta:0,gamma:0}};
 assert.equal(projectTurnMotion(rotated)?.yaw,-40);
 assert.equal(projectTurnMotion({...motion,phase:'unvalidated'}),null);
 assert.equal(projectTurnMotion({...motion,rotation:{alpha:null,beta:0,gamma:-40}}),null);
});
test('binner averages measured rotation and preserves G peak',()=>{
 const b=new ImuBinner();assert.equal(b.push(point(0,20)),null);b.push(point(17,40,{g:2}));b.push(point(34,30));
 const p=b.push(point(51,10));assert.equal(p?.yaw,30);assert.equal(p?.t,17);assert.equal(p?.g,2);assert.equal(b.flush()?.t,51);
});
test('alternating sustained turns produce independent directions and physically plausible estimated radii',()=>{
 const result=detectImuTurns(points,speed,[run],[]);
 assert.equal(result.turns.length,2);assert.deepEqual(result.turns.map(t=>t.direction),['right','left']);
 for(const t of result.turns){assert.ok(t.radiusM!==null&&t.radiusM>10&&t.radiusM<25);assert.ok(t.durationMs>1500);assert.ok(t.distanceM!==null&&Math.abs(t.distanceM-t.durationMs*speed[0].y/3600)<1e-8);assert.equal(t.quality,'speed-supported');}
 assert.equal(result.signSource,'prototype');assert.ok(result.available);
});
test('without speed, IMU candidates remain tentative and radius is unavailable',()=>{
 const result=detectImuTurns(points,[],[run],[]);
 assert.equal(result.turns.length,2);assert.ok(result.turns.every(t=>t.radiusM===null&&t.distanceM===null&&t.quality==='imu-only'));
 assert.equal(detectImuTurns(points,speed,[],[]).turns.length,0);
});
test('stationary or unstable phone and measurement gaps cannot fabricate turns or radius',()=>{
 assert.equal(detectImuTurns(points,speed.map(p=>({...p,y:0})),[run],[]).turns.length,0);
 assert.equal(detectImuTurns(points.map(p=>({...p,upright:.1})),speed,[run],[]).turns.length,0);
 assert.equal(detectImuTurns(points.map(p=>({...p,g:8})),speed,[run],[]).turns.length,0);
 assert.equal(measuredSpeedAt([{t:0,y:20},{t:1000,y:40,breakBefore:true}],500),null);
 assert.equal(measuredSpeedAt([{t:0,y:20},{t:5000,y:40}],2500),null);
 assert.equal(measuredSpeedAt([{t:0,y:20},{t:1000,y:40}],500),30/3.6);
});
test('direction sign independently compared to GPS heading with enough good fixes',()=>{
 const n=80,run={startMs:0,endMs:n*1000,distanceM:1000,dropM:300,endReason:'ascent' as const};
 let h=180;const fixes:Position[]=[],p:ImuPoint[]=[];
 for(let i=0;i<n;i++){
  const delta=i%4<2?25:-25;if(i>0)h=(h+delta+360)%360;
  fixes.push({kind:'gps',sessionId:'t',timestampMs:i*1000,elapsedMs:i*1000,fixTimestampMs:i*1000,latitude:47,longitude:10,accuracyM:3,altitudeM:1000,altitudeAccuracyM:3,speedMps:8,headingDeg:h,quality:'accepted'});
  if(i)for(let k=0;k<20;k++)p.push(point((i-1)*1000+k*50,-delta));
 }
 const result=headingSign(p,fixes,[run]);assert.equal(result.source,'gps-check');assert.equal(result.sign,-1);assert.ok(result.correlation!<-.9);
});
test('provisional projection retains raw unvalidated data, but cannot estimate a radius',()=>{
 const candidate=projectTurnMotion({...motion,phase:'unvalidated'},undefined,true);
 assert.equal(candidate?.provisional,true);
 assert.equal(projectTurnMotion({...motion,phase:'placement'},undefined,true),null);
 const result=detectImuTurns(points.map(p=>({...p,provisional:true})),speed,[run],[]);
 assert.equal(result.turns.length,2);
 assert.ok(result.turns.every(t=>t.provisional&&t.radiusM===null));
 assert.ok(result.provisionalMs!>0);
});
test('joint yaw and G detection rejects yaw-only candidates, tolerates one brief peak, and retains raw peak',()=>{
 assert.equal(detectImuTurns(points.map(p=>({...p,g:1,meanG:1})),speed,[run],[]).turns.length,0);
 const peak=points.map(p=>p.t===1500?{...p,g:10,meanG:1.2}:p);
 const result=detectImuTurns(peak,speed,[run],[]);
 assert.equal(result.turns.length,2);
 assert.equal(result.turns[0].peakG,10);
 assert.ok(result.turns[0].filteredPeakG<1.3);
});
test('binner marks explicit discontinuity even when a short gap is less than the time threshold',()=>{
 const b=new ImuBinner();
 b.push(point(0,20));assert.ok(b.boundary());
 b.push(point(40,20));assert.equal(b.flush()?.breakBefore,true);
});
test('same direction candidate sequence is reported, not silently deleted',()=>{
 const result=detectImuTurns(points.map(p=>({...p,yaw:Math.abs(p.yaw)})),speed,[run],[]);
 assert.equal(result.turns.length,2);
 assert.equal(result.sequenceWarnings,1);
 assert.equal(result.turns[1].sequenceWarning,true);
});
