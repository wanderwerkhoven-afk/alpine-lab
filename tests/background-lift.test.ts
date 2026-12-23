import {test} from 'node:test';
import assert from 'node:assert/strict';
import {analyzeSession,type RoutePoint} from '../src/analytics/session.ts';
import {liftDisplayPaths,interpolateLiftPath,type LiftWay} from '../src/visualization/liftMatching.ts';
import {collapseStationaryRoute} from '../src/visualization/stationaryRoute.ts';
import type {Position,Session,Sample} from '../src/sensors/types.ts';
const way:LiftWay={id:1,kind:'gondola',points:[{lat:47,lon:13},{lat:47.002,lon:13.003},{lat:47.004,lon:13.006}]};
const session:Session={id:'synthetic',startedAt:100000,endedAt:240000,status:'stopped',motionEnabled:true,gpsEnabled:true,pocket:true};
const marker=(elapsedMs:number,label:string):Sample=>({kind:'marker',sessionId:session.id,elapsedMs,timestampMs:session.startedAt+elapsedMs,label});
const gps=(elapsedMs:number,p:{lat:number;lon:number},altitudeM:number):Position=>({kind:'gps',sessionId:session.id,elapsedMs,timestampMs:session.startedAt+elapsedMs,fixTimestampMs:session.startedAt+elapsedMs,latitude:p.lat,longitude:p.lon,altitudeM,altitudeAccuracyM:5,accuracyM:6,speedMps:0,headingDeg:null,quality:'accepted'});
test('paired background markers and opposite gondola stations yield a continuous estimated route, not invented measurements',()=>{
 const samples:Sample[]=[marker(0,'start'),gps(1000,way.points[0],1100),marker(2000,'page_hidden'),marker(130000,'page_visible'),gps(131000,way.points.at(-1)!,1300),marker(140000,'stop')];
 const a=analyzeSession(session,samples);
 assert.equal(a.route[1].backgroundLiftFromMs,1000);assert.equal(a.route[1].breakBefore,true);
 const snapshot=structuredClone(a);
 const paths=liftDisplayPaths(collapseStationaryRoute(a.route,a.activity.stillIntervals,a.pauseIntervals).points,[way]);
 const estimated=paths.find(p=>p.inferredMs)!;assert.equal(estimated.inferredMs,130000);
 assert.ok(estimated.interpolated!.length>=26);
 assert.deepEqual(estimated.points[0],{...way.points[0],elapsedMs:1000,estimated:true});
 assert.equal(estimated.interpolated!.at(-1)!.elapsedMs,131000);
 assert.ok(estimated.interpolated!.some(p=>Math.abs(p.lat-way.points[1].lat)<1e-10&&Math.abs(p.lon-way.points[1].lon)<1e-10));
 assert.deepEqual(a,snapshot);assert.equal(a.activity.liftMs,0);assert.equal(a.distanceM,null);
});
test('unmarked GPS gaps, manual pauses, same station and ambiguous routes remain unfilled',()=>{
 const points:RoutePoint[]=[{...way.points[0],elapsedMs:1000,gpsAccuracyM:5,gpsAltitudeM:1100},{...way.points.at(-1)!,elapsedMs:131000,gpsAccuracyM:5,gpsAltitudeM:1300,breakBefore:true,backgroundLiftFromMs:1000}];
 assert.equal(liftDisplayPaths(points.map(p=>({...p,backgroundLiftFromMs:undefined})),[way]).some(p=>p.inferredMs),false);
 assert.equal(liftDisplayPaths([points[0],{...points[1],...way.points[0]}],[way]).some(p=>p.inferredMs),false);
 assert.equal(liftDisplayPaths(points,[way,{...way,id:2}]).some(p=>p.inferredMs),false);
 const a=analyzeSession(session,[marker(0,'start'),gps(1000,way.points[0],1100),marker(2000,'page_hidden'),marker(3000,'pause'),marker(129000,'resume'),marker(130000,'page_visible'),gps(131000,way.points.at(-1)!,1300)]);
 assert.equal(a.route[1].backgroundLiftFromMs,undefined);
 const downhill=[points[0],{...points[1],gpsAltitudeM:800}];
 assert.equal(liftDisplayPaths(downhill,[way]).some(p=>p.inferredMs),false);
});
test('interpolation retains the curved cable vertices, endpoints and monotonic estimated times',()=>{
 const line=interpolateLiftPath(way.points,0,100000);
 assert.equal(line[0].elapsedMs,0);assert.equal(line.at(-1)!.elapsedMs,100000);
 assert.ok(line.every((p,i)=>p.estimated&&(i===0||p.elapsedMs>=line[i-1].elapsedMs)));
 assert.ok(line.some(p=>Math.abs(p.lat-47.002)<1e-10&&Math.abs(p.lon-13.003)<1e-10));
});
test('partial ride after switching apps can follow the same lift when measured edges support its direction',()=>{
 const p=(lon:number,t:number,activity?:'lift'):RoutePoint=>({lat:47,lon,elapsedMs:t,gpsAccuracyM:5,activity});
 const line:LiftWay={id:2,kind:'gondola',points:[{lat:47,lon:13},{lat:47,lon:13.01}]};
 const points=[p(13.0005,0),p(13.0006,1000,'lift'),p(13.0007,2000,'lift'),p(13.0008,3000,'lift'),{...p(13.005,80000),backgroundLiftFromMs:3000,breakBefore:true},p(13.0051,81000,'lift'),p(13.0052,82000,'lift'),p(13.0053,83000,'lift')];
 assert.ok(liftDisplayPaths(points,[line]).some(p=>p.inferredMs===77000));
});
test('a station stop cluster cannot remove the two background route anchors',()=>{
 const points:RoutePoint[]=Array.from({length:7},(_,i)=>({...way.points[0],lat:47+i*.000001,elapsedMs:i*1000,gpsAccuracyM:5,gpsAltitudeM:1100,reportedSpeedMps:0}));
 points.push({...way.points.at(-1)!,elapsedMs:136000,gpsAccuracyM:5,gpsAltitudeM:1300,backgroundLiftFromMs:6000,breakBefore:true});
 const display=collapseStationaryRoute(points,[{start:0,end:6000}]);
 assert.ok(display.points.some(p=>p.elapsedMs===6000));
 assert.ok(liftDisplayPaths(display.points,[way]).some(p=>p.inferredMs===130000));
});

