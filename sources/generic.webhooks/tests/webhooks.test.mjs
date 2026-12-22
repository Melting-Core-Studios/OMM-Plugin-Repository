import test from 'node:test';
import assert from 'node:assert/strict';
import {createPlugin} from '../src/index.mjs';
import {SCHEMA,sign,verify,readEnvelope,rawBody,normalizeEvents,parsePath,targetUrl} from '../src/protocol.mjs';
const secret='test-only-'.repeat(8);
const base={receiverEnabled:true,receiverSecret:secret,destinationHost:'disabled.invalid'};
const sender={...base,senderEnabled:true,destinationHost:'hooks.example.com',destinationUrl:'https://hooks.example.com/incoming',senderSecret:secret,payloadJson:'{"message":"example"}'};
function fixture(response={status:204}){
 let time=Date.parse('2026-01-01T10:00:00Z');const emitted=[],requests=[];
 const ctx={now:()=>new Date(time).toISOString(),emit:async e=>emitted.push(...e),request:async r=>{requests.push(r);return typeof response==='function'?response(r):response;}};
 const plugin=createPlugin(ctx);
 return {plugin,ctx,emitted,requests,advance:ms=>time+=ms,now:()=>time};
}
function envelope(now,patch={}){return {schema:SCHEMA,id:'event-1',timestamp:new Date(now).toISOString(),type:'custom',hops:0,data:{events:[{deviceId:'d1',status:'online'}]},...patch};}
function delivery(value,key=secret){const bytes=Buffer.from(JSON.stringify(value));return {raw:bytes.toString('base64'),headers:{'x-plugin-signature':sign(bytes,key)}};}
async function setup(config=base,response){const f=fixture(response);await f.plugin.initialize(config);await f.plugin.enable();return f;}

