import test from 'node:test';import assert from 'node:assert/strict';import {createHmac} from 'node:crypto';
import {createPlugin} from '../src/index.mjs';
const config={host:'api.eu.mist.com',orgId:'org-1',apiToken:'test',webhookSecret:'test-key'};
function fixture(){
 let now=Date.parse('2026-01-01T10:00:00Z'),requests=0,fail=false,block=null;const events=[];
 const ctx={now:()=>new Date(now).toISOString(),emit:x=>events.push(...x),request:async x=>{requests++;if(block)await block;if(fail)return {status:503,body:'{}'};return {status:200,body:JSON.stringify(x.url.includes('stats/devices')?[{id:'dev-1',mac:'aabbccddeeff',site_id:'s1',connected:false}]:[{id:'s1',name:'Office',address:'Main 4'}])};}};
 return {ctx,events,advance:ms=>now+=ms,count:()=>requests,fail:x=>fail=x,block:x=>block=x,now:()=>now};
}
function signed(f,patch={}){const raw=Buffer.from(JSON.stringify({topic:'device-updowns',events:[{org_id:'org-1',site_id:'s1',type:'switch_connected',mac:'aa:bb:cc:dd:ee:ff',timestamp:f.now()/1000,...patch}]}));return {raw:raw.toString('base64'),headers:{'x-mist-signature-v2':createHmac('sha256','test-key').update(raw).digest('hex')}};}
test('discovery and signed webhook preserve inventory identity and report health',async()=>{
 const f=fixture(),p=createPlugin(f.ctx);await p.initialize(config);await p.discover();assert.equal(f.events[0].status,'offline');
 f.advance(1000);await assert.rejects(p.webhook({...signed(f),headers:{}}));
 const result=await p.webhook(signed(f));assert.equal(result.normalized,1);assert.equal(f.events.at(-1).deviceId,'dev-1');assert.equal(f.events.at(-1).status,'online');
 const health=await p.health();assert.equal(health.webhook.received,1);assert.equal(health.webhook.rejected,1);assert.equal(health.webhook.enabled,true);
 assert.equal((await p.webhook(signed(f))).duplicate,true);
});
test('webhook switch and lifecycle disable leave automatic polling unchanged',async()=>{
 const f=fixture(),p=createPlugin(f.ctx);await p.initialize({...config,disableWebhooks:true});await p.poll();f.advance(1000);
 await assert.rejects(p.webhook(signed(f)),/disabled/);assert.equal((await p.poll()).skipped,true);
 await p.configChanged(config);assert.equal((await p.webhook(signed(f))).normalized,1);
 await p.disable();await assert.rejects(p.webhook(signed(f)),/disabled/);
});
test('automatic polling defaults to five minutes, and manual discovery resets it',async()=>{
 const f=fixture(),p=createPlugin(f.ctx);await p.initialize(config);await p.poll();assert.equal(f.count(),2);
 f.advance(299999);assert.equal((await p.poll()).skipped,true);f.advance(1);await p.poll();assert.equal(f.count(),4);
 f.advance(1000);await p.discover();assert.equal(f.count(),6);f.advance(299999);assert.equal((await p.poll()).skipped,true);f.advance(1);await p.poll();assert.equal(f.count(),8);
});
test('hours and days remain supported and invalid configuration is rejected',async()=>{
 const f=fixture(),p=createPlugin(f.ctx);await p.initialize({...config,automaticRefreshAmount:2,automaticRefreshUnit:'hours'});await p.poll();f.advance(7199999);assert.equal((await p.poll()).skipped,true);f.advance(1);await p.poll();assert.equal(f.count(),4);
 await p.configChanged({...config,automaticRefreshAmount:1,automaticRefreshUnit:'days'});f.advance(86399999);assert.equal((await p.poll()).skipped,true);f.advance(1);await p.poll();assert.equal(f.count(),6);
 for(const [amount,unit] of [[4,'minutes'],[0,'hours'],[1.5,'days'],[1,'seconds'],[366,'days']])await assert.rejects(p.configChanged({...config,automaticRefreshAmount:amount,automaticRefreshUnit:unit}));
});
test('failed attempts are throttled and simultaneous refreshes coalesce',async()=>{
 const f=fixture(),p=createPlugin(f.ctx);await p.initialize(config);f.fail(true);await assert.rejects(p.poll());assert.equal(f.count(),2);
 f.fail(false);f.advance(299999);assert.equal((await p.poll()).skipped,true);f.advance(1);
 let release;f.block(new Promise(r=>release=r));const first=p.poll();assert.equal((await p.poll()).skipped,true);const manual=p.discover();assert.equal(f.count(),4);release();await Promise.all([first,manual]);assert.equal(f.count(),4);
});
test('inventory batches stay bounded and port events cannot create false device outages',async()=>{
 const batches=[],devices=Array.from({length:101},(_,i)=>({id:'dev-'+i,mac:'aabbccddeeff',site_id:'s1',connected:true}));
 const ctx={now:()=>new Date('2026-01-01T10:00:00Z').toISOString(),emit:x=>batches.push(x),request:async x=>({status:200,body:JSON.stringify(x.url.includes('stats/devices')?(x.url.includes('page=1')?devices.slice(0,100):devices.slice(100)):[])})};
 const p=createPlugin(ctx);await p.initialize(config);await p.poll();assert.deepEqual(batches.map(b=>b.length),[100,1]);
 const f=fixture(),q=createPlugin(f.ctx);await q.initialize(config);await q.poll();f.advance(1000);assert.equal((await q.webhook(signed(f,{type:'port_down'}))).normalized,0);
});
test('tenant reconfiguration discards old inventory instead of cross-tenant matching',async()=>{
 const f=fixture(),p=createPlugin(f.ctx);await p.initialize(config);await p.poll();f.advance(1000);
 await p.configChanged({...config,orgId:'other'});assert.equal((await p.health()).webhook.waitingForInventory,true);
 assert.equal((await p.webhook(signed(f))).normalized,0);assert.equal((await p.health()).devices,0);
});
