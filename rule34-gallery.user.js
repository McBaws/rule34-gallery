// ==UserScript==
// @name         Rule34 Gallery
// @namespace    rule34-gallery
// @version      0.5.1
// @description  A userscript that adds a gallery mode to rule34.xxx search results, inspired by the gallery in 4chan X.
// @author       McBaws
// @license      MIT; https://github.com/McBaws/rule34-gallery/blob/main/LICENSE
// @homepageURL  https://github.com/McBaws/rule34-gallery
// @supportURL   https://github.com/McBaws/rule34-gallery/issues
// @updateURL    https://raw.githubusercontent.com/McBaws/rule34-gallery/main/rule34-gallery.user.js
// @downloadURL  https://raw.githubusercontent.com/McBaws/rule34-gallery/main/rule34-gallery.user.js
// @match        https://rule34.xxx/*
// @match        https://www.rule34.xxx/*
// @grant        GM_download
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_setClipboard
// @grant        GM_addValueChangeListener
// @grant        GM_registerMenuCommand
// @connect      rule34.xxx
// @run-at       document-idle
// @noframes
// @icon         https://rule34.xxx/favicon.ico
// ==/UserScript==

/*
 * Rule34 Gallery
 * Copyright (c) 2026 McBaws
 * Licensed under the MIT license.
 * https://github.com/McBaws/rule34-gallery/blob/main/LICENSE
 */

