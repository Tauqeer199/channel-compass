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
  // A plain https:// link (like an Adsterra Smartlink) is shown as a labelled "Sponsored" card.
  // An ad code snippet (banner / native banner) is shown as-is in its own frame.
  loading: 'https://auctionr.org/4/489e3102802302bcc125cdb567db5a2f',
  results: 'https://auctionr.org/4/489e3102802302bcc125cdb567db5a2f',
  sidebar: '',
};

/* ---- no need to edit below ---- */
(function () {
  function fill(el) {
    var code = (window.AD_SLOTS || {})[el.dataset.ad];
    if (!code || el.dataset.filled) return;
    el.dataset.filled = '1';
    if (/^https:\/\/\S+$/.test(code.trim())) {
      var a = document.createElement('a');
      a.href = code.trim(); a.target = '_blank'; a.rel = 'sponsored nofollow noopener';
      a.className = 'sponsored';
      var tag = document.createElement('small'); tag.textContent = 'Sponsored';
      var txt = document.createElement('span'); txt.textContent = 'Today\'s offer from our partner';
      var go = document.createElement('b'); go.textContent = 'Open \u2192';
      a.append(tag, txt, go);
      el.appendChild(a);
      return;
    }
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
