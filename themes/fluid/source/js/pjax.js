/* global Fluid */
(() => {
  'use strict';
  if (!window.fetch || !window.AbortController || !history.pushState) return;

  const routes = /^\/(?:$|page\/\d+\/|(?:archives|categories|tags)\/(?:.*\/)?|20\d\d\/\d\d\/\d\d\/[^/]+\/)$/;
  const metadata = 'link[rel="canonical"],meta[name="description"],meta[name="keywords"],meta[name="robots"],meta[property^="og:"],meta[property^="article:"],meta[name^="twitter:"],script[type="application/ld+json"],style[data-banner]';
  const version = document.currentScript.src;
  const positions = new Map();
  let current = location.pathname + location.search;
  let key = history.state?.fluidKey || Date.now();
  let pending;
  history.replaceState({ ...history.state, fluidKey: key }, '');
  // The browser still owns scrolling for same-document anchor entries.
  window.addEventListener('pagehide', () => {
    pending?.abort();
    pending = null;
    document.querySelector('main').removeAttribute('aria-busy');
  });

  function savePosition() {
    positions.set(key, window.scrollY);
    if (positions.size > 100) positions.delete(positions.keys().next().value);
  }

  function loadStyles(next, signal) {
    const links = next.head.querySelectorAll('link[rel="stylesheet"],link[as="style"]');
    return Promise.all(Array.from(links, source => {
      const url = new URL(source.getAttribute('href'), location.origin);
      if (url.origin !== location.origin || !/^\/(css|lib)\//.test(url.pathname)) return;
      if (Array.from(document.head.querySelectorAll('link[rel="stylesheet"],link[as="style"]')).some(link => link.href === url.href) ||
          document.querySelector('style[data-source="' + CSS.escape(url.pathname.slice(1)) + '"]') ||
          (source.id && document.getElementById(source.id))) return;

      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = url.href;
      if (source.id) link.id = source.id;
      const done = new Promise((resolve, reject) => {
        link.onload = resolve;
        link.onerror = reject;
        signal.addEventListener('abort', () => { link.remove(); reject(); }, { once: true });
      });
      // Markdown defaults must precede the theme's overrides.
      const base = document.head.querySelector('style[data-source="css/main.css"],link[href^="/css/main.css"]');
      if (url.pathname.startsWith('/lib/') && base) base.before(link);
      else document.head.append(link);
      return done;
    }));
  }

  function mount(next, url, back) {
    Fluid.page.abort();
    Fluid.page = new AbortController();
    Fluid.events._refreshCallbacks = [];
    window.tocbot?.destroy();
    Fluid.typed?.destroy?.();
    Fluid.typed = null;
    document.querySelectorAll('dialog.code-view').forEach(node => node.remove());

    if (!back) {
      savePosition();
      key = Date.now();
      history.pushState({ fluidKey: key }, '', url);
    } else {
      key = history.state?.fluidKey || Date.now();
    }
    current = url.pathname + url.search;
    document.title = next.title;
    document.head.querySelectorAll(metadata).forEach(node => node.remove());
    document.head.append(...next.head.querySelectorAll(metadata));

    const main = next.querySelector('main');
    const search = document.getElementById('modalSearch');
    if (search) main.querySelector('#modalSearch')?.replaceWith(search);
    document.querySelector('.header-inner').style.height = next.querySelector('.header-inner').style.height;
    document.getElementById('banner').replaceWith(next.getElementById('banner'));
    document.querySelector('main').replaceWith(main);
    const dark = document.documentElement.dataset.userColorScheme === 'dark';
    for (const id of ['highlight-css', 'highlight-css-dark']) {
      const link = document.getElementById(id);
      if (link) link.disabled = id.endsWith('-dark') !== dark;
    }

    Fluid.boot.mountPage();
    const subtitle = document.querySelector('#subtitle[data-typed-text]');
    if (subtitle) Fluid.plugins.typing(subtitle.dataset.typedText);
    for (const image of main.querySelectorAll('img[lazyload]')) {
      image.loading = 'lazy';
      image.removeAttribute('srcset');
      image.removeAttribute('lazyload');
    }
    if (main.querySelector('.post-content')) {
      const progress = next.querySelector('script[src^="/js/reading-progress.js"]');
      if (Fluid.mountProgress) Fluid.mountProgress();
      else if (progress) Fluid.utils.createScript(progress.getAttribute('src'));
    }
    document.dispatchEvent(new Event('fluid:page'));
    main.tabIndex = -1;
    main.focus({ preventScroll: true });
    let anchor;
    if (url.hash) {
      try { anchor = document.getElementById(decodeURIComponent(url.hash.slice(1))); }
      catch { anchor = null; }
    }
    if (anchor && !(back && positions.has(key))) anchor.scrollIntoView();
    else window.scrollTo({ top: back ? positions.get(key) || 0 : 0, behavior: 'instant' });
  }

  async function navigate(url, back) {
    pending?.abort();
    const controller = new AbortController();
    pending = controller;
    const signal = controller.signal;
    const fallback = () => {
      if (back || location.href === url.href) location.reload();
      else location.assign(url.href);
    };
    const timeout = setTimeout(() => {
      if (pending !== controller) return;
      pending = null;
      controller.abort();
      fallback();
    }, 9000);
    document.querySelector('main').setAttribute('aria-busy', 'true');
    try {
      const response = await fetch(url, { signal, mode: 'same-origin', headers: { Accept: 'text/html' } });
      if (!response.ok || response.redirected || !response.headers.get('content-type')?.includes('text/html')) {
        throw new Error('Not a local HTML page');
      }
      const next = new DOMParser().parseFromString(await response.text(), 'text/html');
      if (signal.aborted) return;
      const runtime = next.querySelector('script[src^="/js/pjax.js"]');
      if (!runtime || new URL(runtime.getAttribute('src'), location.origin).href !== version ||
          !next.querySelector('.header-inner #banner') || !next.querySelector('main #board') ||
          next.querySelector('main script:not([data-fluid-page])')) throw new Error('Full navigation required');

      // Only replay the theme's explicitly marked initializers. Never replay analytics or the pet loader.
      const modules = Array.from(next.querySelectorAll('script[data-fluid-page][type="module"]:not([src])'));
      modules.forEach(node => node.remove());
      await loadStyles(next, signal);
      if (signal.aborted) return;
      const update = () => {
        if (signal.aborted) return;
        mount(next, url, back);
        for (const module of modules) {
          const script = document.createElement('script');
          script.type = 'module';
          script.textContent = module.textContent;
          document.body.append(script);
          script.remove();
        }
      };
      if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        await document.startViewTransition(update).updateCallbackDone;
      } else update();
    } catch {
      if (pending === controller) fallback();
    } finally {
      clearTimeout(timeout);
      if (pending === controller) {
        pending = null;
        document.querySelector('main').removeAttribute('aria-busy');
      }
    }
  }

  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest('a[href]');
    if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self') ||
        link.closest('[data-no-pjax], [data-toggle], .modal, .fancybox, [contenteditable]')) return;
    if (!(link instanceof HTMLAnchorElement)) return;
    let url;
    try { url = new URL(link.href); } catch { return; }
    if (url.origin !== location.origin || url.search || !routes.test(url.pathname) ||
        url.pathname === location.pathname || location.pathname + location.search !== current) return;
    event.preventDefault();
    navigate(url, false);
  });

  window.addEventListener('popstate', () => {
    pending?.abort();
    pending = null;
    document.querySelector('main').removeAttribute('aria-busy');
    if (current === location.pathname + location.search) return;
    savePosition();
    // Restore after the incoming document has replaced the outgoing content.
    history.scrollRestoration = 'manual';
    navigate(new URL(location.href), true).finally(() => {
      if (!pending) history.scrollRestoration = 'auto';
    });
  });
})();
