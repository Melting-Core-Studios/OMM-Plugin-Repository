import {createHash, createHmac, timingSafeEqual} from 'node:crypto';

export const MAX_BODY = 64 * 1024;
export const WINDOW_MS = 5 * 60_000;
export const SCHEMA = 'open-map-monitor.webhook/v1';
const forbidden = new Set(['__proto__', 'prototype', 'constructor']);
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export function secretValid(secret) {
  return typeof secret === 'string' && secret.length >= 32 && secret.length <= 2048 && !/[\x00-\x1f\x7f]/.test(secret);
}
export function sign(raw, secret) {
  if (!secretValid(secret)) throw new TypeError('Configure a signing secret of at least 32 characters');
  return 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex');
}
export function verify(raw, header, secret) {
  if (!Buffer.isBuffer(raw) || !secretValid(secret) || typeof header !== 'string') return false;
  const hex = header.replace(/^sha256=/i, '');
  if (!/^[a-f0-9]{64}$/i.test(hex)) return false;
  return timingSafeEqual(Buffer.from(hex, 'hex'), createHmac('sha256', secret).update(raw).digest());
}
export function rawBody(base64) {
  if (typeof base64 !== 'string' || base64.length > Math.ceil(MAX_BODY / 3) * 4 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64))
    throw new TypeError('Invalid or oversized webhook body');
  const raw = Buffer.from(base64, 'base64');
  if (!raw.length || raw.length > MAX_BODY) throw new TypeError('Invalid or oversized webhook body');
  return raw;
}
export function readEnvelope(raw, now) {
  let value;
  try { value = JSON.parse(raw.toString('utf8')); } catch { throw new TypeError('Invalid webhook JSON'); }
  if (!isObject(value) || Object.keys(value).some(k => !['schema', 'id', 'timestamp', 'type', 'hops', 'data'].includes(k)) ||
      value.schema !== SCHEMA || typeof value.id !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(value.id) ||
      typeof value.type !== 'string' || !/^[a-z][a-z0-9._-]{0,63}$/.test(value.type) ||
      typeof value.timestamp !== 'string' || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(value.timestamp) ||
      !isObject(value.data) || !Number.isSafeInteger(value.hops) || value.hops < 0 || value.hops > 3)
    throw new TypeError('Invalid webhook envelope');
  const time = Date.parse(value.timestamp);
  if (!Number.isFinite(now) || !Number.isFinite(time) || time > now + 60_000 || time < now - WINDOW_MS)
    throw new TypeError('Webhook timestamp is expired or in the future');
  return value;
}
export const digest = raw => createHash('sha256').update(raw).digest('hex');
export function parsePath(path) {
  if (typeof path !== 'string' || !path || path.length > 120) throw new TypeError('Invalid field path');
  const parts = path.split('.');
  if (parts.length > 8 || parts.some(p => forbidden.has(p) || !/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(p)))
    throw new TypeError('Invalid field path');
  return parts;
}
export function fieldAt(object, path) {
  return parsePath(path).reduce((value, key) => isObject(value) && Object.hasOwn(value, key) ? value[key] : undefined, object);
}
const textId = value => typeof value === 'string' && value.trim() && value.length <= 160 && !/[\x00-\x1f\x7f]/.test(value) && !forbidden.has(value);
export function normalizeEvents(envelope, config, now) {
  const rows = fieldAt(envelope, config.eventsPath);
  if (!Array.isArray(rows) || !rows.length || rows.length > 100) throw new TypeError('Expected 1–100 mapped events');
  return rows.map(row => {
    const id = fieldAt(row, config.deviceIdPath), value = fieldAt(row, config.statusPath);
    const status = typeof value === 'string' && Object.hasOwn(config.statusMap, value) ? config.statusMap[value] : value;
    if (!textId(id) || !['online', 'offline', 'degraded', 'unknown'].includes(status)) throw new TypeError('Invalid device or status mapping');
    const time = fieldAt(row, config.timestampPath) ?? envelope.timestamp;
    const parsed = typeof time === 'string' ? Date.parse(time) : NaN;
    if (!Number.isFinite(parsed) || parsed > now + 60_000 || parsed < now - WINDOW_MS) throw new TypeError('Invalid event timestamp');
    return {deviceId:id.trim(), status, timestamp:new Date(parsed).toISOString()};
  });
}
export function targetUrl(host, value) {
  if (typeof host !== 'string' || host.length > 253 || host !== host.toLowerCase() || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(host) || /\.(?:local|internal|localhost|invalid)$/.test(host))
    throw new TypeError('Configure a public destination hostname');
  let url;
  try { url = new URL(value); } catch { throw new TypeError('Invalid destination URL'); }
  if (url.protocol !== 'https:' || url.hostname !== host || url.port || url.username || url.password || url.hash)
    throw new TypeError('Destination must be HTTPS port 443 on the approved hostname');
  return url.href;
}
