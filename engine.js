/* =====================================================================
   ENGINE — pure, DOM-free game logic for every table in the hub.
   Each game exposes: createState(cfg), dispatch(state, action) -> new state
   (immutable via JSON clone), plus AI helpers. A 2nd-phase online room
   (app.py) can reuse these exact functions: send actions over the wire and
   broadcast the returned state to every seat.
   ===================================================================== */
(function (root) {
  'use strict';

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function shuffle(a, rnd) {
    var r = rnd || Math.random, x = a.slice();
    for (var i = x.length - 1; i > 0; i--) {
      var j = Math.floor(r() * (i + 1)), t = x[i]; x[i] = x[j]; x[j] = t;
    }
    return x;
  }
  function normText(t) { return String(t || '').replace(/\s+/g, '').toLowerCase(); }

  /* =====================================================================
     1. 오목 (Gomoku) — 1~2인, 1인은 AI 봇 대전
     ===================================================================== */
  var Gomoku = (function () {
    var SIZE = 15, SIZE_CLASSIC = 19;
    var DIRS = [[1, 0], [0, 1], [1, 1], [1, -1]];
    function inb(r, c, sz) { sz = sz || SIZE; return r >= 0 && r < sz && c >= 0 && c < sz; }
    function createState(cfg) {
      cfg = cfg || {};
      var n = cfg.players || 1;
      var mode = cfg.gameMode === 'classic' ? 'classic' : 'speed';
      var sz = mode === 'classic' ? SIZE_CLASSIC : SIZE;
      return {
        n: n, size: sz, gameMode: mode, board: new Array(sz * sz).fill(0), turn: 1,
        moves: [], last: null, over: false, winner: 0, winLine: null,
        solo: n < 2, botSide: n < 2 ? 2 : 0, undoLeft: mode === 'classic' ? 0 : 1
      };
    }
    function checkWin(board, r, c, size) {
      var sz = size || Math.round(Math.sqrt(board.length));
      var p = board[r * sz + c];
      if (!p) return null;
      for (var d = 0; d < 4; d++) {
        var dr = DIRS[d][0], dc = DIRS[d][1];
        var cells = [[r, c]];
        for (var s = -1; s <= 1; s += 2) {
          var rr = r + dr * s, cc = c + dc * s;
          while (inb(rr, cc, sz) && board[rr * sz + cc] === p) { cells.push([rr, cc]); rr += dr * s; cc += dc * s; }
        }
        if (cells.length >= 5) return cells;
      }
      return null;
    }
    function dispatch(st, act) {
      var s = clone(st);
      var sz = s.size || SIZE;
      if (act.type === 'place') {
        if (s.over) return s;
        var r = act.r, c = act.c;
        if (!inb(r, c, sz) || s.board[r * sz + c] !== 0) return s;
        var p = s.turn;
        s.board[r * sz + c] = p;
        s.last = { r: r, c: c, p: p };
        s.moves.push({ r: r, c: c, p: p });
        var line = checkWin(s.board, r, c, sz);
        if (line) { s.over = true; s.winner = p; s.winLine = line; return s; }
        if (s.moves.length === sz * sz) { s.over = true; s.winner = 0; return s; }
        s.turn = 3 - p;
        return s;
      }
      if (act.type === 'undo') {
        if (s.over || s.undoLeft <= 0 || s.moves.length === 0) return s;
        s.undoLeft--;
        if (s.solo) {
          // solo: remove the bot's reply (if it is on top) and the player's own last stone
          if (s.moves.length && s.moves[s.moves.length - 1].p === s.botSide) {
            var b = s.moves.pop(); s.board[b.r * sz + b.c] = 0;
          }
          if (s.moves.length) {
            var m = s.moves.pop(); s.board[m.r * sz + m.c] = 0;
          }
          s.turn = 1;
        } else {
          var lm = s.moves.pop(); s.board[lm.r * sz + lm.c] = 0; s.turn = lm.p;
        }
        s.last = s.moves.length ? s.moves[s.moves.length - 1] : null;
        s.winLine = null; s.over = false; s.winner = 0;
        return s;
      }
      return s;
    }
    function evalPoint(board, r, c, p, size) {
      var sz = size || Math.round(Math.sqrt(board.length));
      var total = 0;
      for (var d = 0; d < 4; d++) {
        var dr = DIRS[d][0], dc = DIRS[d][1];
        var count = 1, open = 0;
        for (var s = -1; s <= 1; s += 2) {
          var rr = r + dr * s, cc = c + dc * s;
          while (inb(rr, cc, sz) && board[rr * sz + cc] === p) { count++; rr += dr * s; cc += dc * s; }
          if (inb(rr, cc, sz) && board[rr * sz + cc] === 0) open++;
        }
        var sc = 0;
        if (count >= 5) sc = 1000000;
        else if (count === 4) sc = open === 2 ? 120000 : open === 1 ? 15000 : 0;
        else if (count === 3) sc = open === 2 ? 10000 : open === 1 ? 900 : 0;
        else if (count === 2) sc = open === 2 ? 700 : open === 1 ? 90 : 0;
        else sc = open === 2 ? 30 : open === 1 ? 8 : 0;
        total += sc;
      }
      return total;
    }
    function aiChoose(st, rnd) {
      var s = st, me = s.turn, opp = 3 - me, board = s.board;
      var sz = s.size || SIZE;
      if (s.moves.length === 0) return { r: Math.floor(sz / 2), c: Math.floor(sz / 2) };
      var best = -1e18, cands = [], center = (sz - 1) / 2;
      for (var r = 0; r < sz; r++) {
        for (var c = 0; c < sz; c++) {
          if (board[r * sz + c] !== 0) continue;
          var near = false;
          for (var dr = -2; dr <= 2 && !near; dr++) {
            for (var dc = -2; dc <= 2; dc++) {
              var rr = r + dr, cc = c + dc;
              if (rr >= 0 && rr < sz && cc >= 0 && cc < sz && board[rr * sz + cc] !== 0) { near = true; break; }
            }
          }
          if (!near) continue;
          var atk = evalPoint(board, r, c, me, sz);
          var def = evalPoint(board, r, c, opp, sz);
          var centerBonus = ((sz - 1) - (Math.abs(r - center) + Math.abs(c - center))) * 0.5;
          var score = atk * 1.0 + def * 0.95 + centerBonus;
          if (score > best + 1e-9) { best = score; cands = [{ r: r, c: c }]; }
          else if (Math.abs(score - best) <= 1e-9) cands.push({ r: r, c: c });
        }
      }
      if (!cands.length) {
        for (var i = 0; i < sz * sz; i++) if (board[i] === 0) return { r: Math.floor(i / sz), c: i % sz };
        return null;
      }
      var pick = (rnd ? rnd() : Math.random()) * cands.length;
      return cands[Math.min(Math.floor(pick), cands.length - 1)];
    }
    return { SIZE: SIZE, SIZE_CLASSIC: SIZE_CLASSIC, createState: createState, dispatch: dispatch, checkWin: checkWin, aiChoose: aiChoose, evalPoint: evalPoint };
  })();

  /* =====================================================================
     2. 오셀로 / 리버시 (Othello) — 1~2인, 1인은 AI 봇 대전
     ===================================================================== */
  var Othello = (function () {
    var N = 8;
    var DIRS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
    function createState(cfg) {
      cfg = cfg || {};
      var n = cfg.players || 1;
      var mode = cfg.gameMode === 'classic' ? 'classic' : 'speed';
      var b = new Array(64).fill(0);
      b[3 * 8 + 3] = 2; b[3 * 8 + 4] = 1; b[4 * 8 + 3] = 1; b[4 * 8 + 4] = 2;
      return {
        n: n, gameMode: mode, board: b, turn: 1, solo: n < 2, botSide: n < 2 ? 2 : 0,
        over: false, pass: null, lastFlips: [], lastMove: null, moveNo: 0, winner: 0
      };
    }
    function inb(r, c) { return r >= 0 && r < N && c >= 0 && c < N; }
    function flipsFor(board, r, c, p) {
      if (!inb(r, c) || board[r * 8 + c] !== 0) return null;
      var flips = [];
      for (var d = 0; d < 8; d++) {
        var dr = DIRS[d][0], dc = DIRS[d][1];
        var rr = r + dr, cc = c + dc, line = [];
        while (inb(rr, cc) && board[rr * 8 + cc] === 3 - p) { line.push(rr * 8 + cc); rr += dr; cc += dc; }
        if (line.length && inb(rr, cc) && board[rr * 8 + cc] === p) flips = flips.concat(line);
      }
      return flips.length ? flips : null;
    }
    function legalMoves(board, p) {
      var out = [];
      for (var r = 0; r < N; r++) for (var c = 0; c < N; c++) {
        var f = flipsFor(board, r, c, p);
        if (f) out.push({ r: r, c: c, flips: f });
      }
      return out;
    }
    function counts(board) {
      var a = 0, b = 0;
      for (var i = 0; i < 64; i++) { if (board[i] === 1) a++; else if (board[i] === 2) b++; }
      return { 1: a, 2: b };
    }
    function dispatch(st, act) {
      var s = clone(st);
      if (act.type === 'place') {
        if (s.over) return s;
        var p = s.turn;
        var f = flipsFor(s.board, act.r, act.c, p);
        if (!f) return s;
        s.board[act.r * 8 + act.c] = p;
        f.forEach(function (i) { s.board[i] = p; });
        s.lastFlips = f.slice();
        s.lastMove = { r: act.r, c: act.c, p: p };
        s.moveNo++;
        s.pass = null;
        var opp = 3 - p;
        if (legalMoves(s.board, opp).length) s.turn = opp;
        else if (legalMoves(s.board, p).length) { s.turn = p; s.pass = opp; }
        else {
          s.over = true;
          var ct = counts(s.board);
          s.winner = ct[1] > ct[2] ? 1 : ct[2] > ct[1] ? 2 : 0;
          var tot = ct[1] + ct[2];
          if (s.gameMode === 'classic') {
            /* 정통 오셀로: 남은 빈칸은 승자에게 귀속 (동점이면 무승부) */
            var empty = 64 - tot;
            var f1 = ct[1] + (s.winner === 1 ? empty : 0);
            var f2 = ct[2] + (s.winner === 2 ? empty : 0);
            s.finalScore = { 1: f1, 2: f2, raw1: ct[1], raw2: ct[2], empty: empty };
          } else {
            s.finalScore = { 1: tot ? Math.round(ct[1] * 64 / tot) : 32, 2: tot ? Math.round(ct[2] * 64 / tot) : 32, raw1: ct[1], raw2: ct[2] };
          }
        }
        return s;
      }
      return s;
    }
    function aiChoose(st, rnd) {
      var moves = legalMoves(st.board, st.turn);
      if (!moves.length) return null;
      var r0 = rnd || Math.random, best = -1e9, bests = [];
      for (var i = 0; i < moves.length; i++) {
        var m = moves[i], r = m.r, c = m.c, w = 0;
        var corner = (r === 0 || r === 7) && (c === 0 || c === 7);
        var xSq = (r === 1 || r === 6) && (c === 1 || c === 6);
        var cSq = (r === 0 || r === 7 || c === 0 || c === 7) && !corner;
        if (corner) w += 120;
        else if (xSq) w -= 45;
        else if (cSq) w -= 12;
        else if (r === 0 || r === 7 || c === 0 || c === 7) w += 9;
        w += m.flips.length * 1.5;
        var nb = st.board.slice();
        nb[r * 8 + c] = st.turn;
        m.flips.forEach(function (k) { nb[k] = st.turn; });
        w -= legalMoves(nb, 3 - st.turn).length * 0.8;
        w += r0() * 2;
        if (w > best) { best = w; bests = [m]; } else if (w === best) bests.push(m);
      }
      return bests[Math.floor(r0() * bests.length)];
    }
    return { N: N, createState: createState, dispatch: dispatch, legalMoves: legalMoves, flipsFor: flipsFor, counts: counts, aiChoose: aiChoose };
  })();

  /* =====================================================================
     3. 야추 주사위 (Yacht) — 1~10인, 5주사위 12카테고리
     ===================================================================== */
  var Yacht = (function () {
    var CATS = [
      { id: 'ones', name: '원 퍼', hint: '1 눈의 합' },
      { id: 'twos', name: '투 퍼', hint: '2 눈의 합' },
      { id: 'threes', name: '쓰리 퍼', hint: '3 눈의 합' },
      { id: 'fours', name: '포 퍼', hint: '4 눈의 합' },
      { id: 'fives', name: '파이브 퍼', hint: '5 눈의 합' },
      { id: 'sixes', name: '식스 퍼', hint: '6 눈의 합' },
      { id: 'choice', name: '초이스', hint: '눈 5개의 합' },
      { id: 'fourKind', name: '포카드', hint: '같은 눈 4개+ → 합' },
      { id: 'fullHouse', name: '풀하우스', hint: '3개+2개 → 합' },
      { id: 'smallStraight', name: 'S스트레이트', hint: '연속 4개 → 15' },
      { id: 'largeStraight', name: 'L스트레이트', hint: '연속 5개 → 30' },
      { id: 'yacht', name: '야추', hint: '같은 눈 5개 → 50' }
    ];
    function scoreCat(dice, cat, mode) {
      var classic = mode === 'classic';
      var cnt = [0, 0, 0, 0, 0, 0, 0], sum = 0;
      for (var i = 0; i < dice.length; i++) { cnt[dice[i]]++; sum += dice[i]; }
      var faces = ['', 'ones', 'twos', 'threes', 'fours', 'fives', 'sixes'];
      var fi = faces.indexOf(cat);
      if (fi > 0) return cnt[fi] * fi;
      if (cat === 'choice') return sum;
      if (cat === 'fourKind') { for (var v = 1; v <= 6; v++) if (cnt[v] >= 4) return sum; return 0; }
      if (cat === 'fullHouse') {
        var has3 = false, has2 = false;
        for (var w = 1; w <= 6; w++) { if (cnt[w] === 3) has3 = true; if (cnt[w] === 2) has2 = true; }
        if (!(has3 && has2)) return 0;
        return classic ? 25 : sum;
      }
      if (cat === 'smallStraight') {
        for (var s = 1; s <= 3; s++) if (cnt[s] && cnt[s + 1] && cnt[s + 2] && cnt[s + 3]) return classic ? 30 : 15;
        return 0;
      }
      if (cat === 'largeStraight') {
        var a = cnt[1] && cnt[2] && cnt[3] && cnt[4] && cnt[5];
        var b = cnt[2] && cnt[3] && cnt[4] && cnt[5] && cnt[6];
        return a || b ? (classic ? 40 : 30) : 0;
      }
      if (cat === 'yacht') { for (var y = 1; y <= 6; y++) if (cnt[y] === 5) return 50; return 0; }
      return 0;
    }
    function totals(sc, extraBonus) {
      var upper = 0, lower = 0;
      for (var i = 0; i < 6; i++) upper += sc[i] || 0;
      for (var j = 6; j < 12; j++) lower += sc[j] || 0;
      var bonus = upper >= 63 ? 35 : 0;
      var extra = extraBonus || 0;
      return { upper: upper, bonus: bonus, lower: lower, extra: extra, total: upper + bonus + lower + extra };
    }
    function createState(cfg) {
      cfg = cfg || {};
      var n = Math.max(1, Math.min(10, cfg.players || 1));
      var names = cfg.names || [];
      var mode = cfg.gameMode === 'classic' ? 'classic' : 'speed';
      var outNames = [], bots = [];
      for (var i = 0; i < n; i++) { outNames.push(names[i] || (i === 0 ? '나' : '친구' + (i + 1))); bots.push(false); }
      if (cfg.addBot && n < 10) { n++; outNames.push('🤖 AI 봇'); bots.push(true); }
      return {
        n: n, names: outNames, bots: bots, gameMode: mode,
        scores: outNames.map(function () { return new Array(12).fill(null); }),
        yachtBonus: new Array(n).fill(0),
        turn: 0, round: 1, dice: [1, 1, 1, 1, 1], holds: [false, false, false, false, false],
        rollsUsed: 0, over: false, winners: []
      };
    }
    function dispatch(st, act) {
      var s = clone(st);
      if (s.over) return s;
      if (act.type === 'roll') {
        if (s.rollsUsed >= 3) return s;
        var next = [];
        for (var i = 0; i < 5; i++) {
          if (s.rollsUsed === 0 || !s.holds[i]) next[i] = act.rolls ? act.rolls[i] : 1 + Math.floor(Math.random() * 6);
          else next[i] = s.dice[i];
        }
        if (s.rollsUsed === 0) s.holds = [false, false, false, false, false];
        s.dice = next; s.rollsUsed++;
        return s;
      }
      if (act.type === 'hold') {
        if (s.rollsUsed < 1 || s.rollsUsed >= 3) return s;
        s.holds[act.i] = !s.holds[act.i];
        return s;
      }
      if (act.type === 'setHolds') {
        if (s.rollsUsed < 1 || s.rollsUsed >= 3) return s;
        for (var k = 0; k < 5; k++) s.holds[k] = !!act.holds[k];
        return s;
      }
      if (act.type === 'score') {
        if (s.rollsUsed < 1) return s;
        var ci = -1;
        for (var c = 0; c < CATS.length; c++) if (CATS[c].id === act.cat) ci = c;
        if (ci < 0 || s.scores[s.turn][ci] !== null) return s;
        var md = s.gameMode === 'classic' ? 'classic' : 'speed';
        var val = scoreCat(s.dice, act.cat, md);
        if (md === 'classic') {
          /* 정통 야추: 이미 야추 50점을 기록한 뒤 또 야추가 나오면 다른 칸에 넣어도 +100 보너스 */
          var isY = true; for (var dq = 1; dq < 5; dq++) if (s.dice[dq] !== s.dice[0]) isY = false;
          if (isY && act.cat !== 'yacht' && s.scores[s.turn][11] === 50) s.yachtBonus[s.turn] = (s.yachtBonus[s.turn] || 0) + 100;
        }
        s.scores[s.turn][ci] = val;
        s.holds = [false, false, false, false, false]; s.rollsUsed = 0; s.dice = [1, 1, 1, 1, 1];
        if (s.turn === s.n - 1) {
          if (s.round >= 12) {
            s.over = true;
            var ts = s.scores.map(function (sc, ti) { return totals(sc, s.yachtBonus ? s.yachtBonus[ti] : 0).total; });
            var mx = Math.max.apply(null, ts);
            s.winners = [];
            for (var w = 0; w < ts.length; w++) if (ts[w] === mx) s.winners.push(w);
          } else { s.round++; s.turn = 0; }
        } else s.turn++;
        return s;
      }
      return s;
    }
    function botChooseHolds(state) {
      var R = Math.random, sc = state.scores[state.turn], open = [];
      for (var i = 0; i < 12; i++) if (sc[i] === null) open.push(i);
      if (!open.length) return [false, false, false, false, false];
      var bestMask = 1, bestExp = -1, SAMPLES = 18;
      for (var mask = 1; mask < 32; mask++) {
        var held = [], reroll = 0;
        for (var k = 0; k < 5; k++) { if (mask & (1 << k)) held.push(state.dice[k]); else reroll++; }
        var exp = 0;
        for (var t = 0; t < SAMPLES; t++) {
          var arr = held.slice();
          for (var j = 0; j < reroll; j++) arr.push(1 + Math.floor(R() * 6));
          var best = 0;
          for (var o = 0; o < open.length; o++) {
            var v = scoreCat(arr, CATS[open[o]].id);
            if (v > best) best = v;
          }
          exp += best;
        }
        exp /= SAMPLES;
        if (exp > bestExp) { bestExp = exp; bestMask = mask; }
      }
      var res = [];
      for (var m = 0; m < 5; m++) res.push(!!(bestMask & (1 << m)));
      return res;
    }
    function botChooseCat(state) {
      var sc = state.scores[state.turn], best = -1, bestI = -1;
      for (var i = 0; i < 12; i++) {
        if (sc[i] !== null) continue;
        var v = scoreCat(state.dice, CATS[i].id);
        if (v > best) { best = v; bestI = i; }
      }
      return bestI >= 0 ? CATS[bestI].id : null;
    }
    return { CATS: CATS, scoreCat: scoreCat, totals: totals, createState: createState, dispatch: dispatch, botChooseHolds: botChooseHolds, botChooseCat: botChooseCat };
  })();

  /* =====================================================================
     4. 보석 상인 카드 (Gems — Splendor-like original trade game) — 2~4인
     ===================================================================== */
  var Gems = (function () {
    var COLORS = [
      { id: 'ruby', name: '루비', hex: '#D64545' },
      { id: 'sapphire', name: '사파이어', hex: '#3A7BD5' },
      { id: 'emerald', name: '에메랄드', hex: '#2E9E6B' },
      { id: 'topaz', name: '토파즈', hex: '#E2B33C' },
      { id: 'amethyst', name: '자수정', hex: '#8E63CE' }
    ];
    var NOBLE_REQS = [
      [3, 3, 3, 0, 0], [3, 3, 0, 3, 0], [3, 0, 3, 3, 0], [0, 3, 3, 3, 0],
      [3, 0, 3, 0, 3], [0, 3, 0, 3, 3], [3, 0, 0, 3, 3], [0, 4, 4, 0, 0]
    ];
    function makeCost(pairs) { var c = [0, 0, 0, 0, 0]; pairs.forEach(function (p) { c[p[0]] = p[1]; }); return c; }
    function buildCards() {
      var cards = [], id = 1;
      var L1 = [
        function (o) { return [[o[0], 1], [o[1], 1], [o[2], 1], [o[3], 1]]; },
        function (o) { return [[o[0], 2], [o[1], 1], [o[2], 1]]; },
        function (o) { return [[o[0], 2], [o[1], 2]]; },
        function (o) { return [[o[0], 3]]; },
        function (o) { return [[o[0], 1], [o[1], 2], [o[2], 1]]; },
        function (o) { return [[o[0], 3], [o[1], 1]]; },
        function (o) { return [[o[1], 1], [o[2], 2], [o[3], 1]]; },
        function (o) { return [[o[0], 2], [o[1], 1]]; }
      ];
      var L2 = [
        { pts: 1, f: function (o) { return [[o[0], 3], [o[1], 2], [o[2], 2]]; } },
        { pts: 1, f: function (o) { return [[o[0], 3], [o[1], 3], [o[2], 2]]; } },
        { pts: 2, f: function (o) { return [[o[0], 4], [o[1], 2], [o[2], 2]]; } },
        { pts: 2, f: function (o) { return [[o[0], 5], [o[1], 3]]; } },
        { pts: 3, f: function (o) { return [[o[0], 6], [o[1], 3]]; } },
        { pts: 3, f: function (o) { return [[o[0], 5], [o[1], 3], [o[2], 3]]; } }
      ];
      var L3 = [
        { pts: 3, f: function (o) { return [[o[0], 3], [o[1], 3], [o[2], 3], [o[3], 5]]; } },
        { pts: 4, f: function (o) { return [[o[0], 4], [o[1], 4], [o[2], 4], [o[3], 3]]; } },
        { pts: 4, f: function (o) { return [[o[0], 3], [o[1], 4], [o[2], 4], [o[3], 4]]; } },
        { pts: 5, f: function (o) { return [[o[0], 5], [o[1], 3], [o[2], 3], [o[3], 3]]; } }
      ];
      var c, base, o, k;
      for (c = 0; c < 5; c++) {
        base = [0, 1, 2, 3, 4].filter(function (x) { return x !== c; });
        o = [0, 1, 2, 3].map(function (q) { return base[(q + c) % 4]; });
        L1.forEach(function (t) { cards.push({ id: id++, level: 1, bonus: c, pts: 0, cost: makeCost(t(o)) }); });
      }
      for (c = 0; c < 5; c++) {
        base = [0, 1, 2, 3, 4].filter(function (x) { return x !== c; });
        o = [0, 1, 2, 3].map(function (q) { return base[(q + c) % 4]; });
        L2.forEach(function (t) { cards.push({ id: id++, level: 2, bonus: c, pts: t.pts, cost: makeCost(t.f(o)) }); });
      }
      for (c = 0; c < 5; c++) {
        base = [0, 1, 2, 3, 4].filter(function (x) { return x !== c; });
        o = [0, 1, 2, 3].map(function (q) { return base[(q + c) % 4]; });
        L3.forEach(function (t) { cards.push({ id: id++, level: 3, bonus: c, pts: t.pts, cost: makeCost(t.f(o)) }); });
      }
      return cards;
    }
    var ALL_CARDS = buildCards();
    function tokenCountFor(n) { return n <= 2 ? 4 : n === 3 ? 5 : 7; }
    function createState(cfg) {
      cfg = cfg || {};
      var n = Math.max(2, Math.min(4, cfg.players || 2));
      var names = (cfg.names || []).slice(0, n), bots = (cfg.bots || []).slice(0, n);
      while (names.length < n) names.push('친구' + (names.length + 1));
      while (bots.length < n) bots.push(false);
      var rnd = cfg.rng || Math.random;
      var deck = { 1: [], 2: [], 3: [] };
      ALL_CARDS.forEach(function (c) { deck[c.level].push(c); });
      [1, 2, 3].forEach(function (lv) { deck[lv] = shuffle(deck[lv], rnd); });
      var face = { 1: [], 2: [], 3: [] };
      [1, 2, 3].forEach(function (lv) { face[lv] = deck[lv].splice(0, 4); });
      var mode = cfg.gameMode === 'classic' ? 'classic' : 'speed';
      var target = mode === 'classic' ? 18 : 15;
      var noblePool = NOBLE_REQS.map(function (req, i) { return { id: i, pts: 3, req: req }; });
      var nobles = shuffle(noblePool, rnd).slice(0, mode === 'classic' ? 5 : n + 1);
      var tk = tokenCountFor(n);
      var players = [];
      for (var i = 0; i < n; i++) {
        players.push({ name: names[i], bot: !!bots[i], tokens: [0, 0, 0, 0, 0], gold: 0, cards: [], reserved: [], nobles: [], points: 0 });
      }
      return {
        n: n, names: names, players: players, bank: { tokens: [tk, tk, tk, tk, tk], gold: 5 },
        deck: deck, face: face, nobles: nobles, turn: 0, round: 1, gameMode: mode, target: target,
        lastRound: false, lastTrigger: -1, over: false, winners: [], passCount: 0
      };
    }
    function bonuses(p) { var b = [0, 0, 0, 0, 0]; p.cards.forEach(function (c) { b[c.bonus]++; }); return b; }
    function payPlan(st, pi, card) {
      var p = st.players[pi], bon = bonuses(p), gems = [0, 0, 0, 0, 0], goldNeed = 0;
      for (var c = 0; c < 5; c++) {
        var need = Math.max(0, card.cost[c] - bon[c]);
        var use = Math.min(need, p.tokens[c]);
        gems[c] = use; goldNeed += need - use;
      }
      return { ok: goldNeed <= p.gold, gems: gems, gold: goldNeed };
    }
    function canBuy(st, pi, card) { return payPlan(st, pi, card).ok; }
    function doCount(st, pi) { var p = st.players[pi]; return p.tokens.reduce(function (a, b) { return a + b; }, 0) + p.gold; }
    function refill(st, lv) { if (st.deck[lv].length) st.face[lv].push(st.deck[lv].shift()); }
    function legalTake3(st, pi, colors) {
      if (!Array.isArray(colors) || colors.length < 1 || colors.length > 3) return false;
      var seen = {};
      for (var i = 0; i < colors.length; i++) {
        var c = colors[i];
        if (!(c >= 0 && c < 5) || seen[c] || st.bank.tokens[c] < 1) return false;
        seen[c] = true;
      }
      var avail = st.bank.tokens.filter(function (x) { return x > 0; }).length;
      if (colors.length < Math.min(3, avail)) return false;
      if (doCount(st, pi) + colors.length > 10) return false;
      return true;
    }
    function legalTake2(st, pi, color) {
      return color >= 0 && color < 5 && st.bank.tokens[color] >= 4 && doCount(st, pi) + 2 <= 10;
    }
    function computeWinners(s) {
      var mx = Math.max.apply(null, s.players.map(function (p) { return p.points; }));
      var w = [];
      s.players.forEach(function (p, i) { if (p.points === mx) w.push(i); });
      if (w.length > 1) {
        var minCards = Math.min.apply(null, w.map(function (i) { return s.players[i].cards.length; }));
        w = w.filter(function (i) { return s.players[i].cards.length === minCards; });
      }
      s.winners = w;
    }
    function endTurn(s) {
      var p = s.players[s.turn];
      if (p.points >= (s.target || 15) && !s.lastRound) { s.lastRound = true; s.lastTrigger = s.turn; }
      var next = (s.turn + 1) % s.n;
      if (s.lastRound && next === 0) {
        s.over = true; computeWinners(s);
      } else {
        s.turn = next;
        if (next === 0) s.round++;
      }
      return s;
    }
    function dispatch(st, act) {
      st = clone(st);
      var s = st;
      if (s.over) return s;
      if (act.type === 'take3') {
        if (!legalTake3(s, s.turn, act.colors)) return s;
        act.colors.forEach(function (c) { s.bank.tokens[c]--; s.players[s.turn].tokens[c]++; });
        s.passCount = 0;
        return endTurn(s);
      }
      if (act.type === 'take2') {
        if (!legalTake2(s, s.turn, act.color)) return s;
        s.bank.tokens[act.color] -= 2; s.players[s.turn].tokens[act.color] += 2;
        s.passCount = 0;
        return endTurn(s);
      }
      if (act.type === 'reserve') {
        var p = s.players[s.turn];
        if (p.reserved.length >= 3) return s;
        var card = null, fromFace = false, lv = 0, src = act.source || {};
        if (src.type === 'face') {
          lv = src.level;
          var fi = -1;
          s.face[lv].forEach(function (c, i) { if (c.id === src.cardId) fi = i; });
          if (fi < 0) return s;
          card = s.face[lv][fi]; s.face[lv].splice(fi, 1); fromFace = true;
        } else if (src.type === 'deck') {
          lv = src.level;
          if (!s.deck[lv].length) return s;
          card = s.deck[lv].pop();
        } else return s;
        p.reserved.push(card);
        if (s.bank.gold > 0) { s.bank.gold--; p.gold++; }
        if (fromFace) refill(s, lv);
        s.passCount = 0;
        return endTurn(s);
      }
      if (act.type === 'buy') {
        var pl = s.players[s.turn];
        var bcard = null, bFromFace = false, blv = 0, ri = -1, src2 = act.source || {};
        if (src2.type === 'face') {
          blv = src2.level;
          var bi = -1;
          s.face[blv].forEach(function (c, i) { if (c.id === src2.cardId) bi = i; });
          if (bi < 0) return s;
          bcard = s.face[blv][bi]; bFromFace = true;
        } else if (src2.type === 'reserved') {
          pl.reserved.forEach(function (c, i) { if (c.id === src2.cardId) ri = i; });
          if (ri < 0) return s;
          bcard = pl.reserved[ri];
        } else return s;
        var plan = payPlan(s, s.turn, bcard);
        if (!plan.ok) return s;
        for (var c = 0; c < 5; c++) { pl.tokens[c] -= plan.gems[c]; s.bank.tokens[c] += plan.gems[c]; }
        pl.gold -= plan.gold; s.bank.gold += plan.gold;
        if (bFromFace) {
          var di = -1;
          s.face[blv].forEach(function (cc, i) { if (cc.id === bcard.id) di = i; });
          if (di >= 0) s.face[blv].splice(di, 1);
          refill(s, blv);
        } else pl.reserved.splice(ri, 1);
        pl.cards.push(bcard); pl.points += bcard.pts;
        var bon = bonuses(pl), ni = -1;
        s.nobles.forEach(function (nb, i) { if (ni < 0 && nb.req.every(function (r, cc2) { return bon[cc2] >= r; })) ni = i; });
        if (ni >= 0) { var nb2 = s.nobles.splice(ni, 1)[0]; pl.nobles.push(nb2.pts); pl.points += nb2.pts; }
        s.passCount = 0;
        return endTurn(s);
      }
      if (act.type === 'pass') {
        s.passCount++;
        if (s.passCount >= s.n) { s.over = true; computeWinners(s); return s; }
        return endTurn(s);
      }
      return s;
    }
    /* ---- bot ---- */
    function nobleNeed(p, nobles) {
      var bon = bonuses(p), need = [0, 0, 0, 0, 0];
      nobles.forEach(function (nb) { for (var c = 0; c < 5; c++) need[c] += Math.max(0, nb.req[c] - bon[c]); });
      return need;
    }
    function scoreCard(card, needs) { return card.pts * 10 + Math.min(4, needs[card.bonus]); }
    function costSum(card) { return card.cost.reduce(function (a, b) { return a + b; }, 0); }
    function remainingGap(st, pi, card) {
      var p = st.players[pi], bon = bonuses(p), g = 0;
      for (var c = 0; c < 5; c++) g += Math.max(0, card.cost[c] - bon[c] - p.tokens[c]);
      g -= Math.min(g, p.gold);
      return Math.max(0, g);
    }
    function botAction(st) {
      var pi = st.turn, p = st.players[pi];
      var opts = [];
      [1, 2, 3].forEach(function (lv) { st.face[lv].forEach(function (c) { opts.push({ source: { type: 'face', level: lv, cardId: c.id }, card: c }); }); });
      p.reserved.forEach(function (c) { opts.push({ source: { type: 'reserved', cardId: c.id }, card: c }); });
      var needs = nobleNeed(p, st.nobles);
      var buyable = opts.filter(function (o) { return canBuy(st, pi, o.card); });
      if (buyable.length) {
        buyable.sort(function (a, b) { return (scoreCard(b.card, needs) - scoreCard(a.card, needs)) || (costSum(a.card) - costSum(b.card)); });
        return { type: 'buy', source: buyable[0].source };
      }
      if (p.reserved.length < 3) {
        var faceOpts = opts.filter(function (o) { return o.source.type === 'face'; });
        var rc = faceOpts.slice().sort(function (a, b) { return (scoreCard(b.card, needs) - scoreCard(a.card, needs)) || (a.card.level - b.card.level); });
        if (rc.length && (rc[0].card.pts >= 2 || rc[0].card.level >= 2)) return { type: 'reserve', source: rc[0].source };
      }
      if (opts.length) {
        var targets = opts.slice().sort(function (a, b) { return (remainingGap(st, pi, a.card) - remainingGap(st, pi, b.card)) || (scoreCard(b.card, needs) - scoreCard(a.card, needs)); });
        var tgt = targets[0], bon = bonuses(p), need = [0, 0, 0, 0, 0];
        for (var c = 0; c < 5; c++) need[c] = Math.max(0, tgt.card.cost[c] - bon[c] - p.tokens[c]);
        var caps = doCount(st, pi), twoCand = -1;
        for (var c2 = 0; c2 < 5; c2++) {
          if (need[c2] >= 2 && st.bank.tokens[c2] >= 4 && caps + 2 <= 10) {
            if (twoCand < 0 || need[c2] > need[twoCand]) twoCand = c2;
          }
        }
        if (twoCand >= 0) return { type: 'take2', color: twoCand };
        var avail = st.bank.tokens.filter(function (x) { return x > 0; }).length;
        var want = Math.min(3, avail), maxByCap = 10 - caps;
        var order = [0, 1, 2, 3, 4].filter(function (c3) { return st.bank.tokens[c3] > 0; })
          .sort(function (a, b) { return need[b] - need[a]; });
        var colors = [];
        for (var i = 0; i < order.length && colors.length < want; i++) colors.push(order[i]);
        colors = colors.slice(0, Math.max(0, Math.min(colors.length, maxByCap)));
        if (colors.length >= Math.min(3, avail) && colors.length >= 1 && legalTake3(st, pi, colors)) return { type: 'take3', colors: colors };
      }
      return { type: 'pass' };
    }
    return {
      COLORS: COLORS, NOBLE_REQS: NOBLE_REQS, ALL_CARDS: ALL_CARDS,
      createState: createState, dispatch: dispatch, bonuses: bonuses, payPlan: payPlan, canBuy: canBuy,
      tokenCountFor: tokenCountFor, legalTake3: legalTake3, legalTake2: legalTake2, doCount: doCount, botAction: botAction
    };
  })();

  /* =====================================================================
     5. 라이어 게임 (Liar) — 3~10인 패스앤플레이
     ===================================================================== */
  var Liar = (function () {
    var PACKS = [
      { id: 'food', name: '음식', words: ['김치찌개', '떡볶이', '치킨', '피자', '라면', '초밥', '삼겹살', '냉면', '햄버거', '김밥', '파스타', '부대찌개', '만두', '붕어빵', '아이스크림', '돈가스', '짜장면', '샐러드'] },
      { id: 'animal', name: '동물', words: ['코끼리', '펭귄', '고양이', '사자', '기린', '다람쥐', '악어', '타조', '하마', '너구리', '돌고래', '부엉이', '카멜레온', '고슴도치', '판다', '캥거루', '수달', '독수리'] },
      { id: 'job', name: '직업', words: ['소방관', '경찰관', '의사', '선생님', '요리사', '농부', '파일럿', '가수', '화가', '기자', '변호사', '약사', '미용사', '택배기사', '바리스타', '건축가', '마술사', '통역사'] },
      { id: 'show', name: '영화·드라마', words: ['해리포터', '아바타', '타이타닉', '기생충', '어벤져스', '오징어게임', '겨울왕국', '인터스텔라', '범죄도시', '더 글로리', '스타워즈', '쥬라기공원', '인셉션', '이태원 클라쓰', '킹덤', '파묘', '라라랜드', '미나리'] },
      { id: 'sport', name: '스포츠', words: ['축구', '야구', '농구', '배구', '수영', '테니스', '골프', '양궁', '피겨스케이팅', '배드민턴', '탁구', '복싱', '스케이트보드', '볼링', '마라톤', '핸드볼', '펜싱', '유도'] },
      { id: 'travel', name: '여행지', words: ['제주도', '해운대', '경주', '강릉', '남산타워', '파리', '도쿄', '하와이', '다낭', '방콕', '뉴욕', '시드니', '교토', '오사카', '세부', '삿포로', '이스탄불', '베네치아'] },
      { id: 'thing', name: '물건', words: ['우산', '칫솔', '지갑', '스마트폰', '안경', '자전거', '텀블러', '이어폰', '손목시계', '가위', '베개', '청소기', '헤어드라이어', '공책', '텐트', '카메라', '냉장고', '도어락'] }
    ];
    function liarCountFor(n) { return n >= 7 ? 2 : 1; }
    function pickWord(packId, rnd) {
      var r = rnd || Math.random;
      var pack = null;
      if (packId !== 'random') {
        for (var i = 0; i < PACKS.length; i++) if (PACKS[i].id === packId) pack = PACKS[i];
      }
      if (!pack) pack = PACKS[Math.floor(r() * PACKS.length)];
      var sh = shuffle(pack.words, r);
      return { topicId: pack.id, topicName: pack.name, answer: sh[0], decoy: sh[1] };
    }
    function newRound(st, rnd) {
      var r = rnd || Math.random;
      var w = pickWord(st.topicPref, r);
      var lc = Math.max(1, Math.min(2, st.liarCount || 1));
      if (st.n < 7) lc = 1;
      var idx = shuffle(Array.from({ length: st.n }, function (_, i) { return i; }), r).slice(0, lc).sort(function (a, b) { return a - b; });
      var hands = [];
      for (var i = 0; i < st.n; i++) {
        if (idx.indexOf(i) >= 0) hands.push(st.foolMode ? w.decoy : null);
        else hands.push(w.answer);
      }
      st.topicId = w.topicId; st.topicName = w.topicName; st.answer = w.answer; st.decoy = w.decoy;
      st.liars = idx; st.hands = hands;
      st.phase = 'reveal'; st.revealIdx = 0; st.voteRound = 0;
      st.votes = new Array(st.n).fill(-1); st.voteIdx = 0; st.tied = []; st.caught = null;
      st.guessIdx = -1; st.result = null; st.timerExpired = false;
      return st;
    }
    function createState(cfg, rnd) {
      cfg = cfg || {};
      var n = Math.max(3, Math.min(10, cfg.players || 4));
      var names = (cfg.names || []).slice(0, n);
      while (names.length < n) names.push('친구' + (names.length + 1));
      var mode = cfg.gameMode === 'classic' ? 'classic' : 'speed';
      var st = {
        n: n, names: names, foolMode: !!cfg.foolMode, gameMode: mode,
        timerSec: cfg.timerSec || (mode === 'classic' ? 300 : 180),
        topicPref: cfg.topic || 'random', round: 1, liarCount: cfg.liarCount ? Math.max(1, Math.min(2, cfg.liarCount)) : liarCountFor(n),
        matchTarget: mode === 'classic' ? 2 : 0, matchWinner: null, over: false,
        score: { citizens: 0, liars: 0 }
      };
      if (n < 7) st.liarCount = 1;
      return newRound(st, rnd);
    }
    function checkMatch(s) {
      if (s.matchTarget && (s.score.citizens >= s.matchTarget || s.score.liars >= s.matchTarget)) {
        s.over = true;
        s.matchWinner = s.score.citizens > s.score.liars ? 'citizens' : 'liars';
      }
    }
    function dispatch(st, act, rnd) {
      var s = clone(st);
      if (act.type === 'revealNext') {
        if (s.phase !== 'reveal') return s;
        if (s.revealIdx < s.n - 1) { s.revealIdx++; return s; }
        s.phase = 'discuss'; s.timerExpired = false;
        return s;
      }
      if (act.type === 'toVote') {
        if (s.phase !== 'discuss') return s;
        s.phase = 'vote'; s.voteIdx = 0; s.votes = new Array(s.n).fill(-1); s.voteRound = 0; s.tied = [];
        return s;
      }
      if (act.type === 'vote') {
        if (s.phase !== 'vote') return s;
        var t = act.target;
        if (!(t >= 0 && t < s.n) || t === s.voteIdx) return s;
        if (s.voteRound > 0 && s.tied.indexOf(t) < 0) return s;
        s.votes[s.voteIdx] = t;
        if (s.voteIdx < s.n - 1) { s.voteIdx++; return s; }
        var tally = new Array(s.n).fill(0);
        s.votes.forEach(function (v) { tally[v]++; });
        var mx = Math.max.apply(null, tally), top = [];
        tally.forEach(function (v, i) { if (v === mx) top.push(i); });
        s.lastTally = tally;
        if (top.length > 1) {
          if (s.voteRound === 0) { s.voteRound = 1; s.tied = top; s.votes = new Array(s.n).fill(-1); s.voteIdx = 0; return s; }
          s.phase = 'result'; s.result = { winner: 'liars', reason: '지목이 끝까지 갈려 아무도 확정되지 않았어요. 라이어 승리!' };
          s.score.liars++; checkMatch(s); return s;
        }
        var c = top[0]; s.caught = c;
        if (s.liars.indexOf(c) >= 0) { s.phase = 'guess'; s.guessIdx = c; return s; }
        s.phase = 'result';
        s.result = { winner: 'citizens', reason: '지목된 ' + s.names[c] + ' 님은 라이어가 아니었어요! 시민 승리!' };
        s.score.citizens++; checkMatch(s);
        return s;
      }
      if (act.type === 'guess') {
        if (s.phase !== 'guess') return s;
        var ok = normText(act.text) === normText(s.answer);
        s.phase = 'result';
        if (ok) {
          s.result = { winner: 'liars', reason: '라이어 ' + s.names[s.guessIdx] + ' 님이 제시어 "' + s.answer + '"을(를) 정확히 맞혔어요! 라이어 역전 승리!' };
        } else {
          s.result = { winner: 'citizens', reason: '라이어 ' + s.names[s.guessIdx] + ' 님이 제시어를 맞히지 못했어요. 정답은 "' + s.answer + '". 시민 승리!' };
        }
        s.score[s.result.winner]++; checkMatch(s);
        return s;
      }
      if (act.type === 'nextRound') {
        if (s.phase !== 'result' || s.over) return s;
        s.round++;
        newRound(s, rnd);
        return s;
      }
      return s;
    }
    return { PACKS: PACKS, liarCountFor: liarCountFor, createState: createState, dispatch: dispatch, pickWord: pickWord };
  })();

  /* =====================================================================
     6. 한밤의 늑대 (Werewolf — one-night style) — 3~10인
     ===================================================================== */
  var Werewolf = (function () {
    var ROLES = {
      villager: { name: '마을주민', team: 'village', emoji: '🧑‍🌾', night: '특별한 밤 행동이 없습니다. 토론으로 늑대를 찾아내세요.' },
      wolf: { name: '늑대', team: 'wolf', emoji: '🐺', night: '다른 늑대가 누구인지 확인합니다.' },
      seer: { name: '예언자', team: 'village', emoji: '🔮', night: '플레이어 1명 또는 중앙 카드 2장을 몰래 엿봅니다.' },
      robber: { name: '도둑', team: 'village', emoji: '🦝', night: '다른 플레이어 1명과 카드를 맞바꿀 수 있습니다(안 바꿔도 됨).' },
      troublemaker: { name: '말썽쟁이', team: 'village', emoji: '😜', night: '다른 플레이어 2명의 카드를 맞바꿉니다(안 바꿔도 됨).' },
      insomniac: { name: '수면자', team: 'village', emoji: '😴', night: '밤이 끝나갈 때 자신의 최종 카드를 확인합니다.' },
      hunter: { name: '사냥꾼', team: 'village', emoji: '🏹', night: '특별한 밤 행동이 없습니다.' },
      tanner: { name: '무두장이', team: 'tanner', emoji: '🎭', night: '투표로 최후의 대상이 되면 혼자 승리합니다!' },
      minion: { name: '하수인', team: 'wolf', emoji: '😈', night: '늑대가 누구인지 확인합니다. 늑대가 살아남으면 함께 승리합니다.' }
    };
    var ROLE_KEYS = ['villager', 'wolf', 'seer', 'robber', 'troublemaker', 'insomniac', 'hunter', 'tanner', 'minion'];
    var NIGHT_ORDER = ['wolf', 'minion', 'seer', 'robber', 'troublemaker', 'insomniac'];
    var NIGHT_INFO = {
      wolf: { title: '늑대 차례', emoji: '🐺', who: '늑대인 사람만 화면을 봐 주세요.', btn: '🐺 늑대다 — 동료 확인' },
      minion: { title: '하수인 차례', emoji: '😈', who: '하수인인 사람만 화면을 봐 주세요.', btn: '😈 하수인이다 — 늑대 확인' },
      seer: { title: '예언자 차례', emoji: '🔮', who: '예언자인 사람만 화면을 봐 주세요.', btn: '🔮 예언자다 — 엿보기' },
      robber: { title: '도둑 차례', emoji: '🦝', who: '도둑인 사람만 화면을 봐 주세요.', btn: '🦝 도둑이다 — 카드 바꾸기' },
      troublemaker: { title: '말썽쟁이 차례', emoji: '😜', who: '말썽쟁이인 사람만 화면을 봐 주세요.', btn: '😜 말썽쟁이 — 두 명 바꾸기' },
      insomniac: { title: '수면자 차례', emoji: '😴', who: '수면자인 사람만 화면을 봐 주세요.', btn: '😴 수면자다 — 내 카드 보기' }
    };
    function recommendRoles(n) {
      var C = { wolf: 1, seer: 1, robber: 1, troublemaker: 1, insomniac: 1, hunter: 0, tanner: 0, minion: 0, villager: 0 };
      if (n === 3) { C.villager = 1; }
      else if (n === 4) { C.hunter = 1; C.villager = 1; }
      else if (n === 5) { C.hunter = 1; C.tanner = 1; C.villager = 1; }
      else if (n === 6) { C.wolf = 2; C.hunter = 1; C.villager = 2; }
      else if (n === 7) { C.wolf = 2; C.hunter = 1; C.tanner = 1; C.villager = 2; }
      else if (n === 8) { C.wolf = 2; C.minion = 1; C.hunter = 1; C.tanner = 1; C.villager = 2; }
      else if (n === 9) { C.wolf = 3; C.minion = 1; C.hunter = 1; C.tanner = 1; C.villager = 2; }
      else { C.wolf = 3; C.minion = 1; C.hunter = 1; C.tanner = 1; C.villager = 3; }
      return C;
    }
    /* 👑 클래식: 모든 밤 행동 역할(예언자·도둑·말성쟁이·수면자) + 사냥꾼·무두장이·하수인을 포함한 풀 구성 */
    function classicRoles(n) {
      n = Math.max(3, Math.min(10, n | 0));
      var C = {
        wolf: n >= 6 ? (n >= 9 ? 3 : 2) : 1, seer: 1, robber: 1, troublemaker: 1, insomniac: 1,
        hunter: 1, tanner: n >= 4 ? 1 : 0, minion: n >= 5 ? 1 : 0, villager: 0
      };
      var used = 0; for (var k in C) used += C[k];
      C.villager = Math.max(0, (n + 3) - used);
      return C;
    }
    function totalCounts(C) { var t = 0; for (var k in C) t += C[k] || 0; return t; }
    function validateCounts(n, C) {
      if (totalCounts(C) !== n + 3) return '카드는 모두 ' + (n + 3) + '장이어야 해요 (현재 ' + totalCounts(C) + '장).';
      if ((C.wolf || 0) < 1) return '늑대는 최소 1명 필요해요.';
      var vil = (C.villager || 0) + (C.seer || 0) + (C.robber || 0) + (C.troublemaker || 0) + (C.insomniac || 0) + (C.hunter || 0);
      if (vil < 1) return '마을 진영 역할이 최소 1장 필요해요.';
      if ((C.wolf || 0) > n) return '늑대가 플레이어 수보다 많을 수 없어요.';
      return null;
    }
    function deckFromCounts(C) {
      var d = [];
      ROLE_KEYS.forEach(function (k) { for (var i = 0; i < (C[k] || 0); i++) d.push(k); });
      return d;
    }
    function createState(cfg, rnd) {
      cfg = cfg || {};
      var n = Math.max(3, Math.min(10, cfg.players || 4));
      var names = (cfg.names || []).slice(0, n);
      while (names.length < n) names.push('친구' + (names.length + 1));
      var mode = cfg.gameMode === 'classic' ? 'classic' : 'speed';
      var counts = cfg.counts ? clone(cfg.counts) : (mode === 'classic' ? classicRoles(n) : recommendRoles(n));
      if (validateCounts(n, counts)) counts = mode === 'classic' ? classicRoles(n) : recommendRoles(n);
      var r = rnd || Math.random;
      var deck = shuffle(deckFromCounts(counts), r);
      var hands = deck.slice(0, n), center = deck.slice(n, n + 3);
      var steps = NIGHT_ORDER.filter(function (k) { return (counts[k] || 0) > 0; });
      return {
        n: n, names: names, counts: counts, gameMode: mode, initialHands: hands.slice(), hands: hands, center: center,
        steps: steps, phase: 'deal', dealIdx: 0, stepIdx: 0, lastPeek: null, nightLog: [],
        timerSec: cfg.timerSec || 300, votes: new Array(n).fill(-1), voteIdx: 0,
        eliminated: [], result: null, round: 1, notice: ''
      };
    }
    function holderOf(s, role) { for (var i = 0; i < s.n; i++) if (s.hands[i] === role) return i; return -1; }
    function advanceStep(s) {
      s.stepIdx++;
      if (s.stepIdx >= s.steps.length) { s.phase = 'day'; s.timerExpired = false; }
    }
    function dispatch(st, act) {
      var s = clone(st);
      s.notice = '';
      if (act.type === 'dealNext') {
        if (s.phase !== 'deal') return s;
        if (s.dealIdx < s.n - 1) { s.dealIdx++; return s; }
        s.phase = 'night'; s.stepIdx = 0; s.lastPeek = null;
        return s;
      }
      if (act.type === 'clearPeek') { s.lastPeek = null; return s; }
      if (s.phase === 'night') {
        var step = s.steps[s.stepIdx];
        if (act.type === 'nightNext') { s.lastPeek = null; advanceStep(s); return s; }
        if (act.type === 'nightLook') {
          if (step === 'wolf') {
            var ws = [];
            for (var i = 0; i < s.n; i++) if (s.hands[i] === 'wolf') ws.push(s.names[i]);
            s.lastPeek = { title: '🐺 늑대', text: ws.length ? ('늑대: ' + ws.join(', ')) : '이 판에는 늑대가 없어요.' };
          } else if (step === 'minion') {
            var ws2 = [];
            for (var j = 0; j < s.n; j++) if (s.hands[j] === 'wolf') ws2.push(s.names[j]);
            s.lastPeek = { title: '😈 하수인이 본 늑대', text: ws2.length ? ('늑대: ' + ws2.join(', ')) : '이 판에는 늑대가 없어요.' };
          }
          return s;
        }
        if (act.type === 'seerPlayer') {
          if (step !== 'seer') return s;
          if (holderOf(s, 'seer') < 0) { s.notice = '이번 밤에는 예언자 카드를 쥔 사람이 없어요.'; return s; }
          var t = act.target;
          if (!(t >= 0 && t < s.n)) return s;
          var rn = ROLES[s.hands[t]].name;
          s.lastPeek = { title: '🔮 예언자가 본 카드', text: s.names[t] + ' 님: ' + rn };
          s.nightLog.push('예언자가 ' + s.names[t] + ' 님의 카드(' + rn + ')를 엿보았습니다.');
          advanceStep(s); return s;
        }
        if (act.type === 'seerCenter') {
          if (step !== 'seer') return s;
          if (holderOf(s, 'seer') < 0) { s.notice = '이번 밤에는 예언자 카드를 쥔 사람이 없어요.'; return s; }
          var c1 = ROLES[s.center[0]].name, c2 = ROLES[s.center[1]].name;
          s.lastPeek = { title: '🔮 예언자가 본 중앙 카드 2장', text: c1 + ', ' + c2 };
          s.nightLog.push('예언자가 중앙 카드 2장(' + c1 + ', ' + c2 + ')을 엿보았습니다.');
          advanceStep(s); return s;
        }
        if (act.type === 'robberSwap') {
          if (step !== 'robber') return s;
          var ra = holderOf(s, 'robber');
          if (ra < 0) { s.notice = '이번 밤에는 도둑 카드를 쥔 사람이 없어요 (중앙에 있어요).'; return s; }
          var rt = act.target;
          if (!(rt >= 0 && rt < s.n) || rt === ra) return s;
          var tmp = s.hands[ra]; s.hands[ra] = s.hands[rt]; s.hands[rt] = tmp;
          var newRole = ROLES[s.hands[ra]].name;
          s.lastPeek = { title: '🦝 도둑이 바꾼 결과', text: s.names[rt] + ' 님과 맞바꿨습니다. 내 새 카드: ' + newRole };
          s.nightLog.push('도둑이 ' + s.names[rt] + ' 님과 카드를 맞바꿨습니다.');
          advanceStep(s); return s;
        }
        if (act.type === 'troubleSwap') {
          if (step !== 'troublemaker') return s;
          var ta = holderOf(s, 'troublemaker');
          if (ta < 0) { s.notice = '이번 밤에는 말썽쟁이 카드를 쥔 사람이 없어요.'; return s; }
          var a = act.a, b = act.b;
          if (!(a >= 0 && a < s.n && b >= 0 && b < s.n) || a === b || a === ta || b === ta) return s;
          var t2 = s.hands[a]; s.hands[a] = s.hands[b]; s.hands[b] = t2;
          s.nightLog.push('말썽쟁이가 ' + s.names[a] + ' 님과 ' + s.names[b] + ' 님의 카드를 맞바꿨습니다.');
          s.lastPeek = null;
          advanceStep(s); return s;
        }
        if (act.type === 'insomniacLook') {
          if (step !== 'insomniac') return s;
          var ia = holderOf(s, 'insomniac');
          if (ia < 0) { s.notice = '이번 밤에는 수면자 카드를 쥔 사람이 없어요.'; return s; }
          s.lastPeek = { title: '😴 수면자의 최종 카드', text: '내 카드: ' + ROLES[s.hands[ia]].name };
          s.nightLog.push('수면자가 자신의 최종 카드를 확인했습니다.');
          advanceStep(s); return s;
        }
        return s;
      }
      if (act.type === 'toVote') {
        if (s.phase !== 'day') return s;
        s.phase = 'vote'; s.voteIdx = 0; s.votes = new Array(s.n).fill(-1);
        return s;
      }
      if (act.type === 'vote') {
        if (s.phase !== 'vote') return s;
        var vt = act.target;
        if (!(vt >= 0 && vt < s.n) || vt === s.voteIdx) return s;
        s.votes[s.voteIdx] = vt;
        if (s.voteIdx < s.n - 1) { s.voteIdx++; return s; }
        return computeResult(s);
      }
      return s;
    }
    function computeResult(s) {
      var tally = new Array(s.n).fill(0);
      s.votes.forEach(function (t) { if (t >= 0) tally[t]++; });
      var mx = Math.max.apply(null, tally), elim = [];
      for (var i = 0; i < s.n; i++) if (tally[i] === mx && mx > 0) elim.push(i);
      s.eliminated = elim;
      var fr = s.hands;
      var tannerDead = elim.filter(function (i) { return fr[i] === 'tanner'; });
      var wolfDead = elim.filter(function (i) { return fr[i] === 'wolf'; });
      var winner, msg;
      if (tannerDead.length) {
        winner = 'tanner';
        msg = '무두장이 ' + tannerDead.map(function (i) { return s.names[i]; }).join(', ') + ' 님이 최후의 대상이 되어 혼자 승리! 🎭';
      } else if (wolfDead.length) {
        winner = 'village';
        msg = '늑대 ' + wolfDead.map(function (i) { return s.names[i]; }).join(', ') + ' 님이 지목되어 마을 진영 승리! 🎉';
      } else {
        winner = 'wolf';
        msg = elim.length
          ? '지목된 ' + elim.map(function (i) { return s.names[i]; }).join(', ') + ' 님은 늑대가 아니었어요. 늑대 진영 승리! 🐺'
          : '아무도 지목되지 않아 늑대 진영 승리! 🐺';
      }
      s.result = {
        winner: winner, msg: msg, eliminated: elim, tally: tally,
        finalRoles: fr.slice(), initialHands: s.initialHands.slice(), center: s.center.slice(), log: s.nightLog.slice()
      };
      s.phase = 'result';
      return s;
    }
    return {
      ROLES: ROLES, ROLE_KEYS: ROLE_KEYS, NIGHT_ORDER: NIGHT_ORDER, NIGHT_INFO: NIGHT_INFO,
      recommendRoles: recommendRoles, classicRoles: classicRoles, totalCounts: totalCounts, validateCounts: validateCounts,
      createState: createState, dispatch: dispatch, holderOf: holderOf
    };
  })();

  /* =====================================================================
     7. 성채의 도시 (Citadel — original character-draft city builder) — 1~10인
     ===================================================================== */
  var Citadel = (function () {
    var COLORS = [
      { id: 'noble', name: '귀족', hex: '#e6c6a0' },
      { id: 'religious', name: '종교', hex: '#b9d7f0' },
      { id: 'commercial', name: '상업', hex: '#f3d98b' },
      { id: 'military', name: '군사', hex: '#e0a99f' },
      { id: 'special', name: '특수', hex: '#cbb8de' }
    ];
    var CARD_DEFS = [
      { id: 0, name: '영지', color: 0, cost: 1 }, { id: 1, name: '저택', color: 0, cost: 2 },
      { id: 2, name: '궁정', color: 0, cost: 3 }, { id: 3, name: '대저택', color: 0, cost: 4 },
      { id: 4, name: '왕궁', color: 0, cost: 5 }, { id: 5, name: '옥좌', color: 0, cost: 6 },
      { id: 6, name: '예배당', color: 1, cost: 1 }, { id: 7, name: '성소', color: 1, cost: 2 },
      { id: 8, name: '수도원', color: 1, cost: 3 }, { id: 9, name: '사원', color: 1, cost: 3 },
      { id: 10, name: '대성당', color: 1, cost: 4 }, { id: 11, name: '성당', color: 1, cost: 5 },
      { id: 12, name: '노점', color: 2, cost: 1 }, { id: 13, name: '상회', color: 2, cost: 2 },
      { id: 14, name: '교역소', color: 2, cost: 2 }, { id: 15, name: '시장', color: 2, cost: 3 },
      { id: 16, name: '항구', color: 2, cost: 3 }, { id: 17, name: '은행', color: 2, cost: 4 },
      { id: 18, name: '대상단', color: 2, cost: 5 },
      { id: 19, name: '보루', color: 3, cost: 1 }, { id: 20, name: '망루', color: 3, cost: 2 },
      { id: 21, name: '성벽', color: 3, cost: 3 }, { id: 22, name: '병영', color: 3, cost: 3 },
      { id: 23, name: '성문', color: 3, cost: 4 }, { id: 24, name: '요새', color: 3, cost: 4 },
      { id: 25, name: '우물', color: 4, cost: 1 }, { id: 26, name: '도서관', color: 4, cost: 2 },
      { id: 27, name: '연회장', color: 4, cost: 3 }, { id: 28, name: '대장간', color: 4, cost: 4 },
      { id: 29, name: '박물관', color: 4, cost: 4 }, { id: 30, name: '분수대', color: 4, cost: 5 }
    ];
    function cardDef(id) { return CARD_DEFS[id]; }
    var ROLE_DEFS = {
      1: { name: '암살자', emoji: '🗡️', short: '다른 역할 1개를 지목 → 그 역할은 이번 라운드 행동 불가.' },
      2: { name: '도둑', emoji: '🪙', short: '다른 역할 1개를 지목 → 그 역할 차례에 금화를 전부 가져옴.' },
      3: { name: '마술사', emoji: '🎩', short: '다른 플레이어 1명과 손패 전체를 맞바꿈(또는 안 씀).' },
      4: { name: '왕', emoji: '👑', short: '왕관을 받아 다음 라운드의 선(先)이 됨.' },
      5: { name: '주교', emoji: '⛪', short: '종교 구역당 금화 +1. 이번 라운드 내 구역은 장군이 파괴 불가.' },
      6: { name: '상인', emoji: '⚖️', short: '금화 +1, 상업 구역당 금화 +1.' },
      7: { name: '건축가', emoji: '🏗️', short: '이번 턴 구역 최대 3채 건설. 카드 뽑기는 3장 중 1장.' },
      8: { name: '장군', emoji: '🛡️', short: '군사 구역당 금화 +1. 금화 (비용-1)을 내고 남의 구역 1개 파괴.' },
      9: { name: '연금술사', emoji: '⚗️', short: '특수 구역당 금화 +1. 금화 1을 내고 카드 3장 중 1장 획득.' },
      10: { name: '귀족', emoji: '💎', short: '귀족·종교 구역당 금화 +1. 다른 플레이어에게서 금화 1 징수.' }
    };
    function makePlan(humanCount, opts) {
      opts = opts || {};
      var n = humanCount, botsAdded = 0, mode = 'draft', note = '';
      if (n === 1) { n = 4; botsAdded = 3; note = '1인 → AI 봇 3명을 더해 4인전으로 자동 세팅'; }
      else if (n === 2 || n === 3) {
        if (opts.fillBots !== false) { botsAdded = 4 - n; n = 4; mode = 'draft'; note = humanCount + '인 + AI 봇 ' + botsAdded + '명 → 4인전 세팅'; }
        else { mode = 'simple'; note = humanCount + '인 간소 규칙 · 역할 1장씩 무작위 배정(드래프트 생략)'; }
      }
      var useExt = false;
      if (n >= 9) useExt = true;
      else if (n === 8 && (opts.extension || opts.gameMode === 'classic')) useExt = true;
      var totalRoles = useExt ? 10 : 8;
      var faceUp = 0, faceDown = 0;
      if (mode === 'draft') {
        if (n === 4) { faceUp = 2; faceDown = 1; }
        else if (n === 5) { faceUp = 1; faceDown = 1; }
        else if (n === 6) { faceUp = 0; faceDown = 1; }
        else { faceUp = 0; faceDown = 0; }
      }
      return { n: n, botsAdded: botsAdded, mode: mode, useExt: useExt, totalRoles: totalRoles, faceUp: faceUp, faceDown: faceDown, note: note };
    }
    function defaultTarget(humanCount, opts) {
      if (opts && opts.target) return opts.target;
      if (opts && opts.gameMode === 'classic') return 8;
      if ((humanCount === 2 || humanCount === 3) && opts && opts.fillBots === false) return 8;
      return 7;
    }
    function createState(cfg, rnd) {
      cfg = cfg || {};
      var r = rnd || Math.random;
      var humanCount = Math.max(1, Math.min(10, cfg.players || 4));
      var plan = makePlan(humanCount, cfg);
      var n = plan.n;
      var names = [], bots = [];
      for (var i = 0; i < humanCount; i++) { names.push((cfg.names && cfg.names[i]) || (i === 0 ? '나' : '친구' + (i + 1))); bots.push(false); }
      for (var b = 0; b < plan.botsAdded; b++) { names.push('🤖 AI 봇 ' + (b + 1)); bots.push(true); }
      var target = defaultTarget(humanCount, cfg);
      var cMode = cfg.gameMode === 'classic' ? 'classic' : 'speed';
      var baseCards = CARD_DEFS.map(function (c) { return c.id; });
      var deck = shuffle(baseCards.concat(baseCards, baseCards), r); // 3 copies of each of the 31 districts (93 cards)
      var players = [];
      for (var p = 0; p < n; p++) players.push({ name: names[p], bot: bots[p], hand: [], gold: 2, districts: [] });
      var st = {
        n: n, humanCount: humanCount, names: names, bots: bots, gameMode: cMode, players: players, roles: new Array(11).fill(-1),
        target: target, plan: plan, draft: null, phase: 'call', round: 1, firstPlayer: 0,
        callOrder: [], callIdx: 0, callRole: 0, actor: -1,
        killedRole: 0, stealRole: 0, protectedPid: -1, crownPid: -1,
        actionDone: false, buildLimit: 1, buildsThisTurn: 0, abilityUsed: false,
        drawn: null, pending: null, deck: deck, discard: [],
        firstCompleted: -1, roundLog: [], turnLog: [], result: null, over: false,
        passStreak: 0, notice: ''
      };
      setupRound(st, r);
      return st;
    }
    // Set up the role draft (or simple dealing) for the current round.
    function setupRound(s, r) {
      r = r || Math.random;
      s.roles = new Array(11).fill(-1);
      s.killedRole = 0; s.stealRole = 0; s.protectedPid = -1; s.crownPid = -1;
      s.actor = -1; s.callIdx = 0; s.callRole = 0; s.callOrder = [];
      s.actionDone = false; s.buildsThisTurn = 0; s.buildLimit = 1; s.abilityUsed = false;
      s.drawn = null; s.pending = null; s.turnLog = []; s.firstCompleted = -1;
      if (s.plan.mode === 'simple') {
        var pick = shuffle([1, 2, 3, 4, 5, 6, 7, 8], r).slice(0, s.n);
        pick.forEach(function (role, idx) { s.roles[role] = idx; });
        s.draft = null; buildCallOrder(s); callCheck(s);
      } else {
        var total = s.plan.totalRoles, pool = [];
        for (var k = 1; k <= total; k++) pool.push(k);
        pool = shuffle(pool, r);
        var faceUp = pool.splice(0, s.plan.faceUp);
        pool.splice(0, s.plan.faceDown);
        s.draft = {
          pool: pool, faceUp: faceUp, faceDown: s.plan.faceDown, pickIdx: 0, picks: [],
          order: Array.from({ length: s.n }, function (_, q) { return (s.firstPlayer + q) % s.n; }),
          totalRoles: total
        };
        s.phase = 'draft';
      }
    }
    function buildCallOrder(st) {
      var order = [];
      var total = st.plan.totalRoles;
      for (var k = 1; k <= total; k++) if (st.roles[k] >= 0) order.push(k);
      st.callOrder = order; st.callIdx = 0; st.callRole = 0;
    }
    function callCheck(s) {
      while (s.callIdx < s.callOrder.length && s.roles[s.callOrder[s.callIdx]] < 0) s.callIdx++;
      if (s.callIdx >= s.callOrder.length) { finishRound(s); return; }
      s.callRole = s.callOrder[s.callIdx];
      s.phase = 'call';
    }
    function roleOfPlayer(s, pid) {
      for (var k = 1; k <= 10; k++) if (s.roles[k] === pid) return k;
      return 0;
    }
    function distCount(p, color) {
      var c = 0; p.districts.forEach(function (id) { if (CARD_DEFS[id].color === color) c++; }); return c;
    }
    function drawCards(s, k) {
      var out = [];
      for (var i = 0; i < k; i++) {
        if (!s.deck.length) {
          if (!s.discard.length) break;
          s.deck = shuffle(s.discard, Math.random); s.discard = [];
        }
        out.push(s.deck.shift());
      }
      return out;
    }
    function finishRound(s) {
      var anyComplete = s.players.some(function (p) { return p.districts.length >= s.target; });
      if (!anyComplete) {
        // no one finished the city yet → carry the crown, start the next round
        if (s.crownPid >= 0) s.firstPlayer = s.crownPid;
        s.round++;
        setupRound(s, Math.random);
        s.roundLog.push('라운드 ' + s.round + ' 시작 — 선: ' + s.names[s.firstPlayer]);
        return;
      }
      s.phase = 'result'; s.over = true;
      var rows = s.players.map(function (p, i) {
        var colors = {}, base = 0;
        p.districts.forEach(function (id) { colors[CARD_DEFS[id].color] = true; base += CARD_DEFS[id].cost; });
        var nColors = Object.keys(colors).length;
        var five = nColors >= 5 ? 3 : 0;
        var completed = p.districts.length >= s.target;
        var cbonus = 0;
        if (completed) cbonus = (i === s.firstCompleted) ? 4 : 2;
        return { pid: i, base: base, five: five, complete: completed ? cbonus : 0, total: base + five + cbonus, count: p.districts.length, colors: nColors };
      });
      var mx = Math.max.apply(null, rows.map(function (x) { return x.total; }));
      var winners = rows.filter(function (x) { return x.total === mx; }).map(function (x) { return x.pid; });
      s.result = { rows: rows, winners: winners, max: mx, target: s.target, crownPid: s.crownPid };
    }
    function incomeFor(s, role, p) {
      if (role === 4) return 0;
      if (role === 5) return distCount(p, 1);
      if (role === 6) return 1 + distCount(p, 2);
      if (role === 8) return distCount(p, 3);
      if (role === 9) return distCount(p, 4);
      if (role === 10) return distCount(p, 0) + distCount(p, 1);
      return 0;
    }
    function dispatch(st, act) {
      var s = clone(st);
      s.notice = '';
      if (s.phase === 'result' || s.over) return s;
      if (act.type === 'draftPick') {
        if (s.phase !== 'draft' || !s.draft) return s;
        var d = s.draft, at = d.pool.indexOf(act.role);
        if (at < 0) return s;
        var pid = d.order[d.pickIdx];
        d.pool.splice(at, 1);
        d.picks.push({ pid: pid, role: act.role });
        s.roles[act.role] = pid;
        d.pickIdx++;
        if (d.pickIdx >= d.order.length) {
          s.draft = { done: true, faceUp: d.faceUp, faceDown: d.faceDown, picks: d.picks, pool: d.pool, pickIdx: d.pickIdx, order: d.order, totalRoles: d.totalRoles };
          buildCallOrder(s); callCheck(s);
        }
        return s;
      }
      if (act.type === 'claim') {
        if (s.phase !== 'call') return s;
        var cr = s.callRole;
        if (cr === s.killedRole) return s;
        var ac = s.roles[cr];
        if (ac < 0) return s;
        s.actor = ac;
        s.turnLog = [];
        // thief steal
        if (s.stealRole === cr && s.killedRole !== 2 && s.roles[2] >= 0) {
          var thief = s.roles[2];
          if (thief !== ac) {
            var amt = s.players[ac].gold;
            if (amt > 0) {
              s.players[ac].gold = 0; s.players[thief].gold += amt;
              s.turnLog.push('🪙 도둑(' + s.players[thief].name + ')이 ' + s.players[ac].name + '에게서 금화 ' + amt + '개를 가져갔습니다.');
            }
          }
        }
        // passive income
        var inc = incomeFor(s, cr, s.players[ac]);
        if (inc > 0) { s.players[ac].gold += inc; s.turnLog.push('💰 ' + ROLE_DEFS[cr].name + ' 수입 +' + inc + '금화'); }
        if (cr === 4) { s.crownPid = ac; s.turnLog.push('👑 ' + s.players[ac].name + '가 왕관을 받았습니다.'); }
        if (cr === 5) s.protectedPid = ac;
        s.actionDone = false; s.buildsThisTurn = 0; s.buildLimit = cr === 7 ? 3 : 1;
        s.abilityUsed = false; s.drawn = null; s.pending = null;
        s.phase = 'act';
        return s;
      }
      if (act.type === 'noClaim') {
        if (s.phase !== 'call') return s;
        s.callIdx++; callCheck(s);
        return s;
      }
      if (s.phase !== 'act') return s;
      var actor = s.actor, roleNum = s.callRole, pl = s.players[actor];
      if (act.type === 'chooseCard') {
        if (!s.drawn || !s.drawn.length) return s;
        var idx = s.drawn.indexOf(act.cardId);
        if (idx < 0) return s;
        pl.hand.push(act.cardId);
        s.drawn.forEach(function (id, i2) { if (i2 !== idx) s.discard.push(id); });
        s.drawn = null; s.pending = null;
        return s;
      }
      if (s.pending) return s; // must choose drawn card first
      if (act.type === 'takeGold') {
        if (s.actionDone) return s;
        pl.gold += 2; s.actionDone = true;
        s.turnLog.push('💰 금화 2개를 가져왔습니다.');
        return s;
      }
      if (act.type === 'takeCards') {
        if (s.actionDone) return s;
        var cnt = roleNum === 7 ? 3 : 2;
        var got = drawCards(s, cnt);
        if (!got.length) return s;
        s.actionDone = true;
        if (got.length === 1) { pl.hand.push(got[0]); s.turnLog.push('🃏 카드 1장을 얻었습니다.'); }
        else { s.drawn = got; s.pending = 'chooseCard'; }
        return s;
      }
      if (act.type === 'alchemist') {
        if (roleNum !== 9 || s.abilityUsed) return s;
        if (pl.gold < 1) { s.notice = '금화가 1개 필요해요.'; return s; }
        pl.gold -= 1;
        var got2 = drawCards(s, 3);
        if (!got2.length) { pl.gold += 1; return s; }
        s.abilityUsed = true;
        s.turnLog.push('⚗️ 연금술: 금화 1을 내고 카드 ' + got2.length + '장 중 1장을 고릅니다.');
        if (got2.length === 1) pl.hand.push(got2[0]);
        else { s.drawn = got2; s.pending = 'chooseCard'; }
        return s;
      }
      if (act.type === 'assassinKill') {
        if (roleNum !== 1 || s.abilityUsed) return s;
        var kr = act.role;
        if (!(kr >= 1 && kr <= s.plan.totalRoles) || kr === 1 || kr === s.killedRole) return s;
        s.killedRole = kr; s.abilityUsed = true;
        s.turnLog.push('🗡️ 암살: ' + kr + '번 ' + ROLE_DEFS[kr].name + ' 역할이 지목되었습니다.');
        return s;
      }
      if (act.type === 'thiefSteal') {
        if (roleNum !== 2 || s.abilityUsed) return s;
        var sr = act.role;
        if (!(sr >= 1 && sr <= s.plan.totalRoles) || sr === 2) return s;
        s.stealRole = sr; s.abilityUsed = true;
        s.turnLog.push('🪙 도둑: ' + sr + '번 ' + ROLE_DEFS[sr].name + ' 역할을 노렸습니다.');
        return s;
      }
      if (act.type === 'magicianSwap') {
        if (roleNum !== 3 || s.abilityUsed) return s;
        var tg = act.target;
        if (!(tg >= 0 && tg < s.n) || tg === actor) return s;
        var h1 = pl.hand; pl.hand = s.players[tg].hand; s.players[tg].hand = h1;
        s.abilityUsed = true;
        s.turnLog.push('🎩 마술사: ' + s.players[tg].name + '와 손패를 맞바꿨습니다.');
        return s;
      }
      if (act.type === 'nobleCollect') {
        if (roleNum !== 10 || s.abilityUsed) return s;
        var nt = act.target;
        if (!(nt >= 0 && nt < s.n) || nt === actor) return s;
        if (s.players[nt].gold < 1) { s.notice = '상대에게 금화가 없어요.'; return s; }
        s.players[nt].gold -= 1; pl.gold += 1;
        s.abilityUsed = true;
        s.turnLog.push('💎 귀족: ' + s.players[nt].name + '에게서 금화 1을 징수했습니다.');
        return s;
      }
      if (act.type === 'build') {
        if (s.buildsThisTurn >= s.buildLimit) { s.notice = '이번 턴에 더 지을 수 없어요.'; return s; }
        var hi = pl.hand.indexOf(act.cardId);
        if (hi < 0) return s;
        var def = CARD_DEFS[act.cardId];
        if (pl.gold < def.cost) { s.notice = '금화가 부족해요 (' + def.cost + '개 필요).'; return s; }
        pl.gold -= def.cost;
        pl.hand.splice(hi, 1);
        pl.districts.push(act.cardId);
        s.buildsThisTurn++;
        s.turnLog.push('🏛️ ' + def.name + ' 건설 (' + def.cost + '금화) → 구역 ' + pl.districts.length + '/' + s.target);
        if (pl.districts.length >= s.target && s.firstCompleted < 0) s.firstCompleted = actor;
        return s;
      }
      if (act.type === 'destroy') {
        if (roleNum !== 8 || s.abilityUsed) return s;
        var dp = act.target;
        if (!(dp >= 0 && dp < s.n) || dp === actor) return s;
        if (dp === s.protectedPid) { s.notice = '주교의 도시는 이번 라운드에 파괴할 수 없어요.'; return s; }
        var dpl = s.players[dp];
        if (dpl.districts.length >= s.target) { s.notice = '이미 완성된 도시의 구역은 파괴할 수 없어요.'; return s; }
        var di = dpl.districts.indexOf(act.cardId);
        if (di < 0) return s;
        var ddef = CARD_DEFS[act.cardId];
        var payc = Math.max(0, ddef.cost - 1);
        if (pl.gold < payc) { s.notice = '파괴 비용 ' + payc + '금화가 부족해요.'; return s; }
        pl.gold -= payc;
        dpl.districts.splice(di, 1);
        s.discard.push(act.cardId);
        s.abilityUsed = true;
        s.turnLog.push('💥 장군: ' + dpl.name + '의 ' + ddef.name + '을(를) 파괴했습니다 (비용 ' + payc + '금화).');
        return s;
      }
      if (act.type === 'endTurn') {
        s.callIdx++; callCheck(s);
        return s;
      }
      return s;
    }
    /* ---------- AI ---------- */
    function botDraftPick(st) {
      var d = st.draft, pid = d.order[d.pickIdx], w = { 1: 5, 2: 6, 3: 4, 4: 7, 5: 6, 6: 7, 7: 8, 8: 6, 9: 5, 10: 6 };
      var best = -1, bestScore = -1;
      d.pool.forEach(function (role) {
        var sc = (w[role] || 4) + Math.random() * 2.2;
        if (role === 7 && st.players[pid].hand.length >= 2) sc += 3;
        if (sc > bestScore) { bestScore = sc; best = role; }
      });
      return best;
    }
    function cmpBestCardForBot(s, pid, ids) {
      var p = s.players[pid];
      var have = {}; p.districts.forEach(function (id) { have[CARD_DEFS[id].color] = 1; });
      var best = ids[0], bs = -1;
      ids.forEach(function (id) {
        var def = CARD_DEFS[id];
        var sc = def.cost + (have[def.color] ? 0 : 1.2);
        if (sc > bs) { bs = sc; best = id; }
      });
      return best;
    }
    function botPlan(st) {
      var sim = clone(st), acts = [];
      var pid = st.actor, role = st.callRole;
      function push(a) {
        var ns = dispatch(sim, a);
        if (JSON.stringify(ns) === JSON.stringify(sim)) return false;
        sim = ns; acts.push(a); return true;
      }
      function oppByScore(excludePid) {
        var best = -1, bs = -1;
        for (var i = 0; i < sim.n; i++) {
          if (i === excludePid) continue;
          var p = sim.players[i], sc = p.districts.length * 3 + p.gold;
          if (sc > bs) { bs = sc; best = i; }
        }
        return best;
      }
      if (role === 1) {
        var op = oppByScore(pid);
        if (op >= 0) {
          for (var r = 1; r <= sim.plan.totalRoles; r++) {
            if (sim.roles[r] === op) { push({ type: 'assassinKill', role: r }); break; }
          }
        }
      }
      if (role === 2) {
        var richest = -1, rg = -1;
        for (var i2 = 0; i2 < sim.n; i2++) { if (i2 !== pid && sim.players[i2].gold > rg) { rg = sim.players[i2].gold; richest = i2; } }
        if (richest >= 0 && rg >= 1) {
          for (var r2 = 1; r2 <= sim.plan.totalRoles; r2++) {
            if (sim.roles[r2] === richest) { push({ type: 'thiefSteal', role: r2 }); break; }
          }
        }
      }
      if (role === 3) {
        var bestT = -1, diff = 0;
        for (var i3 = 0; i3 < sim.n; i3++) {
          if (i3 === pid) continue;
          var dl = sim.players[i3].hand.length - sim.players[pid].hand.length;
          if (dl > diff) { diff = dl; bestT = i3; }
        }
        if (bestT >= 0) push({ type: 'magicianSwap', target: bestT });
      }
      if (role === 10) {
        var rt = -1, rg2 = 0;
        for (var i4 = 0; i4 < sim.n; i4++) { if (i4 !== pid && sim.players[i4].gold > rg2) { rg2 = sim.players[i4].gold; rt = i4; } }
        if (rt >= 0) push({ type: 'nobleCollect', target: rt });
      }
      if (role === 9) {
        if (sim.players[pid].gold >= 1 && sim.players[pid].hand.length <= 3) push({ type: 'alchemist' });
      }
      if (sim.pending === 'chooseCard' && sim.drawn) {
        var pickId = cmpBestCardForBot(sim, pid, sim.drawn);
        push({ type: 'chooseCard', cardId: pickId });
      }
      // build as many as possible
      var guard = 0;
      while (sim.buildsThisTurn < sim.buildLimit && guard++ < 6) {
        var p2 = sim.players[pid], candidates = [];
        p2.hand.forEach(function (id) { if (CARD_DEFS[id].cost <= p2.gold) candidates.push(id); });
        if (!candidates.length) break;
        var cid = cmpBestCardForBot(sim, pid, candidates);
        if (!push({ type: 'build', cardId: cid })) break;
        if (sim.pending || sim.phase === 'result') break;
      }
      if (!sim.actionDone && sim.phase === 'act') {
        var p3 = sim.players[pid];
        var wantCards = p3.hand.length <= 2 || (role === 7) || (p3.gold < 2 && p3.hand.length <= 3);
        if (wantCards) {
          if (push({ type: 'takeCards' }) && sim.pending === 'chooseCard' && sim.drawn) {
            push({ type: 'chooseCard', cardId: cmpBestCardForBot(sim, pid, sim.drawn) });
          }
          if (!sim.actionDone && sim.phase === 'act') push({ type: 'takeGold' });
        } else push({ type: 'takeGold' });
      }
      if (Array.isArray(sim.drawn) && sim.drawn.length && !sim.pending) {
        // safety: any leftover drawn choice
      }
      if (sim.phase === 'act') push({ type: 'endTurn' });
      return acts;
    }
    return {
      COLORS: COLORS, CARD_DEFS: CARD_DEFS, ROLE_DEFS: ROLE_DEFS, cardDef: cardDef,
      makePlan: makePlan, defaultTarget: defaultTarget, createState: createState, dispatch: dispatch,
      botDraftPick: botDraftPick, botPlan: botPlan, roleOfPlayer: roleOfPlayer, incomeFor: incomeFor
    };
  })();

  root.BH = {
    clone: clone, shuffle: shuffle, normText: normText,
    Gomoku: Gomoku, Othello: Othello, Yacht: Yacht, Gems: Gems, Liar: Liar, Werewolf: Werewolf, Citadel: Citadel
  };
})(typeof window !== 'undefined' ? window : globalThis);

