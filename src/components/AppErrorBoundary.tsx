import React from 'react';
export class AppErrorBoundary extends React.Component<{children:React.ReactNode;onRetry:()=>void},{failed:boolean}>{
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 componentDidCatch(error:Error){console.error('Alpine Lab renderfout',error);}
 render(){
  if(!this.state.failed)return this.props.children;
  return <main className="shell"><section className="panel"><h1>Alpine Lab</h1><p role="alert">Er ging iets mis met het scherm. Je lokaal opgeslagen opnames worden niet gewist.</p><button className="primary full" onClick={this.props.onRetry}>Opnieuw laden</button></section></main>;
 }
}
