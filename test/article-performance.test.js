'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const read = path => readFileSync(__dirname + '/../public/' + path);
const post = read('2026/08/09/ai-agent-workflow/index.html').toString();

test('article scripts are deferred and match generated asset hashes', () => {
  for (const name of ['utils', 'bootstrap-lite', 'events', 'plugins', 'boot']) {
    const path = 'js/' + name + '.js';
    const version = createHash('sha256').update(read(path)).digest('hex').slice(0, 12);
    assert.ok(post.includes('<script defer="" src="/' + path + '?v=' + version + '">'), path);
  }
  assert.match(post, /id="comments" lazyload/);
  assert.doesNotMatch(post, /clipboard\.min\.js|<link[^>]+jquery\.fancybox/);
  assert.match(post, /type="module">Fluid\.plugins\.codeWidget/);
});

test('home and article use local common dependencies and a smaller mobile banner', () => {
  for (const html of [read('index.html').toString(), post]) {
    assert.match(html, /media="\(max-width: 767px\)" href="\/img\/banner\/hero-mobile.webp"/);
    assert.match(html, /media="\(width (?:>|&gt;) 767px\)" href="https:\/\/qiuniu.phlin.cn\/bucket\/hero.webp"/);
    assert.doesNotMatch(html, /<(?:script|link)[^>]+(?:src|href)="https:\/\/lib\.baomitu\.com/);
    for (const [, path] of html.matchAll(/(?:src|href)="\/(lib\/[^"]+)"/g)) {
      assert.ok(read(path).length > 0, path);
    }
  }
  assert.ok(read('img/banner/hero-mobile.webp').length < read('img/banner/hero.webp').length);
});
