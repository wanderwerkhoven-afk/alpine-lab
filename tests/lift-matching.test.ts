import {test} from 'node:test';
import assert from 'node:assert/strict';
import {liftDisplayPaths} from '../src/visualization/liftMatching.ts';
import {liftRegion,parseLiftWays} from '../src/visualization/osmLifts.ts';
import type {RoutePoint} from '../src/analytics/session.ts';
const line={id:1,points:[{lat:47,lon:13},{lat:47.002,lon:13},{lat:47.004,lon:13}]};
const sample=():RoutePoint[]=>Array.from({length:21},(_,i)=>({lat:47+i*.0002,lon:13+(i===10?.001:.00015),elapsedMs:i*1000,...(i>0&&(i<8||i>12)?{activity:'lift' as const}:{})}));
test('classified lift anchors snap the grey middle to the mapped cable without editing GPS',()=>{
 const points=sample(),snapshot=structuredClone(points);
 const paths=liftDisplayPaths(points,[line]),matched=paths.filter(p=>p.matched);
 assert.equal(matched.length,1);assert.equal(matched[0].kind,'lift');
 assert.ok(matched[0].points.every(p=>Math.abs(p.lon-13)<1e-10));
 assert.ok(matched[0].points.some(p=>p.lat===47.002));
 assert.deepEqual(points,snapshot);
 assert.equal(paths.some(p=>p.kind==='unknown'&&p.points.length>1),false);
});
test('ski edges along the cable are not snapped or recolored',()=>{
 const points=sample().map(p=>({...p,activity:'ski' as const}));
 const paths=liftDisplayPaths(points,[line]);
 assert.equal(paths.some(p=>p.matched),false);
 assert.deepEqual(paths.find(p=>p.kind==='ski')?.points,points);
});
test('hard breaks and ambiguous parallel lifts are not bridged',()=>{
 const points=sample();points[10].breakBefore=true;
 const paths=liftDisplayPaths(points,[line]).filter(p=>p.matched);
 assert.equal(paths.length,2);
 assert.ok(paths.every(p=>!((p.points[0].lat<47.002)&&(p.points.at(-1)!.lat>47.002))));
 const parallel={id:2,points:line.points.map(p=>({...p,lon:13.0003}))};
 assert.equal(liftDisplayPaths(sample(),[line,parallel]).some(p=>p.matched),false);
});
test('nearby cable alone does not imply lift use; far-off or reversing trace stays raw',()=>{
 const points=sample();
 assert.equal(liftDisplayPaths(points.map(p=>({...p,activity:undefined})),[line]).some(p=>p.matched),false);
 assert.equal(liftDisplayPaths(points.map(p=>({...p,lon:p.lon+.01})),[line]).some(p=>p.matched),false);
 assert.equal(liftDisplayPaths([...points,...points.toReversed().map((p,i)=>({...p,elapsedMs:21000+i*1000}))],[line]).some(p=>p.matched),false);
});
test('requests use coarse regional bounds and only valid OSM way geometries',()=>{
 assert.equal(liftRegion(sample()),'46.9,12.9,47.1,13.1');
 assert.equal(liftRegion([{lat:47,lon:13},{lat:48,lon:14}]),null);
 assert.deepEqual(parseLiftWays({elements:[{type:'way',id:1,geometry:line.points},{type:'node',id:2},{type:'way',id:3,geometry:[{lat:100,lon:13}]}]}),[line]);
 assert.throws(()=>parseLiftWays({elements:[],remark:'timeout'}));
});
test('a matched curved lift follows the intermediate OSM vertex; adjoining ski points stay original',()=>{
 const way={id:4,points:[{lat:47,lon:13},{lat:47.002,lon:13.001},{lat:47.004,lon:13.001}]};
 const lift:RoutePoint[]=Array.from({length:21},(_,i)=>({lat:47+i*.0002,lon:13+Math.min(i,10)*.0001+.00008,elapsedMs:i*1000,...(i?{activity:'lift' as const}:{})}));
 const ski:RoutePoint[]=[{lat:47.0038,lon:13.0014,activity:'ski',elapsedMs:21000},{lat:47.0035,lon:13.002,activity:'ski',elapsedMs:22000}];
 const paths=liftDisplayPaths([...lift,...ski],[way]);
 assert.ok(paths.some(p=>p.matched&&p.points.some(x=>x.lat===47.002&&x.lon===13.001)));
 assert.deepEqual(paths.find(p=>p.kind==='ski')?.points,[lift.at(-1),...ski]);
});
test('no geometry returns ordinary display and does not fabricate a match',()=>{
 const points=sample();
 assert.ok(liftDisplayPaths(points,[]).every(p=>!p.matched));
});
test('confirmed cable can use observed station fixes across positioning gaps in either direction',()=>{
 const way={id:8,points:[{lat:47,lon:13},{lat:47,lon:13.02}]};
 const ride:RoutePoint[]=Array.from({length:31},(_,i)=>({lat:47,lon:13.002+i*.0005,elapsedMs:80000+i*5000,...(i?{activity:'lift' as const,cableTransit:true}:{breakBefore:true,mapLiftContinuation:true})}));
 const points:RoutePoint[]=[{lat:47.0001,lon:13.0001,elapsedMs:0},...ride,{lat:47.0001,lon:13.0199,elapsedMs:280000,breakBefore:true,mapLiftContinuation:true}];
 const paths=liftDisplayPaths(points,[way]);const matched=paths.find(p=>p.matched)!;
 assert.deepEqual(matched.points,way.points);
 assert.equal(paths.some(p=>!p.matched&&p.points.length>1),false);
 const reverse=points.toReversed().map((p,i,ps)=>({...p,elapsedMs:280000-p.elapsedMs!,activity:i>1&&i<ps.length-1?'lift' as const:undefined,mapLiftContinuation:i===1||i===ps.length-1,breakBefore:i===1||i===ps.length-1}));
 assert.deepEqual(liftDisplayPaths(reverse,[way]).find(p=>p.matched)?.points,way.points.toReversed());
 const uncertain=points.map(p=>({...p,mapLiftContinuation:undefined}));
 assert.ok(liftDisplayPaths(uncertain,[way]).find(p=>p.matched)!.points[0].lon>13.001);
});
test('a brief position outlier does not interrupt an otherwise continuous classified lift',()=>{
 const p=sample().map((x,i)=>({...x,activity:i?'lift' as const:undefined,lon:i===10?13.01:13.00015}));
 const matched=liftDisplayPaths(p,[line]).filter(x=>x.matched);
 assert.equal(matched.length,1);assert.deepEqual(matched[0].points,line.points);
});
