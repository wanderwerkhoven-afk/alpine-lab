import {test} from 'node:test';
import assert from 'node:assert/strict';
import {speedProfile} from '../src/visualization/speedProfile.ts';

test('speed display bridges missing intervals on the real time axis, no invented endpoints',()=>{
 const input=[{t:16000,y:4.8},{t:18000,y:4.8},{t:19000,y:1.8},{t:25000,y:2.3},{t:38000,y:0,breakBefore:true},{t:42000,y:0}];
 const original=structuredClone(input),p=speedProfile(input);
 assert.deepEqual(input,original);
 assert.equal(p.runs.length,1);assert.equal(p.points[0].t,16000);assert.equal(p.points.at(-1)?.t,42000);
 assert.deepEqual(p.gaps,[{start:19000,end:25000},{start:25000,end:38000}]);
 assert.ok(p.points.some(x=>x.t>27000&&x.t<35000&&x.y>0&&x.y<2.3));
 assert.ok(p.points.every(x=>x.y>=0&&x.y<=4.8+1e-10));
});
test('smoothing rounds a sudden speed step rather than recreating the flat/sharp step',()=>{
 const p=speedProfile([{t:0,y:8},{t:1000,y:8},{t:1100,y:0},{t:5000,y:0}]);
 assert.ok(p.points.find(v=>Math.abs(v.t-1000)<1)!.y<7);
 assert.ok(p.points.find(v=>Math.abs(v.t-1100)<1)!.y>1);
 assert.ok(p.points.every((v,i)=>!i|| Math.abs(v.y-p.points[i-1].y)<2));
 assert.equal(p.runs.length,1);
});
test('empty, invalid, duplicate, one-point and zero-speed series are safe',()=>{
 assert.deepEqual(speedProfile([]).points,[]);
 assert.deepEqual(speedProfile([{t:1,y:NaN},{t:2,y:-1}]).points,[]);
 assert.equal(speedProfile([{t:1,y:3}]).runs[0].segments.length,0);
 const p=speedProfile([{t:1,y:2},{t:1,y:0},{t:1000,y:0}]);
 assert.ok(p.points.every(v=>v.y===0));
});
test('long sessions use bounded visual resolution',()=>{
 const p=speedProfile([{t:0,y:10},{t:36000000,y:20,breakBefore:true}]);
 assert.equal(p.points.length,721);assert.equal(p.runs.length,1);assert.equal(p.gaps.length,1);
});
