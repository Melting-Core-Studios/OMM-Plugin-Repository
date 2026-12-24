import {diagnosticResults} from '../workspace-plugins/diagnostics.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createOperations,SAMPLE_MS} from '../workspace-plugins/operations.mjs';
import {addonReport,updateAddon} from '../workspace-plugins/catalog.mjs';
import {createAlertAudio,criticalArrivals,criticalIds} from '../workspace-plugins/alert-audio.mjs';
const m='operations.maintenance',h='reports.incident-history',a='reports.availability';
const installed=(...ids)=>ids.reduce((state,id)=>updateAddon(state,id,{action:'install'}),{});
const csvRows=text=>text.replace(/^\uFEFF/,'').trim().split('\r\n').map(line=>line.slice(1,-1).split('","'));
function fixture(t,initial){
 const dataDir=mkdtempSync(join(tmpdir(),'workspace-operations-'));
 let time=Date.UTC(2026,11,23,12),addons=initial,branches=[{id:'one',name:'Office',status:'online',counts:{total:2,offline:0},mapLat:52,mapLng:5}],signals=0;
 const managers=[];
 const args={dataDir,addons:()=>addons,now:()=>time,keyFor:b=>'branch:'+b.id,branches:()=>branches.map(b=>ops?.suppression({})['branch:'+b.id]?{...b,status:'suppressed',warningSuppressed:true}:b),notify:()=>signals++};
 let ops=createOperations(args);managers.push(ops);
 t.after(()=>{for(const manager of managers)manager.close();rmSync(dataDir,{recursive:true,force:true});});
 return {get ops(){return ops},get time(){return time},get signals(){return signals},get branches(){return branches},get dataDir(){return dataDir},install(id){addons=updateAddon(addons,id,{action:'install'})},set(action,id){addons=updateAddon(addons,id,{action});ops.reconcile()},status(status){branches=[{...branches[0],status}];ops.reconcile()},changeTime(ms){time+=ms;ops.reconcile()},restart(ms=0){ops.close();time+=ms;ops=createOperations(args);managers.push(ops);ops.reconcile();}};
}
test('scheduled maintenance is bounded, persistent, time-aware and independent from manual suppression',t=>{
 const f=fixture(t,installed(m));
 assert.throws(()=>f.ops.mutate({action:'schedule',location:'branch:missing',start:f.time,end:f.time+1000}));
 assert.throws(()=>f.ops.mutate({action:'schedule',location:'branch:one',start:f.time,end:f.time+31*86400000}));
 const w=f.ops.mutate({action:'schedule',location:'branch:one',start:f.time+1000,end:f.time+5000,reason:'Router maintenance'}).windows[0];
 assert.equal(w.state,'Scheduled');assert.deepEqual(f.ops.suppression({'branch:manual':true}),{'branch:manual':true});
 f.changeTime(1000);assert.equal(f.ops.directory().windows[0].state,'Active');
 assert.deepEqual(f.ops.suppression({'branch:manual':true}),{'branch:manual':true,'branch:one':true});
 assert.ok(f.ops.revision());const signals=f.signals;f.restart();assert.equal(f.ops.directory().windows[0].state,'Active');
 f.set('disable',m);assert.deepEqual(f.ops.suppression({}),{});assert.equal(f.ops.directory().windows[0].state,'Disabled');
 f.set('enable',m);assert.equal(f.ops.directory().windows[0].state,'Active');
 f.changeTime(4000);assert.equal(f.ops.directory().windows[0].state,'Ended');assert.equal(f.ops.revision(),'');assert.ok(f.signals>signals);
 f.ops.clearWindows();assert.deepEqual(f.ops.directory().windows,[]);
});
test('history and SLA record real transitions, preserve maintenance and unknown time, and do not infer server downtime',t=>{
 const f=fixture(t,installed(m,h,a));f.ops.reconcile();
 f.changeTime(SAMPLE_MS);f.status('degraded');f.changeTime(SAMPLE_MS);f.status('offline');f.changeTime(SAMPLE_MS);
 f.ops.mutate({action:'schedule',location:'branch:one',start:f.time,end:f.time+SAMPLE_MS});
 f.changeTime(SAMPLE_MS);f.status('unknown');f.changeTime(SAMPLE_MS);f.status('online');f.changeTime(SAMPLE_MS);
 f.restart(SAMPLE_MS*5);f.changeTime(SAMPLE_MS);
 const report=f.ops.report(h,f.branches);
 const rows=csvRows(report.text).slice(1);
 for(const status of ['online','degraded','offline','suppressed','unknown'])assert.ok(rows.some(row=>row[1]===status),status);
 const [headers,values]=csvRows(f.ops.report(a,f.branches).text);
 const stats=Object.fromEntries(headers.map((key,i)=>[key,values[i]]));
 assert.equal(stats['Online seconds'],'180');assert.equal(stats['Degraded seconds'],'60');assert.equal(stats['Offline seconds'],'60');assert.equal(stats['Suppressed seconds'],'60');assert.equal(stats['Unknown seconds'],'60');
 assert.equal(stats['Availability % (online + degraded)'],'80.0000');
 assert.equal(stats['Observed target result'],'Insufficient coverage');
 assert.ok(Number(stats['Unobserved seconds'])>0);
 assert.ok(JSON.parse(readFileSync(join(f.dataDir,'workspace-operations.json'),'utf8')).closed.length>=5);
 f.set('disable',h);assert.throws(()=>f.ops.report(h,f.branches));assert.ok(f.ops.report(a,f.branches).text.includes('Office'));
 f.set('disable',a);assert.equal(JSON.parse(readFileSync(join(f.dataDir,'workspace-operations.json'),'utf8')).open.length,0);
});
test('location audit and GeoJSON report useful quality findings without invalid points or simulated statuses',()=>{
 const state=installed('reports.location-audit','reports.geojson');
 const rows=[{id:'x',name:'=bad',status:'offline',testOverride:true,liveStatus:'online',mapLat:52,mapLng:5,counts:{total:2}},{id:'y',name:'Needs mapping',status:'unknown',mapLat:0,mapLng:0}];
 const geo=JSON.parse(addonReport(state,'reports.geojson',rows).text);
 assert.equal(geo.features.length,1);assert.deepEqual(geo.features[0].geometry.coordinates,[5,52]);assert.equal(geo.features[0].properties.status,'online');
 assert.match(addonReport(state,'reports.location-audit',rows).text,/"Needs mapping","","Yes","Yes","Yes","Unknown"/);
 assert.throws(()=>addonReport({},'reports.geojson',rows));
});
test('audio is opt-in, plays only once for new genuine critical locations, and stops when muted',async()=>{
 let played=0,time=0;
 const param={setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}};
 class Audio{state='running';currentTime=0;destination={};async resume(){}async close(){}createGain(){return {gain:param,connect(){},disconnect(){}};}createOscillator(){return {frequency:param,connect(){},disconnect(){},start(){played++},stop(){}};}}
 const player=createAlertAudio({Audio,now:()=>time});
 assert.equal(criticalArrivals(null,new Set(['x'])),false);
 assert.deepEqual([...criticalIds([{id:'fake',status:'offline',testOverride:true,liveStatus:'online'},{id:'muted',status:'suppressed',warningSuppressed:true},{id:'real',status:'offline'}])],['real']);
 player.observe([{id:'x',status:'offline'}]);assert.equal(played,0);await player.enable();assert.equal(played,1);
 time+=2000;player.observe([{id:'x',status:'offline'}]);assert.equal(played,1);
 player.observe([{id:'x',status:'offline'},{id:'y',status:'offline'}]);assert.equal(played,2);
 time+=2000;player.observe([{id:'y',status:'offline'},{id:'fake',status:'offline',testOverride:true,liveStatus:'online'}]);assert.equal(played,2);
 player.disable(false);player.observe([{id:'z',status:'offline'}]);assert.equal(played,2);
 await player.enable();assert.equal(played,3);time+=2000;player.observe([{id:'z',status:'offline'},{id:'q',status:'offline'}]);assert.equal(played,4);
 player.disable();
});

