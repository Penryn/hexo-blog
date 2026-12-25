/* global EasyDanmaku */
(() => {
  const config = window.danmakuConfig;
  const toolbar = document.querySelector('.danmu-toolbar');
  if (!config || !toolbar) return;

  const container = document.getElementById('danmu');
  const play = toolbar.querySelector('.danmu-play');
  const toggle = toolbar.querySelector('.danmu-toggle');
  const status = toolbar.querySelector('[role=status]');
  const welcome = status.textContent;
  const board = document.getElementById('board');
  function alignBoard() {
    const rect = board.getBoundingClientRect();
    const offset = container.offsetTop;
    container.style.setProperty('--top', rect.top - offset + 'px');
    container.style.setProperty('--bottom', rect.bottom - offset + 'px');
    container.style.setProperty('--left', rect.left + 'px');
    container.style.setProperty('--right', rect.right + 'px');
  }
  alignBoard();
  new ResizeObserver(alignBoard).observe(board);
  window.addEventListener('scroll', alignBoard, { passive: true });
  window.addEventListener('resize', alignBoard);
  const danmu = new EasyDanmaku(container, config);
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const endpoint = new URL('api/comment', config.serverURL.replace(/\/?$/, '/'));
  endpoint.search = new URLSearchParams({
    path: config.page, page: 1, pageSize: 100, sortBy: 'insertedAt_desc'
  });

  // Use an inert template to read Waline markup. Only plain text reaches the wall.
  function formatComment(html) {
    const template = document.createElement('template');
    template.innerHTML = html;
    const content = template.content;
    content.querySelectorAll('script,style').forEach(el => el.remove());
    content.querySelectorAll('pre').forEach(el => el.replaceWith('[代码块]'));
    content.querySelectorAll('img').forEach(el => el.replaceWith(el.alt || '[图片]'));
    content.querySelectorAll('br,p,li').forEach(el => el.after(' '));
    return content.textContent.replace(/\s+/g, ' ').trim();
  }

  function parseComments(response) {
    const rows = [response, response?.data, response?.data?.data, response?.comments].find(Array.isArray);
    if (!rows || response.errno) throw new Error('Invalid comment response');
    const unique = new Map();
    for (const row of rows) {
      if (!row || (row.status && row.status !== 'approved')) continue;
      const text = formatComment(row.comment || row.content || '');
      if (!text) continue;
      const nick = String(row.nick || row.nickname || '').trim() || '匿名';
      const avatar = /^https:\/\//i.test(row.avatar) ? row.avatar : '';
      const id = row.objectId || JSON.stringify([nick, text]);
      unique.set(id, { id, nick, text, avatar, tone: unique.size % 4 });
    }
    return [...unique.values()];
  }

  let paused = motion.matches;
  let hidden = false;
  let timer;
  let request;
  let delay = 15000;
  try { hidden = localStorage.getItem('danmu-hidden') === 'true'; } catch {}

  async function refresh() {
    const controller = new AbortController();
    request = controller;
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(endpoint, { signal: controller.signal });
      if (!response.ok) throw new Error('Failed to load comments');
      const messages = parseComments(await response.json());
      if (request !== controller) return;
      danmu.update(messages);
      play.disabled = !messages.length;
      status.textContent = messages.length ? welcome : '还没有留言，来写第一条吧！';
      delay = 15000;
    } catch {
      if (request !== controller) return;
      if (!danmu.messages.length) status.textContent = '弹幕暂时加载失败，稍后自动重试';
      delay = Math.min(delay * 2, 60000);
    } finally {
      clearTimeout(timeout);
      if (request === controller) {
        request = null;
        if (!paused || !danmu.messages.length) timer = setTimeout(refresh, delay);
      }
    }
  }

  function sync() {
    const inactive = hidden || document.hidden;
    container.classList.toggle('is-hidden', inactive);
    danmu.setPaused(paused || inactive);
    play.classList.toggle('is-paused', paused);
    play.querySelector('span').textContent = paused ? '播放' : '暂停';
    play.hidden = hidden;
    toggle.setAttribute('aria-expanded', String(!hidden));
    toggle.querySelector('span').textContent = hidden ? '显示弹幕' : '隐藏弹幕';

    clearTimeout(timer);
    if (inactive || (paused && danmu.messages.length)) {
      request?.abort();
      request = null;
    } else if (!request) {
      refresh();
    }
  }

  play.addEventListener('click', () => {
    paused = !paused;
    sync();
  });
  toggle.addEventListener('click', () => {
    hidden = !hidden;
    try { localStorage.setItem('danmu-hidden', String(hidden)); } catch {}
    sync();
  });
  motion.addEventListener('change', () => {
    paused = motion.matches;
    sync();
  });
  document.addEventListener('visibilitychange', sync);
  toolbar.hidden = false;
  sync();
})();
