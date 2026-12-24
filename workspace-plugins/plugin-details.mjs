import {mountIdentityProviders} from '../identity-providers/panel.mjs';
import {mountNotificationPanel} from '../notification-plugins/panel.mjs';
import {mountMaintenancePanel} from './maintenance-panel.mjs';
import {DIAGNOSTIC_IDS,FLAP_THRESHOLDS,SLA_DAYS,SLA_TARGETS,downloadAddonReport} from './catalog.mjs';
import {ICON_KINDS,iconPackNames,packGlyph,createPackSvg} from './icon-packs.mjs';

export function node(tag,text='',className=''){
 const e=document.createElement(tag);if(text)e.textContent=text;if(className)e.className=className;return e;
}
export function button(text,run,style=''){
 const e=node('button',text,'store-button '+style);e.type='button';e.onclick=run;return e;
}
function link(text,url){
 try{
  const target=new URL(url);if(target.protocol!=='https:')return null;
  const e=node('a',text);e.href=target.href;e.rel='noopener noreferrer';e.target='_blank';return e;
 }catch{return null;}
}
function selectField(grid,label,value,options,change){
 const outer=node('label',label,'store-field'),select=node('select');
 select.setAttribute('aria-label',label);
 for(const [key,name] of options)select.append(new Option(name,key));
 select.value=value;select.onchange=()=>change(select.value);
 outer.append(select);grid.append(outer);return select;
}
export function packPreview(pack,icons){
 const preview=node('div','','addon-icon-preview');
 preview.setAttribute('role','group');preview.setAttribute('aria-label',pack.name+' preview');
 ICON_KINDS.forEach(([kind,label],i)=>{
  const svg=createPackSvg(packGlyph(pack.id,icons?.[kind]||pack.defaults[kind]),{size:24,label});
  svg.style.color=['#168661','#c78520','#d44955','#7d919e','#3478d5','#507a92'][i];
  preview.append(svg);
 });
 return preview;
}
function packMeta(pack){
 const meta=node('div','','pack-meta'),source=link('Source',pack.source);
 meta.append(node('span',pack.iconCount+' location icons · '+pack.license));if(source)meta.append(source);
 if(pack.credit)meta.append(node('small',pack.credit));
 const license=pack.licenseUrl&&link(pack.license,pack.licenseUrl);
 if(license)meta.append(license);
 return meta;
}
function packGallery(parent,pack){
 const icons=node('ul','','store-icon-gallery');
 icons.setAttribute('aria-label',pack.name+' icons');
 for(const name of iconPackNames(pack.id)){
  const entry=node('li');
  entry.dataset.iconName=name;entry.title=name;
  entry.append(createPackSvg(packGlyph(pack.id,name),{size:28}),node('span',name.replace(/[-_]/g,' ')));
  icons.append(entry);
 }
 parent.append(packMeta(pack),icons);
}
function packEditor(parent,item,save){
 const {data:pack,record}=item;
 parent.append(packPreview(pack,record.icons),packMeta(pack));
 const grid=node('div','','store-fields');
 const options=iconPackNames(pack.id).map(name=>[name,name.replace(/[-_]/g,' ')]);
 for(const [kind,name] of ICON_KINDS){
  selectField(grid,name+' icon',record.icons[kind],options,icon=>save({kind,icon}));
 }
 parent.append(node('h3','Customize location icons'),grid,node('small','Enabling this pack switches both maps and External Displays. Other installed packs keep their icon choices.'));
}
function summary(parent,report){
 const area=node('textarea');area.value=report.text;area.readOnly=true;area.rows=8;area.setAttribute('aria-label','Latest incident summary');
 const actions=node('div','','store-actions');
 actions.append(button('Copy',async event=>{
  const target=event.currentTarget;
  try{await navigator.clipboard.writeText(report.text);target.textContent='Copied';}
  catch{area.select();target.textContent='Select and copy the text';}
 }),button('Download',()=>downloadAddonReport(report)));
 parent.replaceChildren(area,actions);
}
function diagnosticPreview(parent,report){
 const {columns,rows,total,observed,truncated,asOf}=report.preview;
 const title=total>10?'Top 10 of '+total+' matching locations':total===1?'1 matching location':total?total+' matching locations':'No matching locations in the recorded history.';
 const caption=node('p',title);caption.setAttribute('role','status');
 const info=node('small',observed+(observed===1?' location':' locations')+' observed · Last sample '+asOf.slice(0,19).replace('T',' ')+' UTC');
 parent.replaceChildren(caption,info);
 if(truncated)parent.append(node('p','The recorder reached its capacity. Earlier observations may be missing.','store-warning'));
 const list=node('ol','','diagnostic-results');
 for(const [name,...values] of rows){
  const card=node('li'),stats=node('dl');
  card.append(node('strong',name),stats);
  values.forEach((value,i)=>{
   const key=columns[i+1],entry=node('div');
   const duration=key.endsWith(' seconds');
   const label=duration?key.slice(0,-8):key;
   const text=duration?elapsed(value):key.endsWith(' UTC')?value.slice(0,19).replace('T',' '):String(value);
   entry.append(node('dt',label),node('dd',text));
   stats.append(entry);
  });
  list.append(card);
 }
 if(rows.length)parent.append(list);
 parent.append(button('Download CSV',()=>downloadAddonReport(report)));
}
function elapsed(seconds){
 if(seconds<60)return seconds+' s';
 if(seconds<3600)return Math.floor(seconds/60)+' min '+Math.floor(seconds%60)+' s';
 return Math.floor(seconds/3600)+' h '+Math.floor(seconds%3600/60)+' min';
}
function adapterInfo(parent,item){
 const meta=node('div','','store-meta');
 const fields=new Set([item.publisher,item.version&&'v'+item.version,item.status,...(item.metadata||[])]);
 for(const text of fields)if(text)meta.append(node('span',text));
 const docs=link('Documentation',item.website);if(docs)meta.append(docs);
 parent.append(meta);
 if(item.warning)parent.append(node('p',item.warning,'store-warning'));
}
const guidance={
 'diagnostics.flapping':'Count complete incidents that recover within the same rolling hour. Gaps, suppression and unknown status break the sequence.',
 'diagnostics.recovery':'Measure from leaving operational status to the next observed recovery. A degraded site going offline is one incident. Interrupted and ongoing incidents are excluded.',
 'diagnostics.gaps':'Compare time with unknown status against gaps between observations. Recording pauses and restarts can cause gaps. Neither counts as downtime.',
 'reports.location-export':'Enable the plugin, then select Export CSV in Manage to download a current snapshot.',
 'reports.incident-summary':'Use Manage to generate a summary, then copy the text or download it for handover.',
 'reports.incident-history':'Recording starts at installation. Export up to 90 days of observed status intervals.',
 'reports.availability':'Choose a 7, 30 or 90 day reporting period and a target. Unknown, suppressed and unobserved time are reported separately.',
 'reports.location-audit':'Run the audit from Manage to download a list of locations that need attention.',
 'reports.geojson':'Use Manage to download the mapped locations as a GeoJSON file for your GIS application.',
 'operations.audible-alerts':'Select Enable sound separately on each map or display to arm audio for that browser session.',
 'operations.maintenance':'Use Manage to choose locations and set start and end times. You can also cancel scheduled windows.'
};
// Browsing uses only public catalogue data and status summaries. Configuration
// and credential fields are mounted exclusively through the Manage action.
export function showPluginInfo(parent,item){
 const {kind,data}=item;
 parent.append(node('p',item.description,'store-description'));
 let fields=item.requirements;
 if(kind==='adapter')adapterInfo(parent,item);
 if(kind==='addons'){
  if(data.iconCount)packGallery(parent,data);
  else if(guidance[item.id])parent.append(node('p',guidance[item.id]));
 }
 if(kind==='notifications'){
  parent.append(node('p',data.help));
  fields=data.fields.map(field=>field.label);
  const docs=link('Setup documentation',data.docs);if(docs)parent.append(docs);
 }
 if(kind==='identity'){
  parent.append(node('p','Register an OpenID Connect application with the redirect URI shown in Manage. Access is granted separately.'));
  fields=['Client ID','Client secret'];
  if(data.issuerMode==='tenant')fields.unshift('Tenant ID');
  if(data.issuerMode==='configured')fields.unshift('Issuer URL');
  if(data.issuer||data.hint)parent.append(node('small',data.issuer||data.hint));
 }
 if(fields?.length){
  const list=node('div','','store-meta');
  for(const field of fields)list.append(node('span',field));
  parent.append(node('strong','Setup fields'),list);
 }
 if(item.blocked&&!item.installed)parent.append(node('p',item.blocked,'store-warning'));
}

