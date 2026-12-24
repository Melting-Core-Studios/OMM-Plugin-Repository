import {ADDONS,normalizeAddons} from './catalog.mjs';
import {NOTIFICATION_PLUGINS} from '../notification-plugins/catalog.mjs';
import {IDENTITY_PLUGINS} from '../identity-providers/catalog.mjs';
import {node,button,mountDetails,packPreview} from './plugin-details.mjs';

const sections=['Network','Monitoring','Devices','Notifications','Authentication','Icon packs','Reporting','Operations','Utilities','Other'];
const labels={addons:'Workspace',notifications:'Notifications',identity:'Authentication'};
const identities={
 'auth.microsoft-entra':'Sign in with a Microsoft Entra tenant and approve users by subject ID.',
 'auth.google':'Use Google or Google Workspace accounts for sign-in.',
 'auth.oidc':'Connect another OpenID Connect provider using its issuer URL.',
 'auth.cognito':'Use an Amazon Cognito user pool for sign-in.',
 'auth.gitlab':'Use GitLab.com or a self-managed GitLab instance for sign-in.'
};
const collections={addons:ADDONS,notifications:NOTIFICATION_PLUGINS,identity:IDENTITY_PLUGINS};
const normalize=value=>String(value||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const nameOrder=(a,b)=>a.name.localeCompare(b.name);
const categoryOrder=(a,b)=>sections.indexOf(a.category)-sections.indexOf(b.category)||nameOrder(a,b);
export function storeItems(models,adapters=[]){
 const result=[...adapters];
 for(const [kind,catalog] of Object.entries(collections)){
  if(!models[kind])continue;
  const records=kind==='addons'?normalizeAddons(models.addons.addons):models[kind].plugins;
  for(const data of catalog){
   const {id,name}=data;
   const record=kind==='notifications'&&!records[id]?.installed?null:records[id];
   if(data.legacy&&!record)continue;
   const category=data.category||labels[kind];
   const status=record?.enabled?'Enabled':kind!=='addons'&&!record?.configured?'Setup required':'Disabled';
   const description=data.description||identities[id]||'Sign in with '+name+' through OpenID Connect.';
   const keywords=kind==='identity'?'SSO authentication login sign in OIDC identity provider '+(data.hint||''):kind==='notifications'?'push alerts notification '+data.fields.map(f=>f.label).join(' '):'';
   result.push({kind,id,name,category,description,keywords,installed:!!record,record,data,status,
    meta:data.iconCount?data.iconCount+' icons':kind==='identity'?'Single sign-on':kind==='notifications'?'Alert delivery':data.report||'Map tools',
    blocked:kind==='identity'&&!models.identity.canConfigure?'Configure persistent storage and DATA_ENCRYPTION_KEY before installing sign-in providers.':''});
  }
 }
 return result;
}
export function filterStore(items,{mode='available',query='',category='',sort='category'}={}){
 const words=normalize(query).split(' ').filter(word=>word&&word!=='plugin'&&word!=='plugins');
 return items.filter(item=>{
  if((mode==='installed')!==item.installed||category&&category!==item.category)return false;
  const haystack=normalize([item.name,item.category,item.id,item.description,item.keywords,item.publisher,item.data?.publisher,item.custom?'custom repository':''].join(' '));
  return words.every(word=>haystack.includes(word));
 }).sort(sort==='name'?nameOrder:categoryOrder);
}
export function pluginSearchGroups(){
 return Object.values(collections).flat().filter(item=>!item.legacy).map(item=>({
  title:item.name,keywords:[item.category,item.description,item.id,item.id.startsWith('auth.')?'authentication SSO login OIDC identity provider':'',item.id.startsWith('notifications.')?'notification alerts push':''].join(' ')
 }));
}

function mark(item,artwork){
 const box=node('span','','store-mark');
 box.setAttribute('aria-hidden','true');
 const initials=item.name.split(/[\s/]+/).filter(Boolean).map(w=>w[0]).slice(0,2).join('').toUpperCase();
 box.textContent=initials||'+';
 // Only local, reviewed images. Custom packages cannot provide URLs or
 // inherit the artwork of an unrelated integration by copying its ID.
 const src=!item.custom&&artwork?.(item.id);
 if(src){
  const image=node('img');image.alt='';image.decoding='async';
  image.onerror=()=>{box.classList.remove('has-image');box.textContent=initials||'+';};
  box.classList.add('has-image');box.replaceChildren(image);image.src=src;
 }
 return box;
}

export function mountPluginStore(root,{api,notify=()=>{},mode='available',canManageIdentity=true,onAddonChange=()=>{},onMode}){
 let disposed=false,artwork=null,adapters=[],catalogue=[],category='',active=null,cleanup=null,locked=false,generation=0;
 let adapterLoading=false;
 const revisions={addons:0,notifications:0,identity:0};
 const models={},errors={},report={value:null},cache=new Map();
 const toolbar=node('div','','store-toolbar'),searchBox=node('label','','store-search'),search=node('input'),sort=node('select');
 search.type='search';search.placeholder='Search plugins';search.autocomplete='off';search.setAttribute('aria-label','Search plugins');
 sort.setAttribute('aria-label','Sort plugins');sort.append(new Option('By category','category'),new Option('Name A–Z','name'));
 const glass=node('span','','store-glass');glass.setAttribute('aria-hidden','true');searchBox.append(glass,search);
 toolbar.append(searchBox,sort);
 const filters=node('div','','store-filters'),grid=node('div','','store-grid'),issues=node('div','','store-issues');
 filters.setAttribute('role','group');filters.setAttribute('aria-label','Plugin categories');
 const message=node('div','','store-empty'),count=node('span','','store-count');
 count.setAttribute('role','status');issues.setAttribute('role','alert');
 const modal=node('dialog','','store-dialog'),head=node('div','','store-head'),body=node('div','','store-body'),alert=node('p','','store-error');
 alert.setAttribute('role','alert');modal.append(head,alert,body);
 root.classList.add('plugin-store');root.replaceChildren(toolbar,filters,issues,count,message,grid,modal);
 const loading=new Set();
 function find(item){return catalogue.find(x=>x.kind===item.kind&&x.id===item.id&&x.installed===item.installed);}
 function close(){
  cleanup?.();cleanup=null;active=null;
  if(modal.open)modal.close();
  body.replaceChildren();head.replaceChildren();alert.textContent='';
 }
 modal.oncancel=e=>{e.preventDefault();if(!locked)close();};
 modal.onclick=e=>{if(!locked&&e.target===modal){
  const r=modal.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();
 }};
 async function run(fn,recover){
  if(locked||disposed)return;
  locked=true;alert.textContent='';grid.inert=modal.inert=true;
  try{await fn();}
  catch(e){
   if(disposed)return;
   recover?.();
   if(modal.open)alert.textContent=e.message;
   else{issues.textContent=e.message;notify(e.message,true);}
  }finally{locked=false;grid.inert=modal.inert=false;}
 }
 function accept(kind,data){
  if(disposed)return;
  models[kind]=data;
  revisions[kind]++;
  if(data.error)errors[kind]=data.error;
  else delete errors[kind];
  paint();
 }
 async function mutate(item,action,config={}){
  const {kind,id}=item;
  const response=await api('/plugins/'+kind+'/'+id,{method:'PUT',body:{action,...config}});
  if(disposed)return;
  if(id==='reports.incident-summary'&&['remove','disable'].includes(action))report.value=null;
  accept(kind,response);
  if(kind==='addons')onAddonChange(response.addons);
  if(action==='install')notify(item.name+' installed. Manage it under Installed plugins.');
  if(action==='remove')notify(item.name+' uninstalled.');
 }
 async function install(item){
  if(item.blocked)return false;
  if(item.kind==='adapter')return item.install();
  await mutate(item,'install');
 }
 function details(item){
  cleanup?.();cleanup=null;active=item;
  const heading=node('div','','store-title');
  heading.append(node('h2',item.name),node('small',[item.category,item.installed?item.status:item.publisher,item.version&&'v'+item.version].filter(Boolean).join(' · ')));
  const dismiss=button('×',close,'store-close');dismiss.setAttribute('aria-label','Close plugin details');
  head.replaceChildren(mark(item,artwork),heading,dismiss);modal.setAttribute('aria-label',item.name);
  body.replaceChildren(node('p',item.description,'store-description'));
  // Keep the catalogue in sync after saves and removals from the provider forms.
  const providerApi=async(path,options={})=>{
   const revision=revisions[item.kind];
   const data=await api(path,options);
   const reading=!options.method||options.method==='GET';
   if(!disposed&&data?.plugins&&(!reading||active===item&&revision===revisions[item.kind])){
    accept(item.kind,data);
    if(active===item){
     const latest=find(item);
     if(!latest)close();
     else heading.querySelector('small').textContent=latest.category+' · '+latest.status;
    }
   }
   return data;
  };
  const refresh=()=>{if(active===item){const latest=find(item);if(latest)details(latest);else close();}};
  cleanup=mountDetails(body,item,{api:item.kind==='identity'||item.kind==='notifications'?providerApi:api,run,mutate,refresh,close,install,report});
  if(!modal.open){alert.textContent='';modal.showModal();}
 }
 function card(item){
  const tile=node('article','','store-card'),main=button('',()=>details(item),'store-product');
  tile.dataset.pluginId=item.id;tile.dataset.installed=String(item.installed);tile.dataset.category=item.category;
  main.setAttribute('aria-label','Details for '+item.name);
  if(item.custom&&item.repositoryUrl)main.title=item.repositoryUrl;
  const title=node('span','','store-title');
  title.append(node('strong',item.name),node('small',item.category+(item.custom?' · Custom repository':'')));
  main.append(mark(item,artwork),title);
  const description=node('p',item.description,'store-description');description.title=item.description;
  const foot=node('div','','store-foot');
  const label=item.installed?'Manage':item.action||'Install';
  const action=button(label,()=>item.installed?details(item):run(()=>install(item)),'store-cta'+(item.installed?'':' primary'));
  if(!item.installed&&item.blocked){action.disabled=true;action.title=item.blocked;}
  const extra=item.installed?item.status:item.blocked?'Setup required':item.version?'v'+item.version:item.meta;
  const info=node('span',extra,'store-info');info.dataset.enabled=String(item.installed&&item.status==='Enabled');
  foot.append(info,action);
  tile.append(main);
  if(item.data?.iconCount){
   const preview=packPreview(item.data,item.record?.icons);
   preview.title=item.description;
   tile.append(preview);
  }else tile.append(description);
  tile.append(foot);
  return tile;
 }
 function paint(){
  if(disposed)return;
  catalogue=storeItems(models,adapters);
  const inMode=catalogue.filter(x=>x.installed===(mode==='installed'));
  const categories=sections.filter(c=>inMode.some(x=>x.category===c));
  if(!categories.includes(category))category='';
  const filterKey=categories.join('|');
  if(filters.dataset.key!==filterKey){
   filters.dataset.key=filterKey;
   filters.replaceChildren(...['',...categories].map(c=>{
    const b=button(c||'All',()=>{category=c;paint();},'store-filter');b.dataset.category=c;return b;
   }));
  }
  for(const btn of filters.children)btn.setAttribute('aria-pressed',String(btn.dataset.category===category));
  const visible=filterStore(catalogue,{mode,category,query:search.value,sort:sort.value});
  const pending=loading.size>0||adapterLoading;
  count.textContent=visible.length+' '+(visible.length===1?'plugin':'plugins')+(pending?' · Loading…':'');
  message.replaceChildren();message.hidden=!!visible.length||pending;
  if(!message.hidden){
   if(category||search.value){
    message.append(node('strong','No matching plugins'));
    const other=mode==='installed'?'available':'installed';
    if(search.value&&filterStore(catalogue,{mode:other,query:search.value}).length){
     message.append(button(other==='installed'?'View matching installed plugins':'View matching available plugins',()=>onMode(other),'primary'));
    }
    message.append(button('Clear filters',()=>{search.value='';category='';paint();search.focus();}));
   }
   else if(Object.keys(errors).length)message.append(node('strong','Some plugins could not be loaded.'));
   else if(mode==='installed')message.append(node('strong','No plugins installed'),button('Browse available plugins',()=>onMode('available'),'primary'));
   else message.append(node('strong','All available plugins are installed.'));
  }
  issues.replaceChildren();
  for(const [kind,error] of Object.entries(errors)){
   const row=node('div','','store-warning');
   row.append(node('span',labels[kind]+' · '+error));
   if(kind!=='identity'||canManageIdentity)row.append(button('Retry',reload));
   issues.append(row);
  }
  // Reuse cards on live dashboard and adapter refreshes. Do not disturb
  // keyboard focus or an open configuration form during background updates.
  const live=new Set();
  const nodes=visible.map(item=>{
   const key=item.kind+':'+item.id+':'+item.installed;
   live.add(key);
   const signature=JSON.stringify([item.name,item.description,item.category,item.status,item.version,item.meta,item.blocked,item.action,item.record?.icons,item.custom,item.repositoryUrl,!!artwork]);
   const old=cache.get(key);
   if(old?.signature===signature){Object.assign(old.item,item);return old.tile;}
   if(old)old.tile.remove();
   const tile=card(item);cache.set(key,{tile,item,signature});return tile;
  });
  for(const [key,entry] of cache)if(!live.has(key)){entry.tile.remove();cache.delete(key);}
  nodes.forEach((element,i)=>{if(grid.children[i]!==element)grid.insertBefore(element,grid.children[i]||null);});
  while(grid.children.length>nodes.length)grid.lastElementChild.remove();
 }
 function reload(){
  if(disposed||locked)return;
  const epoch=++generation;
  for(const kind of Object.keys(collections)){
   if(kind==='identity'&&!canManageIdentity){errors.identity='Use the administrator access key to manage authentication plugins.';continue;}
   const revision=revisions[kind];
   loading.add(kind);
   api('/plugins/'+kind).then(data=>{
    if(epoch===generation&&!disposed&&revision===revisions[kind])accept(kind,data);
   }).catch(error=>{
    if(epoch===generation&&!disposed&&revision===revisions[kind]){errors[kind]=error.message;delete models[kind];}
   }).finally(()=>{if(epoch===generation){loading.delete(kind);paint();}});
  }
  paint();
 }
 search.oninput=sort.onchange=paint;
 import('./provider-art.mjs').then(module=>{
  if(disposed)return;
  artwork=module.artwork;
  if(active)head.firstElementChild.replaceWith(mark(active,artwork));
  paint();
 }).catch(()=>{/* Initials remain usable offline. */});
 reload();
 return {
  setMode(next){if(mode!==next){mode=next;category='';paint();}},
  setQuery(value){search.value=value;category='';paint();},
  setAdapters(items,pending=false){adapters=items;adapterLoading=pending;paint();if(active?.kind==='adapter'&&!find(active))close();},
  setAddons(addons){if(models.addons&&JSON.stringify(addons)!==JSON.stringify(models.addons.addons))accept('addons',{addons});},
  reload,close,dispose(){disposed=true;generation++;close();root.replaceChildren();cache.clear();}
 };
}
