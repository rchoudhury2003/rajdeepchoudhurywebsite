/* Photobook — tight masonry of every photo in the book (spec §3.3).
   data.book = { title, photos:[{ image:IMG, caption }] } */
(function () {
  'use strict';

  var DESK = { cols: [0, 5, 2], w: 28.8, gap: 0.8 };   // column top offsets in vw
  var PHONE = { cols: [0, 8], w: 45.25, gap: 1.5 };

  RC.data().then(function (d) {
    var book = d.book || { photos: [] };
    var photos = book.photos || [];
    var root = document.getElementById('bgrid');
    if (!root || !photos.length) return;

    RC.onLayout(function (phone) {
      var L = phone ? PHONE : DESK;
      var heights = L.cols.slice();             // running height of each column, in vw
      var cols = L.cols.map(function () { return []; });
      photos.forEach(function (p, i) {
        // shortest column gets the next photo, so columns stay level at any ratio
        var c = 0;
        for (var k = 1; k < heights.length; k++) if (heights[k] < heights[c] - 0.01) c = k;
        var r = p.image && p.image.w && p.image.h ? p.image.h / p.image.w : 1;
        heights[c] += L.w * r + L.gap;
        cols[c].push('<button type="button" class="tile zoom" data-i="' + i + '" aria-label="View ' +
          RC.esc(p.caption || (p.image && p.image.alt) || 'photograph') + ' full size"><span class="frame">' +
          RC.img(p.image, { sizes: L.w + 'vw', eager: i < 4 }) + '</span></button>');
      });
      root.style.gap = L.gap + 'vw';
      root.innerHTML = cols.map(function (c, k) {
        return '<div class="col" style="width:' + L.w + 'vw;padding-top:' + L.cols[k] + 'vw;gap:' + L.gap + 'vw">' + c.join('') + '</div>';
      }).join('');
    });

    root.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-i]');
      if (!b) return;
      RC.viewer.open(photos.map(function (p) { return { image: p.image, caption: p.caption }; }),
        +b.getAttribute('data-i'), book.title);
    });
  });
})();