(() => {
  'use strict';

  /* ------------------------------------------------------------------ *
   * Utilities
   * ------------------------------------------------------------------ */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  /* global GM_download, GM_xmlhttpRequest, GM_getValue, GM_setValue, GM_setClipboard, GM_addValueChangeListener, GM_registerMenuCommand */
  const GM = {
    download: typeof GM_download === 'function' ? GM_download : null,
    xhr: typeof GM_xmlhttpRequest === 'function' ? GM_xmlhttpRequest : null,
    get: typeof GM_getValue === 'function' ? GM_getValue : null,
    set: typeof GM_setValue === 'function' ? GM_setValue : null,
    clip: typeof GM_setClipboard === 'function' ? GM_setClipboard : null,
    listen: typeof GM_addValueChangeListener === 'function' ? GM_addValueChangeListener : null,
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
    ['panDown', 'Scroll down a tall or zoomed file'],
    ['panUp', 'Scroll up a tall or zoomed file'],
    ['nextVid', 'Next video / GIF'],
    ['prevVid', 'Previous video / GIF'],
    ['seekFwd', 'Seek video forward'],
    ['seekBack', 'Seek video back'],
    ['play', 'Play / pause video'],
    ['mute', 'Mute / unmute video'],
    ['fit', 'Cycle fit (whole → fill → 100%) · reset zoom if zoomed'],
    ['zoomIn', 'Zoom in'],
    ['zoomOut', 'Zoom out'],
    ['download', 'Download original file'],
    ['copyLink', 'Copy original file link'],
    ['openPost', 'Open post page in new tab'],
    ['tags', 'Show / hide tag list'],
    ['thumbs', 'Show / hide thumbnail strip'],
    ['help', 'Show keyboard help'],
  ];

  // Each action: [left-hand key (near WASD), right-hand key (near arrows)]
  const DEFAULT_KEYS = {
    toggle: ['g', 'Enter'],
    next: ['d', 'ArrowRight'],
    prev: ['a', 'ArrowLeft'],
    panDown: ['s', 'ArrowDown'],
    panUp: ['w', 'ArrowUp'],
    nextVid: ['Shift+s', 'Shift+ArrowDown'],
    prevVid: ['Shift+w', 'Shift+ArrowUp'],
    seekFwd: ['Shift+d', 'Shift+ArrowRight'],
    seekBack: ['Shift+a', 'Shift+ArrowLeft'],
    play: [' ', "'"],
    mute: ['x', 'm'],
    fit: ['f', '.'],
    zoomIn: ['e', '='],
    zoomOut: ['q', '-'],
    download: ['r', '/'],
    copyLink: ['', ''],
    openPost: ['c', ';'],
    tags: ['', ''],
    thumbs: ['t', ']'],
    help: ['h', '?'],
  };
  // Earlier default bindings. A stored binding still equal to an old default moves to the current default.
  const KEYS_VERSION = 3;
  const OLD_DEFAULT_KEYS = [
    { nextVid: ['d', 'ArrowRight'], prevVid: ['a', 'ArrowLeft'] }, // v0.1
    { next: ['s', 'ArrowDown'], prev: ['w', 'ArrowUp'], seekFwd: ['d', 'ArrowRight'], seekBack: ['a', 'ArrowLeft'], mute: ['x', ','] }, // v0.2–0.4
  ];

  const DEFAULTS = {
    keys: DEFAULT_KEYS,
    keysVersion: KEYS_VERSION,
    fitMode: 'contain', // 'contain' = whole file on screen, 'fill' = fill the other axis and scroll
    fullscreen: true,
    upscale: true,
    useSample: false,
    wheelNav: true,
    gifsAsVideos: true,
    autoplay: true,
    loopVideo: true,
    seekStep: 5,
    showThumbs: true,
    blacklist: true,
    clickBackdropClose: true,
    prefetch: 2,
    barHideMs: 600,
    counterMs: 900,
    toastMs: 1500,
    openBarMs: 1500,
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

  function normalizeSettings(s) {
    const stored = s.keys || {};
    const migrate = s.keysVersion !== KEYS_VERSION;
    const keys = {};
    for (const [a] of ACTIONS) {
      let k = Array.isArray(stored[a]) ? [stored[a][0] || '', stored[a][1] || ''] : null;
      if (migrate && k && OLD_DEFAULT_KEYS.some((o) => o[a] && o[a].join('\n') === k.join('\n'))) k = null;
      keys[a] = k || DEFAULT_KEYS[a].slice();
    }
    const out = { ...DEFAULTS, ...s, keys, keysVersion: KEYS_VERSION };
    delete out.muted; // pre-0.3 versions kept audio in settings; it now lives under its own key
    delete out.volume;
    return out;
  }
  function loadSettings() {
    const s = store.get('settings', {}) || {};
    const out = normalizeSettings(s);
    if (s.keysVersion !== KEYS_VERSION) store.set('settings', out);
    return out;
  }
  const S = loadSettings();

  // Save only the settings this tab changed, on top of the latest stored copy, so two open tabs
  // don't overwrite each other's changes with stale values.
  const snapshot = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, JSON.stringify(v)]));
  let savedSnap = snapshot(S);
  function saveSettings() {
    const now = snapshot(S);
    const stored = store.get('settings', {}) || {};
    let changed = false;
    for (const [k, v] of Object.entries(now)) {
      if (v !== savedSnap[k]) { stored[k] = S[k]; changed = true; }
    }
    savedSnap = now;
    if (changed) store.set('settings', stored);
  }
  function onRemoteSettings(nv) {
    if (!nv || typeof nv !== 'object') return;
    Object.assign(S, normalizeSettings(nv));
    savedSnap = snapshot(S);
    if (overlay) overlay.classList.toggle('r34g-nothumbs', !S.showThumbs);
  }
  if (GM.listen) {
    GM.listen('settings', (name, oldV, newV, remote) => { if (remote) onRemoteSettings(newV); });
  } else {
    window.addEventListener('storage', (e) => {
      if (e.key === 'r34g:settings' && e.newValue) { try { onRemoteSettings(JSON.parse(e.newValue)); } catch { /* ignore */ } }
    });
  }

  // Video mute/volume: stored on their own and read fresh for every video, so the last change in any tab wins.
  // Muted until the user unmutes once; full volume by default.
  function getAudio() {
    const a = store.get('audio', null) || {};
    const vol = a.volume == null ? 1 : +a.volume;
    return { muted: a.muted == null ? true : !!a.muted, volume: Number.isFinite(vol) ? clamp(vol, 0, 1) : 1 };
  }
  const setAudio = (a) => store.set('audio', { muted: !!a.muted, volume: a.volume });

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
  const normBinding = (b) => (b && b.startsWith('Shift+') ? 'Shift+' + normKey(b.slice(6)) : normKey(b));
  // Shift only counts as a modifier for letters and named keys; for punctuation it already changes e.key (/ → ?).
  function comboOf(e) {
    const k = normKey(e.key);
    return (e.shiftKey && (k.length > 1 || /^[a-z]$/.test(k)) ? 'Shift+' : '') + k;
  }
  const KEY_NAMES = { ' ': 'Space', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Escape: 'Esc' };
  const keyName = (b) => {
    if (!b) return '—';
    if (b.startsWith('Shift+')) return 'Shift+' + keyName(b.slice(6));
    return KEY_NAMES[b] || (b.length === 1 ? b.toUpperCase() : b);
  };

  function actionFor(e) {
    let combo = comboOf(e);
    if (combo === '+') combo = '='; // Shift+= is still "zoom in"
    if (combo === '_') combo = '-';
    const find = (k) => ACTIONS.find(([a]) => S.keys[a].some((x) => x && normBinding(x) === k))?.[0] || null;
    return find(combo) || (combo.startsWith('Shift+') ? find(combo.slice(6)) : null);
  }

  /* ------------------------------------------------------------------ *
   * Page parsing
   * ------------------------------------------------------------------ */
  const ANIM_TAGS = new Set(['video', 'animated', 'webm', 'mp4', 'sound', 'has_audio', 'gif', 'animated_gif']);
  const TAG_ORDER = ['copyright', 'character', 'artist', 'general', 'metadata', 'meta'];
  const TAG_LABELS = { copyright: 'Copyright', character: 'Character', artist: 'Artist', general: 'General', metadata: 'Meta', meta: 'Meta' };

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
        srcPage: base, // the results page this post was listed on (used to resume after a captcha)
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
      $$('#paginator a, .pagination a', doc).find((x) => /^\s*(>|›|next)\s*$/i.test(x.textContent));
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

  // Tag sidebar on the post page: <li class="tag-type-artist tag"><a href="...tags=foo">foo</a> <span>123</span></li>
  function parseTagGroups(doc, base) {
    const groups = new Map();
    for (const li of $$('li[class*="tag-type-"]', doc)) {
      const type = (li.className.match(/tag-type-([\w-]+)/) || [])[1];
      if (!type) continue;
      const a = $$('a', li).find((x) => /[?&]tags=/.test(x.getAttribute('href') || '') && x.textContent.trim() !== '?');
      if (!a) continue;
      let tag = null;
      try { tag = new URL(a.getAttribute('href'), base).searchParams.get('tags'); } catch { /* ignore */ }
      tag = (tag || a.textContent.trim().replace(/\s+/g, '_')).trim();
      if (!tag) continue;
      const countEl = $('.tag-count', li);
      const count = (countEl ? countEl.textContent : (li.textContent.match(/(\d+)\s*$/) || [])[1] || '').trim();
      if (!groups.has(type)) groups.set(type, []);
      groups.get(type).push({ tag, count });
    }
    if (!groups.size) return null;
    const rank = (t) => { const i = TAG_ORDER.indexOf(t); return i < 0 ? 99 : i; };
    return [...groups.entries()].sort((x, y) => rank(x[0]) - rank(y[0])).map(([type, tags]) => ({ type, tags }));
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
    const ext = (dot > 0 ? fname.slice(dot + 1) : '').toLowerCase(); // '' = unknown; label falls back to IMAGE/VIDEO
    const md5 = dot > 0 ? fname.slice(0, dot) : fname;
    const type = /^(mp4|webm|m4v|mov|mkv|ogv)$/.test(ext) ? 'video' : ext === 'gif' ? 'gif' : 'image';
    return {
      fileUrl,
      sampleUrl: imgUrl && /\/samples\//.test(imgUrl) ? imgUrl : null,
      type, ext, md5,
      tagGroups: parseTagGroups(doc, base),
    };
  }

  const displayUrlOf = (info) => (info.type === 'image' && S.useSample && info.sampleUrl ? info.sampleUrl : info.fileUrl);

  /* ------------------------------------------------------------------ *
   * Network
   * ------------------------------------------------------------------ */
  function gmText(url) {
    return new Promise((res, rej) => {
      GM.xhr({
        method: 'GET', url,
        onload: (r) => {
          if (isChallenge(r.responseHeaders, r.responseText)) rej(new CaptchaError());
          else if (r.status >= 200 && r.status < 300) res(r.responseText);
          else rej(new Error('HTTP ' + r.status));
        },
        onerror: () => rej(new Error('Network error')),
        ontimeout: () => rej(new Error('Timeout')),
      });
    });
  }

  /* --- captcha / bot challenge --- */
  // Going through posts quickly can make the site answer with a captcha page instead of the post.
  class CaptchaError extends Error {
    constructor() { super('The site is asking for a captcha'); }
  }
  // Signs of a challenge page (Cloudflare and common captcha widgets) rather than a real site page.
  // Not "challenge-platform": Cloudflare injects a script from /cdn-cgi/challenge-platform/ into normal pages too.
  // rule34's own captcha page says "Please enter the CAPTCHA to continue to …".
  const CHALLENGE_RE = /enter the captcha|cf-turnstile|cf_chl_opt|<title>\s*just a moment|attention required|verify (that )?you are (a )?human|are you a robot|<title>[^<]*captcha/i;
  // Content only a real site page has (post media, tag list, thumbnails, page links). Such a page is never
  // a challenge, even if it mentions one (e.g. a comment form with a captcha).
  const SITE_PAGE_RE = /id="image"|<video|tag-type-|class="thumb|id="paginator"|id="tag-sidebar"/i;
  function isChallenge(headers, text) {
    const h = typeof headers === 'string' ? headers : headers?.get?.('cf-mitigated') ? 'cf-mitigated: ' + headers.get('cf-mitigated') : '';
    if (/cf-mitigated:\s*challenge/i.test(h)) return true;
    return CHALLENGE_RE.test(text || '') && !SITE_PAGE_RE.test(text || '');
  }

  async function getText(url, tries = 3) {
    for (let i = 0; ; i++) {
      if (G.captcha) throw new CaptchaError();
      let r;
      try {
        r = await fetch(url, { credentials: 'include' });
      } catch (e) {
        if (i < tries - 1) { await sleep(700 * (i + 1)); continue; }
        if (GM.xhr) return gmText(url);
        throw e;
      }
      const text = await r.text().catch(() => '');
      if (isChallenge(r.headers, text)) throw new CaptchaError();
      if (r.ok) return text;
      if ((r.status === 429 || r.status >= 500) && i < tries - 1) { await sleep(1200 * (i + 1) ** 2); continue; }
      throw new Error('HTTP ' + r.status);
    }
  }

  // Resolve queue: fetch post pages to find the original file URL and categorised tags.
  const queue = [];
  let active = 0;
  let failStreak = 0; // consecutive post pages that failed to load or parse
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
    while (!G.captcha && active < MAX_CONCURRENT && queue.length) {
      const job = queue.shift();
      active++;
      getText(job.item.postUrl)
        .then((html) => {
          try {
            job.item.info = parseView(html, job.item.postUrl);
          } catch (e) {
            // No media and the word "captcha" is a strong hint (but a deleted post's comment form could
            // say it too), so it counts double towards the failure streak.
            if (/captcha/i.test(html)) failStreak++;
            throw e;
          }
          failStreak = 0;
          setBadge(job.item);
          if (G.open && G.items[G.idx] === job.item) updateBar();
          job.res(job.item.info);
        })
        .catch((err) => {
          job.item.p = null;
          // Several failures in a row usually means the site has started blocking us, whatever the page says.
          if (err instanceof CaptchaError || ++failStreak >= 3) onCaptcha();
          job.rej(err);
        })
        .finally(() => { active--; pump(); });
    }
  }

  // Drop queued (not yet started) lookups for posts you've already moved past, so flicking through
  // many posts doesn't fire a request for each one.
  function pruneQueue(i) {
    for (let k = queue.length - 1; k >= 0; k--) {
      const it = queue[k].item;
      if (it.idx >= i - 1 && it.idx <= i + S.prefetch) continue;
      it.p = null;
      queue[k].rej(new Error('Cancelled'));
      queue.splice(k, 1);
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
    fsByUs: false,
    fsPending: false, // re-enter fullscreen on the next key press/click (after resuming from a captcha)
    captcha: false,
    resumeId: null,
    resumedAt: 0, // when the gallery reopened after a captcha reload
    noReload: false,
    captchaWarned: false,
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

  async function initItems() {
    if (G.inited) return;
    G.blacklist = getBlacklist();
    if (postView) {
      // On a post page opened from a search: load only the first results page for those tags.
      const url = postView.listUrl;
      const doc = new DOMParser().parseFromString(await getText(url), 'text/html');
      const raw = parseThumbs(doc, url);
      addItems(raw.filter((it) => !isBlacklisted(it)));
      G.nextPageUrl = findNextLink(doc, url) || (!hasPaginator(doc) && raw.length ? computeNext(url, raw.length) : null);
      const here = G.byId.get(postView.id);
      G.idx = here ? here.idx : 0;
    } else {
      const raw = parseThumbs(document, location.href);
      // Skip thumbs the site itself hid (its own blacklist handling) and ones matching the blacklist cookie.
      addItems(raw.filter((it) => !(S.blacklist && it.pageEl && it.pageEl.offsetParent === null) && !isBlacklisted(it)));
      G.nextPageUrl = findNextLink(document, location.href) ||
        (!hasPaginator(document) && raw.length ? computeNext(location.href, raw.length) : null);
    }
    if (!G.nextPageUrl) G.exhausted = true;
    G.inited = true;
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
        if (e instanceof CaptchaError) onCaptcha();
        else toast('Failed to load next page: ' + e.message, 4000);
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
#r34g[hidden], #r34g-panel[hidden], #r34g [hidden] { display: none !important; }
#r34g { position: fixed; inset: 0; z-index: 2147483000; background: #000; display: flex; outline: none; }
#r34g * { box-sizing: border-box; }
#r34g .r34g-main { position: relative; flex: 1 1 auto; min-width: 0; overflow: hidden; }
#r34g .r34g-stage { position: absolute; inset: 0; overflow: hidden; touch-action: none; }
#r34g .r34g-media { position: absolute !important; left: 0; top: 0; max-width: none !important; max-height: none !important; margin: 0 !important;
  padding: 0 !important; border: 0 !important; transform-origin: 0 0; user-select: none; -webkit-user-drag: none; background: transparent; }
#r34g .r34g-ph { opacity: .55; }
#r34g.r34g-pan .r34g-stage { cursor: grab; }
#r34g.r34g-dragging .r34g-stage { cursor: grabbing; }
#r34g.r34g-idle .r34g-stage { cursor: none; }

/* Top bar: hidden until the mouse goes near the top. The counter also flashes briefly on navigation. */
/* Two rows: row 1 = counter, post info, then buttons on the right. Buttons that don't fit move (leftmost first)
   to row 2, which spans the full width under the counter. See fitBar(). */
#r34g .r34g-bar { position: absolute; top: 0; left: 0; right: 0; z-index: 3; display: flex; flex-direction: column; gap: 6px; padding: 6px 8px; pointer-events: none; }
#r34g .r34g-bar::before { content: ''; position: absolute; inset: 0; background: rgba(12,12,12,.88); border-bottom: 1px solid rgba(255,255,255,.08);
  -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); opacity: 0; transition: opacity .15s; z-index: -1; }
