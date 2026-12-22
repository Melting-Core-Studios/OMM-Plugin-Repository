import test from 'node:test';import assert from 'node:assert/strict';import http from 'node:http';import {once} from 'node:events';
import {createPlugin} from '../src/index.mjs';
// Actual HTTP transport to a local mock endpoint. Production DNS/TLS enforcement
// is independently covered in network.test.mjs; no real user destination is used.
test('signed sender reaches a mock HTTP receiver and normalizes its custom event',async()=>{
 const secret='loopback-fixture-secret-'.repeat(3),events=[];
 const receiver=createPlugin({now:()=>new Date().toISOString(),emit:async e=>events.push(...e),request:()=>assert.fail('receiver must not send')});
 await receiver.initialize({receiverEnabled:true,receiverSecret:secret,mapEvents:true});await receiver.enable();
 const server=http.createServer(async(req,res)=>{
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  try{const result=await receiver.webhook({raw:Buffer.concat(chunks).toString('base64'),headers:{'x-plugin-signature':req.headers['x-plugin-signature']}});res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(result));}
  catch{res.writeHead(401);res.end();}
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const sender=createPlugin({now:()=>new Date().toISOString(),emit:()=>assert.fail('sender must not emit'),request:async input=>{
  const response=await fetch('http://127.0.0.1:'+server.address().port+'/webhook',{method:input.method,headers:input.headers,body:input.body});return {status:response.status,body:await response.text()};
 }});
 try{
  await sender.initialize({senderEnabled:true,destinationHost:'hooks.example.com',destinationUrl:'https://hooks.example.com/custom',senderSecret:secret,payloadJson:'{"events":[{"deviceId":"demo-device","status":"offline"}]}'});await sender.enable();
  assert.equal((await sender.discover()).delivered,true);assert.equal(events.length,1);assert.equal(events[0].deviceId,'demo-device');assert.equal(events[0].status,'offline');
 }finally{await sender.stop();await receiver.stop();server.closeAllConnections();await new Promise(r=>server.close(r));}
});
