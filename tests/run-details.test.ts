import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runSpeedDetails} from '../src/analytics/runDetails.ts';
const run={startMs:1000,endMs:15000,distanceM:200,dropM:80,endReason:'ascent' as const};
test('per-descent speed excludes other runs, unobserved gaps and isolated peaks',()=>{
 const points=[{t:0,y:120},{t:1000,y:20},{t:2000,y:30},{t:3000,y:120},{t:4000,y:30},{t:12000,y:40,breakBefore:true},{t:13000,y:40},{t:16000,y:140}];
 const d=runSpeedDetails(run,points);
 assert.equal(d.top,40);assert.equal(d.observedMs,4000);assert.equal(d.values.length,6);
 assert.equal(d.average,(25+75+75+40)/4);
});
test('no measured speed is null, not zero',()=>{const d=runSpeedDetails(run,[]);assert.equal(d.top,null);assert.equal(d.average,null);assert.equal(d.observedMs,0)});
