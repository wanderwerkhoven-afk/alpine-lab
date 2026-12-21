import {test} from 'node:test';
import assert from 'node:assert/strict';
import {detectValleyCables,applyValleyCables,type CableFix} from '../src/analytics/cableTransit.ts';
import {analyzeSession} from '../src/analytics/session.ts';
import {liftDisplayPaths} from '../src/visualization/liftMatching.ts';
import type {ImuPoint} from '../src/analytics/imuTurns.ts';
import type {Session} from '../src/sensors/types.ts';
const create=(ski=false,downhill=false)=>{
 const fixes:CableFix[]=Array.from({length:181},(_,i)=>({breakBefore:i===0,position:{kind:'gps',sessionId:'test',timestampMs:100000+i*1000,elapsedMs:i*1000,fixTimestampMs:100000+i*1000,fixAgeMs:0,latitude:47,longitude:13+i*.00009,accuracyM:i>95&&i<135?150:8,altitudeM:downhill?1400-i:1200+Math.abs(i-90),altitudeAccuracyM:i>95&&i<135?100:5,speedMps:7,headingDeg:90,quality:i>95&&i<135?'poor_accuracy':'accepted'}}));
 const imu:ImuPoint[]=Array.from({length:3600},(_,i)=>({t:i*50,yaw:ski?45:5,upright:1,gyro:ski?60:8,horizontal:ski?4:.5,g:ski?1.5:1.04,meanG:ski?1.5:1.02,provisional:false,breakBefore:i===0}));
 return {fixes,imu};
};
test('valley-shaped cruise is a lift despite a stretch of inaccurate positions',()=>{
 const {fixes,imu}=create();const cables=detectValleyCables(fixes,imu,180000);
 assert.deepEqual(cables,[{start:0,end:179000}]);
 const a=applyValleyCables({skiMs:90000,liftMs:20000,stillMs:0,unknownMs:70000,skiIntervals:[{start:0,end:90000}],liftIntervals:[{start:100000,end:120000}],stillIntervals:[]},cables,180000);
 assert.equal(a.skiMs,0);assert.equal(a.liftMs,179000);assert.equal(a.unknownMs,1000);
});
test('quiet downhill, active skiing, and unobserved halves are not a valley cable',()=>{
 for(const [ski,downhill] of [[true,false],[false,true]]){const {fixes,imu}=create(ski,downhill);assert.deepEqual(detectValleyCables(fixes,imu,180000),[]);}
 const {fixes,imu}=create();fixes[90].breakBefore=true;assert.deepEqual(detectValleyCables(fixes,imu,180000),[]);
 assert.deepEqual(detectValleyCables(create().fixes,imu.filter(p=>p.t<80000||p.t>100000),180000),[]);
});
test('a valley cable cannot generate a ski descent in the session analysis',()=>{
 const {fixes,imu}=create();const session:Session={id:'test',startedAt:100000,endedAt:280000,status:'stopped',motionEnabled:true,gpsEnabled:true,pocket:true};
 const a=analyzeSession(session,[...fixes.map(x=>x.position),...imu.map(p=>({kind:'imu-bin' as const,elapsedMs:p.t,imu:p}))]);
 assert.equal(a.runAnalysis.runs.length,0);assert.ok(a.activity.liftMs>=179000);
 assert.ok(a.route.some(p=>p.cableTransit&&p.breakBefore));
});
test('map may match the cable across rejected positional fixes only with continuous transit evidence',()=>{
 const way={id:1,points:[{lat:47,lon:13},{lat:47,lon:13.0162}]};
 const {fixes,imu}=create();const session:Session={id:'test',startedAt:100000,endedAt:280000,status:'stopped',motionEnabled:true,gpsEnabled:true,pocket:true};
 const a=analyzeSession(session,[...fixes.map(x=>x.position),...imu.map(p=>({kind:'imu-bin' as const,elapsedMs:p.t,imu:p}))]);
 const matched=liftDisplayPaths(a.route,[way]).filter(p=>p.matched);
 assert.ok(matched.some(p=>p.points[0].lon<13.005&&p.points.at(-1)!.lon>13.013));
 const ordinary=a.route.map(p=>({...p,cableTransit:undefined}));
 assert.ok(!liftDisplayPaths(ordinary,[way]).filter(p=>p.matched).some(p=>p.points[0].lon<13.005&&p.points.at(-1)!.lon>13.013));
});
test('ordinary uphill cable extends from confirmed ascent anchors, not from quiet descent alone',()=>{
 const {fixes,imu}=create();
 const uphill=fixes.map((x,i)=>({...x,position:{...x.position,altitudeM:1100+i}}));
 assert.deepEqual(detectValleyCables(uphill,imu,180000),[]);
 assert.deepEqual(detectValleyCables(uphill,imu,180000,[{start:40000,end:120000}]),[{start:0,end:179000}]);
});
