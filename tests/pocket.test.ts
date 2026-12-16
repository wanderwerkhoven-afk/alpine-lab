import {test} from 'node:test';
import assert from 'node:assert/strict';
import {G0} from '../src/physics/metrics.ts';
import {motionComponents,normalizeInterval,lowPass,calibrate,gpsQuality} from '../src/physics/pocket.ts';
import type {Motion,Position} from '../src/sensors/types.ts';
const sample=(i:number):Motion=>({sessionId:'test',timestampMs:100000+i*1000/60,elapsedMs:i*1000/60,kind:'motion',gravity:{x:0,y:G0,z:0},linear:{x:0,y:0,z:0},rotation:{alpha:0,beta:0,gamma:0},intervalMs:1000/60,deltaMs:1000/60,gLoad:1});
test('rest calibration works near 60 Hz with long axis vertical',()=>{
 const rows=Array.from({length:300},(_,i)=>sample(i));const result=calibrate(rows,5000);
 assert.equal(result.state,'complete');if(result.state==='complete'){assert.ok(Math.abs(result.gMean-1)<1e-10);assert.equal(result.linearRms,0);}
});
test('calibration rejects movement, horizontal placement and gaps',()=>{
 const rows=Array.from({length:300},(_,i)=>sample(i));
 assert.equal(calibrate(rows.map(s=>({...s,linear:{x:2,y:0,z:0}})),5000).state,'failed');
 assert.equal(calibrate(rows.map(s=>({...s,gravity:{x:G0,y:0,z:0}})),5000).state,'failed');
 assert.equal(calibrate(rows.filter((_,i)=>i<150||i>180),5000).state,'failed');
});
test('gravity-relative projection and invalid gravity',()=>{
 const c=motionComponents({x:3,y:G0+4,z:0},{x:3,y:4,z:0});
 assert.ok(c);assert.ok(Math.abs(c.vertical-4)<1e-10);assert.ok(Math.abs(c.horizontal-3)<1e-10);
 assert.equal(motionComponents({x:0,y:0,z:0},{x:0,y:0,z:0}),null);
});
test('iOS seconds and browser milliseconds are distinguished',()=>{
 assert.deepEqual(normalizeInterval(.016667,16.7),{ms:16.667,unit:'s'});
 assert.deepEqual(normalizeInterval(16.7,16.7),{ms:16.7,unit:'ms'});
 assert.deepEqual(normalizeInterval(1,16.7),{ms:null,unit:'unknown'});
});
test('causal filter smooths and resets after a gap',()=>{
 const v=lowPass(1,2,1000/60);assert.ok(v!==null&&v>1&&v<2);assert.equal(lowPass(v,2,200),2);assert.equal(lowPass(v,null,16),null);
});
test('GPS fixes classify stale, duplicate, poor accuracy and out-of-order',()=>{
 const s={...sample(0),kind:'gps',latitude:0,longitude:0,accuracyM:10,altitudeM:null,altitudeAccuracyM:null,speedMps:null,headingDeg:null,fixTimestampMs:100000} as Position;
 assert.equal(gpsQuality(s,null),'accepted');assert.equal(gpsQuality(s,100000),'duplicate');assert.equal(gpsQuality(s,100001),'out_of_order');assert.equal(gpsQuality({...s,accuracyM:50},null),'poor_accuracy');assert.equal(gpsQuality({...s,fixTimestampMs:90000},null),'stale');
});