test('background gap through a split gondola station and delayed GPS reacquisition is reconstructed along both ways',()=>{
 const first:LiftWay={id:10,kind:'gondola',points:[{lat:47,lon:13},{lat:47,lon:13.008}]};
 const second:LiftWay={id:11,kind:'gondola',points:[{lat:47.0001,lon:13.0081},{lat:47.001,lon:13.016}]};
 const point=(lat:number,lon:number,elapsedMs:number,activity?:'lift'):RoutePoint=>({lat,lon,elapsedMs,gpsAccuracyM:5,activity});
 const points:RoutePoint[]=[];
 for(let i=0;i<35;i++)points.push(point(47,13.002+i*.0001,i*1000,i?'lift':undefined));
 const last=points.at(-1)!;
 points.push({...point(47,13.0079,155000),gpsAccuracyM:26,breakBefore:true,backgroundLiftFromMs:last.elapsedMs});
 points.push({...point(47,13.0079,175000),gpsAccuracyM:25});
 points.push({...point(47.0001,13.0081,230000),breakBefore:true,mapLiftGapFromMs:175000});
 for(let i=0;i<35;i++)points.push(point(47.0001+i*.00001139,13.0081+i*.0001,231000+i*1000,'lift'));
 const snapshot=structuredClone(points);
 const paths=liftDisplayPaths(points,[first,second]);
 const bridge=paths.find(p=>p.inferredMs&&p.inferredMs>150000);
 assert.ok(bridge);assert.equal(bridge.kind,'lift');
 assert.ok(bridge.points.some(p=>Math.abs(p.lon-13.008)<1e-8));
 assert.ok(bridge.points.some(p=>Math.abs(p.lon-13.0081)<1e-8));
 assert.deepEqual(points,snapshot);
 // A manual or unmarked second break, skiing, disconnected stations,
 // or an ambiguous parallel lift must not be hidden by that reconstruction.
 const noBridge=(p:RoutePoint[],w:LiftWay[])=>assert.equal(liftDisplayPaths(p,w).some(p=>(p.inferredMs??0)>150000),false);
 noBridge(points.map(p=>p.elapsedMs===230000?{...p,mapLiftGapFromMs:undefined}:p),[first,second]);
 noBridge(points.map(p=>p.elapsedMs===175000?{...p,activity:'ski'}:p),[first,second]);
 noBridge(points,[first,{...second,points:second.points.map(p=>({...p,lat:p.lat+.001}))}]);
 noBridge(points,[first,second,{...first,id:12}]);
});

test('a same-way background interruption with a delayed moving fix is bridged without recoloring skiing',()=>{
 const line:LiftWay={id:21,kind:'gondola',points:[{lat:47,lon:13},{lat:47,lon:13.025}]};
 const p=(lon:number,elapsedMs:number,activity?:'lift'|'ski'):RoutePoint=>({lat:47,lon,elapsedMs,gpsAccuracyM:5,activity});
 const points=Array.from({length:36},(_,i)=>p(13.002+i*.0001,i*1000,i?'lift':undefined));
 points.push({...p(13.010,180000),backgroundLiftFromMs:35000,breakBefore:true,gpsAccuracyM:26});
 points.push({...p(13.010,240000),breakBefore:true,mapLiftGapFromMs:180000});
 points.push({...p(13.012,255000),breakBefore:true,mapLiftGapFromMs:240000});
 for(let i=1;i<=35;i++)points.push(p(13.012+i*.0001,255000+i*1000,'lift'));
 points.push(p(13.016,291000,'ski'),p(13.0162,292000,'ski'));
 const paths=liftDisplayPaths(points,[line]);
 assert.ok(paths.some(p=>p.inferredMs===220000&&p.matched&&p.kind==='lift'));
 assert.ok(paths.some(p=>p.kind==='ski'&&p.points.at(-1)!.lon===13.0162));
});
