// Codex Pet v2: 8 columns, 9 action rows, then 16 clockwise directions.
window.mountFurina = function (atlas, statusKey, config) {
  'use strict';
  const behavior = config.behavior || {};
  const tips = config.dialogue || {};
  const quietAfter = behavior.quietAfter ?? 90000;
  const host = document.createElement('div');
  host.id = 'furina-pet';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
    <style>
      :host{position:fixed;right:42px;bottom:12px;z-index:990;user-select:none}
      button{border:0;cursor:pointer;padding:0;background:none;color:inherit}
      canvas{display:block;width:144px;height:156px;touch-action:none;cursor:grab}
      canvas:active{cursor:grabbing}
      nav,aside{background:#f6fafff5;color:#20375b;box-shadow:0 4px 20px #12295526;
        border:1px solid #aac7eb80;border-radius:16px;font:13px/1.6 system-ui}
      nav{display:flex;justify-content:center;opacity:0;transition:opacity .2s}
      :host(:hover) nav,nav:focus-within{opacity:1}
      nav button{padding:5px 7px}
      nav button:hover{color:#0963bf}
      aside{position:absolute;bottom:100%;width:210px;box-sizing:border-box;
        padding:11px 14px;white-space:pre-line;overflow-wrap:anywhere;pointer-events:none}
      #wake{position:fixed;width:56px;height:63px;right:0;bottom:24px;
        background:transparent;
        filter:drop-shadow(0 2px 3px #071a4940);animation:peek-right .3s ease-out;
        border-radius:50% 0 0 50%;touch-action:manipulation}
      :host(.left-edge) #wake{left:0;right:auto;
        border-radius:0 50% 50% 0;animation-name:peek-left}
      #wake canvas{width:100%;height:100%;cursor:pointer;touch-action:manipulation}
      #wake:focus-visible{outline:2px solid #5bcafa;outline-offset:-3px}
      @keyframes peek-left{from{transform:translateX(-65%)}70%{transform:translateX(3%)}}
      @keyframes peek-right{from{transform:translateX(65%)}70%{transform:translateX(-3%)}}
      :host(.peeking) section{visibility:hidden;pointer-events:none}
      :host(.peeking){pointer-events:none}
      :host(.peeking) #wake{pointer-events:auto}
      :host(.peeking) nav{visibility:hidden!important}
      [hidden]{display:none!important}
      @media(max-width:767px){
        :host{right:8px;bottom:calc(12px + env(safe-area-inset-bottom));line-height:0;
          padding-bottom:env(safe-area-inset-bottom);-webkit-touch-callout:none;}
        #wake{width:44px;height:50px}
        canvas{width:88px;height:auto;touch-action:auto}
        :host(.reading) canvas{width:80px}
        :host(.quiet) canvas{opacity:.65}
        nav{position:absolute;width:168px;visibility:hidden;pointer-events:none}
        :host(.menu) nav,nav:focus-within{opacity:1;visibility:visible;pointer-events:auto}
        nav button{min-height:44px}
        aside{width:min(185px,90vw);font-size:12px;max-height:35vh;overflow:hidden}
      }
      @media(prefers-reduced-motion:reduce){:host{display:none}}
    </style>
    <aside hidden></aside>
    <section><button title="点一点，或拖动芙宁娜" aria-label="和芙宁娜互动"><canvas width="192" height="208"></canvas></button>
    <nav><button id="roam">停驻</button><button id="quote">聊聊</button><button id="sleep">休息</button></nav></section>
    <button id="wake" hidden title="唤醒芙宁娜" aria-label="唤醒芙宁娜"><canvas width="180" height="202"></canvas></button>`;
  const find = selector => root.querySelector(selector);
  const canvas = find('canvas');
  const ctx = canvas.getContext('2d');
  const bubble = find('aside');
  const controller = new AbortController();
  const listen = (target, type, handler) => target.addEventListener(type, handler, { signal: controller.signal });
  const mobile = matchMedia('(max-width:767px)');
  const media = matchMedia('(prefers-reduced-motion:reduce)');
  let holdTimer, tapTimer, scrollTimer, quietTimer, touch, lastScroll = scrollY;
  const menu = find('nav');
  const storageKey = 'furina:mobile';
  function remember() {
    if (!mobile.matches) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify({
        left: host.offsetLeft < innerWidth / 2, y: host.offsetTop / innerHeight, pinned
      }));
    } catch {}
  }
  function dock() {
    stopTravel();
    const pos = beginMotion();
    const end = pos.x < (pos.right + 4) / 2 ? 4 : pos.right;
    const start = pos.x;
    const then = performance.now();
    moving = true;
    function slide(now) {
      const t = Math.min(1, Math.max(0, now - then) / 240);
      moveTo(end + (start - end) * (1 - t) ** 3, pos.y);
      if (t < 1) travelFrame = requestAnimationFrame(slide);
      else { stopTravel(); remember(); }
    }
    travelFrame = requestAnimationFrame(slide);
  }
  function popup(node) {
    node.style.left = Math.max(6 - host.offsetLeft,
      Math.min(0, innerWidth - host.offsetLeft - node.offsetWidth - 6)) + 'px';
    const below = host.offsetTop < node.offsetHeight + 10;
    node.style.top = below ? '100%' : 'auto';
    node.style.bottom = below ? 'auto' : '100%';
  }
  function closeMenu() { host.classList.remove('menu'); }
  function wakeActivity() {
    if (!mobile.matches) return;
    host.classList.remove('quiet');
    clearTimeout(quietTimer);
    if (!(quietAfter > 0)) return;
    quietTimer = setTimeout(() => {
      if (!drag) host.classList.add('quiet');
    }, quietAfter);
  }
  let sleeping = false;
  try { sleeping = localStorage.getItem(statusKey) === 'sleep'; } catch {}
  let timer, quoteTimer, hideTimer, drag, direction, nextReaction = 0;
  let action = 0, frame = 0, lastMove = 0, lastCopy = -Infinity;
  const active = () => !host.hidden && !sleeping && !document.hidden && !media.matches && host.isConnected;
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

  // Cache layout once per gesture. Translate independently of the scroll-hide transform.
  let motion, flying = false;
  function beginMotion() {
    if (motion) return motion;
    const x = host.offsetLeft, y = host.offsetTop;
    host.style.willChange = 'translate';
    return motion = {x, y, originX:x, originY:y,
      right:innerWidth - host.offsetWidth - 4, floor:innerHeight - host.offsetHeight - 4};
  }
  function moveTo(x, y) {
    const pos = beginMotion();
    pos.x = Math.max(4, Math.min(pos.right, x));
    pos.y = Math.max(4, Math.min(pos.floor, y));
    host.style.translate = (pos.x - pos.originX) + 'px ' + (pos.y - pos.originY) + 'px';
  }
  function commitMotion() {
    if (!motion) return;
    place(motion.x, motion.y);
    motion = null;
    host.style.translate = host.style.willChange = '';
  }

  let moving = false, pinned = false, travelFrame, roamTimer;
  function stopTravel() {
    cancelAnimationFrame(travelFrame);
    commitMotion();
    flying = false;
    if (moving) {
      moving = false;
      play(0);
    }
  }

  function travel(vx, vy, distance) {
    const {right, floor, x:startX, y:startY} = beginMotion();
    let x = startX, y = startY;
    moving = true;
    flying = distance == null;
    let previous = performance.now();
    let grounded = false;
    play(vx < 0 ? 2 : 1);
    function advance(now) {
      let remaining = Math.min(0.064, Math.max(0, now - previous) / 1000);
      previous = now;
      // Short substeps keep collisions consistent even when the browser drops a frame.
      while (remaining > 0) {
        const dt = Math.min(remaining, 1 / 240);
        remaining -= dt;
        if (!flying) {
          const step = Math.min(distance, Math.abs(vx) * dt);
          x += Math.sign(vx) * step;
          distance -= step;
          continue;
        }
        const friction = grounded ? 7 : 1.35;
        const decay = Math.exp(-friction * dt);
        x += vx * (1 - decay) / friction;
        vx *= decay;
        if (x < 4 || x > right) {
          x = x < 4 ? 4 + (4 - x) * 0.54 : right - (x - right) * 0.54;
          vx *= -0.54;
          play(vx < 0 ? 2 : 1);
        }
        if (grounded) continue;
        y += vy * dt + 900 * dt * dt;
        vy += 1800 * dt;
        if (y < 4) { y = 4; vy = Math.abs(vy) * 0.42; }
        if (y >= floor) {
          y = floor;
          grounded = vy < 160;
          vy = grounded ? 0 : -vy * 0.36;
        }
      }
      moveTo(x, y);
      if (flying ? grounded && Math.abs(vx) < 12 : distance <= 0) {
        if (flying && mobile.matches) dock();
        else stopTravel();
        return;
      }
      travelFrame = requestAnimationFrame(advance);
    }
    travelFrame = requestAnimationFrame(advance);
  }

  function wander() {
    roamTimer = setTimeout(wander, 9000 + Math.random() * 12000);
    if (scrollTimer || !active() || pinned || drag || moving || action || !bubble.hidden ||
        host.classList.contains('menu') || host.classList.contains('quiet') || touch || (!mobile.matches && host.matches(':hover')) || root.activeElement?.matches(':focus-visible')) return;
    const x = host.offsetLeft;
    const width = host.offsetWidth;
    const article = document.querySelector('.post-content') || document.querySelector('#board');
    const rect = article && article.getBoundingClientRect();
    const reading = rect && rect.top < innerHeight - 100 && rect.bottom > 0;
    let left = 12, right = innerWidth - width - 44;
    if (mobile.matches) {
      if (reading) { dock(); return; }
      const dx = x < innerWidth / 2 ? (x < 30 ? 52 : 4 - x) : (x > innerWidth - width - 30 ? -52 : innerWidth - width - 4 - x);
      travel(Math.sign(dx) * 64, 0, Math.abs(dx));
      return;
    }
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
      const row = Math.random() < 0.5 ? 6 : 8;
      play(row);
      if (row === 8 && Math.random() < 0.25) speak('review');
    } else {
      travel(Math.sign(delta) * 104, 0, Math.abs(delta));
    }
  }
  find('#roam').onclick = () => {
    pinned = !pinned;
    remember();
    stopTravel();
    find('#roam').textContent = pinned ? '漫游' : '停驻';
  };
  host.addEventListener('pointerenter', () => { if (!drag && !flying && !mobile.matches) stopTravel(); });

  function track(e) {
    if (!active()) return;
    if (drag) {
      if (drag.id !== e.pointerId) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
      drag.moved = true;
      const samples = drag.samples ||= [{x:drag.x, y:drag.y, t:drag.time}];
      samples.push({x:e.clientX, y:e.clientY, t:e.timeStamp});
      while (samples.length > 1 && e.timeStamp - samples[0].t > 85) samples.shift();
      const dx = e.clientX - samples[0].x;
      if (Math.abs(dx) > 4 && action !== (dx < 0 ? 2 : 1)) play(dx < 0 ? 2 : 1);
      moveTo(e.clientX - drag.dx, e.clientY - drag.dy);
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
  }
  listen(window, 'pointermove', e => {
    if (e.pointerType !== 'touch' || !touch) track(e);
  });
  listen(window, 'pointerdown', e => {
    if (!mobile.matches || !active()) return;
    wakeActivity();
    if (!e.composedPath().includes(menu)) closeMenu();
    if (e.pointerType === 'touch' && e.target !== host) track(e);
  });
  // Leave the browser in charge of scrolling until a stationary long press.
  canvas.addEventListener('touchstart', e => {
    if (!mobile.matches || !active()) return;
    if (e.touches.length !== 1) { cancelTouch(); return; }
    stopTravel();
    bubble.hidden = true;
    const t = e.touches[0];
    touch = { x:t.clientX, y:t.clientY, last:t.clientX, lastY:t.clientY,
      dx:t.clientX-host.offsetLeft, dy:t.clientY-host.offsetTop, time:e.timeStamp };
    holdTimer = setTimeout(() => {
      direction = null;
      drag = touch;
      host.classList.add('menu');
      popup(menu);
    }, 380);
  }, { passive:true });
  canvas.addEventListener('touchmove', e => {
    if (!touch) return;
    const t = e.touches[0];
    if (!drag) {
      if (Math.hypot(t.clientX-touch.x,t.clientY-touch.y)>7) cancelTouch();
      return;
    }
    if (behavior.draggable === false) return;
    if (!e.cancelable) { cancelTouch(); return; }
    e.preventDefault();
    if (!drag.moved && Math.hypot(t.clientX-touch.x,t.clientY-touch.y)<5) return;
    closeMenu();
    track({clientX:t.clientX, clientY:t.clientY, timeStamp:e.timeStamp});
  }, { passive:false });
  function cancelTouch() {
    clearTimeout(holdTimer);
    if (touch && drag) { commitMotion(); drag = null; closeMenu(); play(0); }
    touch = null;
  }
  canvas.ontouchcancel = cancelTouch;
  canvas.oncontextmenu = e => { if (mobile.matches) e.preventDefault(); };
  canvas.addEventListener('touchend', e => {
    if (!touch) return;
    if (e.cancelable) e.preventDefault();
    clearTimeout(holdTimer);
    touch = null;
    if (!drag) {
      if (tapTimer) {
        clearTimeout(tapTimer);
        tapTimer = null;
        react(6);
      } else {
        tapTimer = setTimeout(() => { tapTimer = null; react(4); }, 260);
      }
      return;
    }
    if (drag.moved) {
      canvas.onpointerup(e);
      suppressClick = false;
      if (!moving) dock();
    }
    drag = null;
  }, { passive:false });
  menu.addEventListener('click', closeMenu);
  function readingMode() {
    const rect = document.querySelector('.post-content')?.getBoundingClientRect();
    host.classList.toggle('reading', !!rect && rect.top < innerHeight && rect.bottom > 0);
  }
  // Keep the full-size layout in place so returning from the edge never loses the drag position.
  // Blog atlas extension: wave row columns 4–7 hold left/right open and closed eyes.
  const portrait = find('#wake canvas').getContext('2d');
  let blinkTimer;
  function blink(left, closed = false) {
    const col = (left ? 4 : 6) + Number(closed);
    portrait.clearRect(0, 0, 180, 202);
    portrait.drawImage(atlas, col * 192 + 6, 627, 180, 202, 0, 0, 180, 202);
    if (!document.hidden && !media.matches) {
      blinkTimer = setTimeout(() => blink(left, !closed), closed ? 150 : 2300 + Math.random() * 1800);
    }
  }
  function peek(show) {
    clearTimeout(blinkTimer);
    const wake = find('#wake');
    if (show) {
      const left = host.offsetLeft + host.offsetWidth / 2 < innerWidth / 2;
      host.classList.toggle('left-edge', left);
      blink(left);
      const height = mobile.matches ? 50 : 63;
      const center = host.offsetTop + host.offsetHeight / 2;
      wake.style.top = Math.max(4, Math.min(innerHeight - height - 12, center - height / 2)) + 'px';
    }
    host.classList.toggle('peeking', show);
    wake.hidden = !show;
  }

  function returnFromEdge() {
    clearTimeout(scrollTimer);
    scrollTimer = null;
    peek(false);
    readingMode();
    if (behavior.roam !== false && !pinned) dock();
  }

  listen(window, 'scroll', () => {
    if (!mobile.matches || !active() || drag) return;
    const delta = Math.abs(scrollY - lastScroll);
    lastScroll = scrollY;
    if (delta < 12 && !scrollTimer) { readingMode(); return; }
    stopTravel();
    closeMenu();
    bubble.hidden = true;
    if (!scrollTimer) peek(true);
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(returnFromEdge, 550);
  });
  canvas.onpointerdown = e => {
    if (behavior.draggable === false || e.button || drag || e.pointerType === 'touch') return;
    stopTravel();
    canvas.setPointerCapture(e.pointerId);
    direction = null;
    bubble.hidden = true;
    drag = { time:e.timeStamp, lastY:e.clientY, id:e.pointerId, x:e.clientX, last:e.clientX, y:e.clientY,
      dx:e.clientX-host.offsetLeft, dy:e.clientY-host.offsetTop };
  };
  canvas.onlostpointercapture = () => {
    if (touch) return;
    if (drag && drag.moved && !moving) { commitMotion(); play(0); }
    drag = null;
  };
  canvas.parentElement.onclick = e => {
    if (e.detail && suppressClick) { suppressClick = false; return; }
    react([4,6,3,5][nextReaction++ % 4]);
  };
  let suppressClick = false;
  canvas.onpointerup = e => {
    suppressClick = !!drag?.moved;
    if (!suppressClick) return;
    const samples = drag.samples;
    const first = samples[0], last = samples[samples.length - 1];
    const elapsed = last.t - first.t;
    const pause = Math.max(0, e.timeStamp - last.t);
    if (!pinned && elapsed >= 8 && pause < 100) {
      const rate = 1000 / elapsed * Math.min(1, (100 - pause) / 75);
      const vx = (last.x - first.x) * rate, vy = (last.y - first.y) * rate;
      const speed = Math.hypot(vx, vy);
      if (speed > 300) {
        const scale = Math.min(1, 1850 / speed) * Math.min(1, (speed - 300) / 200);
        travel(vx * scale, vy * scale);
        return;
      }
    }
    commitMotion();
  };
  listen(document, 'copy', () => {
    if (active() && !drag && !moving && performance.now() - lastCopy > 1500) {
      lastCopy = performance.now();
      react(7);
    }
  });
  listen(window, 'resize', () => {
    closeMenu();
    bubble.hidden = true;
    stopTravel();
    if (host.style.left) place(host.offsetLeft, host.offsetTop);
    if (sleeping || scrollTimer) peek(true);
  });

  // Original lines grouped by scene. Draw without replacement within each scene.
  const lines = {
    chat: [
      '嘘，听见了吗？枫丹的雨正好落在第三拍上。',
      '今天的茶会只请了两位。你，我。海薇玛夫人算主办方。',
      '我把最好的一块蛋糕留给你了。唔……草莓原本就只有半颗。',
      '看见我的帽子了吗？刚才谢幕时，它比我多鞠了一躬。',
      '你读得这么入神，害我也想知道下一段写了什么。',
      '在欧庇克莱歌剧院，连停顿都得排练。比如现在……好，轮到你鼓掌了！',
      '乌瑟勋爵说这儿太安静。可我觉得，有人陪着看书就很好。',
      '今天不演大明星了。往旁边挪一点，让我也看看。',
      '要是让谢贝蕾妲小姐翻页，这本书大概要换成防水的。',
      '散场后别急着走。空荡荡的剧场里，唱给一个人听也很不错。'
    ],
    wave: ['前排那位观众，没错，就是你！这里给你留了座。','小声点，我是偷偷溜出来陪你读书的。'],
    jump: ['锵锵！这次落地，裙摆一丝都没乱！','再高一点，就能碰到舞台上那盏星星灯了。'],
    gift: ['给你的。回去再拆，奶油可经不起这么晃！','打开看看？是明晚首演的票。第一排，正中间！','这枚小小的勋章，颁给一直陪我到散场的人。'],
    cry: ['呜……我刚把最后一口蛋糕让出去了。','等、等一下！这场哭戏还没喊停吗？'],
    copy: ['台词抄好啦。接下来，换你上台试试？','这一段我记下了，排练的时候可别漏掉！','嘘，提词本藏在这里，别让观众发现。'],
    review: ['让我瞧瞧……这个逗号后面，得留半拍才够精彩。','拿近一点。咦，这段我居然一口气读完了！'],
    wake: ['谁说我睡着了？我只是在等第二幕的灯光。','幕布拉开了吗？快，帮我看看帽子戴正了没有！']
  };
  const bags = new Map();
  function speak(scene) {
    if (tips.enabled === false || !active() || drag || moving || scrollTimer ||
        host.classList.contains('menu') || host.classList.contains('quiet')) return;
    const pool = lines[scene];
    let bag = bags.get(scene);
    if (!bag?.length) {
      bag = pool.slice();
      bags.set(scene, bag);
    }
    const choices = bag.filter(line => line !== bubble.textContent);
    const line = choices[Math.floor(Math.random() * choices.length)] || bag[0];
    bag.splice(bag.indexOf(line), 1);
    bubble.textContent = line;
    bubble.style.right = host.offsetLeft < 70 ? 'auto' : '0';
    bubble.style.top = host.offsetTop < 150 ? '100%' : 'auto';
    bubble.style.bottom = host.offsetTop < 150 ? 'auto' : '100%';
    bubble.hidden = false;
    if (mobile.matches) popup(bubble);
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { bubble.hidden = true; }, 6500);
  }

  function react(row) {
    play(row);
    speak({3:'wave', 4:'jump', 5:'cry', 6:'gift', 7:'copy', 8:'review'}[row]);
  }

  function chat() {
    if (!action && !moving && !drag) play(3);
    speak('chat');
  }
  function pause() {
    [holdTimer,tapTimer,scrollTimer,quietTimer].forEach(clearTimeout);
    touch = tapTimer = scrollTimer = null;
    peek(false);
    closeMenu();
    clearTimeout(timer);
    clearTimeout(hideTimer);
    commitMotion();
    flying = false;
    clearInterval(quoteTimer);
    clearTimeout(roamTimer);
    cancelAnimationFrame(travelFrame);
    moving = false;
    bubble.hidden = true;
    drag = direction = null;
  }
  function refresh() {
    pause();
    host.hidden = config.mobile === false && mobile.matches;
    if (host.hidden) return;
    host.classList.remove('quiet');
    if (sleeping) peek(true);
    if (!active()) return;
    if (host.style.left) place(host.offsetLeft, host.offsetTop);
    if (mobile.matches) {
      readingMode();
      wakeActivity();
      let saved;
      try { saved = JSON.parse(localStorage.getItem(storageKey)); } catch {}
      if (saved && Number.isFinite(saved.y)) {
        pinned = !!saved.pinned;
        find('#roam').textContent = pinned ? '漫游' : '停驻';
        place(saved.left ? 4 : innerWidth, saved.y * innerHeight);
      }
    }
    play(3);
    if (behavior.roam !== false) roamTimer = setTimeout(wander, 5000);
    if (tips.enabled !== false) quoteTimer = setInterval(() => { if (bubble.hidden && !action) chat(); }, tips.interval > 0 ? tips.interval : 60000);
  }
  function sleep(value) {
    sleeping = value;
    try { localStorage.setItem(statusKey, value ? 'sleep' : 'active'); } catch {}
    refresh();
  }
  find('#roam').hidden = behavior.roam === false;
  find('#quote').hidden = tips.enabled === false;
  find('#quote').onclick = () => { closeMenu(); wakeActivity(); chat(); };
  find('#sleep').onclick = () => sleep(true);
  find('#wake').onclick = () => {
    if (sleeping) sleep(false);
    else {
      clearTimeout(scrollTimer);
      scrollTimer = null;
      peek(false);
      wakeActivity();
      play(3);
    }
    speak('wake');
  };
  listen(document, 'visibilitychange', refresh);
  listen(media, 'change', refresh);
  listen(mobile, 'change', refresh);
  listen(window, 'storage', e => {
    if (e.key === statusKey) { sleeping = e.newValue === 'sleep'; refresh(); }
  });
  document.body.appendChild(host);
  refresh();
  return { destroy() { pause(); controller.abort(); host.remove(); } };
};
