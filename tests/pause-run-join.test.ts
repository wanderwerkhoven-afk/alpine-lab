import test from 'node:test';
import assert from 'node:assert/strict';
import {mergePausedRuns,type RecoveryFix} from '../src/analytics/skiRecovery.ts';
import {runDurationMs,runContains,type RunAnalysis} from '../src/analytics/runs.ts';
import {runSpeedDetails} from '../src/analytics/runDetails.ts';
import type {ActivityDuration} from '../src/analytics/activity.ts';
const run=(startMs:number,endMs:number)=>({startMs,endMs,distanceM:1000,dropM:150,endReason:'ascent' as const});
const result:RunAnalysis={runs:[run(0,60000),run(180000,240000)],count:2,incomplete:false};
const pause={start:70000,end:170000};
const activity:ActivityDuration={skiMs:120000,liftMs:0,stillMs:0,unknownMs:120000,liftIntervals:[],skiIntervals:[],stillIntervals:[]};
function fixes(relocation=0,rise=0):RecoveryFix[]{
 return [65000,66000,67000,68000,69000,170000,171000,172000,173000,174000].map(t=>({breakBefore:t===170000,position:{kind:'gps',sessionId:'synthetic',elapsedMs:t,timestampMs:t,fixTimestampMs:t,latitude:47+(t>=170000?relocation:0),longitude:13,accuracyM:5,altitudeM:1500+(t>=170000?rise:0),altitudeAccuracyM:4,speedMps:0,headingDeg:null,quality:'accepted'}}));
}
test('same-place pause joins fragments, sums observed metrics and excludes unmeasured duration',()=>{
 const joined=mergePausedRuns(result,activity,fixes(),[pause]);
 assert.equal(joined.count,1);
 const r=joined.runs[0];
 assert.equal(r.distanceM,2000);assert.equal(r.dropM,300);
 assert.equal(runDurationMs(r),120000);
 assert.ok(runContains(r,0,50000));assert.ok(!runContains(r,80000));assert.ok(!runContains(r,50000,190000));
 const details=runSpeedDetails(r,[{t:59000,y:10},{t:60000,y:10},{t:120000,y:120},{t:180000,y:20},{t:181000,y:20}]);
 assert.equal(details.top,20);assert.equal(details.observedMs,2000);assert.equal(details.average,15);assert.equal(details.values.length,4);assert.ok(details.values[2].breakBefore);
});
test('lift, relocation, height difference or insufficient GPS prevent a join',()=>{
 for(const f of [fixes(.001),fixes(0,30),fixes().slice(0,5),fixes().map(f=>({...f,position:{...f.position,accuracyM:40}}))])
  assert.equal(mergePausedRuns(result,activity,f,[pause]).count,2);
 assert.equal(mergePausedRuns(result,{...activity,liftIntervals:[{start:90000,end:95000}]},fixes(),[pause]).count,2);
 assert.equal(mergePausedRuns(result,activity,fixes(),[]).count,2);
 assert.equal(mergePausedRuns(result,activity,fixes(),[{...pause,open:true}]).count,2);
});
