/* RajdeepChoudhury.com — shared behaviour (v2)
   Exposes window.RC with: data(), esc(), img(), isPhone(), onLayout(),
   viewer.open(), player.open(), ytEmbed(), ytPoster().
   Every page loads this first, then its own page script. */
(function () {
  'use strict';
  var RC = (window.RC = {});
  var PHONE = 700;

  /* ---------- helpers ---------- */
  RC.esc = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };
  RC.isPhone = function () { return window.innerWidth < PHONE; };

  /* Re-run a layout function whenever the phone/desktop breakpoint flips. */
  RC.onLayout = function (fn) {
    var was = RC.isPhone();
    fn(was);
    var t;
    window.addEventListener('resize', function () {
      clearTimeout(t);
      t = setTimeout(function () {
        var now = RC.isPhone();
        if (now !== was) { was = now; fn(now); }
      }, 120);
    });
  };

  /* Page data is baked into each page by build.js as
     <script id="rc-data" type="application/json">. Falls back to /data/site.json. */
  var dataPromise;
  RC.data = function () {
    if (!dataPromise) {
      var el = document.getElementById('rc-data');
      var inline = null;
      if (el) { try { inline = JSON.parse(el.textContent); } catch (e) { inline = null; } }
      dataPromise = inline ? Promise.resolve(inline) :
        fetch('/data/site.json', { cache: 'no-cache' })
          .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
          .catch(function () { return {}; });
    }
    return dataPromise;
  };

  /* Responsive <picture>. `im` comes from build.js:
     { src, w, h, alt, webp: "srcset", jpg: "srcset" } */
  RC.img = function (im, o) {
    o = o || {};
    if (!im || !im.src) return '';
    var sizes = o.sizes || '100vw';
    var lazy = o.eager ? 'eager' : 'lazy';
    var dims = im.w && im.h ? ' width="' + im.w + '" height="' + im.h + '"' : '';
    var pri = o.eager ? ' fetchpriority="high"' : '';
    var alt = o.alt != null ? o.alt : im.alt;
    var s = '<picture class="pic' + (o.cover ? ' cover' : '') + '">';
    if (im.webp) s += '<source type="image/webp" srcset="' + RC.esc(im.webp) + '" sizes="' + sizes + '">';
    s += '<img src="' + RC.esc(im.src) + '"' + (im.jpg ? ' srcset="' + RC.esc(im.jpg) + '" sizes="' + sizes + '"' : '') +
      dims + ' alt="' + RC.esc(alt || '') + '" loading="' + lazy + '" decoding="async"' + pri + '>';
    return s + '</picture>';
  };

  RC.ytPoster = function (id) { return 'https://i.ytimg.com/vi/' + encodeURIComponent(id) + '/hqdefault.jpg'; };
  RC.ytEmbed = function (id, title) {
    return '<iframe src="https://www.youtube-nocookie.com/embed/' + encodeURIComponent(id) +
      '?autoplay=1&rel=0&playsinline=1&modestbranding=1" title="' + RC.esc(title || 'YouTube video') +
      '" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>';
  };

  var X_ICON = '<svg aria-hidden="true" width="28" height="28" viewBox="0 0 28 28"><path d="M14 1v26M1 14h26" stroke="currentColor" stroke-width="1.4" fill="none"/></svg>';
  RC.PLAY_ICON = '<svg aria-hidden="true" width="18" height="20" viewBox="0 0 22 24"><path d="M4 2l16 10L4 22z" fill="#fff"/></svg>';

  /* ---------- dialog plumbing: focus in/out, trap, Esc, scroll lock ---------- */
  function dialog(el, onClose) {
    var last = null;
    function focusables() {
      return Array.prototype.filter.call(
        el.querySelectorAll('a[href],button:not([disabled]),iframe,[tabindex]:not([tabindex="-1"])'),
        function (n) { return n.offsetParent !== null || n.tagName === 'IFRAME'; });
    }
    function key(e) {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'Tab') {
        var f = focusables(); if (!f.length) return;
        var a = f[0], z = f[f.length - 1];
        if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
        else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
      }
    }
    function open() {
      last = document.activeElement;
      el.hidden = false;
      document.body.classList.add('locked');
      document.addEventListener('keydown', key);
      var x = el.querySelector('.ov-x'); if (x) x.focus();
    }
    function close() {
      el.hidden = true;
      document.body.classList.remove('locked');
      document.removeEventListener('keydown', key);
      if (onClose) onClose();
      if (last && last.focus) last.focus();
    }
    return { open: open, close: close, key: key };
  }

  /* ---------- 2.3 Photo viewer ---------- */
  var vEl, vDlg, vItems = [], vIdx = 0;
  function buildViewer() {
    vEl = document.createElement('div');
    vEl.className = 'overlay viewer';
    vEl.hidden = true;
    vEl.setAttribute('role', 'dialog');
    vEl.setAttribute('aria-modal', 'true');
    vEl.setAttribute('aria-label', 'Photograph viewer');
    vEl.innerHTML =
      '<div class="ov-bar"><span class="v-title"></span>' +
      '<button type="button" class="ov-x" aria-label="Close viewer">' + X_ICON + '</button></div>' +
      '<div class="stage"></div>' +
      '<div class="foot"><button type="button" class="nav-btn hov v-prev">Prev</button>' +
      '<span class="caption" aria-live="polite"></span>' +
      '<button type="button" class="nav-btn hov v-next">Next</button></div>';
    document.body.appendChild(vEl);
    vDlg = dialog(vEl, function () { vEl.querySelector('.stage').innerHTML = ''; });
    vEl.querySelector('.ov-x').addEventListener('click', vDlg.close);
    vEl.querySelector('.v-prev').addEventListener('click', function () { show(vIdx - 1); });
    vEl.querySelector('.v-next').addEventListener('click', function () { show(vIdx + 1); });
    vEl.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') show(vIdx - 1);
      else if (e.key === 'ArrowRight') show(vIdx + 1);
    });
    // swipe on touch screens
    var sx = null;
    vEl.addEventListener('touchstart', function (e) { sx = e.touches[0].clientX; }, { passive: true });
    vEl.addEventListener('touchend', function (e) {
      if (sx == null) return;
      var dx = e.changedTouches[0].clientX - sx; sx = null;
      if (Math.abs(dx) > 50) show(vIdx + (dx < 0 ? 1 : -1));
    });
  }
  function show(i) {
    var n = vItems.length; if (!n) return;
    vIdx = (i + n) % n;
    var it = vItems[vIdx];
    vEl.querySelector('.stage').innerHTML = RC.img(it.image, { sizes: '100vw', eager: true, alt: it.alt });
    vEl.querySelector('.caption').textContent = it.caption || '';
    var single = n < 2;
    vEl.querySelector('.v-prev').style.visibility = single ? 'hidden' : '';
    vEl.querySelector('.v-next').style.visibility = single ? 'hidden' : '';
    // warm the neighbours
    [vIdx + 1, vIdx - 1].forEach(function (j) {
      var nb = vItems[(j + n) % n]; if (nb && nb.image) { var p = new Image(); p.src = nb.image.src; }
    });
  }
  RC.viewer = {
    /* items: [{ image, caption, alt }] */
    open: function (items, index, title) {
      if (!vEl) buildViewer();
      vItems = items || [];
      vEl.querySelector('.v-title').textContent = title || '';
      vDlg.open();
      show(index || 0);
    }
  };

  /* ---------- 2.4 Film player overlay ---------- */
  var pEl, pDlg;
  function buildPlayer() {
    pEl = document.createElement('div');
    pEl.className = 'overlay player';
    pEl.hidden = true;
    pEl.setAttribute('role', 'dialog');
    pEl.setAttribute('aria-modal', 'true');
    pEl.setAttribute('aria-label', 'Film player');
    pEl.innerHTML =
      '<div class="ov-bar"><span class="ov-title"></span>' +
      '<button type="button" class="ov-x" aria-label="Close film">' + X_ICON + '</button></div>' +
      '<div class="stage"><div class="screen"></div></div>' +
      '<div class="foot"><span class="m"></span><a href="/films/">All films →</a></div>';
    document.body.appendChild(pEl);
    pDlg = dialog(pEl, function () { pEl.querySelector('.screen').innerHTML = ''; });
    pEl.querySelector('.ov-x').addEventListener('click', pDlg.close);
  }
  RC.player = {
    /* film: { title, youtube_id, ratio (number), meta } */
    open: function (film) {
      if (!pEl) buildPlayer();
      var r = film.ratio || 16 / 9;
      var scr = pEl.querySelector('.screen');
      scr.style.aspectRatio = String(r);
      // as wide as possible (≤92vw) while the whole frame fits under the title bar
      scr.style.width = 'min(92vw, calc((100vh - 170px) * ' + r + '))';
      scr.innerHTML = film.youtube_id ? RC.ytEmbed(film.youtube_id, film.title) : '';
      pEl.querySelector('.ov-title').textContent = film.title || '';
      pEl.querySelector('.m').textContent = film.meta || '';
      pDlg.open();
    }
  };

  /* ---------- 2.2 Menu (the + button) ---------- */
  function initMenu() {
    var btn = document.querySelector('.menu-btn');
    var nav = document.getElementById('menu');
    if (!btn || !nav) return;
    function set(open) {
      nav.hidden = !open;
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    }
    btn.addEventListener('click', function (e) { e.stopPropagation(); set(nav.hidden); });
    document.addEventListener('click', function (e) {
      if (!nav.hidden && !nav.contains(e.target) && e.target !== btn) set(false);
    });
    nav.addEventListener('click', function (e) { if (e.target.closest('a')) set(false); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !nav.hidden) { set(false); btn.focus(); }
    });
  }

  /* Fill the "Everything on YouTube" style links from CMS settings. */
  function initLinks() {
    var els = document.querySelectorAll('[data-link]');
    if (!els.length) return;
    RC.data().then(function (d) {
      var L = (d.settings && d.settings.links) || {};
      els.forEach(function (a) { var u = L[a.getAttribute('data-link')]; if (u) a.href = u; });
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { initMenu(); initLinks(); });
  else { initMenu(); initLinks(); }
})();
