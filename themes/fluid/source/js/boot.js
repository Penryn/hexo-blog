/* global Fluid */

Fluid.boot = {};

Fluid.boot.registerEvents = function() {
  Fluid.events.billboard();
  Fluid.events.registerNavbarEvent();
  Fluid.boot.mountPage();
};

Fluid.boot.mountPage = function() {
  Fluid.events.registerParallaxEvent();
  Fluid.events.registerScrollDownArrowEvent();
  Fluid.events.registerScrollTopArrowEvent();
  Fluid.events.registerImageLoadedEvent();
};

Fluid.boot.refresh = function() {
  Fluid.plugins.fancyBox();
  Fluid.plugins.codeWidget();
  Fluid.events.refresh();
};

document.addEventListener('DOMContentLoaded', function() {
  Fluid.boot.registerEvents();
});

// Speculate only on likely article navigations. Unsupported browsers skip this.
if (window.HTMLScriptElement?.supports?.('speculationrules') &&
    window.matchMedia('(hover: hover) and (pointer: fine)').matches &&
    !navigator.connection?.saveData && !/2g|3g/.test(navigator.connection?.effectiveType)) {
  const rules = document.createElement('script');
  rules.type = 'speculationrules';
  rules.textContent = JSON.stringify({
    prefetch: [{
      source: 'document',
      where: { href_matches: '/20*/*/*/*/' },
      eagerness: 'moderate'
    }]
  });
  document.head.append(rules);
}
