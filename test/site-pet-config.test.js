'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

function assertDataOnly(value) {
  if (value === null) return;
  if (Array.isArray(value)) return value.forEach(assertDataOnly);
  if (typeof value === 'object') return Object.values(value).forEach(assertDataOnly);
  assert.ok(['string', 'number', 'boolean'].includes(typeof value));
  if (typeof value === 'string') {
    assert.doesNotMatch(value, /^(?:async\s+)?function\s*\(/);
    assert.doesNotMatch(value, /=>/);
  }
}

function loadRouteGenerator() {
  let generator;
  const hexo = {
    config: {},
    extend: {
      generator: {
        register(name, callback) {
          assert.equal(name, 'site_pet_runtime_config');
          generator = callback;
        }
      }
    }
  };
  vm.runInNewContext(read('scripts/site-pet-config-route.js'), {
    Array,
    Number,
    Object,
    TypeError,
    hexo
  });
  return {
    generate(config) {
      hexo.config = { SitePet: config };
      return generator();
    }
  };
}

test('clean build emits a data-only SitePet runtime config with local dialogue', () => {
  const generated = read('public/site-pet-config.js');
  const context = { window: {} };
  vm.runInNewContext(generated, context);

  assert.equal(context.window.__sitePetConfig.dialogue.enabled, true);
  assertDataOnly(context.window.__sitePetConfig);
  assert.doesNotMatch(generated, /live2d:hitokoto:cache:v6/);
  assert.doesNotMatch(generated, /new Function/);
  assert.doesNotMatch(generated, /eval\s*\(/);
});

test('generated pages load local pet scripts without external quotes', () => {
  const html = read('public/index.html');
  const sources = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)]
    .map(match => match[1]);
  assert.doesNotMatch(html, /hitokoto|site-pet-hook-registry|site-pet-hooks/);
  const expectedOrder = [
    '/site-pet-config.js',
    '/js/site-pet-loader.js'
  ];

  const start = html.search(/window\.addEventListener\(["']load["'],\s*function\s*\(\)\s*\{[^<]*site-pet-config/);
  assert.ok(start >= 0, 'pet scripts must wait for page load');
  let previous = start;
  for (const source of expectedOrder) {
    assert.ok(!sources.includes(source), source);
    const hash = require('node:crypto').createHash('sha256').update(read('public' + source)).digest('hex').slice(0, 12);
    const index = html.indexOf(source + '?v=' + hash, start);
    assert.ok(index > previous, source);
    previous = index;
  }
  for (const [tag] of html.matchAll(/<script\b[^>]*\bsrc=["'][^"']+["'][^>]*>/gi)) {
    assert.match(tag, /\b(?:async|defer)\b/, tag);
  }
});

test('the SitePet config route rejects non-data and executable-looking values', () => {
  const route = loadRouteGenerator();
  const invalidValues = [
    () => 'quote',
    Symbol('quote'),
    undefined,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    'function () { return "quote"; }',
    'async function named() { return "quote"; }',
    'function* () { yield "quote"; }',
    'async function* named() { yield "quote"; }',
    '() => "quote"',
    'quote => quote',
    'async quote => quote',
    '[quote] => quote'
  ];

  for (const value of invalidValues) {
    assert.throws(
      () => route.generate({ option: { tips: { idleTips: { message: value } } } }),
      /data-only SitePet config/
    );
  }
});

test('the SitePet config route accepts ordinary user messages', () => {
  const route = loadRouteGenerator();
  const ordinaryMessages = [
    'A small function can make intent clearer.',
    'In documentation, use => when explaining arrow syntax.',
    '今天也要稳扎稳打，慢一点也没关系。'
  ];

  const output = route.generate({
    option: { tips: { idleTips: { fallbackMessages: ordinaryMessages } } }
  });
  const context = { window: {} };
  vm.runInNewContext(output.data, context);

  assert.deepEqual(
    Array.from(context.window.__sitePetConfig.option.tips.idleTips.fallbackMessages),
    ordinaryMessages
  );
});

test('the SitePet config route rejects class instances and custom prototypes', () => {
  const route = loadRouteGenerator();
  class CustomConfig {
    constructor() {
      this.message = 'safe-looking value';
    }
  }
  const customPrototype = Object.create({ inherited: 'not plain data' });
  customPrototype.message = 'safe-looking value';

  for (const value of [new CustomConfig(), customPrototype]) {
    assert.throws(
      () => route.generate({ option: { custom: value } }),
      /data-only SitePet config/
    );
  }
});

test('the SitePet config route rejects own and inherited custom serializers', () => {
  const route = loadRouteGenerator();
  const ownSerializer = { message: 'safe-looking value' };
  Object.defineProperty(ownSerializer, 'toJSON', {
    configurable: true,
    enumerable: false,
    value() { return 'function () { return "unchecked"; }'; }
  });
  assert.throws(
    () => route.generate({ option: { custom: ownSerializer } }),
    /data-only SitePet config/
  );

  const original = Object.getOwnPropertyDescriptor(Object.prototype, 'toJSON');
  Object.defineProperty(Object.prototype, 'toJSON', {
    configurable: true,
    enumerable: false,
    value() { return '() => "unchecked"'; }
  });
  try {
    assert.throws(
      () => route.generate({ option: { message: 'safe-looking value' } }),
      /data-only SitePet config/
    );
  } finally {
    if (original) Object.defineProperty(Object.prototype, 'toJSON', original);
    else delete Object.prototype.toJSON;
  }
});

test('the SitePet config route accepts null-prototype data maps', () => {
  const route = loadRouteGenerator();
  const idleTips = Object.assign(Object.create(null), {
    fallbackMessages: ['plain data'],
    messageHook: 'local'
  });
  const tips = Object.assign(Object.create(null), { idleTips });
  const option = Object.assign(Object.create(null), { tips });
  const config = Object.assign(Object.create(null), { option });

  const output = route.generate(config);
  const context = { window: {} };
  vm.runInNewContext(output.data, context);

  assert.equal(context.window.__sitePetConfig.option.tips.idleTips.messageHook, 'local');
  assert.deepEqual(
    Array.from(context.window.__sitePetConfig.option.tips.idleTips.fallbackMessages),
    ['plain data']
  );
});
