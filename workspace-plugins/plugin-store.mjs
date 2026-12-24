import {ADDONS,normalizeAddons} from './catalog.mjs';
import {NOTIFICATION_PLUGINS} from '../notification-plugins/catalog.mjs';
import {IDENTITY_PLUGINS} from '../identity-providers/catalog.mjs';
import {node,button,mountDetails,packPreview,showPluginInfo} from './plugin-details.mjs';

const sections=new Map([
 ['Network',['Connect network devices and controllers','M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4']],
 ['Monitoring',['Collect alerts from monitoring services','M2 12h5l3-9 4 18 3-9h5']],
 ['Devices',['Connect devices and endpoints','M3 4h13v6M9 16H3V4M6 20h4M8 16v4M13 10h8v11h-8zM16 18h2']],
 ['Notifications',['Send incident alerts to your apps','M4 17h16l-2-3V9a6 6 0 0 0-12 0v5zM10 20q2 2 4 0M12 2v1']],
 ['Authentication',['Set up single sign-on for your team','M13 10a5.5 5.5 0 1 0-3 3l8 8h3v-4h-3v-3h-2zM7 7h.1']],
 ['Icon packs',['Choose map symbols for your locations','M12 2l5 8H7zM3 14h7v7H3zM21 17.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0']],
 ['Diagnostics',['Find recurring outages and monitoring gaps','M3 12h4l3-7 4 14 3-7h4M3 3v3M21 18v3']],
 ['Reporting',['Export data and review availability','M5 3h10l4 4v14H5zM14 3v5h5M9 17v-3m3 3v-6m3 6v-4']],
 ['Operations',['Schedule maintenance and manage alerts','M3 7h4m4 0h10M3 17h10m4 0h4M7 4h4v6H7zM13 14h4v6h-4z']],
 ['Utilities',['Explore tools and reference adapters','M21 7a6 6 0 0 1-8 6l-7 7a2 2 0 0 1-3-3l7-7a6 6 0 0 1 7-8l-4 4 4 4z']],
 ['Other',['Explore additional integrations','M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 17h6m-3-3v6']]
]);
const sectionOrder=[...sections.keys()];
const pluginKey=item=>item.kind+':'+item.id+':'+item.installed;
const pluginCount=n=>n+(n===1?' plugin':' plugins');
let storeId=0;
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
const categoryOrder=(a,b)=>sectionOrder.indexOf(a.category)-sectionOrder.indexOf(b.category)||a.category.localeCompare(b.category)||nameOrder(a,b);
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
   const keywords=kind==='identity'?'SSO authentication login sign in OIDC identity provider '+(data.hint||''):kind==='notifications'?'push alerts notification '+data.fields.map(f=>f.label).join(' '):data.iconCount?name.replaceAll(' ',''):'';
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
 }).sort(sort==='desc'?(a,b)=>nameOrder(b,a):sort==='name'?nameOrder:categoryOrder);
}
// Search always starts at the category level, even for one exact match.
export function browseStore(items,{mode='available',query='',category='',sort='name'}={}){
 const matches=filterStore(items,{mode,query,sort:category?sort:'category'});
 const counts=new Map();
 for(const item of matches)counts.set(item.category,(counts.get(item.category)||0)+1);
 return {
  categories:Array.from(counts,([name,count])=>({name,count})),
  plugins:category?matches.filter(item=>item.category===category):[]
 };
}
export function pluginSearchGroups(){
 // Keep the search terms per provider, but group result titles by category.
 return Object.entries(collections).flatMap(([kind,items])=>items.filter(item=>!item.legacy).map(item=>({
  title:item.category||labels[kind],keywords:[item.name,item.description,item.id,item.iconCount?item.name.replaceAll(' ',''):'',kind==='identity'?'SSO login OIDC identity provider':'',kind==='notifications'?'notification alerts push':''].join(' ')
 })));
}

