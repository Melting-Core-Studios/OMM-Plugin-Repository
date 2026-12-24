import {test} from 'node:test';
import assert from 'node:assert/strict';
import {storeItems,filterStore,pluginSearchGroups} from '../workspace-plugins/plugin-store.mjs';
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
 assert.ok(pluginSearchGroups().some(x=>x.title==='Pushover'));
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
