/* =====================================================================
   GAMES 21 — 🫘 콩 농장 (bohnanza) — 9차 대작 4호 독립 플러그인 모듈
     3~5인 · 순서 고정 손패 · 8종 콩 밭 · 단일 보호 수확 · 거래/선물 · 2모드

   오리지널 한국어 테마/룰 이름/문구 사용(원작의 고유 문구·일러스트 복제 없음).
   ⚡ speed   = 덱 소진 1회 즉시 종료 — 짧고 빠른 수확 대결
   👑 classic = 덱 소진 3회 종료(1·2회차는 버림 더미 재섞기) — 정통 콩 농장

   구성
     · 콩 8종 104장(장수·코인 환산표 정확 구현)
         블루 20(4·6·8·10→1·2·3·4)   칠리 18(3·6·8·9→1·2·3·4)
         스팅크 16(3·5·7·8→1·2·3·4)  그린 14(3·5·6·7→1·2·3·4)
         소이 12(2·4·6·7→1·2·3·4)    블랙아이드 10(2·4·5·6→1·2·3·4)
         레드 8(2·3·4·5→1·2·3·4)     가든 6(2장→2코인, 3장 이상→3코인)
     · 순서 고정 손패: 손패 순서를 절대 바꿀 수 없음. 턴마다 맨 앞 카드 1장 필수 심기,
       이어서 새 맨 앞 카드 1장 선택 심기(또는 건너뛰기). 거래로 손패를 빼는 것만 가능(남은 상대 순서 유지).
     · 밭 2개로 시작 · 코인 3개를 내고 3번째 밭 구매 가능(최대 3개)
     · 수확: 2장 이상 쌓인 밭은 언제든 수확 가능. 1장짜리 밭은 다른 밭에 2장 이상이 없을 때만 수확 가능(단일 보호 룰).
       수확 시 코인 수만큼 카드를 코인 더미로 빼고 나머지는 버림 더미로. 다른 종을 밭에 심으면 기존 밭을 먼저 수확.
     · 거래·선물: 덱에서 2장 공개 → 현재 플레이어가 다른 플레이어와 카드 교환(1:1·2:1) 또는 기부(선물) 제안 →
       상대가 수락/거절. 거래로 받은 카드·남은 공개 카드는 거래 종료 후 반드시 즉시 심어야 함(재거래 불가).
     · 드로우: 턴 끝에 덱에서 3장을 뽑아 손패 맨 뒤에 뽑은 순서대로 추가.
     · 종료: 덱 소진 1회(speed) / 3회(classic). 즉시 모든 밭을 마지막 수확 → 코인 최다 우승
       (동률이면 손패 장수가 많은 쪽, 그래도 같으면 좌석 순). 손패 카드는 점수 없음.
     · 비밀 마스킹: 타인의 손패 완전 가림(장수만), 덱·버림 더미 완전 가림(장수만), 밭·코인 수·거래 카드·공개 카드는 공개.

   Standalone module (parallel-safe — does NOT touch engine.js / protocol.js / app.js / index.html /
   catalog.js / modes.js / transport.js / firebase-config.js / plugin-registry.js):
     window.BH_G21   /   Node module.exports
   Plugin contract (BH_PLUGINS 호환, 7개 필수 메서드):
     meta, modes, createState(players, setup, rng), applyAction(state, seat, action, rng),
     projectForPlayer(state, seat), normalize(state), nextBotAction(state, seat, rng),
     renderView(state, seat), onAction(state, seat, action)
   Root 가 BH_PLUGINS 를 갖고 있으면 로드 시 자동 등록한다(이미 있으면 건너뜀).

   액션 요약(applyAction 의 action)
     {type:'plantFirst', field}             손패 맨 앞 1장 필수 심기(phase plant1 · 현재 차례만)
     {type:'plantSecond', field}            새 맨 앞 1장 선택 심기(phase plant2 · 현재 차례만)
     {type:'skipSecond'}                    두 번째 심기 건너뛰기(phase plant2 · 현재 차례만)
     {type:'offer', to, give:[type...], want:[type...]}  교환(또는 want:[] 선물) 제안(phase trade · 현재 차례만)
     {type:'respond', accept:true|false}    제안 수락/거절(phase trade · 제안 받은 좌석만)
     {type:'endTrade'}                      거래 종료 → 공개 카드·받은 카드 심기(phase trade · 현재 차례만 · 대기 제안 없을 때)
     {type:'plantTraded', idx, field}       받은/공개 카드 1장 심기(phase plantTrade · 해당 좌석)
     {type:'harvest', field}                밭 수확(아무 때나 · 밭 주인 좌석)
     {type:'buyField'}                      코인 3개로 3번째 밭 구매(아무 때나 · 본인)
   ===================================================================== */
