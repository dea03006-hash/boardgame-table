/* =====================================================================
   GAMES78 ADAPTER — 5차B games7.js (5종) + 5차C games8_word.js (1종·20모드)
   를 공용 프로토콜(BH_ROOM) · 뷰 투영(BH.projectForPlayer) · RTDB 복원
   (BH.healRoomState) · 플러그인 레지스트리(BH_PLUGINS)에 연결하는 얇은 어댑터.

   · 게임 키 6종: holdem · avalon · mafia · insider · themind · wordpack  (총 38종)
   · 공용 파일(app.js·protocol.js)의 분기는 이 어댑터의 isKey(key) 하나로 모은다.
   · 브라우저: window.BH_G78 / Node: module.exports (globalThis.BH_G78)
   ===================================================================== */
(function (root) {
  'use strict';

  var G7 = root.BH_GAMES7;
  var WP = root.BH_GAMES8_WORD;
  if (!G7 && typeof require === 'function') { try { G7 = require('./games7.js'); } catch (e) { G7 = null; } }
  if (!WP && typeof require === 'function') { try { WP = require('./games8_word.js'); } catch (e) { WP = null; } }

  var KEYS = ['holdem', 'avalon', 'mafia', 'insider', 'themind', 'wordpack'];
  var KEY_SET = {};
  for (var _i = 0; _i < KEYS.length; _i++) KEY_SET[KEYS[_i]] = true;

  function isKey(k) { return !!KEY_SET[k]; }
  function metaOf(key) {
    if (key === 'wordpack') return WP ? WP.meta : null;
    return G7 ? G7.meta[key] : null;
  }

  /* 모듈 상태 → 방 좌석 정보 (wordpack은 n/names/isBot 대신 players[]를 쓴다) */
  function stateInfo(key, st) {
    if (!st) return { n: 0, names: [], bots: [] };
    if (key === 'wordpack') {
      var pl = st.players || [];
      return {
        n: pl.length,
        names: pl.map(function (p) { return p.name; }),
        bots: pl.map(function (p) { return !!p.bot; })
      };
    }
    return {
      n: st.n,
      names: (st.names || []).slice(),
      bots: (st.isBot || []).map(function (b) { return !!b; })
    };
  }

  /* setup: { names:[], bots:[], gameMode:'speed'|'classic', subMode:'random'|id, rng } */
  function createState(key, setup) {
    setup = setup || {};
    var names = setup.names || [];
    var bots = setup.bots || [];
    var mode = setup.gameMode === 'classic' ? 'classic' : 'speed';
    if (key === 'wordpack') {
      var players = names.map(function (nm, i) { return { name: nm, bot: !!bots[i] }; });
      return WP.createState(players, { subMode: setup.subMode || 'random', gameMode: mode }, setup.rng);
    }
    var ps = names.map(function (nm, i) { return { name: nm, isBot: !!bots[i] }; });
    return G7.createState(key, ps, { mode: mode }, setup.rng);
  }

  function applyAction(key, state, seat, action, rng) {
    if (key === 'wordpack') return WP.applyAction(state, seat, action, rng);
    return G7.applyAction(key, state, seat, action, rng);
  }

  function projectForPlayer(key, state, seat) {
    if (key === 'wordpack') return WP.projectForPlayer(state, seat);
    return G7.projectForPlayer(key, state, seat);
  }

  function normalize(key, state) {
    if (!state) return state;
    if (key === 'wordpack') return WP.normalize(state);
    return G7.normalize(key, state);
  }

  /* 봇 좌석(seatBot(i) === true) 중 지금 행동할 좌석을 찾아 { seat, action } 반환 */
  function nextBotStep(key, state, seatBot, rng) {
    if (!state) return null;
    if (state.over) return null;
    if (key === 'wordpack' && state.phase === 'over') return null;
    var n = stateInfo(key, state).n;
    for (var s = 0; s < n; s++) {
      if (seatBot && !seatBot(s)) continue;
      var a = key === 'wordpack' ? WP.nextBotAction(state, s, rng) : G7.nextBotAction(key, state, s, rng);
      if (a) return { seat: s, action: a };
    }
    return null;
  }

  /* wordpack 서브모드 카탈로그 (라운드별 random은 q.mode로 실제 모드 확인) */
  function subModes() { return (WP && WP.subModes) ? WP.subModes : []; }
  function subModeOf(id) {
    var list = subModes();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function subModeIds() { return (WP && WP.SUBIDS) ? WP.SUBIDS.slice() : []; }

  var API = {
    KEYS: KEYS.slice(),
    isKey: isKey,
    meta: metaOf,
    stateInfo: stateInfo,
    createState: createState,
    applyAction: applyAction,
    projectForPlayer: projectForPlayer,
    normalize: normalize,
    nextBotStep: nextBotStep,
    subModes: subModes,
    subModeOf: subModeOf,
    subModeIds: subModeIds
  };

  /* ---- BH.projectForPlayer 사슬 확장 (engine→games2…games6 뒤에 로드) ---- */
  if (root.BH && typeof root.BH.projectForPlayer === 'function') {
    var baseProject = root.BH.projectForPlayer;
    root.BH.projectForPlayer = function (gameKey, state, seat) {
      if (!state) return null;
      if (!isKey(gameKey)) return baseProject(gameKey, state, seat);
      if (typeof seat !== 'number' || isNaN(seat)) seat = -1;
      var pj = projectForPlayer(gameKey, state, seat);
      if (pj) pj.viewer = seat;
      return pj;
    };
  }

  /* ---- BH_PLUGINS 등록 (플러그인 계약: meta·modes·7개 메서드) ---- */
  if (root.BH_PLUGINS && typeof root.BH_PLUGINS.register === 'function') {
    KEYS.forEach(function (key) {
      var m = metaOf(key);
      if (!m) return;
      try {
        root.BH_PLUGINS.register({
          meta: {
            key: key, name: m.name, emoji: m.emoji, genre: m.genre, genreName: m.genreName,
            minP: m.minP != null ? m.minP : m.min, maxP: m.maxP != null ? m.maxP : m.max,
            bots: !!m.bots, botTarget: m.botTarget || 0, minutes: m.minutes, isNew: true,
            desc: m.desc, intro: m.intro, tags: (m.tags || []).slice(),
            subModes: m.subModes ? m.subModes.map(function (x) { return { id: x.id, name: x.name, emoji: x.emoji, desc: x.desc }; }) : []
          },
          modes: m.modes,
          createState: function (cfg, rng) { return createState(key, Object.assign({}, cfg || {}, (cfg && cfg.rng) ? {} : { rng: rng })); },
          applyAction: function (state, seat, action, rng) { return applyAction(key, state, seat, action, rng); },
          projectForPlayer: function (state, seat) { return projectForPlayer(key, state, seat); },
          normalize: function (state) { return normalize(key, state); },
          nextBotAction: function (state, seat, rng) {
            return key === 'wordpack' ? WP.nextBotAction(state, seat, rng) : G7.nextBotAction(key, state, seat, rng);
          },
          renderView: function (state, seat) { return projectForPlayer(key, state, seat); },
          onAction: function (state, seat, action) { return applyAction(key, state, seat, action); }
        });
      } catch (e) { /* 이미 등록됐거나 레지스트리 문제 — 어댑터 동작에는 영향 없음 */ }
    });
  }

  root.BH_G78 = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
