const el=(tag,text='',cls='')=>{const node=document.createElement(tag);node.textContent=text;if(cls)node.className=cls;return node;};
const localDate=d=>new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
export function mountMaintenancePanel(root,request){
 let disposed=false,busy=false,timer;
 const form=el('form','','maintenance-form'),locations=el('select'),start=el('input'),end=el('input'),reason=el('input');
 start.type=end.type='datetime-local';start.required=end.required=true;locations.required=true;reason.maxLength=160;reason.placeholder='Optional maintenance reason';
 const hint=el('small','Times are in this browser’s local time zone. Scheduling never changes the source telemetry or manual suppression.');
 const label=(title,control)=>{const l=el('label',title,'input-label');l.append(control);return l;};
 const actions=el('div','','addon-actions'),submit=el('button','Schedule window','btn primary'),reload=el('button','Refresh','btn outline');submit.type='submit';reload.type='button';
 actions.append(submit,reload);form.append(label('Location',locations),label('Starts',start),label('Ends',end),label('Reason',reason),hint,actions);
 const info=el('p','','maintenance-message'),list=el('div','','maintenance-windows');info.setAttribute('role','status');
 root.replaceChildren(form,info,list);
 function defaults(){const time=new Date();start.value=localDate(time);end.value=localDate(new Date(time.getTime()+3600000));}
 defaults();
 function lock(value){busy=value;for(const c of [submit,reload,locations,start,end,reason,...list.querySelectorAll('button')])c.disabled=value;}
 function paint(data){
  if(disposed)return;
  const old=locations.value;locations.replaceChildren(new Option('Select a location',''),...data.locations.map(l=>new Option(l.name,l.id)));
  if(data.locations.some(l=>l.id===old))locations.value=old;
  list.replaceChildren();
  if(!data.windows.length)list.append(el('small','No maintenance windows scheduled.'));
  for(const window of data.windows){
   const item=el('div','','maintenance-window'),content=el('div','','maintenance-window-content');
   const title=el('strong',window.name),time=el('small',new Date(window.start).toLocaleString()+' – '+new Date(window.end).toLocaleString());
   const state=el('small',window.state+(window.reason?' · '+window.reason:''));
   content.append(title,time,state);
   const button=el('button',window.state==='Active'?'End now':'Remove','btn outline');button.type='button';
   button.addEventListener('click',()=>void run('PUT',{action:'remove',id:window.id}));
   item.append(content,button);list.append(item);
  }
  info.textContent=data.error||'';
  clearTimeout(timer);
  const next= Math.min(Infinity,...data.windows.flatMap(w=>w.state==='Disabled'||w.state==='Ended'?[]:[w.start,w.end]).filter(t=>t>data.now));
  if(Number.isFinite(next))timer=setTimeout(()=>void run(),Math.min(2147483647,next-data.now+250));
 }
 async function run(method='GET',body){
  if(disposed||busy)return;lock(true);
  try{paint(await request(method,body));}
  catch(error){if(!disposed)info.textContent=error.message||'Unable to load maintenance windows';}
  finally{if(!disposed)lock(false);}
 }
 reload.onclick=()=>void run();
 form.onsubmit=event=>{event.preventDefault();if(!form.reportValidity())return;const startMs=new Date(start.value).getTime(),endMs=new Date(end.value).getTime();void run('PUT',{action:'schedule',location:locations.value,start:startMs,end:endMs,reason:reason.value});};
 void run();
 return ()=>{disposed=true;clearTimeout(timer);root.replaceChildren();};
}
