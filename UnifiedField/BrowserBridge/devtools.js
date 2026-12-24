'use strict';

window.__HEAVENZFIRE_DEVTOOLS_PANEL_REGISTERED__ = false;

chrome.devtools.panels.create(
  'HeavenzFire',
  '',
  'panel.html',
  panel => {
    window.__HEAVENZFIRE_DEVTOOLS_PANEL_REGISTERED__ = !!panel;
    panel.onShown.addListener(() => {
      console.info('[HeavenzFire] DevTools panel opened for inspected tab ' +
        chrome.devtools.inspectedWindow.tabId);
    });
  }
);