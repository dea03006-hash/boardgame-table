/* =====================================================================
   GAMES 27 — 💯 100종 채우기 마지막 3종 (피노클 · 콘트랙트 브리지 · 스피드 카드)
   독립 플러그인 모듈 (BH_PLUGINS 계약 · JSON 안전 상태 · RTDB normalize · 비밀 마스킹)

   세 게임 모두 `speed` / `classic` 2모드 + 봇 AI + projectForPlayer 마스킹 + normalize 복구.

   1) pinochle — 🃏 피노클 (4인 2:2 팀전 · 트릭테이킹 + 멜드)
      · 피노클 전용 48장 덱 (9/10/J/Q/K/A × 2장 × 4무늬), 각 12장 배분
      · 비딩(50점부터 10점 단위, 최고 200점) → 낙찰자가 으뜸패(trump) 선언
      · 멜드 자동 계산: 결혼 K+Q(20·으뜸패 40) · 피노클 ♠Q+♦J(40, 2장이면 300) ·
        런 A·10·K·Q·J(으뜸패 150, 2장이면 1500) · 에이스/킹/퀸/잭 모음(100/80/60/40)
      · 트릭 서열 A > 10 > K > Q > J > 9, 으뜸패/팔로우(같은 무늬 있으면 반드시 팔로우)
      · 카드 점수 A11 · 10:10 · K4 · Q3 · J2 · 9:0, 마지막 트릭 +10
      · 계약 팀은 (팀 멜드 + 팀 트릭 점수) >= 입찰가면 성공(전액 획득), 실패하면 이번 딜 0점
        (상대 팀은 언제나 자기 멜드 + 트릭 점수 획득)
      · speed: 1딜만 진행(목표 150점 기준 — 높은 점수 팀 승리, 동점 무승부)
        classic: 한 팀이 500점에 도달할 때까지 반복(최대 4딜 — 4딜 모두 500 미달이면 높은 점수 팀 승리)

   2) bridge — 🌉 콘트랙트 브리지 (4인 2:2 팀전 · 압축판)
      · 52장 표준 덱, classic 각 13장·13트릭 / speed 각 6장·6트릭 압축
      · 계약 비딩: 1~7단계(클래식) 또는 1~3단계(스피드) × ♣♦♥♠NT, 또는 패스
        (같은 단계면 C<D<H<S<NT 순서로만 상위 입찰, 4연속 패스는 패스아웃 → 재딜/무승부)
      · 낙찰 팀 중 최종 계약 무늬를 처음 선언한 사람이 declarer, 파트너가 더미(dummy)
        → 플레이 단계에서 더미 손패 공개, declarer 가 더미의 차례도 대신 플레이
      · 팔로우(같은 무늬 있으면 반드시 팔로우), 으뜸패 최우선, NT 는 으뜸패 없음
      · 계약 목표 트릭: classic = 단계 + 6 (1♣=7트릭 … 7NT=13트릭) / speed = 단계 + 3
        (1단계=4트릭 · 2단계=5트릭 · 3단계=6트릭 — 입찰은 1~3단계만)
      · 득점: 성공 시 계약 트릭 점수(♣♦ 20/단계, ♥♠ 30/단계, NT 40 + 30×(단계−1))
        + 초과 트릭(♣♦ 20, 그 외 30) + 보너스(100점 미만 50, 이상 300)
        실패 시 수비팀이 언더트릭당 50점

   3) speedcard — 🏎️ 스피드 카드 (2인 · 턴제 변형 듀얼)
      · 실시간 핑 이슈를 없앤 고속 턴제 + 연속 콤보 변형
      · 중앙 카드 2장(두 파일의 맨 위), ±1 연속 숫자 연결(A↔K 랩어라운드)
      · 내 차례에 낼 수 있는 만큼 콤보로 연속 플레이 → 못 내면(또는 그만두면) `end`
      · 턴 종료 시 더미에서 손패 한도(5장)까지 리필
      · 막힘(턴에 0장 플레이) 시 손패 1장을 버리고 리필(무한 교착 방지)
      · 손패 + 더미를 먼저 모두 비운 플레이어 승리
      · speed: 각 15장(손패 5 + 더미 10, 52장 덱) / classic: 각 26장(손패 5 + 더미 21,
        52장 + 조커 2장 = 54장 덱 — 조커는 아무 중앙 카드에나 낼 수 있고 조커가 올라간
        파일은 다음 카드를 가리지 않는 만능 연결)

   Standalone module (parallel-safe — 공용 파일 무수정):
     window.BH_G27  /  Node module.exports
   로드 시 root.BH_PLUGINS 가 있으면 pinochle · bridge · speedcard 를 자동 등록(기등록 key 건너뜀).
   ===================================================================== */
