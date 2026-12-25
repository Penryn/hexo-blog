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

function makeWall(line = 10) {
  const container = {
    clientWidth: 1200, clientHeight: 720,
    getBoundingClientRect() { return { top: 64, height: this.clientHeight }; },
    classList: { toggle() {} },
    replaceChildren(...rows) { this.rows = rows; }
  };
  const context = {
    document: {
      createElement: () => ({ append(item) { this.lastElementChild = item; } }),
      querySelectorAll: () => [{ top: 140, bottom: 205, height: 65 }, { top: 460, bottom: 780, height: 320 }].map(rect => ({ getBoundingClientRect: () => rect }))
    },
    ResizeObserver: class { observe() {} },
    setTimeout() {}, clearTimeout() {}
  };
  const Wall = vm.runInNewContext(read('themes/fluid/source/js/comment.js') + '\nEasyDanmaku', context);
  const wall = new Wall(container, { line, speed: 20, loop: true });
  wall.createItem = ({ width }) => ({
    offsetWidth: width, style: {}, right: 1200,
    getBoundingClientRect() { return { right: this.right }; },
    addEventListener(type, listener) { this[type] = listener; },
    remove() { this.right = 0; }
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
