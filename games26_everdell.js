/* =====================================================================
   GAMES 26 — 🌳 숲속 마을 (에버델 방식) 독립 플러그인 모듈

   오리지널 한국어 테마/룰 (원작의 고유 문구·카드명·일러스트를 복제하지 않은 창작 변형):
     · 4계절 비동기 진행 — 겨울 → 봄(+일꾼1·생산) → 여름(+일꾼1·드로우2) → 가을(+일꾼2·생산) → 종료.
       각 플레이어가 자기 속도로 일꾼을 다 쓰면 `prepare`로 다음 계절을 준비한다.
       (speed 모드는 봄·여름·가을 3계절 · 마을 10칸, classic 모드는 겨울·봄·여름·가을 4계절 · 마을 15칸)
     · 4종 자원 — 잔가지(twig) · 수액(sap) · 조약돌(pebble) · 열매(berry)
     · 일꾼 배치 장소 11곳 — 자원 획득 6곳 · 카드 뽑기 2곳 · 이벤트(목표 보너스 선착) 3곳
     · 오리지널 카드 36종 (건물 18 + 주민 18) — 건물-주민 무료 짝 연결(짝 건물 보유 시 주민 비용 0)
       효과 분류: 생산(계절 진입 시) · 즉시 · 영구 할인/보너스 · 이벤트/승점
     · 중앙 숲 시장(meadow) 8장 공개 · 손패 한도 8장 · 마을 최대 칸 speed 10 / classic 15
     · 비밀 마스킹 — 타인의 손패·미공개 덱·버림 더미를 projectForPlayer가 가림(개수만 공개)

   Standalone module (parallel-safe — engine.js / protocol.js / app.js / index.html /
   catalog.js / modes.js / transport.js / firebase-config.js / plugin-registry.js 무수정):
     window.BH_G26   /   Node module.exports
   Plugin contract (BH_PLUGINS 호환, 7개 필수 메서드):
     meta, modes, createState(players, setup, rng), applyAction(state, seat, action, rng),
     projectForPlayer(state, seat), normalize(state), nextBotAction(state, seat, rng),
     renderView(state, seat), onAction(state, seat, action)
   Root 가 BH_PLUGINS 를 갖고 있으면 로드 시 everdell 을 자동 등록한다(이미 있으면 건너뜀).
   ===================================================================== */
