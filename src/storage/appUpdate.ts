// Service worker activation is user-initiated when a recording is not running.
let registration:ServiceWorkerRegistration|null=null;
let listeners=new Set<(waiting:boolean)=>void>();
const notify=()=>{for(const listener of listeners)listener(!!registration?.waiting);};
export function subscribeAppUpdate(listener:(waiting:boolean)=>void){listeners.add(listener);listener(!!registration?.waiting);return()=>{listeners.delete(listener);};}
export async function registerAppUpdate(){
 if(!('serviceWorker' in navigator))return;
 try{
  registration=await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'});
  notify();
  registration.addEventListener('updatefound',()=>{
   const worker=registration?.installing;
   worker?.addEventListener('statechange',()=>{if(worker.state==='installed'||worker.state==='redundant')notify();});
  });
  // An installed worker can transition between registration and attaching listener.
  registration.installing?.addEventListener('statechange',notify);
  await registration.update();
  notify();
 }catch(e){console.warn('Offline cache niet beschikbaar',e);}
}
export function activateAppUpdate():Promise<boolean>{
 const worker=registration?.waiting;
 if(!worker)return Promise.resolve(false);
 return new Promise(resolve=>{
  let timeout:ReturnType<typeof setTimeout>;
  const reload=()=>{clearTimeout(timeout);location.reload();resolve(true);};
  navigator.serviceWorker.addEventListener('controllerchange',reload,{once:true});
  timeout=setTimeout(()=>{navigator.serviceWorker.removeEventListener('controllerchange',reload);resolve(false);},10000);
  try{worker.postMessage({type:'ACTIVATE_UPDATE'});}catch{clearTimeout(timeout);navigator.serviceWorker.removeEventListener('controllerchange',reload);resolve(false);}
 });
}
