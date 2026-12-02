/*
  AD SETTINGS — paste your ad network codes here.

  Each slot is an HTML snippet exactly as your ad network gives it
  (Adsterra, Monetag banner, or Google AdSense once approved).
  Leave a slot as '' to hide it.

  Slots used on the site:
    loading  — shown while a channel is being analyzed (best spot)
    results  — between the channel stats and the video ideas
    sidebar  — at the bottom of guide/article pages
*/
window.AD_SLOTS = {
  loading: '',
  results: '',
  sidebar: '',
};

/* ---- no need to edit below ---- */
(function () {
  function fill(el) {
    var code = (window.AD_SLOTS || {})[el.dataset.ad];
    if (!code || el.dataset.filled) return;
    el.dataset.filled = '1';
    // Ad codes often use document.write, so each runs in its own frame.
    var f = document.createElement('iframe');
    var w = /width\s*['"]?\s*:\s*(\d+)/.exec(code), h = /height\s*['"]?\s*:\s*(\d+)/.exec(code);
    f.width = w ? w[1] : '728'; f.height = h ? h[1] : '90';
    f.style.width = Math.min(+f.width, el.clientWidth || 728) + 'px';
    f.setAttribute('scrolling', 'no');
    f.setAttribute('title', 'Advertisement');
    f.srcdoc = '<!doctype html><html><head><base target="_blank"><style>body{margin:0;display:flex;justify-content:center}</style></head><body>' + code + '</body></html>';
    var label = document.createElement('small'); label.textContent = 'Advertisement';
    el.append(label, f);
  }
  window.loadAd = function (name) {
    document.querySelectorAll('[data-ad="' + name + '"]').forEach(fill);
  };
  document.addEventListener('DOMContentLoaded', function () {
    document.querySelectorAll('[data-ad]:not([data-lazy])').forEach(fill);
  });
})();
