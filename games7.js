/* =====================================================================
   GAMES 7 — 5차B 신작 5종 독립 모듈 (홀덤 · 아발론 · 마피아 · 인사이더 · 더 마인드)
   ※ 5차A의 공용 파일(app.js · protocol.js · catalog.js · modes.js · index.html ·
     styles.css)은 절대 건드리지 않는 "독립 모듈"이다. 통합 담당이 아래 API를
     그대로 연결한다.

   게임 5종 (전부 ⚡ 스피드 / 👑 클래식 2모드):
     1. holdem  (텍사스 홀덤)  2~8인  봇 지원(botTarget 4) · 가상 칩 전용
     2. avalon  (아발론)       5~10인 봇 지원(botTarget 5) · 기본 레지스탕스 ~ 멀린·퍼시벌·모르가나·암살자
     3. mafia   (마피아)       4~10인 봇 지원(botTarget 5) · 시민·마피아·의사·경찰
     4. insider (인사이더 게임) 4~8인  사람 전용 · 마스터/인사이더/시민
     5. themind (더 마인드)     2~4인  사람 전용(협동) · 1~100 숫자 카드

   공통 인터페이스 (게임 엔진 객체 1개당):
     meta                                               — 카탈로그 메타
     createState(players, setup, rng)  -> state         — RTDB 안전 JSON
     applyAction(state, seat, action, rng) -> { ok, state, error? }
     projectForPlayer(state, seat)     -> state         — 비밀 정보 완벽 마스킹된 사본
     normalize(state)                  -> state         — RTDB null/빈 배열 드롭 복원
     nextBotAction(state, seat, rng)   -> action | null — 봇 가능 게임만(사람 전용은 항상 null)

   players: 문자열 배열 | { name, isBot } 배열 | 숫자(인원수)
   setup  : { mode: 'speed' | 'classic', ... }  (문자열 'speed'/'classic'도 허용)
   seat   : players 배열의 인덱스 (0 ~ n-1). 관전자는 projectForPlayer(state, -1).
   rng    : () => [0,1) 시드 함수(없으면 Math.random)

   노출: 브라우저 window.BH_GAMES7 / Node module.exports (같은 객체)
     BH_GAMES7.holdem / .avalon / .mafia / .insider / .themind  (게임 엔진)
     BH_GAMES7.games[key] / BH_GAMES7.list / BH_GAMES7.meta[key] / .metaList
     BH_GAMES7.createState(key, players, setup, rng)
     BH_GAMES7.applyAction(key, state, seat, action, rng)  (state만 넘기는 단축형도 허용)
     BH_GAMES7.projectForPlayer(key, state, seat)          (단축형 허용)
     BH_GAMES7.normalize(key, state)                       (단축형 허용)
     BH_GAMES7.nextBotAction(key, state, seat, rng)        (단축형 허용)
     BH_GAMES7.INTEGRATION_NOTES                           (통합 메모 문자열)
   ===================================================================== */
