/* =====================================================================
   GAMES 11 — 6차C 독립 플러그인 모듈 (트릭·러미 계열 6종)
   하트 · 스페이드 · 진 러미 · 러미 · 스컬킹 · 캐나스타

   ※ 기존 공용 파일(index.html · app.js · protocol.js · catalog.js · modes.js ·
     transport.js · firebase-config.js)은 절대 건드리지 않는 독립 모듈.
     통합 담당이 아래 API 를 그대로 연결한다.

   게임 6종 (전 게임 ⚡ speed / 👑 classic 2모드 · 봇 AI · 상대 손패 비밀 마스킹 ·
   RTDB normalize 지원 · BH_PLUGINS 7개 필수 메서드 전부 구현):

     1. hearts    (하트)        4인 · 봇 자동 보충 · 패스 3장(L/R/Across/Keep) ·
                                2♣ 선공 · 하트 1점·♠Q 13점 · 슛 더 문 · 하트 깨짐 전 선공 금지
     2. spades    (스페이드)     4인 2:2 팀전 · 비드(0=Nil) · 스페이드 트럼프 · Bag 10개 −100
     3. ginrummy  (진 러미)      2인 · 10장 시작 · 세트/런 멜드 · 데드우드 ≤10 노크 ·
                                 데드우드 0 진(+25) · 언더컷(+25)
     4. rummy     (러미 클래식)  2~4인 · 7~10장 시작 · 멜드 내려놓기 · 붙이기(layoff) · 먼저 털기
     5. skullking (스컬킹)       2~6인 · 라운드 1~10장 · 동시 비드 · 트럼프 검정 ·
                                 특수카드(탈출·인어·해적·스컬킹: 스컬킹>해적>인어>스컬킹)
     6. canasta   (캐나스타)     2인 또는 4인 2:2 · 2덱 · 7장 캐나스타(자연 +500/혼합 +300) ·
                                 와일드(2·조커) · 빨강 3 보너스 · 최소 오픈 점수

   플러그인 계약 (각 게임 엔진 객체):
     meta · modes
     createState(players, setup, rng) -> state          — RTDB 안전 JSON
     applyAction(state, seat, action, rng) -> { ok, state, error? }
     projectForPlayer(state, seat) -> state             — 비밀 정보 마스킹 사본(원본 불변)
     normalize(state) -> state                          — RTDB null/빈배열 드롭 복구
     nextBotAction(state, seat, rng) -> action | null
     renderView(state, seat) -> view
     onAction(state, seat, action) -> { ok, ... }

   players: 문자열 배열 | { name, isBot } 배열 | 숫자(인원수)
   setup  : { mode: 'speed' | 'classic', ... }  (문자열 'speed'/'classic'도 허용)
   seat   : players 배열의 인덱스 (0 ~ n-1). 관전자는 projectForPlayer(state, -1).

   노출: 브라우저 window.BH_G11 / Node module.exports (같은 객체)
     BH_G11.hearts / .spades / .ginrummy / .rummy / .skullking / .canasta
     BH_G11.games[key] / BH_G11.list / BH_G11.meta[key] / .metaList
     BH_G11.createState(key, players, setup, rng)
     BH_G11.applyAction(key, state, seat, action, rng)
     BH_G11.projectForPlayer(key, state, seat)
     BH_G11.normalize(key, state)
     BH_G11.nextBotAction(key, state, seat, rng)
     BH_G11.renderView(key, state, seat) / .onAction(key, state, seat, action)
     BH_G11.INTEGRATION_NOTES
   ===================================================================== */
