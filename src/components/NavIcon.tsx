export type NavIconName='home'|'history'|'tracker'|'routes'|'live';

/** Original 24 px icon family with a shared optical size and rounded strokes.
 * The label on the navigation button supplies its accessible name. */
export function NavIcon({name,recording=false}:{name:NavIconName;recording?:boolean}){
 return <svg className="nav-icon" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
  {name==='home'?<>
   <path d="M3.3 10.1 12 3l8.7 7.1M5.2 9v10.2a1.4 1.4 0 0 0 1.4 1.4h10.8a1.4 1.4 0 0 0 1.4-1.4V9"/>
   <path d="M10 20.6v-6.1h4v6.1"/>
  </>:name==='history'?<>
   <rect x="3.6" y="12.2" width="3.7" height="7.9" rx="1"/>
   <rect x="10.15" y="8.1" width="3.7" height="12" rx="1"/>
   <rect x="16.7" y="3.9" width="3.7" height="16.2" rx="1"/>
  </>:name==='tracker'?<>
   <circle cx="12" cy="12" r="9.1"/>
   <circle cx="12" cy="12" r={recording?5.5:5.1} fill="currentColor" stroke="none"/>
  </>:name==='routes'?<>
   <circle cx="5.3" cy="18.1" r="2.1"/>
   <circle cx="18.7" cy="5.9" r="2.1"/>
   <path d="M7.4 18.1h8.5a3.2 3.2 0 0 0 0-6.4H8.1a2.9 2.9 0 0 1 0-5.8h8.5"/>
  </>:<>
   <path d="M2.8 12H6l2.2-5.8 3.2 11.6 3.2-9.2 2.3 3.4h4.3"/>
  </>}
 </svg>;
}