const flap='diagnostics.flapping',recovery='diagnostics.recovery',gaps='diagnostics.gaps';
test('each diagnostic records independently and validates its own settings',t=>{
 for(const id of [flap,recovery,gaps]){
  const state=installed(id),f=fixture(t,state);
  assert.deepEqual(state[id],id===flap?{enabled:true,days:7,threshold:2}:{enabled:true,days:7});
  assert.equal(updateAddon(state,id,{action:'configure',days:30,threshold:5})[id].days,30);
  assert.throws(()=>updateAddon(state,id,{action:'configure',days:365,threshold:5}));
  if(id===flap)assert.throws(()=>updateAddon(state,id,{action:'configure',days:7,threshold:1}));
  assert.equal(f.ops.report(id,f.branches).preview.observed,1);
  f.set('disable',id);assert.throws(()=>f.ops.report(id,f.branches));
  f.set('remove',id);assert.throws(()=>f.ops.report(id,f.branches));
  assert.equal(JSON.parse(readFileSync(join(f.dataDir,'workspace-operations.json'))).open.length,0);
 }
});
test('a change in severity is one incident and recoveries survive a restart',t=>{
 const f=fixture(t,installed(flap,recovery,gaps));f.ops.reconcile();
 for(const status of ['degraded','offline','online','offline','online']){
  f.changeTime(SAMPLE_MS);f.status(status);
 }
 const last=new Date(f.time).toISOString();
 assert.deepEqual(f.ops.report(flap,f.branches).preview.rows,[['Office',2,2,last]]);
 assert.deepEqual(f.ops.report(recovery,f.branches).preview.rows,[['Office',90,120,2,last]]);
 f.changeTime(SAMPLE_MS);f.status('degraded');f.changeTime(SAMPLE_MS);
 f.restart(4*SAMPLE_MS);f.changeTime(SAMPLE_MS);f.status('online');
 f.changeTime(SAMPLE_MS);f.status('unknown');f.changeTime(SAMPLE_MS);f.status('online');
 assert.deepEqual(f.ops.report(recovery,f.branches).preview.rows,[['Office',90,120,2,last]]);
 assert.deepEqual(f.ops.report(gaps,f.branches).preview.rows,[['Office',60,240,300]]);
 f.set('disable',gaps);
 assert.equal(f.ops.report(flap,f.branches).preview.total,1);
});
test('flap windows reset across breaks, suppression, unknown status, and the one-hour boundary',()=>{
 const minute=60000,now=100*86400000;
 const trace=(states,at=0)=>states.map((status,i)=>({name:'Warehouse',key:'branch:w',status,start:now-(100-i-at)*minute,end:now-(99-i-at)*minute}));
 const event=['online','offline','online'];
 const score=(seq,options={})=>diagnosticResults(flap,{days:7,threshold:2,...options},seq,now).rows.length;
 const cycle=trace([...event,'degraded','online']);
 assert.equal(score(cycle),1);
 assert.equal(score(cycle,{threshold:3}),0);
 for(const status of ['suppressed','unknown']){
  assert.equal(score(trace([...event,status,...event])),0);
  assert.equal(score(trace([...event,'degraded',status,'online'])),0);
 }
 assert.equal(score([...trace(event),...trace(event,5)]),0);
 // Recovery starts at minute 2, then minute 62 (or 61 in the next case).
 const edge=trace([...event,...Array(58).fill('online'),'degraded','online']);
 assert.equal(score(edge),0);
 assert.equal(score(trace([...event,...Array(57).fill('online'),'degraded','online'])),1);
 const old=trace(['online','offline','online','offline','online'],-7*1440+98);
 assert.equal(score(old),0);
 assert.equal(score(old,{days:30}),1);
 assert.equal(diagnosticResults(recovery,{days:7},trace(['offline','online','degraded']),now).rows.length,0);
});
test('diagnostic preview is bounded, CSV includes all sites and escapes formulas',t=>{
 const f=fixture(t,installed(gaps));
 for(let i=0;i<12;i++)f.branches.push({id:'s'+i,name:'=formula'+i,status:'unknown'});
 f.ops.reconcile();f.changeTime(SAMPLE_MS);
 const report=f.ops.report(gaps,f.branches);
 assert.equal(report.preview.total,12);
 assert.equal(report.preview.rows.length,10);
 assert.equal(csvRows(report.text).length,13);
 assert.match(report.text,/"'=formula/);
});
