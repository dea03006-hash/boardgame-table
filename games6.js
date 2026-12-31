/* =====================================================================
   GAMES 6 — 5차A 신작 5종 (총 32종 · 전 게임 ⚡ 스피드전 / 👑 클래식 2모드)
     28. 장기 (Janggi)      2인     봇 지원 · 9×10 한·초 포진 · 차·마·상·사·궁·포·졸/병
     29. 바둑 (Baduk)       2인     봇 지원 · 활로·따내기·패·자충수 금지·패스 2회 종료·면적 집 계산
     30. 쇼기 (Shogi)       2인     봇 지원 · 9×9(정통) / 5×5(미니) · 승격(성말)·손패 드롭·2보 금지
     31. 스컬 (Skull)       3~6인   봇 지원 · 꽃 3 + 해골 1 · 깔기 → 입찰/패스 → 본인 것 먼저 뒤집기
     32. 노 땡스! (NoThanks) 3~7인   봇 지원 · 3~35 카드 · 칩으로 거절/받기 · 연속 숫자 최소만 점수
   + 어른들의 진실 질문 v2 확장 데이터/엔진 병합 (games5.js AdultPack 무수정 확장)
   Same contract as engine.js / games2~5.js:
     createState(cfg, rnd) · dispatch(state, act, rnd) · botAction(state, seat)
     + BH.projectForPlayer(...) projections (secret separation)
     + BH.normalizeGameState(...) / RTDB stateShape round-trip safe
   Loaded right AFTER games5.js (index.html) and works in the browser + Node.
   All names/themes are original — no trademarked artwork.
   ===================================================================== */
