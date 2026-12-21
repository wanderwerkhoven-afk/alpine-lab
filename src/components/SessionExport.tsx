import {useEffect,useState} from 'react';
import {sampleBounds,sampleBatch} from '../storage/db.ts';
import {toCSV} from '../storage/export.ts';
import {offlineRestCorrection} from '../physics/dynamicCalibration.ts';
import {compressedExport,rawPart,exportBaseName,SMALL_EXPORT_LIMIT,type SampleBounds} from '../storage/batchedExport.ts';
import type {Session} from '../sensors/types.ts';

export function SessionExport({session,format,close}:{session:Session;format:'csv'|'json';close:()=>void}){
 const [bounds,setBounds]=useState<SampleBounds|null>(null),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[progress,setProgress]=useState(0);
 const [file,setFile]=useState<File|null>(null),[next,setNext]=useState<number|null>(null),[part,setPart]=useState(1),[exported,setExported]=useState(0);
 useEffect(()=>{let mounted=true;sampleBounds(session.id).then(b=>{if(mounted){setBounds(b);setNext(b?.first??null);setLoaded(true);}}).catch(e=>{if(mounted)setError(String(e));});return()=>{mounted=false};},[session.id]);
 const read=(from:number,last:number,limit:number)=>sampleBatch(session.id,from,last,limit);
 const count=bounds?.count??0,large=count>SMALL_EXPORT_LIMIT;
 const prepare=async(mode:'normal'|'gzip'|'part')=>{
  setBusy(true);setError('');setFile(null);setProgress(0);
  try{
   let blob:Blob,name=exportBaseName(session)+'.'+format;
   if(mode==='gzip'){blob=await compressedExport(session,format,bounds,read,setProgress);name+='.gz';}
   else if(mode==='part'&&bounds&&next!==null){
    const p=await rawPart(session,format,bounds,next,read);blob=p.blob;name=exportBaseName(session)+'-deel-'+String(part).padStart(3,'0')+'.'+format;
    setNext(p.next);setPart(n=>n+1);setExported(n=>n+p.count);
   }else{
    const rows=bounds?(await read(bounds.first,bounds.last,SMALL_EXPORT_LIMIT)).rows:[];
    if(rows.length!==count)throw Error('Gebruik export in delen.');
    const correction=format==='json'?offlineRestCorrection(rows):null;
    blob=new Blob([format==='csv'?toCSV(rows):JSON.stringify({session,samples:rows.map(s=>s.kind==='motion'&&correction?.has(s)?{...s,restCorrected:correction.get(s)}:s)})],{type:format==='csv'?'text/csv;charset=utf-8':'application/json'});
   }
   setFile(new File([blob],name,{type:blob.type||'application/gzip'}));
  }catch(e){setError(String(e));}finally{setBusy(false);}
 };
 const share=async()=>{if(!file)return;try{await navigator.share({files:[file]});}catch(e){if(!(e instanceof DOMException&&e.name==='AbortError'))setError('Delen is niet gelukt. Gebruik Download bestand.');}};
 const download=()=>{if(!file)return;const url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download=file.name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);};
 return <section className="panel export-panel">
  <button className="text-button" disabled={busy} onClick={close}>{session.status==='paused'?'← Terug naar pauze':'← Alle sessies'}</button>
  <h2>{format.toUpperCase()} exporteren</h2><p>{new Date(session.startedAt).toLocaleString('nl-NL')}</p>
  {session.status==='paused'&&<p className="hint">Tussenstand tot de pauze{session.pauseElapsedMs!==undefined?' om '+new Date(session.startedAt+session.pauseElapsedMs).toLocaleTimeString('nl-NL',{hour:'2-digit',minute:'2-digit'}):''}. De sessie blijft gepauzeerd; na export kun je dezelfde opname hervatten.</p>}
  {!loaded&&!error&&<p>Meetpunten tellen…</p>}
  {loaded&&<><p><strong>{count.toLocaleString('nl-NL')} opgeslagen meetpunten</strong></p>
  {large&&<p>Grote sessie: export in kleine blokken. Het volledige gecomprimeerde bestand bevat alle ruwe meetdata en kalibratiemarkeringen. Achteraf berekende rustcorrecties worden niet toegevoegd; die kunnen na export opnieuw worden berekend.</p>}
  {busy&&<p role="status">Bestand voorbereiden… {progress>0?progress.toLocaleString('nl-NL')+' / '+count.toLocaleString('nl-NL'):''}</p>}
  {file&&<div className="panel export-file"><h3>Bestand gereed</h3><p>{file.name} · {(file.size/1024/1024).toFixed(2)} MB</p><div className="actions">{typeof navigator.canShare==='function'&&navigator.canShare({files:[file]})&&<button className="primary" onClick={()=>void share()}>Deel / bewaar in Bestanden</button>}<button onClick={download}>Download bestand</button></div><p className="hint">Bewaar het bestand voordat je een volgend deel voorbereidt.</p></div>}
  <div className="actions">{!large&&<button className="primary" disabled={busy} onClick={()=>void prepare('normal')}>Maak {format.toUpperCase()}</button>}
  {typeof CompressionStream!=='undefined'&&<button className={large?'primary':''} disabled={busy} onClick={()=>void prepare('gzip')}>Volledige export (.gz)</button>}
  {bounds&&<button disabled={busy||next===null||next>bounds.last} onClick={()=>void prepare('part')}>Maak deel {part}</button>}</div>
  {exported>0&&<p>{exported.toLocaleString('nl-NL')} / {count.toLocaleString('nl-NL')} meetpunten voorbereid in delen. {exported===count?'Alle delen zijn voorbereid.':''}</p>}
  {!!exported&&<button disabled={busy} onClick={()=>{setNext(bounds?.first??null);setPart(1);setExported(0);setFile(null);}}>Begin delen opnieuw</button>}
  <p className="hint">Export verandert of verwijdert geen opgeslagen metingen.</p></>}
  {error&&<p role="alert" className="notice err">{error}</p>}
 </section>;
}
