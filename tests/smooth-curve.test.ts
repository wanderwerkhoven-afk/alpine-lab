import {test} from 'node:test';
import assert from 'node:assert/strict';
import {smoothCurve} from '../src/visualization/smoothCurve.ts';
test('interpolates all measured points without adding speed peaks or negative values',()=>{
 const points=[{t:0,y:0},{t:100,y:28},{t:1000,y:31},{t:4000,y:2},{t:5000,y:0},{t:6000,y:0}];
 const input=structuredClone(points),r=smoothCurve(points);
 assert.equal(r.length,1);assert.deepEqual(points,input);assert.equal(r[0].segments.length,points.length-1);
 for(const [i,s] of r[0].segments.entries()){
  assert.deepEqual(s.from,points[i]);assert.deepEqual(s.to,points[i+1]);
  const values=[s.from.y,s.c1.y,s.c2.y,s.to.y];const direction=Math.sign(s.to.y-s.from.y);
  assert.ok(values.every((v,j)=>j===0||direction*(v-values[j-1])>=-1e-10));
  assert.ok(values.every(v=>Number.isFinite(v)&&v>=0));
 }
 assert.equal(r[0].segments[1].c2.y,31);assert.equal(r[0].segments[2].c1.y,31);
});
test('keeps gaps, duplicate timestamps, and isolated samples separate',()=>{
 const r=smoothCurve([{t:0,y:4},{t:1000,y:7},{t:5000,y:3,breakBefore:true},{t:5000,y:2},{t:6000,y:NaN},{t:7000,y:6}]);
 assert.deepEqual(r.map(s=>s.segments.length),[1,0,0,0]);assert.deepEqual(smoothCurve([]),[]);
});
test('smooth tangents are continuous for irregularly spaced time points',()=>{
 const {segments}=smoothCurve([{t:0,y:0},{t:100,y:4},{t:700,y:9},{t:710,y:10}])[0];
 for(let i=1;i<segments.length;i++){
  const a=segments[i-1],b=segments[i];
  const left=(a.to.y-a.c2.y)/(a.to.t-a.c2.t),right=(b.c1.y-b.from.y)/(b.c1.t-b.from.t);
  assert.ok(Math.abs(left-right)<1e-10);
 }
});
