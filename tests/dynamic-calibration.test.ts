import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DynamicCalibration,DYNAMIC_MARKER,offlineRestCorrection,type RestReference} from '../src/physics/dynamicCalibration.ts';
import {G0} from '../src/physics/metrics.ts';
import {toCSV} from '../src/storage/export.ts';
import type {Motion,Position,Sample} from '../src/sensors/types.ts';

const motion=(t:number,moving=false):Motion=>({sessionId:'test',timestampMs:100000+t,elapsedMs:t,kind:'motion',gravity:{x:0,y:-G0,z:0},linear:{x:moving?3:.1,y:0,z:0},rotation:{alpha:moving?40:1,beta:0,gamma:0},intervalMs:20,deltaMs:20,gLoad:1,phase:'tracking'});
const gps=(t:number,speed:number|null=0):Position=>({sessionId:'test',timestampMs:100000+t,elapsedMs:t,kind:'gps',latitude:47,longitude:10,accuracyM:5,altitudeM:1000,altitudeAccuracyM:5,speedMps:speed,headingDeg:null,fixTimestampMs:100000+t,quality:'accepted'});
function feed(d:DynamicCalibration,from:number,to:number,moving=false,speed:number|null=0,withGps=true){
 const results:RestReference[]=[];
 for(let t=from;t<=to;t+=20){
  if(withGps&&t%1000===0)d.gpsUpdate(gps(t,speed));
  const result=d.update(motion(t,moving));if(result)results.push(result);
 }
 return results;
}
test('initial stop is not counted twice; each new qualified stop captures one reference',()=>{
 const d=new DynamicCalibration();
 assert.equal(feed(d,0,8000).length,0);
 feed(d,8020,10000,true,8);
 const first=feed(d,10020,24000);
 assert.equal(first.length,1);assert.ok(first[0].windowEndMs!-first[0].windowStartMs!>=5000);
 feed(d,24020,26000,true,5);
 assert.equal(feed(d,26020,35000).length,1);
});
test('constant speed, missing speed, and absent GPS cannot be calibrated as rest',()=>{
 for(const [speed,withGps] of [[5,true],[null,true],[0,false]] as const){
  const d=new DynamicCalibration();feed(d,0,2000,true,8);
  assert.equal(feed(d,2020,16000,false,speed,withGps).length,0);
 }
});
test('motion, GPS rejection, interruption and missing sensors split rest windows',()=>{
 const d=new DynamicCalibration();feed(d,0,2000,true,8);
 assert.equal(feed(d,2020,5000).length,0);
 d.gpsUpdate({...gps(5020),quality:'poor_accuracy'});d.update(motion(5020));
 assert.equal(feed(d,5040,8000).length,0);
 d.update({...motion(8020),rotation:{alpha:null,beta:null,gamma:null}});
 assert.equal(feed(d,8040,10000).length,0);
 d.reset();
 assert.equal(feed(d,10020,18000).length,0);
});
test('isolated fast reading is not itself a rest reference; stale GPS cannot finish a candidate',()=>{
 const d=new DynamicCalibration();d.gpsUpdate(gps(0,8));d.update(motion(0));d.gpsUpdate(gps(1000));
 assert.equal(feed(d,1000,9000,false,0,false).length,0);
});
const marker=(t:number,label:string):Sample=>({kind:'marker',sessionId:'test',elapsedMs:t,timestampMs:100000+t,label});
const ref=(t:number,bias:number):RestReference=>({state:'complete',sampleCount:250,elapsedMs:t,windowStartMs:t-5000,windowEndMs:t,gravity:{x:0,y:-G0,z:0},linearBias:{x:bias,y:0,z:0},rotationBias:{alpha:bias,beta:0,gamma:0},gMean:1,gStd:0,linearRms:.1,gyroRms:1});
test('offline bias interpolation modifies only separate derived output and never bridges a gap',()=>{
 const initial=marker(100,'calibration_result:'+JSON.stringify(ref(100,0)));
 const later=marker(10100,DYNAMIC_MARKER+JSON.stringify(ref(10100,.2)));
 const rows:Sample[]=[initial];for(let t=100;t<=11000;t+=100)rows.push(motion(t));
 const middle=rows.find(s=>s.kind==='motion'&&s.elapsedMs===3800) as Motion;
 const afterGap=motion(13000);
 rows.push(later,marker(12000,'motion_gap_ms_2000'),afterGap);
 const c=offlineRestCorrection(rows);
 assert.equal(c.get(middle)?.method,'rest-bias-interpolated');
 assert.ok(Math.abs(c.get(middle)!.linear.x!)<.01);
 assert.equal(middle.linear.x,.1);
 assert.equal(c.get(afterGap),undefined);
 assert.ok(toCSV(rows).includes('rest_corrected_linear_x_mps2'));
 assert.ok(toCSV(rows).includes('rest-bias-interpolated'));
});
test('after interrupted or timed-out initial calibration, fresh GPS-confirmed rest can recover without new movement',()=>{
 const d=new DynamicCalibration();d.reset(false);
 assert.equal(feed(d,0,8000,false,5).length,0);
 assert.equal(feed(d,8020,18000,false,0).length,1);
 assert.equal(feed(d,18020,26000,false,0).length,0);
});
test('recovery can qualify a shorter stable GPS-confirmed stop without lowering regular reference requirement',()=>{
 const d=new DynamicCalibration();d.reset(false);
 assert.equal(feed(d,0,3500,false,5).length,0);
 const result=feed(d,3520,8500,false,0);
 assert.equal(result.length,1);
 assert.ok(result[0].windowEndMs!-result[0].windowStartMs!>=3500);
 assert.ok(result[0].windowEndMs!-result[0].windowStartMs!<5000);
});
