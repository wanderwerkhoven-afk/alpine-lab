import test from 'node:test';
import assert from 'node:assert/strict';
import {collapseStationaryRoute,stopDuration} from '../src/visualization/stationaryRoute.ts';
import {smoothSkiPath,activityPaths} from '../src/visualization/routeActivity.ts';
import {activityDuration,type ActivityFix} from '../src/analytics/activity.ts';
import type {RoutePoint} from '../src/analytics/session.ts';
const route:RoutePoint[]=[{lat:47,lon:13,elapsedMs:0},{lat:47.0001,lon:13,elapsedMs:1000,activity:'ski'},
 ...Array.from({length:6},(_,i)=>({lat:47.0001+(i%2?.00007:-.00003),lon:13+(i%2?.00004:-.00004),elapsedMs:2000+i*1000})),
 {lat:47.00025,lon:13,elapsedMs:8000,activity:'ski'},{lat:47.00035,lon:13,elapsedMs:9000,activity:'ski'}];
const intervals=[{start:2000,end:7000}];
test('confirmed compact rest becomes one marker and a connected route without changing source',()=>{
 const original=JSON.stringify(route);const result=collapseStationaryRoute(route,intervals);
 assert.equal(result.markers.length,1);assert.equal(result.points.length,route.length-5);
 assert.equal(result.markers[0].end-result.markers[0].start,5000);
 assert.equal(result.points[2].stationary,true);assert.equal(result.points[3].activity,'ski');
 assert.equal(JSON.stringify(route),original);
 assert.equal(stopDuration(5000),'5s');
});
test('unclassified, short, dispersed or disconnected segments stay intact',()=>{
 assert.equal(collapseStationaryRoute(route,[]).points.length,route.length);
 assert.equal(collapseStationaryRoute(route,[{start:2000,end:4000}]).markers.length,0);
 const moved=route.map(p=>p.elapsedMs===4000?{...p,lat:47.002}:p);assert.equal(collapseStationaryRoute(moved,intervals).markers.length,0);
 const gap=route.map(p=>p.elapsedMs===4000?{...p,breakBefore:true}:p);assert.deepEqual(collapseStationaryRoute(gap,intervals).points,gap);
});
test('confirmed stillness intervals retain exactly the total classified stationary time',()=>{
 const fixes:ActivityFix[]=Array.from({length:25},(_,i)=>({t:i*1000,speed:0,altitude:1300}));
 const a=activityDuration(fixes,24000,[]);assert.ok(a.stillMs>0);
 assert.equal(a.stillIntervals.reduce((sum,p)=>sum+p.end-p.start,0),a.stillMs);
});
test('ski smoothing preserves a stationary anchor',()=>{
 const pts:RoutePoint[]=[{lat:47,lon:13},{lat:47.0001,lon:13.0001,stationary:true,activity:'ski'},{lat:47.0002,lon:13,activity:'ski'}];
 assert.ok(smoothSkiPath(pts).includes(pts[1]));
 assert.ok(activityPaths(pts).some(p=>p.kind==='ski'));
});

// Anonymized local-coordinate fixtures, no personal GPS trace or timestamps.
const local=(xy:number[][],speed:(number|null)[],ski:number[]):RoutePoint[]=>xy.map(([x,y],i)=>({
 lat:47+y/111195,lon:13+x/(111195*Math.cos(47*Math.PI/180)),elapsedMs:i*1000,
 gpsAccuracyM:4.7,reportedSpeedMps:speed[i]??null,...(ski.includes(i)?{activity:'ski' as const}:{}),
}));
test('compact repeated loop with missing speed between ski edges is removed without inventing a stop',()=>{
 const p=local([[-8,4],[-1,0],[1,0],[1,1],[1,2],[2,3],[3,2],[2,1],[1,2],[-1,3],[-3,3],[-5,0]],
  [4,3,null,null,null,null,null,null,null,null,1.4,2],[0,1,10,11]);
 const original=JSON.stringify(p),result=collapseStationaryRoute(p);
 assert.equal(result.markers.length,0);assert.deepEqual(result.points.map(p=>p.elapsedMs),[0,1000,10000,11000]);
 assert.equal(result.points[1].activity,'ski');assert.equal(JSON.stringify(p),original);
 // Never hide observed fast movement, a gap, sustained strong IMU motion,
 // or a lift merely because its geometry happens to self-intersect.
 for(const patch of [{reportedSpeedMps:5},{breakBefore:true},{estimatedBefore:true},{liftGapCandidate:true},{activity:'lift' as const}]){
  const modified=p.map((q,i)=>i===5?{...q,...patch}:q);
  assert.deepEqual(collapseStationaryRoute(modified).points,modified);
 }
 const moving=p.map((q,i)=>i>=2&&i<=8?{...q,strongMotion:true}:q);
 assert.deepEqual(collapseStationaryRoute(moving).points,moving);
 const linear=p.map((q,i)=>({...q,lat:47,lon:13+i/111195}));
 assert.deepEqual(collapseStationaryRoute(linear).points,linear);
});
test('confirmed stop anchor absorbs slow local approaches and preserves actual endpoints and duration',()=>{
 const p=local([[-6,0],[-1,0],[0,0],[.5,0],[0,.5],[.5,.5],[0,0],[.5,0],[0,1],[1,2],[1,3],[0,4],[-5,9],[-8,10],[-8,11],[-9,10],[-9,8],[-7,10],[-8,11],[-9,9],[-12,8]],
 [3,null,0,0,0,0,0,0,null,null,null,null,1,2,1.2,null,null,null,null,null,2],
 [0,13,14,20]);
 const result=collapseStationaryRoute(p,[{start:2000,end:7000}]);
 assert.equal(result.markers.length,1);
 assert.equal(result.markers[0].start,2000);assert.equal(result.markers[0].end,7000);
 assert.equal(result.points.filter(p=>p.stationary).length,1);
 assert.deepEqual(result.points.at(-1),p.at(-1),'departure endpoint is preserved');
 assert.ok(result.points.some(q=>q.stationary&&q.activity==='ski'),'blue route continues through the anchor');
 assert.ok(!result.points.some(p=>p.elapsedMs===10000),'adjacent stop drift removed');
 assert.ok(!result.points.some(p=>p.elapsedMs===17000),'second compact loop removed');
});

