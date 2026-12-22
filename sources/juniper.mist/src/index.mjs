import {automaticRefreshMs,refreshDue} from './automatic-refresh.mjs';
import {createMistReceiver} from './mist-receiver.mjs';
const allowed=new Set(['api.mist.com','api.eu.mist.com','api.gc1.mist.com','api.gc2.mist.com','api.gc3.mist.com','api.gc4.mist.com','api.gc5.mist.com','api.gc6.mist.com','api.gc7.mist.com','api.ac2.mist.com','api.ac5.mist.com','api.ac6.mist.com']);
const conn=x=>typeof x?.connected==='boolean'?(x.connected?'online':'offline'):/^(connected|online|up)$/i.test(x?.status||x?.connection_status||'')?'online':/^(disconnected|offline|down)$/i.test(x?.status||x?.connection_status||'')?'offline':'unknown';
const field=(d,k)=>typeof d?.[k]==='string'?d[k]:'';
const address=s=>[s.address,s.city,s.state,s.country].filter(Boolean).join(', ');
function asEvents(devices,sites,timestamp){const lookup=new Map(sites.map(s=>[s.id,s]));return devices.filter(x=>x.mac||x.id||x.serial).map(d=>{const site=lookup.get(d.site_id),point=site?.latlng||{};return {deviceId:String(d.id||d.mac||d.serial),siteId:field(d,'site_id')||null,name:d.name||d.hostname||d.mac||d.serial,status:conn(d),timestamp,address:site?address(site):undefined,latitude:Number.isFinite(point.lat)?point.lat:null,longitude:Number.isFinite(point.lng)?point.lng:null};});}
function validConfig(c){if(!allowed.has(c.host)||!c.orgId||!c.apiToken)throw Error('Configure a supported Mist host, organization and API token');}
export function createPlugin(ctx){
 const state={config:null,lastSync:null,lastAttempt:null,lastError:null,sites:[],devices:[]};
 const receiver=createMistReceiver();
 let inFlight=null,active=true;
 const settings=c=>({amount:c?.automaticRefreshAmount===undefined?5:c.automaticRefreshAmount,unit:c?.automaticRefreshUnit===undefined?'minutes':c.automaticRefreshUnit});
 const clock=()=>{const t=Date.parse(ctx.now());if(!Number.isFinite(t))throw Error('Invalid runtime clock');return t;};
 async function emitBatches(events,config=state.config){for(let i=0;i<events.length;i+=100){if(!active||state.config!==config)return false;await ctx.emit(events.slice(i,i+100));}return active&&state.config===config;}
 function configure(config){
  automaticRefreshMs(settings(config));
  if(config.disableWebhooks!==undefined&&typeof config.disableWebhooks!=='boolean')throw Error('Invalid webhook switch');
  if(state.config&&(state.config.orgId!==config.orgId||state.config.host!==config.host)){
   state.sites=[];state.devices=[];state.lastSync=null;state.lastAttempt=null;receiver.reset();
  }
  state.config={...config};return {ok:true};
 }
 async function get(config,path){const r=await ctx.request({url:`https://${config.host}/api/v1/orgs/${encodeURIComponent(config.orgId)}${path}`,headers:{Authorization:`Token ${config.apiToken}`,Accept:'application/json'}});if(r.status!==200)throw Error(`Mist API returned HTTP ${r.status}`);return JSON.parse(r.body);}
 async function pages(config,endpoint){let all=[];for(let page=1;page<=50;page++){const data=await get(config,`${endpoint}${endpoint.includes('?')?'&':'?'}limit=100&page=${page}`);const part=Array.isArray(data)?data:Array.isArray(data.results)?data.results:Array.isArray(data.data)?data.data:[];all.push(...part);if(part.length<100)return all;}throw Error('Mist inventory pagination limit reached');}
 async function doSync(){
  const config=state.config;validConfig(config);
  const started=clock();state.lastAttempt=started;
  try{
   const results=await Promise.allSettled([pages(config,'/sites'),pages(config,'/stats/devices?type=all')]);
   const failed=results.find(result=>result.status==='rejected');if(failed)throw failed.reason;
   const [sites,devices]=results.map(result=>result.value);
   if(!active||state.config!==config)return {ok:true,skipped:true,reason:'configuration or lifecycle changed'};
   if(!await emitBatches(asEvents(devices,sites,new Date(started).toISOString()),config))return {ok:true,skipped:true,reason:'configuration or lifecycle changed'};
   state.sites=sites;state.devices=devices;state.lastSync=ctx.now();state.lastError=null;
   receiver.snapshot(devices,started);
   return {ok:true,sites:sites.length,devices:devices.length,lastSync:state.lastSync};
  }catch(e){if(state.config===config)state.lastError=e.message;throw e;}
 }
 function sync(){
  if(!active)return Promise.resolve({ok:true,skipped:true,reason:'disabled'});
  if(inFlight)return inFlight;
  inFlight=doSync().finally(()=>{inFlight=null;});return inFlight;
 }
 async function poll(){
  if(!refreshDue({settings:settings(state.config),lastAttempt:state.lastAttempt,lastSuccess:state.lastSync,now:clock(),enabled:active,inFlight:!!inFlight}))
   return {ok:true,skipped:true,reason:'not due'};
  return sync();
 }
 return {
  async initialize(config){return configure(config);},
  async configChanged(config){return configure(config);},
  async health(){return {ok:!state.lastError,configured:!!(state.config?.apiToken&&state.config?.orgId),lastSync:state.lastSync,lastAttempt:state.lastAttempt===null?null:new Date(state.lastAttempt).toISOString(),automaticRefreshMs:automaticRefreshMs(settings(state.config)),lastError:state.lastError,sites:state.sites.length,devices:state.devices.length,webhooks:receiver.stats().received,webhook:{...receiver.stats(),enabled:active&&state.config?.disableWebhooks!==true&&!!state.config?.webhookSecret,waitingForInventory:!state.lastSync,receiverPath:'/api/plugins/ingress/juniper.mist'}};},
  async enable(){active=true;return {ok:true};},async disable(){active=false;return {ok:true};},async stop(){active=false;return {ok:true};},
  discover:sync,poll,
  async webhook({raw,headers}){
   if(typeof raw!=='string'||raw.length>349528)throw Error('Mist webhook body too large');
   const result=receiver.receive({raw:Buffer.from(raw,'base64'),signature:headers?.['x-mist-signature-v2'],config:state.config,devices:state.devices,now:clock(),enabled:active});
   if(result.events.length)await emitBatches(result.events);
   const {events,...safe}=result;return safe;
  }
 };
}
