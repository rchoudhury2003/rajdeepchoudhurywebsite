/* Photography — one mixed collection of photobook covers, single frames and
   optional text spots (spec §3.2).
   data.photography = [
     { type:'photobook', title, href, cover:IMG },
     { type:'frame', title, caption, image:IMG },
     { type:'word', text, style:'line'|'note'|'plain' }
   ] (already in CMS order; empty text spots are dropped by build.js) */
(function () {
  'use strict';
  var esc = RC.esc;

  // Desktop: three flow columns. Per column: width, top offset, and a cycle of
  // [left-offset vw, item width vw, gap-above vw] taken from the prototype.
  var DESK = [
    { w: 34, pt: 0, cyc: [[0, 32, 0], [2, 30, 8], [0, 34, 8], [2, 30, 6], [4, 30, 6]] },
    { w: 26, pt: 4, cyc: [[0, 26, 0], [0, 24, 5], [0, 26, 5], [4, 22, 8]] },
    { w: 20, pt: 14, cyc: [[2, 18, 0], [0, 18, 8], [0, 18, 5], [0, 20, 6]] }
  ];
  // Phone: one column with nudged offsets ([left, width]); text spots narrower.
  var PH_IMG = [[0, 88], [8, 80], [4, 76], [-2, 92], [2, 84], [0, 80], [-2, 92], [8, 76]];
  var PH_TXT = [[0, 70], [24, 64], [0, 80]];

  function render(it, i, frameIdx, sizes) {
    var eager = i < 3;
    if (it.type === 'photobook') {
      return '<a class="tile book" href="' + esc(it.href) + '" aria-label="Open photobook ' + esc(it.title) + '">' +
        '<span class="frame">' + RC.img(it.cover, { sizes: sizes, eager: eager, cover: true }) + '</span>' +
        '<span class="book-cap"><span class="serif-title">' + esc(it.title) + '</span>' +
        '<span class="book-tag">Photobook →</span></span></a>';
    }
    if (it.type === 'frame') {
      return '<figure class="pframe"><button type="button" class="tile zoom" data-frame="' + frameIdx + '" aria-label="View ' +
        esc(it.caption || it.title) + ' large"><span class="frame">' + RC.img(it.image, { sizes: sizes, eager: eager }) + '</span></button>' +
        (it.caption ? '<figcaption class="fcap">' + esc(it.caption) + '</figcaption>' : '') + '</figure>';
    }
    return '<p class="word word-' + esc(it.style || 'plain') + '">' + esc(it.text) + '</p>';
  }
  function slot(html, ml, w, mt) {
    return '<div class="slot" style="margin-left:' + ml + 'vw;width:' + w + 'vw;margin-top:' + mt + 'vw">' + html + '</div>';
  }

  RC.data().then(function (d) {
    var items = (d.photography || []).filter(function (x) { return x && (x.type !== 'word' || (x.text || '').trim()); });
    var root = document.getElementById('pgrid');
    if (!root) return;
    var frames = [], fIdx = items.map(function (it) {
      if (it.type !== 'frame') return -1;
      frames.push(it); return frames.length - 1;
    });

    RC.onLayout(function (phone) {
      if (phone) {
        var ii = 0, ti = 0;
        root.innerHTML = '<div class="col" style="width:100%">' + items.map(function (it, i) {
          var isTxt = it.type === 'word';
          var p = isTxt ? PH_TXT[ti++ % PH_TXT.length] : PH_IMG[ii++ % PH_IMG.length];
          var mt = i === 0 ? 0 : (isTxt || items[i - 1].type === 'word' ? 8 : 10);
          return slot(render(it, i, fIdx[i], '92vw'), p[0], p[1], mt);
        }).join('') + '</div>';
      } else {
        var cols = DESK.map(function () { return []; });
        items.forEach(function (it, i) {
          var c = i % 3, def = DESK[c], n = cols[c].length, p = def.cyc[n % def.cyc.length];
          var mt = n === 0 ? 0 : (p[2] || 6);
          cols[c].push(slot(render(it, i, fIdx[i], p[1] + 'vw'), p[0], p[1], mt));
        });
        root.innerHTML = cols.map(function (c, k) {
          return '<div class="col" style="width:' + DESK[k].w + 'vw;padding-top:' + DESK[k].pt + 'vw">' + c.join('') + '</div>';
        }).join('');
      }
    });

    root.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-frame]');
      if (!b) return;
      RC.viewer.open(frames.map(function (f) { return { image: f.image, caption: f.caption }; }),
        +b.getAttribute('data-frame'), 'Photography');
    });
  });
})();
