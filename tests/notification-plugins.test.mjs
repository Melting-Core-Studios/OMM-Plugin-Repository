import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {NOTIFICATION_PLUGINS} from '../notification-plugins/catalog.mjs';
import {buildNotificationRequest,validateNotificationConfig,evaluateNotificationResponse} from '../notification-plugins/adapters.mjs';
import {createNotificationManager,reconcileNotifications} from '../notification-plugins/manager.mjs';
import {notificationUrl,notificationAddresses,restrictedNotificationAddress} from '../notification-plugins/transport.mjs';
import {createHmac} from 'node:crypto';
const id=s=>'notifications.'+s;
const sample={
 pushover:{token:'a'.repeat(30),user:'b'.repeat(30),device:'phone',sound:'pushover',priority:'1'},
 ntfy:{server:'https://ntfy.sh',topic:'private-topic',token:'ntfy-test-token'},
 gotify:{server:'https://gotify.example.com',token:'gotify-test-token'},
 pushbullet:{token:'pb-test-token',device:'device-id'},
 pushsafer:{token:'ps-test-key',device:'42'},
 bark:{server:'https://api.day.app',key:'bark-key'},
 telegram:{token:'12345:ABCdefghi',chat:'-1234567',thread:'12'},
 discord:{webhook:'https://discord.com/api/webhooks/123456789012345678/test-token',thread:'123456789012345678'},
 slack:{webhook:'https://hooks.slack.com/services/TEAM/CHANNEL/testtoken'},
 teams:{webhook:'https://example.environment.api.powerplatform.com/powerautomate/automations/direct/workflows/abc/triggers/manual/paths/invoke?sig=test-secret'},
 matrix:{server:'https://matrix.example.com',room:'!room:example.com',token:'matrix-secret'},
 webhook:{webhook:'https://automation.example.com/incoming?secret=hidden',authMode:'api-key',token:'api-key-secret',signingKey:'signature-secret-123456'}
};
const events={critical:true,degraded:true,recovery:true};
const event={id:'a-stable-event-id',type:'critical',key:'branch:office',name:'Office <@everyone>',at:Date.UTC(2026,11,23),total:4,offline:2};
const good={pushover:'{"status":1}',ntfy:'{"id":"abc"}',gotify:'{"id":42}',pushbullet:'{"iden":"abc"}',pushsafer:'{"status":1}',bark:'{"code":200}',telegram:'{"ok":true}',discord:'{"id":"123"}',slack:'ok',teams:'',matrix:'{"event_id":"$abc"}',webhook:''};
test('all twelve provider profiles build their documented requests with required credentials and safe content',()=>{
 assert.equal(NOTIFICATION_PLUGINS.length,12);assert.equal(new Set(NOTIFICATION_PLUGINS.map(p=>p.id)).size,12);
 const requests=Object.fromEntries(Object.keys(sample).map(name=>[name,buildNotificationRequest(id(name),validateNotificationConfig(id(name),{fields:sample[name],events}),event)]));
 const p=new URLSearchParams(requests.pushover.body);
 assert.equal(requests.pushover.url,'https://api.pushover.net/1/messages.json');assert.equal(p.get('token'),sample.pushover.token);assert.equal(p.get('user'),sample.pushover.user);assert.equal(p.get('priority'),'1');
 assert.equal(JSON.parse(requests.ntfy.body).topic,'private-topic');assert.equal(requests.ntfy.headers.Authorization,'Bearer ntfy-test-token');
 assert.equal(requests.gotify.url,'https://gotify.example.com/message');assert.equal(requests.gotify.headers['X-Gotify-Key'],'gotify-test-token');
 assert.equal(JSON.parse(requests.pushbullet.body).guid,event.id);assert.equal(requests.pushbullet.headers['Access-Token'],'pb-test-token');
 assert.equal(new URLSearchParams(requests.pushsafer.body).get('k'),'ps-test-key');
 assert.equal(JSON.parse(requests.bark.body).device_key,'bark-key');
 assert.equal(JSON.parse(requests.telegram.body).chat_id,'-1234567');assert.equal(JSON.parse(requests.telegram.body).message_thread_id,12);
 assert.deepEqual(JSON.parse(requests.discord.body).allowed_mentions,{parse:[]});assert.equal(new URL(requests.discord.url).searchParams.get('wait'),'true');
 assert.equal(JSON.parse(requests.slack.body).blocks[0].text.type,'plain_text');
 assert.equal(JSON.parse(requests.teams.body).attachments[0].content.type,'AdaptiveCard');
 assert.equal(requests.matrix.method,'PUT');assert.match(requests.matrix.url,/m\.room\.message\/a-stable-event-id$/);
 assert.equal(requests.webhook.headers['X-API-Key'],'api-key-secret');
 assert.equal(requests.webhook.headers['X-OMM-Event-Id'],event.id);assert.equal(requests.webhook.headers['X-OMM-Signature'],'sha256='+createHmac('sha256',sample.webhook.signingKey).update(requests.webhook.body).digest('hex'));
 assert.equal(JSON.parse(requests.webhook.body).location.status,'offline');
 for(const name of Object.keys(sample))assert.equal(evaluateNotificationResponse(id(name),{status:200,body:good[name]}).ok,true,name);
 for(const name of ['pushover','pushsafer','bark','telegram','slack','ntfy','gotify','discord','pushbullet','matrix'])assert.equal(evaluateNotificationResponse(id(name),{status:200,body:'{"status":0}'}).ok,false,name);
 assert.equal(evaluateNotificationResponse(id('webhook'),{status:429,retryAfter:'120'}).retryAfter,120000);
 assert.equal(evaluateNotificationResponse(id('webhook'),{status:302,body:'https://elsewhere'}).retry,false);
});
test('credentials are write-only, optional secrets can be explicitly cleared, and unsafe or wrong-service destinations fail',()=>{
 const original=validateNotificationConfig(id('ntfy'),{fields:sample.ntfy,events});
 assert.equal(validateNotificationConfig(id('ntfy'),{fields:{server:'https://ntfy.sh',topic:'',token:''},events},original).fields.topic,original.fields.topic);
 assert.equal(validateNotificationConfig(id('ntfy'),{fields:{server:'https://ntfy.sh',topic:'',token:''},clearFields:['token'],events},original).fields.token,'');
 for(const url of ['http://example.com','https://127.0.0.1','https://169.254.169.254','https://localhost','https://user:pass@example.com','https://example.com:8443','https://example.com/#fragment','https://foo.internal'])assert.throws(()=>notificationUrl(url),url);
 for(const name of ['discord','slack','teams'])assert.throws(()=>validateNotificationConfig(id(name),{fields:{...sample[name],webhook:'https://attacker.example.com/hook'},events}));
 assert.throws(()=>validateNotificationConfig(id('webhook'),{fields:{...sample.webhook,token:'',authMode:'api-key'},events}));
 assert.throws(()=>validateNotificationConfig(id('pushover'),{fields:{...sample.pushover,priority:'2'},events}));
});
test('public HTTPS transport rejects private, mapped IPv6, reserved, Azure platform and mixed DNS answers',async()=>{
 for(const address of ['127.0.0.1','10.20.30.40','169.254.169.254','192.168.1.1','100.100.100.200','168.63.129.16','::1','::ffff:127.0.0.1','fd00::1','fe80::1','2001:db8::1','2002:7f00:1::1'])assert.equal(restrictedNotificationAddress(address),true,address);
 for(const address of ['8.8.8.8','2606:4700:4700::1111'])assert.equal(restrictedNotificationAddress(address),false,address);
 await assert.rejects(notificationAddresses('example.com',async()=>[{address:'8.8.8.8',family:4},{address:'10.0.0.1',family:4}]));
 assert.deepEqual(await notificationAddresses('example.com',async()=>[{address:'8.8.8.8',family:4}]),[{address:'8.8.8.8',family:4}]);
});
function setup(t,provider='pushover'){
 const dir=mkdtempSync(join(tmpdir(),'notification-plugins-')),key='01'.repeat(32);
 let now=Date.UTC(2026,11,23),rows=[{id:'one',name:'Office',status:'online',counts:{total:4,offline:0}}],response={status:200,body:good[provider]},requests=[],manager;
 const opts={dataDir:dir,encryptionKey:key,now:()=>now,branches:()=>rows,keyFor:b=>'branch:'+b.id,send:async request=>{requests.push(request);return response;}};
 manager=createNotificationManager(opts);
 t.after(()=>{manager.close();rmSync(dir,{recursive:true,force:true});});
 const plugin=id(provider);
 return {get manager(){return manager},plugin,dir,requests,get record(){return manager.catalogue().plugins[plugin]},setTime(ms){now+=ms;},setStatus(status,extra={}){rows=[{...rows[0],status,...extra}];manager.reconcile();},setResponse(next){response=next},restart(){manager.close();manager=createNotificationManager(opts);},async configure(){await manager.mutate(plugin,{action:'install'});await manager.mutate(plugin,{action:'configure',fields:sample[provider],events});},async enable(){await manager.mutate(plugin,{action:'enable'});}};
}
test('activation baselines existing incidents; transitions deliver once, unknown does not recover, and suppression cancels pending alerts',async t=>{
 const f=setup(t);await f.configure();f.setStatus('offline');await f.enable();await f.manager.drain();assert.equal(f.requests.length,0);
 f.setStatus('online');await f.manager.drain();assert.equal(f.requests.length,0);
 f.setStatus('degraded');await f.manager.drain();assert.equal(f.requests.length,1);assert.equal(f.record.accepted,1);
 f.setTime(1200);f.setStatus('offline');await f.manager.drain();assert.equal(f.requests.length,2);
 f.setTime(1200);f.setStatus('unknown');f.setStatus('offline');await f.manager.drain();assert.equal(f.requests.length,2);
 f.setStatus('online');await f.manager.drain();assert.equal(f.requests.length,3);assert.match(new URLSearchParams(f.requests[2].body).get('title'),/Recovered/);
 f.setTime(1200);f.setStatus('offline',{testOverride:true,liveStatus:'online'});await f.manager.drain();assert.equal(f.requests.length,3);
 f.setStatus('offline',{testOverride:false,liveStatus:'offline'});assert.equal(f.record.pending,1);
 f.setStatus('suppressed',{warningSuppressed:true});assert.equal(f.record.pending,0);await f.manager.drain();assert.equal(f.requests.length,3);
 f.setStatus('offline',{warningSuppressed:false});await f.manager.drain();assert.equal(f.requests.length,4);
 f.setTime(1200);f.setStatus('offline');await f.manager.drain();assert.equal(f.requests.length,4);
});
test('encrypted settings and pending retries survive restart, use the same event id, and do not duplicate resolved incidents',async t=>{
 const f=setup(t,'webhook');await f.configure();await f.enable();
 f.setResponse({status:429,retryAfter:'120',body:'secret from provider'});f.setStatus('offline');await f.manager.drain();
 assert.equal(f.record.pending,1);assert.equal(f.requests.length,1);const first=f.requests[0].headers['X-OMM-Event-Id'];
 const raw=readFileSync(join(f.dir,'notification-plugins.enc'),'utf8');
 for(const token of Object.values(sample.webhook))if(token.length>8)assert.ok(!raw.includes(token));
 assert.ok(!JSON.stringify(f.manager.catalogue()).includes(sample.webhook.token));assert.ok(!JSON.stringify(f.manager.catalogue()).includes(sample.webhook.webhook));
 f.restart();f.setTime(119000);await f.manager.drain();assert.equal(f.requests.length,1);
 f.setTime(1000);f.setResponse({status:204,body:''});await f.manager.drain();assert.equal(f.requests.length,2);assert.equal(f.requests[1].headers['X-OMM-Event-Id'],first);assert.equal(f.record.pending,0);
 f.restart();f.setTime(1200);f.setStatus('offline');await f.manager.drain();assert.equal(f.requests.length,2);
 f.setStatus('online');await f.manager.drain();assert.equal(f.requests.length,3);
 await f.manager.mutate(f.plugin,{action:'disable'});f.setStatus('offline');await f.manager.drain();assert.equal(f.requests.length,3);
});
test('test notification has independent rate limiting, strict application result and no raw response leakage',async t=>{
 const f=setup(t);await f.configure();f.setResponse({status:200,body:'{"status":0,"errors":["private secret"]}'});
 const failed=await f.manager.mutate(f.plugin,{action:'test'});assert.equal(failed.test.ok,false);assert.doesNotMatch(JSON.stringify(failed),/private secret|a{30}|b{30}/);
 await assert.rejects(f.manager.mutate(f.plugin,{action:'test'}),/15 seconds/);
 f.setTime(15000);f.setResponse({status:200,body:'{"status":1}'});const passed=await f.manager.mutate(f.plugin,{action:'test'});assert.equal(passed.test.ok,true);
 assert.equal(f.record.enabled,false);assert.equal(f.record.pending,0);
 await f.manager.mutate(f.plugin,{action:'remove'});assert.equal(f.record.installed,false);
});
