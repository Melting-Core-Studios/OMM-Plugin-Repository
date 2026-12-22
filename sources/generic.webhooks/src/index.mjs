import {randomUUID} from 'node:crypto';
import {SCHEMA, WINDOW_MS, rawBody, readEnvelope, sign, verify, digest, parsePath, normalizeEvents, targetUrl, secretValid} from './protocol.mjs';

const MAX_QUEUE = 100, MAX_SEEN = 2000, MAX_ATTEMPTS = 3;
function configuration(input = {}) {
  const config = {...input};
  for (const key of ['receiverEnabled','mapEvents','senderEnabled','relayReceived']) {
    if (config[key] !== undefined && typeof config[key] !== 'boolean') throw new TypeError('Invalid enable switch');
    config[key] = config[key] === true;
  }
  if (config.receiverEnabled && !secretValid(config.receiverSecret)) throw new TypeError('Configure the receiver signing secret');
  if (config.senderEnabled) {
    config.url = targetUrl(config.destinationHost, config.destinationUrl);
    if (!secretValid(config.senderSecret)) throw new TypeError('Configure the sender signing secret');
    if (config.bearerToken && (typeof config.bearerToken !== 'string' || config.bearerToken.length > 1024 || /[\s\x00-\x1f\x7f]/.test(config.bearerToken))) throw new TypeError('Invalid destination bearer token');
  }
  if (config.relayReceived && (!config.receiverEnabled || !config.senderEnabled)) throw new TypeError('Relay requires both receiver and sender enabled');
  for (const [key, fallback] of Object.entries({eventsPath:'data.events',deviceIdPath:'deviceId',statusPath:'status',timestampPath:'timestamp'})) {
    config[key] = config[key] || fallback; parsePath(config[key]);
  }
  try { config.statusMap = JSON.parse(config.statusMapJson || '{}'); } catch { throw new TypeError('Invalid status mapping JSON'); }
  if (!config.statusMap || Array.isArray(config.statusMap) || typeof config.statusMap !== 'object' || Object.keys(config.statusMap).length > 20 || Object.entries(config.statusMap).some(([k,v])=>k.length>80||!['online','offline','degraded','unknown'].includes(v))) throw new TypeError('Invalid status mapping JSON');
  if (typeof (config.payloadJson ?? '{}') !== 'string' || (config.payloadJson || '').length > 2048) throw new TypeError('Custom payload exceeds 2048 characters');
  try { config.payload = JSON.parse(config.payloadJson || '{}'); } catch { throw new TypeError('Invalid custom payload JSON'); }
  if (!config.payload || typeof config.payload !== 'object' || Array.isArray(config.payload)) throw new TypeError('Custom payload must be a JSON object');
  return config;
}
export function createPlugin(ctx) {
  let config = configuration(), enabled = false, generation = 0, pending = null, lastManual = -Infinity;
  let queue = [], seen = new Map();
  const stats = {received:0,duplicates:0,rejected:0,normalized:0,sent:0,failed:0,cancelled:0,lastReceived:null,lastSent:null,lastHttpStatus:null,lastError:null};
  const clock = () => { const time = Date.parse(ctx.now()); if (!Number.isFinite(time)) throw new Error('Invalid runtime clock'); return time; };
  function prune(now) { for (const [id, entry] of seen) if (entry.expires <= now) seen.delete(id); }
  function configure(input) {
    const next = configuration(input); // validate completely before replacing live settings
    generation++; stats.cancelled += queue.length; queue = []; config = next;
    // Do not clear the replay cache on a settings edit.
    return {ok:true};
  }
  function enqueue(envelope) {
    if (queue.length >= MAX_QUEUE) throw new Error('Outgoing webhook queue is full');
    queue.push({envelope,attempts:0,due:clock(),generation});
  }
  async function deliver() {
    if (pending) return pending;
    if (!enabled || !config.senderEnabled || !queue.length || queue[0].due > clock()) return {ok:true,skipped:true};
    const item = queue[0], saved = config, revision = generation;
    if (clock() - Date.parse(item.envelope.timestamp) >= WINDOW_MS) { queue.shift(); stats.failed++; stats.lastError='Delivery expired'; return {ok:false,expired:true}; }
    item.attempts++;
    const run = (async()=>{
      const body = JSON.stringify(item.envelope);
      let response;
      try {
        response = await ctx.request({url:saved.url,method:'POST',headers:{'Content-Type':'application/json','X-Plugin-Signature':sign(body,saved.senderSecret),...(saved.bearerToken?{Authorization:'Bearer '+saved.bearerToken}:{})},body});
      } catch { response = {status:0,headers:{}}; }
      if (revision !== generation || !enabled) return {ok:false,cancelled:true};
      const status = Number(response?.status) || 0;
      stats.lastHttpStatus = status || null;
      if (status >= 200 && status < 300) {
        queue.shift(); stats.sent++; stats.lastSent=ctx.now(); stats.lastError=null;
        return {ok:true,delivered:true,id:item.envelope.id};
      }
      const retryable = status === 0 || status === 408 || status === 429 || status >= 500;
      const retryHeader = response?.headers?.['retry-after'];
      const retrySeconds = /^\d+$/.test(String(retryHeader)) ? Number(retryHeader) : null;
      const retryDate = retrySeconds === null && typeof retryHeader === 'string' ? Date.parse(retryHeader) : NaN;
      const retryDelay = retrySeconds !== null ? retrySeconds*1000 : Number.isFinite(retryDate)?Math.max(0,retryDate-clock()):0;
      item.due = clock() + Math.max(60_000*item.attempts, retryDelay);
      stats.lastError = status ? 'Destination returned HTTP '+status : 'Destination request failed';
      if (!retryable || item.attempts >= MAX_ATTEMPTS || item.due >= Date.parse(item.envelope.timestamp)+WINDOW_MS) {
        queue.shift(); stats.failed++; return {ok:false,failed:true,id:item.envelope.id};
      }
      return {ok:false,queued:true,id:item.envelope.id};
    })();
    pending = run.finally(()=>{pending=null;});
    return pending;
  }
  return {
    async initialize(input) { return configure(input); },
    async configChanged(input) { return configure(input); },
    async enable() { enabled=true; return {ok:true}; },
    async disable() { enabled=false; generation++; stats.cancelled+=queue.length; queue=[]; return {ok:true}; },
    async stop() { enabled=false; generation++; queue=[]; return {ok:true}; },
    async health() { return {ok:true,enabled,receiverEnabled:config.receiverEnabled,senderEnabled:config.senderEnabled,queued:queue.length,...stats}; },
    async discover() {
      if (!enabled || !config.senderEnabled) throw new Error('Enable outgoing webhooks before sending');
      const now=clock(); if (now-lastManual<10_000) throw new Error('Wait 10 seconds between manual sends');
      lastManual=now;
      const id=randomUUID(); enqueue({schema:SCHEMA,id,timestamp:new Date(now).toISOString(),type:'custom',hops:0,data:config.payload});
      const result=await deliver(); return result.id===id?{...result,requestedId:id}:{ok:true,queued:true,requestedId:id};
    },
    poll:deliver,
    async webhook({raw,headers}) {
      try {
        if (!enabled || !config.receiverEnabled) throw new Error('Webhook receiver is disabled');
        const bytes=rawBody(raw);
        if (!verify(bytes,headers?.['x-plugin-signature'],config.receiverSecret)) throw new Error('Invalid webhook signature');
        const now=clock(), envelope=readEnvelope(bytes,now), hash=digest(bytes), revision=generation; prune(now);
        const previous=seen.get(envelope.id);
        if (previous) {
          if (previous.digest!==hash) throw new Error('Delivery identifier conflict');
          stats.duplicates++; return {ok:true,verified:true,duplicate:true};
        }
        if (seen.size>=MAX_SEEN) throw new Error('Webhook replay window is full');
        const events=config.mapEvents?normalizeEvents(envelope,config,now):[];
        const forward=config.relayReceived && envelope.hops<3;
        if (forward && queue.length>=MAX_QUEUE) throw new Error('Outgoing webhook queue is full');
        // Reserve before yielding: simultaneous retries cannot emit or relay twice.
        seen.set(envelope.id,{digest:hash,expires:now+WINDOW_MS+60_000});
        try { if (events.length) await ctx.emit(events); }
        catch { seen.delete(envelope.id); throw new Error('Unable to submit monitoring events'); }
        const forwardQueued=forward && revision===generation && enabled;
        if (forwardQueued) enqueue({...envelope,hops:envelope.hops+1});
        stats.received++; stats.normalized+=events.length; stats.lastReceived=ctx.now();
        return {ok:true,verified:true,normalized:events.length,forwardQueued};
      } catch (error) { stats.rejected++; throw error; }
    }
  };
}