#r34g .r34g-row { display: flex; gap: 6px; align-items: center; min-width: 0; }
#r34g .r34g-row2 { flex-wrap: wrap; }
#r34g .r34g-top { display: flex; gap: 6px; flex: none; }
#r34g .r34g-spacer { flex: 1 1 0; min-width: 0; }
#r34g .r34g-row > * { opacity: 0; transition: opacity .15s; }
#r34g.r34g-barshow .r34g-bar::before, #r34g.r34g-barshow .r34g-row > * { opacity: 1; pointer-events: auto; }
#r34g.r34g-barshow .r34g-row > .r34g-spacer { pointer-events: none; }
#r34g.r34g-countshow .r34g-row > .r34g-count { opacity: 1; }
#r34g .r34g-count, #r34g .r34g-post, #r34g .r34g-meta, #r34g .r34g-dlmark { line-height: 28px; white-space: nowrap; }
#r34g .r34g-count { flex: none; font-weight: 600; color: #fff; padding: 0 8px; margin-left: -8px; border-radius: 0 4px 4px 0; }
/* Counter on its own (no bar behind it) gets its own dark backing so it reads on bright images. */
#r34g.r34g-countshow:not(.r34g-barshow) .r34g-count { background: rgba(12,12,12,.8); }
#r34g .r34g-post { flex: none; }
#r34g .r34g-dlmark { flex: none; color: #7dd87d; font-size: 12px; }
#r34g .r34g-meta { flex: 0 100 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; color: #d0d0d0; font-size: 12px; }
/* Fixed slot for the zoom %, so zooming doesn't change the bar's layout. */
#r34g .r34g-zoom { display: inline-block; min-width: 7.5ch; font-variant-numeric: tabular-nums; }
#r34g .r34g-zoom:empty { display: none; }
#r34g .r34g-bar a { color: #8ab4f8; text-decoration: none; }
#r34g .r34g-btn, #r34g-panel .r34g-btn { background: #262626; color: #eee; border: 1px solid #4a4a4a; border-radius: 4px;
  padding: 2px 8px; cursor: pointer; font: inherit; line-height: 1.5; }
#r34g .r34g-bar .r34g-btn { flex: none; display: inline-flex; align-items: center; gap: 5px; height: 28px; white-space: nowrap; }
#r34g .r34g-btn .ic { display: inline-flex; }
#r34g .r34g-btn svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
#r34g .r34g-btn:hover, #r34g-panel .r34g-btn:hover { background: #3a3a3a; }
#r34g .r34g-btn.on { background: #1d4a6e; border-color: #4af; }
/* Compact states, chosen by fitBar(): icon-only buttons (fit keeps its short mode label), then no file info. */
#r34g .r34g-bar.r34g-nolabels .r34g-btn .lb { display: none; }
#r34g .r34g-bar.r34g-nolabels .r34g-btn[data-act="fit"] .lb { display: inline; }
#r34g .r34g-bar.r34g-nolabels .r34g-btn[data-act="fit"] .ic { display: none; }
#r34g .r34g-bar.r34g-nometa .r34g-meta { display: none; }

#r34g .r34g-tags { position: absolute; top: 44px; right: 8px; z-index: 4; width: max-content; min-width: 160px; max-width: min(340px, calc(100% - 16px));
  max-height: calc(100% - 60px); overflow-y: auto; background: rgba(18,18,18,.96); border: 1px solid #333; border-radius: 6px; padding: 8px 10px;
  font-size: 12px; scrollbar-width: thin; }
#r34g.r34g-slide .r34g-media { transition: transform .18s ease; }
#r34g .r34g-tags h4 { margin: 8px 0 3px; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .05em; color: #777; }
#r34g .r34g-tags h4:first-child { margin-top: 0; }
#r34g .r34g-tags ul { list-style: none; margin: 0; padding: 0; }
#r34g .r34g-tags li { display: flex; justify-content: space-between; gap: 8px; padding: 1px 0; }
#r34g .r34g-tags a { min-width: 0; color: #8ab4f8; text-decoration: none; overflow-wrap: anywhere; }
#r34g .r34g-tags a:hover { text-decoration: underline; }
#r34g .r34g-tags .n { color: #666; }
#r34g .r34g-tags .tt-copyright a { color: #d58cff; }
#r34g .r34g-tags .tt-character a { color: #7dd87d; }
#r34g .r34g-tags .tt-artist a { color: #ff7a7a; }
#r34g .r34g-tags .tt-metadata a, #r34g .r34g-tags .tt-meta a { color: #ffb35c; }
#r34g .r34g-tags .note { color: #777; font-style: italic; margin-bottom: 4px; }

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
@keyframes r34g-spin { to { transform: rotate(360deg); } }
#r34g .r34g-msg { position: absolute; left: 50%; top: 50%; transform: translate(-50%,-50%); background: rgba(30,30,30,.95); padding: 14px 18px;
  border-radius: 6px; text-align: center; z-index: 3; max-width: 80%; }
#r34g .r34g-msg a { color: #8ab4f8; margin: 0 6px; }

#r34g-toasts { position: fixed; right: 16px; bottom: 16px; z-index: 2147483002; display: flex; flex-direction: column; align-items: flex-end; gap: 6px; pointer-events: none; }
#r34g-toasts > div { background: rgba(20,20,20,.92); border: 1px solid #333; padding: 6px 12px; border-radius: 5px; transition: opacity .25s; pointer-events: auto; max-width: 420px; }
#r34g-toasts a { color: #8ab4f8; }

