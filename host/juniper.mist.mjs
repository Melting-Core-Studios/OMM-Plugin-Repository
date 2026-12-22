/** Host-side inventory support for the immutable 1.0.0 release. The signed
 * adapter performs discovery and signature verification. Observe its existing
 * page responses to include sites without devices, and request optional groups. */
import {inventory,rows,signedEvents} from '../sources/juniper.mist/src/topology.mjs';
import {AsyncLocalStorage} from 'node:async_hooks';
export async function connect(createPlugin,config,broker,now=()=>new Date().toISOString()){
 const context=new AsyncLocalStorage();
 const base='https://'+config.host+'/api/v1/orgs/'+encodeURIComponent(config.orgId)+'/';
 const adapter=await createPlugin({now,emit(){},async request(input){
  const run=context.getStore(),url=new URL(input.url);
  if(!run||![base+'sites',base+'stats/devices'].includes(url.origin+url.pathname)||url.username||url.password)throw Error('Unexpected inventory request');
  const response=await broker(input);
  if(response.status===200){
   const pages=url.pathname.endsWith('/sites')?run.sites:run.devices;
   const page=Number(url.searchParams.get('page'));
   if(page!==pages.length+1||Number(url.searchParams.get('limit'))!==100)throw Error('Invalid Mist pagination');
   pages.push(rows(JSON.parse(response.body)));
  }
  return response;
 }});
 await adapter.initialize(config);
 await adapter.enable();
 async function groups(){
  const all=[];
  for(let page=1;page<=50;page++){
   const result=await broker({url:base+'sitegroups?limit=100&page='+page,headers:{Authorization:'Token '+config.apiToken,Accept:'application/json'}});
   if(result.status!==200)throw Error('Groups unavailable');
   const part=rows(JSON.parse(result.body));all.push(...part);
   if(part.length<100)return all;
  }
  throw Error('Site group pagination limit reached');
 }
 const collect=pages=>{
  if(!pages.length||pages.at(-1).length===100||pages.slice(0,-1).some(p=>p.length!==100))throw Error('Incomplete Mist inventory');
  return pages.flat();
 };
 return {
  async discover(){
   const run={sites:[],devices:[]};
   const result=await context.run(run,()=>adapter.discover());
   const sites=collect(run.sites),devices=collect(run.devices);
   if(!result.ok||sites.length!==result.sites||devices.length!==result.devices)throw Error('Incomplete Mist inventory totals');
   return inventory(sites,devices,sites.length?await groups().catch(()=>undefined):[]);
  },
  async webhook(bytes,headers){
   if(config.disableWebhooks||!config.webhookSecret)throw Error('Webhook disabled');
   const outcome=await adapter.webhook({raw:bytes.toString('base64'),headers});
   if(!outcome?.verified)throw Error('Invalid signature');
   return signedEvents(JSON.parse(bytes.toString('utf8')),config.orgId,now());
  },
  stop:()=>adapter.stop()
 };
}

// Load only this pinned, trusted release from the local checkout. Verify both
// the catalogue and exact archive bytes before importing its single module.
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {verifyRepository,downloadPlugin} from '../scripts/lib/plugin-repository.js';
import {brokerFetch} from '../scripts/lib/plugin-network.js';
export async function openAdapter(config,{keys,request=brokerFetch,now}={}){
 const index=JSON.parse(await readFile(new URL('../repo.json',import.meta.url)));
 const root='https://catalogue.invalid/repo.json';
 const release=verifyRepository(index,keys,root).items.find(x=>x.manifest.id==='juniper.mist'&&x.manifest.version==='1.0.0');
 if(!release||release.package.sha256!=='c97908360d24316d00ce1950f87c9310491498fca87f6687127a3eb17324b3ab')throw Error('Missing pinned Mist release');
 const archive=await readFile(new URL('../'+release.package.url,import.meta.url));
 const {files,runtime}=await downloadPlugin(release,{keys,fetchImpl:async()=>new Response(archive)});
 if(!runtime.permissions.networkHosts.includes(config.host)||!config.apiToken||!config.orgId||!/^[-a-zA-Z0-9_]+$/.test(config.orgId))throw Error('Invalid Mist configuration');
 const code=files.get(runtime.entrypoint);
 // The 1.0.0 adapter has module-level state. Separate each connection.
 const module=await import('data:text/javascript;base64,'+code.toString('base64')+'#'+randomUUID());
 return connect(module.createPlugin,config,input=>request(input,runtime.permissions.networkHosts),now);
}