(function (root) {
  'use strict';

  var LIST = ['hearts', 'spades', 'ginrummy', 'rummy', 'skullking', 'canasta'];

  /* ================================================================ 공용 유틸 */
  function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }
  function rngOf(r) { return typeof r === 'function' ? r : Math.random; }
  function randInt(r, n) {
    if (!n || n <= 0) return 0;
    var v = Math.floor(rngOf(r)() * n);
    if (!(v >= 0)) v = 0;
    return v >= n ? n - 1 : v;
  }
  function shuffle(arr, rng) {
    var a = arr.slice(), f = rngOf(rng);
    for (var i = a.length - 1; i > 0; i--) {
      var j = randInt(f, i + 1);
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function fillInt(n, v) { var a = []; for (var i = 0; i < n; i++) a.push(v); return a; }
  function fillBool(n, v) { var a = []; for (var i = 0; i < n; i++) a.push(!!v); return a; }
  function fillStr(n, v) { var a = []; for (var i = 0; i < n; i++) a.push(v); return a; }
  function pushLog(s, line) {
    if (!Array.isArray(s.log)) s.log = [];
    s.log.push(String(line));
    if (s.log.length > 60) s.log = s.log.slice(-60);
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

  /* -------- RTDB 복원 도우미 -------- */
  function toArr(v, fill) {
    var a, i, j;
    if (Array.isArray(v)) a = v.slice();
    else if (v && typeof v === 'object') {
      var ks = Object.keys(v).filter(function (k) { return /^\d+$/.test(k); });
      ks.sort(function (x, y) { return (+x) - (+y); });
      var mx = ks.length ? (+ks[ks.length - 1]) : -1;
      a = [];
      for (i = 0; i <= mx; i++) a.push(undefined);
      for (j = 0; j < ks.length; j++) a[+ks[j]] = v[ks[j]];
    } else a = [];
    for (var q = 0; q < a.length; q++) if (a[q] === undefined) a[q] = (fill === undefined ? null : fill);
    return a;
  }
  function fixArr(v, len, fill) {
    var a = toArr(v, fill);
    if (a.length > len) a.length = len;
    var f = (fill === undefined ? null : fill);
    for (var i = 0; i < len; i++) {
      if (a[i] === undefined || a[i] === null) a[i] = (f && typeof f === 'object') ? clone(f) : f;
    }
    return a;
  }
  function fixIntArr(v, len, fill) {
    var a = fixArr(v, len, fill);
    for (var i = 0; i < len; i++) { var x = Number(a[i]); a[i] = isFinite(x) ? Math.floor(x) : fill; }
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
  function fixNum(v, d) { var x = Number(v); return isFinite(x) ? x : d; }
  function fixInt(v, d) { var x = Number(v); return isFinite(x) ? Math.floor(x) : d; }
  function fixBool(v) { return !!v; }
  function commonCore(s, game, minN, maxN) {
    s.game = game;
    s.n = Math.max(minN, Math.min(maxN, fixInt(s.n, minN)));
    s.names = fixNames(s.names, s.n);
    s.isBot = fixBoolArr(s.isBot, s.n, false);
    s.mode = s.mode === 'classic' ? 'classic' : 'speed';
    s.over = !!s.over;
    s.seq = fixInt(s.seq, 0);
    s.log = toArr(s.log, '').map(function (x) { return String(x); });
    return s.n;
  }
  function numCards(v) {
    var a = toArr(v, null), out = [];
    for (var i = 0; i < a.length; i++) {
      var x = a[i];
      if (typeof x === 'number' && isFinite(x)) out.push(x);
    }
    return out;
  }
  function sortedNumCards(v) { var a = numCards(v); a.sort(function (x, y) { return x - y; }); return a; }
  function removeOne(arr, card) {
    var i = arr.indexOf(card);
    if (i < 0) return false;
    arr.splice(i, 1);
    return true;
  }
  function countOf(arr, v) { var c = 0; for (var i = 0; i < arr.length; i++) if (arr[i] === v) c++; return c; }

  /* ================================================================ 카드 공용 (0~51) */
  var SUITS = ['♠', '♥', '♦', '♣'];   /* 0♠ 1♥ 2♦ 3♣ */
  var RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
  var ALL52 = [];
  for (var _c = 0; _c < 52; _c++) ALL52.push(_c);

  function suitOf(c) { return c & 3; }
  function rankIdx(c) { return c >> 2; }        /* 0(2) ~ 12(A) */
  function cardLabel(c) {
    if (typeof c !== 'number' || c < 0 || c > 51) return '?';
    return RANKS[c >> 2] + SUITS[c & 3];
  }
  function sortCards(a) { a.sort(function (x, y) { return x - y; }); return a; }
  function cardText(cards) {
    if (!cards || !cards.length) return '(없음)';
    return cards.map(cardLabel).join(' ');
  }

  /* 세트/런 멜드 판정 — 진 러미 · 러미 공용 */
  function isSetMeld(cards) {
    if (!cards || cards.length < 3 || cards.length > 4) return false;
    var r = rankIdx(cards[0]), seen = {};
    for (var i = 0; i < cards.length; i++) {
      if (rankIdx(cards[i]) !== r) return false;
      var su = suitOf(cards[i]);
      if (seen[su]) return false;
      seen[su] = true;
    }
    return true;
  }
  function isRunMeld(cards) {
    if (!cards || cards.length < 3) return false;
    var su = suitOf(cards[0]), hi = [], lo = [], i;
    for (i = 0; i < cards.length; i++) {
      if (suitOf(cards[i]) !== su) return false;
      var r = rankIdx(cards[i]);
      if (r === 12) { hi.push(14); lo.push(1); }   /* A 는 하이(14) 또는 로우(1) */
      else { hi.push(r + 2); lo.push(r + 2); }
    }
    hi.sort(function (a, b) { return a - b; });
    lo.sort(function (a, b) { return a - b; });
    function seq(a) { for (var k = 1; k < a.length; k++) if (a[k] !== a[k - 1] + 1) return false; return true; }
    return seq(hi) || seq(lo);
  }
  function isValidMeld(cards) { return isSetMeld(cards) || isRunMeld(cards); }

  /* 데드우드/점수 값 — A=1, 2~10 숫자, J/Q/K=10 */
  var GIN_VAL = [2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 10, 10, 1];
  function ginCardValue(c) { return GIN_VAL[rankIdx(c)]; }

  /* 최적 멜드 분해 (비트마스크 DP) → { deadwood, melds:[[cards...]], unmelded:[cards] } */
  function bestGinHand(cards) {
    var m = cards.length;
    if (!m) return { deadwood: 0, melds: [], unmelded: [] };
    var val = [], i;
    for (i = 0; i < m; i++) val.push(ginCardValue(cards[i]));
    var meldsByFirst = [];
    for (i = 0; i < m; i++) meldsByFirst.push([]);
    var maxSz = Math.min(7, m);
    var combo = [];
    function check() {
      var cs = [], mask = 0;
      for (var k = 0; k < combo.length; k++) { cs.push(cards[combo[k]]); mask |= (1 << combo[k]); }
      if (isValidMeld(cs)) meldsByFirst[combo[0]].push(mask);
    }
    function gen(start, need) {
      if (need === 0) { check(); return; }
      for (var k = start; k <= m - need; k++) { combo.push(k); gen(k + 1, need - 1); combo.pop(); }
    }
    for (var sz = 3; sz <= maxSz; sz++) gen(0, sz);
    var full = 1 << m;
    var dp = new Int32Array(full), choice = new Int32Array(full);
    for (var mask = 1; mask < full; mask++) {
      var low = mask & -mask;
      var li = 31 - Math.clz32(low);
      var best = val[li] + dp[mask ^ low], ch = 0;
      var list = meldsByFirst[li];
      for (var q = 0; q < list.length; q++) {
        var mm = list[q];
        if ((mm & mask) === mm) {
          var cand = dp[mask ^ mm];
          if (cand < best) { best = cand; ch = mm; }
        }
      }
      dp[mask] = best; choice[mask] = ch;
    }
    var melds = [], unmelded = [];
    var cur = full - 1;
    while (cur) {
      var ch2 = choice[cur];
      if (!ch2) {
        var low2 = cur & -cur;
        unmelded.push(cards[31 - Math.clz32(low2)]);
        cur ^= low2;
      } else {
        var arr = [];
        for (var b = 0; b < m; b++) if (ch2 & (1 << b)) arr.push(cards[b]);
        melds.push(arr);
        cur ^= ch2;
      }
    }
    return { deadwood: dp[full - 1], melds: melds, unmelded: unmelded };
  }

  function mkResultView(p, text) {
    var v = p;
    v.viewText = text;
    return v;
  }

  /* =====================================================================
     1. 하트 (hearts) — 4인 · 봇 자동 보충
     ---------------------------------------------------------------------
     phase: 'passing' → 'play' → (핸드 종료 시 자동 다음 핸드 …) / 'over'
     액션:  { type:'pass', cards:[c1,c2,c3] }   (패스 단계 · 3장)
            { type:'play', card:c }             (자기 차례에 카드 1장)
     규칙:
       · 2♣(카드 3) 를 가진 사람이 첫 트릭 선공, 첫 트릭엔 2♣ 필수 리드
       · 리드 수트가 있으면 반드시 따라야 함(팔로우 수트)
       · 하트가 깨지기 전에는 하트 리드 금지(손에 하트뿐이면 허용)
       · 첫 트릭에서 하트·♠Q 는 다른 카드가 있으면 낼 수 없음
       · 하트 1점 · ♠Q 13점 · 슛 더 문(26점 독식 시 나머지 +26, 슈터 0)
       · ⚡ 스피드 = 50점 종료 · 패스 기본 생략(setup.pass=true 로 켜기 가능)
       · 👑 클래식 = 100점 종료 · 정통 패스 순환(왼쪽→오른쪽→건너편→유지)
       · 최종 승자 = 점수가 가장 낮은 사람
     ===================================================================== */
  var Hearts = (function () {
    var N = 4;
    var PASS_DIRS = [1, 3, 2, 0];   /* +1 왼쪽 / +3 오른쪽 / +2 건너편 / 0 유지 */
    var QS = 40;                    /* Q♠ = rankIdx 10 * 4 + 0 */
    var TWO_CLUBS = 3;              /* 2♣ = rankIdx 0 * 4 + 3 */
    var HEARTS_SUIT = 1;

    function targetOf(mode) { return mode === 'classic' ? 100 : 50; }

    function find2Club(s) {
      for (var i = 0; i < N; i++) if (s.hands[i].indexOf(TWO_CLUBS) >= 0) return i;
      return 0;
    }

    function dealHand(s, r) {
      s.handNo = (s.handNo || 0) + 1;
      var deck = shuffle(ALL52, r);
      for (var i = 0; i < N; i++) {
        var h = [];
        for (var k = 0; k < 13; k++) h.push(deck.pop());
        h.sort(function (a, b) { return a - b; });
        s.hands[i] = h;
      }
      s.taken = fillInt(N, 0);
      s.trick = [];
      s.trickNo = 0;
      s.ledSuit = -1;
      s.heartsBroken = false;
      s.lastTrick = null;
      s.passSel = [[], [], [], []];
      s.passesDone = fillBool(N, false);
      var dir = s.passEnabled ? PASS_DIRS[(s.handNo - 1) % 4] : 0;
      s.passDir = dir;
      if (dir !== 0) {
        s.phase = 'passing';
        s.turn = -1;
        pushLog(s, '🃏 ' + s.handNo + '번 핸드 — ' + (dir === 1 ? '왼쪽' : dir === 3 ? '오른쪽' : '건너편') + '으로 3장 패스');
      } else {
        s.phase = 'play';
        s.turn = find2Club(s);
        pushLog(s, '🃏 ' + s.handNo + '번 핸드 시작 — ' + s.names[s.turn] + ' 2♣ 선공' + (s.passEnabled ? ' (패스 없음)' : ''));
      }
    }

    function heartsLegal(s, seat) {
      var hand = s.hands[seat] || [];
      var tr = s.trick || [];
      if (!tr.length) {
        if (s.trickNo === 0 && hand.indexOf(TWO_CLUBS) >= 0) return [TWO_CLUBS];
        if (!s.heartsBroken) {
          var nonH = hand.filter(function (c) { return suitOf(c) !== HEARTS_SUIT; });
          if (nonH.length) return nonH;
        }
        return hand.slice();
      }
      var led = s.ledSuit;
      var follow = hand.filter(function (c) { return suitOf(c) === led; });
      var pool = follow.length ? follow : hand.slice();
      if (s.trickNo === 0) {
        var safe = pool.filter(function (c) { return suitOf(c) !== HEARTS_SUIT && c !== QS; });
        if (safe.length) return safe;
      }
      return pool;
    }

    function createState(players, setup, rng) {
      setup = normSetup(setup);
      var mode = modeOf(setup);
      var np = normPlayers(players, 4, 4);
      var r = rngOf(rng);
      var s = {
        game: 'hearts', mode: mode, n: N, names: np.names, isBot: np.isBot,
        phase: 'play', handNo: 0,
        hands: [[], [], [], []],
        passEnabled: mode === 'classic' ? true : (setup.pass === true),
        passDir: 0, passSel: [[], [], [], []], passesDone: [false, false, false, false],
        turn: -1, trick: [], trickNo: 0, ledSuit: -1, heartsBroken: false,
        taken: [0, 0, 0, 0], scores: [0, 0, 0, 0],
        lastTrick: null, lastHand: null, result: null,
        over: false, seq: 0, log: []
      };
      pushLog(s, '♥️ 하트 — 4인 · ' + (mode === 'classic' ? '클래식(100점·패스 순환)' : '스피드(50점' + (s.passEnabled ? '·패스' : '·패스 생략') + ')'));
      dealHand(s, r);
      return s;
    }

    function finishGame(s) {
      s.over = true; s.phase = 'over'; s.turn = -1;
      var low = s.scores[0], i;
      for (i = 1; i < N; i++) if (s.scores[i] < low) low = s.scores[i];
      var winners = [];
      for (i = 0; i < N; i++) if (s.scores[i] === low) winners.push(i);
      s.result = {
        winners: winners, scores: s.scores.slice(),
        reason: winners.map(function (x) { return s.names[x]; }).join(', ') + ' 최저점 우승! (' + low + '점)'
      };
      pushLog(s, '🏆 ' + s.result.reason);
    }

    function endHand(s, r) {
      var shooter = -1, i;
      for (i = 0; i < N; i++) if (s.taken[i] === 26) shooter = i;
      if (shooter >= 0) {
        for (i = 0; i < N; i++) { if (i === shooter) continue; s.scores[i] += 26; }
      } else {
        for (i = 0; i < N; i++) s.scores[i] += s.taken[i];
      }
      s.lastHand = { handNo: s.handNo, taken: s.taken.slice(), scores: s.scores.slice(), shooter: shooter };
      if (shooter >= 0) pushLog(s, '🌙 슛 더 문! ' + s.names[shooter] + '가 26점 독식 → 나머지 +26');
      pushLog(s, '📊 ' + s.handNo + '번 핸드 정산 — ' + s.scores.map(function (v, k) { return s.names[k] + ' ' + v; }).join(' / '));
      var target = targetOf(s.mode);
      for (i = 0; i < N; i++) {
        if (s.scores[i] >= target) { finishGame(s); return; }
      }
      dealHand(s, r);
    }

    function applyAction(state, seat, action, rng) {
      var r = rngOf(rng);
      if (!state) return err(state, '상태가 없습니다');
      var s = clone(state);
      if (s.over) return err(state, '게임이 끝났습니다');
      if (!action || typeof action !== 'object') return err(state, '액션이 없습니다');
      if (typeof seat !== 'number' || seat < 0 || seat >= N) return err(state, '좌석이 올바르지 않습니다');
      var i;

      if (s.phase === 'passing') {
        if (action.type !== 'pass') return err(state, '패스 단계에서는 3장을 골라 패스(pass)해야 합니다');
        if (s.passesDone[seat]) return err(state, '이미 패스했습니다');
        if (!Array.isArray(action.cards) || action.cards.length !== 3) return err(state, '정확히 3장을 선택하세요');
        var hand = s.hands[seat], picked = [], seen = {};
        for (i = 0; i < 3; i++) {
          var c = Number(action.cards[i]);
          if (!isFinite(c) || hand.indexOf(c) < 0) return err(state, '손에 없는 카드입니다');
          if (seen[c]) return err(state, '같은 카드를 두 번 고를 수 없습니다');
          seen[c] = true; picked.push(c);
        }
        s.passSel[seat] = picked;
        s.passesDone[seat] = true;
        pushLog(s, '🔁 ' + s.names[seat] + ' 패스 완료');
        var allDone = true;
        for (i = 0; i < N; i++) if (!s.passesDone[i]) allDone = false;
        if (allDone) {
          var newHands = [[], [], [], []];
          for (i = 0; i < N; i++) {
            var rest = [];
            for (var q = 0; q < s.hands[i].length; q++) {
              if (s.passSel[i].indexOf(s.hands[i][q]) < 0) rest.push(s.hands[i][q]);
            }
            newHands[i] = rest;
          }
          for (i = 0; i < N; i++) {
            var target = (i + s.passDir) % N;
            for (var k = 0; k < s.passSel[i].length; k++) newHands[target].push(s.passSel[i][k]);
          }
          for (i = 0; i < N; i++) newHands[i].sort(function (a, b) { return a - b; });
          s.hands = newHands;
          s.passSel = [[], [], [], []];
          s.passesDone = fillBool(N, false);
          s.phase = 'play';
          s.turn = find2Club(s);
          pushLog(s, '🃏 패스 완료 — ' + s.names[s.turn] + ' 2♣ 선공');
        }
      } else if (s.phase === 'play') {
        if (action.type !== 'play') return err(state, '카드 내기(play)만 가능합니다');
        if (seat !== s.turn) return err(state, '지금은 ' + (s.names[s.turn] || '?') + ' 차례입니다');
        var card = Number(action.card);
        if (!isFinite(card)) return err(state, '카드가 올바르지 않습니다');
        var legal = heartsLegal(s, seat);
        if (legal.indexOf(card) < 0) {
          if (s.trick.length === 0 && !s.heartsBroken && suitOf(card) === HEARTS_SUIT) return err(state, '하트가 아직 깨지지 않아 하트로 선공할 수 없습니다');
          if (s.trick.length === 0 && s.trickNo === 0) return err(state, '첫 트릭은 2♣ 로 시작해야 합니다');
          if (s.trick.length > 0) return err(state, '리드 수트(' + SUITS[s.ledSuit] + ')를 따라야 합니다');
          return err(state, '지금 낼 수 없는 카드입니다');
        }
        removeOne(s.hands[seat], card);
        if (s.trick.length === 0) s.ledSuit = suitOf(card);
        if (suitOf(card) === HEARTS_SUIT) s.heartsBroken = true;
        s.trick.push({ seat: seat, card: card });
        pushLog(s, '🃏 ' + s.names[seat] + ': ' + cardLabel(card));
        if (s.trick.length === N) {
          var winSeat = s.trick[0].seat, winRank = -1, pts = 0, wc = -1;
          for (i = 0; i < N; i++) {
            var tc = s.trick[i].card;
            if (suitOf(tc) === HEARTS_SUIT) pts += 1;
            if (tc === QS) pts += 13;
            if (suitOf(tc) === s.ledSuit && rankIdx(tc) > winRank) { winRank = rankIdx(tc); winSeat = s.trick[i].seat; wc = tc; }
          }
          s.taken[winSeat] += pts;
          s.lastTrick = { no: s.trickNo + 1, winner: winSeat, points: pts, cards: s.trick.slice() };
          s.trick = [];
          s.trickNo++;
          s.ledSuit = -1;
          s.turn = winSeat;
          pushLog(s, '🏁 ' + s.names[winSeat] + ' 트릭 획득' + (pts ? ' (+' + pts + '점)' : ''));
          if (s.trickNo >= 13) endHand(s, r);
        } else {
          s.turn = (seat + 1) % N;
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
      var viewer = (typeof seat === 'number' && seat >= 0 && seat < N) ? seat : -1;
      var counts = [], i;
      for (i = 0; i < N; i++) counts.push((s.hands[i] || []).length);
      for (i = 0; i < N; i++) {
        if (i !== viewer) {
          s.hands[i] = [];
          if (s.passSel) s.passSel[i] = [];
        }
      }
      s.handCounts = counts;
      s.viewer = viewer;
      return s;
    }

    function normalize(state) {
      if (!state) return state;
      var s = clone(state);
      commonCore(s, 'hearts', 4, 4);
      s.mode = s.mode === 'classic' ? 'classic' : 'speed';
      s.phase = (typeof s.phase === 'string' && s.phase) ? s.phase : 'play';
      if (['passing', 'play', 'over'].indexOf(s.phase) < 0) s.phase = 'play';
      s.handNo = fixInt(s.handNo, 0);
      s.hands = fixArr(s.hands, 4, null);
      for (var i = 0; i < 4; i++) s.hands[i] = sortedNumCards(s.hands[i]);
      s.passEnabled = !!s.passEnabled;
      s.passDir = fixInt(s.passDir, 0);
      s.passSel = fixArr(s.passSel, 4, null);
      for (i = 0; i < 4; i++) s.passSel[i] = numCards(s.passSel[i]);
      s.passesDone = fixBoolArr(s.passesDone, 4, false);
      s.turn = fixInt(s.turn, -1);
      var tr = toArr(s.trick, null), trick = [];
      for (i = 0; i < tr.length; i++) {
        var t = tr[i];
        if (t && typeof t === 'object') trick.push({ seat: fixInt(t.seat, -1), card: fixInt(t.card, -1) });
        else trick.push({ seat: -1, card: -1 });
      }
      s.trick = trick;
      s.trickNo = fixInt(s.trickNo, 0);
      s.ledSuit = fixInt(s.ledSuit, -1);
      s.heartsBroken = !!s.heartsBroken;
      s.taken = fixIntArr(s.taken, 4, 0);
      s.scores = fixIntArr(s.scores, 4, 0);
      var lt = objOrNull(s.lastTrick);
      if (lt) {
        lt.no = fixInt(lt.no, 0); lt.winner = fixInt(lt.winner, -1); lt.points = fixInt(lt.points, 0);
        var ltc = toArr(lt.cards, null), out = [];
        for (i = 0; i < ltc.length; i++) {
          if (ltc[i] && typeof ltc[i] === 'object') out.push({ seat: fixInt(ltc[i].seat, -1), card: fixInt(ltc[i].card, -1) });
        }
        lt.cards = out;
        s.lastTrick = lt;
      } else s.lastTrick = null;
      var lh = objOrNull(s.lastHand);
      if (lh) {
        lh.handNo = fixInt(lh.handNo, 0);
        lh.taken = fixIntArr(lh.taken, 4, 0);
        lh.scores = fixIntArr(lh.scores, 4, 0);
        lh.shooter = fixInt(lh.shooter, -1);
        s.lastHand = lh;
      } else s.lastHand = null;
      var rs = objOrNull(s.result);
      if (rs) {
        rs.winners = toArr(rs.winners, 0).filter(function (x) { return typeof x === 'number'; });
        rs.scores = fixIntArr(rs.scores, 4, 0);
        s.result = rs;
      } else s.result = null;
      return s;
    }

    function passWeight(c) {
      if (c === QS) return 200;
      var su = suitOf(c), rk = rankIdx(c);
      if (su === HEARTS_SUIT) return 150 + rk;
      if (su === 0) return 100 + rk;
      return rk;
    }
    function danger(c) { return (c === QS ? 100 : 0) + (suitOf(c) === HEARTS_SUIT ? 10 : 0) + rankIdx(c); }

    function chooseCard(s, seat, legal) {
      var tr = s.trick;
      if (!tr.length) {
        if (legal.length === 1) return legal[0];
        var pool = legal.filter(function (c) { return c !== QS; });
        if (!pool.length) pool = legal.slice();
        var nonH = pool.filter(function (c) { return suitOf(c) !== HEARTS_SUIT; });
        if (nonH.length) pool = nonH;
        pool.sort(function (a, b) { return rankIdx(a) - rankIdx(b); });
        return pool[0];
      }
      var led = s.ledSuit, winRank = -1, pointsInTrick = 0, i;
      for (i = 0; i < tr.length; i++) {
        var tc = tr[i].card;
        if (suitOf(tc) === HEARTS_SUIT) pointsInTrick++;
        if (tc === QS) pointsInTrick += 13;
        if (suitOf(tc) === led && rankIdx(tc) > winRank) winRank = rankIdx(tc);
      }
      var offSuit = legal.filter(function (c) { return suitOf(c) !== led; });
      if (offSuit.length) {
        if (offSuit.indexOf(QS) >= 0) return QS;
        var hearts = offSuit.filter(function (c) { return suitOf(c) === HEARTS_SUIT; });
        if (hearts.length) {
          hearts.sort(function (a, b) { return rankIdx(b) - rankIdx(a); });
          return hearts[0];
        }
        offSuit.sort(function (a, b) { return rankIdx(b) - rankIdx(a); });
        return offSuit[0];
      }
      var lower = legal.filter(function (c) { return rankIdx(c) < winRank; });
      var higher = legal.filter(function (c) { return rankIdx(c) > winRank; });
      if (lower.length) {
        lower.sort(function (a, b) { return danger(b) - danger(a); });
        return lower[0];
      }
      higher.sort(function (a, b) { return danger(a) - danger(b); });
      return higher[0];
    }

    function nextBotAction(state, seat, rng) {
      var s = state;
      if (!s || s.over) return null;
      if (typeof seat !== 'number' || seat < 0 || seat >= N) return null;
      if (s.phase === 'passing') {
        if (s.passesDone[seat]) return null;
        var hand = s.hands[seat];
        if (!hand || hand.length < 3) return null;
        var scored = hand.map(function (c) { return { c: c, w: passWeight(c) }; });
        scored.sort(function (a, b) { return b.w - a.w; });
        return { type: 'pass', cards: [scored[0].c, scored[1].c, scored[2].c] };
      }
      if (s.phase === 'play') {
        if (s.turn !== seat) return null;
        var legal = heartsLegal(s, seat);
        if (!legal.length) return null;
        return { type: 'play', card: chooseCard(s, seat, legal) };
      }
      return null;
    }

    function renderView(state, seat) {
      var p = projectForPlayer(state, seat);
      if (!p) return null;
      var text;
      if (p.over) text = (p.result && p.result.reason) || '게임 종료';
      else if (p.phase === 'passing') text = (p.passesDone[seat] ? '패스 완료 — 다른 사람을 기다리는 중' : '3장을 골라 패스하세요 (' + (p.passDir === 1 ? '왼쪽' : p.passDir === 3 ? '오른쪽' : '건너편') + ')');
      else text = (p.turn === seat ? '내 차례 — 카드를 내세요' : (p.names[p.turn] || '?') + ' 차례') + ' · ' + p.handNo + '번 핸드 ' + (p.trickNo + 1) + '번째 트릭 · 점수 ' + p.scores.join('/');
      return mkResultView(p, text);
    }

    return {
      key: 'hearts', createState: createState, applyAction: applyAction, projectForPlayer: projectForPlayer,
      normalize: normalize, nextBotAction: nextBotAction, renderView: renderView,
      onAction: function (state, seat, action, rng) { return applyAction(state, seat, action, rng); },
      legalCards: heartsLegal
    };
  })();
  Hearts.meta = {
    key: 'hearts', name: '하트', emoji: '♥️', genre: 'strategy', genreName: '카드·트릭',
    minP: 4, maxP: 4, bots: true, botTarget: 4, minutes: 15, isNew: true,
    desc: '4인 · 패스 3장 · 2♣ 선공 · 하트 1점·♠Q 13점 · 슛 더 문 · 최저점 승리',
    intro: '하트를 조심해! 매 트릭마다 하트 1점, ♠Q는 13점. 26점을 혼자 다 먹으면 슛 더 문으로 모두에게 26점을 안깁니다.',
    tags: ['하트', 'hearts', '트릭', '트릭테이킹', '슛더문', '카드', '4인', '패스'],
    modes: {
      speed: { name: '⚡ 스피드', desc: '50점 종료 · 패스 생략(기본)' },
      classic: { name: '👑 클래식', desc: '100점 종료 · 정통 패스 순환(왼쪽→오른쪽→건너편→유지)' }
    }
  };
  Hearts.modes = Hearts.meta.modes;

  /* =====================================================================
     2. 스페이드 (spades) — 4인 2:2 팀전
     ---------------------------------------------------------------------
     phase: 'bid' → 'play' → (핸드 종료 자동 다음 핸드 …) / 'over'
     액션:  { type:'bid', bid:0..13 }  (0 = Nil) · { type:'play', card:c }
     규칙:
       · 팀 = 0·2번 좌석 vs 1·3번 좌석
       · 스페이드가 트럼프 · 스페이드가 깨지기 전에는 스페이드 리드 금지(손에 스페이드뿐이면 허용)
       · 팔로우 수트 필수, 없으면 아무 카드(스페이드 포함)
       · 팀 계약(비드 합) 달성 → 계약×10점 + 오버트릭 1개=Bag 1
       · Bag 10개 → −100점 · Bag 은 10개 차감
       · 계약 실패 → −계약×10점
       · Nil(비드 0): 트릭 0개면 +100, 1개 이상이면 −100
       · ⚡ 스피드 = 200점 목표 / 👑 클래식 = 500점 목표
     ===================================================================== */
  var Spades = (function () {
    var N = 4;
    var SPADE = 0;

    function targetOf(mode) { return mode === 'classic' ? 500 : 200; }

    function dealHand(s, r) {
      s.handNo = (s.handNo || 0) + 1;
      var deck = shuffle(ALL52, r);
      for (var i = 0; i < N; i++) {
        var h = [];
        for (var k = 0; k < 13; k++) h.push(deck.pop());
        h.sort(function (a, b) { return a - b; });
        s.hands[i] = h;
      }
      s.bids = [-1, -1, -1, -1];
      s.tricks = fillInt(N, 0);
      s.trick = [];
      s.trickNo = 0;
      s.ledSuit = -1;
      s.spadesBroken = false;
      s.lastTrick = null;
      s.phase = 'bid';
      s.turn = -1;
      pushLog(s, '♠️ ' + s.handNo + '번 핸드 — 카드를 보고 비드하세요 (0 = Nil)');
    }

    function spadesLegal(s, seat) {
      var hand = s.hands[seat] || [];
      var tr = s.trick || [];
      if (!tr.length) {
        if (!s.spadesBroken) {
          var nonS = hand.filter(function (c) { return suitOf(c) !== SPADE; });
          if (nonS.length) return nonS;
        }
        return hand.slice();
      }
      var follow = hand.filter(function (c) { return suitOf(c) === s.ledSuit; });
      return follow.length ? follow : hand.slice();
    }

    function trickWinnerSeat(tr) {
      var sp = -1, spR = -1, ledR = -1, ledSeat = -1, ledSuit = -1;
      for (var i = 0; i < tr.length; i++) {
        var c = tr[i].card, su = suitOf(c), rk = rankIdx(c);
        if (i === 0) ledSuit = su;
        if (su === SPADE) { if (rk > spR) { spR = rk; sp = tr[i].seat; } }
        else if (su === ledSuit) { if (rk > ledR) { ledR = rk; ledSeat = tr[i].seat; } }
      }
      return sp >= 0 ? sp : ledSeat;
    }

    function createState(players, setup, rng) {
      setup = normSetup(setup);
      var mode = modeOf(setup);
      var np = normPlayers(players, 4, 4);
      var r = rngOf(rng);
      var s = {
        game: 'spades', mode: mode, n: N, names: np.names, isBot: np.isBot,
        phase: 'bid', handNo: 0,
        hands: [[], [], [], []],
        bids: [-1, -1, -1, -1], tricks: [0, 0, 0, 0],
        teamScore: [0, 0], teamBags: [0, 0],
        turn: -1, trick: [], trickNo: 0, ledSuit: -1, spadesBroken: false,
        lastTrick: null, lastHand: null, result: null,
        over: false, seq: 0, log: []
      };
      pushLog(s, '♠️ 스페이드 — 4인 2:2 팀전 · ' + (mode === 'classic' ? '클래식(500점)' : '스피드(200점)'));
      dealHand(s, r);
      return s;
    }

    function finishGame(s) {
      s.over = true; s.phase = 'over'; s.turn = -1;
      var a = s.teamScore[0], b = s.teamScore[1];
      var winTeams = a === b ? [0, 1] : (a > b ? [0] : [1]);
      s.result = {
        winningTeams: winTeams, teamScore: s.teamScore.slice(), teamBags: s.teamBags.slice(),
        reason: (winTeams.length === 2 ? '무승부' : (winTeams[0] === 0 ? '0·2팀' : '1·3팀') + ' 승리') + ' (' + a + ' : ' + b + ')'
      };
      pushLog(s, '🏆 ' + s.result.reason);
    }

    function scoreHand(s, r) {
      var i;
      var teamTricks = [s.tricks[0] + s.tricks[2], s.tricks[1] + s.tricks[3]];
      var teamBids = [0, 0];
      for (i = 0; i < N; i++) if (s.bids[i] > 0) teamBids[i % 2] += s.bids[i];
      for (var t = 0; t < 2; t++) {
        var b = teamBids[t], w = teamTricks[t];
        if (w >= b) {
          s.teamScore[t] += b * 10;
          s.teamBags[t] += (w - b);
          if (s.teamBags[t] >= 10) { s.teamScore[t] -= 100; s.teamBags[t] -= 10; pushLog(s, '🧺 ' + (t === 0 ? '0·2팀' : '1·3팀') + ' Bag 10개 → −100점'); }
        } else {
          s.teamScore[t] -= b * 10;
        }
      }
      /* Nil 보정 */
      for (i = 0; i < N; i++) {
        if (s.bids[i] === 0) {
          var tm = i % 2;
          if (s.tricks[i] === 0) { s.teamScore[tm] += 100; pushLog(s, '✨ Nil 성공 — ' + s.names[i] + ' +100'); }
          else { s.teamScore[tm] -= 100; pushLog(s, '💥 Nil 실패 — ' + s.names[i] + ' −100'); }
        }
      }
      s.lastHand = {
        handNo: s.handNo, bids: s.bids.slice(), tricks: s.tricks.slice(),
        teamScore: s.teamScore.slice(), teamBags: s.teamBags.slice()
      };
      pushLog(s, '📊 ' + s.handNo + '번 핸드 — ' + s.names.map(function (nm, k) { return nm + ' ' + s.tricks[k] + '/' + s.bids[k]; }).join(' · ') + ' → 팀 점수 ' + s.teamScore[0] + ' : ' + s.teamScore[1]);
      var target = targetOf(s.mode);
      if ((s.teamScore[0] >= target || s.teamScore[1] >= target) || s.handNo >= 40) { finishGame(s); return; }
      dealHand(s, r);
    }

    function applyAction(state, seat, action, rng) {
      var r = rngOf(rng);
      if (!state) return err(state, '상태가 없습니다');
      var s = clone(state);
      if (s.over) return err(state, '게임이 끝났습니다');
      if (!action || typeof action !== 'object') return err(state, '액션이 없습니다');
      if (typeof seat !== 'number' || seat < 0 || seat >= N) return err(state, '좌석이 올바르지 않습니다');
      var i;

      if (s.phase === 'bid') {
        if (action.type !== 'bid') return err(state, '비드 단계에서는 bid 가 필요합니다');
        if (s.bids[seat] !== -1) return err(state, '이미 비드했습니다');
        var bv = Number(action.bid);
        if (action.bid === null || action.bid === '' || !isFinite(bv) || Math.floor(bv) !== bv) return err(state, '비드는 0~13 정수여야 합니다');
        bv = Math.floor(bv);
        if (bv < 0 || bv > 13) return err(state, '비드는 0~13 범위입니다');
        s.bids[seat] = bv;
        pushLog(s, '📣 ' + s.names[seat] + ' 비드: ' + (bv === 0 ? 'Nil (0)' : bv));
        var allBid = true;
        for (i = 0; i < N; i++) if (s.bids[i] === -1) allBid = false;
        if (allBid) {
          s.phase = 'play';
          s.turn = (s.handNo - 1) % N;
          s.trick = [];
          s.trickNo = 0;
          s.ledSuit = -1;
          s.spadesBroken = false;
          pushLog(s, '♠️ 플레이 시작 — ' + s.names[s.turn] + ' 선공');
        }
      } else if (s.phase === 'play') {
        if (action.type !== 'play') return err(state, '카드 내기(play)만 가능합니다');
        if (seat !== s.turn) return err(state, '지금은 ' + (s.names[s.turn] || '?') + ' 차례입니다');
        var card = Number(action.card);
        if (!isFinite(card)) return err(state, '카드가 올바르지 않습니다');
        var legal = spadesLegal(s, seat);
        if (legal.indexOf(card) < 0) {
          if (s.trick.length === 0) return err(state, '스페이드가 깨지기 전에는 스페이드로 선공할 수 없습니다');
          return err(state, '리드 수트(' + SUITS[s.ledSuit] + ')를 따라야 합니다');
        }
        removeOne(s.hands[seat], card);
        if (s.trick.length === 0) s.ledSuit = suitOf(card);
        if (suitOf(card) === SPADE) s.spadesBroken = true;
        s.trick.push({ seat: seat, card: card });
        pushLog(s, '♠️ ' + s.names[seat] + ': ' + cardLabel(card));
        if (s.trick.length === N) {
          var w = trickWinnerSeat(s.trick);
          s.tricks[w]++;
          s.lastTrick = { no: s.trickNo + 1, winner: w, cards: s.trick.slice() };
          s.trick = [];
          s.trickNo++;
          s.ledSuit = -1;
          s.turn = w;
          pushLog(s, '🏁 ' + s.names[w] + ' 트릭 획득 (' + s.tricks[w] + '트릭)');
          if (s.trickNo >= 13) scoreHand(s, r);
        } else {
          s.turn = (seat + 1) % N;
        }
      } else {
        return err(state, '알 수 없는 단계입니다');
      }
      s.seq = (state.seq || 0) + 1;
      return okState(s);
    }

    function projectForPlayer(state, seat) {
      if (!state) return null;
      var s = clone(state), i;
      var viewer = (typeof seat === 'number' && seat >= 0 && seat < N) ? seat : -1;
      var counts = [], i;
      for (i = 0; i < N; i++) counts.push((s.hands[i] || []).length);
      for (i = 0; i < N; i++) if (i !== viewer) s.hands[i] = [];
      if (s.phase === 'bid') {
        for (i = 0; i < N; i++) if (i !== viewer) s.bids[i] = -1;
      }
      s.handCounts = counts;
      s.teamOf = fillInt(N, 0);
      for (i = 0; i < N; i++) s.teamOf[i] = i % 2;
      s.viewer = viewer;
      return s;
    }

    function normalize(state) {
      if (!state) return state;
      var s = clone(state), i;
      commonCore(s, 'spades', 4, 4);
      s.mode = s.mode === 'classic' ? 'classic' : 'speed';
      s.phase = (typeof s.phase === 'string' && s.phase) ? s.phase : 'bid';
      if (['bid', 'play', 'over'].indexOf(s.phase) < 0) s.phase = 'bid';
      s.handNo = fixInt(s.handNo, 0);
      s.hands = fixArr(s.hands, 4, null);
      for (i = 0; i < 4; i++) s.hands[i] = sortedNumCards(s.hands[i]);
      s.bids = fixIntArr(s.bids, 4, -1);
      s.tricks = fixIntArr(s.tricks, 4, 0);
      s.teamScore = fixIntArr(s.teamScore, 2, 0);
      s.teamBags = fixIntArr(s.teamBags, 2, 0);
      s.turn = fixInt(s.turn, -1);
      var tr = toArr(s.trick, null), trick = [];
      for (i = 0; i < tr.length; i++) {
        var t = tr[i];
        if (t && typeof t === 'object') trick.push({ seat: fixInt(t.seat, -1), card: fixInt(t.card, -1) });
        else trick.push({ seat: -1, card: -1 });
      }
      s.trick = trick;
      s.trickNo = fixInt(s.trickNo, 0);
      s.ledSuit = fixInt(s.ledSuit, -1);
      s.spadesBroken = !!s.spadesBroken;
      var lt = objOrNull(s.lastTrick);
      if (lt) {
        lt.no = fixInt(lt.no, 0); lt.winner = fixInt(lt.winner, -1);
        var ltc = toArr(lt.cards, null), out = [];
        for (i = 0; i < ltc.length; i++) if (ltc[i] && typeof ltc[i] === 'object') out.push({ seat: fixInt(ltc[i].seat, -1), card: fixInt(ltc[i].card, -1) });
        lt.cards = out; s.lastTrick = lt;
      } else s.lastTrick = null;
      var lh = objOrNull(s.lastHand);
      if (lh) {
        lh.handNo = fixInt(lh.handNo, 0);
        lh.bids = fixIntArr(lh.bids, 4, -1);
        lh.tricks = fixIntArr(lh.tricks, 4, 0);
        lh.teamScore = fixIntArr(lh.teamScore, 2, 0);
        lh.teamBags = fixIntArr(lh.teamBags, 2, 0);
        s.lastHand = lh;
      } else s.lastHand = null;
      var rs = objOrNull(s.result);
      if (rs) {
        rs.winningTeams = toArr(rs.winningTeams, 0).filter(function (x) { return typeof x === 'number'; });
        rs.teamScore = fixIntArr(rs.teamScore, 2, 0);
        rs.teamBags = fixIntArr(rs.teamBags, 2, 0);
        s.result = rs;
      } else s.result = null;
      return s;
    }

    function botBid(s, seat) {
      var hand = s.hands[seat], sp = 0, hi = 0;
      for (var i = 0; i < hand.length; i++) {
        var c = hand[i], su = suitOf(c), rk = rankIdx(c);
        if (su === SPADE) sp++;
        if (rk >= 10) hi++;
        else if (rk === 9) hi += 0.4;
      }
      if (sp <= 1 && hi <= 0.4) return 0;
      var est = Math.round(sp * 0.55 + hi * 0.35);
      if (est < 1) est = 1;
      if (est > 13) est = 13;
      /* 스페이드 6장 이상 + 고카드 다수면 살짝 공격적 */
      return est;
    }

    function chooseCard(s, seat, legal) {
      var tr = s.trick;
      if (!tr.length) {
        if (legal.length === 1) return legal[0];
        var nonS = legal.filter(function (c) { return suitOf(c) !== SPADE; });
        var pool = nonS.length ? nonS : legal.slice();
        pool.sort(function (a, b) { return rankIdx(a) - rankIdx(b); });
        return pool[0];
      }
      var curWinner = trickWinnerSeat(tr);
      var partnerWinning = (curWinner % 2) === (seat % 2);
      if (partnerWinning) {
        var p1 = legal.filter(function (c) { return suitOf(c) !== SPADE; });
        var pl = p1.length ? p1 : legal.slice();
        pl.sort(function (a, b) { return rankIdx(a) - rankIdx(b); });
        return pl[0];
      }
      var winners = [];
      for (var i = 0; i < legal.length; i++) {
        var c2 = legal[i];
        var tr2 = tr.concat([{ seat: seat, card: c2 }]);
        if (trickWinnerSeat(tr2) === seat) winners.push(c2);
      }
      if (winners.length) {
        winners.sort(function (a, b) {
          var sa = (suitOf(a) === SPADE ? 100 : 0) + rankIdx(a);
          var sb = (suitOf(b) === SPADE ? 100 : 0) + rankIdx(b);
          return sa - sb;
        });
        return winners[0];
      }
      var p2 = legal.filter(function (c) { return suitOf(c) !== SPADE; });
      var pl2 = p2.length ? p2 : legal.slice();
      pl2.sort(function (a, b) { return rankIdx(a) - rankIdx(b); });
      return pl2[0];
    }

    function nextBotAction(state, seat, rng) {
      var s = state;
      if (!s || s.over) return null;
      if (typeof seat !== 'number' || seat < 0 || seat >= N) return null;
      if (s.phase === 'bid') {
        if (s.bids[seat] !== -1) return null;
        return { type: 'bid', bid: botBid(s, seat) };
      }
      if (s.phase === 'play') {
        if (s.turn !== seat) return null;
        var legal = spadesLegal(s, seat);
        if (!legal.length) return null;
        return { type: 'play', card: chooseCard(s, seat, legal) };
      }
      return null;
    }

    function renderView(state, seat) {
      var p = projectForPlayer(state, seat);
      if (!p) return null;
      var text;
      if (p.over) text = (p.result && p.result.reason) || '게임 종료';
      else if (p.phase === 'bid') text = p.bids[seat] !== -1 ? '비드 완료 — 다른 사람을 기다리는 중' : '비드를 정하세요 (0 = Nil)';
      else text = (p.turn === seat ? '내 차례 — 카드를 내세요' : (p.names[p.turn] || '?') + ' 차례') + ' · ' + p.handNo + '번 핸드 · 팀 점수 ' + p.teamScore[0] + ' : ' + p.teamScore[1];
      return mkResultView(p, text);
    }

    return {
      key: 'spades', createState: createState, applyAction: applyAction, projectForPlayer: projectForPlayer,
      normalize: normalize, nextBotAction: nextBotAction, renderView: renderView,
      onAction: function (state, seat, action, rng) { return applyAction(state, seat, action, rng); },
      legalCards: spadesLegal
    };
  })();
  Spades.meta = {
    key: 'spades', name: '스페이드', emoji: '♠️', genre: 'strategy', genreName: '카드·트릭',
    minP: 4, maxP: 4, bots: true, botTarget: 4, minutes: 20, isNew: true,
    desc: '4인 2:2 팀전 · 비드(0=Nil) · 스페이드 트럼프 · Bag 10개 −100 · 200/500점',
    intro: '파트너와 비드를 합쳐 계약을 달성하세요. 스페이드가 최강 수트! 오버트릭은 Bag이 되어 10개가 모이면 −100점.',
    tags: ['스페이드', 'spades', '트릭', '팀전', '비드', 'Nil', 'Bag', '카드', '4인'],
    modes: {
      speed: { name: '⚡ 스피드', desc: '200점 목표' },
      classic: { name: '👑 클래식', desc: '500점 목표' }
    }
  };
  Spades.modes = Spades.meta.modes;

  /* =====================================================================
     3. 진 러미 (ginrummy) — 2인
     ---------------------------------------------------------------------
     phase: 'draw' → 'act'(11장) → 'discard' 로 턴 종료 … / 'over'
     액션:  { type:'draw', from:'stock'|'discard' }
            { type:'discard', card }       — 일반 버리기
            { type:'knock', card }         — 카드를 버리며 노크(데드우드 ≤10)
     점수:
       · 진(Gin, 데드우드 0): 노커 + (25 + 상대 데드우드)
       · 노크: 노커 + (상대 데드우드 − 내 데드우드)
       · 언더컷: 상대 데드우드 < 내 데드우드 → 상대 + (내 데드우드 − 상대 데드우드 + 25)
       · ⚡ 스피드 = 50점 목표 / 👑 클래식 = 100점 목표
     ===================================================================== */
  var GinRummy = (function () {
    var N = 2;

    function targetOf(mode) { return mode === 'classic' ? 100 : 50; }

    function dealHand(s, r) {
      s.handNo = (s.handNo || 0) + 1;
      var deck = shuffle(ALL52, r);
      for (var i = 0; i < N; i++) {
        var h = [];
        for (var k = 0; k < 10; k++) h.push(deck.pop());
        h.sort(function (a, b) { return a - b; });
        s.hands[i] = h;
      }
      s.deck = deck;
      s.discard = [deck.pop()];
      s.turn = (s.handNo - 1) % N;
      s.phase = 'draw';
      pushLog(s, '🃏 ' + s.handNo + '번 핸드 — ' + s.names[s.turn] + ' 먼저 시작');
    }

    function finishGame(s, reason) {
      s.over = true; s.phase = 'over'; s.turn = -1;
      var a = s.scores[0], b = s.scores[1];
      var winners = a === b ? [0, 1] : (a > b ? [0] : [1]);
      s.result = { winners: winners, scores: s.scores.slice(), reason: (winners.length === 2 ? '무승부' : winners.map(function (x) { return s.names[x]; }).join(', ') + ' 승리') + ' (' + a + ' : ' + b + ')' + (reason ? ' · ' + reason : '') };
      pushLog(s, '🏆 ' + s.result.reason);
    }

    function endByKnock(s, seat, card, r) {
      var cards10 = s.hands[seat].slice();
      removeOne(cards10, card);
      var res = bestGinHand(cards10);
      var opp = 1 - seat;
      var knockerMelds = res.melds.map(function (m) { return m.slice(); });
      var oppCards = s.hands[opp].slice();
      var oppD = 0, i, j, pass, progress, remaining = [];
      if (res.deadwood === 0) {
        /* 진(Gin): 상대는 붙이기(layoff) 불가 — 데드우드 그대로 */
        oppD = bestGinHand(oppCards).deadwood;
      } else {
        oppCards.sort(function (a, b) { return ginCardValue(a) - ginCardValue(b) || a - b; });
        for (pass = 0; pass < 3; pass++) {
          progress = false;
          remaining = [];
          for (i = 0; i < oppCards.length; i++) {
            var oc = oppCards[i], laid = false;
            for (j = 0; j < knockerMelds.length; j++) {
              if (isValidMeld(knockerMelds[j].concat([oc]))) { knockerMelds[j].push(oc); laid = true; progress = true; break; }
            }
            if (!laid) remaining.push(oc);
          }
          oppCards = remaining;
          if (!progress) break;
        }
        oppD = bestGinHand(oppCards).deadwood;
      }
      var dw = res.deadwood;
      var pts = [0, 0];
      var ginFlag = dw === 0;
      var undercut = false;
      if (ginFlag) pts[seat] = 25 + oppD;
      else if (oppD < dw) { undercut = true; pts[opp] = (dw - oppD) + 25; }
      else pts[seat] = oppD - dw;
      s.scores[0] += pts[0]; s.scores[1] += pts[1];
      s.lastRound = {
        handNo: s.handNo, knocker: seat, gin: ginFlag, dw: dw, oppD: oppD,
        undercut: undercut, pts: pts, scores: s.scores.slice(), draw: false
      };
      pushLog(s, '✊ ' + s.names[seat] + ' 노크! 데드우드 ' + dw + ' · 상대 ' + oppD +
        (ginFlag ? ' → 진(Gin) +' + pts[seat] : undercut ? ' → 언더컷! ' + s.names[opp] + ' +' + pts[opp] : ' → +' + pts[seat]));
      var target = targetOf(s.mode);
      if (s.scores[0] >= target || s.scores[1] >= target || s.handNo >= 30) {
        finishGame(s, s.handNo >= 30 && s.scores[0] < target && s.scores[1] < target ? '핸드 상한' : '');
        return;
      }
      dealHand(s, r);
    }

    function applyAction(state, seat, action, rng) {
      var r = rngOf(rng);
      if (!state) return err(state, '상태가 없습니다');
      var s = clone(state);
      if (s.over) return err(state, '게임이 끝났습니다');
      if (!action || typeof action !== 'object') return err(state, '액션이 없습니다');
      if (typeof seat !== 'number' || seat < 0 || seat >= N) return err(state, '좌석이 올바르지 않습니다');

      if (s.phase === 'draw') {
        if (seat !== s.turn) return err(state, '지금은 ' + (s.names[s.turn] || '?') + ' 차례입니다');
        if (action.type !== 'draw') return err(state, '먼저 카드를 뽑으세요 (draw)');
        var from = action.from === 'discard' ? 'discard' : 'stock';
        var card;
        if (from === 'discard') {
          if (!s.discard.length) return err(state, '버린 카드 더미가 비어 있습니다');
          card = s.discard.pop();
        } else {
          if (!s.deck.length) {
            if (s.discard.length > 1) {
              var top = s.discard.pop();
              s.deck = shuffle(s.discard, r);
              s.discard = [top];
            } else {
              /* 스톡 소진 → 무승부 재배분 */
              s.lastRound = { handNo: s.handNo, knocker: -1, gin: false, dw: 0, oppD: 0, undercut: false, pts: [0, 0], scores: s.scores.slice(), draw: true };
              pushLog(s, '🤝 스톡 소진 — 이번 핸드는 무승부');
              if (s.handNo >= 30) finishGame(s, '핸드 상한');
              else dealHand(s, r);
              s.seq = (state.seq || 0) + 1;
              return okState(s);
            }
          }
          card = s.deck.pop();
        }
        s.hands[seat].push(card);
        s.hands[seat].sort(function (a, b) { return a - b; });
        s.phase = 'act';
        pushLog(s, '🫳 ' + s.names[seat] + (from === 'discard' ? ' 버린 카드 ' : ' 스톡 ') + cardLabel(card) + ' 뽑음');
      } else if (s.phase === 'act') {
        if (seat !== s.turn) return err(state, '지금은 ' + (s.names[s.turn] || '?') + ' 차례입니다');
        if (action.type === 'discard') {
          var dc = Number(action.card);
          if (!isFinite(dc) || s.hands[seat].indexOf(dc) < 0) return err(state, '손에 없는 카드입니다');
          removeOne(s.hands[seat], dc);
          s.discard.push(dc);
          pushLog(s, '🗑️ ' + s.names[seat] + ' 버림: ' + cardLabel(dc));
          s.turn = 1 - seat;
          s.phase = 'draw';
        } else if (action.type === 'knock') {
          var kc = Number(action.card);
          if (!isFinite(kc) || s.hands[seat].indexOf(kc) < 0) return err(state, '손에 없는 카드입니다');
          var cards10 = s.hands[seat].slice();
          removeOne(cards10, kc);
          var dw = bestGinHand(cards10).deadwood;
          if (dw > 10) return err(state, '데드우드 ' + dw + '점 — 10점 이하일 때만 노크할 수 있습니다');
          removeOne(s.hands[seat], kc);
          s.discard.push(kc);
          endByKnock(s, seat, kc, r);
        } else {
          return err(state, '버리기(discard) 또는 노크(knock)만 가능합니다');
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
      var viewer = (typeof seat === 'number' && seat >= 0 && seat < N) ? seat : -1;
      var counts = [];
      for (var i = 0; i < N; i++) counts.push((s.hands[i] || []).length);
      for (i = 0; i < N; i++) if (i !== viewer) s.hands[i] = [];
      s.handCounts = counts;
      s.deck = [];
      s.deckCount = (state.deck || []).length;
      s.viewer = viewer;
      if (viewer >= 0 && s.hands[viewer]) {
        var b = bestGinHand(s.hands[viewer]);
        s.myDeadwood = b.deadwood;
        s.myMelds = b.melds;
      }
      return s;
    }

    function normalize(state) {
      if (!state) return state;
      var s = clone(state), i;
      commonCore(s, 'ginrummy', 2, 2);
      s.mode = s.mode === 'classic' ? 'classic' : 'speed';
      s.phase = (typeof s.phase === 'string' && s.phase) ? s.phase : 'draw';
      if (['draw', 'act', 'over'].indexOf(s.phase) < 0) s.phase = 'draw';
      s.handNo = fixInt(s.handNo, 0);
      s.hands = fixArr(s.hands, 2, null);
      for (i = 0; i < 2; i++) s.hands[i] = sortedNumCards(s.hands[i]);
      s.deck = numCards(s.deck);
      s.discard = numCards(s.discard);
      s.turn = fixInt(s.turn, 0);
      s.scores = fixIntArr(s.scores, 2, 0);
      var lr = objOrNull(s.lastRound);
      if (lr) {
        lr.handNo = fixInt(lr.handNo, 0);
        lr.knocker = fixInt(lr.knocker, -1);
        lr.gin = !!lr.gin; lr.undercut = !!lr.undercut; lr.draw = !!lr.draw;
        lr.dw = fixInt(lr.dw, 0); lr.oppD = fixInt(lr.oppD, 0);
        lr.pts = fixIntArr(lr.pts, 2, 0);
        lr.scores = fixIntArr(lr.scores, 2, 0);
        s.lastRound = lr;
      } else s.lastRound = null;
      var rs = objOrNull(s.result);
      if (rs) {
        rs.winners = toArr(rs.winners, 0).filter(function (x) { return typeof x === 'number'; });
        rs.scores = fixIntArr(rs.scores, 2, 0);
        s.result = rs;
      } else s.result = null;
      return s;
    }

    function bestDiscard(hand) {
      /* hand 에서 한 장을 뺐을 때 데드우드가 가장 낮아지는 카드 */
      var best = null, bestD = 1e9, bestV = -1;
      for (var i = 0; i < hand.length; i++) {
        var c = hand[i];
        var rest = hand.slice(); rest.splice(i, 1);
        var d = bestGinHand(rest).deadwood;
        var v = ginCardValue(c);
        if (d < bestD || (d === bestD && v > bestV)) { bestD = d; best = c; bestV = v; }
      }
      return { card: best, deadwood: bestD };
    }

    function nextBotAction(state, seat, rng) {
      var s = state;
      if (!s || s.over) return null;
      if (typeof seat !== 'number' || seat < 0 || seat >= N) return null;
      if (s.turn !== seat) return null;
      if (s.phase === 'draw') {
        var hand = s.hands[seat];
        var top = s.discard.length ? s.discard[s.discard.length - 1] : -1;
        if (top >= 0) {
          var curD = bestGinHand(hand).deadwood;
          var withD = bestGinHand(hand.concat([top])).deadwood;
          if (withD <= curD - 2) return { type: 'draw', from: 'discard' };
        }
        return { type: 'draw', from: 'stock' };
      }
      if (s.phase === 'act') {
        var h = s.hands[seat];
        if (!h.length) return null;
        var pick = bestDiscard(h);
        if (pick.deadwood <= 10) return { type: 'knock', card: pick.card };
        return { type: 'discard', card: pick.card };
      }
      return null;
    }

    function renderView(state, seat) {
      var p = projectForPlayer(state, seat);
      if (!p) return null;
      var text;
      if (p.over) text = (p.result && p.result.reason) || '게임 종료';
      else if (p.turn !== seat) text = (p.names[p.turn] || '?') + ' 차례를 기다리는 중 · 점수 ' + p.scores.join(' : ');
      else if (p.phase === 'draw') text = '카드를 뽑으세요 (스톡 또는 버린 카드) · 데드우드 ' + p.myDeadwood;
      else text = '버리거나 노크하세요 (데드우드 ' + p.myDeadwood + '점' + (p.myDeadwood <= 10 ? ' — 노크 가능!' : '') + ')';
      return mkResultView(p, text);
    }

    return {
      key: 'ginrummy', createState: ginCreateState, applyAction: applyAction, projectForPlayer: projectForPlayer,
      normalize: normalize, nextBotAction: nextBotAction, renderView: renderView,
      onAction: function (state, seat, action, rng) { return applyAction(state, seat, action, rng); },
      bestHand: bestGinHand
    };
  })();

  function ginCreateState(players, setup, rng) {
    setup = normSetup(setup);
    var mode = modeOf(setup);
    var np = normPlayers(players, 2, 2);
    var r = rngOf(rng);
    var s = {
      game: 'ginrummy', mode: mode, n: 2, names: np.names, isBot: np.isBot,
      phase: 'draw', handNo: 0, hands: [[], []], deck: [], discard: [],
      turn: 0, scores: [0, 0], lastRound: null, result: null,
      over: false, seq: 0, log: []
    };
    pushLog(s, '🃏 진 러미 — 2인 · ' + (mode === 'classic' ? '클래식(100점 목표)' : '스피드(50점 목표)'));
    /* 첫 핸드 배분 */
    s.handNo = 1;
    var deck = shuffle(ALL52, r);
    for (var i = 0; i < 2; i++) {
      var h = [];
      for (var k = 0; k < 10; k++) h.push(deck.pop());
      h.sort(function (a, b) { return a - b; });
      s.hands[i] = h;
    }
    s.deck = deck;
    s.discard = [deck.pop()];
    s.turn = 0;
    s.phase = 'draw';
    return s;
  }
  GinRummy.meta = {
    key: 'ginrummy', name: '진 러미', emoji: '🃏', genre: 'strategy', genreName: '카드·러미',
    minP: 2, maxP: 2, bots: true, botTarget: 2, minutes: 15, isNew: true,
    desc: '2인 · 10장 시작 · 드로우/버리기 · 세트·런 멜드 · 데드우드 ≤10 노크 · Gin +25 · 언더컷 +25',
    intro: '10장으로 세트와 런을 만들어 남은 카드(데드우드)를 10점 이하로 줄이면 노크! 0점이면 진(Gin)으로 +25점 보너스.',
    tags: ['진러미', '진 러미', 'gin rummy', 'ginrummy', '러미', '카드', '노크', 'Gin', '멜드', '2인'],
    modes: {
      speed: { name: '⚡ 스피드', desc: '50점 목표' },
      classic: { name: '👑 클래식', desc: '100점 목표' }
    }
  };
  GinRummy.modes = GinRummy.meta.modes;

  /* =====================================================================
     4. 러미 (rummy) — 2~4인 · 클래식 러미
     ---------------------------------------------------------------------
     phase: 'draw' → 'act'(한 장 뽑은 상태) → 버리기 → 다음 사람 'draw' …
     액션:  { type:'draw', from:'stock'|'discard' }
            { type:'meld', groups:[[c,c,c],...] }  또는  { type:'meld', cards:[c,c,c] }
            { type:'layoff', card, meld: <melds 인덱스> }
            { type:'discard', card }
     규칙:
       · 세트(같은 숫자 3~4장, 수트 중복 불가) · 런(같은 수트 연속 3장 이상, A 로우/하이)
       · 테이블 멜드(공개)에 자기·상대 멜드 모두 붙이기(layoff) 가능
       · 손패를 먼저 다 털면(내려놓기·붙이기·버리기로 0장) 그 라운드 승리 → 상대 남은 카드 점수 합 획득
       · ⚡ 스피드 = 단판 · 7장 시작 / 👑 클래식 = 3라운드 누적 점수 · 10장 시작
     ===================================================================== */
  var Rummy = (function () {
    function startRound(s, r) {
      s.round = (s.round || 0) + 1;
      var deck = shuffle(ALL52, r);
      var hs = s.handSize;
      for (var i = 0; i < s.n; i++) {
        var h = [];
        for (var k = 0; k < hs; k++) h.push(deck.pop());
        h.sort(function (a, b) { return a - b; });
        s.hands[i] = h;
      }
      s.deck = deck;
      s.discard = [deck.pop()];
      s.melds = [];
      s.turn = (s.round - 1) % s.n;
      s.phase = 'draw';
      s.turns = 0;
      pushLog(s, '🀄 ' + s.round + '라운드 시작 — ' + s.handSize + '장 · ' + s.names[s.turn] + ' 선');
    }

    function finishGame(s) {
      s.over = true; s.phase = 'over'; s.turn = -1;
      var best = -1, i;
      for (i = 0; i < s.n; i++) if (s.scores[i] > best) best = s.scores[i];
      var winners = [];
      for (i = 0; i < s.n; i++) if (s.scores[i] === best) winners.push(i);
      s.result = {
        winners: winners, scores: s.scores.slice(),
        reason: winners.map(function (x) { return s.names[x]; }).join(', ') + ' 우승! (' + best + '점)'
      };
      pushLog(s, '🏆 ' + s.result.reason);
    }

    function endRound(s, winnerSeat, r) {
      var pts = fillInt(s.n, 0), i, k;
      if (winnerSeat >= 0) {
        var sum = 0;
        for (i = 0; i < s.n; i++) {
          if (i === winnerSeat) continue;
          for (k = 0; k < s.hands[i].length; k++) sum += ginCardValue(s.hands[i][k]);
        }
        pts[winnerSeat] = sum;
        s.scores[winnerSeat] += sum;
        pushLog(s, '🎉 ' + s.names[winnerSeat] + ' 털기 성공! +' + sum + '점');
      } else {
        pushLog(s, '🤝 덱 소진 — 이번 라운드는 무승부');
      }
      s.lastRound = { round: s.round, winner: winnerSeat, points: pts, scores: s.scores.slice() };
      if (s.round >= s.maxRounds) { finishGame(s); return; }
      startRound(s, r);
    }

    function applyAction(state, seat, action, rng) {
      var r = rngOf(rng);
      if (!state) return err(state, '상태가 없습니다');
      var s = clone(state);
      if (s.over) return err(state, '게임이 끝났습니다');
      if (!action || typeof action !== 'object') return err(state, '액션이 없습니다');
      if (typeof seat !== 'number' || seat < 0 || seat >= s.n) return err(state, '좌석이 올바르지 않습니다');
      var i, k;

      if (s.phase === 'draw') {
        if (seat !== s.turn) return err(state, '지금은 ' + (s.names[s.turn] || '?') + ' 차례입니다');
        if (action.type !== 'draw') return err(state, '먼저 카드를 뽑으세요 (draw)');
        var from = action.from === 'discard' ? 'discard' : 'stock';
        var card;
        if (from === 'discard') {
          if (!s.discard.length) return err(state, '버린 카드 더미가 비어 있습니다');
          card = s.discard.pop();
        } else {
          if (!s.deck.length) {
            if (s.discard.length > 1) {
              var top = s.discard.pop();
              s.deck = shuffle(s.discard, r);
              s.discard = [top];
            } else {
              endRound(s, -1, r);
              s.seq = (state.seq || 0) + 1;
              return okState(s);
            }
          }
          card = s.deck.pop();
        }
        s.hands[seat].push(card);
        s.hands[seat].sort(function (a, b) { return a - b; });
        s.phase = 'act';
        pushLog(s, '🫳 ' + s.names[seat] + (from === 'discard' ? ' 버린 카드 ' : ' 스톡 ') + cardLabel(card) + ' 뽑음');
      } else if (s.phase === 'act') {
        if (seat !== s.turn) return err(state, '지금은 ' + (s.names[s.turn] || '?') + ' 차례입니다');
        if (action.type === 'meld') {
          var groups = null;
          if (Array.isArray(action.groups)) groups = action.groups;
          else if (Array.isArray(action.cards)) groups = [action.cards];
          if (!groups || !groups.length) return err(state, '내려놓을 멜드가 없습니다');
          var hand = s.hands[seat], used = {}, parsed = [];
          for (i = 0; i < groups.length; i++) {
            var g = groups[i];
            if (!Array.isArray(g) || g.length < 3) return err(state, '멜드는 3장 이상이어야 합니다');
            var cs = [];
            for (k = 0; k < g.length; k++) {
              var c = Number(g[k]);
              if (!isFinite(c) || hand.indexOf(c) < 0) return err(state, '손에 없는 카드입니다');
              if (used[c]) return err(state, '같은 카드를 두 번 쓸 수 없습니다');
              used[c] = true; cs.push(c);
            }
            if (!isValidMeld(cs)) return err(state, '세트(같은 숫자 3~4장) 또는 런(같은 수트 연속 3장 이상)이 아닙니다');
            cs.sort(function (a, b) { return a - b; });
            parsed.push(cs);
          }
          for (i = 0; i < parsed.length; i++) {
            for (k = 0; k < parsed[i].length; k++) removeOne(s.hands[seat], parsed[i][k]);
            s.melds.push(parsed[i]);
            pushLog(s, '📤 ' + s.names[seat] + ' 멜드: ' + cardText(parsed[i]));
          }
          if (s.hands[seat].length === 0) endRound(s, seat, r);
        } else if (action.type === 'layoff') {
          var lc = Number(action.card);
          var mi = Number(action.meld);
          if (!isFinite(lc) || s.hands[seat].indexOf(lc) < 0) return err(state, '손에 없는 카드입니다');
          if (!isFinite(mi) || mi < 0 || mi >= s.melds.length) return err(state, '붙일 멜드를 찾을 수 없습니다');
          var nm = s.melds[mi].concat([lc]);
          if (!isValidMeld(nm)) return err(state, '그 멜드에 붙일 수 없는 카드입니다');
          removeOne(s.hands[seat], lc);
          nm.sort(function (a, b) { return a - b; });
          s.melds[mi] = nm;
          pushLog(s, '📎 ' + s.names[seat] + ' 붙이기: ' + cardLabel(lc) + ' → ' + cardText(nm));
          if (s.hands[seat].length === 0) endRound(s, seat, r);
        } else if (action.type === 'discard') {
          var dc = Number(action.card);
          if (!isFinite(dc) || s.hands[seat].indexOf(dc) < 0) return err(state, '손에 없는 카드입니다');
          removeOne(s.hands[seat], dc);
          s.discard.push(dc);
          pushLog(s, '🗑️ ' + s.names[seat] + ' 버림: ' + cardLabel(dc));
          if (s.hands[seat].length === 0) {
            endRound(s, seat, r);
          } else {
            s.turn = (s.turn + 1) % s.n;
            s.phase = 'draw';
            s.turns++;
            if (s.turns >= 150) endRound(s, -1, r);
          }
        } else {
          return err(state, '멜드(meld) · 붙이기(layoff) · 버리기(discard)만 가능합니다');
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
      var counts = [], i;
      for (i = 0; i < s.n; i++) counts.push((s.hands[i] || []).length);
      for (i = 0; i < s.n; i++) if (i !== viewer) s.hands[i] = [];
      s.handCounts = counts;
      s.deck = [];
      s.deckCount = (state.deck || []).length;
      s.viewer = viewer;
      if (viewer >= 0 && s.hands[viewer]) {
        var b = bestGinHand(s.hands[viewer]);
        s.myDeadwood = b.deadwood;
        s.myMelds = b.melds;
      }
      return s;
    }

    function normalize(state) {
      if (!state) return state;
      var s = clone(state), i;
      var n = commonCore(s, 'rummy', 2, 4);
      s.mode = s.mode === 'classic' ? 'classic' : 'speed';
      s.phase = (typeof s.phase === 'string' && s.phase) ? s.phase : 'draw';
      if (['draw', 'act', 'over'].indexOf(s.phase) < 0) s.phase = 'draw';
      s.handSize = fixInt(s.handSize, s.mode === 'classic' ? 10 : 7);
      if (s.handSize < 1) s.handSize = s.mode === 'classic' ? 10 : 7;
      s.maxRounds = fixInt(s.maxRounds, s.mode === 'classic' ? 3 : 1);
      if (s.maxRounds < 1) s.maxRounds = 1;
      s.round = fixInt(s.round, 0);
      s.turns = fixInt(s.turns, 0);
      s.hands = fixArr(s.hands, n, null);
      for (i = 0; i < n; i++) s.hands[i] = sortedNumCards(s.hands[i]);
      s.deck = numCards(s.deck);
      s.discard = numCards(s.discard);
      var ml = toArr(s.melds, null), melds = [];
      for (i = 0; i < ml.length; i++) melds.push(sortedNumCards(ml[i]));
      s.melds = melds;
      s.turn = fixInt(s.turn, 0);
      s.scores = fixIntArr(s.scores, n, 0);
      var lr = objOrNull(s.lastRound);
      if (lr) {
        lr.round = fixInt(lr.round, 0);
        lr.winner = fixInt(lr.winner, -1);
        lr.points = fixIntArr(lr.points, n, 0);
        lr.scores = fixIntArr(lr.scores, n, 0);
        s.lastRound = lr;
      } else s.lastRound = null;
      var rs = objOrNull(s.result);
      if (rs) {
        rs.winners = toArr(rs.winners, 0).filter(function (x) { return typeof x === 'number'; });
        rs.scores = fixIntArr(rs.scores, n, 0);
        s.result = rs;
      } else s.result = null;
      return s;
    }

    function nextBotAction(state, seat, rng) {
      var s = state;
      if (!s || s.over) return null;
      if (typeof seat !== 'number' || seat < 0 || seat >= s.n) return null;
      if (s.turn !== seat) return null;
      if (s.phase === 'draw') {
        var h0 = s.hands[seat];
        var top = s.discard.length ? s.discard[s.discard.length - 1] : -1;
        if (top >= 0) {
          var m0 = meldCardsOf(bestGinHand(h0));
          var m1 = meldCardsOf(bestGinHand(h0.concat([top])));
          if (m1 > m0) return { type: 'draw', from: 'discard' };   /* 버린 카드로 바로 멜드 가능하면 가져옴 */
        }
        return { type: 'draw', from: 'stock' };
      }
      if (s.phase === 'act') {
        var hand = s.hands[seat];
        if (!hand.length) return null;
        var best = bestGinHand(hand);
        if (best.melds.length) {
          /* 멜드가 있으면 전부 내려놓기 (내려놓은 뒤 남은 손패로 다시 판단) */
          return { type: 'meld', groups: best.melds.map(function (g) { return g.slice(); }) };
        }
        /* 테이블 멜드(내 것·상대 것)에 붙일 수 있는 카드는 바로 붙이기 */
        for (var i = 0; i < hand.length; i++) {
          for (var m = 0; m < s.melds.length; m++) {
            if (isValidMeld(s.melds[m].concat([hand[i]]))) return { type: 'layoff', card: hand[i], meld: m };
          }
        }
        /* 버릴 카드: 뺐을 때 데드우드가 가장 낮아지는 카드 (동점이면 높은 점수 카드) */
        var pick = hand[0], bestD = 1e9, bestV = -1;
        for (i = 0; i < hand.length; i++) {
          var rest = hand.slice(); rest.splice(i, 1);
          var d = bestGinHand(rest).deadwood;
          var v = ginCardValue(hand[i]);
          if (d < bestD || (d === bestD && v > bestV)) { bestD = d; pick = hand[i]; bestV = v; }
        }
        return { type: 'discard', card: pick };
      }
      return null;
    }
    function meldCardsOf(b) {
      var c = 0;
      for (var i = 0; i < b.melds.length; i++) c += b.melds[i].length;
      return c;
    }

    function renderView(state, seat) {
      var p = projectForPlayer(state, seat);
      if (!p) return null;
      var text;
      if (p.over) text = (p.result && p.result.reason) || '게임 종료';
      else if (p.turn !== seat) text = (p.names[p.turn] || '?') + ' 차례를 기다리는 중 · 점수 ' + p.scores.join(' / ');
      else if (p.phase === 'draw') text = '카드를 뽑으세요 (스톡 또는 버린 카드) · 데드우드 ' + p.myDeadwood;
      else text = '멜드·붙이기 후 카드를 버리세요 · 데드우드 ' + p.myDeadwood;
      return mkResultView(p, text);
    }

    return {
      key: 'rummy', createState: createState, applyAction: applyAction, projectForPlayer: projectForPlayer,
      normalize: normalize, nextBotAction: nextBotAction, renderView: renderView,
      onAction: function (state, seat, action, rng) { return applyAction(state, seat, action, rng); }
    };

    function createState(players, setup, rng) {
      setup = normSetup(setup);
      var mode = modeOf(setup);
      var np = normPlayers(players, 2, 4);
      var r = rngOf(rng);
      var s = {
        game: 'rummy', mode: mode, n: np.n, names: np.names, isBot: np.isBot,
        phase: 'draw', round: 0, maxRounds: mode === 'classic' ? 3 : 1,
        handSize: mode === 'classic' ? 10 : 7,
        hands: [], deck: [], discard: [], melds: [],
        turn: 0, turns: 0, scores: fillInt(np.n, 0),
        lastRound: null, result: null, over: false, seq: 0, log: []
      };
      for (var i = 0; i < np.n; i++) s.hands.push([]);
      pushLog(s, '🀄 러미 — ' + np.n + '인 · ' + (mode === 'classic' ? '클래식(3라운드·10장)' : '스피드(단판·7장)'));
      startRound(s, r);
      return s;
    }
  })();
  Rummy.meta = {
    key: 'rummy', name: '러미', emoji: '🀄', genre: 'strategy', genreName: '카드·러미',
    minP: 2, maxP: 4, bots: true, botTarget: 2, minutes: 15, isNew: true,
    desc: '2~4인 · 7~10장 시작 · 드로우/버리기 · 세트·런 내려놓기 · 상대 멜드에 붙이기 · 먼저 털기',
    intro: '세트와 런을 테이블에 내려놓고 남은 카드를 상대 멜드에 붙여 손패를 먼저 비우세요. 남은 카드 점수는 승자가 가져갑니다.',
    tags: ['러미', 'rummy', '카드', '멜드', '런', '세트', '붙이기', 'layoff', '2~4인'],
    modes: {
      speed: { name: '⚡ 스피드', desc: '단판 · 7장 시작' },
      classic: { name: '👑 클래식', desc: '3라운드 누적 점수 · 10장 시작' }
    }
  };
  Rummy.modes = Rummy.meta.modes;

  /* =====================================================================
     5. 스컬킹 (skullking) — 2~6인 트릭테이킹
     ---------------------------------------------------------------------
     phase: 'bid' → 'play' → (라운드 정산 자동 다음 라운드 …) / 'over'
     액션:  { type:'bid', bid:0..손패수 } · { type:'play', card }
     카드 인코딩 (0~62):
       0~49  = 수트 0~4 × 랭크 1~10   (수트 4 = ⬛ 검정 = 트럼프/해적)
       50~54 = 탈출(escape) ×5 · 55~57 = 인어(mermaid) ×3
       58~60 = 해적(pirate) ×3 · 61~62 = 스컬킹(skullking) ×2
     규칙:
       · 라운드 r 에 r장 배분 (1~maxRounds), 동시 비드(0~손패), 팔로우 수트 의무 없음
       · 특수카드 상성: 스컬킹 > 해적 > 인어 > 스컬킹 (숫자카드는 특수에게 진다)
       · 탈출은 절대 트릭을 먹지 못함(전원 탈출 시 먼저 낸 사람)
       · 숫자카드끼리: 트럼프(검정) 최고 랭크 → 없으면 리드 수트 최고 랭크
       · 점수: 비드 정확 → 비드 0이면 +10×라운드, 비드 n이면 +20×n (+특수카드 트릭 1장당 +5 보너스)
               비드 실패 → 비드 0이면 −10×라운드, 아니면 −10×|비드−트릭|
       · ⚡ 스피드 = 5라운드 / 👑 클래식 = 10라운드
     ===================================================================== */
  var SkullKing = (function () {
    var DECK = [];
    for (var _d = 0; _d < 63; _d++) DECK.push(_d);
    var SK_SUITS = ['🟥', '🟨', '🟩', '🟦', '⬛'];

    function skKind(id) {
      if (id < 50) return 'num';
      if (id < 55) return 'escape';
      if (id < 58) return 'mermaid';
      if (id < 61) return 'pirate';
      return 'skullking';
    }
    function skSuit(id) { return id < 50 ? Math.floor(id / 10) : -1; }
    function skRank(id) { return id < 50 ? (id % 10) + 1 : 0; }
    function skLabel(id) {
      var k = skKind(id);
      if (k === 'num') return SK_SUITS[skSuit(id)] + skRank(id);
      if (k === 'escape') return '🏳️탈출';
      if (k === 'mermaid') return '🧜인어';
      if (k === 'pirate') return '🏴‍☠️해적';
      return '👑스컬킹';
    }
    function skText(cards) { return (cards || []).map(skLabel).join(' '); }

    function skullWinnerOf(tr) {
      if (!tr || !tr.length) return -1;
      var nonEsc = [], i;
      for (i = 0; i < tr.length; i++) if (skKind(tr[i].card) !== 'escape') nonEsc.push(tr[i]);
      if (!nonEsc.length) return tr[0].seat;
      var sp = [];
      for (i = 0; i < nonEsc.length; i++) if (skKind(nonEsc[i].card) !== 'num') sp.push(nonEsc[i]);
      if (sp.length) {
        var beats = { skullking: 'pirate', pirate: 'mermaid', mermaid: 'skullking' };
        var best = sp[0], bestScore = -1, j;
        for (i = 0; i < sp.length; i++) {
          var sc = 0, k = skKind(sp[i].card);
          for (j = 0; j < sp.length; j++) if (j !== i && beats[k] === skKind(sp[j].card)) sc++;
          if (sc > bestScore) { bestScore = sc; best = sp[i]; }
        }
        return best.seat;
      }
      var trumps = [];
      for (i = 0; i < nonEsc.length; i++) if (skSuit(nonEsc[i].card) === 4) trumps.push(nonEsc[i]);
      if (trumps.length) {
        var tb = trumps[0];
        for (i = 1; i < trumps.length; i++) if (skRank(trumps[i].card) > skRank(tb.card)) tb = trumps[i];
        return tb.seat;
      }
      var led = skSuit(nonEsc[0].card);
      var pool = [];
      for (i = 0; i < nonEsc.length; i++) if (skSuit(nonEsc[i].card) === led) pool.push(nonEsc[i]);
      if (!pool.length) pool = nonEsc;
      var pb = pool[0];
      for (i = 1; i < pool.length; i++) if (skRank(pool[i].card) > skRank(pb.card)) pb = pool[i];
      return pb.seat;
    }

    function countSpecials(tr) {
      var c = 0;
      for (var i = 0; i < tr.length; i++) if (skKind(tr[i].card) !== 'num' && skKind(tr[i].card) !== 'escape') c++;
      return c;
    }

    function startRound(s, r) {
      s.round = (s.round || 0) + 1;
      s.handSize = s.round;
      var deck = shuffle(DECK, r);
      for (var i = 0; i < s.n; i++) {
        var h = [];
        for (var k = 0; k < s.handSize; k++) h.push(deck.pop());
        h.sort(function (a, b) { return a - b; });
        s.hands[i] = h;
      }
      s.deck = deck;
      s.bids = fillInt(s.n, -1);
      s.tricks = fillInt(s.n, 0);
      s.bonus = fillInt(s.n, 0);
      s.trick = [];
      s.trickNo = 0;
      s.leader = (s.round - 1) % s.n;
      s.turn = -1;
      s.phase = 'bid';
      s.lastTrick = null;
      pushLog(s, '🏴‍☠️ 스컬킹 ' + s.round + '라운드 — ' + s.handSize + '장 배분 · 동시 비드');
    }

    function finishGame(s) {
      s.over = true; s.phase = 'over'; s.turn = -1;
      var best = -Infinity, i;
      for (i = 0; i < s.n; i++) if (s.scores[i] > best) best = s.scores[i];
      var winners = [];
      for (i = 0; i < s.n; i++) if (s.scores[i] === best) winners.push(i);
      s.result = {
        winners: winners, scores: s.scores.slice(),
        reason: winners.map(function (x) { return s.names[x]; }).join(', ') + ' 우승! (' + best + '점)'
      };
      pushLog(s, '🏆 ' + s.result.reason);
    }

    function scoreRound(s, r) {
      var pts = fillInt(s.n, 0), i;
      for (i = 0; i < s.n; i++) {
        var b = s.bids[i], t = s.tricks[i];
        if (t === b) {
          pts[i] = (b === 0 ? 10 * s.round : 20 * b) + s.bonus[i];
        } else {
          pts[i] = (b === 0 ? -10 * s.round : -10 * Math.abs(b - t));
        }
        s.scores[i] += pts[i];
      }
      s.lastRound = {
        round: s.round, bids: s.bids.slice(), tricks: s.tricks.slice(),
        bonus: s.bonus.slice(), pts: pts, scores: s.scores.slice()
      };
      pushLog(s, '📊 ' + s.round + '라운드 정산 — ' + s.names.map(function (nm, k) { return nm + ' ' + s.tricks[k] + '/' + s.bids[k] + ' (' + (pts[k] >= 0 ? '+' : '') + pts[k] + ')'; }).join(' · '));
      if (s.round >= s.maxRounds) { finishGame(s); return; }
      startRound(s, r);
    }

    function applyAction(state, seat, action, rng) {
      var r = rngOf(rng);
      if (!state) return err(state, '상태가 없습니다');
      var s = clone(state);
      if (s.over) return err(state, '게임이 끝났습니다');
      if (!action || typeof action !== 'object') return err(state, '액션이 없습니다');
      if (typeof seat !== 'number' || seat < 0 || seat >= s.n) return err(state, '좌석이 올바르지 않습니다');
      var i;

      if (s.phase === 'bid') {
        if (action.type !== 'bid') return err(state, '비드 단계에서는 bid 가 필요합니다');
        if (s.bids[seat] !== -1) return err(state, '이미 비드했습니다');
        var bv = Number(action.bid);
        if (action.bid === null || action.bid === '' || !isFinite(bv) || Math.floor(bv) !== bv) return err(state, '비드는 정수여야 합니다');
        bv = Math.floor(bv);
        if (bv < 0 || bv > s.handSize) return err(state, '비드는 0~' + s.handSize + ' 범위입니다');
        s.bids[seat] = bv;
        pushLog(s, '📣 ' + s.names[seat] + ' 비드: ' + bv);
        var allBid = true;
        for (i = 0; i < s.n; i++) if (s.bids[i] === -1) allBid = false;
        if (allBid) {
          s.phase = 'play';
          s.turn = s.leader;
          s.trick = [];
          s.trickNo = 0;
          pushLog(s, '⚔️ 플레이 시작 — ' + s.names[s.turn] + ' 선공');
        }
      } else if (s.phase === 'play') {
        if (action.type !== 'play') return err(state, '카드 내기(play)만 가능합니다');
        if (seat !== s.turn) return err(state, '지금은 ' + (s.names[s.turn] || '?') + ' 차례입니다');
        var card = Number(action.card);
        if (!isFinite(card) || s.hands[seat].indexOf(card) < 0) return err(state, '손에 없는 카드입니다');
        removeOne(s.hands[seat], card);
        s.trick.push({ seat: seat, card: card });
        pushLog(s, '🏴‍☠️ ' + s.names[seat] + ': ' + skLabel(card));
        if (s.trick.length === s.n) {
          var w = skullWinnerOf(s.trick);
          var spCount = countSpecials(s.trick);
          s.tricks[w]++;
          if (spCount) s.bonus[w] += 5 * spCount;
          s.lastTrick = { no: s.trickNo + 1, winner: w, cards: s.trick.slice(), bonus: 5 * spCount };
          s.trick = [];
          s.trickNo++;
          s.turn = w;
          s.leader = w;
          pushLog(s, '🏁 ' + s.names[w] + ' 트릭 획득 (' + s.tricks[w] + ')' + (spCount ? ' · 특수카드 보너스 +' + (5 * spCount) : ''));
          if (s.trickNo >= s.handSize) scoreRound(s, r);
        } else {
          s.turn = (seat + 1) % s.n;
        }
      } else {
        return err(state, '알 수 없는 단계입니다');
      }
      s.seq = (state.seq || 0) + 1;
      return okState(s);
    }

    function projectForPlayer(state, seat) {
      if (!state) return null;
      var s = clone(state), i;
      var viewer = (typeof seat === 'number' && seat >= 0 && seat < s.n) ? seat : -1;
      var counts = [];
      for (i = 0; i < s.n; i++) counts.push((s.hands[i] || []).length);
      for (i = 0; i < s.n; i++) if (i !== viewer) s.hands[i] = [];
      if (s.phase === 'bid') {
        for (i = 0; i < s.n; i++) if (i !== viewer) s.bids[i] = -1;
      }
      s.handCounts = counts;
      s.deck = [];
      s.viewer = viewer;
      return s;
    }

    function normalize(state) {
      if (!state) return state;
      var s = clone(state), i;
      var n = commonCore(s, 'skullking', 2, 6);
      s.mode = s.mode === 'classic' ? 'classic' : 'speed';
      s.phase = (typeof s.phase === 'string' && s.phase) ? s.phase : 'bid';
      if (['bid', 'play', 'over'].indexOf(s.phase) < 0) s.phase = 'bid';
      s.round = fixInt(s.round, 0);
      s.maxRounds = fixInt(s.maxRounds, s.mode === 'classic' ? 10 : 5);
      if (s.maxRounds < 1) s.maxRounds = s.mode === 'classic' ? 10 : 5;
      s.handSize = fixInt(s.handSize, s.round || 1);
      if (s.handSize < 1) s.handSize = 1;
      s.hands = fixArr(s.hands, n, null);
      for (i = 0; i < n; i++) s.hands[i] = sortedNumCards(s.hands[i]);
      s.deck = numCards(s.deck);
      s.bids = fixIntArr(s.bids, n, -1);
      s.tricks = fixIntArr(s.tricks, n, 0);
      s.bonus = fixIntArr(s.bonus, n, 0);
      s.scores = fixIntArr(s.scores, n, 0);
      var tr = toArr(s.trick, null), trick = [];
      for (i = 0; i < tr.length; i++) {
        var t = tr[i];
        if (t && typeof t === 'object') trick.push({ seat: fixInt(t.seat, -1), card: fixInt(t.card, -1) });
        else trick.push({ seat: -1, card: -1 });
      }
      s.trick = trick;
      s.trickNo = fixInt(s.trickNo, 0);
      s.leader = fixInt(s.leader, 0);
      s.turn = fixInt(s.turn, -1);
      var lt = objOrNull(s.lastTrick);
      if (lt) {
        lt.no = fixInt(lt.no, 0); lt.winner = fixInt(lt.winner, -1); lt.bonus = fixInt(lt.bonus, 0);
        var ltc = toArr(lt.cards, null), out = [];
        for (i = 0; i < ltc.length; i++) if (ltc[i] && typeof ltc[i] === 'object') out.push({ seat: fixInt(ltc[i].seat, -1), card: fixInt(ltc[i].card, -1) });
        lt.cards = out; s.lastTrick = lt;
      } else s.lastTrick = null;
      var lr = objOrNull(s.lastRound);
      if (lr) {
        lr.round = fixInt(lr.round, 0);
        lr.bids = fixIntArr(lr.bids, n, -1);
        lr.tricks = fixIntArr(lr.tricks, n, 0);
        lr.bonus = fixIntArr(lr.bonus, n, 0);
        lr.pts = fixIntArr(lr.pts, n, 0);
        lr.scores = fixIntArr(lr.scores, n, 0);
        s.lastRound = lr;
      } else s.lastRound = null;
      var rs = objOrNull(s.result);
      if (rs) {
        rs.winners = toArr(rs.winners, 0).filter(function (x) { return typeof x === 'number'; });
        rs.scores = fixIntArr(rs.scores, n, 0);
        s.result = rs;
      } else s.result = null;
      return s;
    }

    function botBid(s, seat) {
      var hand = s.hands[seat], sc = 0;
      for (var i = 0; i < hand.length; i++) {
        var c = hand[i], k = skKind(c);
        if (k === 'num') {
          var su = skSuit(c), rk = skRank(c);
          if (su === 4) sc += 0.85 + rk * 0.04;
          else if (rk >= 9) sc += 0.6;
          else if (rk >= 6) sc += 0.3;
          else sc += 0.08;
        } else if (k === 'mermaid') sc += 0.8;
        else if (k === 'pirate') sc += 0.9;
        else if (k === 'skullking') sc += 1.1;
      }
      var b = Math.round(sc);
      if (b < 0) b = 0;
      if (b > s.handSize) b = s.handSize;
      return b;
    }

    function dumpOrder(c) {
      var k = skKind(c);
      if (k === 'escape') return 0.1;
      if (k === 'num') return skSuit(c) === 4 ? 20 + skRank(c) : skRank(c);
      return 40;
    }

    function nextBotAction(state, seat, rng) {
      var s = state;
      if (!s || s.over) return null;
      if (typeof seat !== 'number' || seat < 0 || seat >= s.n) return null;
      if (s.phase === 'bid') {
        if (s.bids[seat] !== -1) return null;
        return { type: 'bid', bid: botBid(s, seat) };
      }
      if (s.phase === 'play') {
        if (s.turn !== seat) return null;
        var hand = s.hands[seat];
        if (!hand.length) return null;
        var need = s.bids[seat] - s.tricks[seat];
        var card = -1, i;
        if (need > 0) {
          var winCards = [];
          for (i = 0; i < hand.length; i++) {
            var c = hand[i];
            var tr2 = s.trick.concat([{ seat: seat, card: c }]);
            if (skullWinnerOf(tr2) === seat) winCards.push(c);
          }
          if (winCards.length) {
            winCards.sort(function (a, b) { return dumpOrder(a) - dumpOrder(b); });
            card = winCards[0];
          }
        }
        if (card < 0) {
          var sorted = hand.slice().sort(function (a, b) { return dumpOrder(a) - dumpOrder(b); });
          card = sorted[0];
        }
        return { type: 'play', card: card };
      }
      return null;
    }

    function renderView(state, seat) {
      var p = projectForPlayer(state, seat);
      if (!p) return null;
      var text;
      if (p.over) text = (p.result && p.result.reason) || '게임 종료';
      else if (p.phase === 'bid') text = p.bids[seat] !== -1 ? '비드 완료 — 다른 사람을 기다리는 중' : '이번 라운드 ' + p.handSize + '장 — 비드를 정하세요 (0~' + p.handSize + ')';
      else text = (p.turn === seat ? '내 차례 — 카드를 내세요' : (p.names[p.turn] || '?') + ' 차례') + ' · ' + p.round + '라운드 · 비드 ' + p.bids[seat] + ' / 트릭 ' + p.tricks[seat];
      return mkResultView(p, text);
    }

    function createState(players, setup, rng) {
      setup = normSetup(setup);
      var mode = modeOf(setup);
      var np = normPlayers(players, 2, 6);
      var r = rngOf(rng);
      var s = {
        game: 'skullking', mode: mode, n: np.n, names: np.names, isBot: np.isBot,
        phase: 'bid', round: 0, maxRounds: mode === 'classic' ? 10 : 5, handSize: 1,
        hands: [], deck: [], bids: [], tricks: [], bonus: [], scores: [],
        trick: [], trickNo: 0, leader: 0, turn: -1,
        lastTrick: null, lastRound: null, result: null,
        over: false, seq: 0, log: []
      };
      for (var i = 0; i < np.n; i++) s.hands.push([]);
      s.bids = fillInt(np.n, -1);
      s.tricks = fillInt(np.n, 0);
      s.bonus = fillInt(np.n, 0);
      s.scores = fillInt(np.n, 0);
      pushLog(s, '🏴‍☠️ 스컬킹 — ' + np.n + '인 · ' + (mode === 'classic' ? '클래식(10라운드)' : '스피드(5라운드)'));
      startRound(s, r);
      return s;
    }

    return {
      key: 'skullking', createState: createState, applyAction: applyAction, projectForPlayer: projectForPlayer,
      normalize: normalize, nextBotAction: nextBotAction, renderView: renderView,
      onAction: function (state, seat, action, rng) { return applyAction(state, seat, action, rng); },
      kindOf: skKind, label: skLabel, winnerOf: skullWinnerOf
    };
  })();
  SkullKing.meta = {
    key: 'skullking', name: '스컬킹', emoji: '🏴‍☠️', genre: 'strategy', genreName: '카드·트릭',
    minP: 2, maxP: 6, bots: true, botTarget: 3, minutes: 20, isNew: true,
    desc: '2~6인 · 라운드 1~10장 · 동시 비드 · 검정 트럼프 · 탈출·인어·해적·스컬킹 상성 · 정확한 비드 점수',
    intro: '매 라운드 정확히 몇 트릭을 먹을지 비드하세요. 인어·해적·스컬킹은 서로 물고 물리는 상성! 비드를 맞히면 보너스까지.',
    tags: ['스컬킹', 'skullking', '트릭', '트릭테이킹', '비드', '해적', '인어', '카드', '2~6인'],
    modes: {
      speed: { name: '⚡ 스피드', desc: '5라운드 (1~5장)' },
      classic: { name: '👑 클래식', desc: '10라운드 (1~10장)' }
    }
  };
  SkullKing.modes = SkullKing.meta.modes;

  /* =====================================================================
     6. 캐나스타 (canasta) — 2덱 압축 · 2인 또는 4인 2:2
     ---------------------------------------------------------------------
     카드 인코딩: 0~107 = 2덱 (id % 52), 104·105 = 조커
     phase: 'draw' → 'act' → 버리기 → 다음 사람 'draw' … / 'over'
     액션:  { type:'draw' }
            { type:'meld', groups:[[c,c,c],...] } 또는 { type:'meld', cards:[...] }
            { type:'add', card, meld:<melds 인덱스> }
            { type:'discard', card }
     압축 규칙:
       · 같은 숫자 + 와일드(2·조커)로 멜드. 자연 카드 최소 2장 · 와일드 최대 3장 · 3~7장
       · 3은 멜드 불가. 빨강 3(3♥·3♦)은 라운드 종료 시 팀 손패에 있으면 장당 +100 (4장=+800)
       · 7장 = 캐나스타: 자연(와일드 0) +500 / 혼합 +300. 완성되면 그 멜드는 닫힘
       · 팀 첫 오픈: 이번 턴에 내려놓는 멜드 합계 점수가 최소 오픈 점수 이상이어야 함
           ⚡ 스피드 = 1,500점 목표 · 최소 오픈 50점 고정
           👑 클래식 = 5,000점 목표 · 점수대별 최소 오픈(50 / 90 / 120)
       · 손패 0 + 팀 캐나스타 보유 = 털기(라운드 종료). 덱 소진 또는 라운드 상한(스피드 8·클래식 15) 시에도 정산
       · 라운드 점수 = 팀 멜드 카드 점수 합 + 캐나스타 보너스 + 빨강 3 보너스 (손패 감점 없음)
       · 카드 점수: 2·A=20, 8~K=10, 3~7=5, 조커=50
     ===================================================================== */
  var Canasta = (function () {
    var DECK = [];
    for (var _k = 0; _k < 106; _k++) DECK.push(_k);   /* 0~103 = 2덱, 104·105 = 조커 */
    var MAX_HAND = 11;

    function canBase(id) { return id < 104 ? (id % 52) : -1; }
    function canRank(id) { var b = canBase(id); return b < 0 ? -1 : (b >> 2); }   /* -1 조커, 0=2 … 12=A */
    function canIsWild(id) { if (id >= 104) return true; return canRank(id) === 0; } /* 2 · 조커 */
    function canIsRed3(id) {
      var b = canBase(id);
      if (b < 0) return false;
      var r = b >> 2, s = b & 3;
      return r === 1 && (s === 1 || s === 2);   /* 3♥ · 3♦ */
    }
    function canValue(id) {
      if (id >= 104) return 50;
      var r = canBase(id) >> 2;
      if (r === 0) return 20;          /* 2 */
      if (r === 1) return 5;           /* 3 */
      if (r <= 5) return 5;            /* 4~7 */
      if (r <= 11) return 10;          /* 8~K */
      return 20;                       /* A */
    }
    function canLabel(id) {
      if (id >= 104) return '🃏조커';
      return RANKS[canBase(id) >> 2] + SUITS[canBase(id) & 3];
    }
    function canText(cards) { return (cards || []).map(canLabel).join(' '); }

    function teamOfSeat(seat) { return seat % 2; }
    function seatsOfTeam(s, team) {
      var a = [];
      for (var i = 0; i < s.n; i++) if (i % 2 === team) a.push(i);
      return a;
    }
    function teamHasCanasta(s, team) {
      for (var i = 0; i < s.melds.length; i++) {
        if (s.melds[i].team === team && s.melds[i].cards.length === 7) return true;
      }
      return false;
    }
    function minOpenOf(s, team) {
      if (s.mode !== 'classic') return 50;
      var sc = s.teamScores[team] || 0;
      if (sc < 1500) return 50;
      if (sc < 3000) return 90;
      return 120;
    }
    function wildCount(cards) { var c = 0; for (var i = 0; i < cards.length; i++) if (canIsWild(cards[i])) c++; return c; }
    function natCount(cards) { return cards.length - wildCount(cards); }

    function startRound(s, r) {
      s.round = (s.round || 0) + 1;
      var deck = shuffle(DECK, r);
      for (var i = 0; i < s.n; i++) {
        var h = [];
        for (var k = 0; k < MAX_HAND; k++) h.push(deck.pop());
        h.sort(function (a, b) { return a - b; });
        s.hands[i] = h;
      }
      s.deck = deck;
      s.discard = [deck.pop()];
      s.melds = [];
      s.opened = [false, false];
      s.turn = (s.round - 1) % s.n;
      s.phase = 'draw';
      s.turns = 0;
      pushLog(s, '🃏 캐나스타 ' + s.round + '라운드 — ' + s.n + '인 · ' + s.names[s.turn] + ' 선');
    }

    function finishGame(s) {
      s.over = true; s.phase = 'over'; s.turn = -1;
      var a = s.teamScores[0], b = s.teamScores[1];
      var winTeams = a === b ? [0, 1] : (a > b ? [0] : [1]);
      s.result = {
        winningTeams: winTeams, teamScores: s.teamScores.slice(),
        reason: (winTeams.length === 2 ? '무승부' : (winTeams[0] === 0 ? '0팀' : '1팀') + ' 승리') + ' (' + a + ' : ' + b + ')'
      };
      pushLog(s, '🏆 ' + s.result.reason);
    }

    function endRound(s, outSeat, rng) {
      var teamRound = [0, 0], t, i, k;
      for (t = 0; t < 2; t++) {
        var meldPts = 0, canBonus = 0;
        for (i = 0; i < s.melds.length; i++) {
          var m = s.melds[i];
          if (m.team !== t) continue;
          for (k = 0; k < m.cards.length; k++) meldPts += canValue(m.cards[k]);
          if (m.cards.length === 7) canBonus += (wildCount(m.cards) === 0 ? 500 : 300);
        }
        var reds = 0, seats = seatsOfTeam(s, t);
        for (k = 0; k < seats.length; k++) {
          var h = s.hands[seats[k]];
          for (var q = 0; q < h.length; q++) if (canIsRed3(h[q])) reds++;
        }
        var redBonus = reds === 4 ? 800 : reds * 100;
        teamRound[t] = meldPts + canBonus + redBonus;
        s.teamScores[t] += teamRound[t];
      }
      s.lastRound = { round: s.round, outSeat: outSeat, teamRound: teamRound, teamScores: s.teamScores.slice() };
      pushLog(s, '📊 ' + s.round + '라운드 정산 — ' + (outSeat >= 0 ? s.names[outSeat] + ' 털기! ' : '덱 소진 · ') + '팀점수 +' + teamRound[0] + ' / +' + teamRound[1] + ' → ' + s.teamScores[0] + ' : ' + s.teamScores[1]);
      var target = s.target;
      if (s.teamScores[0] >= target || s.teamScores[1] >= target || s.round >= s.maxRounds) { finishGame(s); return; }
      startRound(s, rng);
    }

    function parseGroup(group, handSet) {
      if (!Array.isArray(group)) return { error: '멜드는 카드 배열이어야 합니다' };
      var cards = [], seen = {}, i;
      for (i = 0; i < group.length; i++) {
        var c = Number(group[i]);
        if (!isFinite(c) || handSet[c] === undefined) return { error: '손에 없는 카드입니다' };
        if (seen[c]) return { error: '같은 카드를 두 번 쓸 수 없습니다' };
        seen[c] = true; cards.push(c);
      }
      if (cards.length < 3) return { error: '멜드는 최소 3장이어야 합니다' };
      if (cards.length > 7) return { error: '멜드는 최대 7장입니다' };
      var rank = -1, nat = 0, wild = 0;
      for (i = 0; i < cards.length; i++) {
        var c2 = cards[i];
        if (canIsWild(c2)) { wild++; continue; }
        var r = canRank(c2);
        if (r <= 1) return { error: '2(와일드)와 3은 멜드에 넣을 수 없습니다' };
        if (rank < 0) rank = r;
        else if (r !== rank) return { error: '멜드의 숫자가 섞여 있습니다' };
        nat++;
      }
      if (nat < 2) return { error: '자연 카드가 최소 2장 필요합니다' };
      if (wild > 3) return { error: '와일드는 멜드당 최대 3장입니다' };
      var v = 0; for (i = 0; i < cards.length; i++) v += canValue(cards[i]);
      return { rank: rank, cards: cards, wild: wild, nat: nat, value: v };
    }

    function applyAction(state, seat, action, rng) {
      var r = rngOf(rng);
      if (!state) return err(state, '상태가 없습니다');
      var s = clone(state);
      if (s.over) return err(state, '게임이 끝났습니다');
      if (!action || typeof action !== 'object') return err(state, '액션이 없습니다');
      if (typeof seat !== 'number' || seat < 0 || seat >= s.n) return err(state, '좌석이 올바르지 않습니다');
      var i, k, team = teamOfSeat(seat);

      if (s.phase === 'draw') {
        if (seat !== s.turn) return err(state, '지금은 ' + (s.names[s.turn] || '?') + ' 차례입니다');
        if (action.type !== 'draw') return err(state, '먼저 카드를 뽑으세요 (draw)');
        if (!s.deck.length) {
          endRound(s, -1, r);
          s.seq = (state.seq || 0) + 1;
          return okState(s);
        }
        var drawn = s.deck.pop();
        s.hands[seat].push(drawn);
        s.hands[seat].sort(function (a, b) { return a - b; });
        s.phase = 'act';
        pushLog(s, '🫳 ' + s.names[seat] + ' 카드 뽑음');
      } else if (s.phase === 'act') {
        if (seat !== s.turn) return err(state, '지금은 ' + (s.names[s.turn] || '?') + ' 차례입니다');
        if (action.type === 'meld') {
          var groups = null;
          if (Array.isArray(action.groups)) groups = action.groups;
          else if (Array.isArray(action.cards)) groups = [action.cards];
          if (!groups || !groups.length) return err(state, '내려놓을 멜드가 없습니다');
          var hand = s.hands[seat], handSet = {}, used = {}, parsed = [], totalVal = 0;
          for (i = 0; i < hand.length; i++) handSet[hand[i]] = true;
          for (i = 0; i < groups.length; i++) {
            var pg = parseGroup(groups[i], handSet);
            if (pg.error) return err(state, pg.error);
            for (k = 0; k < pg.cards.length; k++) {
              if (used[pg.cards[k]]) return err(state, '같은 카드를 두 번 쓸 수 없습니다');
              used[pg.cards[k]] = true;
            }
            totalVal += pg.value;
            parsed.push(pg);
          }
          if (!s.opened[team] && totalVal < minOpenOf(s, team)) {
            return err(state, '첫 오픈은 ' + minOpenOf(s, team) + '점 이상이어야 합니다 (현재 ' + totalVal + '점)');
          }
          /* 털기 조건: 손이 비면 팀 캐나스타가 있어야 함 */
          var remaining = hand.length;
          for (i = 0; i < parsed.length; i++) remaining -= parsed[i].cards.length;
          if (remaining === 0) {
            var willCanasta = teamHasCanasta(s, team);
            for (i = 0; i < parsed.length; i++) if (parsed[i].cards.length === 7) willCanasta = true;
            if (!willCanasta) return err(state, '캐나스타 없이 손패를 다 털 수 없습니다');
          }
          for (i = 0; i < parsed.length; i++) {
            for (k = 0; k < parsed[i].cards.length; k++) removeOne(s.hands[seat], parsed[i].cards[k]);
            s.melds.push({ team: team, rank: parsed[i].rank, cards: parsed[i].cards });
            pushLog(s, '📤 ' + s.names[seat] + ' 멜드: ' + canText(parsed[i].cards) + (parsed[i].cards.length === 7 ? (parsed[i].wild === 0 ? ' — 자연 캐나스타!' : ' — 혼합 캐나스타!') : ''));
          }
          s.opened[team] = true;
          if (s.hands[seat].length === 0 && teamHasCanasta(s, team)) endRound(s, seat, r);
        } else if (action.type === 'add') {
          var ac = Number(action.card);
          var mi = Number(action.meld);
          if (!isFinite(ac) || s.hands[seat].indexOf(ac) < 0) return err(state, '손에 없는 카드입니다');
          if (!isFinite(mi) || mi < 0 || mi >= s.melds.length) return err(state, '붙일 멜드를 찾을 수 없습니다');
          var mdl = s.melds[mi];
          if (mdl.team !== team) return err(state, '우리 팀 멜드에만 붙일 수 있습니다');
          if (mdl.cards.length >= 7) return err(state, '이미 7장 캐나스타입니다');
          if (canIsWild(ac)) {
            if (wildCount(mdl.cards) >= 3) return err(state, '와일드는 멜드당 최대 3장입니다');
          } else {
            var rr = canRank(ac);
            if (rr <= 1) return err(state, '3은 멜드에 붙일 수 없습니다');
            if (rr !== mdl.rank) return err(state, '같은 숫자만 붙일 수 있습니다');
          }
          var newLen = mdl.cards.length + 1;
          if (s.hands[seat].length === 1 && newLen < 7 && !teamHasCanasta(s, team)) {
            return err(state, '캐나스타 없이 손패를 다 털 수 없습니다');
          }
          removeOne(s.hands[seat], ac);
          mdl.cards.push(ac);
          pushLog(s, '📎 ' + s.names[seat] + ' 붙이기: ' + canLabel(ac) + (newLen === 7 ? (wildCount(mdl.cards) === 0 ? ' — 자연 캐나스타!' : ' — 혼합 캐나스타!') : ''));
          if (s.hands[seat].length === 0 && teamHasCanasta(s, team)) endRound(s, seat, r);
        } else if (action.type === 'discard') {
          var dc = Number(action.card);
          if (!isFinite(dc) || s.hands[seat].indexOf(dc) < 0) return err(state, '손에 없는 카드입니다');
          removeOne(s.hands[seat], dc);
          s.discard.push(dc);
          pushLog(s, '🗑️ ' + s.names[seat] + ' 버림: ' + canLabel(dc));
          if (s.hands[seat].length === 0 && teamHasCanasta(s, team)) {
            endRound(s, seat, r);
          } else {
            s.turn = (s.turn + 1) % s.n;
            s.phase = 'draw';
            s.turns++;
            if (s.turns >= 260) endRound(s, -1, r);
          }
        } else {
          return err(state, '멜드(meld) · 붙이기(add) · 버리기(discard)만 가능합니다');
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
      var counts = [], i;
      for (i = 0; i < s.n; i++) counts.push((s.hands[i] || []).length);
      for (i = 0; i < s.n; i++) if (i !== viewer) s.hands[i] = [];
      s.handCounts = counts;
      s.deck = [];
      s.deckCount = (state.deck || []).length;
      s.viewer = viewer;
      s.myTeam = viewer >= 0 ? (viewer % 2) : -1;
      if (s.myTeam >= 0) s.minOpen = minOpenOf(state, s.myTeam);
      return s;
    }

    function normalize(state) {
      if (!state) return state;
      var s = clone(state), i;
      var n = commonCore(s, 'canasta', 2, 4);
      if (n === 3) n = 2;
      if (n !== 4) n = 2;
      s.n = n;
      s.names = fixNames(s.names, n);
      s.isBot = fixBoolArr(s.isBot, n, false);
      s.mode = s.mode === 'classic' ? 'classic' : 'speed';
      s.phase = (typeof s.phase === 'string' && s.phase) ? s.phase : 'draw';
      if (['draw', 'act', 'over'].indexOf(s.phase) < 0) s.phase = 'draw';
      s.target = fixInt(s.target, s.mode === 'classic' ? 5000 : 1500);
      if (s.target < 1) s.target = s.mode === 'classic' ? 5000 : 1500;
      s.maxRounds = fixInt(s.maxRounds, s.mode === 'classic' ? 15 : 8);
      if (s.maxRounds < 1) s.maxRounds = s.mode === 'classic' ? 15 : 8;
      s.round = fixInt(s.round, 0);
      s.turns = fixInt(s.turns, 0);
      s.hands = fixArr(s.hands, n, null);
      for (i = 0; i < n; i++) s.hands[i] = sortedNumCards(s.hands[i]);
      s.deck = numCards(s.deck);
      s.discard = numCards(s.discard);
      var ml = toArr(s.melds, null), melds = [];
      for (i = 0; i < ml.length; i++) {
        var m = ml[i];
        if (m && typeof m === 'object') {
          var cards = sortedNumCards(m.cards);
          var rank = fixInt(m.rank, -1);
          if (rank < 0 && cards.length) {
            for (var q = 0; q < cards.length; q++) if (!canIsWild(cards[q])) { rank = canRank(cards[q]); break; }
          }
          melds.push({ team: fixInt(m.team, 0) === 0 ? 0 : 1, rank: rank, cards: cards });
        } else {
          melds.push({ team: 0, rank: -1, cards: [] });
        }
      }
      s.melds = melds;
      s.opened = fixBoolArr(s.opened, 2, false);
      s.teamScores = fixIntArr(s.teamScores, 2, 0);
      s.turn = fixInt(s.turn, 0);
      var lr = objOrNull(s.lastRound);
      if (lr) {
        lr.round = fixInt(lr.round, 0);
        lr.outSeat = fixInt(lr.outSeat, -1);
        lr.teamRound = fixIntArr(lr.teamRound, 2, 0);
        lr.teamScores = fixIntArr(lr.teamScores, 2, 0);
        s.lastRound = lr;
      } else s.lastRound = null;
      var rs = objOrNull(s.result);
      if (rs) {
        rs.winningTeams = toArr(rs.winningTeams, 0).filter(function (x) { return typeof x === 'number'; });
        rs.teamScores = fixIntArr(rs.teamScores, 2, 0);
        s.result = rs;
      } else s.result = null;
      return s;
    }

    /* ---------- 봇 ---------- */
    function botGroups(s, seat) {
      var hand = s.hands[seat];
      var wilds = [], byRank = {}, i;
      for (i = 0; i < hand.length; i++) {
        var c = hand[i];
        if (canIsWild(c)) { wilds.push(c); continue; }
        var r = canRank(c);
        if (r <= 1) continue;
        if (!byRank[r]) byRank[r] = [];
        byRank[r].push(c);
      }
      var wildAvail = wilds.slice();
      var ranks = Object.keys(byRank).map(Number);
      ranks.sort(function (a, b) { return b - a; });
      var groups = [];
      for (i = 0; i < ranks.length; i++) {
        var rr = ranks[i], cards = byRank[rr];
        if (cards.length >= 7) { groups.push(cards.slice(0, 7)); continue; }
        if (cards.length >= 2) {
          var g = cards.slice();
          var canAdd = Math.min(3, 7 - g.length, wildAvail.length);
          var want = 0;
          if (g.length + canAdd >= 7) want = 7 - g.length;
          else if (g.length === 2 && canAdd >= 1) want = 1;
          for (var w = 0; w < want; w++) g.push(wildAvail.pop());
          if (g.length >= 3) groups.push(g);
        }
      }
      return groups;
    }

    function nextBotAction(state, seat, rng) {
      var s = state;
      if (!s || s.over) return null;
      if (typeof seat !== 'number' || seat < 0 || seat >= s.n) return null;
      if (s.turn !== seat) return null;
      var team = teamOfSeat(seat);
      if (s.phase === 'draw') return { type: 'draw' };
      if (s.phase === 'act') {
        var hand = s.hands[seat];
        if (!hand.length) return null;
        /* 1) 멜드 */
        var groups = botGroups(s, seat);
        if (groups.length) {
          var total = 0, i, k;
          for (i = 0; i < groups.length; i++) for (k = 0; k < groups[i].length; k++) total += canValue(groups[i][k]);
          if (s.opened[team] || total >= minOpenOf(s, team)) {
            /* 털기 조건 확인: 손이 비게 되면 캐나스타 필요 → 작은 그룹부터 덜어냄 */
            var gs = groups.slice();
            while (gs.length) {
              var cnt = 0, hasCan = teamHasCanasta(s, team);
              for (i = 0; i < gs.length; i++) { cnt += gs[i].length; if (gs[i].length === 7) hasCan = true; }
              if (hand.length - cnt === 0 && !hasCan) gs.pop();
              else break;
            }
            if (gs.length) {
              var okOpen = s.opened[team];
              if (!okOpen) {
                var tv = 0;
                for (i = 0; i < gs.length; i++) for (k = 0; k < gs[i].length; k++) tv += canValue(gs[i][k]);
                okOpen = tv >= minOpenOf(s, team);
              }
              if (okOpen) return { type: 'meld', groups: gs.map(function (g) { return g.slice(); }) };
            }
          }
        }
        /* 2-0) 6장 멜드에 와일드가 있으면 캐나스타 완성 위해 붙이기 */
        for (var m0 = 0; m0 < s.melds.length; m0++) {
          var md0 = s.melds[m0];
          if (md0.team !== team || md0.cards.length !== 6 || wildCount(md0.cards) >= 3) continue;
          for (i = 0; i < hand.length; i++) {
            if (!canIsWild(hand[i])) continue;
            if (hand.length === 1 && !teamHasCanasta(s, team)) continue;
            return { type: 'add', card: hand[i], meld: m0 };
          }
        }
        /* 2) 우리 팀 기존 멜드에 자연 카드 붙이기 */
        for (var m = 0; m < s.melds.length; m++) {
          var md = s.melds[m];
          if (md.team !== team || md.cards.length >= 7) continue;
          for (i = 0; i < hand.length; i++) {
            var hc = hand[i];
            if (canIsWild(hc)) continue;
            var hr = canRank(hc);
            if (hr <= 1 || hr !== md.rank) continue;
            if (hand.length === 1 && md.cards.length + 1 < 7 && !teamHasCanasta(s, team)) continue;
            return { type: 'add', card: hc, meld: m };
          }
        }
        /* 3) 버리기: 와일드·빨강 3은 아끼고, 점수 높고 짝 없는 카드부터 */
        var pool = hand.filter(function (c) { return !canIsWild(c) && !canIsRed3(c); });
        if (!pool.length) pool = hand.filter(function (c) { return !canIsRed3(c); });
        if (!pool.length) pool = hand.slice();
        var cnt2 = {};
        for (i = 0; i < hand.length; i++) { var r2 = canRank(hand[i]); cnt2[r2] = (cnt2[r2] || 0) + 1; }
        pool.sort(function (a, b) {
          var ra = canRank(a), rb = canRank(b);
          var sa = canValue(a) - ((cnt2[ra] || 1) >= 2 ? 30 : 0);
          var sb = canValue(b) - ((cnt2[rb] || 1) >= 2 ? 30 : 0);
          if (sb !== sa) return sb - sa;
          return b - a;
        });
        return { type: 'discard', card: pool[0] };
      }
      return null;
    }

    function renderView(state, seat) {
      var p = projectForPlayer(state, seat);
      if (!p) return null;
      var text;
      if (p.over) text = (p.result && p.result.reason) || '게임 종료';
      else if (p.turn !== seat) text = (p.names[p.turn] || '?') + ' 차례를 기다리는 중 · 팀 점수 ' + p.teamScores[0] + ' : ' + p.teamScores[1];
      else if (p.phase === 'draw') text = '카드를 뽑으세요 · 팀 점수 ' + p.teamScores[0] + ' : ' + p.teamScores[1];
      else text = '멜드·붙이기 후 버리세요' + (p.opened[p.myTeam] ? '' : ' (첫 오픈 ' + p.minOpen + '점 필요)');
      return mkResultView(p, text);
    }

    function createState(players, setup, rng) {
      setup = normSetup(setup);
      var mode = modeOf(setup);
      var np = normPlayers(players, 2, 4);
      var n = np.n >= 4 ? 4 : 2;
      var r = rngOf(rng);
      var s = {
        game: 'canasta', mode: mode, n: n,
        names: np.names.slice(0, n), isBot: np.isBot.slice(0, n),
        phase: 'draw', round: 0,
        target: mode === 'classic' ? 5000 : 1500,
        maxRounds: mode === 'classic' ? 15 : 8,
        hands: [], deck: [], discard: [], melds: [],
        opened: [false, false], teamScores: [0, 0],
        turn: 0, turns: 0,
        lastRound: null, result: null, over: false, seq: 0, log: []
      };
      for (var i = 0; i < n; i++) s.hands.push([]);
      pushLog(s, '🃏 캐나스타 — ' + n + '인 · ' + (mode === 'classic' ? '클래식(5,000점·단계별 오픈)' : '스피드(1,500점·오픈 50점)'));
      startRound(s, r);
      return s;
    }

    return {
      key: 'canasta', createState: createState, applyAction: applyAction, projectForPlayer: projectForPlayer,
      normalize: normalize, nextBotAction: nextBotAction, renderView: renderView,
      onAction: function (state, seat, action, rng) { return applyAction(state, seat, action, rng); },
      valueOf: canValue, label: canLabel, isWild: canIsWild, isRed3: canIsRed3, minOpenOf: minOpenOf
    };
  })();
  Canasta.meta = {
    key: 'canasta', name: '캐나스타', emoji: '🃏', genre: 'strategy', genreName: '카드·러미',
    minP: 2, maxP: 4, bots: true, botTarget: 2, minutes: 25, isNew: true,
    desc: '2인 또는 4인 2:2 · 2덱 · 7장 캐나스타(자연 +500/혼합 +300) · 와일드(2·조커) · 빨강 3 보너스 · 최소 오픈 점수',
    intro: '같은 숫자 7장을 모아 캐나스타를 완성하세요! 와일드(2·조커)를 활용하고 빨강 3은 보너스. 첫 오픈은 최소 점수를 넘겨야 합니다.',
    tags: ['캐나스타', 'canasta', '카드', '러미', '와일드', '조커', '캐나스타500', '2~4인'],
    modes: {
      speed: { name: '⚡ 스피드', desc: '1,500점 목표 · 최소 오픈 50점 고정' },
      classic: { name: '👑 클래식', desc: '5,000점 목표 · 점수대별 최소 오픈(50/90/120)' }
    }
  };
  Canasta.modes = Canasta.meta.modes;

  /* =====================================================================
     API 묶음 + BH_PLUGINS 등록
     ===================================================================== */
  var GAMES = { hearts: Hearts, spades: Spades, ginrummy: GinRummy, rummy: Rummy, skullking: SkullKing, canasta: Canasta };
  var META = {};
  for (var _m = 0; _m < LIST.length; _m++) META[LIST[_m]] = GAMES[LIST[_m]].meta;

  /* 래퍼: 각 플러그인의 createState 는 (players, setup, rng) 시그니처.
     플러그인 레지스트리 계약(cfg, rng)도 그대로 받도록 어댑터에서 흡수. */
  var PLUGINS = {};
  for (var _p = 0; _p < LIST.length; _p++) {
    var _key = LIST[_p];
    (function (key, eng) {
      PLUGINS[key] = {
        meta: eng.meta,
        modes: eng.modes,
        createState: function (a, b, c) {
          /* (players, setup, rng) 또는 레지스트리식 (cfg, rng) */
          if (typeof b === 'function' && c === undefined) {
            var cfg = a || {};
            var pl = [];
            if (Array.isArray(cfg.names) && cfg.names.length) {
              for (var i = 0; i < cfg.names.length; i++) pl.push({ name: cfg.names[i], isBot: !!(cfg.bots && cfg.bots[i]) });
            } else if (typeof cfg.players === 'number') pl = cfg.players;
            else if (Array.isArray(cfg.players)) pl = cfg.players;
            else pl = 4;
            var st = (cfg.gameMode || cfg.mode);
            var su = { mode: st };
            if (cfg.pass != null) su.pass = cfg.pass;
            return eng.createState(pl, su, b);
          }
          return eng.createState(a, b, c);
        },
        applyAction: eng.applyAction,
        projectForPlayer: eng.projectForPlayer,
        normalize: eng.normalize,
        nextBotAction: eng.nextBotAction,
        renderView: eng.renderView,
        onAction: eng.onAction
      };
    })(_key, GAMES[_key]);
  }

  var INTEGRATION_NOTES =
    'GAMES11 (6차C 독립 플러그인 모듈 · 트릭/러미 6종) 통합 메모\n' +
    '· 파일: public/games11_trump_trick.js (IIFE · window.BH_G11 · Node module.exports) — 공용 파일 무수정.\n' +
    '· 게임 6종: hearts(하트·4인·봇 자동 보충·botTarget 4) / spades(스페이드·4인 2:2 팀전·botTarget 4) /\n' +
    '  ginrummy(진 러미·2인·botTarget 2) / rummy(러미·2~4인·botTarget 2) /\n' +
    '  skullking(스컬킹·2~6인·botTarget 3) / canasta(캐나스타·2인 또는 4인 2:2·botTarget 2).\n' +
    '· 플러그인 계약: meta · modes · createState(players, setup, rng) · applyAction(state, seat, action, rng) → { ok, state, error? } ·\n' +
    '  projectForPlayer(state, seat) · normalize(state) · nextBotAction(state, seat, rng) · renderView(state, seat) · onAction(state, seat, action, rng).\n' +
    '· BH_PLUGINS 가 로드돼 있으면 로드 시 자동 등록한다(각 게임 key = hearts|spades|ginrummy|rummy|skullking|canasta).\n' +
    '· players = ["이름", ...] | [{name, isBot}] | 숫자(인원수). seat = players 인덱스(0..n-1). 관전자는 seat = -1.\n' +
    '  setup = { mode: "speed"|"classic", pass?: true } (hearts speed 패스 옵션).\n' +
    '· 상태는 전부 RTDB 안전 JSON(undefined/NaN/희소배열 없음). RTDB 왕복 뒤에는 반드시 normalize(state) 적용.\n' +
    '· 비밀 정보: hands(전 게임) · deck(전 게임) · passSel(하트 패스) · bids(스컬킹 비드 단계)는 projectForPlayer 가 마스킹.\n' +
    '· 봇: nextBotAction(state, seat, rng) 가 지금 행동할 좌석만 non-null 을 돌려준다.\n' +
    '  하트/스페이드/스컬킹은 동시 단계(패스·비드)에서 아직 안 낸 좌석만 non-null.\n' +
    '· 라운드/핸드 종료는 자동으로 다음 라운드로 넘어가며(별도 next 액션 불필요), 목표 점수 도달 시 over=true.\n' +
    '· 자세한 규칙·액션·한계는 notes/games11-trump-trick-integration.md 참고.';

  var API = {
    list: LIST.slice(),
    games: GAMES,
    hearts: Hearts, spades: Spades, ginrummy: GinRummy, rummy: Rummy, skullking: SkullKing, canasta: Canasta,
    plugins: PLUGINS,
    meta: META,
    metaList: LIST.map(function (k) { return META[k]; }),
    INTEGRATION_NOTES: INTEGRATION_NOTES,
    createState: function (key, players, setup, rng) {
      var e = GAMES[key];
      if (!e) throw new Error('BH_G11: unknown game ' + key);
      return e.createState(players, setup, rng);
    },
    applyAction: function (a, b, c, d, e) {
      if (typeof a === 'string') { var eng = GAMES[a]; return eng ? eng.applyAction(b, c, d, e) : { ok: false, state: b, error: 'unknown game ' + a }; }
      var k = a && a.game, eng2 = GAMES[k];
      return eng2 ? eng2.applyAction(a, b, c, d) : { ok: false, state: a, error: 'unknown game ' + k };
    },
    projectForPlayer: function (a, b, c) {
      if (typeof a === 'string') { var eng = GAMES[a]; return eng ? eng.projectForPlayer(b, c) : null; }
      var k = a && a.game, eng2 = GAMES[k];
      return eng2 ? eng2.projectForPlayer(a, b) : null;
    },
    normalize: function (a, b) {
      if (typeof a === 'string') { var eng = GAMES[a]; return eng ? eng.normalize(b) : b; }
      var k = a && a.game, eng2 = GAMES[k];
      return eng2 ? eng2.normalize(a) : a;
    },
    nextBotAction: function (a, b, c, d) {
      if (typeof a === 'string') { var eng = GAMES[a]; return eng ? eng.nextBotAction(b, c, d) : null; }
      var k = a && a.game, eng2 = GAMES[k];
      return eng2 ? eng2.nextBotAction(a, b, c) : null;
    },
    renderView: function (a, b, c) {
      if (typeof a === 'string') { var eng = GAMES[a]; return eng ? eng.renderView(b, c) : null; }
      var k = a && a.game, eng2 = GAMES[k];
      return eng2 ? eng2.renderView(a, b) : null;
    },
    onAction: function (a, b, c, d, e) {
      if (typeof a === 'string') { var eng = GAMES[a]; return eng ? eng.onAction(b, c, d, e) : { ok: false, state: c, error: 'unknown game ' + a }; }
      var k = a && a.game, eng2 = GAMES[k];
      return eng2 ? eng2.onAction(a, b, c, d) : { ok: false, state: a, error: 'unknown game ' + k };
    }
  };

  /* ---- BH_PLUGINS 자동 등록 (레지스트리가 있으면) ---- */
  if (root.BH_PLUGINS && typeof root.BH_PLUGINS.register === 'function') {
    for (var _r = 0; _r < LIST.length; _r++) {
      try { root.BH_PLUGINS.register(PLUGINS[LIST[_r]]); } catch (e) { /* 이미 등록됨 등 — 무시 */ }
    }
  }

  root.BH_G11 = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
