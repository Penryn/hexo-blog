// Codex Pet v2: 8 columns, 9 action rows, then 16 clockwise directions.
window.mountFurina = function (atlas, statusKey, tips) {
  'use strict';
  const host = document.createElement('div');
  host.id = 'furina-pet';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
    <style>
      :host{position:fixed;right:42px;bottom:12px;z-index:990;user-select:none}
      button{border:0;cursor:pointer;padding:0;background:none;color:inherit}
      canvas{display:block;width:144px;height:156px;touch-action:none;cursor:grab}
      canvas:active{cursor:grabbing}
      nav,aside,#wake{background:#f6fafff5;color:#20375b;box-shadow:0 4px 20px #12295526;
        border:1px solid #aac7eb80;border-radius:16px;font:13px/1.6 system-ui}
      nav{display:flex;justify-content:center;opacity:0;transition:opacity .2s}
      :host(:hover) nav,nav:focus-within{opacity:1}
      nav button,#wake{padding:5px 7px}
      nav button:hover{color:#0963bf}
      aside{position:absolute;bottom:100%;width:210px;box-sizing:border-box;
        padding:11px 14px;white-space:pre-line;overflow-wrap:anywhere;pointer-events:none}
      [hidden]{display:none!important}
      @media(max-width:767px),(prefers-reduced-motion:reduce){:host{display:none}}
    </style>
    <aside hidden></aside>
    <section><button title="点一点，或拖动芙宁娜" aria-label="和芙宁娜互动"><canvas width="192" height="208"></canvas></button>
    <nav><button id="roam">停驻</button><button id="quote">下一句</button><button id="sleep">休息</button></nav></section>
    <button id="wake" hidden>唤醒芙宁娜</button>`;
  const find = selector => root.querySelector(selector);
  const canvas = find('canvas');
  const ctx = canvas.getContext('2d');
  const bubble = find('aside');
  const controller = new AbortController();
  const listen = (target, type, handler) => target.addEventListener(type, handler, { signal: controller.signal });
  const media = matchMedia('(max-width:767px), (prefers-reduced-motion:reduce)');
  let sleeping = false;
  try { sleeping = localStorage.getItem(statusKey) === 'sleep'; } catch {}
  let timer, quoteTimer, hideTimer, drag, direction, nextReaction = 0;
  let action = 0, frame = 0, lastMove = 0, lastCopy = 0;
  const active = () => !sleeping && !document.hidden && !media.matches && host.isConnected;
  const lengths = [6,8,8,4,5,8,6,6,6];
  const delays = [160,85,85,170,125,165,230,145,210];

  function draw(row, col) {
    ctx.clearRect(0, 0, 192, 208);
    ctx.drawImage(atlas, col * 192, row * 208, 192, 208, 0, 0, 192, 208);
  }

  // Only schedule the next frame. Hold a gaze without a continuous render loop.
  function tick() {
    if (!active()) return;
    if (!action && direction != null && performance.now() - lastMove < 1700) {
      draw(9 + Math.floor(direction / 8), direction % 8);
      timer = setTimeout(tick, 1700 - (performance.now() - lastMove) + 1);
      return;
    }
    draw(action, frame);
    let delay = delays[action];
    if (!action && !frame) delay = 1800 + Math.random() * 2700;
    if (++frame === lengths[action]) {
      frame = 0;
      if (!drag && !moving) action = 0;
    }
    timer = setTimeout(tick, delay);
  }

  function play(row) {
    clearTimeout(timer);
    action = row;
    frame = 0;
    tick();
  }

  function place(x, y) {
    host.style.left = Math.max(4, Math.min(innerWidth - host.offsetWidth - 4, x)) + 'px';
    host.style.top = Math.max(4, Math.min(innerHeight - host.offsetHeight - 4, y)) + 'px';
    host.style.bottom = host.style.right = 'auto';
  }

  let moving = false, pinned = false, travelFrame, roamTimer;
  function stopTravel() {
    cancelAnimationFrame(travelFrame);
    if (moving) {
      moving = false;
      play(0);
    }
  }

  // Both walks and throws use viewport coordinates, independent of scroll position.
  function travel(vx, vy, distance) {
    stopTravel();
    moving = true;
    let x = host.offsetLeft, y = host.offsetTop;
    const right = innerWidth - host.offsetWidth - 4;
    const floor = innerHeight - host.offsetHeight - 4;
    const throwing = distance == null;
    let previous = performance.now();
    play(vx < 0 ? 2 : 1);
    function advance(now) {
      const dt = Math.min(0.05, (now - previous) / 1000);
      previous = now;
      x += vx * dt;
      if (throwing) {
        vy += 1700 * dt;
        y += vy * dt;
        if (x < 4 || x > right) {
          vx *= -0.56;
          x = Math.max(4, Math.min(right, x));
          play(vx < 0 ? 2 : 1);
        }
        if (y < 4) { y = 4; vy = Math.abs(vy) * 0.5; }
        if (y >= floor) {
          y = floor;
          vy = Math.abs(vy) < 150 ? 0 : -vy * 0.38;
        }
        vx *= Math.exp(-2.6 * dt);
      } else {
        distance -= Math.abs(vx) * dt;
      }
      place(x, y);
      if (throwing ? y === floor && !vy && Math.abs(vx) < 30 : distance <= 0) {
        stopTravel();
        return;
      }
      travelFrame = requestAnimationFrame(advance);
    }
    travelFrame = requestAnimationFrame(advance);
  }

  function wander() {
    roamTimer = setTimeout(wander, 9000 + Math.random() * 12000);
    if (!active() || pinned || drag || moving || action || !bubble.hidden ||
        host.matches(':hover') || root.activeElement?.matches(':focus-visible')) return;
    const x = host.offsetLeft;
    const width = host.offsetWidth;
    const article = document.querySelector('.post-content') || document.querySelector('#board');
    const rect = article && article.getBoundingClientRect();
    const reading = rect && rect.top < innerHeight - 100 && rect.bottom > 0;
    let left = 12, right = innerWidth - width - 44;
    if (reading) {
      if (x + width / 2 < innerWidth / 2) right = rect.left - width - 6;
      else left = rect.right + 6;
      if (left > right) {
        // Narrow margins: stay near the edge rather than crossing text.
        const edge = x < innerWidth / 2 ? 4 : innerWidth - width - 4;
        left = right = edge;
      }
    }
    const target = left + Math.random() * (right - left);
    const delta = Math.max(-360, Math.min(360, target - x));
    if (Math.abs(delta) < 32 || (x >= left && x <= right && Math.random() < 0.28)) {
      play(Math.random() < 0.5 ? 6 : 8);
    } else {
      travel(Math.sign(delta) * 104, 0, Math.abs(delta));
    }
  }
  find('#roam').onclick = () => {
    pinned = !pinned;
    stopTravel();
    find('#roam').textContent = pinned ? '漫游' : '停驻';
  };
  host.addEventListener('pointerenter', () => { if (!drag) stopTravel(); });

  listen(window, 'pointermove', e => {
    if (!active() || e.pointerType === 'touch') return;
    if (drag) {
      if (drag.id !== e.pointerId) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
      drag.moved = true;
      const row = e.clientX < drag.last ? 2 : 1;
      if (drag.last !== e.clientX && row !== action) play(row);
      const dt = Math.max(8, e.timeStamp - drag.time);
      drag.vx = (e.clientX - drag.last) * 1000 / dt;
      drag.vy = (e.clientY - drag.lastY) * 1000 / dt;
      drag.time = e.timeStamp;
      drag.lastY = e.clientY;
      drag.last = e.clientX;
      place(e.clientX - drag.dx, e.clientY - drag.dy);
      return;
    }
    if (moving) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left - rect.width / 2;
    const y = e.clientY - rect.top - rect.height * 0.56;
    const next = Math.hypot(x,y) < 22 ? null : (Math.round(Math.atan2(x,-y) * 8 / Math.PI) + 16) % 16;
    const changed = next !== direction || performance.now() - lastMove >= 1700;
    direction = next;
    lastMove = performance.now();
    if (!action && changed) play(0);
  });
  canvas.onpointerdown = e => {
    if (e.button || drag || e.pointerType === 'touch') return;
    stopTravel();
    canvas.setPointerCapture(e.pointerId);
    direction = null;
    bubble.hidden = true;
    drag = { time:e.timeStamp, lastY:e.clientY, id:e.pointerId, x:e.clientX, last:e.clientX, y:e.clientY,
      dx:e.clientX-host.offsetLeft, dy:e.clientY-host.offsetTop };
  };
  canvas.onlostpointercapture = () => {
    if (drag && drag.moved && !moving) play(4);
    drag = null;
  };
  canvas.parentElement.onclick = e => {
    if (e.detail && suppressClick) { suppressClick = false; return; }
    play([4,6,3,5][nextReaction++ % 4]);
  };
  let suppressClick = false;
  canvas.onpointerup = e => {
    suppressClick = !!drag?.moved;
    if (!suppressClick || pinned || e.timeStamp - drag.time > 90) return;
    const speed = Math.hypot(drag.vx, drag.vy);
    if (speed > 450) {
      const scale = Math.min(1, 1500 / speed);
      travel(drag.vx * scale, drag.vy * scale);
    }
  };
  listen(document, 'copy', () => {
    if (active() && !drag && !moving && performance.now() - lastCopy > 1500) {
      lastCopy = performance.now();
      play(7);
    }
  });
  listen(window, 'resize', () => {
    stopTravel();
    if (host.style.left) place(host.offsetLeft, host.offsetTop);
  });

  async function quote() {
    if (!active() || drag || moving) return;
    const hook = window.Live2DHookRegistry?.resolveOptionHook(tips.messageHook);
    let text;
    try { if (hook) text = await hook(); } catch {}
    if (!active() || drag || moving) return;
    bubble.textContent = text || tips.fallbackMessages?.[0] || '下一场演出就要开始啦！';
    bubble.style.right = host.offsetLeft < 70 ? 'auto' : '0';
    bubble.style.top = host.offsetTop < 150 ? '100%' : 'auto';
    bubble.style.bottom = host.offsetTop < 150 ? 'auto' : '100%';
    bubble.hidden = false;
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { bubble.hidden = true; }, 6500);
    if (!action) play(8);
  }
  function pause() {
    clearTimeout(timer);
    clearTimeout(hideTimer);
    clearInterval(quoteTimer);
    clearTimeout(roamTimer);
    cancelAnimationFrame(travelFrame);
    moving = false;
    bubble.hidden = true;
    drag = direction = null;
  }
  function refresh() {
    pause();
    find('section').hidden = sleeping;
    find('#wake').hidden = !sleeping;
    if (!active()) return;
    if (host.style.left) place(host.offsetLeft, host.offsetTop);
    play(3);
    roamTimer = setTimeout(wander, 5000);
    quoteTimer = setInterval(quote, tips.interval || 60000);
  }
  function sleep(value) {
    sleeping = value;
    try { localStorage.setItem(statusKey, value ? 'sleep' : 'active'); } catch {}
    refresh();
  }
  find('#quote').onclick = quote;
  find('#sleep').onclick = () => sleep(true);
  find('#wake').onclick = () => sleep(false);
  listen(document, 'visibilitychange', refresh);
  listen(media, 'change', refresh);
  listen(window, 'storage', e => {
    if (e.key === statusKey) { sleeping = e.newValue === 'sleep'; refresh(); }
  });
  document.body.appendChild(host);
  refresh();
  return { destroy() { pause(); controller.abort(); host.remove(); } };
};
