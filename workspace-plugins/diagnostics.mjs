// One pass per location over the existing recorder. A complete incident must
// have observed online boundaries. Never join observations across a gap.
function analyse(intervals,cutoff,now){
 intervals.sort((a,b)=>a.start-b.start||a.end-b.end);
 let previous,started=null,unknown=0,unobserved=0,peak=0,peakEnd=null;
 let count=0,total=0,longest=0,last=null,recoveries=[],first=0;
 for(const entry of intervals){
  const {start,end,status}=entry;
  const contiguous=previous?.end===start;
  if(previous&&previous.end<start)unobserved+=Math.max(0,start-Math.max(cutoff,previous.end));
  if(status==='unknown')unknown+=Math.max(0,Math.min(end,now)-Math.max(start,cutoff));
  if(!contiguous||status==='suppressed'||status==='unknown'){
   started=null;
   recoveries=[];first=0;
  }
  if(status==='offline'||status==='degraded'){
   if(contiguous&&previous.status==='online'&&start>=cutoff)started=start;
  }else if(status==='online'&&started!==null){
   const duration=start-started;
   count++;total+=duration;longest=Math.max(longest,duration);last=start;started=null;
   // Peak number of complete recoveries in a rolling hour, not a calendar hour.
   recoveries.push(start);
   while(start-recoveries[first]>=3600000)first++;
   if(recoveries.length-first>=peak){peak=recoveries.length-first;peakEnd=start;}
  }
  previous=entry;
 }
 return {name:previous.name,unknown,unobserved,peak,peakEnd,count,total,longest,last};
}

const seconds=ms=>Math.round(ms)/1000;
const utc=time=>new Date(time).toISOString();
const formats={
 'diagnostics.flapping':{
  include:(s,config)=>s.peak>=config.threshold,
  score:s=>s.peak,
  fields:['Peak recoveries in one hour','Total recoveries','Latest peak UTC'],
  values:s=>[s.peak,s.count,utc(s.peakEnd)]
 },
 'diagnostics.recovery':{
  include:s=>s.count>0,
  score:s=>s.total/s.count,
  fields:['Mean recovery seconds','Longest recovery seconds','Complete incidents','Last recovery UTC'],
  values:s=>[seconds(s.total/s.count),seconds(s.longest),s.count,utc(s.last)]
 },
 'diagnostics.gaps':{
  include:s=>s.unknown+s.unobserved>0,
  score:s=>s.unknown+s.unobserved,
  fields:['Unknown seconds','Unobserved seconds','Combined seconds'],
  values:s=>[seconds(s.unknown),seconds(s.unobserved),seconds(s.unknown+s.unobserved)]
 }
};

export function diagnosticResults(id,config,intervals,now){
 const cutoff=now-config.days*86400000;
 const locations=new Map();
 for(const interval of intervals){
  if(interval.start>now)continue;
  const group=locations.get(interval.key);
  if(group)group.push(interval);
  else locations.set(interval.key,[interval]);
 }
 const {include,score,fields,values}=formats[id];
 const matches=[];
 let observed=0;
 for(const group of locations.values()){
  if(!group.some(entry=>entry.end>=cutoff))continue;
  observed++;
  const result=analyse(group,cutoff,now);
  if(include(result,config))matches.push(result);
 }
 matches.sort((a,b)=>score(b)-score(a)||a.name.localeCompare(b.name));
 return {
  columns:['Location',...fields],
  rows:matches.map(s=>[s.name,...values(s)]),
  observed
 };
}
