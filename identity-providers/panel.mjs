import {IDENTITY_PLUGINS} from './catalog.mjs';
/** Shared browser panel, embedded by either host. Credentials never leave the
 * form except on explicit save through the host's authenticated admin API. */
const node=(tag,text,klass)=>{const el=document.createElement(tag);if(text)el.textContent=text;if(klass)el.className=klass;return el;};
const button=(text,handler,primary=false)=>{const b=node('button',text,primary?'identity-primary':'identity-secondary');b.type='button';b.onclick=handler;return b;};
function field(label,tag,value,config={}){
 const outer=node('label',label,'identity-field');const input=node(tag);Object.assign(input,config);input.value=value??'';outer.append(input);return {outer,input};
}
const lines=value=>value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
export function mountIdentityProviders(container,request,{mode:initialMode='installed',onCount=()=>{},providerId}={}){
 let mode=initialMode;
 let model=null,disposed=false,busy=false,opened=null,feedback='';
 const body=node('div','','identity-provider-list'),message=node('p','','identity-feedback');
 container.replaceChildren(message,body);
 function filter(){
  container.dataset.pluginMode=mode;
  let count=0;for(const card of body.querySelectorAll('[data-plugin-id]')){const show=(card.dataset.installed==='true')===(mode==='installed');card.hidden=!show;if(show)count++;}
  for(const el of body.querySelectorAll('[data-installed-only]'))el.hidden=mode!=='installed';
  body.dataset.pluginCount=String(count);if(model)onCount(count);
 }
 const setMessage=text=>{feedback=text;message.textContent=text;message.hidden=!text;};
 async function reload(){
  try{const response=await request('/plugins/identity');if(!disposed){model=response;render();}}
  catch(e){if(!disposed){setMessage(e.message);body.replaceChildren(button('Retry',reload));}}
 }
 async function mutate(id,input){
  if(busy||disposed)return;busy=true;setMessage('');const controls=[...body.querySelectorAll('button,input,textarea,select')].map(el=>[el,el.disabled]);
  controls.forEach(([el])=>{el.disabled=true;});
  try{const response=await request('/plugins/identity/'+id,{method:'PUT',body:input});if(disposed)return;model=response;opened=id;setMessage(input.action==='test'?'Provider metadata and supported sign-in flow verified. Complete a real sign-in before relying on it.':input.action==='configure'?'Saved. Enable the provider when ready.':input.action==='install'?'Plugin installed. Configure it under Installed plugins.':'Identity plugin updated.');render();}
  catch(e){if(!disposed){setMessage(e.message);controls.forEach(([el,disabled])=>{el.disabled=disabled;});}}
  finally{busy=false;}
 }
 function render(){
  message.textContent=feedback;message.hidden=!feedback;
  body.replaceChildren();
  if(!model){body.append(node('p','Loading identity plugins…'));return;}
  if(!model.canConfigure)body.append(node('p','Configure persistent storage and DATA_ENCRYPTION_KEY to manage identity plugins.','identity-notice'));
  if(!model.active)body.append(node('p','Plugin sign-in is not active on this deployment. Configure the HTTPS public origin and the host’s plugin authentication mode before enabling a provider. The existing sign-in method remains unchanged.','identity-notice'));
  const refresh=button('Refresh identity requests',reload);refresh.dataset.installedOnly='';body.append(refresh);
  if(model.callback){const callback=field('Redirect URI to register','input',model.callback,{readOnly:true});callback.outer.dataset.installedOnly='';body.append(callback.outer);}
  for(const provider of IDENTITY_PLUGINS){
   if(providerId&&provider.id!==providerId)continue;
   const record=model.plugins?.[provider.id];
   const card=node('details','','identity-provider-card');card.open=!!providerId||!record||opened===provider.id;card.dataset.pluginId=provider.id;card.dataset.configSection=provider.name;card.dataset.configKeywords="Authentication SSO "+(provider.hint||"");card.dataset.installed=String(!!record);
   const summary=node('summary');const title=node('span');title.append(node('strong',provider.name),node('small',record?(record.enabled?'Enabled':record.configured?'Configured · Disabled':'Installed · Setup required'):'Not installed'));summary.append(title,node('span','⌄','identity-chevron'));card.append(summary);
   card.ontoggle=()=>{if(card.open)opened=provider.id;};
   const content=node('div','','identity-provider-body');card.append(content);
   if(!record){
    content.append(node('p',provider.hint||'OpenID Connect sign-in provider. Configure after installing.'));const install=button('Install',()=>mutate(provider.id,{action:'install'}),true);install.disabled=!model.canConfigure;content.append(install);body.append(card);continue;
   }
   const form=node('form','','identity-config');
   if(provider.issuerMode==='fixed')form.append(field('Issuer','input',provider.issuer,{readOnly:true}).outer);
   const tenant=provider.issuerMode==='tenant'?field('Tenant ID (GUID)','input',record.tenantId,{required:true,placeholder:'00000000-0000-0000-0000-000000000000'}):null;
   const issuer=provider.issuerMode==='configured'?field('Issuer URL','input',record.issuer,{required:true,type:'url',placeholder:provider.hint}):null;
   if(tenant)form.append(tenant.outer);if(issuer)form.append(issuer.outer);
   const client=field('Client ID','input',record.clientId,{required:true,autocomplete:'off'});
   const secret=field('Client secret','input','',{type:'password',required:!record.hasSecret,autocomplete:'new-password',placeholder:record.hasSecret?'Stored securely — leave blank to keep':'Enter client secret'});
   const method=field('Token endpoint authentication','select','');
   for(const [id,name] of [['client_secret_post','Client secret (POST)'],['client_secret_basic','Client secret (Basic)']])method.input.append(new Option(name,id));
   method.input.value=record.authMethod||'client_secret_post';
   const hosts=field('Additional approved endpoint hostnames (one per line)','textarea',record.extraHosts.join('\n'),{rows:2,placeholder:'Only if the provider uses a separate login or token host'});
   const admins=field('Administrator subject IDs (one per line)','textarea',record.adminSubjects.join('\n'),{rows:2});
   const viewers=field('Viewer subject IDs (one per line)','textarea',record.viewerSubjects.join('\n'),{rows:2});
   form.append(client.outer,secret.outer,method.outer,hosts.outer,admins.outer,viewers.outer,node('small','Use the exact immutable subject (sub) for this application registration. Email addresses and display names do not grant access. Leave these lists empty to collect verified sign-in requests, then explicitly approve users below. Save disables the connection until it is verified and enabled again.'));
   const save=node('button','Save configuration','identity-primary');save.type='submit';form.append(save);
   form.onsubmit=event=>{event.preventDefault();void mutate(provider.id,{action:'configure',clientId:client.input.value,clientSecret:secret.input.value,tenantId:tenant?.input.value,issuer:issuer?.input.value,authMethod:method.input.value,extraHosts:lines(hosts.input.value),adminSubjects:lines(admins.input.value),viewerSubjects:lines(viewers.input.value)});};
   content.append(form);
   const actions=node('div','','identity-actions');
   const verify=button('Check provider',()=>mutate(provider.id,{action:'test'}));verify.disabled=!record.configured||!model.active;
   const enable=button(record.enabled?'Disable':'Enable sign-in',()=>mutate(provider.id,{action:record.enabled?'disable':'enable'}),true);enable.disabled=!record.enabled&&(!record.configured||!model.active);
   const remove=button('Uninstall',()=>{if(window.confirm('Remove '+provider.name+' and revoke its application sessions?'))void mutate(provider.id,{action:'remove'});});
   actions.append(verify,enable,remove);content.append(actions);
   if(record.pending?.length){
    const pending=node('div','','identity-pending');pending.append(node('h4','Pending sign-in requests'),node('small','Confirm the identity independently before granting access. No request has access yet.'));
    for(const entry of record.pending){
     const item=node('div','','identity-request'),label=node('div');label.append(node('strong',entry.name),node('small',entry.subject));item.append(label);
     const grants=node('div','','identity-actions');
     for(const role of ['viewer','admin'])grants.append(button(role==='admin'?'Grant administrator':'Grant viewer',()=>{if(window.confirm('Grant '+role+' access to subject '+entry.subject+'?'))void mutate(provider.id,{action:'approve',subject:entry.subject,role});}));
     grants.append(button('Reject',()=>mutate(provider.id,{action:'deny',subject:entry.subject})));item.append(grants);pending.append(item);
    }
    content.append(pending);
   }
   body.append(card);
  }
  filter();
 }
 render();void reload();
 const cleanup=()=>{disposed=true;container.replaceChildren();};
 cleanup.setMode=next=>{mode=next;filter();};return cleanup;
}
