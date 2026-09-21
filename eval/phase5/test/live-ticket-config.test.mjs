import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_APEX_URL, resolveApexBase } from '../live-ticket-config.mjs';

test('keeps the historical Apex origin when APEX_URL is unset', () => {
  assert.equal(resolveApexBase(), DEFAULT_APEX_URL);
});

test('accepts the configured test.local origin and normalizes a trailing slash', () => {
  assert.equal(resolveApexBase('https://test.local.granicuscrm.com/'), 'https://test.local.granicuscrm.com');
});

test('rejects a URL with a path so BASE cannot silently target another route', () => {
  assert.throws(
    () => resolveApexBase('https://test.local.granicuscrm.com/inquiries/'),
    /without credentials, path, query, or hash/,
  );
});

test('rejects credentials without echoing them', () => {
  assert.throws(
    () => resolveApexBase('https://user:super-secret@test.local.granicuscrm.com'),
    (error) => {
      assert.match(error.message, /without credentials/);
      assert.doesNotMatch(error.message, /user|super-secret/);
      return true;
    },
  );
});

test('rejects query and hash values without echoing them', () => {
  assert.throws(
    () => resolveApexBase('https://test.local.granicuscrm.com/?token=super-secret#fragment-secret'),
    (error) => {
      assert.match(error.message, /without credentials/);
      assert.doesNotMatch(error.message, /super-secret|fragment-secret/);
      return true;
    },
  );
});

test('rejects non-http origins', () => {
  assert.throws(
    () => resolveApexBase('file:///tmp/apex'),
    /absolute http\(s\) origin/,
  );
});
