(function () {
  'use strict';
  var cfg = (window.__sitePetConfig && typeof window.__sitePetConfig === 'object')
    ? window.__sitePetConfig
    : {};
  var loading = cfg.loading || {};
  var userToggleKey = 'sitePet:enabled';
  var statusStorageKey = 'sitePet:status';
  var scriptTimeoutMs = 12000;
  var startAfterLoadMs = Number.isFinite(loading.delay) && loading.delay >= 0 ? loading.delay : 350;
  var startOnInteraction = loading.onInteraction === true;
  var interactionFallbackMs = Number.isFinite(loading.fallback) && loading.fallback >= 0 ? loading.fallback : 3000;
  var loadSessionSeq = (typeof window.__sitePet_load_session === 'number' && isFinite(window.__sitePet_load_session))
    ? window.__sitePet_load_session
    : 0;
  window.__sitePet_load_session = loadSessionSeq;
  var startState = {
    queued: false,
    idleCancel: null,
    fallbackTimer: 0,
    hiddenTimer: 0,
    hiddenListener: null,
    interactionTimer: 0,
    interactionHandlers: null
  };
  function invalidateLoadSession() {
    loadSessionSeq += 1;
    window.__sitePet_load_session = loadSessionSeq;
    return loadSessionSeq;
  }
  function isLoadSessionActive(sessionId) {
    return sessionId === window.__sitePet_load_session && readUserEnabled();
  }
  function clearStartSchedule() {
    if (typeof startState.idleCancel === 'function') {
      try { startState.idleCancel(); } catch (_) {}
    }
    startState.idleCancel = null;
    if (startState.fallbackTimer) {
      window.clearTimeout(startState.fallbackTimer);
      startState.fallbackTimer = 0;
    }
    if (startState.hiddenTimer) {
      window.clearTimeout(startState.hiddenTimer);
      startState.hiddenTimer = 0;
    }
    if (startState.hiddenListener) {
      document.removeEventListener('visibilitychange', startState.hiddenListener);
      startState.hiddenListener = null;
    }
    if (startState.interactionTimer) {
      window.clearTimeout(startState.interactionTimer);
      startState.interactionTimer = 0;
    }
    if (startState.interactionHandlers) {
      for (var eventName in startState.interactionHandlers) {
        if (Object.prototype.hasOwnProperty.call(startState.interactionHandlers, eventName)) {
          window.removeEventListener(eventName, startState.interactionHandlers[eventName], false);
        }
      }
      startState.interactionHandlers = null;
    }
  }
  function readUserEnabled() {
    try {
      var value = window.localStorage.getItem(userToggleKey);
      if (value === null || value === undefined || value === '') return true;
      return !/^(0|false|off)$/i.test(String(value).trim());
    } catch (_) {
      return true;
    }
  }
  function writeUserEnabled(enabled) {
    try {
      window.localStorage.setItem(userToggleKey, enabled ? '1' : '0');
    } catch (_) {}
  }
  function shouldLoad() {
    if (cfg.enabled === false || !readUserEnabled()) return false;
    if (cfg.mobile === false && (window.innerWidth < 768 || window.matchMedia?.('(hover:none) and (pointer:coarse)').matches)) return false;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
    var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (conn?.saveData) return false;
    if (loading.skipSlowNetwork !== false && /(^|-)2g$/i.test(conn?.effectiveType)) return false;
    return !(navigator.deviceMemory < 2 || navigator.hardwareConcurrency < 2);
  }
  function scheduleLoad(callback) {
    if ('requestIdleCallback' in window) {
      var idleId = window.requestIdleCallback(function () { callback(); }, { timeout: 300 });
      return function cancelIdleTask() {
        if (typeof window.cancelIdleCallback === 'function') {
          window.cancelIdleCallback(idleId);
        }
      };
    }
    var timeoutId = window.setTimeout(callback, 300);
    return function cancelTimeoutTask() {
      window.clearTimeout(timeoutId);
    };
  }
  var spritePet = null;
  const compact = window.matchMedia('(max-width:767px), (hover:none) and (pointer:coarse)');
  compact.addEventListener?.('change', () => {
    if (!spritePet && !window.__sitePet_loading) return;
    unloadSitePet();
    requestStart();
  });
  function loadSitePet() {
    if (!shouldLoad()) return;
    if (window.__sitePet_loading || window.__sitePet_loaded) { return; }
    var sessionId = invalidateLoadSession();
    window.__sitePet_loading = true;
    function failSprite(error) {
      if (sessionId !== window.__sitePet_load_session) return;
      window.__sitePet_loading = false;
      console.warn('[Furina] load failed', error);
    }
    // Fetch the player and its atlas concurrently after the initial page load.
    const small = compact.matches;
    const local = small ? '/img/furina/mobile.webp?v=1' : '/img/furina/spritesheet.webp?v=peek1';
    const cdn = small ? cfg.sprite?.mobile : cfg.sprite?.desktop;
    const atlas = new Image();
    let ready = false, decoded = false;
    function mountSprite() {
      ready = true;
      if (!decoded || !isLoadSessionActive(sessionId)) return;
      window.__sitePet_loading = false;
      if (!shouldLoad()) return;
      try {
        spritePet = window.mountFurina(atlas, statusStorageKey, cfg);
        window.__sitePet_loaded = true;
      } catch (error) { failSprite(error); }
    }
    function fetchSprite(url, remote) {
      let expired = false;
      function fallback() {
        if (expired || !isLoadSessionActive(sessionId)) return;
        expired = true;
        fetchSprite(local, false);
      }
      const timeout = remote ? window.setTimeout(fallback, 5000) : null;
      atlas.src = url;
      atlas.decode().then(() => {
        window.clearTimeout(timeout);
        if (expired || !isLoadSessionActive(sessionId)) return;
        if (atlas.naturalWidth !== (small ? 384 : 1536) || atlas.naturalHeight !== (small ? 208 : 2288)) {
          throw new Error('Unexpected sprite dimensions');
        }
        decoded = true;
        if (ready) mountSprite();
      }).catch(error => {
        window.clearTimeout(timeout);
        if (remote) fallback();
        else failSprite(error);
      });
    }
    fetchSprite(cdn || local, !!cdn);
    if (window.mountFurina) mountSprite();
    else loadScriptWithTimeout('/js/furina-pet.js?v=mobile1', mountSprite, failSprite);
    function loadScriptWithTimeout(src, onSuccess, onFail) {
      var script = document.createElement('script');
      script.src = src;
      script.defer = true;
      var done = false;
      function finish(success, reason) {
        if (done) return;
        done = true;
        script.onload = null;
        script.onerror = null;
        if (timer) window.clearTimeout(timer);
        if (!success) {
          try { script.remove(); } catch (_) {}
          if (typeof onFail === 'function') onFail(reason || 'error');
          return;
        }
        if (typeof onSuccess === 'function') onSuccess();
      }
      var timer = window.setTimeout(function () {
        finish(false, 'timeout');
      }, scriptTimeoutMs);
      script.onload = function () { finish(true); };
      script.onerror = function () { finish(false, 'error'); };
      document.head.appendChild(script);
    }
  }
  function unloadSitePet() {
    startState.queued = false;
    clearStartSchedule();
    invalidateLoadSession();
    if (spritePet) {
      spritePet.destroy();
      spritePet = null;
    }
    window.__sitePet_loaded = false;
    window.__sitePet_loading = false;
  }
  function requestStart() {
    if (window.__sitePet_loaded || window.__sitePet_loading) return;
    if (startState.queued) return;
    startState.queued = true;
    function runOnce() {
      if (!startState.queued) return;
      startState.queued = false;
      clearStartSchedule();
      try { loadSitePet(); } catch (_) {}
    }
    function runWithFallback() {
      if (!startState.queued) return;
      startState.idleCancel = scheduleLoad(runOnce);
      startState.fallbackTimer = window.setTimeout(runOnce, 800);
    }
    if (document.visibilityState === 'hidden') {
      startState.hiddenListener = function () {
        if (document.visibilityState !== 'visible') return;
        if (startState.hiddenListener) {
          document.removeEventListener('visibilitychange', startState.hiddenListener);
          startState.hiddenListener = null;
        }
        if (startState.hiddenTimer) {
          window.clearTimeout(startState.hiddenTimer);
          startState.hiddenTimer = 0;
        }
        runWithFallback();
      };
      document.addEventListener('visibilitychange', startState.hiddenListener);
      startState.hiddenTimer = window.setTimeout(runWithFallback, 12000);
      return;
    }
    runWithFallback();
  }
  window.__loadSitePet = function () {
    writeUserEnabled(true);
    requestStart();
  };
  window.__unloadSitePet = function () {
    writeUserEnabled(false);
    unloadSitePet();
  };
  window.__setSitePetEnabled = function (enabled) {
    if (enabled) window.__loadSitePet();
    else window.__unloadSitePet();
  };
  window.sitePetHooks = {
    setEnabled: function (enabled) {
      try { window.localStorage.setItem(statusStorageKey, enabled ? 'active' : 'sleep'); } catch (_) {}
      window.__setSitePetEnabled(!!enabled);
    },
    toggle: function () { window.sitePetHooks.setEnabled(!readUserEnabled()); }
  };
  function scheduleStartAfterDelay() {
    startState.fallbackTimer = window.setTimeout(function () {
      requestStart();
    }, startAfterLoadMs);
  }
  function scheduleAutoStart() {
    if (!readUserEnabled()) return;
    if (!startOnInteraction) {
      scheduleStartAfterDelay();
      return;
    }

    var triggered = false;
    function clearInteractionWatchers() {
      if (startState.interactionHandlers) {
        for (var eventName in startState.interactionHandlers) {
          if (Object.prototype.hasOwnProperty.call(startState.interactionHandlers, eventName)) {
            window.removeEventListener(eventName, startState.interactionHandlers[eventName], false);
          }
        }
        startState.interactionHandlers = null;
      }
      if (startState.interactionTimer) {
        window.clearTimeout(startState.interactionTimer);
        startState.interactionTimer = 0;
      }
    }
    function triggerStart() {
      if (triggered) return;
      triggered = true;
      clearInteractionWatchers();
      scheduleStartAfterDelay();
    }

    var events = ['pointerdown', 'touchstart', 'keydown', 'wheel'];
    var handlers = {};
    for (var i = 0; i < events.length; i++) {
      var eventName = events[i];
      handlers[eventName] = triggerStart;
      window.addEventListener(eventName, triggerStart, { passive: true });
    }
    startState.interactionHandlers = handlers;
    if (interactionFallbackMs > 0) {
      startState.interactionTimer = window.setTimeout(triggerStart, interactionFallbackMs);
    }
  }
  if (document.readyState === 'complete') {
    scheduleAutoStart();
  } else {
    window.addEventListener('load', scheduleAutoStart, { once: true });
  }
})();
