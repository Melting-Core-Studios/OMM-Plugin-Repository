import test from 'node:test';
import assert from 'node:assert/strict';
import {createEntraDirectory} from '../identity-providers/auth.microsoft-entra/directory.mjs';
import {createWorkspaceDirectory} from '../identity-providers/auth.google/directory.mjs';
const a='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',v='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',u='cccccccc-cccc-cccc-cccc-cccccccccccc';
const user={id:u,displayName:'Alex Example',mail:'alex@example.invalid',accountEnabled:true};
const group={id:a,displayName:'OMM Admin',securityEnabled:true,mailEnabled:false,groupTypes:[],isAssignableToRole:false,onPremisesSyncEnabled:null,visibility:null};
test('Graph search escapes OData quotes and searches by name and email',async()=>{
  let called;
  const adapter=createEntraDirectory({readRequest:async(method,url)=>{called=new URL(url);return {value:[user]};}});
  assert.equal((await adapter.searchUsers("O'Neil"))[0].id,u);
  assert.match(called.searchParams.get('$filter'),/startswith\(displayName,'O''Neil'\)/);
  assert.match(called.searchParams.get('$filter'),/startswith\(mail,'O''Neil'\)/);
  assert.equal(called.searchParams.get('$top'),'20');
});
test('Entra mutation only touches selected mapped groups and removes membership references',async()=>{
  const writes=[];
  const adapter=createEntraDirectory({managedGroupIds:[a,v],
    readRequest:async(method,url)=>url.includes('/groups/')?group:user,
    writeRequest:async(...args)=>writes.push(args)});
  await adapter.changeMembership('add',a,u);
  await adapter.changeMembership('remove',a,u);
  assert.deepEqual(writes[0],['POST','https://graph.microsoft.com/v1.0/groups/'+a+'/members/$ref',{'@odata.id':'https://graph.microsoft.com/v1.0/directoryObjects/'+u}]);
  assert.deepEqual(writes[1],['DELETE','https://graph.microsoft.com/v1.0/groups/'+a+'/members/'+u+'/$ref']);
  await assert.rejects(adapter.changeMembership('remove',u,u));
  assert.equal(writes.length,2);
});
test('Entra blocks unsupported groups and unavailable write transport',async()=>{
  for(const unsafe of [{groupTypes:['DynamicMembership']},{isAssignableToRole:true},{onPremisesSyncEnabled:true},{mailEnabled:true},{visibility:'HiddenMembership'},{visibility:undefined}]){
    const adapter=createEntraDirectory({managedGroupIds:[a,v],readRequest:async(method,url)=>url.includes('/groups/')?{...group,...unsafe}:user,
      writeRequest:async()=>assert.fail('write must not happen')});
    await assert.rejects(adapter.changeMembership('add',a,u));
  }
  await assert.rejects(createEntraDirectory({managedGroupIds:[a,v],readRequest:async()=>group}).changeMembership('add',a,u));
});
test('Graph effective membership checks only configured groups and enabled users',async()=>{
  const adapter=createEntraDirectory({managedGroupIds:[a,v],readRequest:async(method,url,body)=>{
    if(method==='POST'){assert.deepEqual(body.groupIds,[a,v]);return {value:[a]};}
    return user;
  }});
  assert.deepEqual(await adapter.checkMembership(u,[a,v]),[a]);
  await assert.rejects(adapter.checkMembership(u,[a,u]));
});
test('Workspace queries are customer-scoped and membership is based on stable IDs',async()=>{
  const googleUser={id:'123456789',customerId:'C123',name:{fullName:'Alex Example'},primaryEmail:'alex@example.invalid',suspended:false,archived:false};
  const calls=[];
  const adapter=createWorkspaceDirectory({customerId:'C123',managedGroupIds:['groupA','groupV'],readRequest:async(method,url)=>{
    const target=new URL(url);calls.push(target);
    if(target.pathname.endsWith('/users'))return {users:[googleUser]};
    if(target.pathname.includes('/hasMember/'))return {isMember:target.pathname.includes('/groupA/')};
    return googleUser;
  }});
  assert.equal((await adapter.searchUsers('Alex')).length,1);
  assert.equal(calls[0].searchParams.get('customer'),'C123');
  assert.ok(calls.some(x=>x.searchParams.get('query')==='email:Alex*'));
  assert.deepEqual(await adapter.checkMembership('123456789',['groupA','groupV']),['groupA']);
  await assert.rejects(adapter.checkMembership('123456789',['groupA','foreign']));
});
