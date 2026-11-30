import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

test('real page controller loads, handles missing deployment and invalid address without fake results', async () => {
  const html = await readFile(new URL('../docs/index.html', import.meta.url), 'utf8');
  const dom = new JSDOM(html, { url: 'http://127.0.0.1:3017/' });
  globalThis.document = dom.window.document;
  globalThis.window = dom.window;
  globalThis.localStorage = dom.window.localStorage;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ json: async () => ({ contract: '' }) });
  try {
    await import('../docs/app.js');
    const $ = id => document.getElementById(id);
    assert.equal($('project-section').hidden, true);
    assert.match($('status').textContent, /Deployment pending/);
    assert.equal($('allocation').textContent, 'No consensus assessment');
    $('contract').value = 'not-an-address';
    $('apply').click();
    await new Promise(resolve => setImmediate(resolve));
    assert.match($('status').textContent, /Invalid address/);
    assert.equal($('apply').disabled, false);
    $('contract').dispatchEvent(new dom.window.Event('input'));
    assert.match($('status').textContent, /selection changed/);
    assert.equal($('connect').textContent, 'Connect wallet');
    $('refresh').click();
    await new Promise(resolve => setImmediate(resolve));
    assert.match($('status').textContent, /deployed CreditSplit/);
    assert.equal($('project-section').hidden, true);
    const f = $('create-form');
    assert.equal(f.checkValidity(), false);
    f.elements.title.value = 'A concrete test';
    f.elements.deadline.value = '2026-12-01T12:00';
    f.elements.objective.value = 'Credit attribution for documentation';
    f.elements.roster.value = '0x' + '1'.repeat(40) + '\n0x' + '2'.repeat(40);
    assert.equal(f.checkValidity(), true);
    f.elements.window.value = '1';
    assert.equal(f.checkValidity(), false);
  } finally {
    globalThis.fetch = originalFetch;
    dom.window.close();
    delete globalThis.document; delete globalThis.window; delete globalThis.localStorage;
  }
});
