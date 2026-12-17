import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recoveryElapsed,recoverable} from '../src/sensors/recovery.ts';
import {analyzeSession} from '../src/analytics/session.ts';
import type {Sample,Session,Position} from '../src/sensors/types.ts';
const session:Session={id:'a',startedAt:1000,endedAt:null,status:'recording',motionEnabled:true,gpsEnabled:true,pocket:true};
test('recovery appends to existing elapsed time including estimated wall-clock interruption',()=>{
 assert.equal(recoveryElapsed(session,{elapsedMs:2000,timestampMs:3000},13000),12000);
 assert.equal(recoveryElapsed(session,null,13000),12000);
 assert.equal(recoveryElapsed(session,{elapsedMs:2000,timestampMs:3000},2000),2001);
 assert.equal(recoverable(session),true);
 assert.equal(recoverable({...session,status:'paused'}),true);
 assert.equal(recoverable({...session,status:'interrupted'}),false);
});
test('recovery breaks route and motion analysis, even for short interruptions',()=>{
 const marker=(t:number,label:string):Sample=>({kind:'marker',sessionId:'a',timestampMs:1000+t,elapsedMs:t,label});
 const gps=(t:number,latitude:number):Position=>({kind:'gps',sessionId:'a',timestampMs:1000+t,elapsedMs:t,fixTimestampMs:1000+t,latitude,longitude:10,accuracyM:5,altitudeM:1000,altitudeAccuracyM:5,speedMps:5,headingDeg:null,quality:'accepted'});
 const motion=(t:number):Sample=>({kind:'motion',sessionId:'a',timestampMs:1000+t,elapsedMs:t,linear:{x:0,y:0,z:0},gravity:{x:0,y:9.8,z:0},rotation:{alpha:0,beta:0,gamma:0},intervalMs:20,deltaMs:20,gLoad:3,phase:'tracking'});
 const a=analyzeSession(session,[marker(0,'calibration_complete'),gps(1000,47),motion(1100),marker(2000,'recording_recovered'),marker(2001,'resume'),gps(3000,47.0001),motion(3100),marker(4000,'calibration_complete'),motion(4100)]);
 assert.equal(a.distanceM,null);
 assert.equal(a.route[1].breakBefore,true);
 assert.equal(a.load.length,2);
 assert.equal(a.load[1].breakBefore,true);
});
