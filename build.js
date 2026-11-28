// RajdeepChoudhury.com — build (v2)
//
// Reads everything the CMS (/admin) writes into public/content/, then:
//   1. makes responsive copies of every image (640/1280/2048 px, WebP + JPEG)
//      into public/content/images/_r/ and records each image's width/height;
//   2. renders the pages in templates/ into public/ (Home, Photography,
//      Films, Music, Off Camera) with their content baked in;
//   3. prerenders one page per photobook (public/photobook/<slug>/) and
//      per note (public/off-camera/<slug>/);
//   4. writes public/data/site.json (all content, for anything else).
//
// Cloudflare runs `node build.js` on every push, so CMS edits rebuild the site.
// Dependencies: image-size + marked (required), sharp (optional — without it
// the site still builds, it just serves the original image files).

'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const PUB = path.join(ROOT, 'public');
const CONTENT = path.join(PUB, 'content');
const TPL = path.join(ROOT, 'templates');
const RESP_DIR = path.join(CONTENT, 'images', '_r');
const WIDTHS = [640, 1280, 2048];
const DEFAULT_SITE_URL = 'https://rajdeepchoudhury.choudhuryrajdeep24.workers.dev';
const ACCENTS = { vermilion: '#E4380E', yellow: '#F2B705', blue: '#1D3BE0', black: '#000000' };
const VERSION = Date.now().toString(36);

let imageSize = null, sharp = null, marked = null;
try { imageSize = require('image-size').imageSize; } catch (e) { warn('image-size not installed — image dimensions will be missing'); }
try { sharp = require('sharp'); } catch (e) { warn('sharp not installed — skipping responsive image sizes (originals will be served)'); }
try { marked = require('marked').marked; } catch (e) { warn('marked not installed — using basic markdown'); }

function warn(m) { console.warn('  ! ' + m); }
function log(m) { console.log(m); }

/* ------------------------------------------------------------------ */
/* Reading content                                                      */
/* ------------------------------------------------------------------ */

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { if (fs.existsSync(file)) warn('Could not parse ' + rel(file) + ': ' + e.message); return fallback; }
}
function rel(f) { return path.relative(ROOT, f); }

function readFolder(name, ext) {
  const dir = path.join(CONTENT, name);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith(ext) && !f.startsWith('.')).sort().map(f => ({
    file: f, id: f.slice(0, -ext.length), full: path.join(dir, f)
  }));
}