(function (root) {
  'use strict';

  var VERSION = 1;
  var KEY = 'everdell';
  var MIN_P = 2, MAX_P = 4;

  /* =====================================================================
     공통 유틸
     ===================================================================== */
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function num(v, d) { if (v === null || v === undefined || v === '') return d; var n = Number(v); return isFinite(n) ? Math.floor(n) : d; }
  function clampInt(v, lo, hi, d) { var n = num(v, d); if (n < lo) n = lo; if (n > hi) n = hi; return n; }
  function fill(n, v) { var a = []; for (var i = 0; i < n; i++) a.push(v); return a; }
  function shuffleArr(a, r) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(r() * (i + 1)) % (i + 1);
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function bumpSeq(s) { s.seq = num(s.seq, 0) + 1; }
  function isInt(x) { return typeof x === 'number' && isFinite(x) && Math.floor(x) === x; }
  function str(v, d, max) { var s = (v === undefined || v === null) ? d : String(v); if (max && s.length > max) s = s.slice(0, max); return s; }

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
  function toDenseBool(x, len) {
    var raw = toArr(x), out = fill(len, false);
    for (var i = 0; i < len && i < raw.length; i++) out[i] = (raw[i] === true);
    return out;
  }

  /* 인원/이름/봇 파싱 공통 */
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
    if (setup.gameMode === 'classic' || setup.mode === 'classic') return 'classic';
    if (setup.gameMode === 'speed' || setup.mode === 'speed') return 'speed';
    return 'speed';
  }
  function badAction(state, err) { return { ok: false, error: err || 'bad_action', state: state }; }
  function okState(s) { return { ok: true, state: s }; }
  function setEvent(s, type, seat, msg) { s.lastEvent = { type: str(type, '', 24), seat: clampInt(seat, -1, s.n - 1, -1), msg: str(msg, '', 480) }; }

  /* =====================================================================
     1. 모드 · 계절 · 자원 상수
     ===================================================================== */
  var MODES_CFG = {
    speed: { seasons: ['spring', 'summer', 'autumn'], startWorkers: 2, villageMax: 10, handMax: 8, meadowN: 8 },
    classic: { seasons: ['winter', 'spring', 'summer', 'autumn'], startWorkers: 2, villageMax: 15, handMax: 8, meadowN: 8 }
  };
  /* 계절 진입 효과 (prepare 로 '다음 계절'에 들어갈 때 적용 — 시작 계절은 시작 일꾼만 지급) */
  var SEASON_INFO = {
    winter: { name: '겨울', emoji: '❄️', workerBonus: 0, production: false, draw: 0, desc: '시작의 계절 — 새 일꾼 없음' },
    spring: { name: '봄', emoji: '🌸', workerBonus: 1, production: true, draw: 0, desc: '일꾼 +1 · 생산(마을 건물·주민의 생산 효과 발동) + 계절 준비 보너스' },
    summer: { name: '여름', emoji: '☀️', workerBonus: 1, production: false, draw: 2, desc: '일꾼 +1 · 카드 2장 뽑기 + 계절 준비 보너스' },
    autumn: { name: '가을', emoji: '🍂', workerBonus: 2, production: true, draw: 0, desc: '일꾼 +2 · 생산 발동 + 계절 준비 보너스 — 가을을 마치면 게임 종료' }
  };
  var RES_KEYS = ['twig', 'sap', 'pebble', 'berry'];
  var RES_NAMES = { twig: '잔가지', sap: '수액', pebble: '조약돌', berry: '열매' };
  var RES_EMOJI = { twig: '🪵', sap: '💧', pebble: '🪨', berry: '🍓' };
  var HAND_MAX = 8;
  var MEADOW_N = 8;
  var RES_CAP = 99;

  function params(mode) { return MODES_CFG[mode === 'classic' ? 'classic' : 'speed']; }
  function zeroRes() { return { twig: 0, sap: 0, pebble: 0, berry: 0 }; }
  function resStr(res, signed) {
    var parts = [];
    for (var i = 0; i < RES_KEYS.length; i++) {
      var k = RES_KEYS[i], v = num(res && res[k], 0);
      if (v > 0) parts.push(RES_NAMES[k] + ' ' + (signed === false ? '' : '+') + v);
    }
    return parts.join(' · ');
  }
  function costStr(cost) {
    var parts = [];
    for (var i = 0; i < RES_KEYS.length; i++) {
      var k = RES_KEYS[i], v = num(cost && cost[k], 0);
      if (v > 0) parts.push(RES_NAMES[k] + ' ' + v);
    }
    return parts.length ? parts.join(' · ') : '무료';
  }
  function normCost(c) {
    var o = zeroRes();
    c = c || {};
    for (var i = 0; i < RES_KEYS.length; i++) { var k = RES_KEYS[i]; o[k] = Math.max(0, num(c[k], 0)); }
    return o;
  }

  /* =====================================================================
     2. 일꾼 배치 장소 11곳 (공개 8곳 + 이벤트 선착 3곳)
     ===================================================================== */
  var LOCATIONS = [
    { id: 'grove', name: '잔가지 숲', emoji: '🌿', kind: 'resource', reward: { twig: 2 }, desc: '잔가지 +2' },
    { id: 'sapwell', name: '수액 샘', emoji: '💧', kind: 'resource', reward: { sap: 2 }, desc: '수액 +2' },
    { id: 'quarry', name: '조약돌 채석장', emoji: '🪨', kind: 'resource', reward: { pebble: 2 }, desc: '조약돌 +2' },
    { id: 'berrybush', name: '열매 덤불', emoji: '🍓', kind: 'resource', reward: { berry: 2 }, desc: '열매 +2' },
    { id: 'crossing', name: '개울나루', emoji: '🛶', kind: 'resource', reward: { twig: 1, sap: 1 }, desc: '잔가지 +1 · 수액 +1' },
    { id: 'market', name: '냇가 시장', emoji: '🧺', kind: 'resource', reward: { pebble: 1, berry: 1 }, desc: '조약돌 +1 · 열매 +1' },
    { id: 'well', name: '이슬 우물', emoji: '🪣', kind: 'draw', reward: { berry: 1 }, draw: 1, desc: '열매 +1 · 카드 1장 뽑기' },
    { id: 'library', name: '이끼 도서관', emoji: '📖', kind: 'draw', draw: 2, desc: '카드 2장 뽑기' },
    { id: 'festival', name: '수확 축제', emoji: '🎪', kind: 'event', vp: 3, minVillage: 2, desc: '[마을 카드 2장 이상] 선착 1명 — 승점 +3' },
    { id: 'bridge', name: '무지개 다리', emoji: '🌈', kind: 'event', vp: 4, minVillage: 3, desc: '[마을 카드 3장 이상] 선착 1명 — 승점 +4' },
    { id: 'shrine', name: '고목 신전', emoji: '🗿', kind: 'event', vp: 5, minVillage: 5, desc: '[마을 카드 5장 이상] 선착 1명 — 승점 +5' }
  ];
  var LOC_BY_ID = {};
  var EVENT_LOCS = [];
  var EVENT_INDEX = {};
  (function () {
    for (var i = 0; i < LOCATIONS.length; i++) {
      LOC_BY_ID[LOCATIONS[i].id] = LOCATIONS[i];
      if (LOCATIONS[i].kind === 'event') { EVENT_INDEX[LOCATIONS[i].id] = EVENT_LOCS.length; EVENT_LOCS.push(LOCATIONS[i]); }
    }
  })();

  /* =====================================================================
     3. 오리지널 카드 36종 (건물 18 + 주민 18 · 1:1 짝 연결)
        eff 키:
          prod {자원:n}        생산 — 생산 계절(봄·가을) 진입 시 1회 발동
          res {자원:n}         즉시 자원 획득
          draw n               즉시 카드 뽑기
          vp n                 최종 승점
          vpPerBuilding n      최종: 내 건물 1채마다 승점 n
          vpPerResident n      최종: 내 주민 1명마다 승점 n
          vpPerPair n          최종: 완성된 건물-주민 짝 1쌍마다 승점 n
          disc {자원:n}        영구 할인 — 내 모든 카드 비용에서 그 자원 n 감소(0 미만 불가)
          prepBonus {자원:n}   영구 보너스 — 계절을 준비(prepare)해 다음 계절로 갈 때마다 자원 n
        건물-주민 무료 짝: 주민의 pair 건물을 마을에 보유하면 그 주민의 비용이 0(무료 입주)
     ===================================================================== */
  function B(id, name, emoji, cost, eff, text) {
    return { id: id, kind: 'building', name: name, emoji: emoji, cost: normCost(cost), pair: null, eff: eff || {}, text: text };
  }
  function R(id, name, emoji, cost, pair, eff, text) {
    return { id: id, kind: 'resident', name: name, emoji: emoji, cost: normCost(cost), pair: pair, eff: eff || {}, text: text };
  }
  var CARDS = [
    /* ── 건물 18종 ── */
    B('b_twighut', '잔가지 오두막', '🛖', { twig: 2 }, { prod: { twig: 2 } }, '생산: 잔가지 +2'),
    B('b_sapstill', '수액 증류소', '⚗️', { twig: 1, pebble: 1 }, { prod: { sap: 2 } }, '생산: 수액 +2'),
    B('b_stonewall', '돌담 공방', '🧱', { pebble: 2 }, { prod: { pebble: 2 } }, '생산: 조약돌 +2'),
    B('b_berrybarn', '열매 창고', '🧺', { twig: 1, pebble: 1 }, { prod: { berry: 2 } }, '생산: 열매 +2'),
    B('b_inn', '나그네 여관', '🏨', { twig: 1, sap: 1 }, { res: { berry: 1 }, vp: 1 }, '즉시: 열매 +1 · 승점 +1'),
    B('b_library', '이끼 서재', '📖', { twig: 1, sap: 1 }, { draw: 2, vp: 1 }, '즉시: 카드 2장 뽑기 · 승점 +1'),
    B('b_carpenter', '다듬이 공방', '🔨', { twig: 1, pebble: 1 }, { disc: { twig: 1 }, vp: 1 }, '영구: 모든 카드 잔가지 비용 −1 · 승점 +1'),
    B('b_pump', '이슬 펌프', '🪣', { pebble: 1, sap: 1 }, { disc: { sap: 1 }, vp: 1 }, '영구: 모든 카드 수액 비용 −1 · 승점 +1'),
    B('b_kiln', '숯가마', '🔥', { pebble: 1, twig: 1 }, { disc: { pebble: 1 }, vp: 1 }, '영구: 모든 카드 조약돌 비용 −1 · 승점 +1'),
    B('b_jamkitchen', '열매 조리실', '🍯', { twig: 1, pebble: 1, sap: 1 }, { disc: { berry: 1 }, vp: 1 }, '영구: 모든 카드 열매 비용 −1 · 승점 +1'),
    B('b_lookout', '망루', '🗼', { twig: 2, pebble: 1 }, { vpPerBuilding: 1 }, '최종: 내 건물 1채마다 승점 +1'),
    B('b_market', '숲속 시장', '🏪', { twig: 1, berry: 1 }, { res: { twig: 1, sap: 1, pebble: 1 }, vp: 1 }, '즉시: 잔가지·수액·조약돌 각 +1 · 승점 +1'),
    B('b_sacredgrove', '고목 성소', '🗿', { sap: 1, berry: 2 }, { vp: 3 }, '최종: 승점 +3'),
    B('b_bakery', '도토리 빵집', '🥧', { twig: 1, berry: 1 }, { res: { berry: 2 }, prod: { berry: 1 } }, '즉시: 열매 +2 · 생산: 열매 +1'),
    B('b_watermill', '물레방아', '⚙️', { twig: 2, pebble: 1 }, { prod: { twig: 1, sap: 1, pebble: 1 } }, '생산: 잔가지·수액·조약돌 각 +1'),
    B('b_herbgarden', '약초 밭', '🌿', { sap: 1, berry: 1 }, { res: { sap: 1 }, prod: { sap: 1, berry: 1 } }, '즉시: 수액 +1 · 생산: 수액 +1, 열매 +1'),
    B('b_wayshrine', '길목 이정표', '🪧', { twig: 1, pebble: 1 }, { prepBonus: { berry: 1 } }, '영구: 계절 준비 시마다 열매 +1'),
    B('b_stonetower', '돌무지 탑', '🪨', { pebble: 2, sap: 1 }, { vpPerResident: 1 }, '최종: 내 주민 1명마다 승점 +1'),

    /* ── 주민 18종 (건물과 1:1 짝 — 짝 건물 보유 시 무료 입주) ── */
    R('r_woodcutter', '나무꾼', '🪓', { twig: 1 }, 'b_twighut', { res: { twig: 2 } }, '즉시: 잔가지 +2 · [잔가지 오두막 보유 시 무료]'),
    R('r_sapper', '수액지기', '🍶', { twig: 1 }, 'b_sapstill', { res: { sap: 2 } }, '즉시: 수액 +2 · [수액 증류소 보유 시 무료]'),
    R('r_mason', '석공', '⛏️', { twig: 1 }, 'b_stonewall', { res: { pebble: 2 } }, '즉시: 조약돌 +2 · [돌담 공방 보유 시 무료]'),
    R('r_forager', '열매지기', '🍓', { twig: 1 }, 'b_berrybarn', { res: { berry: 2 } }, '즉시: 열매 +2 · [열매 창고 보유 시 무료]'),
    R('r_innkeeper', '여관 주인', '🛎️', { berry: 1 }, 'b_inn', { res: { berry: 1 }, draw: 1 }, '즉시: 열매 +1 · 카드 1장 뽑기 · [나그네 여관 보유 시 무료]'),
    R('r_scholar', '서재지기', '📚', { sap: 1 }, 'b_library', { draw: 2 }, '즉시: 카드 2장 뽑기 · [이끼 서재 보유 시 무료]'),
    R('r_carpenter', '목수', '🪚', { twig: 2 }, 'b_carpenter', { res: { pebble: 2 }, vp: 1 }, '즉시: 조약돌 +2 · 승점 +1 · [다듬이 공방 보유 시 무료]'),
    R('r_wellkeeper', '우물지기', '💦', { pebble: 2 }, 'b_pump', { res: { sap: 1, berry: 1 }, vp: 1 }, '즉시: 수액 +1 · 열매 +1 · 승점 +1 · [이슬 펌프 보유 시 무료]'),
    R('r_kilnkeeper', '숯가마지기', '🪵', { twig: 1 }, 'b_kiln', { prod: { pebble: 1 } }, '생산: 조약돌 +1 · [숯가마 보유 시 무료]'),
    R('r_cook', '요리사', '🍲', { pebble: 1 }, 'b_jamkitchen', { res: { berry: 2, sap: 1 } }, '즉시: 열매 +2 · 수액 +1 · [열매 조리실 보유 시 무료]'),
    R('r_watcher', '망루지기', '🔭', { sap: 1 }, 'b_lookout', { vpPerPair: 1 }, '최종: 완성된 짝 1쌍마다 승점 +1 · [망루 보유 시 무료]'),
    R('r_merchant', '행상인', '👜', { berry: 2 }, 'b_market', { res: { twig: 1, pebble: 1 }, draw: 1 }, '즉시: 잔가지 +1 · 조약돌 +1 · 카드 1장 뽑기 · [숲속 시장 보유 시 무료]'),
    R('r_keeper', '성소지기', '🕯️', { sap: 1, berry: 1 }, 'b_sacredgrove', { vp: 2 }, '최종: 승점 +2 · [고목 성소 보유 시 무료]'),
    R('r_baker', '빵지기', '🥖', { twig: 2 }, 'b_bakery', { res: { berry: 2 }, vp: 1 }, '즉시: 열매 +2 · 승점 +1 · [도토리 빵집 보유 시 무료]'),
    R('r_miller', '방앗간지기', '🌊', { pebble: 1 }, 'b_watermill', { res: { twig: 1, sap: 1 } }, '즉시: 잔가지 +1 · 수액 +1 · [물레방아 보유 시 무료]'),
    R('r_herbalist', '약초지기', '🌱', { berry: 1 }, 'b_herbgarden', { prod: { berry: 1 } }, '생산: 열매 +1 · [약초 밭 보유 시 무료]'),
    R('r_weaver', '엮는 이', '🧶', { twig: 1 }, 'b_wayshrine', { prepBonus: { twig: 1 } }, '영구: 계절 준비 시마다 잔가지 +1 · [길목 이정표 보유 시 무료]'),
    R('r_stonekeeper', '돌탑지기', '🧙', { pebble: 1, sap: 1 }, 'b_stonetower', { vp: 2, draw: 1 }, '즉시: 카드 1장 뽑기 · 최종: 승점 +2 · [돌무지 탑 보유 시 무료]')
  ];
  var CARD_BY_ID = {};
  (function () {
    for (var i = 0; i < CARDS.length; i++) { CARDS[i].idx = i; CARD_BY_ID[CARDS[i].id] = CARDS[i]; }
  })();

  /* =====================================================================
     4. 규칙 헬퍼 — 할인/비용 · 생산 · 뽑기 · 점수
     ===================================================================== */
  function discountFor(s, seat) {
    var p = s.players[seat], d = zeroRes(), i, k;
    for (i = 0; i < p.village.length; i++) {
      var c = CARD_BY_ID[p.village[i]];
      if (c && c.eff && c.eff.disc) for (k = 0; k < RES_KEYS.length; k++) d[RES_KEYS[k]] += num(c.eff.disc[RES_KEYS[k]], 0);
    }
    return d;
  }
  /* 카드 실비용 — 짝 건물 보유 주민은 무료(0), 그 외에는 영구 할인 반영(자원별 0 미만 불가) */
  function cardCostFor(s, seat, card) {
    var p = s.players[seat], out = zeroRes(), total = 0, k, free = false;
    if (!card) return { free: false, cost: out, total: 0 };
    if (card.kind === 'resident' && card.pair && p.village.indexOf(card.pair) >= 0) free = true;
    if (!free) {
      var d = discountFor(s, seat);
      for (k = 0; k < RES_KEYS.length; k++) {
        var rk = RES_KEYS[k];
        var v = Math.max(0, num(card.cost[rk], 0) - d[rk]);
        out[rk] = v; total += v;
      }
    }
    return { free: free, cost: out, total: total };
  }
  function canAfford(p, cost) {
    for (var i = 0; i < RES_KEYS.length; i++) { var k = RES_KEYS[i]; if (p.res[k] < num(cost[k], 0)) return false; }
    return true;
  }
  function payCost(p, cost) {
    for (var i = 0; i < RES_KEYS.length; i++) { var k = RES_KEYS[i]; p.res[k] -= num(cost[k], 0); }
  }
  /* 생산 — 마을 카드(건물·주민)의 prod 합계를 자원에 더한다 */
  function gainProduction(s, seat) {
    var p = s.players[seat], gained = zeroRes(), i, k;
    for (i = 0; i < p.village.length; i++) {
      var c = CARD_BY_ID[p.village[i]];
      if (c && c.eff && c.eff.prod) for (k = 0; k < RES_KEYS.length; k++) gained[RES_KEYS[k]] += num(c.eff.prod[RES_KEYS[k]], 0);
    }
    for (k = 0; k < RES_KEYS.length; k++) {
      var rk = RES_KEYS[k];
      if (gained[rk] > 0) p.res[rk] = Math.min(RES_CAP, p.res[rk] + gained[rk]);
    }
    return gained;
  }
  /* 계절 준비 보너스 — prepare 로 다음 계절에 들어갈 때마다 자원 + */
  function gainPrepBonus(s, seat) {
    var p = s.players[seat], gained = zeroRes(), i, k;
    for (i = 0; i < p.village.length; i++) {
      var c = CARD_BY_ID[p.village[i]];
      if (c && c.eff && c.eff.prepBonus) for (k = 0; k < RES_KEYS.length; k++) gained[RES_KEYS[k]] += num(c.eff.prepBonus[RES_KEYS[k]], 0);
    }
    for (k = 0; k < RES_KEYS.length; k++) {
      var rk = RES_KEYS[k];
      if (gained[rk] > 0) p.res[rk] = Math.min(RES_CAP, p.res[rk] + gained[rk]);
    }
    return gained;
  }
  /* 덱에서 count장 뽑기 — 손패 한도(8) 초과분은 버림 더미로. 덱이 비면 버림 더미를 섞어 재활용 */
  function drawCards(s, seat, count, rng) {
    var cfg = params(s.gameMode), p = s.players[seat], drawn = 0, kept = 0, i;
    if (typeof rng !== 'function') rng = function () { return 0.5; };
    count = Math.max(0, num(count, 0));
    for (i = 0; i < count; i++) {
      if (!s.deck.length) {
        if (!s.discard.length) break;
        s.deck = shuffleArr(s.discard.slice(), rng);
        s.discard = [];
      }
      var cid = s.deck.pop();
      if (!cid) continue;
      drawn++;
      if (p.hand.length < cfg.handMax) { p.hand.push(cid); kept++; }
      else s.discard.push(cid);
    }
    return { drawn: drawn, kept: kept };
  }
  function applyImmediate(s, seat, card, rng) {
    var p = s.players[seat], e = (card && card.eff) ? card.eff : {}, k;
    if (e.res) {
      for (k = 0; k < RES_KEYS.length; k++) {
        var rk = RES_KEYS[k], amt = num(e.res[rk], 0);
        if (amt > 0) p.res[rk] = Math.min(RES_CAP, p.res[rk] + amt);
      }
    }
    if (e.draw) drawCards(s, seat, num(e.draw, 0), rng);
  }

  /* 최종 점수 — 카드 승점 + 스케일 승점(vpPerBuilding/Resident/Pair) + 이벤트 선점 승점 */
  function scoreOf(s, seat) {
    var p = s.players[seat], v = 0, has = {}, nb = 0, nr = 0, pairs = 0, i;
    for (i = 0; i < p.village.length; i++) {
      var c = CARD_BY_ID[p.village[i]];
      if (!c) continue;
      has[c.id] = true;
      if (c.kind === 'building') nb++; else nr++;
    }
    for (i = 0; i < p.village.length; i++) {
      var r = CARD_BY_ID[p.village[i]];
      if (r && r.kind === 'resident' && r.pair && has[r.pair]) pairs++;
    }
    for (i = 0; i < p.village.length; i++) {
      var cc = CARD_BY_ID[p.village[i]];
      if (!cc) continue;
      var e = cc.eff || {};
      v += num(e.vp, 0);
      if (e.vpPerBuilding) v += num(e.vpPerBuilding, 0) * nb;
      if (e.vpPerResident) v += num(e.vpPerResident, 0) * nr;
      if (e.vpPerPair) v += num(e.vpPerPair, 0) * pairs;
    }
    for (i = 0; i < s.events.length; i++) {
      if (s.events[i].owner === seat) {
        var loc = LOC_BY_ID[s.events[i].id];
        if (loc) v += num(loc.vp, 0);
      }
    }
    return v;
  }

  function finalize(s) {
    var i, scores = [], top = -Infinity, tied = [];
    for (i = 0; i < s.n; i++) {
      var sc = scoreOf(s, i);
      scores.push(sc);
      if (sc > top) top = sc;
    }
    for (i = 0; i < s.n; i++) if (scores[i] === top) tied.push(i);
    s.scores = scores;
    s.tied = tied.length > 1 ? tied.slice() : [];
    s.winner = tied.length === 1 ? tied[0] : -1;
    s.over = true;
    s.phase = 'over';
    setEvent(s, 'end', s.winner,
      tied.length === 1
        ? (s.players[s.winner].name + ' 우승! (' + top + '점)')
        : ('공동 우승! (' + top + '점)'));
  }
  function allDone(s) {
    for (var i = 0; i < s.n; i++) if (!s.players[i].done) return false;
    return true;
  }
  function advanceTurn(s) {
    var n = s.n, i, cand;
    for (i = 1; i <= n; i++) {
      cand = (s.turn + i) % n;
      if (!s.players[cand].done) { s.turn = cand; return true; }
    }
    return false;
  }

  /* =====================================================================
     5. createState — 초기 상태 (RTDB 안전 JSON)
     ===================================================================== */
  function createState(players, setup, rng) {
    if (typeof rng !== 'function') rng = function () { return 0.5; };
    setup = setup || {};
    var mode = modeOf(setup);
    var cfg = params(mode);
    var ros = roster(players, setup, MIN_P, MAX_P);
    var n = ros.n, i;

    var deck = [];
    for (i = 0; i < CARDS.length; i++) deck.push(CARDS[i].id);
    shuffleArr(deck, rng);

    var pls = [];
    for (i = 0; i < n; i++) {
      pls.push({
        name: ros.names[i], bot: ros.bots[i] === true,
        seasonIdx: 0, workers: cfg.startWorkers,
        res: zeroRes(), village: [], hand: [], done: false
      });
    }
    var meadow = [];
    for (i = 0; i < cfg.meadowN; i++) { if (deck.length) meadow.push(deck.pop()); }
    var events = [];
    for (i = 0; i < EVENT_LOCS.length; i++) events.push({ id: EVENT_LOCS[i].id, owner: -1 });

    var modeLabel = mode === 'speed' ? '스피드(봄·여름·가을 3계절 · 마을 10칸)' : '클래식(겨울·봄·여름·가을 4계절 · 마을 15칸)';
    return {
      v: VERSION, key: KEY, gameMode: mode, n: n,
      phase: 'play', turn: 0, seq: 0, over: false,
      winner: -1, tied: [], scores: fill(n, 0),
      players: pls, meadow: meadow, deck: deck, discard: [], events: events,
      lastEvent: { type: 'start', seat: -1, msg: '숲속 마을 시작! ' + modeLabel + ' — 각자 일꾼 ' + cfg.startWorkers + '명으로 출발합니다.' }
    };
  }

  /* =====================================================================
     6. applyAction
        · {type:'place', loc}   일꾼 1명 배치 (공개 장소 보상 / 이벤트 선착 승점)
        · {type:'take', idx}    일꾼 1명을 숲 시장 카드에 배치해 쟁이기(비용 지불 → 마을)
        · {type:'play', idx}    손패 카드 플레이(비용 지불 → 마을 · 일꾼 소모 없음)
        · {type:'prepare'}      일꾼이 0일 때 다음 계절 준비(또는 마지막 계절이면 마무리)
     ===================================================================== */
  function applyAction(state0, seat, action, rng) {
    if (!state0 || typeof state0 !== 'object') return badAction(state0, 'bad_state');
    if (state0.over === true || state0.phase === 'over') return badAction(state0, 'over');
    if (!isInt(seat) || seat < 0 || seat >= state0.n) return badAction(state0, 'bad_seat');
    if (!action || typeof action !== 'object') return badAction(state0, 'bad_action');
    if (state0.turn !== seat) return badAction(state0, 'not_your_turn');
    if (typeof rng !== 'function') rng = function () { return 0.5; };

    var s = clone(state0);
    var p = s.players[seat];
    var cfg = params(s.gameMode);
    var type = action.type;
    var i, k;

    if (s.phase !== 'play') return badAction(state0, 'bad_phase');

    /* ── prepare: 일꾼 0일 때만. 다음 계절 진입 또는 마지막 계절 마무리 ── */
    if (type === 'prepare') {
      if (p.done) return badAction(state0, 'done');
      if (p.workers > 0) return badAction(state0, 'workers_left');
      var seasons = cfg.seasons;
      if (p.seasonIdx >= seasons.length - 1) {
        p.done = true;
        setEvent(s, 'finish', seat, p.name + ' — ' + SEASON_INFO[seasons[p.seasonIdx]].name + ' 마무리! 최종 점수를 기다립니다.');
        bumpSeq(s);
        if (allDone(s)) finalize(s);
        else advanceTurn(s);
        return okState(s);
      }
      p.seasonIdx += 1;
      var sn = seasons[p.seasonIdx], info = SEASON_INFO[sn];
      var prepGain = gainPrepBonus(s, seat);
      p.workers = info.workerBonus;
      var parts = [];
      if (prepGain.twig + prepGain.sap + prepGain.pebble + prepGain.berry > 0) parts.push('준비 보너스 ' + resStr(prepGain));
      if (info.workerBonus > 0) parts.push('일꾼 +' + info.workerBonus);
      if (info.production) {
        var prodGain = gainProduction(s, seat);
        if (prodGain.twig + prodGain.sap + prodGain.pebble + prodGain.berry > 0) parts.push('생산 ' + resStr(prodGain));
      }
      if (info.draw > 0) {
        var dr = drawCards(s, seat, info.draw, rng);
        parts.push('카드 ' + dr.drawn + '장 뽑기');
      }
      setEvent(s, 'prepare', seat, p.name + ' — ' + info.emoji + ' ' + info.name + ' 진입: ' + (parts.length ? parts.join(' · ') : '새 계절 시작'));
      bumpSeq(s);
      advanceTurn(s);
      return okState(s);
    }

    /* ── place: 일꾼 배치 ── */
    if (type === 'place') {
      if (p.workers < 1) return badAction(state0, 'no_workers');
      var locId = action.loc !== undefined ? action.loc : action.location;
      var loc = LOC_BY_ID[locId];
      if (!loc) return badAction(state0, 'bad_location');
      if (loc.kind === 'event') {
        var ev = s.events[EVENT_INDEX[loc.id]];
        if (!ev || ev.owner >= 0) return badAction(state0, 'event_claimed');
        if (p.village.length < num(loc.minVillage, 0)) return badAction(state0, 'goal_not_met');
        p.workers -= 1;
        ev.owner = seat;
        setEvent(s, 'place', seat, p.name + ' — ' + loc.emoji + ' ' + loc.name + ' 선점! (+' + loc.vp + '점)');
        bumpSeq(s);
        advanceTurn(s);
        return okState(s);
      }
      p.workers -= 1;
      var got = zeroRes();
      if (loc.reward) {
        for (k = 0; k < RES_KEYS.length; k++) {
          var rk = RES_KEYS[k], amt = num(loc.reward[rk], 0);
          if (amt > 0) { p.res[rk] = Math.min(RES_CAP, p.res[rk] + amt); got[rk] += amt; }
        }
      }
      var gotDraw = 0;
      if (loc.draw) gotDraw = drawCards(s, seat, loc.draw, rng).drawn;
      var lparts = [];
      if (got.twig + got.sap + got.pebble + got.berry > 0) lparts.push(resStr(got));
      if (gotDraw > 0) lparts.push('카드 ' + gotDraw + '장');
      setEvent(s, 'place', seat, p.name + ' — ' + loc.emoji + ' ' + loc.name + '에서 ' + (lparts.length ? lparts.join(' · ') : '보상 없음'));
      bumpSeq(s);
      advanceTurn(s);
      return okState(s);
    }

    /* ── take: 숲 시장 카드 쟁이기 (일꾼 1명 소모) ── */
    if (type === 'take') {
      if (p.workers < 1) return badAction(state0, 'no_workers');
      var mi = num(action.idx, -1);
      if (!isInt(mi) || mi < 0 || mi >= s.meadow.length) return badAction(state0, 'bad_card');
      var cid = s.meadow[mi];
      var card = CARD_BY_ID[cid];
      if (!card) return badAction(state0, 'bad_card');
      if (p.village.length >= cfg.villageMax) return badAction(state0, 'village_full');
      var ci = cardCostFor(s, seat, card);
      if (!canAfford(p, ci.cost)) return badAction(state0, 'not_enough_res');
      payCost(p, ci.cost);
      p.workers -= 1;
      s.meadow.splice(mi, 1);
      p.village.push(cid);
      /* 시장 보충 — 덱(없으면 버림 더미 재활용)에서 1장 */
      if (!s.deck.length && s.discard.length) { s.deck = shuffleArr(s.discard.slice(), rng); s.discard = []; }
      if (s.deck.length) s.meadow.push(s.deck.pop());
      applyImmediate(s, seat, card, rng);
      setEvent(s, 'take', seat, p.name + ' — [' + card.name + '] ' + (ci.free ? '무료로 쟁여 마을에 세움' : '쟁여 마을에 세움 (' + costStr(ci.cost) + ')') + ' · 일꾼 −1');
      bumpSeq(s);
      advanceTurn(s);
      return okState(s);
    }

    /* ── play: 손패에서 플레이 (일꾼 소모 없음) ── */
    if (type === 'play') {
      var hi = num(action.idx, -1);
      if (!isInt(hi) || hi < 0 || hi >= p.hand.length) return badAction(state0, 'bad_card');
      var hcid = p.hand[hi];
      var hcard = CARD_BY_ID[hcid];
      if (!hcard) return badAction(state0, 'bad_card');
      if (p.village.length >= cfg.villageMax) return badAction(state0, 'village_full');
      var hcost = cardCostFor(s, seat, hcard);
      if (!canAfford(p, hcost.cost)) return badAction(state0, 'not_enough_res');
      payCost(p, hcost.cost);
      p.hand.splice(hi, 1);
      p.village.push(hcid);
      applyImmediate(s, seat, hcard, rng);
      setEvent(s, 'play', seat, p.name + ' — [' + hcard.name + '] ' + (hcost.free ? '무료 입주!' : '플레이 (' + costStr(hcost.cost) + ')'));
      bumpSeq(s);
      advanceTurn(s);
      return okState(s);
    }

    return badAction(state0, 'bad_action');
  }

  /* =====================================================================
     7. projectForPlayer — 비밀 완전 마스킹 (원본 불변)
        · 타인의 손패(hand) → [] + handCount
        · 덱(deck) · 버림 더미(discard) → [] + deckCount / discardCount
        · 공개 정보: 마을·일꾼·자원·계절·이벤트·공개 시장(meadow)·손패/마을 개수
     ===================================================================== */
  function projectForPlayer(state, seat) {
    if (!state || typeof state !== 'object') return state;
    var s = clone(state);
    var n = s.n, i;
    var isSeat = isInt(seat) && seat >= 0 && seat < n;
    s.deck = [];
    s.discard = [];
    s.deckCount = Array.isArray(state.deck) ? state.deck.length : 0;
    s.discardCount = Array.isArray(state.discard) ? state.discard.length : 0;
    for (i = 0; i < n; i++) {
      var rawP = (state.players && state.players[i]) ? state.players[i] : {};
      var pj = s.players[i];
      pj.handCount = Array.isArray(rawP.hand) ? rawP.hand.length : 0;
      if (!(isSeat && i === seat)) pj.hand = [];
    }
    return s;
  }

  /* =====================================================================
     8. normalize — RTDB null/빈배열/희소배열 파괴 복구
     ===================================================================== */
  function normCardArr(x) {
    var raw = toArr(x), out = [];
    for (var i = 0; i < raw.length; i++) {
      var v = raw[i];
      if (typeof v === 'string' && CARD_BY_ID[v]) out.push(v);
    }
    return out;
  }
  function normalize(state) {
    if (!state || typeof state !== 'object') state = {};
    var mode = state.gameMode === 'classic' ? 'classic' : 'speed';
    var cfg = params(mode);
    var n = clampInt(state.n, MIN_P, MAX_P, MIN_P);
    var i, k;

    var rawP = toArr(state.players), players = [];
    for (i = 0; i < n; i++) {
      var p = (rawP[i] && typeof rawP[i] === 'object') ? rawP[i] : {};
      var resRaw = (p.res && typeof p.res === 'object') ? p.res : {};
      var res = {};
      for (k = 0; k < RES_KEYS.length; k++) res[RES_KEYS[k]] = clampInt(resRaw[RES_KEYS[k]], 0, RES_CAP, 0);
      players.push({
        name: str(p.name, '플레이어' + (i + 1), 12),
        bot: p.bot === true,
        seasonIdx: clampInt(p.seasonIdx, 0, cfg.seasons.length - 1, 0),
        workers: clampInt(p.workers, 0, 99, 0),
        res: res,
        village: normCardArr(p.village),
        hand: normCardArr(p.hand),
        done: p.done === true
      });
    }

    var meadow = normCardArr(state.meadow);
    var deck = normCardArr(state.deck);
    var discard = normCardArr(state.discard);

    var rawEv = toArr(state.events), events = [];
    for (i = 0; i < EVENT_LOCS.length; i++) {
      var src = (rawEv[i] && typeof rawEv[i] === 'object') ? rawEv[i] : {};
      events.push({ id: EVENT_LOCS[i].id, owner: clampInt(src.owner, -1, n - 1, -1) });
    }

    var phase = state.phase === 'over' ? 'over' : 'play';
    var over = state.over === true || phase === 'over';
    if (over) phase = 'over';

    var tiedRaw = toArr(state.tied), tied = [];
    for (i = 0; i < tiedRaw.length; i++) {
      var tv = num(tiedRaw[i], -1);
      if (isInt(tv) && tv >= 0 && tv < n && tied.indexOf(tv) < 0) tied.push(tv);
    }
    var le = (state.lastEvent && typeof state.lastEvent === 'object') ? state.lastEvent : {};
    var turn = clampInt(state.turn, 0, n - 1, 0);
    if (!over && players[turn] && players[turn].done) {
      for (i = 1; i <= n; i++) {
        var cand = (turn + i) % n;
        if (!players[cand].done) { turn = cand; break; }
      }
    }
    return {
      v: VERSION, key: KEY, gameMode: mode, n: n,
      phase: phase, turn: turn,
      seq: Math.max(0, num(state.seq, 0)), over: over,
      winner: clampInt(state.winner, -1, n - 1, -1),
      tied: tied,
      scores: toDenseNum(state.scores, n, 0),
      players: players, meadow: meadow, deck: deck, discard: discard, events: events,
      lastEvent: { type: str(le.type, '', 24), seat: clampInt(le.seat, -1, n - 1, -1), msg: str(le.msg, '', 480) }
    };
  }

  /* =====================================================================
     9. 봇 AI — 카드 가치 평가 · 장소/시장/손패 비교 · 이벤트 선점 · 계절 준비
     ===================================================================== */
  var RV = 1.0;     /* 자원 1개 가치 */
  var VPW = 2.5;    /* 승점 1점 가치 */
  var DRAWV = 1.6;  /* 카드 1장 뽑기 가치(손패 여유에 비례) */
  var DISC_W = 2.5; /* 영구 할인 1포인트 가치 */
  var CARD_PREMIUM = 2.0; /* 카드를 하나 마을에 펼치는 구조적 가치(짝·이벤트 목표·엔진) */

  function prodTriggersFor(s, seat) {
    var cfg = params(s.gameMode), p = s.players[seat], t = 0;
    for (var i = p.seasonIdx + 1; i < cfg.seasons.length; i++) if (SEASON_INFO[cfg.seasons[i]].production) t++;
    return t;
  }
  function prepTransitionsFor(s, seat) {
    var cfg = params(s.gameMode), p = s.players[seat];
    return Math.max(0, cfg.seasons.length - 1 - p.seasonIdx);
  }
  /* 남은 계절에 따른 자원 1개의 시간 가치 — 마지막 계절에는 쓸 기회가 없어 크게 낮아진다 */
  var BASE_BY_REMAIN = [0.35, 0.8, 0.95, 1.0];
  function resourceBase(s, seat) {
    var rem = prepTransitionsFor(s, seat);
    if (rem < 0) rem = 0;
    if (rem > 3) rem = 3;
    return BASE_BY_REMAIN[rem];
  }
  function cardValue(s, seat, card) {
    var p = s.players[seat], cfg = params(s.gameMode), e = (card && card.eff) ? card.eff : {}, v = 0, k, i;
    var trig = prodTriggersFor(s, seat);
    var trans = prepTransitionsFor(s, seat);
    var base = resourceBase(s, seat);
    var has = {}, nb = 0, nr = 0, pairs = 0;
    for (i = 0; i < p.village.length; i++) {
      var c = CARD_BY_ID[p.village[i]];
      if (!c) continue;
      has[c.id] = true;
      if (c.kind === 'building') nb++; else nr++;
    }
    for (i = 0; i < p.village.length; i++) {
      var rc = CARD_BY_ID[p.village[i]];
      if (rc && rc.kind === 'resident' && rc.pair && has[rc.pair]) pairs++;
    }
    if (card.kind === 'resident' && card.pair) {
      if (has[card.pair]) pairs++;
    } else if (card.kind === 'building') {
      for (i = 0; i < p.village.length; i++) {
        var qc = CARD_BY_ID[p.village[i]];
        if (qc && qc.kind === 'resident' && qc.pair === card.id) pairs++;
      }
    }
    var pb = nb + (card.kind === 'building' ? 1 : 0);
    var pr = nr + (card.kind === 'resident' ? 1 : 0);
    if (e.prod) for (k = 0; k < RES_KEYS.length; k++) v += num(e.prod[RES_KEYS[k]], 0) * trig * base * RV;
    if (e.res) for (k = 0; k < RES_KEYS.length; k++) v += num(e.res[RES_KEYS[k]], 0) * base * RV;
    if (e.draw) {
      var space = Math.max(0, cfg.handMax - p.hand.length);
      var avail = s.deck.length + s.discard.length;
      v += Math.min(num(e.draw, 0), space, avail) * drawUnitValue(s, seat);
    }
    if (e.vp) v += num(e.vp, 0) * VPW;
    if (e.vpPerBuilding) v += num(e.vpPerBuilding, 0) * pb * VPW;
    if (e.vpPerResident) v += num(e.vpPerResident, 0) * pr * VPW;
    if (e.vpPerPair) v += num(e.vpPerPair, 0) * pairs * VPW;
    if (e.disc) for (k = 0; k < RES_KEYS.length; k++) v += num(e.disc[RES_KEYS[k]], 0) * DISC_W * (trans > 0 ? 1 : 0.25);
    if (e.prepBonus) for (k = 0; k < RES_KEYS.length; k++) v += num(e.prepBonus[RES_KEYS[k]], 0) * trans * base * RV;
    return v + CARD_PREMIUM;
  }

  /* 카드 1장 뽑기의 현재 가치 — 손패 여유(8칸)에 비례, 덱+버림이 비면 0 */
  function drawUnitValue(s, seat) {
    var cfg = params(s.gameMode), p = s.players[seat];
    var space = Math.max(0, cfg.handMax - p.hand.length);
    if (!space) return 0;
    var avail = s.deck.length + s.discard.length;
    if (!avail) return 0;
    return DRAWV * (space / cfg.handMax) * (avail < space ? avail / space : 1);
  }
  /* 자원별 현재 수요 가중치 — 시간 가치(base)를 바탕으로, 지을 가치가 큰 상위 2장의 부족 자원에 집중 */
  function resourceWeights(s, seat) {
    var p = s.players[seat], base = resourceBase(s, seat), w = zeroRes(), need = zeroRes(), i, k, kk;
    var wants = [];
    function addWant(card, fromHand) {
      var ci = cardCostFor(s, seat, card);
      if (ci.free) return;
      var net = cardValue(s, seat, card) - ci.total * base * RV;
      if (net <= 1.0) return;
      var totalMissing = 0;
      for (kk = 0; kk < RES_KEYS.length; kk++) totalMissing += Math.max(0, ci.cost[RES_KEYS[kk]] - p.res[RES_KEYS[kk]]);
      if (totalMissing <= 0) return; /* 이미 지을 수 있음 → 수요 없음 */
      wants.push({ card: card, ci: ci, net: net, hand: fromHand });
    }
    for (i = 0; i < p.hand.length; i++) { var c = CARD_BY_ID[p.hand[i]]; if (c) addWant(c, true); }
    for (i = 0; i < s.meadow.length; i++) { var m = CARD_BY_ID[s.meadow[i]]; if (m) addWant(m, false); }
    wants.sort(function (a, b) { return (b.net + (b.hand ? 0.3 : 0)) - (a.net + (a.hand ? 0.3 : 0)); });
    var top = wants.slice(0, 2);
    for (i = 0; i < top.length; i++) {
      var wgt = Math.min(3, top[i].net - 1.0);
      for (kk = 0; kk < RES_KEYS.length; kk++) {
        var rk = RES_KEYS[kk];
        var shortfall = top[i].ci.cost[rk] - p.res[rk];
        if (shortfall > 0) need[rk] += Math.min(shortfall, 2) * wgt;
      }
    }
    var needMax = 0;
    for (k = 0; k < RES_KEYS.length; k++) { if (need[RES_KEYS[k]] > needMax) needMax = need[RES_KEYS[k]]; }
    for (k = 0; k < RES_KEYS.length; k++) {
      var rk = RES_KEYS[k];
      w[rk] = base * (needMax > 0 ? (1.0 + 0.35 * (need[rk] / needMax)) : 1.0);
      if (need[rk] === 0 && p.res[rk] >= 3) w[rk] = Math.min(w[rk], base * 0.45);
      if (p.res[rk] >= 8) w[rk] = Math.min(w[rk], base * 0.3);
    }
    return w;
  }

  /* 자원 장소의 '카드 완성 보너스' — 이 장소 보상으로 손패·시장의 카드를 지금 지을 수 있게 되면 그 이득을 더한다 */
  function unlockBonusForReward(s, seat, reward, base) {
    var p = s.players[seat], bonus = 0, list = [], i, kk;
    function push(card, factor) {
      var ci = cardCostFor(s, seat, card);
      if (ci.free || canAfford(p, ci.cost)) return;
      var net = cardValue(s, seat, card) - ci.total * base * RV;
      if (net <= 1.0) return;
      var missing = 0;
      for (kk = 0; kk < RES_KEYS.length; kk++) missing += Math.max(0, ci.cost[RES_KEYS[kk]] - p.res[RES_KEYS[kk]]);
      if (missing <= 0) return;
      list.push({ ci: ci, net: net * factor, missing: missing });
    }
    for (i = 0; i < p.hand.length; i++) { var c = CARD_BY_ID[p.hand[i]]; if (c) push(c, 1.0); }
    for (i = 0; i < s.meadow.length; i++) { var m = CARD_BY_ID[s.meadow[i]]; if (m) push(m, 0.75); }
    list.sort(function (a, b) { return b.net - a.net; });
    for (i = 0; i < list.length && i < 2; i++) {
      var w = list[i], covered = 0;
      for (kk = 0; kk < RES_KEYS.length; kk++) {
        var rk = RES_KEYS[kk];
        var miss = Math.max(0, w.ci.cost[rk] - p.res[rk]);
        covered += Math.min(miss, num(reward && reward[rk], 0));
      }
      var f = Math.min(1, covered / w.missing);
      bonus += w.net * 0.9 * f * f;
    }
    return Math.min(bonus, 8);
  }

  function botAction(s, seat) {
    var p = s.players[seat], cfg = params(s.gameMode);
    var best = null, bestHand = null, bestEvent = null;
    var rw = resourceWeights(s, seat);
    var dv = drawUnitValue(s, seat);
    var base = resourceBase(s, seat);
    function consider(util, action) {
      if (util > 0.01 && (!best || util > best.util)) best = { util: util, action: action };
    }
    var i, k;
    var full = p.village.length >= cfg.villageMax;

    /* 1) 손패에서 바로 플레이 (일꾼 소모 없음) — 가장 좋은 한 수를 기억 */
    if (!full) {
      for (i = 0; i < p.hand.length; i++) {
        var card = CARD_BY_ID[p.hand[i]];
        if (!card) continue;
        var ci = cardCostFor(s, seat, card);
        if (!canAfford(p, ci.cost)) continue;
        var net = cardValue(s, seat, card) - ci.total * base * RV;
        if (net > 0.25 && (!bestHand || net > bestHand.util)) bestHand = { util: net, action: { type: 'play', idx: i } };
      }
    }

    if (p.workers >= 1) {
      /* 2) 장소 배치 */
      for (i = 0; i < LOCATIONS.length; i++) {
        var loc = LOCATIONS[i];
        if (loc.kind === 'event') {
          var ev = s.events[EVENT_INDEX[loc.id]];
          if (ev && ev.owner < 0 && p.village.length >= num(loc.minVillage, 0)) {
            var evUtil = num(loc.vp, 0) * VPW;
            if (!bestEvent || evUtil > bestEvent.util) bestEvent = { util: evUtil, action: { type: 'place', loc: loc.id } };
            consider(evUtil, { type: 'place', loc: loc.id });
          }
        } else {
          var vloc = 0;
          if (loc.reward) {
            for (k = 0; k < RES_KEYS.length; k++) vloc += num(loc.reward[RES_KEYS[k]], 0) * rw[RES_KEYS[k]];
            vloc += unlockBonusForReward(s, seat, loc.reward, base);
          }
          if (loc.draw) {
            var space = Math.max(0, cfg.handMax - p.hand.length);
            var avail = s.deck.length + s.discard.length;
            vloc += Math.min(loc.draw, space, avail) * dv;
          }
          consider(vloc, { type: 'place', loc: loc.id });
        }
      }
      /* 3) 숲 시장에서 쟁이기 (일꾼 소모) */
      if (!full) {
        for (i = 0; i < s.meadow.length; i++) {
          var mcard = CARD_BY_ID[s.meadow[i]];
          if (!mcard) continue;
          var mci = cardCostFor(s, seat, mcard);
          if (!canAfford(p, mci.cost)) continue;
          var mnet = cardValue(s, seat, mcard) - mci.total * base * RV;
          if (mnet > 0.25) consider(mnet, { type: 'take', idx: i });
        }
      }
    }

    /* 우선순위: ① 빼앗길 수 있는 이벤트 선점 ② 일꾼을 쓰지 않는 손패 플레이 ③ 최선의 일꾼 행동 */
    if (bestEvent && (!bestHand || bestEvent.util >= bestHand.util * 0.6)) return bestEvent.action;
    if (bestHand) return bestHand.action;
    if (best) return best.action;
    if (p.workers === 0 && !p.done) return { type: 'prepare' };
    return null;
  }

  function nextBotAction(state, seat, rng) {
    if (!state || typeof state !== 'object') return null;
    if (state.over === true || state.phase === 'over') return null;
    if (!isInt(seat) || seat < 0 || seat >= state.n) return null;
    if (state.turn !== seat) return null;
    if (state.phase !== 'play') return null;
    var p = state.players[seat];
    if (!p || p.done) return null;
    return botAction(state, seat);
  }

  /* =====================================================================
     10. 플러그인 조립 · 메타 · 등록
     ===================================================================== */
  function buildPlugin(meta, impl) {
    var plugin = {
      meta: meta, modes: meta.modes,
      createState: impl.createState, applyAction: impl.applyAction,
      projectForPlayer: impl.projectForPlayer, normalize: impl.normalize,
      nextBotAction: impl.nextBotAction,
      renderView: null, onAction: null
    };
    plugin.renderView = impl.renderView || function (state, seat) {
      var view = plugin.projectForPlayer(state, seat);
      return {
        key: meta.key, name: meta.name, emoji: meta.emoji,
        phase: state && state.phase, over: !!(state && state.phase === 'over'),
        viewer: (typeof seat === 'number') ? seat : -1,
        message: (state && state.lastEvent && state.lastEvent.msg) ? state.lastEvent.msg : '',
        view: view
      };
    };
    plugin.onAction = impl.onAction || function (state, seat, action) {
      return plugin.applyAction(state, seat, action, function () { return 0.5; });
    };
    if (impl.extra) {
      for (var k in impl.extra) if (Object.prototype.hasOwnProperty.call(impl.extra, k)) plugin[k] = impl.extra[k];
    }
    return plugin;
  }

  var META = {
    key: KEY, name: '🌳 숲속 마을', emoji: '🌳',
    genre: 'strategy', genreName: '일꾼 배치 · 마을 빌딩',
    min: MIN_P, max: MAX_P, minP: MIN_P, maxP: MAX_P,
    bots: true, botTarget: 4, minutes: 30, isNew: true,
    desc: '숲속 마을에 일꾼을 보내 잔가지·수액·조약돌·열매를 모으고, 건물 18종과 주민 18종으로 나만의 마을을 꾸리는 일꾼 배치 타블로 빌딩 게임. 계절이 바뀔 때마다 새 일꾼과 생산·드로우 보너스를 받고, 짝이 맞는 주민은 무료로 입주시켜요!',
    intro: '겨울(스피드 모드는 봄)부터 시작해 각자 일꾼 2명을 가진 채 출발합니다. 차례에는 ① 일꾼 1명을 장소(자원 획득·카드 뽑기·선착 이벤트)나 숲 시장의 카드에 배치하거나, ② 손패의 카드를 비용을 내고 마을에 펼치거나(일꾼 소모 없음), ③ 일꾼을 모두 쓴 뒤에는 `prepare`로 다음 계절을 준비합니다. 봄에는 일꾼 +1과 생산, 여름에는 일꾼 +1과 카드 2장 뽑기, 가을에는 일꾼 +2와 생산이 주어지며, 가을까지 마치면 게임이 끝나 최종 점수를 계산합니다. 건물과 짝이 맞는 주민은 건물을 보유하고 있으면 비용 0으로 무료 입주! 최종 점수는 카드 승점 + 건물/주민/짝 스케일 승점 + 선점 이벤트 승점의 합입니다.',
    tags: ['숲속 마을', '에버델', '일꾼 배치', '워커 플레이스먼트', '타블로 빌딩', '마을 건설', '카드', '전략', '자원 관리', 'everdell', 'worker placement'],
    modes: {
      speed: { name: '⚡ 스피드 마을', emoji: '⚡', desc: '봄·여름·가을 3계절 · 마을 10칸 — 짧고 빠른 한 판' },
      classic: { name: '👑 클래식 사계절', emoji: '👑', desc: '겨울·봄·여름·가을 4계절 · 마을 15칸 — 정통 숲속 마을' }
    }
  };

  var HELPERS = {
    MODES_CFG: MODES_CFG, SEASON_INFO: SEASON_INFO, RES_KEYS: RES_KEYS, RES_NAMES: RES_NAMES, RES_EMOJI: RES_EMOJI,
    LOCATIONS: LOCATIONS, LOC_BY_ID: LOC_BY_ID, EVENT_LOCS: EVENT_LOCS, EVENT_INDEX: EVENT_INDEX,
    CARDS: CARDS, CARD_BY_ID: CARD_BY_ID, HAND_MAX: HAND_MAX, MEADOW_N: MEADOW_N, RES_CAP: RES_CAP,
    RV: RV, VPW: VPW, DRAWV: DRAWV, DISC_W: DISC_W, CARD_PREMIUM: CARD_PREMIUM,
    params: params, discountFor: discountFor, cardCostFor: cardCostFor, canAfford: canAfford,
    gainProduction: gainProduction, gainPrepBonus: gainPrepBonus, drawCards: drawCards,
    scoreOf: scoreOf, prodTriggersFor: prodTriggersFor, prepTransitionsFor: prepTransitionsFor,
    resourceBase: resourceBase, resourceWeights: resourceWeights, drawUnitValue: drawUnitValue, cardValue: cardValue,
    unlockBonusForReward: unlockBonusForReward
  };

  var PLUGIN = buildPlugin(META, {
    createState: createState, applyAction: applyAction, projectForPlayer: projectForPlayer,
    normalize: normalize, nextBotAction: nextBotAction,
    extra: { helpers: HELPERS }
  });

  /* =====================================================================
     Exports
     ===================================================================== */
  var GAMES = { everdell: PLUGIN };
  var PACK = {
    VERSION: VERSION,
    keys: [KEY],
    games: GAMES,
    everdell: PLUGIN,
    data: {
      cards: CARDS.map(function (c) {
        return {
          id: c.id, idx: c.idx, kind: c.kind, name: c.name, emoji: c.emoji,
          cost: clone(c.cost), pair: c.pair, eff: clone(c.eff), text: c.text
        };
      }),
      locations: LOCATIONS.map(function (l) {
        return { id: l.id, name: l.name, emoji: l.emoji, kind: l.kind, reward: l.reward ? clone(l.reward) : null, draw: l.draw || 0, vp: l.vp || 0, minVillage: l.minVillage || 0, desc: l.desc };
      }),
      seasons: SEASON_INFO,
      modes: MODES_CFG,
      events: EVENT_LOCS.map(function (l) { return { id: l.id, name: l.name, emoji: l.emoji, vp: l.vp, minVillage: l.minVillage }; })
    },
    helpers: HELPERS
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = PACK;
  root.BH_G26 = PACK;

  /* BH_PLUGINS 가 이미 로드돼 있으면 자동 등록 (이미 등록된 key 는 건너뜀) */
  try {
    if (root.BH_PLUGINS && typeof root.BH_PLUGINS.register === 'function') {
      if (!root.BH_PLUGINS.has(KEY)) root.BH_PLUGINS.register(PLUGIN);
    }
  } catch (e) { /* 레지스트리 등록 실패는 모듈 사용을 막지 않는다 */ }
})(typeof window !== 'undefined' ? window : globalThis);
