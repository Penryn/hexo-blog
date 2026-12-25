'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '../public', file), 'utf8');

test('PJAX only boots on supported layouts and marks page-specific initializers', () => {
  const script = /src="\/js\/pjax\.js\?v=[a-f0-9]{12}"/;
  for (const page of ['', 'archives/', 'categories/', 'tags/', '2024/05/02/go_testing/']) {
    assert.match(read(page + 'index.html'), script, page);
  }
  for (const page of ['comments/', 'about/']) assert.doesNotMatch(read(page + 'index.html'), script);
  const article = read('2026/08/09/ai-agent-workflow/index.html');
  const hooks = [...article.matchAll(/<script data-fluid-page[^>]*>([\s\S]*?)<\/script>/g)].map(match => match[1]).join('\n');
  for (const name of ['codeWidget', 'tocbot.init', 'loadComments', 'mermaid.initialize']) assert.ok(hooks.includes(name), name);
  assert.doesNotMatch(hooks, /site-pet-loader|speed-insights/);
});

function harness() {
  const calls = [];
  const redirects = [];
  const events = {};
  const main = { setAttribute() {}, removeAttribute() {} };
  const location = new URL('https://blog.phlin.cn/');
  location.assign = href => redirects.push(href);
  class HTMLAnchorElement {
    constructor(href) { this.href = new URL(href, location).href; }
    hasAttribute() { return false; }
    closest(selector) { return selector === 'a[href]' ? this : null; }
  }
  const context = {
    URL, HTMLAnchorElement, location, AbortController, setTimeout, clearTimeout,
    history: { replaceState() {}, pushState() {} },
    addEventListener(name, handler) { events[name] = handler; },
    fetch(url, { signal }) {
      return new Promise((resolve, reject) => {
        calls.push({ url, signal, resolve, reject });
        signal.addEventListener('abort', () => reject(new Error('aborted')));
      });
    }
  };
  context.window = context;
  context.document = {
    currentScript: { src: '/js/pjax.js' },
    querySelector: () => main,
    addEventListener: context.addEventListener
  };
  vm.runInNewContext(read('js/pjax.js'), context);
  function click(href, options = {}) {
    let intercepted = false;
    events.click({ target: new HTMLAnchorElement(href), button: 0, ...options,
      preventDefault() { intercepted = true; } });
    return intercepted;
  }
  return { click, calls, redirects };
}

test('native navigation is preserved for special links and modified clicks', () => {
  const { click, calls } = harness();
  for (const href of ['#board', '/comments/', 'https://example.org/archives/', 'mailto:a@example.org', '/tags/?q=a', '/feed.xml']) {
    assert.equal(click(href), false, href);
  }
  assert.equal(click('/tags/', { ctrlKey: true }), false);
  assert.equal(click('/tags/', { metaKey: true }), false);
  assert.equal(calls.length, 0);
});

test('a newer click cancels the old fetch and only the latest failed navigation falls back', async () => {
  const { click, calls, redirects } = harness();
  assert.ok(click('/archives/'));
  assert.ok(click('/tags/'));
  assert.equal(calls[0].signal.aborted, true);
  calls[1].reject(new Error('network offline'));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(redirects, ['https://blog.phlin.cn/tags/']);
});
