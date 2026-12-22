// Draft Google Workspace read adapter; separate from consumer Google login.
// The host supplies a customer-bound delegated Directory API transport.
const ROOT = 'https://admin.googleapis.com/admin/directory/v1/';
const ID = /^[A-Za-z0-9_-]{1,200}$/;
function id(value) {
  if (typeof value !== 'string' || !ID.test(value)) throw new TypeError('Expected immutable Workspace ID');
  return value;
}
function term(value) {
  if (typeof value !== 'string') throw new TypeError('Invalid search');
  value = value.trim().normalize('NFC');
  if (value.length < 2 || value.length > 100 || !/^[\p{L}\p{M}\p{N} .@_+'’-]+$/u.test(value))
    throw new TypeError('Invalid search characters or length');
  return value.replaceAll("'", "\\'");
}
function url(path, query = {}) {
  const result = new URL(path, ROOT);
  for (const [k,v] of Object.entries(query)) result.searchParams.set(k,String(v));
  return result.href;
}
function user(row, customerId) {
  if (row.customerId !== customerId || typeof row.suspended !== 'boolean' || typeof row.archived !== 'boolean')
    throw new Error('User outside configured Workspace or status unavailable');
  return {id:id(row.id),name:row.name?.fullName || '',email:row.primaryEmail,enabled:!row.suspended && !row.archived};
}
function group(row) {
  return {id:id(row.id),name:row.name,email:row.email};
}
function collect(responses,key,project) {
  const result = new Map();
  for (const response of responses) {
    const rows = response[key] ?? [];
    if (!Array.isArray(rows)) throw new Error('Invalid directory response');
    for (const row of rows) {
      const entry = project(row);
      result.set(entry.id,entry);
    }
  }
  return [...result.values()].slice(0,20);
}

export function createWorkspaceDirectory({readRequest,customerId,managedGroupIds=[]}) {
  if (typeof readRequest !== 'function') throw new TypeError('Read transport required');
  customerId = id(customerId);
  if (customerId === 'my_customer') throw new TypeError('Explicit customer ID required');
  const allowed = new Set(managedGroupIds.map(id));
  if (allowed.size > 2) throw new TypeError('At most two managed groups');
  const userFields = 'users(id,customerId,name,primaryEmail,suspended,archived)';
  const getUser = async userId => user(await readRequest('GET',url('users/'+id(userId),{
    fields:'id,customerId,name,primaryEmail,suspended,archived'
  })),customerId);
  async function searchUsers(query) {
    const q = term(query);
    // The full-name operator does not support a prefix wildcard. Search separate
    // first/last-name and email prefixes plus a whole-name term.
    const queries = q.includes(' ') ? ["name:'"+q+"'"] :
      ['givenName','familyName','email'].map(f=>f+":"+q+"*");
    const responses = await Promise.all(queries.map(query=>readRequest('GET',url('users',{
      customer:customerId,query,maxResults:20,fields:userFields
    }))));
    return collect(responses,'users',row=>user(row,customerId));
  }
  async function searchGroups(query) {
    const q = term(query);
    const queries = q.includes(' ') ? ["name='"+q+"'"] : ['name','email'].map(f=>f+":"+q+"*");
    const responses = await Promise.all(queries.map(query=>readRequest('GET',url('groups',{
      customer:customerId,query,maxResults:20,fields:'groups(id,name,email)'
    }))));
    return collect(responses,'groups',group);
  }
  async function checkMembership(userId,groupIds) {
    const ids = [...new Set(groupIds.map(id))];
    if (ids.length !== 2 || ids.some(g=>!allowed.has(g))) throw new Error('Unmapped group');
    const current = await getUser(userId);
    if (current.id !== id(userId) || !current.enabled) throw new Error('Directory user disabled or mismatched');
    const matches = await Promise.all(ids.map(async groupId=>{
      const response = await readRequest('GET',url('groups/'+groupId+'/hasMember/'+current.id));
      if (typeof response?.isMember !== 'boolean') throw new Error('Invalid membership response');
      return response.isMember ? groupId : null;
    }));
    return matches.filter(Boolean);
  }
  return Object.freeze({searchUsers,searchGroups,getUser,checkMembership});
}