function categoryCard({name,count},select){
 const [description,path]=sections.get(name)||sections.get('Other');
 const tile=button('',select,'store-category');
 tile.dataset.category=name;tile.setAttribute('aria-label',name);
 const icon=node('span','','store-category-icon');
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 const shape=document.createElementNS(svg.namespaceURI,'path');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
 shape.setAttribute('d',path);svg.append(shape);icon.append(svg);
 const title=node('span','','store-title');
 title.append(node('strong',name),node('small',description));
 tile.append(icon,title,node('span',pluginCount(count),'store-badge'));
 tile.setAttribute('aria-description',description+' · '+pluginCount(count));
 return tile;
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
 let adapterLoading=false,expandedKey='',infoSignature='';
 const panel=node('section','','store-expansion store-body');
 panel.id='store-info-'+(++storeId);panel.setAttribute('role','region');
 const revisions={addons:0,notifications:0,identity:0};
 const models={},errors={},report={value:null},cache=new Map();
 const toolbar=node('div','','store-toolbar'),searchBox=node('label','','store-search'),search=node('input'),sort=node('select');
 search.type='search';search.placeholder='Search plugins';search.autocomplete='off';search.setAttribute('aria-label','Search plugins');
 sort.setAttribute('aria-label','Sort plugins');sort.append(new Option('Name A–Z','name'),new Option('Name Z–A','desc'));
 const glass=node('span','','store-glass');glass.setAttribute('aria-hidden','true');searchBox.append(glass,search);
 toolbar.append(searchBox,sort);
 const categories=node('div','','store-categories'),grid=node('div','','store-grid'),issues=node('div','','store-issues');
 categories.setAttribute('role','group');categories.setAttribute('aria-label','Plugin categories');
 const message=node('div','','store-empty'),count=node('span','','store-count');
 const nav=node('div','','store-navigation'),title=node('h2'),back=button('Back to categories',()=>{
  const previous=category;
  category='';paint();
  const target=[...categories.children].find(btn=>btn.dataset.category===previous);
  (target||search).focus();
 },'store-back');
 nav.append(back,title,count);
 count.setAttribute('role','status');issues.setAttribute('role','alert');
 const modal=node('dialog','','store-dialog'),head=node('div','','store-head'),body=node('div','','store-body'),alert=node('p','','store-error');
 alert.setAttribute('role','alert');modal.append(head,alert,body);
 root.classList.add('plugin-store');root.replaceChildren(toolbar,issues,nav,message,categories,grid,modal);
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
  cleanup=mountDetails(body,item,{api:item.kind==='identity'||item.kind==='notifications'?providerApi:api,run,mutate,refresh,close,report});
  if(!modal.open){alert.textContent='';modal.showModal();}
 }
 function collapse(){
  const target=cache.get(expandedKey)?.tile.querySelector('.store-product');
  expandedKey='';paint();target?.focus();
 }
 function toggle(item){
  if(locked)return;
  if(expandedKey===pluginKey(item)){collapse();return;}
  expandedKey=pluginKey(item);paint();
  panel.firstElementChild.scrollIntoView({block:'nearest'});
 }
 function onKey(event){
  if(event.key==='Escape'&&expandedKey&&!modal.open&&event.target!==search){
   event.preventDefault();event.stopPropagation();collapse();
  }
 }
 root.addEventListener('keydown',onKey);
 function card(item){
  const tile=node('article','','store-card'),main=button('',()=>toggle(item),'store-product');
  tile.onclick=event=>{
   if(!event.target.closest('button,a')){
    main.focus({preventScroll:true});toggle(item);
   }
  };
  tile.dataset.pluginId=item.id;tile.dataset.installed=String(item.installed);tile.dataset.category=item.category;
  main.setAttribute('aria-label','Details for '+item.name);
  if(item.custom&&item.repositoryUrl)main.title=item.repositoryUrl;
  const title=node('span','','store-title');
  title.append(node('strong',item.name),node('small',item.category+(item.custom?' · Custom repository':'')));
  main.append(mark(item,artwork),title,node('span','','store-chevron'));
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
  const pending=loading.size>0||adapterLoading;
  if(category&&!pending&&!catalogue.some(item=>item.installed===(mode==='installed')&&item.category===category))category='';
  const {categories:groups,plugins:visible}=browseStore(catalogue,{mode,category,query:search.value,sort:sort.value});
  const filterKey=JSON.stringify(groups);
  if(categories.dataset.key!==filterKey){
   categories.dataset.key=filterKey;
   categories.replaceChildren(...groups.map(group=>categoryCard(group,()=>{
    category=group.name;paint();back.focus();
   })));
  }
  categories.hidden=!!category;
  grid.hidden=sort.hidden=back.hidden=!category;
  title.textContent=category||'Categories';
  const total=category?visible.length:groups.length;
  const summary=category?pluginCount(total):total+(total===1?' category':' categories');
  const status=summary+(pending?' · Loading…':'');
  if(count.textContent!==status)count.textContent=status;
  message.replaceChildren();message.hidden=!!total||pending;
  if(!message.hidden){
   if(category||search.value){
    message.append(node('strong',category?'No matching plugins in '+category:'No matching categories'));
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
   const key=pluginKey(item);
   live.add(key);
   const signature=JSON.stringify([item.name,item.description,item.category,item.status,item.version,item.meta,item.blocked,item.action,item.record?.icons,item.custom,item.repositoryUrl,!!artwork]);
   const old=cache.get(key);
   if(old?.signature===signature){Object.assign(old.item,item);return old.tile;}
   if(old)old.tile.remove();
   const tile=card(item);cache.set(key,{tile,item,signature});return tile;
  });
  for(const [key,entry] of cache)if(!live.has(key)){entry.tile.remove();cache.delete(key);}
  const selected=cache.get(expandedKey);
  for(const entry of cache.values()){
   const open=entry===selected;
   const trigger=entry.tile.querySelector('.store-product');
   entry.tile.classList.toggle('is-expanded',open);
   trigger.setAttribute('aria-expanded',String(open));
   if(open)trigger.setAttribute('aria-controls',panel.id);
   else trigger.removeAttribute('aria-controls');
  }
  if(selected){
   const {tile,item,signature}=selected;
   const next=JSON.stringify([expandedKey,signature,item.publisher,item.metadata,item.requirements,item.website,item.warning]);
   if(infoSignature!==next){
    infoSignature=next;panel.setAttribute('aria-label',item.name);
    const heading=node('div','','store-info-heading'),dismiss=button('×',collapse,'store-close');
    dismiss.setAttribute('aria-label','Collapse details');
    heading.append(node('h3',item.name),dismiss);
    panel.replaceChildren(heading);
    showPluginInfo(panel,item);
   }
   nodes.splice(nodes.indexOf(tile)+1,0,panel);
  }else{
   expandedKey=infoSignature='';panel.remove();panel.replaceChildren();
  }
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
  setQuery(value){if(search.value!==value){search.value=value;category='';paint();}},
  setAdapters(items,pending=false){adapters=items;adapterLoading=pending;paint();if(active?.kind==='adapter'&&!find(active))close();},
  setAddons(addons){if(models.addons&&JSON.stringify(addons)!==JSON.stringify(models.addons.addons))accept('addons',{addons});},
  reload,close,dispose(){disposed=true;generation++;root.removeEventListener('keydown',onKey);close();root.replaceChildren();cache.clear();}
 };
}