(function (root) {
  'use strict';

  var VERSION = 1;
  var KEY = 'bohnanza';
  var MINP = 3, MAXP = 5;
  var START_FIELDS = 2, MAX_FIELDS = 3, FIELD_COST = 3;
  var START_HAND = 5, REVEAL_COUNT = 2, DRAW_COUNT = 3;
  var MAX_GIVE = 8, MAX_WANT = 8;
  var EXHAUST_SPEED = 1, EXHAUST_CLASSIC = 3;
  var PHASES = ['plant1', 'plant2', 'trade', 'plantTrade', 'over'];
  var BOT_MAX_TRADES = 2, BOT_MAX_OFFERS = 6;

  /* 콩 8종 — 장수 / 코인 환산(빈오미터) / 최대 코인 / 표시 색·이모지 */
  var BEAN_ORDER = ['blue', 'chili', 'stink', 'green', 'soy', 'black', 'red', 'garden'];
  var BEANS = {
    blue:   { ko: '블루 콩',       count: 20, thr: [4, 6, 8, 10], max: 4, color: '#3b82f6', emoji: '🔵', note: '4·6·8·10장 → 1·2·3·4코인' },
    chili:  { ko: '칠리 콩',       count: 18, thr: [3, 6, 8, 9],  max: 4, color: '#f97316', emoji: '🌶️', note: '3·6·8·9장 → 1·2·3·4코인' },
    stink:  { ko: '스팅크 콩',     count: 16, thr: [3, 5, 7, 8],  max: 4, color: '#a855f7', emoji: '🧄', note: '3·5·7·8장 → 1·2·3·4코인' },
    green:  { ko: '그린 콩',       count: 14, thr: [3, 5, 6, 7],  max: 4, color: '#22c55e', emoji: '🫛', note: '3·5·6·7장 → 1·2·3·4코인' },
    soy:    { ko: '소이 콩',       count: 12, thr: [2, 4, 6, 7],  max: 4, color: '#eab308', emoji: '🟡', note: '2·4·6·7장 → 1·2·3·4코인' },
    black:  { ko: '블랙아이드 콩', count: 10, thr: [2, 4, 5, 6],  max: 4, color: '#475569', emoji: '⚫', note: '2·4·5·6장 → 1·2·3·4코인' },
    red:    { ko: '레드 콩',       count: 8,  thr: [2, 3, 4, 5],  max: 4, color: '#e11d48', emoji: '🔴', note: '2·3·4·5장 → 1·2·3·4코인' },
    garden: { ko: '가든 콩',       count: 6,  thr: [0, 2, 3, 0],  max: 3, color: '#14b8a6', emoji: '🌱', note: '2장 → 2코인 · 3장 이상 → 3코인' }
  };
  var TOTAL_CARDS = (function () {
    var t = 0;
    for (var i = 0; i < BEAN_ORDER.length; i++) t += BEANS[BEAN_ORDER[i]].count;
    return t;
  })();

  /* =====================================================================
     공통 유틸
     ===================================================================== */
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function num(v, d) { var n = Number(v); return isFinite(n) ? Math.floor(n) : d; }
  function clampInt(v, lo, hi, d) { var n = num(v, d); if (n < lo) n = lo; if (n > hi) n = hi; return n; }
  function isInt(x) { return typeof x === 'number' && isFinite(x) && Math.floor(x) === x; }
  /* 클라이언트 입력 검증: 정수 & 범위 안이면 그 값, 아니면 -1 (clamp 금지) */
  function reqInt(v, lo, hi) { return (isInt(v) && v >= lo && v <= hi) ? v : -1; }
  function str(v, d, max) {
    var s = (v === undefined || v === null) ? d : String(v);
    if (max && s.length > max) s = s.slice(0, max);
    return s;
  }
  function fill(n, v) { var a = []; for (var i = 0; i < n; i++) a.push(v); return a; }
  function shuffleArr(a, r) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(r() * (i + 1)) % (i + 1);
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function makeRng(rng) {
    if (typeof rng === 'function') return rng;
    var s = ((Date.now() ^ 0x9e3779b9) >>> 0) || 1;
    return function () { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  }
  function isBean(t) { return typeof t === 'string' && Object.prototype.hasOwnProperty.call(BEANS, t); }
  function beanKo(t) { return isBean(t) ? BEANS[t].ko : String(t); }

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
  /* 콩 종류 문자열 배열 복원(유효한 종만, undefined 제거) */
  function typeArr(x) {
    var a = toArr(x), out = [];
    for (var i = 0; i < a.length; i++) if (isBean(a[i])) out.push(a[i]);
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
        else if (p && typeof p === 'object') {
          names.push(str(p.name, '플레이어' + (i + 1), 12));
          bots.push(!!(p.bot || p.isBot));
        } else { names.push('플레이어' + (i + 1)); bots.push(false); }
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
    if (setup.bots === true) {
      for (i = 1; i < names.length; i++) bots[i] = true;
    } else if (typeof setup.bots === 'number') {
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
  function OK() { return { ok: true }; }
  function E(code) { return { ok: false, error: code }; }
  function setEvent(s, type, seat, msg) { s.lastEvent = { type: type, seat: seat, msg: msg }; }

  /* =====================================================================
     콩 환산(빈오미터) 규칙
     ===================================================================== */
  function maxCoins(type) { return (type === 'garden') ? 3 : 4; }
  /* field 에 type 이 count 장일 때 얻는 코인(0~max) */
  function coinValue(type, count) {
    if (!isBean(type) || !(count > 0)) return 0;
    if (type === 'garden') {
      if (count >= 3) return 3;
      if (count === 2) return 2;
      return 0;
    }
    var th = BEANS[type].thr;
    var c = 0;
    for (var i = 0; i < 4; i++) if (count >= th[i]) c = i + 1;
    return c;
  }
  /* 현재 장수에서 다음 코인 단계까지 { need, gain, atMax } */
  function nextInfo(type, count) {
    if (!isBean(type)) return { need: 0, gain: 0, atMax: true };
    var cur = coinValue(type, count), mx = maxCoins(type);
    if (cur >= mx) return { need: 0, gain: 0, atMax: true };
    if (type === 'garden') {
      if (count < 2) return { need: 2 - count, gain: 2 - cur, atMax: false };
      return { need: 3 - count, gain: 3 - cur, atMax: false };
    }
    var th = BEANS[type].thr;
    for (var i = 0; i < 4; i++) {
      if (count < th[i]) return { need: th[i] - count, gain: (i + 1) - cur, atMax: false };
    }
    return { need: 0, gain: 0, atMax: true };
  }

  /* =====================================================================
     밭 · 수확 · 심기 규칙
     ===================================================================== */
  /* 단일 보호 룰: 1장짜리 밭은 내 다른 밭에 2장 이상이 없을 때만 수확 가능.
     2장 이상 밭은 언제든 수확 가능(단, 다른 밭의 1장짜리 보호에는 영향 없음). */
  function canHarvestField(s, seat, f) {
    var p = s.players[seat];
    if (!p || f < 0 || f >= p.fieldCount) return false;
    var fld = p.fields[f];
    if (!fld || !fld.length) return false;
    if (fld.length >= 2) return true;
    for (var i = 0; i < p.fieldCount; i++) {
      if (i !== f && p.fields[i] && p.fields[i].length >= 2) return false;
    }
    return true;
  }
  /* 밭을 실제로 수확: 코인 수만큼은 코인 더미로(카드 수 감소), 나머지는 버림 더미로. 반환=얻은 코인 */
  function doHarvest(s, seat, f) {
    var p = s.players[seat], fld = p.fields[f];
    if (!fld || !fld.length) return 0;
    var type = fld[0], c = fld.length, cv = coinValue(type, c);
    p.coins += cv;
    for (var i = cv; i < c; i++) s.discard.push(type);
    p.fields[f] = [];
    return cv;
  }
  /* 카드 1장을 밭 f 에 심는다. 다른 종이 있으면 (수확 가능할 때만) 먼저 수확하고 심는다. */
  function plantInto(s, seat, type, f) {
    var p = s.players[seat];
    if (f < 0 || f >= p.fieldCount) return { ok: false, error: 'bad_field' };
    var fld = p.fields[f];
    var harvested = false, coins = 0;
    if (fld.length && fld[0] !== type) {
      if (!canHarvestField(s, seat, f)) return { ok: false, error: 'protected_field' };
      coins = doHarvest(s, seat, f);
      harvested = true;
    }
    p.fields[f].push(type);
    return { ok: true, harvested: harvested, coins: coins };
  }

  /* =====================================================================
     상태 생성
     ===================================================================== */
  function buildDeck(rng) {
    var deck = [], i, t, k;
    for (i = 0; i < BEAN_ORDER.length; i++) {
      t = BEAN_ORDER[i];
      for (k = 0; k < BEANS[t].count; k++) deck.push(t);
    }
    return shuffleArr(deck, rng);
  }

  function createState(players, setup, rng) {
    rng = makeRng(rng);
    setup = setup || {};
    var rs = roster(players, setup, MINP, MAXP);
    var n = rs.n;
    var mode = modeOf(setup);
    var deck = buildDeck(rng);
    var ps = [], i, r, s;
    for (i = 0; i < n; i++) {
      ps.push({
        name: rs.names[i], bot: !!rs.bots[i],
        hand: [], fields: [[], [], []], fieldCount: START_FIELDS,
        coins: 0, trade: []
      });
    }
    /* 5장씩 딜: 한 장씩 좌석 순서대로 → 손패 순서 = 딜 받은 순서(고정) */
    for (r = 0; r < START_HAND; r++) {
      for (s = 0; s < n; s++) {
        if (deck.length) ps[s].hand.push(deck.shift());
      }
    }
    var state = {
      v: VERSION, key: KEY, gameMode: mode, n: n,
      exhaustLimit: mode === 'classic' ? EXHAUST_CLASSIC : EXHAUST_SPEED,
      exhaustCount: 0,
      players: ps,
      deck: deck, discard: [], revealed: [],
      phase: 'plant1', turn: 0, round: 1, turnCount: 0,
      pendingTrade: null, offeredThisTurn: 0, tradesThisTurn: 0, giftedThisTurn: 0,
      endPending: false,
      over: false, winner: -1, tied: false, finalScores: [],
      lastEvent: { type: 'start', seat: 0, msg: ps[0].name + '님부터 시작합니다. 손패 맨 앞 카드를 반드시 심어야 해요!' },
      seq: 0
    };
    return state;
  }

  /* =====================================================================
     덱 소진 · 종료 · 턴 전환
     ===================================================================== */
  function endGame(s, reason) {
    if (s.over) return;
    var i, f, k;
    s.over = true;
    s.phase = 'over';
    s.pendingTrade = null;
    /* 마지막 수확: 모든 플레이어의 남은 밭을 전부 수확 */
    for (i = 0; i < s.players.length; i++) {
      var p = s.players[i];
      for (f = 0; f < p.fieldCount; f++) {
        var fld = p.fields[f];
        if (!fld || !fld.length) continue;
        var t = fld[0], c = fld.length, cv = coinValue(t, c);
        p.coins += cv;
        for (k = cv; k < c; k++) s.discard.push(t);
        p.fields[f] = [];
      }
    }
    var fs = [], max = -1;
    for (i = 0; i < s.players.length; i++) {
      fs.push(s.players[i].coins);
      if (s.players[i].coins > max) max = s.players[i].coins;
    }
    s.finalScores = fs;
    var tiedCount = 0;
    for (i = 0; i < s.players.length; i++) if (fs[i] === max) tiedCount++;
    s.tied = tiedCount > 1;
    /* 동률이면 남은 손패 장수가 많은 쪽, 그래도 같으면 낮은 좌석 */
    var win = -1, winHand = -1;
    for (i = 0; i < s.players.length; i++) {
      if (fs[i] !== max) continue;
      if (s.players[i].hand.length > winHand) { winHand = s.players[i].hand.length; win = i; }
    }
    s.winner = win;
    var why = reason === 'exhaust' ? ('덱이 ' + s.exhaustCount + '번 소진되어') : (reason === 'no_cards' ? '더 뽑을 카드가 없어' : '');
    setEvent(s, 'over', win, '게임 종료! ' + why + ' ' + s.players[win].name + '님이 코인 ' + max + '개로 승리' + (s.tied ? ' (동률 → 손패 우선)' : '') + '!');
  }

  function reshuffleDiscard(s, rng) {
    s.deck = shuffleArr(s.discard.slice(), rng);
    s.discard = [];
  }

  /* 덱에서 1장 뽑기.
     마지막 카드를 뽑아 덱이 비는 순간을 '덱 소진'으로 센다:
       · 한도 도달 → endPending=true (phase 2 중이면 거래·심기까지 마치고 종료, phase 4(드로우)면 즉시 종료)
       · 한도 전 → 버림 더미를 바로 재섞어 새 덱으로
     더 뽑을 카드가 없거나 이미 종료 대기면 null */
  function drawOne(s, rng) {
    if (s.endPending) return null;
    if (!s.deck.length) {
      /* 방어: 덱이 비어 있는데 재섞기가 안 된 상태 */
      if (!s.discard.length) { endGame(s, 'no_cards'); return null; }
      s.exhaustCount = num(s.exhaustCount, 0) + 1;
      if (s.exhaustCount >= s.exhaustLimit) { s.endPending = true; return null; }
      reshuffleDiscard(s, rng);
      setEvent(s, 'reshuffle', s.turn, '덱이 바닥나 버림 더미를 다시 섞었습니다 (' + s.exhaustCount + '/' + s.exhaustLimit + '회차).');
    }
    var c = s.deck.shift();
    if (!s.deck.length) {
      /* 방금 마지막 카드를 뽑음 → 덱 소진 */
      s.exhaustCount = num(s.exhaustCount, 0) + 1;
      if (s.exhaustCount >= s.exhaustLimit) {
        s.endPending = true;
      } else if (s.discard.length) {
        reshuffleDiscard(s, rng);
        setEvent(s, 'reshuffle', s.turn, '덱이 바닥나 버림 더미를 다시 섞었습니다 (' + s.exhaustCount + '/' + s.exhaustLimit + '회차).');
      }
    }
    return c;
  }

  /* 거래 단계 시작: 덱에서 2장 공개 (마지막 카드로 덱이 바닥나면 1장만 공개하고 이번 턴을 마친 뒤 종료) */
  function startTrade(s, rng) {
    s.revealed = [];
    for (var i = 0; i < REVEAL_COUNT; i++) {
      var c = drawOne(s, rng);
      if (c === null) break;
      s.revealed.push(c);
      if (s.endPending) break;
    }
    if (s.over) return;
    if (!s.revealed.length && s.endPending) { endGame(s, 'exhaust'); return; }
    s.phase = 'trade';
    s.pendingTrade = null;
    s.offeredThisTurn = 0;
    s.tradesThisTurn = 0;
    s.giftedThisTurn = 0;
    var names = [];
    for (var j = 0; j < s.revealed.length; j++) names.push(beanKo(s.revealed[j]));
    setEvent(s, 'reveal', s.turn, s.players[s.turn].name + '님이 뒤집은 카드: ' + names.join(', ') + ' — 거래할 상대와 조건을 정해 보세요.');
  }

  /* 새 턴 준비. 손패가 비어 있으면 plant1/plant2 를 건너뛰고 바로 거래 공개 */
  function prepareTurn(s, rng) {
    s.revealed = [];
    s.pendingTrade = null;
    s.offeredThisTurn = 0;
    s.tradesThisTurn = 0;
    s.giftedThisTurn = 0;
    s.endPending = false;
    var p = s.players[s.turn];
    if (p.hand.length > 0) {
      s.phase = 'plant1';
      /* 공개 메시지에 손패 내용을 노출하지 않는다(타인에게 보이는 lastEvent) */
      setEvent(s, 'turn', s.turn, p.name + '님 차례입니다. 손패 맨 앞 카드를 반드시 심어야 해요.');
      return;
    }
    startTrade(s, rng);
  }

  /* 받은 카드·공개 카드를 모두 심었는지 확인 → 다 심었으면 드로우 3장 후 다음 턴 */
  function advancePlantTrade(s, rng) {
    for (var i = 0; i < s.players.length; i++) if (s.players[i].trade.length > 0) return;
    finishTurn(s, rng);
  }

  function finishTurn(s, rng) {
    /* 거래·심기 단계에서 덱이 최종 소진됐으면 드로우 없이 종료 */
    if (s.endPending) { endGame(s, 'exhaust'); return; }
    var p = s.players[s.turn], added = 0;
    for (var i = 0; i < DRAW_COUNT; i++) {
      var c = drawOne(s, rng);
      if (c === null) break;
      p.hand.push(c); /* 손패 맨 뒤에 뽑은 순서대로 */
      added++;
      if (s.endPending) break; /* 드로우 중 덱이 최종 소진되면 즉시 종료 */
    }
    if (s.over) return;
    if (s.endPending) { endGame(s, 'exhaust'); return; }
    if (added < DRAW_COUNT) { endGame(s, 'no_cards'); return; }
    setEvent(s, 'draw', s.turn, p.name + '님이 카드 ' + added + '장을 손패 맨 뒤에 뽑았습니다.');
    s.turnCount = num(s.turnCount, 0) + 1;
    s.turn = (s.turn + 1) % s.n;
    if (s.turn === 0) s.round = num(s.round, 1) + 1;
    prepareTurn(s, rng);
  }

  /* =====================================================================
     액션 처리
     ===================================================================== */
  function handHas(p, cards) {
    var cnt = {}, i;
    for (i = 0; i < p.hand.length; i++) cnt[p.hand[i]] = (cnt[p.hand[i]] || 0) + 1;
    for (i = 0; i < cards.length; i++) {
      var t = cards[i];
      if (!cnt[t]) return false;
      cnt[t]--;
    }
    return true;
  }
  /* 현재 플레이어가 거래로 내놓을 수 있는 카드: 공개 카드 + 손패 */
  function poolHas(p, revealed, cards) {
    var cnt = {}, i;
    for (i = 0; i < revealed.length; i++) cnt[revealed[i]] = (cnt[revealed[i]] || 0) + 1;
    for (i = 0; i < p.hand.length; i++) cnt[p.hand[i]] = (cnt[p.hand[i]] || 0) + 1;
    for (i = 0; i < cards.length; i++) {
      var t = cards[i];
      if (!cnt[t]) return false;
      cnt[t]--;
    }
    return true;
  }

  function actHarvest(s, seat, act) {
    var p = s.players[seat];
    var f = reqInt(act.field, 0, p.fieldCount - 1);
    if (f < 0) return E('bad_field');
    if (!p.fields[f].length) return E('empty_field');
    if (!canHarvestField(s, seat, f)) return E('protected_field');
    var type = p.fields[f][0];
    var coins = doHarvest(s, seat, f);
    setEvent(s, 'harvest', seat, p.name + '님이 ' + (f + 1) + '번 밭의 ' + beanKo(type) + '을(를) 수확해 코인 ' + coins + '개를 얻었습니다.');
    return OK();
  }

  function actBuyField(s, seat) {
    var p = s.players[seat];
    if (p.fieldCount >= MAX_FIELDS) return E('max_fields');
    if (p.coins < FIELD_COST) return E('not_enough_coins');
    p.coins -= FIELD_COST;
    p.fieldCount = MAX_FIELDS;
    if (!Array.isArray(p.fields[2])) p.fields[2] = [];
    setEvent(s, 'buyField', seat, p.name + '님이 코인 ' + FIELD_COST + '개를 내고 3번째 밭을 마련했습니다.');
    return OK();
  }

  function actPlantFirst(s, seat, act, rng) {
    if (s.phase !== 'plant1') return E('wrong_phase');
    if (seat !== s.turn) return E('not_your_turn');
    var p = s.players[seat];
    if (!p.hand.length) return E('no_card');
    var f = reqInt(act.field, 0, p.fieldCount - 1);
    if (f < 0) return E('bad_field');
    var type = p.hand[0]; /* 순서 고정 — 반드시 맨 앞 카드 */
    var res = plantInto(s, seat, type, f);
    if (!res.ok) return E(res.error);
    p.hand.shift();
    var msg = p.name + '님이 손패 맨 앞 ' + beanKo(type) + '을(를) ' + (f + 1) + '번 밭에 심었습니다.';
    if (res.harvested) msg += ' (기존 밭 수확 +' + res.coins + '코인)';
    setEvent(s, 'plantFirst', seat, msg);
    if (p.hand.length > 0) s.phase = 'plant2';
    else startTrade(s, rng);
    return OK();
  }

  function actPlantSecond(s, seat, act, rng) {
    if (s.phase !== 'plant2') return E('wrong_phase');
    if (seat !== s.turn) return E('not_your_turn');
    var p = s.players[seat];
    if (!p.hand.length) return E('no_card');
    var f = reqInt(act.field, 0, p.fieldCount - 1);
    if (f < 0) return E('bad_field');
    var type = p.hand[0];
    var res = plantInto(s, seat, type, f);
    if (!res.ok) return E(res.error);
    p.hand.shift();
    var msg = p.name + '님이 두 번째로 ' + beanKo(type) + '을(를) ' + (f + 1) + '번 밭에 심었습니다.';
    if (res.harvested) msg += ' (기존 밭 수확 +' + res.coins + '코인)';
    setEvent(s, 'plantSecond', seat, msg);
    startTrade(s, rng);
    return OK();
  }

  function actSkipSecond(s, seat, rng) {
    if (s.phase !== 'plant2') return E('wrong_phase');
    if (seat !== s.turn) return E('not_your_turn');
    setEvent(s, 'skipSecond', seat, s.players[seat].name + '님이 두 번째 심기를 건너뛰었습니다.');
    startTrade(s, rng);
    return OK();
  }

  function actOffer(s, seat, act) {
    if (s.phase !== 'trade') return E('wrong_phase');
    if (seat !== s.turn) return E('not_your_turn');
    if (s.pendingTrade) return E('pending_trade');
    var to = reqInt(act.to, 0, s.n - 1);
    if (to < 0) return E('bad_target');
    if (to === seat) return E('self_trade');
    if (!Array.isArray(act.give) || !Array.isArray(act.want)) return E('bad_offer');
    if (act.give.length < 1 || act.give.length > MAX_GIVE) return E('bad_give');
    if (act.want.length > MAX_WANT) return E('bad_want');
    var i;
    for (i = 0; i < act.give.length; i++) if (!isBean(act.give[i])) return E('bad_bean');
    for (i = 0; i < act.want.length; i++) if (!isBean(act.want[i])) return E('bad_bean');
    var p = s.players[seat], tp = s.players[to];
    if (!poolHas(p, s.revealed, act.give)) return E('not_enough_give');
    if (!handHas(tp, act.want)) return E('target_lacks_want');
    s.pendingTrade = { from: seat, to: to, give: act.give.slice(), want: act.want.slice() };
    s.offeredThisTurn = num(s.offeredThisTurn, 0) + 1;
    var gn = [];
    for (i = 0; i < act.give.length; i++) gn.push(beanKo(act.give[i]));
    var msg = p.name + '님이 ' + tp.name + '님에게 [' + gn.join(', ') + ']';
    if (act.want.length) {
      var wn = [];
      for (i = 0; i < act.want.length; i++) wn.push(beanKo(act.want[i]));
      msg += ' ↔ [' + wn.join(', ') + '] 교환을 제안했습니다.';
    } else {
      msg += ' 선물을 제안했습니다.';
    }
    setEvent(s, 'offer', seat, msg);
    return OK();
  }

  function actRespond(s, seat, act) {
    if (s.phase !== 'trade') return E('wrong_phase');
    var pt = s.pendingTrade;
    if (!pt) return E('no_offer');
    if (seat !== pt.to) return E('not_target');
    if (typeof act.accept !== 'boolean') return E('bad_accept');
    var active = s.players[pt.from], target = s.players[pt.to], i;
    if (act.accept === true) {
      if (!poolHas(active, s.revealed, pt.give)) return E('not_enough_give');
      if (!handHas(target, pt.want)) return E('target_lacks_want');
      /* 내놓은 카드: 공개 카드에서 먼저, 모자라면 손패에서 제거(남은 순서 유지) */
      for (i = 0; i < pt.give.length; i++) {
        var t = pt.give[i];
        var ri = s.revealed.indexOf(t);
        if (ri >= 0) s.revealed.splice(ri, 1);
        else {
          var hi = active.hand.indexOf(t);
          if (hi < 0) return E('not_enough_give');
          active.hand.splice(hi, 1);
        }
        target.trade.push(t); /* 받은 카드 → 즉시 심을 거래 더미 */
      }
      for (i = 0; i < pt.want.length; i++) {
        var w = pt.want[i];
        var wi = target.hand.indexOf(w);
        if (wi < 0) return E('target_lacks_want');
        target.hand.splice(wi, 1);
        active.trade.push(w);
      }
      s.tradesThisTurn = num(s.tradesThisTurn, 0) + 1;
      if (pt.want.length === 0) s.giftedThisTurn = num(s.giftedThisTurn, 0) + 1;
      s.pendingTrade = null;
      var gn = [];
      for (i = 0; i < pt.give.length; i++) gn.push(beanKo(pt.give[i]));
      var msg = target.name + '님이 수락! ' + active.name + ' → ' + target.name + ' [' + gn.join(', ') + ']';
      if (pt.want.length) {
        var wn = [];
        for (i = 0; i < pt.want.length; i++) wn.push(beanKo(pt.want[i]));
        msg += ', ' + target.name + ' → ' + active.name + ' [' + wn.join(', ') + ']';
      }
      msg += ' — 받은 카드는 거래 종료 후 즉시 심습니다.';
      setEvent(s, 'accept', seat, msg);
    } else {
      s.pendingTrade = null;
      setEvent(s, 'reject', seat, target.name + '님이 제안을 거절했습니다.');
    }
    return OK();
  }

  function actEndTrade(s, seat, rng) {
    if (s.phase !== 'trade') return E('wrong_phase');
    if (seat !== s.turn) return E('not_your_turn');
    if (s.pendingTrade) return E('pending_trade');
    var p = s.players[seat], i;
    /* 공개했지만 남은 카드도 반드시 심어야 함 → 거래 더미로 이동 */
    for (i = 0; i < s.revealed.length; i++) p.trade.push(s.revealed[i]);
    s.revealed = [];
    s.phase = 'plantTrade';
    setEvent(s, 'endTrade', seat, p.name + '님이 거래를 마쳤습니다. 남은 공개 카드와 받은 카드를 모두 심습니다.');
    advancePlantTrade(s, rng);
    return OK();
  }

  function actPlantTraded(s, seat, act, rng) {
    if (s.phase !== 'plantTrade') return E('wrong_phase');
    var p = s.players[seat];
    if (!p.trade.length) return E('no_trade_cards');
    var idx = reqInt(act.idx === undefined ? 0 : act.idx, 0, p.trade.length - 1);
    if (idx < 0) return E('bad_idx');
    var f = reqInt(act.field, 0, p.fieldCount - 1);
    if (f < 0) return E('bad_field');
    var type = p.trade[idx];
    var res = plantInto(s, seat, type, f);
    if (!res.ok) return E(res.error);
    p.trade.splice(idx, 1);
    var msg = p.name + '님이 받은 ' + beanKo(type) + '을(를) ' + (f + 1) + '번 밭에 심었습니다.';
    if (res.harvested) msg += ' (기존 밭 수확 +' + res.coins + '코인)';
    setEvent(s, 'plantTraded', seat, msg);
    advancePlantTrade(s, rng);
    return OK();
  }

  function dispatch(s, seat, action, rng) {
    switch (action.type) {
      case 'harvest': return actHarvest(s, seat, action);
      case 'buyField': return actBuyField(s, seat);
      case 'plantFirst': return actPlantFirst(s, seat, action, rng);
      case 'plantSecond': return actPlantSecond(s, seat, action, rng);
      case 'skipSecond': return actSkipSecond(s, seat, rng);
      case 'offer': return actOffer(s, seat, action);
      case 'respond': return actRespond(s, seat, action);
      case 'endTrade': return actEndTrade(s, seat, rng);
      case 'plantTraded': return actPlantTraded(s, seat, action, rng);
      default: return E('unknown_action');
    }
  }

  function applyAction(state, seat, action, rng) {
    rng = makeRng(rng);
    if (!state || typeof state !== 'object') return { ok: false, error: 'no_state', state: state };
    if (state.over === true || state.phase === 'over') return { ok: false, error: 'over', state: state };
    if (!action || typeof action !== 'object') return { ok: false, error: 'bad_action', state: state };
    if (!isInt(seat) || seat < 0 || seat >= (state.n || MINP)) return { ok: false, error: 'bad_seat', state: state };
    var s = clone(state);
    var res = dispatch(s, seat, action, rng);
    if (!res || !res.ok) return { ok: false, error: (res && res.error) || 'bad_action', state: state };
    s.seq = num(state.seq, 0) + 1;
    return { ok: true, state: s };
  }

  /* =====================================================================
     비밀 마스킹 — 타인 손패 완전 가림(장수만) · 덱/버림 더미 가림(장수만)
     밭·코인 수·거래 카드·공개 카드·제안 내용은 공개(브리프: 밭과 코인 수만 공개)
     ===================================================================== */
  function projectForPlayer(state, seat) {
    var s = clone(state);
    s.deckCount = Array.isArray(state.deck) ? state.deck.length : 0;
    s.deck = [];
    s.discardCount = Array.isArray(state.discard) ? state.discard.length : 0;
    s.discard = [];
    for (var i = 0; i < s.players.length; i++) {
      var p = s.players[i];
      p.handCount = Array.isArray(p.hand) ? p.hand.length : 0;
      if (i !== seat) {
        p.hand = [];
        p.handHidden = true;
      } else {
        p.handHidden = false;
      }
    }
    return s;
  }

  /* =====================================================================
     RTDB normalize — null·빈배열·빈객체 삭제/희소배열 복구 후 정규 상태 복원
     ===================================================================== */
  function normalize(state) {
    var s0 = (state && typeof state === 'object') ? state : {};
    var n = clampInt(s0.n, MINP, MAXP, MINP);
    var mode = s0.gameMode === 'classic' ? 'classic' : 'speed';
    var i, f;

    var players0 = toArr(s0.players), players = [];
    for (i = 0; i < n; i++) {
      var p0 = (players0[i] && typeof players0[i] === 'object') ? players0[i] : {};
      var fc = clampInt(p0.fieldCount, START_FIELDS, MAX_FIELDS, START_FIELDS);
      var fields0 = toArr(p0.fields);
      var fields = [];
      for (f = 0; f < MAX_FIELDS; f++) {
        var fa = typeArr(fields0[f]);
        if (fc < MAX_FIELDS && f >= fc) fa = [];
        /* 한 밭에는 한 종만 — 뒤섞인 값이 있으면 첫 종으로 통일 */
        if (fa.length > 1) { for (var q = 1; q < fa.length; q++) if (fa[q] !== fa[0]) fa[q] = fa[0]; }
        fields.push(fa);
      }
      players.push({
        name: str(p0.name, '플레이어' + (i + 1), 16), bot: !!p0.bot,
        hand: typeArr(p0.hand), fields: fields, fieldCount: fc,
        coins: clampInt(p0.coins, 0, 999, 0), trade: typeArr(p0.trade)
      });
    }

    var deck = typeArr(s0.deck);
    var discard = typeArr(s0.discard);
    var revealed = typeArr(s0.revealed);
    if (revealed.length > REVEAL_COUNT) revealed = revealed.slice(0, REVEAL_COUNT);

    var phase = PHASES.indexOf(s0.phase) >= 0 ? s0.phase : 'plant1';
    var over = s0.over === true;
    if (over) phase = 'over';

    var pt0 = s0.pendingTrade, pendingTrade = null;
    if (pt0 && typeof pt0 === 'object') {
      var pf = clampInt(pt0.from, 0, n - 1, -1);
      var pt = clampInt(pt0.to, 0, n - 1, -1);
      var pg = typeArr(pt0.give), pw = typeArr(pt0.want);
      if (pf >= 0 && pt >= 0 && pg.length > 0 && pg.length <= MAX_GIVE && pw.length <= MAX_WANT) {
        pendingTrade = { from: pf, to: pt, give: pg, want: pw };
      }
    }

    var finalScores = [];
    if (over) {
      var fa0 = toArr(s0.finalScores);
      for (i = 0; i < n; i++) finalScores.push(clampInt(fa0[i], 0, 999, 0));
    }

    var le0 = (s0.lastEvent && typeof s0.lastEvent === 'object') ? s0.lastEvent : {};
    var lastEvent = {
      type: str(le0.type, '', 24),
      seat: clampInt(le0.seat, -1, n - 1, -1),
      msg: str(le0.msg, '', 500)
    };
    if (!lastEvent.type && !lastEvent.msg) { lastEvent.type = 'start'; lastEvent.msg = '콩 농장을 시작합니다.'; }

    return {
      v: VERSION, key: KEY, gameMode: mode, n: n,
      exhaustLimit: mode === 'classic' ? EXHAUST_CLASSIC : EXHAUST_SPEED,
      exhaustCount: clampInt(s0.exhaustCount, 0, 99, 0),
      players: players,
      deck: deck, discard: discard, revealed: revealed,
      phase: phase,
      turn: clampInt(s0.turn, 0, n - 1, 0),
      round: clampInt(s0.round, 1, 99999, 1),
      turnCount: clampInt(s0.turnCount, 0, 999999, 0),
      pendingTrade: pendingTrade,
      offeredThisTurn: clampInt(s0.offeredThisTurn, 0, 999, 0),
      tradesThisTurn: clampInt(s0.tradesThisTurn, 0, 999, 0),
      giftedThisTurn: clampInt(s0.giftedThisTurn, 0, 999, 0),
      endPending: s0.endPending === true,
      over: over,
      winner: clampInt(s0.winner, -1, n - 1, -1),
      tied: s0.tied === true,
      finalScores: finalScores,
      lastEvent: lastEvent,
      seq: Math.max(0, num(s0.seq, 0))
    };
  }

  /* =====================================================================
     봇 AI — 똑똑한 휴리스틱
       · 심기: 같은 종 밭 → 빈 밭 → (필요 시) 수확 가치가 높은 밭 교체
       · 최대 코인에 도달한 밭은 즉시 수확, 코인이 모이면 3번째 밭 구매
       · 거래: 내게 쓸모없는 카드(공개/손패)를 내주고 밭에 맞는 카드를 받아오는
         상호 이득 거래를 탐색(1:1 우선, 2:1, 필요 시 선물). 상대 수락 여부는
         같은 평가 함수로 예측하되, 응답은 응답 좌석이 자기 관점으로 판단한다.
     ===================================================================== */
  function rarityBonus(t) { return t === 'garden' ? 4 : t === 'red' ? 3 : t === 'black' ? 2 : t === 'soy' ? 1 : 0; }

  function simCanHarvest(fs, fc, f) {
    if (f < 0 || f >= fc || !fs[f].length) return false;
    if (fs[f].length >= 2) return true;
    for (var i = 0; i < fc; i++) if (i !== f && fs[i].length >= 2) return false;
    return true;
  }

  /* 카드 여러 장을 받았을 때(받은 순서대로 심는다고 가정) 심기 관점 가치 합 */
  function evalIncoming(s, seat, cards) {
    var p = s.players[seat], fc = p.fieldCount;
    var fs = [[], [], []];
    for (var f = 0; f < 3; f++) fs[f] = Array.isArray(p.fields[f]) ? p.fields[f].slice() : [];
    var total = 0;
    for (var c = 0; c < cards.length; c++) {
      var type = cards[c];
      if (!isBean(type)) continue;
      var match = -1, mlen = -1;
      for (f = 0; f < fc; f++) {
        if (fs[f].length && fs[f][0] === type && fs[f].length > mlen) { match = f; mlen = fs[f].length; }
      }
      if (match >= 0) {
        var cur = coinValue(type, fs[match].length), aft = coinValue(type, fs[match].length + 1);
        total += 10 + (aft - cur) * 12 + (aft >= maxCoins(type) && cur < maxCoins(type) ? 3 : 0);
        fs[match].push(type);
        continue;
      }
      var empty = -1;
      for (f = 0; f < fc; f++) if (!fs[f].length) { empty = f; break; }
      if (empty >= 0) { total += 8 + rarityBonus(type); fs[empty].push(type); continue; }
      var bestF = -1, bestGain = -1;
      for (f = 0; f < fc; f++) {
        if (!fs[f].length || !simCanHarvest(fs, fc, f)) continue;
        var g = coinValue(fs[f][0], fs[f].length);
        if (g > bestGain) { bestGain = g; bestF = f; }
      }
      if (bestF >= 0) {
        total += bestGain * 3 - 6 - Math.min(3, fs[bestF].length) * 0.5;
        fs[bestF] = [type];
      } else {
        total -= 15;
      }
    }
    return total;
  }
  function cardFitVal(s, seat, type) { return evalIncoming(s, seat, [type]); }

  /* 손패의 카드 1장을 내줄 때 잃는 가치(작을수록 내주기 좋음) */
  function singleLoss(s, seat, type) {
    var p = s.players[seat], fc = p.fieldCount, f;
    var best = -Infinity, found = false;
    for (f = 0; f < fc; f++) {
      var fld = p.fields[f];
      if (fld.length && fld[0] === type) {
        var cur = coinValue(type, fld.length), aft = coinValue(type, fld.length + 1);
        var v = 10 + (aft - cur) * 12;
        if (v > best) { best = v; found = true; }
      }
    }
    if (found) return best;
    for (f = 0; f < fc; f++) if (!p.fields[f].length) return 8 + rarityBonus(type);
    return 1;
  }
  function evalLoss(s, seat, cards) {
    var t = 0;
    for (var i = 0; i < cards.length; i++) t += singleLoss(s, seat, cards[i]);
    return t;
  }

  /* 응답 좌석 관점에서 제안 수락 여부 */
  function botWillAccept(s, seat, offer) {
    var give = (offer && offer.give) || [], want = (offer && offer.want) || [];
    var benefit = evalIncoming(s, seat, give);
    var cost = evalLoss(s, seat, want);
    if (!want.length) return benefit >= 7; /* 선물: 밭에 잘 맞을 때만 수락 */
    return (benefit - cost) >= 1;
  }

  /* 카드 type 을 심을 밭 선택: 같은 종 → 빈 밭 → 수확 가능한(교체 비용 낮은) 밭 */
  function botFieldFor(s, seat, type) {
    var p = s.players[seat], fc = p.fieldCount, f;
    var best = -1, bestScore = -1;
    for (f = 0; f < fc; f++) {
      var fld = p.fields[f];
      if (fld.length && fld[0] === type) {
        var sc = coinValue(type, fld.length + 1) * 100 + fld.length;
        if (sc > bestScore) { bestScore = sc; best = f; }
      }
    }
    if (best >= 0) return best;
    for (f = 0; f < fc; f++) if (!p.fields[f].length) return f;
    var cand = -1, candScore = -Infinity;
    for (f = 0; f < fc; f++) {
      var fl = p.fields[f];
      if (!fl.length || !canHarvestField(s, seat, f)) continue;
      var g = coinValue(fl[0], fl.length);
      var sc2 = g * 4 - fl.length * 0.6;
      if (sc2 > candScore) { candScore = sc2; cand = f; }
    }
    return cand;
  }

  function poolCounts(s, seat) {
    var p = s.players[seat], cnt = {}, i;
    for (i = 0; i < s.revealed.length; i++) cnt[s.revealed[i]] = (cnt[s.revealed[i]] || 0) + 1;
    for (i = 0; i < p.hand.length; i++) cnt[p.hand[i]] = (cnt[p.hand[i]] || 0) + 1;
    return cnt;
  }

  /* 현재 플레이어가 낼 수 있는 상호 이득 거래 탐색 → offer 액션 또는 null */
  function botFindOffer(s, seat, rng) {
    var p = s.players[seat], n = s.n, i;
    var cnt = poolCounts(s, seat);
    var seq = s.revealed.concat(p.hand);
    var surplus = [], seen = {};
    for (i = 0; i < seq.length; i++) {
      var t = seq[i];
      if (seen[t]) continue;
      seen[t] = 1;
      if (cardFitVal(s, seat, t) < 8) surplus.push(t); /* 매칭 밭·빈 밭이 없는 '죽은' 카드 */
    }
    if (!surplus.length) return null;
    var bestOffer = null, bestScore = -Infinity;
    for (var to = 0; to < n; to++) {
      if (to === seat) continue;
      var tp = s.players[to];
      var wants = [], wseen = {};
      for (i = 0; i < tp.hand.length; i++) {
        var wt = tp.hand[i];
        if (wseen[wt]) continue;
        wseen[wt] = 1;
        if (cardFitVal(s, seat, wt) >= 8) wants.push(wt);
      }
      if (!wants.length) continue;
      /* 1:1 */
      for (var gi = 0; gi < surplus.length; gi++) {
        var g = surplus[gi];
        for (var wi = 0; wi < wants.length; wi++) {
          var w = wants[wi];
          var off = { from: seat, to: to, give: [g], want: [w] };
          if (!botWillAccept(s, to, off)) continue;
          var delta = cardFitVal(s, seat, w) - singleLoss(s, seat, g);
          if (delta <= 0.5) continue;
          var sc = delta + rng() * 0.01;
          if (sc > bestScore) { bestScore = sc; bestOffer = { type: 'offer', to: to, give: [g], want: [w] }; }
        }
      }
      /* 2:1 */
      for (var vi = 0; vi < surplus.length; vi++) {
        for (var vj = vi; vj < surplus.length; vj++) {
          var g1 = surplus[vi], g2 = surplus[vj];
          var need1 = (vi === vj) ? 2 : 1;
          if ((cnt[g1] || 0) < need1) continue;
          if (vi !== vj && (cnt[g2] || 0) < 1) continue;
          for (var wj = 0; wj < wants.length; wj++) {
            var w2 = wants[wj];
            var off2 = { from: seat, to: to, give: [g1, g2], want: [w2] };
            if (!botWillAccept(s, to, off2)) continue;
            var delta2 = cardFitVal(s, seat, w2) - singleLoss(s, seat, g1) - singleLoss(s, seat, g2);
            if (delta2 <= 0.5) continue;
            var sc2 = delta2 - 0.2 + rng() * 0.01;
            if (sc2 > bestScore) { bestScore = sc2; bestOffer = { type: 'offer', to: to, give: [g1, g2], want: [w2] }; }
          }
        }
      }
    }
    if (bestOffer) return bestOffer;
    /* 선물(기부): 줄 카드가 내게는 죽은 카드고, 받는 쪽이 잘 쓸 수 있을 때 가끔 제안 */
    if (!s.giftedThisTurn && rng() < 0.35) {
      var gift = null, gscore = -Infinity;
      for (var to2 = 0; to2 < n; to2++) {
        if (to2 === seat) continue;
        for (var sgi = 0; sgi < surplus.length; sgi++) {
          var gg = surplus[sgi];
          var goff = { from: seat, to: to2, give: [gg], want: [] };
          if (!botWillAccept(s, to2, goff)) continue;
          var gv = evalIncoming(s, to2, [gg]) + rng() * 0.01;
          if (gv > gscore) { gscore = gv; gift = { type: 'offer', to: to2, give: [gg], want: [] }; }
        }
      }
      if (gift) return gift;
    }
    return null;
  }

  function nextBotAction(state, seat, rng) {
    rng = makeRng(rng);
    if (!state || typeof state !== 'object') return null;
    if (state.over === true || state.phase === 'over') return null;
    var n = num(state.n, 0);
    if (!isInt(seat) || seat < 0 || seat >= n) return null;
    var ph = state.phase;
    var p = state.players[seat];
    if (!p) return null;
    var f, i;

    if (ph === 'plant1') {
      if (seat !== state.turn) return null;
      /* 1) 코인이 모이면 3번째 밭 구매 (classic 은 3코인부터, speed 는 5코인부터) */
      if (p.fieldCount === START_FIELDS && p.coins >= FIELD_COST &&
          (state.gameMode === 'classic' || p.coins >= FIELD_COST + 2)) {
        return { type: 'buyField' };
      }
      /* 2) 최대 코인에 도달한 밭은 즉시 수확해 새 밭으로 */
      for (f = 0; f < p.fieldCount; f++) {
        var fld = p.fields[f];
        if (fld.length >= 1 && coinValue(fld[0], fld.length) >= maxCoins(fld[0]) && canHarvestField(state, seat, f)) {
          return { type: 'harvest', field: f };
        }
      }
      if (!p.hand.length) return null;
      /* 3) 손패 맨 앞 카드 필수 심기 */
      var bf = botFieldFor(state, seat, p.hand[0]);
      if (bf < 0) return null;
      return { type: 'plantFirst', field: bf };
    }

    if (ph === 'plant2') {
      if (seat !== state.turn) return null;
      if (!p.hand.length) return { type: 'skipSecond' };
      var t2 = p.hand[0];
      var bf2 = botFieldFor(state, seat, t2);
      if (bf2 < 0) return { type: 'skipSecond' };
      var fld2 = p.fields[bf2];
      var good = false;
      if (!fld2.length || fld2[0] === t2) good = true;                 /* 매칭 밭·빈 밭 */
      else if (coinValue(fld2[0], fld2.length) >= 1) good = true;       /* 수확 코인이 나오면 교체 */
      if (!good) return { type: 'skipSecond' };
      return { type: 'plantSecond', field: bf2 };
    }

    if (ph === 'trade') {
      if (state.pendingTrade) {
        if (state.pendingTrade.to === seat) {
          var pt = state.pendingTrade;
          var acc = botWillAccept(state, seat, pt);
          /* 깐깐한 날: 이득 차이가 아주 근소한 거래는 가끔 거절한다 */
          if (acc && pt.want && pt.want.length && rng() < 0.12) {
            var margin = evalIncoming(state, seat, pt.give) - evalLoss(state, seat, pt.want);
            if (margin < 4) acc = false;
          }
          return { type: 'respond', accept: acc };
        }
        return null;
      }
      if (seat !== state.turn) return null;
      if (num(state.tradesThisTurn, 0) >= BOT_MAX_TRADES || num(state.offeredThisTurn, 0) >= BOT_MAX_OFFERS) {
        return { type: 'endTrade' };
      }
      var off = botFindOffer(state, seat, rng);
      if (off) return off;
      return { type: 'endTrade' };
    }

    if (ph === 'plantTrade') {
      if (!p.trade.length) return null;
      var bestIdx = 0, bestField = -1, bestSc = -Infinity;
      for (i = 0; i < p.trade.length; i++) {
        var tc = p.trade[i];
        var ff = botFieldFor(state, seat, tc);
        if (ff < 0) continue;
        var sc = cardFitVal(state, seat, tc) + (p.fields[ff].length && p.fields[ff][0] === tc ? 5 : 0);
        if (sc > bestSc) { bestSc = sc; bestIdx = i; bestField = ff; }
      }
      if (bestField < 0) return null;
      return { type: 'plantTraded', idx: bestIdx, field: bestField };
    }
    return null;
  }

  /* =====================================================================
     플러그인 조립
     ===================================================================== */
  var meta = {
    key: KEY,
    name: '🫘 콩 농장',
    emoji: '🫘',
    genre: 'card',
    genreName: '세트 수집·카드 거래',
    min: MINP, max: MAXP, minP: MINP, maxP: MAXP,
    bots: true, botTarget: 4, minutes: 25, isNew: true,
    desc: '순서를 바꿀 수 없는 손패로 8종 콩을 밭에 심고, 거래와 선물로 맞바꿔 밭을 수확해 코인을 모으는 정통 카드 게임',
    intro: '손패는 딜 받은 순서 그대로! 턴마다 맨 앞 카드 1장을 반드시 심고, 새 맨 앞 카드 1장을 더 심거나 건너뛴 뒤 덱에서 2장을 공개해 다른 사람과 카드를 맞바꿔요. 한 밭에는 한 종의 콩만 자라고, 다른 종을 심으려면 먼저 그 밭을 수확해야 해요. 수확하면 콩의 환산표만큼 코인이 되고, 1장짜리 밭은 다른 밭에 2장 이상이 있을 때는 수확할 수 없는 단일 보호 룰이 있어요. 거래로 받은 카드와 남은 공개 카드는 반드시 바로 심어야 하고, 턴 끝에 3장을 뽑아 손패 맨 뒤에 넣어요. 코인 3개로 3번째 밭을 살 수 있고, 덱이 소진되면(⚡스피드 1회 / 👑클래식 3회) 모두의 밭을 마지막으로 수확해 코인이 가장 많은 사람이 이겨요!',
    tags: ['카드', '거래', '협상', '수집', '콩', '농장', '경제', '3~5인', 'bohnanza', '콩농장'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '덱이 한 번 소진되면 즉시 종료하고 마지막 수확 — 짧고 빠른 판' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '덱이 세 번 소진(1·2회차 재섞기)되면 종료 — 정통 콩 농장' }
    }
  };

  var PLUGIN = {
    meta: meta,
    modes: meta.modes,
    createState: createState,
    applyAction: applyAction,
    projectForPlayer: projectForPlayer,
    normalize: normalize,
    nextBotAction: nextBotAction,
    renderView: function (state, seat) {
      var view = projectForPlayer(state, seat);
      return {
        key: KEY, name: meta.name, emoji: meta.emoji,
        phase: state && state.phase,
        over: !!(state && (state.over === true || state.phase === 'over')),
        viewer: (typeof seat === 'number') ? seat : -1,
        message: (state && state.lastEvent && state.lastEvent.msg) ? state.lastEvent.msg : '',
        turn: state && state.turn,
        round: state && state.round,
        coins: view.players.map(function (p) { return p.coins; }),
        view: view
      };
    },
    onAction: function (state, seat, action) {
      return applyAction(state, seat, action, function () { return 0.5; });
    }
  };

  var DATA = {
    BEAN_ORDER: BEAN_ORDER, BEANS: BEANS, TOTAL_CARDS: TOTAL_CARDS,
    START_FIELDS: START_FIELDS, MAX_FIELDS: MAX_FIELDS, FIELD_COST: FIELD_COST,
    START_HAND: START_HAND, REVEAL_COUNT: REVEAL_COUNT, DRAW_COUNT: DRAW_COUNT,
    EXHAUST_SPEED: EXHAUST_SPEED, EXHAUST_CLASSIC: EXHAUST_CLASSIC,
    PHASES: PHASES, BOT_MAX_TRADES: BOT_MAX_TRADES, BOT_MAX_OFFERS: BOT_MAX_OFFERS
  };
  var HELP = {
    coinValue: coinValue, maxCoins: maxCoins, nextInfo: nextInfo,
    canHarvestField: canHarvestField, doHarvest: doHarvest, plantInto: plantInto,
    buildDeck: buildDeck, isBean: isBean, beanKo: beanKo,
    botWillAccept: botWillAccept, evalIncoming: evalIncoming, evalLoss: evalLoss,
    botFieldFor: botFieldFor,
    totalCardCount: function (s) {
      var t = s.deck.length + s.discard.length + s.revealed.length + 0, i, f;
      for (i = 0; i < s.n; i++) {
        var p = s.players[i];
        t += p.hand.length + p.trade.length + p.coins + (p.fieldCount - START_FIELDS) * FIELD_COST;
        for (f = 0; f < p.fieldCount; f++) t += p.fields[f].length;
      }
      return t;
    }
  };

  var PACK = {
    VERSION: VERSION,
    keys: [KEY],
    games: { bohnanza: PLUGIN },
    bohnanza: PLUGIN,
    meta: meta,
    modes: meta.modes,
    data: DATA,
    helpers: HELP
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = PACK;
  root.BH_G21 = PACK;

  /* BH_PLUGINS 가 이미 로드돼 있으면 자동 등록(이미 등록된 key 는 건너뜀) */
  try {
    if (root.BH_PLUGINS && typeof root.BH_PLUGINS.register === 'function') {
      if (!root.BH_PLUGINS.has(KEY)) root.BH_PLUGINS.register(PLUGIN);
    }
  } catch (e) { /* 레지스트리 등록 실패는 모듈 사용을 막지 않는다 */ }
})(typeof window !== 'undefined' ? window : globalThis);
