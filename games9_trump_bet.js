/* =====================================================================
   GAMES 9 — 6차A 신작 4종 독립 플러그인 모듈 (트럼프 · 베팅)
     sevenpoker (세븐 포커) · badugi (바둑이) · blackjack (블랙잭) · baccarat (바카라)

   ※ 공용 파일(index.html · app.js · protocol.js · catalog.js · modes.js ·
     transport.js · firebase-config.js)은 절대 건드리지 않는 "독립 모듈"이다.
     통합 담당이 아래 API를 그대로 연결한다.

   게임 4종 (전부 ⚡ 스피드 / 👑 클래식 2모드 · 봇 AI · 가상 칩 전용):
     1. sevenpoker  세븐 포커  2~6인  봇 지원(botTarget 4) · 9족보 · 사이드팟 · 상대 뒷면 카드 완전 마스킹
     2. badugi      바둑이    2~6인  봇 지원(botTarget 4) · 메이드/베이스/투베이스/탑 · 교환(드로우) · 완전 마스킹
     3. blackjack   블랙잭    1~6인  봇 지원(botTarget 4) · 딜러 AI · 히트/스탠드/더블/스플릿/보험 · 3:2
     4. baccarat    바카라    1~8인  봇 지원(botTarget 4) · 플레이어/뱅커/타이/페어 · 정통 드로잉 룰

   ※ 가상 칩 전용 — 실제 현금·도박 사이트 연동 없음.

   계약 (BH_PLUGINS 플러그인 7메서드 + 확장 2):
     meta · modes
     createState(players, setup, rng) -> state          — RTDB 안전 JSON
     applyAction(state, seat, action, rng) -> { ok, state, error? }
     projectForPlayer(state, seat) -> state             — 비밀 정보 완전 마스킹 사본
     normalize(state) -> state                          — RTDB null·빈배열 드롭 복구
     nextBotAction(state, seat, rng) -> action | null
     renderView(state, seat) -> view                    — UI 렌더용 뷰(투영 기반)
     onAction(state, seat, action) -> { ok, error, ... } — 상태 변경 없는 드라이런 검증

   players : 문자열 배열 | { name, isBot } 배열 | 숫자 | { players, names, bots }
   setup   : { mode: 'speed' | 'classic', ... }  (문자열 'speed'/'classic'도 허용)
   seat    : players 배열 인덱스 (0 ~ n-1). 관전자는 projectForPlayer(state, -1).

   노출:
     브라우저 window.BH_G9 / Node module.exports (같은 객체)
     BH_G9.sevenpoker / .badugi / .blackjack / .baccarat   (플러그인 객체 = 게임 엔진)
     BH_G9.games[key] · BH_G9.list · BH_G9.meta[key] · BH_G9.metaList
     BH_G9.createState(key, players, setup, rng) / applyAction / projectForPlayer /
           normalize / nextBotAction / renderView / onAction   (state-first 단축형 허용)
     BH_G9.helpers (평가기·룰 함수) · BH_G9.register() (BH_PLUGINS 자동 등록)
   ===================================================================== */
