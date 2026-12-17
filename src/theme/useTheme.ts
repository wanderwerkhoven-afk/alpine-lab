import {useEffect,useLayoutEffect,useState} from 'react';
import {parseTheme,resolveTheme,THEME_KEY,type ThemePreference} from './preferences.ts';

function storedTheme():ThemePreference{
 try{return parseTheme(localStorage.getItem(THEME_KEY));}catch{return 'dark';}
}
function systemIsDark(){return typeof window.matchMedia!=='function'||window.matchMedia('(prefers-color-scheme: dark)').matches;}
export function useTheme(){
 const [preference,setPreference]=useState<ThemePreference>(storedTheme);
 const [systemDark,setSystemDark]=useState(systemIsDark);
 const resolved=resolveTheme(preference,systemDark);
 useEffect(()=>{
  if(typeof window.matchMedia!=='function')return;
  const media=window.matchMedia('(prefers-color-scheme: dark)');
  const change=()=>setSystemDark(media.matches);
  change();if(typeof media.addEventListener==='function'){media.addEventListener('change',change);return()=>media.removeEventListener('change',change);}
  if(typeof media.addListener==='function'){media.addListener(change);return()=>media.removeListener(change);}
 },[]);
 useLayoutEffect(()=>{
  document.documentElement.dataset.theme=resolved;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',resolved==='dark'?'#101820':'#F3F6F7');
 },[resolved]);
 function choose(value:ThemePreference){
  setPreference(value);
  try{localStorage.setItem(THEME_KEY,value);}catch{/* preference remains in memory if storage is unavailable */}
 }
 return {preference,resolved,choose};
}
