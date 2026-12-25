'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

const quietConsole = { error() {}, log() {}, warn() {} };

function createMemoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
    removeItem(key) {
      values.delete(key);
    }
  };
}

function createFakeTimers() {
  let nextId = 1;
  const pending = new Map();
  return {
    setTimeout(callback, delay) {
      const id = nextId++;
      pending.set(id, { callback, delay });
      return id;
    },
    clearTimeout(id) {
      pending.delete(id);
    }
  };
}

function createLoaderHarness({ small = false, offline = false, reducedMotion = false, saveData = false } = {}) {
  const localStorage = createMemoryStorage();
  const timers = createFakeTimers();
  const elements = new Map();
  const bodyClasses = new Set();
  const body = {
    classList: {
      add(name) { bodyClasses.add(name); },
      remove(name) { bodyClasses.delete(name); }
    }
  };
  const capturedOptions = [];
  const shownMessages = [];
  const document = {
    body,
    head: {
      appendChild(node) {
        if (node.id) elements.set(node.id, node);
        if (node.tagName === 'SCRIPT' && typeof node.onload === 'function') node.onload();
      }
    },
    readyState: 'loading',
    visibilityState: 'visible',
    addEventListener() {},
    removeEventListener() {},
    getElementById(id) {
      return elements.get(id) || null;
    },
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
    createElement(tagName) {
      return {
        tagName: tagName.toUpperCase(),
        id: '',
        style: {},
        textContent: '',
        remove() {}
      };
    }
  };
  const navigator = {
    connection: { effectiveType: '4g', saveData },
    deviceMemory: 8,
    hardwareConcurrency: 8,
    userAgent: 'SitePet VM test'
  };
  const window = {
    innerWidth: 1280,
    localStorage,
    navigator,
    addEventListener() {},
    removeEventListener() {},
    cancelIdleCallback() {},
    clearTimeout: timers.clearTimeout,
    matchMedia(query) {
      return { matches: query.includes('max-width') ? small : reducedMotion && query === '(prefers-reduced-motion: reduce)' };
    },
    requestIdleCallback(callback) {
      callback();
      return 1;
    },
    setTimeout: timers.setTimeout
  };
  const context = { console: quietConsole, document, navigator, Promise, window };
  vm.runInNewContext(read('public/site-pet-config.js'), context);
  const scripts = [];
  context.Image = class {
    naturalWidth = small ? 384 : 1536;
    naturalHeight = small ? 208 : 2288;
    decode() { return offline && this.src.startsWith('https:') ? Promise.reject(new Error('offline')) : Promise.resolve(); }
  };
  document.head.appendChild = script => {
    scripts.push(script.src);
    window.mountFurina = (atlas, key, tips) => {
      capturedOptions.push({ src: atlas.src, key, tips });
      return { destroy() { shownMessages.push('destroy'); } };
    };
    script.onload();
  };
  vm.runInNewContext(read('source/js/site-pet-loader.js'), context);
  window.__loadSitePet();
  return { scripts, window, mounts: capturedOptions, events: shownMessages };
}

test('the pet loads the local player and desktop CDN sprite', async () => {
  const h = createLoaderHarness();
  await Promise.resolve();
  assert.deepEqual(h.scripts, ['/js/furina-pet.js?v=mobile1']);
  assert.equal(h.mounts[0].src, 'https://qiuniu.phlin.cn/blog/pets/furina/v1.webp');
  assert.equal(h.mounts[0].tips.dialogue.enabled, true);
  assert.equal(h.mounts[0].tips.behavior.roam, true);
});

test('unload invalidates a pending decode and reload destroys exactly once', async () => {
  const h = createLoaderHarness();
  h.window.__unloadSitePet();
  await Promise.resolve();
  assert.equal(h.mounts.length, 0);
  h.window.__loadSitePet();
  await Promise.resolve();
  assert.equal(h.mounts.length, 1);
  h.window.__unloadSitePet();
  assert.deepEqual(h.events, ['destroy']);
});

test('reduced motion and data saver skip the player download', () => {
  assert.deepEqual(createLoaderHarness({ reducedMotion: true }).scripts, []);
  assert.deepEqual(createLoaderHarness({ saveData: true }).scripts, []);
});

test('SitePet stores display and sleep preferences under its own keys', async () => {
  const h = createLoaderHarness();
  await Promise.resolve();
  const { localStorage, sitePetHooks } = h.window;
  assert.equal(h.mounts[0].key, 'sitePet:status');
  assert.equal(localStorage.getItem('sitePet:enabled'), '1');
  sitePetHooks.toggle();
  assert.equal(localStorage.getItem('sitePet:enabled'), '0');
  assert.equal(localStorage.getItem('sitePet:status'), 'sleep');
  sitePetHooks.toggle();
  assert.equal(localStorage.getItem('sitePet:enabled'), '1');
  assert.equal(localStorage.getItem('sitePet:status'), 'active');
});

test('mobile uses the small CDN sheet and both sizes fall back on failure', async () => {
  const mobile = createLoaderHarness({ small:true });
  const offline = createLoaderHarness({ offline:true });
  const small = createLoaderHarness({ small:true, offline:true });
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(mobile.mounts[0].src,'https://qiuniu.phlin.cn/blog/pets/furina/mobile-v1.webp');
  assert.equal(offline.mounts[0].src,'/img/furina/spritesheet.webp?v=peek1');
  assert.equal(small.mounts[0].src,'/img/furina/mobile.webp?v=1');
});
