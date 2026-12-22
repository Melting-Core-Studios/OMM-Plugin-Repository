/** Only the fields used for mapping and incident reporting leave the worker. */
const text=value=>typeof value==='string'?value.trim():'';
const pick=(item,keys)=>Object.fromEntries(keys.filter(k=>item[k]!=null).map(k=>[k,item[k]]));
export function rows(data){
 const part=Array.isArray(data)?data:data?.results??data?.data;
 if(!Array.isArray(part)||part.length>100||part.some(row=>!row||typeof row!=='object'||Array.isArray(row)))throw Error('Invalid Mist inventory page');
 return part;
}
export function connection(d){
 const value=typeof d.connected==='boolean'?d.connected:d.is_connected;
 if(typeof value==='boolean')return value?'online':'offline';
 const status=d.status??d.connection_status??d.conn_status??d.state;
 return /^(connected|online|up)$/i.test(status)?'online':/^(disconnected|offline|down)$/i.test(status)?'offline':'unknown';
}
function unique(records,key){
 const ids=new Set();
 for(const record of records){
  const id=key(record);
  if(!id||id.length>160||/[\x00-\x1f\x7f]/.test(id)||ids.has(id))throw Error('Invalid or duplicate Mist inventory identity');
  ids.add(id);
 }
}
export function inventory(sites,devices,groups){
 unique(sites,s=>text(s.id));unique(devices,d=>text(d.id||d.mac||d.serial));
 return {
  sites:sites.map(s=>({...pick(s,['name','address','country_code','sitegroup_ids','city','country','state']),id:text(s.id),
   latlng:{lat:s.latlng?.lat??s.lat??null,lng:s.latlng?.lng??s.lng??null}})),
  devices:devices.map(d=>({...pick(d,['name','mac','serial','hostname','type','device_type','model','ip']),
   id:text(d.id||d.mac||d.serial),site_id:text(d.site_id||d.site?.id)||null,status:connection(d)})),
  ...(Array.isArray(groups)?{groups:groups.map(g=>pick(g,['id','name','site_ids']))}:{groupError:'Site groups unavailable. Keeping the last successful group list.'})
 };
}
export function observations(snapshot,timestamp){
 const lookup=new Map(snapshot.sites.map(s=>[s.id,s]));
 return snapshot.devices.map(d=>{
  const site=lookup.get(d.site_id),point=site?.latlng;
  return {deviceId:d.id,siteId:d.site_id,name:d.name||d.hostname||d.mac||d.serial||d.id,
   deviceType:d.type||d.device_type,status:d.status,timestamp,
   address:site?[site.address,site.city,site.state,site.country].filter(Boolean).join(', '):undefined,
   latitude:Number.isFinite(point?.lat)?point.lat:null,longitude:Number.isFinite(point?.lng)?point.lng:null};
 });
}
/** Called only after verification of the exact raw body by the adapter. */
export function signedEvents(message,orgId,now){
 const topic=text(message?.topic).toLowerCase();
 if(topic&&!['device-updowns','device-events','alarms','alerts'].includes(topic))return [];
 const items=message?.events??message?.data?.events??[];
 if(!Array.isArray(items)||items.length>1000)throw Error('Invalid Mist event batch');
 const events=[];
 for(const e of items){
  if(!e||text(e.org_id).toLowerCase()!==text(orgId).toLowerCase())continue;
  const type=text(e.type||e.event||e.event_type).toLowerCase().replace(/[ -]/g,'_');
  const match=/^(?:ap|gw|gateway|sw|switch|device|wan_edge|mxedge)_(disconnected|connected|reconnected|offline|online|up|down)$/.exec(type);
  const status=match?connection({status:match[1]==='reconnected'?'connected':match[1]}):['device-updowns','device-events'].includes(topic)?
   connection({connected:e.connected,is_connected:e.is_connected,conn_status:e.connection_status??e.conn_status}):'unknown';
  if(status==='unknown')continue;
  const rawTime=e.timestamp??e.time??e.ts??now;
  const t=Number.isFinite(Number(rawTime))?Number(rawTime)*(Number(rawTime)<1e12?1000:1):Date.parse(rawTime);
  if(!Number.isFinite(t)||t>Date.parse(now)+60000||t<Date.parse(now)-7*86400000)continue;
  const ids=[e.device_id,e.device_mac,e.mac,e.ap_mac,e.switch_mac,e.gateway_mac,e.ap,e.sw,e.switch,e.gw,e.gateway,e.mxedge];
  for(const key of ['macs','aps','switches','gateways'])if(Array.isArray(e[key]))ids.push(...e[key]);
  for(const id of new Set(ids.map(text).filter(Boolean))){
   if(events.length>=5000)throw Error('Mist event limit reached');
   events.push({deviceId:id,siteId:text(e.site_id)||null,status,timestamp:new Date(t).toISOString()});
  }
 }
 return events;
}