#r34g-panel { position: fixed; inset: 0; z-index: 2147483001; background: rgba(0,0,0,.5); display: flex; align-items: center; justify-content: center; }
#r34g-panel .r34g-pi { background: #1b1b1b; border: 1px solid #333; border-radius: 8px; padding: 16px 20px; max-width: 660px; width: 92vw; max-height: 86vh; overflow: auto; }
#r34g-panel h2 { margin: 0 0 10px; font-size: 16px; color: #fff; }
#r34g-panel h3 { margin: 14px 0 6px; font-size: 13px; color: #aaa; text-transform: uppercase; letter-spacing: .04em; }
#r34g-panel table { border-collapse: collapse; width: 100%; }
#r34g-panel td { padding: 3px 6px; border-bottom: 1px solid #262626; vertical-align: middle; }
#r34g-panel kbd { background: #2a2a2a; border: 1px solid #444; border-radius: 3px; padding: 0 6px; font: 12px/1.6 ui-monospace, monospace; }
#r34g-panel .r34g-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 4px 0; border-bottom: 1px solid #262626; }
#r34g-panel input[type=text], #r34g-panel input[type=number], #r34g-panel select { background: #111; color: #ddd; border: 1px solid #444; border-radius: 4px; padding: 2px 6px; font: inherit; }
#r34g-panel input[type=text] { width: 240px; }
#r34g-panel input[type=number] { width: 80px; }
#r34g-panel .r34g-key { min-width: 64px; }
#r34g-panel .r34g-key.rec { background: #4af; color: #000; }
#r34g-panel .r34g-foot { display: flex; gap: 8px; justify-content: flex-end; margin-top: 14px; }
#r34g-panel .r34g-note { color: #888; font-size: 12px; }
#r34g-fab { position: fixed; right: 14px; bottom: 14px; z-index: 2147482000; background: rgba(20,20,20,.85); color: #ddd; border: 1px solid #444;
  border-radius: 6px; padding: 5px 10px; cursor: pointer; opacity: .6; }
