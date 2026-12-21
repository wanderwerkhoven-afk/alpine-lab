import type {Sample,Session} from '../sensors/types.ts';
import {toCSV} from './export.ts';
export const EXPORT_BATCH_SIZE=5000;
export const EXPORT_PART_SIZE=20000;
export const SMALL_EXPORT_LIMIT=20000;
export function exportBaseName(session:Session){
 const base='alpine-lab-'+session.startedAt;
 return session.status==='paused'?base+'-tussenstand-'+(session.pauseElapsedMs===undefined?'pauze':Math.round(session.pauseElapsedMs)):base;
}
export type SampleBounds={first:number;last:number;count:number};
export type BatchReader=(from:number,last:number,limit:number)=>Promise<{rows:Sample[];next:number}>;

// Preserve original row order and values. The full-session offline correction
// can be performed after export using the retained calibration markers.
export async function* rawExportChunks(session:Session,format:'csv'|'json',bounds:SampleBounds|null,read:BatchReader,progress?:(count:number)=>void){
 let first=true,count=0,from=bounds?.first??1;
 if(format==='json')yield '{"session":'+JSON.stringify(session)+',"samples":[';
 if(format==='csv')yield toCSV([],{correct:false});
 while(bounds&&from<=bounds.last){
  const batch=await read(from,bounds.last,EXPORT_BATCH_SIZE);
  if(batch.next<=from)throw Error('Export kon niet verder lezen.');
  from=batch.next;
  if(batch.rows.length){
   if(format==='csv')yield toCSV(batch.rows,{correct:false,header:false});
   else{yield (first?'':',')+batch.rows.map(s=>JSON.stringify(s)).join(',');first=false;}
   count+=batch.rows.length;progress?.(count);
  }
 }
 if(bounds&&count!==bounds.count)throw Error('Het aantal geëxporteerde meetpunten wijkt af. Probeer opnieuw.');
 if(format==='json')yield ']}';
}

export async function compressedExport(session:Session,format:'csv'|'json',bounds:SampleBounds|null,read:BatchReader,progress:(count:number)=>void):Promise<Blob>{
 const chunks=rawExportChunks(session,format,bounds,read,progress),encoder=new TextEncoder();
 const stream=new ReadableStream<BufferSource>({async pull(controller){
  try{const item=await chunks.next();if(item.done)controller.close();else controller.enqueue(encoder.encode(item.value));}
  catch(e){controller.error(e);}
 },cancel(){void chunks.return(undefined);}});
 return new Response(stream.pipeThrough(new CompressionStream('gzip'))).blob();
}

export async function rawPart(session:Session,format:'csv'|'json',bounds:SampleBounds,from:number,read:BatchReader){
 const rows:Sample[]=[];let next=from;
 while(next<=bounds.last&&rows.length<EXPORT_PART_SIZE){
  const result=await read(next,bounds.last,Math.min(EXPORT_BATCH_SIZE,EXPORT_PART_SIZE-rows.length));
  if(result.next<=next)throw Error('Export kon niet verder lezen.');
  rows.push(...result.rows);next=result.next;
 }
 const body=format==='csv'?toCSV(rows,{correct:false}):JSON.stringify({session,samples:rows});
 return {blob:new Blob([body],{type:format==='csv'?'text/csv;charset=utf-8':'application/json'}),next,count:rows.length};
}
