import {createHmac, timingSafeEqual, createHash} from 'node:crypto';
const MAX=256*1024;
const supported=new Set(['device-updowns','device-events','alarms','alerts']);
const statusOf=(event,topic)=>{
  const type=String(event.type||event.event||event.event_type||'').trim().toLowerCase().replace(/[\s-]+/g,'_');
  if (/^(ap|switch|gateway|device|mxedge|wan_edge)_(disconnected|offline|down)$/.test(type)) return 'offline';
  if (/^(ap|switch|gateway|device|mxedge|wan_edge)_(reconnected|connected|online|up)$/.test(type)) return 'online';
  // A port/VPN alarm must not mark the entire device down or recovered.
  if (!type&&(topic==='device-updowns'||topic==='device-events')&&typeof event.connected==='boolean') return event.connected?'online':'offline';
  return null;
};
function keys(value) {
  if (typeof value!=='string'||!value||value.length>160) return [];
  const id=value.toLowerCase(),out=['id:'+id];
  if (/^(?:[a-f0-9]{12}|[a-f0-9]{2}(?:[:-][a-f0-9]{2}){5})$/.test(id)) out.push('mac:'+id.replace(/[:-]/g,''));
  return out;
}
export function verifyMist(raw,signature,secret) {
  if (!Buffer.isBuffer(raw)||raw.length>MAX||typeof signature!=='string'||typeof secret!=='string'||!secret) return false;
  const value=signature.replace(/^sha256=/i,'');
  return /^[a-f0-9]{64}$/i.test(value)&&timingSafeEqual(Buffer.from(value,'hex'),createHmac('sha256',secret).update(raw).digest());
}
function eventTime(value) {
  if (typeof value==='number') return Number.isFinite(value)?(value<1e12?value*1000:value):NaN;
  if (typeof value!=='string'||!value) return NaN;
  if (/^\d+(?:\.\d+)?$/.test(value)) return eventTime(Number(value));
  return Date.parse(value);
}
/** Per-instance helper. Inventory identity is preserved; unknown devices wait for sync.
 * Returned observations are validated before the adapter emits any of them.
 */
export function createMistReceiver() {
  let lastByDevice=new Map(),deliveries=new Map();
  const stats={received:0,normalized:0,rejected:0,duplicates:0,ignored:0,lastReceived:null};
  return {
    reset(){lastByDevice=new Map();deliveries=new Map();},
    snapshot(devices,started){
      const ids=new Set(devices.map(d=>String(d.id||d.mac||d.serial||'')));
      lastByDevice=new Map([...ids].map(id=>[id,Math.max(started,lastByDevice.get(id)||0)]));
    },
    stats(){return {...stats};},
    receive({raw,signature,config,devices,now,enabled=true}) {
      try {
        if (!enabled||config?.disableWebhooks===true) throw new Error('Mist webhook receiver is disabled');
        if (!verifyMist(raw,signature,config?.webhookSecret)) throw new Error('Invalid Mist webhook signature');
        let body;try{body=JSON.parse(raw.toString('utf8'));}catch{throw new Error('Invalid Mist JSON');}
        if (!body||typeof body!=='object'||Array.isArray(body)) throw new Error('Invalid Mist payload');
        const topic=String(body.topic||'').toLowerCase();
        if (!supported.has(topic)) return {ok:true,verified:true,ignoredTopic:true,events:[],normalized:0};
        const incoming=body.events??body.data?.events;
        if (!Array.isArray(incoming)||incoming.length>1000) throw new Error('Invalid Mist event batch');
        const hash=createHash('sha256').update(raw).digest('hex');
        for(const [key,until] of deliveries)if(until<=now)deliveries.delete(key);
        if(deliveries.has(hash)){stats.duplicates++;return {ok:true,verified:true,duplicate:true,events:[],normalized:0};}
        if(deliveries.size>=2000)throw new Error('Mist replay window is full');
        const index=new Map();
        for(const device of devices)for(const value of [device.id,device.mac,device.device_mac])for(const key of keys(value)){
          const candidates=index.get(key)||new Set();candidates.add(device);index.set(key,candidates);
        }
        const observations=new Map(),updates=new Map();
        for(const event of incoming){
          if (!event||typeof event!=='object'||Array.isArray(event)||String(event.org_id||'').toLowerCase()!==String(config.orgId||'').toLowerCase())continue;
          const status=statusOf(event,topic),time=eventTime(event.timestamp??event.time??event.ts);
          if (!status||!Number.isFinite(time)||time>now+120_000||time<now-24*3600_000)continue;
          const identities=[event.device_id,event.mac,event.device_mac,event.ap_mac,event.switch_mac,event.gateway_mac];
          for(const k of ['macs','aps','switches','gateways'])if(Array.isArray(event[k]))identities.push(...event[k].slice(0,100));
          const found=new Set();for(const id of identities)for(const key of keys(id)){
            const candidates=[...(index.get(key)||[])].filter(d=>!event.site_id||String(d.site_id||'')===String(event.site_id));
            if(candidates.length===1)found.add(candidates[0]);
          }
          for(const device of found){
            if(event.site_id&&String(device.site_id||'')!==String(event.site_id))continue;
            const deviceId=String(device.id||device.mac||device.serial);
            if(time<=(updates.get(deviceId)||lastByDevice.get(deviceId)||0))continue;
            updates.set(deviceId,time);
            observations.set(deviceId,{deviceId,siteId:device.site_id||null,name:device.name||device.hostname||device.mac||deviceId,status,timestamp:new Date(time).toISOString()});
          }
        }
        const events=[...observations.values()];
        deliveries.set(hash,now+5*60_000);for(const [id,time] of updates)lastByDevice.set(id,time);
        stats.received++;stats.normalized+=events.length;stats.ignored+=Math.max(0,incoming.length-events.length);stats.lastReceived=new Date(now).toISOString();
        return {ok:true,verified:true,received:incoming.length,normalized:events.length,events};
      } catch(error){stats.rejected++;throw error;}
    }
  };
}