(function (root) {
  'use strict';

  var VERSION = 1;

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
  function makeRng(rng) { return typeof rng === 'function' ? rng : function () { return 0.5; }; }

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

  /* 인원/이름/봇 파싱 공통 (games26 과 동일 규칙) */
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
  function setEvent(s, type, seat, msg) { s.lastEvent = { type: str(type, '', 24), seat: clampInt(seat, -1, 3, -1), msg: str(msg, '', 480) }; }

  var SUIT_SYM = { S: '♠', H: '♥', D: '♦', C: '♣' };
  var SUIT_ORDER = ['S', 'H', 'D', 'C'];

  /* =====================================================================
     ██ 1. PINOCHLE — 🃏 피노클 (4인 2:2 팀전 · 트릭테이킹 + 멜드)
     ===================================================================== */
  var PC_KEY = 'pinochle';
  var PC_SUITS = ['S', 'H', 'D', 'C'];
  var PC_RANKS = ['9', 'J', 'Q', 'K', '10', 'A']; /* 트릭 약→강 */
  var PC_POWER = { '9': 0, 'J': 1, 'Q': 2, 'K': 3, '10': 4, 'A': 5 };
  var PC_POINTS = { 'A': 11, '10': 10, 'K': 4, 'Q': 3, 'J': 2, '9': 0 };
  var PC_MIN_BID = 50, PC_BID_STEP = 10, PC_MAX_BID = 200;
  var PC_MODES = {
    speed: { deals: 1, target: 150, maxDeals: 1, label: '스피드(1딜 · 목표 150점)' },
    classic: { deals: 0, target: 500, maxDeals: 4, label: '클래식(목표 500점 · 최대 4딜)' }
  };
  var PC_DECK = (function () {
    var d = [];
    for (var s = 0; s < PC_SUITS.length; s++) for (var r = 0; r < PC_RANKS.length; r++) { d.push(PC_SUITS[s] + PC_RANKS[r]); d.push(PC_SUITS[s] + PC_RANKS[r]); }
    return d; /* 48장 */
  })();

  function pcIsCard(c) {
    if (typeof c !== 'string' || c.length < 2) return false;
    var su = c.charAt(0), rk = c.slice(1);
    return PC_SUITS.indexOf(su) >= 0 && PC_POWER.hasOwnProperty(rk);
  }
  function pcSuit(card) { return card.charAt(0); }
  function pcRank(card) { return card.slice(1); }
  function pcPower(card) { return PC_POWER[pcRank(card)] || 0; }
  function pcPoints(card) { return PC_POINTS[pcRank(card)] || 0; }
  function pcTeam(seat) { return seat % 2; } /* 0·2번 = A팀(0), 1·3번 = B팀(1) */
  function pcCardName(card) { return SUIT_SYM[pcSuit(card)] + pcRank(card); }

  /* 멜드 — 결혼 K+Q(20, 으뜸패 40) · 피노클 ♠Q+♦J(40, 2장이면 300) ·
     런 A·10·K·Q·J(으뜸패 150, 2장이면 1500) · 에이스/킹/퀸/잭 모음(100/80/60/40, 2장이면 ×10) */
  function pcMeld(cards, trump) {
    var cnt = {}, i;
    if (!Array.isArray(cards)) return 0;
    for (i = 0; i < cards.length; i++) cnt[cards[i]] = (cnt[cards[i]] || 0) + 1;
    function c(card) { return cnt[card] || 0; }
    var total = 0, suit;
    for (i = 0; i < PC_SUITS.length; i++) {
      suit = PC_SUITS[i];
      var m = Math.min(c(suit + 'K'), c(suit + 'Q'));
      if (m > 0) total += m * (suit === trump ? 40 : 20);
    }
    var np = Math.min(c('SQ'), c('DJ'));
    if (np === 1) total += 40; else if (np >= 2) total += 300;
    if (trump && PC_SUITS.indexOf(trump) >= 0) {
      var nr = Math.min(c(trump + 'A'), c(trump + '10'), c(trump + 'K'), c(trump + 'Q'), c(trump + 'J'));
      if (nr === 1) total += 150; else if (nr >= 2) total += 1500;
    }
    var around = [['A', 100], ['K', 80], ['Q', 60], ['J', 40]];
    for (var r = 0; r < around.length; r++) {
      var rk = around[r][0], base = around[r][1], na = 9;
      for (i = 0; i < PC_SUITS.length; i++) { var v = c(PC_SUITS[i] + rk); if (v < na) na = v; }
      if (na === 1) total += base; else if (na >= 2) total += base * 10;
    }
    return total;
  }

  function pcLegal(s, seat) {
    var hand = s.players[seat].hand;
    if (!s.trick || !s.trick.length) return hand.slice();
    var lead = pcSuit(s.trick[0].card), follow = [];
    for (var i = 0; i < hand.length; i++) if (pcSuit(hand[i]) === lead) follow.push(hand[i]);
    return follow.length ? follow : hand.slice();
  }
  function pcTrickWinner(trick, trump) {
    var lead = pcSuit(trick[0].card);
    var best = trick[0];
    var bestTrump = pcSuit(best.card) === trump;
    for (var i = 1; i < trick.length; i++) {
      var c = trick[i], su = pcSuit(c.card);
      if (su === trump) {
        if (!bestTrump || pcPower(c.card) > pcPower(best.card)) { best = c; bestTrump = true; }
      } else if (!bestTrump && su === lead && pcPower(c.card) > pcPower(best.card)) {
        best = c;
      }
    }
    return { seat: best.seat, card: best.card };
  }
  function pcLowest(cards) {
    var best = cards[0];
    for (var i = 1; i < cards.length; i++) {
      var c = cards[i], bp = pcPower(best), cp = pcPower(c);
      if (cp < bp || (cp === bp && pcPoints(c) < pcPoints(best))) best = c;
    }
    return best;
  }

  function pcStartDeal(s, rng) {
    rng = makeRng(rng);
    var deck = shuffleArr(PC_DECK.slice(), rng), i;
    for (i = 0; i < 4; i++) {
      s.players[i].hand = deck.slice(i * 12, i * 12 + 12).sort();
      s.players[i].meld = 0;
    }
    s.phase = 'bid';
    s.trick = [];
    s.trickNo = 0;
    s.leadSeat = 0;
    s.bidAmount = 0; s.bidSeat = -1; s.bidPasses = 0; s.bidHistory = [];
    s.declarer = -1; s.trump = '';
    s.teamTrickPts = [0, 0];
    s.teamMeld = [0, 0];
    s.turn = (num(s.dealer, 0) + num(s.dealNo, 0) + 1) % 4; /* 딜러의 왼쪽부터 비딩(딜러는 딜마다 시계방향 회전) */
  }

  function pcCreateState(players, setup, rng) {
    rng = makeRng(rng); setup = setup || {};
    var mode = modeOf(setup) === 'classic' ? 'classic' : 'speed';
    var ros = roster(players, setup, 4, 4), i;
    var pls = [];
    for (i = 0; i < 4; i++) pls.push({ name: ros.names[i], bot: ros.bots[i] === true, hand: [], meld: 0 });
    var dealer = Math.floor(rng() * 4) % 4; /* 초기 딜러 무작위(선공 팀 편중 방지) */
    var s = {
      v: VERSION, key: PC_KEY, gameMode: mode, n: 4,
      phase: 'bid', turn: 0, seq: 0, dealNo: 0, passouts: 0, dealer: dealer,
      over: false, winner: -1, tied: [],
      teamScores: [0, 0], teamTrickPts: [0, 0], teamMeld: [0, 0],
      players: pls,
      bidAmount: 0, bidSeat: -1, bidPasses: 0, bidHistory: [],
      declarer: -1, trump: '', trick: [], leadSeat: 0, trickNo: 0,
      lastEvent: { type: 'start', seat: -1, msg: '' }
    };
    pcStartDeal(s, rng);
    setEvent(s, 'start', -1, '피노클 시작! ' + PC_MODES[mode].label + ' — ' + s.players[s.turn].name + '님이 먼저 비딩합니다.');
    return s;
  }

  function pcFinalizeScores(s, t0, t1, prefixMsg) {
    s.over = true; s.phase = 'over';
    var tail;
    if (t0 === t1) {
      s.winner = -1; s.tied = [0, 1, 2, 3];
      tail = '무승부! A팀(0·2번) ' + t0 + ' : B팀(1·3번) ' + t1 + '점';
    } else {
      var wt = t0 > t1 ? 0 : 1;
      s.winner = wt === 0 ? 0 : 1; /* 대표 좌석: A팀 → 0번, B팀 → 1번 */
      s.tied = [];
      tail = (wt === 0 ? 'A팀(0·2번)' : 'B팀(1·3번)') + ' 승리! 최종 A팀 ' + t0 + ' : B팀 ' + t1 + '점';
    }
    if (prefixMsg) setEvent(s, 'end', s.winner, prefixMsg + ' → ' + tail);
    else setEvent(s, 'end', s.winner, tail);
  }

  function pcScoreDeal(s, rng) {
    var ct = pcTeam(s.declarer), ot = 1 - ct;
    var ctTotal = num(s.teamMeld[ct], 0) + num(s.teamTrickPts[ct], 0);
    var otTotal = num(s.teamMeld[ot], 0) + num(s.teamTrickPts[ot], 0);
    var made = ctTotal >= num(s.bidAmount, 0);
    var gainCt = made ? ctTotal : 0;
    var gainOt = otTotal;
    s.teamScores[ct] = num(s.teamScores[ct], 0) + gainCt;
    s.teamScores[ot] = num(s.teamScores[ot], 0) + gainOt;
    var t0 = s.teamScores[0], t1 = s.teamScores[1];
    var msg = s.players[s.declarer].name + '팀 ' + (made ? '계약 성공!' : '계약 실패…') +
      ' (입찰 ' + s.bidAmount + ' · 멜드+트릭 ' + ctTotal + ') — 획득 ' + gainCt + '점, 상대 ' + gainOt + '점 · 누적 A ' + t0 + ' : B ' + t1;
    var cfg = PC_MODES[s.gameMode === 'classic' ? 'classic' : 'speed'];
    if (s.gameMode === 'speed') {
      pcFinalizeScores(s, t0, t1, made ? '계약 성공! ' + msg : '계약 실패! ' + msg);
      return;
    }
    if (t0 >= cfg.target || t1 >= cfg.target || (num(s.dealNo, 0) + 1) >= cfg.maxDeals) {
      pcFinalizeScores(s, t0, t1, msg);
      return;
    }
    s.dealNo = num(s.dealNo, 0) + 1;
    pcStartDeal(s, rng);
    setEvent(s, 'deal', -1, msg + ' → ' + (s.dealNo + 1) + '번째 딜 시작 (' + s.players[s.turn].name + ' 비딩)');
  }

  function pcApply(state0, seat, action, rng) {
    rng = makeRng(rng);
    if (!state0 || typeof state0 !== 'object') return badAction(state0, 'bad_state');
    if (state0.over === true || state0.phase === 'over') return badAction(state0, 'over');
    if (!isInt(seat) || seat < 0 || seat >= 4) return badAction(state0, 'bad_seat');
    if (!action || typeof action !== 'object') return badAction(state0, 'bad_action');
    if (state0.turn !== seat) return badAction(state0, 'not_your_turn');
    var s = clone(state0);
    var p = s.players[seat];
    var type = action.type, i;

    /* ── 비딩 ── */
    if (s.phase === 'bid') {
      if (type === 'pass') {
        s.bidPasses = num(s.bidPasses, 0) + 1;
        s.bidHistory.push({ seat: seat, amount: 0 });
        if (s.bidAmount === 0 && s.bidPasses >= 4) {
          /* 4연속 패스 — 계약 없음 */
          s.passouts = num(s.passouts, 0) + 1;
          if (s.gameMode === 'speed' || s.passouts >= 2) {
            s.over = true; s.phase = 'over'; s.winner = -1; s.tied = [0, 1, 2, 3];
            setEvent(s, 'end', -1, '4연속 패스 — 입찰 없이 무효, 무승부!');
            bumpSeq(s);
            return okState(s);
          }
          s.dealNo = num(s.dealNo, 0) + 1;
          pcStartDeal(s, rng);
          setEvent(s, 'redeal', -1, '4연속 패스 — 입찰 없음, 새로 딜합니다. (' + s.players[s.turn].name + ' 비딩)');
          bumpSeq(s);
          return okState(s);
        }
        if (s.bidAmount > 0 && s.bidPasses >= 3) {
          s.declarer = s.bidSeat;
          s.phase = 'trump';
          s.turn = s.bidSeat;
          setEvent(s, 'auction', s.declarer, '비딩 종료 — ' + s.players[s.bidSeat].name + '팀이 ' + s.bidAmount + '점에 낙찰! ' + s.players[s.bidSeat].name + '님이 으뜸패를 선언합니다.');
        } else {
          setEvent(s, 'pass', seat, p.name + ' — 패스' + (s.bidAmount > 0 ? ' (' + s.bidPasses + '/3)' : ' (' + s.bidPasses + '/4)'));
          s.turn = (seat + 1) % 4;
        }
        bumpSeq(s);
        return okState(s);
      }
      if (type === 'bid') {
        var amt = num(action.amount, -1);
        var minNext = s.bidAmount > 0 ? s.bidAmount + PC_BID_STEP : PC_MIN_BID;
        if (!isInt(amt) || amt < minNext || amt > PC_MAX_BID || (amt - PC_MIN_BID) % PC_BID_STEP !== 0) return badAction(state0, 'invalid_bid');
        s.bidAmount = amt; s.bidSeat = seat; s.bidPasses = 0;
        s.bidHistory.push({ seat: seat, amount: amt });
        setEvent(s, 'bid', seat, p.name + ' — ' + amt + '점 입찰!');
        s.turn = (seat + 1) % 4;
        bumpSeq(s);
        return okState(s);
      }
      return badAction(state0, 'bad_action');
    }

    /* ── 으뜸패 선언 + 멜드 공개 ── */
    if (s.phase === 'trump') {
      if (type !== 'trump') return badAction(state0, 'expected_trump');
      var suit = action.suit;
      if (PC_SUITS.indexOf(suit) < 0) return badAction(state0, 'bad_trump');
      s.trump = suit;
      var melds = [0, 0, 0, 0];
      for (i = 0; i < 4; i++) { melds[i] = pcMeld(s.players[i].hand, suit); s.players[i].meld = melds[i]; }
      s.teamMeld = [melds[0] + melds[2], melds[1] + melds[3]];
      s.phase = 'play';
      s.trick = []; s.trickNo = 0;
      s.leadSeat = (s.declarer + 1) % 4;
      s.turn = s.leadSeat;
      setEvent(s, 'trump', seat, p.name + ' — 으뜸패 ' + SUIT_SYM[suit] + ' 선언! 멜드 A팀 ' + s.teamMeld[0] + ' · B팀 ' + s.teamMeld[1]);
      bumpSeq(s);
      return okState(s);
    }

    /* ── 트릭 플레이 ── */
    if (s.phase === 'play') {
      if (type !== 'play') return badAction(state0, 'expected_play');
      var card = action.card;
      if (typeof card !== 'string' || p.hand.indexOf(card) < 0) return badAction(state0, 'not_in_hand');
      var legal = pcLegal(s, seat);
      if (legal.indexOf(card) < 0) return badAction(state0, 'must_follow_suit');
      p.hand.splice(p.hand.indexOf(card), 1);
      s.trick.push({ seat: seat, card: card });
      if (s.trick.length < 4) {
        setEvent(s, 'play', seat, p.name + ' — ' + pcCardName(card));
        s.turn = (s.leadSeat + s.trick.length) % 4;
        bumpSeq(s);
        return okState(s);
      }
      var w = pcTrickWinner(s.trick, s.trump);
      var pts = 0;
      for (i = 0; i < 4; i++) pts += pcPoints(s.trick[i].card);
      var isLast = s.trickNo >= 11;
      if (isLast) pts += 10; /* 마지막 트릭 보너스 */
      var wt = pcTeam(w.seat);
      s.teamTrickPts[wt] = num(s.teamTrickPts[wt], 0) + pts;
      s.trick = [];
      s.trickNo = num(s.trickNo, 0) + 1;
      if (s.trickNo >= 12) {
        pcScoreDeal(s, rng); /* 내부에서 다음 딜 시작 또는 종료(lastEvent 도 정산 메시지로 갱신) */
      } else {
        s.leadSeat = w.seat; s.turn = w.seat;
        setEvent(s, 'trick', w.seat, s.players[w.seat].name + '님이 트릭 승리 (+' + pts + (isLast ? ' · 마지막 트릭 +10 포함' : '') + ')');
      }
      bumpSeq(s);
      return okState(s);
    }

    return badAction(state0, 'bad_action');
  }

  function pcProject(state, seat) {
    if (!state || typeof state !== 'object') return state;
    var s = clone(state);
    var isSeat = isInt(seat) && seat >= 0 && seat < 4;
    for (var i = 0; i < 4; i++) {
      var rawP = (state.players && state.players[i]) ? state.players[i] : {};
      var rh = Array.isArray(rawP.hand) ? rawP.hand : [];
      s.players[i].handCount = rh.length;
      if (!(isSeat && i === seat)) s.players[i].hand = [];
    }
    return s;
  }

  function pcNormalize(state) {
    if (!state || typeof state !== 'object') state = {};
    var mode = state.gameMode === 'classic' ? 'classic' : 'speed';
    var rawP = toArr(state.players), players = [], i;
    for (i = 0; i < 4; i++) {
      var p = (rawP[i] && typeof rawP[i] === 'object') ? rawP[i] : {};
      var hr = toArr(p.hand), hand = [];
      for (var h = 0; h < hr.length; h++) if (pcIsCard(hr[h])) hand.push(hr[h]);
      players.push({
        name: str(p.name, '플레이어' + (i + 1), 12), bot: p.bot === true,
        hand: hand, meld: clampInt(p.meld, 0, 1000000, 0)
      });
    }
    var bhRaw = toArr(state.bidHistory), bidHistory = [];
    for (i = 0; i < bhRaw.length; i++) {
      var b = (bhRaw[i] && typeof bhRaw[i] === 'object') ? bhRaw[i] : {};
      bidHistory.push({ seat: clampInt(b.seat, 0, 3, 0), amount: clampInt(b.amount, 0, PC_MAX_BID, 0) });
    }
    var trRaw = toArr(state.trick), trick = [];
    for (i = 0; i < trRaw.length; i++) {
      var t = (trRaw[i] && typeof trRaw[i] === 'object') ? trRaw[i] : {};
      if (pcIsCard(t.card)) trick.push({ seat: clampInt(t.seat, 0, 3, 0), card: t.card });
    }
    var phase = state.phase;
    if (phase !== 'bid' && phase !== 'trump' && phase !== 'play' && phase !== 'over') phase = 'bid';
    var over = state.over === true || phase === 'over';
    if (over) phase = 'over';
    var tiedRaw = toArr(state.tied), tied = [];
    for (i = 0; i < tiedRaw.length; i++) {
      var tv = num(tiedRaw[i], -1);
      if (tv >= 0 && tv < 4 && tied.indexOf(tv) < 0) tied.push(tv);
    }
    var le = (state.lastEvent && typeof state.lastEvent === 'object') ? state.lastEvent : {};
    return {
      v: VERSION, key: PC_KEY, gameMode: mode, n: 4,
      phase: phase, turn: clampInt(state.turn, 0, 3, 0),
      seq: Math.max(0, num(state.seq, 0)), dealNo: Math.max(0, num(state.dealNo, 0)),
      passouts: Math.max(0, num(state.passouts, 0)),
      dealer: clampInt(state.dealer, 0, 3, 0),
      over: over, winner: clampInt(state.winner, -1, 3, -1), tied: tied,
      teamScores: toDenseNum(state.teamScores, 2, 0),
      teamTrickPts: toDenseNum(state.teamTrickPts, 2, 0),
      teamMeld: toDenseNum(state.teamMeld, 2, 0),
      players: players,
      bidAmount: clampInt(state.bidAmount, 0, PC_MAX_BID, 0),
      bidSeat: clampInt(state.bidSeat, -1, 3, -1),
      bidPasses: clampInt(state.bidPasses, 0, 4, 0),
      bidHistory: bidHistory,
      declarer: clampInt(state.declarer, -1, 3, -1),
      trump: PC_SUITS.indexOf(state.trump) >= 0 ? state.trump : '',
      trick: trick,
      leadSeat: clampInt(state.leadSeat, 0, 3, 0),
      trickNo: clampInt(state.trickNo, 0, 12, 0),
      lastEvent: { type: str(le.type, '', 24), seat: clampInt(le.seat, -1, 3, -1), msg: str(le.msg, '', 480) }
    };
  }

  /* ── 피노클 봇 ── */
  function pcEstimate(cards) {
    var best = { est: 0, suit: 'S' };
    for (var i = 0; i < PC_SUITS.length; i++) {
      var s = PC_SUITS[i], meld = pcMeld(cards, s), st = 0;
      for (var k = 0; k < cards.length; k++) {
        var c = cards[k], su = pcSuit(c), rk = pcRank(c);
        if (su === s) st += rk === 'A' ? 22 : rk === '10' ? 20 : rk === 'K' ? 10 : rk === 'Q' ? 10 : rk === 'J' ? 8 : 5;
        else st += rk === 'A' ? 14 : rk === '10' ? 12 : rk === 'K' ? 5 : rk === 'Q' ? 4 : rk === 'J' ? 2 : 0;
      }
      var est = meld + st;
      if (est > best.est) best = { est: est, suit: s };
    }
    return best;
  }
  function pcBotBid(s, seat) {
    var p = s.players[seat];
    if (s.bidSeat === seat) return { type: 'pass' };
    if (s.bidSeat >= 0 && pcTeam(s.bidSeat) === pcTeam(seat)) return { type: 'pass' };
    var es = pcEstimate(p.hand);
    var cap = Math.floor(es.est * 1.5 / PC_BID_STEP) * PC_BID_STEP;
    if (cap > PC_MAX_BID) cap = PC_MAX_BID;
    var next = s.bidAmount > 0 ? s.bidAmount + PC_BID_STEP : PC_MIN_BID;
    /* 4번째 좌석 패스아웃 방지 — 아주 약해도 최소 입찰 */
    if (s.bidAmount === 0 && s.bidPasses >= 3 && next <= PC_MIN_BID) return { type: 'bid', amount: PC_MIN_BID };
    if (next <= cap && next <= PC_MAX_BID) return { type: 'bid', amount: next };
    return { type: 'pass' };
  }
  function pcBotPlay(s, seat) {
    var legal = pcLegal(s, seat);
    if (!legal.length) return null;
    var trick = s.trick, i;
    if (!trick.length) {
      var bestC = legal[0], bestSc = -1;
      for (i = 0; i < legal.length; i++) {
        var c0 = legal[i];
        var sc = pcPower(c0) * 10 + pcPoints(c0) + (pcSuit(c0) === s.trump ? 8 : 0);
        if (sc > bestSc) { bestSc = sc; bestC = c0; }
      }
      return { type: 'play', card: bestC };
    }
    var curW = pcTrickWinner(trick, s.trump);
    var partner = (seat + 2) % 4;
    if (curW.seat === partner) return { type: 'play', card: pcLowest(legal) };
    var winChoice = null;
    for (i = 0; i < legal.length; i++) {
      var cand = legal[i];
      var test = trick.concat([{ seat: seat, card: cand }]);
      if (pcTrickWinner(test, s.trump).seat === seat) {
        if (winChoice === null) winChoice = cand;
        else {
          var cp = pcPower(cand), wp = pcPower(winChoice);
          if (cp < wp || (cp === wp && pcPoints(cand) < pcPoints(winChoice))) winChoice = cand;
        }
      }
    }
    if (winChoice !== null) return { type: 'play', card: winChoice };
    return { type: 'play', card: pcLowest(legal) };
  }
  function pcNextBotAction(state, seat, rng) {
    if (!state || typeof state !== 'object') return null;
    if (state.over === true || state.phase === 'over') return null;
    if (!isInt(seat) || seat < 0 || seat >= 4) return null;
    if (state.turn !== seat) return null;
    if (state.phase === 'bid') return pcBotBid(state, seat);
    if (state.phase === 'trump') {
      var es = pcEstimate(state.players[seat].hand);
      return { type: 'trump', suit: es.suit };
    }
    if (state.phase === 'play') return pcBotPlay(state, seat);
    return null;
  }

  /* =====================================================================
     ██ 2. BRIDGE — 🌉 콘트랙트 브리지 (4인 2:2 팀전 · 압축판)
     ===================================================================== */
  var BR_KEY = 'bridge';
  var BR_STRAINS = ['C', 'D', 'H', 'S', 'N'];
  var BR_SUIT_LIST = ['C', 'D', 'H', 'S'];
  var BR_RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
  var BR_POWER = (function () { var o = {}; for (var i = 0; i < BR_RANKS.length; i++) o[BR_RANKS[i]] = i; return o; })();
  var BR_HCP = { 'A': 4, 'K': 3, 'Q': 2, 'J': 1 };
  var BR_MODES = {
    speed: { tricks: 6, handSize: 6, maxLevel: 3, targetOffset: 3, label: '스피드(6트릭 압축 · 단계+3=목표 트릭)' },
    classic: { tricks: 13, handSize: 13, maxLevel: 7, targetOffset: 6, label: '클래식(13트릭 · 단계+6=목표 트릭)' }
  };
  var BR_DECK = (function () {
    var d = [];
    for (var s = 0; s < BR_SUIT_LIST.length; s++) for (var r = 0; r < BR_RANKS.length; r++) d.push(BR_SUIT_LIST[s] + BR_RANKS[r]);
    return d; /* 52장 */
  })();

  function brIsCard(c) {
    if (typeof c !== 'string' || c.length < 2) return false;
    var su = c.charAt(0), rk = c.slice(1);
    return BR_SUIT_LIST.indexOf(su) >= 0 && BR_POWER.hasOwnProperty(rk);
  }
  function brSuit(card) { return card.charAt(0); }
  function brRank(card) { return card.slice(1); }
  function brPower(card) { return BR_POWER[brRank(card)] || 0; }
  function brTeam(seat) { return seat % 2; }
  function brCardName(card) { return SUIT_SYM[brSuit(card)] + brRank(card); }
  function brStrainIdx(st) { return BR_STRAINS.indexOf(st); }
  function brStrainName(st) { return st === 'N' ? 'NT' : SUIT_SYM[st]; }
  function brContractText(level, strain) { return String(level) + brStrainName(strain); }

  function brLegal(s, seat) {
    var hand = s.players[seat].hand;
    if (!s.trick || !s.trick.length) return hand.slice();
    var lead = brSuit(s.trick[0].card), follow = [];
    for (var i = 0; i < hand.length; i++) if (brSuit(hand[i]) === lead) follow.push(hand[i]);
    return follow.length ? follow : hand.slice();
  }
  /* trump: '' 이면 NT */
  function brTrickWinner(trick, trump, lead) {
    var best = trick[0];
    var bestTrump = !!(trump && brSuit(best.card) === trump);
    for (var i = 1; i < trick.length; i++) {
      var c = trick[i], su = brSuit(c.card);
      if (trump && su === trump) {
        if (!bestTrump || brPower(c.card) > brPower(best.card)) { best = c; bestTrump = true; }
      } else if (!bestTrump && su === lead && brPower(c.card) > brPower(best.card)) {
        best = c;
      }
    }
    return { seat: best.seat, card: best.card };
  }
  function brLowest(cards) {
    var best = cards[0];
    for (var i = 1; i < cards.length; i++) if (brPower(cards[i]) < brPower(best)) best = cards[i];
    return best;
  }

  function brDeal(s, rng) {
    rng = makeRng(rng);
    var cfg = BR_MODES[s.gameMode === 'classic' ? 'classic' : 'speed'];
    var deck = shuffleArr(BR_DECK.slice(), rng);
    for (var i = 0; i < 4; i++) {
      s.players[i].hand = deck.slice(i * cfg.handSize, (i + 1) * cfg.handSize).sort();
    }
    s.phase = 'bid';
    s.turn = (s.dealNo + 1) % 4;
    s.bids = [];
    s.bidLevel = 0; s.bidStrain = ''; s.bidSeat = -1; s.bidPasses = 0;
    s.declarer = -1; s.dummy = -1;
    s.trick = []; s.leadSeat = 0; s.trickNo = 0;
    s.teamTricks = [0, 0]; s.teamScores = [0, 0];
  }

  function brCreateState(players, setup, rng) {
    rng = makeRng(rng); setup = setup || {};
    var mode = modeOf(setup) === 'classic' ? 'classic' : 'speed';
    var ros = roster(players, setup, 4, 4), i;
    var pls = [];
    for (i = 0; i < 4; i++) pls.push({ name: ros.names[i], bot: ros.bots[i] === true, hand: [] });
    var s = {
      v: VERSION, key: BR_KEY, gameMode: mode, n: 4,
      phase: 'bid', turn: 1, seq: 0, dealNo: 0, passouts: 0,
      over: false, winner: -1, tied: [],
      players: pls, bids: [],
      bidLevel: 0, bidStrain: '', bidSeat: -1, bidPasses: 0,
      declarer: -1, dummy: -1,
      trick: [], leadSeat: 0, trickNo: 0,
      teamTricks: [0, 0], teamScores: [0, 0],
      lastEvent: { type: 'start', seat: -1, msg: '' }
    };
    brDeal(s, rng);
    setEvent(s, 'start', -1, '콘트랙트 브리지 시작! ' + BR_MODES[mode].label + ' — ' + s.players[s.turn].name + '님이 먼저 비딩합니다.');
    return s;
  }

  function brFindDeclarer(s) {
    var wt = brTeam(s.bidSeat);
    for (var i = 0; i < s.bids.length; i++) {
      var b = s.bids[i];
      if (b.bid === 'P') continue;
      if (brTeam(b.seat) !== wt) continue;
      if (b.bid.charAt(1) === s.bidStrain) return b.seat;
    }
    return s.bidSeat;
  }

  function brScoreDeal(s) {
    var cfg = BR_MODES[s.gameMode === 'classic' ? 'classic' : 'speed'];
    var dt = brTeam(s.declarer), ot = 1 - dt;
    var target = num(s.bidLevel, 0) + cfg.targetOffset;
    var won = num(s.teamTricks[dt], 0);
    var made = won >= target;
    var dScore = 0, oScore = 0;
    var st = s.bidStrain;
    if (made) {
      var perLevel = (st === 'C' || st === 'D') ? 20 : 30;
      var trickScore = st === 'N' ? (40 + (s.bidLevel - 1) * 30) : s.bidLevel * perLevel;
      var overVal = (st === 'C' || st === 'D') ? 20 : 30;
      var overtricks = won - target;
      var subtotal = trickScore + overtricks * overVal;
      var bonus = subtotal >= 100 ? 300 : 50;
      dScore = subtotal + bonus;
    } else {
      var under = target - won;
      oScore = 50 * under;
    }
    s.teamScores = [0, 0];
    s.teamScores[dt] = dScore;
    s.teamScores[ot] = oScore;
    s.over = true; s.phase = 'over';
    if (dScore === oScore) { s.winner = -1; s.tied = [0, 1, 2, 3]; }
    else {
      var wt = dScore > oScore ? dt : ot;
      s.winner = wt === 0 ? 0 : 1; /* 팀 대표 좌석: 팀0 → 0번, 팀1 → 1번 */
      s.tied = [];
    }
    setEvent(s, made ? 'dealMade' : 'dealFail', s.declarer,
      s.players[s.declarer].name + '팀 ' + brContractText(s.bidLevel, st) + ' 계약 ' + (made ? '성공!' : '실패…') +
      ' (' + won + '/' + target + '트릭) — ' + s.players[dt === 0 ? 0 : 1].name.replace(/ .*$/, '') + '팀 ' + dScore + '점 : 상대 ' + oScore + '점' +
      ' · 승자 ' + (s.winner < 0 ? '무승부' : s.players[s.winner].name + '팀'));
  }

  /* 브리지 더미 대행: play 단계에서 차례가 더미 좌석일 때는 declarer 가 더미의 손패를 대신 낸다.
     (봇·일반 좌석은 예전처럼 state.turn === seat 인 사람만 자기 손패를 낸다 — 기존 동작 불변) */
  function brIsDummyProxy(state, seat) {
    if (!state || typeof state !== 'object') return false;
    if (state.phase !== 'play') return false;
    if (!isInt(seat) || seat < 0 || seat >= 4) return false;
    if (!isInt(state.dummy) || state.dummy < 0 || state.dummy >= 4) return false;
    if (!isInt(state.declarer) || state.declarer < 0 || state.declarer >= 4) return false;
    if (state.dummy === seat) return false;
    return state.turn === state.dummy && seat === state.declarer;
  }
  /* 이 좌석이 지금 조작해야 하는 손패 좌석(더미 대행이면 더미 좌석) */
  function brActionSeat(state, seat) {
    return brIsDummyProxy(state, seat) ? state.dummy : seat;
  }
  /* 더미 대행 차례에만 합법 카드 템플릿을 내준다(사람이 낼 카드를 직접 고를 수 있게).
     자기 차례·비딩 차례에는 빈 배열 → 기존처럼 봇 추천(1클릭) 경로를 그대로 탄다. */
  function brLegalActions(state, seat) {
    if (!brIsDummyProxy(state, seat)) return [];
    if (state.over === true) return [];
    var legal = brLegal(state, state.dummy);
    var out = [];
    for (var i = 0; i < legal.length; i++) {
      out.push({ type: 'play', card: legal[i], label: brCardName(legal[i]) + ' 내기 (더미 대신)' });
    }
    return out;
  }

  function brApply(state0, seat, action, rng) {
    rng = makeRng(rng);
    if (!state0 || typeof state0 !== 'object') return badAction(state0, 'bad_state');
    if (state0.over === true || state0.phase === 'over') return badAction(state0, 'over');
    if (!isInt(seat) || seat < 0 || seat >= 4) return badAction(state0, 'bad_seat');
    if (!action || typeof action !== 'object') return badAction(state0, 'bad_action');
    var proxyDummy = brIsDummyProxy(state0, seat);
    if (state0.turn !== seat && !proxyDummy) return badAction(state0, 'not_your_turn');
    var s = clone(state0);
    var p = s.players[seat];
    var turnSeat = s.turn;           /* 실제로 카드를 내는 좌석(더미 대행이면 더미 좌석) */
    var cfg = BR_MODES[s.gameMode === 'classic' ? 'classic' : 'speed'];
    var type = action.type;

    if (s.phase === 'bid') {
      if (type === 'pass') {
        s.bids.push({ seat: seat, bid: 'P' });
        s.bidPasses = num(s.bidPasses, 0) + 1;
        if (s.bidLevel === 0) {
          if (s.bidPasses >= 4) {
            s.passouts = num(s.passouts, 0) + 1;
            if (s.passouts >= 2) {
              s.over = true; s.phase = 'over'; s.winner = -1; s.tied = [0, 1, 2, 3];
              setEvent(s, 'end', -1, '4연속 패스 — 계약 성립 없음, 무승부!');
            } else {
              s.dealNo = num(s.dealNo, 0) + 1;
              brDeal(s, rng);
              setEvent(s, 'redeal', -1, '4연속 패스 — 패스아웃, 새로 딜합니다. (' + s.players[s.turn].name + ' 비딩)');
            }
            bumpSeq(s);
            return okState(s);
          }
          setEvent(s, 'pass', seat, p.name + ' — 패스 (' + s.bidPasses + '/4)');
          s.turn = (seat + 1) % 4;
          bumpSeq(s);
          return okState(s);
        }
        if (s.bidPasses >= 3) {
          s.declarer = brFindDeclarer(s);
          s.dummy = (s.declarer + 2) % 4;
          s.phase = 'play';
          s.leadSeat = (s.declarer + 1) % 4;
          s.turn = s.leadSeat;
          s.trick = []; s.trickNo = 0; s.teamTricks = [0, 0];
          setEvent(s, 'auction', s.declarer,
            '비딩 종료 — ' + s.players[s.declarer].name + '팀 ' + brContractText(s.bidLevel, s.bidStrain) + ' 계약! 더미 ' + s.players[s.dummy].name + ' 손패 공개 · ' + s.players[s.turn].name + ' 리드');
        } else {
          setEvent(s, 'pass', seat, p.name + ' — 패스 (' + s.bidPasses + '/3)');
          s.turn = (seat + 1) % 4;
        }
        bumpSeq(s);
        return okState(s);
      }
      if (type === 'bid') {
        var lvl = -1, st = '';
        if (typeof action.bid === 'string') {
          var m = /^([1-7])([CDHSN])$/.exec(action.bid.trim().toUpperCase());
          if (m) { lvl = Number(m[1]); st = m[2]; }
        } else {
          lvl = num(action.level, -1);
          st = typeof action.strain === 'string' ? action.strain.toUpperCase() : '';
        }
        if (!isInt(lvl) || lvl < 1 || lvl > cfg.maxLevel || BR_STRAINS.indexOf(st) < 0) return badAction(state0, 'invalid_bid');
        if (s.bidLevel > 0) {
          var higher = (lvl > s.bidLevel) || (lvl === s.bidLevel && brStrainIdx(st) > brStrainIdx(s.bidStrain));
          if (!higher) return badAction(state0, 'bid_too_low');
        }
        s.bids.push({ seat: seat, bid: String(lvl) + st });
        s.bidLevel = lvl; s.bidStrain = st; s.bidSeat = seat; s.bidPasses = 0;
        setEvent(s, 'bid', seat, p.name + ' — ' + brContractText(lvl, st) + ' 입찰!');
        s.turn = (seat + 1) % 4;
        bumpSeq(s);
        return okState(s);
      }
      return badAction(state0, 'bad_action');
    }

    if (s.phase === 'play') {
      if (type !== 'play') return badAction(state0, 'expected_play');
      var card = action.card;
      var hp = s.players[turnSeat];          /* 더미 대행이면 더미의 손패, 아니면 자기 손패 */
      if (!hp || typeof card !== 'string' || hp.hand.indexOf(card) < 0) return badAction(state0, 'not_in_hand');
      var legal = brLegal(s, turnSeat);
      if (legal.indexOf(card) < 0) return badAction(state0, 'must_follow_suit');
      hp.hand.splice(hp.hand.indexOf(card), 1);
      s.trick.push({ seat: turnSeat, card: card });
      var playMsg = proxyDummy ? (p.name + ' → 더미 ' + hp.name + ' 대신 ' + brCardName(card)) : (p.name + ' — ' + brCardName(card));
      if (s.trick.length < 4) {
        setEvent(s, 'play', turnSeat, playMsg);
        s.turn = (s.leadSeat + s.trick.length) % 4;
        bumpSeq(s);
        return okState(s);
      }
      var lead = brSuit(s.trick[0].card);
      var trump = s.bidStrain === 'N' ? '' : s.bidStrain;
      var w = brTrickWinner(s.trick, trump, lead);
      s.teamTricks[brTeam(w.seat)] = num(s.teamTricks[brTeam(w.seat)], 0) + 1;
      s.trick = [];
      s.trickNo = num(s.trickNo, 0) + 1;
      if (s.trickNo >= cfg.tricks) {
        brScoreDeal(s);
      } else {
        s.leadSeat = w.seat; s.turn = w.seat;
        setEvent(s, 'trick', w.seat, s.players[w.seat].name + '님이 트릭 승리 (계약팀 ' + s.teamTricks[brTeam(s.declarer)] + ' · 수비팀 ' + s.teamTricks[1 - brTeam(s.declarer)] + ')');
      }
      bumpSeq(s);
      return okState(s);
    }

    return badAction(state0, 'bad_phase');
  }

  function brProject(state, seat) {
    if (!state || typeof state !== 'object') return state;
    var s = clone(state);
    var isSeat = isInt(seat) && seat >= 0 && seat < 4;
    var revealDummy = (state.phase === 'play' || state.phase === 'over');
    for (var i = 0; i < 4; i++) {
      var rawP = (state.players && state.players[i]) ? state.players[i] : {};
      var rh = Array.isArray(rawP.hand) ? rawP.hand : [];
      s.players[i].handCount = rh.length;
      var visible = (isSeat && i === seat) || (revealDummy && i === state.dummy);
      if (!visible) s.players[i].hand = [];
    }
    return s;
  }

  function brNormalize(state) {
    if (!state || typeof state !== 'object') state = {};
    var mode = state.gameMode === 'classic' ? 'classic' : 'speed';
    var rawP = toArr(state.players), players = [], i;
    for (i = 0; i < 4; i++) {
      var p = (rawP[i] && typeof rawP[i] === 'object') ? rawP[i] : {};
      var hr = toArr(p.hand), hand = [];
      for (var h = 0; h < hr.length; h++) if (brIsCard(hr[h])) hand.push(hr[h]);
      players.push({ name: str(p.name, '플레이어' + (i + 1), 12), bot: p.bot === true, hand: hand });
    }
    var bRaw = toArr(state.bids), bids = [];
    for (i = 0; i < bRaw.length; i++) {
      var b = (bRaw[i] && typeof bRaw[i] === 'object') ? bRaw[i] : {};
      var bd = typeof b.bid === 'string' ? b.bid : 'P';
      if (bd !== 'P' && !/^[1-7][CDHSN]$/.test(bd)) bd = 'P';
      bids.push({ seat: clampInt(b.seat, 0, 3, 0), bid: bd });
    }
    var tRaw = toArr(state.trick), trick = [];
    for (i = 0; i < tRaw.length; i++) {
      var t = (tRaw[i] && typeof tRaw[i] === 'object') ? tRaw[i] : {};
      if (brIsCard(t.card)) trick.push({ seat: clampInt(t.seat, 0, 3, 0), card: t.card });
    }
    var phase = state.phase;
    if (phase !== 'bid' && phase !== 'play' && phase !== 'over') phase = 'bid';
    var over = state.over === true || phase === 'over';
    if (over) phase = 'over';
    var tiedRaw = toArr(state.tied), tied = [];
    for (i = 0; i < tiedRaw.length; i++) {
      var tv = num(tiedRaw[i], -1);
      if (tv >= 0 && tv < 4 && tied.indexOf(tv) < 0) tied.push(tv);
    }
    var le = (state.lastEvent && typeof state.lastEvent === 'object') ? state.lastEvent : {};
    return {
      v: VERSION, key: BR_KEY, gameMode: mode, n: 4,
      phase: phase, turn: clampInt(state.turn, 0, 3, 0),
      seq: Math.max(0, num(state.seq, 0)), dealNo: Math.max(0, num(state.dealNo, 0)),
      passouts: Math.max(0, num(state.passouts, 0)),
      over: over, winner: clampInt(state.winner, -1, 3, -1), tied: tied,
      players: players, bids: bids,
      bidLevel: clampInt(state.bidLevel, 0, 7, 0),
      bidStrain: BR_STRAINS.indexOf(state.bidStrain) >= 0 ? state.bidStrain : '',
      bidSeat: clampInt(state.bidSeat, -1, 3, -1),
      bidPasses: clampInt(state.bidPasses, 0, 4, 0),
      declarer: clampInt(state.declarer, -1, 3, -1),
      dummy: clampInt(state.dummy, -1, 3, -1),
      trick: trick,
      leadSeat: clampInt(state.leadSeat, 0, 3, 0),
      trickNo: clampInt(state.trickNo, 0, 13, 0),
      teamTricks: toDenseNum(state.teamTricks, 2, 0),
      teamScores: toDenseNum(state.teamScores, 2, 0),
      lastEvent: { type: str(le.type, '', 24), seat: clampInt(le.seat, -1, 3, -1), msg: str(le.msg, '', 480) }
    };
  }

  /* ── 브리지 봇 ── */
  function brBotBid(s, seat) {
    var p = s.players[seat], cfg = BR_MODES[s.gameMode === 'classic' ? 'classic' : 'speed'];
    if (s.bidSeat === seat) return { type: 'pass' };
    if (s.bidSeat >= 0 && brTeam(s.bidSeat) === brTeam(seat)) return { type: 'pass' };
    var hand = p.hand;
    var hcp = 0, counts = { C: 0, D: 0, H: 0, S: 0 }, hcpBySuit = { C: 0, D: 0, H: 0, S: 0 };
    for (var i = 0; i < hand.length; i++) {
      var su = brSuit(hand[i]), rk = brRank(hand[i]);
      var hp = BR_HCP[rk] || 0;
      hcp += hp; counts[su] += 1; hcpBySuit[su] += hp;
    }
    var dist = 0;
    for (i = 0; i < BR_SUIT_LIST.length; i++) {
      var n = counts[BR_SUIT_LIST[i]];
      if (n === 0) dist += 3; else if (n === 1) dist += 2; else if (n === 2) dist += 1;
    }
    var total = hcp + dist;
    var maxLevel;
    if (cfg.tricks <= 6) {
      /* 스피드(6트릭): 1단계=4트릭 · 2단계=5트릭 · 3단계=6트릭 */
      if (hcp >= 18) maxLevel = 3;
      else if (hcp >= 14) maxLevel = 2;
      else if (total >= 10) maxLevel = 1;
      else maxLevel = 0;
    } else {
      if (hcp >= 22) maxLevel = 5;
      else if (hcp >= 19) maxLevel = 4;
      else if (hcp >= 16) maxLevel = 3;
      else if (hcp >= 14) maxLevel = 2;
      else if (total >= 11) maxLevel = 1;
      else maxLevel = 0;
    }
    if (maxLevel > cfg.maxLevel) maxLevel = cfg.maxLevel;
    /* 4번째 좌석 패스아웃 방지 */
    var lastSeat = (s.bidLevel === 0 && s.bidPasses >= 3);
    if (maxLevel < 1 && !(lastSeat && total >= 8)) return { type: 'pass' };
    if (maxLevel < 1) maxLevel = 1;
    var order = ['S', 'H', 'D', 'C'];
    var maxLen = 0, bestSuit = 'S', bestTie = -1;
    for (i = 0; i < order.length; i++) {
      var so = order[i];
      if (counts[so] > maxLen || (counts[so] === maxLen && hcpBySuit[so] > bestTie)) {
        maxLen = counts[so]; bestSuit = so; bestTie = hcpBySuit[so];
      }
    }
    var strain = (maxLen <= 4 && hcp >= 15) ? 'N' : bestSuit;
    var curIdx = s.bidLevel > 0 ? brStrainIdx(s.bidStrain) : -1;
    var myIdx = brStrainIdx(strain);
    var lvl;
    if (s.bidLevel === 0) lvl = 1;
    else if (myIdx > curIdx) lvl = s.bidLevel;
    else lvl = s.bidLevel + 1;
    if (lvl > maxLevel || lvl > cfg.maxLevel) return { type: 'pass' };
    return { type: 'bid', level: lvl, strain: strain };
  }
  function brBotPlay(s, seat) {
    var legal = brLegal(s, seat);
    if (!legal.length) return null;
    var trump = s.bidStrain === 'N' ? '' : s.bidStrain;
    var trick = s.trick, i;
    if (!trick.length) {
      var hand = s.players[seat].hand;
      var aces = [], counts = { C: 0, D: 0, H: 0, S: 0 };
      for (i = 0; i < hand.length; i++) counts[brSuit(hand[i])] += 1;
      for (i = 0; i < legal.length; i++) if (brRank(legal[i]) === 'A') aces.push(legal[i]);
      if (aces.length) {
        var bestA = aces[0];
        for (i = 1; i < aces.length; i++) {
          if (counts[brSuit(aces[i])] > counts[brSuit(bestA)] ||
            (counts[brSuit(aces[i])] === counts[brSuit(bestA)] && brSuit(aces[i]) !== trump && brSuit(bestA) === trump)) bestA = aces[i];
        }
        return { type: 'play', card: bestA };
      }
      var pickSuit = null, maxC = -1;
      for (i = 0; i < SUIT_ORDER.length; i++) {
        var so = SUIT_ORDER[i];
        if (counts[so] > maxC) { maxC = counts[so]; pickSuit = so; }
      }
      var cands = [];
      for (i = 0; i < legal.length; i++) if (brSuit(legal[i]) === pickSuit) cands.push(legal[i]);
      if (!cands.length) cands = legal;
      return { type: 'play', card: brLowest(cands) };
    }
    var lead = brSuit(trick[0].card);
    var curW = brTrickWinner(trick, trump, lead);
    var partner = (seat + 2) % 4;
    if (curW.seat === partner) return { type: 'play', card: brLowest(legal) };
    var winChoice = null;
    for (i = 0; i < legal.length; i++) {
      var test = trick.concat([{ seat: seat, card: legal[i] }]);
      if (brTrickWinner(test, trump, lead).seat === seat) {
        if (winChoice === null || brPower(legal[i]) < brPower(winChoice)) winChoice = legal[i];
      }
    }
    if (winChoice !== null) return { type: 'play', card: winChoice };
    return { type: 'play', card: brLowest(legal) };
  }
  function brNextBotAction(state, seat, rng) {
    if (!state || typeof state !== 'object') return null;
    if (state.over === true || state.phase === 'over') return null;
    if (!isInt(seat) || seat < 0 || seat >= 4) return null;
    if (state.turn !== seat) return null;
    if (state.phase === 'bid') return brBotBid(state, seat);
    if (state.phase === 'play') return brBotPlay(state, seat);
    return null;
  }

  /* =====================================================================
     ██ 3. SPEEDCARD — 🏎️ 스피드 카드 (2인 · 턴제 변형 듀얼)
     ===================================================================== */
  var SP_KEY = 'speedcard';
  var SP_SUITS = ['S', 'H', 'D', 'C'];
  var SP_RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  var SP_VAL = (function () { var o = {}; for (var i = 0; i < SP_RANKS.length; i++) o[SP_RANKS[i]] = i + 1; return o; })(); /* A=1 … K=13 */
  var SP_MODES = {
    speed: { handMax: 5, totalPerPlayer: 15, jokers: false, label: '스피드(각 15장 · 52장 덱)' },
    classic: { handMax: 5, totalPerPlayer: 26, jokers: true, label: '클래식(각 26장 · 52장+조커 2장)' }
  };

  function spIsCard(c) {
    if (c === 'JOKER') return true;
    if (typeof c !== 'string' || c.length < 2) return false;
    return SP_SUITS.indexOf(c.charAt(0)) >= 0 && SP_VAL.hasOwnProperty(c.slice(1));
  }
  function spSuit(card) { return card === 'JOKER' ? '' : card.charAt(0); }
  function spRank(card) { return card === 'JOKER' ? '' : card.slice(1); }
  function spVal(card) { return card === 'JOKER' ? 0 : (SP_VAL[spRank(card)] || 0); }
  function spCardName(card) { return card === 'JOKER' ? '🃏조커' : SUIT_SYM[spSuit(card)] + spRank(card); }
  /* 연결 판정 — ±1 연속 숫자(A↔K 랩어라운드) · 조커는 만능 */
  function spLinked(card, top) {
    if (card === 'JOKER' || top === 'JOKER') return true;
    if (!spIsCard(card) || !spIsCard(top)) return false;
    var d = Math.abs(spVal(card) - spVal(top));
    return d === 1 || d === 12; /* A(1)↔K(13) */
  }
  function spBuildDeck(jokers) {
    var d = [];
    for (var s = 0; s < SP_SUITS.length; s++) for (var r = 0; r < SP_RANKS.length; r++) d.push(SP_SUITS[s] + SP_RANKS[r]);
    if (jokers) { d.push('JOKER'); d.push('JOKER'); }
    return d;
  }
  function spNormCards(x) {
    var raw = toArr(x), out = [];
    for (var i = 0; i < raw.length; i++) if (spIsCard(raw[i])) out.push(raw[i]);
    return out;
  }

  function spCreateState(players, setup, rng) {
    rng = makeRng(rng); setup = setup || {};
    var mode = modeOf(setup) === 'classic' ? 'classic' : 'speed';
    var cfg = SP_MODES[mode];
    var ros = roster(players, setup, 2, 2);
    var deck = shuffleArr(spBuildDeck(cfg.jokers), rng);
    var center = [deck.pop(), deck.pop()];
    var pls = [], i, k;
    for (i = 0; i < 2; i++) {
      var hand = [], pile = [], take = cfg.totalPerPlayer;
      for (k = 0; k < cfg.handMax && take > 0; k++) { hand.push(deck.pop()); take--; }
      for (k = 0; k < take; k++) pile.push(deck.pop());
      hand.sort();
      pls.push({ name: ros.names[i], bot: ros.bots[i] === true, hand: hand, drawPile: pile });
    }
    var start = (rng() < 0.5) ? 0 : 1;
    return {
      v: VERSION, key: SP_KEY, gameMode: mode, n: 2,
      phase: 'play', turn: start, seq: 0,
      over: false, winner: -1, tied: [],
      turnPlays: 0,
      players: pls, center: center,
      lastEvent: { type: 'start', seat: -1, msg: '스피드 카드 시작! ' + cfg.label + ' — ' + pls[start].name + '님부터, 중앙 ' + spCardName(center[0]) + ' / ' + spCardName(center[1]) }
    };
  }

  function spFinalize(s, seat, msg) {
    s.over = true; s.phase = 'over';
    s.winner = seat; s.tied = [];
    setEvent(s, 'end', seat, msg);
  }

  function spApply(state0, seat, action, rng) {
    rng = makeRng(rng);
    if (!state0 || typeof state0 !== 'object') return badAction(state0, 'bad_state');
    if (state0.over === true || state0.phase === 'over') return badAction(state0, 'over');
    if (!isInt(seat) || seat < 0 || seat >= 2) return badAction(state0, 'bad_seat');
    if (!action || typeof action !== 'object') return badAction(state0, 'bad_action');
    if (state0.turn !== seat) return badAction(state0, 'not_your_turn');
    var s = clone(state0);
    var p = s.players[seat];
    var cfg = SP_MODES[s.gameMode === 'classic' ? 'classic' : 'speed'];
    var type = action.type;

    if (type === 'play') {
      var card = action.card;
      if (typeof card !== 'string') return badAction(state0, 'bad_card');
      var hi = p.hand.indexOf(card);
      if (hi < 0) return badAction(state0, 'not_in_hand');
      var pile = action.pile;
      if (pile === undefined || pile === null) {
        if (spLinked(card, s.center[0])) pile = 0;
        else if (spLinked(card, s.center[1])) pile = 1;
        else return badAction(state0, 'not_playable');
      }
      pile = num(pile, -1);
      if (pile !== 0 && pile !== 1) return badAction(state0, 'bad_pile');
      if (!spLinked(card, s.center[pile])) return badAction(state0, 'not_playable');
      p.hand.splice(hi, 1);
      s.center[pile] = card;
      s.turnPlays = num(s.turnPlays, 0) + 1;
      setEvent(s, 'play', seat, p.name + ' — ' + spCardName(card) + ' 연결! 중앙 ' + spCardName(s.center[0]) + ' / ' + spCardName(s.center[1]) + (p.hand.length ? ' · 손패 ' + p.hand.length + '장' : ' · 손패 0장'));
      bumpSeq(s);
      if (p.hand.length === 0 && p.drawPile.length === 0) {
        spFinalize(s, seat, p.name + ' — 손패와 더미를 모두 비웠습니다! 승리!');
      }
      return okState(s);
    }

    if (type === 'end') {
      var played = num(s.turnPlays, 0);
      var discarded = '';
      if (played === 0 && p.hand.length > 0) {
        var di = num(action.discard, -1);
        if (!isInt(di) || di < 0 || di >= p.hand.length) return badAction(state0, 'must_discard');
        discarded = p.hand.splice(di, 1)[0];
      }
      var drawn = 0;
      while (p.hand.length < cfg.handMax && p.drawPile.length > 0) { p.hand.push(p.drawPile.pop()); drawn++; }
      if (drawn > 0) p.hand.sort();
      s.turnPlays = 0;
      var parts = [];
      if (discarded) parts.push('막힘 — 1장 버림(' + spCardName(discarded) + ')');
      if (drawn > 0) parts.push('더미에서 ' + drawn + '장 리필');
      if (!parts.length) parts.push('리필 없음');
      setEvent(s, 'end', seat, p.name + ' — 턴 종료: ' + parts.join(' · ') + ' (손패 ' + p.hand.length + ' · 더미 ' + p.drawPile.length + ')');
      bumpSeq(s);
      if (p.hand.length === 0 && p.drawPile.length === 0) {
        spFinalize(s, seat, p.name + ' — 마지막 카드까지 정리! 승리!');
        return okState(s);
      }
      s.turn = 1 - seat;
      return okState(s);
    }

    return badAction(state0, 'bad_action');
  }

  function spProject(state, seat) {
    if (!state || typeof state !== 'object') return state;
    var s = clone(state);
    var isSeat = isInt(seat) && seat >= 0 && seat < 2;
    for (var i = 0; i < 2; i++) {
      var rawP = (state.players && state.players[i]) ? state.players[i] : {};
      var rh = Array.isArray(rawP.hand) ? rawP.hand : [];
      var rp = Array.isArray(rawP.drawPile) ? rawP.drawPile : [];
      s.players[i].handCount = rh.length;
      s.players[i].drawCount = rp.length;
      if (!(isSeat && i === seat)) { s.players[i].hand = []; s.players[i].drawPile = []; }
    }
    return s;
  }

  function spNormalize(state) {
    if (!state || typeof state !== 'object') state = {};
    var mode = state.gameMode === 'classic' ? 'classic' : 'speed';
    var rawP = toArr(state.players), players = [], i;
    for (i = 0; i < 2; i++) {
      var p = (rawP[i] && typeof rawP[i] === 'object') ? rawP[i] : {};
      players.push({
        name: str(p.name, '플레이어' + (i + 1), 12), bot: p.bot === true,
        hand: spNormCards(p.hand), drawPile: spNormCards(p.drawPile)
      });
    }
    var cRaw = toArr(state.center), center = [];
    for (i = 0; i < 2; i++) center.push(spIsCard(cRaw[i]) ? cRaw[i] : 'SA');
    var phase = state.phase === 'over' ? 'over' : 'play';
    var over = state.over === true || phase === 'over';
    if (over) phase = 'over';
    var tiedRaw = toArr(state.tied), tied = [];
    for (i = 0; i < tiedRaw.length; i++) {
      var tv = num(tiedRaw[i], -1);
      if ((tv === 0 || tv === 1) && tied.indexOf(tv) < 0) tied.push(tv);
    }
    var le = (state.lastEvent && typeof state.lastEvent === 'object') ? state.lastEvent : {};
    return {
      v: VERSION, key: SP_KEY, gameMode: mode, n: 2,
      phase: phase, turn: clampInt(state.turn, 0, 1, 0),
      seq: Math.max(0, num(state.seq, 0)),
      over: over, winner: clampInt(state.winner, -1, 1, -1), tied: tied,
      turnPlays: clampInt(state.turnPlays, 0, 99, 0),
      players: players, center: center,
      lastEvent: { type: str(le.type, '', 24), seat: clampInt(le.seat, -1, 1, -1), msg: str(le.msg, '', 480) }
    };
  }

  /* ── 스피드 카드 봇 ── */
  function spLegalOptions(s, seat) {
    var hand = s.players[seat].hand, out = [];
    for (var i = 0; i < hand.length; i++) {
      for (var pile = 0; pile < 2; pile++) {
        if (spLinked(hand[i], s.center[pile])) out.push({ idx: i, card: hand[i], pile: pile });
      }
    }
    return out;
  }
  function spDist(card, top) {
    if (card === 'JOKER' || top === 'JOKER') return 0;
    var d = Math.abs(spVal(card) - spVal(top));
    if (d > 6) d = 13 - d;
    return d;
  }
  function spPickDiscard(hand, center) {
    var bestI = 0, bestSc = -1e9;
    for (var i = 0; i < hand.length; i++) {
      var c = hand[i];
      var d = Math.min(spDist(c, center[0]), spDist(c, center[1]));
      var sc = d * 10 + spVal(c) * 0.1 - (c === 'JOKER' ? 1000 : 0);
      if (sc > bestSc) { bestSc = sc; bestI = i; }
    }
    return bestI;
  }
  function spBotAct(s, seat) {
    var p = s.players[seat];
    var opts = spLegalOptions(s, seat);
    if (!opts.length) {
      if (num(s.turnPlays, 0) === 0 && p.hand.length > 0) return { type: 'end', discard: spPickDiscard(p.hand, s.center) };
      return { type: 'end' };
    }
    var best = null;
    for (var o = 0; o < opts.length; o++) {
      var op = opts[o];
      var c0 = s.center[0], c1 = s.center[1];
      if (op.pile === 0) c0 = op.card; else c1 = op.card;
      var rem = p.hand.slice();
      rem.splice(op.idx, 1);
      var nexts = 0;
      for (var k = 0; k < rem.length; k++) {
        if (spLinked(rem[k], c0) || spLinked(rem[k], c1)) nexts++;
      }
      var sc = nexts * 10;
      if (op.card === 'JOKER') sc -= 4;
      if (rem.length === 0 && p.drawPile.length === 0) sc += 1000;
      /* 같은 점수면 먼저 나온 후보(결정적) */
      if (best === null || sc > best.sc) best = { sc: sc, op: op };
    }
    return { type: 'play', card: best.op.card, pile: best.op.pile };
  }
  function spNextBotAction(state, seat, rng) {
    if (!state || typeof state !== 'object') return null;
    if (state.over === true || state.phase === 'over') return null;
    if (!isInt(seat) || seat < 0 || seat >= 2) return null;
    if (state.turn !== seat) return null;
    return spBotAct(state, seat);
  }

  /* =====================================================================
     플러그인 조립 · 메타 · 등록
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

  var META_PINOCHLE = {
    key: PC_KEY, name: '🃏 피노클', emoji: '🃏',
    genre: 'trick', genreName: '트릭테이킹 · 멜드',
    min: 4, max: 4, minP: 4, maxP: 4,
    bots: true, botTarget: 4, minutes: 15, isNew: true,
    desc: '피노클 전용 48장 덱(9·10·J·Q·K·A 두 벌)으로 2:2 팀을 이뤄 입찰하고 으뜸패를 정한 뒤, 멜드(결혼·피노클·런)와 12개 트릭 점수를 합쳐 계약을 달성하는 클래식 트릭테이킹! 스피드는 1딜·목표 150점, 클래식은 목표 500점입니다.',
    intro: '각자 12장을 받아 50점부터 10점 단위로 입찰(최고 200점)하고, 낙찰자가 으뜸패를 선언하면 멜드가 자동 계산됩니다. 트릭은 A > 10 > K > Q > J > 9 서열이며 같은 무늬가 있으면 반드시 팔로우합니다. A=11 · 10=10 · K=4 · Q=3 · J=2 점, 마지막 트릭 +10. 계약 팀은 (팀 멜드 + 팀 트릭 점수)이 입찰가 이상이면 전액 획득, 못 하면 이번 딜 0점! 상대 팀은 자기 멜드 + 트릭 점수를 항상 챙깁니다.',
    tags: ['피노클', 'pinochle', '트릭테이킹', '멜드', '팀전', '2대2', '카드', '트럼프', '클래식 카드'],
    modes: {
      speed: { name: '⚡ 스피드 1딜', emoji: '⚡', desc: '1딜만 진행 · 목표 150점 기준 — 짧은 한 판' },
      classic: { name: '👑 클래식 500', emoji: '👑', desc: '목표 500점 도달까지 반복(최대 4딜) · 정통 팀 피노클' }
    }
  };

  var META_BRIDGE = {
    key: BR_KEY, name: '🌉 콘트랙트 브리지', emoji: '🌉',
    genre: 'trick', genreName: '트릭테이킹 · 경매',
    min: 4, max: 4, minP: 4, maxP: 4,
    bots: true, botTarget: 4, minutes: 20, isNew: true,
    desc: '52장 표준 덱으로 2:2 팀이 계약 비딩(1~7단계 × ♣♦♥♠NT 또는 패스)을 하고, 낙찰자의 파트너(더미) 손패를 공개한 뒤 13트릭을 겨루는 콘트랙트 브리지 압축판! 스피드는 6장·6트릭으로 압축됩니다.',
    intro: '비딩은 1♣부터 7NT까지 오름차순(같은 단계면 ♣<♦<♥<♠<NT)으로 진행하고 3연속 패스면 계약이 확정됩니다. 최종 계약 무늬를 팀에서 처음 선언한 사람이 declarer가 되어 더미 손패를 공개하고, declarer는 자기 차례와 더미 차례를 모두 플레이합니다. 같은 무늬가 있으면 반드시 팔로우, 으뜸패는 최우선(NT는 없음). 클래식은 단계+6트릭(1♣=7트릭…7NT=13트릭), 스피드는 단계+3트릭(1단계=4트릭·2단계=5트릭·3단계=6트릭, 입찰 1~3단계)이 목표입니다. 성공하면 계약 점수 + 초과 트릭 + 보너스(100점 이상 300, 미만 50)를, 실패하면 수비팀이 언더트릭당 50점을 가져갑니다.',
    tags: ['브리지', 'bridge', '콘트랙트 브리지', '트릭테이킹', '경매', '비딩', '더미', '팀전', '2대2', '카드', '클래식 카드'],
    modes: {
      speed: { name: '⚡ 스피드 6트릭', emoji: '⚡', desc: '각 6장 · 6트릭 압축 · 1~3단계(단계+3=목표 트릭: 4~6트릭)' },
      classic: { name: '👑 클래식 13트릭', emoji: '👑', desc: '각 13장 · 13트릭 · 1~7단계(단계+6=목표 트릭)' }
    }
  };

  var META_SPEEDCARD = {
    key: SP_KEY, name: '🏎️ 스피드 카드', emoji: '🏎️',
    genre: 'card', genreName: '카드 · 스피드 듀얼',
    min: 2, max: 2, minP: 2, maxP: 2,
    bots: true, botTarget: 2, minutes: 8, isNew: true,
    desc: '실시간 핑 부담을 없앤 턴제 변형 스피드! 중앙 카드 2장과 ±1(또는 A↔K 랩어라운드)로 이어지는 카드를 콤보처럼 연속으로 내고, 막히면 리필하며, 손패와 더미를 먼저 비우면 승리합니다.',
    intro: '중앙에는 두 파일의 맨 위 카드가 놓입니다. 자기 차례에 ±1 숫자( A↔K 랩어라운드 )로 이어지는 카드를 손패에서 낼 수 있는 만큼 연속으로(콤보) 내고, 더 못 내거나 그만두려면 `end`로 턴을 마칩니다. 턴을 마치면 더미에서 손패 한도(5장)까지 리필! 만약 이번 턴에 낸 카드가 하나도 없다면(막힘) 손패 1장을 버리고 리필합니다. 손패와 더미를 먼저 모두 비운 사람이 승리! 클래식(각 26장)에는 조커 2장이 들어가 아무 파일에나 낼 수 있고, 조커가 올라간 파일은 다음 카드를 가리지 않습니다.',
    tags: ['스피드', 'speed', '스피드 카드', '카드', '듀얼', '1대1', '콤보', '연속 연결', '조커', '턴제'],
    modes: {
      speed: { name: '⚡ 스피드 15장', emoji: '⚡', desc: '각 15장(손패 5 + 더미 10) · 52장 덱 · 조커 없음' },
      classic: { name: '👑 클래식 26장', emoji: '👑', desc: '각 26장(손패 5 + 더미 21) · 52장 + 조커 2장 = 54장' }
    }
  };

  var PC_HELPERS = {
    MODES: PC_MODES, SUITS: PC_SUITS, RANKS: PC_RANKS, POWER: PC_POWER, POINTS: PC_POINTS,
    MIN_BID: PC_MIN_BID, BID_STEP: PC_BID_STEP, MAX_BID: PC_MAX_BID, DECK: PC_DECK,
    isCard: pcIsCard, suit: pcSuit, rank: pcRank, power: pcPower, points: pcPoints, team: pcTeam,
    cardName: pcCardName, meld: pcMeld, legal: pcLegal, trickWinner: pcTrickWinner, estimate: pcEstimate
  };
  var BR_HELPERS = {
    MODES: BR_MODES, STRAINS: BR_STRAINS, SUITS: BR_SUIT_LIST, RANKS: BR_RANKS, POWER: BR_POWER, HCP: BR_HCP, DECK: BR_DECK,
    isCard: brIsCard, suit: brSuit, rank: brRank, power: brPower, team: brTeam, cardName: brCardName,
    strainIdx: brStrainIdx, strainName: brStrainName, contractText: brContractText,
    legal: brLegal, trickWinner: brTrickWinner
  };
  var SP_HELPERS = {
    MODES: SP_MODES, SUITS: SP_SUITS, RANKS: SP_RANKS, VALUES: SP_VAL,
    isCard: spIsCard, suit: spSuit, rank: spRank, val: spVal, cardName: spCardName,
    linked: spLinked, buildDeck: spBuildDeck, legalOptions: spLegalOptions
  };

  var PLUGIN_PINOCHLE = buildPlugin(META_PINOCHLE, {
    createState: pcCreateState, applyAction: pcApply, projectForPlayer: pcProject,
    normalize: pcNormalize, nextBotAction: pcNextBotAction,
    extra: { helpers: PC_HELPERS }
  });
  var PLUGIN_BRIDGE = buildPlugin(META_BRIDGE, {
    createState: brCreateState, applyAction: brApply, projectForPlayer: brProject,
    normalize: brNormalize, nextBotAction: brNextBotAction,
    extra: { helpers: BR_HELPERS, legalActions: brLegalActions, actionSeat: brActionSeat, isDummyProxy: brIsDummyProxy }
  });
  var PLUGIN_SPEEDCARD = buildPlugin(META_SPEEDCARD, {
    createState: spCreateState, applyAction: spApply, projectForPlayer: spProject,
    normalize: spNormalize, nextBotAction: spNextBotAction,
    extra: { helpers: SP_HELPERS }
  });

  /* =====================================================================
     Exports
     ===================================================================== */
  var GAMES = { pinochle: PLUGIN_PINOCHLE, bridge: PLUGIN_BRIDGE, speedcard: PLUGIN_SPEEDCARD };
  var KEYS = ['pinochle', 'bridge', 'speedcard'];
  var PACK = {
    VERSION: VERSION,
    keys: KEYS,
    games: GAMES,
    pinochle: PLUGIN_PINOCHLE,
    bridge: PLUGIN_BRIDGE,
    speedcard: PLUGIN_SPEEDCARD,
    data: {
      pinochle: {
        suits: PC_SUITS.slice(), suitNames: SUIT_SYM, ranks: PC_RANKS.slice(),
        power: clone(PC_POWER), points: clone(PC_POINTS),
        minBid: PC_MIN_BID, bidStep: PC_BID_STEP, maxBid: PC_MAX_BID,
        deck: PC_DECK.slice(), modes: clone(PC_MODES)
      },
      bridge: {
        strains: BR_STRAINS.slice(), suits: BR_SUIT_LIST.slice(), suitNames: SUIT_SYM, ranks: BR_RANKS.slice(),
        power: clone(BR_POWER), hcp: clone(BR_HCP), deck: BR_DECK.slice(),
        deckSize: BR_DECK.length, modes: clone(BR_MODES)
      },
      speedcard: {
        suits: SP_SUITS.slice(), ranks: SP_RANKS.slice(), values: clone(SP_VAL),
        modes: clone(SP_MODES), speedDeck: spBuildDeck(false).length, classicDeck: spBuildDeck(true).length
      }
    },
    helpers: {
      clone: clone, toArr: toArr, shuffleArr: shuffleArr,
      pcMeld: pcMeld, pcTrickWinner: pcTrickWinner, pcLegal: pcLegal, pcPoints: pcPoints, pcPower: pcPower, pcIsCard: pcIsCard, pcEstimate: pcEstimate, pcTeam: pcTeam,
      brTrickWinner: brTrickWinner, brLegal: brLegal, brPower: brPower, brIsCard: brIsCard, brTeam: brTeam, brSuit: brSuit, suit: brSuit,
      spLinked: spLinked, spVal: spVal, spIsCard: spIsCard, spLegalOptions: spLegalOptions, spCardName: spCardName, spNormCards: spNormCards,
      pcSuits: PC_SUITS, pcRanks: PC_RANKS, pcDeck: PC_DECK, brDeck: BR_DECK, brStrains: BR_STRAINS, spSuits: SP_SUITS, spRanks: SP_RANKS,
      pcModes: PC_MODES, brModes: BR_MODES, spModes: SP_MODES
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = PACK;
  root.BH_G27 = PACK;

  /* BH_PLUGINS 가 이미 로드돼 있으면 자동 등록 (이미 등록된 key 는 건너뜀) */
  try {
    if (root.BH_PLUGINS && typeof root.BH_PLUGINS.register === 'function') {
      for (var bi = 0; bi < KEYS.length; bi++) {
        var bk = KEYS[bi];
        if (!root.BH_PLUGINS.has(bk)) root.BH_PLUGINS.register(GAMES[bk]);
      }
    }
  } catch (e) { /* 레지스트리 등록 실패는 모듈 사용을 막지 않는다 */ }
})(typeof window !== 'undefined' ? window : globalThis);
