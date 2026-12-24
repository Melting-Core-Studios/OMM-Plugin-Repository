import fs from 'node:fs';
import path from 'node:path';
import {randomUUID,randomBytes} from 'node:crypto';
import {diagnosticResults} from './diagnostics.mjs';
import {DIAGNOSTIC_IDS,activeAddon,addonReport,realLocationStatus,csvCell} from './catalog.mjs';

export const SAMPLE_MS=60_000,RETENTION_MS=90*86400000,MAX_INTERVALS=50_000,MAX_LOCATIONS=10_000;
const maintenanceId='operations.maintenance',historyId='reports.incident-history',slaId='reports.availability';
const statuses=['online','degraded','offline','unknown','suppressed'];
const blank=()=>({version:1,windows:[],closed:[],open:[],sampledAt:0,truncated:false});
const string=(v,max=200)=>String(v??'').replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,max);
const stamp=n=>new Date(n).toISOString();
const validTime=n=>Number.isSafeInteger(n)&&n>=0&&n<=8.64e15;
const validKey=k=>typeof k==='string'&&/^(branch|mist):[^\x00-\x1f\x7f]{1,512}$/.test(k);
const validWindow=w=>w&&typeof w.id==='string'&&validKey(w.location)&&validTime(w.start)&&validTime(w.end)&&w.start<w.end&&typeof w.reason==='string';
const validInterval=w=>w&&validKey(w.key)&&statuses.includes(w.status)&&validTime(w.start)&&validTime(w.end)&&w.start<=w.end&&typeof w.name==='string';
function read(file){
 try{
  const v=JSON.parse(fs.readFileSync(file,'utf8'));
  if(v.version!==1||!Array.isArray(v.windows)||!Array.isArray(v.closed)||!Array.isArray(v.open)||v.windows.length>300||v.closed.length>MAX_INTERVALS||v.open.length>MAX_LOCATIONS||!v.windows.every(validWindow)||![...v.closed,...v.open].every(validInterval))throw Error('Invalid operations data');
  return {...blank(),...v};
 }catch(e){if(e.code==='ENOENT')return blank();throw Error('Unable to read saved maintenance and history data');}
}
function save(file,state,beforeWrite){
 beforeWrite?.();
 const tmp=file+'.'+randomBytes(8).toString('hex')+'.tmp';
 try{fs.writeFileSync(tmp,JSON.stringify(state),{flag:'wx',mode:0o600});fs.renameSync(tmp,file);}finally{try{fs.unlinkSync(tmp)}catch{}}
}
const csv=(filename,rows)=>({filename,mime:'text/csv;charset=utf-8',text:'\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n'});
const historyIds=[historyId,slaId,...DIAGNOSTIC_IDS];
const historyEnabled=a=>historyIds.some(id=>activeAddon(a,id));
function prune(next,time){
 const cutoff=time-RETENTION_MS;
 next.closed=next.closed.filter(s=>s.end>cutoff).map(s=>s.start<cutoff?{...s,start:cutoff}:s);
 if(next.closed.length>MAX_INTERVALS){next.closed=next.closed.slice(-MAX_INTERVALS);next.truncated=true;}
 next.windows=next.windows.filter(w=>w.end>cutoff);
}
function advance(state,locations,time,first=false,record=true){
 const next={...state,closed:[...state.closed],open:[],windows:[...state.windows],sampledAt:time};
 const current=new Map(locations.slice(0,MAX_LOCATIONS).map(s=>[s.key,s]));
 if(locations.length>MAX_LOCATIONS)next.truncated=true;
 for(const old of state.open){
  const entry=current.get(old.key);
  const gap=first||time-old.end>SAMPLE_MS*2||time<old.end;
  if(record&&entry&&entry.status===old.status&&!gap){
   next.open.push({...old,name:entry.name,end:time});current.delete(old.key);continue;
  }
  // Never extrapolate during service downtime, disabled recording, or missing locations.
  const end=!gap&&record&&entry?time:old.end;
  if(end>old.start)next.closed.push({...old,end});
 }
 if(record)for(const e of current.values())next.open.push({...e,start:time,end:time});
 prune(next,time);return next;
}
export function createOperations({dataDir,addons,branches,keyFor,notify=()=>{},now=Date.now,beforeWrite,onError=()=>{}}){
 const file=path.join(dataDir,'workspace-operations.json');
 let state=blank(),loadError=null,error=null,timer,queued,stopped=false,first=true,lastActive='',lastObserved=0;
 try{state=read(file);}catch(e){loadError=e.message;error=loadError;onError(e.message);}
 function persist(next){
  if(loadError)throw Error(loadError);
  save(file,next,beforeWrite);state=next;error=null;
 }
 function activeWindows(time=now()){
  return activeAddon(addons(),maintenanceId)?state.windows.filter(w=>w.start<=time&&w.end>time):[];
 }
 function suppression(saved={},time=now()){
  const active=activeWindows(time);if(!active.length)return saved;
  return {...saved,...Object.fromEntries(active.map(w=>[w.location,true]))};
 }
 function revision(time=now()){return activeWindows(time).map(w=>w.id).sort().join(',');}
 function locations(){
  return branches().map(b=>({key:keyFor(b),name:string(b.name)||'Unnamed location',status:realLocationStatus(b)}));
 }
 function reconcile(){
  if(stopped)return;
  clearTimeout(timer);
  const time=now(),enabled=historyEnabled(addons()),maintenance=activeAddon(addons(),maintenanceId);
  let nextTime=Infinity;
  // Notify at every actual maintenance boundary, even when no vendor data changes.
  const token=revision(time);
  if(lastActive!==token){lastActive=token;notify();}
  try{
   if(!loadError&&(enabled||state.open.length)){
    const entries=enabled?locations():[];
    const previous=new Map(state.open.map(o=>[o.key,o]));
    const changed=entries.length!==previous.size||entries.some(e=>{const p=previous.get(e.key);return !p||p.status!==e.status||p.name!==e.name;});
    if(first||changed||time-lastObserved>=SAMPLE_MS||!enabled&&state.open.length){
     persist(advance(state,entries,time,first,enabled));first=false;lastObserved=time;
    }
   }
  }catch(e){error='Operations history could not be saved';onError(error);first=true;lastObserved=time;}
  if(enabled)nextTime=Math.min(nextTime,time+Math.max(1000,SAMPLE_MS-(time-lastObserved)));
  if(maintenance)for(const w of state.windows){if(w.start>time)nextTime=Math.min(nextTime,w.start);if(w.end>time)nextTime=Math.min(nextTime,w.end);}
  if(Number.isFinite(nextTime)){timer=setTimeout(reconcile,Math.max(1,Math.min(2147483647,nextTime-time)));timer.unref?.();}
 }
 function queue(){if(stopped||queued)return;queued=setTimeout(()=>{queued=null;reconcile();},50);queued.unref?.();}
 function directory(){
  if(!Object.hasOwn(addons()||{},maintenanceId))throw Error('Install Maintenance Windows first');
  if(loadError)throw Error(loadError);
  const rows=branches().map(b=>({id:keyFor(b),name:string(b.name)||'Unnamed location'})).sort((a,b)=>a.name.localeCompare(b.name));
  const names=new Map(rows.map(r=>[r.id,r.name]));
  const time=now(),enabled=activeAddon(addons(),maintenanceId);
  return {now:time,locations:rows,windows:state.windows.map(w=>({...w,name:names.get(w.location)||'Removed location',state:w.end<=time?'Ended':!enabled?'Disabled':w.start<=time?'Active':'Scheduled'})).sort((a,b)=>b.start-a.start),error};
 }
 function clearWindows(){
  if(!state.windows.length)return;
  persist({...state,windows:[]});reconcile();notify();
 }
 function mutate(input){
  if(!Object.hasOwn(addons()||{},maintenanceId))throw Error('Install Maintenance Windows first');
  if(loadError)throw Error(loadError);
  const time=now(),next={...state,windows:[...state.windows]};
  if(input?.action==='remove'){
   if(!next.windows.some(w=>w.id===input.id))throw Error('Maintenance window not found');
   next.windows=next.windows.filter(w=>w.id!==input.id);
  }else if(input?.action==='schedule'){
   const {location,start,end}=input;
   if(!validKey(location)||!branches().some(b=>keyFor(b)===location))throw Error('Select an existing location');
   if(!validTime(start)||!validTime(end)||end<=Math.max(time,start)||start<time-5*60000||start>time+RETENTION_MS||end-start>30*86400000)throw Error('Choose a valid future window (maximum duration 30 days)');
   if(next.windows.filter(w=>w.end>time).length>=200)throw Error('Too many planned maintenance windows');
   // Keep the scope explicit; never allow wildcard suppression.
   next.windows.push({id:randomUUID(),location,start,end,reason:string(input.reason,160)});
   const active=next.windows.filter(w=>w.end>time);
   const ended=next.windows.filter(w=>w.end<=time&&w.end>time-RETENTION_MS).slice(-(300-active.length));
   next.windows=[...ended,...active];
  }else throw Error('Invalid maintenance action');
  persist(next);reconcile();notify();return directory();
 }
 function report(id,rows){
  const time=now(),a=addons();
  if(!historyIds.includes(id))return addonReport(a,id,rows,time);
  if(!activeAddon(a,id))throw Error('Enable the report extension first');
  if(loadError)throw Error(loadError);reconcile();
  if(error)throw Error(error);
  const all=[...state.closed,...state.open];
  if(DIAGNOSTIC_IDS.includes(id)){
   const {columns,rows:results,observed}=diagnosticResults(id,a[id],all,time);
   const filename=id.slice('diagnostics.'.length)+'-'+a[id].days+'d-'+stamp(time).slice(0,10)+'.csv';
   return {...csv(filename,[columns,...results]),preview:{
    columns,rows:results.slice(0,10),total:results.length,observed,truncated:state.truncated,asOf:stamp(state.sampledAt)
   }};
  }
  if(id===historyId){
   const cutoff=time-RETENTION_MS;
   const records=all.filter(o=>o.end>=cutoff).sort((a,b)=>b.start-a.start||a.name.localeCompare(b.name));
   return csv('incident-history-'+stamp(time).slice(0,10)+'.csv',[
    ['Location','Status','Start UTC','Last observed UTC','Duration seconds','Retention cap reached'],
    ...records.map(o=>[o.name,o.status,stamp(Math.max(o.start,cutoff)),stamp(o.end),Math.max(0,o.end-Math.max(o.start,cutoff))/1000,state.truncated?'Yes':'No'])
   ]);
  }
  const {days,target}=a[slaId],period=days*86400000,cutoff=time-period;
  const totals=new Map();
  for(const b of rows){const key=keyFor(b);totals.set(key,{name:string(b.name),durations:Object.fromEntries(statuses.map(s=>[s,0]))});}
  for(const s of all){
   const duration=Math.max(0,Math.min(time,s.end)-Math.max(cutoff,s.start));
   if(!duration)continue;
   if(!totals.has(s.key))totals.set(s.key,{name:s.name,durations:Object.fromEntries(statuses.map(s=>[s,0]))});
   totals.get(s.key).durations[s.status]+=duration;
  }
  const pct=(n,d)=>d>0?(100*n/d).toFixed(4):'';
  const lines=[['Location','Period days','Target %','Availability % (online + degraded)','Operational %','Observed known coverage %','Online seconds','Degraded seconds','Offline seconds','Unknown seconds','Suppressed seconds','Unobserved seconds','Observed target result']];
  for(const {name,durations:d} of [...totals.values()].sort((a,b)=>a.name.localeCompare(b.name))){
   const known=d.online+d.degraded+d.offline,observed=known+d.unknown+d.suppressed;
   const result=!known?'No data':known<period*.95?'Insufficient coverage':100*(d.online+d.degraded)/known>=target?'Met':'Below target';
   lines.push([name,days,target,pct(d.online+d.degraded,known),pct(d.online,known),pct(known,period),...statuses.map(s=>d[s]/1000),Math.max(0,period-observed)/1000,result]);
  }
  return csv('availability-'+days+'d-'+stamp(time).slice(0,10)+'.csv',lines);
 }
 return {suppression,revision,queue,reconcile,directory,mutate,clearWindows,report,close(){stopped=true;clearTimeout(timer);clearTimeout(queued);}};
}