(function (root) {
  'use strict';

  var VERSION = 1;
  var LIST = ['sevenpoker', 'badugi', 'blackjack', 'baccarat'];

  /* =====================================================================
     0. 공용 유틸
     ===================================================================== */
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
  function fillInt(n, v) { var a = []; for (var i = 0; i < n; i++) a.push(v); return a; }
  function fillBool(n, v) { var a = []; for (var i = 0; i < n; i++) a.push(!!v); return a; }
  function sumArr(a) { var t = 0; for (var i = 0; i < (a || []).length; i++) { var v = Number(a[i]); if (isFinite(v)) t += v; } return t; }
  function pushLog(s, line) {
    if (!Array.isArray(s.log)) s.log = [];
    s.log.push(String(line));
    if (s.log.length > 80) s.log = s.log.slice(-80);
  }
  function err(state, msg) { return { ok: false, state: state, error: String(msg || '할 수 없는 행동입니다') }; }
  function okState(s) { return { ok: true, state: s }; }
  function numOr(v, d) {
    if (v === null || v === undefined || v === '' || typeof v === 'boolean') return d;
    var n = Number(v);
    return isFinite(n) ? n : d;
  }
  function intOr(v, d) { var n = numOr(v, d); return isFinite(n) ? Math.floor(n) : d; }
  function clampInt(v, lo, hi, d) { var n = intOr(v, d); if (n < lo) n = lo; if (n > hi) n = hi; return n; }

  function normSetup(setup) {
    if (typeof setup === 'string') return { mode: setup === 'classic' ? 'classic' : 'speed' };
    return (setup && typeof setup === 'object') ? setup : {};
  }
  function modeOf(setup) { return normSetup(setup).mode === 'classic' ? 'classic' : 'speed'; }

  /* createState(players, setup, rng) 인자 유연 처리 (rng가 2번째로 오는 호출도 허용) */
  function readArgs(players, setup, rng) {
    if (typeof setup === 'function' && rng == null) { rng = setup; setup = {}; }
    if (rng == null && typeof players === 'function') { rng = players; players = undefined; setup = {}; }
    return { players: players, setup: normSetup(setup), rng: rng };
  }

  function normPlayers(players, minN, maxN, setup) {
    setup = setup || {};
    var src = [], k, p;
    var botDefault = setup.bots === true;
    if (typeof players === 'number') {
      var cnt = Math.max(0, Math.floor(players));
      for (k = 0; k < cnt; k++) src.push({ name: null, isBot: botDefault });
    } else if (Array.isArray(players)) {
      for (k = 0; k < players.length; k++) {
        p = players[k];
        if (p == null) src.push({ name: null, isBot: botDefault });
        else if (typeof p === 'string') src.push({ name: p, isBot: botDefault });
        else if (typeof p === 'object') {
          var flag;
          if (p.isBot !== undefined) flag = !!p.isBot;
          else if (p.bot !== undefined) flag = !!p.bot;
          else if (p.isAI !== undefined) flag = !!p.isAI;
          else flag = botDefault;
          src.push({ name: p.name ? String(p.name) : null, isBot: flag });
        } else src.push({ name: null, isBot: botDefault });
      }
    } else if (players && typeof players === 'object' && players.players != null && isFinite(Number(players.players))) {
      var c2 = Math.max(0, Math.floor(Number(players.players)));
      for (k = 0; k < c2; k++) {
        var bf = Array.isArray(players.bots) ? !!players.bots[k] : (players.bots === true || botDefault);
        var nm = Array.isArray(players.names) ? players.names[k] : null;
        src.push({ name: nm ? String(nm) : null, isBot: bf });
      }
    }
    var n = src.length;
    if (n < minN) n = minN;
    if (n > maxN) n = maxN;
    var names = [], isBot = [];
    for (var j = 0; j < n; j++) {
      var q = src[j] || {};
      var nm2 = q.name;
      if (!nm2 && setup.names && setup.names[j]) nm2 = String(setup.names[j]);
      names.push(nm2 ? nm2 : (j === 0 ? '나' : '플레이어' + (j + 1)));
      isBot.push(!!q.isBot);
    }
    return { n: n, names: names, isBot: isBot };
  }

  /* -------- RTDB 복원 도우미: Firebase는 null/빈 배열/빈 객체를 지우고
     구멍 난 배열을 {"0":..,"2":..} 객체로 되돌린다. -------- */
  function toArr(v, fill) {
    var a, i;
    if (Array.isArray(v)) a = v.slice();
    else if (v && typeof v === 'object') {
      var ks = Object.keys(v).filter(function (k) { return /^\d+$/.test(k); });
      ks.sort(function (x, y) { return (+x) - (+y); });
      a = [];
      for (i = 0; i < ks.length; i++) a[+ks[i]] = v[ks[i]];
    } else a = [];
    for (i = 0; i < a.length; i++) if (a[i] === undefined) a[i] = (fill === undefined ? null : fill);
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
  function fixCommon(s, n, game, minN, maxN) {
    s.n = Math.max(minN, Math.min(maxN, Math.max(minN, intOr(s.n, minN))));
    n = s.n;
    s.game = game;
    s.names = fixNames(s.names, n);
    s.isBot = fixBoolArr(s.isBot, n, false);
    s.seq = intOr(s.seq, 0);
    s.over = !!s.over;
    s.log = toArr(s.log, '').map(function (x) { return String(x); });
    return n;
  }
  function fixCardArr(v) {
    var a = toArr(v, 0), out = [];
    for (var i = 0; i < a.length; i++) if (isCard(a[i])) out.push(a[i]);
    return out;
  }

  /* =====================================================================
     1. 카드 인코딩 · 평가기
        card = suit * 13 + (rank - 1)   ·   suit 0♠ 1♥ 2♦ 3♣   ·   rank A=1 … K=13
     ===================================================================== */
  var SUIT_CHARS = ['♠', '♥', '♦', '♣'];
  var RANK_NAMES = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

  function suitOf(c) { return Math.floor(c / 13); }
  function rankOf(c) { return (c % 13) + 1; }           /* A=1 … K=13 */
  function isCard(c) { return typeof c === 'number' && isFinite(c) && c >= 0 && c <= 51 && Math.floor(c) === c; }
  function cardLabel(c) { return isCard(c) ? (RANK_NAMES[c % 13] + SUIT_CHARS[Math.floor(c / 13)]) : '?'; }
  function cardsText(cards) {
    var out = [];
    for (var i = 0; i < (cards || []).length; i++) out.push(cardLabel(cards[i]));
    return out.join(' ');
  }
  function makeDeck(decks) {
    var d = [];
    for (var k = 0; k < decks; k++) for (var c = 0; c < 52; c++) d.push(c);
    return d;
  }

  /* ---------- 포커 5~7장 족보 (세븐 포커) — 9족보 + 베스트 5장 ---------- */
  var POKER_CATS = ['하이카드', '원페어', '투페어', '트리플', '스트레이트', '플러시', '풀하우스', '포카드', '스트레이트 플러시'];
  var P15 = [1, 15, 225, 3375, 50625, 759375];

  function evalPoker(input) {
    var cs = [], i;
    for (i = 0; i < (input || []).length; i++) if (isCard(input[i])) cs.push(input[i]);
    if (cs.length < 5) return { score: 0, cat: -1, name: '', ranks: [], best: [] };
    cs.sort(function (a, b) { return a - b; });

    var rc = [], suitRank = [[], [], [], []], r2;
    for (i = 0; i < 15; i++) rc.push(0);
    for (i = 0; i < cs.length; i++) {
      var rr = rankOf(cs[i]); if (rr === 1) rr = 14;
      rc[rr]++; suitRank[suitOf(cs[i])].push(rr);
    }
    function hasMap(arr) { var m = {}; for (var k = 0; k < arr.length; k++) m[arr[k]] = true; return m; }
    function straightHigh(hasFn) {
      for (var hi = 14; hi >= 5; hi--) {
        var ok = true;
        for (var k = 0; k < 5; k++) { var r = hi - k; if (r === 1) r = 14; if (!hasFn(r)) { ok = false; break; } }
        if (ok) return hi;
      }
      return 0;
    }
    function straightRanks(hi) {
      var out = [];
      for (var k = 0; k < 5; k++) { var r = hi - k; if (r === 1) r = 14; out.push(r); }
      return out;
    }
    var hasRc = function (r) { return rc[r] > 0; };

    var used = {};
    function takeRank(rank, cnt) {
      var out = [];
      for (var k = 0; k < cs.length && out.length < cnt; k++) {
        if (used[k]) continue;
        var x = rankOf(cs[k]); if (x === 1) x = 14;
        if (x === rank) { used[k] = true; out.push(cs[k]); }
      }
      return out;
    }
    function takeSuitRank(suit, rank) {
      for (var k = 0; k < cs.length; k++) {
        if (used[k]) continue;
        if (suitOf(cs[k]) !== suit) continue;
        var x = rankOf(cs[k]); if (x === 1) x = 14;
        if (x === rank) { used[k] = true; return cs[k]; }
      }
      return -1;
    }
    function mk(cat, kickers, best) {
      var score = cat * P15[5];
      for (var q = 0; q < 5; q++) score += (kickers[q] || 0) * P15[4 - q];
      return { score: score, cat: cat, name: POKER_CATS[cat], ranks: kickers.slice(), best: best || [] };
    }

    /* 1) 스트레이트 플러시 */
    var sfHi = 0, sfSuit = -1;
    for (i = 0; i < 4; i++) {
      if (suitRank[i].length >= 5) {
        var mm = hasMap(suitRank[i]);
        var h = straightHigh(function (r) { return !!mm[r]; });
        if (h > sfHi) { sfHi = h; sfSuit = i; }
      }
    }
    if (sfHi) {
      used = {};
      var sfr = straightRanks(sfHi), sfb = [];
      for (i = 0; i < sfr.length; i++) { var scf = takeSuitRank(sfSuit, sfr[i]); if (scf >= 0) sfb.push(scf); }
      var rsf = mk(8, [sfHi], sfb);
      if (sfHi === 14) rsf.name = '로열 플러시';
      return rsf;
    }

    /* 랭크 카운트 */
    var quad = 0, trips = [], pairs = [];
    for (r2 = 14; r2 >= 2; r2--) {
      if (rc[r2] === 4) quad = r2;
      else if (rc[r2] === 3) trips.push(r2);
      else if (rc[r2] === 2) pairs.push(r2);
    }

    /* 2) 포카드 */
    if (quad) {
      used = {};
      var qb = takeRank(quad, 4), qk = 0;
      for (r2 = 14; r2 >= 2; r2--) if (r2 !== quad && rc[r2] > 0) { qk = r2; break; }
      if (qk) qb = qb.concat(takeRank(qk, 1));
      return mk(7, [quad, qk], qb);
    }

    /* 3) 풀하우스 */
    if (trips.length && (trips.length >= 2 || pairs.length)) {
      used = {};
      var tRank = trips[0];
      var pRank = (trips.length >= 2) ? Math.max(trips[1], pairs[0] || 0) : pairs[0];
      var fhb = takeRank(tRank, 3).concat(takeRank(pRank, 2));
      return mk(6, [tRank, pRank], fhb);
    }

    /* 4) 플러시 */
    var flushSuit = -1;
    for (i = 0; i < 4; i++) if (suitRank[i].length >= 5) flushSuit = i;
    if (flushSuit >= 0) {
      used = {};
      var fr = suitRank[flushSuit].slice().sort(function (a, b) { return b - a; }).slice(0, 5);
      var flb = [];
      for (i = 0; i < fr.length; i++) { var fcc = takeSuitRank(flushSuit, fr[i]); if (fcc >= 0) flb.push(fcc); }
      return mk(5, fr, flb);
    }

    /* 5) 스트레이트 */
    var stHi = straightHigh(hasRc);
    if (stHi) {
      used = {};
      var str = straightRanks(stHi), stb = [];
      for (i = 0; i < str.length; i++) { var onc = takeRank(str[i], 1); if (onc.length) stb.push(onc[0]); }
      return mk(4, [stHi], stb);
    }

    /* 6) 트리플 */
    if (trips.length) {
      used = {};
      var trb = takeRank(trips[0], 3), tkk = [];
      for (r2 = 14; r2 >= 2 && tkk.length < 2; r2--) {
        if (rc[r2] > 0 && r2 !== trips[0]) { tkk.push(r2); trb = trb.concat(takeRank(r2, 1)); }
      }
      return mk(3, [trips[0]].concat(tkk), trb);
    }

    /* 7) 투페어 */
    if (pairs.length >= 2) {
      used = {};
      var hp = pairs[0], lp = pairs[1], k3 = 0;
      var tpb = takeRank(hp, 2).concat(takeRank(lp, 2));
      for (r2 = 14; r2 >= 2; r2--) if (rc[r2] > 0 && r2 !== hp && r2 !== lp) { k3 = r2; break; }
      if (k3) tpb = tpb.concat(takeRank(k3, 1));
      return mk(2, [hp, lp, k3], tpb);
    }

    /* 8) 원페어 */
    if (pairs.length) {
      used = {};
      var opb = takeRank(pairs[0], 2), okk = [];
      for (r2 = 14; r2 >= 2 && okk.length < 3; r2--) {
        if (rc[r2] > 0 && r2 !== pairs[0]) { okk.push(r2); opb = opb.concat(takeRank(r2, 1)); }
      }
      return mk(1, [pairs[0]].concat(okk), opb);
    }

    /* 9) 하이카드 */
    used = {};
    var top = [], hcb = [];
    for (r2 = 14; r2 >= 2 && top.length < 5; r2--) if (rc[r2] > 0) { top.push(r2); hcb = hcb.concat(takeRank(r2, 1)); }
    return mk(0, top, hcb);
  }

  /* ---------- 바둑이 4장 평가 — 메이드 > 베이스(3장) > 투베이스(2장) > 탑(1장), 낮을수록 강함 ---------- */
  var BADUGI_NAMES = { 4: '메이드', 3: '베이스', 2: '투베이스', 1: '탑' };
  function evalBadugi(input) {
    var cs = [], i;
    for (i = 0; i < (input || []).length; i++) if (isCard(input[i])) cs.push(input[i]);
    var n = cs.length, best = null;
    if (!n) return { score: 0, count: 0, value: 0, ranks: [], cards: [], name: '' };
    for (var mask = 1; mask < (1 << n); mask++) {
      var ranks = {}, suits = {}, chosen = [], ok = true;
      for (i = 0; i < n; i++) {
        if (!(mask & (1 << i))) continue;
        var r = rankOf(cs[i]), st = suitOf(cs[i]);
        if (ranks[r] || suits[st]) { ok = false; break; }
        ranks[r] = true; suits[st] = true; chosen.push(cs[i]);
      }
      if (!ok) continue;
      var k = chosen.length;
      chosen.sort(function (a, b) { return rankOf(b) - rankOf(a); });
      var v = 0;
      for (i = 0; i < 4; i++) v = v * 15 + (i < k ? rankOf(chosen[i]) : 0);
      var score = k * 1000000 - v;
      if (!best || score > best.score) {
        var txt = [], rk = [];
        for (i = 0; i < k; i++) { txt.push(RANK_NAMES[rankOf(chosen[i]) - 1]); rk.push(rankOf(chosen[i])); }
        best = { score: score, count: k, value: v, ranks: rk, cards: chosen.slice(), name: txt.join('-') + ' ' + BADUGI_NAMES[k] };
      }
    }
    return best || { score: 0, count: 0, value: 0, ranks: [], cards: [], name: '' };
  }

  /* =====================================================================
     2. 베팅 테이블 공용 엔진 (sevenpoker · badugi 공용)
     ===================================================================== */
  function T_canAct(s, i) { return !!(s.inHand[i] && !s.folded[i] && !s.allIn[i]); }
  function T_countCanAct(s) { var c = 0; for (var i = 0; i < s.n; i++) if (T_canAct(s, i)) c++; return c; }
  function T_liveCount(s) {
    var c = 0;
    for (var i = 0; i < s.n; i++) if (s.inHand[i] && !s.folded[i]) c++;
    return c;
  }
  function T_nextCanAct(s, from) {
    for (var k = 1; k <= s.n; k++) {
      var i = (from + k) % s.n;
      if (T_canAct(s, i) && (!s.hasActed[i] || s.bet[i] < s.currentBet)) return i;
    }
    return -1;
  }
  function T_firstCanAct(s, dealer) {
    for (var k = 1; k <= s.n; k++) {
      var i = (dealer + k) % s.n;
      if (T_canAct(s, i)) return i;
    }
    return -1;
  }
  function T_roundComplete(s) {
    if (T_countCanAct(s) === 0) return true;
    for (var i = 0; i < s.n; i++) {
      if (!T_canAct(s, i)) continue;
      if (!s.hasActed[i] || s.bet[i] !== s.currentBet) return false;
    }
    return true;
  }
  function T_resetBetting(s, base) {
    s.bet = fillInt(s.n, 0);
    s.hasActed = fillBool(s.n, false);
    s.currentBet = 0;
    s.raises = 0;
    s.minRaise = base;
  }

  /* 베팅 액션 1회 처리. 성공 시 null, 실패 시 에러 문자열 */
  function T_actBet(s, seat, action) {
    if (s.phase !== 'bet') return '지금은 베팅 단계가 아닙니다';
    if (s.turn !== seat) return '베팅 차례가 아닙니다';
    if (!s.inHand[seat] || s.folded[seat] || s.allIn[seat]) return '이 좌석은 베팅할 수 없습니다';
    var a = action || {};
    var type = String(a.type || '');
    var toCall = s.currentBet - s.bet[seat];
    var maxTo = s.bet[seat] + s.chips[seat];

    function pay(amt) {
      var p = Math.max(0, Math.min(Math.floor(amt), s.chips[seat]));
      s.chips[seat] -= p; s.bet[seat] += p; s.totalIn[seat] += p;
      if (s.chips[seat] === 0) s.allIn[seat] = true;
      return p;
    }

    if (type === 'fold') {
      s.folded[seat] = true; s.hasActed[seat] = true;
      pushLog(s, '🏳️ ' + s.names[seat] + ' 폴드');
    } else if (type === 'check') {
      if (toCall > 0) return '콜 금액(' + toCall + ')이 남아 체크할 수 없습니다';
      s.hasActed[seat] = true;
      pushLog(s, '✋ ' + s.names[seat] + ' 체크');
    } else if (type === 'call') {
      if (toCall <= 0) {
        s.hasActed[seat] = true;
        pushLog(s, '✋ ' + s.names[seat] + ' 체크');
      } else {
        var amt = pay(toCall);
        s.hasActed[seat] = true;
        pushLog(s, '📞 ' + s.names[seat] + ' 콜 ' + amt + (s.allIn[seat] ? ' (올인)' : ''));
      }
    } else if (type === 'raise' || type === 'bet') {
      if (s.raises >= s.maxRaises) return '이번 라운드 레이즈 한도(' + s.maxRaises + '회)를 모두 썼습니다';
      var target;
      if (a.to != null && isFinite(Number(a.to))) target = Math.floor(Number(a.to));
      else if (a.amount != null && isFinite(Number(a.amount))) target = s.currentBet + Math.floor(Number(a.amount));
      else target = s.currentBet + s.minRaise;
      if (target > maxTo) target = maxTo;
      if (target <= s.currentBet) {
        if (maxTo <= s.currentBet) return '레이즈할 칩이 부족합니다 (콜만 가능)';
        return '레이즈 금액은 현재 베팅(' + s.currentBet + ')보다 커야 합니다';
      }
      var minTarget = s.currentBet + s.minRaise;
      if (target < minTarget && target < maxTo) return '최소 레이즈 금액은 ' + minTarget + ' 이상입니다';
      var before = s.currentBet;
      pay(target - s.bet[seat]);
      if (s.bet[seat] > s.currentBet) {
        s.currentBet = s.bet[seat];
        var inc = s.currentBet - before;
        if (inc > s.minRaise) s.minRaise = inc;
        s.raises++;
      }
      s.hasActed[seat] = true;
      pushLog(s, '⬆️ ' + s.names[seat] + ' 레이즈 → ' + s.currentBet + (s.allIn[seat] ? ' (올인)' : ''));
    } else if (type === 'allin') {
      if (s.chips[seat] <= 0) return '올인할 칩이 없습니다';
      var before2 = s.currentBet;
      pay(s.chips[seat]);
      if (s.bet[seat] > s.currentBet) {
        s.currentBet = s.bet[seat];
        var inc2 = s.currentBet - before2;
        if (inc2 > s.minRaise) s.minRaise = inc2;
        s.raises++;
      }
      s.hasActed[seat] = true;
      pushLog(s, '💥 ' + s.names[seat] + ' 올인 ' + s.bet[seat]);
    } else {
      return '알 수 없는 베팅 액션입니다: ' + (type || '(없음)');
    }
    return null;
  }

  /* 사이드팟 계산 — totalIn(이번 핸드 총 투입) 기준 레이어 분해 */
  function T_computePots(s) {
    var rem = s.totalIn.slice();
    var pots = [], guard = 0, i;
    while (guard++ < 128) {
      var min = Infinity;
      for (i = 0; i < s.n; i++) if (rem[i] > 0 && rem[i] < min) min = rem[i];
      if (min === Infinity) break;
      var amt = 0, elig = [];
      for (i = 0; i < s.n; i++) {
        if (rem[i] > 0) {
          amt += min; rem[i] -= min;
          if (s.inHand[i] && !s.folded[i]) elig.push(i);
        }
      }
      if (!elig.length) {
        if (pots.length) pots[pots.length - 1].amount += amt;
        else pots.push({ amount: amt, eligible: [] });
      } else if (pots.length && pots[pots.length - 1].eligible.length === elig.length
                 && pots[pots.length - 1].eligible.join(',') === elig.join(',')) {
        pots[pots.length - 1].amount += amt;
      } else {
        pots.push({ amount: amt, eligible: elig });
      }
    }
    return pots;
  }

  /* 팟 분배 — scoreOf(seat) 높을수록 강함. 동점이면 균등 분배(나머지는 앞 좌석). */
  function T_distribute(s, pots, scoreOf) {
    var payout = fillInt(s.n, 0), info = [], i, p;
    for (p = 0; p < pots.length; p++) {
      var pot = pots[p];
      var elig = pot.eligible.slice();
      if (!elig.length) {
        for (i = 0; i < s.n; i++) if (s.inHand[i] && !s.folded[i]) elig.push(i);
      }
      if (!elig.length) elig = [0];
      var bestScore = null, winners = [];
      for (i = 0; i < elig.length; i++) {
        var sc = scoreOf(elig[i]);
        if (sc === null || sc === undefined) continue;
        if (bestScore === null || sc > bestScore) { bestScore = sc; winners = [elig[i]]; }
        else if (sc === bestScore) winners.push(elig[i]);
      }
      if (!winners.length) { winners = [elig[0]]; }
      winners.sort(function (a, b) { return a - b; });
      var share = Math.floor(pot.amount / winners.length);
      var remd = pot.amount - share * winners.length;
      for (i = 0; i < winners.length; i++) payout[winners[i]] += share + (i < remd ? 1 : 0);
      info.push({ amount: pot.amount, eligible: elig, winners: winners.slice() });
    }
    return { payout: payout, pots: info };
  }

  function uniqueSeats(arr) {
    var out = [], seen = {};
    for (var i = 0; i < arr.length; i++) { if (!seen[arr[i]]) { seen[arr[i]] = true; out.push(arr[i]); } }
    out.sort(function (a, b) { return a - b; });
    return out;
  }

  /* =====================================================================
     3. 세븐 포커 (sevenpoker) — 2~6인 · 봇 지원 · 가상 칩 전용
     ---------------------------------------------------------------------
     ⚡ 스피드  : 시작 칩 500 · 앤티 10 · 3장 다운 + 1장 오픈으로 시작 → 오픈 1장 더(총 5장)
                 베팅 2라운드(1차·최종) · 레이즈 최대 2회 · 최대 5핸드
     👑 클래식  : 시작 칩 1,000 · 앤티 20 · 3장 다운 + 1장 오픈 → 오픈 2장 + 마지막 다운 1장(정통 7장)
                 베팅 4라운드(1차~4차) · 레이즈 최대 3회 · 최대 7핸드 · 7장 중 베스트 5장 족보
     액션 : { type:'fold' } { type:'check' } { type:'call' } { type:'raise', to|amount } { type:'allin' }
            { type:'next' }  (phase 'handEnd' — 다음 핸드)
     phase: 'bet' → 'handEnd' → 'over'
     ===================================================================== */
  var SevenPoker = (function () {
    var KEY = 'sevenpoker';
    var CFG = {
      speed:   { chips: 500,  ante: 10, streets: 2, maxRaises: 2, maxHands: 5 },
      classic: { chips: 1000, ante: 20, streets: 4, maxRaises: 3, maxHands: 7 }
    };
    var DOWN = 3;

    function maskFor(mode, street) {
      var total = mode === 'classic' ? 4 : 2;
      var st = Math.max(1, Math.min(total, intOr(street, 1)));
      var m = [false, false, false, true];
      for (var k = 2; k <= st; k++) m.push(mode === 'classic' && k === 4 ? false : true);
      return m;
    }

    /* 내 카드만으로 보는 0~1 핸드 강도 (봇 판단용) */
    function strengthOf(cards) {
      var n = cards ? cards.length : 0;
      if (!n) return 0;
      if (n >= 5) {
        var ev = evalPoker(cards);
        var table = [0.12, 0.30, 0.48, 0.64, 0.74, 0.80, 0.89, 0.96, 0.99];
        var base = table[ev.cat] || 0.1;
        if (ev.cat === 0) base += ((ev.ranks[0] || 2) - 2) / 12 * 0.13;
        if (ev.cat === 1) base += ((ev.ranks[0] || 2) - 2) / 12 * 0.10;
        return Math.max(0, Math.min(1, base));
      }
      var rc = {}, sc = [0, 0, 0, 0], hi = 0, i;
      for (i = 0; i < n; i++) {
        var c = cards[i];
        if (!isCard(c)) continue;
        var rk = rankOf(c); if (rk === 1) rk = 14;
        rc[rk] = (rc[rk] || 0) + 1;
        sc[suitOf(c)]++;
        if (rk > hi) hi = rk;
      }
      var trip = 0, pair = 0;
      for (var key in rc) { if (rc[key] >= 3) trip++; else if (rc[key] === 2) pair++; }
      var maxSuit = Math.max(sc[0], sc[1], sc[2], sc[3]);
      var s = 0.06 + (hi / 14) * 0.10;
      if (trip) s += 0.34; else if (pair >= 2) s += 0.28; else if (pair === 1) s += 0.15;
      if (maxSuit >= 4) s += 0.28; else if (maxSuit === 3) s += 0.11;
      if (Object.keys(rc).length >= 4) s += 0.05;
      return Math.max(0, Math.min(0.95, s));
    }

    function finishGame(s) {
      var maxC = -1, champs = [], i;
      for (i = 0; i < s.n; i++) {
        if (s.chips[i] > maxC) { maxC = s.chips[i]; champs = [i]; }
        else if (s.chips[i] === maxC) champs.push(i);
      }
      s.over = true;
      s.phase = 'over';
      s.turn = -1;
      s.winnerSeat = champs.length === 1 ? champs[0] : -1;
      var names = [];
      for (i = 0; i < champs.length; i++) names.push(s.names[champs[i]]);
      s.result = {
        champions: champs,
        chips: s.chips.slice(),
        hands: s.handNo,
        text: '🏆 ' + names.join(', ') + ' 우승 — ' + maxC + '칩 (' + s.handNo + '핸드)'
      };
      pushLog(s, s.result.text);
    }

    function startHand(s, rng) {
      var r = rngOf(rng);
      var alive = [], i, k;
      for (i = 0; i < s.n; i++) if (s.chips[i] > 0) alive.push(i);
      if (alive.length < 2 || s.handNo >= s.maxHands) { finishGame(s); return; }
      s.handNo++;
      s.deck = shuffle(makeDeck(1), r);
      s.hands = [];
      for (i = 0; i < s.n; i++) s.hands.push([]);
      s.inHand = fillBool(s.n, false);
      s.folded = fillBool(s.n, false);
      s.allIn = fillBool(s.n, false);
      s.bet = fillInt(s.n, 0);
      s.totalIn = fillInt(s.n, 0);
      s.shown = [];
      s.pots = [];
      s.lastResult = null;
      var d = s.dealer;
      for (k = 1; k <= s.n; k++) { var dx = (s.dealer + k) % s.n; if (s.chips[dx] > 0) { d = dx; break; } }
      s.dealer = d;
      for (i = 0; i < s.n; i++) { if (s.chips[i] > 0) s.inHand[i] = true; else s.folded[i] = true; }
      for (i = 0; i < s.n; i++) {
        if (!s.inHand[i]) continue;
        var a = Math.min(s.ante, s.chips[i]);
        s.chips[i] -= a; s.totalIn[i] += a;
        if (s.chips[i] === 0) s.allIn[i] = true;
      }
      var order = [];
      for (k = 1; k <= s.n; k++) { var q = (s.dealer + k) % s.n; if (s.inHand[q]) order.push(q); }
      for (var c = 0; c < DOWN; c++) for (i = 0; i < order.length; i++) s.hands[order[i]].push(s.deck.pop());
      for (i = 0; i < order.length; i++) s.hands[order[i]].push(s.deck.pop());
      s.street = 1;
      s.phase = 'bet';
      s.currentBet = 0;
      s.raises = 0;
      s.minRaise = s.baseRaise;
      s.turn = -1;
      pushLog(s, '── ' + s.handNo + '번째 핸드 · 딜러 ' + s.names[s.dealer] + ' · 앤티 ' + s.ante + ' · 판돈 ' + sumArr(s.totalIn));
      var first = T_firstCanAct(s, s.dealer);
      if (first < 0 || T_countCanAct(s) < 2) afterBetRound(s, r);
      else s.turn = first;
    }

    function awardByFold(s) {
      var winner = -1, i;
      for (i = 0; i < s.n; i++) if (s.inHand[i] && !s.folded[i]) { winner = i; break; }
      var pot = sumArr(s.totalIn);
      s.shown = [];
      s.pots = [];
      if (winner >= 0) {
        s.chips[winner] += pot;
        s.pots = [{ amount: pot, eligible: [winner], winners: [winner] }];
        pushLog(s, '💰 ' + s.names[winner] + ' 팟 ' + pot + ' 획득 (모두 폴드)');
      }
      s.totalIn = fillInt(s.n, 0);
      s.bet = fillInt(s.n, 0);
      s.phase = 'handEnd';
      s.turn = -1;
      s.lastResult = {
        handNo: s.handNo, winners: winner >= 0 ? [winner] : [], pot: pot, byFold: true,
        pots: s.pots, shown: []
      };
      if (s.handNo >= s.maxHands || aliveCount(s) < 2) finishGame(s);
    }

    function aliveCount(s) {
      var c = 0;
      for (var i = 0; i < s.n; i++) if (s.chips[i] > 0) c++;
      return c;
    }

    function afterBetRound(s, rng) {
      var r = rngOf(rng), i, k;
      var guard = 0;
      while (guard++ < 8) {
        if (s.street >= s.totalStreets) { showdown(s, r); return; }
        s.street++;
        var isDown = (s.mode === 'classic' && s.street === 4);
        for (k = 1; k <= s.n; k++) {
          var seat = (s.dealer + k) % s.n;
          if (s.inHand[seat] && !s.folded[seat]) {
            if (!s.deck.length) s.deck = shuffle(makeDeck(1), r);
            s.hands[seat].push(s.deck.pop());
          }
        }
        pushLog(s, '🂠 ' + s.street + '차 ' + (isDown ? '다운 카드' : '오픈 카드') + ' 배분');
        T_resetBetting(s, s.baseRaise);
        if (T_countCanAct(s) < 2) continue;
        s.turn = T_firstCanAct(s, s.dealer);
        return;
      }
      showdown(s, r);
    }

    function showdown(s, r) {
      var i;
      var contenders = [];
      for (i = 0; i < s.n; i++) if (s.inHand[i] && !s.folded[i]) contenders.push(i);
      var evals = {}, shown = [];
      for (i = 0; i < contenders.length; i++) {
        var seat = contenders[i];
        var ev = evalPoker(s.hands[seat]);
        evals[seat] = ev;
        shown.push({
          seat: seat, name: s.names[seat], cards: s.hands[seat].slice(), count: s.hands[seat].length,
          cat: ev.cat, catName: ev.name, handName: ev.name, score: ev.score,
          cardsText: cardsText(s.hands[seat]), best: ev.best.slice(), bestText: cardsText(ev.best)
        });
      }
      s.shown = shown;
      var pots = T_computePots(s);
      var dist = T_distribute(s, pots, function (seat) { return evals[seat] ? evals[seat].score : null; });
      for (i = 0; i < s.n; i++) if (dist.payout[i] > 0) s.chips[i] += dist.payout[i];
      s.pots = dist.pots;
      var winners = [];
      for (i = 0; i < dist.pots.length; i++) winners = winners.concat(dist.pots[i].winners);
      winners = uniqueSeats(winners);
      var potTotal = sumArr(s.totalIn);
      s.totalIn = fillInt(s.n, 0);
      s.bet = fillInt(s.n, 0);
      s.hasActed = fillBool(s.n, false);
      s.phase = 'handEnd';
      s.turn = -1;
      var winNames = [], winTexts = [];
      for (i = 0; i < winners.length; i++) {
        winNames.push(s.names[winners[i]]);
        var e2 = evals[winners[i]];
        winTexts.push(s.names[winners[i]] + ' ' + cardsText(e2.best) + ' ' + e2.name);
      }
      s.lastResult = {
        handNo: s.handNo, winners: winners, pot: potTotal, byFold: false,
        pots: dist.pots,
        shown: shown.map(function (x) { return { seat: x.seat, name: x.name, cat: x.cat, catName: x.catName, bestText: x.bestText, cardsText: x.cardsText }; }),
        text: '🃏 ' + winTexts.join(' / ') + ' — 팟 ' + potTotal
      };
      pushLog(s, s.lastResult.text);
      if (s.handNo >= s.maxHands || aliveCount(s) < 2) finishGame(s);
    }

    function createState(players, setup, rng) {
      var a = readArgs(players, setup, rng);
      var mode = modeOf(a.setup);
      var cfg = CFG[mode];
      var np = normPlayers(a.players, 2, 6, a.setup);
      var n = np.n, i;
      var s = {
        game: KEY, mode: mode, n: n, names: np.names, isBot: np.isBot,
        chips: fillInt(n, cfg.chips), ante: cfg.ante, baseRaise: cfg.ante, minRaise: cfg.ante,
        maxHands: cfg.maxHands, maxRaises: cfg.maxRaises, totalStreets: cfg.streets,
        handNo: 0, dealer: n - 1, phase: 'bet', street: 1,
        hands: [], deck: [],
        inHand: fillBool(n, false), folded: fillBool(n, false), allIn: fillBool(n, false), hasActed: fillBool(n, false),
        bet: fillInt(n, 0), totalIn: fillInt(n, 0), currentBet: 0, raises: 0,
        turn: -1, shown: [], pots: [], lastResult: null, result: null, winnerSeat: -1,
        over: false, seq: 0, log: []
      };
      for (i = 0; i < n; i++) s.hands.push([]);
      pushLog(s, '🃏 세븐 포커 — ' + n + '명 · ' + (mode === 'classic' ? '정통 7장(베스트 5)' : '스피드 5장') +
        ' · 시작 칩 ' + cfg.chips + ' · 앤티 ' + cfg.ante + ' · 최대 ' + cfg.maxHands + '핸드');
      startHand(s, a.rng);
      return s;
    }

    function applyAction(state, seat, action, rng) {
      var r = rngOf(rng);
      if (!state || typeof state !== 'object') return err(state, '상태가 없습니다');
      var s = clone(state);
      if (s.over) return err(state, '게임이 끝났습니다');
      if (!action || typeof action !== 'object') return err(state, '액션이 없습니다');
      var type = String(action.type || '');
      if (s.phase === 'handEnd') {
        if (type !== 'next') return err(state, '핸드가 끝났습니다 — next로 다음 핸드를 시작하세요');
        startHand(s, r);
        s.seq = (state.seq || 0) + 1;
        return okState(s);
      }
      if (typeof seat !== 'number' || seat < 0 || seat >= s.n || Math.floor(seat) !== seat) return err(state, '좌석이 올바르지 않습니다');
      if (s.phase !== 'bet') return err(state, '지금은 베팅할 수 없습니다');
      var e = T_actBet(s, seat, action);
      if (e) return err(state, e);
      if (T_liveCount(s) <= 1) {
        awardByFold(s);
      } else if (T_roundComplete(s)) {
        afterBetRound(s, r);
      } else {
        var nx = T_nextCanAct(s, seat);
        if (nx < 0) afterBetRound(s, r);
        else s.turn = nx;
      }
      s.seq = (state.seq || 0) + 1;
      return okState(s);
    }

    function projectForPlayer(state, seat) {
      if (!state) return null;
      var s = clone(state);
      var viewer = (typeof seat === 'number' && seat >= 0 && seat < s.n && Math.floor(seat) === seat) ? seat : -1;
      var mask = maskFor(s.mode, s.street);
      var handCounts = [], i, k;
      for (i = 0; i < s.n; i++) handCounts.push(Array.isArray(s.hands[i]) ? s.hands[i].length : 0);
      for (i = 0; i < s.n; i++) {
        if (i === viewer) continue;
        var full = Array.isArray(s.hands[i]) ? s.hands[i] : [];
        var vis = [];
        for (k = 0; k < full.length; k++) if (k < mask.length && mask[k]) vis.push(full[k]);
        s.hands[i] = vis;
      }
      s.handCounts = handCounts;
      s.deck = [];
      s.viewer = viewer;
      return s;
    }

    /* ---------- normalize ---------- */
    function normalize(state) {
      if (!state || typeof state !== 'object') return state;
      var s = clone(state);
      var n = fixCommon(s, Number(s.n) || 2, KEY, 2, 6);
      var i;
      s.mode = s.mode === 'classic' ? 'classic' : 'speed';
      var cfg = CFG[s.mode];
      s.chips = fixIntArr(s.chips, n, 0);
      s.ante = intOr(s.ante, cfg.ante);
      s.baseRaise = intOr(s.baseRaise, cfg.ante);
      s.maxHands = intOr(s.maxHands, cfg.maxHands);
      s.maxRaises = intOr(s.maxRaises, cfg.maxRaises);
      s.totalStreets = clampInt(s.totalStreets, 1, 4, cfg.streets);
      s.handNo = Math.max(0, intOr(s.handNo, 0));
      s.street = clampInt(s.street, 1, s.totalStreets, 1);
      s.dealer = clampInt(s.dealer, 0, n - 1, n - 1);
      s.inHand = fixBoolArr(s.inHand, n, false);
      s.folded = fixBoolArr(s.folded, n, false);
      s.allIn = fixBoolArr(s.allIn, n, false);
      s.hasActed = fixBoolArr(s.hasActed, n, false);
      s.bet = fixIntArr(s.bet, n, 0);
      s.totalIn = fixIntArr(s.totalIn, n, 0);
      var hs = fixArr(s.hands, n, null);
      for (i = 0; i < n; i++) hs[i] = fixCardArr(hs[i]);
      s.hands = hs;
      s.deck = fixCardArr(s.deck);
      s.currentBet = intOr(s.currentBet, 0);
      s.minRaise = intOr(s.minRaise, s.baseRaise);
      s.raises = Math.max(0, intOr(s.raises, 0));
      s.turn = (typeof s.turn === 'number' && isFinite(s.turn)) ? Math.floor(s.turn) : -1;
      s.phase = ['bet', 'handEnd', 'over'].indexOf(s.phase) >= 0 ? s.phase : 'bet';
      s.shown = G9_fixShown(s.shown);
      s.pots = G9_fixPots(s.pots);
      var lr = objOrNull(s.lastResult);
      if (lr) {
        s.lastResult = {
          handNo: intOr(lr.handNo, s.handNo), winners: toArr(lr.winners, 0).filter(function (x) { return typeof x === 'number'; }),
          pot: intOr(lr.pot, 0), byFold: !!lr.byFold, pots: G9_fixPots(lr.pots),
          shown: toArr(lr.shown).filter(function (o) { return o && typeof o === 'object'; }).map(function (o) {
            return { seat: intOr(o.seat, 0), name: String(o.name == null ? '' : o.name), cat: intOr(o.cat, -1), catName: String(o.catName == null ? '' : o.catName), bestText: String(o.bestText == null ? '' : o.bestText), cardsText: String(o.cardsText == null ? '' : o.cardsText) };
          }),
          text: String(lr.text == null ? '' : lr.text)
        };
      } else s.lastResult = null;
      var rs = objOrNull(s.result);
      if (rs) {
        s.result = {
          champions: toArr(rs.champions, 0).filter(function (x) { return typeof x === 'number'; }),
          chips: toArr(rs.chips, 0).map(function (x) { return intOr(x, 0); }),
          hands: intOr(rs.hands, s.handNo),
          text: String(rs.text == null ? '' : rs.text)
        };
      } else s.result = null;
      s.winnerSeat = (typeof s.winnerSeat === 'number' && isFinite(s.winnerSeat)) ? Math.floor(s.winnerSeat) : -1;
      if (s.phase === 'over') s.over = true;
      return s;
    }

    /* ---------- 봇 ---------- */
    function nextBotAction(state, seat, rng) {
      if (!state || typeof state !== 'object' || state.over) return null;
      var r = rngOf(rng);
      if (state.phase === 'handEnd') return seat === 0 ? { type: 'next' } : null;
      if (state.phase !== 'bet' || state.turn !== seat) return null;
      if (!state.inHand[seat] || state.folded[seat] || state.allIn[seat]) return null;
      var my = (state.hands && state.hands[seat]) ? state.hands[seat] : [];
      var strength = strengthOf(my);
      var toCall = state.currentBet - state.bet[seat];
      var chips = state.chips[seat];
      var potNow = sumArr(state.totalIn);
      var rnd = r();
      var canRaiseAmt = (state.raises < state.maxRaises) && (chips > toCall + state.minRaise);
      if (toCall <= 0) {
        if (canRaiseAmt && (strength > 0.62 || (strength < 0.25 && rnd < 0.07))) {
          return { type: 'raise', to: state.currentBet + state.minRaise };
        }
        return { type: 'check' };
      }
      var odds = toCall / (potNow + toCall);
      if (strength > 0.76 && canRaiseAmt && rnd < 0.45) return { type: 'raise', to: state.currentBet + state.minRaise };
      if (strength > 0.34 + odds * 1.3) {
        if (toCall >= chips && strength < 0.55) return { type: 'fold' };
        return { type: 'call' };
      }
      if (toCall <= state.minRaise && strength > 0.20 && rnd < 0.3) return { type: 'call' };
      return { type: 'fold' };
    }

    /* ---------- 뷰 ---------- */
    function legalActions(state, seat) {
      var out = [];
      if (!state || state.over) return out;
      if (state.phase === 'handEnd') { out.push({ type: 'next', label: '다음 핸드' }); return out; }
      if (state.phase !== 'bet' || state.turn !== seat) return out;
      if (!state.inHand[seat] || state.folded[seat] || state.allIn[seat]) return out;
      var toCall = state.currentBet - state.bet[seat];
      var chips = state.chips[seat];
      out.push({ type: 'fold', label: '폴드' });
      if (toCall <= 0) out.push({ type: 'check', label: '체크' });
      else out.push({ type: 'call', amount: Math.min(toCall, chips), label: '콜 ' + Math.min(toCall, chips) });
      if (state.raises < state.maxRaises) {
        var minTo = state.currentBet + state.minRaise;
        var maxTo = state.bet[seat] + chips;
        if (maxTo > state.currentBet) out.push({ type: 'raise', minTo: Math.min(minTo, maxTo), maxTo: maxTo, label: '레이즈' });
      }
      if (chips > 0) out.push({ type: 'allin', amount: chips, label: '올인 ' + chips });
      return out;
    }

    function renderView(state, seat) {
      if (!state) return null;
      var p = projectForPlayer(state, seat);
      var viewer = p.viewer;
      var seats = [], i;
      for (i = 0; i < p.n; i++) {
        var cards = (p.hands && Array.isArray(p.hands[i])) ? p.hands[i] : [];
        var isMe = i === viewer;
        var total = (p.handCounts && p.handCounts[i]) ? p.handCounts[i] : cards.length;
        var status = !p.inHand[i] ? '탈락' : (p.folded[i] ? '폴드' : (p.allIn[i] ? '올인' : (p.turn === i ? '차례' : '대기')));
        seats.push({
          seat: i, name: p.names[i], isBot: !!p.isBot[i], isMe: isMe,
          chips: p.chips[i], bet: p.bet[i], totalIn: p.totalIn[i],
          inHand: !!p.inHand[i], folded: !!p.folded[i], allIn: !!p.allIn[i],
          cards: cards.slice(), cardsText: cardsText(cards),
          hiddenCount: isMe ? 0 : Math.max(0, total - cards.length),
          status: status
        });
      }
      var myCards = (viewer >= 0 && p.hands && Array.isArray(p.hands[viewer])) ? p.hands[viewer] : [];
      var myEval = myCards.length >= 5 ? evalPoker(myCards) : null;
      return {
        key: KEY, name: '세븐 포커', mode: p.mode, phase: p.phase, over: !!p.over, viewer: viewer, n: p.n,
        handNo: p.handNo, maxHands: p.maxHands, street: p.street, totalStreets: p.totalStreets,
        dealer: p.dealer, turn: p.turn,
        pot: (p.phase === 'handEnd' || p.phase === 'over') && p.lastResult ? p.lastResult.pot : sumArr(p.totalIn),
        currentBet: p.currentBet, minRaise: p.minRaise, raises: p.raises, maxRaises: p.maxRaises,
        toCall: (viewer >= 0 && p.phase === 'bet' && p.turn === viewer) ? Math.max(0, p.currentBet - p.bet[viewer]) : 0,
        seats: seats,
        my: {
          seat: viewer, cards: myCards.slice(), cardsText: cardsText(myCards),
          eval: myEval ? { cat: myEval.cat, name: myEval.name, score: myEval.score, bestText: cardsText(myEval.best) } : null
        },
        shown: p.shown || [], pots: p.pots || [], lastResult: p.lastResult || null, result: p.result || null,
        legal: legalActions(state, viewer),
        status: p.over ? '게임 종료' : (p.phase === 'handEnd' ? '핸드 종료' : (p.turn === viewer ? '내 차례' : (p.turn >= 0 ? p.names[p.turn] + ' 차례' : '진행 중'))),
        log: (p.log || []).slice(-12)
      };
    }

    function onAction(state, seat, action) {
      var res = applyAction(state, seat, action, function () { return 0.5; });
      return {
        ok: !!(res && res.ok), error: (res && res.error) ? res.error : null,
        seat: seat, type: action && action.type != null ? action.type : null,
        phaseAfter: res && res.state ? res.state.phase : null,
        turnAfter: res && res.state ? res.state.turn : null
      };
    }

    return {
      key: KEY,
      createState: createState, applyAction: applyAction, projectForPlayer: projectForPlayer,
      normalize: normalize, nextBotAction: nextBotAction, renderView: renderView, onAction: onAction,
      legalActions: legalActions,
      helpers: {
        maskFor: maskFor, strengthOf: strengthOf, evalPoker: evalPoker,
        computePots: function (st) { return T_computePots(st); }
      }
    };
  })();

  /* ---------- 공용 정규화 파서 (바둑이 이하 공용) ---------- */
  function G9_fixShown(v) {
    var arr = toArr(v).filter(function (o) { return o && typeof o === 'object' && !Array.isArray(o); });
    return arr.map(function (o) {
      var cards = fixCardArr(o.cards);
      var best = fixCardArr(o.best);
      return {
        seat: intOr(o.seat, 0), name: String(o.name == null ? '' : o.name),
        cards: cards, count: intOr(o.count, cards.length),
        cat: intOr(o.cat, -1), catName: String(o.catName == null ? '' : o.catName),
        handName: String(o.handName == null ? (o.catName == null ? '' : o.catName) : o.handName),
        score: numOr(o.score, 0),
        cardsText: typeof o.cardsText === 'string' ? o.cardsText : cardsText(cards),
        best: best, bestText: typeof o.bestText === 'string' ? o.bestText : cardsText(best)
      };
    });
  }
  function G9_fixPots(v) {
    var arr = toArr(v).filter(function (o) { return o && typeof o === 'object' && !Array.isArray(o); });
    return arr.map(function (o) {
      return {
        amount: intOr(o.amount, 0),
        eligible: toArr(o.eligible, 0).filter(function (x) { return typeof x === 'number'; }),
        winners: toArr(o.winners, 0).filter(function (x) { return typeof x === 'number'; })
      };
    });
  }

  /* =====================================================================
     4. 바둑이 (badugi) — 2~6인 · 봇 지원 · 가상 칩 전용
     ---------------------------------------------------------------------
     · 4장씩 받아, 무늬·숫자가 모두 다르게 만든 '메이드'가 최강. 낮을수록 강함(A=1).
       서열: 메이드(4장) > 베이스(3장) > 투베이스(2장) > 탑(1장) — 같은 장수면 가장 높은
       숫자부터 차례로 비교해 더 낮은 쪽이 승리.
     · ⚡ 스피드  : 시작 칩 500 · 앤티 10 · 교환 2회(아침·점심) · 베팅 3라운드 · 레이즈 2회 · 최대 3핸드
     · 👑 클래식  : 시작 칩 1,000 · 앤티 20 · 교환 3회(아침·점심·저녁) · 베팅 4라운드 · 레이즈 3회 · 최대 5핸드
     · 진행: 'bet'(베팅) → 'draw'(교환) → 'bet' … → 'handEnd' → 'over'
     · 액션: 베팅 { type:'fold'|'check'|'call'|'raise', to|amount |'allin' }
             교환 { type:'draw', cards:[버릴 카드 인덱스 0~3 …] }  (빈 배열 = 스탠드 패트)
             다음 핸드 { type:'next' }
     ===================================================================== */
  var Badugi = (function () {
    var KEY = 'badugi';
    var CFG = {
      speed:   { chips: 500,  ante: 10, draws: 2, maxRaises: 2, maxHands: 3 },
      classic: { chips: 1000, ante: 20, draws: 3, maxRaises: 3, maxHands: 5 }
    };

    function strengthOf(cards) {
      var ev = evalBadugi(cards);
      var base = { 4: 0.78, 3: 0.45, 2: 0.22, 1: 0.06 }[ev.count] || 0.05;
      var q = 1 - Math.min(1, ev.value / 47000);
      if (ev.count === 4) base += q * 0.2;
      else if (ev.count === 3) base += q * 0.16;
      else if (ev.count === 2) base += q * 0.12;
      return Math.max(0, Math.min(0.99, base));
    }

    function finishGame(s) {
      var maxC = -1, champs = [], i;
      for (i = 0; i < s.n; i++) {
        if (s.chips[i] > maxC) { maxC = s.chips[i]; champs = [i]; }
        else if (s.chips[i] === maxC) champs.push(i);
      }
      s.over = true;
      s.phase = 'over';
      s.turn = -1;
      s.winnerSeat = champs.length === 1 ? champs[0] : -1;
      var names = [];
      for (i = 0; i < champs.length; i++) names.push(s.names[champs[i]]);
      s.result = { champions: champs, chips: s.chips.slice(), hands: s.handNo, text: '🏆 ' + names.join(', ') + ' 우승 — ' + maxC + '칩 (' + s.handNo + '핸드)' };
      pushLog(s, s.result.text);
    }
    function aliveCount(s) {
      var c = 0;
      for (var i = 0; i < s.n; i++) if (s.chips[i] > 0) c++;
      return c;
    }
    function deckAvailable(s) {
      var inHands = {}, out = [], i, k;
      for (i = 0; i < s.n; i++) for (k = 0; k < (s.hands[i] || []).length; k++) inHands[s.hands[i][k]] = true;
      for (var c = 0; c < 52; c++) if (!inHands[c]) out.push(c);
      return out;
    }
    function ensureDeck(s, need, r) {
      if (s.deck.length >= need) return;
      s.deck = shuffle(deckAvailable(s), r);
      pushLog(s, '🔄 덱을 다시 섞었습니다 (' + s.deck.length + '장)');
    }
    function firstDrawSeat(s) {
      for (var k = 1; k <= s.n; k++) {
        var i = (s.dealer + k) % s.n;
        if (s.inHand[i] && !s.folded[i] && !s.drawDone[i]) return i;
      }
      return -1;
    }

    function startHand(s, rng) {
      var r = rngOf(rng), i, k;
      var alive = [];
      for (i = 0; i < s.n; i++) if (s.chips[i] > 0) alive.push(i);
      if (alive.length < 2 || s.handNo >= s.maxHands) { finishGame(s); return; }
      s.handNo++;
      s.deck = shuffle(makeDeck(1), r);
      s.hands = [];
      for (i = 0; i < s.n; i++) s.hands.push([]);
      s.inHand = fillBool(s.n, false);
      s.folded = fillBool(s.n, false);
      s.allIn = fillBool(s.n, false);
      s.bet = fillInt(s.n, 0);
      s.totalIn = fillInt(s.n, 0);
      s.drawDone = fillBool(s.n, false);
      s.drawn = fillInt(s.n, 0);
      s.shown = []; s.pots = []; s.lastResult = null;
      var d = s.dealer;
      for (k = 1; k <= s.n; k++) { var dx = (s.dealer + k) % s.n; if (s.chips[dx] > 0) { d = dx; break; } }
      s.dealer = d;
      for (i = 0; i < s.n; i++) { if (s.chips[i] > 0) s.inHand[i] = true; else s.folded[i] = true; }
      for (i = 0; i < s.n; i++) {
        if (!s.inHand[i]) continue;
        var a = Math.min(s.ante, s.chips[i]);
        s.chips[i] -= a; s.totalIn[i] += a;
        if (s.chips[i] === 0) s.allIn[i] = true;
      }
      var order = [];
      for (k = 1; k <= s.n; k++) { var q = (s.dealer + k) % s.n; if (s.inHand[q]) order.push(q); }
      for (var c = 0; c < 4; c++) for (i = 0; i < order.length; i++) s.hands[order[i]].push(s.deck.pop());
      s.street = 1;
      s.drawNo = 0;
      s.phase = 'bet';
      s.currentBet = 0; s.raises = 0; s.minRaise = s.baseRaise;
      s.turn = -1;
      pushLog(s, '── ' + s.handNo + '번째 핸드 · 딜러 ' + s.names[s.dealer] + ' · 앤티 ' + s.ante + ' · 판돈 ' + sumArr(s.totalIn));
      var first = T_firstCanAct(s, s.dealer);
      if (first < 0 || T_countCanAct(s) < 2) afterBetRound(s, r);
      else s.turn = first;
    }

    function awardByFold(s) {
      var winner = -1, i;
      for (i = 0; i < s.n; i++) if (s.inHand[i] && !s.folded[i]) { winner = i; break; }
      var pot = sumArr(s.totalIn);
      s.shown = []; s.pots = [];
      if (winner >= 0) {
        s.chips[winner] += pot;
        s.pots = [{ amount: pot, eligible: [winner], winners: [winner] }];
        pushLog(s, '💰 ' + s.names[winner] + ' 팟 ' + pot + ' 획득 (모두 폴드)');
      }
      s.totalIn = fillInt(s.n, 0);
      s.bet = fillInt(s.n, 0);
      s.phase = 'handEnd';
      s.turn = -1;
      s.lastResult = { handNo: s.handNo, winners: winner >= 0 ? [winner] : [], pot: pot, byFold: true, pots: s.pots, shown: [], text: '' };
      if (s.handNo >= s.maxHands || aliveCount(s) < 2) finishGame(s);
    }

    function afterBetRound(s, rng) {
      var r = rngOf(rng);
      if (s.street > s.drawCount) { showdown(s); return; }
      T_resetBetting(s, s.baseRaise);
      s.phase = 'draw';
      s.drawNo = s.street;
      s.drawDone = fillBool(s.n, false);
      s.drawn = fillInt(s.n, 0);
      s.turn = firstDrawSeat(s);
      pushLog(s, '🔄 ' + drawName(s.drawNo) + ' 교환 차례');
      if (s.turn < 0) afterDrawPhase(s, r);
    }
    function drawName(k) {
      if (k === 1) return '아침';
      if (k === 2) return '점심';
      if (k === 3) return '저녁';
      return k + '번째';
    }
    function afterDrawPhase(s, rng) {
      var r = rngOf(rng);
      s.street++;
      T_resetBetting(s, s.baseRaise);
      if (s.street > s.drawCount + 1) { showdown(s); return; }
      if (T_countCanAct(s) < 2) {
        if (s.street <= s.drawCount) afterBetRound(s, r);
        else showdown(s);
        return;
      }
      s.phase = 'bet';
      s.turn = T_firstCanAct(s, s.dealer);
    }

    function showdown(s) {
      var i;
      var contenders = [];
      for (i = 0; i < s.n; i++) if (s.inHand[i] && !s.folded[i]) contenders.push(i);
      var evals = {}, shown = [];
      for (i = 0; i < contenders.length; i++) {
        var seat = contenders[i];
        var ev = evalBadugi(s.hands[seat]);
        evals[seat] = ev;
        shown.push({
          seat: seat, name: s.names[seat], cards: s.hands[seat].slice(), count: ev.count,
          cat: ev.count, catName: ev.name, handName: ev.name, score: ev.score,
          cardsText: cardsText(s.hands[seat]), best: ev.cards.slice(), bestText: ev.name
        });
      }
      s.shown = shown;
      var pots = T_computePots(s);
      var dist = T_distribute(s, pots, function (seat) { return evals[seat] ? evals[seat].score : null; });
      for (i = 0; i < s.n; i++) if (dist.payout[i] > 0) s.chips[i] += dist.payout[i];
      s.pots = dist.pots;
      var winners = [];
      for (i = 0; i < dist.pots.length; i++) winners = winners.concat(dist.pots[i].winners);
      winners = uniqueSeats(winners);
      var potTotal = sumArr(s.totalIn);
      s.totalIn = fillInt(s.n, 0);
      s.bet = fillInt(s.n, 0);
      s.hasActed = fillBool(s.n, false);
      s.phase = 'handEnd';
      s.turn = -1;
      var winTexts = [];
      for (i = 0; i < winners.length; i++) {
        var e2 = evals[winners[i]];
        winTexts.push(s.names[winners[i]] + ' ' + (e2 ? e2.name : ''));
      }
      s.lastResult = {
        handNo: s.handNo, winners: winners, pot: potTotal, byFold: false, pots: dist.pots,
        shown: shown.map(function (x) { return { seat: x.seat, name: x.name, cat: x.cat, catName: x.catName, bestText: x.bestText, cardsText: x.cardsText }; }),
        text: '🃏 ' + winTexts.join(' / ') + ' — 팟 ' + potTotal
      };
      pushLog(s, s.lastResult.text);
      if (s.handNo >= s.maxHands || aliveCount(s) < 2) finishGame(s);
    }

    function createState(players, setup, rng) {
      var a = readArgs(players, setup, rng);
      var mode = modeOf(a.setup);
      var cfg = CFG[mode];
      var np = normPlayers(a.players, 2, 6, a.setup);
      var n = np.n, i;
      var s = {
        game: KEY, mode: mode, n: n, names: np.names, isBot: np.isBot,
        chips: fillInt(n, cfg.chips), ante: cfg.ante, baseRaise: cfg.ante, minRaise: cfg.ante,
        maxHands: cfg.maxHands, maxRaises: cfg.maxRaises, drawCount: cfg.draws,
        handNo: 0, dealer: n - 1, phase: 'bet', street: 1, drawNo: 0,
        hands: [], deck: [],
        inHand: fillBool(n, false), folded: fillBool(n, false), allIn: fillBool(n, false), hasActed: fillBool(n, false),
        bet: fillInt(n, 0), totalIn: fillInt(n, 0), currentBet: 0, raises: 0,
        drawDone: fillBool(n, false), drawn: fillInt(n, 0),
        turn: -1, shown: [], pots: [], lastResult: null, result: null, winnerSeat: -1,
        over: false, seq: 0, log: []
      };
      for (i = 0; i < n; i++) s.hands.push([]);
      pushLog(s, '🃏 바둑이 — ' + n + '명 · ' + (mode === 'classic' ? '클래식(교환 3회)' : '스피드(교환 2회)') +
        ' · 시작 칩 ' + cfg.chips + ' · 앤티 ' + cfg.ante + ' · 최대 ' + cfg.maxHands + '핸드');
      startHand(s, a.rng);
      return s;
    }

    function applyAction(state, seat, action, rng) {
      var r = rngOf(rng);
      if (!state || typeof state !== 'object') return err(state, '상태가 없습니다');
      var s = clone(state);
      if (s.over) return err(state, '게임이 끝났습니다');
      if (!action || typeof action !== 'object') return err(state, '액션이 없습니다');
      var type = String(action.type || '');
      if (s.phase === 'handEnd') {
        if (type !== 'next') return err(state, '핸드가 끝났습니다 — next로 다음 핸드를 시작하세요');
        startHand(s, r);
        s.seq = (state.seq || 0) + 1;
        return okState(s);
      }
      if (typeof seat !== 'number' || seat < 0 || seat >= s.n || Math.floor(seat) !== seat) return err(state, '좌석이 올바르지 않습니다');
      var i;

      if (s.phase === 'draw') {
        if (type !== 'draw' && type !== 'exchange') return err(state, '지금은 카드 교환 단계입니다 — draw로 버릴 카드를 고르세요');
        if (s.turn !== seat) return err(state, '교환 차례가 아닙니다');
        if (!s.inHand[seat] || s.folded[seat]) return err(state, '이 좌석은 교환할 수 없습니다');
        var raw = null;
        if (Array.isArray(action.cards)) raw = action.cards;
        else if (Array.isArray(action.discard)) raw = action.discard;
        else if (typeof action.cards === 'number') raw = [action.cards];
        else if (Array.isArray(action.indices)) raw = action.indices;
        if (raw === null) return err(state, '버릴 카드 인덱스(cards)가 필요합니다 — 그대로 두려면 []');
        var handLen = s.hands[seat].length;
        var seen = {}, idx = [];
        for (i = 0; i < raw.length; i++) {
          var x = Number(raw[i]);
          if (!isFinite(x) || Math.floor(x) !== x || x < 0 || x >= handLen) return err(state, '카드 인덱스가 올바르지 않습니다: ' + raw[i]);
          if (seen[x]) continue;
          seen[x] = true; idx.push(x);
        }
        idx.sort(function (a, b) { return b - a; });
        var keep = [];
        for (i = 0; i < handLen; i++) if (!seen[i]) keep.push(s.hands[seat][i]);
        ensureDeck(s, idx.length, r);
        for (i = 0; i < idx.length; i++) {
          if (!s.deck.length) ensureDeck(s, 1, r);
          if (!s.deck.length) break;
          keep.push(s.deck.pop());
        }
        s.hands[seat] = keep;
        s.drawn[seat] = idx.length;
        s.drawDone[seat] = true;
        pushLog(s, '🔄 ' + s.names[seat] + ' ' + drawName(s.drawNo) + ' 교환 — ' + idx.length + '장 교체' + (idx.length === 0 ? ' (스탠드 패트)' : ''));
        var nxDraw = firstDrawSeat(s);
        if (nxDraw < 0) afterDrawPhase(s, r);
        else s.turn = nxDraw;
        s.seq = (state.seq || 0) + 1;
        return okState(s);
      }

      if (s.phase !== 'bet') return err(state, '지금은 베팅할 수 없습니다');
      var e = T_actBet(s, seat, action);
      if (e) return err(state, e);
      if (T_liveCount(s) <= 1) {
        awardByFold(s);
      } else if (T_roundComplete(s)) {
        afterBetRound(s, r);
      } else {
        var nx = T_nextCanAct(s, seat);
        if (nx < 0) afterBetRound(s, r);
        else s.turn = nx;
      }
      s.seq = (state.seq || 0) + 1;
      return okState(s);
    }

    /* 상대 손패 4장 완전 마스킹 — 내 손패만 보인다 */
    function projectForPlayer(state, seat) {
      if (!state) return null;
      var s = clone(state);
      var viewer = (typeof seat === 'number' && seat >= 0 && seat < s.n && Math.floor(seat) === seat) ? seat : -1;
      var handCounts = [], i;
      for (i = 0; i < s.n; i++) handCounts.push(Array.isArray(s.hands[i]) ? s.hands[i].length : 0);
      for (i = 0; i < s.n; i++) if (i !== viewer) s.hands[i] = [];
      s.handCounts = handCounts;
      s.deck = [];
      s.viewer = viewer;
      return s;
    }

    function normalize(state) {
      if (!state || typeof state !== 'object') return state;
      var s = clone(state);
      var n = fixCommon(s, Number(s.n) || 2, KEY, 2, 6);
      var i;
      s.mode = s.mode === 'classic' ? 'classic' : 'speed';
      var cfg = CFG[s.mode];
      s.chips = fixIntArr(s.chips, n, 0);
      s.ante = intOr(s.ante, cfg.ante);
      s.baseRaise = intOr(s.baseRaise, cfg.ante);
      s.maxHands = intOr(s.maxHands, cfg.maxHands);
      s.maxRaises = intOr(s.maxRaises, cfg.maxRaises);
      s.drawCount = clampInt(s.drawCount, 1, 3, cfg.draws);
      s.handNo = Math.max(0, intOr(s.handNo, 0));
      s.street = clampInt(s.street, 1, s.drawCount + 1, 1);
      s.drawNo = clampInt(s.drawNo, 0, s.drawCount, 0);
      s.dealer = clampInt(s.dealer, 0, n - 1, n - 1);
      s.inHand = fixBoolArr(s.inHand, n, false);
      s.folded = fixBoolArr(s.folded, n, false);
      s.allIn = fixBoolArr(s.allIn, n, false);
      s.hasActed = fixBoolArr(s.hasActed, n, false);
      s.bet = fixIntArr(s.bet, n, 0);
      s.totalIn = fixIntArr(s.totalIn, n, 0);
      s.drawDone = fixBoolArr(s.drawDone, n, false);
      s.drawn = fixIntArr(s.drawn, n, 0);
      var hs = fixArr(s.hands, n, null);
      for (i = 0; i < n; i++) hs[i] = fixCardArr(hs[i]);
      s.hands = hs;
      s.deck = fixCardArr(s.deck);
      s.currentBet = intOr(s.currentBet, 0);
      s.minRaise = intOr(s.minRaise, s.baseRaise);
      s.raises = Math.max(0, intOr(s.raises, 0));
      s.turn = (typeof s.turn === 'number' && isFinite(s.turn)) ? Math.floor(s.turn) : -1;
      s.phase = ['bet', 'draw', 'handEnd', 'over'].indexOf(s.phase) >= 0 ? s.phase : 'bet';
      s.shown = G9_fixShown(s.shown);
      s.pots = G9_fixPots(s.pots);
      var lr = objOrNull(s.lastResult);
      if (lr) {
        s.lastResult = {
          handNo: intOr(lr.handNo, s.handNo), winners: toArr(lr.winners, 0).filter(function (x) { return typeof x === 'number'; }),
          pot: intOr(lr.pot, 0), byFold: !!lr.byFold, pots: G9_fixPots(lr.pots),
          shown: toArr(lr.shown).filter(function (o) { return o && typeof o === 'object'; }).map(function (o) {
            return { seat: intOr(o.seat, 0), name: String(o.name == null ? '' : o.name), cat: intOr(o.cat, -1), catName: String(o.catName == null ? '' : o.catName), bestText: String(o.bestText == null ? '' : o.bestText), cardsText: String(o.cardsText == null ? '' : o.cardsText) };
          }),
          text: String(lr.text == null ? '' : lr.text)
        };
      } else s.lastResult = null;
      var rs = objOrNull(s.result);
      if (rs) {
        s.result = {
          champions: toArr(rs.champions, 0).filter(function (x) { return typeof x === 'number'; }),
          chips: toArr(rs.chips, 0).map(function (x) { return intOr(x, 0); }),
          hands: intOr(rs.hands, s.handNo),
          text: String(rs.text == null ? '' : rs.text)
        };
      } else s.result = null;
      s.winnerSeat = (typeof s.winnerSeat === 'number' && isFinite(s.winnerSeat)) ? Math.floor(s.winnerSeat) : -1;
      if (s.phase === 'over') s.over = true;
      return s;
    }

    function nextBotAction(state, seat, rng) {
      if (!state || typeof state !== 'object' || state.over) return null;
      var r = rngOf(rng);
      if (state.phase === 'handEnd') return seat === 0 ? { type: 'next' } : null;
      if (state.turn !== seat) return null;
      if (!state.inHand[seat] || state.folded[seat]) return null;

      var my = (state.hands && state.hands[seat]) ? state.hands[seat] : [];

      if (state.phase === 'draw') {
        if (state.drawDone[seat]) return null;
        var ev = evalBadugi(my);
        var keepSet = {};
        for (var k = 0; k < ev.cards.length; k++) keepSet[ev.cards[k]] = true;
        var discard = [];
        for (var i = 0; i < my.length; i++) if (!keepSet[my[i]]) discard.push(i);
        return { type: 'draw', cards: discard };
      }
      if (state.phase !== 'bet') return null;
      if (state.allIn[seat]) return null;

      var strength = strengthOf(my);
      var toCall = state.currentBet - state.bet[seat];
      var chips = state.chips[seat];
      var potNow = sumArr(state.totalIn);
      var rnd = r();
      var canRaiseAmt = (state.raises < state.maxRaises) && (chips > toCall + state.minRaise);
      if (toCall <= 0) {
        if (canRaiseAmt && (strength > 0.66 || (strength < 0.2 && rnd < 0.05))) {
          return { type: 'raise', to: state.currentBet + state.minRaise };
        }
        return { type: 'check' };
      }
      var odds = toCall / (potNow + toCall);
      if (strength > 0.8 && canRaiseAmt && rnd < 0.4) return { type: 'raise', to: state.currentBet + state.minRaise };
      if (strength > 0.3 + odds * 1.3) {
        if (toCall >= chips && strength < 0.6) return { type: 'fold' };
        return { type: 'call' };
      }
      if (toCall <= state.minRaise && strength > 0.24 && rnd < 0.3) return { type: 'call' };
      return { type: 'fold' };
    }

    function legalActions(state, seat) {
      var out = [];
      if (!state || state.over) return out;
      if (state.phase === 'handEnd') { out.push({ type: 'next', label: '다음 핸드' }); return out; }
      if (state.turn !== seat) return out;
      var i;
      if (state.phase === 'draw') {
        if (!state.inHand[seat] || state.folded[seat] || state.drawDone[seat]) return out;
        out.push({ type: 'draw', cards: [], label: '스탠드 패트 (그대로)' });
        var hand = state.hands[seat] || [];
        for (i = 0; i < hand.length; i++) out.push({ type: 'draw', cards: [i], label: cardLabel(hand[i]) + ' 버리기' });
        return out;
      }
      if (state.phase !== 'bet' || !state.inHand[seat] || state.folded[seat] || state.allIn[seat]) return out;
      var toCall = state.currentBet - state.bet[seat];
      var chips = state.chips[seat];
      out.push({ type: 'fold', label: '폴드' });
      if (toCall <= 0) out.push({ type: 'check', label: '체크' });
      else out.push({ type: 'call', amount: Math.min(toCall, chips), label: '콜 ' + Math.min(toCall, chips) });
      if (state.raises < state.maxRaises) {
        var minTo = state.currentBet + state.minRaise;
        var maxTo = state.bet[seat] + chips;
        if (maxTo > state.currentBet) out.push({ type: 'raise', minTo: Math.min(minTo, maxTo), maxTo: maxTo, label: '레이즈' });
      }
      if (chips > 0) out.push({ type: 'allin', amount: chips, label: '올인 ' + chips });
      return out;
    }

    function renderView(state, seat) {
      if (!state) return null;
      var p = projectForPlayer(state, seat);
      var viewer = p.viewer;
      var seats = [], i;
      for (i = 0; i < p.n; i++) {
        var cards = (p.hands && Array.isArray(p.hands[i])) ? p.hands[i] : [];
        var isMe = i === viewer;
        var status = !p.inHand[i] ? '탈락' : (p.folded[i] ? '폴드' : (p.phase === 'draw' ? (p.drawDone[i] ? '교환 완료' : (p.turn === i ? '교환 차례' : '교환 대기')) : (p.allIn[i] ? '올인' : (p.turn === i ? '차례' : '대기'))));
        seats.push({
          seat: i, name: p.names[i], isBot: !!p.isBot[i], isMe: isMe,
          chips: p.chips[i], bet: p.bet[i], totalIn: p.totalIn[i],
          inHand: !!p.inHand[i], folded: !!p.folded[i], allIn: !!p.allIn[i],
          drawn: p.drawn[i],
          cards: cards.slice(), cardsText: cardsText(cards),
          hiddenCount: isMe ? 0 : (p.handCounts && p.handCounts[i] ? p.handCounts[i] : 0),
          status: status
        });
      }
      var myCards = (viewer >= 0 && p.hands && Array.isArray(p.hands[viewer])) ? p.hands[viewer] : [];
      var myEval = myCards.length ? evalBadugi(myCards) : null;
      return {
        key: KEY, name: '바둑이', mode: p.mode, phase: p.phase, over: !!p.over, viewer: viewer, n: p.n,
        handNo: p.handNo, maxHands: p.maxHands, street: p.street, drawNo: p.drawNo, drawCount: p.drawCount,
        dealer: p.dealer, turn: p.turn,
        pot: (p.phase === 'handEnd' || p.phase === 'over') && p.lastResult ? p.lastResult.pot : sumArr(p.totalIn),
        currentBet: p.currentBet, minRaise: p.minRaise, raises: p.raises, maxRaises: p.maxRaises,
        toCall: (viewer >= 0 && p.phase === 'bet' && p.turn === viewer) ? Math.max(0, p.currentBet - p.bet[viewer]) : 0,
        seats: seats,
        my: {
          seat: viewer, cards: myCards.slice(), cardsText: cardsText(myCards),
          eval: myEval ? { count: myEval.count, name: myEval.name, score: myEval.score, bestText: myEval.name } : null
        },
        shown: p.shown || [], pots: p.pots || [], lastResult: p.lastResult || null, result: p.result || null,
        legal: legalActions(state, viewer),
        status: p.over ? '게임 종료' : (p.phase === 'handEnd' ? '핸드 종료' : (p.phase === 'draw' ? (p.turn === viewer ? '내 교환 차례' : '교환 단계') : (p.turn === viewer ? '내 차례' : (p.turn >= 0 ? p.names[p.turn] + ' 차례' : '진행 중')))),
        log: (p.log || []).slice(-12)
      };
    }

    function onAction(state, seat, action) {
      var res = applyAction(state, seat, action, function () { return 0.5; });
      return {
        ok: !!(res && res.ok), error: (res && res.error) ? res.error : null,
        seat: seat, type: action && action.type != null ? action.type : null,
        phaseAfter: res && res.state ? res.state.phase : null,
        turnAfter: res && res.state ? res.state.turn : null
      };
    }

    return {
      key: KEY,
      createState: createState, applyAction: applyAction, projectForPlayer: projectForPlayer,
      normalize: normalize, nextBotAction: nextBotAction, renderView: renderView, onAction: onAction,
      legalActions: legalActions,
      helpers: {
        strengthOf: strengthOf, evalBadugi: evalBadugi, drawName: drawName,
        computePots: function (st) { return T_computePots(st); }
      }
    };
  })();

  /* =====================================================================
     5. 블랙잭 (blackjack) — 1~6인 vs 딜러 AI · 봇 지원 · 가상 칩 전용
     ---------------------------------------------------------------------
     · A = 1/11 자동 계산 · 버스트 · 블랙잭 3:2 · 푸시(무승부) · 딜러는 17 이상에서 스탠드(소프트 17 포함)
     · ⚡ 스피드  : 시작 칩 500 · 2덱 슈 · 최대 3라운드 · 베팅 10~100
     · 👑 클래식  : 시작 칩 1,000 · 6덱 슈 · 최대 10라운드 · 베팅 10~전액(무제한)
     · phase: 'bet' → 'insurance'(딜러 A) → 'play' → 'roundEnd' → 'over'
     · 액션:
         베팅   { type:'bet', amount }
         보험   { type:'insurance', take:true|false }   (딜러 오픈 카드 A일 때 · 보험료 = 베팅의 1/2, 2:1 지급)
         플레이 { type:'hit' } { type:'stand' } { type:'double' } { type:'split' }
         다음   { type:'next' }  (phase 'roundEnd')
     ===================================================================== */
  var Blackjack = (function () {
    var KEY = 'blackjack';
    var CFG = {
      speed:   { chips: 500,  rounds: 3,  decks: 2, minBet: 10, maxBet: 100, maxSplits: 1 },
      classic: { chips: 1000, rounds: 10, decks: 6, minBet: 10, maxBet: 0,   maxSplits: 1 }
    };

    function bjValue(c) { var r = rankOf(c); return r === 1 ? 11 : (r >= 10 ? 10 : r); }
    function isAce(c) { return isCard(c) && rankOf(c) === 1; }
    function handValue(cards) {
      var sum = 0, aces = 0, i;
      for (i = 0; i < (cards || []).length; i++) {
        if (!isCard(cards[i])) continue;
        var v = bjValue(cards[i]);
        if (v === 11) aces++;
        sum += v;
      }
      while (sum > 21 && aces > 0) { sum -= 10; aces--; }
      return { total: sum, soft: aces > 0 };
    }
    function newHand(bet) {
      return { cards: [], bet: bet, done: false, doubled: false, split: false, natural: false, bust: false };
    }
    function drawCard(s, hand, rng) {
      if (!s.shoe.length) s.shoe = shuffle(makeDeck(s.decks), rng);
      var c = s.shoe.pop();
      hand.cards.push(c);
      return c;
    }
    function firstBetPending(s) {
      for (var i = 0; i < s.n; i++) if (s.active[i] && !(s.hands[i] && s.hands[i].length)) return i;
      return -1;
    }
    function firstActiveUndecided(s, decided) {
      for (var i = 0; i < s.n; i++) if (s.active[i] && !decided[i]) return i;
      return -1;
    }
    function findNextActor(s, fromSeat, fromHand) {
      var start = fromSeat < 0 ? 0 : fromSeat;
      for (var i = start; i < s.n; i++) {
        if (!s.active[i]) continue;
        var hs = s.hands[i] || [];
        var h0 = (i === fromSeat) ? fromHand : 0;
        for (var h = h0; h < hs.length; h++) if (!hs[h].done) return { seat: i, hand: h };
      }
      return null;
    }

    function finishGame(s) {
      s.over = true; s.phase = 'over'; s.turn = -1;
      var maxC = -1, champs = [], i;
      for (i = 0; i < s.n; i++) {
        if (s.chips[i] > maxC) { maxC = s.chips[i]; champs = [i]; }
        else if (s.chips[i] === maxC) champs.push(i);
      }
      s.winnerSeat = champs.length === 1 ? champs[0] : -1;
      var names = [];
      for (i = 0; i < champs.length; i++) names.push(s.names[champs[i]]);
      s.result = { champions: champs, chips: s.chips.slice(), rounds: s.roundNo, text: '🏆 ' + names.join(', ') + ' 최다 칩 ' + maxC };
      pushLog(s, s.result.text);
    }

    function beginRound(s, rng) {
      var r = rngOf(rng), i;
      if (s.roundNo >= s.maxRounds) { finishGame(s); return; }
      s.active = fillBool(s.n, false);
      s.hands = [];
      for (i = 0; i < s.n; i++) s.hands.push([]);
      s.insTaken = fillBool(s.n, false);
      s.insDecided = fillBool(s.n, true);
      s.insBet = fillInt(s.n, 0);
      s.dealerHand = [];
      s.holeHidden = true;
      s.dealerTotal = -1;
      s.dealerNatural = false;
      s.roundResult = null;
      s.turnHand = 0;
      var any = false;
      for (i = 0; i < s.n; i++) if (s.chips[i] >= s.minBet) { s.active[i] = true; any = true; }
      if (!any) { finishGame(s); return; }
      s.roundNo++;
      s.phase = 'bet';
      s.turn = firstBetPending(s);
      pushLog(s, '── ' + s.roundNo + '/' + s.maxRounds + '라운드 · 베팅하세요 (최소 ' + s.minBet + (s.maxBet > 0 ? ' · 최대 ' + s.maxBet : ' · 상한 없음') + ')');
    }

    function dealRound(s, rng) {
      var r = rngOf(rng), i;
      if (s.shoe.length < 24 + s.n * 4) {
        s.shoe = shuffle(makeDeck(s.decks), r);
        pushLog(s, '🔄 슈를 새로 섞었습니다 (' + s.decks + '덱)');
      }
      for (i = 0; i < s.n; i++) if (s.active[i]) s.hands[i][0].cards.push(s.shoe.pop());
      s.dealerHand = [s.shoe.pop()];
      for (i = 0; i < s.n; i++) if (s.active[i]) s.hands[i][0].cards.push(s.shoe.pop());
      s.dealerHand.push(s.shoe.pop());
      s.holeHidden = true;
      s.dealerTotal = -1;
      s.dealerNatural = false;
      for (i = 0; i < s.n; i++) {
        if (!s.active[i]) continue;
        var h = s.hands[i][0];
        var v = handValue(h.cards);
        h.natural = (h.cards.length === 2 && v.total === 21);
        if (h.natural) h.done = true;
        pushLog(s, '🂡 ' + s.names[i] + ': ' + cardsText(h.cards) + ' (' + v.total + (v.soft ? ' 소프트' : '') + ')' + (h.natural ? ' — 블랙잭!' : ''));
      }
      pushLog(s, '🎩 딜러 오픈 카드: ' + cardLabel(s.dealerHand[0]) + (isAce(s.dealerHand[0]) ? ' — 보험을 결정하세요' : ''));
      if (isAce(s.dealerHand[0])) {
        s.phase = 'insurance';
        s.insDecided = fillBool(s.n, true);
        for (i = 0; i < s.n; i++) if (s.active[i]) s.insDecided[i] = false;
        s.turn = firstActiveUndecided(s, s.insDecided);
        if (s.turn < 0) { startPlayPhase(s, r); }
        return;
      }
      startPlayPhase(s, r);
    }

    function startPlayPhase(s, rng) {
      var a = findNextActor(s, -1, 0);
      if (!a) { dealerPlay(s, rng); return; }
      s.phase = 'play';
      s.turn = a.seat;
      s.turnHand = a.hand;
    }

    function dealerPlay(s, rng) {
      var r = rngOf(rng), i, h;
      s.holeHidden = false;
      var anyLive = false;
      for (i = 0; i < s.n; i++) {
        if (!s.active[i]) continue;
        for (h = 0; h < s.hands[i].length; h++) if (!s.hands[i][h].bust) anyLive = true;
      }
      var dv = handValue(s.dealerHand);
      s.dealerNatural = (s.dealerHand.length === 2 && dv.total === 21);
      if (!s.dealerNatural && anyLive) {
        while (handValue(s.dealerHand).total < 17) {
          if (!s.shoe.length) s.shoe = shuffle(makeDeck(s.decks), r);
          s.dealerHand.push(s.shoe.pop());
        }
      }
      dv = handValue(s.dealerHand);
      s.dealerTotal = dv.total;
      pushLog(s, '🎩 딜러: ' + cardsText(s.dealerHand) + ' (' + dv.total + ')' + (dv.total > 21 ? ' — 버스트!' : ''));
      settle(s);
    }

    function settle(s) {
      var i, h;
      var dv = s.dealerTotal, dBJ = s.dealerNatural;
      var seats = [];
      for (i = 0; i < s.n; i++) {
        if (!s.active[i]) continue;
        var hs = s.hands[i], hres = [], delta = 0;
        for (h = 0; h < hs.length; h++) {
          var hand = hs[h];
          var bet = hand.bet;
          var v = handValue(hand.cards);
          var isNat = !!(hand.natural && !hand.split && hand.cards.length === 2 && v.total === 21);
          var res, payout = 0, dVal = 0;
          if (v.total > 21) { res = 'bust'; payout = 0; dVal = -bet; hand.bust = true; }
          else if (isNat && dBJ) { res = 'push'; payout = bet; dVal = 0; }
          else if (isNat) { res = 'blackjack'; payout = bet + Math.floor(bet * 3 / 2); dVal = Math.floor(bet * 3 / 2); }
          else if (dBJ) { res = 'lose'; payout = 0; dVal = -bet; }
          else if (dv > 21) { res = 'win'; payout = bet * 2; dVal = bet; }
          else if (v.total > dv) { res = 'win'; payout = bet * 2; dVal = bet; }
          else if (v.total === dv) { res = 'push'; payout = bet; dVal = 0; }
          else { res = 'lose'; payout = 0; dVal = -bet; }
          s.chips[i] += payout;
          delta += dVal;
          hres.push({ cards: hand.cards.slice(), cardsText: cardsText(hand.cards), bet: bet, total: v.total, result: res, delta: dVal, doubled: !!hand.doubled, split: !!hand.split, natural: isNat });
        }
        var insRes = 'none', insDelta = 0, insPayout = 0;
        if (s.insTaken[i]) {
          if (dBJ) { insRes = 'win'; insPayout = s.insBet[i] * 3; insDelta = s.insBet[i] * 2; }
          else { insRes = 'lose'; insPayout = 0; insDelta = -s.insBet[i]; }
          s.chips[i] += insPayout;
          delta += insDelta;
          pushLog(s, '🛡️ ' + s.names[i] + ' 보험 ' + (insRes === 'win' ? '적중 +' + insDelta : '실패 ' + insDelta));
        }
        seats.push({
          seat: i, name: s.names[i], hands: hres, delta: delta,
          insurance: { taken: !!s.insTaken[i], bet: s.insBet[i], result: insRes, delta: insDelta },
          chips: s.chips[i]
        });
      }
      var parts = [];
      for (i = 0; i < seats.length; i++) {
        var sgn = seats[i].delta > 0 ? '+' : '';
        parts.push(seats[i].name + ' ' + sgn + seats[i].delta);
      }
      s.roundResult = {
        roundNo: s.roundNo,
        dealer: { cards: s.dealerHand.slice(), cardsText: cardsText(s.dealerHand), total: dv, blackjack: dBJ, bust: dv > 21 },
        seats: seats,
        text: '딜러 ' + dv + (dBJ ? ' 블랙잭' : (dv > 21 ? ' 버스트' : '')) + ' · ' + parts.join(' / ')
      };
      s.phase = 'roundEnd';
      s.turn = -1;
      pushLog(s, '📊 ' + s.roundResult.text);
      var canContinue = false;
      for (i = 0; i < s.n; i++) if (s.chips[i] >= s.minBet) canContinue = true;
      if (s.roundNo >= s.maxRounds || !canContinue) finishGame(s);
    }

    function createState(players, setup, rng) {
      var a = readArgs(players, setup, rng);
      var mode = modeOf(a.setup);
      var cfg = CFG[mode];
      var np = normPlayers(a.players, 1, 6, a.setup);
      var n = np.n, i;
      var s = {
        game: KEY, mode: mode, n: n, names: np.names, isBot: np.isBot,
        chips: fillInt(n, cfg.chips), roundNo: 0, maxRounds: cfg.rounds, decks: cfg.decks,
        minBet: cfg.minBet, maxBet: cfg.maxBet, maxSplits: cfg.maxSplits,
        shoe: shuffle(makeDeck(cfg.decks), rngOf(a.rng)),
        phase: 'bet', turn: 0, turnHand: 0,
        hands: [], active: fillBool(n, false),
        insTaken: fillBool(n, false), insDecided: fillBool(n, false), insBet: fillInt(n, 0),
        dealerHand: [], holeHidden: true, dealerTotal: -1, dealerNatural: false,
        roundResult: null, result: null, winnerSeat: -1,
        over: false, seq: 0, log: []
      };
      for (i = 0; i < n; i++) s.hands.push([]);
      pushLog(s, '🃏 블랙잭 — ' + n + '명 vs 딜러 AI · ' +
        (mode === 'classic' ? '클래식(6덱 · 10라운드 · 베팅 무제한)' : '스피드(2덱 · 3라운드 · 베팅 최대 100)') + ' · 시작 칩 ' + cfg.chips);
      beginRound(s, a.rng);
      return s;
    }

    function applyAction(state, seat, action, rng) {
      var r = rngOf(rng);
      if (!state || typeof state !== 'object') return err(state, '상태가 없습니다');
      var s = clone(state);
      if (s.over) return err(state, '게임이 끝났습니다');
      if (!action || typeof action !== 'object') return err(state, '액션이 없습니다');
      var type = String(action.type || '');
      var i;

      if (s.phase === 'roundEnd') {
        if (type !== 'next') return err(state, '라운드가 끝났습니다 — next로 다음 라운드를 시작하세요');
        beginRound(s, r);
        s.seq = (state.seq || 0) + 1;
        return okState(s);
      }
      if (typeof seat !== 'number' || seat < 0 || seat >= s.n || Math.floor(seat) !== seat) return err(state, '좌석이 올바르지 않습니다');

      if (s.phase === 'bet') {
        if (type !== 'bet') return err(state, '베팅 단계입니다 — bet으로 금액을 정하세요');
        if (s.turn !== seat) return err(state, '베팅 차례가 아닙니다');
        if (!s.active[seat]) return err(state, '이번 라운드에 참가하지 않는 좌석입니다');
        if (s.hands[seat] && s.hands[seat].length) return err(state, '이미 베팅했습니다');
        var rawAmt = action.amount != null ? action.amount : action.bet;
        var amt = Math.floor(Number(rawAmt));
        if (rawAmt == null || !isFinite(amt)) return err(state, '베팅 금액이 올바르지 않습니다');
        if (amt < s.minBet) return err(state, '최소 베팅은 ' + s.minBet + '칩입니다');
        if (amt > s.chips[seat]) return err(state, '가진 칩(' + s.chips[seat] + ')보다 많이 베팅할 수 없습니다');
        if (s.maxBet > 0 && amt > s.maxBet) return err(state, '이 모드의 최대 베팅은 ' + s.maxBet + '칩입니다');
        s.chips[seat] -= amt;
        s.hands[seat] = [newHand(amt)];
        pushLog(s, '💵 ' + s.names[seat] + ' 베팅 ' + amt);
        var nxb = firstBetPending(s);
        if (nxb < 0) dealRound(s, r);
        else s.turn = nxb;
        s.seq = (state.seq || 0) + 1;
        return okState(s);
      }

      if (s.phase === 'insurance') {
        if (s.turn !== seat) return err(state, '보험 결정 차례가 아닙니다');
        if (s.insDecided[seat]) return err(state, '이미 보험을 결정했습니다');
        var take = null;
        if (type === 'insurance') take = (action.take === true || action.take === 'yes' || action.value === true || action.value === 'yes');
        else if (type === 'insure') take = true;
        else if (type === 'decline' || type === 'noinsurance') take = false;
        else return err(state, '보험 여부를 insurance(take:true/false)로 보내세요');
        s.insDecided[seat] = true;
        if (take) {
          var ibet = Math.min(Math.floor(s.hands[seat][0].bet / 2), s.chips[seat]);
          if (ibet > 0) {
            s.chips[seat] -= ibet; s.insBet[seat] = ibet; s.insTaken[seat] = true;
            pushLog(s, '🛡️ ' + s.names[seat] + ' 보험 ' + ibet);
          } else pushLog(s, '🛡️ ' + s.names[seat] + ' 보험 불가 (칩 부족)');
        } else pushLog(s, '🚫 ' + s.names[seat] + ' 보험 안 함');
        var nxi = firstActiveUndecided(s, s.insDecided);
        if (nxi < 0) startPlayPhase(s, r);
        else s.turn = nxi;
        s.seq = (state.seq || 0) + 1;
        return okState(s);
      }

      if (s.phase === 'play') {
        if (s.turn !== seat) return err(state, '차례가 아닙니다');
        var hs = s.hands[seat];
        var hi = s.turnHand;
        if (!hs || !hs[hi]) return err(state, '진행 중인 핸드가 없습니다');
        var hand = hs[hi];
        if (hand.done) return err(state, '이미 끝난 핸드입니다');
        if (type === 'hit') {
          drawCard(s, hand, r);
          var v2 = handValue(hand.cards);
          if (v2.total > 21) { hand.done = true; hand.bust = true; pushLog(s, '💥 ' + s.names[seat] + ' 히트 ' + cardLabel(hand.cards[hand.cards.length - 1]) + ' → ' + v2.total + ' 버스트!'); }
          else if (v2.total === 21) { hand.done = true; pushLog(s, '🂡 ' + s.names[seat] + ' 히트 ' + cardLabel(hand.cards[hand.cards.length - 1]) + ' → 21 스탠드'); }
          else pushLog(s, '🂡 ' + s.names[seat] + ' 히트 ' + cardLabel(hand.cards[hand.cards.length - 1]) + ' → ' + v2.total);
        } else if (type === 'stand') {
          hand.done = true;
          pushLog(s, '✋ ' + s.names[seat] + ' 스탠드 (' + handValue(hand.cards).total + ')');
        } else if (type === 'double') {
          if (hand.cards.length !== 2) return err(state, '더블다운은 첫 두 장일 때만 가능합니다');
          if (s.chips[seat] < hand.bet) return err(state, '더블다운할 칩이 부족합니다');
          s.chips[seat] -= hand.bet;
          hand.bet *= 2;
          hand.doubled = true;
          hand.natural = false;
          drawCard(s, hand, r);
          hand.done = true;
          var v3 = handValue(hand.cards);
          if (v3.total > 21) hand.bust = true;
          pushLog(s, '⏫ ' + s.names[seat] + ' 더블다운 → ' + cardsText(hand.cards) + ' (' + v3.total + ')');
        } else if (type === 'split') {
          if (hand.cards.length !== 2) return err(state, '스플릿은 첫 두 장일 때만 가능합니다');
          if (bjValue(hand.cards[0]) !== bjValue(hand.cards[1])) return err(state, '같은 값의 두 장만 스플릿할 수 있습니다');
          if (hs.length >= 1 + s.maxSplits) return err(state, '더 이상 스플릿할 수 없습니다 (최대 ' + (1 + s.maxSplits) + '핸드)');
          if (s.chips[seat] < hand.bet) return err(state, '스플릿할 칩이 부족합니다');
          var aceSplit = bjValue(hand.cards[0]) === 11;
          var second = hand.cards.pop();
          var nh = newHand(hand.bet);
          nh.cards = [second];
          nh.split = true;
          hand.split = true;
          hand.natural = false;
          s.chips[seat] -= hand.bet;
          hs.splice(hi + 1, 0, nh);
          drawCard(s, hand, r);
          drawCard(s, nh, r);
          if (aceSplit) {
            hand.done = true; nh.done = true;
            pushLog(s, '✂️ ' + s.names[seat] + ' A 스플릿 → 각 한 장 (' + cardsText(hand.cards) + ' / ' + cardsText(nh.cards) + ')');
          } else {
            if (handValue(hand.cards).total === 21) hand.done = true;
            if (handValue(nh.cards).total === 21) nh.done = true;
            pushLog(s, '✂️ ' + s.names[seat] + ' 스플릿 → ' + cardsText(hand.cards) + ' / ' + cardsText(nh.cards));
          }
        } else {
          return err(state, '알 수 없는 블랙잭 액션입니다: ' + (type || '(없음)'));
        }
        var na = findNextActor(s, seat, hi);
        if (!na) dealerPlay(s, r);
        else { s.turn = na.seat; s.turnHand = na.hand; }
        s.seq = (state.seq || 0) + 1;
        return okState(s);
      }
      return err(state, '알 수 없는 단계입니다');
    }

    /* 플레이어 카드·딜러 오픈 카드·진행 정보는 공개. 슈(shoe)와 딜러 홀 카드만 마스킹. */
    function projectForPlayer(state, seat) {
      if (!state) return null;
      var s = clone(state);
      var viewer = (typeof seat === 'number' && seat >= 0 && seat < s.n && Math.floor(seat) === seat) ? seat : -1;
      s.shoe = [];
      s.shoeLeft = Array.isArray(state.shoe) ? state.shoe.length : 0;
      if (s.holeHidden && Array.isArray(s.dealerHand) && s.dealerHand.length > 1) {
        var dh = [s.dealerHand[0]];
        for (var k = 1; k < s.dealerHand.length; k++) dh.push(-1);
        s.dealerHand = dh;
        s.dealerTotal = -1;
        s.dealerNatural = false;
      }
      s.viewer = viewer;
      return s;
    }

    function fixRoundResult(rr, s) {
      if (!rr || typeof rr !== 'object' || Array.isArray(rr)) return null;
      var d = (rr.dealer && typeof rr.dealer === 'object') ? rr.dealer : {};
      var dc = fixCardArr(d.cards);
      var dealer = { cards: dc, cardsText: cardsText(dc), total: intOr(d.total, -1), blackjack: !!d.blackjack, bust: !!d.bust };
      var seats = toArr(rr.seats).filter(function (o) { return o && typeof o === 'object' && !Array.isArray(o); }).map(function (o) {
        var hands = toArr(o.hands).filter(function (x) { return x && typeof x === 'object' && !Array.isArray(x); }).map(function (x) {
          var cards = fixCardArr(x.cards);
          return {
            cards: cards, cardsText: typeof x.cardsText === 'string' ? x.cardsText : cardsText(cards),
            bet: intOr(x.bet, 0), total: intOr(x.total, 0), result: String(x.result == null ? '' : x.result),
            delta: intOr(x.delta, 0), doubled: !!x.doubled, split: !!x.split, natural: !!x.natural
          };
        });
        var ins = (o.insurance && typeof o.insurance === 'object') ? o.insurance : {};
        return {
          seat: intOr(o.seat, 0), name: String(o.name == null ? '' : o.name), hands: hands,
          delta: intOr(o.delta, 0), chips: intOr(o.chips, 0),
          insurance: { taken: !!ins.taken, bet: intOr(ins.bet, 0), result: String(ins.result == null ? 'none' : ins.result), delta: intOr(ins.delta, 0) }
        };
      });
      return { roundNo: intOr(rr.roundNo, s.roundNo), dealer: dealer, seats: seats, text: String(rr.text == null ? '' : rr.text) };
    }

    function normalize(state) {
      if (!state || typeof state !== 'object') return state;
      var s = clone(state);
      var n = fixCommon(s, Number(s.n) || 1, KEY, 1, 6);
      var i;
      s.mode = s.mode === 'classic' ? 'classic' : 'speed';
      var cfg = CFG[s.mode];
      s.chips = fixIntArr(s.chips, n, cfg.chips);
      for (i = 0; i < n; i++) if (s.chips[i] < 0) s.chips[i] = 0;
      s.roundNo = Math.max(0, intOr(s.roundNo, 0));
      s.maxRounds = intOr(s.maxRounds, cfg.rounds);
      s.decks = intOr(s.decks, cfg.decks);
      s.minBet = intOr(s.minBet, cfg.minBet);
      s.maxBet = intOr(s.maxBet, cfg.maxBet);
      s.maxSplits = intOr(s.maxSplits, cfg.maxSplits);
      s.shoe = fixCardArr(s.shoe);
      s.phase = ['bet', 'insurance', 'play', 'roundEnd', 'over'].indexOf(s.phase) >= 0 ? s.phase : 'bet';
      s.turn = (typeof s.turn === 'number' && isFinite(s.turn)) ? Math.floor(s.turn) : -1;
      s.turnHand = Math.max(0, intOr(s.turnHand, 0));
      s.active = fixBoolArr(s.active, n, false);
      s.insTaken = fixBoolArr(s.insTaken, n, false);
      s.insDecided = fixBoolArr(s.insDecided, n, true);
      s.insBet = fixIntArr(s.insBet, n, 0);
      var hs = fixArr(s.hands, n, null);
      for (i = 0; i < n; i++) {
        hs[i] = toArr(hs[i]).filter(function (o) { return o && typeof o === 'object' && !Array.isArray(o); }).map(function (h) {
          return {
            cards: fixCardArr(h.cards), bet: intOr(h.bet, 0), done: !!h.done, doubled: !!h.doubled,
            split: !!h.split, natural: !!h.natural, bust: !!h.bust
          };
        });
      }
      s.hands = hs;
      s.dealerHand = fixCardArr(s.dealerHand);
      s.holeHidden = !!s.holeHidden;
      s.dealerTotal = intOr(s.dealerTotal, -1);
      s.dealerNatural = !!s.dealerNatural;
      s.roundResult = fixRoundResult(s.roundResult, s);
      var rs = objOrNull(s.result);
      if (rs) {
        s.result = {
          champions: toArr(rs.champions, 0).filter(function (x) { return typeof x === 'number'; }),
          chips: toArr(rs.chips, 0).map(function (x) { return intOr(x, 0); }),
          rounds: intOr(rs.rounds, s.roundNo),
          text: String(rs.text == null ? '' : rs.text)
        };
      } else s.result = null;
      s.winnerSeat = (typeof s.winnerSeat === 'number' && isFinite(s.winnerSeat)) ? Math.floor(s.winnerSeat) : -1;
      if (s.phase === 'over') s.over = true;
      return s;
    }

    function botPlayDecision(state, seat, hi, r) {
      var hand = state.hands[seat][hi];
      var cards = hand.cards;
      var v = handValue(cards);
      var chips = state.chips[seat];
      var upCard = state.dealerHand.length ? state.dealerHand[0] : -1;
      var up = isCard(upCard) ? bjValue(upCard) : 10;
      var canDouble = cards.length === 2 && chips >= hand.bet && !hand.doubled;
      var canSplit = cards.length === 2 && bjValue(cards[0]) === bjValue(cards[1]) && (state.hands[seat].length < 1 + state.maxSplits) && chips >= hand.bet;
      if (canSplit) {
        var pv = bjValue(cards[0]);
        if (pv === 11 || pv === 8) return { type: 'split' };
        if ((pv === 2 || pv === 3 || pv === 7) && up >= 2 && up <= 7) return { type: 'split' };
        if (pv === 6 && up >= 2 && up <= 6) return { type: 'split' };
        if (pv === 9 && up >= 2 && up <= 6) return { type: 'split' };
      }
      if (v.soft) {
        if (v.total >= 19) return { type: 'stand' };
        if (v.total === 18) return (up >= 3 && up <= 6) ? { type: 'stand' } : { type: 'hit' };
        if (v.total === 17 && canDouble && up >= 3 && up <= 6) return { type: 'double' };
        if (v.total >= 15 && v.total <= 16 && canDouble && up >= 4 && up <= 6) return { type: 'double' };
        if (v.total >= 13 && v.total <= 14 && canDouble && up >= 5 && up <= 6) return { type: 'double' };
        return { type: 'hit' };
      }
      if (v.total >= 17) return { type: 'stand' };
      if (v.total >= 13 && up <= 6) return { type: 'stand' };
      if (v.total === 12 && up >= 4 && up <= 6) return { type: 'stand' };
      if (v.total === 11 && canDouble) return { type: 'double' };
      if (v.total === 10 && up <= 9 && canDouble) return { type: 'double' };
      if (v.total === 9 && up >= 3 && up <= 6 && canDouble) return { type: 'double' };
      return { type: 'hit' };
    }

    function nextBotAction(state, seat, rng) {
      if (!state || typeof state !== 'object' || state.over) return null;
      var r = rngOf(rng);
      if (state.phase === 'roundEnd') return seat === 0 ? { type: 'next' } : null;
      if (state.turn !== seat) return null;
      if (state.phase === 'bet') {
        if (!state.active[seat] || (state.hands[seat] && state.hands[seat].length)) return null;
        var chips = state.chips[seat];
        var target = Math.floor(chips * 0.08 / 10) * 10;
        if (target < state.minBet) target = state.minBet;
        if (state.maxBet > 0 && target > state.maxBet) target = state.maxBet;
        if (target > chips) target = chips;
        if (target < state.minBet) return null;
        return { type: 'bet', amount: target };
      }
      if (state.phase === 'insurance') {
        if (state.insDecided[seat]) return null;
        return { type: 'insurance', take: false };
      }
      if (state.phase === 'play') {
        var hs = state.hands[seat];
        var hi = state.turnHand;
        if (!hs || !hs[hi] || hs[hi].done) return null;
        return botPlayDecision(state, seat, hi, r);
      }
      return null;
    }

    function legalActions(state, seat) {
      var out = [];
      if (!state || state.over) return out;
      if (state.phase === 'roundEnd') { out.push({ type: 'next', label: '다음 라운드' }); return out; }
      if (state.phase === 'bet') {
        if (state.turn !== seat || !state.active[seat]) return out;
        var chips = state.chips[seat];
        var max = (state.maxBet > 0) ? Math.min(state.maxBet, chips) : chips;
        out.push({ type: 'bet', min: state.minBet, max: max, label: '베팅 (최소 ' + state.minBet + ' / 최대 ' + max + ')' });
        return out;
      }
      if (state.phase === 'insurance') {
        if (state.turn !== seat || state.insDecided[seat]) return out;
        out.push({ type: 'insurance', take: true, amount: Math.min(Math.floor(state.hands[seat][0].bet / 2), state.chips[seat]), label: '보험 들기' });
        out.push({ type: 'insurance', take: false, label: '보험 안 함' });
        return out;
      }
      if (state.phase === 'play') {
        if (state.turn !== seat) return out;
        var hs = state.hands[seat] || [], hi = state.turnHand, hand = hs[hi];
        if (!hand || hand.done) return out;
        out.push({ type: 'hit', label: '히트' });
        out.push({ type: 'stand', label: '스탠드' });
        if (hand.cards.length === 2 && state.chips[seat] >= hand.bet) out.push({ type: 'double', label: '더블다운' });
        if (hand.cards.length === 2 && bjValue(hand.cards[0]) === bjValue(hand.cards[1])
            && hs.length < 1 + state.maxSplits && state.chips[seat] >= hand.bet) out.push({ type: 'split', label: '스플릿' });
        return out;
      }
      return out;
    }

    function renderView(state, seat) {
      if (!state) return null;
      var p = projectForPlayer(state, seat);
      var viewer = p.viewer;
      var seats = [], i, h;
      for (i = 0; i < p.n; i++) {
        var hs = p.hands[i] || [];
        var hands = [];
        for (h = 0; h < hs.length; h++) {
          var hand = hs[h];
          var v = handValue(hand.cards);
          hands.push({
            cards: hand.cards.slice(), cardsText: cardsText(hand.cards), bet: hand.bet,
            total: v.total, soft: v.soft, done: !!hand.done, bust: v.total > 21,
            doubled: !!hand.doubled, split: !!hand.split, natural: !!hand.natural
          });
        }
        var status;
        if (!p.active[i]) status = (p.phase === 'bet' ? '관전(칩 부족)' : '관전');
        else if (p.phase === 'bet') status = hands.length ? '베팅 완료' : (p.turn === i ? '베팅 차례' : '베팅 대기');
        else if (p.phase === 'insurance') status = p.insDecided[i] ? '보험 결정 완료' : (p.turn === i ? '보험 결정 차례' : '보험 결정 대기');
        else if (p.phase === 'play') status = (p.turn === i) ? '플레이 차례' : (allDone(hands) ? '완료' : '대기');
        else status = '완료';
        seats.push({
          seat: i, name: p.names[i], isBot: !!p.isBot[i], isMe: i === viewer,
          active: !!p.active[i], chips: p.chips[i], hands: hands,
          insurance: { taken: !!p.insTaken[i], decided: !!p.insDecided[i], bet: p.insBet[i] },
          status: status
        });
      }
      var dh = p.dealerHand || [];
      return {
        key: KEY, name: '블랙잭', mode: p.mode, phase: p.phase, over: !!p.over, viewer: viewer, n: p.n,
        roundNo: p.roundNo, maxRounds: p.maxRounds, minBet: p.minBet, maxBet: p.maxBet,
        dealer: {
          cards: dh.slice(), cardsText: cardsText(dh.filter(isCard)), hidden: !!p.holeHidden,
          hiddenCount: p.holeHidden ? Math.max(0, dh.length - 1) : 0,
          total: p.holeHidden ? -1 : p.dealerTotal, upText: dh.length ? cardLabel(dh[0]) : '',
          blackjack: !!p.dealerNatural
        },
        turn: p.turn, turnHand: p.turnHand,
        seats: seats,
        my: viewer >= 0 ? { seat: viewer, hands: seats[viewer].hands, chips: p.chips[viewer], insurance: seats[viewer].insurance } : null,
        roundResult: p.roundResult || null, result: p.result || null,
        legal: legalActions(state, viewer),
        status: p.over ? '게임 종료' : (p.phase === 'roundEnd' ? '라운드 종료' : (p.turn === viewer ? '내 차례' : (p.turn >= 0 ? p.names[p.turn] + ' 차례' : '진행 중'))),
        log: (p.log || []).slice(-12)
      };
    }
    function allDone(hands) {
      for (var i = 0; i < hands.length; i++) if (!hands[i].done && !hands[i].bust) return false;
      return true;
    }

    function onAction(state, seat, action) {
      var res = applyAction(state, seat, action, function () { return 0.5; });
      return {
        ok: !!(res && res.ok), error: (res && res.error) ? res.error : null,
        seat: seat, type: action && action.type != null ? action.type : null,
        phaseAfter: res && res.state ? res.state.phase : null,
        turnAfter: res && res.state ? res.state.turn : null
      };
    }

    return {
      key: KEY,
      createState: createState, applyAction: applyAction, projectForPlayer: projectForPlayer,
      normalize: normalize, nextBotAction: nextBotAction, renderView: renderView, onAction: onAction,
      legalActions: legalActions,
      helpers: { bjValue: bjValue, handValue: handValue, isAce: isAce }
    };
  })();

  /* =====================================================================
     6. 바카라 (baccarat) — 1~8인 · 봇 지원 · 가상 칩 전용
     ---------------------------------------------------------------------
     · 베팅: 플레이어(P) 1:1 · 뱅커(B) 1:1(승리 시 5% 수수료) · 타이(T) 8:1(타이면 P/B 베팅은 푸시)
             페어(P페어/B페어: 첫 두 장 같은 숫자) 11:1
     · 정통 드로잉 룰
         - 내추럴: 어느 쪽이든 두 장 합 8·9 → 더 이상 받지 않음
         - 플레이어: 0~5 → 세 번째 장 받음 · 6~7 → 스탠드
         - 뱅커(플레이어가 스탠드하면): 0~5 받음 · 6~7 스탠드
         - 뱅커(플레이어가 세 번째 장 T를 받으면):
             0~2 항상 받음 · 3 → T≠8 · 4 → T=2~7 · 5 → T=4~7 · 6 → T=6·7 · 7 → 스탠드
         - 합계는 끝자리(모듈러 10) · 9에 가까운 쪽 승리
     · ⚡ 스피드: 시작 칩 500 · 4덱 슈 · 5라운드
     · 👑 클래식: 시작 칩 1,000 · 8덱 슈 · 10라운드
     · phase: 'bet' → 'roundEnd' → 'over'
     · 액션: { type:'bet', main:'P'|'B'|'T', amount, pair:'P'|'B'|null, pairAmount }
              { type:'skip' }  (이번 라운드 건너뛰기)
              { type:'next' }  (phase 'roundEnd')
     ===================================================================== */
  var Baccarat = (function () {
    var KEY = 'baccarat';
    var CFG = {
      speed:   { chips: 500,  rounds: 5,  decks: 4, minBet: 10 },
      classic: { chips: 1000, rounds: 10, decks: 8, minBet: 10 }
    };

    function baccValue(c) { var r = rankOf(c); return r >= 10 ? 0 : r; }
    function baccTotal(cards) {
      var t = 0;
      for (var i = 0; i < (cards || []).length; i++) if (isCard(cards[i])) t += baccValue(cards[i]);
      return t % 10;
    }

    /* 정통 드로잉 룰 — pCards[2], bCards[2], draw()는 다음 카드 반환 */
    function resolveBaccarat(pCards, bCards, drawFn) {
      var p = (pCards || []).slice(), b = (bCards || []).slice();
      var pT = baccTotal(p), bT = baccTotal(b);
      var natural = false, pThird = -1, bThird = -1, pDraw = false, bDraw = false;
      if (pT >= 8 || bT >= 8) {
        natural = true;
      } else {
        if (pT <= 5) { pThird = drawFn(); p.push(pThird); pDraw = true; }
        if (!pDraw) {
          if (bT <= 5) { bThird = drawFn(); b.push(bThird); bDraw = true; }
        } else {
          var t = baccValue(pThird);
          var need = false;
          if (bT <= 2) need = true;
          else if (bT === 3) need = (t !== 8);
          else if (bT === 4) need = (t >= 2 && t <= 7);
          else if (bT === 5) need = (t >= 4 && t <= 7);
          else if (bT === 6) need = (t === 6 || t === 7);
          else need = false;
          if (need) { bThird = drawFn(); b.push(bThird); bDraw = true; }
        }
      }
      var pTotal = baccTotal(p), bTotal = baccTotal(b);
      var outcome = pTotal > bTotal ? 'P' : (bTotal > pTotal ? 'B' : 'T');
      return {
        p: p, b: b, pTotal: pTotal, bTotal: bTotal, natural: natural,
        pThird: pThird, bThird: bThird, pDraw: pDraw, bDraw: bDraw, outcome: outcome,
        pPair: rankOf(p[0]) === rankOf(p[1]), bPair: rankOf(b[0]) === rankOf(b[1])
      };
    }

    function parseMain(v) {
      if (v == null) return null;
      var t = String(v).toLowerCase();
      if (t === 'p' || t === 'player' || t === '플레이어') return 'P';
      if (t === 'b' || t === 'banker' || t === '뱅커') return 'B';
      if (t === 't' || t === 'tie' || t === '타이') return 'T';
      return null;
    }
    function parsePair(v) {
      if (v == null || v === false || v === '' || v === 'none') return null;
      var t = String(v).toLowerCase();
      if (t === 'p' || t === 'player' || t === '플레이어') return 'P';
      if (t === 'b' || t === 'banker' || t === '뱅커') return 'B';
      return null;
    }
    function zeroBets() { return { p: 0, b: 0, t: 0, pp: 0, bp: 0 }; }
    function fixBets(v) {
      var o = (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
      return {
        p: Math.max(0, intOr(o.p, 0)), b: Math.max(0, intOr(o.b, 0)), t: Math.max(0, intOr(o.t, 0)),
        pp: Math.max(0, intOr(o.pp, 0)), bp: Math.max(0, intOr(o.bp, 0))
      };
    }

    function finishGame(s) {
      s.over = true; s.phase = 'over'; s.turn = -1;
      var maxC = -1, champs = [], i;
      for (i = 0; i < s.n; i++) {
        if (s.chips[i] > maxC) { maxC = s.chips[i]; champs = [i]; }
        else if (s.chips[i] === maxC) champs.push(i);
      }
      s.winnerSeat = champs.length === 1 ? champs[0] : -1;
      var names = [];
      for (i = 0; i < champs.length; i++) names.push(s.names[champs[i]]);
      s.result = { champions: champs, chips: s.chips.slice(), rounds: s.roundNo, text: '🏆 ' + names.join(', ') + ' 최다 칩 ' + maxC };
      pushLog(s, s.result.text);
    }

    function beginRound(s, rng) {
      var i;
      if (s.roundNo >= s.maxRounds) { finishGame(s); return; }
      s.bets = [];
      s.betDone = fillBool(s.n, true);
      var any = false;
      for (i = 0; i < s.n; i++) {
        s.bets.push(zeroBets());
        if (s.chips[i] >= s.minBet) { s.betDone[i] = false; any = true; }
      }
      if (!any) { finishGame(s); return; }
      s.roundNo++;
      s.phase = 'bet';
      s.table = null;
      s.roundResult = null;
      s.turn = -1;
      for (i = 0; i < s.n; i++) if (!s.betDone[i]) { s.turn = i; break; }
      pushLog(s, '── ' + s.roundNo + '/' + s.maxRounds + '라운드 · 플레이어/뱅커/타이(+페어)에 베팅하세요 (최소 ' + s.minBet + ')');
    }

    function tableText(res) {
      var parts = [];
      parts.push('플레이어 ' + cardsText(res.p) + ' = ' + res.pTotal);
      parts.push('뱅커 ' + cardsText(res.b) + ' = ' + res.bTotal);
      if (res.natural) parts.push('내추럴!');
      return parts.join(' · ') + ' → ' + (res.outcome === 'P' ? '플레이어 승' : (res.outcome === 'B' ? '뱅커 승' : '타이'));
    }

    function runRound(s, rng) {
      var r = rngOf(rng), i;
      if (s.shoe.length < 12) {
        s.shoe = shuffle(makeDeck(s.decks), r);
        pushLog(s, '🔄 슈를 새로 섞었습니다 (' + s.decks + '덱)');
      }
      var p = [], b = [];
      p.push(s.shoe.pop()); b.push(s.shoe.pop()); p.push(s.shoe.pop()); b.push(s.shoe.pop());
      var drawFn = function () {
        if (!s.shoe.length) s.shoe = shuffle(makeDeck(s.decks), r);
        return s.shoe.pop();
      };
      var res = resolveBaccarat(p, b, drawFn);
      s.table = {
        p: res.p.slice(), b: res.b.slice(), pTotal: res.pTotal, bTotal: res.bTotal, natural: res.natural,
        pThird: res.pThird, bThird: res.bThird, pDraw: res.pDraw, bDraw: res.bDraw, outcome: res.outcome,
        pPair: res.pPair, bPair: res.bPair, text: tableText(res)
      };
      pushLog(s, '🎴 ' + s.table.text);
      var seats = [];
      for (i = 0; i < s.n; i++) {
        var bt = fixBets(s.bets[i]);
        var staked = bt.p + bt.b + bt.t + bt.pp + bt.bp;
        if (staked <= 0) continue;
        var ret = 0, notes = [];
        if (res.outcome === 'P') {
          if (bt.p > 0) { ret += bt.p * 2; notes.push('플레이어 승 +' + bt.p); }
        } else if (res.outcome === 'B') {
          if (bt.b > 0) { var bwin = Math.floor(bt.b * 0.95); ret += bt.b + bwin; notes.push('뱅커 승 +' + bwin + ' (수수료 5%)'); }
        } else {
          if (bt.p > 0 || bt.b > 0) { ret += bt.p + bt.b; notes.push('타이 — P/B 베팅 반환'); }
          if (bt.t > 0) { ret += bt.t * 9; notes.push('타이 적중 +' + bt.t * 8); }
        }
        if (bt.t > 0 && res.outcome !== 'T') notes.push('타이 실패 -' + bt.t);
        if (bt.pp > 0) {
          if (res.pPair) { ret += bt.pp * 12; notes.push('플레이어 페어 적중 +' + bt.pp * 11); }
          else notes.push('플레이어 페어 실패');
        }
        if (bt.bp > 0) {
          if (res.bPair) { ret += bt.bp * 12; notes.push('뱅커 페어 적중 +' + bt.bp * 11); }
          else notes.push('뱅커 페어 실패');
        }
        s.chips[i] += ret;
        seats.push({
          seat: i, name: s.names[i], bets: bt, staked: staked, payout: ret, delta: ret - staked,
          chips: s.chips[i], notes: notes
        });
      }
      var parts = [];
      for (i = 0; i < seats.length; i++) {
        var sg = seats[i].delta > 0 ? '+' : '';
        parts.push(seats[i].name + ' ' + sg + seats[i].delta);
      }
      s.roundResult = { roundNo: s.roundNo, table: s.table, seats: seats, text: s.table.text + ' · ' + parts.join(' / ') };
      s.phase = 'roundEnd';
      s.turn = -1;
      var canContinue = false;
      for (i = 0; i < s.n; i++) if (s.chips[i] >= s.minBet) canContinue = true;
      if (s.roundNo >= s.maxRounds || !canContinue) finishGame(s);
    }

    function createState(players, setup, rng) {
      var a = readArgs(players, setup, rng);
      var mode = modeOf(a.setup);
      var cfg = CFG[mode];
      var np = normPlayers(a.players, 1, 8, a.setup);
      var n = np.n, i;
      var s = {
        game: KEY, mode: mode, n: n, names: np.names, isBot: np.isBot,
        chips: fillInt(n, cfg.chips), roundNo: 0, maxRounds: cfg.rounds, decks: cfg.decks, minBet: cfg.minBet,
        shoe: shuffle(makeDeck(cfg.decks), rngOf(a.rng)),
        bets: [], betDone: fillBool(n, true), turn: -1,
        phase: 'bet', table: null, roundResult: null, result: null, winnerSeat: -1,
        over: false, seq: 0, log: []
      };
      for (i = 0; i < n; i++) s.bets.push(zeroBets());
      pushLog(s, '🎴 바카라 — ' + n + '명 · ' + (mode === 'classic' ? '클래식(8덱 · 10라운드)' : '스피드(4덱 · 5라운드)') +
        ' · 시작 칩 ' + cfg.chips + ' · 뱅커 승 5% 수수료 · 타이 8:1 · 페어 11:1');
      beginRound(s, a.rng);
      return s;
    }

    function applyAction(state, seat, action, rng) {
      var r = rngOf(rng);
      if (!state || typeof state !== 'object') return err(state, '상태가 없습니다');
      var s = clone(state);
      if (s.over) return err(state, '게임이 끝났습니다');
      if (!action || typeof action !== 'object') return err(state, '액션이 없습니다');
      var type = String(action.type || '');

      if (s.phase === 'roundEnd') {
        if (type !== 'next') return err(state, '라운드가 끝났습니다 — next로 다음 라운드를 시작하세요');
        beginRound(s, r);
        s.seq = (state.seq || 0) + 1;
        return okState(s);
      }
      if (typeof seat !== 'number' || seat < 0 || seat >= s.n || Math.floor(seat) !== seat) return err(state, '좌석이 올바르지 않습니다');
      if (s.phase !== 'bet') return err(state, '지금은 베팅할 수 없습니다');
      if (s.turn !== seat) return err(state, '베팅 차례가 아닙니다');
      if (s.betDone[seat]) return err(state, '이미 베팅을 마쳤습니다');

      var nxb;
      if (type === 'skip') {
        s.betDone[seat] = true;
        pushLog(s, '⏭️ ' + s.names[seat] + ' 이번 라운드 건너뜀');
      } else if (type === 'bet') {
        var b = zeroBets();
        var main = parseMain(action.main != null ? action.main : (action.side != null ? action.side : action.on));
        var amtRaw = action.amount;
        var amount = (amtRaw == null || amtRaw === '') ? 0 : Math.floor(Number(amtRaw));
        if (main) {
          if (!isFinite(amount) || amount <= 0) return err(state, '메인 베팅 금액(amount)이 올바르지 않습니다');
          if (main === 'P') b.p = amount; else if (main === 'B') b.b = amount; else b.t = amount;
        } else if (amount > 0) {
          return err(state, '베팅 대상(main)을 P/B/T 중에서 고르세요');
        }
        var pair = parsePair(action.pair);
        var pRaw = action.pairAmount != null ? action.pairAmount : (action.pairBet != null ? action.pairBet : 0);
        var pamt = Math.floor(Number(pRaw));
        if (pair) {
          if (!isFinite(pamt) || pamt <= 0) return err(state, '페어 베팅 금액(pairAmount)이 올바르지 않습니다');
          if (pair === 'P') b.pp = pamt; else b.bp = pamt;
        }
        var total = b.p + b.b + b.t + b.pp + b.bp;
        if (total <= 0) return err(state, '베팅 금액이 없습니다 (최소 ' + s.minBet + '칩) — 건너뛰려면 skip');
        if (total < s.minBet) return err(state, '최소 베팅은 ' + s.minBet + '칩입니다');
        if (total > s.chips[seat]) return err(state, '가진 칩(' + s.chips[seat] + ')보다 많이 베팅할 수 없습니다');
        s.chips[seat] -= total;
        s.bets[seat] = b;
        s.betDone[seat] = true;
        var lbl = [];
        if (b.p > 0) lbl.push('플레이어 ' + b.p);
        if (b.b > 0) lbl.push('뱅커 ' + b.b);
        if (b.t > 0) lbl.push('타이 ' + b.t);
        if (b.pp > 0) lbl.push('P페어 ' + b.pp);
        if (b.bp > 0) lbl.push('B페어 ' + b.bp);
        pushLog(s, '💵 ' + s.names[seat] + ' 베팅 — ' + lbl.join(' · '));
      } else {
        return err(state, '알 수 없는 바카라 액션입니다: ' + (type || '(없음)'));
      }

      nxb = -1;
      for (var i = 0; i < s.n; i++) if (!s.betDone[i]) { nxb = i; break; }
      if (nxb < 0) runRound(s, r);
      else s.turn = nxb;
      s.seq = (state.seq || 0) + 1;
      return okState(s);
    }

    /* 슈(남은 카드)만 비밀 — 배분된 카드·결과는 모두 공개 */
    function projectForPlayer(state, seat) {
      if (!state) return null;
      var s = clone(state);
      var viewer = (typeof seat === 'number' && seat >= 0 && seat < s.n && Math.floor(seat) === seat) ? seat : -1;
      s.shoe = [];
      s.shoeLeft = Array.isArray(state.shoe) ? state.shoe.length : 0;
      s.bets = (state.bets || []).map(fixBets);
      s.viewer = viewer;
      return s;
    }

    function fixTable(t) {
      if (!t || typeof t !== 'object' || Array.isArray(t)) return null;
      var p = fixCardArr(t.p), b = fixCardArr(t.b);
      return {
        p: p, b: b, pTotal: intOr(t.pTotal, baccTotal(p)), bTotal: intOr(t.bTotal, baccTotal(b)),
        natural: !!t.natural,
        pThird: isCard(t.pThird) ? t.pThird : -1, bThird: isCard(t.bThird) ? t.bThird : -1,
        pDraw: !!t.pDraw, bDraw: !!t.bDraw,
        outcome: (t.outcome === 'P' || t.outcome === 'B' || t.outcome === 'T') ? t.outcome : 'T',
        pPair: !!t.pPair, bPair: !!t.bPair,
        text: String(t.text == null ? '' : t.text)
      };
    }
    function fixRoundResult(rr, s) {
      if (!rr || typeof rr !== 'object' || Array.isArray(rr)) return null;
      var seats = toArr(rr.seats).filter(function (o) { return o && typeof o === 'object' && !Array.isArray(o); }).map(function (o) {
        return {
          seat: intOr(o.seat, 0), name: String(o.name == null ? '' : o.name), bets: fixBets(o.bets),
          staked: intOr(o.staked, 0), payout: intOr(o.payout, 0), delta: intOr(o.delta, 0), chips: intOr(o.chips, 0),
          notes: toArr(o.notes).map(function (x) { return String(x); })
        };
      });
      return { roundNo: intOr(rr.roundNo, s.roundNo), table: fixTable(rr.table), seats: seats, text: String(rr.text == null ? '' : rr.text) };
    }

    function normalize(state) {
      if (!state || typeof state !== 'object') return state;
      var s = clone(state);
      var n = fixCommon(s, Number(s.n) || 1, KEY, 1, 8);
      var i;
      s.mode = s.mode === 'classic' ? 'classic' : 'speed';
      var cfg = CFG[s.mode];
      s.chips = fixIntArr(s.chips, n, cfg.chips);
      for (i = 0; i < n; i++) if (s.chips[i] < 0) s.chips[i] = 0;
      s.roundNo = Math.max(0, intOr(s.roundNo, 0));
      s.maxRounds = intOr(s.maxRounds, cfg.rounds);
      s.decks = intOr(s.decks, cfg.decks);
      s.minBet = intOr(s.minBet, cfg.minBet);
      s.shoe = fixCardArr(s.shoe);
      var bs = toArr(s.bets);
      s.bets = [];
      for (i = 0; i < n; i++) s.bets.push(fixBets(bs[i]));
      s.betDone = fixBoolArr(s.betDone, n, true);
      s.turn = (typeof s.turn === 'number' && isFinite(s.turn)) ? Math.floor(s.turn) : -1;
      s.phase = ['bet', 'roundEnd', 'over'].indexOf(s.phase) >= 0 ? s.phase : 'bet';
      s.table = fixTable(s.table);
      s.roundResult = fixRoundResult(s.roundResult, s);
      var rs = objOrNull(s.result);
      if (rs) {
        s.result = {
          champions: toArr(rs.champions, 0).filter(function (x) { return typeof x === 'number'; }),
          chips: toArr(rs.chips, 0).map(function (x) { return intOr(x, 0); }),
          rounds: intOr(rs.rounds, s.roundNo),
          text: String(rs.text == null ? '' : rs.text)
        };
      } else s.result = null;
      s.winnerSeat = (typeof s.winnerSeat === 'number' && isFinite(s.winnerSeat)) ? Math.floor(s.winnerSeat) : -1;
      if (s.phase === 'over') s.over = true;
      return s;
    }

    function nextBotAction(state, seat, rng) {
      if (!state || typeof state !== 'object' || state.over) return null;
      var r = rngOf(rng);
      if (state.phase === 'roundEnd') return seat === 0 ? { type: 'next' } : null;
      if (state.phase !== 'bet' || state.turn !== seat) return null;
      if (state.betDone[seat]) return null;
      var chips = state.chips[seat];
      if (chips < state.minBet) return null;
      var unit = Math.floor(chips * 0.05 / 10) * 10;
      if (unit < state.minBet) unit = state.minBet;
      if (unit > chips) unit = chips;
      var roll = r();
      var main = roll < 0.48 ? 'B' : (roll < 0.85 ? 'P' : 'T');
      var amount = main === 'T' ? Math.max(state.minBet, Math.floor(unit / 2 / 10) * 10) : unit;
      if (amount > chips) amount = chips;
      if (amount < state.minBet) amount = state.minBet;
      if (amount > chips) return { type: 'skip' };
      var act = { type: 'bet', main: main, amount: amount };
      var r2 = r();
      if (r2 < 0.12 && amount + state.minBet <= chips) {
        act.pair = r2 < 0.06 ? 'P' : 'B';
        act.pairAmount = state.minBet;
      }
      return act;
    }

    function legalActions(state, seat) {
      var out = [];
      if (!state || state.over) return out;
      if (state.phase === 'roundEnd') { out.push({ type: 'next', label: '다음 라운드' }); return out; }
      if (state.phase !== 'bet' || state.turn !== seat || state.betDone[seat]) return out;
      var chips = state.chips[seat];
      out.push({ type: 'bet', main: 'P', amount: state.minBet, max: chips, label: '플레이어 ' + state.minBet });
      out.push({ type: 'bet', main: 'B', amount: state.minBet, max: chips, label: '뱅커 ' + state.minBet });
      out.push({ type: 'bet', main: 'T', amount: state.minBet, max: chips, label: '타이 ' + state.minBet });
      out.push({ type: 'bet', main: 'B', amount: state.minBet, pair: 'P', pairAmount: state.minBet, label: '뱅커 ' + state.minBet + ' + P페어 ' + state.minBet });
      out.push({ type: 'skip', label: '건너뛰기' });
      return out;
    }

    function renderView(state, seat) {
      if (!state) return null;
      var p = projectForPlayer(state, seat);
      var viewer = p.viewer;
      var seats = [], i;
      for (i = 0; i < p.n; i++) {
        var bt = fixBets(p.bets[i]);
        var staked = bt.p + bt.b + bt.t + bt.pp + bt.bp;
        var res = null;
        if (p.roundResult && p.roundResult.seats) {
          for (var k = 0; k < p.roundResult.seats.length; k++) if (p.roundResult.seats[k].seat === i) res = p.roundResult.seats[k];
        }
        seats.push({
          seat: i, name: p.names[i], isBot: !!p.isBot[i], isMe: i === viewer,
          chips: p.chips[i], bets: bt, staked: staked, betDone: !!p.betDone[i],
          delta: res ? res.delta : null, payout: res ? res.payout : null, notes: res ? res.notes : [],
          status: !p.betDone[i] ? (p.turn === i ? '베팅 차례' : '베팅 대기') : (staked > 0 ? '베팅 완료' : '건너뜀')
        });
      }
      var t = p.table || null;
      return {
        key: KEY, name: '바카라', mode: p.mode, phase: p.phase, over: !!p.over, viewer: viewer, n: p.n,
        roundNo: p.roundNo, maxRounds: p.maxRounds, minBet: p.minBet, turn: p.turn,
        shoeLeft: p.shoeLeft != null ? p.shoeLeft : 0,
        table: t ? {
          p: t.p.slice(), b: t.b.slice(), pText: cardsText(t.p), bText: cardsText(t.b),
          pTotal: t.pTotal, bTotal: t.bTotal, natural: t.natural, outcome: t.outcome,
          pThird: t.pThird, bThird: t.bThird, pThirdText: t.pThird >= 0 ? cardLabel(t.pThird) : '',
          bThirdText: t.bThird >= 0 ? cardLabel(t.bThird) : '',
          pPair: t.pPair, bPair: t.bPair, text: t.text
        } : null,
        seats: seats,
        my: viewer >= 0 ? { seat: viewer, chips: p.chips[viewer], bets: seats[viewer].bets, delta: seats[viewer].delta, notes: seats[viewer].notes } : null,
        roundResult: p.roundResult || null, result: p.result || null,
        legal: legalActions(state, viewer),
        status: p.over ? '게임 종료' : (p.phase === 'roundEnd' ? '라운드 종료' : (p.turn === viewer ? '내 베팅 차례' : (p.turn >= 0 ? p.names[p.turn] + ' 베팅 차례' : '진행 중'))),
        log: (p.log || []).slice(-12)
      };
    }

    function onAction(state, seat, action) {
      var res = applyAction(state, seat, action, function () { return 0.5; });
      return {
        ok: !!(res && res.ok), error: (res && res.error) ? res.error : null,
        seat: seat, type: action && action.type != null ? action.type : null,
        phaseAfter: res && res.state ? res.state.phase : null,
        turnAfter: res && res.state ? res.state.turn : null
      };
    }

    return {
      key: KEY,
      createState: createState, applyAction: applyAction, projectForPlayer: projectForPlayer,
      normalize: normalize, nextBotAction: nextBotAction, renderView: renderView, onAction: onAction,
      legalActions: legalActions,
      helpers: { baccValue: baccValue, baccTotal: baccTotal, resolveBaccarat: resolveBaccarat, parseMain: parseMain }
    };
  })();

  /* =====================================================================
     7. 메타 (카탈로그 · 홈 카드 · 모드 토글용) — 6차A 신작 4종
     ===================================================================== */
  var META = {
    sevenpoker: {
      key: 'sevenpoker', name: '세븐 포커', emoji: '🃏', genre: 'strategy', genreName: '전략·카드',
      minP: 2, maxP: 6, bots: true, botTarget: 4, minutes: 20, isNew: true,
      desc: '2~6인 · 가상 칩 전용 · 3장 다운+1장 오픈(클래식 정통 7장) · 체크·콜·레이즈·폴드·올인 · 9족보 · 사이드팟',
      intro: '가상 칩으로 즐기는 정통 세븐 포커! 다운 카드 3장과 오픈 카드로 승부하고, 7장 중 최고의 5장 족보로 팟을 가져가세요. 상대의 뒷면 카드는 끝까지 보이지 않습니다.',
      tags: ['세븐포커', '세븐 포커', 'sevenpoker', '포커', 'poker', '카드', '족보', '베팅', '사이드팟', '올인', '2~6인'],
      modes: {
        speed: { name: '⚡ 스피드', emoji: '⚡', desc: '칩 500 · 앤티 10 · 3장 다운+1장 오픈 시작 → 오픈 1장 더(총 5장) · 베팅 2라운드 · 최대 5핸드' },
        classic: { name: '👑 클래식', emoji: '👑', desc: '칩 1,000 · 앤티 20 · 정통 7장(다운 3 + 오픈 3 + 마지막 다운 1) · 베팅 4라운드 · 7장 중 베스트 5장 · 최대 7핸드' }
      }
    },
    badugi: {
      key: 'badugi', name: '바둑이', emoji: '🎴', genre: 'strategy', genreName: '전략·카드',
      minP: 2, maxP: 6, bots: true, botTarget: 4, minutes: 20, isNew: true,
      desc: '2~6인 · 가상 칩 전용 · 4장 메이드/베이스/투베이스/탑 · 아침·점심·저녁 교환 · 낮을수록 강함 · 상대 손패 완전 마스킹',
      intro: '무늬와 숫자가 겹치지 않게 네 장을 만들면 메이드! 가장 낮은 숫자로 승부하는 로우볼 바둑이입니다. 아침·점심·저녁 세 번의 교환으로 손패를 다듬으세요.',
      tags: ['바둑이', 'badugi', '포커', 'poker', '카드', '메이드', '베이스', '교환', '드로우', '로우볼', '2~6인'],
      modes: {
        speed: { name: '⚡ 스피드', emoji: '⚡', desc: '칩 500 · 앤티 10 · 교환 2회(아침·점심) · 베팅 3라운드 · 최대 3핸드' },
        classic: { name: '👑 클래식', emoji: '👑', desc: '칩 1,000 · 앤티 20 · 교환 3회(아침·점심·저녁) · 베팅 4라운드 · 최대 5핸드' }
      }
    },
    blackjack: {
      key: 'blackjack', name: '블랙잭', emoji: '♠️', genre: 'strategy', genreName: '전략·카드',
      minP: 1, maxP: 6, bots: true, botTarget: 4, minutes: 15, isNew: true,
      desc: '1~6인 vs 딜러 AI · 가상 칩 전용 · 히트/스탠드/더블다운/스플릿/보험 · A=1·11 자동 · 블랙잭 3:2 · 버스트·푸시',
      intro: '딜러의 21을 넘기지 않는 선에서 최대한 21에 가깝게! 히트·스탠드·더블다운·스플릿·보험까지, 블랙잭은 3:2로 돌려받습니다.',
      tags: ['블랙잭', 'blackjack', '21점', '카드', '딜러', '히트', '스탠드', '더블다운', '스플릿', '보험', '1~6인'],
      modes: {
        speed: { name: '⚡ 스피드', emoji: '⚡', desc: '칩 500 · 2덱 슈 · 3라운드 · 베팅 10~100 (최대 100)' },
        classic: { name: '👑 클래식', emoji: '👑', desc: '칩 1,000 · 6덱 슈 · 10라운드 · 베팅 10~전액(무제한)' }
      }
    },
    baccarat: {
      key: 'baccarat', name: '바카라', emoji: '♦️', genre: 'strategy', genreName: '전략·카드',
      minP: 1, maxP: 8, bots: true, botTarget: 4, minutes: 15, isNew: true,
      desc: '1~8인 · 가상 칩 전용 · 플레이어/뱅커/타이(+페어) · 내추럴 8·9 · 정통 드로잉 룰 · 뱅커 5% 수수료 · 타이 8:1 · 페어 11:1',
      intro: '플레이어와 뱅커 중 9에 가까운 쪽을 맞히는 카드 게임! 정통 드로잉 룰 그대로, 타이와 페어 베팅까지 즐겨 보세요.',
      tags: ['바카라', 'baccarat', '카드', '플레이어', '뱅커', '타이', '페어', '내추럴', '드로잉', '1~8인'],
      modes: {
        speed: { name: '⚡ 스피드', emoji: '⚡', desc: '칩 500 · 4덱 슈 · 5라운드' },
        classic: { name: '👑 클래식', emoji: '👑', desc: '칩 1,000 · 8덱 슈 · 10라운드' }
      }
    }
  };

  var ENGINES = { sevenpoker: SevenPoker, badugi: Badugi, blackjack: Blackjack, baccarat: Baccarat };
  (function () {
    for (var i = 0; i < LIST.length; i++) {
      var k = LIST[i];
      ENGINES[k].meta = META[k];
      ENGINES[k].modes = META[k].modes;
      ENGINES[k].key = k;
    }
  })();

  var INTEGRATION_NOTES =
    'GAMES9 (6차A 독립 플러그인 모듈 · games9_trump_bet.js) 통합 메모\n' +
    '· 파일: public/games9_trump_bet.js (IIFE · window.BH_G9 · Node module.exports) — 공용 파일 무수정.\n' +
    '· 게임 4종: sevenpoker(세븐 포커 · 2~6인 · 봇 · botTarget 4) / badugi(바둑이 · 2~6인 · 봇 · botTarget 4) /\n' +
    '  blackjack(블랙잭 · 1~6인 · 봇 · botTarget 4) / baccarat(바카라 · 1~8인 · 봇 · botTarget 4). 전부 가상 칩 전용.\n' +
    '· 플러그인 7메서드 + renderView/onAction: meta · modes · createState(players, setup, rng) ·\n' +
    '  applyAction(state, seat, action, rng) → {ok, state, error?} · projectForPlayer(state, seat) ·\n' +
    '  normalize(state) · nextBotAction(state, seat, rng) · renderView(state, seat) · onAction(state, seat, action).\n' +
    '· BH_PLUGINS가 이미 로드돼 있으면 모듈 로드 시 4종이 자동 등록된다(중복 key는 replace 재등록).\n' +
    '  수동 등록: BH_G9.register(BH_PLUGINS). 저장은 BH_PLUGINS.encodeState(state) 문자열 하나로.\n' +
    '· players = ["이름", ...] 또는 [{name, isBot}] 또는 숫자. seat = players 인덱스(0..n-1). setup = {mode:"speed"|"classic"}.\n' +
    '· 봇 진행: phase와 turn(seat)을 보고 nextBotAction(state, seat, rng)가 null이 아닌 좌석을 찾아 applyAction.\n' +
    '  handEnd/roundEnd 단계에서는 seat 0의 nextBotAction이 {type:"next"}를 돌려준다.\n' +
    '· 비밀 정보는 projectForPlayer(state, seat)의 마스킹 사본으로만 그린다. 관전자는 seat = -1.\n' +
    '· 자세한 액션 목록·뷰 필드·마스킹 규칙은 notes/games9-trump-bet-integration.md 참고.';

  /* =====================================================================
     8. BH_PLUGINS 자동 등록 + 공개 API
     ===================================================================== */
  function register(registry) {
    var reg = registry || root.BH_PLUGINS;
    if (!reg || typeof reg.register !== 'function') {
      return { ok: false, keys: [], errors: ['BH_PLUGINS 레지스트리가 없습니다'] };
    }
    var keys = [], errors = [];
    for (var i = 0; i < LIST.length; i++) {
      var p = ENGINES[LIST[i]];
      try {
        reg.register(p);
        keys.push(LIST[i]);
      } catch (e) {
        try {
          reg.register(p, { replace: true });
          keys.push(LIST[i]);
        } catch (e2) {
          errors.push(LIST[i] + ': ' + (e2 && e2.message ? e2.message : String(e2)));
        }
      }
    }
    return { ok: errors.length === 0, keys: keys, errors: errors };
  }
  var REGISTERED = register();

  function engineFor(a) {
    if (typeof a === 'string') return ENGINES[a] || null;
    if (a && typeof a === 'object' && typeof a.game === 'string') return ENGINES[a.game] || null;
    return null;
  }

  var API = {
    VERSION: VERSION,
    list: LIST.slice(),
    games: ENGINES,
    sevenpoker: SevenPoker, badugi: Badugi, blackjack: Blackjack, baccarat: Baccarat,
    meta: META,
    metaList: LIST.map(function (k) { return META[k]; }),
    INTEGRATION_NOTES: INTEGRATION_NOTES,
    registered: REGISTERED.ok,
    registration: REGISTERED,
    register: register,

    createState: function (key, players, setup, rng) {
      var e = ENGINES[key];
      if (!e) throw new Error('BH_G9: unknown game ' + key);
      return e.createState(players, setup, rng);
    },
    applyAction: function (a, b, c, d, e) {
      if (typeof a === 'string') {
        var eng = ENGINES[a];
        return eng ? eng.applyAction(b, c, d, e) : { ok: false, state: b, error: 'unknown game ' + a };
      }
      var eng2 = engineFor(a);
      return eng2 ? eng2.applyAction(a, b, c, d) : { ok: false, state: a, error: 'unknown game' };
    },
    projectForPlayer: function (a, b, c) {
      if (typeof a === 'string') { var eng = ENGINES[a]; return eng ? eng.projectForPlayer(b, c) : null; }
      var eng2 = engineFor(a);
      return eng2 ? eng2.projectForPlayer(a, b) : null;
    },
    normalize: function (a, b) {
      if (typeof a === 'string') { var eng = ENGINES[a]; return eng ? eng.normalize(b) : b; }
      var eng2 = engineFor(a);
      return eng2 ? eng2.normalize(a) : a;
    },
    nextBotAction: function (a, b, c, d) {
      if (typeof a === 'string') { var eng = ENGINES[a]; return eng ? eng.nextBotAction(b, c, d) : null; }
      var eng2 = engineFor(a);
      return eng2 ? eng2.nextBotAction(a, b, c) : null;
    },
    renderView: function (a, b, c) {
      if (typeof a === 'string') { var eng = ENGINES[a]; return eng ? eng.renderView(b, c) : null; }
      var eng2 = engineFor(a);
      return eng2 ? eng2.renderView(a, b) : null;
    },
    onAction: function (a, b, c, d) {
      if (typeof a === 'string') { var eng = ENGINES[a]; return eng ? eng.onAction(b, c, d) : { ok: false, error: 'unknown game ' + a }; }
      var eng2 = engineFor(a);
      return eng2 ? eng2.onAction(a, b, c) : { ok: false, error: 'unknown game' };
    },
    legalActions: function (a, b, c) {
      if (typeof a === 'string') { var eng = ENGINES[a]; return eng ? eng.legalActions(b, c) : []; }
      var eng2 = engineFor(a);
      return eng2 ? eng2.legalActions(a, b) : [];
    },
    helpers: {
      cardLabel: cardLabel, cardsText: cardsText, rankOf: rankOf, suitOf: suitOf, isCard: isCard,
      makeDeck: makeDeck, evalPoker: evalPoker, evalBadugi: evalBadugi,
      bjValue: Blackjack.helpers.bjValue, handValue: Blackjack.helpers.handValue, isAce: Blackjack.helpers.isAce,
      baccValue: Baccarat.helpers.baccValue, baccTotal: Baccarat.helpers.baccTotal,
      resolveBaccarat: Baccarat.helpers.resolveBaccarat
    }
  };

  root.BH_G9 = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
