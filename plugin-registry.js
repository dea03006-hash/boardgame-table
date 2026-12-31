/* =====================================================================
   PLUGIN REGISTRY — BH_PLUGINS (플러그인 레지스트리 · JSON 안전 상태 저장)

   목적
     1) 새 게임 플러그인이 자기 자신(meta · modes · createState · applyAction ·
        projectForPlayer · normalize · nextBotAction · renderView · onAction)을
        BH_PLUGINS.register(plugin) 한 번으로 등록한다.
     2) 등록 시 스키마를 깐깐하게 검증한다 — 필수 필드/메서드가 빠지면
        즉시 명확한 에러를 throw(중복 key 등록도 throw).
     3) Firebase RTDB가 null · 빈 배열([]) · 빈 객체({}) 를 지우고,
        희소 배열을 숫자 키 객체({0:..,2:..})로 돌려주는 문제를 아예 없앤다.
          encodeState(state) -> JSON.stringify(state)  ('문자열' 하나로 저장)
          decodeState(raw)   -> 문자열이면 JSON.parse, 기존 객체면 그대로 반환
                                (100% 하위 호환 — 예전 탭·예전 방 그대로 동작)
        encodeState는 JSON.stringify가 조용히 망가뜨리는 값
          · undefined · NaN · Infinity · 함수/심볼/BigInt · 희소 배열 ·
            순환 참조 · Date/Map/Set 등 비-JSON 객체
        를 문자열로 굳히기 전에 경로와 함께 즉시 throw(또는 onIssue:'warn' 경고).
        (Firebase 금지 키 문자( . / # $ [ ] )·빈 키는 문자열 안에서는 무해하므로
         scanState가 보고만 하고 기본 허용 — opts.strictKeys:true 로 막는다.)
     4) 어댑터 헬퍼: listMeta() · get(key) · filter(opts) · has(key).

   브라우저: window.BH_PLUGINS
   Node    : module.exports (같은 API 객체) — globalThis.BH_PLUGINS에도 붙는다.
   ===================================================================== */
