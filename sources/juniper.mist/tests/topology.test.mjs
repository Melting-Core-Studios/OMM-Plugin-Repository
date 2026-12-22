import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHmac} from 'node:crypto';
import {createPlugin} from '../src/index.mjs';
import {signedEvents} from '../src/topology.mjs';
import {openAdapter} from '../../../host/juniper.mist.mjs';
const keys=JSON.parse(readFileSync(new URL('../../../keys/trusted-keys.json',import.meta.url)));
const config={host:'api.eu.mist.com',orgId:'test-org',apiToken:'synthetic',webhookSecret:'test-only'};
const now=()=>new Date('2026-01-01').toISOString();
for(const kind of ['signed release','source']){
 test(kind+' shares complete site and webhook contracts',async()=>{
  let groupError=false,invalid=false;
  const request=async input=>{
   const url=new URL(input.url);
   assert.equal(url.host,config.host);
   if(url.pathname.endsWith('/sitegroups'))return {status:groupError?403:200,body:JSON.stringify([{id:'group',name:'Test',site_ids:['s1']}])};
   if(url.pathname.endsWith('/sites'))return {status:200,body:JSON.stringify(invalid?{}:[{id:'s1',name:'First',latlng:{lat:52,lng:5},sitegroup_ids:['group']},{id:'empty',name:'Empty'}])};
   return {status:200,body:JSON.stringify({results:[{id:'a',type:'switch',site:{id:'s1'},is_connected:false,secret:'never'},{id:'b',site_id:'s1',conn_status:'connected'}]})};
  };
  const observations=[];
  const adapter=kind==='source'?createPlugin({now,request,emit:items=>observations.push(...items)}):await openAdapter(config,{keys,now,request});
  if(adapter.initialize)await adapter.initialize(config);
  const discover=async()=>{const result=await adapter.discover();return result.mistInventory||result};
  const snapshot=await discover();
  assert.equal(snapshot.sites[1].id,'empty');assert.equal(snapshot.groups[0].name,'Test');
  assert.equal(snapshot.devices[0].site_id,'s1');assert.equal(snapshot.devices[0].type,'switch');assert.equal(snapshot.devices[0].status,'offline');
  assert.equal(snapshot.devices[1].status,'online');assert.equal(snapshot.devices[0].secret,undefined);
  groupError=true;assert.ok((await discover()).groupError);
  invalid=true;await assert.rejects(discover(),/inventory page/);
  const raw=Buffer.from(JSON.stringify({topic:'device-updowns',data:{events:[{org_id:'test-org',macs:['a','b'],type:'switch_disconnected',site_id:'s1'},{org_id:'other',device_id:'x',connected:true}]}}));
  const signature=createHmac('sha256',config.webhookSecret).update(raw).digest('hex');
  const webhook=sign=>{const headers={'x-mist-signature-v2':sign};return kind==='source'?adapter.webhook({raw:raw.toString('base64'),headers}):adapter.webhook(raw,headers)};
  await assert.rejects(webhook('bad'),/signature/);
  observations.length=0;const received=await webhook(signature);
  assert.deepEqual((kind==='source'?observations:received).map(e=>[e.deviceId,e.status]),[['a','offline'],['b','offline']]);
  await adapter.stop();
 });
}
test('missing publisher trust stops plugin loading',async()=>{await assert.rejects(openAdapter(config,{keys:{}}),/untrusted/);});

test('official AP, SW and GW up/down names and scalar identifiers; restarts alone are informational',()=>{
 const org_id='test-org',site_id='test-site',timestamp=Date.now()/1000,now=new Date().toISOString();
 const payload=events=>({topic:'device-updowns',events:events.map(event=>({...event,org_id,site_id,timestamp}))});
 const paired=signedEvents(payload([{type:'AP_RESTARTED',ap:'00000000aabb',reason:'unknown'},{type:'AP_CONNECTED',ap:'00000000aabb'}]),org_id,now);
 assert.deepEqual(paired.map(e=>[e.deviceId,e.status]),[['00000000aabb','online']]);
 assert.equal(signedEvents(payload([{type:'AP_RESTARTED',ap:'00000000aabb',reason:'power_cycle'}]),org_id,now).length,0);
 const events=[{type:'AP_DISCONNECTED',ap:'00000000aabb'},{type:'SW_DISCONNECTED',sw:'00000000aacc'},{type:'GW_CONNECTED',gw:'00000000aadd'},{type:'SW_CONNECTED',switch:'00000000aaee'},{type:'GW_DISCONNECTED',gateway:'00000000aaff'}];
 assert.deepEqual(signedEvents(payload(events),org_id,now).map(e=>[e.deviceId,e.status]),[['00000000aabb','offline'],['00000000aacc','offline'],['00000000aadd','online'],['00000000aaee','online'],['00000000aaff','offline']]);
});
