import {test} from 'node:test';
import assert from 'node:assert/strict';
import {altitudeProfile,altitudeReading} from '../src/visualization/altitudeProfile.ts';

test('height profile bridges flagged and long gaps without altering measurements',()=>{
 const input=[{t:1000,y:1800},{t:2000,y:1780},{t:14000,y:1600,breakBefore:true},{t:35000,y:1650}];
 const original=structuredClone(input),p=altitudeProfile(input);
 assert.deepEqual(input,original);
 assert.equal(p.runs.length,1);
 assert.deepEqual(p.gaps,[{start:2000,end:14000},{start:14000,end:35000}]);
 for(const x of input)assert.deepEqual(altitudeReading(p,x.t),{value:x.y,measured:true,gap:false});
 const r=altitudeReading(p,8000);assert.ok(r.value!>1600&&r.value!<1780);assert.equal(r.gap,true);assert.equal(r.measured,false);
 assert.equal(altitudeReading(p,1500).gap,false);
 assert.equal(altitudeReading(p,999).value,null);assert.equal(altitudeReading(p,35001).value,null);
});
test('altitude interpolation preserves negative elevations, flat stretches and local extrema',()=>{
 const p=altitudeProfile([{t:0,y:-30},{t:1000,y:-10},{t:2000,y:-10,breakBefore:true},{t:4000,y:-40}]);
 for(let t=0;t<=4000;t+=50){const r=altitudeReading(p,t);assert.ok(r.value!>=-40-1e-8&&r.value!<=-10+1e-8);}
 assert.equal(altitudeReading(p,1500).value,-10);
});
test('empty, invalid, duplicate, and single-point altitude profiles are safe',()=>{
 const empty=altitudeProfile([{t:0,y:NaN}]);assert.deepEqual(empty.points,[]);assert.equal(altitudeReading(empty,0).value,null);
 const p=altitudeProfile([{t:10,y:15},{t:10,y:20},{t:9,y:30}]);assert.equal(p.points.length,1);assert.equal(altitudeReading(p,10).value,20);assert.equal(altitudeReading(p,11).value,null);
});