(function (root) {
  'use strict';

  var VERSION = 1;
  var PREFIX = '[BH_PLUGINS] ';
  var KEY_RE = /^[a-z][a-z0-9_]{0,31}$/;
  /* Firebase RTDB 키에 쓸 수 없는 문자 (금지 문자) */
  var FORBIDDEN_KEY_RE = /[.\/#$\[\]]/;

  /* plugin 계약 — 전부 필수 */
  var REQUIRED_METHODS = ['createState', 'applyAction', 'projectForPlayer', 'normalize', 'nextBotAction', 'renderView', 'onAction'];
  var REQUIRED_FIELDS = ['meta', 'modes'];

  var registry = Object.create(null); /* key -> plugin */
  var order = [];                     /* 등록 순서 */

  function isPlainObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }
  function clone(v) {
    if (v === undefined) return undefined;
    return JSON.parse(JSON.stringify(v));
  }
  function hasKey(key) {
    return typeof key === 'string' && Object.prototype.hasOwnProperty.call(registry, key);
  }

  /* =====================================================================
     1. 스키마 검증
     ===================================================================== */
  function collectErrors(plugin) {
    var errs = [];
    if (!isPlainObject(plugin)) {
      errs.push('plugin은 객체여야 해요');
      return errs;
    }
    /* --- meta --- */
    var meta = plugin.meta;
    if (!isPlainObject(meta)) {
      errs.push('meta 객체가 없어요');
    } else {
      if (typeof meta.key !== 'string' || !meta.key.trim()) errs.push('meta.key(문자열)가 없어요');
      else if (!KEY_RE.test(meta.key)) errs.push('meta.key 형식이 잘못됐어요 — 소문자로 시작하는 영소문자·숫자·_ 1~32자여야 해요 ("' + meta.key + '")');
      if (typeof meta.name !== 'string' || !meta.name.trim()) errs.push('meta.name(문자열)이 없어요');
      var min = meta.minP != null ? meta.minP : meta.min;
      var max = meta.maxP != null ? meta.maxP : meta.max;
      if (min != null && (typeof min !== 'number' || !isFinite(min))) errs.push('meta.minP(숫자)가 잘못됐어요');
      if (max != null && (typeof max !== 'number' || !isFinite(max))) errs.push('meta.maxP(숫자)가 잘못됐어요');
      if (typeof min === 'number' && typeof max === 'number' && min > max) errs.push('meta.minP(' + min + ')가 meta.maxP(' + max + ')보다 커요');
    }
    /* --- modes --- */
    var modes = plugin.modes;
    if (!isPlainObject(modes)) {
      errs.push('modes 객체가 없어요');
    } else if (Object.keys(modes).length === 0) {
      errs.push('modes가 비어 있어요 (예: { speed: {...}, classic: {...} })');
    } else {
      var mk = Object.keys(modes);
      for (var mi = 0; mi < mk.length; mi++) {
        if (!isPlainObject(modes[mk[mi]])) { errs.push('modes.' + mk[mi] + ' 설명 객체가 아니에요'); break; }
      }
    }
    /* --- 필수 메서드 --- */
    var missing = [];
    for (var i = 0; i < REQUIRED_METHODS.length; i++) {
      if (typeof plugin[REQUIRED_METHODS[i]] !== 'function') missing.push(REQUIRED_METHODS[i]);
    }
    if (missing.length) errs.push('필수 메서드 누락: ' + missing.join(', '));
    return errs;
  }

  /* 비-throw 진단용: { ok, errors } */
  function validate(plugin) {
    var errs = collectErrors(plugin);
    return { ok: errs.length === 0, errors: errs };
  }

  /* =====================================================================
     2. 등록 · 조회
     ===================================================================== */
  function register(plugin, opts) {
    opts = opts || {};
    var errs = collectErrors(plugin);
    if (errs.length) {
      throw new Error(PREFIX + '플러그인 등록 실패 — ' + errs.join(' / '));
    }
    var key = plugin.meta.key;
    if (hasKey(key) && opts.replace !== true) {
      throw new Error(PREFIX + '이미 등록된 플러그인 key: "' + key + '" (중복 등록 금지 — 교체하려면 register(plugin, { replace: true }))');
    }
    if (hasKey(key) && opts.replace === true) {
      /* 교체: 등록 순서는 유지 */
      registry[key] = plugin;
      return plugin;
    }
    order.push(key);
    registry[key] = plugin;
    return plugin;
  }

  function unregister(key) {
    if (!hasKey(key)) return false;
    delete registry[key];
    var i = order.indexOf(key);
    if (i >= 0) order.splice(i, 1);
    return true;
  }

  /* 테스트·재로딩용 전체 비우기 */
  function clear() {
    for (var i = 0; i < order.length; i++) delete registry[order[i]];
    order.length = 0;
  }

  function get(key) {
    return hasKey(key) ? registry[key] : null;
  }
  function has(key) {
    return hasKey(key);
  }
  function keys() {
    return order.slice();
  }
  function size() {
    return order.length;
  }
  /* 등록된 플러그인 객체 목록(등록 순서) */
  function plugins() {
    return order.map(function (k) { return registry[k]; });
  }

  function metaView(plugin) {
    var m = clone(plugin.meta) || {};
    if (m.modes == null) m.modes = clone(plugin.modes);
    return m;
  }
  /* 등록 순서대로 meta 사본 목록 */
  function listMeta() {
    return order.map(function (k) { return metaView(registry[k]); });
  }

  /* opts: { query, players|people, bots, mode, genre, tag } */
  function filter(opts) {
    opts = opts || {};
    var q = opts.query != null ? String(opts.query).replace(/\s+/g, ' ').trim().toLowerCase() : '';
    var people = opts.players != null ? Number(opts.players) : (opts.people != null ? Number(opts.people) : null);
    if (people != null && !isFinite(people)) people = null;
    var botsOnly = opts.bots === true;
    var mode = opts.mode != null ? String(opts.mode) : null;
    var genre = opts.genre != null ? String(opts.genre) : null;
    var tag = opts.tag != null ? String(opts.tag).toLowerCase() : null;

    return plugins().filter(function (p) {
      var m = p.meta;
      if (people != null) {
        var min = m.minP != null ? m.minP : (m.min != null ? m.min : 1);
        var max = m.maxP != null ? m.maxP : (m.max != null ? m.max : 99);
        if (people < min || people > max) return false;
      }
      if (botsOnly && m.bots !== true) return false;
      if (mode && !Object.prototype.hasOwnProperty.call(p.modes, mode)) return false;
      if (genre != null && m.genre !== genre) return false;
      if (tag != null) {
        var tags = Array.isArray(m.tags) ? m.tags.map(function (t) { return String(t).toLowerCase(); }) : [];
        if (tags.indexOf(tag) < 0) return false;
      }
      if (q) {
        var hay = [m.key, m.name, m.desc, m.intro, m.genre, m.genreName]
          .concat(Array.isArray(m.tags) ? m.tags : []).join(' ').toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    }).map(metaView);
  }

  /* =====================================================================
     3. JSON 안전 저장 헬퍼 — encodeState / decodeState
     ===================================================================== */
  /* state 안에서 JSON.stringify가 조용히 망가뜨릴 값들을 찾아 경로와 함께 돌려준다 */
  function scanState(value) {
    var issues = [];
    var stack = [];
    function walk(v, path) {
      if (issues.length >= 30) return;
      if (v === undefined) { issues.push(path + ': undefined 값'); return; }
      if (v === null) return;
      var t = typeof v;
      if (t === 'number') {
        if (!isFinite(v)) issues.push(path + ': ' + String(v) + ' (NaN/Infinity)');
        return;
      }
      if (t === 'string' || t === 'boolean') return;
      if (t === 'function' || t === 'symbol' || t === 'bigint') {
        issues.push(path + ': 직렬화할 수 없는 ' + t);
        return;
      }
      if (t !== 'object') return;
      var tag = Object.prototype.toString.call(v);
      if (tag !== '[object Object]' && tag !== '[object Array]') {
        issues.push(path + ': JSON이 아닌 객체 ' + tag.slice(8, -1));
        return;
      }
      if (stack.indexOf(v) >= 0) { issues.push(path + ': 순환 참조'); return; }
      stack.push(v);
      if (Array.isArray(v)) {
        for (var i = 0; i < v.length; i++) {
          if (!(i in v)) { issues.push(path + '[' + i + ']: 희소 배열(빈 칸)'); continue; }
          walk(v[i], path + '[' + i + ']');
        }
      } else {
        var ks = Object.keys(v);
        for (var j = 0; j < ks.length; j++) {
          var k = ks[j];
          if (k === '') issues.push(path + ': 빈 키("") [key]');
          else if (FORBIDDEN_KEY_RE.test(k)) issues.push(path + '.' + k + ': 키에 Firebase 금지 문자(. / # $ [ ]) 포함 [key]');
          walk(v[k], path + '.' + k);
        }
      }
      stack.pop();
    }
    try { walk(value, '$'); } catch (e) { issues.push('$: 검사 중 오류 — ' + e.message); }
    return issues;
  }

  /*
     encodeState(state, opts?) -> 문자열
       null · 빈 배열 · 빈 객체도 문자열 안에 그대로 남는다(JSON.stringify).
       RTDB에는 이 문자열 하나만 저장하므로 키 삭제·희소 배열 변환이 영구히 일어나지 않는다.
       JSON.stringify가 조용히 망가뜨리는 값 — undefined · NaN · Infinity · 함수/심볼/BigInt ·
       희소 배열 · Date/Map/Set 등 비-JSON 객체 · 순환 참조 — 이 있으면 경로와 함께 즉시 throw.
       opts.onIssue === 'warn' 이면 콘솔 경고 후 진행(진단용).
       키에 . / # $ [ ] 가 섞여 있어도(state 예: 체스 posCounts의 '.' 포함 키) 문자열 안에
       들어가는 것이라 RTDB 키로는 쓰이지 않으므로 기본은 허용한다.
       opts.strictKeys === true 이면 그런 키도 에러로 처리한다.
  */
  function encodeState(state, opts) {
    opts = opts || {};
    if (state === undefined) throw new Error(PREFIX + 'encodeState: state가 undefined예요');
    if (state === null || typeof state !== 'object') {
      throw new Error(PREFIX + 'encodeState: state는 객체여야 해요 (' + (state === null ? 'null' : typeof state) + ')');
    }
    var issues = scanState(state).filter(function (msg) {
      return opts.strictKeys === true || msg.slice(-6) !== ' [key]';
    });
    if (issues.length) {
      var head = PREFIX + 'encodeState: JSON 안전하지 않은 state — ' +
        issues.slice(0, 5).join(' / ') + (issues.length > 5 ? ' … 외 ' + (issues.length - 5) + '건' : '');
      if (opts.onIssue === 'warn') {
        if (typeof console !== 'undefined' && console.warn) console.warn(head);
      } else {
        throw new Error(head);
      }
    }
    return JSON.stringify(state);
  }

  /*
     decodeState(raw)
       · 문자열이면 JSON.parse (encodeState로 저장한 값)
       · 이미 객체·배열·null·undefined 면 그대로 반환 — 100% 하위 호환
         (플러그인 이전에 저장된 방: room.state === 객체)
  */
  function decodeState(raw) {
    if (typeof raw === 'string') {
      try {
        return JSON.parse(raw);
      } catch (e) {
        throw new Error(PREFIX + 'decodeState: 저장된 state 문자열을 해석할 수 없어요 — ' + e.message);
      }
    }
    return raw;
  }

  /* RTDB에서 읽은 room.state가 encodeState로 저장된 문자열인지 */
  function isEncodedState(raw) {
    return typeof raw === 'string';
  }

  /* =====================================================================
     4. 공개 API
     ===================================================================== */
  var API = {
    VERSION: VERSION,
    REQUIRED_FIELDS: REQUIRED_FIELDS.slice(),
    REQUIRED_METHODS: REQUIRED_METHODS.slice(),
    register: register,
    unregister: unregister,
    clear: clear,
    validate: validate,
    get: get,
    has: has,
    keys: keys,
    size: size,
    plugins: plugins,
    listMeta: listMeta,
    filter: filter,
    encodeState: encodeState,
    decodeState: decodeState,
    isEncodedState: isEncodedState,
    scanState: scanState
  };

  root.BH_PLUGINS = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
