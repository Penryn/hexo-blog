// Keep the theme's existing user controls and stored preferences.
(function (win) {
  const hooks = win.sitePetHooks || {};
  hooks.setEnabled = function (enabled) {
    try { win.localStorage.setItem('live2d:status', enabled ? 'active' : 'sleep'); } catch {}
    win.__setSitePetEnabled?.(!!enabled);
  };
  hooks.toggle = function () {
    let enabled = true;
    try {
      enabled = !/^(0|false|off)$/i.test(win.localStorage.getItem('live2d:enabled'));
    } catch {}
    hooks.setEnabled(!enabled);
  };
  win.sitePetHooks = hooks;
})(window);