test('raw-byte signatures reject tampering, malformed HMAC and short keys',()=>{
 const raw=Buffer.from('{ "value": 1 }');assert.equal(verify(raw,sign(raw,secret),secret),true);
 assert.equal(verify(Buffer.from('{"value":1}'),sign(raw,secret),secret),false);
 assert.equal(verify(raw,'sha256=00',secret),false);assert.throws(()=>sign(raw,'short'));
 assert.throws(()=>rawBody('%%%%'));assert.throws(()=>rawBody(Buffer.alloc(65*1024).toString('base64')));
});
test('envelopes enforce signed IDs, timestamps, version and bounded relay hops',()=>{
 const now=Date.now();assert.equal(readEnvelope(Buffer.from(JSON.stringify(envelope(now))),now).id,'event-1');
 for(const patch of [{schema:'other'},{id:'../../bad'},{timestamp:new Date(now-300001).toISOString()},{timestamp:new Date(now+60001).toISOString()},{hops:4},{hops:1.5},{data:[]},{extra:true}])
  assert.throws(()=>readEnvelope(Buffer.from(JSON.stringify(envelope(now,patch))),now));
});
test('receiver is explicitly enabled, accepts verified events without map writes by default',async()=>{
 const f=fixture();await f.plugin.initialize(base);
 await assert.rejects(f.plugin.webhook(delivery(envelope(f.now()))),/disabled/);
 await f.plugin.enable();assert.equal((await f.plugin.webhook(delivery(envelope(f.now())))).verified,true);
 assert.equal(f.emitted.length,0);assert.equal((await f.plugin.health()).received,1);
 await f.plugin.disable();await assert.rejects(f.plugin.webhook(delivery(envelope(f.now(),{id:'next'}))),/disabled/);
});
test('unsigned, wrong-secret, expired and oversized deliveries emit nothing',async()=>{
 const f=await setup({...base,mapEvents:true});const valid=delivery(envelope(f.now()));
 await assert.rejects(f.plugin.webhook({...valid,headers:{}}));
 await assert.rejects(f.plugin.webhook(delivery(envelope(f.now()),'wrong-secret-'.repeat(5))));
 await assert.rejects(f.plugin.webhook(delivery(envelope(f.now()-301000))));
 await assert.rejects(f.plugin.webhook({raw:Buffer.alloc(100000).toString('base64'),headers:valid.headers}));
 assert.equal(f.emitted.length,0);
});
test('mapped payloads use declared field paths and explicit status translations',async()=>{
 const f=await setup({...base,mapEvents:true,eventsPath:'data.observations',deviceIdPath:'host.id',statusPath:'state',statusMapJson:'{"up":"online","down":"offline"}'});
 const value=envelope(f.now(),{data:{observations:[{host:{id:'switch-1'},state:'down'}]}});
 assert.equal((await f.plugin.webhook(delivery(value))).normalized,1);
 assert.deepEqual(f.emitted,[{deviceId:'switch-1',status:'offline',timestamp:value.timestamp}]);
 for(const bad of ['__proto__.value','data.constructor','data[0]','a..b'])assert.throws(()=>parsePath(bad));
});
test('invalid mapping or event batch rejects atomically, retaining configuration',async()=>{
 const f=await setup({...base,mapEvents:true});
 await assert.rejects(f.plugin.configChanged({...base,statusMapJson:'{"no":"administrator"}'}));
 await assert.rejects(f.plugin.webhook(delivery(envelope(f.now(),{data:{events:[{deviceId:'d1',status:'online'},{deviceId:'d2',status:'not-real'}]}}))));
 assert.equal(f.emitted.length,0);
 assert.equal((await f.plugin.webhook(delivery(envelope(f.now())))).normalized,1);
});
test('duplicate and concurrent delivery IDs cannot map or relay twice',async()=>{
 const f=await setup({...sender,mapEvents:true,relayReceived:true});const d=delivery(envelope(f.now()));
 const result=await Promise.all([f.plugin.webhook(d),f.plugin.webhook(d)]);
 assert.equal(result.filter(r=>r.duplicate).length,1);assert.equal(f.emitted.length,1);
 assert.equal((await f.plugin.health()).queued,1);
 await assert.rejects(f.plugin.webhook(delivery(envelope(f.now(),{data:{events:[{deviceId:'d2',status:'offline'}]}}))),/conflict/);
});
test('manual sender signs the configured custom data and sends only to its saved URL',async()=>{
 const f=await setup(sender);const result=await f.plugin.discover();assert.equal(result.delivered,true);
 assert.equal(f.requests.length,1);assert.equal(f.requests[0].url,sender.destinationUrl);
 const r=f.requests[0];assert.equal(verify(Buffer.from(r.body),r.headers['X-Plugin-Signature'],secret),true);
 assert.deepEqual(JSON.parse(r.body).data,{message:'example'});
 await assert.rejects(f.plugin.discover(),/10 seconds/);
 const health=JSON.stringify(await f.plugin.health());assert.ok(!health.includes(secret));assert.ok(!health.includes('incoming'));
});
test('received messages never choose destination and relay is off unless explicitly enabled',async()=>{
 const f=await setup(sender);await f.plugin.webhook(delivery(envelope(f.now(),{data:{url:'https://attacker.example/'}})));
 await f.plugin.poll();assert.equal(f.requests.length,0);
 await f.plugin.configChanged({...sender,relayReceived:true});
 await f.plugin.webhook(delivery(envelope(f.now(),{id:'event-2',data:{url:'https://attacker.example/'}})));
 await f.plugin.poll();assert.equal(f.requests.length,1);assert.equal(f.requests[0].url,sender.destinationUrl);
 assert.equal(JSON.parse(f.requests[0].body).hops,1);
});
test('relay stops at three hops',async()=>{
 const f=await setup({...sender,relayReceived:true});
 assert.equal((await f.plugin.webhook(delivery(envelope(f.now(),{hops:3})))).forwardQueued,false);
 assert.equal((await f.plugin.health()).queued,0);
});
test('retryable failures use a bounded queue and do not retry on every poll',async()=>{
 let attempts=0;const f=await setup(sender,()=>({status:++attempts<3?503:204}));
 assert.equal((await f.plugin.discover()).queued,true);
 assert.equal((await f.plugin.poll()).skipped,true);f.advance(60000);await f.plugin.poll();
 assert.equal(f.requests.length,2);f.advance(119999);await f.plugin.poll();assert.equal(f.requests.length,2);
 f.advance(1);assert.equal((await f.plugin.poll()).delivered,true);assert.equal((await f.plugin.health()).queued,0);
 const ids=f.requests.map(r=>JSON.parse(r.body).id);assert.equal(new Set(ids).size,1);
});
test('permanent errors, redirects and long Retry-After end delivery instead of retry storms',async()=>{
 for(const response of [{status:400},{status:302},{status:429,headers:{'retry-after':'600'}}]){
  const f=await setup(sender,response);assert.equal((await f.plugin.discover()).failed,true);
  assert.equal((await f.plugin.health()).queued,0);assert.equal((await f.plugin.health()).failed,1);
 }
});
test('queue expires before replay window and is capped at 100 pending messages',async()=>{
 const f=await setup({...sender,relayReceived:true});
 for(let i=0;i<100;i++)await f.plugin.webhook(delivery(envelope(f.now(),{id:'event-'+i})));
 await assert.rejects(f.plugin.webhook(delivery(envelope(f.now(),{id:'overflow'}))),/queue is full/);
 f.advance(300001);assert.equal((await f.plugin.poll()).expired,true);assert.equal(f.requests.length,0);
});
test('configuration edits cancel pending deliveries and disabled workers never send',async()=>{
 const f=await setup(sender,{status:503});await f.plugin.discover();assert.equal((await f.plugin.health()).queued,1);
 await f.plugin.configChanged(base);assert.equal((await f.plugin.health()).queued,0);
 f.advance(60000);await f.plugin.poll();assert.equal(f.requests.length,1);
 await f.plugin.disable();await assert.rejects(f.plugin.discover());
});
test('invalid destination, mismatched host and dangerous custom settings fail before save',()=>{
 for(const value of ['http://hooks.example.com','https://other.example.com/','https://u:p@hooks.example.com/','https://hooks.example.com:8443/','https://hooks.example.com/#fragment'])assert.throws(()=>targetUrl('hooks.example.com',value));
 assert.throws(()=>targetUrl('127.0.0.1','https://127.0.0.1/'));
});