// Notes are Markdown with JSON front matter (Decap "json-frontmatter"):
//   { "title": "...", ... }\n\nbody...
// Plain "---" YAML-style front matter with simple `key: value` lines also works.
function parseFrontMatter(src) {
  src = src.replace(/^﻿/, '');
  const t = src.trimStart();
  if (t.startsWith('{')) {
    let depth = 0, inStr = false, escp = false, i = 0;
    for (; i < t.length; i++) {
      const c = t[i];
      if (inStr) { if (escp) escp = false; else if (c === '\\') escp = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true;
      else if (c === '{') depth++;
      else if (c === '}') { depth--; if (depth === 0) break; }
    }
    const data = JSON.parse(t.slice(0, i + 1));
    return { data, body: t.slice(i + 1).replace(/^\s*\n/, '') };
  }
  const m = src.match(/^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/);
  if (m) {
    const data = {};
    m[1].split('\n').forEach(line => {
      const k = line.match(/^([A-Za-z0-9_]+):\s*(.*)$/);
      if (!k) return;
      let v = k[2].trim();
      if (/^".*"$/.test(v)) { try { v = JSON.parse(v); } catch (e) { v = v.slice(1, -1); } }
      else if (/^'.*'$/.test(v)) v = v.slice(1, -1).replace(/''/g, "'");
      else if (v === 'true' || v === 'false') v = v === 'true';
      data[k[1]] = v;
    });
    return { data, body: m[2] };
  }
  return { data: {}, body: src };
}

/* ------------------------------------------------------------------ */
/* Images                                                               */
/* ------------------------------------------------------------------ */

const imgCache = new Map();
const imgJobs = [];

// Returns { src, w, h, alt, webp, jpg } synchronously; responsive files are
// generated afterwards by flushImages().
function img(publicPath, alt) {
  if (!publicPath || typeof publicPath !== 'string') return null;
  publicPath = publicPath.trim();
  if (/^https?:\/\//i.test(publicPath)) return { src: publicPath, alt: alt || '' };
  if (!publicPath.startsWith('/')) publicPath = '/' + publicPath;
  const key = publicPath;
  let base = imgCache.get(key);
  if (!base) {
    base = probe(publicPath);
    imgCache.set(key, base);
  }
  return Object.assign({}, base, { alt: alt || '' });
}

function probe(publicPath) {
  const abs = path.join(PUB, decodeURI(publicPath));
  const out = { src: publicPath };
  if (!fs.existsSync(abs)) { warn('Image not found: ' + publicPath); return out; }
  const ext = path.extname(abs).toLowerCase();
  if (imageSize) {
    try {
      const d = imageSize(fs.readFileSync(abs));
      let w = d.width, h = d.height;
      if (d.orientation && d.orientation >= 5) { const t = w; w = h; h = t; } // EXIF rotated
      out.w = w; out.h = h;
    } catch (e) { warn('Could not read size of ' + publicPath); }
  }
  if (ext === '.heic' || ext === '.heif') warn(publicPath + ' is HEIC — browsers can\'t show it. Export it as JPEG and re-upload.');
  if (!sharp || !/\.(jpe?g|png|webp|tiff?|avif)$/.test(ext) || !out.w) return out;

  const IMG_ROOT = path.join(CONTENT, 'images');
  const relNoExt = path.relative(abs.startsWith(IMG_ROOT + path.sep) ? IMG_ROOT : PUB, abs).replace(/\.[^.]+$/, '');
  let widths = WIDTHS.filter(w => w < out.w);
  if (out.w <= WIDTHS[WIDTHS.length - 1]) widths.push(out.w); else widths.push(WIDTHS[WIDTHS.length - 1]);
  widths = Array.from(new Set(widths)).sort((a, b) => a - b);
  const url = (w, e) => '/content/images/_r/' + encodeURI(relNoExt.replace(/\\/g, '/')) + '-' + w + '.' + e;
  widths.forEach(w => ['webp', 'jpg'].forEach(e => {
    imgJobs.push({ src: abs, w, fmt: e, dest: path.join(RESP_DIR, relNoExt + '-' + w + '.' + e) });
  }));
  out.webp = widths.map(w => url(w, 'webp') + ' ' + w + 'w').join(', ');
  out.jpg = widths.map(w => url(w, 'jpg') + ' ' + w + 'w').join(', ');
  const mid = widths.find(w => w >= 1280) || widths[widths.length - 1];
  out.src = url(mid, 'jpg');
  return out;
}

async function flushImages() {
  if (!imgJobs.length) return;
  let made = 0, kept = 0, failed = 0;
  const queue = imgJobs.slice();
  async function worker() {
    while (queue.length) {
      const j = queue.shift();
      try {
        if (fs.existsSync(j.dest) && fs.statSync(j.dest).mtimeMs >= fs.statSync(j.src).mtimeMs) { kept++; continue; }
        fs.mkdirSync(path.dirname(j.dest), { recursive: true });
        let p = sharp(j.src, { failOn: 'none' }).rotate().resize({ width: j.w, withoutEnlargement: true });
        p = j.fmt === 'webp' ? p.webp({ quality: 78 }) : p.flatten({ background: '#ffffff' }).jpeg({ quality: 82, mozjpeg: true, progressive: true });
        await p.toFile(j.dest);
        made++;
      } catch (e) { failed++; warn('Resize failed for ' + rel(j.src) + ': ' + e.message); }
    }
  }
  await Promise.all([1, 2, 3, 4].map(worker));
  log('Images: ' + made + ' made, ' + kept + ' up to date' + (failed ? ', ' + failed + ' failed' : '') + '.');
}

/* ------------------------------------------------------------------ */
/* Helpers                                                              */
/* ------------------------------------------------------------------ */

function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function str(v) { return v == null ? '' : String(v).trim(); }
function num(v, d) { const n = parseFloat(v); return isFinite(n) ? n : d; }
function slugify(s) {
  return str(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'untitled';
}
function joinMeta(parts) { return parts.map(str).filter(Boolean).join(' — '); }
function byOrder(a, b) { return num(a.order, 9999) - num(b.order, 9999) || str(a.title).localeCompare(str(b.title)); }
function md(text) {
  text = str(text);
  if (!text) return '';
  if (marked) return marked.parse(text, { gfm: true, breaks: false });
  return text.split(/\n{2,}/).map(p => '<p>' + esc(p).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/\[(.+?)\]\((.+?)\)/g, '<a href="$2">$1</a>').replace(/\n/g, '<br>') + '</p>').join('\n');
}
function plain(html) { return String(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); }
function clip(s, n) { s = plain(s); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s; }

function youtubeId(v) {
  v = str(v);
  if (!v) return '';
  const m = v.match(/(?:youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/|\/live\/)([A-Za-z0-9_-]{11})/);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{11}$/.test(v) ? v : '';
}
function parseRatio(v, poster) {
  v = str(v).replace(/\s/g, '');
  const m = v.match(/^(\d+(?:\.\d+)?)[:/x](\d+(?:\.\d+)?)$/);
  if (m) return +(m[1] / m[2]).toFixed(4);
  if (poster && poster.w && poster.h && !poster.yt) return +(poster.w / poster.h).toFixed(4);
  return 16 / 9;
}
function fmtDate(v) {
  const d = new Date(v);
  if (isNaN(d)) return str(v);
  const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return d.getUTCDate() + ' ' + M[d.getUTCMonth()] + ' ' + d.getUTCFullYear();
}

/* ------------------------------------------------------------------ */
/* Load + normalise every collection                                    */
/* ------------------------------------------------------------------ */

function load() {
  const cfg = fs.existsSync(path.join(PUB, 'admin', 'config.yml')) ? fs.readFileSync(path.join(PUB, 'admin', 'config.yml'), 'utf8') : '';
  const siteUrl = ((cfg.match(/^site_url:\s*["']?([^"'\s#]+)/m) || [])[1] || DEFAULT_SITE_URL).replace(/\/+$/, '');

  // 1. Settings
  const s = readJSON(path.join(CONTENT, 'settings.json'), {});
  const L = s.links || {};
  const email = str(L.email).replace(/^mailto:/i, '');
  const settings = {
    bio_title: str(s.bio_title) || 'Photographs, films & random thoughts',
    bio: (Array.isArray(s.bio) ? s.bio : [s.bio]).map(p => typeof p === 'object' && p ? p.text : p).map(str).filter(Boolean),
    description: str(s.description),
    accent: ACCENTS[str(s.accent).toLowerCase()] || (/^#[0-9a-f]{6}$/i.test(str(s.accent)) ? s.accent : ACCENTS.vermilion),
    share_image: s.share_image ? img(s.share_image, '') : null,
    links: {
      youtube: str(L.youtube), instagram: str(L.instagram), spotify: str(L.spotify),
      apple_music: str(L.apple_music), email: email ? 'mailto:' + email : ''
    }
  };

  // 3. Frames
  const frames = readFolder('frames', '.json').map(f => {
    const d = readJSON(f.full, {});
    const title = str(d.title), place = str(d.place);
    return {
      type: 'frame', slug: f.id, title, place, date: str(d.date),
      caption: joinMeta([title, place]),
      image: img(d.image, str(d.alt) || joinMeta([title, place])),
      show: d.show_on_photography !== false, order: d.order
    };
  }).filter(f => f.image).sort(byOrder);

  // 4. Photobooks
  const books = readFolder('photobooks', '.json').map(f => {
    const d = readJSON(f.full, {});
    const title = str(d.title) || f.id;
    const photos = (Array.isArray(d.photos) ? d.photos : []).map(p => {
      if (typeof p === 'string') p = { image: p };
      return p && p.image ? { image: img(p.image, str(p.alt) || str(p.caption) || title), caption: str(p.caption) } : null;
    }).filter(Boolean);
    const cover = d.cover ? img(d.cover, title + ' — photobook cover') : (photos[0] ? Object.assign({}, photos[0].image, { alt: title + ' — photobook cover' }) : null);
    const slug = slugify(str(d.slug) || f.id);
    return {
      type: 'photobook', id: f.id, slug, title, href: '/photobook/' + slug + '/', cover,
      intro_html: md(d.intro), theme: str(d.theme), place: str(d.place), year: str(d.year), camera: str(d.camera),
      photos, order: d.order
    };
  }).sort(byOrder);
  const seen = new Set();
  books.forEach(b => { let s = b.slug, i = 2; while (seen.has(s)) s = b.slug + '-' + i++; b.slug = s; b.href = '/photobook/' + s + '/'; seen.add(s); });
  books.forEach(b => {
    b.meta = joinMeta([b.theme, b.place, b.year, b.photos.length ? b.photos.length + (b.photos.length === 1 ? ' photograph' : ' photographs') : '', b.camera]);
  });

  // 5. Text spots
  const words = readFolder('words', '.json').map(f => {
    const d = readJSON(f.full, {});
    return { type: 'word', text: str(d.text), style: /^(line|note|plain)$/.test(d.style) ? d.style : 'plain', order: d.order };
  }).filter(w => w.text);

  // 6. Films
  const films = readFolder('films', '.json').map(f => {
    const d = readJSON(f.full, {});
    const id = youtubeId(d.youtube_id || d.youtube_url);
    const title = str(d.title) || 'Untitled';
    let poster = d.poster ? img(d.poster, '') : null;
    if (!poster && id) poster = { src: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg', w: 480, h: 360, alt: '', yt: true };
    const type = str(d.type) || 'Film';
    return {
      type: 'film', slug: f.id, title, youtube_id: id, poster, ratio: parseRatio(d.ratio, poster),
      kind: type, lede: str(d.lede), body: str(d.body), year: str(d.year), runtime: str(d.runtime),
      meta: joinMeta([type, d.year, d.runtime]), pinned: !!(d.pinned || d.featured), order: d.order
    };
  }).filter(f => f.youtube_id || f.poster);
  films.sort((a, b) => (b.pinned - a.pinned) || byOrder(a, b));

  // 7. Music
  const m = readJSON(path.join(CONTENT, 'music.json'), null);
  const music = m && str(m.title) ? {
    title: str(m.title), artwork: img(m.artwork, str(m.title) + ' — single artwork'),
    year: str(m.year), runtime: str(m.runtime), note: str(m.note),
    meta: joinMeta(['Single', m.year, m.runtime]),
    preview: str(m.preview_mp3), preview_start: num(m.preview_start, 0),
    spotify_url: str(m.spotify_url), apple_music_url: str(m.apple_music_url),
    spotify_embed: spotifyEmbed(m.spotify_url),
    credits: (Array.isArray(m.credits) ? m.credits : []).map(c => ({ role: str(c && c.role), name: str(c && c.name) })).filter(c => c.role || c.name)
  } : null;

  // 8. Notes
  const notes = readFolder('notes', '.md').map(f => {
    let fm;
    try { fm = parseFrontMatter(fs.readFileSync(f.full, 'utf8')); } catch (e) { warn('Could not parse ' + rel(f.full) + ': ' + e.message); return null; }
    const d = fm.data;
    if (d.draft === true) return null;
    const title = str(d.title);
    if (!title) return null;
    const body = renderNoteBody(fm.body);
    const words = plain(body.html).split(' ').filter(Boolean).length;
    return {
      title, slug: slugify(str(d.slug) || f.id.replace(/^\d{4}-\d{2}-\d{2}-/, '')), date: str(d.date),
      dateLabel: fmtDate(d.date), place: str(d.place), dek: str(d.dek), standfirst: str(d.standfirst),
      lead: d.lead_image ? img(d.lead_image, str(d.lead_alt) || str(d.lead_caption) || title) : null,
      lead_caption: str(d.lead_caption),
      minutes: Math.max(1, Math.round(words / 220)), body_html: body.html, firstImage: body.firstImage
    };
  }).filter(Boolean);
  notes.sort((a, b) => (new Date(b.date) - new Date(a.date)) || a.title.localeCompare(b.title));
  const ns = new Set();
  notes.forEach(n => { let s = n.slug, i = 2; while (ns.has(s)) s = n.slug + '-' + i++; n.slug = s; n.href = '/off-camera/' + s + '/'; ns.add(s); });

  // 2. Home featured — photobooks, frames and films only.
  const h = readJSON(path.join(CONTENT, 'home.json'), {});
  const refs = Array.isArray(h) ? h : (h.items || []);
  const find = (list, ref) => list.find(x => x.slug === ref || x.id === ref || slugify(x.title) === slugify(ref));
  const home = refs.map(r => {
    const t = str(r && r.type), ref = str(r && r.ref);
    if (t === 'photobook') { const b = find(books, ref); return b && b.cover ? pick(b, ['type', 'title', 'href', 'cover']) : miss(t, ref); }
    if (t === 'frame') { const f = find(frames, ref); return f ? pick(f, ['type', 'title', 'place', 'caption', 'image']) : miss(t, ref); }
    if (t === 'film') { const f = find(films, ref); return f ? pick(f, ['type', 'title', 'youtube_id', 'poster', 'ratio', 'meta']) : miss(t, ref); }
    if (t) warn('Home: "' + t + '" items are not allowed on the home page (only photobook, frame, film) — skipped');
    return null;
  }).filter(Boolean);

  // Photography: books + frames + text spots, one ordered list.
  const photography = [].concat(
    books.filter(b => b.cover).map(b => pick(b, ['type', 'title', 'href', 'cover', 'order'])),
    frames.filter(f => f.show).map(f => pick(f, ['type', 'title', 'caption', 'image', 'order'])),
    words
  ).sort((a, b) => num(a.order, 9999) - num(b.order, 9999));

  return { siteUrl, settings, frames, books, words, films, music, notes, home, photography };
}
function pick(o, keys) { const r = {}; keys.forEach(k => { if (o[k] !== undefined) r[k] = o[k]; }); return r; }
function miss(t, ref) { warn('Home: could not find ' + t + ' "' + ref + '" — skipped'); return null; }

function spotifyEmbed(u) {
  const m = str(u).match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(track|album)\/([A-Za-z0-9]+)/);
  return m ? 'https://open.spotify.com/embed/' + m[1] + '/' + m[2] : '';
}

/* Note bodies: Markdown plus two blocks the CMS editor inserts —
     {{< quote >}}The line{{< /quote >}}
     {{< photo src="/content/images/notes/x.jpg" caption="..." alt="..." >}}  */
function attr(s, name) {
  const m = s.match(new RegExp(name + '="([^"]*)"'));
  return m ? m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&') : '';
}
function renderNoteBody(src) {
  const re = /\{\{\\?<\s*quote\s*>\}\}([\s\S]*?)\{\{\\?<\s*\/quote\s*>\}\}|\{\{\\?<\s*photo\b([^>]*?)>\}\}/g;
  const out = [];
  let last = 0, m, firstImage = null;
  const prose = t => { if (t.trim()) out.push('<div class="prose">' + md(t) + '</div>'); };
  while ((m = re.exec(src))) {
    prose(src.slice(last, m.index));
    if (m[1] !== undefined) {
      out.push('<blockquote class="pull"><p>“' + esc(m[1].trim().replace(/^["“]|["”]$/g, '')) + '”</p></blockquote>');
    } else {
      const a = m[2], im = img(attr(a, 'src'), attr(a, 'alt') || attr(a, 'caption'));
      if (im) {
        if (!firstImage) firstImage = im;
        out.push('<figure class="inline-photo">' + picture(im, '(max-width: 699px) 88vw, 36vw') +
          (attr(a, 'caption') ? '<figcaption class="meta">' + esc(attr(a, 'caption')) + '</figcaption>' : '') + '</figure>');
      }
    }
    last = re.lastIndex;
  }
  prose(src.slice(last));
  return { html: out.join('\n'), firstImage };
}

// Server-side twin of RC.img() in public/assets/site.js.
function picture(im, sizes, eager) {
  if (!im || !im.src) return '';
  const dims = im.w && im.h ? ' width="' + im.w + '" height="' + im.h + '"' : '';
  return '<picture class="pic">' +
    (im.webp ? '<source type="image/webp" srcset="' + esc(im.webp) + '" sizes="' + sizes + '">' : '') +
    '<img src="' + esc(im.src) + '"' + (im.jpg ? ' srcset="' + esc(im.jpg) + '" sizes="' + sizes + '"' : '') + dims +
    ' alt="' + esc(im.alt) + '" loading="' + (eager ? 'eager' : 'lazy') + '" decoding="async"' + (eager ? ' fetchpriority="high"' : '') + '></picture>';
}

/* ------------------------------------------------------------------ */
/* Templates                                                            */
/* ------------------------------------------------------------------ */

const tplCache = {};
function tpl(name) {
  if (!tplCache[name]) tplCache[name] = fs.readFileSync(path.join(TPL, name), 'utf8');
  return tplCache[name];
}
function render(name, vars, current) {
  let html = tpl(name).replace(/\{\{>\s*([\w-]+)\s*\}\}/g, (_, p) => tpl('partials/' + p + '.html'));
  // one pass, so inserted content is never re-scanned for tokens
  html = html.replace(/\{\{\{\s*([\w.]+)\s*\}\}\}|\{\{\s*([\w.]+)\s*\}\}/g, (_, raw, k) =>
    raw ? (vars[raw] == null ? '' : String(vars[raw])) : esc(vars[k]));
  if (current) html = html.replace('data-nav="' + current + '"', 'data-nav="' + current + '" aria-current="page"');
  return html;
}
function jsonForScript(o) { return JSON.stringify(o).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, ' '); }

function write(relPath, html) {
  const f = path.join(PUB, relPath);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, html);
}
function rmGenerated(dir, keepFiles) {
  const d = path.join(PUB, dir);
  if (!fs.existsSync(d)) return;
  fs.readdirSync(d, { withFileTypes: true }).forEach(e => {
    if (e.isDirectory()) fs.rmSync(path.join(d, e.name), { recursive: true, force: true });
    else if (!keepFiles) fs.rmSync(path.join(d, e.name), { force: true });
  });
}

/* ------------------------------------------------------------------ */
/* Pages                                                                */
/* ------------------------------------------------------------------ */

function build(site) {
  const S = site.settings;
  const abs = u => !u ? '' : /^https?:/.test(u) ? u : site.siteUrl + u;
  const firstImg = () => {
    const h = site.home[0];
    return S.share_image || (h && (h.cover || h.image || h.poster)) || (site.books[0] && site.books[0].cover) || null;
  };
  const defaultDesc = S.description || S.bio[0] || 'Photographs, films and random thoughts by Rajdeep Choudhury.';
  const base = (o) => Object.assign({
    v: VERSION, accent: S.accent, og_type: 'website',
    description: clip(defaultDesc, 180), og_image: abs((firstImg() || {}).src)
  }, o);
  const tplExists = n => fs.existsSync(path.join(TPL, n));
  const pages = [];

  // Home
  if (tplExists('index.html')) {
    const L = S.links;
    const rows = [
      ['YouTube', 'Watch', L.youtube], ['Instagram', 'Follow', L.instagram], ['Spotify', 'Listen', L.spotify],
      ['Apple Music', 'Listen', L.apple_music], ['Mail', 'Write', L.email]
    ].filter(r => r[2]).map(r =>
      '<a href="' + esc(r[2]) + '" class="row fade"' + (/^https?:/.test(r[2]) ? ' rel="noopener"' : '') + '>' +
      '<span class="big">' + r[0] + '</span><span class="small">' + r[1] + ' ↗</span></a>').join('\n      ');
    write('index.html', render('index.html', base({
      title: 'Rajdeep Choudhury — Photographs, films & random thoughts', url: site.siteUrl + '/',
      bio_title: S.bio_title, bio_html: S.bio.map(p => '<p>' + esc(p) + '</p>').join(''),
      links_html: rows, data: jsonForScript({ home: site.home })
    }), 'home'));
    pages.push('/');
  }

  // Photography
  if (tplExists('photography.html')) {
    write('photography/index.html', render('photography.html', base({
      title: 'Photography — Rajdeep Choudhury', url: site.siteUrl + '/photography/',
      description: 'Photobooks and single frames by Rajdeep Choudhury.',
      data: jsonForScript({ photography: site.photography })
    }), 'photography'));
    pages.push('/photography/');
  }

  // Photobooks
  rmGenerated('photobook');
  if (tplExists('photobook.html')) {
    site.books.forEach((b, i) => {
      const next = site.books[(i + 1) % site.books.length];
      write('photobook/' + b.slug + '/index.html', render('photobook.html', base({
        title: b.title + ' — Photobook — Rajdeep Choudhury', url: site.siteUrl + b.href, og_type: 'article',
        description: clip(b.intro_html || b.meta || ('A photobook by Rajdeep Choudhury: ' + b.title), 180),
        og_image: abs((b.cover || {}).src) || base({}).og_image,
        book_title: b.title, intro_html: b.intro_html, book_meta: b.meta,
        next_href: next.href, next_title: next.title, next_hidden: site.books.length < 2 ? 'hidden' : '',
        data: jsonForScript({ book: { title: b.title, photos: b.photos } })
      }), 'photography'));
      pages.push(b.href);
    });
  }

  // Films
  if (tplExists('films.html')) {
    write('films/index.html', render('films.html', base({
      title: 'Films — Rajdeep Choudhury', url: site.siteUrl + '/films/',
      description: 'Travel films, vlogs and piano covers by Rajdeep Choudhury.',
      og_image: abs(((site.films[0] || {}).poster || {}).src) || base({}).og_image,
      youtube_url: S.links.youtube || 'https://youtube.com',
      data: jsonForScript({ films: site.films })
    }), 'films'));
    pages.push('/films/');
  }

  // Music
  if (tplExists('music.html')) {
    write('music/index.html', render('music.html', base({
      title: 'Music — Rajdeep Choudhury', url: site.siteUrl + '/music/',
      description: site.music ? clip(site.music.title + ' — ' + (site.music.note || 'a single by Rajdeep Choudhury'), 180) : 'Music by Rajdeep Choudhury.',
      og_image: abs(((site.music || {}).artwork || {}).src) || base({}).og_image,
      data: jsonForScript({ music: site.music })
    }), 'music'));
    pages.push('/music/');
  }

  // Off Camera list + notes
  rmGenerated('off-camera', true);
  if (tplExists('off-camera.html')) {
    const rows = site.notes.map(n =>
      '<a href="' + n.href + '" class="note-row hov">' +
      '<span class="nr-text"><span class="nr-title">' + esc(n.title) + '</span>' +
      (n.dek ? '<span class="nr-dek">' + esc(n.dek) + '</span>' : '') + '</span>' +
      '<span class="nr-meta meta">' + esc(joinMeta([n.dateLabel, n.minutes + ' min'])) + '</span></a>').join('\n      ');
    write('off-camera/index.html', render('off-camera.html', base({
      title: 'Off Camera — Rajdeep Choudhury', url: site.siteUrl + '/off-camera/',
      description: 'Random thoughts, written when the camera’s away.',
      rows_html: rows, list_hidden: site.notes.length ? '' : 'hidden'
    }), 'off-camera'));
    pages.push('/off-camera/');
  }
  if (tplExists('note.html')) {
    site.notes.forEach((n, i) => {
      const newer = site.notes[i - 1], older = site.notes[i + 1];
      const navRow = (label, o, arrowFirst) => !o ? '' :
        '<a href="' + o.href + '" class="row hov"><span class="small">' + label + '</span>' +
        '<span class="big note-next">' + (arrowFirst ? '← ' : '') + esc(o.title) + (arrowFirst ? '' : ' →') + '</span></a>';
      const nav = navRow('Next note', older, false) + navRow('Previous note', newer, true);
      const og = n.lead || n.firstImage;
      write('off-camera/' + n.slug + '/index.html', render('note.html', base({
        title: n.title + ' — Off Camera — Rajdeep Choudhury', url: site.siteUrl + n.href, og_type: 'article',
        description: clip(n.standfirst || n.dek || n.body_html, 180),
        og_image: abs((og || {}).src) || base({}).og_image,
        note_title: n.title, standfirst: n.standfirst, standfirst_hidden: n.standfirst ? '' : 'hidden',
        note_meta: joinMeta([n.dateLabel, n.place, n.minutes + ' min read']),
        lead_html: n.lead ? '<figure class="lead">' + picture(n.lead, '(max-width: 699px) 88vw, 84vw', true) +
          (n.lead_caption ? '<figcaption class="meta">' + esc(n.lead_caption) + '</figcaption>' : '') + '</figure>' : '',
        body_html: n.body_html, nav_html: nav, nav_hidden: nav ? '' : 'hidden'
      }), 'off-camera'));
      pages.push(n.href);
    });
  }

  // Everything, for anything else that wants it.
  write('data/site.json', JSON.stringify({
    settings: S, home: site.home, photography: site.photography,
    photobooks: site.books.map(b => pick(b, ['slug', 'title', 'href', 'cover', 'meta', 'photos'])),
    films: site.films, music: site.music,
    notes: site.notes.map(n => pick(n, ['title', 'slug', 'href', 'date', 'dateLabel', 'place', 'dek', 'minutes']))
  }, null, 2));
  return pages;
}

/* ------------------------------------------------------------------ */

(async function main() {
  const t0 = Date.now();
  const site = load();
  log('Content: ' + site.books.length + ' photobook(s), ' + site.frames.length + ' frame(s), ' + site.words.length +
    ' text spot(s), ' + site.films.length + ' film(s), ' + site.notes.length + ' note(s), ' + (site.music ? 1 : 0) + ' single, ' +
    site.home.length + ' home item(s).');
  await flushImages();
  const pages = build(site);
  log('Pages: ' + pages.length + ' written (' + pages.join(', ') + ').');
  log('Done in ' + ((Date.now() - t0) / 1000).toFixed(1) + 's.');
})().catch(e => { console.error(e); process.exit(1); });
