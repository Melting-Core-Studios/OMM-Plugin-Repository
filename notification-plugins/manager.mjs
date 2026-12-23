import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {NOTIFICATION_PLUGINS,notificationPlugin,DEFAULT_NOTIFICATION_EVENTS} from './catalog.mjs';
import {realLocationStatus} from '../workspace-plugins/catalog.mjs';
import {validateNotificationConfig,buildNotificationRequest,evaluateNotificationResponse} from './adapters.mjs';
import {sendNotificationRequest} from './transport.mjs';

export const MAX_NOTIFICATION_QUEUE=500,MAX_NOTIFICATION_LOCATIONS=10000,MAX_NOTIFICATION_ATTEMPTS=5;
const DAY=86400000,MIN_INTERVAL=1000,MAX_AGE=DAY,RETRY=[15000,60000,300000,900000,3600000];
const AAD=Buffer.from('omm-notifications-v1');
const fresh=()=>({version:1,plugins:{}});
const record=()=>({enabled:false,revision:crypto.randomUUID(),config:null,observed:{},queue:[],recent:[],accepted:0,failed:0,dropped:0,nextSendAt:0,lastTestAt:0});
const safeKey=k=>typeof k==='string'&&/^(?:branch|mist):[^\x00-\x1f\x7f]{1,512}$/.test(k);
const count=v=>Number.isSafeInteger(v)&&v>=0?v:0;
const text=(v,max=200)=>String(v??'').replace(/[\x00-\x1f\x7f]/g,' ').slice(0,max);
const goodKey=k=>typeof k==='string'&&/^[a-f0-9]{64}$/i.test(k);
const err=(message,status=400)=>Object.assign(Error(message),{status});
function encrypt(value,key){
 const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',Buffer.from(key,'hex'),iv);cipher.setAAD(AAD);
 const out=Buffer.concat([cipher.update(JSON.stringify(value)),cipher.final()]);
 return Buffer.concat([iv,cipher.getAuthTag(),out]).toString('base64');
}
function decrypt(file,key){
 if(!goodKey(key))throw Error('Configure DATA_ENCRYPTION_KEY');
 const data=Buffer.from(fs.readFileSync(file,'utf8'),'base64');
 if(data.length<29)throw Error('Invalid data');
 const decipher=crypto.createDecipheriv('aes-256-gcm',Buffer.from(key,'hex'),data.subarray(0,12));decipher.setAAD(AAD);decipher.setAuthTag(data.subarray(12,28));
 const value=JSON.parse(Buffer.concat([decipher.update(data.subarray(28)),decipher.final()]).toString());
 if(value.version!==1||!value.plugins||typeof value.plugins!=='object'||Array.isArray(value.plugins))throw Error('Invalid data');
 for(const [id,r] of Object.entries(value.plugins)){
  if(!notificationPlugin(id)||!r||typeof r.enabled!=='boolean'||typeof r.revision!=='string'||!r.observed||Array.isArray(r.observed)||Object.keys(r.observed).length>MAX_NOTIFICATION_LOCATIONS||!Array.isArray(r.queue)||r.queue.length>MAX_NOTIFICATION_QUEUE||!Array.isArray(r.recent)||r.recent.length>25)throw Error('Invalid data');
  if(r.config)validateNotificationConfig(id,r.config,r.config);
  if(r.enabled&&!r.config)throw Error('Invalid data');
 }
 return value;
}
const recent=(r,item,result,time)=>[...r.recent,{id:item.id,type:item.type,name:item.name,at:time,result}].slice(-25);
function project(r,plugin){
 if(!r)return {installed:false,enabled:false,configured:false,fields:Object.fromEntries(plugin.fields.filter(f=>!f.secret).map(f=>[f.key,f.default||''])),present:{},events:DEFAULT_NOTIFICATION_EVENTS,pending:0,recent:[]};
 const config=r.config;
 return {installed:true,enabled:r.enabled,configured:!!config,fields:Object.fromEntries(plugin.fields.filter(f=>!f.secret).map(f=>[f.key,config?.fields[f.key]??f.default??''])),present:Object.fromEntries(plugin.fields.filter(f=>f.secret).map(f=>[f.key,!!config?.fields[f.key]])),events:config?.events||DEFAULT_NOTIFICATION_EVENTS,pending:r.queue.length,accepted:r.accepted,failed:r.failed,dropped:r.dropped,recent:[...r.recent].reverse()};
}
function snapshot(branches,keyFor){
 const result=new Map();
 for(const b of branches){
  let key;try{key=keyFor(b);}catch{continue;}if(!safeKey(key)||result.has(key))continue;
  result.set(key,{key,name:text(b.name)||'Unnamed location',status:realLocationStatus(b),total:count(b.counts?.total),offline:count(b.counts?.offline)});
  if(result.size>=MAX_NOTIFICATION_LOCATIONS)break;
 }
 return result;
}
const baseline=(rows,time)=>Object.fromEntries([...rows].map(([key,b])=>[key,{status:b.status,level:null,seenAt:time}]));
function makeEvent(type,b,time){return {id:crypto.randomUUID(),type,key:b.key,name:b.name,total:b.total,offline:b.offline,at:time,attempts:0,nextAt:time};}
export function reconcileNotifications(r,rows,time){
 // Per-provider tracking prevents a reconnect, disabled integration or TEST
 // override from replaying every currently active incident.
 let changed=false,queue=r.queue,observed={...r.observed},dropped=r.dropped,tracked=Object.keys(r.observed).length;
 function discard(key){const next=queue.filter(q=>q.key!==key);if(next.length!==queue.length){queue=next;changed=true;}}
 function append(type,b){
  if(queue.length>=MAX_NOTIFICATION_QUEUE){dropped++;changed=true;return false;}
  queue=[...queue,makeEvent(type,b,time)];changed=true;return true;
 }
 for(const [key,b] of rows){
  const old=observed[key];
  if(!old&&tracked>=MAX_NOTIFICATION_LOCATIONS)continue;
  if(!old)tracked++;
  let next=old?{...old}:{status:'unknown',level:null,seenAt:time};
  if(b.status==='suppressed'){
   discard(key);next.status='suppressed';next.level=null;
  }else if(b.status==='online'){
   if(next.level&&r.config.events.recovery)append('recovery',b);
   next.status='online';next.level=null;
  }else if(b.status==='offline'){
   if(r.config.events.critical&&next.status!=='offline'&&next.level!=='critical'){
    if(append('critical',b))next.level='critical';
   }
   next.status='offline';
  }else if(b.status==='degraded'){
   if(r.config.events.degraded&&next.status!=='degraded'&&next.status!=='offline'&&!next.level){
    if(append('degraded',b))next.level='degraded';
   }
   next.status='degraded';
  }
  // Unknown is not a recovery. Retain the last decisive status across stale
  // telemetry; an unannounced first known outage still triggers normally.
  if(!old||next.status!==old.status||next.level!==old.level||time-old.seenAt>=DAY){next.seenAt=time;observed[key]=next;changed=true;}
 }
 for(const [key,old] of Object.entries(observed))if(!rows.has(key)){
  // A temporary empty inventory during startup must not reset all baselines.
  if(time-old.seenAt>7*DAY){delete observed[key];changed=true;discard(key);}
 }
 return changed?{...r,observed,queue,dropped}:r;
}
export function createNotificationManager({dataDir,encryptionKey,branches,keyFor,source='Open Map Monitor',now=Date.now,beforeWrite=()=>{},send=sendNotificationRequest,onError=()=>{}}){
 const file=path.join(dataDir,'notification-plugins.enc');
 let state=fresh(),loadError=null,error=null,timer,scheduled,closed=false,running=false,blockedUntil=0;
 const inflight=new Map(),tests=new Map();
 try{if(fs.existsSync(file))state=decrypt(file,encryptionKey);}catch{loadError='Could not decrypt saved notification settings. Check the original encryption key and persistent storage.';onError(loadError);}
 function save(next){
  if(loadError)throw err(loadError,503);
  if(!goodKey(encryptionKey))throw err('Configure DATA_ENCRYPTION_KEY before installing notification plugins',503);
  beforeWrite();
  const temp=file+'.'+crypto.randomBytes(8).toString('hex')+'.tmp';
  try{fs.writeFileSync(temp,encrypt(next,encryptionKey),{flag:'wx',mode:0o600});fs.renameSync(temp,file);}
  finally{try{fs.unlinkSync(temp)}catch{}}
  state=next;error=null;blockedUntil=0;
 }
 function replace(id,value){
  const plugins={...state.plugins};if(value)plugins[id]=value;else delete plugins[id];save({version:1,plugins});
 }
 function catalogue(){return {plugins:Object.fromEntries(NOTIFICATION_PLUGINS.map(p=>[p.id,project(state.plugins[p.id],p)])),error:loadError||error};}
 function failure(){error='Notification storage is unavailable; delivery is paused';blockedUntil=now()+60000;onError(error);}
 function stopDelivery(id){inflight.get(id)?.controller.abort();tests.get(id)?.abort();}
 function schedule(){
  clearTimeout(timer);if(closed||running||loadError)return;
  const time=now();let due=Infinity;
  for(const r of Object.values(state.plugins))if(r.enabled&&r.queue.length){
   // Preserve observation order for each provider, including restoration.
   due=Math.min(due,Math.max(r.queue[0].nextAt,r.nextSendAt||0,blockedUntil));
  }
  if(Number.isFinite(due)){timer=setTimeout(()=>void drain(),Math.max(1,Math.min(2147483647,due-time)));timer.unref?.();}
 }
 function reconcile(){
  if(closed||loadError||!Object.values(state.plugins).some(r=>r.enabled))return;
  try{
   const time=now(),rows=snapshot(branches(),keyFor),plugins={...state.plugins};let changed=false;
   for(const [id,r] of Object.entries(plugins))if(r.enabled){
    const next=reconcileNotifications(r,rows,time);
    if(next!==r){plugins[id]=next;changed=true;}
   }
   if(changed){
    save({version:1,plugins});
    for(const [id,p] of inflight)if(!state.plugins[id]?.queue.some(q=>q.id===p.item))p.controller.abort();
   }
  }catch{failure();}
  schedule();
 }
 function queue(){if(closed||scheduled||!Object.values(state.plugins).some(r=>r.enabled))return;scheduled=setTimeout(()=>{scheduled=null;reconcile();},50);scheduled.unref?.();}
 async function attempt(id,revision,config,item,controller){
  try{
   const request=buildNotificationRequest(id,config,item,source);
   const response=await send({...request,signal:controller.signal});
   return evaluateNotificationResponse(id,response,now());
  }catch{return {ok:false,retry:true,retryAfter:0,message:'Connection failed or timed out'};}
 }
 async function deliver(id){
  const r=state.plugins[id],time=now(),item=r?.queue[0];
  if(!r?.enabled||!item||Math.max(item.nextAt,r.nextSendAt||0,blockedUntil)>time)return;
  if(time-item.at>MAX_AGE||item.attempts>=MAX_NOTIFICATION_ATTEMPTS){
   replace(id,{...r,queue:r.queue.slice(1),failed:r.failed+1,recent:recent(r,item,'Delivery expired or retry limit reached',time),nextSendAt:time+MIN_INTERVAL});return;
  }
  const claimed={...item,attempts:item.attempts+1,nextAt:time+RETRY[item.attempts]};
  // Claim the attempt durably before any external request. Retrying an
  // ambiguous timeout is at-least-once, with the same stable event identifier.
  replace(id,{...r,queue:[claimed,...r.queue.slice(1)],nextSendAt:time+MIN_INTERVAL});
  const controller=new AbortController();inflight.set(id,{controller,item:item.id});
  const result=await attempt(id,r.revision,r.config,claimed,controller);
  inflight.delete(id);
  const latest=state.plugins[id];if(closed||!latest?.enabled||latest.revision!==r.revision||latest.queue[0]?.id!==item.id)return;
  const done=now();
  if(result.ok||!result.retry||claimed.attempts>=MAX_NOTIFICATION_ATTEMPTS||done-item.at>MAX_AGE){
   replace(id,{...latest,queue:latest.queue.slice(1),accepted:latest.accepted+(result.ok?1:0),failed:latest.failed+(result.ok?0:1),recent:recent(latest,claimed,result.message,done),nextSendAt:done+MIN_INTERVAL});
  }else{
   replace(id,{...latest,queue:[{...claimed,nextAt:done+Math.max(RETRY[claimed.attempts-1],result.retryAfter||0)},...latest.queue.slice(1)],recent:recent(latest,claimed,'Retry scheduled: '+result.message,done),nextSendAt:done+MIN_INTERVAL});
  }
 }
 async function drain(){
  if(closed||running||loadError)return;running=true;
  try{
   // Recheck suppression immediately before every batch of deliveries.
   reconcile();
   if(now()<blockedUntil)return;
   const due=Object.keys(state.plugins).filter(id=>{const r=state.plugins[id];return r.enabled&&r.queue.length&&Math.max(r.queue[0].nextAt,r.nextSendAt||0)<=now();});
   // Bound parallel network work; a slow service does not block every other.
   for(let i=0;i<due.length&&!closed;i+=3)await Promise.all(due.slice(i,i+3).map(id=>deliver(id).catch(failure)));
  }finally{running=false;schedule();}
 }
 async function mutate(id,input){
  const plugin=notificationPlugin(id);if(!plugin||!input||typeof input.action!=='string')throw err('Unknown notification plugin or action');
  if(loadError)throw err(loadError,503);
  const old=state.plugins[id],time=now();
  switch(input.action){
  case 'install':if(!old)replace(id,record());break;
  case 'remove':if(old){replace(id,null);stopDelivery(id);}break;
  case 'disable':if(!old)throw err('Install the plugin first');replace(id,{...old,enabled:false,revision:crypto.randomUUID(),queue:[],observed:{}});stopDelivery(id);break;
  case 'configure':{
   if(!old)throw err('Install the plugin first');
   const config=validateNotificationConfig(id,input,old.config||{});
   // Route changes deliberately disable delivery; test and explicitly enable.
   replace(id,{...old,config,enabled:false,revision:crypto.randomUUID(),observed:{},queue:[]});stopDelivery(id);break;
  }
  case 'enable':
   if(!old?.config)throw err('Save the provider settings first');
   if(!old.enabled){const rows=snapshot(branches(),keyFor);replace(id,{...old,enabled:true,revision:crypto.randomUUID(),queue:[],observed:baseline(rows,time)});}break;
  case 'test':{
   if(!old?.config)throw err('Save the provider settings first');
   if(tests.has(id)||old.lastTestAt&&time-old.lastTestAt<15000)throw err('Wait 15 seconds before another test notification',429);
   replace(id,{...old,lastTestAt:time});
   const item=makeEvent('test',{key:'',name:'Test notification',total:0,offline:0},time),controller=new AbortController();
   tests.set(id,controller);let result;
   try{result=await attempt(id,old.revision,old.config,item,controller);}finally{tests.delete(id);}
   const latest=state.plugins[id];if(latest?.revision!==old.revision)throw err('Configuration changed during the test',409);
   replace(id,{...latest,recent:recent(latest,item,result.message,now())});
   schedule();return {...catalogue(),test:{ok:result.ok,message:result.message}};
  }
  default:throw err('Unknown notification plugin action');
  }
  schedule();return catalogue();
 }
 queue();schedule();
 return {catalogue,mutate,queue,reconcile,drain,close(){closed=true;clearTimeout(timer);clearTimeout(scheduled);for(const id of new Set([...inflight.keys(),...tests.keys()]))stopDelivery(id);}};
}
