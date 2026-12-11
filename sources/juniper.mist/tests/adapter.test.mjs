import test from 'node:test';import assert from 'node:assert/strict';import {createHmac} from 'node:crypto';import {createPlugin} from '../src/index.mjs';
test('Mist discovery emits normalized status and signed webhooks reject unsigned bodies',async()=>{
 const events=[];const ctx={now:()=>new Date().toISOString(),emit:x=>events.push(...x),request:async x=>({status:200,body:JSON.stringify(x.url.includes('stats/devices')?[{id:'mac-1',site_id:'s1',connected:false}]:[{id:'s1',name:'Office',address:'Main 4',latlng:{lat:52,lng:4}}])})};
 const plugin=createPlugin(ctx);await plugin.initialize({host:'api.eu.mist.com',orgId:'org-1',apiToken:'test',webhookSecret:'test-key'});
 await plugin.discover();assert.equal(events[0].status,'offline');assert.equal(events[0].siteId,'s1');
 const raw=Buffer.from(JSON.stringify({topic:'device-updowns',events:[{org_id:'org-1',type:'ap_connected',device_id:'mac-1',site_id:'s1'}]}));
 await assert.rejects(plugin.webhook({raw:raw.toString('base64'),headers:{'x-mist-signature-v2':'invalid'}}),/signature/);
 const sig=createHmac('sha256','test-key').update(raw).digest('hex');const result=await plugin.webhook({raw:raw.toString('base64'),headers:{'x-mist-signature-v2':sig}});assert.equal(result.verified,true);assert.equal(events.at(-1).status,'online');
});

const config={host:'api.eu.mist.com',orgId:'org-1',apiToken:'test',webhookSecret:'test-key'};
function clockFixture(){
 let now=Date.parse('2026-01-01T00:00:00Z'),requests=0,fail=false,release=null,events=[];
 const ctx={now:()=>new Date(now).toISOString(),emit:x=>events.push(...x),request:async x=>{requests++;if(release)await release;if(fail)return {status:503,body:'{}'};return {status:200,body:'[]'};}};
 return {ctx,events,advance:ms=>{now+=ms},count:()=>requests,fail:value=>{fail=value},block:promise=>{release=promise}};
}
test('automatic polling defaults to five minutes and respects manual discovery',async()=>{
 const f=clockFixture(),p=createPlugin(f.ctx);await p.initialize(config);await p.poll();assert.equal(f.count(),2);
 f.advance(299999);assert.equal((await p.poll()).skipped,true);assert.equal(f.count(),2);
 f.advance(1);await p.poll();assert.equal(f.count(),4);
 f.advance(1000);await p.discover();assert.equal(f.count(),6);
 f.advance(299999);assert.equal((await p.poll()).skipped,true);f.advance(1);await p.poll();assert.equal(f.count(),8);
});
test('hours and days, invalid settings and disable',async()=>{
 const f=clockFixture(),p=createPlugin(f.ctx);await p.initialize({...config,automaticRefreshAmount:2,automaticRefreshUnit:'hours'});
 await p.poll();f.advance(7199999);assert.equal((await p.poll()).skipped,true);f.advance(1);await p.poll();assert.equal(f.count(),4);
 await p.configChanged({...config,automaticRefreshAmount:1,automaticRefreshUnit:'days'});
 f.advance(86399999);assert.equal((await p.poll()).skipped,true);f.advance(1);await p.poll();assert.equal(f.count(),6);
 for(const [amount,unit] of [[4,'minutes'],[0,'hours'],[1.5,'days'],[1,'seconds'],[366,'days']])await assert.rejects(p.configChanged({...config,automaticRefreshAmount:amount,automaticRefreshUnit:unit}));
 await p.disable();f.advance(86400000);assert.equal((await p.poll()).skipped,true);assert.equal(f.count(),6);
});
test('failed attempts are throttled and manual/automatic requests do not overlap',async()=>{
 const f=clockFixture(),p=createPlugin(f.ctx);await p.initialize(config);f.fail(true);await assert.rejects(p.poll());assert.equal(f.count(),2);
 f.fail(false);f.advance(299999);assert.equal((await p.poll()).skipped,true);f.advance(1);
 let unblock;f.block(new Promise(r=>{unblock=r}));const first=p.poll();assert.equal((await p.poll()).skipped,true);
 const manual=p.discover();assert.equal(f.count(),4);unblock();await Promise.all([first,manual]);assert.equal(f.count(),4);
});
test('webhook still emits during the waiting interval',async()=>{
 const f=clockFixture(),p=createPlugin(f.ctx);await p.initialize(config);await p.poll();
 const raw=Buffer.from(JSON.stringify({events:[{org_id:'org-1',type:'ap_connected',device_id:'mac-1'}]}));
 const sig=createHmac('sha256','test-key').update(raw).digest('hex');
 assert.equal((await p.webhook({raw:raw.toString('base64'),headers:{'x-mist-signature-v2':sig}})).normalized,1);
 assert.equal(f.events.at(-1).status,'online');assert.equal((await p.poll()).skipped,true);assert.equal(f.count(),2);
});

test('large snapshots are emitted in bounded batches; empty snapshots emit nothing',async()=>{
 const batches=[],devices=Array.from({length:101},(_,i)=>({id:'dev-'+i,connected:true}));
 const ctx={now:()=>new Date('2026-01-01').toISOString(),emit:x=>batches.push(x),request:async x=>({status:200,body:JSON.stringify(x.url.includes('stats/devices')?(x.url.includes('page=1')?devices.slice(0,100):devices.slice(100)):[])})};
 const p=createPlugin(ctx);await p.initialize(config);await p.poll();
 assert.deepEqual(batches.map(b=>b.length),[100,1]);
});
