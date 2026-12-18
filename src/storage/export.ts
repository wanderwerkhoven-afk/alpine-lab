import {offlineRestCorrection} from '../physics/dynamicCalibration.ts';
import type {Sample,Session} from '../sensors/types.ts';
const columns=['session_id','timestamp_utc','timestamp_ms','elapsed_ms','kind','linear_x_mps2','linear_y_mps2','linear_z_mps2','incl_gravity_x_mps2','incl_gravity_y_mps2','incl_gravity_z_mps2','rotation_alpha_deg_s','rotation_beta_deg_s','rotation_gamma_deg_s','reported_interval_ms','reported_interval_raw','reported_interval_unit','actual_delta_ms','g_load','g_filtered','vertical_mps2','horizontal_mps2','phase','orientation_alpha_deg','orientation_beta_deg','orientation_gamma_deg','orientation_absolute','latitude_deg','longitude_deg','gps_accuracy_m','altitude_m','altitude_accuracy_m','speed_mps','heading_deg','gps_fix_timestamp_ms','gps_quality','gps_fix_age_ms','marker','estimated_speed_mps','speed_source','rest_corrected_linear_x_mps2','rest_corrected_linear_y_mps2','rest_corrected_linear_z_mps2','rest_corrected_rotation_alpha_deg_s','rest_corrected_rotation_beta_deg_s','rest_corrected_rotation_gamma_deg_s','rest_correction_method'];
const csv=(value:unknown)=>value===null||value===undefined?'':('"'+String(value).replaceAll('"','""')+'"');
export function toCSV(samples:Sample[],options:{correct?:boolean;header?:boolean}={}):string{
 const correction=options.correct===false?null:offlineRestCorrection(samples);
 const lines=samples.map(s=>{
 const out:Record<string,unknown>={session_id:s.sessionId,timestamp_utc:new Date(s.timestampMs).toISOString(),timestamp_ms:s.timestampMs,elapsed_ms:s.elapsedMs,kind:s.kind};
 if(s.kind==='motion')Object.assign(out,{linear_x_mps2:s.linear.x,linear_y_mps2:s.linear.y,linear_z_mps2:s.linear.z,incl_gravity_x_mps2:s.gravity.x,incl_gravity_y_mps2:s.gravity.y,incl_gravity_z_mps2:s.gravity.z,rotation_alpha_deg_s:s.rotation.alpha,rotation_beta_deg_s:s.rotation.beta,rotation_gamma_deg_s:s.rotation.gamma,reported_interval_ms:s.reportedIntervalRaw===undefined?null:s.intervalMs,reported_interval_raw:s.reportedIntervalRaw===undefined?s.intervalMs:s.reportedIntervalRaw,reported_interval_unit:s.reportedIntervalUnit??"unknown",actual_delta_ms:s.deltaMs,g_load:s.gLoad,g_filtered:s.filteredG,vertical_mps2:s.verticalMps2,horizontal_mps2:s.horizontalMps2,phase:s.phase});
 if(s.kind==='motion'){const c=correction?.get(s);if(c)Object.assign(out,{rest_corrected_linear_x_mps2:c.linear.x,rest_corrected_linear_y_mps2:c.linear.y,rest_corrected_linear_z_mps2:c.linear.z,rest_corrected_rotation_alpha_deg_s:c.rotation.alpha,rest_corrected_rotation_beta_deg_s:c.rotation.beta,rest_corrected_rotation_gamma_deg_s:c.rotation.gamma,rest_correction_method:c.method});}
 if(s.kind==='orientation')Object.assign(out,{orientation_alpha_deg:s.alpha,orientation_beta_deg:s.beta,orientation_gamma_deg:s.gamma,orientation_absolute:s.absolute});
 if(s.kind==='gps')Object.assign(out,{latitude_deg:s.latitude,longitude_deg:s.longitude,gps_accuracy_m:s.accuracyM,altitude_m:s.altitudeM,altitude_accuracy_m:s.altitudeAccuracyM,speed_mps:s.speedMps,heading_deg:s.headingDeg,gps_fix_timestamp_ms:s.fixTimestampMs,gps_quality:s.quality,gps_fix_age_ms:s.fixAgeMs,estimated_speed_mps:s.estimatedSpeedMps,speed_source:s.speedSource});
 if(s.kind==='marker')out.marker=s.label;
 return columns.map(k=>csv(out[k])).join(',');
 });
 if(options.header!==false)lines.unshift(columns.join(','));
 return lines.length?lines.join('\r\n')+'\r\n':'';
}
export function saveDownload(session:Session,rows:Sample[],format:'csv'|'json'){
 const correction=format==='json'?offlineRestCorrection(rows):null;
 const blob=new Blob([format==='csv'?toCSV(rows):JSON.stringify({session,samples:rows.map(s=>s.kind==='motion'&&correction?.has(s)?{...s,restCorrected:correction.get(s)}:s)},null,2)],{type:format==='csv'?'text/csv;charset=utf-8':'application/json'});
 const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='alpine-lab-'+session.startedAt+'.'+format;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
