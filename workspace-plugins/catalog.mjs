/** Host-owned optional extensions. No downloaded executable code, external
 * endpoints or permission grants. Both applications use the same contract. */
export const ADDONS=Object.freeze([
 Object.freeze({id:'appearance.icon-packs',name:'Icon Packs',category:'Appearance',description:'Give locations a consistent map marker style. Choose from infrastructure pictograms or geometric shapes.'}),
 Object.freeze({id:'reports.location-export',name:'Location Status Export',category:'Reporting',description:'Download a spreadsheet-ready CSV of the current location statuses and device totals.',report:'Export CSV'}),
 Object.freeze({id:'reports.incident-summary',name:'Incident Summary',category:'Reporting',description:'Generate a plain-text handover of active critical and degraded locations, ready to copy into a ticket or message.',report:'Generate summary'}),
 Object.freeze({id:'operations.maintenance',name:'Maintenance Windows',category:'Operations',description:'Schedule warning suppression for individual locations. Monitoring continues and warnings resume automatically at the end.'}),
 Object.freeze({id:'operations.audible-alerts',name:'Audible Alerts',category:'Operations',description:'Play a short sound for new critical incidents after enabling sound on a map or display. No repeating alarm loops.'}),
 Object.freeze({id:'reports.incident-history',name:'Incident History',category:'Reporting',description:'Record real location status intervals and export the historical timeline, including recoveries and monitoring gaps.',report:'Export history'}),
 Object.freeze({id:'reports.availability',name:'Availability & SLA',category:'Reporting',description:'Measure observed availability and operational time per location with configurable reporting periods and targets.',report:'Export SLA report'}),
 Object.freeze({id:'reports.location-audit',name:'Location Inventory Audit',category:'Reporting',description:'Find locations with missing coordinates, missing devices or unknown monitoring status.',report:'Export audit'}),
 Object.freeze({id:'reports.geojson',name:'GeoJSON Export',category:'Reporting',description:'Export mapped locations and their status as geographic point features for GIS and other map tools.',report:'Export GeoJSON'})
]);
export const ICON_PACKS=Object.freeze([
 Object.freeze({id:'infrastructure',name:'Infrastructure',description:'Buildings, farms, warehouses and network sites'}),
 Object.freeze({id:'geometric',name:'Geometric',description:'Distinct high-contrast shapes for location types'})
]);
const lookup=id=>ADDONS.find(p=>p.id===id);
const iconId='appearance.icon-packs';
const packIds=new Set(ICON_PACKS.map(p=>p.id));
export const SLA_DAYS=Object.freeze([7,30,90]);
export const SLA_TARGETS=Object.freeze([95,99,99.5,99.9,99.95,99.99]);
export const REPORT_IDS=Object.freeze(ADDONS.filter(addon=>addon.report).map(addon=>addon.id));
const availabilityId='reports.availability';
const defaultsFor=id=>id===iconId?{pack:'infrastructure'}:id===availabilityId?{days:30,target:99.9}:{};
const settingsFor=(id,entry)=>id===iconId?{pack:packIds.has(entry.pack)?entry.pack:'infrastructure'}:id===availabilityId?{days:SLA_DAYS.includes(entry.days)?entry.days:30,target:SLA_TARGETS.includes(entry.target)?entry.target:99.9}:{};
export function normalizeAddons(value){
 const result={};
 if(!value||typeof value!=='object'||Array.isArray(value))return result;
 for(const {id} of ADDONS){
  const entry=Object.hasOwn(value,id)?value[id]:null;
  if(!entry||typeof entry!=='object'||Array.isArray(entry)||typeof entry.enabled!=='boolean')continue;
  result[id]={enabled:entry.enabled,...settingsFor(id,entry)};
 }
 return result;
}
export function updateAddon(value,id,input){
 if(!lookup(id)||!input||typeof input!=='object'||Array.isArray(input))throw Error('Unknown extension or invalid action');
 const next=normalizeAddons(value),old=next[id];
 if(input.action==='install'){
  if(old)return next;
  next[id]={enabled:true,...defaultsFor(id)};
 }else if(input.action==='remove'){
  delete next[id];
 }else if(input.action==='enable'||input.action==='disable'){
  if(!old)throw Error('Install the extension first');
  next[id]={...old,enabled:input.action==='enable'};
 }else if(input.action==='configure'){
  if(!old)throw Error('Install the extension first');
  if(id===iconId&&packIds.has(input.pack))next[id]={...old,pack:input.pack};
  else if(id===availabilityId&&SLA_DAYS.includes(input.days)&&SLA_TARGETS.includes(input.target))next[id]={...old,days:input.days,target:input.target};
  else throw Error('Invalid plugin configuration');
 }else throw Error('Invalid extension action');
 return next;
}
export function activeAddon(value,id){return lookup(id)&&Object.hasOwn(value||{},id)&&value[id]?.enabled===true;}
const kind=(branch)=>{
 const name=String([branch?.siteType?.name,branch?.category].filter(Boolean).join(' ')).toLowerCase();
 if(/farm|agri|field|barn|crop|boer|akker|landbouw/.test(name))return 'farm';
 if(/warehouse|storage|distribution|logistic|magazijn|opslag/.test(name))return 'warehouse';
 if(/office|headquarter|administrat|kantoor/.test(name))return 'office';
 if(/shop|store|retail|winkel/.test(name))return 'shop';
 if(/network|data.?cent[re]+|server|telecom|infra/.test(name))return 'network';
 return 'location';
};
// Compact, original vector paths. These are data only; no external SVG/HTML
// is accepted, and status colour/pulses remain the responsibility of the host.
const paths=Object.freeze({
 infrastructure:Object.freeze({
  farm:'M2 11 12 3 22 11V22H2ZM8 22V14H16V22Z',
  warehouse:'M2 9 12 3 22 9V22H2ZM5 12V19H19V12ZM7 14H17V16H7Z',
  office:'M5 2H19V22H5ZM8 5V8H10V5ZM14 5V8H16V5ZM8 11V14H10V11ZM14 11V14H16V11ZM10 18V22H14V18Z',
  shop:'M4 3H20L23 10 20 13V22H4V13L1 10ZM7 13V19H17V13Z',
  network:'M3 3H21V10H3ZM6 5V8H8V5ZM3 14H21V21H3ZM6 16V19H8V16Z',
  location:'M12 1C6 1 3 5 3 10c0 5 9 13 9 13s9-8 9-13c0-5-3-9-9-9ZM12 6a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z'
 }),
 geometric:Object.freeze({
  farm:'M12 1 23 22H1Z',warehouse:'M2 2H22V22H2Z',office:'M12 1 23 12 12 23 1 12Z',
  shop:'M7 2H17L23 12 17 22H7L1 12Z',network:'M9 1H15V9H23V15H15V23H9V15H1V9H9Z',
  location:'M12 1a11 11 0 1 0 0 22 11 11 0 0 0 0-22ZM12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12Z'
 })
});
export function iconPackPath(value,branch){
 if(!activeAddon(value,iconId))return null;
 const pack=value[iconId].pack;
 return (Object.hasOwn(paths,pack)?paths[pack]:paths.infrastructure)[kind(branch)];
}
const labels={offline:'Critical',degraded:'Degraded',online:'Operational',unknown:'Unknown',suppressed:'Suppressed'};
export function realLocationStatus(b){
 if(b?.warningSuppressed||b?.status==='suppressed')return 'suppressed';
 const status=b?.testOverride?(b.liveStatus||b.underlyingStatus):b?.status;
 return Object.hasOwn(labels,status)?status:'unknown';
}
function count(value){return Number.isSafeInteger(value)&&value>=0?value:0;}
function field(value){return String(value??'').replace(/[\r\n\t]/g,' ').replace(/[\u0000-\u001f\u007f]/g,'').trim();}
export function csvCell(value){
 let text=field(value);
 // CSV formula injection: spreadsheets may evaluate these leading characters.
 if(/^[=+\-@＝＋－＠]/u.test(text))text="'"+text;
 return '"'+text.replaceAll('"','""')+'"';
}
const name=b=>field(b?.name)||'Unnamed location';
const sorted=(branches)=>[...branches].sort((a,b)=>name(a).localeCompare(name(b),'en')||String(a.id).localeCompare(String(b.id)));
export function addonReport(value,id,branches,now=new Date()){
 if(!activeAddon(value,id)||!REPORT_IDS.includes(id))throw Error('Enable the report extension first');
 const stamp=new Date(now).toISOString();
 const mapped=b=>Number.isFinite(b.mapLat)&&Number.isFinite(b.mapLng)&&Math.abs(b.mapLat)<=90&&Math.abs(b.mapLng)<=180&&(b.mapLat!==0||b.mapLng!==0);
 if(id==='reports.geojson'){
  const features=sorted(branches.filter(mapped)).map(b=>({type:'Feature',id:String(b.id),geometry:{type:'Point',coordinates:[b.mapLng,b.mapLat]},properties:{name:name(b),category:field(b.siteType?.name||b.category),status:realLocationStatus(b),devices:count(b.counts?.total),offlineDevices:count(b.counts?.offline)}}));
  return {filename:'location-map-'+stamp.slice(0,10)+'.geojson',mime:'application/geo+json',text:JSON.stringify({type:'FeatureCollection',features},null,2)+'\n'};
 }
 if(id==='reports.location-audit'){
  const rows=[['Location','Category','Missing coordinates','No monitored devices','Unknown status','Current status']];
  for(const b of sorted(branches))if(!mapped(b)||!count(b.counts?.total)||realLocationStatus(b)==='unknown')rows.push([name(b),b.siteType?.name||b.category||'',!mapped(b)?'Yes':'No',!count(b.counts?.total)?'Yes':'No',realLocationStatus(b)==='unknown'?'Yes':'No',labels[realLocationStatus(b)]]);
  return {filename:'location-audit-'+stamp.slice(0,10)+'.csv',mime:'text/csv;charset=utf-8',text:'\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n'};
 }
 if(!['reports.location-export','reports.incident-summary'].includes(id))throw Error('History report requires the operations recorder');
 if(id==='reports.location-export'){
  const rows=[['Location','Category','Status','Underlying status','Monitored devices','Offline devices','Mapped','Snapshot UTC']];
  for(const b of sorted(branches))rows.push([name(b),b.siteType?.name||b.category||'',labels[realLocationStatus(b)],realLocationStatus(b)==='suppressed'?labels[b.underlyingStatus]||'Unknown':'',count(b.counts?.total),count(b.counts?.offline),Number.isFinite(b.mapLat)&&Number.isFinite(b.mapLng)?'Yes':'No',stamp]);
  return {filename:'location-status-'+stamp.slice(0,10)+'.csv',mime:'text/csv;charset=utf-8',text:'\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n'};
 }
 const groups=['offline','degraded'].map(key=>({key,sites:sorted(branches.filter(b=>realLocationStatus(b)===key))}));
 const lines=['Incident summary — '+stamp,...groups.map(g=>labels[g.key]+': '+g.sites.length), ''];
 for(const group of groups)if(group.sites.length){
  lines.push(labels[group.key].toUpperCase());
  for(const b of group.sites)lines.push('- '+name(b)+' ('+count(b.counts?.offline)+'/'+count(b.counts?.total)+' devices offline)');
  lines.push('');
 }
 if(!groups.some(group=>group.sites.length))lines.push('No active critical or degraded locations.');
 const unknown=branches.filter(b=>realLocationStatus(b)==='unknown').length,suppressed=branches.filter(b=>realLocationStatus(b)==='suppressed').length;
 lines.push('',unknown+' unknown; '+suppressed+' warning-suppressed (not included as active incidents).');
 return {filename:'incident-summary-'+stamp.slice(0,10)+'.txt',mime:'text/plain;charset=utf-8',text:lines.join('\n')+'\n'};
}
export function downloadAddonReport(report){
 const url=URL.createObjectURL(new Blob([report.text],{type:report.mime}));
 const link=document.createElement('a');link.href=url;link.download=report.filename;link.click();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
}