#r34g-fab:hover { opacity: 1; }
`;

  let overlay, stage, bar, thumbsEl, barEls = {}, spinEl, msgEl, tagsEl, panel, panelInner, toastsEl;

  function injectStyle() {
    if ($('#r34g-style')) return;
    document.head.append(h('style', { id: 'r34g-style', text: CSS }));
  }

  const FIT_LABELS = { contain: 'Whole', fill: 'Fill', actual: '100%' };
  const KNOWN_EXT = /^(jpe?g|png|gif|webp|avif|bmp|mp4|webm|m4v|mov|mkv|ogv)$/;

  // 24×24 stroke icons (static markup)
  const ICONS = {
    tags: '<path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
    fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    copyLink: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
    download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
    thumbs: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>',
    settings: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.7v.5M12 17h.01"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
  };

  function build() {
    if (overlay) return;
    injectStyle();
    const btn = (act, label, title) => {
      const ic = h('span', { class: 'ic' });
      ic.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[act]}</svg>`;
      return h('button', { class: 'r34g-btn', type: 'button', 'data-act': act, title, 'aria-label': title },
        ic, label ? h('span', { class: 'lb', text: label }) : null);
    };
    barEls.count = h('span', { class: 'r34g-count' });
    barEls.post = h('a', { class: 'r34g-post', target: '_blank', rel: 'noopener', text: 'post', title: 'Open post page' });
    barEls.meta = h('span', { class: 'r34g-meta' });
    barEls.fit = btn('fit', 'Whole', 'Cycle fit (whole → fill → 100%) / reset zoom');
    barEls.fitLabel = $('.lb', barEls.fit);
    barEls.tags = btn('tags', 'Tags ▾', 'Show tags');
    barEls.dl = h('span', { class: 'r34g-dlmark', title: 'Downloaded', hidden: true, text: '✓' });
    barEls.metaInfo = h('span');
    barEls.metaZoom = h('span', { class: 'r34g-zoom' });
    barEls.meta.append(barEls.metaInfo, barEls.metaZoom);
    barEls.btns = [
      barEls.tags,
      barEls.fit,
      btn('copyLink', 'Copy link', 'Copy original file link'),
      btn('download', 'Download', 'Download original'),
      btn('thumbs', '', 'Toggle thumbnails'),
      btn('settings', '', 'Settings'),
      btn('help', '', 'Keyboard help'),
      btn('close', '', 'Close (Esc)'),
    ];
    barEls.top = h('div', { class: 'r34g-top' }, ...barEls.btns);
    barEls.row1 = h('div', { class: 'r34g-row r34g-row1' },
      barEls.count, barEls.post, barEls.dl, barEls.meta, h('span', { class: 'r34g-spacer' }), barEls.top);
    barEls.row2 = h('div', { class: 'r34g-row r34g-row2', hidden: true });
    bar = h('div', { class: 'r34g-bar' }, barEls.row1, barEls.row2);
    bar.addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (!act) return;
      e.preventDefault();
      e.target.closest('button')?.blur();
      if (act === 'close') closeGallery();
      else if (act === 'settings') openPanel('settings');
      else if (act === 'help') openPanel('help');
      else ACT[act]?.();
    });

    stage = h('div', { class: 'r34g-stage' });
    spinEl = h('div', { class: 'r34g-spin', hidden: true });
    msgEl = h('div', { class: 'r34g-msg', hidden: true });
    tagsEl = h('div', { class: 'r34g-tags', hidden: true });
    const main = h('div', { class: 'r34g-main' }, stage, bar, tagsEl, spinEl, msgEl);
    thumbsEl = h('div', { class: 'r34g-thumbs' });
    overlay = h('div', { id: 'r34g', tabindex: '-1', hidden: true }, main, thumbsEl);
    if (!S.showThumbs) overlay.classList.add('r34g-nothumbs');
    document.body.append(overlay);

    for (const it of G.items) thumbsEl.append(makeThumbEl(it));

    thumbsEl.addEventListener('scroll', () => {
      if (thumbsEl.scrollTop + thumbsEl.clientHeight > thumbsEl.scrollHeight - 400) loadMore();
    }, { passive: true });
    thumbsEl.addEventListener('load', onThumbLoad, true); // 'load' doesn't bubble: listen in the capture phase
    for (const ev of ['wheel', 'pointerdown', 'touchstart']) {
      thumbsEl.addEventListener(ev, () => { thumbPinned = false; }, { passive: true });
    }

    overlay.addEventListener('wheel', onWheel, { passive: false });
    overlay.addEventListener('pointerdown', () => { if (G.fsPending) { G.fsPending = false; enterFullscreen(); } });
    overlay.addEventListener('mousemove', onMouseMove);
    overlay.addEventListener('mouseleave', () => scheduleHideBar());
    overlay.addEventListener('mousedown', (e) => { if (e.button === 2) { rmb.down = true; rmb.used = false; } });
    window.addEventListener('mouseup', (e) => { if (e.button === 2) rmb.down = false; }, true);
    overlay.addEventListener('contextmenu', (e) => { if (rmb.used) { e.preventDefault(); rmb.used = false; } });
    stage.addEventListener('pointerdown', onPointerDown);
    stage.addEventListener('pointermove', onPointerMove);
    stage.addEventListener('pointerup', onPointerEnd);
    stage.addEventListener('pointercancel', onPointerEnd);
    stage.addEventListener('dblclick', onDblClick);
    new ResizeObserver(() => layout(false)).observe(stage);
    new ResizeObserver(() => fitBar()).observe(bar);
  }

  function makeThumbEl(item) {
    const img = h('img', { loading: 'lazy', alt: '', draggable: 'false' });
    if (item.thumb) img.src = item.thumb;
    const el = h('div', { class: 'r34g-t', title: item.tags.slice(0, 40).join(' ') }, img);
    el.addEventListener('click', () => show(item.idx, { scrollThumbs: false }));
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

  // toast(text, ms) returns a handle; handle.set(text, ms) replaces its text in place. ms = 0 keeps it until replaced.
  function toast(text, ms = S.toastMs, link) {
    injectStyle();
    if (!toastsEl || !toastsEl.isConnected) { toastsEl = h('div', { id: 'r34g-toasts' }); document.body.append(toastsEl); }
    const el = h('div');
    let timer = 0;
    const api = {
      set(t, ms2 = S.toastMs, link2) {
        el.textContent = t;
        el.style.opacity = '';
        if (link2) el.append(' ', h('a', link2.sameTab ? { href: link2.href, text: link2.text } : { href: link2.href, target: '_blank', rel: 'noopener', text: link2.text }));
        clearTimeout(timer);
        if (ms2 > 0) timer = setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 250); }, ms2);
        return api;
      },
      close() { clearTimeout(timer); el.remove(); },
    };
    toastsEl.append(el);
    while (toastsEl.children.length > 4) toastsEl.firstChild.remove();
    placeToasts();
    return api.set(text, ms, link);
  }
  // Keep notices beside the thumbnail strip instead of on top of it.
  function placeToasts() {
    if (!toastsEl) return;
    const strip = G.open && S.showThumbs && thumbsEl ? thumbsEl.offsetWidth : 0;
    toastsEl.style.right = 16 + strip + 'px';
  }

  /* --- bar / counter / cursor visibility --- */
  let idleTimer = 0, barTimer = 0, countTimer = 0, slideTimer = 0, barFlashUntil = 0;
  const BAR_ZONE = 64; // px from the top of the screen that reveal the bar

  function onMouseMove(e) {
    overlay.classList.remove('r34g-idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => overlay.classList.add('r34g-idle'), 2000);
    const inZone = e.clientY < BAR_ZONE && !thumbsEl.contains(e.target);
    if (inZone || bar.contains(e.target) || tagsEl.contains(e.target)) showBar();
    else scheduleHideBar();
  }
  function showBar() {
    clearTimeout(barTimer);
    overlay.classList.add('r34g-barshow');
  }
  function scheduleHideBar() {
    if (!overlay || !tagsEl.hidden) return; // keep the bar while the tag list is open
    clearTimeout(barTimer);
    const wait = Math.max(S.barHideMs, barFlashUntil - performance.now());
    barTimer = setTimeout(() => overlay.classList.remove('r34g-barshow'), wait);
  }
  // Show the whole bar for a while (on opening the gallery); mouse movement won't hide it sooner.
  function flashBar() {
    barFlashUntil = performance.now() + S.openBarMs;
    showBar();
    barTimer = setTimeout(() => overlay.classList.remove('r34g-barshow'), S.openBarMs);
  }
  function flashCounter() {
    overlay.classList.add('r34g-countshow');
    clearTimeout(countTimer);
    countTimer = setTimeout(() => overlay.classList.remove('r34g-countshow'), S.counterMs);
  }
  // Animate the next media move (tag list opening, keyboard panning) instead of jumping.
  function slide() {
    overlay.classList.add('r34g-slide');
    clearTimeout(slideTimer);
    slideTimer = setTimeout(() => overlay.classList.remove('r34g-slide'), 220);
  }

  // Pick the fullest toolbar layout that fits on one row, in order of preference:
  //   labelled buttons + file info → icon buttons + file info → icon buttons only →
  //   icon buttons with the leftmost (Tags first) moved to a full-width second row.
  // File info counts as fitting only when it isn't cut off.
  let barSig = '';
  function fitBar() {
    if (!bar || overlay.hidden) return;
    const { row1, row2, top, btns, meta } = barEls;
    for (const b of btns) top.append(b);
    row2.hidden = true;
    const fits = () => row1.scrollWidth <= row1.clientWidth + 1 && meta.scrollWidth <= meta.clientWidth + 1;
    let ok = false;
    for (const [noLabels, noMeta] of [[false, false], [true, false], [true, true]]) {
      bar.classList.toggle('r34g-nolabels', noLabels);
      bar.classList.toggle('r34g-nometa', noMeta);
      if (fits()) { ok = true; break; }
    }
    for (let moved = 0; !ok && moved < btns.length - 1; ) {
      row2.hidden = false;
      row2.append(btns[moved++]);
      ok = fits();
    }
    if (!tagsEl.hidden) tagsEl.style.top = bar.offsetHeight + 4 + 'px';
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
    if (item.info) parts.push(KNOWN_EXT.test(item.info.ext) ? item.info.ext.toUpperCase() : item.info.type === 'video' ? 'VIDEO' : 'IMAGE');
    const ready = view && view.item === item && view.ready;
    if (ready) parts.push(`${view.natW}×${view.natH}`);
    barEls.dl.hidden = !downloaded.has(item.id);
    barEls.metaInfo.textContent = parts.join(' · ');
    barEls.metaZoom.textContent = ready && view.dw ? ' · ' + Math.round((view.dw / view.natW) * 100) + '%' : '';
    barEls.fitLabel.textContent = view && view.zoom !== 1 ? 'Reset' : FIT_LABELS[S.fitMode] || FIT_LABELS.contain;
    barEls.tags.classList.toggle('on', !tagsEl.hidden);
    if (!tagsEl.hidden) renderTags();
    // Re-wrap the buttons only when something with a fixed width changed (this runs on every pan/zoom).
    const sig = [barEls.count.textContent, barEls.post.textContent, barEls.dl.hidden, barEls.fitLabel.textContent,
      barEls.metaInfo.textContent, !!barEls.metaZoom.textContent].join('|');
    if (sig !== barSig) { barSig = sig; fitBar(); }
  }

  function renderTags() {
    const item = G.items[G.idx];
    if (!item) return;
    const groups = item.info?.tagGroups;
    const key = item.id + (groups ? ':c' : item.info ? ':n' : ':l');
    if (tagsEl.dataset.key === key) return;
    tagsEl.dataset.key = key;
    tagsEl.textContent = '';
    const link = (t, count) => h('li', {},
      h('a', { href: '/index.php?page=post&s=list&tags=' + encodeURIComponent(t), text: t.replace(/_/g, ' ') }),
      count ? h('span', { class: 'n', text: count }) : null);
    if (groups) {
      for (const g of groups) {
        tagsEl.append(h('div', { class: 'tt-' + g.type },
          h('h4', { text: TAG_LABELS[g.type] || g.type }),
          h('ul', {}, ...g.tags.map((t) => link(t.tag, t.count)))));
      }
    } else {
      tagsEl.append(h('div', { class: 'note', text: item.info ? 'Categories not found on the post page.' : 'Loading categories…' }),
        h('ul', {}, ...item.tags.map((t) => link(t))));
    }
    tagsEl.scrollTop = 0;
    requestAnimationFrame(() => layout(false)); // popup width changed: re-check room for the image beside it
  }

  function toggleTags(force) {
    const open = force ?? tagsEl.hidden;
    tagsEl.hidden = !open;
    if (open) {
      tagsEl.style.top = bar.offsetHeight + 4 + 'px'; // the bar can be one or two rows tall
      showBar();
      resolve(G.items[G.idx], true).catch(() => {});
    } else scheduleHideBar();
    updateBar();
    // Slide the image aside (or back) instead of jumping.
    slide();
    layout(false);
  }

  // Thumbnails load lazily and grow from their placeholder height, which pushes the current one out of
  // view. While "pinned", re-centre on every thumbnail load; scrolling the strip yourself unpins it.
  let thumbPinned = false, thumbRecentre = 0;
  function centreThumb() {
    const el = G.items[G.idx]?.thumbEl;
    if (!el || !thumbsEl) return;
    thumbsEl.scrollTop = Math.max(0, el.offsetTop - thumbsEl.clientHeight / 2 + el.offsetHeight / 2);
  }
  function highlightThumb(scroll = true) {
    $$('.r34g-t.cur', thumbsEl).forEach((e) => e.classList.remove('cur'));
    const el = G.items[G.idx]?.thumbEl;
    if (!el) return;
    el.classList.add('cur');
    if (!scroll) return;
    thumbPinned = true;
    centreThumb();
  }
  function onThumbLoad() {
    if (!thumbPinned || thumbRecentre) return;
    thumbRecentre = requestAnimationFrame(() => { thumbRecentre = 0; if (thumbPinned) centreThumb(); });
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

  function show(i, { scrollThumbs = true } = {}) {
    if (!G.items.length) return;
    i = clamp(i, 0, G.items.length - 1);
    const item = G.items[i];
    teardown();
    G.idx = i;
    const v = view = { item, el: null, natW: 0, natH: 0, zoom: 1, tx: 0, ty: 0, dw: 0, dh: 0, ready: false };
    updateBar();
    flashCounter();
    highlightThumb(scrollThumbs);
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

    pruneQueue(i);
    // When flicking through quickly, wait until you've paused on a post before fetching it, so skipped
    // posts don't each cost a request (too many requests is what triggers the site's captcha).
    const now = performance.now();
    const flicking = now - lastShowAt < 250;
    lastShowAt = now;
    const load = () => {
      if (view !== v) return;
      resolve(item, true)
        .then((info) => { if (view === v) { mountFull(v, info); updateBar(); } })
        .catch((err) => { if (view === v && !(err instanceof CaptchaError)) showError(item, err); });
      prefetchAround(i);
    };
    if (flicking && !item.info) setTimeout(load, 200); else load();
    if (i >= G.items.length - 8) loadMore();
  }
  let lastShowAt = 0;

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
      layout(!hadSize || S.fitMode === 'actual');
      setSpinner(false);
      updateBar();
    };
    if (info.type === 'video') {
      el = h('video', { class: 'r34g-media', playsinline: true, preload: 'auto' });
      el.controls = true;
      el.loop = S.loopVideo;
      const audio = getAudio();
      const expected = { ...audio }; // what the script itself set; only differences from it are the user's
      el.muted = audio.muted;
      el.volume = audio.volume;
      el.addEventListener('loadedmetadata', () => ready(el.videoWidth || 640, el.videoHeight || 360), { once: true });
      el.addEventListener('volumechange', () => {
        if (el.muted === expected.muted && Math.abs(el.volume - expected.volume) < 1e-3) return;
        expected.muted = el.muted;
        expected.volume = el.volume;
        setAudio(expected);
      });
      el.src = url;
      if (S.autoplay) {
        el.play().catch(() => {
          // Browser refused autoplay with sound: retry muted without saving that as a preference.
          if (view !== v || el.muted) return;
          expected.muted = true;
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
    // 100% mode: the placeholder thumbnail's real size is unknown, so show it fitted until the file loads.
    if (S.fitMode === 'actual') return v.ready ? 1 : Math.min(sx, sy);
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
    // With the tag list open, centre the image in the space left of it if it fits there.
    let regionW = W;
    if (tagsEl && !tagsEl.hidden && dw <= W) {
      const free = W - tagsEl.offsetWidth - 16;
      if (dw <= free) regionW = free;
    }
    if (init) { v.tx = dw > W ? (S.fitMode === 'actual' ? (W - dw) / 2 : 0) : (W - dw) / 2; v.ty = dh > H ? 0 : (H - dh) / 2; }
    v.tx = dw <= W ? (regionW - dw) / 2 : clamp(v.tx, W - dw, 0);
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

  function resetZoom() {
    if (!view) return;
    view.zoom = 1;
    layout(true);
  }

  function pan(dx, dy) {
    if (!view) return;
    view.tx += dx; view.ty += dy;
    layout(false);
  }

  // Is a client point on the media (and not on a video's native control strip)?
  function onMedia(cx, cy) {
    const v = view;
    if (!v || !v.el || !v.dw) return false;
    const r = v.el.getBoundingClientRect();
    if (cx < r.left || cx > r.right || cy < r.top || cy > r.bottom) return false;
    if (v.el.tagName === 'VIDEO' && cy > Math.min(r.bottom, stage.getBoundingClientRect().bottom) - 70) return false;
    return true;
  }

  function onDblClick(e) {
    if (!onMedia(e.clientX, e.clientY)) return;
    e.preventDefault();
    if (view.zoom !== 1) resetZoom(); else zoomAt(e.clientX, e.clientY, 2.5);
  }

  /* --- wheel: ctrl/right-button/pinch = zoom, otherwise scroll overflow or navigate --- */
  const rmb = { down: false, used: false };
  // After a wheel/swipe changes post, the rest of that gesture is ignored. A trackpad keeps sending
  // ever-smaller "momentum" events for up to a second after the fingers lift, so the lock ends when
  // the stream stops OR a new gesture starts: deltas that grow again or reverse direction.
  let wheelAcc = 0, edgeAcc = 0, wheelTimer = 0, wheelLocked = false, lockedAt = 0, lastAbs = 0, lastDir = 0;
  function bumpWheel() {
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => { wheelAcc = 0; edgeAcc = 0; wheelLocked = false; lastAbs = 0; }, 150);
  }
  // True if this event is the tail of a gesture that already changed post.
  function wheelTail(d) {
    const abs = Math.abs(d), dir = Math.sign(d);
    let tail = false;
    if (wheelLocked) {
      const reversed = dir && lastDir && dir !== lastDir && abs > 2;
      const growing = abs > lastAbs * 1.4 + 1 && performance.now() - lockedAt > 100;
      if (reversed || growing) { wheelLocked = false; wheelAcc = 0; edgeAcc = 0; } else tail = true;
    }
    lastAbs = abs;
    if (dir) lastDir = dir;
    return tail;
  }
  function wheelNavigate(dir) {
    wheelLocked = true;
    lockedAt = performance.now();
    wheelAcc = 0; edgeAcc = 0;
    if (dir > 0) ACT.next(); else ACT.prev();
  }

  function onWheel(e) {
    if (panel && !panel.hidden) return;
    const mult = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? stage.clientHeight : 1;
    let dx = e.deltaX * mult, dy = e.deltaY * mult;
    const rightHeld = rmb.down || (e.buttons & 2);
    if (e.ctrlKey || e.metaKey || rightHeld) {
      e.preventDefault();
      if (rightHeld) rmb.used = true;
      const f = Math.exp(-clamp(dy || dx, -100, 100) / 200);
      if (stage.contains(e.target)) zoomAt(e.clientX, e.clientY, f); else zoomCenter(f);
      return;
    }
    if (!stage.contains(e.target)) return; // let the thumbnail strip and tag list scroll normally
    e.preventDefault();
    const v = view;
    if (!v || !v.dw) return;
    bumpWheel();
    if (e.shiftKey && !dx) { dx = dy; dy = 0; }
    const { W, H } = metrics();
    const ox = v.dw > W + 1, oy = v.dh > H + 1;
    if (ox && !oy && !dx) { dx = dy; dy = 0; } // wide image: vertical wheel scrolls sideways
    const d = Math.abs(dy) >= Math.abs(dx) ? dy : dx;
    if (wheelTail(d)) return;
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
    if (Math.abs(wheelAcc) >= 80) wheelNavigate(Math.sign(wheelAcc));
  }

  /* --- pointer: drag to pan, two-finger pinch to zoom, click backdrop to close --- */
  const ptrs = new Map();
  let gesture = null;

  function onPointerDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (!tagsEl.hidden) { e.preventDefault(); toggleTags(false); return; } // a click outside just closes the tag list
    const t = e.target;
    if (t.tagName === 'VIDEO' && e.pointerType === 'mouse' && !onMedia(e.clientX, e.clientY)) return; // native controls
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
      if (!(await loadMore())) return toast('No more videos');
    }
  }

  function seek(dir) {
    const v = curVideo();
    if (!v || !isFinite(v.duration)) return;
    const step = Math.max(1, +S.seekStep || 5);
    v.currentTime = clamp(v.currentTime + dir * step, 0, Math.max(0, v.duration - 0.05));
  }

  // Up/down keys: scroll only when the file is taller than the screen; otherwise do nothing.
  function panKey(dir) {
    const v = view;
    if (!v || !v.dh) return;
    const { H } = metrics();
    if (v.dh <= H + 1) return;
    slide();
    pan(0, -dir * H * 0.25);
  }

  function fileName(item, info) {
    const tags = item.tags.slice(0, 6).join('_').replace(/\//g, '_');
    const ext = info.ext || (info.type === 'video' ? 'mp4' : 'jpg');
    const vals = { id: item.id, md5: info.md5, ext, tags };
    let n = (S.filename || DEFAULTS.filename).replace(/\{(\w+)\}/g, (m, k) => (k in vals ? vals[k] : m));
    n = n.replace(/[\\:*?"<>|\x00-\x1f]/g, '_').replace(/^\/+/, '');
    if (n.length > 180) n = n.slice(0, 170) + '.' + ext;
    return n;
  }

  function blobDownload(url, name, onProgress) {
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
          onprogress: onProgress,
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
    try { info = await resolve(item, true); } catch (e) { toast('Could not find file: ' + e.message, 4000); return; }
    const url = info.fileUrl;
    const name = fileName(item, info);
    const t = toast('Downloading ' + name + '…', 0);
    const progress = (e) => { if (e && e.total > 0) t.set(`Downloading ${name}… ${Math.round((e.loaded / e.total) * 100)}%`, 0); };
    const done = () => {
      markDownloaded(item.id);
      setBadge(item);
      if (G.items[G.idx] === item) updateBar();
      t.set('Saved ' + name);
    };
    const fail = (e) => t.set('Download failed (' + (e?.message || e?.error || 'error') + ').', 6000, { href: url, text: 'Open file' });
    const fallback = () => blobDownload(url, name, progress).then(done, fail);
    if (GM.download) {
      try {
        GM.download({ url, name, saveAs: false, headers: { Referer: location.origin + '/' }, onprogress: progress, onload: done, onerror: fallback, ontimeout: fallback });
      } catch { fallback(); }
    } else fallback();
  }

  async function copyLink() {
    const item = G.items[G.idx];
    if (!item) return;
    let info;
    try { info = await resolve(item, true); } catch (e) { toast('Could not find file: ' + e.message, 4000); return; }
    try {
      if (GM.clip) GM.clip(info.fileUrl, 'text');
      else await navigator.clipboard.writeText(info.fileUrl);
      toast('Copied file link');
    } catch {
      toast('Copy failed.', 5000, { href: info.fileUrl, text: 'Open file' });
    }
  }

  function fitAction() {
    if (!view) return;
    if (view.zoom !== 1) resetZoom();
    else {
      const order = ['contain', 'fill', 'actual'];
      S.fitMode = order[(order.indexOf(S.fitMode) + 1) % order.length];
      saveSettings();
      layout(true);
    }
    updateBar();
  }

  function toggleThumbs() {
    S.showThumbs = !S.showThumbs;
    saveSettings();
    overlay.classList.toggle('r34g-nothumbs', !S.showThumbs);
    if (S.showThumbs) highlightThumb();
    placeToasts();
  }

  const ACT = {
    toggle: () => (G.open ? closeGallery() : openGallery()),
    next: () => {
      if (G.idx < G.items.length - 1) return show(G.idx + 1);
      if (G.exhausted) return toast('End of results');
      loadMore().then((n) => { if (n && G.open) show(G.idx + 1); });
    },
    prev: () => { if (G.idx > 0) show(G.idx - 1); },
    panDown: () => panKey(1),
    panUp: () => panKey(-1),
    nextVid: () => jumpVid(1),
    prevVid: () => jumpVid(-1),
    seekFwd: () => seek(1),
    seekBack: () => seek(-1),
    play: () => { const v = curVideo(); if (v) { if (v.paused) v.play().catch(() => {}); else v.pause(); } },
    mute: () => {
      const v = curVideo();
      if (v) { v.muted = !v.muted; return; }
      const a = getAudio();
      a.muted = !a.muted;
      setAudio(a);
      toast(a.muted ? 'Videos muted' : 'Videos unmuted');
    },
    fit: fitAction,
    zoomIn: () => zoomCenter(1.25),
    zoomOut: () => zoomCenter(0.8),
    download: downloadCurrent,
    copyLink,
    openPost: () => { const it = G.items[G.idx]; if (it) window.open(it.postUrl, '_blank', 'noopener'); },
    tags: () => toggleTags(),
    thumbs: toggleThumbs,
    help: () => (panel && !panel.hidden && panel.dataset.kind === 'help' ? closePanel() : openPanel('help')),
  };

  /* ------------------------------------------------------------------ *
   * Open / close / fullscreen
   * ------------------------------------------------------------------ */
  let hoverId = null;

  function enterFullscreen() {
    if (!S.fullscreen || document.fullscreenElement || !document.documentElement.requestFullscreen) return;
    document.documentElement.requestFullscreen({ navigationUI: 'hide' })
      .then(() => {
        G.fsByUs = true;
        // Chromium: let the page receive Esc in fullscreen (holding Esc still exits), so Esc can close menus first.
        navigator.keyboard?.lock?.(['Escape']).catch(() => {});
      })
      .catch(() => { /* needs a click or key press; ignore otherwise */ });
  }
  function exitFullscreen() {
    const ours = G.fsByUs;
    G.fsByUs = false;
    navigator.keyboard?.unlock?.();
    if (ours && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }
  // Without the keyboard lock, Esc in fullscreen is taken by the browser. Treat leaving fullscreen like Esc:
  // close an open menu if there is one, otherwise close the gallery.
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && G.fsByUs) {
      G.fsByUs = false;
      navigator.keyboard?.unlock?.();
      if (!G.open) return;
      if (panel && !panel.hidden) closePanel();
      else closeGallery();
    }
  });

  // The site wants a captcha. It only shows it on post pages (results pages keep loading normally), so:
  //   1. stop requesting, remember the post and the results page it came from, and open that post's page;
  //   2. the user solves the captcha there; once the post page loads normally, go back to the results page;
  //   3. the results page reopens the gallery on the same post.
  // Steps 2 and 3 are in the boot code below. The record is kept in the userscript manager's storage, which
  // survives the captcha's redirects even if they change tab or switch between rule34.xxx and www.rule34.xxx.
  const RESUME_KEY = 'resume';
  function onCaptcha() {
    if (G.captcha) return;
    if (!G.open) { failStreak = 0; return; } // never reload the page out from under someone not using the gallery
    const item = G.items[G.idx];
    const page = item?.srcPage || postView?.listUrl || location.href;
    const post = item?.postUrl || page;
    // Detected again right after coming back from a captcha: don't risk a loop (detection is a guess).
    // Say so once, keep browsing, and don't redirect again on this page.
    if (G.noReload || (G.resumedAt && Date.now() - G.resumedAt < 30000)) {
      G.noReload = true;
      failStreak = 0;
      if (!G.captchaWarned) {
        G.captchaWarned = true;
        toast('rule34 may want a captcha again. Open the post to check.', 8000, { href: post, text: 'Open post' });
      }
      return;
    }
    G.captcha = true;
    for (const job of queue.splice(0)) { job.item.p = null; job.rej(new CaptchaError()); }
    store.set(RESUME_KEY, { id: item?.id || null, page, post, t: Date.now() });
    toast('rule34 wants a captcha. Opening it so you can solve it…', 0);
    setTimeout(() => location.assign(post), 1200);
  }

  // Same results page? (same search and page offset; ignores parameter order and encoding)
  function sameResultsPage(a, b) {
    try {
      const pa = new URL(a, location.href).searchParams, pb = new URL(b, location.href).searchParams;
      const norm = (p) => [p.get('page'), p.get('s'), (p.get('tags') || '').trim().replace(/\s+/g, ' '), p.get('pid') || '0'].join('|');
      return norm(pa) === norm(pb);
    } catch { return false; }
  }

  async function openGallery(start) {
    if (G.open) return;
    if (store.get(RESUME_KEY, null)) store.set(RESUME_KEY, null); // a captcha return no longer applies
    if (!postView) {
      await initItems();
      if (!G.items.length) { toast('No posts found on this page'); return; }
    }
    build();
    enterFullscreen();
    overlay.hidden = false;
    document.documentElement.classList.add('r34g-lock');
    G.open = true;
    overlay.focus({ preventScroll: true });
    flashBar();
    placeToasts();
    if (!G.inited) {
      setSpinner(true);
      try {
        await initItems();
      } catch (e) {
        if (e instanceof CaptchaError) { onCaptcha(); return; }
        toast('Could not load the search results: ' + e.message, 4000);
        closeGallery();
        return;
      }
      if (!G.open) return; // closed while loading
      if (!G.items.length) { toast('No posts found for these tags'); closeGallery(); return; }
    }
    if (G.resumeId != null) {
      const r = G.byId.get(G.resumeId);
      G.resumeId = null;
      if (r && start == null) start = r.idx;
    }
    const hovered = !postView && hoverId && G.byId.get(hoverId);
    show(start ?? (hovered ? hovered.idx : G.idx));
  }

  function closeGallery() {
    if (!G.open) return;
    teardown();
    closePanel();
    setSpinner(false);
    tagsEl.hidden = true;
    overlay.classList.remove('r34g-barshow', 'r34g-countshow');
    overlay.hidden = true;
    document.documentElement.classList.remove('r34g-lock');
    G.open = false;
    exitFullscreen();
    placeToasts();
    const it = G.items[G.idx];
    if (it && it.pageEl) it.pageEl.scrollIntoView({ block: 'center' });
    // Ended on a post from a page loaded later: go to the bottom, where the page links are.
    else if (it && pageHasThumbs) window.scrollTo(0, document.documentElement.scrollHeight);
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
      ['Ctrl + wheel, right-click + wheel, pinch, Ctrl +/−', 'Zoom at cursor (page zoom is blocked while the gallery is open)'],
      ['Ctrl + 0', 'Reset zoom'],
      ['Drag', 'Pan a zoomed or overflowing file'],
      ['Wheel', 'Scroll an overflowing file; otherwise next/previous. Keep scrolling past the edge to move on.'],
      ['Double-click', 'Zoom 2.5× / reset'],
      ['Click backdrop', 'Close gallery'],
      ['Mouse to top edge', 'Show the toolbar'],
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
    const num = (key, label, min, max, step = 1) => {
      const i = h('input', { type: 'number', min: String(min), max: String(max), step: String(step) });
      i.value = S[key];
      i.addEventListener('change', () => { S[key] = clamp(+i.value || 0, min, max); i.value = S[key]; saveSettings(); });
      return row(label, i);
    };
    const relayout = () => { if (G.open) layout(true); };
    const reshow = () => { if (G.open) show(G.idx); };

    const fitSel = h('select', {}, h('option', { value: 'contain', text: 'Whole file on screen' }), h('option', { value: 'fill', text: 'Fill (scroll long side)' }),
      h('option', { value: 'actual', text: 'Actual size (100%)' }));
    fitSel.value = S.fitMode;
    fitSel.addEventListener('change', () => { S.fitMode = fitSel.value; saveSettings(); relayout(); });

    const fname = h('input', { type: 'text' });
    fname.value = S.filename;
    fname.addEventListener('change', () => { S.filename = fname.value.trim() || DEFAULTS.filename; saveSettings(); });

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
      chk('fullscreen', 'Go fullscreen when the gallery opens'),
      row('Default fit', fitSel),
      chk('upscale', 'Upscale files smaller than the screen', relayout),
      chk('useSample', 'Show resized sample instead of original (faster; download is always original)', reshow),
      chk('wheelNav', 'Mouse wheel moves to next/previous when the file fits'),
      chk('clickBackdropClose', 'Click empty backdrop to close'),
      chk('blacklist', 'Hide posts matching my rule34 tag blacklist'),
      num('prefetch', 'Preload next N files', 0, 6),
      h('h3', { text: 'Video' }),
      chk('autoplay', 'Autoplay videos'),
      chk('loopVideo', 'Loop videos', () => { const v = curVideo(); if (v) v.loop = S.loopVideo; }),
      chk('gifsAsVideos', 'Count GIFs as videos for next/previous video'),
      num('seekStep', 'Seek step (seconds)', 1, 120),
      h('h3', { text: 'Timing (milliseconds)' }),
      num('openBarMs', 'Show toolbar when the gallery opens for', 0, 10000, 100),
      num('barHideMs', 'Hide toolbar after the mouse leaves the top edge', 0, 10000, 100),
      num('counterMs', 'Show post counter after moving between posts', 0, 10000, 100),
      num('toastMs', 'Show notices ("Saved", "Copied") for', 300, 15000, 100),
      h('h3', { text: 'Download' }),
      row('Filename', fname),
      h('div', { class: 'r34g-note', text: 'Tokens: {id} {md5} {ext} {tags}. A "/" makes a subfolder inside your downloads folder (Tampermonkey only).' }),
      h('h3', { text: 'Keys (left hand · right hand)' }),
      h('div', { class: 'r34g-note', text: 'Click a key, then press the new one (Shift combos work). Esc cancels, Backspace clears. A key already used elsewhere is moved here.' }),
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
      const k = comboOf(e);
      for (const [a] of ACTIONS) S.keys[a] = S.keys[a].map((x) => (normBinding(x) === k ? '' : x));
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
      if (!canOpen) return;
      e.preventDefault();
      e.stopPropagation();
      openGallery();
      return;
    }

    // Reopened after a captcha reload: fullscreen needs a key press or click, so use the first one.
    if (G.fsPending && e.key !== 'Escape') { G.fsPending = false; enterFullscreen(); }

    if (panel && !panel.hidden) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePanel(); }
      return;
    }
    if (typing) return;

    if (e.ctrlKey || e.metaKey) {
      const zoomKeys = { '=': 1.25, '+': 1.25, '-': 0.8, '_': 0.8 };
      if (e.key in zoomKeys) { e.preventDefault(); e.stopPropagation(); zoomCenter(zoomKeys[e.key]); }
      else if (e.key === '0') { e.preventDefault(); e.stopPropagation(); resetZoom(); }
      return;
    }
    if (e.altKey) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (!tagsEl.hidden) toggleTags(false); else closeGallery();
      return;
    }

    const a = actionFor(e);
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat && ['download', 'copyLink', 'toggle', 'openPost', 'tags', 'thumbs', 'help', 'fit'].includes(a)) return;
    ACT[a]();
  }

  /* ------------------------------------------------------------------ *
   * Boot
   * ------------------------------------------------------------------ */
  // A post page reached from a search keeps the search in its URL (…&s=view&id=123&tags=foo+bar).
  const postView = (() => {
    const p = new URLSearchParams(location.search);
    const tags = (p.get('tags') || '').trim();
    if (p.get('page') !== 'post' || p.get('s') !== 'view' || !tags) return null;
    const u = new URL('/index.php', location.origin);
    u.searchParams.set('page', 'post');
    u.searchParams.set('s', 'list');
    u.searchParams.set('tags', tags);
    return { id: p.get('id'), listUrl: u.href };
  })();
  const pageHasThumbs = !postView && parseThumbs(document, location.href).length > 0;
  const canOpen = pageHasThumbs || !!postView;

  window.addEventListener('keydown', onKey, true);

  document.addEventListener('mouseover', (e) => {
    const a = e.target.closest?.('.thumb, a[href*="s=view"]');
    if (!a) { hoverId = null; return; }
    const link = a.matches('a') ? a : a.querySelector('a[href*="s=view"]');
    try { hoverId = link ? new URL(link.href).searchParams.get('id') : null; } catch { hoverId = null; }
  }, { passive: true });

  if (canOpen) {
    injectStyle();
    const fab = h('button', { id: 'r34g-fab', type: 'button', text: '▦ Gallery', title: `Gallery (${S.keys.toggle.filter(Boolean).map(keyName).join(' / ')})` });
    fab.addEventListener('click', () => openGallery());
    document.body.append(fab);
  }

  if (GM.menu) {
    GM.menu('Gallery settings', () => openPanel('settings'));
    GM.menu('Gallery keys', () => openPanel('help'));
  }

  // Back from a captcha (see onCaptcha). The record is only acted on for 10 minutes.
  (() => {
    const r = store.get(RESUME_KEY, null);
    const version = typeof GM_info !== 'undefined' ? GM_info.script?.version : '?'; // eslint-disable-line no-undef
    console.log(`[Rule34 Gallery] v${version} running on ${location.href}. Captcha return record:`, r);
    if (!r || !r.page) return;
    const log = (why) => console.log('[Rule34 Gallery] captcha return:', why, { record: r, here: location.href });
    if (!(Date.now() - r.t < 10 * 60 * 1000)) { store.set(RESUME_KEY, null); log('record expired'); return; }
    const here = new URLSearchParams(location.search);
    const html = document.documentElement.outerHTML;
    const looksNormal = !!$('#image, video, li[class*="tag-type-"], .thumb, #paginator') && !isChallenge(null, html);
    // Step 2: on the post's page and it loaded normally (not the captcha page) → back to the results page.
    const onPost = here.get('page') === 'post' && here.get('s') === 'view' && String(here.get('id')) === String(r.id);
    if (onPost && looksNormal) { log('post loaded, going back to the results page'); location.replace(r.page); return; }
    // Step 3: on the results page → reopen the gallery there.
    if (canOpen && sameResultsPage(r.page, location.href)) {
      store.set(RESUME_KEY, null);
      log('reopening the gallery');
      G.resumeId = r.id;
      G.resumedAt = Date.now();
      G.fsPending = S.fullscreen;
      openGallery();
      return;
    }
    // Anywhere else: still on the captcha page, so wait. On a normal page we didn't expect, offer the way back.
    if (!looksNormal) {
      log(onPost ? 'post page still looks like a captcha' : 'waiting (not a normal site page)');
      toast('Solve the captcha and the gallery will reopen afterwards.', 0);
      return;
    }
    log(onPost ? 'unexpected' : 'on a different page than the post (id ' + here.get('id') + ')');
    toast('Captcha solved?', 15000, { href: r.page, text: 'Back to gallery', sameTab: true });
  })();
})();
