import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compressedExport,exportBaseName} from '../src/storage/batchedExport.ts';
import type {Sample,Session} from '../src/sensors/types.ts';
const session:Session={id:'test',startedAt:1000,endedAt:null,status:'paused',pauseElapsedMs:5000,gpsEnabled:true,motionEnabled:true};
test('paused export has a separate name from the finished session',()=>{
 assert.equal(exportBaseName(session),'alpine-lab-1000-tussenstand-5000');
 assert.equal(exportBaseName({...session,status:'stopped'}),'alpine-lab-1000');
 assert.notEqual(exportBaseName({...session,pauseElapsedMs:6000}),exportBaseName(session));
});
test('compressed checkpoint exports only the captured bounds, without changing samples or session',async()=>{
 const rows:Sample[]=['start','pause','resume','stop'].map((label,i)=>({kind:'marker',label,sessionId:session.id,elapsedMs:i*5000,timestampMs:session.startedAt+i*5000}));
 const initial=JSON.stringify({session,rows});
 const blob=await compressedExport(session,'csv',{first:1,last:2,count:2},async(from,last,limit)=>({rows:rows.slice(from-1,Math.min(last,from-1+limit)),next:last+1}),()=>{});
 const csv=await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text();
 assert.match(csv,/"start"/);assert.match(csv,/"pause"/);assert.doesNotMatch(csv,/"resume"|"stop"/);
 assert.equal(JSON.stringify({session,rows}),initial);
});