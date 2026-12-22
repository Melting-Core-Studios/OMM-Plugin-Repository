import {createHmac,timingSafeEqual} from 'node:crypto';
import {automaticRefreshMs,refreshDue} from './automatic-refresh.mjs';
const allowed=new Set(['api.mist.com','api.eu.mist.com','api.gc1.mist.com','api.gc2.mist.com','api.gc3.mist.com','api.gc4.mist.com','api.gc5.mist.com','api.gc6.mist.com','api.gc7.mist.com','api.ac2.mist.com','api.ac5.mist.com','api.ac6.mist.com']);
import {rows,inventory,observations,signedEvents} from './topology.mjs';
function validConfig(c){if(!allowed.has(c.host)||!c.orgId||!c.apiToken)throw Error('Configure a supported Mist host, organization and API token');}
export function createPlugin(ctx){
 const state={config:null,lastSync:null,lastAttempt:null,lastError:null,sites:[],devices:[],webhooks:0};
 let inFlight=null,active=true;
 const settings=c=>({amount:c?.automaticRefreshAmount===undefined?5:c.automaticRefreshAmount,unit:c?.automaticRefreshUnit===undefined?'minutes':c.automaticRefreshUnit});
 const clock=()=>{const t=Date.parse(ctx.now());if(!Number.isFinite(t))throw Error('Invalid runtime clock');return t;};
 async function emitBatches(events){for(let i=0;i<events.length;i+=100)await ctx.emit(events.slice(i,i+100));}
 function configure(config){automaticRefreshMs(settings(config));state.config={...config};return {ok:true};}
 async function get(config,path){const r=await ctx.request({url:`https://${config.host}/api/v1/orgs/${encodeURIComponent(config.orgId)}${path}`,headers:{Authorization:`Token ${config.apiToken}`,Accept:'application/json'}});if(r.status!==200)throw Error(`Mist API returned HTTP ${r.status}`);return JSON.parse(r.body);}
 async function pages(config,endpoint){let all=[];for(let page=1;page<=50;page++){const data=await get(config,`${endpoint}${endpoint.includes('?')?'&':'?'}limit=100&page=${page}`);const part=rows(data);all.push(...part);if(part.length<100)return all;}throw Error('Mist inventory pagination limit reached');}
 async function doSync({groupsProvidedByHost=false}={}){
  const config=state.config;validConfig(config);
  const started=clock();state.lastAttempt=started;
  try{
   const results=await Promise.allSettled([pages(config,'/sites'),pages(config,'/stats/devices?type=all')]);
   const failed=results.find(result=>result.status==='rejected');if(failed)throw failed.reason;
   const [sites,devices]=results.map(result=>result.value);
   const groups=groupsProvidedByHost?undefined:sites.length?await pages(config,'/sitegroups').catch(()=>undefined):[];
   const snapshot=inventory(sites,devices,groups);
   if(!active||state.config!==config)return {ok:true,skipped:true,reason:'configuration or lifecycle changed'};
   // Timestamp the observation at the beginning of the request so a newer
   // webhook cannot be overwritten by a slow inventory response.
   await emitBatches(observations(snapshot,new Date(started).toISOString()));
   state.sites=sites;state.devices=devices;state.lastSync=ctx.now();state.lastError=null;
   return {ok:true,sites:sites.length,devices:devices.length,lastSync:state.lastSync,mistInventory:snapshot};
  }catch(e){if(state.config===config)state.lastError=e.message;throw e;}
 }
 function sync(options){
  if(!active)return Promise.resolve({ok:true,skipped:true,reason:'disabled'});
  if(inFlight)return inFlight;
  inFlight=doSync(options).finally(()=>{inFlight=null;});return inFlight;
 }
 async function poll(options){
  if(!refreshDue({settings:settings(state.config),lastAttempt:state.lastAttempt,lastSuccess:state.lastSync,now:clock(),enabled:active,inFlight:!!inFlight}))
   return {ok:true,skipped:true,reason:'not due'};
  return sync(options);
 }
 return {
  async initialize(config){return configure(config);},
  async configChanged(config){return configure(config);},
  async health(){return {ok:!state.lastError,configured:!!(state.config?.apiToken&&state.config?.orgId),lastSync:state.lastSync,lastAttempt:state.lastAttempt===null?null:new Date(state.lastAttempt).toISOString(),automaticRefreshMs:automaticRefreshMs(settings(state.config)),lastError:state.lastError,sites:state.sites.length,devices:state.devices.length,webhooks:state.webhooks};},
  async enable(){active=true;return {ok:true};},async disable(){active=false;return {ok:true};},async stop(){active=false;return {ok:true};},
  discover:sync,poll,
  async webhook({raw,headers}){
   const secret=state.config.webhookSecret;
   if(!secret||state.config.disableWebhooks)throw Error('Mist webhook receiver is disabled');
   const data=Buffer.from(raw,'base64');
   const value=String(headers?.['x-mist-signature-v2']||'').trim().replace(/^sha256=/i,'');
   const expected=createHmac('sha256',secret).update(data).digest();
   if(!/^[a-f0-9]{64}$/i.test(value)||!timingSafeEqual(Buffer.from(value,'hex'),expected))throw Error('Invalid Mist signature');
   const msg=JSON.parse(data.toString('utf8')),events=signedEvents(msg,state.config.orgId,ctx.now());
   await emitBatches(events);state.webhooks++;
   return {ok:true,verified:true,received:(msg.events??msg.data?.events??[]).length,normalized:events.length};
  }
 };
}