(function (root) {
  'use strict';
  var BH = root.BH;
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function shuffle(a, rnd) { return BH.shuffle(a, rnd); }
  function ri(r, n) { var v = Math.floor((r || Math.random)() * n); return v < 0 ? 0 : (v >= n ? n - 1 : v); }

  /* Shared seat planner (same as games4/games5): 1 human → auto AI bots up to targetN. */
  function seatPlan(cfg, maxN, targetN) {
    var humanCount = Math.max(1, Math.min(maxN, Number(cfg.players) || targetN || 2));
    var names = [], bots = [];
    for (var i = 0; i < humanCount; i++) {
      names.push((cfg.names && cfg.names[i]) || (i === 0 ? '나' : '플레이어' + (i + 1)));
      bots.push(false);
    }
    var autoBots = 0;
    if (humanCount === 1 && cfg.fillBots !== false && targetN > 1) autoBots = Math.max(0, Math.min(maxN, targetN) - 1);
    for (var b = 0; b < autoBots; b++) { names.push('🤖 AI 봇 ' + (b + 1)); bots.push(true); }
    return { humanCount: humanCount, n: names.length, names: names, bots: bots };
  }

  /* =====================================================================
     28. 장기 (Janggi) — 2인 · 봇 지원
     - 9×10 판 · 한(1, 위) vs 초(0, 아래) 기본 포진 (차·마·상·사·궁·포·졸/병)
     - 기물 규칙: 차(직선 활공) · 포(정확히 한 기물을 넘어야 이동/포는 포를 못 잡고 포를 넘지도 못함)
       · 마(1+1, 다리 막힘) · 상(1+2, 첫 직선 자리 막힘) · 사/궁(궁성 안, 궁은 직선+대각) · 졸·병(전진, 강 건너면 좌우)
     - 궁이 공격받으면 체크 · 자기 궁이 위험하거나 두 궁이 마주 보는(빅장) 수는 금지
     - ⚡ 스피드전: 30수 제한 또는 기물 점수 15점 이상 우세 시 조기 판정 (외통수 승리도 인정)
     - 👑 클래식: 외통·빅장 금지 정통 대국 · 항복(기권) 가능 · 300수 안전 캡
     ===================================================================== */
  var Janggi = (function () {
    var W = 9, H = 10, N = 90;
    var PIECES = {
      C: { ko: '차', val: 13 }, P: { ko: '포', val: 7 }, M: { ko: '마', val: 5 },
      E: { ko: '상', val: 3 }, A: { ko: '사', val: 2 }, J: { ko: '졸', val: 2 }, G: { ko: '궁', val: 0 }
    };
    var TYPE_ORDER = ['C', 'M', 'E', 'A', 'G', 'P', 'J'];
    function inb(r, c) { return r >= 0 && r < H && c >= 0 && c < W; }
    function inPalace(side, r, c) { return c >= 3 && c <= 5 && (side === 0 ? (r >= 7 && r <= 9) : (r >= 0 && r <= 2)); }
    function startBoard() {
      var b = new Array(N).fill(null);
      function put(s, r, c, t) { b[r * W + c] = { t: t, s: s }; }
      var back = [['C', 0], ['M', 1], ['E', 2], ['A', 3], ['A', 5], ['E', 6], ['M', 7], ['C', 8]];
      back.forEach(function (p) { put(1, 0, p[1], p[0]); put(0, 9, p[1], p[0]); });
      put(1, 1, 4, 'G'); put(0, 8, 4, 'G');
      put(1, 2, 1, 'P'); put(1, 2, 7, 'P'); put(0, 7, 1, 'P'); put(0, 7, 7, 'P');
      [0, 2, 4, 6, 8].forEach(function (c) { put(1, 3, c, 'J'); put(0, 6, c, 'J'); });
      return b;
    }
    function material(b) {
      var m = [0, 0];
      for (var i = 0; i < N; i++) { var p = b[i]; if (p) m[p.s] += PIECES[p.t].val; }
      return m;
    }
    function pseudo(b, i) {
      var pc = b[i]; if (!pc) return [];
      var r = Math.floor(i / W), c = i % W, side = pc.s, out = [];
      function add(rr, cc) {
        if (!inb(rr, cc)) return;
        var q = b[rr * W + cc];
        if (q && q.s === side) return;
        out.push(rr * W + cc);
      }
      var d, rr, cc, q;
      if (pc.t === 'C') {
        [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (dd) {
          rr = r + dd[0]; cc = c + dd[1];
          while (inb(rr, cc)) {
            q = b[rr * W + cc];
            if (q) { if (q.s !== side) out.push(rr * W + cc); break; }
            out.push(rr * W + cc); rr += dd[0]; cc += dd[1];
          }
        });
      } else if (pc.t === 'P') {
        [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (dd) {
          rr = r + dd[0]; cc = c + dd[1];
          while (inb(rr, cc) && !b[rr * W + cc]) { rr += dd[0]; cc += dd[1]; }
          if (!inb(rr, cc)) return;
          var sc = b[rr * W + cc];
          if (sc.t === 'P') return; /* 포는 포를 넘거나 잡을 수 없음 */
          rr += dd[0]; cc += dd[1];
          while (inb(rr, cc)) {
            q = b[rr * W + cc];
            if (!q) out.push(rr * W + cc);
            else { if (q.s !== side && q.t !== 'P') out.push(rr * W + cc); break; }
            rr += dd[0]; cc += dd[1];
          }
        });
      } else if (pc.t === 'M') {
        [[-1, 0, -2, -1], [-1, 0, -2, 1], [1, 0, 2, -1], [1, 0, 2, 1], [0, -1, -1, -2], [0, -1, 1, -2], [0, 1, -1, 2], [0, 1, 1, 2]].forEach(function (L) {
          if (!inb(r + L[0], c + L[1])) return;
          if (b[(r + L[0]) * W + (c + L[1])]) return;
          add(r + L[2], c + L[3]);
        });
      } else if (pc.t === 'E') {
        [[-1, 0], [1, 0]].forEach(function (dd) {
          if (!inb(r + dd[0], c) || b[(r + dd[0]) * W + c]) return;
          add(r + 3 * dd[0], c + 2); add(r + 3 * dd[0], c - 2);
        });
        [[0, -1], [0, 1]].forEach(function (dd) {
          if (!inb(r, c + dd[1]) || b[r * W + c + dd[1]]) return;
          add(r + 2, c + 3 * dd[1]); add(r - 2, c + 3 * dd[1]);
        });
      } else if (pc.t === 'A') {
        [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(function (dd) {
          if (inPalace(side, r + dd[0], c + dd[1])) add(r + dd[0], c + dd[1]);
        });
      } else if (pc.t === 'G') {
        [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(function (dd) {
          if (inPalace(side, r + dd[0], c + dd[1])) add(r + dd[0], c + dd[1]);
        });
      } else if (pc.t === 'J') {
        var fwd = side === 0 ? -1 : 1;
        add(r + fwd, c);
        var crossed = side === 0 ? r <= 4 : r >= 5;
        if (crossed) { add(r, c - 1); add(r, c + 1); }
      }
      return out;
    }
    function attackedBy(b, idx, bySide) {
      for (var j = 0; j < N; j++) {
        var e = b[j]; if (!e || e.s !== bySide) continue;
        if (pseudo(b, j).indexOf(idx) >= 0) return true;
      }
      return false;
    }
    function inCheck(b, side) {
      var g = -1;
      for (var i = 0; i < N; i++) { var p = b[i]; if (p && p.s === side && p.t === 'G') { g = i; break; } }
      if (g < 0) return true;
      var gr = Math.floor(g / W), gc = g % W, r2, q;
      for (r2 = gr - 1; r2 >= 0; r2--) { q = b[r2 * W + gc]; if (q) { if (q.t === 'G' && q.s !== side) return true; break; } }
      for (r2 = gr + 1; r2 < H; r2++) { q = b[r2 * W + gc]; if (q) { if (q.t === 'G' && q.s !== side) return true; break; } }
      return attackedBy(b, g, 1 - side);
    }
    function legalMoves(s, side) {
      var b = s.board, out = [];
      for (var i = 0; i < N; i++) {
        var pc = b[i]; if (!pc || pc.s !== side) continue;
        var ts = pseudo(b, i);
        for (var k = 0; k < ts.length; k++) {
          var to = ts[k], cap = b[to];
          b[to] = pc; b[i] = null;
          var bad = inCheck(b, side);
          b[i] = pc; b[to] = cap;
          if (!bad) out.push({ from: i, to: to });
        }
      }
      return out;
    }
    function coord(i) { return String.fromCharCode(65 + (i % W)) + (H - Math.floor(i / W)); }
    function createState(cfg, rnd) {
      cfg = cfg || {};
      var mode = cfg.gameMode === 'classic' ? 'classic' : 'speed';
      var names = [(cfg.names && cfg.names[0]) || '초(아래)', (cfg.names && cfg.names[1]) || '한(위)'];
      var bots = [(cfg.bots && !!cfg.bots[0]), (cfg.bots && !!cfg.bots[1])];
      var b = startBoard();
      return {
        n: 2, names: names, bots: bots, gameMode: mode, board: b, turn: 0,
        moveNo: 0, lastMove: null, history: [], check: false,
        material: material(b), over: false, winner: -1, reason: '', plyLimit: mode === 'speed' ? 30 : 300
      };
    }
    function finishByMaterial(s, why) {
      var m = s.material;
      if (m[0] === m[1]) { s.winner = -1; s.reason = why + ' — 기물 점수 ' + m[0] + ':' + m[1] + ' 동률 무승부'; }
      else { s.winner = m[0] > m[1] ? 0 : 1; s.reason = why + ' — 기물 점수 ' + m[0] + ':' + m[1] + ' · ' + s.names[s.winner] + ' 승리!'; }
    }
    function dispatch(st, act) {
      var s = clone(st);
      if (s.over) return s;
      if (act.type === 'resign') {
        var rs = (act.seat === 0 || act.seat === 1) ? act.seat : s.turn;
        s.over = true; s.winner = 1 - rs;
        s.reason = s.names[rs] + ' 기권 — ' + s.names[1 - rs] + ' 승리!';
        s.history.push('🏳 ' + s.names[rs] + ' 기권');
        return s;
      }
      if (act.type !== 'move') return s;
      var from = act.from, to = act.to;
      if (!(from >= 0 && from < N && to >= 0 && to < N)) return s;
      var pc = s.board[from];
      if (!pc || pc.s !== s.turn) return s;
      var legal = legalMoves(s, s.turn), ok = false;
      for (var i = 0; i < legal.length; i++) if (legal[i].from === from && legal[i].to === to) { ok = true; break; }
      if (!ok) return s;
      var cap = s.board[to];
      s.board[to] = pc; s.board[from] = null;
      s.moveNo++;
      s.lastMove = { from: from, to: to };
      s.history.push((pc.s === 0 ? '초 ' : '한 ') + PIECES[pc.t].ko + ' ' + coord(from) + '→' + coord(to) + (cap ? ' (' + PIECES[cap.t].ko + ' 잡음)' : ''));
      if (s.history.length > 80) s.history = s.history.slice(-80);
      s.material = material(s.board);
      s.turn = 1 - pc.s;
      s.check = inCheck(s.board, s.turn);
      var opp = legalMoves(s, s.turn);
      if (!opp.length) {
        s.over = true; s.winner = pc.s;
        s.reason = (s.check ? '외통수! ' : '외통(둘 수 있는 수 없음) — ') + s.names[pc.s] + ' 승리!';
        return s;
      }
      if (s.gameMode === 'speed') {
        if (s.moveNo >= 30) { s.over = true; finishByMaterial(s, '30수 제한'); return s; }
        var diff = s.material[0] - s.material[1];
        if (s.moveNo >= 4 && Math.abs(diff) >= 15) {
          s.over = true; s.winner = diff > 0 ? 0 : 1;
          s.reason = '기물 점수 ' + Math.abs(diff) + '점 우세 조기 판정 — ' + s.names[s.winner] + ' 승리!';
          return s;
        }
      } else if (s.moveNo >= 300) { s.over = true; finishByMaterial(s, '300수 제한'); return s; }
      return s;
    }
    function botAction(s, seat) {
      if (s.over || s.turn !== seat) return null;
      var moves = legalMoves(s, seat);
      if (!moves.length) return null;
      var b = s.board, best = null, bestSc = -1e9;
      for (var i = 0; i < moves.length; i++) {
        var m = moves[i], pc = b[m.from], cap = b[m.to], sc = 0;
        if (cap) sc += PIECES[cap.t].val * 100;
        b[m.to] = pc; b[m.from] = null;
        if (inCheck(b, 1 - seat)) sc += 14;
        var risk = attackedBy(b, m.to, 1 - seat) ? PIECES[pc.t].val * 34 : 0;
        b[m.from] = pc; b[m.to] = cap;
        sc -= risk;
        var tr = Math.floor(m.to / W);
        if (pc.t === 'J' && (seat === 0 ? tr <= 4 : tr >= 5)) sc += 6;
        if (pc.t === 'M' || pc.t === 'E' || pc.t === 'P') sc += 2;
        sc += Math.random() * 9;
        if (sc > bestSc) { bestSc = sc; best = m; }
      }
      return best ? { type: 'move', from: best.from, to: best.to } : null;
    }
    return { W: W, H: H, PIECES: PIECES, TYPE_ORDER: TYPE_ORDER, createState: createState, dispatch: dispatch, botAction: botAction, legalMoves: legalMoves, inCheck: inCheck, pseudo: pseudo, material: material };
  })();

  /* =====================================================================
     29. 바둑 (Baduk) — 2인 · 봇 지원 · 중국식 면적 계산
     - 교차점 착수 · 활로가 0이 된 상대 돌무리 따내기 · 자충수 금지 · 단패(코) 금지
     - 패스 2회 → 종료 · 집(빈 영역 중 한쪽 색에만 둘러싸인 곳) + 생존 돌 수 = 면적 점수 · 백 덤 6.5집
     - ⚡ 스피드전: 9×9 빠른 대국 / 👑 클래식: 13×13 정통(대기실에서 19×19 선택 가능)
     ===================================================================== */
  var Baduk = (function () {
    var KOMI = 6.5;
    function neighbors(idx, size) {
      var r = Math.floor(idx / size), c = idx % size, out = [];
      if (r > 0) out.push(idx - size);
      if (r < size - 1) out.push(idx + size);
      if (c > 0) out.push(idx - 1);
      if (c < size - 1) out.push(idx + 1);
      return out;
    }
    function groupAndLibs(board, idx, size) {
      var color = board[idx], seen = {}, stack = [idx], stones = [], libs = {};
      while (stack.length) {
        var cur = stack.pop();
        if (seen[cur]) continue; seen[cur] = 1; stones.push(cur);
        var nb = neighbors(cur, size);
        for (var i = 0; i < nb.length; i++) {
          var n = nb[i];
          if (board[n] === 0) libs[n] = 1;
          else if (board[n] === color && !seen[n]) stack.push(n);
        }
      }
      return { stones: stones, libs: Object.keys(libs).length };
    }
    function boardKey(b) { return b.join(''); }
    function simulate(s, idx, p) {
      var size = s.size, b = s.board.slice();
      if (!(idx >= 0 && idx < size * size) || b[idx] !== 0) return null;
      b[idx] = p;
      var opp = 3 - p, captured = 0, nb = neighbors(idx, size);
      for (var i = 0; i < nb.length; i++) {
        if (b[nb[i]] === opp) {
          var g = groupAndLibs(b, nb[i], size);
          if (g.libs === 0) { for (var k = 0; k < g.stones.length; k++) b[g.stones[k]] = 0; captured += g.stones.length; }
        }
      }
      var mine = groupAndLibs(b, idx, size);
      if (mine.libs === 0) return null; /* 자충수 */
      if (s.prevPos && boardKey(b) === s.prevPos) return null; /* 단패 */
      return { board: b, captured: captured };
    }
    function coord(i, size) { return String.fromCharCode(65 + (i % size)) + (Math.floor(i / size) + 1); }
    function pt(p) { return p === 1 ? '⚫ 흑' : '⚪ 백'; }
    function computeScore(s) {
      var b = s.board, size = s.size, seen = new Array(size * size).fill(0);
      var stones = { 1: 0, 2: 0 }, terr = { 1: 0, 2: 0 };
      for (var i = 0; i < b.length; i++) if (b[i]) stones[b[i]]++;
      for (var j = 0; j < b.length; j++) {
        if (b[j] !== 0 || seen[j]) continue;
        var stack = [j], region = 0, border = {};
        seen[j] = 1;
        while (stack.length) {
          var c = stack.pop(); region++;
          var nb = neighbors(c, size);
          for (var k = 0; k < nb.length; k++) {
            var n = nb[k];
            if (b[n] === 0) { if (!seen[n]) { seen[n] = 1; stack.push(n); } }
            else border[b[n]] = 1;
          }
        }
        var keys = Object.keys(border);
        if (keys.length === 1) terr[keys[0]] += region;
      }
      var black = stones[1] + terr[1], white = stones[2] + terr[2] + KOMI;
      return { black: black, white: white, blackStones: stones[1], whiteStones: stones[2], blackTerritory: terr[1], whiteTerritory: terr[2], komi: KOMI };
    }
    function endGame(s, why) {
      s.over = true;
      s.score = computeScore(s);
      s.winner = s.score.black > s.score.white ? 1 : 2;
      s.reason = why + ' — 흑 ' + s.score.black + '집 vs 백 ' + s.score.white + '집(덤 6.5) · ' + (s.winner === 1 ? '흑' : '백') + ' ' + Math.abs(s.score.black - s.score.white).toFixed(1) + '집 승!';
    }
    function createState(cfg, rnd) {
      cfg = cfg || {};
      var mode = cfg.gameMode === 'classic' ? 'classic' : 'speed';
      var names = [(cfg.names && cfg.names[0]) || '흑(선수)', (cfg.names && cfg.names[1]) || '백(후수)'];
      var bots = [(cfg.bots && !!cfg.bots[0]), (cfg.bots && !!cfg.bots[1])];
      var size = mode === 'classic' ? (Number(cfg.boardSize) === 19 ? 19 : 13) : 9;
      return {
        n: 2, names: names, bots: bots, gameMode: mode, size: size,
        board: new Array(size * size).fill(0), turn: 1, captures: [0, 0, 0],
        prevPos: null, passes: 0, moveNo: 0, lastMove: null, lastPass: false,
        over: false, winner: 0, score: null, reason: '', log: [],
        capMoves: size * size * 3
      };
    }
    function dispatch(st, act) {
      var s = clone(st);
      if (s.over) return s;
      if (act.type === 'place') {
        var idx = act.idx, p = s.turn;
        var sim = simulate(s, idx, p);
        if (!sim) return s;
        var oldKey = boardKey(s.board);
        if (sim.captured > 0) {
          s.captures[p] = (s.captures[p] || 0) + sim.captured;
          s.prevPos = sim.captured === 1 ? oldKey : null; /* 단패는 한 점 따낼 때만 성립 */
        } else s.prevPos = null;
        s.board = sim.board; s.moveNo++; s.passes = 0; s.lastPass = false;
        s.lastMove = { i: idx, p: p, cap: sim.captured };
        s.log.push(pt(p) + ' ' + coord(idx, s.size) + (sim.captured ? ' — ' + sim.captured + '점 따냄' : ''));
        if (s.log.length > 60) s.log = s.log.slice(-60);
        s.turn = 3 - p;
        if (s.moveNo >= s.capMoves) endGame(s, '수 제한 도달');
        return s;
      }
      if (act.type === 'pass') {
        s.passes++; s.lastPass = true; s.lastMove = null; s.prevPos = null; s.moveNo++;
        s.log.push(pt(s.turn) + ' 패스');
        if (s.passes >= 2) { endGame(s, '양쪽 패스'); return s; }
        s.turn = 3 - s.turn;
        return s;
      }
      if (act.type === 'resign') {
        var rs = (act.seat === 0 || act.seat === 1) ? act.seat : (s.turn - 1);
        s.over = true; s.winner = 3 - (rs + 1);
        s.reason = s.names[rs] + ' 기권 — ' + s.names[1 - rs] + ' 승리!';
        s.score = computeScore(s);
        return s;
      }
      return s;
    }
    function botAction(s, seat) {
      if (s.over || s.turn - 1 !== seat) return null;
      var p = s.turn, size = s.size, best = null, bestSc = -1e9;
      var passTh = s.moveNo >= size * size ? 6.2 : 3.4;
      for (var i = 0; i < s.board.length; i++) {
        if (s.board[i] !== 0) continue;
        var sim = simulate(s, i, p);
        if (!sim) continue;
        var sc = 0;
        if (sim.captured > 0) sc += 8 + sim.captured * 7;
        var g = groupAndLibs(sim.board, i, size);
        if (g.libs === 1 && sim.captured === 0) sc -= 8;
        sc += Math.min(g.libs, 4) * 1.1;
        var nb = neighbors(i, size), own = 0, opp = 0;
        for (var k = 0; k < nb.length; k++) { if (s.board[nb[k]] === p) own++; else if (s.board[nb[k]] === 3 - p) opp++; }
        sc += own * 1.6 + opp * 1.2;
        if (own === nb.length && sim.captured === 0) sc -= 18; /* 내 집 메우기 회피 */
        if (s.moveNo < size) {
          var r = Math.floor(i / size), c = i % size, mid = (size - 1) / 2;
          sc += (mid - (Math.abs(r - mid) + Math.abs(c - mid)) * 0.5) * 0.25;
          sc += (r > 0 && r < size - 1 && c > 0 && c < size - 1) ? 0.8 : -0.6;
        }
        sc += Math.random() * 1.6;
        if (sc > bestSc) { bestSc = sc; best = i; }
      }
      if (best == null || bestSc < passTh) return { type: 'pass' };
      return { type: 'place', idx: best };
    }
    return { KOMI: KOMI, createState: createState, dispatch: dispatch, botAction: botAction, simulate: simulate, computeScore: computeScore, groupAndLibs: groupAndLibs, neighbors: neighbors };
  })();

  /* =====================================================================
     30. 쇼기 (Shogi) — 2인 · 봇 지원
     - 9×9 정통 배치(왕·비·각·금·은·계·향·보) / 5×5 미니(왕·비·각·금·은·보)
     - 이동 후 상대 진영(9×9: 끝 3줄, 5×5: 끝 2줄)에 들어가거나 거기서 나오면 자동 승격(성말)
       · 비→룡왕(비+왕), 각→룡마(각+왕), 은·계·향·보→금 행동
     - 잡은 말은 승격을 풀고 내 손패로 → 빈 칸에 드롭(타기) · 2보(같은 줄 보 2개) 금지 · 보/계/향은 못 움직이는 줄에 드롭 불가
     - 체크메이트/외통수 승리 · 기권 · 안전 캡(9×9 300수 · 5×5 140수 → 기물 점수 판정)
     - ⚡ 스피드전: 5×5 미니 쇼기 / 👑 클래식: 9×9 정통 쇼기
     ===================================================================== */
  var Shogi = (function () {
    var BASE = {
      K: { ko: '왕', val: 0 }, R: { ko: '비', val: 10 }, B: { ko: '각', val: 9 }, G: { ko: '금', val: 6 },
      S: { ko: '은', val: 5 }, N: { ko: '계', val: 4 }, L: { ko: '향', val: 3 }, P: { ko: '보', val: 1 }
    };
    var PROMO = { R: '룡', B: '룡마', S: '성은', N: '성계', L: '성향', P: '토' };
    function promoName(base) { return PROMO[base] || BASE[base].ko; }
    function pieceName(code) { var b = code[1]; return code.length > 2 ? promoName(b) : BASE[b].ko; }
    function inb(r, c, size) { return r >= 0 && r < size && c >= 0 && c < size; }
    function zoneRow(size, side, r) { return size === 9 ? (side === 0 ? r <= 2 : r >= 6) : (side === 0 ? r <= 1 : r >= 3); }
    function startBoard(size) {
      var b = new Array(size * size).fill(null), c;
      if (size === 9) {
        var back = ['L', 'N', 'S', 'G', 'K', 'G', 'S', 'N', 'L'];
        for (c = 0; c < 9; c++) { b[0 * 9 + c] = '1' + back[c]; b[8 * 9 + c] = '0' + back[c]; }
        b[1 * 9 + 1] = '1R'; b[1 * 9 + 7] = '1B';
        b[7 * 9 + 1] = '0B'; b[7 * 9 + 7] = '0R';
        for (c = 0; c < 9; c++) { b[2 * 9 + c] = '1P'; b[6 * 9 + c] = '0P'; }
      } else {
        ['S', 'G', 'K', 'R', 'B'].forEach(function (t, k) { b[0 * 5 + k] = '1' + t; b[4 * 5 + (4 - k)] = '0' + t; });
        [0, 2, 4].forEach(function (k) { b[1 * 5 + k] = '1P'; b[3 * 5 + k] = '0P'; });
      }
      return b;
    }
    function movesFor(board, size, i, code) {
      var s = +code[0], base = code[1], pro = code.length > 2, fwd = s === 0 ? -1 : 1;
      var r = Math.floor(i / size), c = i % size, out = [];
      function add(rr, cc) { if (!inb(rr, cc, size)) return; var q = board[rr * size + cc]; if (q && +q[0] === s) return; out.push(rr * size + cc); }
      function slide(dr, dc) { var rr = r + dr, cc = c + dc; while (inb(rr, cc, size)) { var q = board[rr * size + cc]; if (q) { if (+q[0] !== s) out.push(rr * size + cc); break; } out.push(rr * size + cc); rr += dr; cc += dc; } }
      var steps = [], slides = [];
      if (base === 'K') steps = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
      else if (base === 'R') slides = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      else if (base === 'B') slides = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
      else if (base === 'G' || (pro && (base === 'S' || base === 'N' || base === 'L' || base === 'P'))) steps = [[fwd, 0], [fwd, -1], [fwd, 1], [0, -1], [0, 1], [-fwd, 0]];
      else if (base === 'S') steps = [[fwd, 0], [fwd, -1], [fwd, 1], [-fwd, -1], [-fwd, 1]];
      else if (base === 'N') steps = [[2 * fwd, -1], [2 * fwd, 1]];
      else if (base === 'P') steps = [[fwd, 0]];
      else if (base === 'L') slides = [[fwd, 0]];
      if (pro && base === 'R') steps = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
      if (pro && base === 'B') steps = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      steps.forEach(function (d) { add(r + d[0], c + d[1]); });
      slides.forEach(function (d) { slide(d[0], d[1]); });
      return out;
    }
    function kingIdx(board, side) { for (var i = 0; i < board.length; i++) if (board[i] === side + 'K') return i; return -1; }
    function attacked(board, size, idx, bySide) {
      for (var j = 0; j < board.length; j++) {
        var q = board[j]; if (!q || +q[0] !== bySide) continue;
        if (movesFor(board, size, j, q).indexOf(idx) >= 0) return true;
      }
      return false;
    }
    function inCheck(board, size, side) { var k = kingIdx(board, side); if (k < 0) return true; return attacked(board, size, k, 1 - side); }
    function genMoves(s, side) {
      var size = s.size, b = s.board, out = [], i, k;
      for (i = 0; i < b.length; i++) {
        var q = b[i]; if (!q || +q[0] !== side) continue;
        var base = q[1], pro = q.length > 2, fr = Math.floor(i / size);
        var ts = movesFor(b, size, i, q);
        for (k = 0; k < ts.length; k++) {
          var to = ts[k], tr = Math.floor(to / size), cap = b[to];
          var canPromo = !pro && base !== 'K' && base !== 'G' && (zoneRow(size, side, fr) || zoneRow(size, side, tr));
          var newCode = canPromo ? (side + base + '+') : q;
          b[to] = newCode; b[i] = null;
          var ok = !inCheck(b, size, side);
          b[i] = q; b[to] = cap;
          if (ok) out.push({ type: 'move', from: i, to: to, code: newCode, cap: cap || null });
        }
      }
      var hand = s.hands[side] || [], seenT = {};
      for (k = 0; k < hand.length; k++) {
        var t = hand[k]; if (seenT[t]) continue; seenT[t] = 1;
        for (i = 0; i < b.length; i++) {
          if (b[i]) continue;
          var r = Math.floor(i / size), c = i % size;
          if (t === 'P') {
            if (zoneRow(size, side, r)) continue; /* 끝줄 보 드롭 금지 */
            var twoP = false;
            for (var rr = 0; rr < size; rr++) if (b[rr * size + c] === side + 'P') { twoP = true; break; }
            if (twoP) continue; /* 2보 금지 */
          }
          if (t === 'L' && zoneRow(size, side, r)) continue;
          if (t === 'N') { if (size === 5) continue; if (side === 0 ? r < 2 : r > size - 3) continue; }
          var code = side + t;
          b[i] = code;
          var okDrop = !inCheck(b, size, side);
          b[i] = null;
          if (okDrop) out.push({ type: 'drop', t: t, to: i, code: code });
        }
      }
      return out;
    }
    function coord(i, size) { return String.fromCharCode(65 + (i % size)) + (Math.floor(i / size) + 1); }
    function materialOf(s) {
      var m = [0, 0], i;
      for (i = 0; i < s.board.length; i++) { var q = s.board[i]; if (q) m[+q[0]] += BASE[q[1]].val + (q.length > 2 ? 2 : 0); }
      for (var sd = 0; sd < 2; sd++) for (i = 0; i < s.hands[sd].length; i++) m[sd] += BASE[s.hands[sd][i]].val;
      return m;
    }
    function createState(cfg, rnd) {
      cfg = cfg || {};
      var mode = cfg.gameMode === 'classic' ? 'classic' : 'speed';
      var size = mode === 'classic' ? 9 : 5;
      var names = [(cfg.names && cfg.names[0]) || '선수(아래)', (cfg.names && cfg.names[1]) || '후수(위)'];
      var bots = [(cfg.bots && !!cfg.bots[0]), (cfg.bots && !!cfg.bots[1])];
      return {
        n: 2, names: names, bots: bots, gameMode: mode, size: size, board: startBoard(size),
        hands: [[], []], turn: 0, moveNo: 0, lastMove: null, history: [], check: false,
        over: false, winner: -1, reason: '', capPlies: size === 9 ? 300 : 140
      };
    }
    function mkAction(s, m) {
      if (m.type === 'move') return { type: 'move', from: m.from, to: m.to };
      return { type: 'drop', t: m.t, to: m.to };
    }
    function applyMove(s, m) {
      var size = s.size, b = s.board, side = s.turn;
      if (m.type === 'move') {
        var q = b[m.from], cap = b[m.to], fr = Math.floor(m.from / size), tr = Math.floor(m.to / size);
        var base = q[1], pro = q.length > 2;
        var canPromo = !pro && base !== 'K' && base !== 'G' && (zoneRow(size, side, fr) || zoneRow(size, side, tr));
        var newCode = canPromo ? (side + base + '+') : q;
        b[m.to] = newCode; b[m.from] = null;
        if (cap) { s.hands[side].push(cap[1]); if (s.hands[side].length > 16) s.hands[side] = s.hands[side].slice(-16); }
        s.lastMove = { from: m.from, to: m.to, code: newCode, cap: cap || null };
        s.history.push((side === 0 ? '☗ ' : '☖ ') + pieceName(newCode) + ' ' + coord(m.from, size) + '→' + coord(m.to, size) + (cap ? ' ×' + pieceName(cap) : ''));
      } else {
        var hi = s.hands[side].indexOf(m.t);
        s.hands[side].splice(hi, 1);
        var code2 = side + m.t;
        b[m.to] = code2;
        s.lastMove = { from: -1, to: m.to, code: code2, cap: null };
        s.history.push((side === 0 ? '☗ ' : '☖ ') + '드롭 ' + BASE[m.t].ko + ' ' + coord(m.to, size));
      }
      if (s.history.length > 80) s.history = s.history.slice(-80);
      s.moveNo++;
    }
    function dispatch(st, act) {
      var s = clone(st);
      if (s.over) return s;
      if (act.type === 'resign') {
        var rs = (act.seat === 0 || act.seat === 1) ? act.seat : s.turn;
        s.over = true; s.winner = 1 - rs;
        s.reason = s.names[rs] + ' 기권 — ' + s.names[1 - rs] + ' 승리!';
        return s;
      }
      if (act.type !== 'move' && act.type !== 'drop') return s;
      var moves = genMoves(s, s.turn), pick = null;
      for (var i = 0; i < moves.length; i++) {
        var m = moves[i];
        if (act.type === 'move' && m.type === 'move' && m.from === act.from && m.to === act.to) { pick = m; break; }
        if (act.type === 'drop' && m.type === 'drop' && m.t === act.t && m.to === act.to) { pick = m; break; }
      }
      if (!pick) return s;
      applyMove(s, pick);
      s.turn = 1 - s.turn;
      s.check = inCheck(s.board, s.size, s.turn);
      var opp = genMoves(s, s.turn);
      if (!opp.length) {
        s.over = true; s.winner = 1 - s.turn;
        s.reason = (s.check ? '외통수(체크메이트)! ' : '상대가 둘 수 있는 수가 없음 — ') + s.names[s.winner] + ' 승리!';
        return s;
      }
      if (s.moveNo >= s.capPlies) {
        s.over = true;
        var mat = materialOf(s);
        if (mat[0] === mat[1]) { s.winner = -1; s.reason = s.capPlies + '수 제한 — 기물 점수 ' + mat[0] + ':' + mat[1] + ' 무승부'; }
        else { s.winner = mat[0] > mat[1] ? 0 : 1; s.reason = s.capPlies + '수 제한 — 기물 점수 ' + mat[0] + ':' + mat[1] + ' · ' + s.names[s.winner] + ' 승리!'; }
      }
      return s;
    }
    function botAction(s, seat) {
      if (s.over || s.turn !== seat) return null;
      var moves = genMoves(s, seat);
      if (!moves.length) return null;
      var best = null, bestSc = -1e9;
      for (var i = 0; i < moves.length; i++) {
        var m = moves[i], sc = 0;
        if (m.type === 'move') {
          if (m.cap) sc += BASE[m.cap[1]].val * 12 + 6;
          if (m.code.length > 2 && s.board[m.from][s.board[m.from].length - 1] !== '+') sc += 7;
        } else {
          sc += BASE[m.t].val * 1.2;
          var kr = kingIdx(s.board, 1 - seat);
          if (kr >= 0) {
            var dr = Math.abs(Math.floor(kr / s.size) - Math.floor(m.to / s.size)) + Math.abs((kr % s.size) - (m.to % s.size));
            sc += Math.max(0, 6 - dr) * 1.1;
          }
        }
        sc += Math.random() * 4;
        if (sc > bestSc) { bestSc = sc; best = m; }
      }
      return best ? mkAction(s, best) : null;
    }
    return {
      BASE: BASE, createState: createState, dispatch: dispatch, botAction: botAction, genMoves: genMoves,
      movesFor: movesFor, inCheck: inCheck, materialOf: materialOf, pieceName: pieceName, coord: coord
    };
  })();

  /* =====================================================================
     31. 스컬 (Skull) — 3~6인 · 봇 지원 · 블러핑·심리
     - 각자 꽃 3장 + 해골 1장 → 2차례에 걸쳐 한 장씩 자기 앞에 뒤집어 깔기(스택)
     - 선부터 돌아가며: 숫자 입찰(직전보다 높게) · 패스 · (손패가 있으면) 한 장 더 깔기
     - 마지막 입찰자가 도전자 → 자기 스택을 위에서부터 먼저 뒤집기(해골이면 실패)
       → 꽃이면 상대 스택을 하나씩 골라 뒤집어 선언한 숫자만큼 꽃을 모으면 성공, 해골이 나오면 실패
     - 실패 시 도전자 스택의 한 장을 무작위로 폐기(타일 0장이면 탈락) · 성공 시 1승
     - ⚡ 스피드전: 1승 승리 / 👑 클래식: 2승 승리
     ===================================================================== */
  var Skull = (function () {
    function handTotal(h) { return h.f + h.s; }
    function totalOnTable(s) { var t = 0; for (var i = 0; i < s.n; i++) t += s.stacks[i].length; return t; }
    function aliveSeats(s) { var out = []; for (var i = 0; i < s.n; i++) if (!s.eliminated[i]) out.push(i); return out; }
    function nextAlive(s, from) {
      for (var k = 1; k <= s.n; k++) { var seat = (from + k) % s.n; if (!s.eliminated[seat]) return seat; }
      return from;
    }
    function nextPlaceSeat(s) {
      for (var k = 0; k < s.n; k++) {
        var seat = (s.roundStarter + k) % s.n;
        if (!s.eliminated[seat] && !s.roundPlaced[seat] && handTotal(s.hands[seat]) > 0) return seat;
      }
      return -1;
    }
    function firstPlacer(s) {
      for (var k = 0; k < s.n; k++) { var seat = (s.roundStarter + k) % s.n; if (!s.eliminated[seat] && handTotal(s.hands[seat]) > 0) return seat; }
      return s.roundStarter;
    }
    function beginBid(s) {
      s.phase = 'bid'; s.bid = 0; s.bidBy = -1; s.placeRound = s.maxPlaceRounds + 1;
      for (var i = 0; i < s.n; i++) s.active[i] = !s.eliminated[i];
      s.turn = s.roundStarter;
    }
    function advancePlace(s) {
      var seat = nextPlaceSeat(s);
      if (seat >= 0) { s.turn = seat; return; }
      if (s.placeRound < s.maxPlaceRounds) {
        s.placeRound++;
        for (var i = 0; i < s.n; i++) s.roundPlaced[i] = false;
        if (nextPlaceSeat(s) >= 0) { s.turn = nextPlaceSeat(s); return; }
      }
      beginBid(s);
    }
    function nextActive(s, from) {
      for (var k = 1; k <= s.n; k++) { var seat = (from + k) % s.n; if (s.active[seat]) return seat; }
      return -1;
    }
    function beginReveal(s, rnd) {
      s.phase = 'reveal';
      s.reveal = { by: s.bidBy, amount: s.bid, pos: s.names.map(function () { return 0; }), flips: [], count: 0, failed: false };
      /* 본인 스택 먼저 위에서부터 뒤집기 */
      var by = s.bidBy, st = s.stacks[by];
      while (s.reveal.pos[by] < st.length) {
        var tile = st[st.length - 1 - s.reveal.pos[by]];
        s.reveal.pos[by]++;
        s.reveal.flips.push({ seat: by, tile: tile });
        if (tile === 's') { s.reveal.failed = true; break; }
        s.reveal.count++;
      }
      s.turn = by;
      if (s.reveal.failed || s.reveal.count >= s.reveal.amount) finishRound(s, !s.reveal.failed, rnd);
    }
    function finishRound(s, success, r) {
      var rnd = r || Math.random;
      var by = s.reveal.by, i;
      var removed = null;
      if (!success) {
        var st = s.stacks[by];
        var idx = ri(rnd, st.length);
        removed = st.splice(idx, 1)[0];
      }
      /* 남은 타일은 각자 손패로 복귀 */
      for (i = 0; i < s.n; i++) {
        for (var k = 0; k < s.stacks[i].length; k++) {
          if (s.stacks[i][k] === 'f') s.hands[i].f++; else s.hands[i].s++;
        }
        s.stacks[i] = [];
      }
      s.lastRound = { round: s.round, by: by, amount: s.reveal.amount, success: success, count: s.reveal.count, flips: s.reveal.flips, removed: removed ? { seat: by, tile: removed } : null };
      if (success) {
        s.wins[by]++;
        s.log.push('🏆 라운드 ' + s.round + ' — ' + s.names[by] + ' 님이 ' + s.reveal.amount + '개 선언 성공! (' + s.wins[by] + '/' + s.targetWins + '승)');
        if (s.wins[by] >= s.targetWins) {
          s.over = true; s.phase = 'over'; s.winner = by;
          s.reason = s.names[by] + ' 우승! (' + s.wins[by] + '승)';
          s.log.push('🏆 ' + s.reason);
          return;
        }
      } else {
        s.log.push('💀 라운드 ' + s.round + ' — ' + s.names[by] + ' 님 실패! ' + (removed === 's' ? '해골' : '꽃') + ' 1장 무작위 폐기');
      }
      /* 타일 0장 → 탈락 */
      for (i = 0; i < s.n; i++) if (!s.eliminated[i] && handTotal(s.hands[i]) === 0) s.eliminated[i] = true;
      var alive = aliveSeats(s);
      if (alive.length <= 1) {
        s.over = true; s.phase = 'over'; s.winner = alive[0] != null ? alive[0] : -1;
        s.reason = (s.winner >= 0 ? s.names[s.winner] + ' 최후 생존 우승!' : '무승부');
        s.log.push('🏆 ' + s.reason);
        return;
      }
      s.round++;
      s.roundStarter = success ? by : nextAlive(s, s.roundStarter);
      if (s.eliminated[s.roundStarter]) s.roundStarter = nextAlive(s, s.roundStarter);
      startRound(s);
    }
    function startRound(s) {
      s.phase = 'place'; s.placeRound = 1; s.bid = 0; s.bidBy = -1; s.reveal = null;
      s.roundPlaced = []; for (var i = 0; i < s.n; i++) s.roundPlaced.push(false);
      s.active = []; for (var j = 0; j < s.n; j++) s.active.push(!s.eliminated[j]);
      s.turn = firstPlacer(s);
      /* 아무도 손패가 없으면 바로 입찰 불가 → 안전 처리 */
      if (nextPlaceSeat(s) < 0) beginBid(s);
    }
    function createState(cfg, rnd) {
      cfg = cfg || {};
      var r = rnd || Math.random;
      var plan = seatPlan(cfg, 6, 4);
      while (plan.names.length < 3 && cfg.fillBots !== false) { plan.names.push('🤖 AI 봇 ' + (plan.bots.filter(function (b) { return b; }).length + 1)); plan.bots.push(true); }
      var n = plan.names.length, mode = cfg.gameMode === 'classic' ? 'classic' : 'speed';
      var s = {
        n: n, names: plan.names, bots: plan.bots, gameMode: mode, targetWins: mode === 'classic' ? 2 : 1,
        phase: 'place', round: 1, roundStarter: ri(r, n), turn: 0,
        placeRound: 1, maxPlaceRounds: 2, roundPlaced: [],
        hands: plan.names.map(function () { return { f: 3, s: 1 }; }),
        stacks: plan.names.map(function () { return []; }),
        wins: plan.names.map(function () { return 0; }),
        eliminated: plan.names.map(function () { return false; }),
        bid: 0, bidBy: -1, active: plan.names.map(function () { return true; }),
        reveal: null, lastRound: null, log: [], over: false, winner: -1, reason: ''
      };
      startRound(s);
      s.log.push('💀 스컬 시작 — ' + n + '명 · ' + (mode === 'classic' ? '2승' : '1승') + ' 선취 · 각자 꽃 3 + 해골 1');
      return s;
    }
    function dispatch(st, act, rnd) {
      var s = clone(st);
      if (s.log.length > 70) s.log = s.log.slice(-70);
      if (s.over || s.phase === 'over') return s;
      var seat = act.seat;
      if (!(seat >= 0 && seat < s.n)) return s;
      if (s.phase === 'place') {
        if (act.type !== 'place' || seat !== s.turn) return s;
        var tile = act.tile === 's' ? 's' : 'f';
        var h = s.hands[seat];
        if (h[tile] <= 0) return s;
        h[tile]--; s.stacks[seat].push(tile); s.roundPlaced[seat] = true;
        advancePlace(s);
        return s;
      }
      if (s.phase === 'bid') {
        if (seat !== s.turn) return s;
        if (act.type === 'place') {
          var ht = handTotal(s.hands[seat]);
          if (ht <= 0) return s;
          var tl = act.tile === 's' ? 's' : 'f';
          if (s.hands[seat][tl] <= 0) return s;
          s.hands[seat][tl]--; s.stacks[seat].push(tl);
          var nx = nextActive(s, seat);
          if (s.bidBy >= 0 && nx === s.bidBy) { beginReveal(s, rnd); return s; }
          s.turn = nx;
          return s;
        }
        if (act.type === 'bid') {
          var amt = Number(act.amount);
          if (!(Math.floor(amt) === amt && amt >= 1 && amt > s.bid && amt <= totalOnTable(s))) return s;
          s.bid = amt; s.bidBy = seat;
          var nx2 = nextActive(s, seat);
          if (nx2 === seat) { beginReveal(s, rnd); return s; }
          s.turn = nx2;
          return s;
        }
        if (act.type === 'pass') {
          if (s.bid <= 0 || !s.active[seat]) return s;
          s.active[seat] = false;
          var nx3 = nextActive(s, seat);
          if (nx3 === s.bidBy) { beginReveal(s, rnd); return s; }
          s.turn = nx3;
          return s;
        }
        return s;
      }
      if (s.phase === 'reveal') {
        if (act.type !== 'flip' || seat !== s.reveal.by) return s;
        var target = act.target;
        if (!(target >= 0 && target < s.n) || target === s.reveal.by) return s;
        var stack = s.stacks[target];
        if (s.reveal.pos[target] >= stack.length) return s;
        var t2 = stack[stack.length - 1 - s.reveal.pos[target]];
        s.reveal.pos[target]++;
        s.reveal.flips.push({ seat: target, tile: t2 });
        if (t2 === 's') { s.reveal.failed = true; finishRound(s, false, rnd); return s; }
        s.reveal.count++;
        if (s.reveal.count >= s.reveal.amount) { finishRound(s, true, rnd); return s; }
        var remain = false;
        for (var i = 0; i < s.n; i++) if (i !== s.reveal.by && s.reveal.pos[i] < s.stacks[i].length) remain = true;
        if (!remain) finishRound(s, false, rnd);
        return s;
      }
      return s;
    }
    function botAction(s, seat) {
      if (s.over || s.phase === 'over') return null;
      if (s.phase === 'place') {
        if (seat !== s.turn) return null;
        var h = s.hands[seat];
        var wantSkull = h.s > 0 && (h.f === 0 || Math.random() < (s.placeRound === 2 ? 0.55 : 0.12));
        return { type: 'place', seat: seat, tile: wantSkull ? 's' : 'f' };
      }
      if (s.phase === 'bid') {
        if (seat !== s.turn) return null;
        var total = totalOnTable(s), myStack = s.stacks[seat];
        var ownF = 0; for (var i = 0; i < myStack.length; i++) if (myStack[i] === 'f') ownF++;
        var est = ownF + Math.max(0, total - myStack.length) * 0.55;
        var want = Math.min(total, Math.max(1, Math.round(est + (Math.random() < 0.3 ? 1 : 0))));
        if (s.bid === 0 && handTotal(s.hands[seat]) > 0 && Math.random() < 0.15) {
          var hh = s.hands[seat];
          var ptl = hh.f > 0 ? ((hh.s > 0 && Math.random() < 0.25) ? 's' : 'f') : 's';
          return { type: 'place', seat: seat, tile: ptl };
        }
        if (want > s.bid) return { type: 'bid', seat: seat, amount: want };
        if (s.bid > 0) return { type: 'pass', seat: seat };
        return { type: 'bid', seat: seat, amount: Math.min(total, s.bid + 1) };
      }
      if (s.phase === 'reveal') {
        if (seat !== s.reveal.by) return null;
        var cands = [];
        for (var t = 0; t < s.n; t++) if (t !== seat && s.reveal.pos[t] < s.stacks[t].length) cands.push(t);
        if (!cands.length) return null;
        return { type: 'flip', seat: seat, target: cands[ri(Math.random, cands.length)] };
      }
      return null;
    }
    function projectForPlayer(s, state, seat) {
      s.stacks = state.stacks.map(function (st, i) {
        if (i === seat) return st.slice();
        return st.map(function () { return '?'; });
      });
      s.hands = state.hands.map(function (h, i) {
        return i === seat ? { f: h.f, s: h.s, total: h.f + h.s } : { f: -1, s: -1, total: h.f + h.s };
      });
      return s;
    }
    return { createState: createState, dispatch: dispatch, botAction: botAction, projectForPlayer: projectForPlayer, handTotal: handTotal, totalOnTable: totalOnTable };
  })();

  /* =====================================================================
     32. 노 땡스! (No Thanks!) — 3~7인 · 봇 지원 · 전략·카드
     - 3~35 카드 33장 중 무작위 제외(클래식 9장→24장 · 스피드 15장→18장) · 시작 칩(클래식 11 · 스피드 8)
     - 카드 공개 → 차례대로 "받기"(카드+쌓인 칩 획득, 다음 카드의 선) 또는 "거절"(칩 1개를 카드 위에 올리고 다음 사람에게)
     - 칩이 없으면 무조건 받기 · 덱이 떨어지면 종료
     - 점수: 가진 카드의 연속 숫자 묶음에서 가장 작은 숫자만 합산 → 합계 − 남은 칩 · 최저 점수 우승
     ===================================================================== */
  var NoThanks = (function () {
    function runScore(cards) {
      var arr = cards.slice().sort(function (a, b) { return a - b; }), sum = 0;
      for (var i = 0; i < arr.length; i++) if (i === 0 || arr[i] !== arr[i - 1] + 1) sum += arr[i];
      return sum;
    }
    function createState(cfg, rnd) {
      cfg = cfg || {};
      var r = rnd || Math.random;
      var plan = seatPlan(cfg, 7, 4);
      while (plan.names.length < 3 && cfg.fillBots !== false) { plan.names.push('🤖 AI 봇 ' + (plan.bots.filter(function (b) { return b; }).length + 1)); plan.bots.push(true); }
      var n = plan.names.length, mode = cfg.gameMode === 'classic' ? 'classic' : 'speed';
      var cardCount = mode === 'classic' ? 24 : 18, startChips = mode === 'classic' ? 11 : 8;
      var all = []; for (var v = 3; v <= 35; v++) all.push(v);
      var deck = shuffle(all, r).slice(0, cardCount);
      var s = {
        n: n, names: plan.names, bots: plan.bots, gameMode: mode, cardCount: cardCount, removed: 33 - cardCount,
        deck: deck, deckIdx: 1, currentCard: deck[0], chipsOnCard: 0,
        chips: plan.names.map(function () { return startChips; }), startChips: startChips,
        cards: plan.names.map(function () { return []; }), scores: plan.names.map(function () { return 0; }),
        turn: ri(r, n), round: 1, over: false, winners: [], result: null, log: []
      };
      s.log.push('🎫 노 땡스! 시작 — ' + n + '명 · 카드 ' + cardCount + '장(무작위 ' + s.removed + '장 제외) · 시작 칩 ' + startChips + '개');
      return s;
    }
    function finish(s) {
      s.over = true;
      var scores = [], runs = [];
      for (var i = 0; i < s.n; i++) { var rs = runScore(s.cards[i]); runs.push(rs); scores.push(rs - s.chips[i]); }
      var mn = Math.min.apply(null, scores), winners = [];
      for (var j = 0; j < s.n; j++) if (scores[j] === mn) winners.push(j);
      s.scores = scores;
      s.winners = winners;
      s.result = { scores: scores, runs: runs, winners: winners, reason: winners.map(function (w) { return s.names[w]; }).join(', ') + ' 우승! (최저 ' + mn + '점)' };
      s.log.push('🏆 ' + s.result.reason);
    }
    function dispatch(st, act) {
      var s = clone(st);
      if (s.over) return s;
      if (s.log.length > 70) s.log = s.log.slice(-70);
      var seat = act.seat;
      if (!(seat >= 0 && seat < s.n) || seat !== s.turn) return s;
      if (act.type === 'take') {
        var card = s.currentCard;
        s.cards[seat].push(card);
        s.chips[seat] += s.chipsOnCard;
        s.log.push('✅ ' + s.names[seat] + ' 님이 ' + card + ' 받음' + (s.chipsOnCard ? ' (+칩 ' + s.chipsOnCard + ')' : ''));
        s.chipsOnCard = 0;
        s.turn = seat;
        if (s.deckIdx >= s.deck.length) { finish(s); return s; }
        s.currentCard = s.deck[s.deckIdx]; s.deckIdx++; s.round++;
        return s;
      }
      if (act.type === 'pay') {
        if (s.chips[seat] < 1) return s;
        s.chips[seat]--; s.chipsOnCard++;
        s.turn = (seat + 1) % s.n;
        return s;
      }
      return s;
    }
    function botAction(s, seat) {
      if (s.over || seat !== s.turn) return null;
      var chips = s.chips[seat];
      if (chips <= 0) return { type: 'take', seat: seat };
      var cur = runScore(s.cards[seat]);
      var next = runScore(s.cards[seat].concat([s.currentCard]));
      var delta = next - cur;
      var budget = s.chipsOnCard;
      if (delta <= budget) return { type: 'take', seat: seat };
      if (delta <= budget + 2 && Math.random() < 0.5) return { type: 'take', seat: seat };
      return { type: 'pay', seat: seat };
    }
    return { createState: createState, dispatch: dispatch, botAction: botAction, runScore: runScore };
  })();

  /* =====================================================================
     어른들의 진실 질문 v2 확장 (games5.js 상단 AdultPack 무수정 확장)
     - 기존 4종 미니게임(밸런스·손가락 접기·이 중에 누가?·진실 혹은 도전)과
       108문항은 그대로 두고, 파티·술자리 19+ 카테고리 탭 8종 + 112문항을 얹는다.
       (노골적 음란물·무제한 수위 절대 제외 — 아찔·유쾌한 술자리 톤 유지)
     - 카테고리(탭) 8종: 금지어 · 취향 폭로 · 흑역사/연애 · 레드 플래그 ·
       19+ 초성 퀴즈 · 수위 랜덤 룰렛 · 비밀 고백 · 아찔한 선택
     - 대기실(세팅 cat)에서 고르면 그 카테고리로 10/20라운드 진행,
       게임 중에도 방장이 카테고리 칩으로 즉시 전환 가능(action: {type:'cat'})
     ===================================================================== */
  var AdultV2 = (function () {
    var AP = BH.AdultPack;
    var CATS = [
      { id: 'taboo', name: '금지어', emoji: '🚫', kind: 'judge', desc: '주제를 금지어 없이 설명 — 도전/포기, 나머지는 인정 투표!' },
      { id: 'taste', name: '취향 폭로', emoji: '💘', kind: 'who', desc: '이 중에 제일 ~한 취향을 가진 사람은? 최다 지목 +2' },
      { id: 'history', name: '흑역사/연애', emoji: '🫣', kind: 'history', desc: '흑역사·연애사 폭로(+2) 아니면 패스(벌칙 +1)' },
      { id: 'redflag', name: '레드 플래그', emoji: '🚩', kind: 'balance', desc: '이 행동 🚩 레드 플래그 vs 🟢 괜찮아 — 다수파 +1' },
      { id: 'choseong', name: '19+ 초성 퀴즈', emoji: '🔤', kind: 'quiz', desc: '초성을 보고 숨은 단어 맞히기 — 정답 +2' },
      { id: 'roulette', name: '수위 랜덤 룰렛', emoji: '🎰', kind: 'spin', desc: '룰렛 수위에 맞는 미션 — 도전 +2 / 포기 벌칙 +1' },
      { id: 'confess', name: '비밀 고백', emoji: '🤫', kind: 'secret', desc: '고백 +2 (혼자만 고백하면 +3!) / 숨기면 0' },
      { id: 'dare', name: '아찔한 선택', emoji: '🔥', kind: 'dare', desc: 'A·B 중 하나는 꼭 수행(+2) — 패스는 벌칙 +1' }
    ];
    var KINDS = { taboo: 'judge', taste: 'who', history: 'history', redflag: 'balance', choseong: 'quiz', roulette: 'spin', confess: 'secret', dare: 'dare' };
    var PACKS2 = {
      taboo: {
        mild: [
          { topic: '소개팅', banned: ['연애', '설렘', '첫인상', '카톡'] },
          { topic: '치킨', banned: ['튀김', '바삭', '야식', '콜라'] },
          { topic: '여행', banned: ['비행기', '바다', '사진', '휴가'] },
          { topic: '첫인상', banned: ['얼굴', '웃음', '눈', '분위기'] },
          { topic: '회식', banned: ['술', '고기', '사장님', '건배'] },
          { topic: '다이어트', banned: ['살', '운동', '밥', '참기'] }
        ],
        spicy: [
          { topic: '전 연인', banned: ['이별', '미련', '연락', '그 사람'] },
          { topic: '썸', banned: ['고백', '카톡', '설렘', '만나자'] },
          { topic: '술자리 첫인상', banned: ['귀엽다', '잘생겼다', '예쁘다', '눈'] },
          { topic: '연인의 질투', banned: ['휴대폰', '비밀번호', '전 연인', 'SNS'] },
          { topic: '첫 키스', banned: ['입술', '심장', '눈 감기', '분위기'] },
          { topic: '이별 통보', banned: ['문자', '전화', '미안', '끝'] },
          { topic: '이상형', banned: ['키', '얼굴', '목소리', '유머'] },
          { topic: '연애 상담', banned: ['밀당', '선 넘기', '연락', '꼬시기'] }
        ]
      },
      taste: {
        mild: [
          '이 중에 제일 새벽 감성 음악을 좋아할 것 같은 사람',
          '이 중에 제일 숨은 맛집을 많이 아는 것 같은 사람',
          '이 중에 제일 커피를 진하게 마실 것 같은 사람',
          '이 중에 제일 이상한 이모티콘을 쓰는 사람',
          '이 중에 제일 취향이 확고한 사람',
          '이 중에 제일 선물을 센스 있게 고를 것 같은 사람'
        ],
        spicy: [
          '이 중에 제일 연애 상대의 취향에 맞춰주는 사람',
          '이 중에 제일 첫인상과 실제가 다른 사람',
          '이 중에 제일 술 취하면 애교가 터지는 사람',
          '이 중에 제일 이상형 취향이 까다로운 사람',
          '이 중에 제일 전 연인 스타일을 아직 좋아할 것 같은 사람',
          '이 중에 제일 플러팅이 자연스러운 사람',
          '이 중에 제일 밤에 연락하면 답장이 빠른 사람',
          '이 중에 제일 연인에게 질투를 많이 할 것 같은 사람'
        ]
      },
      history: {
        mild: [
          '내가 가장 최근에 한 흑역사를 폭로해 보세요.',
          '초등학교 때 내가 몰래 좋아했던 사람은 누구인가요?',
          '내가 가장 후회하는 옷 선택은?',
          '친구에게 빌린 돈을 못 갚아 본 적이 있나요?',
          '내 인생 최대의 실수는 무엇인가요?',
          '내가 숨기고 싶은 옛날 별명은?'
        ],
        spicy: [
          '내 연애 흑역사 중 가장 아찔했던 순간은?',
          '전 연인에게 마지막으로 한 말은 무엇인가요?',
          '짝사랑으로 끝난 가장 오래된 이야기를 해 보세요.',
          '내가 연인에게 들키고 싶지 않은 과거 한 가지는?',
          '내가 받았던 가장 어이없는 고백은?',
          '이 자리에서 아직 말 못 한 내 연애 비밀은?',
          '내가 가장 오래 짝사랑한 기간은?',
          '연인에게 거짓말하고 바로 들킨 적이 있나요? 어떻게?'
        ]
      },
      redflag: {
        mild: [
          '첫 데이트에 어머니가 따라온다',
          '카톡 답장이 항상 다음 날이다',
          '3년째 같은 알바를 하며 꿈만 이야기한다',
          '데이트 비용을 매번 반반 계산한다',
          '전 연인과 아직 SNS 맞팔이다',
          '선물을 항상 애인에게 받는다'
        ],
        spicy: [
          '전 연인의 생일을 아직 기념한다',
          '휴대폰 비밀번호를 절대 알려주지 않는다',
          '이성 친구가 "그냥 친구"라며 밤 12시에 전화한다',
          '싸우면 무조건 연락을 끊고 잠적한다',
          '연인의 친구를 전부 이성으로 본다',
          '셋째 날 만나서 결혼 얘기를 꺼낸다',
          '연애 사실을 주변에 1도 알리지 않는다',
          '술자리에서 "전 애인이 더 예뻤다"고 말한다'
        ]
      },
      choseong: {
        mild: [
          { tip: '커피 메뉴', hint: 'ㅋㅍ', opts: ['커피', '김밥', '피자'], ans: 0 },
          { tip: '야식', hint: 'ㅊㅋ', opts: ['치킨', '치약', '축제'], ans: 0 },
          { tip: '마음 전하기', hint: 'ㄱㅂ', opts: ['고백', '김밥', '비빔밥'], ans: 0 },
          { tip: '두근두근', hint: 'ㅅㄹ', opts: ['설렘', '사진', '연락'], ans: 0 },
          { tip: '조용조용', hint: 'ㅅㅅ', opts: ['소심', '소개', '신발'], ans: 0 },
          { tip: '자정의 친구', hint: 'ㄹㅁ', opts: ['라면', '레몬', '로봇'], ans: 0 }
        ],
        spicy: [
          { tip: '아찔한 순간', hint: 'ㅋㅅ', opts: ['키스', '신발', '바다'], ans: 0 },
          { tip: '마음 전하기', hint: 'ㄱㅂ', opts: ['고백', '간식', '모자'], ans: 0 },
          { tip: '둘만 아는 사이', hint: 'ㅇㅇ', opts: ['연인', '우산', '이불'], ans: 0 },
          { tip: '몰래 만나기', hint: 'ㅁㅎ', opts: ['밀회', '마술', '가방'], ans: 0 },
          { tip: '들키면 큰일', hint: 'ㅂㄹ', opts: ['바람', '가방', '노래'], ans: 0 },
          { tip: '아슬아슬한 스킨십', hint: 'ㅅㅋㅅ', opts: ['스킨십', '스타킹', '시크릿'], ans: 0 },
          { tip: '설레는 기억', hint: 'ㅊㅅㄹ', opts: ['첫사랑', '치킨집', '출석률'], ans: 0 },
          { tip: '앗, 발음 조심', hint: 'ㅅㅇ', opts: ['샤워', '바다', '별빛'], ans: 0 }
        ]
      },
      roulette: {
        mild: [
          { lv: 1, text: '애교 3종 세트를 10초 동안 선보이기' },
          { lv: 1, text: '왼쪽 사람 칭찬을 30초 동안 끊임없이 하기' },
          { lv: 2, text: '첫인상만 보고 이 자리의 베스트 커플을 지목하기' },
          { lv: 1, text: '오늘 가장 설레었던 순간을 한 줄로 말하기' },
          { lv: 2, text: '연인에게 보낼 것 같은 애교 메시지 한 통 소리 내어 읽기' },
          { lv: 1, text: '가장 멋있는 포즈로 5초 동안 사진 찍히기' }
        ],
        spicy: [
          { lv: 2, text: '지금 이 자리에서 제일 끌리는 사람의 매력을 3가지 말하기' },
          { lv: 3, text: '연인에게 하고 싶었지만 못 한 말을 직접 말해 보기' },
          { lv: 2, text: '술자리에서 "내가 오늘 제일 아쉬운 것"을 솔직하게 말하기' },
          { lv: 3, text: '전 연인에게 다시 연락한다면 첫 마디를 소리 내어 말하기' },
          { lv: 1, text: '오른쪽 사람과 10초 동안 눈을 똑바로 마주보기' },
          { lv: 3, text: '내 이상형 조건을 눈 감고 5개 말하기' },
          { lv: 2, text: '가장 어색한 이성에게 첫인사 멘트 날려 보기' },
          { lv: 3, text: '오늘 이 자리에서 가장 하고 싶은 고백 한 마디 하기' }
        ]
      },
      confess: {
        mild: [
          '지금 이 자리에서 가장 말하고 싶지 않은 작은 비밀 하나',
          '아무도 모르는 나만의 이상한 습관 하나',
          '내가 숨기고 있는 가장 쑥스러운 취미 하나',
          '오늘 이 자리에 오면서 살짝 후회한 일 하나',
          '핸드폰 갤러리에서 절대 못 보여주는 사진 한 장',
          '내가 몰래 좋아하는 의외의 관심사 하나'
        ],
        spicy: [
          '전 연인에게서 온 메시지를 아직도 안 지운 이유',
          '이 자리 사람 중 한 명에게만 말 못 한 비밀',
          '연애하면서 가장 큰 거짓말 한 가지',
          '썸 타다 말아버린 가장 아까운 사람 이야기',
          '내 연애 기간을 부모님에게 속인 적 있는지',
          '술 취해서 보낸 메시지 중 가장 아찔했던 것',
          '지금 이 자리에서 제일 궁금한 사람의 비밀',
          '아무도 모르게 앱에서 지워버린 연애 기록 하나'
        ]
      },
      dare: {
        mild: [
          { a: '애교로 "보고 싶었어♡" 말하기', b: '쿨하게 "연락했어?" 한 줄 보내기' },
          { a: '노래 한 소절 부르기', b: '춤 10초 추기' },
          { a: '오른쪽 사람에게 30초 칭찬하기', b: '왼쪽 사람에게 30초 칭찬하기' },
          { a: '첫인상 흑역사 말하기', b: '내 별명 3개 말하기' },
          { a: '이 자리 베스트 소개팅 상대 지목하기', b: '이 자리 최고의 분위기 메이커 지목하기' },
          { a: '가장 설레는 고백 멘트 재연하기', b: '가장 차가운 이별 멘트 재연하기' }
        ],
        spicy: [
          { a: '전 연인에게 보낼 첫 마디 말하기', b: '썸에게 보낼 첫 마디 말하기' },
          { a: '내 이상형 3가지를 공개하기', b: '내가 연애에서 제일 못하는 것 공개하기' },
          { a: '연인에게 숨긴 비밀 하나 폭로하기', b: '연인에게 들켰던 가장 아찔한 순간 말하기' },
          { a: '아찔한 애교 3종 세트', b: '치명적인 윙크 3연타' },
          { a: '이 자리에서 제일 끌리는 사람을 눈으로만 표현하기', b: '제일 끌리는 사람에게 5초간 눈 맞추기' },
          { a: '술자리에서 가장 아찔했던 고백 이야기', b: '술자리에서 가장 아찔했던 이별 이야기' },
          { a: '이 사람에게 "오늘 설레었어"라고 말하기', b: '이 사람에게 "오늘 제일 멋졌어"라고 말하기' },
          { a: '내가 생각하는 최고의 데이트 코스 3가지', b: '내가 생각하는 최고의 고백 장소 3가지' }
        ]
      }
    };
    var LV_LABEL = { 1: '🍀 순한맛', 2: '🌶 아찔', 3: '🔥 매운맛 19+' };
    var baseCreate = AP.createState;
    var baseDispatch = AP.dispatch;
    var baseProject = AP.projectForPlayer;

    CATS.forEach(function (c) { AP.PACKS[c.id] = PACKS2[c.id]; });
    function catOf(id) { for (var i = 0; i < CATS.length; i++) if (CATS[i].id === id) return CATS[i]; return null; }
    function buildPrompt(s, mode, idx) {
      var spice = s.spice === 'spicy' ? 'spicy' : 'mild';
      var pool = (PACKS2[mode] && PACKS2[mode][spice]) || PACKS2[mode].mild;
      var raw = pool[idx] != null ? pool[idx] : pool[0];
      var kind = KINDS[mode], p = { idx: idx, mode: mode, kind: kind };
      if (mode === 'taboo') { p.topic = raw.topic; p.banned = raw.banned.slice(); p.text = '주제 「' + raw.topic + '」 — 금지어: ' + raw.banned.join(', '); }
      else if (mode === 'taste') { p.text = raw; }
      else if (mode === 'history') { p.text = raw; }
      else if (mode === 'redflag') { p.q = raw; p.a = '🚩 레드 플래그'; p.b = '🟢 괜찮아'; p.text = raw; }
      else if (mode === 'choseong') { p.tip = raw.tip; p.hint = raw.hint; p.opts = raw.opts.slice(); p.ans = raw.ans; p.text = '초성 「' + raw.hint + '」 — ' + raw.tip; }
      else if (mode === 'roulette') { p.level = raw.lv; p.text = raw.text; }
      else if (mode === 'confess') { p.text = raw; }
      else if (mode === 'dare') { p.a = raw.a; p.b = raw.b; p.text = raw.a + '  VS  ' + raw.b; }
      return p;
    }
    function dealV2(s, rnd) {
      var r = rnd || Math.random;
      var mode = s.seqList[s.round - 1];
      if (!KINDS[mode]) mode = s.cat || 'taboo';
      var spice = s.spice === 'spicy' ? 'spicy' : 'mild';
      var pool = PACKS2[mode][spice] || PACKS2[mode].mild;
      var key = mode + ':' + spice + ':';
      var avail = [];
      for (var i = 0; i < pool.length; i++) if (s.used.indexOf(key + i) < 0) avail.push(i);
      if (!avail.length) {
        s.used = s.used.filter(function (u) { return u.indexOf(key) !== 0; });
        for (var j = 0; j < pool.length; j++) avail.push(j);
      }
      var idx = avail[ri(r, avail.length)];
      s.used.push(key + idx);
      s.mode = mode;
      s.prompt = buildPrompt(s, mode, idx);
      s.choices = []; for (var k = 0; k < s.n; k++) s.choices.push(null);
      s.roundResult = null;
      s.phase = 'play';
      s.challenger = mode === 'taboo' ? (s.round - 1) % s.n : -1;
      s.log.push('🔥 라운드 ' + s.round + '/' + s.maxRounds + ' — ' + catOf(mode).name + ' · ' + (s.spice === 'spicy' ? '매운맛 19+' : '순한맛'));
    }
    function validChoice(s, seat, v) {
      var kind = s.prompt && s.prompt.kind;
      if (kind === 'judge') return seat === s.challenger ? (v === 'done' || v === 'pass') : (v === 'ok' || v === 'no');
      if (kind === 'who') { var t = Number(v); return Number.isInteger(t) && t >= 0 && t < s.n && t !== seat; }
      if (kind === 'history') return v === 'tell' || v === 'pass';
      if (kind === 'balance') return v === 'a' || v === 'b';
      if (kind === 'quiz') { var q = Number(v); return Number.isInteger(q) && q >= 0 && q < (s.prompt.opts ? s.prompt.opts.length : 3); }
      if (kind === 'spin') return v === 'go' || v === 'fold';
      if (kind === 'secret') return v === 'confess' || v === 'hide';
      if (kind === 'dare') return v === 'a' || v === 'b' || v === 'pass';
      return false;
    }
    function resolveV2(s) {
      var kind = s.prompt.kind, pts = s.names.map(function () { return 0; }), lines = [], tally = null, i;
      if (kind === 'judge') {
        var ch = s.challenger, ok = 0, no = 0;
        for (i = 0; i < s.n; i++) { if (i === ch) continue; if (s.choices[i] === 'ok') ok++; else if (s.choices[i] === 'no') no++; }
        tally = { ok: ok, no: no, challenger: s.choices[ch] };
        if (s.choices[ch] === 'pass') { s.folds[ch]++; lines.push('🚫 ' + s.names[ch] + ' 님이 도전 포기 — 벌칙 +1'); }
        else if (ok >= no) { pts[ch] = 2; lines.push('🚫 ' + s.names[ch] + ' 님 금지어 없이 설명 성공! (인정 ' + ok + ' · 불인정 ' + no + ') +2'); }
        else { s.folds[ch]++; lines.push('🚫 ' + s.names[ch] + ' 님 설명 실패 (불인정 ' + no + '표) — 벌칙 +1'); }
      } else if (kind === 'who') {
        var cnt = s.names.map(function () { return 0; });
        for (i = 0; i < s.n; i++) { var t = Number(s.choices[i]); if (t >= 0 && t < s.n) cnt[t]++; }
        tally = cnt;
        var mx = 0; for (i = 0; i < s.n; i++) if (cnt[i] > mx) mx = cnt[i];
        for (i = 0; i < s.n; i++) if (cnt[i] === mx && mx > 0) { pts[i] = 2; lines.push('💘 ' + s.names[i] + ' 님이 ' + mx + '표로 최다 지목 — +2!'); }
      } else if (kind === 'history') {
        var tell = 0, pass = 0;
        for (i = 0; i < s.n; i++) { if (s.choices[i] === 'tell') { tell++; pts[i] = 2; } else { pass++; s.folds[i]++; } }
        tally = { tell: tell, pass: pass };
        lines.push('🫣 폭로 ' + tell + '명(+2) · 패스 ' + pass + '명(벌칙 +1)');
      } else if (kind === 'balance') {
        var ca = 0, cb = 0;
        for (i = 0; i < s.n; i++) { if (s.choices[i] === 'a') ca++; else if (s.choices[i] === 'b') cb++; }
        tally = { a: ca, b: cb };
        if (ca === cb) { for (i = 0; i < s.n; i++) pts[i] = 1; lines.push('🚩 ' + ca + ' : ' + cb + ' 무승부 — 모두 +1!'); }
        else { var win = ca > cb ? 'a' : 'b'; for (i = 0; i < s.n; i++) if (s.choices[i] === win) pts[i] = 1; lines.push('🚩 ' + ca + ' : ' + cb + ' — ' + (win === 'a' ? s.prompt.a : s.prompt.b) + ' 다수파 +1!'); }
      } else if (kind === 'quiz') {
        var ans = s.prompt.ans, cnts = [0, 0, 0], correct = 0;
        for (i = 0; i < s.n; i++) { var qv = Number(s.choices[i]); if (qv >= 0 && qv < 3) cnts[qv]++; if (qv === ans) { pts[i] = 2; correct++; } }
        tally = cnts;
        lines.push('🔤 정답은 「' + s.prompt.opts[ans] + '」 — ' + correct + '명 정답 +2!');
      } else if (kind === 'spin') {
        var go = 0, fold = 0;
        for (i = 0; i < s.n; i++) { if (s.choices[i] === 'go') { go++; pts[i] = 2; } else { fold++; s.folds[i]++; } }
        tally = { go: go, fold: fold };
        lines.push('🎰 도전 ' + go + '명(+2) · 포기 ' + fold + '명(벌칙 +1)');
      } else if (kind === 'secret') {
        var cfs = [];
        for (i = 0; i < s.n; i++) if (s.choices[i] === 'confess') cfs.push(i);
        tally = { confess: cfs.length, hide: s.n - cfs.length };
        if (cfs.length === 1) { pts[cfs[0]] = 3; lines.push('🤫 오늘의 유일한 고백 — ' + s.names[cfs[0]] + ' 님 +3!'); }
        else if (cfs.length > 1) { cfs.forEach(function (k) { pts[k] = 2; }); lines.push('🤫 고백 ' + cfs.length + '명 — 각 +2!'); }
        else lines.push('🤫 모두 비밀을 지켰다… 아무도 점수 없음');
      } else if (kind === 'dare') {
        var da = 0, db = 0, dp = 0;
        for (i = 0; i < s.n; i++) {
          if (s.choices[i] === 'a') { da++; pts[i] = 2; }
          else if (s.choices[i] === 'b') { db++; pts[i] = 2; }
          else { dp++; s.folds[i]++; }
        }
        tally = { a: da, b: db, pass: dp };
        lines.push('🔥 A ' + da + '명(+2) · B ' + db + '명(+2) · 패스 ' + dp + '명(벌칙 +1)');
      }
      for (i = 0; i < s.n; i++) s.scores[i] += pts[i];
      var endNow = s.round >= s.maxRounds;
      s.roundResult = { round: s.round, mode: s.mode, kind: kind, choices: s.choices.slice(), tally: tally, points: pts, lines: lines, final: endNow };
      s.phase = 'reveal';
      lines.forEach(function (l) { s.log.push(l); });
    }
    function finishV2(s) {
      s.over = true; s.phase = 'result';
      var best = -1, i;
      for (i = 0; i < s.n; i++) if (s.scores[i] > best) best = s.scores[i];
      var cand = [];
      for (i = 0; i < s.n; i++) if (s.scores[i] === best) cand.push(i);
      var minF = Infinity;
      cand.forEach(function (k) { if (s.folds[k] < minF) minF = s.folds[k]; });
      var winners = cand.filter(function (k) { return s.folds[k] === minF; });
      s.result = { winners: winners, scores: s.scores.slice(), folds: s.folds.slice(),
        reason: winners.map(function (w) { return s.names[w]; }).join(', ') + ' 우승! (' + best + '점 · 벌칙 ' + minF + '회)' };
      s.log.push('🏆 ' + s.result.reason);
    }
    function createStateV2(cfg, rnd) {
      cfg = cfg || {};
      var cat = (cfg.cat && KINDS[cfg.cat]) ? cfg.cat : '';
      var st = baseCreate(cfg, rnd);
      st.cat = cat;
      if (!cat) return st;
      var list = []; for (var i = 0; i < st.maxRounds; i++) list.push(cat);
      st.seqList = list; st.used = []; st.round = 1; st.roundResult = null; st.over = false; st.result = null; st.phase = 'play';
      st.log = ['🔥 어른들의 진실 질문 v2 — ' + st.n + '명 · ' + (st.spice === 'spicy' ? '매운맛 19+' : '순한맛') + ' · ' + catOf(cat).name + ' · ' + st.maxRounds + '라운드'];
      dealV2(st, rnd || Math.random);
      return st;
    }
    function dispatchV2(st, act, rnd) {
      if (!st) return st;
      if (act && act.type === 'cat') {
        var s0 = clone(st);
        if (s0.over || s0.phase === 'result') return st;
        if (!act.cat || !KINDS[act.cat]) return st;
        s0.cat = act.cat;
        for (var k = s0.round - 1; k < s0.maxRounds; k++) s0.seqList[k] = act.cat;
        dealV2(s0, rnd || Math.random);
        s0.seq = (st.seq || 0) + 1;
        return s0;
      }
      if (!KINDS[st.mode]) {
        var out = baseDispatch(st, act, rnd);
        if (out && KINDS[out.mode]) { /* base → v2 전환 없음 */ }
        return out;
      }
      var s = clone(st);
      if (s.log && s.log.length > 90) s.log = s.log.slice(-90);
      if (s.over || s.phase === 'result') return s;
      if (act.type === 'choose') {
        if (s.phase !== 'play') return s;
        var seat = act.seat;
        if (!(seat >= 0 && seat < s.n) || s.choices[seat] != null) return s;
        if (!validChoice(s, seat, act.value)) return s;
        var kind = s.prompt.kind, val = act.value;
        if (kind === 'who' || kind === 'quiz') val = Number(val);
        s.choices[seat] = val;
        if (s.choices.every(function (c) { return c != null; })) resolveV2(s);
        if (JSON.stringify(s) !== JSON.stringify(st)) s.seq = (st.seq || 0) + 1;
        return s;
      }
      if (act.type === 'next') {
        if (s.phase !== 'reveal') return s;
        if (s.round >= s.maxRounds) { finishV2(s); s.seq = (st.seq || 0) + 1; return s; }
        s.round++;
        dealV2(s, rnd || Math.random);
        s.seq = (st.seq || 0) + 1;
        return s;
      }
      return s;
    }
    AP.createState = createStateV2;
    AP.dispatch = dispatchV2;
    AP.projectForPlayer = function (s, state, seat) {
      var out = baseProject(s, state, seat);
      out.cat = state.cat || '';
      var kind = state.prompt && state.prompt.kind;
      if (state.phase === 'play' && kind === 'quiz') {
        out.prompt = clone(state.prompt); out.prompt.ans = -1;
      }
      if (state.phase === 'play' && kind === 'who' && state.gameMode === 'speed') out.choices = state.choices.slice();
      if (kind === 'judge') out.challenger = state.challenger;
      return out;
    };
    AP.CATS = CATS; AP.KINDS = KINDS; AP.PACKS2 = PACKS2; AP.catOf = catOf; AP.LV_LABEL = LV_LABEL;
    AP.ALL_MODES = AP.MODES.concat(CATS);
    return { CATS: CATS, KINDS: KINDS, PACKS2: PACKS2 };
  })();

  /* ---- export + projection dispatch ---- */
  BH.Janggi = Janggi;
  BH.Baduk = Baduk;
  BH.Shogi = Shogi;
  BH.Skull = Skull;
  BH.NoThanks = NoThanks;
  BH.AdultV2 = AdultV2;

  var G6_KEYS = ['janggi', 'baduk', 'shogi', 'skull', 'nothanks'];
  var baseProject6 = BH.projectForPlayer;
  BH.projectForPlayer = function (gameKey, state, seat) {
    if (!state) return null;
    if (typeof seat !== 'number' || isNaN(seat)) seat = -1;
    if (G6_KEYS.indexOf(gameKey) < 0) return baseProject6(gameKey, state, seat);
    var pj;
    if (gameKey === 'skull') pj = Skull.projectForPlayer(clone(state), state, seat);
    else pj = clone(state);
    pj.viewer = seat;
    return pj;
  };
  root.BH_GAMES6 = { Janggi: Janggi, Baduk: Baduk, Shogi: Shogi, Skull: Skull, NoThanks: NoThanks, AdultV2: AdultV2 };
})(typeof window !== 'undefined' ? window : globalThis);
