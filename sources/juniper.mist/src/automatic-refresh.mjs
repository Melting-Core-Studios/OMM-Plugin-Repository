export const MIN_REFRESH_MS = 5 * 60_000;
export const DEFAULT_REFRESH = Object.freeze({amount:5, unit:'minutes'});
const UNITS = Object.freeze({minutes:60_000,hours:3_600_000,days:86_400_000});
const MAX_REFRESH_MS = 365 * UNITS.days;

export function validateAutomaticRefresh(value = DEFAULT_REFRESH) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      !Object.hasOwn(UNITS,value.unit) || !Number.isSafeInteger(value.amount) ||
      value.amount < 1 || value.amount * UNITS[value.unit] < MIN_REFRESH_MS ||
      value.amount * UNITS[value.unit] > MAX_REFRESH_MS) {
    throw new TypeError('Automatic refresh timer must be between 5 minutes and 365 days (whole units)');
  }
  return {amount:value.amount,unit:value.unit};
}
export function automaticRefreshMs(value) {
  const {amount,unit}=validateAutomaticRefresh(value);
  return amount * UNITS[unit];
}
export function refreshDue({settings,lastAttempt,lastSuccess,now=Date.now(),enabled=true,inFlight=false}) {
  if (!enabled || inFlight) return false;
  const parse = value => typeof value === 'number' && Number.isFinite(value) ? value :
    typeof value === 'string' ? Date.parse(value) || 0 : 0;
  const latest=Math.max(0,parse(lastAttempt),parse(lastSuccess));
  return latest===0 || now-latest>=automaticRefreshMs(settings);
}
