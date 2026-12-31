/* =====================================================================
   RTDB NORMALIZE — Firebase Realtime Database 왕복 복원 (27종 전체)

   Firebase RTDB는 JSON을 저장할 때
     · null 값을 가진 키를 지우고
     · 빈 배열 [] / 빈 객체 {} 를 지우며
     · null이 껴 있어 구멍 난 배열은 배열 대신 {"0":..,"2":..} 객체로 돌려준다.
   그래서 startGame 직후의 room.state를 그대로 RTDB에 올렸다가 다시 읽으면
   viewGame()/projectForPlayer()가 undefined.length·.map 에서 예외를 던져
   "게임 시작을 눌러도 화면이 대기실에 멈춤" 현상이 났다.

   해결: 게임 상태를 쓸 때마다 그 상태의 '모양(shape)'을 room.stateShape에
   함께 저장해 두고, 읽을 때(render·applyAction·nextBotStep) 모양을 보고
   사라진 null·빈 배열·구멍 난 배열을 원래대로 복원한다.
   기존 normalizeGameState(9종: worldtrip·tilemeld·sheriff·topten·adultpack·
   dictator·sheriffbag·boomcat·robo77)는 그대로 먼저 적용한다.
   ===================================================================== */
(function (root) {
  'use strict';
  var BH = root.BH = root.BH || {};

  /* 기존 전용 정규화가 있는 9종 (games4.js + games5.js) */
  var DEDICATED = ['worldtrip', 'tilemeld', 'sheriff', 'topten', 'adultpack', 'dictator', 'sheriffbag', 'boomcat', 'robo77'];
  var baseNormalize = BH.normalizeGameState;

  /* ---------- shape 문법 ----------
     0            : null 슬롯 (없어지면 null 복원)
     1            : 원시값 (없어지면 null 복원)
     {t:'e'}      : 빈 배열/동적 배열 ([] 복원, 원소는 자유)
     {t:'l'}      : 값이 찬 동적 배열 (없어지면 [] 복원, 있으면 구멍만 null로)
     {t:'s', n, e}: 길이 n 고정 슬롯 배열 — null 슬롯이 있어 RTDB가 통째로 지울 수 있음 (e[i]는 슬롯 모양)
     {t:'c', n, e}: 컨테이너(배열·객체) n개짜리 고정 목록 (traps/table/players/rows 등)
     {t:'o', k}   : 객체 — 키별 모양 (객체 자체가 없어졌다면 원래 null이었으므로 null)
  */
  function isObj(v) { return v !== null && typeof v === 'object'; }
  function shapeOf(v) {
    if (v === null || v === undefined) return 0;
    if (Array.isArray(v)) {
      if (!v.length) return { t: 'e' };
      var hasNull = false, hasContainer = false, elems = [];
      for (var i = 0; i < v.length; i++) {
        var x = v[i];
        if (x === null || x === undefined) { hasNull = true; elems.push(0); }
        else if (isObj(x)) { hasContainer = true; elems.push(shapeOf(x)); }
        else elems.push(1);
      }
      if (hasNull) return { t: 's', n: v.length, e: elems };
      if (hasContainer) return { t: 'c', n: v.length, e: elems };
      return { t: 'l' };
    }
    if (isObj(v)) {
      var k = {}, ks = Object.keys(v);
      for (var j = 0; j < ks.length; j++) k[ks[j]] = shapeOf(v[ks[j]]);
      return { t: 'o', k: k };
    }
    return 1;
  }

  /* Firebase가 배열을 숫자 키 객체로 돌려준 경우 정렬해 배열로 */
  function toArr(v) {
    if (Array.isArray(v)) return fillHoles(v.slice());
    if (isObj(v)) {
      var ks = Object.keys(v).filter(function (k) { return /^\d+$/.test(k); });
      ks.sort(function (a, b) { return (+a) - (+b); });
      var a = [];
      for (var i = 0; i < ks.length; i++) a[+ks[i]] = v[ks[i]];
      return fillHoles(a);
    }
    return [];
  }
  function fillHoles(a) {
    for (var i = 0; i < a.length; i++) if (a[i] === undefined) a[i] = null;
    return a;
  }

  function buildObj(sh) {
    var o = {};
    for (var k in sh.k) {
      var ks = sh.k[k];
      if (ks === 0 || ks === 1) o[k] = null;
      else if (ks.t === 'e' || ks.t === 'l') o[k] = [];
      else if (ks.t === 's' || ks.t === 'c') o[k] = heal(undefined, ks);
      else o[k] = null;
    }
    return o;
  }

  function heal(v, sh) {
    if (sh === 0) return v === undefined ? null : v;
    if (sh === 1) return v === undefined ? null : v;
    if (!sh || typeof sh !== 'object') return v;
    if (sh.t === 'e' || sh.t === 'l') return toArr(v);
    if (sh.t === 's' || sh.t === 'c') {
      var a = toArr(v);
      var n = sh.n;
      for (var i = 0; i < n; i++) {
        var es = sh.e[i];
        if (a[i] === undefined || a[i] === null) {
          if (es === 0 || es === 1) a[i] = null;
          else if (es.t === 'e' || es.t === 'l') a[i] = [];
          else if (es.t === 's' || es.t === 'c') a[i] = heal(undefined, es);
          else a[i] = buildObj(es);
        } else if (isObj(es) && isObj(a[i])) {
          if (es.t === 'o') healObj(a[i], es);
          else if (es.t === 's' || es.t === 'c' || es.t === 'e' || es.t === 'l') a[i] = heal(a[i], es);
        }
      }
      if (a.length < n) { for (var j = a.length; j < n; j++) a[j] = null; }
      return fillHoles(a);
    }
    if (sh.t === 'o') {
      if (v === undefined || v === null) return null; /* 객체가 사라졌다 = 원래 null이었다 */
      if (!isObj(v)) return v;
      healObj(v, sh);
      return v;
    }
    return v;
  }
  function healObj(o, sh) {
    var ks = Object.keys(o);
    for (var i = 0; i < ks.length; i++) {
      var key = ks[i], cur = o[key], fsh = sh.k[key];
      if (cur === undefined || cur === null) {
        /* 배열 자리라면 빈/슬롯 배열로 복원, 아니면 null */
        if (cur === null) continue;
        if (fsh && typeof fsh === 'object') {
          if (fsh.t === 'e' || fsh.t === 'l') o[key] = [];
          else if (fsh.t === 's' || fsh.t === 'c') o[key] = heal(undefined, fsh);
          else o[key] = null;
        } else o[key] = null;
        continue;
      }
      if (fsh && typeof fsh === 'object' && isObj(cur)) o[key] = heal(cur, fsh);
    }
    for (var k in sh.k) {
      if (o[k] === undefined) {
        var s2 = sh.k[k];
        if (s2 && typeof s2 === 'object' && (s2.t === 'e' || s2.t === 'l')) o[k] = [];
        else if (s2 && typeof s2 === 'object' && (s2.t === 's' || s2.t === 'c')) o[k] = heal(undefined, s2);
        else o[k] = null;
      }
    }
    return o;
  }

  function clone(o) { return o == null ? null : JSON.parse(JSON.stringify(o)); }

  /* 게임 상태의 모양을 계산해 room에 붙일 수 있게 돌려준다 */
  function shapeOfState(state) { return state ? shapeOf(state) : null; }

  /* Firebase 왕복 후(또는 아무 때나) 상태를 온전하게 복원 */
  function healRoomState(gameKey, state, shape) {
    if (!state) return state;
    /* 독립 플러그인(BH_PLUGINS: games9~25 + 향후 추가분) — 플러그인 전용 normalize 로 복원 */
    if (root.BH_PLUGIN_ADAPTER && root.BH_PLUGIN_ADAPTER.has(gameKey)) return root.BH_PLUGIN_ADAPTER.normalize(gameKey, state);
    /* 38종 신작 6종(games7 5종 + wordpack)은 각 모듈의 전용 normalize가 RTDB 왕복을 복원한다 */
    if (root.BH_G78 && root.BH_G78.isKey(gameKey)) return root.BH_G78.normalize(gameKey, state);
    var s = state;
    if (baseNormalize && DEDICATED.indexOf(gameKey) >= 0) s = baseNormalize(gameKey, s);
    else if (shape) s = heal(clone(s), shape);
    return s;
  }

  /* BH.normalizeGameState 사슬 확장: 전용 정규화 9종은 그대로, 나머지는 상태 그대로 */
  BH.normalizeGameState = function (gameKey, state) {
    if (!state) return state;
    if (baseNormalize) return baseNormalize(gameKey, state);
    return state;
  };
  /* protocol.js가 모든 게임에서 healRoomState를 쓰도록 키 목록도 전체 확장 */
  BH.NORMALIZE_KEYS = (BH.NORMALIZE_KEYS || []).slice();
  BH.shapeOfState = shapeOfState;
  BH.healRoomState = healRoomState;
  BH.healStateShape = heal; /* 테스트용 */
})(typeof window !== 'undefined' ? window : globalThis);
