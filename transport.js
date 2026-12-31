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
  /* SSE 정상 연결 중엔 폴링 OFF. 끊겼을 때만 4s → 8s → 15s 백오프 폴링 (월 10GB 다운로드 절약) */
  var POLL_DELAYS = [4000, 8000, 15000];
  /* 반쪽 SSE 워치독: put/patch(실제 데이터)가 이 시간 동안 없으면 1회 헬스체크 GET (폴링 루프 아님) */
  var SSE_STALE_MS = 60000;
  var botDriver = false;       /* 이 탭이 방장으로 봇을 돌리는 중인가 (백그라운드에서도 폴링 유지) */
  var activeSubs = [];         /* 구독별 wake 훅 — setBotDriver 변경 시 깨운다 */
  function setBotDriver(on) {
    on = !!on;
    if (on === botDriver) return;
    botDriver = on;
    for (var i = 0; i < activeSubs.length; i++) { try { activeSubs[i](); } catch (e) {} }
  }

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
    var localDeliver = {}; /* 쓰기 성공 직후 같은 탭 구독자에게 즉시 반영 */
    var etagMode = true;   /* GET에 X-Firebase-ETag:true 시도 (CORS preflight가 막히면 자동으로 끄고 계속) */
    function url(code) { return base + '/rooms/' + encodeURIComponent(code) + '.json'; }
    function parseText(t) {
      if (t == null) return null;
      t = String(t).trim();
      if (t === '' || t === 'null') return null;
      try { return JSON.parse(t); } catch (e) { return null; }
    }
    /* Firebase RTDB 키는 '.', '#', '$', '/', '[', ']' 와 제어문자를 금지한다(쓰면 HTTP 400).
       체스의 posCounts(FEN 문자열 키: "rnbqkbnr/pppp...")처럼 키에 '/'가 들어가는 상태를
       ~0~6 이스케이프로 안전하게 저장하고, 읽을 때 원래 키로 되돌린다. */
    function escKey(k) {
      return String(k).replace(/~/g, '~0').replace(/\//g, '~1').replace(/\./g, '~2').replace(/#/g, '~3')
        .replace(/\$/g, '~4').replace(/\[/g, '~5').replace(/\]/g, '~6')
        .replace(/[\u0000-\u001f\u007f]/g, function (c) { return '~u' + ('000' + c.charCodeAt(0).toString(16)).slice(-4); });
    }
    function unescKey(k) {
      return String(k).replace(/~u([0-9a-f]{4})/g, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
        .replace(/~([0-6])/g, function (_, n) { return ['~', '/', '.', '#', '$', '[', ']'][+n]; });
    }
    function mapKeys(o, fn) {
      if (Array.isArray(o)) return o.map(function (x) { return (x && typeof x === 'object') ? mapKeys(x, fn) : x; });
      if (o && typeof o === 'object') {
        var out = {};
        Object.keys(o).forEach(function (k) {
          var v = o[k];
          out[fn(k)] = (v && typeof v === 'object') ? mapKeys(v, fn) : v;
        });
        return out;
      }
      return o;
    }
    function encodeRoom(room) { return mapKeys(room, escKey); }
    function decodeRoom(room) { return room == null ? room : mapKeys(room, unescKey); }
    function fetchRaw(code, withEtag) {
      var opts = { cache: 'no-store' };
      if (withEtag) opts.headers = { 'X-Firebase-ETag': 'true' };
      return fetch(url(code), opts);
    }
    function fetchRoom(code) {
      var p = etagMode ? fetchRaw(code, true) : fetchRaw(code, false);
      return p.catch(function (e) {
        if (etagMode) { etagMode = false; return fetchRaw(code, false); }
        throw e;
      }).then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        var etag = res.headers.get('ETag') || null;
        return res.text().then(function (t) { return { room: decodeRoom(parseText(t)), etag: etag }; });
      });
    }
    function pushLocal(code, room) {
      var d = localDeliver[code];
      if (d) { try { d(room); } catch (e) {} }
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
            method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(encodeRoom(room))
          }).then(function (res) {
            if (!res.ok) return { ok: false, error: '방을 만들지 못했어요 (HTTP ' + res.status + '). Firebase 규칙·databaseURL을 확인해 주세요.' };
            pushLocal(code, room);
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
            if (next == null) {
              /* 412/5xx 재시도 후 mutator가 거부된 경우: 먼저 쓴 쪽이 이미 반영했을 수 있으므로
                 현재 방을 구독자에게 밀어 넣어 화면을 최신 상태로 맞춘다. */
              if (attempts > 1) pushLocal(code, cur);
              return { ok: false, aborted: true, room: cur };
            }
            var headers = { 'Content-Type': 'application/json' };
            if (g.etag) headers['If-Match'] = g.etag;
            if (next.__remove) {
              return fetch(url(code), { method: 'DELETE', headers: headers }).then(function (res) {
                if (res.ok) return { ok: true, removed: true, room: null };
                if (res.status === 412 && attempts < 5) return tryOnce();   /* 다른 쓰기와 경합 → 다시 읽고 재시도 */
                if (res.status === 401 || res.status === 403) return { ok: false, aborted: true, error: 'Firebase 보안 규칙이 삭제를 막았어요. database.rules.json을 올렸는지 확인해 주세요.' };
                if (res.status >= 500 && attempts < 3) return tryOnce();
                return { ok: false, aborted: true, error: '방을 삭제하지 못했어요 (HTTP ' + res.status + ').' };
              });
            }
            return fetch(url(code), { method: 'PUT', headers: headers, body: JSON.stringify(encodeRoom(next)) }).then(function (res) {
              if (res.ok) { pushLocal(code, next); return { ok: true, room: next }; }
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
        var closed = false, lastJson = null, lastRev = null, inflight = false;
        /* inflight 중 들어온 갱신 요청은 버리지 않고 pendingRefresh 에 적어 두었다가 GET 완료 직후 반드시 1회 재실행한다
           (SSE patch 는 30ms 디바운스 뒤 refresh 를 부르는데, 그 순간 기존 GET 이 진행 중이면 예약이 통째로 사라지던 유실 버그) */
        var pendingRefresh = false, pendingForce = false;
        var sseReady = false;      /* EventSource 정상(open 수신 또는 put/patch/keep-alive 수신) → 폴링 중지 */
        var sseSuspect = false;    /* 반쪽 SSE(keep-alive 만 오고 새 데이터 없음) 판정 → keep-alive 로 폴링을 다시 끄지 않는다 */
        var lastDataAt = Date.now(), staleTimer = null, staleDueAt = 0;
        var pollTimer = null, pollStep = 0, paused = false;
        /* Firestore/Firebase RTDB REST 스트림은 event: put / patch / keep-alive / cancel 이름 있는 이벤트로 보낸다.
           lastJson은 콜백이 성공한 뒤에만 갱신해, 콜백 예외가 한 번 나도 다음 갱신에 다시 시도하게 한다.
           rev는 단조 증가 — 늦게 도착한 폴링/초기 GET이 이미 반영한 최신 rev보다 작으면 무시한다. (구독은 방 코드별이라 코드가 바뀌면 새로 시작) */
        var deliver = function (room) {
          if (room && typeof room.rev === 'number' && lastRev != null && room.rev < lastRev) return;
          var j = JSON.stringify(room);
          if (j === lastJson) return;
          try {
            cb(room);
            lastJson = j;
            if (room && typeof room.rev === 'number') lastRev = room.rev;
          } catch (e) {
            try { if (root.console && console.error) console.error('[BHTransport] room callback error:', e); } catch (e0) {}
          }
        };
        localDeliver[code] = deliver;
        var hiddenNow = function () {
          try { return !!(root.document && root.document.visibilityState === 'hidden'); } catch (e) { return false; }
        };
        var shouldPause = function () { return hiddenNow() && !botDriver; };
        var staleMs = function () { return (T && typeof T._sseStaleMs === 'number' && T._sseStaleMs > 0) ? T._sseStaleMs : SSE_STALE_MS; };
        var finishRefresh = function (probe) {
          if (closed) return;
          /* 헬스체크(probe) 중 조회가 실패했거나 반쪽 SSE로 판정됐으면 sseReady=false 상태 → 폴링 재개 */
          if (probe && !sseReady) schedulePoll();
          if (pendingRefresh) {
            var f = pendingForce;
            pendingRefresh = false; pendingForce = false;
            refresh(f);
          }
        };
        /* force=true : 이벤트(SSE patch·cancel·화면 복귀)에 의한 1회 동기화 — 백그라운드여도 실행 가능하나 폴링은 아님
           probe=true : 반쪽 SSE 워치독의 가벼운 헬스체크 1회 GET (연속 폴링 아님) */
        var refresh = function (force, probe) {
          if (closed) return;
          if (inflight) { pendingRefresh = true; if (force) pendingForce = true; return; }
          if (!force && shouldPause()) return;
          inflight = true;
          fetchRoom(code).then(function (g) {
            inflight = false;
            if (closed) return;
            setStatus('online');
            var prevRev = lastRev;
            deliver(g.room);
            lastDataAt = Date.now();
            if (probe && lastRev != null && prevRev != null && lastRev > prevRev) {
              /* put/patch 없이 rev 가 앞서 있었다 = 스트림이 살아 있는 척하면서 새 데이터를 흘리지 않았다(반쪽 SSE) → 폴링 재개 */
              sseSuspect = true; sseReady = false; pollStep = 0; schedulePoll();
            }
            finishRefresh(probe);
          }, function () {
            inflight = false;
            if (closed) return;
            setStatus('reconnecting');
            if (probe) { sseSuspect = true; sseReady = false; stopStaleWatch(); pollStep = 0; }
            finishRefresh(probe);
          });
        };
        var stopStaleWatch = function () { if (staleTimer) { clearTimeout(staleTimer); staleTimer = null; } staleDueAt = 0; };
        var armStaleWatch = function () {
          if (closed || !sseReady) return;
          var due = lastDataAt + staleMs();
          if (staleTimer) {
            if (staleDueAt && staleDueAt <= due + 5) return;   /* 이미 같은(또는 더 이른) 시각에 예약돼 있다 */
            clearTimeout(staleTimer); staleTimer = null;
          }
          var wait = Math.max(10, due - Date.now());
          staleDueAt = due;
          staleTimer = setTimeout(function () {
            staleTimer = null; staleDueAt = 0;
            if (closed || !sseReady) return;
            if (Date.now() - lastDataAt < staleMs()) { armStaleWatch(); return; }
            if (shouldPause()) { lastDataAt = Date.now(); armStaleWatch(); return; }  /* 화면 숨김 중엔 헬스체크도 쉰다 */
            lastDataAt = Date.now();
            refresh(true, true);
            armStaleWatch();
          }, wait);
        };
        var refreshTimer = null;
        var scheduleRefresh = function () {
          if (closed || refreshTimer) return;
          refreshTimer = setTimeout(function () { refreshTimer = null; refresh(true); }, 30);
        };
        var stopPoll = function () { if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; } };
        var schedulePoll = function () {
          if (closed || pollTimer || sseReady) return;
          if (shouldPause()) { paused = true; return; }
          var delays = (T._pollDelays && T._pollDelays.length) ? T._pollDelays : POLL_DELAYS;
          var d = delays[Math.min(pollStep, delays.length - 1)];
          pollTimer = setTimeout(function () {
            pollTimer = null;
            if (closed || sseReady) return;
            if (shouldPause()) { paused = true; return; }
            refresh(false);
            pollStep = Math.min(pollStep + 1, delays.length - 1);
            schedulePoll();
          }, d);
        };
        var markSseUp = function () {
          sseReady = true; pollStep = 0; paused = false; stopPoll(); setStatus('online');
          armStaleWatch();
        };
        var markSseDown = function () {
          sseReady = false; stopStaleWatch(); setStatus('reconnecting'); schedulePoll();
        };
        var onVis = function () {
          if (closed) return;
          if (hiddenNow()) {
            /* 화면 숨김: 봇을 돌리는 방장 탭이 아니면 폴링 일시정지 (SSE 연결은 유지) */
            if (!botDriver) { stopPoll(); paused = true; }
          } else {
            paused = false;
            refresh(true);                 /* 화면 복귀 시 즉시 1회 동기화 */
            if (sseReady) stopPoll(); else { pollStep = 0; schedulePoll(); }
          }
        };
        var wake = function () {
          if (closed) return;
          if (hiddenNow() && !botDriver) { stopPoll(); paused = true; return; }
          paused = false;
          if (!sseReady) schedulePoll();
        };
        activeSubs.push(wake);
        var es = null;
        try {
          if (typeof EventSource !== 'undefined') {
            es = new EventSource(url(code));
            es.onopen = function () { sseSuspect = false; lastDataAt = Date.now(); markSseUp(); };
            es.onerror = function () { markSseDown(); };
            var onStream = function (ev) {
              var msg;
              try { msg = JSON.parse(ev.data); } catch (e) { return; }
              if (!msg) return;
              /* 실제 데이터(put/patch) 도착 = 스트림이 살아 있다는 증거 → 워치독 시계 리셋 + 반쪽 의심 해제 */
              sseSuspect = false; lastDataAt = Date.now();
              if (!sseReady) markSseUp(); else { setStatus('online'); armStaleWatch(); }
              if (msg.path === '/') deliver(msg.data == null ? null : decodeRoom(msg.data));
              else scheduleRefresh(); /* patch: 부분 갱신 → 즉시 다시 읽어 전체 반영 */
            };
            if (es.addEventListener) {
              es.addEventListener('put', onStream);
              es.addEventListener('patch', onStream);
              /* keep-alive 는 데이터가 아니다 — 반쪽 SSE로 판정된 뒤에는 이것만으로 폴링을 다시 끄지 않고,
                 put/patch 가 실제로 도착해야만 정상으로 되돌린다. */
              es.addEventListener('keep-alive', function () { if (!sseSuspect) markSseUp(); });
              es.addEventListener('cancel', function () { sseReady = false; stopStaleWatch(); refresh(true); schedulePoll(); });
            }
            es.onmessage = onStream; /* 이름 없는 메시지 구현도 대비 */
          }
        } catch (e) { es = null; }
        if (root.document && root.document.addEventListener) root.document.addEventListener('visibilitychange', onVis);
        /* SSE가 끊겼을 때만 도는 백오프 폴링. SSE가 정상(open/keep-alive/put)이면 schedulePoll은 아무것도 하지 않는다. */
        schedulePoll();
        refresh(true);
        return function () {
          closed = true; stopPoll(); stopStaleWatch();
          var ai = activeSubs.indexOf(wake); if (ai >= 0) activeSubs.splice(ai, 1);
          if (root.document && root.document.removeEventListener) root.document.removeEventListener('visibilitychange', onVis);
          if (refreshTimer) clearTimeout(refreshTimer);
          if (localDeliver[code] === deliver) delete localDeliver[code];
          if (es) { try { es.close(); } catch (e) {} }
        };
      }
    };
  })();

  /* ================================================================= */
  var adapter = Local;
  var T = {
    mode: 'local', status: 'online', label: Local.label, detail: Local.detail,
    _pollDelays: POLL_DELAYS,
    _sseStaleMs: SSE_STALE_MS,
    setBotDriver: setBotDriver,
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
