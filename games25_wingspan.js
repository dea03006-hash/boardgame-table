/* =====================================================================
   GAMES 25 — 🪶 새의 숲 (윙스팬 방식 생태 엔진빌딩) 독립 플러그인 모듈

   오리지널 한국어 테마/룰 (원작의 문구·일러스트·카드명을 복제하지 않은 창작 룰):
     · 3개 서식지 줄 — 🌲 숲(먹이 획득) · 🌿 초원(알 낳기) · 💧 습지(새 카드 뽑기)
         각 줄 5칸. 새는 왼쪽 빈 칸부터 놓고, 오른쪽 칸(열)의 새를 활성화할수록
         해당 행동 보상이 커진다 (기본 2 + 열 보너스 [0,1,1,2,2] = 2·3·3·4·4).
     · 오리지널 새 카드 52종 — 서식지(1~2곳) · 먹이 비용(벌레·씨앗·열매·물고기·쥐) ·
         승점 · 알 한도 · 활성화 효과(먹이 획득 / 알 낳기 / 카드 뽑기 /
         먹이 저장(cache) / 카드 끼워넣기(tuck))
     · 먹이 주사위 모이통 — 5개 먹이 주사위. 5개가 전부 같은 면이면 자동 리롤.
         숲 활성화로 모이통에서 먹이 주사위를 골라 가져간다.
     · 라운드 목표 — 4라운드마다 다른 목표(초원 새 수 · 알 수 · 숲 새 수 · 저장 먹이 등
         10종 풀에서 4종을 뽑아 사용). 라운드 종료 시 순위 점수(1위 5점 · 2위 3점 · 3위 1점).
     · 4라운드 진행 — 액션 큐브 speed(5→4→3→2 = 총 14액션) / classic(8→7→6→5 = 총 26액션).
     · 비밀 마스킹 — 타인의 손패 새 카드·미공개 덱은 개수(count)만 공개(projectForPlayer).
         보드 위 새·알·저장·끼워넣기·먹이·목표 점수는 모두 공개.
     · 똑똑한 봇 AI — 손패 필요 먹이 계산 · 모이통 픽 선택 · 새 놓기/서식지 활성화
         기대값 비교 · 알 여유/덱 소진/라운드 후반 가중치 조절

   Standalone module (parallel-safe — engine.js / protocol.js / app.js / index.html /
   catalog.js / modes.js / transport.js / firebase-config.js / plugin-registry.js 무수정):
     window.BH_G25   /   Node module.exports
   Plugin contract (BH_PLUGINS 호환, 7개 필수 메서드):
     meta, modes, createState(players, setup, rng), applyAction(state, seat, action, rng),
     projectForPlayer(state, seat), normalize(state), nextBotAction(state, seat, rng),
     renderView(state, seat), onAction(state, seat, action)
   Root 가 BH_PLUGINS 를 갖고 있으면 로드 시 key 'wingspan' 을 자동 등록한다(이미 있으면 건너뜀).

   모든 카드·문구는 오리지널 창작물이다.
   ===================================================================== */
