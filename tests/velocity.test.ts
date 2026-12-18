import {test} from 'node:test';
import assert from 'node:assert/strict';
import {VelocityEngine} from '../src/physics/velocity.ts';
import {analyzeSession} from '../src/analytics/session.ts';
import {toCSV} from '../src/storage/export.ts';
import type {Position,Session} from '../src/sensors/types.ts';
const fix=(t:number,speedMps:number|null,other:Partial<Position>={}):Position=>({kind:'gps',sessionId:'test',timestampMs:10000+t,elapsedMs:t,fixTimestampMs:10000+t,latitude:47,longitude:10,accuracyM:3,altitudeM:null,altitudeAccuracyM:null,headingDeg:null,speedMps,quality:'accepted',...other});
test('system speed includes zero but requires the conservative GPS quality gate',()=>{
 const e=new VelocityEngine();assert.equal(e.update(fix(0,0)).reading?.mps,0);
 assert.equal(e.update(fix(1000,10,{quality:'poor_accuracy',accuracyM:80})).reading,null);
 assert.equal(e.update(fix(2000,10)).reading?.source,'system');
 assert.equal(e.current(17001),null);
});
test('no fabricated speed from missing and negative system values or GPS jitter',()=>{
 const e=new VelocityEngine();assert.equal(e.update(fix(0,null)).reading,null);assert.equal(e.update(fix(2000,-1,{latitude:47.000001})).reading,null);
});
test('qualified position fallback needs displacement beyond accuracy and adequate interval',()=>{
 const e=new VelocityEngine();e.update(fix(0,null));assert.equal(e.update(fix(1000,null,{latitude:47.0001})).reading,null);
 const p=e.update(fix(2000,null,{latitude:47.0002})).reading;assert.equal(p?.source,'position');assert.ok(p&&p.mps>10&&p.mps<12);
 e.update(fix(3000,null,{latitude:47.0003}));assert.equal(e.current(13000)?.source,'position');
 e.update(fix(4000,null,{latitude:47.0004}));assert.ok(e.peakMps!==null);
 assert.equal(e.update(fix(5000,8)).reading?.breakBefore,true);
});
test('isolated system spike is not a sustained record, duplicate cannot inflate peak',()=>{
 const e=new VelocityEngine();e.update(fix(0,10));assert.equal(e.peakMps,null);
 e.update(fix(1000,50));assert.equal(e.peakMps,10);
 assert.equal(e.update(fix(1000,50,{quality:'duplicate'})).ignored,true);
 e.update(fix(2000,10));assert.equal(e.peakMps,10);
 e.reset();e.update(fix(3000,40));assert.equal(e.peakMps,10);
});
test('stale measurements and interruptions never bridge speed history',()=>{
 const e=new VelocityEngine();e.update(fix(0,15));assert.equal(e.update(fix(1000,20,{quality:'stale'})).reading,null);
 assert.equal(e.update(fix(2000,20)).reading?.breakBefore,true);assert.equal(e.peakMps,null);
});
test('old sessions reject speed from uncertain fixes, raw CSV stays raw',()=>{
 const session:Session={id:'test',startedAt:10000,endedAt:12000,status:'stopped',motionEnabled:true,gpsEnabled:true};
 const rows=[fix(0,10,{quality:'poor_accuracy',accuracyM:100}),fix(1000,10,{quality:'poor_accuracy',accuracyM:100})];
 const a=analyzeSession(session,rows);assert.equal(a.gpsRejected,2);assert.equal(a.route.length,0);assert.equal(a.speedMax,null);assert.equal(a.speedSources.system,0);
 const csv=toCSV([{...rows[0],estimatedSpeedMps:9,speedSource:'system'}]);assert.match(csv,/speed_mps.*estimated_speed_mps,speed_source/);assert.match(csv,/"9","system"/);
});

test('sustained false speed at weak GPS fix cannot inflate a valid ski record',()=>{
 const e=new VelocityEngine();
 e.update(fix(0,16.6));e.update(fix(1000,16.6));
 for(let t=2000;t<12000;t+=1000)assert.equal(e.update(fix(t,37.16,{accuracyM:24})).reading,null);
 assert.equal(e.peakMps,16.6);assert.equal(e.update(fix(12000,16)).reading?.breakBefore,true);
});
