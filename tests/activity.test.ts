import {test} from 'node:test';
import assert from 'node:assert/strict';
import {activityDuration,type ActivityFix} from '../src/analytics/activity.ts';
import {analyzeSession} from '../src/analytics/session.ts';
import type {Position,Sample,Session} from '../src/sensors/types.ts';
const section=(start:number,length:number,alt:number,rate:number,speed:number|null,breakBefore=false):ActivityFix[]=>Array.from({length:length+1},(_,i)=>({t:(start+i)*1000,altitude:alt+rate*i,speed,breakBefore:i===0&&breakBefore}));
test('separates ski, lift and rest with no double counting',()=>{
 const rows=[...section(0,60,2200,-2,8),...section(61,60,2080,2,4),...section(122,30,2200,0,0)];
 const a=activityDuration(rows,152000,[{startMs:0,endMs:60000,distanceM:480,dropM:120,endReason:'ascent'}]);
 assert.ok(a.liftIntervals.length>0);
 assert.equal(a.liftIntervals.reduce((sum,interval)=>sum+interval.end-interval.start,0),a.liftMs);
 assert.ok(a.skiMs>=55000);assert.ok(a.liftMs>=50000);assert.ok(a.stillMs>=29000);
 assert.equal(a.skiMs+a.liftMs+a.stillMs+a.unknownMs,152000);
});
test('unknown, pauses, missing speeds, short zero and flat movement are not rest or skiing',()=>{
 const rows=[...section(0,10,2200,0,null),...section(30,2,2200,0,0,true),...section(50,10,2200,0,4,true)];
 assert.deepEqual(activityDuration(rows,80000,[]),{skiMs:0,liftMs:0,stillMs:0,unknownMs:80000,liftIntervals:[],skiIntervals:[],stillIntervals:[]});
});
test('gaps never count as activity; near-zero horizontal speed with rising height is not rest',()=>{
 const rows=[...section(0,10,2200,0,0),...section(40,40,2200,2,0,true)];
 const a=activityDuration(rows,80000,[]);assert.equal(a.stillMs,10000);assert.equal(a.liftMs,40000);assert.equal(a.unknownMs,30000);
});
test('session integrates classification with pause markers and actual observed times',()=>{
 const session:Session={id:'x',startedAt:0,endedAt:30000,status:'stopped',gpsEnabled:true,motionEnabled:false};
 const gps=(t:number):Position=>({kind:'gps',sessionId:'x',timestampMs:t,elapsedMs:t,fixTimestampMs:t,latitude:47,longitude:10,accuracyM:3,altitudeM:1000,altitudeAccuracyM:3,speedMps:0,headingDeg:null,quality:'accepted'});
 const marker=(t:number,label:string):Sample=>({kind:'marker',sessionId:'x',timestampMs:t,elapsedMs:t,label});
 const rows:Sample[]=[...Array.from({length:11},(_,i)=>gps(i*1000)),marker(10000,'pause'),marker(20000,'resume'),...Array.from({length:11},(_,i)=>gps(20000+i*1000)),marker(30000,'stop')];
 const a=analyzeSession(session,rows);assert.equal(a.activity.stillMs,20000);assert.equal(a.activity.unknownMs,10000);
});

test('sustained gradual ascent counts as lift without a speed gate',()=>{
 for(const speed of [null,0,15]){
  const a=activityDuration(section(0,60,2200,.65,speed),60000,[]);
  assert.ok(a.liftMs>=50000);
  assert.ok(a.stillMs<=4000);
 }
 const jitter=section(0,60,2200,0,null).map((fix,i)=>({...fix,altitude:2200+(i%2?2:-2)}));
 assert.equal(activityDuration(jitter,60000,[]).liftMs,0);
});
test('a steady speed extends an ascent through flat and downhill lift sections',()=>{
 const rows=Array.from({length:121},(_,i)=>({
  t:i*1000,
  speed:i<15?0:i<100?4+Math.sin(i)*.3:9,
  altitude:2200+(i<15?0:i<30?-(i-15):i<55?-15+(i-30)*2:i<70?35:35-(i-70)*1.5),
 }));
 const a=activityDuration(rows,120000,[]);
 assert.deepEqual(a.liftIntervals,[{start:15000,end:99000}]);
 const interruptedSpeed=rows.map((row,i)=>i>=62&&i<=73?{...row,speed:null}:i===80?{...row,speed:9}:row);
 assert.deepEqual(activityDuration(interruptedSpeed,120000,[]).liftIntervals,a.liftIntervals);
 const gpsGap=rows.filter((_,i)=>i<62||i>70);
 assert.ok(activityDuration(gpsGap,120000,[]).liftIntervals.every(lift=>lift.end<=61000||lift.start>=71000));
 assert.ok(a.stillMs>=12000);
 assert.ok(a.skiMs>0);
 assert.equal(activityDuration(section(0,40,2200,-2,4),40000,[]).liftMs,0);
});
test('short moving connectors join ski intervals only inside a single descent',()=>{
 const rows=section(0,60,2200,0,5).map((fix,i)=>({...fix,speed:i>=20&&i<=30?1.5:5}));
 const run={startMs:0,endMs:60000,distanceM:250,dropM:40,endReason:'session_end'} as const;
 assert.deepEqual(activityDuration(rows,60000,[run]).skiIntervals,[{start:0,end:60000}]);
 const gap=rows.map((fix,i)=>i===25?{...fix,breakBefore:true}:fix);
 assert.ok(activityDuration(gap,60000,[run]).skiIntervals.every(interval=>interval.end<=25000||interval.start>=25000));
 const stopped=rows.map((fix,i)=>i>=20&&i<=30?{...fix,speed:0}:fix);
 assert.ok(activityDuration(stopped,60000,[run]).stillMs>0);
 assert.ok(activityDuration(stopped,60000,[run]).skiIntervals.every(interval=>interval.end<=25000||interval.start>=25000));
 const outside=activityDuration(rows,60000,[{...run,endMs:25000},{...run,startMs:25000}]);
 assert.ok(outside.skiIntervals.every(interval=>interval.end<=25000||interval.start>=25000));
});
test('a gradual traverse is skiing even without a detected descent boundary',()=>{
 const rows=section(0,120,2200,-.35,1.8);
 const a=activityDuration(rows,120000,[]);
 assert.ok(a.skiMs>=90000);
 assert.equal(a.liftMs,0);
 assert.equal(activityDuration(section(0,120,2200,0,1.8),120000,[]).skiMs,0);
 assert.equal(activityDuration(section(0,120,2200,-.35,null),120000,[]).skiMs,0);
});