// Provider forms are mounted only for the selected installed plugin. The host
// keeps its original admin API, credential handling, and verification workflow.
export function mountDetails(parent,item,{api,run,mutate,refresh,close,report}){
 const {id,kind,record,data}=item;
 const actions=node('div','','store-actions');
 const action=(label,fn,style)=>actions.append(button(label,()=>run(fn),style));
 if(kind==='adapter'){
  adapterInfo(parent,item);
  for(const a of item.actions)action(a.label,async()=>{if(await a.run()!==false)close();},a.style);
 }
 if(kind==='addons'){
  const configure=values=>run(async()=>{await mutate(item,'configure',values);refresh();},refresh);
  if(data.iconCount)packEditor(parent,item,configure);
  if(DIAGNOSTIC_IDS.includes(id)&&record){
   const grid=node('div','','store-fields');
   selectField(grid,'Analysis period',record.days,SLA_DAYS.map(n=>[n,n+' days']),n=>configure({days:Number(n),threshold:record.threshold}));
   if(id==='diagnostics.flapping'){
    selectField(grid,'Minimum recoveries per hour',record.threshold,FLAP_THRESHOLDS.map(n=>[n,String(n)]),n=>configure({days:record.days,threshold:Number(n)}));
   }
   parent.append(grid,node('small',guidance[id]),node('small','Enabling this plugin records local history and uses any existing observations. Preview the top 10 or download all results as CSV.'));
  }
  if(id==='reports.availability'&&record){
   const grid=node('div','','store-fields');
   selectField(grid,'Reporting period',record.days,SLA_DAYS.map(n=>[n,n+' days']),n=>configure({days:Number(n),target:record.target}));
   selectField(grid,'Availability target',record.target,SLA_TARGETS.map(n=>[n,n+'%']),n=>configure({days:record.days,target:Number(n)}));
   parent.append(grid,node('small','Unknown, suppressed and unobserved time are reported separately. Collection starts when enabled.'));
  }
  if(id==='operations.audible-alerts')parent.append(node('small','Click Enable sound on a map or display to arm audio for that browser session.'));
  if(id==='reports.incident-history')parent.append(node('small','Up to 90 days of observed status intervals. Recording starts at installation.'));
  if(record){
   action(record.enabled?'Disable':'Enable',async()=>{await mutate(item,record.enabled?'disable':'enable');refresh();});
   const output=node('div','','store-report');
   if(record.enabled&&data.report){
    action(data.report,async()=>{
     const result=await api('/plugins/addons/'+id+'/report');
     if(id==='reports.incident-summary'){report.value=result;summary(output,result);}
     else if(DIAGNOSTIC_IDS.includes(id))diagnosticPreview(output,result);
     else downloadAddonReport(result);
    },'primary');
    if(id==='reports.incident-summary'&&report.value)summary(output,report.value);
   }
   action('Uninstall',async()=>{
    if(id==='operations.maintenance'&&!confirm('Uninstall Maintenance Windows and remove all scheduled windows?'))return;
    await mutate(item,'remove');close();
   },'danger');
   parent.append(actions,output);
   if(id==='operations.maintenance'){
    const mount=node('div','','maintenance-panel');parent.append(mount);
    return mountMaintenancePanel(mount,(method,body)=>api('/plugins/addons/'+id+'/windows',{method,body}));
   }
   return;
  }
 }
 if(kind==='identity'||kind==='notifications'){
  const mount=node('div','',kind==='identity'?'identity-panel':'notification-panel');parent.append(mount);
  return (kind==='identity'?mountIdentityProviders:mountNotificationPanel)(mount,api,{providerId:id});
 }
 parent.append(actions);
}
