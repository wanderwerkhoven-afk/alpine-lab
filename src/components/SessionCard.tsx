import {useState} from 'react';
import type {SessionSummary} from '../storage/analysisCache.ts';
import type {Session} from '../sensors/types.ts';
import {Route} from './SessionAnalysis.tsx';

type Props={
 session:Session;
 summary?:SessionSummary;
 liveMetrics?:Pick<SessionSummary,'distanceM'|'descentM'|'speedMax'>;
 failed?:boolean;
 busy:boolean;
 current:boolean;
 recording:boolean;
 onOpen:()=>void;
 onExport:(format:'csv'|'json')=>void;
 onRemove:()=>void;
 onRename:(name:string)=>Promise<boolean>;
};

function reading(value:number|null|undefined,digits:number){
 return value==null?'—':value.toLocaleString('nl-NL',{maximumFractionDigits:digits});
}

export function SessionCard({session,busy,current,recording,onOpen,onExport,onRemove,onRename,summary:analysis,liveMetrics,failed=false}:Props){
 const [draft,setDraft]=useState<string|null>(null);
 const {gpsEnabled,status,startedAt}=session;

 const date=new Date(startedAt);
 const heading=date.toLocaleDateString('nl-NL',{weekday:'short',day:'numeric',month:'short',year:'numeric'});
 const start=date.toLocaleTimeString('nl-NL',{hour:'2-digit',minute:'2-digit'});
 const state=current?(status==='paused'?'Gepauzeerd':'Opname actief'):status==='stopped'?'Afgerond':'Onderbroken';
 const values=liveMetrics??analysis;
 const metrics=[
  {label:'Daling',value:values?.descentM,unit:'m',digits:0},
  {label:'Afstand',value:values?.distanceM==null?null:values.distanceM/1000,unit:'km',digits:1},
  {label:'Topsnelheid',value:values?.speedMax,unit:'km/h',digits:1},
 ];
 return <article className="session-card">
  <button type="button" className="session-card-open" disabled={busy} onClick={onOpen} aria-label={(recording?'Open live tussenstand van ':'Open analyse van ')+(session.name?session.name+' · ':'')+heading+' om '+start}>
   <span className="session-card-preview">
    {!current&&analysis?.route.length?<Route points={analysis.route} compact/>:<span>{current?(recording?'Live tussenstand':'Sessie loopt'):failed?'Route niet geladen':gpsEnabled&&!analysis?(status==='stopped'||status==='interrupted'?'Eenmalig berekenen…':'Niet afgerond'):'Geen GPS-route'}</span>}
   </span>
   <span className="session-card-copy">
    <strong>{session.name||heading}</strong>
    <span className="session-card-meta">{session.name?heading+' · ':''}{start} · {state}</span>
   </span>
   <span className="session-card-arrow" aria-hidden="true">›</span>
   <span className="session-card-metrics">
    {metrics.map(({label,value,unit,digits})=><span key={label}>
     <span className="session-card-value">{reading(value,digits)}{value!=null&&<small> {unit}</small>}</span>
     <span className="session-card-label">{label}</span>
    </span>)}
   </span>
  </button>
  <details className="session-card-tools">
   <summary aria-label={'Opties voor '+heading+' om '+start}>⋯</summary>
   {draft!==null&&<form className="session-card-rename" onSubmit={async event=>{
    event.preventDefault();
    if(await onRename(draft))setDraft(null);
   }}>
    <label>Sessienaam<input type="text" value={draft} maxLength={80}
     placeholder="Leeg gebruikt de datum" disabled={busy||current}
     onChange={event=>setDraft(event.target.value)}/></label>
    <div className="actions">
     <button type="submit" className="primary" disabled={busy||current}>Opslaan</button>
     <button type="button" disabled={busy} onClick={()=>setDraft(null)}>Annuleren</button>
    </div>
   </form>}
   <div className="actions">
    {draft===null&&<button disabled={busy||current} onClick={()=>setDraft(session.name??'')}>Naam wijzigen</button>}
    <button disabled={busy||recording} onClick={()=>onExport('csv')}>CSV</button>
    <button disabled={busy||recording} onClick={()=>onExport('json')}>JSON</button>
    <button className="danger" disabled={busy||current} onClick={onRemove}>Verwijder</button>
   </div>
  </details>
 </article>;
}
