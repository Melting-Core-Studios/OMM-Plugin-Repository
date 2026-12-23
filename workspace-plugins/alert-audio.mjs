import {realLocationStatus} from './catalog.mjs';
export const criticalIds=branches=>new Set((branches||[]).filter(b=>realLocationStatus(b)==='offline').map(b=>String(b.id)));
export function criticalArrivals(previous,current){
 return previous!==null&&[...current].some(id=>!previous.has(id));
}
// No audio device allocation until the viewer explicitly clicks. One short
// sound per burst; never repeat for ongoing incidents or simulated incidents.
export function createAlertAudio({Audio=globalThis.AudioContext||globalThis.webkitAudioContext,now=Date.now}={}){
 let context,previous=null,enabled=false,last=-Infinity,generation=0;
 function tone(){
  if(!enabled||!context||context.state!=='running'||now()-last<1500)return;
  last=now();
  try{
   const t=context.currentTime,gain=context.createGain(),osc=context.createOscillator();
   osc.type='sine';osc.frequency.setValueAtTime(660,t);osc.frequency.setValueAtTime(880,t+.12);
   gain.gain.setValueAtTime(0,t);gain.gain.linearRampToValueAtTime(.12,t+.025);gain.gain.exponentialRampToValueAtTime(.001,t+.28);
   osc.connect(gain);gain.connect(context.destination);osc.onended=()=>{osc.disconnect();gain.disconnect();};osc.start(t);osc.stop(t+.3);
  }catch{}
 }
 async function enable(){
  if(!Audio)throw Error('Sound is unavailable in this browser');
  const g=++generation;
  try{
   context??=new Audio();await context.resume();
   if(g!==generation)return false;
   if(context.state!=='running')throw Error('Sound is blocked by this browser');
   enabled=true;last=-Infinity;tone();return true;
  }catch(e){if(g===generation)disable(false);throw e;}
 }
 function disable(reset=true){generation++;enabled=false;if(reset)previous=null;const old=context;context=undefined;try{old?.close().catch(()=>{});}catch{}}
 function observe(branches){
  const next=criticalIds(branches);
  if(criticalArrivals(previous,next))tone();
  previous=next;
 }
 return {enable,disable,observe,isEnabled:()=>enabled};
}
