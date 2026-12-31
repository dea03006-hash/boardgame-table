/* =====================================================================
   GAMES 22 — 🏮 상가 거리 (chinatown) 독립 플러그인 모듈 (3~5인)

   거래 · 부동산 · 상권 연결 보드게임 (오리지널 한국어 테마)

   · 6×6 = 36필지 상가 보드 (6구역 × 6필지)
     - 상하좌우(직교) 인접만 상권으로 연결 (대각선 불인정)
     - 구역: 3열 × 2행 블록 6개 (만두 골목 · 찻집 거리 · 등불 상가 · 포목 시장 · 약령 골목 · 강변 포구)
   · 6종 업종 타일: 만두집(완성 3) · 국숫집(완성 4) · 찻집(완성 5) · 약국(완성 3) · 미용실(완성 4) · 문구점(완성 6)
     - 업종별 타일 장수 = 완성 크기 + 3 (6 / 7 / 8 / 6 / 7 / 9 = 43장)
   · 라운드 진행 (⚡ speed 4라운드 / 👑 classic 6라운드)
       ① build  : 필지 소유권 카드 + 업종 타일 분배 (1라운드 2장씩, 이후 1장씩 · 자기 차례에 deal)
       ② trade  : 자유 협상 거래 — 필지(빈 필지)·미배치 업종 타일·현금을 1:1 묶음으로 제안/수락/거절
       ③ place  : 보유한 빈 필지에 업종 타일 배치 (원하는 만큼, pass 하면 그 라운드 배치 종료)
       ④ income : 같은 업종이 상하좌우로 이어진 상권(BFS) 크기별 수익표 정산
   · 수익표 (만원 단위) — 정통 상권 수익표
       미완성: 1칸 10 · 2칸 20 · 3칸 40 · 4칸 60 · 5칸 80
       완성  : 3칸 50 · 4칸 80 · 5칸 110 · 6칸 140   (업종의 완성 크기에 도달하면 '완성' 점프!)
       완성 크기를 넘는 연결은 '완성 상권 1개 + 나머지 미완성 상권'으로 분리 계산
   · 종료: 마지막 라운드 수익 정산 후 최고 현금 승리 (동률 공동 우승)
   · 비밀 마스킹(projectForPlayer): 타인의 미배치 업종 타일·타일 덱·필지 덱 완전 가림 (개수만 공개)
     보드 위 배치 타일·필지 소유자·현금·진행 중 거래 제안은 공개
   · 똑똑한 봇 AI: 인접 기대 수익(남은 라운드 × 수익 증가)으로 거래 제안·수락·거절, 최적 배치 선택
   · RTDB normalize · JSON 안전 저장 · BH_PLUGINS 자동 등록

   Standalone module (parallel-safe — does NOT touch engine.js / protocol.js /
   app.js / index.html / catalog.js / modes.js / transport.js / firebase-config.js):
     window.BH_G22   /   Node module.exports
   Plugin contract (BH_PLUGINS 호환, 7개 필수 메서드):
     meta, modes, createState(players, setup, rng), applyAction(state, seat, action, rng),
     projectForPlayer(state, seat), normalize(state), nextBotAction(state, seat, rng),
     renderView(state, seat), onAction(state, seat, action)

   모든 규칙 이름·구역 이름·업종 이름·문구는 이 모듈의 오리지널 창작이며 원작의 고유 명칭/문구를
   베끼지 않았다. 수익 수치는 공개된 상권 크기별 수익표 구조(미완성/완성)를 참고했다.
   ===================================================================== */
