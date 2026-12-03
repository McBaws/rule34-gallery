// ==UserScript==
// @name         Rule34 Gallery
// @namespace    rule34-gallery
// @version      0.1.0
// @description  4chan-X style gallery mode for rule34.xxx search results: fit-to-screen viewer, thumbnail strip, zoom/pan, video navigation, one-key original download, ambidextrous hotkeys.
// @match        https://rule34.xxx/*
// @match        https://www.rule34.xxx/*
// @grant        GM_download
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @connect      rule34.xxx
// @run-at       document-idle
// @noframes
// ==/UserScript==

(() => {
  'use strict';

  /* ------------------------------------------------------------------ *
   * Utilities
   * ------------------------------------------------------------------ */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  /* global GM_download, GM_xmlhttpRequest, GM_getValue, GM_setValue, GM_registerMenuCommand */
  const GM = {
    download: typeof GM_download === 'function' ? GM_download : null,
    xhr: typeof GM_xmlhttpRequest === 'function' ? GM_xmlhttpRequest : null,
    get: typeof GM_getValue === 'function' ? GM_getValue : null,
    set: typeof GM_setValue === 'function' ? GM_setValue : null,
    menu: typeof GM_registerMenuCommand === 'function' ? GM_registerMenuCommand : null,
  };

  function h(tag, props = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids) if (c != null) el.append(c);
    return el;
  }

  /* ------------------------------------------------------------------ *
   * Settings
   * ------------------------------------------------------------------ */
  const ACTIONS = [
    ['toggle', 'Open / close gallery'],
    ['next', 'Next post'],
    ['prev', 'Previous post'],
    ['nextVid', 'Next video / GIF'],
    ['prevVid', 'Previous video / GIF'],
    ['fit', 'Toggle fit (whole ↔ fill) · reset zoom if zoomed'],
    ['zoomIn', 'Zoom in'],
    ['zoomOut', 'Zoom out'],
    ['download', 'Download original file'],
    ['play', 'Play / pause video'],
    ['mute', 'Mute / unmute video'],
    ['openPost', 'Open post page in new tab'],
    ['thumbs', 'Show / hide thumbnail strip'],
    ['help', 'Show keyboard help'],
  ];

  // Each action: [left-hand key (near WASD), right-hand key (near arrows)]
  const DEFAULT_KEYS = {
    toggle: ['g', 'Enter'],
    next: ['s', 'ArrowDown'],
    prev: ['w', 'ArrowUp'],
    nextVid: ['d', 'ArrowRight'],
    prevVid: ['a', 'ArrowLeft'],
    fit: ['f', '.'],
    zoomIn: ['e', '='],
    zoomOut: ['q', '-'],
    download: ['r', '/'],
    play: [' ', "'"],
    mute: ['x', ','],
    openPost: ['c', ';'],
    thumbs: ['t', ']'],
    help: ['h', '?'],
  };

  const DEFAULTS = {
    keys: DEFAULT_KEYS,
    fitMode: 'contain', // 'contain' = whole file on screen, 'fill' = fill the other axis and scroll
    upscale: true,
    useSample: false,
    wheelNav: true,
    gifsAsVideos: true,
    autoplay: true,
    loopVideo: true,
    muted: true,
    volume: 0.5,
    showThumbs: true,
    blacklist: true,
    clickBackdropClose: true,
    prefetch: 2,
    filename: 'rule34_{id}.{ext}',
  };

  const store = {
    get(k, d) {
      try {
        if (GM.get) { const v = GM.get(k); return v === undefined ? d : v; }
        const v = localStorage.getItem('r34g:' + k);
        return v == null ? d : JSON.parse(v);
      } catch { return d; }
    },
    set(k, v) {
      try {
        if (GM.set) GM.set(k, v);
        else localStorage.setItem('r34g:' + k, JSON.stringify(v));
      } catch { /* ignore */ }
    },
  };

  function loadSettings() {
    const s = store.get('settings', {}) || {};
    const keys = {};
    for (const [a] of ACTIONS) keys[a] = Array.isArray(s.keys?.[a]) ? s.keys[a].slice(0, 2) : DEFAULT_KEYS[a].slice();
    return { ...DEFAULTS, ...s, keys };
  }
  let S = loadSettings();
  const saveSettings = () => store.set('settings', S);

  const downloaded = new Set(store.get('downloaded', []));
  function markDownloaded(id) {
    downloaded.add(id);
    let arr = [...downloaded];
    if (arr.length > 20000) arr = arr.slice(-20000);
    store.set('downloaded', arr);
  }

  /* ------------------------------------------------------------------ *
   * Keys
   * ------------------------------------------------------------------ */
  const normKey = (k) => (k && k.length === 1 ? k.toLowerCase() : k);
  const KEY_NAMES = { ' ': 'Space', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Escape: 'Esc' };
  const keyName = (k) => (!k ? '—' : KEY_NAMES[k] || (k.length === 1 ? k.toUpperCase() : k));

  function actionFor(e) {
    let k = normKey(e.key);
    if (k === '+') k = '='; // Shift+= is still "zoom in"
    if (k === '_') k = '-';
    for (const [a] of ACTIONS) if (S.keys[a].some((x) => x && normKey(x) === k)) return a;
    return null;
  }

  /* ------------------------------------------------------------------ *
   * Page parsing
   * ------------------------------------------------------------------ */
  const ANIM_TAGS = new Set(['video', 'animated', 'webm', 'mp4', 'sound', 'has_audio', 'gif', 'animated_gif']);

  function getBlacklist() {
    if (!S.blacklist) return [];
    const m = document.cookie.match(/(?:^|;\s*)tag_blacklist=([^;]*)/);
    if (!m) return [];
    let v = m[1];
    for (let i = 0; i < 2; i++) { try { v = decodeURIComponent(v); } catch { break; } }
    if (!/\s/.test(v)) v = v.replace(/\+/g, ' ');
    return v.split(/\s+/).map((t) => t.trim().toLowerCase()).filter((t) => t && !t.startsWith('-'));
  }

  function parseThumbs(root, base) {
    let anchors = $$('span.thumb > a, div.thumb > a, .thumb a[href*="s=view"]', root);
    if (!anchors.length) anchors = $$('a[href*="page=post"][href*="s=view"]', root).filter((a) => a.querySelector('img'));
    const seen = new Set();
    const out = [];
    for (const a of anchors) {
      const img = a.querySelector('img');
      if (!img) continue;
      let url;
      try { url = new URL(a.getAttribute('href'), base); } catch { continue; }
      const id = url.searchParams.get('id') || (a.id || '').replace(/^p/, '');
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const thumbRaw = img.getAttribute('data-src') || img.getAttribute('data-original') || img.getAttribute('src') || '';
      const tokens = (img.getAttribute('title') || img.getAttribute('alt') || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
      const tags = tokens.filter((t) => !/^(score|rating):/.test(t));
      const styleish = (img.getAttribute('style') || '') + ' ' + (img.getAttribute('class') || '');
      out.push({
        id,
        postUrl: url.href,
        thumb: thumbRaw ? new URL(thumbRaw, base).href : '',
        tags,
        tokens,
        hintAnim: tags.some((t) => ANIM_TAGS.has(t)) || /0000ff|webm|video/i.test(styleish),
        info: null,
        p: null,
        pageEl: root === document ? a : null,
        idx: -1,
        thumbEl: null,
      });
    }
    return out;
  }

  const hasPaginator = (doc) => !!$('#paginator, .pagination', doc);

  function findNextLink(doc, base) {
    const a = $('#paginator a[alt="next"], .pagination a[alt="next"], a[rel="next"]', doc) ||
      $$('#paginator a, .pagination a', doc).find((x) => /^\s*(>|›|»|next)\s*$/i.test(x.textContent) && !/^\s*»\s*$/.test(x.textContent));
    if (!a) return null;
    try { return new URL(a.getAttribute('href'), base).href; } catch { return null; }
  }

  function computeNext(base, count) {
    const u = new URL(base);
    u.searchParams.set('pid', String((parseInt(u.searchParams.get('pid'), 10) || 0) + count));
    return u.href;
  }

  function absUrl(u, base) {
    if (!u) return null;
    u = u.trim();
    if (/^\/\/(images|samples|thumbnails)\//.test(u)) u = 'https://wimg.rule34.xxx' + u.slice(1);
    try { return new URL(u, base).href; } catch { return null; }
  }

  function parseView(html, base) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const vid = $('video source[src], video[src]', doc);
    const videoUrl = vid && absUrl(vid.getAttribute('src'), base);
    const origA = $$('a', doc).find((a) => /^\s*original\s+image\s*$/i.test(a.textContent));
    const origUrl = origA && absUrl(origA.getAttribute('href'), base);

    let scriptUrl = null;
    const m = html.match(/\bimage\s*=\s*\{([^}]*)\}/);
    if (m) {
      const o = {};
      m[1].replace(/['"](\w+)['"]\s*:\s*['"]?([^'",}]*)['"]?/g, (_, k, v) => { o[k] = v.trim(); });
      if (o.domain && o.dir && o.img) {
        scriptUrl = absUrl(o.domain.replace(/\/+$/, '') + '/' + (o.base_dir || 'images') + '/' + o.dir + '/' + o.img, base);
      }
    }
    const og = $('meta[property="og:image"]', doc);
    const ogUrl = og && absUrl(og.getAttribute('content'), base);
    const imgEl = $('#image', doc);
    const imgUrl = imgEl && absUrl(imgEl.getAttribute('src'), base);

    const fileUrl = videoUrl || origUrl || scriptUrl || (ogUrl && !/thumbnail_/.test(ogUrl) ? ogUrl : null) || imgUrl;
    if (!fileUrl) throw new Error('No media found on post page (deleted, login-only, or a captcha page?)');

    const fname = new URL(fileUrl).pathname.split('/').pop() || 'file';
    const dot = fname.lastIndexOf('.');
    const ext = (dot > 0 ? fname.slice(dot + 1) : 'jpg').toLowerCase();
    const md5 = dot > 0 ? fname.slice(0, dot) : fname;
    const type = /^(mp4|webm|m4v|mov|mkv|ogv)$/.test(ext) ? 'video' : ext === 'gif' ? 'gif' : 'image';
    return { fileUrl, sampleUrl: imgUrl && /\/samples\//.test(imgUrl) ? imgUrl : null, type, ext, md5 };
  }

  const displayUrlOf = (info) => (info.type === 'image' && S.useSample && info.sampleUrl ? info.sampleUrl : info.fileUrl);

  /* ------------------------------------------------------------------ *
   * Network
   * ------------------------------------------------------------------ */
  function gmText(url) {
    return new Promise((res, rej) => {
      GM.xhr({
        method: 'GET', url,
        onload: (r) => (r.status >= 200 && r.status < 300 ? res(r.responseText) : rej(new Error('HTTP ' + r.status))),
        onerror: () => rej(new Error('Network error')),
        ontimeout: () => rej(new Error('Timeout')),
      });
    });
  }

  async function getText(url, tries = 3) {
    for (let i = 0; ; i++) {
      let r;
      try {
        r = await fetch(url, { credentials: 'include' });
      } catch (e) {
        if (i < tries - 1) { await sleep(700 * (i + 1)); continue; }
        if (GM.xhr) return gmText(url);
        throw e;
      }
      if (r.ok) return r.text();
      if ((r.status === 429 || r.status >= 500) && i < tries - 1) { await sleep(1200 * (i + 1) ** 2); continue; }
      throw new Error('HTTP ' + r.status);
    }
  }

  // Resolve queue: fetch post pages to find the original file URL.
  const queue = [];
  let active = 0;
  const MAX_CONCURRENT = 3;

  function resolve(item, priority = false) {
    if (item.info) return Promise.resolve(item.info);
    if (!item.p) {
      item.p = new Promise((res, rej) => {
        const job = { item, res, rej };
        if (priority) queue.unshift(job); else queue.push(job);
        pump();
      });
    } else if (priority) {
      const i = queue.findIndex((j) => j.item === item);
      if (i > 0) queue.unshift(queue.splice(i, 1)[0]);
    }
    return item.p;
  }

  function pump() {
    while (active < MAX_CONCURRENT && queue.length) {
      const job = queue.shift();
      active++;
      getText(job.item.postUrl)
        .then((html) => {
          job.item.info = parseView(html, job.item.postUrl);
          setBadge(job.item);
          job.res(job.item.info);
        })
        .catch((err) => { job.item.p = null; job.rej(err); })
        .finally(() => { active--; pump(); });
    }
  }

  const preCache = new Map();
  function prefetch(item) {
    if (!item) return;
    resolve(item).then((info) => {
      if (info.type === 'video') return;
      const url = displayUrlOf(info);
      if (preCache.has(url)) return;
      const im = new Image();
      im.decoding = 'async';
      im.src = url;
      preCache.set(url, im);
      if (preCache.size > 8) preCache.delete(preCache.keys().next().value);
    }).catch(() => {});
  }
  function prefetchAround(i) {
    for (let d = 1; d <= S.prefetch; d++) prefetch(G.items[i + d]);
    prefetch(G.items[i - 1]);
  }

  /* ------------------------------------------------------------------ *
   * Gallery state
   * ------------------------------------------------------------------ */
  const G = {
    items: [],
    byId: new Map(),
    idx: 0,
    open: false,
    inited: false,
    nextPageUrl: null,
    exhausted: false,
    loading: null,
    blacklist: [],
  };
  let view = null; // { item, el, natW, natH, zoom, tx, ty, dw, dh, ready }

  function addItems(items) {
    let n = 0;
    for (const it of items) {
      if (G.byId.has(it.id)) continue;
      it.idx = G.items.length;
      G.items.push(it);
      G.byId.set(it.id, it);
      if (thumbsEl) thumbsEl.append(makeThumbEl(it));
      n++;
    }
    if (n && G.open) updateBar();
    return n;
  }

  const isBlacklisted = (it) => G.blacklist.length && it.tokens.some((t) => G.blacklist.includes(t));

  function initItems() {
    if (G.inited) return;
    G.inited = true;
    G.blacklist = getBlacklist();
    const raw = parseThumbs(document, location.href);
    // Skip thumbs the site itself hid (its own blacklist handling) and ones matching the blacklist cookie.
    addItems(raw.filter((it) => !(S.blacklist && it.pageEl && it.pageEl.offsetParent === null) && !isBlacklisted(it)));
    G.nextPageUrl = findNextLink(document, location.href) ||
      (!hasPaginator(document) && raw.length ? computeNext(location.href, raw.length) : null);
    if (!G.nextPageUrl) G.exhausted = true;
  }

  function loadMore() {
    if (G.exhausted) return Promise.resolve(0);
    if (G.loading) return G.loading;
    G.loading = (async () => {
      let added = 0;
      try {
        for (let guard = 0; guard < 5 && !added && G.nextPageUrl; guard++) {
          const url = G.nextPageUrl;
          const doc = new DOMParser().parseFromString(await getText(url), 'text/html');
          const raw = parseThumbs(doc, url);
          const fresh = raw.filter((it) => !G.byId.has(it.id));
          G.nextPageUrl = findNextLink(doc, url) || (!hasPaginator(doc) && raw.length ? computeNext(url, raw.length) : null);
          if (!fresh.length) G.nextPageUrl = null;
          added += addItems(fresh.filter((it) => !isBlacklisted(it)));
        }
        if (!G.nextPageUrl) G.exhausted = true;
      } catch (e) {
        toast('Failed to load next page: ' + e.message);
      } finally {
        G.loading = null;
        if (G.open) updateBar();
      }
      return added;
    })();
    return G.loading;
  }

  /* ------------------------------------------------------------------ *
   * UI
   * ------------------------------------------------------------------ */
  const CSS = `
html.r34g-lock, html.r34g-lock body { overflow: hidden !important; }
#r34g, #r34g-panel, #r34g-toasts, #r34g-fab { font: 13px/1.4 system-ui, -apple-system, Segoe UI, sans-serif; color: #ddd; }
#r34g[hidden], #r34g-panel[hidden] { display: none !important; }
#r34g { position: fixed; inset: 0; z-index: 2147483000; background: rgba(0,0,0,.96); display: flex; outline: none; }
#r34g * { box-sizing: border-box; }
#r34g .r34g-main { position: relative; flex: 1 1 auto; min-width: 0; overflow: hidden; }
#r34g .r34g-stage { position: absolute; inset: 0; overflow: hidden; touch-action: none; }
#r34g .r34g-media { position: absolute !important; left: 0; top: 0; max-width: none !important; max-height: none !important; margin: 0 !important;
  padding: 0 !important; border: 0 !important; transform-origin: 0 0; user-select: none; -webkit-user-drag: none; background: transparent; }
#r34g .r34g-ph { opacity: .55; }
#r34g.r34g-pan .r34g-stage { cursor: grab; }
#r34g.r34g-dragging .r34g-stage { cursor: grabbing; }
#r34g.r34g-idle .r34g-stage { cursor: none; }
#r34g .r34g-bar { position: absolute; top: 0; left: 0; right: 0; z-index: 2; display: flex; gap: 6px; align-items: center; padding: 6px 8px 14px;
  background: linear-gradient(rgba(0,0,0,.8), rgba(0,0,0,0)); transition: opacity .25s; pointer-events: none; }
#r34g .r34g-bar > * { pointer-events: auto; }
#r34g.r34g-idle .r34g-bar, #r34g.r34g-idle .r34g-tags { opacity: 0; }
#r34g .r34g-count { font-weight: 600; min-width: 64px; }
#r34g .r34g-meta { color: #999; font-size: 12px; white-space: nowrap; }
#r34g .r34g-spacer { flex: 1; pointer-events: none; }
#r34g .r34g-bar a { color: #8ab4f8; text-decoration: none; }
#r34g .r34g-btn, #r34g-panel .r34g-btn { background: rgba(255,255,255,.08); color: #ddd; border: 1px solid rgba(255,255,255,.18); border-radius: 4px;
  padding: 2px 8px; cursor: pointer; font: inherit; line-height: 1.5; }
#r34g .r34g-btn:hover, #r34g-panel .r34g-btn:hover { background: rgba(255,255,255,.2); }
#r34g .r34g-tags { position: absolute; top: 34px; left: 8px; right: 8px; z-index: 2; font-size: 12px; color: #888; white-space: nowrap; overflow: hidden;
  text-overflow: ellipsis; transition: opacity .25s; padding: 2px 4px; border-radius: 4px; }
#r34g .r34g-tags:hover { white-space: normal; background: rgba(0,0,0,.85); }
#r34g .r34g-tags a { color: #8ab4f8; margin-right: 8px; text-decoration: none; }
#r34g .r34g-tags a:hover { text-decoration: underline; }
#r34g .r34g-thumbs { position: relative; width: 132px; flex: none; overflow-y: auto; background: #111; padding: 4px; scrollbar-width: thin; }
#r34g.r34g-nothumbs .r34g-thumbs { display: none; }
#r34g .r34g-t { position: relative; margin: 0 0 4px; cursor: pointer; border: 2px solid transparent; border-radius: 3px; overflow: hidden; min-height: 48px; background: #000; }
#r34g .r34g-t img { display: block; width: 100%; height: auto; max-width: none; border: 0; }
#r34g .r34g-t:hover { border-color: #555; }
#r34g .r34g-t.cur { border-color: #4af; }
#r34g .r34g-badge { position: absolute; top: 2px; right: 2px; background: rgba(0,0,0,.75); color: #fff; font-size: 10px; padding: 0 4px; border-radius: 3px; }
#r34g .r34g-dl { position: absolute; top: 2px; left: 2px; background: rgba(20,120,40,.85); color: #fff; font-size: 10px; padding: 0 4px; border-radius: 3px; }
#r34g .r34g-spin { position: absolute; right: 14px; bottom: 14px; width: 22px; height: 22px; border: 3px solid rgba(255,255,255,.2); border-top-color: #4af;
  border-radius: 50%; animation: r34g-spin .8s linear infinite; z-index: 2; }
#r34g .r34g-spin[hidden] { display: none; }
@keyframes r34g-spin { to { transform: rotate(360deg); } }
#r34g .r34g-msg { position: absolute; left: 50%; top: 50%; transform: translate(-50%,-50%); background: rgba(30,30,30,.95); padding: 14px 18px;
  border-radius: 6px; text-align: center; z-index: 3; max-width: 80%; }
#r34g .r34g-msg a { color: #8ab4f8; margin: 0 6px; }
#r34g-toasts { position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%); z-index: 2147483002; display: flex; flex-direction: column;
  align-items: center; gap: 6px; pointer-events: none; }
#r34g-toasts > div { background: rgba(20,20,20,.92); border: 1px solid #333; padding: 6px 12px; border-radius: 5px; transition: opacity .3s; pointer-events: auto; }
#r34g-toasts a { color: #8ab4f8; }
#r34g-panel { position: fixed; inset: 0; z-index: 2147483001; background: rgba(0,0,0,.5); display: flex; align-items: center; justify-content: center; }
#r34g-panel .r34g-pi { background: #1b1b1b; border: 1px solid #333; border-radius: 8px; padding: 16px 20px; max-width: 640px; width: 92vw; max-height: 86vh; overflow: auto; }
#r34g-panel h2 { margin: 0 0 10px; font-size: 16px; color: #fff; }
#r34g-panel h3 { margin: 14px 0 6px; font-size: 13px; color: #aaa; text-transform: uppercase; letter-spacing: .04em; }
#r34g-panel table { border-collapse: collapse; width: 100%; }
#r34g-panel td { padding: 3px 6px; border-bottom: 1px solid #262626; vertical-align: middle; }
#r34g-panel kbd { background: #2a2a2a; border: 1px solid #444; border-radius: 3px; padding: 0 6px; font: 12px/1.6 ui-monospace, monospace; }
#r34g-panel .r34g-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 4px 0; border-bottom: 1px solid #262626; }
#r34g-panel input[type=text], #r34g-panel input[type=number], #r34g-panel select { background: #111; color: #ddd; border: 1px solid #444; border-radius: 4px; padding: 2px 6px; font: inherit; }
#r34g-panel input[type=text] { width: 240px; }
#r34g-panel .r34g-key { min-width: 64px; }
#r34g-panel .r34g-key.rec { background: #4af; color: #000; }
#r34g-panel .r34g-foot { display: flex; gap: 8px; justify-content: flex-end; margin-top: 14px; }
#r34g-panel .r34g-note { color: #888; font-size: 12px; }
#r34g-fab { position: fixed; right: 14px; bottom: 14px; z-index: 2147482000; background: rgba(20,20,20,.85); color: #ddd; border: 1px solid #444;
  border-radius: 6px; padding: 5px 10px; cursor: pointer; opacity: .6; }
#r34g-fab:hover { opacity: 1; }
`;

  let overlay, stage, thumbsEl, barEls = {}, spinEl, msgEl, tagsEl, panel, panelInner, toastsEl;

  function injectStyle() {
    if ($('#r34g-style')) return;
    document.head.append(h('style', { id: 'r34g-style', text: CSS }));
  }

  function build() {
    if (overlay) return;
    injectStyle();
    const btn = (act, text, title) => h('button', { class: 'r34g-btn', type: 'button', 'data-act': act, title, text });
    barEls.count = h('span', { class: 'r34g-count' });
    barEls.post = h('a', { target: '_blank', rel: 'noopener', text: 'post', title: 'Open post page' });
    barEls.meta = h('span', { class: 'r34g-meta' });
    barEls.fit = btn('fit', '', 'Toggle fit / reset zoom');
    const bar = h('div', { class: 'r34g-bar' },
      barEls.count, barEls.post, barEls.meta, h('span', { class: 'r34g-spacer' }),
      barEls.fit,
      btn('download', '⬇ Download', 'Download original'),
      btn('thumbs', '☰', 'Toggle thumbnails'),
      btn('settings', '⚙', 'Settings'),
      btn('help', '?', 'Keyboard help'),
      btn('close', '✕', 'Close (Esc)'));
    bar.addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (!act) return;
      e.preventDefault();
      e.target.blur();
      if (act === 'close') closeGallery();
      else if (act === 'settings') openPanel('settings');
      else if (act === 'help') openPanel('help');
      else ACT[act]?.();
    });

    stage = h('div', { class: 'r34g-stage' });
    spinEl = h('div', { class: 'r34g-spin', hidden: true });
    msgEl = h('div', { class: 'r34g-msg', hidden: true });
    tagsEl = h('div', { class: 'r34g-tags' });
    const main = h('div', { class: 'r34g-main' }, stage, bar, tagsEl, spinEl, msgEl);
    thumbsEl = h('div', { class: 'r34g-thumbs' });
    overlay = h('div', { id: 'r34g', tabindex: '-1', hidden: true }, main, thumbsEl);
    if (!S.showThumbs) overlay.classList.add('r34g-nothumbs');
    document.body.append(overlay);

    for (const it of G.items) thumbsEl.append(makeThumbEl(it));

    thumbsEl.addEventListener('scroll', () => {
      if (thumbsEl.scrollTop + thumbsEl.clientHeight > thumbsEl.scrollHeight - 400) loadMore();
    }, { passive: true });

    overlay.addEventListener('wheel', onWheel, { passive: false });
    overlay.addEventListener('mousemove', poke);
    stage.addEventListener('pointerdown', onPointerDown);
    stage.addEventListener('pointermove', onPointerMove);
    stage.addEventListener('pointerup', onPointerEnd);
    stage.addEventListener('pointercancel', onPointerEnd);
    stage.addEventListener('dblclick', (e) => {
      if (!view || e.target !== view.el || e.target.tagName !== 'IMG') return;
      if (view.zoom !== 1) { view.zoom = 1; layout(true); } else zoomAt(e.clientX, e.clientY, 2.5);
    });
    new ResizeObserver(() => layout(false)).observe(stage);
  }

  function makeThumbEl(item) {
    const img = h('img', { loading: 'lazy', alt: '', draggable: 'false' });
    if (item.thumb) img.src = item.thumb;
    const el = h('div', { class: 'r34g-t', title: item.tags.slice(0, 40).join(' ') }, img);
    el.addEventListener('click', () => show(item.idx));
    item.thumbEl = el;
    setBadge(item);
    return el;
  }

  function setBadge(item) {
    const el = item.thumbEl;
    if (!el) return;
    const type = item.info ? item.info.type : item.hintAnim ? 'anim' : '';
    const text = type === 'video' ? '▶' : type === 'gif' ? 'GIF' : type === 'anim' ? '▶?' : '';
    let b = $('.r34g-badge', el);
    if (text) { if (!b) el.append(b = h('span', { class: 'r34g-badge' })); b.textContent = text; } else if (b) b.remove();
    if (downloaded.has(item.id) && !$('.r34g-dl', el)) el.append(h('span', { class: 'r34g-dl', text: '✓' }));
  }

  function toast(text, ms = 2200, link) {
    injectStyle();
    if (!toastsEl) { toastsEl = h('div', { id: 'r34g-toasts' }); document.body.append(toastsEl); }
    const t = h('div', { text });
    if (link) t.append(' ', h('a', { href: link.href, target: '_blank', rel: 'noopener', text: link.text }));
    toastsEl.append(t);
    while (toastsEl.children.length > 4) toastsEl.firstChild.remove();
    setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, ms);
  }

  let idleTimer = 0;
  function poke() {
    if (!overlay) return;
    overlay.classList.remove('r34g-idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (overlay.matches(':hover') && $('.r34g-bar:hover, .r34g-tags:hover, .r34g-thumbs:hover', overlay)) return poke();
      overlay.classList.add('r34g-idle');
    }, 2500);
  }

  const setSpinner = (on) => { if (spinEl) spinEl.hidden = !on; };

  function updateBar() {
    if (!overlay) return;
    const item = G.items[G.idx];
    barEls.count.textContent = `${G.idx + 1} / ${G.items.length}${G.exhausted ? '' : '+'}`;
    if (!item) return;
    barEls.post.href = item.postUrl;
    barEls.post.textContent = '#' + item.id;
    const parts = [];
    if (item.info) parts.push(item.info.type === 'image' ? item.info.ext.toUpperCase() : item.info.type.toUpperCase());
    if (view && view.item === item && view.ready) {
      parts.push(`${view.natW}×${view.natH}`);
      if (view.dw) parts.push(Math.round((view.dw / view.natW) * 100) + '%');
    }
    if (downloaded.has(item.id)) parts.push('✓ downloaded');
    barEls.meta.textContent = parts.join(' · ');
    barEls.fit.textContent = view && view.zoom !== 1 ? 'Reset zoom' : S.fitMode === 'fill' ? 'Fit: fill' : 'Fit: whole';
    if (tagsEl.dataset.id !== item.id) {
      tagsEl.dataset.id = item.id;
      tagsEl.textContent = '';
      for (const t of item.tags) {
        tagsEl.append(h('a', { href: '/index.php?page=post&s=list&tags=' + encodeURIComponent(t), text: t.replace(/_/g, ' ') }));
      }
    }
  }

  function highlightThumb() {
    $$('.r34g-t.cur', thumbsEl).forEach((e) => e.classList.remove('cur'));
    const el = G.items[G.idx]?.thumbEl;
    if (!el) return;
    el.classList.add('cur');
    const top = el.offsetTop - thumbsEl.clientHeight / 2 + el.offsetHeight / 2;
    thumbsEl.scrollTop = Math.max(0, top);
  }

  /* ------------------------------------------------------------------ *
   * Viewer
   * ------------------------------------------------------------------ */
  function teardown() {
    if (stage) {
      for (const el of $$('.r34g-media', stage)) {
        if (el.tagName === 'VIDEO') { el.pause(); el.removeAttribute('src'); el.load(); }
        el.remove();
      }
    }
    if (msgEl) msgEl.hidden = true;
    view = null;
  }

  function show(i) {
    if (!G.items.length) return;
    i = clamp(i, 0, G.items.length - 1);
    const item = G.items[i];
    teardown();
    G.idx = i;
    const v = view = { item, el: null, natW: 0, natH: 0, zoom: 1, tx: 0, ty: 0, dw: 0, dh: 0, ready: false };
    updateBar();
    highlightThumb();
    setSpinner(true);

    // Show the (already cached) thumbnail scaled up while the original loads.
    if (item.thumb) {
      const ph = h('img', { class: 'r34g-media r34g-ph', alt: '', draggable: 'false' });
      ph.style.visibility = 'hidden';
      const onPh = () => {
        if (view !== v || v.ready) return;
        v.natW = ph.naturalWidth; v.natH = ph.naturalHeight;
        ph.style.visibility = '';
        layout(true);
      };
      ph.addEventListener('load', onPh, { once: true });
      ph.src = item.thumb;
      v.el = ph;
      stage.append(ph);
      if (ph.complete && ph.naturalWidth) onPh();
    }

    resolve(item, true)
      .then((info) => { if (view === v) { mountFull(v, info); updateBar(); } })
      .catch((err) => { if (view === v) showError(item, err); });
    prefetchAround(i);
    if (i >= G.items.length - 8) loadMore();
  }

  function mountFull(v, info) {
    const url = displayUrlOf(info);
    let el;
    const ready = (w, hgt) => {
      if (view !== v || v.ready) return;
      const hadSize = !!v.natW;
      const old = v.el;
      v.el = el; v.ready = true; v.natW = w; v.natH = hgt;
      el.style.visibility = '';
      if (old && old !== el) old.remove();
      layout(!hadSize);
      setSpinner(false);
      updateBar();
    };
    if (info.type === 'video') {
      el = h('video', { class: 'r34g-media', playsinline: true, preload: 'auto' });
      el.controls = true;
      el.loop = S.loopVideo;
      el.muted = S.muted;
      el.volume = clamp(+S.volume || 0, 0, 1);
      el.addEventListener('loadedmetadata', () => ready(el.videoWidth || 640, el.videoHeight || 360), { once: true });
      el.addEventListener('volumechange', () => {
        if (el.dataset.autoMuted) { delete el.dataset.autoMuted; return; }
        S.muted = el.muted; S.volume = el.volume; saveSettings();
      });
      el.src = url;
      if (S.autoplay) {
        el.play().catch(() => {
          // Browser refused autoplay with sound: retry muted without saving that as a preference.
          if (view !== v || el.muted) return;
          el.dataset.autoMuted = '1';
          el.muted = true;
          el.play().catch(() => {});
          toast('Autoplay with sound blocked: muted');
        });
      }
    } else {
      el = h('img', { class: 'r34g-media', alt: '', draggable: 'false' });
      el.decoding = 'async';
      el.addEventListener('load', () => ready(el.naturalWidth, el.naturalHeight), { once: true });
      el.src = url;
    }
    el.style.visibility = 'hidden';
    el.addEventListener('error', () => { if (view === v) showError(v.item, new Error('Media failed to load'), info); }, { once: true });
    stage.append(el);
    if (el.tagName === 'IMG' && el.complete && el.naturalWidth) ready(el.naturalWidth, el.naturalHeight);
  }

  function showError(item, err, info) {
    setSpinner(false);
    msgEl.textContent = '';
    msgEl.append(h('div', { text: `Couldn't load #${item.id}: ${err.message}` }), h('br'));
    if (info) msgEl.append(h('a', { href: info.fileUrl, target: '_blank', rel: 'noopener', text: 'open file' }));
    msgEl.append(h('a', { href: item.postUrl, target: '_blank', rel: 'noopener', text: 'open post' }));
    msgEl.hidden = false;
  }

  const metrics = () => ({ W: stage.clientWidth, H: stage.clientHeight });

  function baseScale(v, W, H) {
    const sx = W / v.natW, sy = H / v.natH;
    let s = S.fitMode === 'fill' ? Math.max(sx, sy) : Math.min(sx, sy);
    if (!S.upscale && v.ready) s = Math.min(s, 1);
    return s;
  }

  function layout(init) {
    const v = view;
    if (!v || !v.natW || !v.el || !G.open) return;
    const { W, H } = metrics();
    if (!W || !H) return;
    const s = baseScale(v, W, H) * v.zoom;
    const dw = v.natW * s, dh = v.natH * s;
    if (init) { v.tx = dw > W ? 0 : (W - dw) / 2; v.ty = dh > H ? 0 : (H - dh) / 2; }
    v.tx = dw <= W ? (W - dw) / 2 : clamp(v.tx, W - dw, 0);
    v.ty = dh <= H ? (H - dh) / 2 : clamp(v.ty, H - dh, 0);
    v.dw = dw; v.dh = dh;
    const st = v.el.style;
    st.width = dw + 'px';
    st.height = dh + 'px';
    st.transform = `translate(${v.tx}px, ${v.ty}px)`;
    overlay.classList.toggle('r34g-pan', dw > W + 1 || dh > H + 1);
    if (v.ready) updateBar();
  }

  function zoomAt(cx, cy, f) {
    const v = view;
    if (!v || !v.natW || !v.dw) return;
    const r = stage.getBoundingClientRect();
    const x = cx - r.left, y = cy - r.top;
    const { W, H } = metrics();
    const base = baseScale(v, W, H);
    let z = clamp(v.zoom * f, 0.2, Math.max(4, 12 / base));
    if ((v.zoom - 1) * (z - 1) < 0) z = 1; // snap to fit when crossing it
    const px = (x - v.tx) / v.dw, py = (y - v.ty) / v.dh;
    v.zoom = z;
    v.tx = x - px * v.natW * base * z;
    v.ty = y - py * v.natH * base * z;
    layout(false);
  }

  function zoomCenter(f) {
    const r = stage.getBoundingClientRect();
    zoomAt(r.left + r.width / 2, r.top + r.height / 2, f);
  }

  function pan(dx, dy) {
    if (!view) return;
    view.tx += dx; view.ty += dy;
    layout(false);
  }

  /* --- wheel: ctrl/pinch = zoom, otherwise scroll overflow or navigate --- */
  let wheelAcc = 0, edgeAcc = 0, wheelTimer = 0, wheelLocked = false;
  function bumpWheel() {
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => { wheelAcc = 0; edgeAcc = 0; wheelLocked = false; }, 180);
  }
  function wheelNavigate(dir) {
    wheelLocked = true; // ignore the rest of this scroll gesture (trackpad momentum)
    wheelAcc = 0; edgeAcc = 0;
    if (dir > 0) ACT.next(); else ACT.prev();
  }

  function onWheel(e) {
    if (panel && !panel.hidden) return;
    const mult = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? stage.clientHeight : 1;
    let dx = e.deltaX * mult, dy = e.deltaY * mult;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      if (stage.contains(e.target)) zoomAt(e.clientX, e.clientY, Math.exp(-clamp(dy, -100, 100) / 200));
      else zoomCenter(Math.exp(-clamp(dy, -100, 100) / 200));
      return;
    }
    if (!stage.contains(e.target)) return; // let the thumbnail strip scroll normally
    e.preventDefault();
    const v = view;
    if (!v || !v.dw) return;
    bumpWheel();
    if (wheelLocked) return;
    if (e.shiftKey && !dx) { dx = dy; dy = 0; }
    const { W, H } = metrics();
    const ox = v.dw > W + 1, oy = v.dh > H + 1;
    if (ox && !oy && !dx) { dx = dy; dy = 0; } // wide image: vertical wheel scrolls sideways
    const d = Math.abs(dy) >= Math.abs(dx) ? dy : dx;
    if (ox || oy) {
      const tx0 = v.tx, ty0 = v.ty;
      pan(-dx, -dy);
      if (Math.abs(v.tx - tx0) > 0.5 || Math.abs(v.ty - ty0) > 0.5) { edgeAcc = 0; return; }
      if (!S.wheelNav || v.zoom !== 1) return;
      edgeAcc += d; // keep scrolling past the edge to move on
      if (Math.abs(edgeAcc) > 400) wheelNavigate(Math.sign(edgeAcc));
      return;
    }
    if (!S.wheelNav) return;
    wheelAcc += d;
    if (Math.abs(wheelAcc) >= 50) wheelNavigate(Math.sign(wheelAcc));
  }

  /* --- pointer: drag to pan, two-finger pinch to zoom, click backdrop to close --- */
  const ptrs = new Map();
  let gesture = null;

  function onPointerDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const t = e.target;
    if (t.tagName === 'VIDEO' && e.pointerType === 'mouse') {
      const r = t.getBoundingClientRect();
      if (e.clientY > Math.min(r.bottom, stage.clientHeight) - 70) return; // leave native controls alone
    }
    if (t.tagName !== 'VIDEO') e.preventDefault();
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { stage.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    if (ptrs.size === 1) {
      gesture = { moved: false, target: t, sx: e.clientX, sy: e.clientY };
    } else if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()];
      gesture = { moved: true, pinch: true, dist: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    }
  }

  function onPointerMove(e) {
    const p = ptrs.get(e.pointerId);
    if (!p || !gesture) return;
    const px = p.x, py = p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (ptrs.size === 1) {
      if (!gesture.moved && Math.hypot(e.clientX - gesture.sx, e.clientY - gesture.sy) > 5) {
        gesture.moved = true;
        overlay.classList.add('r34g-dragging');
      }
      if (gesture.moved) pan(e.clientX - px, e.clientY - py);
    } else if (ptrs.size === 2 && gesture.pinch) {
      const [a, b] = [...ptrs.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      pan(mx - gesture.mx, my - gesture.my);
      if (gesture.dist > 0) zoomAt(mx, my, dist / gesture.dist);
      Object.assign(gesture, { dist, mx, my });
    }
  }

  function onPointerEnd(e) {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.delete(e.pointerId);
    overlay.classList.remove('r34g-dragging');
    if (ptrs.size === 0) {
      if (gesture && !gesture.moved && e.type === 'pointerup' && gesture.target === stage && S.clickBackdropClose) closeGallery();
      gesture = null;
    } else if (ptrs.size === 1) {
      gesture = { moved: true };
    }
  }

  /* ------------------------------------------------------------------ *
   * Actions
   * ------------------------------------------------------------------ */
  const curVideo = () => (view && view.el && view.el.tagName === 'VIDEO' ? view.el : null);
  const isAnim = (it) => {
    if (it.info) return it.info.type === 'video' || (S.gifsAsVideos && it.info.type === 'gif');
    return it.hintAnim;
  };

  async function jumpVid(dir) {
    let i = G.idx + dir;
    for (let pages = 0; ; pages++) {
      for (; i >= 0 && i < G.items.length; i += dir) if (isAnim(G.items[i])) return show(i);
      if (dir < 0 || G.exhausted || pages >= 10) return toast('No more videos');
      if (pages === 0) toast('Looking for more videos…');
      if (!(await loadMore())) return toast('No more videos');
    }
  }

  function fileName(item, info) {
    const tags = item.tags.slice(0, 6).join('_').replace(/\//g, '_');
    const vals = { id: item.id, md5: info.md5, ext: info.ext, tags };
    let n = (S.filename || DEFAULTS.filename).replace(/\{(\w+)\}/g, (m, k) => (k in vals ? vals[k] : m));
    n = n.replace(/[\\:*?"<>|\x00-\x1f]/g, '_').replace(/^\/+/, '');
    if (n.length > 180) n = n.slice(0, 170) + '.' + info.ext;
    return n;
  }

  function blobDownload(url, name) {
    return new Promise((res, rej) => {
      const save = (blob) => {
        const u = URL.createObjectURL(blob);
        const a = h('a', { href: u, download: name });
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(u), 60000);
        res();
      };
      if (GM.xhr) {
        GM.xhr({
          method: 'GET', url, responseType: 'blob', headers: { Referer: location.origin + '/' },
          onload: (r) => (r.status >= 200 && r.status < 300 ? save(r.response) : rej(new Error('HTTP ' + r.status))),
          onerror: () => rej(new Error('Network error')),
        });
      } else {
        fetch(url).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('HTTP ' + r.status)))).then(save, rej);
      }
    });
  }

  async function downloadCurrent() {
    const item = G.items[G.idx];
    if (!item) return;
    let info;
    try { info = await resolve(item, true); } catch (e) { toast('Could not find file: ' + e.message); return; }
    const url = info.fileUrl;
    const name = fileName(item, info);
    toast('Downloading ' + name + '…', 1500);
    const done = () => {
      markDownloaded(item.id);
      setBadge(item);
      if (G.items[G.idx] === item) updateBar();
      toast('Saved ' + name);
    };
    const fallback = () => blobDownload(url, name).then(done, (e) => toast('Download failed (' + e.message + ').', 6000, { href: url, text: 'Open file' }));
    if (GM.download) {
      try {
        GM.download({ url, name, saveAs: false, headers: { Referer: location.origin + '/' }, onload: done, onerror: fallback, ontimeout: fallback });
      } catch { fallback(); }
    } else fallback();
  }

  function fitAction() {
    if (!view) return;
    if (view.zoom !== 1) { view.zoom = 1; layout(true); }
    else {
      S.fitMode = S.fitMode === 'fill' ? 'contain' : 'fill';
      saveSettings();
      layout(true);
      toast(S.fitMode === 'fill' ? 'Fit: fill (scroll along the long side)' : 'Fit: whole file on screen', 1200);
    }
    updateBar();
  }

  function toggleThumbs() {
    S.showThumbs = !S.showThumbs;
    saveSettings();
    overlay.classList.toggle('r34g-nothumbs', !S.showThumbs);
    if (S.showThumbs) highlightThumb();
  }

  const ACT = {
    toggle: () => (G.open ? closeGallery() : openGallery()),
    next: () => {
      if (G.idx < G.items.length - 1) return show(G.idx + 1);
      if (G.exhausted) return toast('End of results');
      toast('Loading more…', 1200);
      loadMore().then((n) => { if (n && G.open) show(G.idx + 1); });
    },
    prev: () => { if (G.idx > 0) show(G.idx - 1); },
    nextVid: () => jumpVid(1),
    prevVid: () => jumpVid(-1),
    fit: fitAction,
    zoomIn: () => zoomCenter(1.25),
    zoomOut: () => zoomCenter(0.8),
    download: downloadCurrent,
    play: () => { const v = curVideo(); if (v) { if (v.paused) v.play().catch(() => {}); else v.pause(); } },
    mute: () => {
      const v = curVideo();
      if (v) { v.muted = !v.muted; return; }
      S.muted = !S.muted;
      saveSettings();
      toast(S.muted ? 'Videos muted' : 'Videos unmuted', 1000);
    },
    openPost: () => { const it = G.items[G.idx]; if (it) window.open(it.postUrl, '_blank', 'noopener'); },
    thumbs: toggleThumbs,
    help: () => (panel && !panel.hidden && panel.dataset.kind === 'help' ? closePanel() : openPanel('help')),
  };

  /* ------------------------------------------------------------------ *
   * Open / close
   * ------------------------------------------------------------------ */
  let hoverId = null;

  function openGallery(start) {
    initItems();
    if (!G.items.length) { toast('No posts found on this page'); return; }
    build();
    overlay.hidden = false;
    document.documentElement.classList.add('r34g-lock');
    G.open = true;
    overlay.focus({ preventScroll: true });
    const hovered = hoverId && G.byId.get(hoverId);
    show(start ?? (hovered ? hovered.idx : G.idx));
    poke();
  }

  function closeGallery() {
    if (!G.open) return;
    teardown();
    closePanel();
    overlay.hidden = true;
    document.documentElement.classList.remove('r34g-lock');
    G.open = false;
    const it = G.items[G.idx];
    if (it && it.pageEl) it.pageEl.scrollIntoView({ block: 'center' });
  }

  /* ------------------------------------------------------------------ *
   * Panels: help + settings
   * ------------------------------------------------------------------ */
  let recording = null; // { action, slot }

  function ensurePanel() {
    if (panel) return;
    injectStyle();
    panelInner = h('div', { class: 'r34g-pi' });
    panel = h('div', { id: 'r34g-panel', hidden: true }, panelInner);
    panel.addEventListener('click', (e) => { if (e.target === panel) closePanel(); });
    document.body.append(panel);
  }

  function openPanel(kind) {
    ensurePanel();
    panel.dataset.kind = kind;
    panel.hidden = false;
    renderPanel();
  }

  function closePanel() {
    if (!panel) return;
    panel.hidden = true;
    recording = null;
  }

  function renderPanel() {
    panelInner.textContent = '';
    if (panel.dataset.kind === 'help') renderHelp(); else renderSettings();
  }

  function renderHelp() {
    const kbd = (k) => h('kbd', { text: keyName(k) });
    const tbl = h('table');
    for (const [a, label] of ACTIONS) {
      const [l, r] = S.keys[a];
      tbl.append(h('tr', {}, h('td', { text: label }), h('td', {}, l ? kbd(l) : '—'), h('td', {}, r ? kbd(r) : '—')));
    }
    tbl.append(h('tr', {}, h('td', { text: 'Close gallery / panel' }), h('td', {}, kbd('Escape')), h('td')));
    const mouse = h('table');
    for (const [k, d] of [
      ['Ctrl + wheel, pinch, Ctrl +/−', 'Zoom at cursor (page zoom is blocked while the gallery is open)'],
      ['Ctrl + 0', 'Reset zoom'],
      ['Drag', 'Pan a zoomed or overflowing file'],
      ['Wheel', 'Scroll an overflowing file; otherwise next/previous. Keep scrolling past the edge to move on.'],
      ['Double-click image', 'Zoom 2.5× / reset'],
      ['Click backdrop', 'Close gallery'],
    ]) mouse.append(h('tr', {}, h('td', {}, h('kbd', { text: k })), h('td', { text: d })));
    panelInner.append(
      h('h2', { text: 'Rule34 Gallery: keys' }),
      h('div', { class: 'r34g-note', text: 'Left column: near WASD. Right column: near the arrow keys. Rebind them in Settings.' }),
      h('h3', { text: 'Keyboard' }), tbl,
      h('h3', { text: 'Mouse / touch' }), mouse,
      h('div', { class: 'r34g-foot' },
        h('button', { class: 'r34g-btn', type: 'button', text: 'Settings', onclick: () => openPanel('settings') }),
        h('button', { class: 'r34g-btn', type: 'button', text: 'Close', onclick: closePanel })));
  }

  function renderSettings() {
    const row = (label, input) => h('label', { class: 'r34g-row' }, h('span', { text: label }), input);
    const chk = (key, label, after) => {
      const i = h('input', { type: 'checkbox' });
      i.checked = !!S[key];
      i.addEventListener('change', () => { S[key] = i.checked; saveSettings(); after?.(); });
      return row(label, i);
    };
    const relayout = () => { if (G.open) layout(true); };
    const reshow = () => { if (G.open) show(G.idx); };

    const fitSel = h('select', {}, h('option', { value: 'contain', text: 'Whole file on screen' }), h('option', { value: 'fill', text: 'Fill (scroll long side)' }));
    fitSel.value = S.fitMode;
    fitSel.addEventListener('change', () => { S.fitMode = fitSel.value; saveSettings(); relayout(); });

    const fname = h('input', { type: 'text' });
    fname.value = S.filename;
    fname.addEventListener('change', () => { S.filename = fname.value.trim() || DEFAULTS.filename; saveSettings(); });

    const pre = h('input', { type: 'number', min: '0', max: '6' });
    pre.value = S.prefetch;
    pre.addEventListener('change', () => { S.prefetch = clamp(parseInt(pre.value, 10) || 0, 0, 6); saveSettings(); });

    const keysTbl = h('table');
    for (const [a, label] of ACTIONS) {
      const cells = [0, 1].map((slot) => {
        const isRec = recording && recording.action === a && recording.slot === slot;
        const b = h('button', { class: 'r34g-btn r34g-key' + (isRec ? ' rec' : ''), type: 'button', text: isRec ? 'press…' : keyName(S.keys[a][slot]) });
        b.addEventListener('click', () => { recording = { action: a, slot }; renderPanel(); });
        return h('td', {}, b);
      });
      keysTbl.append(h('tr', {}, h('td', { text: label }), ...cells));
    }

    panelInner.append(
      h('h2', { text: 'Rule34 Gallery: settings' }),
      h('h3', { text: 'Viewer' }),
      row('Default fit', fitSel),
      chk('upscale', 'Upscale files smaller than the screen', relayout),
      chk('useSample', 'Show resized sample instead of original (faster; download is always original)', reshow),
      chk('wheelNav', 'Mouse wheel moves to next/previous when the file fits'),
      chk('clickBackdropClose', 'Click empty backdrop to close'),
      chk('gifsAsVideos', 'Count GIFs as videos for next/previous video'),
      chk('autoplay', 'Autoplay videos'),
      chk('loopVideo', 'Loop videos', () => { const v = curVideo(); if (v) v.loop = S.loopVideo; }),
      chk('blacklist', 'Hide posts matching my rule34 tag blacklist'),
      row('Preload next N files', pre),
      h('h3', { text: 'Download' }),
      row('Filename', fname),
      h('div', { class: 'r34g-note', text: 'Tokens: {id} {md5} {ext} {tags}. A "/" makes a subfolder inside your downloads folder (Tampermonkey only).' }),
      h('h3', { text: 'Keys (left hand · right hand)' }),
      h('div', { class: 'r34g-note', text: 'Click a key, then press the new one. Esc cancels, Backspace clears. A key already used elsewhere is moved here.' }),
      keysTbl,
      h('div', { class: 'r34g-foot' },
        h('button', { class: 'r34g-btn', type: 'button', text: 'Reset keys', onclick: () => { for (const [a] of ACTIONS) S.keys[a] = DEFAULT_KEYS[a].slice(); saveSettings(); renderPanel(); } }),
        h('button', { class: 'r34g-btn', type: 'button', text: 'Help', onclick: () => openPanel('help') }),
        h('button', { class: 'r34g-btn', type: 'button', text: 'Close', onclick: closePanel })));
  }

  function recordKey(e) {
    e.preventDefault();
    e.stopPropagation();
    if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(e.key)) return;
    const { action, slot } = recording;
    recording = null;
    if (e.key === 'Backspace') S.keys[action][slot] = '';
    else if (e.key !== 'Escape') {
      const k = normKey(e.key);
      for (const [a] of ACTIONS) S.keys[a] = S.keys[a].map((x) => (normKey(x) === k ? '' : x));
      S.keys[action][slot] = k;
    }
    saveSettings();
    renderPanel();
  }

  /* ------------------------------------------------------------------ *
   * Global key handling
   * ------------------------------------------------------------------ */
  function onKey(e) {
    if (recording && panel && !panel.hidden) return recordKey(e);
    const t = e.target;
    const typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

    if (!G.open) {
      if (typing || e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
      if (actionFor(e) !== 'toggle') return;
      if (e.key === 'Enter' && document.activeElement && /^(A|BUTTON)$/.test(document.activeElement.tagName)) return;
      if (!pageHasThumbs) return;
      e.preventDefault();
      e.stopPropagation();
      openGallery();
      return;
    }

    if (panel && !panel.hidden) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePanel(); }
      return;
    }
    if (typing) return;

    if (e.ctrlKey || e.metaKey) {
      const zoomKeys = { '=': 1.25, '+': 1.25, '-': 0.8, '_': 0.8 };
      if (e.key in zoomKeys) { e.preventDefault(); e.stopPropagation(); zoomCenter(zoomKeys[e.key]); }
      else if (e.key === '0') { e.preventDefault(); e.stopPropagation(); if (view) { view.zoom = 1; layout(true); } }
      return;
    }
    if (e.altKey) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeGallery(); return; }

    const a = actionFor(e);
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat && (a === 'download' || a === 'toggle' || a === 'openPost' || a === 'thumbs' || a === 'help')) return;
    poke();
    ACT[a]();
  }

  /* ------------------------------------------------------------------ *
   * Boot
   * ------------------------------------------------------------------ */
  const pageHasThumbs = parseThumbs(document, location.href).length > 0;

  window.addEventListener('keydown', onKey, true);

  document.addEventListener('mouseover', (e) => {
    const a = e.target.closest?.('.thumb, a[href*="s=view"]');
    if (!a) { hoverId = null; return; }
    const link = a.matches('a') ? a : a.querySelector('a[href*="s=view"]');
    try { hoverId = link ? new URL(link.href).searchParams.get('id') : null; } catch { hoverId = null; }
  }, { passive: true });

  if (pageHasThumbs) {
    injectStyle();
    const fab = h('button', { id: 'r34g-fab', type: 'button', text: '▦ Gallery', title: `Gallery (${S.keys.toggle.filter(Boolean).map(keyName).join(' / ')})` });
    fab.addEventListener('click', () => openGallery());
    document.body.append(fab);
  }

  if (GM.menu) {
    GM.menu('Gallery settings', () => openPanel('settings'));
    GM.menu('Gallery keys', () => openPanel('help'));
  }
})();
