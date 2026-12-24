import {test} from 'node:test';
import assert from 'node:assert/strict';
import {storeItems,filterStore,browseStore,pluginSearchGroups} from '../workspace-plugins/plugin-store.mjs';
import {artwork} from '../workspace-plugins/provider-art.mjs';

const models={
 addons:{addons:{'icons.fluent-system':{enabled:true}}},
 identity:{canConfigure:true,plugins:{'auth.google':{enabled:false,configured:false}}},
 notifications:{plugins:{'notifications.pushover':{installed:false},'notifications.slack':{installed:true,configured:true,enabled:true}}}
};
const adapter={kind:'adapter',name:'Fortinet FortiGate',category:'Network',id:'fortinet.fortigate',installed:false};
const items=storeItems(models,[adapter]);
const ids=items=>items.map(x=>x.id);

test('store uses the provider-specific install flags and separates the installed view',()=>{
 const installed=filterStore(items,{mode:'installed'});
 assert.deepEqual(ids(installed).sort(),['auth.google','icons.fluent-system','notifications.slack']);
 assert.equal(installed.find(x=>x.id==='auth.google').status,'Setup required');
 const available=filterStore(items);
 assert.ok(ids(available).includes('notifications.pushover'));
 assert.ok(available.every(x=>!ids(installed).includes(x.id)));
 assert.equal(new Set(ids(items)).size,items.length);
 assert.ok(!items.some(x=>x.data?.legacy));
 assert.ok(storeItems({identity:{canConfigure:false,plugins:{}}}).every(x=>x.blocked));
 assert.deepEqual(storeItems({},[adapter]),[adapter]);
});

test('filter combines provider, category and capability with accent-insensitive matching',()=>{
 assert.deepEqual(ids(filterStore(items,{query:'FÓRTI-net',category:'Network'})),[adapter.id]);
 assert.deepEqual(ids(filterStore(items,{query:'fórti',category:'Notifications'})),[]);
 assert.deepEqual(ids(filterStore(items,{query:'sso google',mode:'installed'})),['auth.google']);
 assert.deepEqual(ids(filterStore(items,{query:'push Pushover'})),['notifications.pushover']);
 const byName=filterStore(items,{sort:'name'}).map(x=>x.name);
 assert.deepEqual(byName,[...byName].sort((a,b)=>a.localeCompare(b)));
 assert.ok(pluginSearchGroups().some(x=>x.title==='Notifications'&&x.keywords.includes('Pushover')));
});

test('browsing always requires an explicit category, even for one search result',()=>{
 for(const mode of ['available','installed']){
  const root=browseStore(items,{mode});
  assert.deepEqual(root.plugins,[]);
  assert.equal(root.categories.reduce((n,group)=>n+group.count,0),filterStore(items,{mode}).length);
  for(const {name,count} of root.categories){
   const {plugins}=browseStore(items,{mode,category:name});
   assert.equal(plugins.length,count);
   assert.ok(plugins.every(p=>p.category===name&&p.installed===(mode==='installed')));
   assert.deepEqual(ids(browseStore(items,{mode,category:name,sort:'desc'}).plugins),ids(plugins).reverse());
  }
 }
 assert.deepEqual(browseStore(items,{query:'Pushover'}),{categories:[{name:'Notifications',count:1}],plugins:[]});
 assert.deepEqual(browseStore(items,{query:'Pushover',category:'Authentication'}).plugins,[]);
 assert.deepEqual(browseStore(items,{mode:'installed',query:'Pushover'}),{categories:[],plugins:[]});
 assert.deepEqual(browseStore([]),{categories:[],plugins:[]});
 assert.deepEqual(browseStore([{...adapter,category:'New category'}]).categories,[{name:'New category',count:1}]);
});

test('catalogue artwork uses local images, shares vendor marks and rejects unknown IDs',()=>{
 for(const id of [...ids(items),'juniper.mist','fortinet.fortimanager','extreme.cloudiq']){
  const url=artwork(id);
  assert.match(url,/^data:image\/(?:svg\+xml;charset=utf-8,|webp;base64,)/,id);
  if(url.startsWith('data:image/svg'))assert.doesNotMatch(decodeURIComponent(url),/<(?:script|foreignObject|iframe|image|animate)\b|\son\w+=|href="(?!#)|@import|url\((?!#)/i);
 }
 assert.equal(artwork('fortinet.fortigate'),artwork('fortinet.fortimanager'));
 assert.notEqual(artwork('juniper.mist'),artwork('fortinet.fortigate'));
 for(const name of ['__proto__','constructor','https://example.org/logo.svg','unknown.adapter'])assert.equal(artwork(name),null);
});

test('new packs and diagnostics stay behind their own category, including on exact search',()=>{
 assert.deepEqual(browseStore(items,{query:'fontawesome'}),{categories:[{name:'Icon packs',count:1}],plugins:[]});
 assert.deepEqual(ids(browseStore(items,{query:'font awesome',category:'Icon packs'}).plugins),['icons.font-awesome']);
 assert.deepEqual(ids(browseStore(items,{category:'Diagnostics'}).plugins).sort(),['diagnostics.flapping','diagnostics.gaps','diagnostics.recovery']);
 assert.deepEqual(browseStore(items,{query:'mttr'}),{categories:[{name:'Diagnostics',count:1}],plugins:[]});
 assert.ok(pluginSearchGroups().some(x=>x.title==='Icon packs'&&x.keywords.includes('FontAwesome')));
});
