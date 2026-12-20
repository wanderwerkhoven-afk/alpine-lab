import test from 'node:test';
import assert from 'node:assert/strict';
import {recoverSkiActivity,recoverSkiRuns,type RecoveryFix} from '../src/analytics/skiRecovery.ts';
import type {ActivityDuration} from '../src/analytics/activity.ts';
import type {ImuPoint} from '../src/analytics/imuTurns.ts';
const interval=(start:number,end:number)=>({start,end});
const activity=():ActivityDuration=>({skiMs:40000,liftMs:10000,stillMs:0,unknownMs:20000,
 skiIntervals:[interval(10000,30000),interval(50000,70000)],liftIntervals:[interval(0,10000)],stillIntervals:[]});
function fixes(slope=-2,speed=8):RecoveryFix[]{
 return Array.from({length:61},(_,i)=>({breakBefore:i===0,position:{
  kind:'gps',sessionId:'synthetic',elapsedMs:10000+i*1000,timestampMs:10000+i*1000,fixTimestampMs:10000+i*1000,
  latitude:47+i*.00007,longitude:13,accuracyM:i>=28&&i<=30?40:12,altitudeM:1800+i*slope,
  altitudeAccuracyM:4,speedMps:speed,headingDeg:null,quality:i>=28&&i<=30?'poor_accuracy':'accepted'}}));
}
const imu=(strong=true):ImuPoint[]=>Array.from({length:1200},(_,i)=>({t:10000+i*50,yaw:35,upright:1,gyro:strong?60:5,horizontal:strong?5:.1,g:1.2}));
test('moderate GPS error in a continuously measured downhill gap recovers actual ski time',()=>{
 const a=recoverSkiActivity(activity(),fixes(),imu());
 assert.equal(a.skiMs,60000);
 assert.equal(a.unknownMs,0);
 assert.deepEqual(a.skiIntervals,[interval(10000,70000)]);
});
test('recovery refuses absent GPS or IMU, explicit boundaries, level travel, low speed and lift or still overlap',()=>{
 const gap=fixes().filter(f=>f.position.elapsedMs<38000||f.position.elapsedMs>43000);
 const broken=fixes();broken[30].breakBefore=true;
 for(const [f,m] of [[gap,imu()],[broken,imu()],[fixes(),[]],[fixes(),imu(false)],[fixes(0),imu()],[fixes(1),imu()],[fixes(-2,.4),imu()]] as const)
  assert.equal(recoverSkiActivity(activity(),f,m).skiMs,40000);
 const a=activity();a.stillIntervals=[interval(35000,40000)];
 assert.equal(recoverSkiActivity(a,fixes(),imu()).skiMs,40000);
 a.stillIntervals=[];a.liftIntervals.push(interval(35000,40000));
 assert.equal(recoverSkiActivity(a,fixes(),imu()).skiMs,40000);
});
test('lift-anchored recovery restores a missed descent without inventing distance or duplicating a run',()=>{
 const f=fixes(),m=imu(),a=recoverSkiActivity(activity(),f,m),empty={runs:[],count:0,incomplete:true};
 const r=recoverSkiRuns(empty,a,f,m);
 assert.equal(r.count,1);assert.equal(r.runs[0].endReason,'recovered');
 assert.ok(r.runs[0].distanceM>150&&r.runs[0].distanceM<450);
 assert.deepEqual(recoverSkiRuns(r,a,f,m),r);
 assert.equal(recoverSkiRuns(empty,{...a,liftIntervals:[]},f,m).count,0);
 assert.equal(recoverSkiRuns(empty,a,f,[]).count,0);
});