test('two nearby stationary intervals become one visual stop with only confirmed time summed',()=>{
 const p=local([[-20,0],[-8,1],[-1,0],[0,0],[.5,0],[0,0],[.5,0],[0,0],[1,1],[2,1],[2,2],[2,1],[2,2],[2,1],[2,1],[2,1],[3,2],[8,3],[20,5]],
 [8,4,1,0,0,0,0,0,.7,0,0,0,0,0,0,0,.9,2,5],[0,1,2,17,18]);
 const intervals=[{start:2000,end:7000},{start:9000,end:15000}];
 const original=JSON.stringify(p),result=collapseStationaryRoute(p,intervals);
 assert.equal(result.markers.length,1);assert.equal(result.markers[0].durationMs,11000);
 assert.equal(result.markers[0].end-result.markers[0].start,13000);
 assert.equal(result.points.filter(p=>p.stationary).length,1);
 assert.ok(result.points.every(p=>p.activity==='ski'),'no grey line inside the ski stop zone');
 assert.equal(JSON.stringify(p),original);
 for(const patch of [{breakBefore:true},{reportedSpeedMps:5},{activity:'lift' as const}]){
  const modified=p.map((q,i)=>i===8?{...q,...patch}:q);
  assert.equal(collapseStationaryRoute(modified,intervals).markers.length,2);
 }
 const distant=p.map((q,i)=>i>=9?{...q,lon:q.lon+.001}:q);
 assert.equal(collapseStationaryRoute(distant,intervals).markers.length,2);
 const later=p.map((q,i)=>i>=9?{...q,elapsedMs:q.elapsedMs!+60000}:q);
 assert.equal(collapseStationaryRoute(later,[intervals[0],{start:69000,end:75000}]).markers.length,2);
});

test('manual hut pause collapses pre/post local drift to one pause pin without bridging the outage',()=>{
 const raw=local([[-60,0],[-45,0],[-20,1],[-5,3],[0,0],[1,1],[0,1],[1,0],
 [2,3],[9,-4],[4,2],[5,4],[12,7],[20,12],[30,20],[45,30]],
 [8,6,5,1.8,0,0,0,0,null,0,0,0,.8,1.2,3,7],[0,1,2,14,15]);
 const points=raw.map((p,i)=>i>=8?{...p,elapsedMs:p.elapsedMs!+300000,breakBefore:i===8}:p);
 const pause={start:7500,end:308000},original=JSON.stringify(points);
 const result=collapseStationaryRoute(points,[],[pause]);
 assert.deepEqual(result.markers.map(m=>[m.kind,m.durationMs]),[['pause',300500]]);
 const anchors=result.points.filter(p=>p.stationary);
 assert.equal(anchors.length,2,'two disconnected route endpoints, one visual pin');
 assert.equal(anchors[0].lat,anchors[1].lat);assert.equal(anchors[0].lon,anchors[1].lon);
 assert.equal(anchors[1].breakBefore,true);
 assert.equal(result.points.length,7);
 assert.deepEqual(result.points[2],points[2],'real ski approach preserved');
 assert.deepEqual(result.points.at(-1),points.at(-1),'real departure preserved');
 assert.equal(JSON.stringify(points),original);
 // A distant resume location or an unfinished pause can't be snapped.
 const far=points.map((p,i)=>i>=8?{...p,lon:p.lon+.01}:p);
 assert.equal(collapseStationaryRoute(far,[],[pause]).markers.length,0);
 assert.deepEqual(collapseStationaryRoute(far,[],[pause]).points,far);
 assert.equal(collapseStationaryRoute(points,[],[{...pause,open:true}]).markers.length,0);
 // A recording break after resume is not swallowed into the pause zone.
 const interrupted=points.map((p,i)=>i===11?{...p,breakBefore:true}:p);
 assert.ok(collapseStationaryRoute(interrupted,[],[pause]).points.some(p=>p.elapsedMs===interrupted[11].elapsedMs&&p.breakBefore));
});
