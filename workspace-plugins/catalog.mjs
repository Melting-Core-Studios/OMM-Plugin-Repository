import {ICON_PACKS,ICON_KINDS,iconPack,packGlyph,normalizePackIcons,iconPackGlyph,activeIconPack} from './icon-packs.mjs';
export {ICON_PACKS,ICON_KINDS,iconPackGlyph,activeIconPack} from './icon-packs.mjs';
/** Host-owned optional extensions. No downloaded executable code, external
 * endpoints or permission grants. Both applications use the same contract. */
export const ADDONS=Object.freeze([
 ...ICON_PACKS,
 Object.freeze({id:'diagnostics.flapping',name:'Flapping Locations',category:'Diagnostics',description:'Find sites that repeatedly fail and recover within an hour. Adjust the threshold to filter out isolated incidents.',report:'Run analysis'}),
 Object.freeze({id:'diagnostics.recovery',name:'Recovery Time',category:'Diagnostics',description:'Rank locations by mean time to recovery (MTTR) and compare the longest incidents.',report:'Run analysis'}),
 Object.freeze({id:'diagnostics.gaps',name:'Monitoring Gaps',category:'Diagnostics',description:'See where telemetry went unknown and how much time passed between interrupted observations.',report:'Run analysis'}),
 Object.freeze({id:'reports.location-export',name:'Location Status Export',category:'Reporting',description:'Download a spreadsheet-ready CSV of the current location statuses and device totals.',report:'Export CSV'}),
 Object.freeze({id:'reports.incident-summary',name:'Incident Summary',category:'Reporting',description:'Generate a plain-text handover of active critical and degraded locations, ready to copy into a ticket or message.',report:'Generate summary'}),
 Object.freeze({id:'operations.maintenance',name:'Maintenance Windows',category:'Operations',description:'Schedule warning suppression for individual locations. Monitoring continues and warnings resume automatically at the end.'}),
 Object.freeze({id:'operations.audible-alerts',name:'Audible Alerts',category:'Operations',description:'Play a short sound for new critical incidents after enabling sound on a map or display. No repeating alarm loops.'}),
 Object.freeze({id:'reports.incident-history',name:'Incident History',category:'Reporting',description:'Record real location status intervals and export the historical timeline, including recoveries and monitoring gaps.',report:'Export history'}),
 Object.freeze({id:'reports.availability',name:'Availability & SLA',category:'Reporting',description:'Measure observed availability and operational time per location with configurable reporting periods and targets.',report:'Export SLA report'}),
 Object.freeze({id:'reports.location-audit',name:'Location Inventory Audit',category:'Reporting',description:'Find locations with missing coordinates, missing devices or unknown monitoring status.',report:'Export audit'}),
 Object.freeze({id:'reports.geojson',name:'GeoJSON Export',category:'Reporting',description:'Export mapped locations and their status as geographic point features for GIS and other map tools.',report:'Export GeoJSON'})
]);
const lookup=id=>ADDONS.find(p=>p.id===id);
const oldIconId='appearance.icon-packs';
export const SLA_DAYS=Object.freeze([7,30,90]);
export const SLA_TARGETS=Object.freeze([95,99,99.5,99.9,99.95,99.99]);
export const REPORT_IDS=Object.freeze(ADDONS.filter(addon=>addon.report).map(addon=>addon.id));
const availabilityId='reports.availability';
export const DIAGNOSTIC_IDS=Object.freeze(ADDONS.filter(addon=>addon.category==='Diagnostics').map(addon=>addon.id));
export const FLAP_THRESHOLDS=Object.freeze([2,3,5,10]);
function settingsFor(id,entry={}){
 if(iconPack(id))return {icons:normalizePackIcons(id,entry.icons)};
 if(id===availabilityId)return {days:SLA_DAYS.includes(entry.days)?entry.days:30,target:SLA_TARGETS.includes(entry.target)?entry.target:99.9};
 if(!DIAGNOSTIC_IDS.includes(id))return {};
 const days=SLA_DAYS.includes(entry.days)?entry.days:7;
 if(id==='diagnostics.flapping')return {days,threshold:FLAP_THRESHOLDS.includes(entry.threshold)?entry.threshold:2};
 return {days};
}
export function normalizeAddons(value){
 const result={};
 if(!value||typeof value!=='object'||Array.isArray(value))return result;
 // Convert the former generic add-on to its selected individual pack.
 const legacy=Object.hasOwn(value,oldIconId)?value[oldIconId]:null;
 if(legacy&&typeof legacy.enabled==='boolean'){
  const id=legacy.pack==='geometric'?'icons.geometric':'icons.infrastructure';
  if(!Object.hasOwn(value,id))value={...value,[id]:{enabled:legacy.enabled}};
 }
 let selected=false;
 for(const {id} of ADDONS){
  const entry=Object.hasOwn(value,id)?value[id]:null;
  if(!entry||typeof entry!=='object'||Array.isArray(entry)||typeof entry.enabled!=='boolean')continue;
  const pack=iconPack(id),enabled=entry.enabled&&(!pack||!selected);
  if(pack&&enabled)selected=true;
  result[id]={enabled,...settingsFor(id,entry)};
 }
 return result;
}
export function updateAddon(value,id,input){
 if(!lookup(id)||!input||typeof input!=='object'||Array.isArray(input))throw Error('Unknown extension or invalid action');
 const next=normalizeAddons(value),old=next[id],pack=iconPack(id);
 if(input.action==='install'){
  if(old)return next;
  next[id]={enabled:true,...settingsFor(id)};
 }else if(input.action==='remove'){
  delete next[id];
 }else if(input.action==='enable'||input.action==='disable'){
  if(!old)throw Error('Install the extension first');
  next[id]={...old,enabled:input.action==='enable'};
 }else if(input.action==='configure'){
  if(!old)throw Error('Install the extension first');
  if(pack&&ICON_KINDS.some(([key])=>key===input.kind)&&typeof input.icon==='string'&&packGlyph(id,input.icon))next[id]={...old,icons:{...old.icons,[input.kind]:input.icon}};
  else if(id===availabilityId&&SLA_DAYS.includes(input.days)&&SLA_TARGETS.includes(input.target))next[id]={...old,days:input.days,target:input.target};
  else if(DIAGNOSTIC_IDS.includes(id)&&SLA_DAYS.includes(input.days)&&
          (id!=='diagnostics.flapping'||FLAP_THRESHOLDS.includes(input.threshold))){
   next[id]={enabled:old.enabled,...settingsFor(id,input)};
  }else throw Error('Invalid plugin configuration');
 }else throw Error('Invalid extension action');
 // Only one map appearance may be active. Keep other installed packs and
 // their saved icon choices, but disable them atomically on activation.
 if(pack&&next[id]?.enabled)for(const other of ICON_PACKS)if(other.id!==id&&next[other.id]?.enabled)next[other.id]={...next[other.id],enabled:false};
 return next;
}
export function activeAddon(value,id){return lookup(id)&&Object.hasOwn(value||{},id)&&value[id]?.enabled===true;}
// Compatibility for older helpers; map renderers use full SVG geometries.
export function iconPackPath(value,branch){
 return iconPackGlyph(value,branch)?.elements.filter(([tag])=>tag==='path').map(([,attrs])=>attrs.d).join(' ')||null;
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
