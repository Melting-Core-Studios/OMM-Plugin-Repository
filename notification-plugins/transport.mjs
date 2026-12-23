import https from 'node:https';
import dns from 'node:dns/promises';
import net from 'node:net';

// All outbound destinations must be public, explicitly configured HTTPS URLs.
// Validate every answer and pin the resolved IPs to the TLS connection.
export function restrictedNotificationAddress(ip){
 if(net.isIP(ip)===4){
  const [a,b,c,d]=ip.split('.').map(Number);
  return a===0||a===10||a===127||a>=224||a===100&&b>=64&&b<=127||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&(b===168||b===0&&(c===0||c===2)||b===88&&c===99)||a===198&&(b===18||b===19||b===51&&c===100)||a===203&&b===0&&c===113||a===168&&b===63&&c===129&&d===16;
 }
 if(net.isIP(ip)!==6)return true;
 const [first,second='0']=ip.toLowerCase().split(':');const a=parseInt(first,16),b=parseInt(second||'0',16);
 return !(a>=0x2000&&a<=0x3fff)||a===0x2002||a===0x2001&&(b<=0x1ff||b===0xdb8)||a===0x3fff;
}
export function notificationUrl(value,{base=false}={}){
 let u;try{u=new URL(value);}catch{throw Error('Use a valid public HTTPS URL');}
 if(u.protocol!=='https:'||u.port||u.username||u.password||u.hash||net.isIP(u.hostname)||
  u.hostname.length>253||!/^([a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(u.hostname)||
  /\.(local|localhost|internal|test|invalid|onion|home|lan)$/i.test(u.hostname)||base&&u.search)throw Error('Only public HTTPS URLs on port 443 are supported (no embedded credentials)');
 return u;
}
export async function notificationAddresses(host,lookup=dns.lookup){
 let timer;
 try{
  const addresses=await Promise.race([lookup(host,{all:true,verbatim:true}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('DNS timeout')),4000);timer.unref?.();})]);
  if(!Array.isArray(addresses)||addresses.length===0||addresses.some(rec=>restrictedNotificationAddress(rec.address)))throw Error('Destination resolves to a private or reserved address');
  return addresses;
 }finally{clearTimeout(timer);}
}
export async function sendNotificationRequest({url,method='POST',headers={},body,signal}){
 const target=notificationUrl(url);if(!['POST','PUT'].includes(method))throw Error('Unsupported request method');
 const addresses=await notificationAddresses(target.hostname);
 const bytes=Buffer.from(body||'','utf8');if(bytes.length>32768)throw Error('Notification payload too large');
 const allowed=['authorization','content-type','accept','access-token','x-gotify-key','x-api-key','x-omm-signature','x-omm-event-id','idempotency-key'];
 const safeHeaders=Object.fromEntries(Object.entries(headers).filter(([k])=>allowed.includes(k.toLowerCase())));
 safeHeaders['Content-Length']=bytes.length;safeHeaders.Accept='application/json, text/plain;q=0.9, */*;q=0.1';
 const requestSignal=signal?AbortSignal.any([signal,AbortSignal.timeout(10000)]):AbortSignal.timeout(10000);
 return new Promise((resolve,reject)=>{
  const req=https.request(target,{method,headers:safeHeaders,signal:requestSignal,agent:false,lookup:(_hostname,opts,cb)=>{
   const matches=addresses.filter(entry=>!opts?.family||entry.family===Number(opts.family));
   if(!matches.length)return cb(Error('No permitted destination address'));
   if(opts?.all)return cb(null,matches);
   cb(null,matches[0].address,matches[0].family);
  }},res=>{
   // Redirects are returned as failures, never followed.
   let size=0;const chunks=[];res.on('data',chunk=>{size+=chunk.length;if(size>131072)req.destroy(Error('Response too large'));else chunks.push(chunk);});
   res.on('error',reject);res.on('end',()=>resolve({status:res.statusCode,body:Buffer.concat(chunks).toString('utf8'),retryAfter:res.headers['retry-after']}));
  });
  req.on('error',reject);req.end(bytes);
 });
}
