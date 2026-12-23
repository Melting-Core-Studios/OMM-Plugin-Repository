import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {IDENTITY_PLUGINS} from '../identity-providers/catalog.mjs';

const root = new URL('../identity-providers/', import.meta.url);
function read(id) {
  return JSON.parse(readFileSync(new URL(id + '/provider.json', root), 'utf8'));
}

test('identity provider descriptors are declarative, uniquely named and credential-free', () => {
  const ids = readdirSync(root, {withFileTypes:true}).filter(x => x.isDirectory()).map(x => x.name).sort();
  assert.ok(ids.includes('auth.google'));
  assert.ok(ids.includes('auth.microsoft-entra'));
  assert.deepEqual(ids,IDENTITY_PLUGINS.map(p=>p.id).sort());
  for (const id of ids) {
    const p = read(id);
    assert.deepEqual(Object.keys(p).sort(), ['id','issuer','name','protocol','schema','scopes']);
    assert.equal(p.schema, 'open-map-monitor.identity-provider/v1');
    assert.equal(p.id, id);
    assert.match(p.id, /^[a-z][a-z0-9.-]{1,89}$/);
    assert.equal(typeof p.name, 'string');
    assert.ok(p.name.trim());
    assert.equal(p.protocol, 'oidc');
    assert.deepEqual(p.scopes, ['openid','profile','email']);
    assert.ok(['fixed','tenant-uuid','configured'].includes(p.issuer.mode));
    const key = p.issuer.mode === 'fixed' ? 'url' : p.issuer.mode === 'tenant-uuid' ? 'template' : 'hint';
    assert.deepEqual(Object.keys(p.issuer).sort(), ['mode',key].sort());
    assert.equal(typeof p.issuer[key], 'string');
    const url = new URL(p.issuer[key].replace('{tenantId}', 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'));
    assert.equal(url.protocol, 'https:');
    assert.equal(url.username + url.password + url.search + url.hash + url.port, '');
  }
});

test('Google uses fixed discovery and Entra requires tenant-specific issuer', () => {
  assert.deepEqual(read('auth.google').issuer,
    {mode:'fixed',url:'https://accounts.google.com'});
  assert.deepEqual(read('auth.microsoft-entra').issuer,
    {mode:'tenant-uuid',template:'https://login.microsoftonline.com/{tenantId}/v2.0'});
});
