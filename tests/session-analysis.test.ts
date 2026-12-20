import {test} from 'node:test';
import assert from 'node:assert/strict';
import {adventureDuration} from '../src/analytics/adventure.ts';
import {analyzeSession} from '../src/analytics/session.ts';
import type {Position,Sample,Session} from '../src/sensors/types.ts';
const session:Session={id:'test',startedAt:1000,endedAt:20000,status:'stopped',motionEnabled:true,gpsEnabled:true};
const pos=(t:number,latitude:number,altitudeM:number,quality:Position['quality']='accepted'):Position=>({kind:'gps',sessionId:'test',timestampMs:1000+t,elapsedMs:t,fixTimestampMs:1000+t,latitude,longitude:10,accuracyM:5,altitudeM,altitudeAccuracyM:5,speedMps:10,headingDeg:null,quality});
test('empty samples do not invent values',()=>{const a=analyzeSession(session,[]);assert.equal(a.distanceM,null);assert.equal(a.speedMax,null);assert.equal(a.gMax,null);assert.equal(a.descentM,null)});
test('accepted GPS segments produce estimates; rejected data and pauses are excluded',()=>{const samples:Sample[]=[pos(0,47,2100),pos(1000,47.0001,2090),pos(2000,48,1000,'poor_accuracy'),{kind:'marker',sessionId:'test',timestampMs:4000,elapsedMs:3000,label:'pause'},{kind:'marker',sessionId:'test',timestampMs:8000,elapsedMs:7000,label:'resume'},pos(8000,47.0002,2000),pos(9000,47.0003,1995)];let a=analyzeSession(session,samples);assert.equal(a.gpsRejected,1);assert.equal(a.gpsAccepted,4);assert.ok(a.distanceM!==null&&a.distanceM>20&&a.distanceM<24);assert.equal(a.descentM,15);assert.equal(a.speedMax,36);assert.equal(a.pausedMs,4000);assert.equal(a.route[2].breakBefore,true);assert.equal(a.distanceTrend.at(-1)?.y,a.distanceM);assert.equal(a.distanceTrend[2].breakBefore,true);assert.equal(a.descentEvents.reduce((sum,p)=>sum+p.y,0),a.descentM);});
test('invalid altitude accuracy produces no descent or altitude chart',()=>{let a=analyzeSession(session,[{...pos(0,47,2100),altitudeAccuracyM:null},{...pos(1000,47.0001,2090),altitudeAccuracyM:20}]);assert.equal(a.descentM,null);assert.equal(a.altitude.length,0);assert.equal(a.descentEvents.length,0);});
test('motion gaps are not connected and null readings are omitted',()=>{const motion=(t:number,gLoad:number|null):Sample=>({kind:'motion',sessionId:'test',timestampMs:1000+t,elapsedMs:t,linear:{x:null,y:null,z:null},gravity:{x:null,y:null,z:null},rotation:{alpha:null,beta:null,gamma:null},intervalMs:null,deltaMs:null,gLoad});const a=analyzeSession(session,[motion(0,1.1),motion(100,null),motion(200,2.1),motion(1000,1.4)]);assert.equal(a.gMax,2.1);assert.equal(a.load.length,3);assert.equal(a.load[1].breakBefore,true);assert.equal(a.load[2].breakBefore,true);});
test('pause reason markers update the active pause and never invent a reason',()=>{
 const marker=(t:number,label:string):Sample=>({kind:'marker',sessionId:'test',timestampMs:1000+t,elapsedMs:t,label});
 const a=analyzeSession(session,[marker(0,'start'),marker(1000,'pause'),marker(1000,'pause_reason:"Koffiepauze"'),marker(1000,'pause_reason:"Lunchpauze"'),marker(5000,'resume'),marker(6000,'pause'),marker(6000,'pause_reason:""'),marker(7000,'stop')]);
 assert.deepEqual(a.pauseReasons,[{t:1000,reason:'Lunchpauze'}]);
 assert.equal(a.pausedMs,4000);
 assert.deepEqual(a.pauseIntervals,[{start:1000,end:5000}]);
 assert.equal(a.elapsedMs,6000);
 assert.deepEqual(adventureDuration(a),{elapsed:2000,unknown:2000});
});
test('short GPS gaps get a visual bridge while pauses and longer gaps stay open',()=>{
 const rows:Sample[]=[pos(0,47,2100),pos(17000,47.001,2080),
  {kind:'marker',sessionId:'test',timestampMs:19000,elapsedMs:18000,label:'pause'},
  {kind:'marker',sessionId:'test',timestampMs:23000,elapsedMs:22000,label:'resume'},
  pos(24000,47.002,2070),pos(45000,47.003,2060)];
 const a=analyzeSession({...session,endedAt:46000},rows);
 assert.equal(a.route[1].estimatedBefore,true);
 assert.equal(a.route[1].breakBefore,true);
 assert.equal(a.route[2].estimatedBefore,undefined);
 assert.equal(a.route[3].estimatedBefore,undefined);
 assert.equal(a.distanceM,null);
});
test('a short GPS position jump can be bridged on a lift without counting its distance',()=>{
 const a=analyzeSession(session,[pos(0,47,2100),pos(1000,47.001,2090)]);
 assert.equal(a.route[1].breakBefore,true);
 assert.equal(a.route[1].liftGapCandidate,true);
 assert.equal(a.route[1].estimatedBefore,undefined);
 assert.equal(a.distanceM,null);
});

