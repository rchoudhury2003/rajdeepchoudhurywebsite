/* Films — stacked one by one, pinned film first (spec §3.4).
   data.films = [{ title, youtube_id, poster:IMG, ratio:Number, lede, body, meta }]
   Each video takes its own shape and plays in place ("lite" embed: the
   YouTube iframe only loads when someone presses play). */
(function () {
  'use strict';
  var esc = RC.esc;

  function shape(r) { return r >= 1.3 ? 'wide' : r >= 1 ? 'square' : 'tall'; }
  function sizes(s) {
    return s === 'wide' ? '(max-width: 699px) 100vw, 84vw' : s === 'square' ? '(max-width: 699px) 88vw, 56vw' : '(max-width: 699px) 80vw, 36vw';
  }
  function poster(f, i) {
    var s = shape(f.ratio || 16 / 9);
    return RC.img(f.poster, { sizes: sizes(s), eager: i === 0, alt: '' }) +
      '<button type="button" class="play lg" data-play="' + i + '" aria-label="Play ' + esc(f.title) + '">' +
      '<svg aria-hidden="true" width="22" height="24" viewBox="0 0 22 24"><path d="M4 2l16 10L4 22z" fill="currentColor"/></svg></button>';
  }

  RC.data().then(function (d) {
    var films = d.films || [];
    var root = document.getElementById('films');
    if (!root) return;
    root.innerHTML = films.map(function (f, i) {
      var r = f.ratio || 16 / 9;
      return '<article class="film" aria-labelledby="film-' + i + '">' +
        '<div class="film-text">' +
        '<div class="ft-left"><h2 id="film-' + i + '" class="serif-title">' + esc(f.title) + '</h2></div>' +
        '<div class="ft-right body-text">' +
        (f.lede ? '<p>' + esc(f.lede) + '</p>' : '') + (f.body ? '<p>' + esc(f.body) + '</p>' : '') +
        (f.meta ? '<span class="meta">' + esc(f.meta) + '</span>' : '') + '</div></div>' +
        '<div class="film-video ' + shape(r) + '"><div class="screen" data-i="' + i + '" style="aspect-ratio:' + r + '">' +
        poster(f, i) + '</div></div></article>';
    }).join('');

    var playing = null;
    root.addEventListener('click', function (e) {
      var b = e.target.closest('[data-play]');
      if (!b) return;
      var i = +b.getAttribute('data-play'), f = films[i];
      if (!f.youtube_id) return;
      if (playing && playing !== b.parentNode) {   // only one film plays at a time
        var j = +playing.getAttribute('data-i');
        playing.innerHTML = poster(films[j], j);
      }
      playing = b.parentNode;
      playing.innerHTML = RC.ytEmbed(f.youtube_id, f.title);
      var fr = playing.querySelector('iframe'); if (fr) fr.focus();
    });
  });
})();
