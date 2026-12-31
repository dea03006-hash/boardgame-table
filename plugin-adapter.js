/* =====================================================================
   PLUGIN ADAPTER — BH_PLUGIN_ADAPTER
   BH_PLUGINS(games9~games25 ... 그리고 앞으로 추가되는 모든 독립 플러그인)을
   기존 허브 코어(protocol.js · catalog.js · modes.js · rtdb-normalize.js ·
   engine.js · app.js)에 "완전 동적"으로 연결하는 공용 어댑터 1개.

   · 등록된 플러그인을 이름으로 하드코딩하지 않는다 — 모든 목록은
     BH_PLUGINS.keys()/plugins() 를 실행 시점에 순회해서 만든다.
     따라서 index.html 에 games26_everdell.js <script> 한 줄만 추가하면
     카탈로그·모드·프로토콜·봇·상태복원·화면에 자동으로 편입된다.
   · 기존 games1~8_word(38종)에는 전혀 관여하지 않는다(해당 key는 has()=false).
   · 브라우저: window.BH_PLUGIN_ADAPTER / Node: module.exports
   ===================================================================== */
(function (root) {
  'use strict';

  var GENRE_NAMES = {
    bluff: '블러핑·심리',
    deduce: '추리·파티',
    strategy: '전략·카드',
    board: '보드·주사위'
  };
  /* 플러그인 고유 장르 → 허브 카탈로그의 4개 장르(칩 필터)로 매핑 */
  var GENRE_MAP = {
    bluff: 'bluff',
    deduce: 'deduce', social: 'deduce', party: 'deduce', coop: 'deduce', team: 'deduce', word: 'deduce', quiz: 'deduce',
    strategy: 'strategy', card: 'strategy', push: 'strategy', duel: 'strategy', deck: 'strategy', deckbuilding: 'strategy',
    engine: 'strategy', route: 'strategy', trade: 'strategy', draft: 'strategy', shedding: 'strategy', trick: 'strategy',
    abstract: 'board', dice: 'board', tile: 'board', board: 'board'
  };

  function registry() { return root.BH_PLUGINS || null; }
  function hasPlugins() { var R = registry(); return !!(R && typeof R.has === 'function'); }
  /* games78 이 자체 어댑터(BH_G78)로 처리하는 기존 38종 6게임은 BH_PLUGINS에도 등록되지만
     이 어댑터가 가로채면 안 된다(기존 동작 100% 보존). has()/keys()/plugins() 에서 제외. */
  function isLegacy78(key) {
    return !!(root.BH_G78 && typeof root.BH_G78.isKey === 'function' && root.BH_G78.isKey(key));
  }

  function has(key) { return hasPlugins() && registry().has(key) && !isLegacy78(key); }
  function get(key) { return has(key) ? registry().get(key) : null; }
  function keys() { return hasPlugins() ? registry().keys().filter(function (k) { return !isLegacy78(k); }) : []; }
  function plugins() {
    if (!hasPlugins()) return [];
    var R = registry();
    return keys().map(function (k) { return R.get(k); }).filter(Boolean);
  }
  function count() { return keys().length; }

  /* meta.name 이 이모지+공백으로 시작하면 표시용으로 떼어 낸다 (emoji 필드와 중복 방지) */
  function displayName(meta) {
    var nm = String((meta && meta.name) || (meta && meta.key) || '');
    var sp = nm.indexOf(' ');
    if (sp > 0 && sp <= 3) {
      var head = nm.slice(0, sp);
      if (!/[가-힣A-Za-z0-9]/.test(head)) nm = nm.slice(sp + 1);
    }
    return nm.trim() || String((meta && meta.key) || '');
  }
  function minOf(meta) { return meta.minP != null ? meta.minP : (meta.min != null ? meta.min : 1); }
  function maxOf(meta) { return meta.maxP != null ? meta.maxP : (meta.max != null ? meta.max : 10); }
  function botTargetOf(meta) { return meta.botTarget != null ? meta.botTarget : minOf(meta); }
  function botsOf(meta, plugin) {
    if (meta.bots === false) return false;
    return !!(plugin && typeof plugin.nextBotAction === 'function');
  }
  function genreOf(meta) {
    var g = String((meta && meta.genre) || '').toLowerCase();
    return GENRE_MAP[g] || 'strategy';
  }
  function genreNameOf(meta) { return GENRE_NAMES[genreOf(meta)] || '전략·카드'; }

  function catalogEntry(key) {
    var p = get(key); if (!p) return null;
    var m = p.meta || {};
    var nm = displayName(m);
    var tags = (Array.isArray(m.tags) ? m.tags.slice() : []).concat([nm, key]);
    return {
      key: key, name: nm, emoji: m.emoji || '🎲',
      min: minOf(m), max: maxOf(m), bots: botsOf(m, p),
      minutes: m.minutes != null ? m.minutes : 15,
      genre: genreOf(m), genreName: genreNameOf(m),
      isNew: m.isNew !== false,
      intro: m.intro || m.desc || nm,
      desc: m.desc || m.intro || '',
      tags: tags,
      _plugin: true
    };
  }
  function catalogEntries() {
    var out = [];
    var ks = keys();
    for (var i = 0; i < ks.length; i++) {
      var e = catalogEntry(ks[i]);
      if (e) out.push(e);
    }
    return out;
  }
  /* catalog.js: GAMES 배열에 플러그인 메타를 덧붙인다 */
  function extendCatalog(GAMES) {
    if (!Array.isArray(GAMES)) return GAMES;
    var have = {};
    for (var j = 0; j < GAMES.length; j++) if (GAMES[j] && GAMES[j].key) have[GAMES[j].key] = true;
    var es = catalogEntries();
    for (var i = 0; i < es.length; i++) if (!have[es[i].key]) GAMES.push(es[i]);
    return GAMES;
  }

  /* protocol.js: GAMES 레지스트리 확장 */
  function protocolEntry(key) {
    var p = get(key); if (!p) return null;
    var m = p.meta || {};
    return { name: displayName(m), min: minOf(m), max: maxOf(m), bots: botsOf(m, p), botTarget: botTargetOf(m) };
  }
  function extendProtocolGames(GAMES) {
    if (!GAMES) return GAMES;
    var ks = keys();
    for (var i = 0; i < ks.length; i++) {
      if (GAMES[ks[i]]) continue;
      var e = protocolEntry(ks[i]);
      if (e) GAMES[ks[i]] = e;
    }
    return GAMES;
  }
  function modeDefaults() {
    var out = {}, ks = keys();
    for (var i = 0; i < ks.length; i++) {
      var p = get(ks[i]); var dm = p && p.meta && p.meta.defaultMode;
      out[ks[i]] = (dm === 'classic' || dm === 'speed') ? dm : 'speed';
    }
    return out;
  }
  function modeInfo(key) {
    var p = get(key); if (!p) return null;
    var ms = (p.meta && p.meta.modes) || p.modes || {};
    function txt(m) { if (!m) return ''; if (typeof m === 'string') return m; return String(m.desc || m.name || ''); }
    return { speed: txt(ms.speed), classic: txt(ms.classic) };
  }
  function gameInfoMap() {
    var out = {}, ks = keys();
    for (var i = 0; i < ks.length; i++) {
      var p = get(ks[i]), m = p.meta || {};
      out[ks[i]] = {
        name: displayName(m), emoji: m.emoji || '🎲',
        tag: minOf(m) + '~' + maxOf(m) + '인',
        desc: m.desc || m.intro || ''
      };
    }
    return out;
  }
  function modeLabel(key, mode) {
    var p = get(key); if (!p) return '';
    var ms = (p.meta && p.meta.modes) || p.modes || {};
    var m = ms[mode || 'speed'];
    return (m && (m.emoji || '') + ' ' + (m.name || '')) || '';
  }

  /* ---------------- 상태 생성 · 정보 추출 ---------------- */
  function createState(key, cfg, rng) {
    var p = get(key); if (!p) throw new Error('BH_PLUGIN_ADAPTER: unknown plugin key ' + key);
    cfg = cfg || {};
    var m = p.meta || {};
    var names = Array.isArray(cfg.names) ? cfg.names.slice() : [];
    var bots = Array.isArray(cfg.bots) ? cfg.bots.slice() : [];
    var n = cfg.players != null ? Number(cfg.players) : (names.length || Math.max(minOf(m), botTargetOf(m)));
    if (!(n >= 1)) n = Math.max(1, minOf(m));
    var pls = [];
    for (var i = 0; i < n; i++) {
      pls.push({ name: String(names[i] || ('플레이어' + (i + 1))).slice(0, 12), bot: !!bots[i] });
    }
    var gm = (cfg.gameMode === 'classic' || cfg.mode === 'classic') ? 'classic' : 'speed';
    var setup = { mode: gm, gameMode: gm, names: pls.map(function (x) { return x.name; }), bots: pls.map(function (x) { return x.bot; }) };
    if (cfg.setup && typeof cfg.setup === 'object') for (var k in cfg.setup) if (Object.prototype.hasOwnProperty.call(cfg.setup, k)) setup[k] = cfg.setup[k];
    return p.createState(pls, setup, typeof rng === 'function' ? rng : Math.random);
  }
  function stateInfo(key, st) {
    st = st || {};
    var p = get(key), m = (p && p.meta) || {};
    var arr = Array.isArray(st.players) ? st.players : null;
    var n = st.n != null ? Number(st.n) : (arr ? arr.length : 0);
    if (!(n >= 0)) n = 0;
    var names = [], bots = [], i;
    var srcNames = Array.isArray(st.names) ? st.names : null;
    var srcBots = Array.isArray(st.bots) ? st.bots : (Array.isArray(st.isBot) ? st.isBot : null);
    for (i = 0; i < n; i++) {
      var nm = (srcNames && srcNames[i]) || (arr && arr[i] && arr[i].name) || ('플레이어' + (i + 1));
      names.push(String(nm));
      var bt = srcBots ? !!srcBots[i] : !!(arr && arr[i] && arr[i].bot);
      bots.push(bt);
    }
    return { n: n, names: names, bots: bots };
  }

  /* ---------------- 액션 · 봇 · 투영 · 복원 ---------------- */
  function applyAction(key, state, seat, action, rng) {
    var p = get(key); if (!p) return { ok: false, error: '알 수 없는 게임이에요.' };
    var r = p.applyAction(state, seat, action, typeof rng === 'function' ? rng : Math.random);
    if (!r || !r.ok) return { ok: false, error: (r && r.error) || '할 수 없는 동작이에요.', state: (r && r.state) || state };
    if (r.state === undefined || r.state === null) return { ok: false, error: '상태가 없어요.', state: state };
    return { ok: true, state: r.state };
  }
  function projectForPlayer(key, state, seat) {
    var p = get(key); if (!p) return null;
    var s = p.projectForPlayer(state, seat);
    if (s && typeof s === 'object' && s.viewer === undefined) s.viewer = seat;
    return s;
  }
  function normalize(key, state) {
    var p = get(key);
    if (!p || !state) return state;
    try { return p.normalize(state) || state; } catch (e) { return state; }
  }
  function onActionOk(key, state, seat, action) {
    var p = get(key); if (!p) return false;
    try {
      var r = p.onAction ? p.onAction(state, seat, action) : p.applyAction(state, seat, action, function () { return 0.5; });
      if (r && typeof r.ok === 'boolean') return r.ok;
      return !!(r && r.state);
    } catch (e) { return false; }
  }
  /* 이 좌석이 지금 조작해야 하는 좌석. 기본은 자기 좌석이고, 브리지처럼 더미를 대신 내는 룰이 있는
     플러그인은 actionSeat(state, seat) 로 다른 좌석(더미)을 돌려줄 수 있다(기존 봇 동작은 그대로 유지). */
  function actionSeat(key, state, seat) {
    var p = get(key); if (!p || typeof p.actionSeat !== 'function') return seat;
    try {
      var s = p.actionSeat(state, seat);
      return (typeof s === 'number' && s >= 0) ? s : seat;
    } catch (e) { return seat; }
  }
  function seeded(seed) {
    var s = (seed >>> 0) || 1;
    return function () { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  }
  /* 봇 드라이버: seatBotFn(i) 이 true 인 좌석 중 지금 행동할 수 있는 좌석의 유효한 액션 하나 */
  function nextBotStep(key, state, seatBotFn) {
    var p = get(key); if (!p || !state) return null;
    if (state.over || state.phase === 'over') return null;
    var info = stateInfo(key, state), n = info.n;
    for (var seat = 0; seat < n; seat++) {
      var isB = false;
      try { isB = !!(seatBotFn && seatBotFn(seat)); } catch (e) { isB = false; }
      if (!isB) continue;
      for (var t = 0; t < 6; t++) {
        var a = null;
        try { a = p.nextBotAction(state, seat, t === 0 ? Math.random : seeded(1009 + seat * 131 + t * 17)); } catch (e) { a = null; }
        if (!a) { if (t === 0) break; continue; }
        if (onActionOk(key, state, seat, a)) return { seat: seat, action: a };
      }
    }
    return null;
  }
  /* games9 처럼 legalActions(state, seat) 를 제공하는 플러그인의 액션 템플릿 */
  function legalTemplates(key, state, seat) {
    var p = get(key); if (!p || typeof p.legalActions !== 'function') return null;
    try {
      var a = p.legalActions(state, seat);
      return Array.isArray(a) ? a : [];
    } catch (e) { return []; }
  }
  /* 봇 추천이 하나뿐이거나 우선순위 첫 매치만 돌려주는 게임(카탄 등)에서도 사람이 원할 때 턴을 넘길 수 있도록
     합법일 때만 후보 버튼에 덧붙이는 탈출 액션 */
  var ESCAPE_ACTIONS = [{ type: 'endTurn' }, { type: 'pass' }, { type: 'stop' }];
  /* 렌더마다 41회 applyAction(딥클론)을 반복하지 않도록 상태 키로 suggestActions 결과를 캐시한다.
     키 = plugin + seat + maxN + rev/seq + turn + phase + viewer + 상태 JSON 지문(내용이 바뀌면 키도 바뀐다). */
  var _sugCache = { map: {}, keys: [] };
  var SUG_CACHE_MAX = 8;
  function sugCacheKey(key, state, seat, maxN) {
    var js = '';
    try { js = JSON.stringify(state) || ''; } catch (e) { js = ''; }
    var h = 5381;
    for (var i = 0; i < js.length; i++) h = (((h << 5) + h) ^ js.charCodeAt(i)) >>> 0;
    return key + '|' + seat + '|' + maxN + '|' +
      (state.rev != null ? state.rev : '') + '|' + (state.seq != null ? state.seq : '') + '|' +
      (state.turn != null ? state.turn : '') + '|' + (state.phase || '') + '|' +
      (state.viewer != null ? state.viewer : '') + '|' + js.length + '|' + h;
  }
  function suggestCacheClear() { _sugCache.map = {}; _sugCache.keys = []; }

  /* 범용 제안 액션: nextBotAction 을 여러 시드로 호출해 서로 다른 유효 액션을 모은다.
     (모든 플러그인이 봇 AI 를 갖고 있으므로 62종 전부에서 원클릭 합법 액션을 얻는다) */
  function suggestActions(key, state, seat, maxN) {
    var p = get(key); if (!p || !state) return [];
    maxN = maxN || 10;
    if (state.over || state.phase === 'over') return [];
    var ck = sugCacheKey(key, state, seat, maxN);
    var cached = _sugCache.map[ck];
    if (cached) return cached.slice();
    var actSeat = actionSeat(key, state, seat);
    var out = [], seen = {};
    function tryOne(rng) {
      if (out.length >= maxN) return;
      var a = null;
      try { a = p.nextBotAction(state, actSeat, rng); } catch (e) { a = null; }
      if (!a || typeof a !== 'object') return;
      var k; try { k = JSON.stringify(a); } catch (e) { return; }
      if (seen[k]) return;
      if (!onActionOk(key, state, seat, a)) return;
      seen[k] = 1; out.push(a);
    }
    tryOne(Math.random);
    for (var s = 1; s <= 40 && out.length < maxN; s++) tryOne(seeded(s * 7919 + 13));
    for (var e = 0; e < ESCAPE_ACTIONS.length; e++) {
      var ea = ESCAPE_ACTIONS[e];
      var ek = JSON.stringify(ea);
      if (seen[ek]) continue;
      if (!onActionOk(key, state, seat, ea)) continue;
      seen[ek] = 1; out.push(ea);
    }
    _sugCache.map[ck] = out.slice();
    _sugCache.keys.push(ck);
    while (_sugCache.keys.length > SUG_CACHE_MAX) delete _sugCache.map[_sugCache.keys.shift()];
    return out.slice();
  }

  var API = {
    VERSION: 1,
    GENRE_NAMES: GENRE_NAMES,
    has: has, get: get, keys: keys, plugins: plugins, count: count,
    displayName: displayName, minOf: minOf, maxOf: maxOf, botTargetOf: botTargetOf,
    genreOf: genreOf, genreNameOf: genreNameOf,
    catalogEntry: catalogEntry, catalogEntries: catalogEntries, extendCatalog: extendCatalog,
    protocolEntry: protocolEntry, extendProtocolGames: extendProtocolGames,
    modeDefaults: modeDefaults, modeInfo: modeInfo, modeLabel: modeLabel, gameInfoMap: gameInfoMap,
    createState: createState, stateInfo: stateInfo,
    applyAction: applyAction, projectForPlayer: projectForPlayer, normalize: normalize,
    onActionOk: onActionOk, nextBotStep: nextBotStep, actionSeat: actionSeat,
    legalTemplates: legalTemplates, suggestActions: suggestActions, suggestCacheClear: suggestCacheClear, seeded: seeded
  };
  root.BH_PLUGIN_ADAPTER = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
