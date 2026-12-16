// CSS is the single source of truth for the canvas and DOM palettes.
export function canvasColor(name:string):string{
 return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}
export function watchCanvasTheme(paint:()=>void):()=>void{
 const observer=new MutationObserver(paint);
 observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
 return()=>observer.disconnect();
}
