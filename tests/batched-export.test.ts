import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import {rawExportChunks,compressedExport,rawPart,EXPORT_PART_SIZE} from '../src/storage/batchedExport.ts';
import {toCSV} from '../src/storage/export.ts';
import type {Sample,Session} from '../src/sensors/types.ts';
const session:Session={id:'ski-test',startedAt:0,endedAt:3000,status:'stopped',motionEnabled:true,gpsEnabled:true};
const sample=(i:number):Sample=>({kind:'marker',sessionId:session.id,timestampMs:i,elapsedMs:i,label:'raw,"'+i+'"'});
const rows=Array.from({length:22001},(_,i)=>sample(i));
const bounds={first:1,last:rows.length,count:rows.length};
const read=async(from:number,last:number,limit:number)=>{assert.ok(limit<=5000);const chunk=rows.slice(from-1,Math.min(last,from-1+limit));return {rows:chunk,next:from+chunk.length}};
test('large csv gzip export matches all raw records exactly, single header',async()=>{
 let progress=0;
 const blob=await compressedExport(session,'csv',bounds,read,n=>progress=n);
 const decoded=gunzipSync(Buffer.from(await blob.arrayBuffer())).toString();
 assert.equal(decoded,toCSV(rows,{correct:false}));assert.equal(progress,rows.length);
});
test('JSON stream preserves session and all samples',async()=>{
 let body='';for await(const chunk of rawExportChunks(session,'json',bounds,read))body+=chunk;
 assert.deepEqual(JSON.parse(body),{session,samples:rows});
});
test('bounded independently downloadable parts retain every row',async()=>{
 const p=await rawPart(session,'csv',bounds,1,read),q=await rawPart(session,'csv',bounds,p.next,read);
 assert.equal(p.count,EXPORT_PART_SIZE);assert.equal(p.count+q.count,rows.length);assert.equal(q.next,rows.length+1);
 assert.equal(await p.blob.text(),toCSV(rows.slice(0,EXPORT_PART_SIZE),{correct:false}));
 assert.equal(await q.blob.text(),toCSV(rows.slice(EXPORT_PART_SIZE),{correct:false}));
});
test('empty export and inconsistent counts',async()=>{
 let text='';for await(const chunk of rawExportChunks(session,'csv',null,read))text+=chunk;
 assert.equal(text,toCSV([],{correct:false}));
 await assert.rejects(async()=>{for await(const _ of rawExportChunks(session,'csv',{...bounds,count:0},read)){}},/aantal/);
});
