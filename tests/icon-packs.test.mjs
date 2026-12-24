import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ADDONS,normalizeAddons,updateAddon,activeAddon,iconPackPath} from '../workspace-plugins/catalog.mjs';
import {ICON_PACKS,ICON_KINDS,iconPackNames,packGlyph,iconPackGlyph,activeIconPack} from '../workspace-plugins/icon-packs.mjs';
test('real icon packs are independently installable, customizable and reversible',()=>{
 assert.deepEqual(normalizeAddons(undefined),{});
 const packs=ICON_PACKS.filter(pack=>!pack.legacy);
 assert.equal(packs.length,9);
 assert.equal(new Set(ADDONS.map(x=>x.id)).size,ADDONS.length);
 assert.ok(!ADDONS.some(x=>x.id==='appearance.icon-packs'));
 assert.equal(packs.reduce((n,pack)=>n+pack.iconCount,0),320);
 for(const pack of packs){
  assert.equal(iconPackNames(pack.id).length,pack.iconCount);
  for(const [kind] of ICON_KINDS)assert.ok(packGlyph(pack.id,pack.defaults[kind]));
  for(const name of iconPackNames(pack.id)){
   const glyph=packGlyph(pack.id,name);
   assert.ok(glyph.elements.length>0);
   assert.ok(glyph.elements.every(([tag])=>['path','circle','line','rect','polyline','polygon','ellipse'].includes(tag)));
  }
 }
 const id='icons.material-symbols',other='icons.fluent-system';
 assert.equal(iconPackGlyph({}, {category:'Office'}),null);
 let state=updateAddon({},id,{action:'install'});
 assert.equal(activeAddon(state,id),true);
 assert.notDeepEqual(iconPackGlyph(state,{category:'Office'}),iconPackGlyph(state,{category:'Farm'}));
 const alternative=iconPackNames(id).find(name=>name!==state[id].icons.office);
 state=updateAddon(state,id,{action:'configure',kind:'office',icon:alternative});
 assert.equal(state[id].icons.office,alternative);
 state=updateAddon(state,other,{action:'install'});
 assert.equal(activeIconPack(state).id,other);assert.equal(state[id].enabled,false);
 state=updateAddon(state,id,{action:'enable'});
 assert.equal(state[other].enabled,false);assert.equal(state[id].icons.office,alternative);
 state=updateAddon(state,id,{action:'disable'});
 assert.equal(iconPackGlyph(state,{category:'Farm'}),null);
 assert.throws(()=>updateAddon(state,id,{action:'configure',kind:'office',icon:'<svg>'}));
 assert.throws(()=>updateAddon({},'__proto__',{action:'install'}));
 assert.deepEqual(updateAddon(updateAddon(state,id,{action:'remove'}),other,{action:'remove'}),{});
 const migrated=normalizeAddons({'appearance.icon-packs':{enabled:true,pack:'geometric'}});
 assert.equal(activeIconPack(migrated).id,'icons.geometric');
 assert.ok(iconPackGlyph(migrated,{category:'Farm'}));
 assert.equal(normalizeAddons({'appearance.icon-packs':{enabled:false}})['icons.infrastructure'].enabled,false);
 assert.equal(normalizeAddons({[id]:{enabled:true,icons:{office:'<svg>'},secret:'private'}})[id].secret,undefined);
});

test('additional collections use safe SVG paths and persist custom selections across pack switches',()=>{
 let state={};
 for(const [id,count] of Object.entries({'icons.font-awesome':64,'icons.tabler':40,'icons.phosphor':40,'icons.heroicons':40})){
  const names=iconPackNames(id);
  assert.equal(names.length,count);
  for(const name of names){
   const glyph=packGlyph(id,name);
   assert.match(glyph.viewBox,/^0 0 [0-9]+ [0-9]+$/);
   for(const [tag,attrs] of glyph.elements){
    assert.equal(tag,'path');
    assert.ok(Object.keys(attrs).every(key=>['d','clip-rule','fill-rule'].includes(key)));
    assert.match(attrs.d,/^[MmZzLlHhVvCcSsQqTtAa0-9., +\s-]+$/);
   }
  }
  state=updateAddon(state,id,{action:'install'});
  assert.equal(activeIconPack(state).id,id);
  const icon=names.find(name=>name!==state[id].icons.farm);
  state=updateAddon(state,id,{action:'configure',kind:'farm',icon});
  assert.equal(iconPackGlyph(state,{category:'Farm'}),packGlyph(id,icon));
 }
 const saved=state['icons.font-awesome'].icons.farm;
 state=updateAddon(normalizeAddons(JSON.parse(JSON.stringify(state))),'icons.font-awesome',{action:'enable'});
 assert.equal(iconPackGlyph(state,{category:'Farm'}),packGlyph('icons.font-awesome',saved));
 assert.equal(Object.values(state).filter(x=>x.enabled).length,1);
});