/* =====================================================================
   ONLINE VIEW PROJECTION — BH.projectForPlayer(gameKey, state, seat)
   Returns a deep copy of state that is safe to render on ONE player's
   screen (seat = 0-based index in the engine state; -1 = spectator):
   other players' secret words / roles / hands / reserved cards are hidden.
   ===================================================================== */
(function (root) {
  'use strict';
  var BH = root.BH;
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function maskVotes(votes, seat) {
    return (votes || []).map(function (v, i) { return i === seat ? v : (v >= 0 ? -2 : -1); });
  }

  /* ---- 라이어: 제시어/라이어/정답/남의 투표 숨김 ---- */
  function projectLiar(s, state, seat) {
    var reveal = state.phase === 'result';
    s.myWord = (seat >= 0 && seat < state.n) ? state.hands[seat] : null;
    s.amLiar = state.liars.indexOf(seat) >= 0;
    s.hands = state.hands.map(function (w, i) { return (reveal || i === seat) ? w : null; });
    if (reveal) return s;
    s.liars = [];
    s.answer = null;
    s.decoy = null;
    s.votes = maskVotes(state.votes, seat);
    return s;
  }

  /* ---- 한밤의 늑대: 역할/중앙/밤기록/엿보기/투표 숨김 ---- */
  function wwHolderOf(state, step) { return BH.Werewolf.holderOf(state, step); }
  function projectWerewolf(s, state, seat) {
    if (state.phase === 'result') {
      s.myRole = (seat >= 0 && seat < state.n) ? state.initialHands[seat] : null;
      return s;
    }
    s.center = state.center.map(function () { return null; });
    s.centerCount = state.center.length;
    s.nightLog = [];
    s.hands = state.hands.map(function () { return null; });
    s.initialHands = state.initialHands.map(function (r, i) { return i === seat ? r : null; });
    s.myRole = (seat >= 0 && seat < state.n) ? state.initialHands[seat] : null;
    s.result = null;
    s.votes = maskVotes(state.votes, seat);
    delete s._peekFor;
    var step = state.phase === 'night' ? state.steps[state.stepIdx] : null;
    var myCurrent = (seat >= 0 && seat < state.n) ? state.hands[seat] : null;
    var peekMine = false;
    if (state.lastPeek) {
      if (state._peekFor === seat) peekMine = true;
      else if (step === 'wolf' && myCurrent === 'wolf') peekMine = true;
      else if (step === 'minion' && myCurrent === 'minion') peekMine = true;
      s.lastPeek = peekMine ? state.lastPeek : null;
    } else s.lastPeek = null;
    s.youAreNightActor = false;
    s.stepAbsent = false;
    s.wolfMates = null;
    if (step) {
      var holder = wwHolderOf(state, step);
      if (step === 'wolf') s.youAreNightActor = myCurrent === 'wolf';
      else if (step === 'minion') s.youAreNightActor = myCurrent === 'minion';
      else s.youAreNightActor = (seat >= 0 && holder === seat);
      s.stepAbsent = holder < 0;
      if ((step === 'wolf' && myCurrent === 'wolf') || (step === 'minion' && myCurrent === 'minion')) {
        var mates = [];
        for (var i = 0; i < state.n; i++) if (state.hands[i] === 'wolf') mates.push(state.names[i]);
        s.wolfMates = mates;
      }
    }
    return s;
  }

  /* ---- 성채의 도시: 남의 손패/역할/덱/뽑은 카드/드래프트 풀 숨김 ---- */
  function projectCitadel(s, state, seat) {
    var myRole = (seat >= 0 && seat < state.n) ? BH.Citadel.roleOfPlayer(state, seat) : 0;
    s.myRole = myRole;
    s.roles = state.roles.map(function (pid, role) {
      if (role === 0 || pid < 0) return -1;
      return pid === seat ? seat : -2; // -2 = held by someone else (hidden)
    });
    s.handCounts = state.players.map(function (p) { return p.hand.length; });
    s.players.forEach(function (p, i) { if (i !== seat) p.hand = []; });
    s.deckCount = state.deck.length;
    s.deck = [];
    s.discardCount = state.discard.length;
    s.discard = [];
    if (state.actor !== seat) { s.drawn = null; s.pending = null; }
    if (state.draft) {
      var d = clone(state.draft);
      var activePicker = !d.done ? d.order[d.pickIdx] : -1;
      d.poolCount = d.pool.length;
      d.picks = (d.picks || []).map(function (pk) { return pk.pid === seat ? pk : { pid: pk.pid, role: -1 }; });
      if (d.done || activePicker !== seat) d.pool = [];
      s.draft = d;
    }
    if (myRole !== 2) s.stealRole = 0;
    if (state.phase === 'call') {
      var holder = state.roles[state.callRole];
      s.callRoleHolder = holder < 0 ? -1 : (holder === seat ? seat : -2);
    } else s.callRoleHolder = -1;
    s.actorIsMe = state.phase === 'act' && state.actor === seat;
    return s;
  }

  /* ---- 보석 상인: 남의 예약 카드/덱 내용 숨김 ---- */
  function projectGems(s, state, seat) {
    s.deckCounts = { 1: state.deck[1].length, 2: state.deck[2].length, 3: state.deck[3].length };
    s.deck = { 1: [], 2: [], 3: [] };
    s.reservedCounts = state.players.map(function (p) { return p.reserved.length; });
    s.players.forEach(function (p, i) { if (i !== seat) p.reserved = []; });
    return s;
  }

  BH.projectForPlayer = function (gameKey, state, seat) {
    if (!state) return null;
    if (typeof seat !== 'number' || isNaN(seat)) seat = -1;
    /* 독립 플러그인(BH_PLUGINS) 은 플러그인 자체의 비밀 마스킹 투영을 사용 */
    if (root.BH_PLUGIN_ADAPTER && root.BH_PLUGIN_ADAPTER.has(gameKey)) return root.BH_PLUGIN_ADAPTER.projectForPlayer(gameKey, state, seat);
    var s = clone(state);
    s.viewer = seat;
    if (gameKey === 'liar') return projectLiar(s, state, seat);
    if (gameKey === 'werewolf') return projectWerewolf(s, state, seat);
    if (gameKey === 'citadel') return projectCitadel(s, state, seat);
    if (gameKey === 'gems') return projectGems(s, state, seat);
    return s; // gomoku / othello / yacht: fully public
  };
})(typeof window !== 'undefined' ? window : globalThis);
