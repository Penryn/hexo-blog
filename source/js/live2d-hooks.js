// Keep the theme's existing user controls and stored preferences.
(function (win) {
  const hooks = win.live2dHooks || {};
  hooks.setEnabled = function (enabled) {
    try { win.localStorage.setItem(win.__oml2d_status_key || 'live2d:status', enabled ? 'active' : 'sleep'); } catch {}
    win.__setOhMyLive2DEnabled?.(!!enabled);
  };
  hooks.toggle = function () {
    let enabled = true;
    try {
      enabled = !/^(0|false|off)$/i.test(win.localStorage.getItem(win.__oml2d_toggle_key || 'live2d:enabled'));
    } catch {}
    hooks.setEnabled(!enabled);
  };
  win.live2dHooks = hooks;
})(window);