test('duplicate pause markers and unfinished pauses use the observed timeline only',()=>{
 const marker=(t:number,label:string):Sample=>({kind:'marker',sessionId:'test',timestampMs:1000+t,elapsedMs:t,label});
 const a=analyzeSession({...session,status:'paused'},[marker(0,'start'),marker(1000,'pause'),marker(1500,'pause'),marker(3000,'pause_reason:"Koffie"')]);
 assert.deepEqual(a.pauseIntervals,[{start:1000,end:3000,open:true}]);
 assert.equal(a.pausedMs,2000);
 assert.deepEqual(adventureDuration(a),{elapsed:1000,unknown:1000});
});
test('net adventure duration preserves truly unknown time and classified durations',()=>{
 const a=analyzeSession(session,[]);
 assert.deepEqual(adventureDuration({...a,elapsedMs:10000,pausedMs:3000,activity:{...a.activity,skiMs:2000,liftMs:3000,stillMs:1000,unknownMs:4000}}),{elapsed:7000,unknown:1000});
 assert.deepEqual(adventureDuration({...a,elapsedMs:10000,pausedMs:null,activity:{...a.activity,unknownMs:10000}}),{elapsed:10000,unknown:10000});
});

test('terminal pause of at most ten minutes is trimmed from analysis, not raw markers',()=>{
 const marker=(t:number,label:string):Sample=>({kind:'marker',sessionId:'test',timestampMs:1000+t,elapsedMs:t,label});
 for(const delay of [0,1000,600000]){
  const rows=[marker(0,'start'),marker(10000,'pause'),marker(10000,'pause_reason:"Koffie"'),marker(10000+delay,'stop')];
  const snapshot=structuredClone(rows);
  const a=analyzeSession(session,rows);
  assert.equal(a.elapsedMs,10000);
  assert.equal(a.pausedMs,0);
  assert.deepEqual(a.pauseIntervals,[]);
  assert.deepEqual(a.pauseReasons,[]);
  assert.deepEqual(adventureDuration(a),{elapsed:10000,unknown:10000});
  assert.deepEqual(rows,snapshot);
 }
});
test('long terminal pause, resumed pause and interrupted recording remain visible',()=>{
 const marker=(t:number,label:string):Sample=>({kind:'marker',sessionId:'test',timestampMs:1000+t,elapsedMs:t,label});
 const start=marker(0,'start'),pause=marker(10000,'pause');
 const long=analyzeSession(session,[start,pause,marker(610001,'stop')]);
 assert.equal(long.elapsedMs,610001);assert.equal(long.pausedMs,600001);
 assert.deepEqual(long.pauseIntervals,[{start:10000,end:610001}]);
 const resumed=analyzeSession(session,[start,pause,marker(20000,'resume'),marker(21000,'stop')]);
 assert.equal(resumed.elapsedMs,21000);assert.equal(resumed.pausedMs,10000);
 assert.deepEqual(resumed.pauseIntervals,[{start:10000,end:20000}]);
 const interrupted=analyzeSession({...session,status:'interrupted'},[start,pause,marker(20000,'recording_recovered')]);
 assert.equal(interrupted.elapsedMs,20000);assert.equal(interrupted.pausedMs,10000);
 assert.deepEqual(interrupted.pauseIntervals,[{start:10000,end:20000,open:true}]);
});
