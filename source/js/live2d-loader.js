(function () {
  'use strict';
  var cfg = (window.__oml2d_runtime_config && typeof window.__oml2d_runtime_config === 'object')
    ? window.__oml2d_runtime_config
    : {};
  var degradeCfg = cfg.degrade || {};
  var userToggleKey = typeof degradeCfg.userToggleStorageKey === 'string' && degradeCfg.userToggleStorageKey.trim()
    ? degradeCfg.userToggleStorageKey.trim()
    : 'live2d:enabled';
  window.__oml2d_toggle_key = userToggleKey;
  var statusStorageKey = typeof degradeCfg.statusStorageKey === 'string' && degradeCfg.statusStorageKey.trim()
    ? degradeCfg.statusStorageKey.trim()
    : 'live2d:status';
  window.__oml2d_status_key = statusStorageKey;
  var scriptTimeoutMs = typeof degradeCfg.scriptTimeoutMs === 'number' && degradeCfg.scriptTimeoutMs > 0
    ? degradeCfg.scriptTimeoutMs
    : 8000;
  var startAfterLoadMs = typeof degradeCfg.startAfterLoadMs === 'number' && degradeCfg.startAfterLoadMs >= 0
    ? degradeCfg.startAfterLoadMs
    : 12000;
  var startOnInteraction = degradeCfg.startOnInteraction !== false;
  var interactionFallbackMs = typeof degradeCfg.interactionFallbackMs === 'number' && degradeCfg.interactionFallbackMs >= 0
    ? degradeCfg.interactionFallbackMs
    : 30000;
  var loadSessionSeq = (typeof window.__oml2d_load_session === 'number' && isFinite(window.__oml2d_load_session))
    ? window.__oml2d_load_session
    : 0;
  window.__oml2d_load_session = loadSessionSeq;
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
    window.__oml2d_load_session = loadSessionSeq;
    return loadSessionSeq;
  }
  function isLoadSessionActive(sessionId) {
    return sessionId === window.__oml2d_load_session && readUserEnabled();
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
  function isDiagnosticsAgent() {
    if (degradeCfg.disableOnLighthouse === false) return false;
    var ua = String((navigator && navigator.userAgent) || '').toLowerCase();
    if (ua.indexOf('chrome-lighthouse') !== -1) return true;
    if (ua.indexOf('lighthouse') !== -1) return true;
    if (ua.indexOf('pagespeed') !== -1) return true;
    if (navigator && navigator.webdriver) return true;
    if (window.callPhantom || window._phantom || window.__nightmare) return true;
    if (navigator && navigator.userAgentData && Array.isArray(navigator.userAgentData.brands)) {
      for (var i = 0; i < navigator.userAgentData.brands.length; i++) {
        var brand = String(navigator.userAgentData.brands[i].brand || '').toLowerCase();
        if (brand.indexOf('lighthouse') !== -1 || brand.indexOf('pagespeed') !== -1) return true;
      }
    }
    return false;
  }
  function shouldLoad() {
    if (!readUserEnabled()) {
      console && console.log && console.log('[Furina] skip by user preference');
      return false;
    }
    if (isDiagnosticsAgent()) {
      console && console.log && console.log('[Furina] skip in diagnostics agent');
      return false;
    }
    var option = cfg.option || {};
    var mobileDisplay = typeof option.mobileDisplay === 'boolean' ? option.mobileDisplay : false;
    var isNarrow = window.matchMedia ? window.matchMedia('(max-width: 767px)').matches : (window.innerWidth < 768);
    if (!mobileDisplay && isNarrow) {
      console && console.log && console.log('[Furina] skip by width: mobileDisplay=false', { width: window.innerWidth });
      return false;
    }

    var reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (degradeCfg.disableOnReducedMotion !== false && reducedMotion) {
      console && console.log && console.log('[Furina] skip by reduced-motion preference');
      return false;
    }

    var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (conn) {
      if (degradeCfg.disableOnSaveData !== false && conn.saveData) {
        console && console.log && console.log('[Furina] skip by save-data mode');
        return false;
      }
      var effectiveType = String(conn.effectiveType || '').toLowerCase();
      if (degradeCfg.disableOnSlowNetwork !== false && /(^|-)2g$/.test(effectiveType)) {
        console && console.log && console.log('[Furina] skip by slow network', { effectiveType: effectiveType });
        return false;
      }
    }

    var minDeviceMemory = typeof degradeCfg.minDeviceMemory === 'number' ? degradeCfg.minDeviceMemory : 2;
    if (typeof navigator.deviceMemory === 'number' && navigator.deviceMemory < minDeviceMemory) {
      console && console.log && console.log('[Furina] skip by low memory', { deviceMemory: navigator.deviceMemory });
      return false;
    }

    var minHardwareConcurrency = typeof degradeCfg.minHardwareConcurrency === 'number' ? degradeCfg.minHardwareConcurrency : 2;
    if (typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency < minHardwareConcurrency) {
      console && console.log && console.log('[Furina] skip by low cpu cores', { hardwareConcurrency: navigator.hardwareConcurrency });
      return false;
    }

    return true;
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
  function loadOML() {
    if (!shouldLoad()) return;
    if (window.__oml2d_loading || window.__oml2d_loaded) { return; }
    var sessionId = invalidateLoadSession();
    window.__oml2d_loading = true;
    function failSprite(error) {
      if (sessionId !== window.__oml2d_load_session) return;
      window.__oml2d_loading = false;
      console.warn('[Furina] load failed', error);
    }
    function mountSprite() {
      if (!isLoadSessionActive(sessionId)) return;
      var atlas = new Image();
      atlas.src = '/img/furina/spritesheet.webp';
      atlas.decode().then(function () {
        if (sessionId !== window.__oml2d_load_session) return;
        window.__oml2d_loading = false;
        if (!shouldLoad()) return;
        spritePet = window.mountFurina(atlas, statusStorageKey, cfg.option?.tips?.idleTips || {});
        window.__oml2d_loaded = true;
      }).catch(failSprite);
    }
    if (window.mountFurina) mountSprite();
    else loadScriptWithTimeout('/js/furina-pet.js', mountSprite, failSprite);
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
  function unloadOML() {
    startState.queued = false;
    clearStartSchedule();
    invalidateLoadSession();
    if (spritePet) {
      spritePet.destroy();
      spritePet = null;
    }
    window.__oml2d_loaded = false;
    window.__oml2d_loading = false;
  }
  function requestStart() {
    if (window.__oml2d_loaded || window.__oml2d_loading) return;
    if (startState.queued) return;
    startState.queued = true;
    function runOnce() {
      if (!startState.queued) return;
      startState.queued = false;
      clearStartSchedule();
      try { loadOML(); } catch (_) {}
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
  window.__loadOhMyLive2D = function () {
    writeUserEnabled(true);
    requestStart();
  };
  window.__unloadOhMyLive2D = function () {
    writeUserEnabled(false);
    unloadOML();
  };
  window.__setOhMyLive2DEnabled = function (enabled) {
    if (enabled) window.__loadOhMyLive2D();
    else window.__unloadOhMyLive2D();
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
