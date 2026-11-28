/* Home — collage of featured photobooks, frames and film stills (spec §3.1).
   data.home = [
     { type:'photobook', title, href, cover:IMG },
     { type:'frame', title, place, caption, image:IMG },
     { type:'film', title, youtube_id, poster:IMG, ratio:Number, meta }
   ] */
(function () {
  'use strict';
  var esc = RC.esc;

  // [width vw, left-offset vw] per slot, cycling.
  var LEFT = [[40, 0], [34, 4], [42, 0], [36, 6]];
  var RIGHT = [[42, 0], [32, 8], [40, 0], [28, 14]];
  var PHONE = [[88, 0], [80, 8], [84, -2], [78, 10], [92, -2], [88, 2], [76, 12], [86, -2]];
  var GAP = 9; // vw between items in a column

  function tile(it, i, frameIndex) {
    var eager = i < 2;
    var sizes = '(max-width: 699px) 92vw, 42vw';
    if (it.type === 'photobook') {
      return '<a class="tile" href="' + esc(it.href) + '" aria-label="Open photobook ' + esc(it.title) + '">' +
        '<span class="frame">' + RC.img(it.cover, { sizes: sizes, eager: eager, cover: true }) + '</span>' +
        '<span class="cap-chip">Photobook — ' + esc(it.title) + '</span></a>';
    }
    if (it.type === 'film') {
      var r = it.ratio || 16 / 9;
      return '<button type="button" class="tile" data-film="' + i + '" aria-label="Play ' + esc(it.title) + '">' +
        '<span class="frame film-still" style="aspect-ratio:' + r + '">' +
        RC.img(it.poster, { sizes: sizes, eager: eager, alt: '' }) +
        '<span class="play" aria-hidden="true">' + RC.PLAY_ICON + '</span></span>' +
        '<span class="cap-chip">Film — ' + esc(it.title) + '</span></button>';
    }
    return '<button type="button" class="tile zoom" data-frame="' + frameIndex + '" aria-label="View ' + esc(it.caption) + ' full frame">' +
      '<span class="frame">' + RC.img(it.image, { sizes: sizes, eager: eager }) + '</span>' +
      '<span class="cap-chip">' + esc(it.caption) + '</span></button>';
  }

  function place(html, w, ml, first) {
    return '<div class="slot" style="width:' + w + 'vw;margin-left:' + ml + 'vw;margin-top:' + (first ? 0 : GAP) + 'vw">' + html + '</div>';
  }

  RC.data().then(function (d) {
    var items = (d.home || []).filter(function (x) { return x && /^(photobook|frame|film)$/.test(x.type); });
    var root = document.getElementById('collage');
    if (!root) return;
    var frames = [];
    var html = items.map(function (it, i) {
      if (it.type === 'frame') { frames.push(it); return tile(it, i, frames.length - 1); }
      return tile(it, i, -1);
    });

    RC.onLayout(function (phone) {
      if (!items.length) { root.innerHTML = ''; return; }
      if (phone) {
        root.innerHTML = '<div class="col">' + html.map(function (h, i) {
          var p = PHONE[i % PHONE.length];
          return place(h, p[0], p[1], i === 0);
        }).join('') + '</div>';
      } else {
        var L = [], R = [];
        html.forEach(function (h, i) {
          var col = i % 2 === 0 ? L : R, pat = i % 2 === 0 ? LEFT : RIGHT;
          var p = pat[col.length % pat.length];
          col.push(place(h, p[0], p[1], col.length === 0));
        });
        root.innerHTML = '<div class="col">' + L.join('') + '</div><div class="col">' + R.join('') + '</div>';
      }
    });

    root.addEventListener('click', function (e) {
      var b = e.target.closest('button.tile');
      if (!b) return;
      if (b.hasAttribute('data-frame')) {
        RC.viewer.open(frames.map(function (f) { return { image: f.image, caption: f.caption }; }),
          +b.getAttribute('data-frame'), 'Photography');
      } else if (b.hasAttribute('data-film')) {
        RC.player.open(items[+b.getAttribute('data-film')]);
      }
    });
  });
})();