(function (root) {
  'use strict';

  var LIST = ['holdem', 'avalon', 'mafia', 'insider', 'themind'];
  var ALL52 = [];
  for (var _c = 0; _c < 52; _c++) ALL52.push(_c);
  var ALL_JH = [];
  for (var _j = 1; _j <= 100; _j++) ALL_JH.push(_j);

  /* ---------------------------------------------------------------- 공용 유틸 */
  function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }
  function rngOf(rng) { return typeof rng === 'function' ? rng : Math.random; }
  function randInt(rng, n) {
    if (!n || n <= 0) return 0;
    var v = Math.floor(rngOf(rng)() * n);
    if (!(v >= 0)) v = 0;
    return v >= n ? n - 1 : v;
  }
  function shuffle(arr, rng) {
    var a = arr.slice(), r = rngOf(rng);
    for (var i = a.length - 1; i > 0; i--) {
      var j = randInt(r, i + 1);
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function pickOne(arr, rng) { return arr[randInt(rng, arr.length)]; }
  function fillInt(n, v) { var a = []; for (var i = 0; i < n; i++) a.push(v); return a; }
  function fillBool(n, v) { var a = []; for (var i = 0; i < n; i++) a.push(!!v); return a; }
  function pushLog(s, line) {
    if (!Array.isArray(s.log)) s.log = [];
    s.log.push(String(line));
    if (s.log.length > 80) s.log = s.log.slice(-80);
  }
  function err(state, msg) { return { ok: false, state: state, error: String(msg || '할 수 없는 행동입니다') }; }
  function okState(s) { return { ok: true, state: s }; }

  function normSetup(setup) {
    if (typeof setup === 'string') return { mode: setup === 'classic' ? 'classic' : 'speed' };
    return (setup && typeof setup === 'object') ? setup : {};
  }
  function modeOf(setup) { return normSetup(setup).mode === 'classic' ? 'classic' : 'speed'; }

  function normPlayers(players, minN, maxN) {
    var arr = [];
    if (typeof players === 'number') {
      for (var k0 = 0; k0 < Math.floor(players); k0++) arr.push({ name: null, isBot: false });
    } else if (Array.isArray(players)) {
      for (var k = 0; k < players.length; k++) {
        var p = players[k];
        if (p == null) arr.push({ name: null, isBot: false });
        else if (typeof p === 'string') arr.push({ name: p, isBot: false });
        else arr.push({ name: p.name || null, isBot: !!(p.isBot || p.bot || p.isAI) });
      }
    }
    var n = arr.length;
    if (n < minN) n = minN;
    if (n > maxN) n = maxN;
    var names = [], isBot = [];
    for (var j = 0; j < n; j++) {
      var q = arr[j] || {};
      names.push(q.name ? String(q.name) : (j === 0 ? '나' : '플레이어' + (j + 1)));
      isBot.push(!!q.isBot);
    }
    return { n: n, names: names, isBot: isBot };
  }

  /* -------- RTDB 복원 도우미: Firebase는 null/빈 배열/빈 객체를 지우고
     구멍 난 배열을 {"0":..,"2":..} 객체로 되돌린다. -------- */
  function toArr(v, fill) {
    var a;
    if (Array.isArray(v)) a = v.slice();
    else if (v && typeof v === 'object') {
      var ks = Object.keys(v).filter(function (k) { return /^\d+$/.test(k); });
      ks.sort(function (x, y) { return (+x) - (+y); });
      a = [];
      for (var i = 0; i < ks.length; i++) a[+ks[i]] = v[ks[i]];
    } else a = [];
    for (var j = 0; j < a.length; j++) if (a[j] === undefined) a[j] = (fill === undefined ? null : fill);
    return a;
  }
  function fixArr(v, len, fill) {
    var a = toArr(v, fill);
    if (a.length > len) a.length = len;
    var f = (fill === undefined ? null : fill);
    for (var i = 0; i < len; i++) if (a[i] === undefined || a[i] === null) a[i] = (f && typeof f === 'object') ? clone(f) : f;
    return a;
  }
  function fixIntArr(v, len, fill) {
    var a = fixArr(v, len, fill);
    for (var i = 0; i < len; i++) { var x = Number(a[i]); a[i] = isFinite(x) ? x : fill; }
    return a;
  }
  function fixBoolArr(v, len, fill) {
    var a = fixArr(v, len, fill);
    for (var i = 0; i < len; i++) a[i] = !!a[i];
    return a;
  }
  function fixStrArr(v, len, fill) {
    var a = fixArr(v, len, fill);
    for (var i = 0; i < len; i++) a[i] = (typeof a[i] === 'string') ? a[i] : fill;
    return a;
  }
  function objOrNull(v) {
    return (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length) ? v : null;
  }
  function fixNames(v, n) {
    var a = fixStrArr(v, n, '');
    for (var i = 0; i < n; i++) if (!a[i]) a[i] = i === 0 ? '나' : '플레이어' + (i + 1);
    return a;
  }
  function fixCommon(s, n, game, minN, maxN) {
    s.n = Math.max(minN, Math.min(maxN, Number(s.n) || minN));
    n = s.n;
    s.game = game;
    s.names = fixNames(s.names, n);
    s.isBot = fixBoolArr(s.isBot, n, false);
    s.seq = Number(s.seq) || 0;
    s.over = !!s.over;
    s.log = toArr(s.log, '').map(function (x) { return String(x); });
    return n;
  }

  /* =====================================================================
     1. 텍사스 홀덤 (holdem) — 2~8인 · 봇 지원 · 가상 칩 전용
     ---------------------------------------------------------------------
     카드 인코딩: 0~51 = (랭크-2)*4 + 슈트(0♠ 1♥ 2♦ 3♣)
     phase: 'preflop' | 'flop' | 'turn' | 'river' | 'showdown' | 'over'
     액션:
       { type:'fold' }
       { type:'check' }                      (콜 금액 0일 때만)
       { type:'call' }
       { type:'raise', to:<이번 스트리트 총 베팅액> }   (또는 amount = 현재 베팅 위 추가액)
       { type:'allin' }
       { type:'next' }                       (showdown 단계에서 다음 핸드)
     모드: ⚡ 스피드 = 칩 500 · 블라인드 4핸드마다 2배 · 최대 30핸드
           👑 클래식 = 칩 1,500 · 블라인드 8핸드마다 2배 · 최대 60핸드
     ===================================================================== */
  var Holdem = (function () {
    var SUITS = ['♠', '♥', '♦', '♣'];
    var RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
    var P15 = [1, 15, 225, 3375, 50625, 759375];
    var CAT_NAMES = ['하이카드', '원페어', '투페어', '트리플', '스트레이트', '플러시', '풀하우스', '포카드', '스트레이트 플러시'];

    function cardLabel(c) {
      if (typeof c !== 'number' || c < 0 || c > 51) return '?';
      return RANKS[c >> 2] + SUITS[c & 3];
    }
    function rankOf(c) { return (c >> 2) + 2; }
    function suitOf(c) { return c & 3; }
    function holeLabel(h) {
      return (h && h.length === 2) ? cardLabel(h[0]) + ' ' + cardLabel(h[1]) : '';
    }

    /* 5~7장 → { score(정수, 높을수록 강함), cat(0~8), name } */
    function evaluate(cards) {
      if (!cards || cards.length < 5) return { score: 0, cat: -1, name: '' };
      var rc = [], suitCnt = [0, 0, 0, 0], suitRanks = [[], [], [], []];
      var i, c, r;
      for (i = 0; i < 15; i++) rc.push(0);
      for (i = 0; i < cards.length; i++) {
        c = cards[i];
        if (typeof c !== 'number' || c < 0 || c > 51) continue;
        r = rankOf(c);
        rc[r]++; suitCnt[suitOf(c)]++; suitRanks[suitOf(c)].push(r);
      }
      function straightHigh(hasFn) {
        // hasFn(rank 2..14) -> bool.  1은 에이스 로우(휠)로 14를 가리킨다.
        function H(x) { return hasFn(x === 1 ? 14 : x); }
        for (var hi = 14; hi >= 5; hi--) {
          var ok = true;
          for (var k = 0; k < 5; k++) if (!H(hi - k)) { ok = false; break; }
          if (ok) return hi;
        }
        return 0;
      }
      function mk(cat, ks) {
        var score = cat * P15[5];
        for (var q = 0; q < 5; q++) score += (ks[q] || 0) * P15[4 - q];
        return { score: score, cat: cat, name: CAT_NAMES[cat] };
      }
      // 1) 스트레이트 플러시
      var sfHi = 0;
      for (i = 0; i < 4; i++) {
        if (suitRanks[i].length >= 5) {
          var present = {};
          for (var u = 0; u < suitRanks[i].length; u++) present[suitRanks[i][u]] = true;
          var h = straightHigh(function (x) { return !!present[x]; });
          if (h > sfHi) sfHi = h;
        }
      }
      if (sfHi) {
        var sf = mk(8, [sfHi]);
        if (sfHi === 14) sf.name = '로열 플러시';
        return sf;
      }
      // 2) 포카드
      var quad = 0, trip = [], pair = [];
      for (r = 14; r >= 2; r--) {
        if (rc[r] === 4) quad = r;
        else if (rc[r] === 3) trip.push(r);
        else if (rc[r] === 2) pair.push(r);
      }
      if (quad) {
        var qk = 0;
        for (r = 14; r >= 2; r--) if (r !== quad && rc[r] > 0) { qk = r; break; }
        return mk(7, [quad, qk]);
      }
      // 3) 풀하우스
      if (trip.length && (trip.length >= 2 || pair.length)) {
        var t = trip[0];
        var p = (trip.length >= 2) ? Math.max(trip[1], pair[0] || 0) : pair[0];
        return mk(6, [t, p]);
      }
      // 4) 플러시
      for (i = 0; i < 4; i++) {
        if (suitRanks[i].length >= 5) {
          var fr = suitRanks[i].slice().sort(function (a, b) { return b - a; }).slice(0, 5);
          return mk(5, fr);
        }
      }
      // 5) 스트레이트
      var stHi = straightHigh(function (x) { return rc[x] > 0; });
      if (stHi) return mk(4, [stHi]);
      // 6) 트리플
      if (trip.length) {
        var kk = [];
        for (r = 14; r >= 2 && kk.length < 2; r--) if (rc[r] > 0 && r !== trip[0]) kk.push(r);
        return mk(3, [trip[0]].concat(kk));
      }
      // 7) 투페어
      if (pair.length >= 2) {
        var hiP = pair[0], loP = pair[1], k3 = 0;
        for (r = 14; r >= 2; r--) if (rc[r] > 0 && r !== hiP && r !== loP) { k3 = r; break; }
        return mk(2, [hiP, loP, k3]);
      }
      // 8) 원페어
      if (pair.length) {
        var kk2 = [];
        for (r = 14; r >= 2 && kk2.length < 3; r--) if (rc[r] > 0 && r !== pair[0]) kk2.push(r);
        return mk(1, [pair[0]].concat(kk2));
      }
      // 9) 하이카드
      var top = [];
      for (r = 14; r >= 2 && top.length < 5; r--) if (rc[r] > 0) top.push(r);
      return mk(0, top);
    }

    function canAct(s, i) { return !!(s.inHand[i] && !s.folded[i] && !s.allIn[i]); }
    function nonFolded(s) {
      var a = [];
      for (var i = 0; i < s.n; i++) if (s.inHand[i] && !s.folded[i]) a.push(i);
      return a;
    }
    function countCanAct(s) { var c = 0; for (var i = 0; i < s.n; i++) if (canAct(s, i)) c++; return c; }
    function activeChipSeats(s) {
      var a = [];
      for (var i = 0; i < s.n; i++) if (s.chips[i] > 0) a.push(i);
      return a;
    }
    function nextToAct(s, from) {
      for (var k = 1; k <= s.n; k++) {
        var i = (from + k) % s.n;
        if (canAct(s, i) && (!s.hasActed[i] || s.bet[i] < s.currentBet)) return i;
      }
      return -1;
    }
    function nextInHand(s, from) {
      for (var k = 1; k <= s.n; k++) { var i = (from + k) % s.n; if (s.inHand[i]) return i; }
      return -1;
    }
    function postBlind(s, seat, amount) {
      var amt = Math.min(amount, s.chips[seat]);
      s.chips[seat] -= amt; s.bet[seat] += amt; s.totalIn[seat] += amt;
      if (s.chips[seat] === 0) s.allIn[seat] = true;
    }
    function roundComplete(s) {
      if (countCanAct(s) === 0) return true;
      for (var i = 0; i < s.n; i++) {
        if (!canAct(s, i)) continue;
        if (!s.hasActed[i] || s.bet[i] !== s.currentBet) return false;
      }
      return true;
    }

    function startHand(s, rng) {
      var r = rngOf(rng);
      var seated = activeChipSeats(s);
      if (seated.length < 2 || s.handNo >= s.maxHands) { finishGame(s, seated); return; }
      s.handNo++;
      s.level = Math.min(7, Math.floor((s.handNo - 1) / s.handsPerLevel));
      s.sb = 10 * Math.pow(2, s.level);
      s.bb = s.sb * 2;
      s.minRaise = s.bb;
      s.pot = 0; s.board = []; s.lastAction = null; s.handResult = null;
      s.phase = 'preflop'; s.turn = -1;
      for (var i = 0; i < s.n; i++) {
        s.bet[i] = 0; s.totalIn[i] = 0; s.folded[i] = false; s.allIn[i] = false;
        s.hasActed[i] = false; s.inHand[i] = s.chips[i] > 0; s.hole[i] = [];
      }
      // 딜러 버튼: 다음 칩 보유자
      var d = s.dealer;
      for (var k = 0; k < s.n; k++) { d = (d + 1) % s.n; if (s.chips[d] > 0) break; }
      s.dealer = d;
      var sbSeat, bbSeat;
      if (seated.length === 2) {
        sbSeat = d; bbSeat = nextInHand(s, d);
      } else {
        sbSeat = nextInHand(s, d); bbSeat = nextInHand(s, sbSeat);
      }
      postBlind(s, sbSeat, s.sb);
      postBlind(s, bbSeat, s.bb);
      s.currentBet = s.bb;
      // 덱 셔플 & 홀카드 2장
      var deck = shuffle(ALL52, r);
      var participants = [];
      for (i = 0; i < s.n; i++) if (s.inHand[i]) participants.push(i);
      for (var rd = 0; rd < 2; rd++) {
        for (var q = 0; q < participants.length; q++) s.hole[participants[q]].push(deck.pop());
      }
      s.deck = deck;
      pushLog(s, '— ' + s.handNo + '번 핸드 · 블라인드 ' + s.sb + '/' + s.bb + ' · 딜러 ' + s.names[s.dealer] + ' —');
      if (roundComplete(s)) { endStreet(s, r); return; }
      s.turn = nextToAct(s, bbSeat);
      if (s.turn < 0) endStreet(s, r);
    }

    function dealNext(s) {
      if (s.phase === 'preflop') {
        s.board.push(s.deck.pop(), s.deck.pop(), s.deck.pop());
        s.phase = 'flop';
      } else if (s.phase === 'flop') {
        s.board.push(s.deck.pop()); s.phase = 'turn';
      } else if (s.phase === 'turn') {
        s.board.push(s.deck.pop()); s.phase = 'river';
      }
    }

    function endStreet(s, rng) {
      var r = rngOf(rng);
      var sum = 0;
      for (var i = 0; i < s.n; i++) { sum += s.bet[i]; s.bet[i] = 0; s.hasActed[i] = false; }
      s.pot += sum;
      if (s.phase === 'river') { showdown(s, r); return; }
      dealNext(s);
      s.minRaise = s.bb; s.currentBet = 0;
      // 모두 올인(행동 가능 인원 2명 미만)이면 남은 스트리트를 바로 깔고 쇼다운
      while (s.phase !== 'river' && countCanAct(s) < 2) {
        dealNext(s);
        s.minRaise = s.bb; s.currentBet = 0;
      }
      if (countCanAct(s) < 2) { showdown(s, r); return; }
      var first = nextToAct(s, s.dealer);
      if (first < 0) { showdown(s, r); return; }
      s.turn = first;
    }

    function advance(s, rng) {
      var nf = nonFolded(s);
      if (nf.length === 1) { awardFold(s, nf[0]); return; }
      if (roundComplete(s)) { endStreet(s, rng); return; }
      var t = nextToAct(s, s.turn);
      if (t < 0) { endStreet(s, rng); return; }
      s.turn = t;
    }

    function awardFold(s, winner) {
      var i, maxOther = 0, potTotal = 0;
      for (i = 0; i < s.n; i++) {
        potTotal += s.totalIn[i];
        if (i !== winner && s.totalIn[i] > maxOther) maxOther = s.totalIn[i];
        s.bet[i] = 0;
      }
      var refund = Math.max(0, s.totalIn[winner] - maxOther);
      var winAmt = potTotal - refund;
      s.chips[winner] += winAmt + refund;
      s.pot = 0;
      s.handResult = {
        showdown: false, winners: [winner],
        pots: [{ amount: winAmt, eligible: [winner], winners: [winner] }],
        hands: [], reveal: [], total: potTotal, refund: refund,
        reason: s.names[winner] + ' — 모두 폴드로 팟 획득 (+' + winAmt + ')'
      };
      s.phase = 'showdown'; s.turn = -1;
      pushLog(s, '🏆 ' + s.handResult.reason);
      checkGameOver(s);
    }

    function showdown(s, rng) {
      var r = rngOf(rng);
      var participants = nonFolded(s);
      var i, total = 0;
      for (i = 0; i < s.n; i++) { total += s.totalIn[i]; s.bet[i] = 0; s.hasActed[i] = false; }
      // 사이드 팟 구성 (올인 금액 레벨별)
      var levels = [];
      for (i = 0; i < s.n; i++) if (s.totalIn[i] > 0) levels.push(s.totalIn[i]);
      levels.sort(function (a, b) { return a - b; });
      var uniq = [];
      for (i = 0; i < levels.length; i++) if (!uniq.length || uniq[uniq.length - 1] !== levels[i]) uniq.push(levels[i]);
      var pots = [], prev = 0;
      for (var L = 0; L < uniq.length; L++) {
        var amt = 0, elig = [];
        for (i = 0; i < s.n; i++) {
          var contrib = Math.max(0, Math.min(s.totalIn[i], uniq[L]) - Math.min(s.totalIn[i], prev));
          amt += contrib;
          if (s.inHand[i] && !s.folded[i] && s.totalIn[i] >= uniq[L]) elig.push(i);
        }
        if (amt > 0) {
          if (!elig.length) elig = participants.slice();
          if (pots.length && pots[pots.length - 1].eligible.join(',') === elig.join(',')) {
            pots[pots.length - 1].amount += amt;
          } else {
            pots.push({ amount: amt, eligible: elig });
          }
        }
        prev = uniq[L];
      }
      // 핸드 평가 (참여자 전원)
      var evalMap = {}, hands = [];
      for (i = 0; i < participants.length; i++) {
        var seat = participants[i];
        var ev = evaluate(s.hole[seat].concat(s.board));
        evalMap[seat] = ev;
        hands.push({
          seat: seat, name: s.names[seat], cards: s.hole[seat].slice(),
          cardsText: holeLabel(s.hole[seat]), handName: ev.name, score: ev.score
        });
      }
      // 팟 분배
      var winnings = {}, allWinners = [], potInfo = [], p, q;
      for (p = 0; p < pots.length; p++) {
        var pot = pots[p], best = -1, ws = [];
        for (q = 0; q < pot.eligible.length; q++) {
          var e = pot.eligible[q];
          var sc = evalMap[e] ? evalMap[e].score : -1;
          if (sc > best) { best = sc; ws = [e]; }
          else if (sc === best) ws.push(e);
        }
        if (!ws.length) continue;
        var share = Math.floor(pot.amount / ws.length);
        var rem = pot.amount - share * ws.length;
        var ordered = ws.slice().sort(function (a, b) {
          return ((a - s.dealer + s.n) % s.n) - ((b - s.dealer + s.n) % s.n);
        });
        for (q = 0; q < ordered.length; q++) {
          var add = share + (q < rem ? 1 : 0);
          winnings[ordered[q]] = (winnings[ordered[q]] || 0) + add;
          if (allWinners.indexOf(ordered[q]) < 0) allWinners.push(ordered[q]);
        }
        potInfo.push({ amount: pot.amount, eligible: pot.eligible.slice(), winners: ws.slice() });
      }
      for (var w in winnings) if (Object.prototype.hasOwnProperty.call(winnings, w)) s.chips[+w] += winnings[+w];
      s.pot = 0;
      var reason = allWinners.map(function (x) { return s.names[x] + ' (' + (evalMap[x] ? evalMap[x].name : '?') + ')'; }).join(', ') + ' 승리!';
      s.handResult = {
        showdown: true, winners: allWinners, pots: potInfo, hands: hands,
        reveal: participants.slice(), total: total, reason: reason
      };
      s.phase = 'showdown'; s.turn = -1;
      pushLog(s, '🏆 ' + reason + ' · 팟 ' + total);
      checkGameOver(s);
    }

    function checkGameOver(s) {
      var alive = activeChipSeats(s);
      if (alive.length <= 1 || s.handNo >= s.maxHands) finishGame(s, alive);
    }
    function finishGame(s, alive) {
      if (!alive) alive = activeChipSeats(s);
      var w = alive.slice().sort(function (a, b) { return s.chips[b] - s.chips[a]; });
      var winners = [], i;
      if (w.length) {
        var top = s.chips[w[0]];
        for (i = 0; i < w.length; i++) if (s.chips[w[i]] === top) winners.push(w[i]);
      } else {
        for (i = 0; i < s.n; i++) winners.push(i);
      }
      s.over = true; s.phase = 'over'; s.turn = -1;
      var topChips = winners.length ? s.chips[winners[0]] : 0;
      s.result = {
        winners: winners,
        reason: (winners.length ? winners.map(function (x) { return s.names[x]; }).join(', ') : '?') +
          ' 우승! (' + topChips + '칩 · ' + s.handNo + '핸드)',
        chips: s.chips.slice()
      };
      pushLog(s, '🏆 ' + s.result.reason);
    }

    function createState(players, setup, rng) {
      setup = normSetup(setup);
      var mode = modeOf(setup);
      var np = normPlayers(players, 2, 8);
      var n = np.n, r = rngOf(rng);
      var startChips = mode === 'classic' ? 1500 : 500;
      var s = {
        game: 'holdem', mode: mode, n: n, names: np.names, isBot: np.isBot,
        chips: fillInt(n, startChips),
        handNo: 0, level: 0, sb: 10, bb: 20,
        handsPerLevel: mode === 'classic' ? 8 : 4,
        maxHands: mode === 'classic' ? 60 : 30,
        dealer: n - 1,
        phase: 'preflop', turn: -1,
        hole: [], deck: [], board: [],
        pot: 0, bet: [], totalIn: [], folded: [], allIn: [], inHand: [], hasActed: [],
        currentBet: 0, minRaise: 0,
        lastAction: null, handResult: null, result: null,
        over: false, seq: 0, log: []
      };
      for (var i = 0; i < n; i++) {
        s.hole.push([]); s.bet.push(0); s.totalIn.push(0);
        s.folded.push(false); s.allIn.push(false); s.inHand.push(false); s.hasActed.push(false);
      }
      pushLog(s, '🃏 텍사스 홀덤 — ' + n + '명 · ' + (mode === 'classic' ? '클래식(칩 1,500)' : '스피드(칩 500)'));
      startHand(s, r);
      return s;
    }

    function legalActions(state, seat) {
      if (!state || state.over || state.phase === 'showdown' || state.phase === 'over') return null;
      if (state.turn !== seat || !canAct(state, seat)) return null;
      var toCall = state.currentBet - state.bet[seat];
      var maxTo = state.bet[seat] + state.chips[seat];
      var la = {
        fold: true,
        check: toCall === 0,
        call: toCall > 0 ? Math.min(toCall, state.chips[seat]) : 0,
        allin: state.chips[seat] > 0,
        minRaiseTo: 0, maxRaiseTo: maxTo
      };
      if (maxTo > state.currentBet) {
        la.minRaiseTo = Math.min(state.currentBet + state.minRaise, maxTo);
      }
      return la;
    }

    function applyAction(state, seat, action, rng) {
      var r = rngOf(rng);
      if (!state) return err(state, '상태가 없습니다');
      var s = clone(state);
      if (s.over) return err(state, '게임이 끝났습니다');
      if (!action || typeof action !== 'object') return err(state, '액션이 없습니다');
      var type = action.type, i, j;
      if (type === 'next') {
        if (s.phase !== 'showdown') return err(state, '핸드가 끝난 뒤에만 다음 핸드로 갈 수 있습니다');
        startHand(s, r);
        s.seq = (state.seq || 0) + 1;
        return okState(s);
      }
      if (s.phase === 'showdown' || s.phase === 'over') return err(state, '핸드가 끝났습니다. 다음 핸드를 시작하세요');
      if (typeof seat !== 'number' || seat < 0 || seat >= s.n) return err(state, '좌석이 올바르지 않습니다');
      if (seat !== s.turn) return err(state, '지금은 이 플레이어 차례가 아닙니다');
      if (!canAct(s, seat)) return err(state, '행동할 수 없는 플레이어입니다');
      var toCall = s.currentBet - s.bet[seat];

      if (type === 'fold') {
        s.folded[seat] = true; s.hasActed[seat] = true;
        s.lastAction = { seat: seat, type: 'fold', amount: 0, text: s.names[seat] + ' 폴드' };
        pushLog(s, '🏳️ ' + s.names[seat] + ' 폴드');
        advance(s, r);
      } else if (type === 'check') {
        if (toCall !== 0) return err(state, '체크할 수 없습니다 — 콜 금액 ' + toCall + '이 있습니다');
        s.hasActed[seat] = true;
        s.lastAction = { seat: seat, type: 'check', amount: 0, text: s.names[seat] + ' 체크' };
        pushLog(s, '✋ ' + s.names[seat] + ' 체크');
        advance(s, r);
      } else if (type === 'call') {
        if (toCall <= 0) return err(state, '콜할 금액이 없습니다 — 체크하세요');
        var payC = Math.min(toCall, s.chips[seat]);
        s.chips[seat] -= payC; s.bet[seat] += payC; s.totalIn[seat] += payC;
        if (s.chips[seat] === 0) s.allIn[seat] = true;
        s.hasActed[seat] = true;
        s.lastAction = { seat: seat, type: 'call', amount: payC, text: s.names[seat] + ' 콜 ' + payC + (s.allIn[seat] ? ' (올인)' : '') };
        pushLog(s, '📞 ' + s.lastAction.text);
        advance(s, r);
      } else if (type === 'raise' || type === 'bet' || type === 'allin') {
        var maxTo = s.bet[seat] + s.chips[seat];
        var to;
        if (type === 'allin') to = maxTo;
        else if (action.to != null) to = Math.floor(Number(action.to));
        else if (action.amount != null) to = s.currentBet + Math.floor(Number(action.amount));
        else return err(state, '레이즈 금액이 없습니다 (to 또는 amount)');
        if (!isFinite(to)) return err(state, '레이즈 금액이 올바르지 않습니다');
        if (to > maxTo) return err(state, '가진 칩(' + maxTo + ')보다 많이 베팅할 수 없습니다');
        if (to <= s.currentBet) {
          if (type === 'allin') {
            // 콜보다 적은 올인 → 콜 처리
            var payA = Math.min(toCall, s.chips[seat]);
            s.chips[seat] -= payA; s.bet[seat] += payA; s.totalIn[seat] += payA;
            if (s.chips[seat] === 0) s.allIn[seat] = true;
            s.hasActed[seat] = true;
            s.lastAction = { seat: seat, type: 'call', amount: payA, text: s.names[seat] + ' 올인 콜 ' + payA };
            pushLog(s, '📞 ' + s.lastAction.text);
            advance(s, r);
            s.seq = (state.seq || 0) + 1;
            return okState(s);
          }
          return err(state, '현재 베팅(' + s.currentBet + ')보다 커야 레이즈입니다');
        }
        var minTo = s.currentBet + s.minRaise;
        if (type !== 'allin' && to < minTo && to < maxTo) {
          return err(state, '최소 레이즈 금액은 ' + minTo + '입니다');
        }
        var wasOpen = s.currentBet === 0;
        var pay = to - s.bet[seat];
        s.chips[seat] -= pay; s.bet[seat] = to; s.totalIn[seat] += pay;
        var raiseBy = to - s.currentBet;
        var reopened = raiseBy >= s.minRaise;
        if (reopened) {
          s.minRaise = raiseBy;
          for (j = 0; j < s.n; j++) if (j !== seat && canAct(s, j)) s.hasActed[j] = false;
        } else {
          for (j = 0; j < s.n; j++) if (j !== seat && canAct(s, j) && s.bet[j] < to) s.hasActed[j] = false;
        }
        s.currentBet = Math.max(s.currentBet, to);
        if (s.chips[seat] === 0) s.allIn[seat] = true;
        s.hasActed[seat] = true;
        var word = wasOpen ? '베팅' : '레이즈';
        s.lastAction = { seat: seat, type: 'raise', amount: to, text: s.names[seat] + ' ' + word + ' ' + to + (s.allIn[seat] ? ' (올인)' : '') };
        pushLog(s, '💰 ' + s.lastAction.text);
        advance(s, r);
      } else {
        return err(state, '알 수 없는 액션입니다');
      }
      s.seq = (state.seq || 0) + 1;
      return okState(s);
    }

    function projectForPlayer(state, seat) {
      if (!state) return null;
      var s = clone(state);
      var viewer = (typeof seat === 'number' && seat >= 0 && seat < s.n) ? seat : -1;
      var reveal = [];
      if (s.handResult && Array.isArray(s.handResult.reveal)) reveal = s.handResult.reveal;
      s.deck = [];
      for (var i = 0; i < s.n; i++) {
        if (i === viewer) continue;
        if (s.over || reveal.indexOf(i) >= 0) continue;
        s.hole[i] = [];
      }
      s.viewer = viewer;
      return s;
    }

    function normalize(state) {
      if (!state) return state;
      var s = clone(state);
      var n = fixCommon(s, Number(s.n) || 2, 'holdem', 2, 8);
      s.mode = s.mode === 'classic' ? 'classic' : 'speed';
      s.chips = fixIntArr(s.chips, n, 0);
      s.hole = fixArr(s.hole, n, null);
      for (var i = 0; i < n; i++) {
        var h = toArr(s.hole[i], 0).filter(function (x) { return typeof x === 'number'; });
        s.hole[i] = h;
      }
      s.deck = toArr(s.deck, 0).filter(function (x) { return typeof x === 'number'; });
      s.board = toArr(s.board, 0).filter(function (x) { return typeof x === 'number'; });
      s.bet = fixIntArr(s.bet, n, 0);
      s.totalIn = fixIntArr(s.totalIn, n, 0);
      s.folded = fixBoolArr(s.folded, n, false);
      s.allIn = fixBoolArr(s.allIn, n, false);
      s.inHand = fixBoolArr(s.inHand, n, false);
      s.hasActed = fixBoolArr(s.hasActed, n, false);
      s.pot = Number(s.pot) || 0;
      s.currentBet = Number(s.currentBet) || 0;
      s.minRaise = Number(s.minRaise) || 0;
      s.handNo = Number(s.handNo) || 0;
      s.level = Number(s.level) || 0;
      s.sb = Number(s.sb) || 10;
      s.bb = Number(s.bb) || 20;
      s.handsPerLevel = Number(s.handsPerLevel) || (s.mode === 'classic' ? 8 : 4);
      s.maxHands = Number(s.maxHands) || (s.mode === 'classic' ? 60 : 30);
      s.dealer = (typeof s.dealer === 'number') ? s.dealer : -1;
      s.turn = (typeof s.turn === 'number') ? s.turn : -1;
      s.phase = s.phase || 'preflop';
      s.lastAction = (s.lastAction && typeof s.lastAction === 'object' && Object.keys(s.lastAction).length) ? s.lastAction : null;
      s.handResult = objOrNull(s.handResult);
      if (s.handResult) {
        s.handResult.winners = fixIntArr(s.handResult.winners, (s.handResult.winners || []).length, 0);
        s.handResult.reveal = toArr(s.handResult.reveal, 0);
        if (!Array.isArray(s.handResult.pots)) s.handResult.pots = [];
        if (!Array.isArray(s.handResult.hands)) s.handResult.hands = [];
      }
      s.result = objOrNull(s.result);
      if (s.result) {
        s.result.winners = toArr(s.result.winners, 0);
        s.result.chips = fixIntArr(s.result.chips, n, 0);
      }
      return s;
    }

    /* ---------- 봇 휴리스틱 ---------- */
    function preflopStrength(hole) {
      if (!hole || hole.length !== 2) return 0.3;
      var r1 = rankOf(hole[0]), r2 = rankOf(hole[1]);
      var hi = Math.max(r1, r2), lo = Math.min(r1, r2);
      var suited = suitOf(hole[0]) === suitOf(hole[1]);
      var sc;
      if (r1 === r2) sc = 0.55 + (hi - 2) / 12 * 0.45;
      else {
        sc = (hi - 2) / 12 * 0.45 + (lo - 2) / 12 * 0.25;
        if (suited) sc += 0.06;
        var gap = hi - lo;
        if (gap === 1) sc += 0.05; else if (gap === 2) sc += 0.03; else if (gap > 4) sc -= 0.05;
      }
      return Math.max(0, Math.min(1, sc));
    }
    function postflopStrength(s, seat) {
      var cards = s.hole[seat].concat(s.board);
      if (cards.length < 5) return preflopStrength(s.hole[seat]);
      var ev = evaluate(cards);
      var base = ev.cat <= 0 ? 0.18 : ev.cat === 1 ? 0.42 : ev.cat === 2 ? 0.68 : ev.cat === 3 ? 0.78 : 0.9;
      return Math.min(1, base + (ev.score % 759375) / 759375 * 0.12);
    }
    function nextBotAction(state, seat, rng) {
      var s = state, r = rngOf(rng);
      if (!s || s.over) return null;
      if (s.phase === 'showdown') return { type: 'next' };
      if (seat !== s.turn || !canAct(s, seat)) return null;
      var toCall = s.currentBet - s.bet[seat];
      var strength = s.phase === 'preflop' ? preflopStrength(s.hole[seat]) : postflopStrength(s, seat);
      var potNow = s.pot;
      for (var i = 0; i < s.n; i++) potNow += s.bet[i];
      var maxTo = s.bet[seat] + s.chips[seat];
      var canRaise = maxTo > s.currentBet;
      var roll = r();
      var minRaiseTo = Math.min(maxTo, s.currentBet + s.minRaise);
      var potRaise = s.currentBet + Math.max(s.minRaise, Math.round((potNow + toCall) * 0.6));
      var raiseTo = Math.min(maxTo, Math.max(minRaiseTo, potRaise));
      var raise = function (to) { return { type: 'raise', to: to }; };

      if (toCall === 0) {
        if (strength >= 0.72 && canRaise && roll < 0.65) return raise(raiseTo);
        if (strength < 0.35 && canRaise && roll < 0.10) return raise(minRaiseTo);
        return { type: 'check' };
      }
      // toCall > 0
      if (toCall >= s.chips[seat]) {
        // 올인 콜을 요구받음
        if (strength >= 0.62 || (strength >= 0.45 && toCall <= potNow * 0.5)) return { type: 'call' };
        return { type: 'fold' };
      }
      if (strength >= 0.78) {
        if (canRaise && roll < 0.45) return raise(raiseTo);
        return { type: 'call' };
      }
      if (strength >= 0.5) {
        if (toCall <= s.chips[seat] * 0.4 || toCall <= s.bb * 3) {
          if (roll < 0.15 && canRaise) return raise(minRaiseTo);
          return { type: 'call' };
        }
        return roll < 0.5 ? { type: 'call' } : { type: 'fold' };
      }
      if (strength >= 0.33) {
        if (toCall <= s.bb * 2) return { type: 'call' };
        return roll < 0.25 ? { type: 'call' } : { type: 'fold' };
      }
      if (toCall <= s.bb && roll < 0.35) return { type: 'call' };
      return { type: 'fold' };
    }

    return {
      key: 'holdem', createState: createState, applyAction: applyAction, projectForPlayer: projectForPlayer,
      normalize: normalize, nextBotAction: nextBotAction, legalActions: legalActions,
      evaluate: evaluate, cardLabel: cardLabel, holeLabel: holeLabel
    };
  })();

  /* =====================================================================
     2. 아발론 (avalon) — 5~10인 · 봇 지원
     ---------------------------------------------------------------------
     phase: 'team' → 'vote' → 'quest' → 'reveal' → (다음 퀘스트 'team' …)
            선 3승 + 클래식이면 'assassin' → 'over'
     액션:
       { type:'team', team:[seat,...] }       리더만 · questSizes[questNo]명
       { type:'vote', approve:true|false }    전원 찬반 → 과반 찬성 시 가결(동수=부결)
       { type:'quest', value:'success'|'fail' }  팀원만 · 선한 역할은 fail 불가
       { type:'next' }                        reveal 후 다음 퀘스트(아무 좌석)
       { type:'assassinate', target:seat }    암살자만
     ⚡ 스피드 = 기본 레지스탕스 룰(특수 역할·암살 없음)
     👑 클래식 = 멀린·퍼시벌·모르가나·암살자 + 암살 페이즈
     ===================================================================== */
  var Avalon = (function () {
    var ROLE_INFO = {
      merlin: { name: '멀린', side: 'good', emoji: '🧙' },
      percival: { name: '퍼시벌', side: 'good', emoji: '🛡️' },
      loyal: { name: '충신', side: 'good', emoji: '⚔️' },
      resistance: { name: '레지스탕스', side: 'good', emoji: '⚔️' },
      morgana: { name: '모르가나', side: 'evil', emoji: '🌑' },
      assassin: { name: '암살자', side: 'evil', emoji: '🗡️' },
      minion: { name: '모드레드의 수하', side: 'evil', emoji: '👹' },
      spy: { name: '스파이', side: 'evil', emoji: '🕵️' }
    };
    var QUEST_SIZES = { 5: [2, 3, 2, 3, 3], 6: [2, 3, 4, 3, 4], 7: [2, 3, 3, 4, 4], 8: [3, 4, 4, 5, 5], 9: [3, 4, 4, 5, 5], 10: [3, 4, 4, 5, 5] };
    var EVIL_COUNT = { 5: 2, 6: 2, 7: 3, 8: 3, 9: 3, 10: 4 };
    var VALID_ROLES = { merlin: 1, percival: 1, loyal: 1, resistance: 1, morgana: 1, assassin: 1, minion: 1, spy: 1 };

    function sideOf(role) { return (ROLE_INFO[role] && ROLE_INFO[role].side) || 'good'; }
    function evilSeatsOf(roles) {
      var a = [];
      for (var i = 0; i < roles.length; i++) if (sideOf(roles[i]) === 'evil') a.push(i);
      return a;
    }
    function roleName(role) { return (ROLE_INFO[role] && ROLE_INFO[role].name) || role || ''; }

    function createState(players, setup, rng) {
      setup = normSetup(setup);
      var mode = modeOf(setup);
      var np = normPlayers(players, 5, 10);
      var n = np.n, r = rngOf(rng);
      var evil = EVIL_COUNT[n];
      var roles, i;
      if (mode === 'classic') {
        var goodCount = n - evil;
        var list = ['merlin', 'percival', 'morgana', 'assassin'];
        for (i = 2; i < goodCount; i++) list.push('loyal');
        for (i = 2; i < evil; i++) list.push('minion');
        roles = shuffle(list, r);
      } else {
        roles = [];
        for (i = 0; i < n; i++) roles.push(i < evil ? 'spy' : 'resistance');
        roles = shuffle(roles, r);
      }
      var s = {
        game: 'avalon', mode: mode, n: n, names: np.names, isBot: np.isBot,
        roles: roles,
        questSizes: QUEST_SIZES[n].slice(),
        questNo: 0, questResults: [],
        leader: randInt(r, n),
        team: [],
        phase: 'team',
        votes: fillInt(n, -1), voteResult: null,
        rejects: 0,
        questChoice: fillInt(n, 0), questFails: 0,
        assassinSeat: -1, assassinTarget: -1,
        result: null, over: false, seq: 0, log: []
      };
      pushLog(s, '🏰 아발론 — ' + n + '명 · ' + (mode === 'classic' ? '클래식(멀린·퍼시벌·모르가나·암살자)' : '스피드(기본 레지스탕스)'));
      pushLog(s, '👑 첫 리더: ' + s.names[s.leader] + ' · 퀘스트 1 (' + s.questSizes[0] + '명)');
      return s;
    }

    function finish(s, winner, reason) {
      s.over = true; s.phase = 'over';
      var merlin = -1, assassin = -1;
      for (var i = 0; i < s.n; i++) {
        if (s.roles[i] === 'merlin') merlin = i;
        if (s.roles[i] === 'assassin') assassin = i;
      }
      s.result = { winner: winner, reason: reason, merlinSeat: merlin, assassinSeat: assassin };
      pushLog(s, '🏆 ' + (winner === 'good' ? '선한 세력' : '어둠의 세력') + ' 승리 — ' + reason);
    }

    function applyAction(state, seat, action, rng) {
      var r = rngOf(rng);
      if (!state) return err(state, '상태가 없습니다');
      var s = clone(state);
      if (s.over) return err(state, '게임이 끝났습니다');
      if (!action || typeof action !== 'object') return err(state, '액션이 없습니다');
      if (typeof seat !== 'number' || seat < 0 || seat >= s.n) return err(state, '좌석이 올바르지 않습니다');
      var type = action.type, i, t;

      if (type === 'team') {
        if (s.phase !== 'team') return err(state, '지금은 팀을 지명할 단계가 아닙니다');
        if (seat !== s.leader) return err(state, '팀 지명은 현재 리더만 할 수 있습니다');
        if (!Array.isArray(action.team)) return err(state, '팀 목록이 필요합니다');
        var need = s.questSizes[s.questNo];
        var seen = {}, team = [];
        for (i = 0; i < action.team.length; i++) {
          var x = Number(action.team[i]);
          if (!(x >= 0 && x < s.n) || !isFinite(x)) return err(state, '팀 구성이 올바르지 않습니다');
          if (seen[x]) return err(state, '같은 사람을 두 번 넣을 수 없습니다');
          seen[x] = true; team.push(x);
        }
        if (team.length !== need) return err(state, '이번 퀘스트는 ' + need + '명을 지명해야 합니다');
        team.sort(function (a, b) { return a - b; });
        s.team = team;
        s.phase = 'vote';
        s.votes = fillInt(s.n, -1);
        s.voteResult = null;
        pushLog(s, '👥 리더 ' + s.names[seat] + '의 팀 지명: ' + team.map(function (q) { return s.names[q]; }).join(', '));
      } else if (type === 'vote') {
        if (s.phase !== 'vote') return err(state, '지금은 찬반 투표 단계가 아닙니다');
        if (s.votes[seat] !== -1) return err(state, '이미 투표했습니다');
        var hasVal = (action.approve !== undefined) || (action.vote !== undefined) || (action.value !== undefined);
        if (!hasVal) return err(state, '찬성/반대를 선택하세요');
        var approve = (action.approve === true) || (action.vote === true) || (action.value === true) ||
          action.vote === 'approve' || action.value === 'approve' || action.vote === 1 || action.value === 1 || action.vote === 'yes' || action.value === 'yes';
        s.votes[seat] = approve ? 1 : 0;
        var allV = true;
        for (i = 0; i < s.n; i++) if (s.votes[i] === -1) { allV = false; break; }
        if (allV) {
          var ap = [], rj = [];
          for (i = 0; i < s.n; i++) (s.votes[i] === 1 ? ap : rj).push(i);
          var approved = ap.length * 2 > s.n;
          s.voteResult = { approve: ap, reject: rj, approved: approved };
          pushLog(s, '🗳️ 팀 찬반 투표: 찬성 ' + ap.length + ' · 반대 ' + rj.length + ' → ' + (approved ? '가결' : '부결'));
          if (approved) {
            s.phase = 'quest';
            s.questChoice = fillInt(s.n, 0);
          } else {
            s.rejects++;
            if (s.rejects >= 5) {
              finish(s, 'evil', '팀이 5번 연속 부결되어 어둠의 세력이 승리했습니다');
            } else {
              s.leader = (s.leader + 1) % s.n;
              s.phase = 'team'; s.team = [];
              pushLog(s, '🔄 부결 ' + s.rejects + '/5 — 새 리더: ' + s.names[s.leader]);
            }
          }
        }
      } else if (type === 'quest') {
        if (s.phase !== 'quest') return err(state, '지금은 퀘스트 수행 단계가 아닙니다');
        if (s.team.indexOf(seat) < 0) return err(state, '이번 퀘스트 팀원만 선택할 수 있습니다');
        if (s.questChoice[seat] !== 0) return err(state, '이미 선택했습니다');
        var v = action.value;
        var isSuccess = (v === 'success' || v === 1 || v === true);
        var isFail = (v === 'fail' || v === 2 || v === false);
        if (!isSuccess && !isFail) return err(state, '성공(success) 또는 실패(fail)를 선택하세요');
        if (isFail && sideOf(s.roles[seat]) !== 'evil') return err(state, '선한 세력은 실패를 낼 수 없습니다');
        s.questChoice[seat] = isFail ? 2 : 1;
        var done = true;
        for (t = 0; t < s.team.length; t++) if (s.questChoice[s.team[t]] === 0) { done = false; break; }
        if (done) {
          var fails = 0;
          for (t = 0; t < s.team.length; t++) if (s.questChoice[s.team[t]] === 2) fails++;
          var needFails = (s.n >= 7 && s.questNo === 3) ? 2 : 1; // 7인 이상 4번째 퀘스트는 실패 2장 필요
          var passed = fails < needFails;
          s.questFails = fails;
          s.questResults.push({ no: s.questNo + 1, team: s.team.slice(), fails: fails, passed: passed });
          s.phase = 'reveal';
          pushLog(s, '⚔️ 퀘스트 ' + (s.questNo + 1) + ' — 실패 카드 ' + fails + '장 → ' + (passed ? '성공!' : '실패!'));
          var gw = 0, ew = 0;
          for (t = 0; t < s.questResults.length; t++) { if (s.questResults[t].passed) gw++; else ew++; }
          if (ew >= 3) {
            finish(s, 'evil', '퀘스트 3번 실패 — 어둠의 세력이 승리했습니다');
          } else if (gw >= 3) {
            if (s.mode === 'classic') {
              var asn = -1;
              for (t = 0; t < s.n; t++) if (s.roles[t] === 'assassin') asn = t;
              s.assassinSeat = asn;
              if (asn >= 0) { s.phase = 'assassin'; pushLog(s, '🗡️ 퀘스트 3승! 암살자(' + s.names[asn] + ')가 멀린을 찾아냅니다…'); }
              else finish(s, 'good', '퀘스트 3번 성공 — 아서 왕의 세력이 승리했습니다');
            } else {
              finish(s, 'good', '퀘스트 3번 성공 — 레지스탕스가 승리했습니다');
            }
          }
        }
      } else if (type === 'next') {
        if (s.phase !== 'reveal') return err(state, '지금은 다음 퀘스트로 넘어갈 수 없습니다');
        s.questNo++;
        s.leader = (s.leader + 1) % s.n;
        s.rejects = 0;
        s.team = []; s.votes = fillInt(s.n, -1); s.voteResult = null; s.questChoice = fillInt(s.n, 0);
        s.phase = 'team';
        pushLog(s, '➡️ 퀘스트 ' + (s.questNo + 1) + ' (' + s.questSizes[s.questNo] + '명) — 새 리더 ' + s.names[s.leader]);
      } else if (type === 'assassinate') {
        if (s.phase !== 'assassin') return err(state, '지금은 암살 단계가 아닙니다');
        if (seat !== s.assassinSeat) return err(state, '암살자만 지목할 수 있습니다');
        var tgt = Number(action.target);
        if (!(tgt >= 0 && tgt < s.n) || tgt === seat || !isFinite(tgt)) return err(state, '지목 대상이 올바르지 않습니다');
        s.assassinTarget = tgt;
        if (s.roles[tgt] === 'merlin') finish(s, 'evil', '암살자가 멀린(' + s.names[tgt] + ')을 암살했습니다 — 어둠의 세력 승리');
        else finish(s, 'good', '암살자가 ' + s.names[tgt] + '을(를) 지목했지만 멀린이 아니었습니다 — 아서 왕의 세력 승리');
      } else {
        return err(state, '알 수 없는 액션입니다');
      }
      s.seq = (state.seq || 0) + 1;
      return okState(s);
    }

    function projectForPlayer(state, seat) {
      if (!state) return null;
      var s = clone(state);
      var viewer = (typeof seat === 'number' && seat >= 0 && seat < s.n) ? seat : -1;
      var roles = state.roles || [];
      var myRole = viewer >= 0 ? roles[viewer] : '';
      var mySide = myRole ? sideOf(myRole) : '';
      s.roles = fillStr(s.n, '');
      s.yourRole = myRole;
      s.yourSide = mySide;
      s.roleName = roleName(myRole);
      s.knownEvil = [];
      s.knownMerlinPair = [];
      var i;
      if (mySide === 'evil' || myRole === 'merlin') {
        for (i = 0; i < s.n; i++) if (sideOf(roles[i]) === 'evil') s.knownEvil.push(i);
      }
      if (myRole === 'percival') {
        for (i = 0; i < s.n; i++) if (roles[i] === 'merlin' || roles[i] === 'morgana') s.knownMerlinPair.push(i);
      }
      if (state.over) {
        s.roles = roles.slice();
        s.knownEvil = evilSeatsOf(roles);
      }
      if (!state.over && s.phase === 'vote') {
        for (i = 0; i < s.n; i++) if (i !== viewer) s.votes[i] = -1;
      }
      for (i = 0; i < s.n; i++) if (i !== viewer) s.questChoice[i] = 0;
      if (s.phase !== 'assassin' && !state.over) s.assassinSeat = -1;
      s.viewer = viewer;
      return s;
    }
    function fillStr(n, v) { var a = []; for (var i = 0; i < n; i++) a.push(v); return a; }

    function normalize(state) {
      if (!state) return state;
      var s = clone(state);
      var n = fixCommon(s, Number(s.n) || 5, 'avalon', 5, 10);
      s.mode = s.mode === 'classic' ? 'classic' : 'speed';
      s.roles = fixStrArr(s.roles, n, 'resistance');
      for (var i = 0; i < n; i++) if (!VALID_ROLES[s.roles[i]]) s.roles[i] = 'resistance';
      var qs = fixIntArr(s.questSizes, 5, 2);
      var def = QUEST_SIZES[n];
      for (i = 0; i < 5; i++) if (!(qs[i] >= 1 && qs[i] <= 5)) qs[i] = def[i];
      s.questSizes = qs;
      s.questNo = Math.max(0, Math.min(4, Number(s.questNo) || 0));
      s.questResults = toArr(s.questResults, null).filter(function (q) { return q && typeof q === 'object'; }).map(function (q) {
        return { no: Number(q.no) || 0, team: toArr(q.team, 0).filter(function (x) { return typeof x === 'number'; }), fails: Number(q.fails) || 0, passed: !!q.passed };
      });
      s.leader = (typeof s.leader === 'number' && s.leader >= 0 && s.leader < n) ? s.leader : 0;
      s.team = toArr(s.team, 0).filter(function (x) { return typeof x === 'number' && x >= 0 && x < n; });
      s.phase = typeof s.phase === 'string' && s.phase ? s.phase : 'team';
      s.votes = fixIntArr(s.votes, n, -1);
      var vr = objOrNull(s.voteResult);
      if (vr) {
        vr.approve = toArr(vr.approve, 0);
        vr.reject = toArr(vr.reject, 0);
        vr.approved = !!vr.approved;
        s.voteResult = vr;
      } else s.voteResult = null;
      s.rejects = Number(s.rejects) || 0;
      s.questChoice = fixIntArr(s.questChoice, n, 0);
      s.questFails = Number(s.questFails) || 0;
      s.assassinSeat = (typeof s.assassinSeat === 'number') ? s.assassinSeat : -1;
      s.assassinTarget = (typeof s.assassinTarget === 'number') ? s.assassinTarget : -1;
      s.result = objOrNull(s.result);
      if (s.result) {
        s.result.merlinSeat = (typeof s.result.merlinSeat === 'number') ? s.result.merlinSeat : -1;
        s.result.assassinSeat = (typeof s.result.assassinSeat === 'number') ? s.result.assassinSeat : -1;
      }
      return s;
    }

    /* ---------- 봇 휴리스틱 ---------- */
    function botTeam(s, seat, r) {
      var size = s.questSizes[s.questNo];
      var mySide = sideOf(s.roles[seat]);
      var i;
      var susp = fillInt(s.n, 0);
      for (var q = 0; q < s.questResults.length; q++) {
        var qr = s.questResults[q];
        if (!qr.passed) for (var t = 0; t < qr.team.length; t++) susp[qr.team[t]] += 2;
      }
      if (mySide === 'evil') {
        var team = [];
        if (r() < 0.7) team.push(seat);
        var otherEvil = [];
        for (i = 0; i < s.n; i++) if (i !== seat && sideOf(s.roles[i]) === 'evil') otherEvil.push(i);
        if (otherEvil.length && team.length < size && r() < 0.45 && s.questResults.length < 2) team.push(pickOne(otherEvil, r));
        var rest = [];
        for (i = 0; i < s.n; i++) if (team.indexOf(i) < 0) rest.push(i);
        rest = shuffle(rest, r);
        while (team.length < size && rest.length) team.push(rest.shift());
        return team;
      }
      var cand = [];
      for (i = 0; i < s.n; i++) if (i !== seat) cand.push({ seat: i, key: susp[i] + r() * 1.5 });
      cand.sort(function (a, b) { return a.key - b.key; });
      var team2 = [seat];
      for (i = 0; i < cand.length && team2.length < size; i++) team2.push(cand[i].seat);
      return team2;
    }
    function botVote(s, seat, r) {
      var onTeam = s.team.indexOf(seat) >= 0;
      var mySide = sideOf(s.roles[seat]);
      if (onTeam) return { type: 'vote', approve: r() < (mySide === 'evil' ? 0.85 : 0.93) };
      var i;
      if (mySide === 'evil') {
        var hasEvil = false;
        for (i = 0; i < s.team.length; i++) if (sideOf(s.roles[s.team[i]]) === 'evil') hasEvil = true;
        if (hasEvil) return { type: 'vote', approve: r() < 0.8 };
        if (s.rejects >= 4) return { type: 'vote', approve: r() < 0.35 };
        return { type: 'vote', approve: r() < 0.15 };
      }
      var susp = 0;
      for (var q = 0; q < s.questResults.length; q++) {
        if (!s.questResults[q].passed) {
          for (var t = 0; t < s.team.length; t++) if (s.questResults[q].team.indexOf(s.team[t]) >= 0) susp++;
        }
      }
      var p;
      if (s.rejects >= 3) p = 0.9;
      else if (s.questResults.length === 0) p = 0.72;
      else p = susp > 0 ? 0.25 : 0.68;
      return { type: 'vote', approve: r() < p };
    }
    function botQuest(s, seat, r) {
      var mySide = sideOf(s.roles[seat]);
      if (mySide === 'good') return { type: 'quest', value: 'success' };
      for (var t = 0; t < s.team.length; t++) {
        var m = s.team[t];
        if (m !== seat && s.questChoice[m] === 2) return { type: 'quest', value: 'success' };
      }
      var decide = s.questNo === 0 ? r() < 0.55 : r() < 0.75;
      return { type: 'quest', value: decide ? 'fail' : 'success' };
    }
    function botAssassinate(s, r) {
      var cands = [];
      for (var i = 0; i < s.n; i++) if (i !== s.assassinSeat && sideOf(s.roles[i]) !== 'evil') cands.push(i);
      if (!cands.length) {
        for (i = 0; i < s.n; i++) if (i !== s.assassinSeat) cands.push(i);
      }
      return pickOne(cands, r);
    }
    function nextBotAction(state, seat, rng) {
      var s = state, r = rngOf(rng);
      if (!s || s.over) return null;
      if (typeof seat !== 'number' || seat < 0 || seat >= s.n) return null;
      if (s.phase === 'team') return seat === s.leader ? { type: 'team', team: botTeam(s, seat, r) } : null;
      if (s.phase === 'vote') return s.votes[seat] === -1 ? botVote(s, seat, r) : null;
      if (s.phase === 'quest') return (s.team.indexOf(seat) >= 0 && s.questChoice[seat] === 0) ? botQuest(s, seat, r) : null;
      if (s.phase === 'reveal') return { type: 'next' };
      if (s.phase === 'assassin') return seat === s.assassinSeat ? { type: 'assassinate', target: botAssassinate(s, r) } : null;
      return null;
    }

    return {
      key: 'avalon', createState: createState, applyAction: applyAction, projectForPlayer: projectForPlayer,
      normalize: normalize, nextBotAction: nextBotAction,
      ROLE_INFO: ROLE_INFO, QUEST_SIZES: QUEST_SIZES, EVIL_COUNT: EVIL_COUNT, sideOf: sideOf, roleName: roleName
    };
  })();

  /* =====================================================================
     3. 마피아 (mafia) — 4~10인 · 봇 지원
     ---------------------------------------------------------------------
     phase: 'night'(nightStep 'mafia'→'doctor'→'police') → 'discussion' → 'vote'
            → (클래식: 'lastwords') → 다음 밤 … / 'over'
     액션:
       밤  { type:'kill', target:seat|-1 }        살아있는 마피아 전원
           { type:'heal', target:seat|-1 }        의사(클래식) · 같은 대상 연속 치료 불가
           { type:'investigate', target:seat }    경찰 · 같은 대상 재조사 불가(결과는 경찰만)
       낮  { type:'ready' }                      토론 종료 준비(전원 준비 시 투표로)
           { type:'endDiscussion' }              토론 시간 종료(아무 생존자, UI 타이머용)
           { type:'vote', target:seat|n }        target=n 이면 기권
           { type:'lastwords', text } | { type:'skip' }   처형된 플레이어(클래식)
     ⚡ 스피드 = 30초 토론 · 간편 밤(마피아 공격 + 경찰 조사) · 유언 없음 · n>=5 경찰 1
     👑 클래식 = 의사·경찰 특수직 풀 · 마피아→의사→경찰 · 처형 후 유언 · 60초 토론
     ===================================================================== */
  var Mafia = (function () {
    var ROLE_INFO = {
      mafia: { name: '마피아', emoji: '🔪', team: 'mafia' },
      citizen: { name: '시민', emoji: '👤', team: 'citizen' },
      doctor: { name: '의사', emoji: '💉', team: 'citizen' },
      police: { name: '경찰', emoji: '🔍', team: 'citizen' }
    };
    var MAFIA_COUNT = { 4: 1, 5: 1, 6: 2, 7: 2, 8: 2, 9: 3, 10: 3 };

    function makeRoles(n, mode, r) {
      var mc = MAFIA_COUNT[n] || 1;
      var list = [], i;
      for (i = 0; i < mc; i++) list.push('mafia');
      if (mode === 'classic') {
        list.push('doctor'); list.push('police');
        while (list.length < n) list.push('citizen');
      } else {
        if (n >= 5) list.push('police');
        while (list.length < n) list.push('citizen');
      }
      return shuffle(list, r);
    }
    function aliveList(s) { var a = []; for (var i = 0; i < s.n; i++) if (s.alive[i]) a.push(i); return a; }
    function seatsWithRole(s, role) {
      var a = [];
      for (var i = 0; i < s.n; i++) if (s.alive[i] && s.roles[i] === role) a.push(i);
      return a;
    }
    function aliveRoleSeat(s, role) {
      for (var i = 0; i < s.n; i++) if (s.alive[i] && s.roles[i] === role) return i;
      return -1;
    }

    function createState(players, setup, rng) {
      setup = normSetup(setup);
      var mode = modeOf(setup);
      var np = normPlayers(players, 4, 10);
      var n = np.n, r = rngOf(rng);
      var s = {
        game: 'mafia', mode: mode, n: n, names: np.names, isBot: np.isBot,
        roles: makeRoles(n, mode, r),
        alive: fillBool(n, true),
        day: 1, phase: 'night', nightStep: 'mafia',
        nightPick: fillInt(n, -2),
        doctorTarget: -2, policeTarget: -2, doctorLast: -1,
        nightKill: -1, nightVictim: -1, nightSaved: false,
        votes: fillInt(n, -1), voteResult: null,
        policeReports: [],
        ready: fillBool(n, false),
        discussSeconds: mode === 'classic' ? 60 : 30,
        lastWordsSeat: -1, lastWords: '',
        deathLog: [],
        result: null, over: false, seq: 0, log: []
      };
      pushLog(s, '🌙 마피아 — ' + n + '명 · ' + (mode === 'classic' ? '클래식(의사·경찰·유언)' : '스피드(30초 토론·간편 밤)'));
      pushLog(s, '🌙 1일차 밤이 되었습니다');
      return s;
    }

    function finish(s, winner, reason) {
      s.over = true; s.phase = 'over';
      var mafSeats = [];
      for (var i = 0; i < s.n; i++) if (s.roles[i] === 'mafia') mafSeats.push(i);
      s.result = { winner: winner, reason: reason, mafiaSeats: mafSeats, day: s.day };
      pushLog(s, '🏆 ' + reason);
    }
    function checkWin(s) {
      var maf = 0, oth = 0;
      for (var i = 0; i < s.n; i++) {
        if (!s.alive[i]) continue;
        if (s.roles[i] === 'mafia') maf++; else oth++;
      }
      if (maf === 0) { finish(s, 'citizen', '마피아를 모두 처단했습니다 — 시민 승리!'); return true; }
      if (maf >= oth) { finish(s, 'mafia', '마피아(' + maf + ')가 시민(' + oth + ') 이상 — 마피아 승리!'); return true; }
      return false;
    }

    function startNextNight(s) {
      s.day++;
      s.phase = 'night'; s.nightStep = 'mafia';
      s.nightPick = fillInt(s.n, -2);
      s.doctorTarget = -2; s.policeTarget = -2;
      s.nightKill = -1; s.nightVictim = -1; s.nightSaved = false;
      s.votes = fillInt(s.n, -1); s.voteResult = null;
      s.ready = fillBool(s.n, false);
      s.lastWordsSeat = -1; s.lastWords = '';
      pushLog(s, '🌙 ' + s.day + '일차 밤이 되었습니다');
    }

    function nextNightStep(s, from, r) {
      if (from === 'mafia') {
        if (s.mode === 'classic' && aliveRoleSeat(s, 'doctor') >= 0) { s.nightStep = 'doctor'; return; }
        if (aliveRoleSeat(s, 'police') >= 0) { s.nightStep = 'police'; return; }
        resolveNight(s, r); return;
      }
      if (from === 'doctor') {
        if (aliveRoleSeat(s, 'police') >= 0) { s.nightStep = 'police'; return; }
        resolveNight(s, r); return;
      }
      resolveNight(s, r);
    }

    function resolveNight(s, r) {
      var victim = s.nightKill;
      s.nightSaved = false;
      if (victim >= 0 && s.alive[victim]) {
        if (s.mode === 'classic' && s.doctorTarget === victim && aliveRoleSeat(s, 'doctor') >= 0) {
          s.nightSaved = true;
          pushLog(s, '💉 ' + s.day + '일차 밤 — 의사가 ' + s.names[victim] + '님을 살렸습니다');
        } else {
          s.alive[victim] = false;
          s.nightVictim = victim;
          s.deathLog.push({ day: s.day, seat: victim, cause: 'night' });
          pushLog(s, '🩸 ' + s.day + '일차 밤 — ' + s.names[victim] + '님이 공격받아 사망했습니다');
        }
      } else {
        pushLog(s, '🌙 ' + s.day + '일차 밤 — 아무도 공격하지 않았습니다');
      }
      s.nightStep = '';
      if (checkWin(s)) return;
      s.phase = 'discussion';
      s.ready = fillBool(s.n, false);
      s.votes = fillInt(s.n, -1);
      s.voteResult = null;
      pushLog(s, '☀️ ' + s.day + '일차 낮 — 토론을 시작하세요 (' + s.discussSeconds + '초)');
    }

    function resolveVote(s, r) {
      var tally = fillInt(s.n, 0), skip = 0, i;
      for (i = 0; i < s.n; i++) {
        if (!s.alive[i]) continue;
        var v = s.votes[i];
        if (v === s.n) skip++;
        else if (v >= 0 && v < s.n) tally[v]++;
      }
      var best = 0, top = [];
      for (i = 0; i < s.n; i++) {
        if (tally[i] > best) { best = tally[i]; top = [i]; }
        else if (tally[i] === best && best > 0) top.push(i);
      }
      var executed = -1, tie = false;
      if (top.length === 1 && best > skip) executed = top[0];
      else if (top.length > 1 || (top.length === 1 && best === skip)) tie = true;
      s.voteResult = { tally: tally.slice(), skip: skip, executed: executed, tie: tie };
      if (executed >= 0) {
        s.alive[executed] = false;
        s.deathLog.push({ day: s.day, seat: executed, cause: 'vote' });
        pushLog(s, '⚖️ ' + s.day + '일차 투표 — ' + s.names[executed] + '님 처형 (' + best + '표)');
        if (s.mode === 'classic') {
          s.phase = 'lastwords'; s.lastWordsSeat = executed; s.lastWords = '';
          return;
        }
        if (checkWin(s)) return;
        startNextNight(s);
      } else {
        pushLog(s, '⚖️ ' + s.day + '일차 투표 — ' + (tie ? '동표/기권 다수로 처형 없음' : '처형 없음'));
        startNextNight(s);
      }
    }

    function applyAction(state, seat, action, rng) {
      var r = rngOf(rng);
      if (!state) return err(state, '상태가 없습니다');
      var s = clone(state);
      if (s.over) return err(state, '게임이 끝났습니다');
      if (!action || typeof action !== 'object') return err(state, '액션이 없습니다');
      if (typeof seat !== 'number' || seat < 0 || seat >= s.n) return err(state, '좌석이 올바르지 않습니다');
      var type = action.type, i;

      if (s.phase === 'night') {
        if (s.nightStep === 'mafia') {
          if (type !== 'kill') return err(state, '지금은 마피아 공격 단계입니다');
          if (s.roles[seat] !== 'mafia' || !s.alive[seat]) return err(state, '마피아만 공격할 수 있습니다');
          if (s.nightPick[seat] !== -2) return err(state, '이미 공격 대상을 정했습니다');
          var kt = Number(action.target);
          if (isNaN(kt) || !isFinite(kt)) return err(state, '공격 대상이 올바르지 않습니다');
          if (kt !== -1 && (!(kt >= 0 && kt < s.n) || !s.alive[kt] || s.roles[kt] === 'mafia')) return err(state, '공격 대상이 올바르지 않습니다');
          s.nightPick[seat] = kt;
          var ms = seatsWithRole(s, 'mafia'), allPick = true;
          for (i = 0; i < ms.length; i++) if (s.nightPick[ms[i]] === -2) { allPick = false; break; }
          if (allPick) {
            var tally = {}, bestC = 0, tied = [];
            for (i = 0; i < ms.length; i++) {
              var pk = s.nightPick[ms[i]];
              if (pk >= 0 && s.alive[pk] && s.roles[pk] !== 'mafia') tally[pk] = (tally[pk] || 0) + 1;
            }
            for (var k in tally) {
              if (!Object.prototype.hasOwnProperty.call(tally, k)) continue;
              if (tally[k] > bestC) { bestC = tally[k]; tied = [+k]; }
              else if (tally[k] === bestC) tied.push(+k);
            }
            s.nightKill = tied.length ? tied[randInt(r, tied.length)] : -1;
            nextNightStep(s, 'mafia', r);
          }
        } else if (s.nightStep === 'doctor') {
          if (type !== 'heal') return err(state, '지금은 의사 치료 단계입니다');
          if (s.roles[seat] !== 'doctor' || !s.alive[seat]) return err(state, '의사만 치료할 수 있습니다');
          if (s.doctorTarget !== -2) return err(state, '이미 치료 대상을 정했습니다');
          var ht = Number(action.target);
          if (isNaN(ht)) return err(state, '치료 대상이 올바르지 않습니다');
          if (ht !== -1 && (!(ht >= 0 && ht < s.n) || !s.alive[ht])) return err(state, '치료 대상이 올바르지 않습니다');
          if (ht >= 0 && ht === s.doctorLast) return err(state, '같은 사람을 연속으로 치료할 수 없습니다');
          s.doctorTarget = ht;
          if (ht >= 0) s.doctorLast = ht;
          nextNightStep(s, 'doctor', r);
        } else if (s.nightStep === 'police') {
          if (type !== 'investigate') return err(state, '지금은 경찰 조사 단계입니다');
          if (s.roles[seat] !== 'police' || !s.alive[seat]) return err(state, '경찰만 조사할 수 있습니다');
          if (s.policeTarget !== -2) return err(state, '이미 조사 대상을 정했습니다');
          var it = Number(action.target);
          if (isNaN(it) || !isFinite(it)) return err(state, '조사 대상이 올바르지 않습니다');
          if (it >= 0) {
            if (!(it < s.n) || !s.alive[it] || it === seat) return err(state, '조사 대상이 올바르지 않습니다');
            for (i = 0; i < s.policeReports.length; i++) if (s.policeReports[i].target === it) return err(state, '이미 조사한 대상입니다');
            s.policeReports.push({ day: s.day, target: it, mafia: s.roles[it] === 'mafia' });
          }
          s.policeTarget = it;
          pushLog(s, '🔍 경찰이 조사를 마쳤습니다');
          nextNightStep(s, 'police', r);
        } else {
          return err(state, '밤 행동 단계가 아닙니다');
        }
      } else if (s.phase === 'discussion') {
        if (!s.alive[seat]) return err(state, '사망한 플레이어는 행동할 수 없습니다');
        if (type === 'ready') {
          if (s.ready[seat]) return err(state, '이미 준비했습니다');
          s.ready[seat] = true;
          var allReady = true;
          for (i = 0; i < s.n; i++) if (s.alive[i] && !s.ready[i]) { allReady = false; break; }
          if (allReady) {
            s.phase = 'vote'; s.votes = fillInt(s.n, -1); s.voteResult = null;
            pushLog(s, '🗣️ 토론 종료 — 투표를 시작합니다');
          }
        } else if (type === 'endDiscussion') {
          s.phase = 'vote'; s.votes = fillInt(s.n, -1); s.voteResult = null;
          pushLog(s, '⏰ 토론 시간 종료 — 투표를 시작합니다');
        } else return err(state, '토론 중에는 ready 또는 endDiscussion만 가능합니다');
      } else if (s.phase === 'vote') {
        if (type !== 'vote') return err(state, '지금은 투표 단계입니다');
        if (!s.alive[seat]) return err(state, '사망한 플레이어는 투표할 수 없습니다');
        if (s.votes[seat] !== -1) return err(state, '이미 투표했습니다');
        var vt = Number(action.target);
        if (isNaN(vt)) return err(state, '투표 대상이 올바르지 않습니다');
        if (vt === s.n) { /* 기권 */ }
        else if (!(vt >= 0 && vt < s.n) || !s.alive[vt]) return err(state, '투표 대상이 올바르지 않습니다');
        else if (vt === seat) return err(state, '자신에게는 투표할 수 없습니다');
        s.votes[seat] = vt;
        var allV = true;
        for (i = 0; i < s.n; i++) if (s.alive[i] && s.votes[i] === -1) { allV = false; break; }
        if (allV) resolveVote(s, r);
      } else if (s.phase === 'lastwords') {
        if (seat !== s.lastWordsSeat) return err(state, '유언은 처형된 플레이어만 남길 수 있습니다');
        if (type === 'lastwords') {
          var txt = String(action.text == null ? '' : action.text).trim().slice(0, 240);
          if (!txt) return err(state, '유언 내용이 비어 있습니다');
          s.lastWords = txt;
          pushLog(s, '🕯️ ' + s.names[seat] + '의 유언: ' + txt);
        } else if (type === 'skip') {
          pushLog(s, '🕯️ ' + s.names[seat] + ' — 유언 없음');
        } else return err(state, '유언(lastwords) 또는 건너뛰기(skip)만 가능합니다');
        if (!checkWin(s)) startNextNight(s);
      } else {
        return err(state, '알 수 없는 단계입니다');
      }
      s.seq = (state.seq || 0) + 1;
      return okState(s);
    }
    function isNaNx(v) { return typeof v !== 'number' || v !== v; }

    function projectForPlayer(state, seat) {
      if (!state) return null;
      var s = clone(state);
      var viewer = (typeof seat === 'number' && seat >= 0 && seat < s.n) ? seat : -1;
      var roles = state.roles || [];
      var myRole = viewer >= 0 ? roles[viewer] : '';
      var i;
      s.yourRole = myRole;
      s.roleName = (ROLE_INFO[myRole] && ROLE_INFO[myRole].name) || '';
      s.allies = [];
      if (myRole === 'mafia') {
        for (i = 0; i < s.n; i++) if (i !== viewer && roles[i] === 'mafia') s.allies.push(i);
      }
      if (myRole !== 'mafia') s.nightPick = fillInt(s.n, -2);
      if (myRole !== 'doctor') { s.doctorTarget = -2; s.doctorLast = -1; }
      if (myRole !== 'police') { s.policeTarget = -2; s.policeReports = []; }
      if (s.phase === 'vote') {
        for (i = 0; i < s.n; i++) if (i !== viewer) s.votes[i] = -1;
      }
      s.roles = fillStr(s.n, '');
      if (state.over) {
        s.roles = roles.slice();
        s.policeReports = clone(state.policeReports) || [];
        s.nightPick = (state.nightPick || []).slice();
        s.doctorTarget = state.doctorTarget;
        s.doctorLast = state.doctorLast;
        s.policeTarget = state.policeTarget;
      }
      s.viewer = viewer;
      return s;
    }
    function fillStr(n, v) { var a = []; for (var i = 0; i < n; i++) a.push(v); return a; }

    function normalize(state) {
      if (!state) return state;
      var s = clone(state);
      var n = fixCommon(s, Number(s.n) || 4, 'mafia', 4, 10);
      s.mode = s.mode === 'classic' ? 'classic' : 'speed';
      s.roles = fixStrArr(s.roles, n, 'citizen');
      for (var i = 0; i < n; i++) if (!ROLE_INFO[s.roles[i]]) s.roles[i] = 'citizen';
      s.alive = fixBoolArr(s.alive, n, true);
      s.day = Number(s.day) || 1;
      s.phase = (typeof s.phase === 'string' && s.phase) ? s.phase : 'night';
      s.nightStep = (typeof s.nightStep === 'string') ? s.nightStep : (s.phase === 'night' ? 'mafia' : '');
      s.nightPick = fixIntArr(s.nightPick, n, -2);
      s.doctorTarget = (typeof s.doctorTarget === 'number') ? s.doctorTarget : -2;
      s.policeTarget = (typeof s.policeTarget === 'number') ? s.policeTarget : -2;
      s.doctorLast = (typeof s.doctorLast === 'number') ? s.doctorLast : -1;
      s.nightKill = (typeof s.nightKill === 'number') ? s.nightKill : -1;
      s.nightVictim = (typeof s.nightVictim === 'number') ? s.nightVictim : -1;
      s.nightSaved = !!s.nightSaved;
      s.votes = fixIntArr(s.votes, n, -1);
      var vr = objOrNull(s.voteResult);
      if (vr) {
        vr.tally = fixIntArr(vr.tally, n, 0);
        vr.skip = Number(vr.skip) || 0;
        vr.executed = (typeof vr.executed === 'number') ? vr.executed : -1;
        vr.tie = !!vr.tie;
        s.voteResult = vr;
      } else s.voteResult = null;
      s.policeReports = toArr(s.policeReports, null).filter(function (x) { return x && typeof x === 'object'; }).map(function (x) {
        return { day: Number(x.day) || 0, target: Number(x.target) || 0, mafia: !!x.mafia };
      });
      s.ready = fixBoolArr(s.ready, n, false);
      s.discussSeconds = Number(s.discussSeconds) || (s.mode === 'classic' ? 60 : 30);
      s.lastWordsSeat = (typeof s.lastWordsSeat === 'number') ? s.lastWordsSeat : -1;
      s.lastWords = (typeof s.lastWords === 'string') ? s.lastWords : '';
      s.deathLog = toArr(s.deathLog, null).filter(function (x) { return x && typeof x === 'object'; }).map(function (x) {
        return { day: Number(x.day) || 0, seat: Number(x.seat) || 0, cause: x.cause === 'vote' ? 'vote' : 'night' };
      });
      s.result = objOrNull(s.result);
      if (s.result) {
        s.result.mafiaSeats = toArr(s.result.mafiaSeats, 0);
        s.result.day = Number(s.result.day) || 0;
      }
      return s;
    }

    /* ---------- 봇 휴리스틱 ---------- */
    function nextBotAction(state, seat, rng) {
      var s = state, r = rngOf(rng);
      if (!s || s.over) return null;
      if (typeof seat !== 'number' || seat < 0 || seat >= s.n) return null;
      var role = s.roles[seat], i;
      if (!s.alive[seat] && !(s.phase === 'lastwords' && seat === s.lastWordsSeat)) return null;
      if (s.phase === 'night') {
        if (s.nightStep === 'mafia' && role === 'mafia' && s.nightPick[seat] === -2) {
          var ms = seatsWithRole(s, 'mafia');
          for (i = 0; i < ms.length; i++) if (s.nightPick[ms[i]] >= 0) return { type: 'kill', target: s.nightPick[ms[i]] };
          var cands = [];
          for (i = 0; i < s.n; i++) if (s.alive[i] && s.roles[i] !== 'mafia') cands.push(i);
          if (!cands.length) return { type: 'kill', target: -1 };
          return { type: 'kill', target: pickOne(cands, r) };
        }
        if (s.nightStep === 'doctor' && role === 'doctor' && s.doctorTarget === -2) {
          var dc = [];
          for (i = 0; i < s.n; i++) if (s.alive[i] && i !== s.doctorLast) dc.push(i);
          if (!dc.length) return { type: 'heal', target: -1 };
          return { type: 'heal', target: pickOne(dc, r) };
        }
        if (s.nightStep === 'police' && role === 'police' && s.policeTarget === -2) {
          var pc = [];
          for (i = 0; i < s.n; i++) {
            if (!s.alive[i] || i === seat) continue;
            var dup = false;
            for (var q = 0; q < s.policeReports.length; q++) if (s.policeReports[q].target === i) dup = true;
            if (!dup) pc.push(i);
          }
          if (!pc.length) return { type: 'investigate', target: -1 };
          return { type: 'investigate', target: pickOne(pc, r) };
        }
        return null;
      }
      if (s.phase === 'discussion') return s.ready[seat] ? null : { type: 'ready' };
      if (s.phase === 'vote') {
        if (s.votes[seat] !== -1) return null;
        if (role === 'mafia') {
          var m2 = seatsWithRole(s, 'mafia');
          for (i = 0; i < m2.length; i++) {
            var vv = s.votes[m2[i]];
            if (m2[i] !== seat && vv >= 0 && vv < s.n && s.roles[vv] !== 'mafia') return { type: 'vote', target: vv };
          }
          var c2 = [];
          for (i = 0; i < s.n; i++) if (s.alive[i] && s.roles[i] !== 'mafia') c2.push(i);
          if (!c2.length) return { type: 'vote', target: s.n };
          return { type: 'vote', target: pickOne(c2, r) };
        }
        var c3 = [];
        for (i = 0; i < s.n; i++) if (s.alive[i] && i !== seat) c3.push(i);
        if (!c3.length || r() < 0.12) return { type: 'vote', target: s.n };
        return { type: 'vote', target: pickOne(c3, r) };
      }
      if (s.phase === 'lastwords' && seat === s.lastWordsSeat) return { type: 'skip' };
      return null;
    }

    return {
      key: 'mafia', createState: createState, applyAction: applyAction, projectForPlayer: projectForPlayer,
      normalize: normalize, nextBotAction: nextBotAction, ROLE_INFO: ROLE_INFO, MAFIA_COUNT: MAFIA_COUNT
    };
  })();

  /* =====================================================================
     4. 인사이더 게임 (insider) — 4~8인 · 사람 전용
     ---------------------------------------------------------------------
     phase: 'question'(질문 시간) → 'answer'(정답 맞히기) → 'accuse'(인사이더 지목 투표)
            → 'result'(라운드 결과) → (클래식 다음 라운드) … / 'over'
     액션:
       { type:'ask', text }                 질문 기록(선택)
       { type:'toAnswer' }                  질문 시간 종료 → 정답 단계
       { type:'guess', word }               정답 추측(자동 채점) · 오답 시 계속
       { type:'giveUp' }                    정답 포기 → 지목 투표
       { type:'accuse', target:seat }       인사이더 지목(본인 제외)
       { type:'next' }                      결과 → 다음 라운드 / 최종 결과
     점수: 정답+인사이더 지목 성공 → 시민 각 +2
           정답+인사이더 도주 → 인사이더 +3, 마스터 +1
           정답 실패 → 아무도 득점 없음
     ⚡ 스피드 = 1라운드 · 질문 2분 / 👑 클래식 = 3라운드 · 질문 3분
     ===================================================================== */
  var Insider = (function () {
    var WORDS = [
      '김치', '라면', '아이스크림', '축구', '한강', '지하철', '치킨', '커피', '우산', '고양이',
      '강아지', '스마트폰', '냉장고', '에어컨', '피자', '떡볶이', '소주', '맥주', '노래방', '편의점',
      '학교', '병원', '놀이공원', '바다', '등산', '제주도', '부산', '기차', '비행기', '자전거',
      '택시', '버스', '도서관', '영화관', '팝콘', '충전기', '이어폰', '운동화', '양말', '모자',
      '선글라스', '장갑', '우체국', '은행', '신용카드', '시계', '달력', '거울', '침대', '베개',
      '이불', '샴푸', '칫솔', '수건', '드라이어', '연필', '지우개', '공책', '가위', '테이프',
      '우표', '편지', '생일', '결혼식', '소풍', '야구', '농구', '수영', '스키', '낚시',
      '캠핑', '바비큐', '수박', '딸기', '사과', '바나나', '포도', '귤', '복숭아', '당근',
      '감자', '양파', '마늘', '계란', '우유', '빵', '떡', '국수', '만두', '초콜릿',
      '사탕', '과자', '아메리카노', '녹차', '생수', '주전자', '프라이팬', '냄비', '숟가락', '젓가락',
      '접시', '식탁', '의자', '소파', '텔레비전', '리모컨', '컴퓨터', '키보드', '마우스', '프린터',
      '거실', '주방', '화장실', '베란다', '엘리베이터', '계단', '아파트', '기숙사', '회사', '교회',
      '시장', '백화점', '마트', '미용실', '약국', '소방서', '경찰서', '박물관', '미술관', '동물원',
      '수족관', '해수욕장', '폭포', '동굴', '사막', '신호등', '횡단보도', '주차장', '주유소', '세차장',
      '빨래방', '분식집', '카페', '식당', '빵집', '꽃집', '문구점', '철물점', '선물', '약속',
      '여권', '지갑', '열쇠', '손전등', '사다리', '망치', '빗자루', '빨래', '설거지', '청소기'
    ];
    function normWord(w) {
      return String(w == null ? '' : w).toLowerCase().replace(/[\s·\-_.,!?'"()]/g, '');
    }

    function createState(players, setup, rng) {
      setup = normSetup(setup);
      var mode = modeOf(setup);
      var np = normPlayers(players, 4, 8);
      var n = np.n, r = rngOf(rng);
      var master = randInt(r, n);
      var insider = (master + 1 + randInt(r, n - 1)) % n;
      var word = pickOne(WORDS, r);
      var s = {
        game: 'insider', mode: mode, n: n, names: np.names, isBot: fillBool(n, false),
        round: 1, maxRounds: mode === 'classic' ? 3 : 1,
        master: master, insider: insider,
        word: word,
        questionSeconds: mode === 'classic' ? 180 : 120,
        phase: 'question',
        questions: [], attempts: 0, wrongGuesses: [],
        solved: false,
        votes: fillInt(n, -1), voteResult: null,
        scores: fillInt(n, 0), roundResults: [],
        result: null, over: false, seq: 0, log: []
      };
      pushLog(s, '🤫 인사이더 게임 — ' + n + '명 · ' + (mode === 'classic' ? '클래식(3라운드·질문 3분)' : '스피드(1라운드·질문 2분)'));
      pushLog(s, '🎩 마스터: ' + s.names[master] + ' — 제시어를 몰래 확인하세요');
      return s;
    }

    function resolveAccuse(s, r) {
      var counts = fillInt(s.n, 0), i;
      for (i = 0; i < s.n; i++) if (s.votes[i] >= 0 && s.votes[i] < s.n) counts[s.votes[i]]++;
      var best = 0, top = [];
      for (i = 0; i < s.n; i++) {
        if (counts[i] > best) { best = counts[i]; top = [i]; }
        else if (counts[i] === best && best > 0) top.push(i);
      }
      var accused = top.length === 1 ? top[0] : -1;
      var caught = accused === s.insider;
      var winner;
      if (!s.solved) winner = 'none';
      else winner = caught ? 'citizens' : 'insider';
      var pts = fillInt(s.n, 0);
      if (winner === 'citizens') {
        for (i = 0; i < s.n; i++) if (i !== s.master && i !== s.insider) pts[i] = 2;
      } else if (winner === 'insider') {
        pts[s.insider] = 3; pts[s.master] = 1;
      }
      for (i = 0; i < s.n; i++) s.scores[i] += pts[i];
      s.voteResult = { counts: counts, accused: accused, caught: caught, tie: top.length > 1 };
      s.roundResults.push({
        round: s.round, master: s.master, insider: s.insider, word: s.word,
        solved: s.solved, accused: accused, caught: caught, winner: winner, points: pts
      });
      var wtext = winner === 'citizens' ? '시민 승리! 인사이더를 잡았습니다'
        : winner === 'insider' ? '인사이더 승리! 정답을 맞혔지만 도망쳤습니다'
          : '정답 실패 — 득점 없음';
      pushLog(s, '🗳️ 지목 투표: ' + (accused >= 0 ? s.names[accused] + ' (' + best + '표)' : '무효(동표)') + ' → ' + wtext);
      s.phase = 'result';
    }

    function finishGame(s) {
      var best = 0, ws = [], i;
      for (i = 0; i < s.n; i++) {
        if (s.scores[i] > best) { best = s.scores[i]; ws = [i]; }
        else if (s.scores[i] === best && best > 0) ws.push(i);
      }
      s.over = true; s.phase = 'over';
      s.result = {
        winners: ws, scores: s.scores.slice(),
        reason: ws.length ? ws.map(function (x) { return s.names[x]; }).join(', ') + ' 우승! (' + best + '점)' : '득점자가 없습니다'
      };
      pushLog(s, '🏆 ' + s.result.reason);
    }

    function applyAction(state, seat, action, rng) {
      var r = rngOf(rng);
      if (!state) return err(state, '상태가 없습니다');
      var s = clone(state);
      if (s.over) return err(state, '게임이 끝났습니다');
      if (!action || typeof action !== 'object') return err(state, '액션이 없습니다');
      if (typeof seat !== 'number' || seat < 0 || seat >= s.n) return err(state, '좌석이 올바르지 않습니다');
      var type = action.type, i;

      if (s.phase === 'question') {
        if (type === 'ask') {
          var txt = String(action.text == null ? '' : action.text).trim().slice(0, 120);
          if (!txt) return err(state, '질문 내용이 비어 있습니다');
          if (s.questions.length >= 40) return err(state, '질문은 40개까지 기록할 수 있습니다');
          s.questions.push({ seat: seat, text: txt });
          pushLog(s, '❓ ' + s.names[seat] + ': ' + txt);
        } else if (type === 'toAnswer') {
          s.phase = 'answer';
          pushLog(s, '🔎 질문 시간 종료 — 이제 정답을 맞혀 보세요!');
        } else return err(state, '질문(ask) 또는 정답 단계로 넘어가기(toAnswer)만 가능합니다');
      } else if (s.phase === 'answer') {
        if (type === 'guess') {
          var raw = String(action.word == null ? '' : action.word).trim().slice(0, 30);
          var g = normWord(raw);
          if (!g) return err(state, '단어를 입력하세요');
          if (g === normWord(s.word)) {
            s.solved = true;
            s.phase = 'accuse';
            s.votes = fillInt(s.n, -1); s.voteResult = null;
            pushLog(s, '✅ 정답! "' + s.word + '" — 인사이더를 지목하세요!');
          } else {
            s.attempts++;
            s.wrongGuesses.push(raw);
            pushLog(s, '❌ ' + s.names[seat] + '의 추측 "' + raw + '" — 오답');
            if (s.attempts >= 12) {
              s.solved = false; s.phase = 'accuse';
              s.votes = fillInt(s.n, -1); s.voteResult = null;
              pushLog(s, '⏳ 추측 기회를 모두 썼습니다 — 인사이더를 지목하세요');
            }
          }
        } else if (type === 'giveUp') {
          s.solved = false; s.phase = 'accuse';
          s.votes = fillInt(s.n, -1); s.voteResult = null;
          pushLog(s, '🏳️ 정답을 포기했습니다 — 인사이더를 지목하세요');
        } else return err(state, '단어 추측(guess) 또는 포기(giveUp)만 가능합니다');
      } else if (s.phase === 'accuse') {
        if (type !== 'accuse') return err(state, '지금은 인사이더 지목 투표 단계입니다');
        if (s.votes[seat] !== -1) return err(state, '이미 지목했습니다');
        var tgt = Number(action.target);
        if (!(tgt >= 0 && tgt < s.n) || isNaN(tgt)) return err(state, '지목 대상이 올바르지 않습니다');
        if (tgt === seat) return err(state, '자신은 지목할 수 없습니다');
        s.votes[seat] = tgt;
        var allV = true;
        for (i = 0; i < s.n; i++) if (s.votes[i] === -1) { allV = false; break; }
        if (allV) resolveAccuse(s, r);
      } else if (s.phase === 'result') {
        if (type !== 'next') return err(state, '다음 라운드(next)로 넘어가세요');
        if (s.round >= s.maxRounds) {
          finishGame(s);
        } else {
          s.round++;
          s.master = (s.master + 1) % s.n;
          s.insider = (s.master + 1 + randInt(r, s.n - 1)) % s.n;
          s.word = pickOne(WORDS, r);
          s.phase = 'question'; s.questions = []; s.attempts = 0; s.wrongGuesses = [];
          s.solved = false; s.votes = fillInt(s.n, -1); s.voteResult = null;
          pushLog(s, '🎩 ' + s.round + '라운드 — 새 마스터: ' + s.names[s.master] + ' (제시어 배분 완료)');
        }
      } else {
        return err(state, '알 수 없는 단계입니다');
      }
      s.seq = (state.seq || 0) + 1;
      return okState(s);
    }

    function projectForPlayer(state, seat) {
      if (!state) return null;
      var s = clone(state);
      var viewer = (typeof seat === 'number' && seat >= 0 && seat < s.n) ? seat : -1;
      var isMaster = viewer === s.master;
      var isInsider = viewer === s.insider;
      var wordReveal = isMaster || isInsider || s.solved || s.over || s.phase === 'result';
      var insiderReveal = isMaster || s.over || s.phase === 'result';
      s.yourRole = isMaster ? 'master' : (isInsider ? 'insider' : 'citizen');
      s.roleName = isMaster ? '마스터' : (isInsider ? '인사이더' : '시민');
      s.wordLength = String(state.word || '').length;
      if (!wordReveal) s.word = '';
      if (!insiderReveal) s.insider = -1;
      if (s.phase === 'accuse' && !insiderReveal) {
        for (var i = 0; i < s.n; i++) if (i !== viewer) s.votes[i] = -1;
      }
      s.viewer = viewer;
      return s;
    }

    function normalize(state) {
      if (!state) return state;
      var s = clone(state);
      var n = fixCommon(s, Number(s.n) || 4, 'insider', 4, 8);
      s.mode = s.mode === 'classic' ? 'classic' : 'speed';
      s.isBot = fixBoolArr(s.isBot, n, false);
      s.round = Math.max(1, Number(s.round) || 1);
      s.maxRounds = Number(s.maxRounds) || (s.mode === 'classic' ? 3 : 1);
      s.master = (typeof s.master === 'number' && s.master >= 0 && s.master < n) ? s.master : 0;
      s.insider = (typeof s.insider === 'number' && s.insider >= 0 && s.insider < n) ? s.insider : ((s.master + 1) % n);
      s.word = (typeof s.word === 'string') ? s.word : '';
      s.questionSeconds = Number(s.questionSeconds) || (s.mode === 'classic' ? 180 : 120);
      s.phase = (typeof s.phase === 'string' && s.phase) ? s.phase : 'question';
      s.questions = toArr(s.questions, null).filter(function (x) { return x && typeof x === 'object'; }).map(function (x) {
        return { seat: Number(x.seat) || 0, text: String(x.text == null ? '' : x.text) };
      });
      s.attempts = Number(s.attempts) || 0;
      s.wrongGuesses = toArr(s.wrongGuesses, '').map(function (x) { return String(x); });
      s.solved = !!s.solved;
      s.votes = fixIntArr(s.votes, n, -1);
      var vr = objOrNull(s.voteResult);
      if (vr) {
        vr.counts = fixIntArr(vr.counts, n, 0);
        vr.accused = (typeof vr.accused === 'number') ? vr.accused : -1;
        vr.caught = !!vr.caught;
        vr.tie = !!vr.tie;
        s.voteResult = vr;
      } else s.voteResult = null;
      s.scores = fixIntArr(s.scores, n, 0);
      s.roundResults = toArr(s.roundResults, null).filter(function (x) { return x && typeof x === 'object'; }).map(function (x) {
        return {
          round: Number(x.round) || 0, master: Number(x.master) || 0, insider: Number(x.insider) || 0,
          word: String(x.word == null ? '' : x.word), solved: !!x.solved,
          accused: (typeof x.accused === 'number') ? x.accused : -1, caught: !!x.caught,
          winner: x.winner || 'none', points: fixIntArr(x.points, n, 0)
        };
      });
      s.result = objOrNull(s.result);
      if (s.result) {
        s.result.winners = toArr(s.result.winners, 0);
        s.result.scores = fixIntArr(s.result.scores, n, 0);
      }
      return s;
    }

    return {
      key: 'insider', createState: createState, applyAction: applyAction, projectForPlayer: projectForPlayer,
      normalize: normalize, nextBotAction: function () { return null; },
      WORDS: WORDS, normWord: normWord
    };
  })();

  /* =====================================================================
     5. 더 마인드 (themind) — 2~4인 · 사람 전용 협동
     ---------------------------------------------------------------------
     phase: 'shuriken'(수리검 투표 · 수리검이 있을 때만) → 'play' → 'levelClear' → …
            목표 레벨 달성 시 승리 / 목숨 0이면 패배 → 'over'
     액션:
       { type:'shuriken', use:true|false }   레벨 시작 시 전원 투표 · 만장일치면 수리검 소모
                                             (모두의 가장 낮은 카드 1장씩 폐기)
       { type:'play', card:<1~100> }         손에 있는 카드 제출(누구나 · 무언)
       { type:'next' }                       레벨 클리어 후 다음 레벨
     실수: 낸 카드보다 낮은 카드가 누군가의 손에 남아 있으면 목숨 −1,
           낸 카드와 그보다 낮은 남은 카드들을 모두 폐기.
     ⚡ 스피드 = 목표 레벨 5 / 👑 클래식 = 목표 레벨 10 · 목숨 = 인원수 · 수리검 1
     ===================================================================== */
  var TheMind = (function () {
    function allHandsEmpty(s) {
      for (var i = 0; i < s.n; i++) if (s.hands[i].length) return false;
      return true;
    }
    function dealLevel(s, r) {
      var deck = shuffle(ALL_JH, r);
      s.deck = deck;
      s.hands = [];
      for (var i = 0; i < s.n; i++) {
        var h = [];
        for (var k = 0; k < s.level; k++) h.push(s.deck.pop());
        h.sort(function (a, b) { return a - b; });
        s.hands.push(h);
      }
      s.played = [];
      s.lastMistake = null;
      s.starVotes = fillInt(s.n, -1);
      s.phase = s.shuriken > 0 ? 'shuriken' : 'play';
    }
    function finish(s, win, reason) {
      s.over = true; s.phase = 'over';
      s.result = { win: !!win, level: s.level, targetLevel: s.targetLevel, lives: s.lives, reason: reason };
      pushLog(s, (win ? '🏆 ' : '💀 ') + reason);
    }
    function levelCleared(s) {
      pushLog(s, '✅ 레벨 ' + s.level + ' 클리어!');
      if (s.level >= s.targetLevel) finish(s, true, '목표 레벨 ' + s.targetLevel + ' 달성!');
      else s.phase = 'levelClear';
    }

    function createState(players, setup, rng) {
      setup = normSetup(setup);
      var mode = modeOf(setup);
      var np = normPlayers(players, 2, 4);
      var n = np.n, r = rngOf(rng);
      var s = {
        game: 'themind', mode: mode, n: n, names: np.names, isBot: fillBool(n, false),
        level: 1, targetLevel: mode === 'classic' ? 10 : 5,
        lives: n, maxLives: n, shuriken: 1,
        deck: [], hands: [], played: [],
        phase: 'play', starVotes: [], lastMistake: null,
        result: null, over: false, seq: 0, log: []
      };
      for (var i = 0; i < n; i++) s.hands.push([]);
      pushLog(s, '🧠 더 마인드 — ' + n + '명 협동 · 목표 레벨 ' + s.targetLevel + ' · 목숨 ' + s.lives + ' · 수리검 ' + s.shuriken);
      dealLevel(s, r);
      return s;
    }

    function applyAction(state, seat, action, rng) {
      var r = rngOf(rng);
      if (!state) return err(state, '상태가 없습니다');
      var s = clone(state);
      if (s.over) return err(state, '게임이 끝났습니다');
      if (!action || typeof action !== 'object') return err(state, '액션이 없습니다');
      if (typeof seat !== 'number' || seat < 0 || seat >= s.n) return err(state, '좌석이 올바르지 않습니다');
      var type = action.type, i;

      if (s.phase === 'shuriken') {
        if (type !== 'shuriken') return err(state, '수리검 사용 여부를 먼저 투표하세요');
        if (s.starVotes[seat] !== -1) return err(state, '이미 투표했습니다');
        var hasUse = (action.use !== undefined) || (action.value !== undefined);
        if (!hasUse) return err(state, '사용(use) 또는 보류를 선택하세요');
        var use = (action.use === true) || (action.value === true) || (action.value === 'use' || action.value === 1);
        s.starVotes[seat] = use ? 1 : 0;
        var allV = true;
        for (i = 0; i < s.n; i++) if (s.starVotes[i] === -1) { allV = false; break; }
        if (allV) {
          var yes = 0;
          for (i = 0; i < s.n; i++) if (s.starVotes[i] === 1) yes++;
          if (yes === s.n && s.shuriken > 0) {
            s.shuriken--;
            var removed = [];
            for (i = 0; i < s.n; i++) if (s.hands[i].length) removed.push(s.hands[i].shift());
            removed.sort(function (a, b) { return a - b; });
            pushLog(s, '⭐ 수리검 사용! 모두의 가장 낮은 카드 폐기: ' + removed.join(', '));
            if (allHandsEmpty(s)) levelCleared(s);
            else s.phase = 'play';
          } else {
            pushLog(s, '⭐ 수리검 보류 — 레벨 ' + s.level + ' 시작!');
            s.phase = 'play';
          }
        }
      } else if (s.phase === 'play') {
        if (type !== 'play') return err(state, '지금은 카드를 내는 단계입니다');
        var card = Number(action.card);
        if (isNaN(card) || !isFinite(card)) return err(state, '카드 숫자가 올바르지 않습니다');
        var idx = s.hands[seat].indexOf(card);
        if (idx < 0) return err(state, '손에 없는 카드입니다');
        s.hands[seat].splice(idx, 1);
        var lower = [], k;
        for (i = 0; i < s.n; i++) {
          var nh = [];
          for (k = 0; k < s.hands[i].length; k++) {
            if (s.hands[i][k] < card) lower.push(s.hands[i][k]);
            else nh.push(s.hands[i][k]);
          }
          s.hands[i] = nh;
        }
        if (lower.length) {
          s.lives--;
          lower.sort(function (a, b) { return a - b; });
          var lost = lower.concat([card]);
          lost.sort(function (a, b) { return a - b; });
          s.lastMistake = { seat: seat, card: card, lost: lost, lives: s.lives };
          pushLog(s, '💥 실수! ' + s.names[seat] + '가 ' + card + '를 냈지만 더 낮은 카드가 있었습니다 — 목숨 −1 (남은 목숨 ' + s.lives + ')');
          if (s.lives <= 0) {
            finish(s, false, '목숨을 모두 잃었습니다');
            s.seq = (state.seq || 0) + 1;
            return okState(s);
          }
        } else {
          s.played.push(card);
          s.lastMistake = null;
          pushLog(s, '🃏 ' + s.names[seat] + ': ' + card);
        }
        if (allHandsEmpty(s)) levelCleared(s);
      } else if (s.phase === 'levelClear') {
        if (type !== 'next') return err(state, '다음 레벨(next)로 넘어가세요');
        if (s.level >= s.targetLevel) {
          finish(s, true, '목표 레벨 ' + s.targetLevel + ' 달성!');
        } else {
          s.level++;
          dealLevel(s, r);
          pushLog(s, '📈 레벨 ' + s.level + ' 시작! (' + s.level + '장씩)');
        }
      } else {
        return err(state, '알 수 없는 단계입니다');
      }
      s.seq = (state.seq || 0) + 1;
      return okState(s);
    }

    function projectForPlayer(state, seat) {
      if (!state) return null;
      var s = clone(state);
      var viewer = (typeof seat === 'number' && seat >= 0 && seat < s.n) ? seat : -1;
      var handCounts = [], i;
      for (i = 0; i < s.n; i++) handCounts.push(s.hands[i].length);
      for (i = 0; i < s.n; i++) if (i !== viewer) s.hands[i] = [];
      s.handCounts = handCounts;
      s.deck = [];
      if (s.phase === 'shuriken') {
        for (i = 0; i < s.n; i++) if (i !== viewer) s.starVotes[i] = -1;
      }
      s.viewer = viewer;
      return s;
    }

    function normalize(state) {
      if (!state) return state;
      var s = clone(state);
      var n = fixCommon(s, Number(s.n) || 2, 'themind', 2, 4);
      s.mode = s.mode === 'classic' ? 'classic' : 'speed';
      s.isBot = fixBoolArr(s.isBot, n, false);
      s.level = Math.max(1, Number(s.level) || 1);
      s.targetLevel = Number(s.targetLevel) || (s.mode === 'classic' ? 10 : 5);
      s.maxLives = Number(s.maxLives) || n;
      s.lives = (typeof s.lives === 'number') ? s.lives : s.maxLives;
      s.shuriken = (typeof s.shuriken === 'number') ? s.shuriken : 1;
      s.deck = toArr(s.deck, 0).filter(function (x) { return typeof x === 'number'; });
      var hands = fixArr(s.hands, n, null);
      for (var i = 0; i < n; i++) {
        hands[i] = toArr(hands[i], 0).filter(function (x) { return typeof x === 'number'; });
        hands[i].sort(function (a, b) { return a - b; });
      }
      s.hands = hands;
      s.played = toArr(s.played, 0).filter(function (x) { return typeof x === 'number'; });
      s.phase = (typeof s.phase === 'string' && s.phase) ? s.phase : 'play';
      s.starVotes = fixIntArr(s.starVotes, n, -1);
      s.lastMistake = objOrNull(s.lastMistake);
      if (s.lastMistake) {
        s.lastMistake.seat = Number(s.lastMistake.seat) || 0;
        s.lastMistake.card = Number(s.lastMistake.card) || 0;
        s.lastMistake.lost = toArr(s.lastMistake.lost, 0);
        s.lastMistake.lives = Number(s.lastMistake.lives) || 0;
      }
      s.result = objOrNull(s.result);
      if (s.result) {
        s.result.win = !!s.result.win;
        s.result.level = Number(s.result.level) || s.level;
        s.result.targetLevel = Number(s.result.targetLevel) || s.targetLevel;
        s.result.lives = Number(s.result.lives) || 0;
      }
      return s;
    }

    return {
      key: 'themind', createState: createState, applyAction: applyAction, projectForPlayer: projectForPlayer,
      normalize: normalize, nextBotAction: function () { return null; }
    };
  })();

  /* =====================================================================
     메타 (카탈로그 · 홈 카드 · 모드 토글용) — 5차B 신작 5종
     ===================================================================== */
  var META = {
    holdem: {
      key: 'holdem', name: '텍사스 홀덤', emoji: '🃏', genre: 'strategy', genreName: '전략·카드',
      minP: 2, maxP: 8, bots: true, botTarget: 4, minutes: 20, isNew: true,
      desc: '2~8인 · 가상 칩 전용 · 블라인드/프리플랍·플랍·턴·리버 · 폴드·체크·콜·레이즈·올인 · 사이드 팟 정산',
      intro: '가상 칩으로 즐기는 텍사스 홀덤! 두 장의 손패와 다섯 장의 커뮤니티 카드로 최고의 족보를 만들어 팟을 가져가세요.',
      tags: ['홀덤', '텍사스 홀덤', '포커', 'holdem', 'poker', '카드', '블라인드', '올인', '족보', '베팅', '2~8인'],
      modes: {
        speed: { name: '⚡ 스피드', desc: '칩 500 · 블라인드 4핸드마다 2배 · 최대 30핸드' },
        classic: { name: '👑 클래식', desc: '칩 1,500 · 블라인드 8핸드마다 2배 · 최대 60핸드' }
      }
    },
    avalon: {
      key: 'avalon', name: '아발론', emoji: '🏰', genre: 'bluff', genreName: '블러핑·심리',
      minP: 5, maxP: 10, bots: true, botTarget: 5, minutes: 25, isNew: true,
      desc: '5~10인 · 팀 지명 → 찬반 투표 → 퀘스트 성패(3승) · 멀린·퍼시벌·모르가나·암살자',
      intro: '아서 왕의 충신과 모드레드의 수하로 나뉘어 퀘스트 3승을 노리는 정체 은닉 추리 게임! 멀린은 어둠을 알지만 정체를 들키면 암살당합니다.',
      tags: ['아발론', 'avalon', '레지스탕스', '멀린', '퍼시벌', '모르가나', '암살자', '퀘스트', '추리', '투표', '블러핑', '5~10인'],
      modes: {
        speed: { name: '⚡ 스피드', desc: '기본 레지스탕스 룰(특수 역할·암살 없음)' },
        classic: { name: '👑 클래식', desc: '멀린·퍼시벌·모르가나·암살자 특수 역할 풀 + 암살 페이즈' }
      }
    },
    mafia: {
      key: 'mafia', name: '마피아', emoji: '🕶️', genre: 'deduce', genreName: '추리·파티',
      minP: 4, maxP: 10, bots: true, botTarget: 5, minutes: 20, isNew: true,
      desc: '4~10인 · 밤(공격·치료·조사) → 낮(토론·투표 처형) → 승패 · 시민·마피아·의사·경찰',
      intro: '밤마다 마피아의 습격을 피하고, 낮에는 토론과 투표로 마피아를 찾아내는 클래식 심리 추리 게임!',
      tags: ['마피아', 'mafia', '밤', '낮', '투표', '처형', '의사', '경찰', '시민', '추리', '파티', '4~10인'],
      modes: {
        speed: { name: '⚡ 스피드', desc: '30초 토론 · 간편 밤(마피아 공격 + 경찰 조사) · 유언 없음' },
        classic: { name: '👑 클래식', desc: '특수직 풀(의사·경찰) · 마피아→의사→경찰 밤 행동 · 처형 후 유언' }
      }
    },
    insider: {
      key: 'insider', name: '인사이더 게임', emoji: '🤫', genre: 'deduce', genreName: '추리·파티',
      minP: 4, maxP: 8, bots: false, botTarget: 0, minutes: 15, isNew: true,
      desc: '4~8인 · 사람 전용 · 마스터/인사이더/시민 · 비밀 제시어 → 질문·예/아니오 → 정답 맞히기 → 인사이더 지목',
      intro: '마스터와 인사이더만 제시어를 압니다. 질문으로 정답을 이끌어낸 뒤, 인사이더가 누구인지 지목하세요!',
      tags: ['인사이더', 'insider', '제시어', '마스터', '추리', '투표', '질문', '파티', '4~8인'],
      modes: {
        speed: { name: '⚡ 스피드', desc: '1라운드 · 질문 2분' },
        classic: { name: '👑 클래식', desc: '3라운드 점수제 · 질문 3분' }
      }
    },
    themind: {
      key: 'themind', name: '더 마인드', emoji: '🧠', genre: 'strategy', genreName: '전략·카드',
      minP: 2, maxP: 4, bots: false, botTarget: 0, minutes: 15, isNew: true,
      desc: '2~4인 협동 · 1~100 숫자 카드 오름차순 무언 제출 · 실수 시 목숨 −1 · 수리검 투표 · 레벨 클리어',
      intro: '말없이 호흡을 맞춰 1~100 숫자 카드를 낮은 순서대로 내는 협동 카드 게임. 실수하면 목숨이 줄어듭니다!',
      tags: ['더 마인드', 'The Mind', 'themind', '협동', '숫자', '카드', '무언', '수리검', '2~4인'],
      modes: {
        speed: { name: '⚡ 스피드', desc: '목표 레벨 5 · 목숨 = 인원수 · 수리검 1' },
        classic: { name: '👑 클래식', desc: '목표 레벨 10 · 목숨 = 인원수 · 수리검 1' }
      }
    }
  };

  var ENGINES = { holdem: Holdem, avalon: Avalon, mafia: Mafia, insider: Insider, themind: TheMind };
  for (var _k = 0; _k < LIST.length; _k++) ENGINES[LIST[_k]].meta = META[LIST[_k]];

  var INTEGRATION_NOTES =
    'GAMES7 (5차B 독립 모듈) 통합 메모\n' +
    '· 파일: public/games7.js (IIFE · window.BH_GAMES7 · Node module.exports) — 공용 파일 무수정.\n' +
    '· 게임 5종: holdem(텍사스 홀덤 · 2~8인 · 봇 · botTarget 4) / avalon(아발론 · 5~10인 · 봇 · botTarget 5) /\n' +
    '  mafia(마피아 · 4~10인 · 봇 · botTarget 5) / insider(인사이더 게임 · 4~8인 · 사람 전용) / themind(더 마인드 · 2~4인 · 사람 전용 협동).\n' +
    '· 공통 계약: createState(players, setup, rng) · applyAction(state, seat, action, rng)→{ok,state,error?} ·\n' +
    '  projectForPlayer(state, seat) · normalize(state) · nextBotAction(state, seat, rng) · meta.\n' +
    '· players = ["이름", ...] 또는 [{name, isBot}] 또는 숫자. seat = players 인덱스(0..n-1). setup = {mode:"speed"|"classic"}.\n' +
    '· 상태는 모두 RTDB 안전 JSON(함수/undefined 없음). RTDB 왕복 후에는 반드시 normalize(state)를 적용한다.\n' +
    '· 봇 진행: 게임 상태의 phase/turn에 따라 nextBotAction(state, seat, rng)가 null이 아닌 좌석을 찾아 applyAction한다.\n' +
    '  holdem은 turn 좌석, showdown 단계에서는 아무 좌석(예: 0)의 nextBotAction이 {type:"next"}를 돌려준다.\n' +
    '  avalon은 phase별 행위자(team=leader, vote=미투표자, quest=미투표 팀원, reveal=아무 좌석, assassin=assassinSeat)만 non-null.\n' +
    '  mafia는 nightStep별 역할 보유자, discussion=미준비 생존자, vote=미투표 생존자, lastwords=처형자만 non-null.\n' +
    '  insider·themind는 사람 전용이라 nextBotAction이 항상 null.\n' +
    '· 비밀 정보는 projectForPlayer(state, seat)의 마스킹된 사본으로만 그린다. 관전자는 seat=-1.\n' +
    '· 모드: 모든 게임 meta.modes.speed / meta.modes.classic. meta.genre는 catalog.js의 genre id(strategy|bluff|deduce).\n' +
    '· 자세한 액션 목록·view 필드는 notes/games7-integration.md 참고.';

  var API = {
    list: LIST.slice(),
    games: ENGINES,
    holdem: Holdem, avalon: Avalon, mafia: Mafia, insider: Insider, themind: TheMind,
    meta: META,
    metaList: LIST.map(function (k) { return META[k]; }),
    INTEGRATION_NOTES: INTEGRATION_NOTES,

    createState: function (key, players, setup, rng) {
      var e = ENGINES[key];
      if (!e) throw new Error('BH_GAMES7: unknown game ' + key);
      return e.createState(players, setup, rng);
    },
    applyAction: function (a, b, c, d, e) {
      if (typeof a === 'string') {
        var eng = ENGINES[a];
        return eng ? eng.applyAction(b, c, d, e) : { ok: false, state: b, error: 'unknown game ' + a };
      }
      var k = a && a.game;
      var eng2 = ENGINES[k];
      return eng2 ? eng2.applyAction(a, b, c, d) : { ok: false, state: a, error: 'unknown game ' + k };
    },
    projectForPlayer: function (a, b, c) {
      if (typeof a === 'string') { var eng = ENGINES[a]; return eng ? eng.projectForPlayer(b, c) : null; }
      var k = a && a.game; var eng2 = ENGINES[k];
      return eng2 ? eng2.projectForPlayer(a, b) : null;
    },
    normalize: function (a, b) {
      if (typeof a === 'string') { var eng = ENGINES[a]; return eng ? eng.normalize(b) : b; }
      var k = a && a.game; var eng2 = ENGINES[k];
      return eng2 ? eng2.normalize(a) : a;
    },
    nextBotAction: function (a, b, c, d) {
      if (typeof a === 'string') { var eng = ENGINES[a]; return eng ? eng.nextBotAction(b, c, d) : null; }
      var k = a && a.game; var eng2 = ENGINES[k];
      return eng2 ? eng2.nextBotAction(a, b, c) : null;
    }
  };

  root.BH_GAMES7 = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
