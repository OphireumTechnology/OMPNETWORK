import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderCorporateEmail } from '../src/server/services/corporateEmailTemplate';

test('corporate email includes official identity, logo and plain text', () => {
  const result = renderCorporateEmail('Verification', 'Dear Client,\nCode: example');
  assert.ok(result.html.includes('https://ophireummultimedia.com/branding/ophireum-logo.png'));
  assert.ok(result.html.includes('#00C2C7'));
  assert.ok(result.html.includes('Dear Client,<br/>Code: example'));
  assert.ok(result.text.includes('Code: example'));
  assert.ok(result.text.includes('admin@ophireummultimedia.com'));
});

test('untrusted email subject and message are escaped', () => {
  const result = renderCorporateEmail('<script>alert(1)</script>', '<img src=x onerror=alert(1)>');
  assert.ok(!result.html.includes('<script>'));
  assert.ok(!result.html.includes('<img src=x'));
  assert.ok(result.html.includes('&lt;script&gt;'));
});
