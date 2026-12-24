import {NOTIFICATION_PLUGINS,DEFAULT_NOTIFICATION_EVENTS} from './catalog.mjs';
const el=(tag,value='',className='')=>{const node=document.createElement(tag);node.textContent=value;if(className)node.className=className;return node;};
const button=(text,action,primary=false)=>{const b=el('button',text,primary?'btn primary':'btn outline');b.type='button';b.onclick=action;return b;};
const label=(text,control)=>{const l=el('label',text,'input-label');l.append(control);return l;};
const date=at=>new Date(at).toLocaleString();
const endpoint='/plugins/notifications';
export function mountNotificationPanel(root,api,{mode:initialMode='installed',onCount=()=>{},providerId}={}){
 let mode=initialMode;
 let disposed=false,loaded=false;
 const entries=new Map();
 const toolbar=el('div','','notification-toolbar'),search=el('input'),status=el('p','','notification-message'),list=el('div','','notification-list');
 search.type='search';search.placeholder='Find a notification service…';search.setAttribute('aria-label','Find a notification service');search.autocomplete='off';
 const refresh=button('Refresh delivery status',()=>void load());if(!providerId)toolbar.append(search);toolbar.append(refresh);status.setAttribute('role','status');
 root.replaceChildren(toolbar,status,list);
 function filter(){
  root.dataset.pluginMode=mode;
  const q=search.value.toLowerCase().trim();let count=0;
  for(const entry of entries.values()){
   const matches=mode==='installed'?entry.record.installed:!entry.record.installed;
   entry.card.hidden=!matches||!!q&&!entry.search.includes(q);
   if(matches)count++;
  }
  if(loaded)onCount(count);
  list.dataset.pluginCount=String(count);
 }
 search.oninput=filter;
 function diagnostics(entry,record){
  const summary=record.installed?record.enabled?'Enabled':record.configured?'Configured · Disabled':'Installed · Setup required':'Not installed';
  entry.summaryState.textContent=summary;
  if(!entry.stats)return;
  entry.stats.textContent='Pending: '+(record.pending||0)+' · Accepted: '+(record.accepted||0)+' · Failed: '+(record.failed||0)+' · Dropped: '+(record.dropped||0);
  entry.log.replaceChildren();
  if(!record.recent?.length){entry.log.append(el('small','No delivery attempts yet.'));return;}
  for(const item of record.recent.slice(0,10)){
   const row=el('div','','notification-delivery');
   row.append(el('strong',item.name||'Notification'),el('small',item.type+' · '+date(item.at)),el('small',item.result));entry.log.append(row);
  }
 }
 function paint(entry,record){
  entry.record=record;entry.card.dataset.installed=String(!!record.installed);entry.body.replaceChildren();entry.stats=entry.log=null;entry.dirty=false;entry.controls=[];
  const {provider,body}=entry;
  if(!providerId)body.append(el('p',provider.description));
  if(!record.installed){entry.card.open=true;body.append(button('Install',()=>void act(entry,{action:'install'}),true));diagnostics(entry,record);return;}
  const help=el('p',provider.help,'notification-help');body.append(help);
  if(provider.docs){const link=el('a','Provider setup documentation');link.href=provider.docs;link.target='_blank';link.rel='noopener noreferrer';help.append(' ',link);}
  const form=el('form','','notification-form'),fields=new Map(),clears=new Map(),eventFields=new Map(),dirtyHint=el('small','','notification-message');
  const fieldset=el('fieldset');fieldset.append(el('legend','Provider settings'));
  for(const field of provider.fields){
   const input=el(field.options?'select':'input');
   if(field.options){for(const [value,name] of field.options)input.append(new Option(name,value));input.value=record.fields?.[field.key]??field.default??'';}
   else{
    input.type=field.secret?'password':field.type||'text';input.autocomplete=field.secret?'new-password':'off';input.spellcheck=false;input.maxLength=4096;
    if(field.secret){input.placeholder=record.present?.[field.key]?'Saved — leave blank to keep':'Enter '+field.label.toLowerCase();input.required=!!field.required&&!record.present?.[field.key];}
    else{input.value=record.fields?.[field.key]??field.default??'';input.required=!!field.required;}
   }
   fields.set(field.key,input);fieldset.append(label(field.label,input));
   if(field.secret&&!field.required&&record.present?.[field.key]){
    const checkbox=el('input');checkbox.type='checkbox';checkbox.onchange=()=>{input.disabled=checkbox.checked;markDirty();};clears.set(field.key,checkbox);
    const clearLabel=el('label','','notification-check');clearLabel.append(checkbox,document.createTextNode('Clear saved '+field.label.replace(/ \(.*\)$/,'')));fieldset.append(clearLabel);
   }
  }
  const events=el('fieldset');events.append(el('legend','Send notifications for'));
  for(const [key,name] of [['critical','Critical incidents'],['degraded','Degraded locations'],['recovery','Recovery after an announced incident']]){
   const input=el('input');input.type='checkbox';input.checked=(record.events||DEFAULT_NOTIFICATION_EVENTS)[key];eventFields.set(key,input);
   const item=el('label','','notification-check');item.append(input,document.createTextNode(name));events.append(item);
  }
  const hint=el('small','Saving settings disables delivery until you enable it again. Existing incidents are not replayed on activation.');
  const buttons=el('div','','notification-actions');
  const save=el('button','Save settings','btn primary');save.type='submit';buttons.append(save);
  const test=button('Send test notification',()=>void act(entry,{action:'test'}));
  const enable=button(record.enabled?'Disable':'Enable',()=>void act(entry,{action:record.enabled?'disable':'enable'}));
  const remove=button('Uninstall',()=>{if(confirm('Uninstall '+provider.name+'? Saved credentials and unsent notifications will be removed.'))void act(entry,{action:'remove'});});
  buttons.append(test,enable,remove);
  test.disabled=!record.configured;enable.disabled=!record.configured;
  function markDirty(){entry.dirty=true;dirtyHint.textContent='Save changed settings before testing or enabling.';test.disabled=true;if(!record.enabled)enable.disabled=true;}
  form.oninput=markDirty;form.onchange=markDirty;
  form.onsubmit=event=>{
   event.preventDefault();if(!form.reportValidity())return;
   const values=Object.fromEntries([...fields].map(([key,input])=>[key,input.value]));
   const clearFields=[...clears].filter(([,input])=>input.checked).map(([key])=>key);
   const selected=Object.fromEntries([...eventFields].map(([key,input])=>[key,input.checked]));
   if(!selected.critical&&!selected.degraded){dirtyHint.textContent='Choose Critical incidents or Degraded locations.';return;}
   void act(entry,{action:'configure',fields:values,events:selected,clearFields});
  };
  form.append(fieldset,events,hint,dirtyHint,buttons);body.append(form);
  const deliveries=el('details','','notification-history'),summary=el('summary','Delivery status'),stats=el('p','','notification-stats'),log=el('div','','notification-log');
  deliveries.append(summary,stats,log);body.append(deliveries);entry.stats=stats;entry.log=log;
  diagnostics(entry,record);
 }
 function create(provider,record){
  const card=el('details','','notification-provider-card'),summary=el('summary'),header=el('span','','notification-provider-title'),title=el('strong',provider.name),summaryState=el('small'),chevron=el('span','','settings-chevron'),body=el('div','','notification-provider-body');
  header.append(title,summaryState);summary.append(header,chevron);card.append(summary,body);list.append(card);
  card.open=!!providerId;card.dataset.pluginId=provider.id;card.dataset.configSection=provider.name;card.dataset.configKeywords="Notifications "+provider.description;const entry={provider,card,body,summaryState,search:(provider.name+' '+provider.description+' '+provider.help+' '+provider.fields.map(f=>f.label).join(' ')).toLowerCase(),busy:false};entries.set(provider.id,entry);paint(entry,record);
 }
 async function act(entry,input){
  if(disposed||entry.busy)return;entry.busy=true;
  const controls=[...entry.body.querySelectorAll('button,input,select')],disabled=controls.map(c=>c.disabled);
  for(const c of controls)c.disabled=true;status.textContent=input.action==='test'?'Sending test notification…':'Saving notification settings…';
  let painted=false;
  try{
   const response=await api(endpoint+'/'+entry.provider.id,{method:'PUT',body:input});
   if(disposed)return;
   paint(entry,response.plugins[entry.provider.id]);painted=true;filter();
   status.textContent=response.error|| (input.action==='test'?(response.test?.ok?'Test notification accepted by '+entry.provider.name+'.':response.test?.message||'Test notification failed.'):input.action==='configure'?'Settings saved. Test the notification and enable delivery.':input.action==='enable'?'Notification delivery enabled.':input.action==='disable'?'Notification delivery disabled.':input.action==='install'?'Plugin installed. Configure it under Installed plugins.':'Plugin uninstalled.');
  }catch(error){if(!disposed)status.textContent=error.message||'Notification settings could not be saved.';}
  finally{entry.busy=false;if(!disposed&&!painted)controls.forEach((c,i)=>c.disabled=disabled[i]);}
 }
 async function load(){
  if(disposed||[...entries.values()].some(e=>e.busy))return;refresh.disabled=true;
  try{
   const data=await api(endpoint);if(disposed)return;
   if(!loaded){for(const provider of NOTIFICATION_PLUGINS)if(!providerId||providerId===provider.id)create(provider,data.plugins[provider.id]);loaded=true;}
   else for(const [id,entry] of entries){
    const value=data.plugins[id];
    if(entry.dirty){diagnostics(entry,value);continue;}
    const open=entry.card.open,logOpen=entry.body.querySelector('.notification-history')?.open;
    paint(entry,value);entry.card.open=open;if(logOpen&&entry.body.querySelector('.notification-history'))entry.body.querySelector('.notification-history').open=true;
   }
   filter();status.textContent=data.error||'';
  }catch(error){if(!disposed)status.textContent=error.message||'Unable to load notification plugins.';}
  finally{if(!disposed)refresh.disabled=false;}
 }
 void load();
 const cleanup=()=>{disposed=true;root.replaceChildren();entries.clear();};
 cleanup.setMode=next=>{mode=next;filter();};return cleanup;
}
