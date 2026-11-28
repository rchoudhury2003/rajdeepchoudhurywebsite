/* Music — single spotlight with a 30-second preview (spec §3.5).
   data.music = { title, artwork:IMG, meta, note, preview, preview_start,
                  spotify_url, apple_music_url, spotify_embed, credits:[{role,name}] } */
(function () {
  'use strict';
  var esc = RC.esc;
  var CLIP = 30;
  var PLAY = '<svg aria-hidden="true" width="18" height="20" viewBox="0 0 18 20"><path d="M3 1.5l13 8.5-13 8.5z" fill="currentColor"/></svg>';
  var PAUSE = '<svg aria-hidden="true" width="16" height="18" viewBox="0 0 16 18"><path d="M2 1h4v16H2zM10 1h4v16h-4z" fill="currentColor"/></svg>';

  RC.data().then(function (d) {
    var m = d.music, root = document.getElementById('single');
    if (!root) return;
    if (!m) { root.innerHTML = ''; return; }

    var player = '';
    if (m.preview) {
      player = '<div class="preview">' +
        '<button type="button" class="pv-btn" aria-label="Play 30-second preview">' + PLAY + '</button>' +
        '<div class="pv-track"><div class="pv-line"><div class="pv-fill"></div></div>' +
        '<div class="pv-labels meta"><span class="pv-status">30-second preview</span><span class="pv-time">0:30</span></div></div>' +
        '<audio preload="none" src="' + esc(m.preview) + '"></audio></div>';
    } else if (m.spotify_embed) {
      player = '<iframe class="sp-embed" src="' + esc(m.spotify_embed) + '?utm_source=generator&theme=0" height="80" loading="lazy" ' +
        'allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" title="Listen to ' + esc(m.title) + ' on Spotify"></iframe>';
    }
    var links = [['Spotify', m.spotify_url], ['Apple Music', m.apple_music_url]].filter(function (l) { return l[1]; });

    root.innerHTML =
      '<div class="artwork">' + RC.img(m.artwork, { sizes: '(max-width: 699px) 84vw, 44vw', eager: true }) + '</div>' +
      '<div class="single-info">' +
      '<div class="si-head"><span class="meta">' + esc(m.meta) + '</span>' +
      '<h2 class="serif-title si-title">' + esc(m.title) + '</h2>' +
      (m.note ? '<p class="body-text si-note">' + esc(m.note) + '</p>' : '') + '</div>' +
      player +
      (links.length ? '<div class="rows music-rows">' + links.map(function (l) {
        return '<a href="' + esc(l[1]) + '" class="row hov" rel="noopener"><span class="big">' + l[0] + '</span><span class="small">Listen ↗</span></a>';
      }).join('') + '</div>' : '') +
      (m.credits && m.credits.length ? '<dl class="credits">' + m.credits.map(function (c) {
        return '<dt>' + esc(c.role) + '</dt><dd>' + esc(c.name) + '</dd>';
      }).join('') + '</dl>' : '') +
      '</div>';

    var audio = root.querySelector('audio');
    if (!audio) return;
    var btn = root.querySelector('.pv-btn'), fill = root.querySelector('.pv-fill'),
      status = root.querySelector('.pv-status'), time = root.querySelector('.pv-time');
    var start = +m.preview_start || 0;
    function end() { return Math.min(start + CLIP, isFinite(audio.duration) ? audio.duration : start + CLIP); }
    function setUI(on) {
      btn.innerHTML = on ? PAUSE : PLAY;
      btn.setAttribute('aria-label', on ? 'Pause preview' : 'Play 30-second preview');
      status.textContent = on ? 'Playing preview' : '30-second preview';
    }
    function reset() { audio.pause(); audio.currentTime = start; fill.style.width = '0'; time.textContent = '0:30'; setUI(false); }
    btn.addEventListener('click', function () {
      if (audio.paused) {
        if (audio.currentTime < start || audio.currentTime >= end()) { try { audio.currentTime = start; } catch (e) {} }
        audio.play().then(function () { setUI(true); }).catch(function () { setUI(false); });
      } else { audio.pause(); setUI(false); }
    });
    audio.addEventListener('loadedmetadata', function () { if (audio.currentTime < start) audio.currentTime = start; });
    audio.addEventListener('timeupdate', function () {
      var len = end() - start, t = Math.max(0, audio.currentTime - start);
      fill.style.width = Math.min(100, t / len * 100) + '%';
      var left = Math.max(0, Math.ceil(len - t));
      time.textContent = '0:' + (left < 10 ? '0' : '') + left;
      if (audio.currentTime >= end() - 0.05) reset();
    });
    audio.addEventListener('ended', reset);
  });
})();
