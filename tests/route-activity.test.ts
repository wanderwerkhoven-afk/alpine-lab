import {test} from 'node:test';
import assert from 'node:assert/strict';
import {activityPaths,smoothLiftPath,smoothSkiPath} from '../src/visualization/routeActivity.ts';
import type {RoutePoint} from '../src/analytics/session.ts';

test('straight lift gaps keep their green path beyond ordinary interpolation',()=>{
 const points:RoutePoint[]=[{lat:47,lon:13},{lat:47.001,lon:13,activity:'lift'},
  {lat:47.003,lon:13,breakBefore:true,liftGapCandidate:true},{lat:47.004,lon:13,activity:'lift'}];
 const bridge=()=>activityPaths(points).find(path=>path.estimated);
 assert.deepEqual(bridge(),{kind:'lift',indices:[1,2],estimated:true});
 points[3].lat=47.002;
 assert.equal(bridge(),undefined);
 points[3].lat=47.004;
 points[2].liftGapCandidate=false;
 assert.equal(bridge(),undefined);
});
test('held GPS positions before a lift jump do not hide the lift heading',()=>{
 const held={lat:47,lon:13,activity:'lift'} as const;
 const points:RoutePoint[]=[{lat:46.999,lon:13},...Array(35).fill(held),
  {lat:47.002,lon:13,breakBefore:true,liftGapCandidate:true},{lat:47.003,lon:13,activity:'lift'}];
 assert.deepEqual(activityPaths(points).find(path=>path.estimated),{kind:'lift',indices:[35,36],estimated:true});
});
test('lift display removes a short lateral spike while preserving ends and sustained bends',()=>{
 const straight=Array.from({length:21},(_,i)=>({lat:47+i*.0001,lon:i===10?13.0005:13}));
 assert.deepEqual(smoothLiftPath(straight),[straight[0],straight.at(-1)]);
 const bend=straight.map((p,i)=>({lat:p.lat,lon:13+Math.max(0,i-10)*.0001}));
 const smooth=smoothLiftPath(bend);
 assert.ok(smooth.length>2);
 assert.equal(smooth[0],bend[0]);
 assert.equal(smooth.at(-1),bend.at(-1));
});
test('grey edges on the same cable inherit lift color without joining a detour',()=>{
 const points:RoutePoint[]=[{lat:47,lon:13},{lat:47.001,lon:13,activity:'lift'},
  {lat:47.002,lon:13,estimatedBefore:true,breakBefore:true},{lat:47.003,lon:13},
  {lat:47.004,lon:13,activity:'lift'}];
 const kinds=()=>activityPaths(points).filter(path=>path.indices.length>1).map(path=>path.kind);
 assert.ok(kinds().every(kind=>kind==='lift'));
 points[2].lon=13.001;
 assert.ok(kinds().includes('unknown'));
 points[2].lon=13;
 points[2].estimatedBefore=false;
 assert.ok(kinds().includes('unknown'));
});
test('a held position with unclassified fixes can precede a gap on a continuous cable',()=>{
 const held={lat:47,lon:13} as const;
 const approach:RoutePoint[]=[{lat:46.998,lon:13},{lat:46.999,lon:13,activity:'lift'},
  ...Array(25).fill(held),{...held,activity:'lift'}];
 const jump:RoutePoint={lat:47.002,lon:13,breakBefore:true,liftGapCandidate:true};
 const after:RoutePoint={lat:47.003,lon:13,activity:'lift'};
 assert.deepEqual(activityPaths([...approach,jump,after]).find(p=>p.estimated)?.kind,'lift');
 const grey=approach.slice(0,-1);
 assert.deepEqual(activityPaths([...grey,jump,after]).find(p=>p.estimated)?.kind,'lift');
 assert.equal(activityPaths([...grey,{...jump,liftGapCandidate:false},after]).some(p=>p.estimated),false);
});
test('a slow mid-station join stays green through a turn and a GPS position jump',()=>{
 const points:RoutePoint[]=[
  {lat:46.9997,lon:13,elapsedMs:0},
  {lat:47,lon:13,elapsedMs:5000,activity:'lift'},
  {lat:47.00002,lon:13,elapsedMs:15000},
  {lat:47.00002,lon:13,elapsedMs:35000},
  {lat:47.00002,lon:13.00005,elapsedMs:55000},
  {lat:47.0006,lon:13.001,elapsedMs:57000,liftGapCandidate:true,breakBefore:true},
  {lat:47.0007,lon:13.0012,elapsedMs:58000,activity:'lift'},
 ];
 const paths=()=>activityPaths(points).filter(path=>path.indices.length>1);
 assert.ok(paths().every(path=>path.kind==='lift'));
 points[5].liftGapCandidate=false;
 assert.equal(paths().some(path=>path.estimated),false);
 assert.ok(paths().some(path=>path.kind==='unknown'));
});
test('ski display rounds a corner within its measured edges and preserves endpoints',()=>{
 const points=[{lat:47,lon:13},{lat:47.0001,lon:13},{lat:47.0001,lon:13.0002}];
 const curve=smoothSkiPath(points);
 assert.equal(curve[0],points[0]);
 assert.equal(curve.at(-1),points[2]);
 assert.ok(curve.length>points.length);
 assert.ok(curve.every(p=>p.lat>=47&&p.lat<=47.0001&&p.lon>=13&&p.lon<=13.0002));
 assert.ok(!curve.includes(points[1]));
 assert.deepEqual(smoothSkiPath(points.slice(0,2)),points.slice(0,2));
});
