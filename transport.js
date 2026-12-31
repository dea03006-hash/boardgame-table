/* =====================================================================
   TRANSPORT — real-time room sync with two interchangeable modes:

   1) 'firebase' (production): Firebase Realtime Database over plain
      REST + EventSource streaming (no SDK / no build step).
      Only needs databaseURL from firebase-config.js.
   2) 'local' (instant demo / offline): BroadcastChannel + localStorage,
      so 2~10 browser tabs on the same device sync like separate phones.

   Public API (all async unless noted):
     BHTransport.init()                         -> resolves { mode, label, detail }
     BHTransport.createRoom(code, room)         -> { ok, error? }
     BHTransport.getRoom(code)                  -> room | null
     BHTransport.updateRoom(code, mutator)      -> { ok, room?, aborted?, error? }
        mutator(currentRoom) -> nextRoom | null | { __remove: true }
     BHTransport.subscribe(code, cb)            -> unsubscribe()
     BHTransport.mode, BHTransport.status
   ===================================================================== */
(function (root) {
  'use strict';

  var CH_NAME = 'bgh-online-rooms-v1';
  var LS_PREFIX = 'bgh.online.room.';
  var statusCb = null;

  function clone(o) { return o == null ? null : JSON.parse(JSON.stringify(o)); }
  function config() { return root.BH_FIREBASE_CONFIG || {}; }
  function normalizeDbUrl(u) {
    u = String(u || '').trim().replace(/\/+$/, '');
    if (!/^https:\/\/[a-z0-9.-]+$/i.test(u)) return '';
    return u;
  }
  function detectMode() {
    var forced = '';
    try {
      var m = /[?&]mode=(local|firebase)\b/.exec(root.location ? root.location.search : '');
      if (m) forced = m[1];
    } catch (e) {}
    if (forced === 'local') return 'local';
    if (forced === 'firebase') return normalizeDbUrl(config().databaseURL) ? 'firebase' : 'local';
    if (root.BH_ONLINE_MODE === 'local') return 'local';
    if (normalizeDbUrl(config().databaseURL)) return 'firebase';
    return 'local';
  }
  function setStatus(s) {
    T.status = s;
    if (statusCb) { try { statusCb(s); } catch (e) {} }
  }

  /* =================================================================
     LOCAL ADAPTER — localStorage + BroadcastChannel
     ================================================================= */
  var Local = (function () {
    var bc = null;
    var subs = {};
    var lastRaw = {};
    try { if (typeof BroadcastChannel !== 'undefined') bc = new BroadcastChannel(CH_NAME); } catch (e) { bc = null; }

    function key(code) { return LS_PREFIX + code; }
    function readRaw(code) { try { return root.localStorage.getItem(key(code)); } catch (e) { return null; } }
    function parse(raw) {
      if (raw == null) return null;
      try { return JSON.parse(raw); } catch (e) { return null; }
    }
    function writeRaw(code, raw) {
      try {
        if (raw == null) root.localStorage.removeItem(key(code));
        else root.localStorage.setItem(key(code), raw);
      } catch (e) { /* quota / private mode */ }
      lastRaw[code] = raw;
      emit(code);
    }
    function emit(code) {
      if (bc) { try { bc.postMessage({ type: 'room', code: code }); } catch (e) {} }
      notify(code);
    }
    function notify(code) {
      var list = subs[code] || [];
      if (!list.length) return;
      var raw = readRaw(code);
      if (raw === lastRaw[code] && list._init) { /* still deliver on explicit calls */ }
      lastRaw[code] = raw;
      var room = parse(raw);
      list.forEach(function (cb) { try { cb(clone(room)); } catch (e) {} });
    }
    if (bc) {
      bc.onmessage = function (ev) {
        if (ev && ev.data && ev.data.type === 'room' && ev.data.code) notify(ev.data.code);
      };
    }
    if (root.addEventListener) {
      root.addEventListener('storage', function (ev) {
        if (!ev || !ev.key) return;
        if (ev.key.indexOf(LS_PREFIX) === 0) notify(ev.key.slice(LS_PREFIX.length));
      });
    }
    function withLock(code, fn) {
      try {
        if (root.navigator && root.navigator.locks && root.navigator.locks.request) {
          return root.navigator.locks.request('bgh-room-' + code, fn);
        }
      } catch (e) {}
      return Promise.resolve().then(fn);
    }
    return {
      mode: 'local',
      label: '데모 모드',
      detail: '이 브라우저의 탭끼리만 연결돼요 — 같은 기기에서 탭을 여러 개 열어 테스트할 수 있어요. 다른 기기와 하려면 firebase-config.js만 채우면 돼요.',
      init: function () { return Promise.resolve(); },
      getRoom: function (code) { return Promise.resolve(parse(readRaw(code))); },
      createRoom: function (code, room) {
        return withLock(code, function () {
          if (readRaw(code) != null) return { ok: false, error: '이미 같은 코드의 방이 있어요. 다시 만들어 주세요.' };
          writeRaw(code, JSON.stringify(room));
          return { ok: true };
        });
      },
      updateRoom: function (code, mutator) {
        return withLock(code, function () {
          var cur = parse(readRaw(code));
          var next;
          try { next = mutator(clone(cur)); } catch (e) { return { ok: false, aborted: true, error: e.message, room: cur }; }
          if (next == null) return { ok: false, aborted: true, room: cur };
          if (next && next.__remove) { writeRaw(code, null); return { ok: true, removed: true, room: null }; }
          writeRaw(code, JSON.stringify(next));
          return { ok: true, room: next };
        });
      },
      subscribe: function (code, cb) {
        if (!subs[code]) subs[code] = [];
        subs[code].push(cb);
        lastRaw[code] = readRaw(code);
        setTimeout(function () { try { cb(clone(parse(readRaw(code)))); } catch (e) {} }, 0);
        return function () {
          var l = subs[code] || [];
          var i = l.indexOf(cb);
          if (i >= 0) l.splice(i, 1);
        };
      }
    };
  })();

  /* =================================================================
     FIREBASE ADAPTER — Realtime Database REST + EventSource stream
     ================================================================= */
  var Firebase = (function () {
    var base = '';
    function url(code) { return base + '/rooms/' + encodeURIComponent(code) + '.json'; }
    function parseText(t) {
      if (t == null) return null;
      t = String(t).trim();
      if (t === '' || t === 'null') return null;
      try { return JSON.parse(t); } catch (e) { return null; }
    }
    function fetchRoom(code) {
      return fetch(url(code), { cache: 'no-store' }).then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        var etag = res.headers.get('ETag') || null;
        return res.text().then(function (t) { return { room: parseText(t), etag: etag }; });
      });
    }
    return {
      mode: 'firebase',
      label: '온라인 연결됨',
      detail: 'Firebase Realtime Database 실시간 동기화 — 다른 기기·다른 사람과 방 코드로 연결돼요.',
      init: function () {
        base = normalizeDbUrl(config().databaseURL);
        if (!base) return Promise.reject(new Error('databaseURL이 비어 있어요.'));
        return Promise.resolve();
      },
      getRoom: function (code) { return fetchRoom(code).then(function (r) { return r.room; }); },
      createRoom: function (code, room) {
        return fetchRoom(code).then(function (cur) {
          if (cur.room != null) return { ok: false, error: '이미 같은 코드의 방이 있어요. 다시 만들어 주세요.' };
          return fetch(url(code), {
            method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(room)
          }).then(function (res) {
            if (!res.ok) return { ok: false, error: '방을 만들지 못했어요 (HTTP ' + res.status + '). Firebase 규칙·databaseURL을 확인해 주세요.' };
            return { ok: true };
          });
        }).catch(function (e) {
          return { ok: false, error: 'Firebase에 연결하지 못했어요: ' + e.message };
        });
      },
      updateRoom: function (code, mutator) {
        var attempts = 0;
        function tryOnce() {
          attempts++;
          return fetchRoom(code).then(function (g) {
            var cur = g.room;
            var next;
            try { next = mutator(clone(cur)); } catch (e) { return { ok: false, aborted: true, error: e.message, room: cur }; }
            if (next == null) return { ok: false, aborted: true, room: cur };
            var headers = { 'Content-Type': 'application/json' };
            if (g.etag) headers['If-Match'] = g.etag;
            if (next.__remove) {
              return fetch(url(code), { method: 'DELETE', headers: headers }).then(function () {
                return { ok: true, removed: true, room: null };
              });
            }
            return fetch(url(code), { method: 'PUT', headers: headers, body: JSON.stringify(next) }).then(function (res) {
              if (res.ok) return { ok: true, room: next };
              if (res.status === 412 && attempts < 5) return tryOnce(); // someone else wrote first → re-read & re-apply
              if (res.status === 401 || res.status === 403) return { ok: false, aborted: true, error: 'Firebase 보안 규칙이 쓰기를 막았어요. database.rules.json을 올렸는지 확인해 주세요.' };
              if (res.status >= 500 && attempts < 3) return tryOnce();
              return { ok: false, aborted: true, error: '저장에 실패했어요 (HTTP ' + res.status + ').' };
            });
          });
        }
        return tryOnce().catch(function (e) {
          return { ok: false, aborted: true, error: '네트워크 오류: ' + e.message };
        });
      },
      subscribe: function (code, cb) {
        var closed = false, lastJson = null;
        var deliver = function (room) {
          var j = JSON.stringify(room);
          if (j === lastJson) return;
          lastJson = j;
          try { cb(room); } catch (e) {}
        };
        var es = null;
        try {
          if (typeof EventSource !== 'undefined') {
            es = new EventSource(url(code));
            es.onopen = function () { setStatus('online'); };
            es.onerror = function () { setStatus('reconnecting'); };
            es.onmessage = function (ev) {
              var msg;
              try { msg = JSON.parse(ev.data); } catch (e) { return; }
              if (msg && msg.path === '/') { setStatus('online'); deliver(msg.data == null ? null : msg.data); }
            };
          }
        } catch (e) { es = null; }
        var poll = setInterval(function () {
          if (closed) return;
          fetchRoom(code).then(function (g) { if (!closed) { setStatus('online'); deliver(g.room); } })
            .catch(function () { if (!closed) setStatus('reconnecting'); });
        }, 4000);
        fetchRoom(code).then(function (g) { if (!closed) deliver(g.room); })
          .catch(function () { if (!closed) setStatus('reconnecting'); });
        return function () {
          closed = true; clearInterval(poll);
          if (es) { try { es.close(); } catch (e) {} }
        };
      }
    };
  })();

  /* ================================================================= */
  var adapter = Local;
  var T = {
    mode: 'local', status: 'online', label: Local.label, detail: Local.detail,
    onStatus: function (cb) { statusCb = cb; },
    init: function () {
      var m = detectMode();
      adapter = (m === 'firebase') ? Firebase : Local;
      T.mode = adapter.mode; T.label = adapter.label; T.detail = adapter.detail;
      return adapter.init().then(function () {
        T.status = 'online';
        return { mode: T.mode, label: T.label, detail: T.detail };
      }).catch(function (err) {
        // graceful fallback: never show an error wall — fall back to local demo mode
        adapter = Local;
        T.mode = 'local'; T.label = Local.label; T.detail = 'Firebase 설정에 연결하지 못해 데모 모드로 열었어요 (' + err.message + ')';
        return { mode: T.mode, label: T.label, detail: T.detail, fallback: true };
      });
    },
    getRoom: function (code) { return adapter.getRoom(code); },
    createRoom: function (code, room) { return adapter.createRoom(code, room); },
    updateRoom: function (code, mutator) { return adapter.updateRoom(code, mutator); },
    subscribe: function (code, cb) { return adapter.subscribe(code, cb); }
  };
  root.BHTransport = T;
  if (typeof module !== 'undefined' && module.exports) module.exports = T;
})(typeof window !== 'undefined' ? window : globalThis);
