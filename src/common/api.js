// Cross-browser extension API handle.
// Firefox exposes a promise-based `browser`; Chrome MV3's `chrome` returns promises when no callback is passed.
(function (g) {
  'use strict';
  g.RF = g.RF || {};
  if (!g.RF.api) {
    g.RF.api = (typeof g.browser !== 'undefined' && g.browser && g.browser.runtime) ? g.browser : g.chrome;
  }
})(globalThis);
