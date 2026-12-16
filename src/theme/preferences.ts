export type ThemePreference='light'|'dark'|'system';
export type ResolvedTheme='light'|'dark';
export const THEME_KEY='alpine-lab-theme';
export function parseTheme(value:string|null|undefined):ThemePreference{
 return value==='light'||value==='dark'||value==='system'?value:'dark';
}
export function resolveTheme(preference:ThemePreference,systemDark:boolean):ResolvedTheme{
 return preference==='system'?(systemDark?'dark':'light'):preference;
}
