import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadOsmLifts} from '../src/visualization/osmLifts.ts';
test('uses independent Overpass fallback and sends only a coarse box',async()=>{
 const originalFetch=globalThis.fetch;
 const urls:string[]=[];
 globalThis.fetch=async(input)=>{
  urls.push(String(input));
  if(urls.length===1)return new Response('busy',{status:503});
  return new Response(JSON.stringify({elements:[{type:'way',id:10,geometry:[{lat:47.2,lon:13.2},{lat:47.21,lon:13.21}]}]}));
 };
 try{
  const result=await loadOsmLifts([{lat:47.234567,lon:13.234567},{lat:47.245678,lon:13.245678}]);
  assert.equal(result.length,1);assert.equal(urls.length,2);
  assert.match(urls[1],/overpass\.private\.coffee/);
  assert.ok(urls.every(u=>decodeURIComponent(u).includes('(47.2,13.2,47.3,13.3)')&&!u.includes('234567')));
 }finally{globalThis.fetch=originalFetch;}
});
