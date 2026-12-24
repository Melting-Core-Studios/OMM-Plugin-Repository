import {mountIdentityProviders} from '../identity-providers/panel.mjs';
import {mountNotificationPanel} from '../notification-plugins/panel.mjs';
import {mountMaintenancePanel} from './maintenance-panel.mjs';
import {SLA_DAYS,SLA_TARGETS,downloadAddonReport} from './catalog.mjs';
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
function packEditor(parent,item,save){
 const {data:pack,record}=item;
 const preview=packPreview(pack,record?.icons);
 const meta=node('div','','pack-meta'),source=link('Source',pack.source);
 meta.append(node('span',pack.iconCount+' location icons · '+pack.license));if(source)meta.append(source);
 parent.append(preview,meta);
 if(!record)return;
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
// Provider forms are mounted only for the selected installed plugin. The host
// keeps its original admin API, credential handling, and verification workflow.
export function mountDetails(parent,item,{api,run,install,mutate,refresh,close,report}){
 const {id,kind,record,data}=item;
 const actions=node('div','','store-actions');
 const action=(label,fn,style)=>actions.append(button(label,()=>run(fn),style));
 if(kind==='adapter'){
  const meta=node('div','','store-meta');
  for(const text of item.metadata||[])if(text)meta.append(node('span',text));
  const docs=link('Documentation',item.website);if(docs)meta.append(docs);
  parent.append(meta);
  if(item.warning)parent.append(node('p',item.warning,'store-warning'));
  if(item.installed){
   for(const a of item.actions)action(a.label,async()=>{if(await a.run()!==false)close();},a.style);
  }
 }
 if(kind==='addons'){
  const configure=values=>run(async()=>{await mutate(item,'configure',values);refresh();},refresh);
  if(data.iconCount)packEditor(parent,item,configure);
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
  if(item.installed){
   const mount=node('div','',kind==='identity'?'identity-panel':'notification-panel');parent.append(mount);
   return (kind==='identity'?mountIdentityProviders:mountNotificationPanel)(mount,api,{providerId:id});
  }
  if(kind==='notifications'){
   const docs=link('Setup documentation',data.docs);parent.append(node('p',data.help));if(docs)parent.append(docs);
  }else if(data.hint)parent.append(node('p',data.hint));
 }
 if(!item.installed){
  if(item.blocked)parent.append(node('p',item.blocked,'store-warning'));
  else action(item.action||'Install',async()=>{if(await install(item)!==false)close();},'primary');
 }
 parent.append(actions);
}
