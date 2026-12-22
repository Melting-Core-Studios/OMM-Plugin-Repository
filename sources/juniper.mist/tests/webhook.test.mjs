import test from 'node:test';import assert from 'node:assert/strict';import {createHmac} from 'node:crypto';
import {createMistReceiver,verifyMist} from '../src/mist-receiver.mjs';
const now=Date.parse('2026-01-01T10:00:00Z'),secret='mist-secret-for-fixtures';
const devices=[{id:'uuid-device',mac:'aa:bb:cc:dd:ee:ff',site_id:'site-1',name:'Switch'}],config={orgId:'org-1',webhookSecret:secret};
function request(events,options={}){const raw=Buffer.from(JSON.stringify({topic:options.topic||'device-updowns',events}));return {raw,signature:createHmac('sha256',secret).update(raw).digest('hex'),devices,config,now,enabled:true,...options};}
const event={org_id:'org-1',site_id:'site-1',mac:'aabbccddeeff',type:'switch_down',timestamp:now/1000};
test('Mist verifies original bytes and normalizes MAC to the existing inventory ID',()=>{
 const receiver=createMistReceiver();const data=request([event]);assert.equal(verifyMist(data.raw,data.signature,secret),true);
 const result=receiver.receive(data);assert.equal(result.normalized,1);assert.equal(result.events[0].deviceId,'uuid-device');assert.equal(result.events[0].status,'offline');
 assert.throws(()=>receiver.receive({...data,signature:'bad'}),/signature/);
});
test('Mist reconnect, duplicate and out-of-order events preserve newest status',()=>{
 const receiver=createMistReceiver();receiver.receive(request([event]));
 assert.equal(receiver.receive(request([event])).duplicate,true);
 const next={...event,type:'switch_connected',timestamp:(now+1000)/1000};assert.equal(receiver.receive(request([next],{now:now+1000})).events[0].status,'online');
 assert.equal(receiver.receive(request([{...event,timestamp:(now-1000)/1000}])).normalized,0);
});
test('unrelated org/site, unknown device, port and generic alarm resolution do not alter device state',()=>{
 const receiver=createMistReceiver();
 for(const patch of [{org_id:'other'},{site_id:'other'},{mac:'112233445566'},{type:'port_down',connected:false},{type:'vpn_up',connected:true},{timestamp:'bad'}])assert.equal(receiver.receive(request([{...event,...patch}])).normalized,0);
 assert.equal(receiver.receive(request([{...event,type:'alarm_resolved',connected:true}],{topic:'alarms'})).normalized,0);
});
test('receiver off, oversized bodies and malformed batches are rejected',()=>{
 const receiver=createMistReceiver();assert.throws(()=>receiver.receive(request([event],{enabled:false})),/disabled/);
 assert.throws(()=>receiver.receive(request([event],{config:{...config,disableWebhooks:true}})),/disabled/);
 assert.equal(verifyMist(Buffer.alloc(256*1024+1),'abc',secret),false);
 assert.throws(()=>receiver.receive(request(Array(1001).fill(event))),/batch/);
});
test('snapshot watermarks, instances and identity reset are independent',()=>{
 const a=createMistReceiver(),b=createMistReceiver();a.snapshot(devices,now+1);
 assert.equal(a.receive(request([event])).normalized,0);assert.equal(b.receive(request([event])).normalized,1);
 a.reset();assert.equal(a.receive(request([event])).normalized,1);
});
test('ambiguous inventory identities are ignored and a batch emits only the latest state per device',()=>{
 const a=createMistReceiver();assert.equal(a.receive(request([event],{devices:[devices[0],{...devices[0],id:'duplicate'}]})).normalized,0);
 const b=createMistReceiver();const result=b.receive(request([event,{...event,type:'switch_up',timestamp:(now+1000)/1000}],{now:now+1000}));
 assert.equal(result.events.length,1);assert.equal(result.events[0].status,'online');
});