(function (root) {
  'use strict';

  var VERSION = 1;
  var KEY = 'wingspan';

  /* =====================================================================
     0. 공통 유틸
     ===================================================================== */
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function num(v, d) { if (v === null || v === undefined || v === '') return d; var n = Number(v); return isFinite(n) ? Math.floor(n) : d; }
  function clampInt(v, lo, hi, d) { var n = num(v, d); if (n < lo) n = lo; if (n > hi) n = hi; return n; }
  function fill(n, v) { var a = []; for (var i = 0; i < n; i++) a.push(v); return a; }
  function shuffleArr(a, r) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(r() * (i + 1)) % (i + 1);
      if (j < 0) j = 0;
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function isInt(x) { return typeof x === 'number' && isFinite(x) && Math.floor(x) === x; }
  function str(v, d, max) { var s = (v === undefined || v === null) ? d : String(v); if (max && s.length > max) s = s.slice(0, max); return s; }
  function has(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }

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

  /* 인원/이름/봇 파싱 공통 (2~4인) */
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
    } else if (players && typeof players === 'object' && Array.isArray(players.names)) {
      return roster(players.names, setup, minN, maxN);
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
  function badAction(state, err) { return { ok: false, error: err || 'bad_action', state: state }; }
  function okState(s) { return { ok: true, state: s }; }

  /* =====================================================================
     1. 상수 · 먹이 · 서식지 · 새 카드 52종 · 라운드 목표 10종
     ===================================================================== */
  var FOODS = ['bug', 'seed', 'berry', 'fish', 'mouse'];
  var FOOD_NAMES = { bug: '벌레', seed: '씨앗', berry: '열매', fish: '물고기', mouse: '쥐' };
  var FOOD_EMOJI = { bug: '🐛', seed: '🌰', berry: '🍓', fish: '🐟', mouse: '🐁' };

  var HABITS = ['forest', 'grass', 'wet'];
  var HABIT_NAMES = { forest: '숲', grass: '초원', wet: '습지' };
  var HABIT_EMOJI = { forest: '🌲', grass: '🌿', wet: '💧' };
  var HABIT_ACTION = { forest: '먹이 획득', grass: '알 낳기', wet: '카드 뽑기' };

  var ROW_SIZE = 5;          /* 서식지 줄 칸 수 */
  var BASE_AMOUNT = 2;       /* 서식지 기본 보상 (열 보너스 없을 때) */
  var COL_BONUS = [0, 1, 1, 2, 2]; /* 열(1~5번째 칸) 보너스 → 2·3·3·4·4 */
  var MAX_ROUNDS = 4;
  var ROUND_CUBES = { speed: [5, 4, 3, 2], classic: [8, 7, 6, 5] };
  var START_HAND = 5;
  var DICE_COUNT = 5;
  /* 주사위 5개 — 각 주사위는 6면. 자기 전용 먹이 2면 + 나머지 4종 1면씩(총 30면 균등 20%). */
  var DIE_FACES = [
    ['bug', 'seed', 'berry', 'fish', 'mouse', 'bug'],
    ['seed', 'berry', 'fish', 'mouse', 'bug', 'seed'],
    ['berry', 'fish', 'mouse', 'bug', 'seed', 'berry'],
    ['fish', 'mouse', 'bug', 'seed', 'berry', 'fish'],
    ['mouse', 'bug', 'seed', 'berry', 'fish', 'mouse']
  ];
  var DEFAULT_FEEDER = ['bug', 'seed', 'berry', 'fish', 'mouse']; /* normalize 손상 복구용 */
  var DECK_COPIES = 2;       /* 새 카드 1종당 덱 사본 수 */
  var RANK_POINTS = [5, 3, 1, 0]; /* 라운드 목표 순위 점수 (1위·2위·3위·4위) */
  var MAX_FOOD = 99;
  var MAX_STORED = 99;

  /* --- 비용/효과 생성 헬퍼 --- */
  function cst(bug, seed, berry, fish, mouse, any) {
    return { bug: bug || 0, seed: seed || 0, berry: berry || 0, fish: fish || 0, mouse: mouse || 0, any: any || 0 };
  }
  function E_none() { return { type: 'none' }; }
  function E_food(food, n) { return { type: 'gainFood', food: food, n: n || 1 }; }
  function E_egg(n) { return { type: 'gainEgg', n: n || 1 }; }
  function E_draw(n) { return { type: 'drawCard', n: n || 1 }; }
  function E_cache(food, n) { return { type: 'cacheFood', food: food, n: n || 1 }; }
  function E_tuck(n) { return { type: 'tuck', n: n || 1 }; }

  function birdDef(id, o) {
    return {
      id: id, name: o.name, emoji: o.emoji || '🐦',
      habits: o.habits.slice(), cost: o.cost,
      vp: o.vp, eggCap: o.eggCap, effect: o.effect
    };
  }

  /* 오리지널 새 카드 52종 (id w01~w52) */
  var BIRD_LIST = [
    /* --- 비용 1 --- */
    birdDef('w01', { name: '참새', emoji: '🐦', habits: ['grass'], cost: cst(0, 1, 0, 0, 0, 0), vp: 1, eggCap: 3, effect: E_none() }),
    birdDef('w02', { name: '메추라기', emoji: '🐤', habits: ['grass'], cost: cst(0, 1, 0, 0, 0, 0), vp: 1, eggCap: 4, effect: E_none() }),
    birdDef('w03', { name: '종달새', emoji: '🐦', habits: ['grass'], cost: cst(1, 0, 0, 0, 0, 0), vp: 1, eggCap: 3, effect: E_egg(1) }),
    birdDef('w04', { name: '굴뚝새', emoji: '🐦', habits: ['grass', 'forest'], cost: cst(1, 0, 0, 0, 0, 0), vp: 1, eggCap: 3, effect: E_none() }),
    birdDef('w05', { name: '박새', emoji: '🐦', habits: ['forest', 'grass'], cost: cst(0, 1, 0, 0, 0, 0), vp: 1, eggCap: 3, effect: E_none() }),
    birdDef('w06', { name: '딱따구리', emoji: '🪶', habits: ['forest'], cost: cst(1, 0, 0, 0, 0, 0), vp: 1, eggCap: 2, effect: E_food('any', 1) }),
    birdDef('w07', { name: '쇠박새', emoji: '🐦', habits: ['forest'], cost: cst(0, 1, 0, 0, 0, 0), vp: 1, eggCap: 3, effect: E_egg(1) }),
    birdDef('w08', { name: '제비', emoji: '🕊️', habits: ['grass', 'wet'], cost: cst(1, 0, 0, 0, 0, 0), vp: 1, eggCap: 3, effect: E_tuck(1) }),
    birdDef('w09', { name: '물총새', emoji: '🐦', habits: ['wet', 'forest'], cost: cst(0, 0, 0, 1, 0, 0), vp: 1, eggCap: 2, effect: E_food('fish', 1) }),
    birdDef('w10', { name: '알락도요', emoji: '🐦', habits: ['wet', 'grass'], cost: cst(1, 0, 0, 0, 0, 0), vp: 1, eggCap: 3, effect: E_none() }),
    /* --- 비용 1~2 --- */
    birdDef('w11', { name: '노랑할미새', emoji: '🐦', habits: ['wet', 'grass'], cost: cst(1, 0, 0, 0, 0, 0), vp: 2, eggCap: 2, effect: E_tuck(1) }),
    birdDef('w12', { name: '진박새', emoji: '🐦', habits: ['forest', 'wet'], cost: cst(1, 0, 0, 0, 0, 0), vp: 2, eggCap: 2, effect: E_none() }),
    birdDef('w13', { name: '멧비둘기', emoji: '🕊️', habits: ['grass', 'forest'], cost: cst(0, 1, 0, 0, 0, 0), vp: 2, eggCap: 3, effect: E_none() }),
    birdDef('w14', { name: '까치', emoji: '🐦', habits: ['forest', 'grass'], cost: cst(0, 1, 1, 0, 0, 0), vp: 2, eggCap: 2, effect: E_tuck(1) }),
    birdDef('w15', { name: '뻐꾸기', emoji: '🐦', habits: ['grass', 'forest'], cost: cst(1, 1, 0, 0, 0, 0), vp: 2, eggCap: 2, effect: E_draw(1) }),
    birdDef('w16', { name: '어치', emoji: '🐦', habits: ['forest', 'grass'], cost: cst(0, 1, 0, 0, 1, 0), vp: 2, eggCap: 2, effect: E_cache('any', 1) }),
    birdDef('w17', { name: '동고비', emoji: '🪶', habits: ['forest'], cost: cst(1, 1, 0, 0, 0, 0), vp: 2, eggCap: 2, effect: E_food('any', 1) }),
    birdDef('w18', { name: '곤줄박이', emoji: '🐦', habits: ['forest'], cost: cst(1, 1, 0, 0, 0, 0), vp: 2, eggCap: 3, effect: E_none() }),
    birdDef('w19', { name: '후투티', emoji: '🐦', habits: ['grass'], cost: cst(1, 1, 0, 0, 0, 0), vp: 2, eggCap: 2, effect: E_tuck(1) }),
    birdDef('w20', { name: '청둥오리', emoji: '🦆', habits: ['wet'], cost: cst(0, 1, 0, 1, 0, 0), vp: 2, eggCap: 2, effect: E_none() }),
    birdDef('w21', { name: '흰뺨검둥오리', emoji: '🦆', habits: ['wet', 'grass'], cost: cst(0, 1, 0, 1, 0, 0), vp: 2, eggCap: 2, effect: E_egg(1) }),
    birdDef('w22', { name: '깝작도요', emoji: '🐦', habits: ['wet'], cost: cst(1, 0, 0, 1, 0, 0), vp: 2, eggCap: 3, effect: E_none() }),
    birdDef('w23', { name: '흰목물떼새', emoji: '🐦', habits: ['wet'], cost: cst(0, 1, 0, 1, 0, 0), vp: 2, eggCap: 2, effect: E_draw(1) }),
    birdDef('w24', { name: '알락할미새', emoji: '🐦', habits: ['wet', 'grass'], cost: cst(1, 1, 0, 0, 0, 0), vp: 2, eggCap: 3, effect: E_none() }),
    birdDef('w25', { name: '기러기', emoji: '🦢', habits: ['wet', 'grass'], cost: cst(0, 1, 0, 0, 0, 0), vp: 1, eggCap: 3, effect: E_none() }),
    birdDef('w26', { name: '쇠부엉이', emoji: '🦉', habits: ['forest'], cost: cst(0, 0, 0, 0, 1, 0), vp: 2, eggCap: 2, effect: E_draw(1) }),
    birdDef('w27', { name: '갈까마귀', emoji: '🐦', habits: ['forest', 'grass'], cost: cst(0, 0, 0, 0, 1, 0), vp: 2, eggCap: 2, effect: E_none() }),
    birdDef('w28', { name: '노랑턱멧새', emoji: '🐦', habits: ['grass', 'forest'], cost: cst(1, 1, 0, 0, 0, 0), vp: 2, eggCap: 3, effect: E_food('seed', 1) }),
    birdDef('w29', { name: '붉은머리오목눈이', emoji: '🐦', habits: ['grass'], cost: cst(1, 1, 0, 0, 0, 0), vp: 2, eggCap: 3, effect: E_egg(1) }),
    /* --- 비용 2 --- */
    birdDef('w30', { name: '큰기러기', emoji: '🦢', habits: ['wet', 'grass'], cost: cst(0, 1, 1, 0, 0, 0), vp: 3, eggCap: 2, effect: E_draw(1) }),
    birdDef('w31', { name: '청머리오리', emoji: '🦆', habits: ['wet', 'forest'], cost: cst(0, 0, 1, 1, 0, 0), vp: 3, eggCap: 2, effect: E_food('any', 1) }),
    birdDef('w32', { name: '물까마귀', emoji: '🐦', habits: ['wet', 'forest'], cost: cst(1, 0, 0, 1, 0, 0), vp: 3, eggCap: 2, effect: E_cache('any', 1) }),
    birdDef('w33', { name: '꾀꼬리', emoji: '🐦', habits: ['forest'], cost: cst(1, 0, 1, 0, 0, 0), vp: 3, eggCap: 2, effect: E_food('any', 1) }),
    birdDef('w34', { name: '솔부엉이', emoji: '🦉', habits: ['forest'], cost: cst(1, 0, 0, 0, 1, 0), vp: 3, eggCap: 1, effect: E_cache('any', 1) }),
    birdDef('w35', { name: '올빼미', emoji: '🦉', habits: ['forest'], cost: cst(0, 0, 0, 0, 1, 0), vp: 2, eggCap: 2, effect: E_food('any', 1) }),
    birdDef('w36', { name: '참매', emoji: '🦅', habits: ['forest'], cost: cst(1, 0, 0, 0, 1, 0), vp: 3, eggCap: 1, effect: E_none() }),
    birdDef('w37', { name: '매', emoji: '🦅', habits: ['forest', 'grass'], cost: cst(0, 1, 0, 0, 1, 0), vp: 3, eggCap: 1, effect: E_egg(1) }),
    birdDef('w38', { name: '황조롱이', emoji: '🦅', habits: ['grass', 'forest'], cost: cst(1, 0, 0, 0, 1, 0), vp: 3, eggCap: 2, effect: E_tuck(1) }),
    birdDef('w39', { name: '왜가리', emoji: '🦩', habits: ['wet'], cost: cst(0, 0, 0, 1, 1, 0), vp: 2, eggCap: 1, effect: E_draw(1) }),
    birdDef('w40', { name: '백로', emoji: '🦩', habits: ['wet'], cost: cst(1, 0, 0, 1, 0, 0), vp: 3, eggCap: 1, effect: E_food('any', 1) }),
    birdDef('w41', { name: '해오라기', emoji: '🦩', habits: ['wet', 'forest'], cost: cst(0, 0, 0, 1, 1, 0), vp: 3, eggCap: 1, effect: E_tuck(1) }),
    birdDef('w42', { name: '원앙', emoji: '🦆', habits: ['wet', 'forest'], cost: cst(0, 0, 1, 1, 0, 0), vp: 3, eggCap: 1, effect: E_cache('any', 1) }),
    birdDef('w43', { name: '꿩', emoji: '🐓', habits: ['forest', 'grass'], cost: cst(0, 1, 1, 0, 0, 0), vp: 3, eggCap: 3, effect: E_egg(1) }),
    birdDef('w44', { name: '큰부리까마귀', emoji: '🐦', habits: ['forest', 'grass'], cost: cst(0, 1, 0, 0, 1, 0), vp: 3, eggCap: 2, effect: E_food('any', 1) }),
    birdDef('w45', { name: '콩새', emoji: '🐦', habits: ['forest', 'grass'], cost: cst(0, 1, 1, 0, 0, 0), vp: 3, eggCap: 2, effect: E_cache('any', 1) }),
    birdDef('w46', { name: '파랑새', emoji: '🐦', habits: ['forest', 'grass'], cost: cst(1, 0, 1, 0, 0, 0), vp: 3, eggCap: 2, effect: E_draw(1) }),
    birdDef('w47', { name: '촉새', emoji: '🐦', habits: ['grass', 'forest'], cost: cst(1, 1, 0, 0, 0, 0), vp: 2, eggCap: 3, effect: E_tuck(1) }),
    /* --- 비용 3~4 --- */
    birdDef('w48', { name: '두루미', emoji: '🕊️', habits: ['wet', 'grass'], cost: cst(0, 1, 1, 1, 0, 0), vp: 4, eggCap: 1, effect: E_draw(1) }),
    birdDef('w49', { name: '흑두루미', emoji: '🕊️', habits: ['wet', 'grass'], cost: cst(1, 1, 0, 1, 0, 0), vp: 4, eggCap: 1, effect: E_egg(2) }),
    birdDef('w50', { name: '황새', emoji: '🕊️', habits: ['wet', 'grass'], cost: cst(0, 1, 1, 1, 0, 0), vp: 5, eggCap: 1, effect: E_egg(1) }),
    birdDef('w51', { name: '독수리', emoji: '🦅', habits: ['forest'], cost: cst(0, 1, 0, 1, 1, 0), vp: 5, eggCap: 1, effect: E_none() }),
    birdDef('w52', { name: '검독수리', emoji: '🦅', habits: ['forest'], cost: cst(1, 0, 1, 1, 1, 0), vp: 7, eggCap: 1, effect: E_draw(1) })
  ];
  var BIRDS = {};
  var BIRD_IDS = [];
  (function () {
    for (var i = 0; i < BIRD_LIST.length; i++) { BIRDS[BIRD_LIST[i].id] = BIRD_LIST[i]; BIRD_IDS.push(BIRD_LIST[i].id); }
  })();
  function isBirdId(id) { return typeof id === 'string' && has(BIRDS, id); }
  function isFood(f) { return typeof f === 'string' && FOODS.indexOf(f) >= 0; }

  /* 라운드 목표 10종 (공개 정보로만 계산) */
  var OBJECTIVE_LIST = [
    { id: 'forestBirds', name: '🌲 숲의 지배자', desc: '숲 서식지에 둥지를 튼 새가 가장 많은 사람' },
    { id: 'grassBirds', name: '🌿 초원의 주인', desc: '초원 서식지에 둥지를 튼 새가 가장 많은 사람' },
    { id: 'wetBirds', name: '💧 습지의 안주인', desc: '습지 서식지에 둥지를 튼 새가 가장 많은 사람' },
    { id: 'totalBirds', name: '🪶 새 수집가', desc: '보드 위에 새를 가장 많이 둥지 튼 사람' },
    { id: 'eggs', name: '🥚 알 부화 대장', desc: '알을 가장 많이 낳은 사람' },
    { id: 'cached', name: '🍽️ 곳간 지기', desc: '새에게 먹이를 가장 많이 저장한 사람' },
    { id: 'tucked', name: '📚 둥지 보강왕', desc: '새 둥지 아래 카드를 가장 많이 끼워 넣은 사람' },
    { id: 'food', name: '🧺 먹이 창고', desc: '손에 쥔 먹이가 가장 많은 사람' },
    { id: 'hand', name: '✋ 새 카드 수집', desc: '손에 든 새 카드가 가장 많은 사람' },
    { id: 'highVp', name: '👑 고귀한 새', desc: '승점 5점 이상의 새를 가장 많이 둥지 튼 사람' }
  ];
  var OBJECTIVE_MAP = {};
  (function () {
    for (var i = 0; i < OBJECTIVE_LIST.length; i++) OBJECTIVE_MAP[OBJECTIVE_LIST[i].id] = OBJECTIVE_LIST[i];
  })();
  function isObjectiveId(id) { return typeof id === 'string' && has(OBJECTIVE_MAP, id); }
  function objectiveName(id) { return OBJECTIVE_MAP[id] ? OBJECTIVE_MAP[id].name : id; }

  /* =====================================================================
     2. 먹이 / 비용 헬퍼
     ===================================================================== */
  function emptyFood() { return { bug: 0, seed: 0, berry: 0, fish: 0, mouse: 0 }; }
  function foodTotal(food) {
    var t = 0;
    if (!food) return 0;
    for (var i = 0; i < FOODS.length; i++) t += Math.max(0, num(food[FOODS[i]], 0));
    return t;
  }
  function costTotal(cost) {
    if (!cost) return 0;
    return (cost.bug || 0) + (cost.seed || 0) + (cost.berry || 0) + (cost.fish || 0) + (cost.mouse || 0) + (cost.any || 0);
  }
  function addFood(food, type, n) {
    if (!isFood(type) || !(n > 0)) return 0;
    var before = food[type] || 0;
    food[type] = Math.min(MAX_FOOD, before + n);
    return food[type] - before;
  }
  /* 특정 먹이 비용을 먼저 내고, '아무 먹이(any)'는 가장 많은 먹이부터(동률이면 FOODS 순서) 낸다 */
  function canPay(food, cost) {
    if (!cost) return true;
    var used = 0, i;
    for (i = 0; i < FOODS.length; i++) {
      var f = FOODS[i], need = cost[f] || 0;
      if ((food[f] || 0) < need) return false;
      used += need;
    }
    return foodTotal(food) - used >= (cost.any || 0);
  }
  function payCost(food, cost) {
    if (!cost) return food;
    var i;
    for (i = 0; i < FOODS.length; i++) { var f = FOODS[i]; food[f] -= (cost[f] || 0); }
    var any = cost.any || 0;
    for (var k = 0; k < any; k++) {
      var pick = -1, bestN = 0;
      for (i = 0; i < FOODS.length; i++) {
        var n = food[FOODS[i]] || 0;
        if (n > bestN) { bestN = n; pick = i; }
      }
      if (pick < 0) break;
      food[FOODS[pick]] -= 1;
    }
    return food;
  }
  function costText(cost) {
    if (!cost) return '무료';
    var parts = [];
    for (var i = 0; i < FOODS.length; i++) {
      var f = FOODS[i], n = cost[f] || 0;
      if (n > 0) parts.push(FOOD_EMOJI[f] + (n > 1 ? n : ''));
    }
    if (cost.any > 0) parts.push('🍽️' + (cost.any > 1 ? cost.any : ''));
    return parts.length ? parts.join(' ') : '무료';
  }

  /* =====================================================================
     3. 상태 생성
     ===================================================================== */
  function g25Create(players, setup, rng) {
    /* (configObject, rng) 형태 호출 호환 */
    if (typeof setup === 'function' && typeof rng !== 'function' && players && typeof players === 'object' && !Array.isArray(players)) {
      rng = setup; setup = players; players = (setup.players != null ? setup.players : setup.names);
    }
    rng = (typeof rng === 'function') ? rng : function () { return 0.5; };
    setup = setup || {};
    var ro = roster(players, setup, 2, 4);
    var gameMode = modeOf(setup);
    var plan = ROUND_CUBES[gameMode];
    var n = ro.n, i, k;

    var s = {
      v: VERSION, key: KEY, gameMode: gameMode, n: n,
      round: 1, maxRounds: MAX_ROUNDS, turn: 0, starter: 0,
      phase: 'play', over: false, seq: 0,
      cubePlan: plan.slice(), cubesLeft: fill(n, plan[0]),
      feeder: [], deck: [], hands: [], players: [], boards: [],
      objectives: [], roundHistory: [],
      winner: -1, tied: [],
      lastEvent: { type: 'start', seat: -1, msg: '🪶 새의 숲 시작! 먹이를 모아 새를 들이고 생태 엔진을 키우세요' }
    };
    for (i = 0; i < n; i++) {
      s.players.push({ name: ro.names[i], bot: !!ro.bots[i], food: emptyFood(), bonus: 0, total: 0 });
      s.hands.push([]);
      s.boards.push({ forest: [], grass: [], wet: [] });
    }
    /* 덱: 새 1종당 DECK_COPIES장 → 섞어서 시작 손패 배분 */
    var deck = [];
    for (k = 0; k < DECK_COPIES; k++) for (i = 0; i < BIRD_IDS.length; i++) deck.push(BIRD_IDS[i]);
    shuffleArr(deck, rng);
    s.deck = deck;
    for (i = 0; i < n; i++) {
      for (k = 0; k < START_HAND; k++) {
        if (s.deck.length) s.hands[i].push(s.deck.pop());
      }
    }
    rollFeeder(s, rng);
    var pool = [];
    for (i = 0; i < OBJECTIVE_LIST.length; i++) pool.push(OBJECTIVE_LIST[i].id);
    shuffleArr(pool, rng);
    s.objectives = pool.slice(0, MAX_ROUNDS);
    return s;
  }

  /* =====================================================================
     4. 먹이 주사위 모이통
     ===================================================================== */
  function allSameFace(arr) {
    if (!arr || Array.isArray(arr) === false || arr.length < 2) return false;
    for (var i = 1; i < arr.length; i++) if (arr[i] !== arr[0]) return false;
    return true;
  }
  /* 주사위 5개를 굴린다. 5개가 전부 같은 면이면 자동으로 다시 굴린다(최대 6회, 그래도 같으면 기본 배치). */
  function rollFeeder(s, rng) {
    var faces, attempt, d;
    for (attempt = 0; attempt < 6; attempt++) {
      faces = [];
      for (d = 0; d < DICE_COUNT; d++) {
        var fi = Math.floor(rng() * 6);
        if (!(fi >= 0 && fi < 6)) fi = 0;
        faces.push(DIE_FACES[d][fi]);
      }
      if (!allSameFace(faces)) break;
    }
    if (allSameFace(faces)) faces = DEFAULT_FEEDER.slice();
    s.feeder = faces;
    return faces;
  }
  function needsRefill(feeder) {
    if (!Array.isArray(feeder)) return true;
    if (feeder.length === 0) return true;
    return allSameFace(feeder);
  }
  /* 모이통에서 먹이를 고른다. picks 생략 시 앞에서부터 min(maxN, 남은 주사위) 개를 자동 선택.
     성공 시 실제 가져온 먹이 배열, 실패(잘못된 picks) 시 null. */
  function takeFromFeeder(s, seat, picks, maxN) {
    var feeder = s.feeder, want, i;
    if (picks === undefined || picks === null) {
      want = feeder.slice(0, Math.min(maxN, feeder.length));
    } else {
      if (!Array.isArray(picks)) return null;
      if (picks.length > maxN) return null;
      var avail = {}, take = {};
      for (i = 0; i < feeder.length; i++) avail[feeder[i]] = (avail[feeder[i]] || 0) + 1;
      for (i = 0; i < picks.length; i++) {
        var f = picks[i];
        if (!isFood(f)) return null;
        take[f] = (take[f] || 0) + 1;
        if (take[f] > (avail[f] || 0)) return null;
      }
      want = picks.slice();
    }
    for (i = 0; i < want.length; i++) {
      var idx = feeder.indexOf(want[i]);
      if (idx < 0) return null;
      feeder.splice(idx, 1);
    }
    for (i = 0; i < want.length; i++) addFood(s.players[seat].food, want[i], 1);
    return want;
  }

  /* =====================================================================
     5. 보드 조작 — 알 · 카드 뽑기 · 저장 · 끼워넣기 · 효과
     ===================================================================== */
  function eggRoom(s, seat) {
    var room = 0, board = s.boards[seat], h, i;
    for (h = 0; h < HABITS.length; h++) {
      var row = board[HABITS[h]];
      for (i = 0; i < row.length; i++) {
        var c = BIRDS[row[i].id];
        if (c) room += Math.max(0, c.eggCap - row[i].eggs);
      }
    }
    return room;
  }
  /* 알 낳기: 숲 → 초원 → 습지, 각 줄 왼쪽 새부터 알 한도까지 자동 배치. 실제 낳은 수 반환. */
  function layEggs(s, seat, n) {
    var board = s.boards[seat], laid = 0, h, i;
    for (h = 0; h < HABITS.length && laid < n; h++) {
      var row = board[HABITS[h]];
      for (i = 0; i < row.length && laid < n; i++) {
        var bird = row[i], c = BIRDS[bird.id];
        if (!c) continue;
        var room = c.eggCap - bird.eggs;
        if (room <= 0) continue;
        var add = Math.min(room, n - laid);
        bird.eggs += add; laid += add;
      }
    }
    return laid;
  }
  function drawCards(s, seat, n) {
    var got = 0;
    for (var k = 0; k < n; k++) {
      if (!s.deck.length) break;
      s.hands[seat].push(s.deck.pop());
      got += 1;
    }
    return got;
  }
  function lowestVpIndex(hand) {
    var idx = 0, best = 1e9;
    for (var i = 0; i < hand.length; i++) {
      var c = BIRDS[hand[i]];
      var v = c ? c.vp : 99;
      if (v < best) { best = v; idx = i; }
    }
    return idx;
  }
  function pickGainDefault(food) {
    /* 아무 먹이 얻기 기본값: 가장 적게 가진 먹이(동률이면 FOODS 순서) */
    var best = FOODS[0], bestN = 1e9;
    for (var i = 0; i < FOODS.length; i++) {
      var n = food[FOODS[i]] || 0;
      if (n < bestN) { bestN = n; best = FOODS[i]; }
    }
    return best;
  }
  function pickCacheDefault(food) {
    /* 아무 먹이 저장 기본값: 가장 많이 가진 먹이(없으면 저장 0) */
    var best = FOODS[0], bestN = 0;
    for (var i = 0; i < FOODS.length; i++) {
      var n = food[FOODS[i]] || 0;
      if (n > bestN) { bestN = n; best = FOODS[i]; }
    }
    return best;
  }
  /* 활성화된 새의 효과 적용. { ok:true, msg } 또는 { ok:false, error } */
  function applyEffect(s, seat, bird, eff, action) {
    var p = s.players[seat];
    if (!eff || eff.type === 'none') return { ok: true, msg: '' };
    if (eff.type === 'gainFood') {
      var f = eff.food;
      if (f === 'any') {
        if (action.choice !== undefined && action.choice !== null) {
          if (!isFood(action.choice)) return { ok: false, error: 'bad_choice' };
          f = action.choice;
        } else f = pickGainDefault(p.food);
      }
      var gained = addFood(p.food, f, eff.n);
      return { ok: true, msg: FOOD_EMOJI[f] + ' +' + gained };
    }
    if (eff.type === 'gainEgg') {
      var laid = layEggs(s, seat, eff.n);
      return { ok: true, msg: '🥚 +' + laid };
    }
    if (eff.type === 'drawCard') {
      var got = drawCards(s, seat, eff.n);
      return { ok: true, msg: '🃏 +' + got };
    }
    if (eff.type === 'cacheFood') {
      var cf = eff.food;
      if (cf === 'any') {
        if (action.choice !== undefined && action.choice !== null) {
          if (!isFood(action.choice)) return { ok: false, error: 'bad_choice' };
          cf = action.choice;
        } else cf = pickCacheDefault(p.food);
      }
      var take = Math.min(p.food[cf] || 0, eff.n);
      if (take > 0) {
        p.food[cf] -= take;
        bird.cached = Math.min(MAX_STORED, bird.cached + take);
      }
      return { ok: true, msg: '🍽️ 저장 +' + take };
    }
    if (eff.type === 'tuck') {
      var hand = s.hands[seat];
      var ti = action.tuck;
      if (ti !== undefined && ti !== null) {
        if (!isInt(ti) || ti < -1 || (ti >= 0 && ti >= hand.length)) return { ok: false, error: 'bad_tuck' };
      }
      var tucked = 0;
      for (var k = 0; k < eff.n; k++) {
        if (!hand.length) break;
        var idx;
        if (k === 0 && isInt(ti) && ti >= 0 && ti < hand.length) idx = ti;
        else idx = lowestVpIndex(hand);
        hand.splice(idx, 1);
        bird.tucked = Math.min(MAX_STORED, bird.tucked + 1);
        tucked += 1;
      }
      return { ok: true, msg: '📚 끼워넣기 +' + tucked };
    }
    return { ok: true, msg: '' };
  }

  /* =====================================================================
     6. 점수 · 라운드 종료 · 게임 종료
     ===================================================================== */
  function objectiveValue(s, seat, objId) {
    var b = s.boards[seat], h, i, v = 0;
    if (objId === 'forestBirds') return b.forest.length;
    if (objId === 'grassBirds') return b.grass.length;
    if (objId === 'wetBirds') return b.wet.length;
    if (objId === 'totalBirds') return b.forest.length + b.grass.length + b.wet.length;
    if (objId === 'eggs' || objId === 'cached' || objId === 'tucked') {
      for (h = 0; h < HABITS.length; h++) {
        var row = b[HABITS[h]];
        for (i = 0; i < row.length; i++) v += row[i][objId] || 0;
      }
      return v;
    }
    if (objId === 'food') return foodTotal(s.players[seat].food);
    if (objId === 'hand') return s.hands[seat].length;
    if (objId === 'highVp') {
      for (h = 0; h < HABITS.length; h++) {
        var r2 = b[HABITS[h]];
        for (i = 0; i < r2.length; i++) { var c = BIRDS[r2[i].id]; if (c && c.vp >= 5) v += 1; }
      }
      return v;
    }
    return 0;
  }
  /* 최종 승점 = 목표 보너스 + 새 승점 + 알 + 저장 먹이 + 끼워넣은 카드 */
  function totalVP(s, seat) {
    var v = s.players[seat].bonus || 0;
    var b = s.boards[seat], h, i;
    for (h = 0; h < HABITS.length; h++) {
      var row = b[HABITS[h]];
      for (i = 0; i < row.length; i++) {
        var bird = row[i], c = BIRDS[bird.id];
        v += (c ? c.vp : 0) + (bird.eggs || 0) + (bird.cached || 0) + (bird.tucked || 0);
      }
    }
    return v;
  }
  function finalize(s) {
    var i, k, best = -1e9, winners = [];
    for (i = 0; i < s.n; i++) {
      var t = totalVP(s, i);
      s.players[i].total = t;
      if (t > best) best = t;
    }
    for (i = 0; i < s.n; i++) if (s.players[i].total === best) winners.push(i);
    s.phase = 'over'; s.over = true;
    s.winner = winners.length === 1 ? winners[0] : -1;
    s.tied = winners.length > 1 ? winners : [];
    s.turn = 0;
    var msg;
    if (winners.length === 1) msg = '🏆 게임 종료! ' + s.players[winners[0]].name + ' 님 승리 (' + best + '점)';
    else {
      var nm = [];
      for (k = 0; k < winners.length; k++) nm.push(s.players[winners[k]].name);
      msg = '🤝 게임 종료! 공동 우승 — ' + nm.join(', ') + ' (' + best + '점)';
    }
    s.lastEvent = { type: 'over', seat: s.winner, msg: msg };
  }
  function endRound(s, rng) {
    var r = s.round, i, k;
    var objId = s.objectives[r - 1];
    var values = [], awards = [];
    for (i = 0; i < s.n; i++) values.push(objectiveValue(s, i, objId));
    for (i = 0; i < s.n; i++) {
      var v = values[i];
      if (v <= 0) { awards.push(0); continue; }
      var higher = 0;
      for (k = 0; k < s.n; k++) if (values[k] > v) higher += 1;
      var pts = higher < RANK_POINTS.length ? RANK_POINTS[higher] : 0;
      awards.push(pts);
      s.players[i].bonus += pts;
    }
    s.roundHistory.push({ round: r, objective: objId, values: values, awards: awards });
    if (r >= s.maxRounds) { finalize(s); return; }
    var parts = [];
    for (i = 0; i < s.n; i++) if (awards[i] > 0) parts.push(s.players[i].name + ' +' + awards[i]);
    var awardStr = parts.length ? parts.join(', ') : '수상자 없음';
    s.round = r + 1;
    s.starter = (s.round - 1) % s.n;
    s.turn = s.starter;
    s.cubesLeft = fill(s.n, s.cubePlan[s.round - 1]);
    rollFeeder(s, rng);
    s.lastEvent = {
      type: 'round', seat: s.turn,
      msg: '📋 라운드 ' + r + ' 목표 [' + objectiveName(objId) + '] 정산 — ' + awardStr + ' · 라운드 ' + s.round + ' 시작'
    };
  }
  /* 액션 큐브 1개 소모 → 모이통 정리 → 라운드 종료 또는 다음 좌석 */
  function consumeCube(s, rng) {
    s.cubesLeft[s.turn] -= 1;
    if (needsRefill(s.feeder)) rollFeeder(s, rng);
    var any = false, i;
    for (i = 0; i < s.n; i++) if (s.cubesLeft[i] > 0) any = true;
    if (!any) { endRound(s, rng); return; }
    var next = -1;
    for (var k = 1; k <= s.n; k++) {
      var j = (s.turn + k) % s.n;
      if (s.cubesLeft[j] > 0) { next = j; break; }
    }
    if (next < 0) { endRound(s, rng); return; }
    s.turn = next;
  }

  /* =====================================================================
     7. 액션 처리 — playBird(새 놓기) · activate(서식지 활성화)
     ===================================================================== */
  function g25Apply(state, seat, action, rng) {
    rng = (typeof rng === 'function') ? rng : function () { return 0.5; };
    if (!state || typeof state !== 'object') return badAction(state, 'bad_state');
    if (state.over === true || state.phase === 'over') return badAction(state, 'over');
    if (!action || typeof action !== 'object') return badAction(state, 'bad_action');
    if (!isInt(seat) || seat < 0 || seat >= state.n) return badAction(state, 'bad_seat');
    if (seat !== state.turn) return badAction(state, 'not_your_turn');
    if (!(state.cubesLeft && state.cubesLeft[seat] > 0)) return badAction(state, 'no_cube');

    var s = clone(state);
    var p = s.players[seat];
    var board = s.boards[seat];
    var type = action.type;

    /* --- 새 놓기: 손패 새 카드 1장을 먹이 비용 지불 후 서식지 줄 왼쪽 빈 칸에 배치 --- */
    if (type === 'playBird') {
      var hi = action.hand;
      if (hi === undefined || hi === null) hi = action.handIndex;
      if ((hi === undefined || hi === null) && typeof action.card === 'string') {
        hi = s.hands[seat].indexOf(action.card);
        if (hi < 0) return badAction(state, 'bad_hand');
      }
      if (!isInt(hi) || hi < 0 || hi >= s.hands[seat].length) return badAction(state, 'bad_hand');
      var cardId = s.hands[seat][hi];
      var card = BIRDS[cardId];
      if (!card) return badAction(state, 'bad_card');
      var habit = action.habit;
      if ((habit === undefined || habit === null) && card.habits.length === 1) habit = card.habits[0];
      if (HABITS.indexOf(habit) < 0) return badAction(state, 'bad_habit');
      if (card.habits.indexOf(habit) < 0) return badAction(state, 'wrong_habit');
      var row = board[habit];
      if (row.length >= ROW_SIZE) return badAction(state, 'row_full');
      if (!canPay(p.food, card.cost)) return badAction(state, 'not_enough_food');
      payCost(p.food, card.cost);
      s.hands[seat].splice(hi, 1);
      row.push({ id: cardId, eggs: 0, cached: 0, tucked: 0 });
      s.seq += 1;
      s.lastEvent = {
        type: 'playBird', seat: seat,
        msg: p.name + ' 님이 ' + HABIT_EMOJI[habit] + HABIT_NAMES[habit] + ' ' + (row.length) + '번 칸에 ' + card.emoji + ' ' + card.name + '(' + card.vp + '점)을(를) 들였어요'
      };
      consumeCube(s, rng);
      return okState(s);
    }

    /* --- 서식지 활성화: 기본 행동(먹이/알/카드) + 선택한 새의 열 보너스 + 새 효과 --- */
    if (type === 'activate') {
      var hab = action.habit;
      if (HABITS.indexOf(hab) < 0) return badAction(state, 'bad_habit');
      var arow = board[hab];
      var bi = action.bird;
      if (bi === undefined || bi === null) bi = -1;
      if (!isInt(bi) || bi < -1 || bi >= arow.length) return badAction(state, 'bad_bird');
      var bonus = bi >= 0 ? COL_BONUS[bi] : 0;
      var amount = BASE_AMOUNT + bonus;
      var done = [];
      var picks, laid, got, effRes;
      if (hab === 'forest') {
        picks = takeFromFeeder(s, seat, action.picks, amount);
        if (picks === null) return badAction(state, 'bad_pick');
        done.push('🍽️ 먹이 ' + picks.length + '개');
      } else if (hab === 'grass') {
        laid = layEggs(s, seat, amount);
        done.push('🥚 알 ' + laid + '개');
      } else {
        got = drawCards(s, seat, amount);
        done.push('🃏 카드 ' + got + '장');
      }
      var birdName = '';
      if (bi >= 0) {
        var b = arow[bi], bc = BIRDS[b.id];
        birdName = bc ? bc.name : '';
        if (bc && bc.effect && bc.effect.type !== 'none') {
          effRes = applyEffect(s, seat, b, bc.effect, action);
          if (effRes && effRes.ok === false) return badAction(state, effRes.error);
          if (effRes && effRes.msg) done.push(effRes.msg);
        }
      }
      s.seq += 1;
      s.lastEvent = {
        type: 'activate', seat: seat,
        msg: p.name + ' 님이 ' + HABIT_EMOJI[hab] + HABIT_NAMES[hab] + ' 활성화' + (birdName ? ' — ' + birdName : '') + ' · ' + done.join(' / ')
      };
      consumeCube(s, rng);
      return okState(s);
    }

    return badAction(state, 'bad_action');
  }

  /* =====================================================================
     8. 비밀 마스킹 — 타인 손패·미공개 덱은 개수만 공개
     ===================================================================== */
  function g25Project(state, seat) {
    if (!state || typeof state !== 'object') return state;
    var p = clone(state);
    var n = p.n || 0, i;
    var hands = [];
    for (i = 0; i < n; i++) {
      var h = (p.hands && Array.isArray(p.hands[i])) ? p.hands[i] : [];
      if (i === seat) hands.push(h.slice());
      else hands.push({ count: h.length });
    }
    p.hands = hands;
    var dlen = Array.isArray(p.deck) ? p.deck.length : 0;
    p.deck = { count: dlen };
    return p;
  }

  /* =====================================================================
     9. RTDB normalize — null/빈배열/희소배열 복구
     ===================================================================== */
  function g25Normalize(s) {
    if (!s || typeof s !== 'object') return s;
    var gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
    var plan = ROUND_CUBES[gameMode];
    var n = clampInt(s.n, 2, 4, 2);
    var i, j, k;

    /* 모이통: 유효한 면만 유지(길이 보존). 비어 있으면 기본 5면 */
    var rawFeeder = toArr(s.feeder), feeder = [];
    for (i = 0; i < rawFeeder.length && feeder.length < DICE_COUNT; i++) {
      if (isFood(rawFeeder[i])) feeder.push(rawFeeder[i]);
    }
    if (!feeder.length) feeder = DEFAULT_FEEDER.slice();

    var rawDeck = toArr(s.deck), deck = [];
    for (i = 0; i < rawDeck.length; i++) if (isBirdId(rawDeck[i])) deck.push(rawDeck[i]);

    var rawHands = toArr(s.hands), hands = [];
    for (i = 0; i < n; i++) {
      var rh = toArr(rawHands[i]), h = [];
      for (j = 0; j < rh.length; j++) if (isBirdId(rh[j])) h.push(rh[j]);
      hands.push(h);
    }

    var rawPlayers = toArr(s.players), players = [];
    for (i = 0; i < n; i++) {
      var pp = (rawPlayers[i] && typeof rawPlayers[i] === 'object') ? rawPlayers[i] : {};
      var rf = (pp.food && typeof pp.food === 'object') ? pp.food : {};
      var food = {};
      for (k = 0; k < FOODS.length; k++) food[FOODS[k]] = clampInt(rf[FOODS[k]], 0, MAX_FOOD, 0);
      players.push({
        name: str(pp.name, '플레이어' + (i + 1), 12),
        bot: !!pp.bot,
        food: food,
        bonus: clampInt(pp.bonus, 0, 9999, 0),
        total: clampInt(pp.total, 0, 99999, 0)
      });
    }

    var rawBoards = toArr(s.boards), boards = [];
    for (i = 0; i < n; i++) {
      var rb = (rawBoards[i] && typeof rawBoards[i] === 'object') ? rawBoards[i] : {};
      var rows = {};
      for (j = 0; j < HABITS.length; j++) {
        var hab = HABITS[j];
        var rr = toArr(rb[hab]), row = [];
        for (k = 0; k < rr.length && row.length < ROW_SIZE; k++) {
          var bin = rr[k];
          if (!bin || typeof bin !== 'object') continue;
          if (!isBirdId(bin.id)) continue;
          var cap = BIRDS[bin.id].eggCap;
          row.push({
            id: bin.id,
            eggs: clampInt(bin.eggs, 0, cap, 0),
            cached: clampInt(bin.cached, 0, MAX_STORED, 0),
            tucked: clampInt(bin.tucked, 0, MAX_STORED, 0)
          });
        }
        rows[hab] = row;
      }
      boards.push({ forest: rows.forest, grass: rows.grass, wet: rows.wet });
    }

    var rawObj = toArr(s.objectives), objectives = [], seenObj = {};
    for (i = 0; i < rawObj.length && objectives.length < MAX_ROUNDS; i++) {
      if (isObjectiveId(rawObj[i]) && !seenObj[rawObj[i]]) { objectives.push(rawObj[i]); seenObj[rawObj[i]] = 1; }
    }
    for (i = 0; i < OBJECTIVE_LIST.length && objectives.length < MAX_ROUNDS; i++) {
      var oid = OBJECTIVE_LIST[i].id;
      if (!seenObj[oid]) { objectives.push(oid); seenObj[oid] = 1; }
    }

    var rawHist = toArr(s.roundHistory), roundHistory = [];
    for (i = 0; i < rawHist.length && i < MAX_ROUNDS; i++) {
      var he = (rawHist[i] && typeof rawHist[i] === 'object') ? rawHist[i] : {};
      var hv = toArr(he.values), ha = toArr(he.awards), vals = [], aws = [];
      for (j = 0; j < n; j++) { vals.push(clampInt(hv[j], 0, 9999, 0)); aws.push(clampInt(ha[j], 0, 9999, 0)); }
      roundHistory.push({
        round: clampInt(he.round, 1, MAX_ROUNDS, i + 1),
        objective: isObjectiveId(he.objective) ? he.objective : (objectives[i] || objectives[0]),
        values: vals,
        awards: aws
      });
    }

    var rawCubes = toArr(s.cubesLeft), cubesLeft = [];
    for (i = 0; i < n; i++) cubesLeft.push(clampInt(rawCubes[i], 0, 8, 0));

    var over = !!s.over || s.phase === 'over';
    var phase = over ? 'over' : 'play';
    var round = clampInt(s.round, 1, MAX_ROUNDS, 1);

    var rawTied = toArr(s.tied), tied = [];
    for (i = 0; i < rawTied.length; i++) {
      var tv = rawTied[i];
      if (isInt(tv) && tv >= 0 && tv < n && tied.indexOf(tv) < 0) tied.push(tv);
    }

    var ev = (s.lastEvent && typeof s.lastEvent === 'object') ? s.lastEvent : {};
    var lastEvent = {
      type: str(ev.type, 'start', 16),
      seat: clampInt(ev.seat, -1, n - 1, -1),
      msg: str(ev.msg, '', 200)
    };

    return {
      v: VERSION, key: KEY, gameMode: gameMode, n: n,
      round: round, maxRounds: MAX_ROUNDS,
      turn: clampInt(s.turn, 0, n - 1, 0),
      starter: clampInt(s.starter, 0, n - 1, 0),
      phase: phase, over: over, seq: Math.max(0, num(s.seq, 0)),
      cubePlan: plan.slice(),
      cubesLeft: cubesLeft,
      feeder: feeder, deck: deck, hands: hands, players: players, boards: boards,
      objectives: objectives, roundHistory: roundHistory,
      winner: clampInt(s.winner, -1, n - 1, -1), tied: tied,
      lastEvent: lastEvent
    };
  }

  /* =====================================================================
     10. 똑똑한 봇 AI
     ===================================================================== */
  function foodNeeds(hand) {
    var need = {}, i, f;
    for (i = 0; i < FOODS.length; i++) need[FOODS[i]] = 0;
    for (i = 0; i < hand.length; i++) {
      var c = BIRDS[hand[i]];
      if (!c) continue;
      for (f = 0; f < FOODS.length; f++) {
        var t = FOODS[f];
        need[t] += (c.cost[t] || 0);
        if (c.cost.any) need[t] += c.cost.any * 0.25;
      }
    }
    return need;
  }
  function foodWeight(owned, need, f) {
    /* 먹이 1개 가치: 손패가 요구하면 높고, 이미 많으면 낮다 */
    var w = 0.35 + Math.min(need[f] || 0, 3) * 0.3 - Math.min(owned[f] || 0, 3) * 0.1;
    return Math.max(0.1, w);
  }
  /* 모이통에서 가져올 면 선택: 필요한 먹이 우선, 남은 양만큼 */
  function choosePicks(state, seat, amount, need) {
    var p = state.players[seat];
    var counts = {}, i;
    for (i = 0; i < state.feeder.length; i++) {
      var f = state.feeder[i];
      if (isFood(f)) counts[f] = (counts[f] || 0) + 1;
    }
    var cand = [];
    for (i = 0; i < FOODS.length; i++) {
      var food = FOODS[i];
      if (counts[food]) cand.push({ food: food, n: counts[food], w: foodWeight(p.food, need, food) });
    }
    cand.sort(function (a, b) { return (b.w - a.w) || (FOODS.indexOf(a.food) - FOODS.indexOf(b.food)); });
    var take = Math.min(amount, state.feeder.length), picks = [];
    for (i = 0; i < cand.length && picks.length < take; i++) {
      for (var k = 0; k < cand[i].n && picks.length < take; k++) picks.push(cand[i].food);
    }
    return picks;
  }
  function effectPotential(state, seat, eff) {
    if (!eff || eff.type === 'none') return 0;
    var p = state.players[seat], hand = state.hands[seat] || [];
    if (eff.type === 'gainFood') return eff.n * 0.9;
    if (eff.type === 'gainEgg') return Math.min(eff.n, eggRoom(state, seat)) * 0.85;
    if (eff.type === 'drawCard') return Math.min(eff.n, state.deck.length) * 0.8;
    if (eff.type === 'cacheFood') {
      if (eff.food === 'any') return Math.min(eff.n, foodTotal(p.food)) * 1.0;
      return Math.min(eff.n, p.food[eff.food] || 0) * 1.0;
    }
    if (eff.type === 'tuck') return hand.length > 0 ? Math.min(eff.n, hand.length) * 0.9 : 0;
    return 0;
  }
  function bestGainChoice(p, hand) {
    var need = foodNeeds(hand);
    var best = FOODS[0], bestW = -1e9;
    for (var i = 0; i < FOODS.length; i++) {
      var f = FOODS[i];
      var w = foodWeight(p.food, need, f);
      if (w > bestW) { bestW = w; best = f; }
    }
    return best;
  }
  function bestCacheChoice(p) {
    var best = '', bestN = 0;
    for (var i = 0; i < FOODS.length; i++) {
      var f = FOODS[i], n = p.food[f] || 0;
      if (n > bestN) { bestN = n; best = f; }
    }
    return best;
  }
  function buildEffectParams(state, seat, eff, act) {
    var p = state.players[seat], hand = state.hands[seat] || [];
    if (eff.type === 'gainFood' && eff.food === 'any') act.choice = bestGainChoice(p, hand);
    else if (eff.type === 'cacheFood' && eff.food === 'any') {
      var t = bestCacheChoice(p);
      if (t) act.choice = t;
    } else if (eff.type === 'tuck' && hand.length > 0) act.tuck = lowestVpIndex(hand);
  }

  function g25Bot(state, seat, rng) {
    rng = (typeof rng === 'function') ? rng : function () { return 0.5; };
    if (!state || typeof state !== 'object') return null;
    if (state.over === true || state.phase === 'over') return null;
    if (!isInt(seat) || seat < 0 || seat >= state.n) return null;
    if (seat !== state.turn) return null;
    if (!(state.cubesLeft && state.cubesLeft[seat] > 0)) return null;
    var p = state.players[seat], board = state.boards[seat];
    var hand = state.hands[seat] || [];
    var need = foodNeeds(hand);
    var room = eggRoom(state, seat);
    var bestAction = null, bestScore = -1e9;
    var i;

    function consider(action, score) {
      if (score > bestScore) { bestScore = score; bestAction = action; }
    }

    /* A) 새 놓기 — 승점·알 한도·효과 가치에서 먹이 비용을 뺀 기대값 */
    for (i = 0; i < hand.length; i++) {
      var c = BIRDS[hand[i]];
      if (!c || !canPay(p.food, c.cost)) continue;
      for (var hi = 0; hi < c.habits.length; hi++) {
        var ph = c.habits[hi];
        if (board[ph].length >= ROW_SIZE) continue;
        var sc = c.vp * 1.0 + c.eggCap * 0.3 + effectPotential(state, seat, c.effect) - costTotal(c.cost) * 0.3;
        sc += (MAX_ROUNDS - state.round) * 0.25;
        consider({ type: 'playBird', hand: i, habit: ph }, sc);
      }
    }

    /* B) 서식지 활성화 — 기본 행동 + 열 보너스 + (새가 있으면) 새 효과 */
    for (var h = 0; h < HABITS.length; h++) {
      var habit = HABITS[h];
      var row = board[habit];
      for (var bi = -1; bi < row.length; bi++) {
        var bonus = bi >= 0 ? COL_BONUS[bi] : 0;
        var amount = BASE_AMOUNT + bonus;
        var act = { type: 'activate', habit: habit, bird: bi };
        var base = 0, k;
        if (habit === 'forest') {
          var picks = choosePicks(state, seat, amount, need);
          act.picks = picks;
          base = 0;
          for (k = 0; k < picks.length; k++) base += foodWeight(p.food, need, picks[k]);
        } else if (habit === 'grass') {
          base = Math.min(amount, room) * 1.0;
        } else {
          var draw = Math.min(amount, state.deck.length);
          base = draw * (0.62 - (state.round - 1) * 0.09);
          if (hand.length < 2) base += 0.6;
        }
        var effSc = 0;
        if (bi >= 0) {
          var bc = BIRDS[row[bi].id];
          if (bc && bc.effect && bc.effect.type !== 'none') {
            effSc = effectPotential(state, seat, bc.effect);
            buildEffectParams(state, seat, bc.effect, act);
          }
        }
        consider(act, base + effSc);
      }
    }
    return bestAction;
  }

  /* =====================================================================
     11. 플러그인 조립 · 메타 · 등록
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
        phase: state && state.phase, over: !!(state && (state.phase === 'over' || state.over)),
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
    key: KEY, name: '🪶 새의 숲', emoji: '🪶',
    genre: 'engine', genreName: '생태 엔진빌딩',
    min: 2, max: 4, minP: 2, maxP: 4, bots: true, botTarget: 4,
    minutes: 30, isNew: true,
    desc: '먹이 주사위를 모아 52종의 새를 숲·초원·습지 세 서식지 줄에 들이고, 활성화로 알·카드·저장 먹이를 불려 점수를 쌓는 생태 엔진빌딩! 4라운드마다 바뀌는 라운드 목표 경쟁까지.',
    intro: '매 턴 액션 큐브 1개를 써서 ① 손패의 새를 먹이 비용을 내고 서식지 줄 왼쪽 빈 칸에 들이거나 ② 서식지 줄 하나를 활성화합니다. 🌲 숲은 모이통에서 먹이 주사위를, 🌿 초원은 알을, 💧 습지는 새 카드를 기본 2개 얻고 선택한 새의 열(오른쪽일수록 큼: 0·1·1·2·2)만큼 더 얻어요. 활성화한 새의 효과(먹이·알·카드·저장·끼워넣기)도 함께 발동! 4라운드가 끝나면 새 승점 + 알 1점 + 저장 먹이 1점 + 끼워넣은 카드 1점 + 라운드 목표 보너스로 최종 승자를 가립니다. ⚡스피드전은 총 14액션, 👑클래식은 총 26액션이에요.',
    tags: ['새의 숲', '윙스팬', '엔진빌딩', '서식지', '먹이 주사위', '알', '라운드 목표', 'wingspan', 'engine'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '4라운드 · 액션 큐브 5→4→3→2 (총 14액션) · 빠른 한 판' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '4라운드 · 액션 큐브 8→7→6→5 (총 26액션) · 정통 엔진빌딩' }
    }
  };

  var HELPERS = {
    FOODS: FOODS, FOOD_NAMES: FOOD_NAMES, FOOD_EMOJI: FOOD_EMOJI,
    HABITS: HABITS, HABIT_NAMES: HABIT_NAMES, HABIT_EMOJI: HABIT_EMOJI, HABIT_ACTION: HABIT_ACTION,
    BIRDS: BIRDS, BIRD_IDS: BIRD_IDS, BIRD_LIST: BIRD_LIST,
    OBJECTIVE_LIST: OBJECTIVE_LIST, OBJECTIVE_MAP: OBJECTIVE_MAP,
    DIE_FACES: DIE_FACES, DEFAULT_FEEDER: DEFAULT_FEEDER, ROUND_CUBES: ROUND_CUBES, RANK_POINTS: RANK_POINTS,
    constants: {
      ROW_SIZE: ROW_SIZE, BASE_AMOUNT: BASE_AMOUNT, COL_BONUS: COL_BONUS,
      MAX_ROUNDS: MAX_ROUNDS, START_HAND: START_HAND, DICE_COUNT: DICE_COUNT,
      DECK_COPIES: DECK_COPIES, MAX_FOOD: MAX_FOOD, MAX_STORED: MAX_STORED
    },
    isBirdId: isBirdId, isFood: isFood, isObjectiveId: isObjectiveId,
    emptyFood: emptyFood, foodTotal: foodTotal, costTotal: costTotal, costText: costText,
    canPay: canPay, payCost: payCost,
    allSameFace: allSameFace, rollFeeder: rollFeeder, needsRefill: needsRefill,
    eggRoom: eggRoom, layEggs: layEggs, drawCards: drawCards, lowestVpIndex: lowestVpIndex,
    objectiveValue: objectiveValue, totalVP: totalVP, objectiveName: objectiveName,
    cardOf: function (id) { return BIRDS[id] || null; }
  };

  var PLUGIN = buildPlugin(META, {
    createState: g25Create, applyAction: g25Apply, projectForPlayer: g25Project,
    normalize: g25Normalize, nextBotAction: g25Bot,
    extra: { helpers: HELPERS }
  });

  /* =====================================================================
     Exports
     ===================================================================== */
  var GAMES = { wingspan: PLUGIN };
  var PACK = {
    VERSION: VERSION,
    keys: [KEY],
    games: GAMES,
    wingspan: PLUGIN,
    data: {
      birds: BIRD_LIST.slice(),
      birdIds: BIRD_IDS.slice(),
      objectives: OBJECTIVE_LIST.slice(),
      feeder: { dice: DICE_COUNT, faces: DIE_FACES, defaultFeeder: DEFAULT_FEEDER.slice() },
      modes: {
        speed: { cubes: ROUND_CUBES.speed.slice(), totalActions: ROUND_CUBES.speed.reduce(function (a, b) { return a + b; }, 0) },
        classic: { cubes: ROUND_CUBES.classic.slice(), totalActions: ROUND_CUBES.classic.reduce(function (a, b) { return a + b; }, 0) }
      },
      constants: HELPERS.constants
    },
    helpers: HELPERS
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = PACK;
  root.BH_G25 = PACK;

  /* BH_PLUGINS 가 이미 로드돼 있으면 자동 등록 (이미 등록된 key 는 건너뜀) */
  try {
    if (root.BH_PLUGINS && typeof root.BH_PLUGINS.register === 'function') {
      if (!root.BH_PLUGINS.has(KEY)) root.BH_PLUGINS.register(PLUGIN);
    }
  } catch (e) { /* 레지스트리 등록 실패는 모듈 사용을 막지 않는다 */ }
})(typeof window !== 'undefined' ? window : globalThis);
