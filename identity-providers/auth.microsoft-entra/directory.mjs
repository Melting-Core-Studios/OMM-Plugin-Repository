// Draft adapter. request(method, url, body?) is a host-owned, authenticated,
// tenant-bound transport. It must reject redirects, enforce limits and throw on
// non-2xx. Never send provider tokens to the browser. No token acquisition here.
const ROOT = 'https://graph.microsoft.com/v1.0/';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const USER_FIELDS = 'id,displayName,givenName,surname,mail,userPrincipalName,accountEnabled';
const GROUP_FIELDS = 'id,displayName,securityEnabled,mailEnabled,groupTypes,isAssignableToRole,onPremisesSyncEnabled,visibility';

function uid(value) {
  if (typeof value !== 'string' || !UUID.test(value)) throw new TypeError('Expected directory object UUID');
  return value.toLowerCase();
}
function term(value) {
  if (typeof value !== 'string') throw new TypeError('Invalid search');
  value = value.trim().normalize('NFC');
  if (value.length < 2 || value.length > 100 || /[\p{Cc}\p{Cf}]/u.test(value))
    throw new TypeError('Invalid search length or characters');
  return "'" + value.replaceAll("'", "''") + "'";
}
function url(path, query = {}) {
  const result = new URL(path, ROOT);
  for (const [k,v] of Object.entries(query)) result.searchParams.set(k, String(v));
  return result.href;
}
function rows(response) {
  if (!Array.isArray(response?.value)) throw new Error('Invalid directory response');
  return response.value;
}
function user(row) {
  if (typeof row.displayName !== 'string' || typeof row.accountEnabled !== 'boolean')
    throw new Error('Invalid directory user');
  return {id:uid(row.id), name:row.displayName, email:row.mail || row.userPrincipalName || '', enabled:row.accountEnabled};
}
function group(row) {
  if (typeof row.displayName !== 'string' || row.securityEnabled !== true ||
      !Array.isArray(row.groupTypes)) throw new Error('Invalid security group');
  return {id:uid(row.id),name:row.displayName,writable:row.mailEnabled === false &&
    row.isAssignableToRole === false &&
    (row.onPremisesSyncEnabled === null || row.onPremisesSyncEnabled === false) &&
    row.groupTypes.length === 0 && [null,'Private','Public'].includes(row.visibility)};
}

export function createEntraDirectory({readRequest, writeRequest, managedGroupIds = []}) {
  if (typeof readRequest !== 'function') throw new TypeError('Read transport required');
  const allowed = new Set(managedGroupIds.map(uid));
  if (allowed.size > 2) throw new TypeError('At most two managed groups');
  const getUser = async id => user(await readRequest('GET',url('users/'+uid(id),{$select:USER_FIELDS})));
  const getGroup = async id => group(await readRequest('GET',url('groups/'+uid(id),{$select:GROUP_FIELDS})));
  async function searchUsers(query) {
    const q = term(query);
    const filter = ['displayName','givenName','surname','mail','userPrincipalName']
      .map(f => 'startswith('+f+','+q+')').join(' or ');
    return rows(await readRequest('GET',url('users',{$select:USER_FIELDS,$filter:filter,$top:20})))
      .slice(0,20).map(user);
  }
  async function searchGroups(query) {
    if (typeof query === 'string' && UUID.test(query.trim())) return [await getGroup(query.trim())];
    const q = term(query);
    return rows(await readRequest('GET',url('groups',{$select:GROUP_FIELDS,$filter:"securityEnabled eq true and startswith(displayName,"+q+")",$top:20})))
      .slice(0,20).map(group);
  }
  // Returns effective (direct or nested) group IDs. The host checks a fresh
  // validated Entra oid/tid, and never accepts directory user IDs from a login form.
  async function checkMembership(userId, groupIds) {
    const ids = [...new Set(groupIds.map(uid))];
    if (ids.length !== 2 || ids.some(id => !allowed.has(id))) throw new Error('Unmapped group');
    const current = await getUser(userId);
    if (current.id !== uid(userId) || !current.enabled) throw new Error('Directory user disabled or mismatched');
    const matched = rows(await readRequest('POST',url('users/'+uid(userId)+'/checkMemberGroups'),{groupIds:ids})).map(uid);
    if (matched.some(id => !ids.includes(id))) throw new Error('Unexpected membership response');
    return matched;
  }
  async function changeMembership(operation, groupId, userId) {
    const gid = uid(groupId), id = uid(userId);
    if (typeof writeRequest !== 'function' || !allowed.has(gid)) throw new Error('Directory write not enabled or group not mapped');
    if (!['add','remove'].includes(operation)) throw new TypeError('Invalid membership operation');
    const [target, member] = await Promise.all([getGroup(gid),getUser(id)]);
    if (target.id !== gid || member.id !== id || !target.writable) throw new Error('Group not writable or identity mismatched');
    if (operation === 'add' && !member.enabled) throw new Error('Cannot add disabled user');
    if (operation === 'add') {
      await writeRequest('POST',url('groups/'+gid+'/members/$ref'),{'@odata.id':url('directoryObjects/'+id)});
    } else {
      // $ref is essential: remove the relationship, NEVER delete the user.
      await writeRequest('DELETE',url('groups/'+gid+'/members/'+id+'/$ref'));
    }
  }
  return Object.freeze({searchUsers,searchGroups,getUser,getGroup,checkMembership,changeMembership});
}
