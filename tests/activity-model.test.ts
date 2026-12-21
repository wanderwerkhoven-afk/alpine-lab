import test from 'node:test';
import assert from 'node:assert/strict';
import {extractActivityWindows,predictActivityWindows,scoreActivity,activityCandidate,MODEL_WINDOW_MS,type ModelWindow} from '../src/analytics/activityModel.ts';
import type {RecoveryFix} from '../src/analytics/skiRecovery.ts';
import type {ImuPoint} from '../src/analytics/imuTurns.ts';
import type {ActivityDuration} from '../src/analytics/activity.ts';
const a:ActivityDuration={skiMs:24000,liftMs:0,stillMs:0,unknownMs:0,skiIntervals:[{start:0,end:24000}],liftIntervals:[],stillIntervals:[]};
const gps=():RecoveryFix[]=>Array.from({length:24},(_,i)=>({breakBefore:i===0,position:{kind:'gps',sessionId:'synthetic',elapsedMs:i*1000,timestampMs:i*1000,fixTimestampMs:i*1000,latitude:47,longitude:13,accuracyM:5,altitudeM:1500-i*2,altitudeAccuracyM:4,speedMps:7,headingDeg:null,quality:'accepted'}}));
const imu=():ImuPoint[]=>Array.from({length:480},(_,i)=>({t:i*50+25,yaw:45,gyro:50,horizontal:6,g:1.5,meanG:1.4,upright:1,breakBefore:i===0}));
test('features use physical units and valid non-overlapping measured windows',()=>{
 const w=extractActivityWindows(gps(),imu(),24000,[],a);
 assert.equal(w.length,2);
 assert.equal(w[0].features[0],7);assert.equal(w[0].features[2],-2);assert.equal(w[0].baseline,'ski');
 assert.equal(w[1].start,MODEL_WINDOW_MS);
});
test('pause, missing data, boundaries and invalid values never receive scores',()=>{
 assert.equal(extractActivityWindows(gps(),imu(),24000,[{start:1000,end:2000}],a).length,1);
 assert.equal(extractActivityWindows(gps(),[],24000,[],a).length,0);
 const m=imu();m[30].breakBefore=true;assert.equal(extractActivityWindows(gps(),m,24000,[],a).length,1);
 const g=gps();g[5].breakBefore=true;assert.equal(extractActivityWindows(g,imu(),24000,[],a).length,1);
 assert.equal(extractActivityWindows(gps().filter(f=>f.position.elapsedMs<5000||f.position.elapsedMs>=12000),imu(),24000,[],a).length,1);
 assert.equal(scoreActivity([NaN,0,0,0,0,0]),null);
});
test('representative synthetic scores normalize and physical contradictions abstain',()=>{
 const ski=[7,.6,-1.5,Math.log1p(45),Math.log1p(6),.5],lift=[3.7,.1,1.3,Math.log1p(4),Math.log1p(.5),.03],still=[.05,.05,0,Math.log1p(8),Math.log1p(.8),.04];
 for(const [x,k] of [[ski,'ski'],[lift,'lift'],[still,'still']] as const){
  const scores=scoreActivity([...x])!;assert.ok(Math.abs(Object.values(scores).reduce((a,b)=>a+b)-1)<1e-12);assert.equal(activityCandidate([...x],scores),k);
 }
 assert.equal(activityCandidate([0,0,0,0,0,0],{ski:.99,lift:.005,still:.005}),null);
 assert.equal(activityCandidate([3,0,-1,0,0,0],{ski:.005,lift:.99,still:.005}),null);
});
test('only consecutive consistent confident windows get an experimental label',()=>{
 const w:ModelWindow={start:0,end:12000,features:[7,.6,-1.5,Math.log1p(45),Math.log1p(6),.5],baseline:'ski'};
 assert.equal(predictActivityWindows([w]).confidentMs,0);
 assert.equal(predictActivityWindows([w,{...w,start:24000,end:36000}]).confidentMs,0);
 const p=predictActivityWindows([w,{...w,start:12000,end:24000}]);assert.equal(p.confidentMs,24000);assert.equal(p.agreeMs,24000);
});
