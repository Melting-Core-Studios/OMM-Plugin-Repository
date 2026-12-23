import {createHmac} from 'node:crypto';
import {notificationPlugin,DEFAULT_NOTIFICATION_EVENTS} from './catalog.mjs';
import {notificationUrl} from './transport.mjs';

const label={critical:'Critical',degraded:'Degraded',recovery:'Recovered',test:'Test notification'};
const clean=(value,max=200)=>String(value??'').replace(/[\x00-\x1f\x7f]/g,' ').slice(0,max);
const codepointLimit=(value,max)=>Array.from(value).slice(0,max).join('');
const hostIs=(u,name)=>u.hostname===name||u.hostname.endsWith('.'+name);
const receiveUrl=id=>id==='notifications.discord'||id==='notifications.slack'||id==='notifications.teams'||id==='notifications.webhook';
const serverIds=new Set(['notifications.ntfy','notifications.gotify','notifications.bark','notifications.matrix']);
export function validateNotificationConfig(id,input,old={}){
 const plugin=notificationPlugin(id);if(!plugin||!input||typeof input!=='object'||Array.isArray(input))throw Error('Invalid notification settings');
 const supplied=input.fields;if(!supplied||typeof supplied!=='object'||Array.isArray(supplied))throw Error('Enter provider settings');
 const keys=new Set(plugin.fields.map(f=>f.key));if(Object.keys(supplied).some(k=>!keys.has(k)))throw Error('Unknown provider field');
 const clear=input.clearFields??[];if(!Array.isArray(clear)||clear.some(k=>!plugin.fields.some(f=>f.key===k&&f.secret&&!f.required)))throw Error('Only optional credentials can be cleared');
 const fields={};
 for(const f of plugin.fields){
  let value=Object.hasOwn(supplied,f.key)?supplied[f.key]:old.fields?.[f.key]??f.default??'';
  if(f.secret&&value===''&&old.fields?.[f.key]&&!clear.includes(f.key))value=old.fields[f.key];
  if(clear.includes(f.key))value='';
  if(typeof value!=='string'||value.length>4096||/[\x00-\x1f\x7f]/.test(value))throw Error('Invalid '+f.label);
  value=value.trim();if((f.required&&!value)||f.options&&!f.options.some(([key])=>key===value))throw Error('Enter a valid '+f.label);
  fields[f.key]=value;
 }
 if(serverIds.has(id))fields.server=notificationUrl(fields.server,{base:true}).href.replace(/\/$/,'');
 if(receiveUrl(id)){
  const u=notificationUrl(fields.webhook);
  if(id==='notifications.discord'&&(!['discord.com','discordapp.com'].includes(u.hostname)||!/^\/api(?:\/v[0-9]+)?\/webhooks\/[0-9]+\/[A-Za-z0-9_-]+\/?$/.test(u.pathname)))throw Error('Use a Discord incoming webhook URL');
  if(id==='notifications.slack'&&(!['hooks.slack.com','hooks.slack-gov.com'].includes(u.hostname)||!/^\/services\/[A-Za-z0-9]+\/[A-Za-z0-9]+\/[A-Za-z0-9_-]+\/?$/.test(u.pathname)))throw Error('Use a Slack incoming webhook URL');
  if(id==='notifications.teams'&&!(hostIs(u,'logic.azure.com')||hostIs(u,'logic.azure.us')||hostIs(u,'api.powerplatform.com')||hostIs(u,'api.powerplatform.us')))throw Error('Use a Microsoft Teams Workflows trigger URL');
  fields.webhook=u.href;
 }
 if(id==='notifications.pushover'&&(!/^[A-Za-z0-9]{30}$/.test(fields.token)||!/^[A-Za-z0-9]{30}$/.test(fields.user)||fields.device&&!/^[A-Za-z0-9_,.-]{1,250}$/.test(fields.device)||fields.sound&&!/^[A-Za-z0-9_-]{1,64}$/.test(fields.sound)))throw Error('Enter valid Pushover application and user/group keys, device and sound');
 if(id==='notifications.ntfy'&&!/^[A-Za-z0-9_-]{1,64}$/.test(fields.topic))throw Error('Enter a valid ntfy topic (letters, numbers, underscores or hyphens)');
 if(id==='notifications.telegram'&&(!/^\d+:[A-Za-z0-9_-]+$/.test(fields.token)||! /^(?:-?\d+|@[A-Za-z0-9_]+)$/.test(fields.chat)||fields.thread&&!/^\d{1,15}$/.test(fields.thread)))throw Error('Enter a valid Telegram bot token, chat ID and optional topic ID');
 if(id==='notifications.discord'&&fields.thread&&!/^\d{15,25}$/.test(fields.thread))throw Error('Enter a valid Discord thread ID');
 if(id==='notifications.matrix'&&!/^![^\s]{1,512}$/.test(fields.room))throw Error('Enter a Matrix room ID starting with !');
 if(id==='notifications.webhook'&&fields.authMode!=='none'&&!fields.token)throw Error('Enter the receiver authentication key');
 if(id==='notifications.webhook'&&fields.signingKey&&fields.signingKey.length<16)throw Error('Use an HMAC signing key of at least 16 characters');
 const events=input.events??old.events??DEFAULT_NOTIFICATION_EVENTS;
 if(!events||typeof events!=='object'||['critical','degraded','recovery'].some(k=>typeof events[k]!=='boolean')||!events.critical&&!events.degraded)throw Error('Select at least one incident severity');
 return {fields,events:{critical:events.critical,degraded:events.degraded,recovery:events.recovery}};
}
function format(event,source){
 const title=clean(source,40)+' · '+label[event.type];
 const message=event.type==='test'?'This is a test notification from '+clean(source,40)+'.':
  clean(event.name,180)+' — '+(event.type==='critical'?'critical incident':event.type==='degraded'?'degraded service':'service recovered')+(event.total>0?' ('+event.offline+'/'+event.total+' devices offline)':'')+'\nObserved: '+new Date(event.at).toISOString();
 return {title,message,text:title+'\n'+message};
}
const json=(url,body,headers={},method='POST')=>({url,method,headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
const form=(url,body)=>({url,method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(Object.entries(body).filter(([,v])=>v!==''&&v!=null)).toString()});
const bearer=token=>token?{Authorization:'Bearer '+token}:{};
const slackText=value=>value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
export function buildNotificationRequest(id,config,event,source='Open Map Monitor'){
 const f=config.fields,{title,message,text}=format(event,source),critical=event.type==='critical';
 switch(id){
 case 'notifications.pushover':return form('https://api.pushover.net/1/messages.json',{token:f.token,user:f.user,device:f.device,sound:f.sound,title:codepointLimit(title,250),message:codepointLimit(message,1024),priority:critical?f.priority:'0'});
 case 'notifications.ntfy':return json(f.server+'/',{topic:f.topic,title,message,priority:critical?5:3,tags:[critical?'rotating_light':event.type==='recovery'?'white_check_mark':'information_source']},bearer(f.token));
 case 'notifications.gotify':return json(f.server+'/message',{title,message,priority:critical?8:4},{'X-Gotify-Key':f.token});
 case 'notifications.pushbullet':return json('https://api.pushbullet.com/v2/pushes',{type:'note',title,body:message,guid:event.id,...(f.device?{device_iden:f.device}:{})},{'Access-Token':f.token});
 case 'notifications.pushsafer':return form('https://www.pushsafer.com/api',{k:f.token,d:f.device,t:title,m:message});
 case 'notifications.bark':return json(f.server+'/push',{device_key:f.key,title,body:message,group:'Map monitoring'});
 case 'notifications.telegram':return json('https://api.telegram.org/bot'+f.token+'/sendMessage',{chat_id:f.chat,text,...(f.thread?{message_thread_id:Number(f.thread)}:{}),link_preview_options:{is_disabled:true}});
 case 'notifications.discord':{
  const url=new URL(f.webhook);url.searchParams.set('wait','true');if(f.thread)url.searchParams.set('thread_id',f.thread);
  return json(url.href,{content:codepointLimit(text,2000),allowed_mentions:{parse:[]}});
 }
 case 'notifications.slack':return json(f.webhook,{text:slackText(text),mrkdwn:false,unfurl_links:false,unfurl_media:false,blocks:[{type:'section',text:{type:'plain_text',text,emoji:false}}]});
 case 'notifications.teams':return json(f.webhook,{type:'message',attachments:[{contentType:'application/vnd.microsoft.card.adaptive',contentUrl:null,content:{type:'AdaptiveCard',$schema:'http://adaptivecards.io/schemas/adaptive-card.json',version:'1.2',body:[{type:'TextBlock',text:title,weight:'Bolder',wrap:true},{type:'TextBlock',text:message.replace(/[\\*_~`\[\]<>]/g,' '),wrap:true}]}}]});
 case 'notifications.matrix':return json(f.server+'/_matrix/client/v3/rooms/'+encodeURIComponent(f.room)+'/send/m.room.message/'+encodeURIComponent(event.id),{msgtype:'m.text',body:text},bearer(f.token),'PUT');
 case 'notifications.webhook':{
  const request=json(f.webhook,{schemaVersion:1,eventId:event.id,eventType:event.type,source:clean(source,40),occurredAt:new Date(event.at).toISOString(),location:event.type==='test'?null:{id:event.key,name:event.name,status:event.type==='recovery'?'online':event.type==='critical'?'offline':'degraded',totalDevices:event.total,offlineDevices:event.offline},title,message},{'X-OMM-Event-Id':event.id,'Idempotency-Key':event.id,...(f.authMode==='bearer'?bearer(f.token):f.authMode==='api-key'?{'X-API-Key':f.token}:{})});
  if(f.signingKey)request.headers['X-OMM-Signature']='sha256='+createHmac('sha256',f.signingKey).update(request.body).digest('hex');
  return request;
 }
 default:throw Error('Unknown notification provider');
 }
}
export function evaluateNotificationResponse(id,response,now=Date.now()){
 const {status}=response;
 if(!Number.isInteger(status)||status<200||status>299){
  const value=response.retryAfter;let retryAfter=typeof value==='string'&&/^\d+$/.test(value)?Number(value)*1000:Date.parse(value||'')-now;
  if(!Number.isFinite(retryAfter))retryAfter=0;
  return {ok:false,retry:status===408||status===425||status===429||status>=500,retryAfter:Math.min(Math.max(0,retryAfter),86400000),message:Number.isInteger(status)?'Provider returned HTTP '+status:'Invalid provider response'};
 }
 let value;try{value=JSON.parse(response.body||'null');}catch{value=null;}
 // Several providers return HTTP 200 on an application-level rejection.
 let accepted=true;
 switch(id){
 case 'notifications.pushover':case 'notifications.pushsafer':accepted=Number(value?.status)===1;break;
 case 'notifications.bark':accepted=Number(value?.code)===200;break;
 case 'notifications.telegram':accepted=value?.ok===true;break;
 case 'notifications.slack':accepted=response.body?.trim()==='ok';break;
 case 'notifications.ntfy':case 'notifications.gotify':case 'notifications.discord':accepted=!!value?.id;break;
 case 'notifications.pushbullet':accepted=!!value?.iden;break;
 case 'notifications.matrix':accepted=!!value?.event_id;break;
 }
 return accepted?{ok:true,message:'Accepted by provider'}:{ok:false,retry:false,message:'Provider rejected the notification'};
}
