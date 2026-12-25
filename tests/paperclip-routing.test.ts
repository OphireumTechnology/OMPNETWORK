import assert from 'node:assert/strict';
import test from 'node:test';
import { isAdminRoute } from '../src/portal/PortalRouter';
import { resolveAdminRouteFromPath } from '../src/admin/AdminConsoleApp';

test('Paperclip direct URL is a protected admin module alias, not a public route', () => {
  assert.equal(isAdminRoute('/paperclip'), true);
  assert.equal(isAdminRoute('/paperclip/'), true);
  assert.equal(isAdminRoute('/paperclip/unrelated'), false);
  assert.deepEqual(resolveAdminRouteFromPath('/paperclip'), { kind: 'module', module: 'paperclip', path: '/admin/paperclip' });
  assert.deepEqual(resolveAdminRouteFromPath('/paperclip/'), { kind: 'module', module: 'paperclip', path: '/admin/paperclip' });
  assert.deepEqual(resolveAdminRouteFromPath('/', '#/admin/paperclip'), { kind: 'module', module: 'paperclip', path: '/admin/paperclip' });
});