(function (root) {
  'use strict';

  var VERSION = 1;
  var GAME_KEY = 'chinatown';

  /* =====================================================================
     공통 유틸
     ===================================================================== */
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function num(v, d) { var n = Number(v); return isFinite(n) ? Math.floor(n) : d; }
  function clampInt(v, lo, hi, d) { var n = num(v, d); if (n < lo) n = lo; if (n > hi) n = hi; return n; }
  function fill(n, v) { var a = []; for (var i = 0; i < n; i++) a.push(v); return a; }
  function isInt(x) { return typeof x === 'number' && isFinite(x) && Math.floor(x) === x; }
  function str(v, d, max) { var s = (v === undefined || v === null) ? d : String(v); if (max && s.length > max) s = s.slice(0, max); return s; }
  function shuffleArr(a, r) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(r() * (i + 1)) % (i + 1);
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function bumpSeq(s) { s.seq = num(s.seq, 0) + 1; }
  function countOf(arr, v) { var c = 0; for (var i = 0; i < arr.length; i++) if (arr[i] === v) c++; return c; }

  /* RTDB 가 희소 배열을 숫자 키 객체로 돌려줘도 dense 배열로 복원 */
  function toArr(x) {
    if (Array.isArray(x)) return x.slice();
    if (x && typeof x === 'object') {
      var ks = Object.keys(x).filter(function (k) { return /^\d+$/.test(k); }).map(Number).sort(function (a, b) { return a - b; });
      if (!ks.length) return [];
      var out = [];
      var max = ks[ks.length - 1];
      for (var i = 0; i <= max; i++) out.push(undefined);
      for (var j = 0; j < ks.length; j++) out[ks[j]] = x[String(ks[j])];
      return out;
    }
    return [];
  }
  function toDenseNum(x, len, def) {
    var raw = toArr(x), out = fill(len, def);
    for (var i = 0; i < len && i < raw.length; i++) {
      var v = raw[i];
      if (typeof v === 'number' && isFinite(v)) out[i] = Math.floor(v);
    }
    return out;
  }
  function toNonNegNums(x, len) {
    var out = toDenseNum(x, len, 0);
    for (var i = 0; i < len; i++) if (out[i] < 0) out[i] = 0;
    return out;
  }

  /* 인원/이름/봇 파싱 */
  function roster(players, setup, minN, maxN) {
    setup = setup || {};
    var names = [], bots = [], i;
    if (Array.isArray(players)) {
      for (i = 0; i < players.length; i++) {
        var p = players[i];
        if (typeof p === 'string') { names.push(p.slice(0, 12)); bots.push(false); }
        else if (p && typeof p === 'object') { names.push(String(p.name || ('플레이어' + (i + 1))).slice(0, 12)); bots.push(!!(p.bot || p.isBot)); }
        else { names.push('플레이어' + (i + 1)); bots.push(false); }
      }
    } else if (typeof players === 'number' && players > 0) {
      var c = Math.max(minN, Math.min(maxN, Math.floor(players)));
      for (i = 0; i < c; i++) { names.push('플레이어' + (i + 1)); bots.push(false); }
    }
    if (!names.length) { for (i = 0; i < minN; i++) { names.push('플레이어' + (i + 1)); bots.push(false); } }
    if (names.length > maxN) { names = names.slice(0, maxN); bots = bots.slice(0, maxN); }
    while (names.length < minN) { names.push('플레이어' + (names.length + 1)); bots.push(false); }
    if (Array.isArray(setup.names)) {
      for (i = 0; i < names.length; i++) if (setup.names[i]) names[i] = String(setup.names[i]).slice(0, 12);
    }
    var addBots = Math.max(0, Math.min(maxN - names.length, Math.floor(Number(setup.addBots) || 0)));
    for (i = 0; i < addBots; i++) { names.push('🤖 봇 ' + (i + 1)); bots.push(true); }
    if (setup.bots === true) { for (i = 1; i < names.length; i++) bots[i] = true; }
    else if (typeof setup.bots === 'number') {
      var nb = Math.max(0, Math.min(names.length, Math.floor(setup.bots)));
      for (i = names.length - nb; i < names.length; i++) bots[i] = true;
    } else if (Array.isArray(setup.bots)) {
      for (i = 0; i < names.length; i++) if (setup.bots[i]) bots[i] = true;
    }
    return { names: names, bots: bots, n: names.length };
  }
  function modeOf(setup) {
    setup = setup || {};
    return (setup.gameMode === 'classic' || setup.mode === 'classic') ? 'classic' : 'speed';
  }
  function makeRng(rng) {
    if (typeof rng === 'function') return rng;
    var s = ((Date.now() ^ 0x9e3779b9) >>> 0) || 1;
    return function () { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  }
  function badAction(state, err) { return { ok: false, error: err || 'bad_action', state: state }; }
  function okState(s) { return { ok: true, state: s }; }

  /* =====================================================================
     상수 · 보드 · 업종 데이터
     ===================================================================== */
  var BOARD_W = 6;
  var BOARD_H = 6;
  var LOT_COUNT = BOARD_W * BOARD_H;   /* 36필지 */
  var DISTRICT_COUNT = 6;              /* 6구역 × 6필지 */
  var TYPE_COUNT = 6;
  var EMPTY = -1;

  var TYPE_KEYS = ['mandu', 'noodle', 'tea', 'pharm', 'salon', 'stationery'];
  var TYPE_NAMES = ['만두집', '국숫집', '찻집', '약국', '미용실', '문구점'];
  var TYPE_EMOJI = ['🥟', '🍜', '☕', '💊', '💇', '📚'];
  var MAX_SIZE = [3, 4, 5, 3, 4, 6];    /* 업종별 완성 크기 (3~6) */
  var TILE_COPIES = [6, 7, 8, 6, 7, 9]; /* 완성 크기 + 3 → 합계 43장 */

  /* 수익표 (단위: 만원) — 미완성 1~5칸 / 완성 3~6칸 */
  var INCOMPLETE = [0, 10, 20, 40, 60, 80, 0];
  var COMPLETE = [0, 0, 0, 50, 80, 110, 140];

  var START_CASH = 50;                  /* 시작 현금 50만원 */
  var DEAL_FIRST = 2;                   /* 1라운드 필지·타일 각 2장 */
  var DEAL_LATER = 1;                   /* 2라운드 이후 각 1장 */
  var MODE_ROUNDS = { speed: 4, classic: 6 };
  var MODE_NAMES = { speed: '⚡ 스피드전', classic: '👑 클래식' };

  var DISTRICT_NAMES = ['만두 골목', '찻집 거리', '등불 상가', '포목 시장', '약령 골목', '강변 포구'];

  /* 상하좌우 이웃 목록 (36필지) */
  var NEIGH = (function () {
    var out = [];
    for (var i = 0; i < LOT_COUNT; i++) {
      var r = Math.floor(i / BOARD_W), c = i % BOARD_W;
      var nb = [];
      if (r > 0) nb.push(i - BOARD_W);
      if (r < BOARD_H - 1) nb.push(i + BOARD_W);
      if (c > 0) nb.push(i - 1);
      if (c < BOARD_W - 1) nb.push(i + 1);
      out.push(nb);
    }
    return out;
  })();

  function districtOf(lot) {
    var r = Math.floor(lot / BOARD_W), c = lot % BOARD_W;
    return Math.floor(r / 2) * 2 + Math.floor(c / 3);   /* 3행밴드 × 2열밴드 = 6구역 (구역당 3열×2행 = 6필지) */
  }
  function lotName(lot) {
    var r = Math.floor(lot / BOARD_W), c = lot % BOARD_W;
    return String.fromCharCode(65 + c) + (r + 1);
  }
  function lotLabel(lot) {
    return districtOf(lot) >= 0 ? (DISTRICT_NAMES[districtOf(lot)] + ' ' + lotName(lot)) : ('필지 ' + lot);
  }

  /* =====================================================================
     수익 계산 — 같은 업종 + 같은 소유자의 상하좌우 연결 덩어리(BFS)
     ===================================================================== */
  function clusterIncome(type, size) {
    if (!(size > 0)) return 0;
    var m = MAX_SIZE[type];
    var full = Math.floor(size / m);
    var rem = size % m;
    var inc = full * COMPLETE[m];
    if (rem > 0) inc += INCOMPLETE[rem];
    return inc;
  }

  /* ov = {lot, owner, shop} 로 한 칸을 덮어써서 평가 (원본 state 불변) */
  function cellOwner(s, i, ov) { return (ov && ov.lot === i) ? ov.owner : s.owners[i]; }
  function cellShop(s, i, ov) { return (ov && ov.lot === i) ? ov.shop : s.shop[i]; }

  function seatBusinesses(s, seat, ov) {
    var seen = fill(LOT_COUNT, false);
    var out = [];
    for (var i = 0; i < LOT_COUNT; i++) {
      if (seen[i]) continue;
      var sh = cellShop(s, i, ov);
      if (sh < 0) continue;
      if (cellOwner(s, i, ov) !== seat) continue;
      var q = [i]; seen[i] = true; var comp = [];
      while (q.length) {
        var cur = q.pop(); comp.push(cur);
        var nb = NEIGH[cur];
        for (var k = 0; k < nb.length; k++) {
          var j = nb[k];
          if (seen[j]) continue;
          if (cellShop(s, j, ov) === sh && cellOwner(s, j, ov) === seat) { seen[j] = true; q.push(j); }
        }
      }
      comp.sort(function (a, b) { return a - b; });
      var m = MAX_SIZE[sh], sz = comp.length;
      var full = Math.floor(sz / m), rem = sz % m;
      out.push({
        type: sh, size: sz, max: m, lots: comp, full: full, rem: rem,
        complete: rem === 0, income: clusterIncome(sh, sz)
      });
    }
    return out;
  }

  function seatIncome(s, seat, ov) {
    var bs = seatBusinesses(s, seat, ov);
    var total = 0;
    for (var i = 0; i < bs.length; i++) total += bs[i].income;
    return total;
  }

  function incomeAfterPlace(s, seat, lot, type) {
    return seatIncome(s, seat, { lot: lot, owner: seat, shop: type });
  }
  function placementGain(s, seat, lot, type) {
    return incomeAfterPlace(s, seat, lot, type) - seatIncome(s, seat);
  }

  /* 배치 후 그 칸이 속한 내 상권 덩어리 크기 */
  function clusterSizeAt(s, seat, lot, type) {
    var ov = { lot: lot, owner: seat, shop: type };
    var seen = {};
    var q = [lot], cnt = 0;
    seen[lot] = true;
    while (q.length) {
      var cur = q.pop(); cnt++;
      var nb = NEIGH[cur];
      for (var k = 0; k < nb.length; k++) {
        var j = nb[k];
        if (seen[j]) continue;
        if (cellShop(s, j, ov) === type && cellOwner(s, j, ov) === seat) { seen[j] = true; q.push(j); }
      }
    }
    return cnt;
  }

  /* 봇 평가: 이번 칸에 t 를 놓았을 때의 기대 가치 — 즉시 수익 × 남은 라운드 + 연결 성장 보너스 */
  function placementScore(s, seat, lot, t) {
    var R = roundsLeft(s);
    var base = seatIncome(s, seat);
    var g = incomeAfterPlace(s, seat, lot, t) - base;
    if (g < 0) g = 0;
    var cs = clusterSizeAt(s, seat, lot, t);
    var m = MAX_SIZE[t];
    var score = g * R;
    if (cs > 1) {
      var nextG = (cs < m) ? (clusterIncome(t, cs + 1) - clusterIncome(t, cs)) : 10;
      if (nextG < 10) nextG = 10;
      score += (nextG - 10) * (R - 1) * 0.5 + (cs - 1) * 5;
    }
    return Math.floor(score);
  }

  function roundsLeft(s) { return Math.max(1, num(s.maxRounds, MODE_ROUNDS[s.gameMode] || 4) - num(s.round, 1) + 1); }

  function emptyLotsOf(s, seat) {
    var out = [];
    for (var i = 0; i < LOT_COUNT; i++) if (s.owners[i] === seat && s.shop[i] < 0) out.push(i);
    return out;
  }
  function lotsOf(s, seat) {
    var out = [];
    for (var i = 0; i < LOT_COUNT; i++) if (s.owners[i] === seat) out.push(i);
    return out;
  }
  function canSeatPlace(s, seat) {
    if (!s.players[seat] || !s.players[seat].tiles.length) return false;
    for (var i = 0; i < LOT_COUNT; i++) if (s.owners[i] === seat && s.shop[i] < 0) return true;
    return false;
  }

  /* =====================================================================
     상태 생성
     ===================================================================== */
  function buildTileDeck(rng) {
    var deck = [];
    for (var t = 0; t < TYPE_COUNT; t++) for (var k = 0; k < TILE_COPIES[t]; k++) deck.push(t);
    return shuffleArr(deck, rng);
  }
  function buildLotDeck(rng) {
    var deck = [];
    for (var i = 0; i < LOT_COUNT; i++) deck.push(i);
    return shuffleArr(deck, rng);
  }

  function createState(players, setup, rng) {
    rng = makeRng(rng);
    var ro = roster(players, setup, 3, 5);
    var mode = modeOf(setup);
    var maxRounds = MODE_ROUNDS[mode];
    var n = ro.n;
    var i;

    var ps = [];
    for (i = 0; i < n; i++) ps.push({ name: ro.names[i], bot: !!ro.bots[i], cash: START_CASH, tiles: [] });

    var st = {
      v: VERSION, key: GAME_KEY, gameMode: mode, n: n, maxRounds: maxRounds,
      round: 1, phase: 'build', turn: 0, over: false, seq: 0,
      players: ps,
      owners: fill(LOT_COUNT, EMPTY),
      shop: fill(LOT_COUNT, EMPTY),
      lotDeck: buildLotDeck(rng),
      tileDeck: buildTileDeck(rng),
      pending: null,
      placeStop: fill(n, false),
      roundLogs: [],
      lastIncome: null,
      results: null,
      lastEvent: {
        type: 'start', seat: -1,
        msg: (mode === 'classic' ? '👑 클래식 상가 거리 시작! 6라운드 · 36필지' : '⚡ 스피드 상가 거리 시작! 4라운드 · 36필지') +
          ' — 각자 필지와 업종 타일을 받아 상권을 키우세요.'
      }
    };
    return st;
  }

  /* =====================================================================
     거래 번들 검증 · 실행
     ===================================================================== */
  function parseBundle(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var lots = [], tiles = [], cash = 0, i, k;
    if (raw.lots !== undefined && raw.lots !== null) {
      if (!Array.isArray(raw.lots)) return null;
      for (i = 0; i < raw.lots.length; i++) {
        k = raw.lots[i];
        if (!isInt(k) || k < 0 || k >= LOT_COUNT) return null;
        if (lots.indexOf(k) >= 0) return null;
        lots.push(k);
      }
    }
    if (raw.tiles !== undefined && raw.tiles !== null) {
      if (!Array.isArray(raw.tiles)) return null;
      for (i = 0; i < raw.tiles.length; i++) {
        k = raw.tiles[i];
        if (!isInt(k) || k < 0 || k >= TYPE_COUNT) return null;
        tiles.push(k);
      }
    }
    if (raw.cash !== undefined && raw.cash !== null) {
      k = raw.cash;
      if (!isInt(k) || k < 0) return null;
      cash = k;
    }
    return { lots: lots, tiles: tiles, cash: cash };
  }
  function bundleEmpty(b) { return b.lots.length === 0 && b.tiles.length === 0 && b.cash === 0; }

  function canFulfill(s, seat, b) {
    if (!s.players[seat]) return false;
    var p = s.players[seat];
    var i;
    for (i = 0; i < b.lots.length; i++) {
      if (s.owners[b.lots[i]] !== seat || s.shop[b.lots[i]] >= 0) return false;
    }
    var pool = p.tiles.slice();
    for (i = 0; i < b.tiles.length; i++) {
      var k = pool.indexOf(b.tiles[i]);
      if (k < 0) return false;
      pool.splice(k, 1);
    }
    if (b.cash > p.cash) return false;
    return true;
  }
  function removeTiles(arr, types) {
    for (var i = 0; i < types.length; i++) {
      var k = arr.indexOf(types[i]);
      if (k >= 0) arr.splice(k, 1);
    }
  }

  function buildProposal(s, seat, action) {
    var to = action.to;
    if (!isInt(to) || to < 0 || to >= s.n || to === seat) return { ok: false, error: 'bad_target' };
    var g = parseBundle(action.give);
    if (!g) return { ok: false, error: 'bad_give' };
    var w = parseBundle(action.want);
    if (!w) return { ok: false, error: 'bad_want' };
    if (bundleEmpty(g) || bundleEmpty(w)) return { ok: false, error: 'empty_bundle' };
    if (!canFulfill(s, seat, g)) return { ok: false, error: 'give_unavailable' };
    /* want 의 필지·현금은 공개 정보라 즉시 검증, 타일 보유 여부는 수락 시점에 검증 */
    for (var i = 0; i < w.lots.length; i++) {
      if (s.owners[w.lots[i]] !== to || s.shop[w.lots[i]] >= 0) return { ok: false, error: 'want_lot_invalid' };
    }
    if (w.cash > s.players[to].cash) return { ok: false, error: 'want_cash_short' };
    return { ok: true, pending: { from: seat, to: to, give: g, want: w } };
  }

  function executeTrade(s, pend) {
    var from = pend.from, to = pend.to, i;
    if (!canFulfill(s, from, pend.give)) return { ok: false, error: 'give_unavailable' };
    if (!canFulfill(s, to, pend.want)) return { ok: false, error: 'want_unavailable' };
    for (i = 0; i < pend.give.lots.length; i++) s.owners[pend.give.lots[i]] = to;
    for (i = 0; i < pend.want.lots.length; i++) s.owners[pend.want.lots[i]] = from;
    removeTiles(s.players[from].tiles, pend.give.tiles);
    for (i = 0; i < pend.want.tiles.length; i++) s.players[from].tiles.push(pend.want.tiles[i]);
    removeTiles(s.players[to].tiles, pend.want.tiles);
    for (i = 0; i < pend.give.tiles.length; i++) s.players[to].tiles.push(pend.give.tiles[i]);
    s.players[from].cash = s.players[from].cash - pend.give.cash + pend.want.cash;
    s.players[to].cash = s.players[to].cash - pend.want.cash + pend.give.cash;
    return { ok: true };
  }

  /* =====================================================================
     페이즈 전환
     ===================================================================== */
  function startTrade(s) {
    s.phase = 'trade';
    s.turn = 0;
    s.pending = null;
    s.lastEvent = { type: 'tradeStart', seat: -1, msg: s.round + '라운드 거래 협상 시작 — 순서대로 상대 한 명에게 거래를 제안하거나 넘길 수 있습니다.' };
  }
  function startPlace(s) {
    s.phase = 'place';
    s.pending = null;
    s.placeStop = [];
    var first = -1;
    for (var i = 0; i < s.n; i++) {
      var can = canSeatPlace(s, i);
      s.placeStop.push(!can);
      if (can && first < 0) first = i;
    }
    if (first < 0) {
      s.phase = 'income';
      s.turn = 0;
      s.lastEvent = { type: 'placeDone', seat: -1, msg: '배치할 상가가 없습니다. 바로 수익 정산으로 넘어갑니다.' };
    } else {
      s.turn = first;
      s.lastEvent = { type: 'placeStart', seat: first, msg: '상가 배치 시작 — ' + s.players[first].name + '님부터 빈 필지에 업종 타일을 놓습니다.' };
    }
  }
  function advanceTrade(s) {
    if (s.turn + 1 < s.n) { s.turn += 1; return; }
    startPlace(s);
  }
  function advancePlace(s) {
    for (var k = 1; k <= s.n; k++) {
      var seat = (s.turn + k) % s.n;
      if (!s.placeStop[seat]) { s.turn = seat; return; }
    }
    s.phase = 'income';
    s.turn = 0;
    s.lastEvent = { type: 'placeDone', seat: -1, msg: '모든 상가 배치가 끝났습니다. 수익 정산 차례입니다.' };
  }

  function finishGame(s) {
    s.over = true;
    s.phase = 'over';
    var cash = [], best = -Infinity, i;
    for (i = 0; i < s.n; i++) { cash.push(s.players[i].cash); if (s.players[i].cash > best) best = s.players[i].cash; }
    var winners = [];
    for (i = 0; i < s.n; i++) if (s.players[i].cash === best) winners.push(i);
    s.results = { cash: cash, winners: winners, winner: winners[0], tied: winners.length > 1, best: best };
    s.lastEvent = {
      type: 'over', seat: -1,
      msg: '🏁 게임 종료! ' + (winners.length > 1 ? '공동 우승 — ' : '우승 — ') +
        winners.map(function (w) { return s.players[w].name + ' (' + s.players[w].cash + '만원)'; }).join(', ')
    };
  }

  function settleIncome(s) {
    var amounts = [], i;
    for (i = 0; i < s.n; i++) {
      var inc = seatIncome(s, i);
      s.players[i].cash = num(s.players[i].cash, 0) + inc;
      amounts.push(inc);
    }
    s.roundLogs.push({ round: s.round, amounts: amounts });
    s.lastIncome = { round: s.round, amounts: amounts };
    var summary = [];
    for (i = 0; i < s.n; i++) summary.push(s.players[i].name + ' +' + amounts[i]);
    if (s.round >= s.maxRounds) {
      finishGame(s);
      s.lastEvent.msg = '마지막 ' + s.round + '라운드 수익 정산 (' + summary.join(' · ') + ') — ' + s.lastEvent.msg;
    } else {
      var done = s.round;
      s.round = s.round + 1;
      s.phase = 'build';
      s.turn = 0;
      s.pending = null;
      s.placeStop = fill(s.n, false);
      s.lastEvent = {
        type: 'roundEnd', seat: -1,
        msg: done + '라운드 수익 정산 (' + summary.join(' · ') + ') → ' + s.round + '라운드 시작! 필지·업종 타일을 나눠 받으세요.'
      };
    }
  }

  /* =====================================================================
     applyAction
     ===================================================================== */
  function applyAction(state0, seat, action, rng) {
    rng = makeRng(rng);
    if (!state0 || typeof state0 !== 'object') return badAction(state0, 'no_state');
    if (state0.phase === 'over' || state0.over === true) return badAction(state0, 'game_over');
    if (!isInt(seat) || seat < 0 || seat >= state0.n) return badAction(state0, 'bad_seat');
    if (!action || typeof action !== 'object') return badAction(state0, 'bad_action');
    if (typeof action.type !== 'string') return badAction(state0, 'bad_action');

    var s = clone(state0);
    var ph = s.phase;
    var i, r;

    /* ---------- ① build: 필지·업종 타일 분배 ---------- */
    if (ph === 'build') {
      if (seat !== s.turn) return badAction(state0, 'not_your_turn');
      if (action.type !== 'deal') return badAction(state0, 'expected_deal');
      var cnt = (s.round === 1) ? DEAL_FIRST : DEAL_LATER;
      var gotLots = 0, gotTiles = 0;
      for (i = 0; i < cnt && s.lotDeck.length > 0; i++) {
        var lot = s.lotDeck.shift();
        s.owners[lot] = seat;
        gotLots++;
      }
      for (i = 0; i < cnt && s.tileDeck.length > 0; i++) {
        var tt = s.tileDeck.shift();
        s.players[seat].tiles.push(tt);
        gotTiles++;
      }
      if (s.turn + 1 < s.n) {
        s.turn += 1;
        s.lastEvent = { type: 'deal', seat: seat, msg: s.players[seat].name + '님이 필지 ' + gotLots + '곳과 업종 타일 ' + gotTiles + '장을 받았습니다.' };
      } else {
        s.turn = 0;
        startTrade(s);
      }
      bumpSeq(s);
      return okState(s);
    }

    /* ---------- ② trade: 자유 협상 거래 ---------- */
    if (ph === 'trade') {
      if (s.pending) {
        var pend = s.pending;
        if (seat !== pend.to) return badAction(state0, 'not_responder');
        if (action.type === 'reject') {
          s.pending = null;
          s.lastEvent = { type: 'tradeReject', seat: seat, msg: s.players[pend.to].name + '님이 ' + s.players[pend.from].name + '님의 거래 제안을 거절했습니다.' };
          advanceTrade(s);
          bumpSeq(s);
          return okState(s);
        }
        if (action.type === 'accept') {
          r = executeTrade(s, pend);
          if (!r.ok) return badAction(state0, r.error);
          s.pending = null;
          s.lastEvent = { type: 'tradeAccept', seat: seat, msg: s.players[pend.to].name + '님이 ' + s.players[pend.from].name + '님의 거래 제안을 수락했습니다! 자산이 교환됐습니다.' };
          advanceTrade(s);
          bumpSeq(s);
          return okState(s);
        }
        return badAction(state0, 'expected_accept_or_reject');
      }
      if (seat !== s.turn) return badAction(state0, 'not_your_turn');
      if (action.type === 'pass') {
        s.lastEvent = { type: 'tradePass', seat: seat, msg: s.players[seat].name + '님이 거래 협상을 넘겼습니다.' };
        advanceTrade(s);
        bumpSeq(s);
        return okState(s);
      }
      if (action.type === 'propose') {
        r = buildProposal(s, seat, action);
        if (!r.ok) return badAction(state0, r.error);
        s.pending = r.pending;
        s.lastEvent = { type: 'tradeOffer', seat: seat, msg: s.players[seat].name + '님이 ' + s.players[r.pending.to].name + '님에게 거래를 제안했습니다. 응답을 기다립니다.' };
        bumpSeq(s);
        return okState(s);
      }
      if (action.type === 'accept' || action.type === 'reject') return badAction(state0, 'no_pending');
      return badAction(state0, 'unknown_action');
    }

    /* ---------- ③ place: 빈 필지에 업종 타일 배치 ---------- */
    if (ph === 'place') {
      if (seat !== s.turn) return badAction(state0, 'not_your_turn');
      if (action.type === 'pass') {
        s.placeStop[seat] = true;
        s.lastEvent = { type: 'placePass', seat: seat, msg: s.players[seat].name + '님이 이번 라운드 배치를 마쳤습니다.' };
        advancePlace(s);
        bumpSeq(s);
        return okState(s);
      }
      if (action.type === 'place') {
        var pl = action.lot;
        if (!isInt(pl) || pl < 0 || pl >= LOT_COUNT) return badAction(state0, 'bad_lot');
        if (s.owners[pl] !== seat) return badAction(state0, 'not_your_lot');
        if (s.shop[pl] >= 0) return badAction(state0, 'lot_occupied');
        var tile = action.tile;
        if (!isInt(tile) || tile < 0 || tile >= TYPE_COUNT) return badAction(state0, 'bad_tile');
        var idx = s.players[seat].tiles.indexOf(tile);
        if (idx < 0) return badAction(state0, 'tile_not_owned');
        s.players[seat].tiles.splice(idx, 1);
        s.shop[pl] = tile;
        if (!canSeatPlace(s, seat)) s.placeStop[seat] = true;
        s.lastEvent = {
          type: 'place', seat: seat,
          msg: s.players[seat].name + '님이 ' + lotLabel(pl) + '에 ' + TYPE_EMOJI[tile] + ' ' + TYPE_NAMES[tile] + '을(를) 열었습니다.'
        };
        advancePlace(s);
        bumpSeq(s);
        return okState(s);
      }
      return badAction(state0, 'unknown_action');
    }

    /* ---------- ④ income: 수익 정산 ---------- */
    if (ph === 'income') {
      if (seat !== 0) return badAction(state0, 'not_host');
      if (action.type !== 'settle') return badAction(state0, 'expected_settle');
      settleIncome(s);
      bumpSeq(s);
      return okState(s);
    }

    return badAction(state0, 'bad_phase');
  }

  /* =====================================================================
     projectForPlayer — 비밀 완전 마스킹 (원본 불변)
     · 타인의 미배치 업종 타일·타일 덱·필지 덱 가림 (개수만 공개)
     · 보드 위 배치 타일·필지 소유자·현금·진행 중 거래 제안은 공개
     ===================================================================== */
  function projectForPlayer(state, seat) {
    if (!state || typeof state !== 'object') return state;
    var s = clone(state);
    var n = s.n;
    var isSeat = (typeof seat === 'number' && seat >= 0 && seat < n);
    s.tileDeck = [];
    s.tileDeckCount = Array.isArray(state.tileDeck) ? state.tileDeck.length : 0;
    s.lotDeck = [];
    s.lotDeckCount = Array.isArray(state.lotDeck) ? state.lotDeck.length : 0;
    for (var i = 0; i < n; i++) {
      var rawP = (state.players && state.players[i]) ? state.players[i] : {};
      var pj = s.players[i];
      var tiles = Array.isArray(rawP.tiles) ? rawP.tiles : [];
      pj.tilesCount = tiles.length;
      if (!(isSeat && i === seat)) pj.tiles = [];
    }
    return s;
  }

  /* =====================================================================
     normalize — RTDB null/빈배열/희소배열 파괴 복구
     ===================================================================== */
  function normalizeBundle(b) {
    if (!b || typeof b !== 'object') return null;
    var lots = [], tiles = [], i, v;
    var rl = toArr(b.lots);
    for (i = 0; i < rl.length; i++) {
      v = clampInt(rl[i], -1, LOT_COUNT - 1, -1);
      if (v >= 0 && lots.indexOf(v) < 0) lots.push(v);
    }
    var rt = toArr(b.tiles);
    for (i = 0; i < rt.length; i++) {
      v = clampInt(rt[i], -1, TYPE_COUNT - 1, -1);
      if (v >= 0) tiles.push(v);
    }
    var cash = Math.max(0, num(b.cash, 0));
    return { lots: lots, tiles: tiles, cash: cash };
  }
  function normalizePending(p, n) {
    if (!p || typeof p !== 'object') return null;
    var from = clampInt(p.from, -1, n - 1, -1);
    var to = clampInt(p.to, -1, n - 1, -1);
    if (from < 0 || to < 0 || from === to) return null;
    var g = normalizeBundle(p.give);
    var w = normalizeBundle(p.want);
    if (!g || !w) return null;
    if (bundleEmpty(g) || bundleEmpty(w)) return null;
    return { from: from, to: to, give: g, want: w };
  }
  function sanitizeResults(r, n) {
    if (!r || typeof r !== 'object') return null;
    var cash = toNonNegNums(r.cash, n);
    var rawW = toArr(r.winners), winners = [];
    for (var i = 0; i < rawW.length; i++) {
      var w = clampInt(rawW[i], -1, n - 1, -1);
      if (w >= 0 && winners.indexOf(w) < 0) winners.push(w);
    }
    if (!winners.length) {
      var best = -Infinity;
      for (var k = 0; k < n; k++) if (cash[k] > best) best = cash[k];
      for (var j = 0; j < n; j++) if (cash[j] === best) winners.push(j);
    }
    var bestV = num(r.best, 0);
    if (!isFinite(bestV)) bestV = 0;
    return {
      cash: cash, winners: winners, winner: winners.length ? winners[0] : -1,
      tied: winners.length > 1, best: bestV
    };
  }

  function normalize(state) {
    if (!state || typeof state !== 'object') state = {};
    var mode = state.gameMode === 'classic' ? 'classic' : 'speed';
    var maxRounds = MODE_ROUNDS[mode];
    var n = clampInt(state.n, 3, 5, 3);
    var i, j;

    var rawP = toArr(state.players);
    var players = [];
    for (i = 0; i < n; i++) {
      var p = (rawP[i] && typeof rawP[i] === 'object') ? rawP[i] : {};
      var tilesRaw = toArr(p.tiles), tiles = [];
      for (j = 0; j < tilesRaw.length; j++) {
        var tv = clampInt(tilesRaw[j], -1, TYPE_COUNT - 1, -1);
        if (tv >= 0) tiles.push(tv);
      }
      players.push({
        name: str(p.name, '플레이어' + (i + 1), 12),
        bot: p.bot === true,
        cash: Math.max(0, num(p.cash, 0)),
        tiles: tiles
      });
    }

    var owners = fill(LOT_COUNT, EMPTY);
    var rawOwners = toArr(state.owners);
    for (i = 0; i < LOT_COUNT; i++) owners[i] = clampInt(rawOwners[i], -1, n - 1, EMPTY);
    var shop = fill(LOT_COUNT, EMPTY);
    var rawShop = toArr(state.shop);
    for (i = 0; i < LOT_COUNT; i++) shop[i] = clampInt(rawShop[i], -1, TYPE_COUNT - 1, EMPTY);

    var lotDeck = [];
    var rawLD = toArr(state.lotDeck);
    for (i = 0; i < rawLD.length; i++) {
      var lv = clampInt(rawLD[i], -1, LOT_COUNT - 1, -1);
      if (lv >= 0) lotDeck.push(lv);
    }
    var tileDeck = [];
    var rawTD = toArr(state.tileDeck);
    for (i = 0; i < rawTD.length; i++) {
      var td = clampInt(rawTD[i], -1, TYPE_COUNT - 1, -1);
      if (td >= 0) tileDeck.push(td);
    }

    var placeStop = [];
    var rawStop = toArr(state.placeStop);
    for (i = 0; i < n; i++) placeStop.push(rawStop[i] === true);

    var pending = normalizePending(state.pending, n);

    var phase = state.phase;
    if (phase !== 'build' && phase !== 'trade' && phase !== 'place' && phase !== 'income' && phase !== 'over') phase = 'build';
    if (state.over === true) phase = 'over';
    var over = state.over === true || phase === 'over';

    var roundLogs = [];
    var rawLogs = toArr(state.roundLogs);
    for (i = 0; i < rawLogs.length && i < maxRounds + 1; i++) {
      var e = rawLogs[i];
      if (!e || typeof e !== 'object') continue;
      roundLogs.push({ round: Math.max(1, num(e.round, i + 1)), amounts: toNonNegNums(e.amounts, n) });
    }
    var lastIncome = null;
    if (state.lastIncome && typeof state.lastIncome === 'object') {
      lastIncome = { round: Math.max(1, num(state.lastIncome.round, 1)), amounts: toNonNegNums(state.lastIncome.amounts, n) };
    }
    var results = sanitizeResults(state.results, n);

    var le = (state.lastEvent && typeof state.lastEvent === 'object') ? state.lastEvent : {};
    return {
      v: VERSION, key: GAME_KEY, gameMode: mode, n: n, maxRounds: maxRounds,
      round: clampInt(state.round, 1, maxRounds, 1),
      phase: phase,
      turn: clampInt(state.turn, 0, n - 1, 0),
      over: over,
      seq: Math.max(0, num(state.seq, 0)),
      players: players,
      owners: owners,
      shop: shop,
      lotDeck: lotDeck,
      tileDeck: tileDeck,
      pending: pending,
      placeStop: placeStop,
      roundLogs: roundLogs,
      lastIncome: lastIncome,
      results: results,
      lastEvent: { type: str(le.type, '', 20), seat: clampInt(le.seat, -1, n - 1, -1), msg: str(le.msg, '', 500) }
    };
  }

  /* =====================================================================
     봇 AI — 인접 기대 수익 평가
     (공개 보드 + 자기 자산만 사용 · 남의 미배치 타일은 보지 않는다)
     ===================================================================== */
  function botLotValue(s, seat, lot) {
    var tiles = (s.players[seat] && s.players[seat].tiles) ? s.players[seat].tiles : [];
    var best = 0;
    for (var t = 0; t < TYPE_COUNT; t++) {
      var sc = placementScore(s, seat, lot, t);
      var held = tiles.indexOf(t) >= 0;
      var val = held ? sc : Math.floor(sc * 0.45);   /* 타일이 없으면 확보 확률만큼 할인 */
      if (val > best) best = val;
    }
    return best;
  }
  function botTileValue(s, seat, t) {
    var R = roundsLeft(s);
    var empty = emptyLotsOf(s, seat);
    if (!empty.length) return Math.floor(4 * R);
    var best = 0;
    for (var i = 0; i < empty.length; i++) {
      var sc = placementScore(s, seat, empty[i], t);
      if (sc > best) best = sc;
    }
    return best;
  }
  function botTileNeed(s, seat, t) {
    var R = roundsLeft(s);
    var v = botTileValue(s, seat, t);
    var excess = v - 10 * R;
    return excess > 0 ? excess : 0;
  }
  function botBundleValue(s, seat, b) {
    var v = b.cash;
    var i;
    for (i = 0; i < b.lots.length; i++) v += botLotValue(s, seat, b.lots[i]);
    for (i = 0; i < b.tiles.length; i++) v += botTileValue(s, seat, b.tiles[i]);
    return v;
  }

  function botRespondTrade(s, seat, rng) {
    var pend = s.pending;
    if (!canFulfill(s, seat, pend.want)) return { type: 'reject' };
    /* 수락 시: 내가 pend.want 를 주고 pend.give 를 받는다 */
    var gain = botBundleValue(s, seat, pend.give);
    var loss = botBundleValue(s, seat, pend.want);
    if (gain - loss >= 1) return { type: 'accept' };
    return { type: 'reject' };
  }

  function botPropose(s, seat, rng) {
    var me = s.players[seat];
    var R = roundsLeft(s);
    var i, t, lot;

    /* (A) 남의 빈 필지 중 내 상권에 가장 이득인 곳 매입 */
    var bestLot = -1, bestLotVal = 0;
    for (lot = 0; lot < LOT_COUNT; lot++) {
      if (s.owners[lot] === seat || s.owners[lot] < 0) continue;
      if (s.shop[lot] >= 0) continue;
      var lv = botLotValue(s, seat, lot);
      if (lv > bestLotVal) { bestLotVal = lv; bestLot = lot; }
    }
    var baseLot = 10 * R;
    if (bestLot >= 0 && bestLotVal - baseLot >= 15 && me.cash >= 1) {
      var to = s.owners[bestLot];
      var price = Math.floor(bestLotVal * 0.8);
      if (price > me.cash) price = me.cash;
      if (price < 1) price = 1;
      return {
        type: 'propose', to: to,
        give: { lots: [], tiles: [], cash: price },
        want: { lots: [bestLot], tiles: [], cash: 0 }
      };
    }

    /* (B) 내 빈 필지 옆에 붙일 업종 타일 매입 */
    var bestT = -1, bestNeed = 0;
    for (t = 0; t < TYPE_COUNT; t++) {
      var need = botTileNeed(s, seat, t);
      if (need > bestNeed) { bestNeed = need; bestT = t; }
    }
    if (bestT >= 0 && bestNeed >= 15 && me.cash >= 1) {
      var tv = botTileValue(s, seat, bestT);
      var price2 = Math.floor(tv * 0.6);
      if (price2 > me.cash) price2 = me.cash;
      if (price2 < 1) price2 = 1;
      var tgt = -1, most = -1;
      for (i = 0; i < s.n; i++) {
        if (i === seat) continue;
        var cnt = s.players[i].tiles.length;
        if (cnt > most) { most = cnt; tgt = i; }
      }
      if (tgt >= 0) {
        return {
          type: 'propose', to: tgt,
          give: { lots: [], tiles: [], cash: price2 },
          want: { lots: [], tiles: [bestT], cash: 0 }
        };
      }
    }

    /* (C) 빈 필지가 2곳 이상이면 여유 필지 하나를 현금으로 판매 제안 */
    var empty = emptyLotsOf(s, seat);
    if (empty.length >= 2) {
      var spare = -1, spareVal = Infinity;
      for (i = 0; i < empty.length; i++) {
        var v2 = botLotValue(s, seat, empty[i]);
        if (v2 < spareVal) { spareVal = v2; spare = empty[i]; }
      }
      if (spare >= 0) {
        var buyer = -1, richest = -1;
        for (i = 0; i < s.n; i++) {
          if (i === seat) continue;
          if (s.players[i].cash > richest) { richest = s.players[i].cash; buyer = i; }
        }
        var ask = Math.max(5, spareVal + 1);   /* 내 가치보다 비싸게만 판다 (손해 판매 금지) */
        if (buyer >= 0 && richest >= ask) {
          return {
            type: 'propose', to: buyer,
            give: { lots: [spare], tiles: [], cash: 0 },
            want: { lots: [], tiles: [], cash: ask }
          };
        }
      }
    }
    return null;
  }

  function botPlace(s, seat, rng) {
    var p = s.players[seat];
    var empty = emptyLotsOf(s, seat);
    if (!p.tiles.length || !empty.length) return null;
    var best = null, bestScore = -1;
    var seenT = {};
    for (var ti = 0; ti < p.tiles.length; ti++) {
      var t = p.tiles[ti];
      if (seenT[t]) continue;
      seenT[t] = true;
      for (var li = 0; li < empty.length; li++) {
        var lot = empty[li];
        var score = placementScore(s, seat, lot, t);
        if (score > bestScore) {
          bestScore = score; best = { type: 'place', tile: t, lot: lot };
        }
      }
    }
    return best;
  }

  function nextBotAction(state, seat, rng) {
    rng = makeRng(rng);
    if (!state || typeof state !== 'object') return null;
    if (state.phase === 'over' || state.over === true) return null;
    if (!isInt(seat) || seat < 0 || seat >= state.n) return null;
    var ph = state.phase;
    if (ph === 'build') {
      if (seat !== state.turn) return null;
      return { type: 'deal' };
    }
    if (ph === 'trade') {
      if (state.pending) {
        if (seat !== state.pending.to) return null;
        return botRespondTrade(state, seat, rng);
      }
      if (seat !== state.turn) return null;
      var pr = botPropose(state, seat, rng);
      return pr || { type: 'pass' };
    }
    if (ph === 'place') {
      if (seat !== state.turn) return null;
      return botPlace(state, seat, rng) || { type: 'pass' };
    }
    if (ph === 'income') {
      if (seat !== 0) return null;
      return { type: 'settle' };
    }
    return null;
  }

  /* =====================================================================
     플러그인 조립 · 메타
     ===================================================================== */
  var META = {
    key: GAME_KEY, name: '🏮 상가 거리', emoji: '🏮', genre: 'trade', genreName: '거래·부동산',
    min: 3, max: 5, minP: 3, maxP: 5, bots: true, botTarget: 4, minutes: 35, isNew: true,
    desc: '36필지 상가 거리에서 필지·업종 타일·현금을 자유롭게 거래하며 같은 업종 상권을 연결해 수익을 키우는 거래·부동산 보드게임',
    intro: '라운드마다 ① 필지 소유권 카드와 업종 타일을 나눠 받고 ② 자유 협상으로 필지·미배치 타일·현금을 묶음 교환하고 ③ 보유한 빈 필지에 업종 타일을 배치한 뒤 ④ 같은 업종이 상하좌우로 이어진 상권 크기별 수익을 받습니다. 상권이 업종의 완성 크기(3~6칸)에 도달하면 수익이 크게 점프!(미완성 1~5칸 10/20/40/60/80 · 완성 3~6칸 50/80/110/140만원) 마지막 라운드 정산 뒤 현금이 가장 많은 사람이 승리합니다.',
    tags: ['상가', '거리', '차이나타운', '부동산', '거래', '협상', '상권', '전략', 'chinatown'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '4라운드 · 36필지 상가 거리' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '6라운드 · 36필지 상가 거리' }
    }
  };

  var PLUGIN = {
    meta: META,
    modes: META.modes,
    createState: createState,
    applyAction: applyAction,
    projectForPlayer: projectForPlayer,
    normalize: normalize,
    nextBotAction: nextBotAction,
    renderView: null,
    onAction: null
  };
  PLUGIN.renderView = function (state, seat) {
    var view = PLUGIN.projectForPlayer(state, seat);
    return {
      key: META.key,
      name: META.name,
      emoji: META.emoji,
      phase: state && state.phase,
      over: !!(state && (state.phase === 'over' || state.over === true)),
      viewer: (typeof seat === 'number') ? seat : -1,
      message: (state && state.lastEvent && state.lastEvent.msg) ? state.lastEvent.msg : '',
      view: view
    };
  };
  PLUGIN.onAction = function (state, seat, action) {
    return PLUGIN.applyAction(state, seat, action, function () { return 0.5; });
  };

  /* =====================================================================
     Exports
     ===================================================================== */
  var PACK = {
    VERSION: VERSION,
    key: GAME_KEY,
    keys: [GAME_KEY],
    games: { chinatown: PLUGIN },
    chinatown: PLUGIN,
    meta: META,
    data: {
      BOARD_W: BOARD_W, BOARD_H: BOARD_H, LOT_COUNT: LOT_COUNT, DISTRICT_COUNT: DISTRICT_COUNT,
      TYPE_COUNT: TYPE_COUNT, EMPTY: EMPTY,
      TYPE_KEYS: TYPE_KEYS, TYPE_NAMES: TYPE_NAMES, TYPE_EMOJI: TYPE_EMOJI,
      MAX_SIZE: MAX_SIZE, TILE_COPIES: TILE_COPIES,
      INCOMPLETE: INCOMPLETE, COMPLETE: COMPLETE,
      START_CASH: START_CASH, DEAL_FIRST: DEAL_FIRST, DEAL_LATER: DEAL_LATER,
      MODE_ROUNDS: MODE_ROUNDS, MODE_NAMES: MODE_NAMES,
      DISTRICT_NAMES: DISTRICT_NAMES, NEIGH: NEIGH
    },
    helpers: {
      clone: clone, toArr: toArr, toDenseNum: toDenseNum, fill: fill, shuffleArr: shuffleArr,
      districtOf: districtOf, lotName: lotName, lotLabel: lotLabel,
      clusterIncome: clusterIncome, seatBusinesses: seatBusinesses, seatIncome: seatIncome,
      incomeAfterPlace: incomeAfterPlace, placementGain: placementGain, roundsLeft: roundsLeft,
      clusterSizeAt: clusterSizeAt, placementScore: placementScore,
      emptyLotsOf: emptyLotsOf, lotsOf: lotsOf, canSeatPlace: canSeatPlace,
      parseBundle: parseBundle, canFulfill: canFulfill,
      botLotValue: botLotValue, botTileValue: botTileValue, botTileNeed: botTileNeed,
      botBundleValue: botBundleValue, botRespondTrade: botRespondTrade, botPropose: botPropose, botPlace: botPlace
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = PACK;
  root.BH_G22 = PACK;

  /* BH_PLUGINS 가 이미 로드돼 있으면 자동 등록 (이미 등록된 key 는 건너뜀) */
  try {
    if (root.BH_PLUGINS && typeof root.BH_PLUGINS.register === 'function') {
      if (!root.BH_PLUGINS.has(GAME_KEY)) root.BH_PLUGINS.register(PLUGIN);
    }
  } catch (e) { /* 레지스트리 등록 실패는 모듈 사용을 막지 않는다 */ }

})(typeof window !== 'undefined' ? window : globalThis);
