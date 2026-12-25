const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('only the guestbook ships the fixed wall and its controls', () => {
  const page = read('public/comments/index.html');
  assert.match(page, /\/css\/danmaku\.css\?v=[a-f0-9]{12}/);
  assert.match(page, /aria-controls="danmu"/);
  assert.doesNotMatch(read('public/index.html'), /danmaku\.css|danmu-toolbar/);
  assert.doesNotMatch(read('public/css/custom-effects.css'), /danmaku-item/);
});

test('hover scaling does not multiply the distance travelled by the bubble', () => {
  const css = read('public/css/danmaku.css');
  const slide = css.match(/@keyframes danmu-slide\s*\{(?:[^{}]|\{[^{}]*\})*\}/)?.[0];
  assert.ok(slide);
  assert.match(slide, /translate:\s*calc\(/);
  assert.doesNotMatch(slide, /transform:/);
  assert.doesNotMatch(css, /\.danmaku-item:hover\s*~/);
  assert.match(css, /\.danmaku-item:hover[^{}]*\{[^{}]*animation-play-state:\s*paused/);
});

function makeWall(line = 10) {
  const container = {
    clientWidth: 1200, clientHeight: 720,
    getBoundingClientRect() { return { top: 64, height: this.clientHeight }; },
    classList: { toggle() {} },
    replaceChildren(...rows) { this.rows = rows; }
  };
  const context = {
    document: {
      createElement: () => ({ children: [], append(item) { this.children.push(item); item.parent = this; } }),
      querySelectorAll: () => [{ top: 140, bottom: 205, height: 65 }, { top: 460, bottom: 780, height: 320 }].map(rect => ({ getBoundingClientRect: () => rect }))
    },
    ResizeObserver: class { observe() {} },
    setTimeout() {}, clearTimeout() {}
  };
  const Wall = vm.runInNewContext(read('themes/fluid/source/js/comment.js') + '\nEasyDanmaku', context);
  const wall = new Wall(container, { line, speed: 20, loop: true });
  wall.createItem = ({ width }) => ({
    offsetWidth: width, style: {}, right: 1200,
    getBoundingClientRect() { return { left: this.right - this.offsetWidth, right: this.right }; },
    matches(selector) { return this.hovered && selector.includes(':hover') || this.retiring; },
    animate() { return this.fade = {}; },
    addEventListener(type, listener) { this[type] = listener; },
    remove() { this.parent.children = this.parent.children.filter(item => item !== this); }
  });
  wall.setPaused(false);
  return wall;
}

test('a trailing message waits for room and matches the preceding pixel speed', () => {
  const wall = makeWall(1);
  const messages = [{ id: 1, width: 160 }, { id: 2, width: 370 }];
  wall.update(messages);
  const first = wall.active.get(1);
  first.right = 1170;
  wall.pump();
  assert.equal(wall.active.size, 1);
  first.right = 1050;
  wall.setPaused(true);
  assert.equal(wall.active.size, 1);
  wall.setPaused(false);
  const speed = item => (1200 + item.offsetWidth) / parseFloat(item.style.animationDuration);
  assert.ok(Math.abs(speed(first) - speed(wall.active.get(2))) < 0.001);
  wall.update(messages.map(message => ({ ...message })));
  assert.equal(wall.active.get(1), first);
  first.animationend();
  assert.deepEqual(Array.from(wall.pending, message => message.id), [1]);
});

test('resizing a dense wall limits mobile lanes without losing messages', () => {
  const wall = makeWall();
  const messages = Array.from({ length: 60 }, (_, id) => ({ id, width: 200 }));
  wall.update(messages);
  assert.equal(wall.active.size, 10);
  wall.container.clientWidth = 375;
  wall.layout();
  assert.equal(wall.active.size, 5);
  assert.equal(wall.pending.length, 55);
  assert.equal(new Set([...wall.active.keys(), ...wall.pending.map(item => item.id)]).size, 60);
  wall.update([]);
  assert.equal(wall.active.size, 0);
  assert.equal(wall.pending.length, 0);
});

test('a short list starts clear of the title and board', () => {
  const wall = makeWall();
  wall.update([{ id: 1, width: 160 }, { id: 2, width: 235 }]);
  assert.equal(wall.active.size, 2);
  for (const item of wall.active.values()) {
    const center = 64 + 720 * parseFloat(item.style.top) / 100;
    assert.ok((center < 116 || center > 229) && center < 436);
  }
});

test('edits keep the live bubble and queue order while newer comments take priority', () => {
  const wall = makeWall(1);
  const original = { id: 1, width: 150, nick: 'A', text: 'first' };
  const second = { ...original, id: 2, text: 'second' };
  wall.update([original, second]);
  const first = wall.active.get(1);
  first.animationend();
  assert.equal(wall.active.has(2), true);
  const active = wall.active.get(2);
  active.replaceChildren = (...children) => { active.children = children; };
  active.dataset = {};
  const edited = { ...second, nick: 'B', text: 'edited message' };
  const older = { ...original, id: 3 };
  wall.update([original, edited, older]);
  assert.equal(wall.active.get(2), active);
  assert.equal(active.children[1].textContent, 'B');
  assert.equal(active.children[2].textContent, 'edited message');
  assert.equal(active.style.width, '150px');
  assert.deepEqual(Array.from(wall.pending, m => m.id), [1, 3]);
  wall.update([{ ...original, id: 4 }, original, edited, older], true);
  assert.deepEqual(Array.from(wall.pending, m => m.id), [4, 1, 3]);
});

test('guestbook rotates older pages, deduplicates page shifts and drops removed pages', async () => {
  const calls = [];
  const timers = new Map();
  let totalPages = 3;
  let messages;
  const el = {
    classList: { toggle() {} }, style: { setProperty() {} },
    addEventListener() {}, setAttribute() {}, getBoundingClientRect() { return {}; },
    querySelector() { return this; }
  };
  const window = { ...el, danmakuConfig: { page: '/comments/', serverURL: 'https://example.test/' } };
  const context = {
    window, URL, URLSearchParams, AbortController,
    document: {
      ...el, getElementById: () => el, querySelector: () => el,
      createElement: () => ({
        content: { querySelectorAll: () => [] },
        set innerHTML(value) { this.content.textContent = value; }
      })
    },
    ResizeObserver: class { observe() {} },
    matchMedia: () => ({ ...el, matches: false }),
    EasyDanmaku: class {
      setPaused() {}
      update(rows) { this.messages = messages = rows; }
    },
    setTimeout(fn, ms) { timers.set(ms, fn); return ms; },
    clearTimeout(id) { timers.delete(id); },
    async fetch(url) {
      const page = Number(url.searchParams.get('page'));
      calls.push(page);
      const ids = [[1, 2], [2, 3], [4]][page - 1];
      const data = ids.map(objectId => ({ objectId, comment: 'page ' + page }));
      return { ok: true, json: async () => ({ data: { totalPages, data } }) };
    }
  };
  vm.runInNewContext(read('themes/fluid/source/js/comments.js'), context);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [1, 2]);
  assert.deepEqual(Array.from(messages, row => row.id), [1, 2, 3]);
  assert.equal(messages[1].text, 'page 1');
  await timers.get(15000)();
  assert.deepEqual(calls, [1, 2, 1, 3]);
  assert.deepEqual(Array.from(messages, row => row.id), [1, 2, 3, 4]);
  totalPages = 1;
  await timers.get(15000)();
  assert.deepEqual(Array.from(messages, row => row.id), [1, 2]);
});

test('a held bubble lets the lane pass and requeues only when released into another bubble', () => {
  const wall = makeWall(1);
  wall.update([1, 2, 3].map(id => ({ id, width: 200 })));
  const first = wall.active.get(1);
  first.classList = { add(name) { first.retiring = name === 'is-retiring'; } };
  first.hovered = true;
  wall.pump();
  const second = wall.active.get(2);
  assert.ok(second, 'the hovered bubble must not block the lane entrance');
  second.right = 750;
  first.hovered = false;
  first.pointerleave();
  assert.equal(first.fade, undefined);
  wall.pump();
  assert.equal(wall.active.size, 2, 'the resumed bubble still occupies the entrance');
  first.right = 790;
  first.pointerleave();
  assert.equal(first.retiring, true);
  first.fade.onfinish();
  assert.equal(wall.active.has(1), false);
  assert.equal(wall.active.get(2), second);
  assert.deepEqual(Array.from(wall.pending, m => m.id), [1]);
});
