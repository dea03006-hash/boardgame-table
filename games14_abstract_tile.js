/* =====================================================================
   GAMES 14 — 🧱 추상·타일 6종 독립 플러그인 모듈 (7차 추가1)
     1. quoridor    🧱 벽 미로 레이스 (2~4인)     — 벽을 세워 길을 막는 미로 레이스 (BFS 경로 보장)
     2. cantstop    🎲 등반 주사위 (2~4인)        — 주사위 4개 → 2쌍 합 → 러너 3개, 더 굴리거나 캠프 고정
     3. pointsalad  🥗 채소 시장 (2~6인)          — 채소 카드 2장 / 점수 조건 카드 1장 드래프트 + 무료 뒤집기
     4. gangoffour  🃏 4색 서열 카드 (4인)        — 싱글·페어·트리플·5장 족보·강(4장 이상) 서열 배틀
     5. quixo       ⬜ 밀기 오목 (2~4인)          — 5×5(4×4) 테두리 큐브를 밀어 넣어 5목(4목)
     6. azul        🟦 모자이크 타일 (2~4인)      — 공장 디스크에서 같은 색 뽑아 패턴줄 → 벽면 타일 점수

   전 게임 ⚡ speed / 👑 classic 2모드 · 봇 AI · 비밀 마스킹(projectForPlayer) · RTDB normalize · JSON 안전 저장 지원.

   Standalone module (parallel-safe — does NOT touch engine.js / protocol.js / app.js / index.html):
     window.BH_G14   /   Node module.exports
   Plugin contract (BH_PLUGINS 호환, 7개 필수 메서드):
     meta, modes, createState(players, setup, rng), applyAction(state, seat, action, rng),
     projectForPlayer(state, seat), normalize(state), nextBotAction(state, seat, rng),
     renderView(state, seat), onAction(state, seat, action)
   Root 가 BH_PLUGINS 를 갖고 있으면 로드 시 6종을 자동 등록한다(이미 있으면 건너뜀).

   모든 테마·문구·점수 조건·보드 배치는 오리지널 창작물이며 원작의 고유 일러스트/문구를 베끼지 않았다.
   ===================================================================== */
(function (root) {
  'use strict';

  var VERSION = 1;

  /* =====================================================================
     공통 유틸
     ===================================================================== */
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function num(v, d) { var n = Number(v); return isFinite(n) ? Math.floor(n) : d; }
  function clampInt(v, lo, hi, d) { var n = num(v, d); if (n < lo) n = lo; if (n > hi) n = hi; return n; }
  function fill(n, v) { var a = []; for (var i = 0; i < n; i++) a.push(v); return a; }
  function shuffleArr(a, r) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(r() * (i + 1)) % (i + 1);
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function pickIdx(r, len) { if (!(len > 0)) return -1; var k = Math.floor(r() * len); return (k >= 0 && k < len) ? k : 0; }
  function bumpSeq(s) { s.seq = num(s.seq, 0) + 1; }
  function clampSkill(v, d) { return (typeof v === 'number' && isFinite(v)) ? Math.max(0, Math.min(1, v)) : d; }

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
  /* 좌석 인덱스 배열: 정확히 n 길이로 복원 */
  function seatArr(x, n, fn) {
    var a = toArr(x); var out = [];
    for (var i = 0; i < n; i++) out.push(fn(i, a[i]));
    return out;
  }
  /* 고정 길이 배열 복원(빈 칸이 사라진 뒤에도 길이 보존) */
  function fixedArr(x, len, fn) {
    var a = toArr(x); var out = [];
    for (var i = 0; i < len; i++) out.push(fn(i, a[i]));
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
    return (setup.gameMode === 'classic' || setup.mode === 'classic') ? 'classic' : 'speed';
  }
  function badAction(state) { return { ok: false, error: 'bad_action', state: state }; }
  function okState(s) { return { ok: true, state: s }; }

  /* 플러그인 조립 — 7개 필수 메서드 + renderView/onAction 기본 구현 */
  function buildPlugin(meta, impl) {
    var plugin = {
      meta: meta,
      modes: meta.modes,
      createState: impl.createState,
      applyAction: impl.applyAction,
      projectForPlayer: impl.projectForPlayer,
      normalize: impl.normalize,
      nextBotAction: impl.nextBotAction,
      renderView: null,
      onAction: null
    };
    plugin.renderView = impl.renderView || function (state, seat) {
      var view = plugin.projectForPlayer(state, seat);
      return {
        key: meta.key,
        name: meta.name,
        emoji: meta.emoji,
        phase: state && state.phase,
        over: !!(state && state.phase === 'over'),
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

  /* =====================================================================
     1) QUORIDOR — 🧱 벽 미로 레이스 (2~4인)
        · 9×9(classic) / 7×7(speed) 격자, 반대편 줄에 먼저 도착하면 승리.
        · 한 수에 ① 말 이동(인접 1칸, 상대 말은 뛰어넘기·대각선 허용)
                  ② 벽 1개 설치(2칸 길이, h/v) 중 하나.
        · 벽은 이미 놓인 벽과 겹치거나 교차할 수 없고, 설치 후 모든 플레이어에게
          목표까지의 경로가 1개 이상 남아 있어야 한다(BFS 로 완전 보장).
        · ⚡ speed: 7×7 · 벽 5개씩   /   👑 classic: 9×9 · 벽 10개씩
        · 2인: 위↔아래 정면 대결 · 3인: 아래·위·오른쪽 · 4인: 네 방향 난전
     ===================================================================== */
  var QD_META = {
    key: 'quoridor', name: '벽 미로 레이스', emoji: '🧱',
    genre: 'abstract', genreName: '추상 전략',
    min: 2, max: 4, minP: 2, maxP: 4, bots: true, botTarget: 2, minutes: 10, isNew: true,
    desc: '벽을 세워 서로의 길을 막으며 광장 반대편에 먼저 도착하는 미로 레이스',
    intro: '격자 위에서 말을 한 칸 움직이거나, 두 칸 길이의 벽을 세워 길을 막습니다. 상대 말은 뛰어넘거나 대각선으로 돌아갈 수 있고, 벽은 누군가의 길을 완전히 막지 못할 때만 세울 수 있어요(BFS로 항상 확인). 반대편 줄에 먼저 닿는 사람이 승리! 4인전은 네 방향에서 동시에 달려드는 난전입니다.',
    tags: ['쿼리도', '벽', '미로', '추상전략', '2인', '4인', 'quoridor'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '7×7 · 벽 5개씩' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '9×9 · 벽 10개씩' }
    }
  };
  function qdSize(mode) { return mode === 'classic' ? 9 : 7; }
  function qdWallStock(mode) { return mode === 'classic' ? 10 : 5; }
  function qdSide(seat, n) {
    if (n === 2) return seat === 0 ? 0 : 1;
    if (n === 3) return [0, 1, 2][seat];
    return [0, 1, 2, 3][seat];
  }
  function qdStartPos(side, S) {
    var m = Math.floor(S / 2);
    if (side === 0) return [S - 1, m];
    if (side === 1) return [0, m];
    if (side === 2) return [m, S - 1];
    return [m, 0];
  }
  function qdGoalReached(side, S, r, c) {
    if (side === 0) return r === 0;
    if (side === 1) return r === S - 1;
    if (side === 2) return c === 0;
    return c === S - 1;
  }
  function qdHW(s, r, c) { var W = s.size - 1; if (r < 0 || r >= W || c < 0 || c >= W) return 0; return s.hWalls[r * W + c]; }
  function qdVW(s, r, c) { var W = s.size - 1; if (r < 0 || r >= W || c < 0 || c >= W) return 0; return s.vWalls[r * W + c]; }
  function qdBlocked(s, r, c, dr, dc) {
    if (dr === -1) return !!(qdHW(s, r - 1, c - 1) || qdHW(s, r - 1, c));
    if (dr === 1) return !!(qdHW(s, r, c - 1) || qdHW(s, r, c));
    if (dc === -1) return !!(qdVW(s, r - 1, c - 1) || qdVW(s, r, c - 1));
    if (dc === 1) return !!(qdVW(s, r - 1, c) || qdVW(s, r, c));
    return true;
  }
  function qdIn(s, r, c) { return r >= 0 && r < s.size && c >= 0 && c < s.size; }
  function qdPawnAt(s, r, c) {
    for (var i = 0; i < s.pos.length; i++) if (s.pos[i][0] === r && s.pos[i][1] === c) return i;
    return -1;
  }
  /* BFS 최단 거리 (말은 통과 가능 — 쿼리도 표준 경로 판정) */
  function qdDistFrom(s, r0, c0, side) {
    var S = s.size;
    if (qdGoalReached(side, S, r0, c0)) return 0;
    var seen = fill(S * S, 0);
    var qr = [r0], qc = [c0], qd = [0];
    var head = 0;
    seen[r0 * S + c0] = 1;
    var dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    while (head < qr.length) {
      var r = qr[head], c = qc[head], d = qd[head]; head++;
      for (var k = 0; k < 4; k++) {
        var nr = r + dirs[k][0], nc = c + dirs[k][1];
        if (!qdIn(s, nr, nc)) continue;
        if (qdBlocked(s, r, c, dirs[k][0], dirs[k][1])) continue;
        if (seen[nr * S + nc]) continue;
        if (qdGoalReached(side, S, nr, nc)) return d + 1;
        seen[nr * S + nc] = 1;
        qr.push(nr); qc.push(nc); qd.push(d + 1);
      }
    }
    return -1;
  }
  function qdDist(s, seat) {
    return qdDistFrom(s, s.pos[seat][0], s.pos[seat][1], qdSide(seat, s.n));
  }
  /* 말이 갈 수 있는 합법 이동 칸 목록 */
  function qdMoves(s, seat) {
    var out = [];
    var pr = s.pos[seat][0], pc = s.pos[seat][1];
    var dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    for (var k = 0; k < 4; k++) {
      var dr = dirs[k][0], dc = dirs[k][1];
      var tr = pr + dr, tc = pc + dc;
      if (!qdIn(s, tr, tc)) continue;
      if (qdBlocked(s, pr, pc, dr, dc)) continue;
      if (qdPawnAt(s, tr, tc) < 0) { out.push({ r: tr, c: tc }); continue; }
      /* 인접 칸에 말 → 뛰어넘기 시도 */
      var jr = tr + dr, jc = tc + dc;
      var jumped = false;
      if (qdIn(s, jr, jc) && qdPawnAt(s, jr, jc) < 0 && !qdBlocked(s, tr, tc, dr, dc)) {
        out.push({ r: jr, c: jc });
        jumped = true;
      }
      if (!jumped) {
        /* 뛰어넘기 불가 → 대각선 두 칸 허용 */
        var perps = [[-dc, dr], [dc, -dr]];
        for (var p = 0; p < 2; p++) {
          var sr = tr + perps[p][0], sc = tc + perps[p][1];
          if (!qdIn(s, sr, sc)) continue;
          if (qdPawnAt(s, sr, sc) >= 0) continue;
          if (qdBlocked(s, tr, tc, perps[p][0], perps[p][1])) continue;
          out.push({ r: sr, c: sc });
        }
      }
    }
    return out;
  }
  /* 벽 설치 가능 여부 — '' 이면 합법(임시로 세웠다가 되돌림) */
  function qdWallOk(s, ori, r, c) {
    var W = s.size - 1;
    if (!(r >= 0 && r < W && c >= 0 && c < W)) return 'out_of_board';
    var idx = r * W + c;
    if (ori === 'h') {
      if (s.hWalls[idx]) return 'occupied';
      if (s.vWalls[idx]) return 'cross';
      s.hWalls[idx] = 1;
      var okH = true;
      for (var i = 0; i < s.n; i++) if (qdDist(s, i) < 0) okH = false;
      s.hWalls[idx] = 0;
      return okH ? '' : 'blocks_path';
    }
    if (ori === 'v') {
      if (s.vWalls[idx]) return 'occupied';
      if (s.hWalls[idx]) return 'cross';
      s.vWalls[idx] = 1;
      var okV = true;
      for (var j = 0; j < s.n; j++) if (qdDist(s, j) < 0) okV = false;
      s.vWalls[idx] = 0;
      return okV ? '' : 'blocks_path';
    }
    return 'bad_ori';
  }

  /* 턴 제한 안전장치 — 도달 시 무승부 */
  function qdLimit(s) {
    if (num(s.turnCount, 0) >= num(s.maxTurns, 400)) {
      s.phase = 'over'; s.winner = -1; s.tied = [];
      for (var i = 0; i < s.n; i++) s.tied.push(i);
      s.lastEvent = { type: 'draw', seat: -1, msg: '턴 제한 도달 — 무승부!' };
      return true;
    }
    return false;
  }
  function qdCreate(players, setup, rng) {
    var r = rng || Math.random;
    setup = setup || {};
    var gameMode = modeOf(setup);
    var ro = roster(players, setup, QD_META.min, QD_META.max);
    var n = ro.n;
    var S = qdSize(gameMode);
    var W = S - 1;
    var playersArr = [];
    for (var i = 0; i < n; i++) playersArr.push({ name: ro.names[i], bot: !!ro.bots[i] });
    var pos = [];
    for (i = 0; i < n; i++) pos.push(qdStartPos(qdSide(i, n), S));
    var s = {
      v: VERSION, key: 'quoridor', gameMode: gameMode, n: n,
      size: S,
      players: playersArr,
      pos: pos,
      hWalls: fill(W * W, 0),
      vWalls: fill(W * W, 0),
      wallsLeft: fill(n, qdWallStock(gameMode)),
      turnSeat: 0,
      phase: 'play',
      turnCount: 0, maxTurns: 400,
      seq: 0, winner: -1, tied: [],
      lastEvent: { type: 'start', seat: -1, msg: '벽 미로 레이스 시작! 반대편 줄에 먼저 도착하세요.' },
      botSkill: clampSkill(setup.botSkill, 0.7)
    };
    return s;
  }

  function qdApply(state, seat, action, rng) {
    if (!state || typeof state !== 'object') return { ok: false, error: 'bad_state' };
    if (!action || typeof action !== 'object') return badAction(state);
    if (state.phase === 'over') return { ok: false, error: 'game_over', state: state };
    var s = clone(state);
    seat = Number(seat);
    if (!(seat >= 0 && seat < s.n)) return { ok: false, error: 'bad_seat', state: state };
    if (seat !== s.turnSeat) return { ok: false, error: 'not_your_turn', state: state };
    var type = action.type || action.act || '';
    var S = s.size;
    var side = qdSide(seat, s.n);

    if (type === 'move') {
      var tr = num(action.r, num(action.row, -1));
      var tc = num(action.c, num(action.col, -1));
      var moves = qdMoves(s, seat);
      var legal = false;
      for (var i = 0; i < moves.length; i++) if (moves[i].r === tr && moves[i].c === tc) legal = true;
      if (!legal) return { ok: false, error: 'illegal_move', state: state };
      s.pos[seat] = [tr, tc];
      s.turnCount = num(s.turnCount, 0) + 1;
      if (qdGoalReached(side, S, tr, tc)) {
        s.phase = 'over'; s.winner = seat; s.tied = [];
        s.lastEvent = { type: 'win', seat: seat, msg: (s.players[seat].name || ('플레이어' + (seat + 1))) + '님이 반대편에 도착해 승리!' };
        bumpSeq(s);
        return okState(s);
      }
      s.turnSeat = (seat + 1) % s.n;
      s.lastEvent = { type: 'move', seat: seat, msg: (s.players[seat].name || ('P' + (seat + 1))) + '님이 (' + (tr + 1) + ',' + (tc + 1) + ')로 이동' };
      qdLimit(s);
      bumpSeq(s);
      return okState(s);
    }
    if (type === 'wall') {
      var ori = String(action.ori || action.dir || action.orientation || '').toLowerCase();
      if (ori === 'v' || ori === 'vertical' || ori === '세로') ori = 'v';
      else if (ori === 'h' || ori === 'horizontal' || ori === '가로') ori = 'h';
      else return { ok: false, error: 'bad_ori', state: state };
      var wr = num(action.r, num(action.row, -1));
      var wc = num(action.c, num(action.col, -1));
      if (!(s.wallsLeft[seat] > 0)) return { ok: false, error: 'no_walls', state: state };
      var why = qdWallOk(s, ori, wr, wc);
      if (why !== '') return { ok: false, error: why, state: state };
      if (ori === 'h') s.hWalls[wr * (S - 1) + wc] = 1; else s.vWalls[wr * (S - 1) + wc] = 1;
      s.wallsLeft[seat] -= 1;
      s.turnCount = num(s.turnCount, 0) + 1;
      s.turnSeat = (seat + 1) % s.n;
      s.lastEvent = { type: 'wall', seat: seat, msg: (s.players[seat].name || ('P' + (seat + 1))) + '님이 ' + (ori === 'h' ? '가로' : '세로') + '벽을 (' + (wr + 1) + ',' + (wc + 1) + ')에 설치' };
      qdLimit(s);
      bumpSeq(s);
      return okState(s);
    }
    if (type === 'pass') {
      /* 합법 이동이 하나도 없을 때만 통과 허용(코너에 갇힌 예외 상황) */
      if (qdMoves(s, seat).length > 0) return { ok: false, error: 'must_move', state: state };
      s.turnCount = num(s.turnCount, 0) + 1;
      s.turnSeat = (seat + 1) % s.n;
      s.lastEvent = { type: 'pass', seat: seat, msg: (s.players[seat].name || ('P' + (seat + 1))) + '님 이동 불가 — 턴 넘김' };
      qdLimit(s);
      bumpSeq(s);
      return okState(s);
    }
    return badAction(state);
  }

  function qdProject(state, seat) {
    if (!state || typeof state !== 'object') return state;
    var v = clone(state);
    v.viewer = seat;
    v.turnSeat = state.turnSeat;
    v.myTurn = (seat === state.turnSeat);
    v.sides = [];
    for (var i = 0; i < state.n; i++) v.sides.push(qdSide(i, state.n));
    v.mySide = (seat >= 0 && seat < state.n) ? qdSide(seat, state.n) : -1;
    v.myWallsLeft = (seat >= 0 && seat < state.n) ? state.wallsLeft[seat] : 0;
    return v;
  }

  function qdNormalize(st) {
    if (!st || typeof st !== 'object') return null;
    var s = clone(st);
    s.v = VERSION; s.key = 'quoridor';
    s.gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
    var S = s.gameMode === 'classic' ? 9 : 7;
    s.size = S;
    var W = S - 1;
    var pl = toArr(s.players).map(function (p) {
      p = (p && typeof p === 'object') ? p : {};
      return { name: String(p.name == null ? '플레이어' : p.name), bot: !!p.bot };
    });
    if (pl.length < 2) { for (var a = pl.length; a < 2; a++) pl.push({ name: '플레이어' + (a + 1), bot: false }); }
    if (pl.length > 4) pl = pl.slice(0, 4);
    s.players = pl;
    s.n = pl.length;
    var n = s.n;
    s.pos = seatArr(s.pos, n, function (i, v) {
      var arr = toArr(v);
      var rr = clampInt(arr[0], 0, S - 1, qdStartPos(qdSide(i, n), S)[0]);
      var cc = clampInt(arr[1], 0, S - 1, qdStartPos(qdSide(i, n), S)[1]);
      return [rr, cc];
    });
    s.hWalls = fixedArr(s.hWalls, W * W, function (i, v) { return v ? 1 : 0; });
    s.vWalls = fixedArr(s.vWalls, W * W, function (i, v) { return v ? 1 : 0; });
    s.wallsLeft = seatArr(s.wallsLeft, n, function (i, v) { return clampInt(v, 0, 99, qdWallStock(s.gameMode)); });
    s.turnSeat = clampInt(s.turnSeat, 0, n - 1, 0);
    s.phase = (s.phase === 'over') ? 'over' : 'play';
    s.turnCount = Math.max(0, num(s.turnCount, 0));
    s.maxTurns = Math.max(1, num(s.maxTurns, 400));
    s.seq = Math.max(0, num(s.seq, 0));
    s.winner = clampInt(s.winner, -1, n - 1, -1);
    s.tied = toArr(s.tied).map(function (x) { return clampInt(x, 0, n - 1, 0); });
    var le = (s.lastEvent && typeof s.lastEvent === 'object') ? s.lastEvent : {};
    s.lastEvent = { type: String(le.type == null ? '' : le.type), seat: num(le.seat, -1), msg: String(le.msg == null ? '' : le.msg) };
    s.botSkill = clampSkill(s.botSkill, 0.7);
    return s;
  }

  function qdBot(state, seat, rng) {
    var r = rng || Math.random;
    if (!state || state.phase === 'over') return null;
    seat = Number(seat);
    if (seat !== state.turnSeat) return null;
    var s = state, S = s.size, n = s.n;
    var side = qdSide(seat, n);
    var moves = qdMoves(s, seat);
    var i;
    /* 1) 즉시 승리 이동 */
    for (i = 0; i < moves.length; i++) {
      if (qdGoalReached(side, S, moves[i].r, moves[i].c)) return { type: 'move', r: moves[i].r, c: moves[i].c };
    }
    if (!moves.length) return { type: 'pass' };
    var myDist = qdDist(s, seat);
    var bestDist = 1e9, cand = [], near = [];
    for (i = 0; i < moves.length; i++) {
      var d = qdDistFrom(s, moves[i].r, moves[i].c, side);
      if (d <= bestDist + 1) near.push(moves[i]);
      if (d < bestDist) { bestDist = d; cand = [moves[i]]; }
      else if (d === bestDist) cand.push(moves[i]);
    }
    /* 가끔 한 칸 돌아가는 길(우회)을 섞어 벽이 의미를 갖게 한다 */
    var pool = (r() < 0.12 && near.length > cand.length) ? near : cand;
    var bestMove = pool[pickIdx(r, pool.length)];

    /* 2) 벽 후보 탐색 — 상대를 더 막고 내 길은 해치지 않는 벽 */
    if (s.wallsLeft[seat] > 0 && r() < 0.5) {
      var before = [];
      for (i = 0; i < n; i++) before.push(qdDist(s, i));
      var bestW = null, bestGain = 0;
      for (var oriI = 0; oriI < 2; oriI++) {
        var ori = oriI ? 'v' : 'h';
        for (var wr = 0; wr < S - 1; wr++) {
          for (var wc = 0; wc < S - 1; wc++) {
            if (qdWallOk(s, ori, wr, wc) !== '') continue;
            var wIdx = wr * (S - 1) + wc;
            if (ori === 'h') s.hWalls[wIdx] = 1; else s.vWalls[wIdx] = 1;
            var myAfter = qdDist(s, seat);
            var oppGain = 0;
            for (i = 0; i < n; i++) {
              if (i === seat) continue;
              var da = qdDist(s, i);
              if (da < 0) da = 999;
              var g = da - before[i];
              if (g > oppGain) oppGain = g;
            }
            if (ori === 'h') s.hWalls[wIdx] = 0; else s.vWalls[wIdx] = 0;
            if (myAfter < 0) continue;
            var cost = myAfter - myDist;
            if (cost > 0) continue;                 /* 내 최단 경로를 늘리는 벽은 금지 */
            var gain = oppGain - cost * 3;
            if (gain > bestGain) { bestGain = gain; bestW = { ori: ori, r: wr, c: wc }; }
          }
        }
      }
      if (bestW && bestGain >= 2) return { type: 'wall', ori: bestW.ori, r: bestW.r, c: bestW.c };
    }
    return { type: 'move', r: bestMove.r, c: bestMove.c };
  }

  var PLUGIN_QD = buildPlugin(QD_META, {
    createState: qdCreate, applyAction: qdApply, projectForPlayer: qdProject,
    normalize: qdNormalize, nextBotAction: qdBot
  });

  /* =====================================================================
     2) CANTSTOP — 🎲 등반 주사위 (2~4인)
        · 주사위 4개를 굴려 2쌍의 합(2~12) 3가지 조합 중 하나를 고른다.
        · 합이 가리키는 등반 트랙(2~12열)에 러너를 최대 3개까지 올려 둔다.
        · 계속 굴리다(roll) 버스트가 나면 이번 턴의 임시 진전(runners)을 전부 잃는다.
        · 캠프 고정(stop)을 하면 러너 위치가 영구 진전(progress)으로 남는다.
        · 트랙 끝까지 오르면 그 열을 차지(claimed)하고 다른 사람은 못 오른다.
        · ⚡ speed: 2트랙 완주 승리(간이 보드)   /   👑 classic: 3트랙 완주 승리
     ===================================================================== */
  var CS_META = {
    key: 'cantstop', name: '등반 주사위', emoji: '🎲',
    genre: 'dice', genreName: '주사위 푸시 유어 럭',
    min: 2, max: 4, minP: 2, maxP: 4, bots: true, botTarget: 4, minutes: 12, isNew: true,
    desc: '주사위 2쌍의 합으로 등반 트랙을 오르고, 버스트 전에 멈춰 영구 진전을 쟁취하는 주사위 게임',
    intro: '주사위 4개를 굴려 2쌍의 합(2~12)을 만들고 3개의 조합 중 하나를 고릅니다. 러너는 최대 3개 — 계속 굴리면 더 오를 수 있지만, 둘 다 못 올리면 이번 턴의 진전을 전부 잃어요! 캠프를 고정(stop)하면 진전이 영구히 남습니다. 트랙 끝까지 오르면 그 열을 차지하고, 스피드전은 2트랙·클래식은 3트랙을 먼저 완주하면 승리!',
    tags: ['캔트스탑', '주사위', '푸시유어럭', '등반', '2인', '4인', 'cantstop'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '간이 보드 · 2트랙 완주' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '표준 보드 · 3트랙 완주' }
    }
  };
  function csHeights(mode) {
    if (mode === 'classic') return [0, 0, 3, 4, 5, 6, 7, 8, 7, 6, 5, 4, 3];
    return [0, 0, 2, 2, 3, 3, 4, 5, 4, 3, 3, 2, 2];
  }
  function csTargetTracks(mode) { return mode === 'classic' ? 3 : 2; }
  function csMaxTurns(mode) { return mode === 'classic' ? 44 : 26; }

  /* 조합 1개 적용 시뮬레이션(순수 함수) — 러너·차지·진전·획득량을 돌려준다 */
  function csSim(s, seat, pr) {
    var heights = csHeights(s.gameMode);
    var runs = s.runners.map(function (x) { return { c: x.c, pos: x.pos }; });
    var claimed = s.claimed.slice();
    var prog = s.progress[seat].slice();
    var gained = 0, claimedNow = 0;
    for (var i = 0; i < pr.length; i++) {
      var c = num(pr[i], -1);
      if (c < 2 || c > 12) continue;
      if (claimed[c] !== -1) continue;
      var ri = -1;
      for (var j = 0; j < runs.length; j++) if (runs[j].c === c) { ri = j; break; }
      if (ri < 0) {
        if (runs.length >= 3) continue;
        runs.push({ c: c, pos: prog[c] + 1 });
        ri = runs.length - 1;
      } else {
        runs[ri].pos = runs[ri].pos + 1;
      }
      gained++;
      if (runs[ri].pos >= heights[c]) {
        claimed[c] = seat;
        prog[c] = heights[c];
        claimedNow++;
        runs.splice(ri, 1);
      }
    }
    return { runners: runs, claimed: claimed, prog: prog, gained: gained, claimedNow: claimedNow };
  }
  function csClaimedCount(s, seat) {
    var k = 0;
    for (var c = 2; c <= 12; c++) if (s.claimed[c] === seat) k++;
    return k;
  }
  function csTotal(s, seat) {
    var t = 0;
    for (var c = 2; c <= 12; c++) t += num(s.progress[seat][c], 0);
    return t;
  }
  function csFinalize(s) {
    var best = -1, tops = [];
    var totals = [];
    for (var i = 0; i < s.n; i++) {
      var t = csTotal(s, i);
      totals.push(t);
      if (t > best) { best = t; tops = [i]; }
      else if (t === best) tops.push(i);
    }
    s.phase = 'over';
    if (tops.length === 1) { s.winner = tops[0]; s.tied = []; }
    else { s.winner = -1; s.tied = tops; }
    s.lastEvent = { type: 'over', seat: -1, msg: '턴 제한 도달 — 진전 합계 ' + best + '로 ' + (tops.length === 1 ? ((s.players[tops[0]].name || 'P' + (tops[0] + 1)) + '님 승리!') : '무승부!') };
  }
  /* 턴 종료 — 러너 초기화, 다음 좌석, 턴 제한 검사 */
  function csEndTurn(s) {
    s.runners = [];
    s.turnGain = 0;
    s.turnCount = num(s.turnCount, 0) + 1;
    s.dice = [0, 0, 0, 0];
    s.pairings = [[0, 0], [0, 0], [0, 0]];
    if (s.turnCount >= s.maxTurns) { csFinalize(s); return; }
    s.turnSeat = (s.turnSeat + 1) % s.n;
    s.phase = 'roll';
  }

  function csCreate(players, setup, rng) {
    setup = setup || {};
    var gameMode = modeOf(setup);
    var ro = roster(players, setup, CS_META.min, CS_META.max);
    var n = ro.n;
    var playersArr = [];
    for (var i = 0; i < n; i++) playersArr.push({ name: ro.names[i], bot: !!ro.bots[i] });
    var progress = [];
    for (i = 0; i < n; i++) progress.push(fill(13, 0));
    return {
      v: VERSION, key: 'cantstop', gameMode: gameMode, n: n,
      players: playersArr,
      claimed: fill(13, -1),
      progress: progress,
      runners: [],
      turnSeat: 0,
      phase: 'roll',
      dice: [0, 0, 0, 0],
      pairings: [[0, 0], [0, 0], [0, 0]],
      turnGain: 0,
      turnCount: 0, maxTurns: csMaxTurns(gameMode),
      targetTracks: csTargetTracks(gameMode),
      seq: 0, winner: -1, tied: [],
      lastEvent: { type: 'start', seat: -1, msg: '등반 주사위 시작! 주사위를 굴려 트랙을 올라가세요.' },
      botSkill: clampSkill(setup.botSkill, 0.7)
    };
  }

  function csApply(state, seat, action, rng) {
    var r = rng || Math.random;
    if (!state || typeof state !== 'object') return { ok: false, error: 'bad_state' };
    if (!action || typeof action !== 'object') return badAction(state);
    if (state.phase === 'over') return { ok: false, error: 'game_over', state: state };
    var s = clone(state);
    seat = Number(seat);
    if (!(seat >= 0 && seat < s.n)) return { ok: false, error: 'bad_seat', state: state };
    if (seat !== s.turnSeat) return { ok: false, error: 'not_your_turn', state: state };
    var type = action.type || action.act || '';

    if (s.phase === 'roll') {
      if (type === 'roll') {
        var dice = [];
        for (var i = 0; i < 4; i++) { var d = 1 + Math.floor(r() * 6); if (d < 1) d = 1; if (d > 6) d = 6; dice.push(d); }
        s.dice = dice;
        s.pairings = [[dice[0] + dice[1], dice[2] + dice[3]], [dice[0] + dice[2], dice[1] + dice[3]], [dice[0] + dice[3], dice[1] + dice[2]]];
        var any = false;
        for (i = 0; i < 3; i++) if (csSim(s, seat, s.pairings[i]).gained > 0) any = true;
        if (!any) {
          /* 버스트 — 임시 진전 전부 잃음 */
          s.turnGain = 0;
          var nameB = s.players[seat].name || ('P' + (seat + 1));
          csEndTurn(s);
          if (s.phase !== 'over') s.lastEvent = { type: 'bust', seat: seat, msg: nameB + '님 버스트! 주사위 ' + dice.join('·') + ' — 이번 턴 진전을 잃었어요.' };
          bumpSeq(s);
          return okState(s);
        }
        s.phase = 'pick';
        s.lastEvent = { type: 'roll', seat: seat, msg: (s.players[seat].name || ('P' + (seat + 1))) + '님 주사위 ' + dice.join('·') + ' — 조합을 고르세요.' };
        bumpSeq(s);
        return okState(s);
      }
      if (type === 'stop') {
        if (!s.runners.length) return { ok: false, error: 'no_runners', state: state };
        for (var a = 0; a < s.runners.length; a++) s.progress[seat][s.runners[a].c] = s.runners[a].pos;
        s.lastEvent = { type: 'stop', seat: seat, msg: (s.players[seat].name || ('P' + (seat + 1))) + '님이 캠프 고정 — 진전을 지켰어요.' };
        csEndTurn(s);
        bumpSeq(s);
        return okState(s);
      }
      return badAction(state);
    }

    if (s.phase === 'pick') {
      if (type === 'pick') {
        var idx = num(action.idx, num(action.pairing, -1));
        if (!(idx >= 0 && idx < 3)) return { ok: false, error: 'bad_idx', state: state };
        var sim = csSim(s, seat, s.pairings[idx]);
        if (sim.gained <= 0) return { ok: false, error: 'not_playable', state: state };
        s.runners = sim.runners;
        s.claimed = sim.claimed;
        s.progress[seat] = sim.prog;
        s.turnGain = num(s.turnGain, 0) + sim.gained;
        bumpSeq(s);
        if (csClaimedCount(s, seat) >= s.targetTracks) {
          s.phase = 'over'; s.winner = seat; s.tied = [];
          s.lastEvent = { type: 'win', seat: seat, msg: (s.players[seat].name || ('P' + (seat + 1))) + '님이 ' + s.targetTracks + '트랙 완주로 승리!' };
          return okState(s);
        }
        if (action.stop === true) {
          for (var rj = 0; rj < s.runners.length; rj++) s.progress[seat][s.runners[rj].c] = s.runners[rj].pos;
          s.lastEvent = { type: 'stop', seat: seat, msg: (s.players[seat].name || ('P' + (seat + 1))) + '님이 캠프 고정 — 진전을 지켰어요.' };
          csEndTurn(s);
          return okState(s);
        }
        s.phase = 'roll';
        s.lastEvent = { type: 'pick', seat: seat, msg: '합 ' + s.pairings[idx].join('·') + ' — 더 굴리거나 캠프를 고정하세요.' };
        return okState(s);
      }
      return badAction(state);
    }
    return { ok: false, error: 'bad_phase', state: state };
  }

  function csProject(state, seat) {
    if (!state || typeof state !== 'object') return state;
    var v = clone(state);
    v.viewer = seat;
    v.myTurn = (seat === state.turnSeat);
    v.heights = csHeights(state.gameMode);
    v.phaseAction = state.phase === 'pick' ? 'pick' : (state.phase === 'roll' ? (state.runners.length ? 'roll_or_stop' : 'roll') : 'over');
    return v;
  }

  function csNormalize(st) {
    if (!st || typeof st !== 'object') return null;
    var s = clone(st);
    s.v = VERSION; s.key = 'cantstop';
    s.gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
    var pl = toArr(s.players).map(function (p) {
      p = (p && typeof p === 'object') ? p : {};
      return { name: String(p.name == null ? '플레이어' : p.name), bot: !!p.bot };
    });
    if (pl.length < 2) { for (var a = pl.length; a < 2; a++) pl.push({ name: '플레이어' + (a + 1), bot: false }); }
    if (pl.length > 4) pl = pl.slice(0, 4);
    s.players = pl;
    s.n = pl.length;
    var n = s.n;
    s.claimed = fixedArr(s.claimed, 13, function (i, v) { return clampInt(v, -1, n - 1, -1); });
    s.progress = seatArr(s.progress, n, function (i, row) {
      return fixedArr(row, 13, function (j, v) { return clampInt(v, 0, 13, 0); });
    });
    s.runners = toArr(s.runners).slice(0, 3).map(function (x) {
      x = (x && typeof x === 'object') ? x : {};
      return { c: clampInt(x.c, 2, 12, 7), pos: clampInt(x.pos, 0, 13, 0) };
    });
    s.turnSeat = clampInt(s.turnSeat, 0, n - 1, 0);
    s.phase = (s.phase === 'pick' || s.phase === 'over') ? s.phase : 'roll';
    s.dice = fixedArr(s.dice, 4, function (i, v) { return clampInt(v, 0, 6, 0); });
    s.pairings = fixedArr(s.pairings, 3, function (i, v) {
      var a = toArr(v);
      return [clampInt(a[0], 0, 12, 0), clampInt(a[1], 0, 12, 0)];
    });
    s.turnGain = Math.max(0, num(s.turnGain, 0));
    s.turnCount = Math.max(0, num(s.turnCount, 0));
    s.maxTurns = Math.max(1, num(s.maxTurns, csMaxTurns(s.gameMode)));
    s.targetTracks = csTargetTracks(s.gameMode);
    s.seq = Math.max(0, num(s.seq, 0));
    s.winner = clampInt(s.winner, -1, n - 1, -1);
    s.tied = toArr(s.tied).map(function (x) { return clampInt(x, 0, n - 1, 0); });
    var le = (s.lastEvent && typeof s.lastEvent === 'object') ? s.lastEvent : {};
    s.lastEvent = { type: String(le.type == null ? '' : le.type), seat: num(le.seat, -1), msg: String(le.msg == null ? '' : le.msg) };
    s.botSkill = clampSkill(s.botSkill, 0.7);
    return s;
  }

  function csBot(state, seat, rng) {
    if (!state || state.phase === 'over') return null;
    seat = Number(seat);
    if (seat !== state.turnSeat) return null;
    var s = state;
    if (s.phase === 'roll') {
      if (!s.runners || !s.runners.length) return { type: 'roll' };
      if (num(s.turnGain, 0) >= 2) return { type: 'stop' };
      return { type: 'roll' };
    }
    if (s.phase === 'pick') {
      var best = -1, bestVal = -1e9;
      for (var i = 0; i < 3; i++) {
        var pr = (s.pairings && s.pairings[i]) || [0, 0];
        var sim = csSim(s, seat, pr);
        if (sim.gained <= 0) continue;
        var val = sim.gained * 10 + sim.claimedNow * 30 - sim.runners.length * 0.1;
        if (val > bestVal) { bestVal = val; best = i; }
      }
      if (best < 0) return { type: 'stop' };
      return { type: 'pick', idx: best };
    }
    return null;
  }

  var PLUGIN_CS = buildPlugin(CS_META, {
    createState: csCreate, applyAction: csApply, projectForPlayer: csProject,
    normalize: csNormalize, nextBotAction: csBot
  });

  /* =====================================================================
     3) POINTSALAD — 🥗 채소 시장 (2~6인)
        · 카드 한 장의 앞면은 채소, 뒷면은 점수 조건. 시장 2×3(6칸)은 채소 면,
          점수 줄 3칸은 점수 조건 면으로 펼쳐져 있다(반대 면은 아무도 모른다).
        · 내 턴 행동: ① 시장에서 채소 카드 2장 가져오기  ② 점수 줄에서 점수 카드 1장 가져오기
        · 무료 행동: 내 점수 카드 1장을 뒤집어 채소로 바꾸기(턴당 1회, 턴은 안 넘어감)
        · 카드가 모두 떨어지면(덱·시장·점수 줄 모두 빔) 내 점수 조건으로 점수를 계산해 최고점 승리.
        · ⚡ speed: 소형 덱(36장)   /   👑 classic: 표준 덱(108장)
     ===================================================================== */
  var PS_META = {
    key: 'pointsalad', name: '채소 시장', emoji: '🥗',
    genre: 'draft', genreName: '카드 드래프트',
    min: 2, max: 6, minP: 2, maxP: 6, bots: true, botTarget: 4, minutes: 10, isNew: true,
    desc: '채소 카드 2장 또는 점수 조건 카드 1장을 고르고, 점수 카드 뒤집기로 채소를 챙기는 드래프트 게임',
    intro: '시장에는 채소 면이 보이는 카드 6장, 점수 줄에는 점수 조건이 보이는 카드 3장이 놓입니다. 내 턴에는 채소 2장을 가져오거나 점수 카드 1장을 가져오고, 한 번은 공짜로 내 점수 카드를 뒤집어 채소로 바꿀 수 있어요. 모든 카드가 소진되면 내 점수 조건 카드들로 점수를 매겨 최고점이 승리!',
    tags: ['포인트샐러드', '채소', '드래프트', '세트수집', '2인', '6인', 'pointsalad'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '소형 덱 36장' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '표준 덱 108장' }
    }
  };
  var PS_VEG = [
    { id: 0, name: '토마토', emoji: '🍅' },
    { id: 1, name: '양상추', emoji: '🥬' },
    { id: 2, name: '양파', emoji: '🧅' },
    { id: 3, name: '당근', emoji: '🥕' },
    { id: 4, name: '고추', emoji: '🌶️' },
    { id: 5, name: '양배추', emoji: '🥦' }
  ];
  var PS_CONDS = [
    { id: 0, kind: 'per', v: [0], n: 0, pts: 2, text: '토마토 1개당 +2점' },
    { id: 1, kind: 'per', v: [1], n: 0, pts: 2, text: '양상추 1개당 +2점' },
    { id: 2, kind: 'per', v: [2], n: 0, pts: 3, text: '양파 1개당 +3점' },
    { id: 3, kind: 'per', v: [3], n: 0, pts: 2, text: '당근 1개당 +2점' },
    { id: 4, kind: 'per', v: [4], n: 0, pts: 3, text: '고추 1개당 +3점' },
    { id: 5, kind: 'per', v: [5], n: 0, pts: 2, text: '양배추 1개당 +2점' },
    { id: 6, kind: 'pair', v: [0, 1], n: 0, pts: 4, text: '토마토+양상추 한 쌍당 +4점' },
    { id: 7, kind: 'pair', v: [2, 3], n: 0, pts: 4, text: '양파+당근 한 쌍당 +4점' },
    { id: 8, kind: 'pair', v: [4, 5], n: 0, pts: 5, text: '고추+양배추 한 쌍당 +5점' },
    { id: 9, kind: 'trio', v: [0, 2, 4], n: 0, pts: 7, text: '토마토·양파·고추 한 세트당 +7점' },
    { id: 10, kind: 'trio', v: [1, 3, 5], n: 0, pts: 7, text: '양상추·당근·양배추 한 세트당 +7점' },
    { id: 11, kind: 'pen', v: [4], n: 0, pts: 2, text: '고추 1개당 −2점' },
    { id: 12, kind: 'pen', v: [2], n: 0, pts: 2, text: '양파 1개당 −2점' },
    { id: 13, kind: 'empty', v: [4], n: 0, pts: 6, text: '고추가 없으면 +6점' },
    { id: 14, kind: 'empty', v: [2], n: 0, pts: 5, text: '양파가 없으면 +5점' },
    { id: 15, kind: 'unique', v: [], n: 0, pts: 2, text: '가진 채소 종류 1가지당 +2점' },
    { id: 16, kind: 'thresh', v: [0], n: 3, pts: 6, text: '토마토 3개 이상이면 +6점' },
    { id: 17, kind: 'double', v: [3], n: 2, pts: 3, text: '당근 2개마다 +3점' }
  ];
  /* 카드 id → {v:채소, c:점수조건}. classic 108장(6×18), speed 36장(6×6) */
  var PS_CARD_CLASSIC = (function () {
    var a = [];
    for (var id = 0; id < 108; id++) a.push({ v: id % 6, c: Math.floor(id / 6) % 18 });
    return a;
  })();
  var PS_CARD_SPEED = (function () {
    var conds = [0, 3, 6, 9, 12, 15];
    var a = [];
    for (var id = 0; id < 36; id++) a.push({ v: id % 6, c: conds[Math.floor(id / 6)] });
    return a;
  })();
  function psCardDef(gameMode, id) {
    var a = gameMode === 'classic' ? PS_CARD_CLASSIC : PS_CARD_SPEED;
    var c = a[Number(id)];
    return c || a[0];
  }
  function psCondPoints(condId, veg) {
    var c = PS_CONDS[condId];
    if (!c) return 0;
    var k = veg || [];
    var g = function (i) { return num(k[i], 0); };
    if (c.kind === 'per') return c.pts * g(c.v[0]);
    if (c.kind === 'pair') return c.pts * Math.min(g(c.v[0]), g(c.v[1]));
    if (c.kind === 'trio') return c.pts * Math.min(g(c.v[0]), g(c.v[1]), g(c.v[2]));
    if (c.kind === 'pen') return -c.pts * g(c.v[0]);
    if (c.kind === 'empty') return g(c.v[0]) === 0 ? c.pts : 0;
    if (c.kind === 'unique') { var kinds = 0; for (var i = 0; i < 6; i++) if (g(i) > 0) kinds++; return c.pts * kinds; }
    if (c.kind === 'thresh') return g(c.v[0]) >= c.n ? c.pts : 0;
    if (c.kind === 'double') return c.pts * Math.floor(g(c.v[0]) / c.n);
    return 0;
  }
  function psScoreOf(gameMode, veg, cardIds) {
    var t = 0;
    for (var i = 0; i < cardIds.length; i++) t += psCondPoints(psCardDef(gameMode, cardIds[i]).c, veg);
    return t;
  }
  function psFinalize(s) {
    var best = -1e9, tops = [];
    for (var i = 0; i < s.n; i++) {
      var sc = psScoreOf(s.gameMode, s.veg[i], s.scores[i]);
      s.players[i].score = sc;
      if (sc > best) { best = sc; tops = [i]; }
      else if (sc === best) tops.push(i);
    }
    s.phase = 'over';
    if (tops.length === 1) { s.winner = tops[0]; s.tied = []; }
    else { s.winner = -1; s.tied = tops; }
    s.lastEvent = { type: 'over', seat: -1, msg: '시장 마감! 최고점 ' + best + '점 — ' + (tops.length === 1 ? ((s.players[tops[0]].name || ('P' + (tops[0] + 1))) + '님 승리!') : '동점 무승부!') };
  }
  function psCheckEnd(s) {
    if ((s.deck.length === 0 && s.market.length === 0 && s.scoreRow.length === 0) || s.turnCount >= s.maxTurns) psFinalize(s);
  }

  function psCreate(players, setup, rng) {
    var r = rng || Math.random;
    setup = setup || {};
    var gameMode = modeOf(setup);
    var ro = roster(players, setup, PS_META.min, PS_META.max);
    var n = ro.n;
    var playersArr = [];
    for (var i = 0; i < n; i++) playersArr.push({ name: ro.names[i], bot: !!ro.bots[i], score: 0 });
    var total = gameMode === 'classic' ? 108 : 36;
    var deck = [];
    for (i = 0; i < total; i++) deck.push(i);
    shuffleArr(deck, r);
    var market = [], scoreRow = [];
    for (i = 0; i < 6; i++) if (deck.length) market.push(deck.pop());
    for (i = 0; i < 3; i++) if (deck.length) scoreRow.push(deck.pop());
    var veg = [], scores = [];
    for (i = 0; i < n; i++) { veg.push(fill(6, 0)); scores.push([]); }
    return {
      v: VERSION, key: 'pointsalad', gameMode: gameMode, n: n,
      players: playersArr,
      veg: veg,
      scores: scores,
      market: market,
      scoreRow: scoreRow,
      deck: deck,
      turnSeat: 0,
      phase: 'play',
      flipped: false,
      turnCount: 0, maxTurns: 150,
      seq: 0, winner: -1, tied: [],
      lastEvent: { type: 'start', seat: -1, msg: '채소 시장 개장! 채소 2장 또는 점수 카드 1장을 고르세요.' },
      botSkill: clampSkill(setup.botSkill, 0.7)
    };
  }

  function psApply(state, seat, action, rng) {
    if (!state || typeof state !== 'object') return { ok: false, error: 'bad_state' };
    if (!action || typeof action !== 'object') return badAction(state);
    if (state.phase === 'over') return { ok: false, error: 'game_over', state: state };
    var s = clone(state);
    seat = Number(seat);
    if (!(seat >= 0 && seat < s.n)) return { ok: false, error: 'bad_seat', state: state };
    if (seat !== s.turnSeat) return { ok: false, error: 'not_your_turn', state: state };
    var type = action.type || action.act || '';
    var g = s.gameMode;
    var i;
    var pname = s.players[seat].name || ('P' + (seat + 1));

    if (type === 'flip') {
      if (s.flipped) return { ok: false, error: 'flip_used', state: state };
      var fi = num(action.idx, num(action.card, -1));
      if (!(fi >= 0 && fi < s.scores[seat].length)) return { ok: false, error: 'bad_idx', state: state };
      var fcid = s.scores[seat].splice(fi, 1)[0];
      var fdef = psCardDef(g, fcid);
      s.veg[seat][fdef.v] += 1;
      s.flipped = true;
      s.lastEvent = { type: 'flip', seat: seat, msg: pname + '님이 점수 카드를 뒤집어 ' + PS_VEG[fdef.v].name + '로 바꿨어요.' };
      bumpSeq(s);
      return okState(s);
    }

    if (type === 'takeVeg' || type === 'veg' || type === 'take2') {
      var picksIn = action.picks != null ? action.picks : (action.pick != null ? [action.pick] : null);
      if (!Array.isArray(picksIn)) return badAction(state);
      var need = Math.min(2, s.market.length);
      if (need === 0) return { ok: false, error: 'market_empty', state: state };
      var idxs = [];
      for (i = 0; i < picksIn.length; i++) {
        var ci = num(picksIn[i], -1);
        if (!(ci >= 0 && ci < s.market.length)) return { ok: false, error: 'bad_pick', state: state };
        if (idxs.indexOf(ci) >= 0) return { ok: false, error: 'dup_pick', state: state };
        idxs.push(ci);
      }
      if (idxs.length !== need) return { ok: false, error: 'need_picks_' + need, state: state };
      idxs.sort(function (a, b) { return b - a; });
      for (i = 0; i < idxs.length; i++) {
        var cid = s.market.splice(idxs[i], 1)[0];
        s.veg[seat][psCardDef(g, cid).v] += 1;
      }
      while (s.market.length < 6 && s.deck.length) s.market.push(s.deck.pop());
      s.flipped = false;
      s.turnSeat = (seat + 1) % s.n;
      s.turnCount = num(s.turnCount, 0) + 1;
      s.lastEvent = { type: 'takeVeg', seat: seat, msg: pname + '님이 시장에서 채소 ' + idxs.length + '장을 가져왔어요.' };
      bumpSeq(s);
      psCheckEnd(s);
      return okState(s);
    }

    if (type === 'takeScore' || type === 'score') {
      var si = num(action.idx, num(action.card, -1));
      if (!(si >= 0 && si < s.scoreRow.length)) return { ok: false, error: 'bad_idx', state: state };
      var scid = s.scoreRow.splice(si, 1)[0];
      s.scores[seat].push(scid);
      while (s.scoreRow.length < 3 && s.deck.length) s.scoreRow.push(s.deck.pop());
      s.flipped = false;
      s.turnSeat = (seat + 1) % s.n;
      s.turnCount = num(s.turnCount, 0) + 1;
      s.lastEvent = { type: 'takeScore', seat: seat, msg: pname + '님이 점수 카드를 가져왔어요.' };
      bumpSeq(s);
      psCheckEnd(s);
      return okState(s);
    }
    return badAction(state);
  }

  function psProject(state, seat) {
    if (!state || typeof state !== 'object') return state;
    var g = state.gameMode;
    var v = clone(state);
    v.viewer = seat;
    v.myTurn = (seat === state.turnSeat);
    v.deckCount = state.deck.length;
    v.deck = [];
    v.market = state.market.map(function (id) {
      var vv = psCardDef(g, id).v;
      return { v: vv, veggie: PS_VEG[vv].name, emoji: PS_VEG[vv].emoji };
    });
    v.scoreRow = state.scoreRow.map(function (id) {
      var c = psCardDef(g, id).c;
      return { c: c, text: PS_CONDS[c].text };
    });
    v.scores = state.scores.map(function (arr) {
      return arr.map(function (id) { var c = psCardDef(g, id).c; return { c: c, text: PS_CONDS[c].text }; });
    });
    v.scoreCount = state.scores.map(function (arr) { return arr.length; });
    v.canFlip = !state.flipped && seat >= 0 && seat < state.n && state.turnSeat === seat && !!(state.scores[seat] && state.scores[seat].length);
    v.needPicks = Math.min(2, state.market.length);
    v.liveScores = [];
    for (var i = 0; i < state.n; i++) v.liveScores.push(psScoreOf(g, state.veg[i], state.scores[i]));
    return v;
  }

  function psNormalize(st) {
    if (!st || typeof st !== 'object') return null;
    var s = clone(st);
    s.v = VERSION; s.key = 'pointsalad';
    s.gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
    var pl = toArr(s.players).map(function (p) {
      p = (p && typeof p === 'object') ? p : {};
      return { name: String(p.name == null ? '플레이어' : p.name), bot: !!p.bot, score: num(p.score, 0) };
    });
    if (pl.length < 2) { for (var a = pl.length; a < 2; a++) pl.push({ name: '플레이어' + (a + 1), bot: false, score: 0 }); }
    if (pl.length > 6) pl = pl.slice(0, 6);
    s.players = pl;
    s.n = pl.length;
    var n = s.n;
    var total = s.gameMode === 'classic' ? 108 : 36;
    var clampId = function (x) { return clampInt(x, 0, total - 1, 0); };
    s.veg = seatArr(s.veg, n, function (i, row) {
      return fixedArr(row, 6, function (j, v) { return clampInt(v, 0, 99, 0); });
    });
    s.scores = seatArr(s.scores, n, function (i, row) {
      return toArr(row).map(clampId);
    });
    s.market = toArr(s.market).map(clampId);
    s.scoreRow = toArr(s.scoreRow).map(clampId);
    s.deck = toArr(s.deck).map(clampId);
    s.turnSeat = clampInt(s.turnSeat, 0, n - 1, 0);
    s.phase = (s.phase === 'over') ? 'over' : 'play';
    s.flipped = !!s.flipped;
    s.turnCount = Math.max(0, num(s.turnCount, 0));
    s.maxTurns = Math.max(1, num(s.maxTurns, 150));
    s.seq = Math.max(0, num(s.seq, 0));
    s.winner = clampInt(s.winner, -1, n - 1, -1);
    s.tied = toArr(s.tied).map(function (x) { return clampInt(x, 0, n - 1, 0); });
    var le = (s.lastEvent && typeof s.lastEvent === 'object') ? s.lastEvent : {};
    s.lastEvent = { type: String(le.type == null ? '' : le.type), seat: num(le.seat, -1), msg: String(le.msg == null ? '' : le.msg) };
    s.botSkill = clampSkill(s.botSkill, 0.7);
    return s;
  }

  function psBot(state, seat, rng) {
    if (!state || state.phase !== 'play') return null;
    seat = Number(seat);
    if (seat !== state.turnSeat) return null;
    var s = state, g = s.gameMode;
    var base = psScoreOf(g, s.veg[seat], s.scores[seat]);
    var i;
    /* 무료 뒤집기 — 지금 점수가 오르는 카드가 있으면 먼저 뒤집는다 */
    if (!s.flipped && s.scores[seat].length > 0) {
      var bestFlip = -1, bestDelta = 0.0001;
      for (i = 0; i < s.scores[seat].length; i++) {
        var id = s.scores[seat][i];
        var nv = s.veg[seat].slice();
        nv[psCardDef(g, id).v] += 1;
        var ns = s.scores[seat].slice(0, i).concat(s.scores[seat].slice(i + 1));
        var delta = psScoreOf(g, nv, ns) - base;
        if (delta > bestDelta) { bestDelta = delta; bestFlip = i; }
      }
      if (bestFlip >= 0) return { type: 'flip', idx: bestFlip };
    }
    var bestAct = null, bestVal = -1e9;
    var m = s.market.length;
    var need = Math.min(2, m);
    if (need === 2) {
      for (var a = 0; a < m; a++) {
        for (var b = a + 1; b < m; b++) {
          var nv2 = s.veg[seat].slice();
          nv2[psCardDef(g, s.market[a]).v] += 1;
          nv2[psCardDef(g, s.market[b]).v] += 1;
          var val = psScoreOf(g, nv2, s.scores[seat]) - base;
          if (val > bestVal) { bestVal = val; bestAct = { type: 'takeVeg', picks: [a, b] }; }
        }
      }
    } else if (need === 1) {
      for (var a2 = 0; a2 < m; a2++) {
        var nv1 = s.veg[seat].slice();
        nv1[psCardDef(g, s.market[a2]).v] += 1;
        var val1 = psScoreOf(g, nv1, s.scores[seat]) - base;
        if (val1 > bestVal) { bestVal = val1; bestAct = { type: 'takeVeg', picks: [a2] }; }
      }
    }
    for (var c = 0; c < s.scoreRow.length; c++) {
      var cid = s.scoreRow[c];
      var valC = psScoreOf(g, s.veg[seat], s.scores[seat].concat([cid])) - base + 1.2;
      if (valC > bestVal) { bestVal = valC; bestAct = { type: 'takeScore', idx: c }; }
    }
    return bestAct;
  }

  var PLUGIN_PS = buildPlugin(PS_META, {
    createState: psCreate, applyAction: psApply, projectForPlayer: psProject,
    normalize: psNormalize, nextBotAction: psBot
  });

  /* =====================================================================
     4) GANGOFFOUR — 🃏 4색 서열 카드 (4인)
        · 덱 64장: 숫자 1~10 × 3색(초록<노랑<빨강) × 2장씩 = 60 + 멀티 1 + 피닉스 2 + 드래곤 1.
        · 카드 서열: 초록1<노랑1<빨강1<멀티1<초록2<…<빨강10<초록피닉스<노랑피닉스<드래곤.
        · 조합: 싱글 · 페어(같은 숫자 2장 또는 피닉스 2장) · 트리플 · 5장 족보
          (스트레이트 < 플러시 < 풀하우스 < 포카드 < 스트레이트 플러시) · 강(같은 숫자 4장 이상).
        · 강은 모든 조합을 이기고, 더 강한 강(장수 많음 → 서열 높음)으로만 막힌다.
        · 앞사람과 같거나 더 높은 조합으로만 플레이, 못 내면 패스. 모두 패스하면 마지막 플레이어가 새 트릭 리드.
        · 손을 먼저 털면 라운드 종료! 남은 장수로 벌점(1~7장 장당 3점, 8~10장 장당 6점, 11~13장 장당 9점, 14~15장 장당 12점, 16장 240점) 누적.
        · 첫 라운드: 멀티 1 보유자가 먼저 시작하며 첫 조합에 멀티 1을 반드시 포함한다.
        · ⚡ speed: 1라운드로 승부   /   👑 classic: 100점 도달 시 최소 벌점 승리
     ===================================================================== */
  var GF_META = {
    key: 'gangoffour', name: '4색 서열 카드', emoji: '🃏',
    genre: 'shedding', genreName: '카드 서열 배틀',
    min: 4, max: 4, minP: 4, maxP: 4, bots: true, botTarget: 4, minutes: 15, isNew: true,
    desc: '싱글·페어·5장 족보·강으로 서열을 겨루며 손을 먼저 터는 4인 카드 배틀',
    intro: '64장 덱을 4명이 16장씩 나눠 가지고, 앞사람의 조합보다 더 높은 같은 형태의 조합을 내거나 패스합니다. 싱글·페어·트리플·5장 족보(스트레이트·플러시·풀하우스·포카드·스트레이트 플러시)와 모든 조합을 이기는 강(같은 숫자 4장 이상)이 있어요. 손을 먼저 털면 라운드 종료, 남은 장수만큼 벌점이 쌓입니다. 스피드전은 1라운드, 클래식은 100점 도달 시 최소 벌점이 승리!',
    tags: ['갱오브포', '서열', '카드', '4인', '손털기', '조합', 'gangoffour'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '1라운드 단판 · 손 먼저 털기' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '벌점 100점 도달 시 최소 벌점 승리' }
    }
  };
  var GF_COLORS = ['초록', '노랑', '빨강'];
  var GF_MULTI_ID = 60;
  var GF_CARD = (function () {
    var a = [];
    for (var r = 1; r <= 10; r++) {
      for (var c = 0; c < 3; c++) {
        for (var k = 0; k < 2; k++) {
          a.push({ id: a.length, kind: 'num', rank: r, color: c, power: r * 4 + c, name: GF_COLORS[c] + ' ' + r });
        }
      }
    }
    a.push({ id: 60, kind: 'multi', rank: 1, color: -1, power: 7, name: '🌈 멀티 1' });
    a.push({ id: 61, kind: 'phoenix', rank: 0, color: 0, power: 43, name: '🔥 초록 피닉스' });
    a.push({ id: 62, kind: 'phoenix', rank: 0, color: 1, power: 44, name: '🔥 노랑 피닉스' });
    a.push({ id: 63, kind: 'dragon', rank: 0, color: 2, power: 45, name: '🐉 빨강 드래곤' });
    return a;
  })();
  function gfCard(id) { id = Number(id); return (id >= 0 && id < 64) ? GF_CARD[id] : null; }
  function gfIsNumLike(c) { return c.kind === 'num' || c.kind === 'multi'; }
  function gfSortPowers(cs) { return cs.map(function (c) { return c.power; }).sort(function (x, y) { return y - x; }); }
  function gfTopCmp(a, b) {
    var len = Math.min(a.length, b.length);
    for (var i = 0; i < len; i++) if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1;
    if (a.length === b.length) return 0;
    return a.length > b.length ? 1 : -1;
  }
  function gfClassify(ids) {
    if (!Array.isArray(ids)) return null;
    var n = ids.length;
    if (n < 1 || n > 7) return null;
    var cs = [], seen = {}, i;
    for (i = 0; i < n; i++) {
      var id = Number(ids[i]);
      var c = gfCard(id);
      if (!c || seen[id]) return null;
      seen[id] = 1; cs.push(c);
    }
    if (n === 1) return { type: 'single', sub: -1, size: 1, top: [cs[0].power] };
    var sameRank = function (list) {
      var rk = -1;
      for (var k = 0; k < list.length; k++) {
        if (!gfIsNumLike(list[k])) return -1;
        if (rk < 0) rk = list[k].rank; else if (rk !== list[k].rank) return -1;
      }
      return rk;
    };
    if (n === 2) {
      if (cs[0].kind === 'phoenix' && cs[1].kind === 'phoenix') return { type: 'pair', sub: -1, size: 2, top: gfSortPowers(cs) };
      if (sameRank(cs) > 0) return { type: 'pair', sub: -1, size: 2, top: gfSortPowers(cs) };
      return null;
    }
    if (n === 3) {
      if (sameRank(cs) > 0) return { type: 'triple', sub: -1, size: 3, top: gfSortPowers(cs) };
      return null;
    }
    if (sameRank(cs) > 0) return { type: 'gang', sub: -1, size: n, top: gfSortPowers(cs) };
    if (n !== 5) return null;
    /* 여기부터 5장 족보 */
    var hasSpecial = false;
    for (i = 0; i < 5; i++) if (!gfIsNumLike(cs[i])) hasSpecial = true;
    if (hasSpecial) {
      /* 풀하우스: 숫자 트리플 + 피닉스 2장 */
      var phoenixes = cs.filter(function (c) { return c.kind === 'phoenix'; });
      var numsOnly = cs.filter(gfIsNumLike);
      var grpH = {};
      for (i = 0; i < numsOnly.length; i++) (grpH[numsOnly[i].rank] = grpH[numsOnly[i].rank] || []).push(numsOnly[i]);
      var hk = Object.keys(grpH);
      if (phoenixes.length === 2 && numsOnly.length === 3 && hk.length === 1) {
        return { type: 'five', sub: 2, size: 5, top: gfSortPowers(numsOnly).concat(gfSortPowers(phoenixes)) };
      }
      /* 포카드: 숫자 4장 같은 숫자 + 아무 카드 1장 */
      var grp4 = {};
      for (i = 0; i < numsOnly.length; i++) (grp4[numsOnly[i].rank] = grp4[numsOnly[i].rank] || []).push(numsOnly[i]);
      var qk = Object.keys(grp4);
      for (var q = 0; q < qk.length; q++) {
        if (grp4[qk[q]].length === 4) {
          var quadC = grp4[qk[q]];
          var kicker = cs.filter(function (c) { return quadC.indexOf(c) < 0; });
          if (kicker.length === 1) return { type: 'five', sub: 3, size: 5, top: gfSortPowers(quadC).concat([kicker[0].power]) };
        }
      }
      return null;
    }
    /* 숫자(멀티1 포함) 5장 */
    var ranks = [], colorMask = 0;
    for (i = 0; i < 5; i++) {
      ranks.push(cs[i].rank);
      if (cs[i].kind !== 'multi') colorMask |= (1 << cs[i].color);
    }
    var colorCount = 0;
    for (var cb = 0; cb < 3; cb++) if (colorMask & (1 << cb)) colorCount++;
    var rs = ranks.slice().sort(function (x, y) { return x - y; });
    var isStraight = true;
    for (i = 1; i < 5; i++) if (rs[i] !== rs[0] + i) isStraight = false;
    var isFlush = colorCount <= 1;
    var byRank = {};
    for (i = 0; i < 5; i++) (byRank[cs[i].rank] = byRank[cs[i].rank] || []).push(cs[i]);
    var rkeys = Object.keys(byRank);
    var quadCards = null, tripleCards = null, pairCards = null;
    for (i = 0; i < rkeys.length; i++) {
      var g = byRank[rkeys[i]];
      if (g.length === 4) quadCards = g;
      if (g.length === 3) tripleCards = g;
      if (g.length === 2) pairCards = g;
    }
    if (isStraight && isFlush) return { type: 'five', sub: 4, size: 5, top: gfSortPowers(cs) };
    if (quadCards) {
      var kicker2 = cs.filter(function (c) { return quadCards.indexOf(c) < 0; });
      return { type: 'five', sub: 3, size: 5, top: gfSortPowers(quadCards).concat([kicker2[0].power]) };
    }
    if (tripleCards && pairCards) {
      return { type: 'five', sub: 2, size: 5, top: gfSortPowers(tripleCards).concat(gfSortPowers(pairCards)) };
    }
    if (isFlush) return { type: 'five', sub: 1, size: 5, top: gfSortPowers(cs) };
    if (isStraight) return { type: 'five', sub: 0, size: 5, top: gfSortPowers(cs) };
    return null;
  }
  function gfBeats(a, b) {
    if (!a || !b || !a.type || !b.type) return false;
    var ag = a.type === 'gang', bg = b.type === 'gang';
    if (ag && bg) {
      if (a.size !== b.size) return a.size > b.size;
      return gfTopCmp(a.top, b.top) > 0;
    }
    if (ag) return true;
    if (bg) return false;
    if (a.type !== b.type) return false;
    if (a.type === 'five' && a.sub !== b.sub) return a.sub > b.sub;
    return gfTopCmp(a.top, b.top) > 0;
  }
  function gfComboLabel(c) {
    if (!c || !c.type) return '없음';
    if (c.type === 'single') return '싱글';
    if (c.type === 'pair') return '페어';
    if (c.type === 'triple') return '트리플';
    if (c.type === 'gang') return '강 ' + c.size + '장';
    if (c.type === 'five') {
      var subs = ['스트레이트', '플러시', '풀하우스', '포카드', '스트레이트 플러시'];
      return subs[c.sub] || '5장 족보';
    }
    return c.type;
  }
  /* 벌점표(오리지널 2배 스케일 — 클래식 100점 기준에 맞춤)
     1~7장 장당 3점 · 8~10장 장당 6점 · 11~13장 장당 9점 · 14~15장 장당 12점 · 16장 240점 */
  function gfPenalty(count) {
    if (count <= 0) return 0;
    if (count <= 7) return count * 3;
    if (count <= 10) return count * 6;
    if (count <= 13) return count * 9;
    if (count <= 15) return count * 12;
    return 240;
  }
  function gfEmptyCombo(seat) {
    return { type: '', sub: -1, size: 0, top: [], seat: (typeof seat === 'number') ? seat : -1, cards: [] };
  }
  function gfDeal(s, r, firstSeat, mustMulti) {
    var deck = [];
    for (var i = 0; i < 64; i++) deck.push(i);
    shuffleArr(deck, r);
    var hands = [[], [], [], []];
    for (i = 0; i < 64; i++) hands[i % 4].push(deck[i]);
    for (i = 0; i < 4; i++) hands[i].sort(function (a, b) { return a - b; });
    s.hands = hands;
    s.turnSeat = firstSeat;
    s.lastSeat = firstSeat;
    s.lastCombo = gfEmptyCombo(firstSeat);
    s.passed = [false, false, false, false];
    s.mustLeadMulti = !!mustMulti;
    s.roundWinner = -1;
    s.roundPts = [0, 0, 0, 0];
  }
  /* 다음 턴 좌석 — 패스한 좌석은 건너뛰고, lastSeat 까지 돌아오면 새 트릭 */
  function gfAdvance(s, fromSeat) {
    var n = s.n;
    for (var k = 1; k <= n; k++) {
      var t = (fromSeat + k) % n;
      if (t === s.lastSeat) {
        s.lastCombo = gfEmptyCombo(s.lastSeat);
        s.passed = fill(n, false);
        s.turnSeat = s.lastSeat;
        s.mustLeadMulti = false;
        return;
      }
      if (!s.passed[t]) { s.turnSeat = t; return; }
    }
    s.lastCombo = gfEmptyCombo(s.lastSeat);
    s.passed = fill(n, false);
    s.turnSeat = s.lastSeat;
    s.mustLeadMulti = false;
  }
  function gfRoundEnd(s, w) {
    var pts = fill(s.n, 0);
    var i;
    for (i = 0; i < s.n; i++) pts[i] = (i === w) ? 0 : gfPenalty(s.hands[i].length);
    s.roundPts = pts;
    s.roundWinner = w;
    for (i = 0; i < s.n; i++) {
      s.players[i].total = num(s.players[i].total, 0) + pts[i];
      s.players[i].lastPts = pts[i];
    }
    var over = false;
    if (s.gameMode === 'speed') over = true;
    else {
      for (i = 0; i < s.n; i++) if (s.players[i].total >= 100) over = true;
      if (s.round >= s.maxRounds) over = true;
    }
    var wname = s.players[w].name || ('P' + (w + 1));
    if (over) {
      s.phase = 'over';
      if (s.gameMode === 'speed') { s.winner = w; s.tied = []; }
      else {
        var best = 1e9, tops = [];
        for (i = 0; i < s.n; i++) {
          if (s.players[i].total < best) { best = s.players[i].total; tops = [i]; }
          else if (s.players[i].total === best) tops.push(i);
        }
        if (tops.length === 1) { s.winner = tops[0]; s.tied = []; }
        else { s.winner = -1; s.tied = tops; }
      }
      s.lastEvent = { type: 'over', seat: w, msg: '게임 종료! ' + wname + '님이 라운드를 털었고, 최종 승자는 ' + (s.winner >= 0 ? ((s.players[s.winner].name || ('P' + (s.winner + 1))) + '님!') : '무승부!') };
    } else {
      s.phase = 'roundEnd';
      s.lastEvent = { type: 'roundEnd', seat: w, msg: wname + '님이 ' + s.round + '라운드 승리! 다음 라운드를 시작하세요.' };
    }
  }

  function gfCreate(players, setup, rng) {
    var r = rng || Math.random;
    setup = setup || {};
    var gameMode = modeOf(setup);
    var ro = roster(players, setup, GF_META.min, GF_META.max);
    var n = ro.n;
    var playersArr = [];
    for (var i = 0; i < n; i++) playersArr.push({ name: ro.names[i], bot: !!ro.bots[i], total: 0, lastPts: 0 });
    var s = {
      v: VERSION, key: 'gangoffour', gameMode: gameMode, n: n,
      players: playersArr,
      hands: [[], [], [], []],
      turnSeat: 0,
      phase: 'play',
      round: 1, maxRounds: gameMode === 'classic' ? 6 : 1,
      lastCombo: gfEmptyCombo(0),
      lastSeat: 0,
      passed: [false, false, false, false],
      mustLeadMulti: true,
      roundWinner: -1,
      roundPts: [0, 0, 0, 0],
      seq: 0, winner: -1, tied: [],
      lastEvent: { type: 'start', seat: -1, msg: '4색 서열 카드 시작! 멀티 1 보유자가 먼저 리드합니다.' },
      botSkill: clampSkill(setup.botSkill, 0.7)
    };
    gfDeal(s, r, 0, false);
    /* 첫 라운드: 멀티 1 보유자가 먼저, 첫 조합에 멀티 1 필수 */
    var multiSeat = 0;
    for (i = 0; i < 4; i++) if (s.hands[i].indexOf(GF_MULTI_ID) >= 0) multiSeat = i;
    s.turnSeat = multiSeat;
    s.lastSeat = multiSeat;
    s.lastCombo = gfEmptyCombo(multiSeat);
    s.mustLeadMulti = true;
    return s;
  }

  function gfApply(state, seat, action, rng) {
    var r = rng || Math.random;
    if (!state || typeof state !== 'object') return { ok: false, error: 'bad_state' };
    if (!action || typeof action !== 'object') return badAction(state);
    if (state.phase === 'over') return { ok: false, error: 'game_over', state: state };
    var s = clone(state);
    seat = Number(seat);
    if (!(seat >= 0 && seat < s.n)) return { ok: false, error: 'bad_seat', state: state };
    var type = action.type || action.act || '';
    if (s.phase === 'roundEnd') {
      if (type !== 'nextRound' && type !== 'next') return { ok: false, error: 'bad_phase', state: state };
      s.round = num(s.round, 1) + 1;
      s.phase = 'play';
      var firstSeat = s.roundWinner >= 0 ? s.roundWinner : 0;
      gfDeal(s, r, firstSeat, false);
      s.lastEvent = { type: 'roundStart', seat: firstSeat, msg: s.round + '라운드 시작 — ' + (s.players[firstSeat].name || ('P' + (firstSeat + 1))) + '님이 먼저 리드합니다.' };
      bumpSeq(s);
      return okState(s);
    }
    if (s.phase !== 'play') return { ok: false, error: 'bad_phase', state: state };
    if (seat !== s.turnSeat) return { ok: false, error: 'not_your_turn', state: state };
    var pname = s.players[seat].name || ('P' + (seat + 1));

    if (type === 'pass') {
      if (s.lastCombo.type === '') return { ok: false, error: 'must_lead', state: state };
      s.passed[seat] = true;
      s.lastEvent = { type: 'pass', seat: seat, msg: pname + '님 패스' };
      gfAdvance(s, seat);
      bumpSeq(s);
      return okState(s);
    }
    if (type === 'play') {
      var cards = action.cards;
      if (!Array.isArray(cards) || cards.length < 1 || cards.length > 7) return { ok: false, error: 'bad_cards', state: state };
      var ids = [], k;
      for (k = 0; k < cards.length; k++) {
        var cid = Number(cards[k]);
        if (s.hands[seat].indexOf(cid) < 0) return { ok: false, error: 'card_not_in_hand', state: state };
        if (ids.indexOf(cid) >= 0) return { ok: false, error: 'dup_card', state: state };
        ids.push(cid);
      }
      var combo = gfClassify(ids);
      if (!combo) return { ok: false, error: 'bad_combo', state: state };
      if (s.mustLeadMulti && s.lastCombo.type === '' && ids.indexOf(GF_MULTI_ID) < 0) return { ok: false, error: 'must_include_multi', state: state };
      if (s.lastCombo.type !== '' && !gfBeats(combo, s.lastCombo)) return { ok: false, error: 'too_low', state: state };
      s.hands[seat] = s.hands[seat].filter(function (x) { return ids.indexOf(x) < 0; });
      s.lastCombo = { type: combo.type, sub: combo.sub, size: combo.size, top: combo.top.slice(), seat: seat, cards: ids.slice() };
      s.lastSeat = seat;
      s.passed[seat] = false;
      s.mustLeadMulti = false;
      s.lastEvent = { type: 'play', seat: seat, msg: pname + '님이 ' + ids.length + '장 플레이 — ' + gfComboLabel(combo) };
      bumpSeq(s);
      if (s.hands[seat].length === 0) { gfRoundEnd(s, seat); return okState(s); }
      gfAdvance(s, seat);
      return okState(s);
    }
    return badAction(state);
  }

  function gfProject(state, seat) {
    if (!state || typeof state !== 'object') return state;
    var v = clone(state);
    v.viewer = seat;
    v.myTurn = (state.turnSeat === seat && state.phase === 'play');
    v.hand = (seat >= 0 && seat < state.n) ? state.hands[seat].slice() : [];
    v.myCards = [];
    if (v.hand.length) {
      for (var i = 0; i < v.hand.length; i++) {
        var c = gfCard(v.hand[i]);
        if (c) v.myCards.push({ id: c.id, name: c.name, kind: c.kind, power: c.power });
      }
    }
    v.handCounts = state.hands.map(function (h) { return h.length; });
    v.hands = state.hands.map(function (h, i) { return i === seat ? h.slice() : []; });
    v.canPass = (state.phase === 'play' && seat === state.turnSeat && state.lastCombo.type !== '');
    v.mustLeadMulti = !!state.mustLeadMulti;
    v.lastLabel = gfComboLabel(state.lastCombo);
    return v;
  }

  function gfNormalize(st) {
    if (!st || typeof st !== 'object') return null;
    var s = clone(st);
    s.v = VERSION; s.key = 'gangoffour';
    s.gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
    var pl = toArr(s.players).map(function (p) {
      p = (p && typeof p === 'object') ? p : {};
      return { name: String(p.name == null ? '플레이어' : p.name), bot: !!p.bot, total: num(p.total, 0), lastPts: num(p.lastPts, 0) };
    });
    while (pl.length < 4) pl.push({ name: '플레이어' + (pl.length + 1), bot: false, total: 0, lastPts: 0 });
    if (pl.length > 4) pl = pl.slice(0, 4);
    s.players = pl;
    s.n = 4;
    s.hands = fixedArr(s.hands, 4, function (i, h) {
      return toArr(h).map(function (x) { return clampInt(x, 0, 63, 0); });
    });
    s.turnSeat = clampInt(s.turnSeat, 0, 3, 0);
    s.phase = (s.phase === 'roundEnd' || s.phase === 'over') ? s.phase : 'play';
    s.maxRounds = s.gameMode === 'classic' ? 6 : 1;
    s.round = clampInt(s.round, 1, Math.max(1, num(s.maxRounds, 1) + 1), 1);
    var lc = (s.lastCombo && typeof s.lastCombo === 'object') ? s.lastCombo : {};
    var lcType = ['', 'single', 'pair', 'triple', 'five', 'gang'].indexOf(lc.type) >= 0 ? lc.type : '';
    s.lastCombo = {
      type: lcType,
      sub: clampInt(lc.sub, -1, 4, -1),
      size: clampInt(lc.size, 0, 7, 0),
      top: toArr(lc.top).map(function (x) { return clampInt(x, 0, 45, 0); }),
      seat: clampInt(lc.seat, -1, 3, -1),
      cards: toArr(lc.cards).map(function (x) { return clampInt(x, 0, 63, 0); })
    };
    s.lastSeat = clampInt(s.lastSeat, 0, 3, 0);
    s.passed = fixedArr(s.passed, 4, function (i, v) { return !!v; });
    s.mustLeadMulti = !!s.mustLeadMulti;
    s.roundWinner = clampInt(s.roundWinner, -1, 3, -1);
    s.roundPts = fixedArr(s.roundPts, 4, function (i, v) { return clampInt(v, 0, 240, 0); });
    s.seq = Math.max(0, num(s.seq, 0));
    s.winner = clampInt(s.winner, -1, 3, -1);
    s.tied = toArr(s.tied).map(function (x) { return clampInt(x, 0, 3, 0); });
    var le = (s.lastEvent && typeof s.lastEvent === 'object') ? s.lastEvent : {};
    s.lastEvent = { type: String(le.type == null ? '' : le.type), seat: num(le.seat, -1), msg: String(le.msg == null ? '' : le.msg) };
    s.botSkill = clampSkill(s.botSkill, 0.7);
    return s;
  }

  function gfGenCombos(hand, wantFive) {
    var out = [], n = hand.length, i, j, k, l, m;
    for (i = 0; i < n; i++) out.push({ cards: [hand[i]] });
    var groups = {}, phoenixIds = [];
    for (i = 0; i < n; i++) {
      var c = gfCard(hand[i]);
      if (!c) continue;
      if (gfIsNumLike(c)) (groups[c.rank] = groups[c.rank] || []).push(hand[i]);
      else if (c.kind === 'phoenix') phoenixIds.push(hand[i]);
    }
    for (var rk in groups) {
      var g = groups[rk];
      for (i = 0; i < g.length; i++) {
        for (j = i + 1; j < g.length; j++) {
          out.push({ cards: [g[i], g[j]] });
          for (k = j + 1; k < g.length; k++) out.push({ cards: [g[i], g[j], g[k]] });
        }
      }
      if (g.length >= 4) {
        var masks = 1 << g.length;
        for (var mask = 0; mask < masks; mask++) {
          var bits = 0, x = mask;
          while (x) { bits += x & 1; x >>= 1; }
          if (bits < 4) continue;
          var arr = [];
          for (var b = 0; b < g.length; b++) if (mask & (1 << b)) arr.push(g[b]);
          out.push({ cards: arr });
        }
      }
    }
    if (phoenixIds.length === 2) out.push({ cards: [phoenixIds[0], phoenixIds[1]] });
    if (wantFive && n >= 5) {
      for (i = 0; i < n; i++) for (j = i + 1; j < n; j++) for (k = j + 1; k < n; k++) for (l = k + 1; l < n; l++) for (m = l + 1; m < n; m++) {
        out.push({ cards: [hand[i], hand[j], hand[k], hand[l], hand[m]] });
      }
    }
    var res = [];
    for (i = 0; i < out.length; i++) {
      var combo = gfClassify(out[i].cards);
      if (!combo) continue;
      if (out[i].cards.length === 5 && combo.type === 'gang') continue;
      if (out[i].cards.length >= 4 && out[i].cards.length !== 5 && combo.type !== 'gang') continue;
      res.push({ cards: out[i].cards.slice(), combo: combo });
    }
    return res;
  }

  function gfBot(state, seat, rng) {
    if (!state || state.phase === 'over') return null;
    seat = Number(seat);
    if (state.phase === 'roundEnd') return seat === 0 ? { type: 'nextRound' } : null;
    if (state.phase !== 'play') return null;
    if (seat !== state.turnSeat) return null;
    var s = state;
    var hand = s.hands[seat] || [];
    if (!hand.length) return null;
    var leading = s.lastCombo.type === '';
    var combos = gfGenCombos(hand, leading || s.lastCombo.type === 'five');
    var i;
    if (leading) {
      var mustMulti = !!s.mustLeadMulti;
      var best = null, bestScore = -1e9;
      for (i = 0; i < combos.length; i++) {
        var cb = combos[i];
        if (mustMulti && cb.cards.indexOf(GF_MULTI_ID) < 0) continue;
        var sc = cb.cards.length * 100 - cb.combo.top[0] * 0.1;
        if (sc > bestScore) { bestScore = sc; best = cb; }
      }
      if (!best) best = combos.length ? combos[0] : null;
      if (!best) return null;
      return { type: 'play', cards: best.cards.slice() };
    }
    var bestB = null, bestSc = 1e9;
    for (i = 0; i < combos.length; i++) {
      var c2 = combos[i];
      if (!gfBeats(c2.combo, s.lastCombo)) continue;
      var v = c2.cards.length * 100 + c2.combo.top[0];
      if (c2.combo.type === 'gang') v += 1000;
      if (v < bestSc) { bestSc = v; bestB = c2; }
    }
    if (!bestB) return { type: 'pass' };
    return { type: 'play', cards: bestB.cards.slice() };
  }

  var PLUGIN_GF = buildPlugin(GF_META, {
    createState: gfCreate, applyAction: gfApply, projectForPlayer: gfProject,
    normalize: gfNormalize, nextBotAction: gfBot
  });

  /* =====================================================================
     5) QUIXO — ⬜ 밀기 오목 (2~4인)
        · 5×5(classic) / 4×4(speed) 판, 큐브는 빈칸(0) 또는 플레이어 기호.
        · 테두리에서 내 기호 또는 빈칸인 큐브를 꺼내(반대쪽으로 밀어 넣으며)
          그 줄을 한 칸 밀고, 반대쪽 끝에 내 기호를 넣는다(left/right/up/down + 줄 번호).
        · 가로·세로·대각선을 내 기호로 모두 채우면(5목/4목) 승리.
        · 4인전은 2:2 팀전(0·2번이 한 기호, 1·3번이 다른 기호) — 줄을 완성한 좌석이 승자.
        · ⚡ speed: 4×4 · 4목   /   👑 classic: 5×5 · 5목
     ===================================================================== */
  var QX_META = {
    key: 'quixo', name: '밀기 오목', emoji: '⬜',
    genre: 'abstract', genreName: '추상 전략',
    min: 2, max: 4, minP: 2, maxP: 4, bots: true, botTarget: 2, minutes: 8, isNew: true,
    desc: '테두리 큐브를 밀어 넣어 판을 돌리며 가로·세로·대각선 한 줄을 먼저 완성하는 밀기 오목',
    intro: '테두리에서 내 기호(또는 빈칸) 큐브를 골라 반대쪽으로 밀어 넣으면 그 줄이 한 칸 움직이며 반대쪽 끝에 내 기호가 생깁니다. 가로·세로·대각선 한 줄을 내 기호로 모두 채우면 승리! 4인전은 2:2 팀전(줄을 완성한 좌석이 승자), 3인전은 3색 난전(5×5에서도 4목)이에요.',
    tags: ['퀵소', '밀기', '오목', '큐브', '추상전략', '2인', '4인', 'quixo'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '4×4 · 4목' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '5×5 · 5목' }
    }
  };
  function qxSize(mode) { return mode === 'classic' ? 5 : 4; }
  function qxMarks(n) { return n === 4 ? [1, 2, 1, 2] : (n === 3 ? [1, 2, 3] : [1, 2]); }
  function qxSource(S, dir, idx) {
    if (dir === 'left') return [idx, 0];
    if (dir === 'right') return [idx, S - 1];
    if (dir === 'up') return [0, idx];
    if (dir === 'down') return [S - 1, idx];
    return [-1, -1];
  }
  function qxPush(board, S, dir, idx, mark) {
    var i;
    if (dir === 'left') { var b = idx * S; for (i = 0; i < S - 1; i++) board[b + i] = board[b + i + 1]; board[b + S - 1] = mark; }
    else if (dir === 'right') { var b2 = idx * S; for (i = S - 1; i >= 1; i--) board[b2 + i] = board[b2 + i - 1]; board[b2] = mark; }
    else if (dir === 'up') { for (i = 0; i < S - 1; i++) board[i * S + idx] = board[(i + 1) * S + idx]; board[(S - 1) * S + idx] = mark; }
    else if (dir === 'down') { for (i = S - 1; i >= 1; i--) board[i * S + idx] = board[(i - 1) * S + idx]; board[idx] = mark; }
    return board;
  }
  function qxMoves(s, seat) {
    var out = [], S = s.size, my = qxMarks(s.n)[seat];
    var dirs = ['left', 'right', 'up', 'down'];
    for (var d = 0; d < 4; d++) {
      for (var idx = 0; idx < S; idx++) {
        var src = qxSource(S, dirs[d], idx);
        var cell = s.board[src[0] * S + src[1]];
        if (cell === 0 || cell === my) out.push({ dir: dirs[d], idx: idx });
      }
    }
    return out;
  }
  /* winLen 칸 연속(가로·세로·두 대각선 방향)을 모두 내 기호로 채웠는지 */
  function qxWinLine(board, S, mark, winLen) {
    winLen = winLen || S;
    var dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
    for (var r = 0; r < S; r++) {
      for (var c = 0; c < S; c++) {
        for (var d = 0; d < 4; d++) {
          var dr = dirs[d][0], dc = dirs[d][1];
          var er = r + dr * (winLen - 1), ec = c + dc * (winLen - 1);
          if (er < 0 || er >= S || ec < 0 || ec >= S) continue;
          var ok = true, cells = [];
          for (var k = 0; k < winLen; k++) {
            var idx = (r + dr * k) * S + (c + dc * k);
            if (board[idx] !== mark) { ok = false; break; }
            cells.push(idx);
          }
          if (ok) return cells;
        }
      }
    }
    return [];
  }
  function qxLineScore(board, S, mark, winLen) {
    winLen = winLen || S;
    var score = 0;
    var dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
    for (var r = 0; r < S; r++) {
      for (var c = 0; c < S; c++) {
        for (var d = 0; d < 4; d++) {
          var dr = dirs[d][0], dc = dirs[d][1];
          var er = r + dr * (winLen - 1), ec = c + dc * (winLen - 1);
          if (er < 0 || er >= S || ec < 0 || ec >= S) continue;
          var mine = 0, foe = 0;
          for (var k = 0; k < winLen; k++) {
            var v = board[(r + dr * k) * S + (c + dc * k)];
            if (v === mark) mine++; else if (v !== 0) foe++;
          }
          if (foe === 0 && mine > 0) score += mine * mine * mine;
        }
      }
    }
    return score;
  }
  /* 3인전(3색 난전)은 5×5에서도 4목, 그 외에는 보드 한 줄 전체(4목/5목) */
  function qxWinLen(mode, n) {
    var S = qxSize(mode);
    if (n === 3 && S === 5) return 4;
    return S;
  }

  function qxCreate(players, setup, rng) {
    setup = setup || {};
    var gameMode = modeOf(setup);
    var ro = roster(players, setup, QX_META.min, QX_META.max);
    var n = ro.n;
    var S = qxSize(gameMode);
    var marks = qxMarks(n);
    var playersArr = [];
    for (var i = 0; i < n; i++) playersArr.push({ name: ro.names[i], bot: !!ro.bots[i], mark: marks[i] });
    return {
      v: VERSION, key: 'quixo', gameMode: gameMode, n: n,
      size: S, winLen: qxWinLen(gameMode, n),
      players: playersArr,
      board: fill(S * S, 0),
      turnSeat: 0,
      phase: 'play',
      turnCount: 0, maxTurns: 140,
      winLine: [],
      seq: 0, winner: -1, tied: [],
      lastEvent: { type: 'start', seat: -1, msg: '밀기 오목 시작! 테두리 큐브를 밀어 넣어 한 줄을 완성하세요.' },
      botSkill: clampSkill(setup.botSkill, 0.7)
    };
  }

  function qxApply(state, seat, action, rng) {
    if (!state || typeof state !== 'object') return { ok: false, error: 'bad_state' };
    if (!action || typeof action !== 'object') return badAction(state);
    if (state.phase === 'over') return { ok: false, error: 'game_over', state: state };
    var s = clone(state);
    seat = Number(seat);
    if (!(seat >= 0 && seat < s.n)) return { ok: false, error: 'bad_seat', state: state };
    if (seat !== s.turnSeat) return { ok: false, error: 'not_your_turn', state: state };
    var type = action.type || action.act || '';
    var S = s.size;
    var marks = qxMarks(s.n);
    var my = marks[seat];
    var pname = s.players[seat].name || ('P' + (seat + 1));

    if (type === 'pass') {
      if (qxMoves(s, seat).length > 0) return { ok: false, error: 'must_push', state: state };
      s.turnCount = num(s.turnCount, 0) + 1;
      if (s.turnCount >= s.maxTurns) { qxDraw(s); bumpSeq(s); return okState(s); }
      s.turnSeat = (seat + 1) % s.n;
      s.lastEvent = { type: 'pass', seat: seat, msg: pname + '님 밀 큐브가 없어 턴을 넘김' };
      bumpSeq(s);
      return okState(s);
    }
    if (type === 'push') {
      var dir = String(action.dir || action.orientation || '').toLowerCase();
      if (['left', 'right', 'up', 'down'].indexOf(dir) < 0) return { ok: false, error: 'bad_dir', state: state };
      var idx = num(action.idx, num(action.line, num(action.row, num(action.col, -1))));
      if (!(idx >= 0 && idx < S)) return { ok: false, error: 'bad_idx', state: state };
      var src = qxSource(S, dir, idx);
      var cell = s.board[src[0] * S + src[1]];
      if (cell !== 0 && cell !== my) return { ok: false, error: 'blocked_cube', state: state };
      qxPush(s.board, S, dir, idx, my);
      s.turnCount = num(s.turnCount, 0) + 1;
      var line = qxWinLine(s.board, S, my, s.winLen);
      bumpSeq(s);
      if (line.length) {
        s.phase = 'over'; s.winner = seat; s.tied = []; s.winLine = line;
        s.lastEvent = { type: 'win', seat: seat, msg: pname + '님이 ' + (s.n === 4 ? '팀 ' : '') + s.winLen + '목을 완성해 승리!' };
        return okState(s);
      }
      if (s.turnCount >= s.maxTurns) { qxDraw(s); return okState(s); }
      s.turnSeat = (seat + 1) % s.n;
      s.lastEvent = { type: 'push', seat: seat, msg: pname + '님이 ' + ({ left: '왼쪽', right: '오른쪽', up: '위', down: '아래' }[dir]) + '으로 밀었어요.' };
      return okState(s);
    }
    return badAction(state);
  }
  function qxDraw(s) {
    s.phase = 'over'; s.winner = -1; s.tied = [];
    for (var i = 0; i < s.n; i++) s.tied.push(i);
    s.lastEvent = { type: 'draw', seat: -1, msg: '턴 제한 도달 — 무승부!' };
  }

  function qxProject(state, seat) {
    if (!state || typeof state !== 'object') return state;
    var v = clone(state);
    v.viewer = seat;
    v.myTurn = (seat === state.turnSeat);
    v.marks = qxMarks(state.n);
    v.myMark = (seat >= 0 && seat < state.n) ? qxMarks(state.n)[seat] : 0;
    v.myMoves = (seat === state.turnSeat && state.phase === 'play') ? qxMoves(state, seat) : [];
    v.teamMode = (state.n === 4);
    return v;
  }

  function qxNormalize(st) {
    if (!st || typeof st !== 'object') return null;
    var s = clone(st);
    s.v = VERSION; s.key = 'quixo';
    s.gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
    var S = s.gameMode === 'classic' ? 5 : 4;
    s.size = S;
    var pl = toArr(s.players).map(function (p) {
      p = (p && typeof p === 'object') ? p : {};
      return { name: String(p.name == null ? '플레이어' : p.name), bot: !!p.bot, mark: num(p.mark, 1) };
    });
    if (pl.length < 2) { for (var a = pl.length; a < 2; a++) pl.push({ name: '플레이어' + (a + 1), bot: false, mark: 1 }); }
    if (pl.length > 4) pl = pl.slice(0, 4);
    s.players = pl;
    s.n = pl.length;
    var n = s.n;
    s.winLen = qxWinLen(s.gameMode, n);
    var marks = qxMarks(n);
    for (var i = 0; i < n; i++) s.players[i].mark = marks[i];
    var symCount = (n === 3) ? 3 : 2;
    s.board = fixedArr(s.board, S * S, function (j, v) { return clampInt(v, 0, symCount, 0); });
    s.turnSeat = clampInt(s.turnSeat, 0, n - 1, 0);
    s.phase = (s.phase === 'over') ? 'over' : 'play';
    s.turnCount = Math.max(0, num(s.turnCount, 0));
    s.maxTurns = Math.max(1, num(s.maxTurns, 140));
    s.winLine = toArr(s.winLine).map(function (x) { return clampInt(x, 0, S * S - 1, 0); });
    s.seq = Math.max(0, num(s.seq, 0));
    s.winner = clampInt(s.winner, -1, n - 1, -1);
    s.tied = toArr(s.tied).map(function (x) { return clampInt(x, 0, n - 1, 0); });
    var le = (s.lastEvent && typeof s.lastEvent === 'object') ? s.lastEvent : {};
    s.lastEvent = { type: String(le.type == null ? '' : le.type), seat: num(le.seat, -1), msg: String(le.msg == null ? '' : le.msg) };
    s.botSkill = clampSkill(s.botSkill, 0.7);
    return s;
  }

  function qxBot(state, seat, rng) {
    var r = rng || Math.random;
    if (!state || state.phase === 'over') return null;
    seat = Number(seat);
    if (seat !== state.turnSeat) return null;
    var s = state, S = s.size;
    var W = s.winLen || S;
    var marks = qxMarks(s.n);
    var my = marks[seat];
    var moves = qxMoves(s, seat);
    if (!moves.length) return { type: 'pass' };
    var oppMarks = [];
    for (var k = 0; k < s.n; k++) if (marks[k] !== my && oppMarks.indexOf(marks[k]) < 0) oppMarks.push(marks[k]);
    var bestI = 0, bestV = -1e18;
    var dirsAll = ['left', 'right', 'up', 'down'];
    /* 봇 기량(기본 0.7) — 높을수록 상대의 즉시 승리를 잘 막는다. 가끔 실수도 한다. */
    var careful = r() < (0.55 + 0.35 * clampSkill(s.botSkill, 0.7));
    for (var i = 0; i < moves.length; i++) {
      var b = s.board.slice();
      qxPush(b, S, moves[i].dir, moves[i].idx, my);
      if (qxWinLine(b, S, my, W).length) return { type: 'push', dir: moves[i].dir, idx: moves[i].idx };
      var v = qxLineScore(b, S, my, W) * 1.0;
      for (var o = 0; o < oppMarks.length; o++) v -= qxLineScore(b, S, oppMarks[o], W) * 1.15;
      /* 1수 안전 검사 — 이 수 뒤 상대가 바로 한 줄을 완성할 수 있으면 크게 감점 */
      var oppWin = false;
      for (var o2 = 0; o2 < oppMarks.length && !oppWin; o2++) {
        var om = oppMarks[o2];
        for (var dd = 0; dd < 4 && !oppWin; dd++) {
          for (var ii = 0; ii < S && !oppWin; ii++) {
            var srcO = qxSource(S, dirsAll[dd], ii);
            var cellO = b[srcO[0] * S + srcO[1]];
            if (cellO !== 0 && cellO !== om) continue;
            var b2 = b.slice();
            qxPush(b2, S, dirsAll[dd], ii, om);
            if (qxWinLine(b2, S, om, W).length) oppWin = true;
          }
        }
      }
      if (oppWin && careful) v -= 1e6;
      /* 다음 수에 바로 이길 수 있는 자리가 2곳 이상이면 막을 수 없는 이중 위협 */
      var myThreats = 0;
      for (var dm = 0; dm < 4 && myThreats < 2; dm++) {
        for (var im = 0; im < S && myThreats < 2; im++) {
          var srcM = qxSource(S, dirsAll[dm], im);
          var cellM = b[srcM[0] * S + srcM[1]];
          if (cellM !== 0 && cellM !== my) continue;
          var b3 = b.slice();
          qxPush(b3, S, dirsAll[dm], im, my);
          if (qxWinLine(b3, S, my, W).length) myThreats++;
        }
      }
      if (myThreats >= 2) v += 5000; else if (myThreats === 1) v += 60;
      v += r() * 2.0;
      if (v > bestV) { bestV = v; bestI = i; }
    }
    return { type: 'push', dir: moves[bestI].dir, idx: moves[bestI].idx };
  }

  var PLUGIN_QX = buildPlugin(QX_META, {
    createState: qxCreate, applyAction: qxApply, projectForPlayer: qxProject,
    normalize: qxNormalize, nextBotAction: qxBot
  });

  /* =====================================================================
     6) AZUL — 🟦 모자이크 타일 (2~4인)
        · 5색 타일 100개(색당 20개). 공장 디스크 2n+1개에 각 4개씩 채워진다.
        · 턴 행동: 한 공장 디스크(또는 중앙)에서 같은 색 타일을 전부 가져와
          내 패턴줄 1개(1~5칸) 또는 바닥줄에 둔다(넘치는 타일은 자동으로 바닥줄).
        · 패턴줄은 빈 줄에 아무 색이나 시작 가능, 같은 색만 이어서 채울 수 있고,
          벽면 해당 줄에 그 색이 이미 있으면 그 줄에는 놓을 수 없다.
        · 라운드 종료 시: 가득 찬 패턴줄 → 벽면 타일 이동, 가로·세로 인접 칸수로 점수
          (인접 없으면 1점). 가로 완성 +2 · 세로 완성 +7 · 5색 완성 +10.
          바닥줄 타일은 −1,−1,−2,−2,−2,−3,−3 점 감점.
        · ⚡ speed: 4라운드 후 최고점 승리   /   👑 classic: 누군가 가로 1줄을 완성하면 종료(최고점 승리)
     ===================================================================== */
  var AZ_META = {
    key: 'azul', name: '모자이크 타일', emoji: '🟦',
    genre: 'tile', genreName: '타일 드래프트',
    min: 2, max: 4, minP: 2, maxP: 4, bots: true, botTarget: 4, minutes: 15, isNew: true,
    desc: '공장 디스크에서 같은 색 타일을 모아 패턴줄에 쌓고 벽면 모자이크 점수를 겨루는 타일 게임',
    intro: '공장 디스크와 중앙에서 같은 색 타일을 한꺼번에 가져와 패턴줄에 놓습니다. 라운드가 끝나면 가득 찬 패턴줄의 타일이 벽면으로 올라가며 가로·세로 인접 칸수만큼 점수를 얻고, 넘치거나 남은 타일은 바닥줄에서 감점됩니다. 가로 완성 +2, 세로 완성 +7, 5색 완성 +10! 스피드전은 4라운드, 클래식은 누군가 가로 1줄을 완성하면 종료됩니다.',
    tags: ['아줄', '타일', '모자이크', '드래프트', '2인', '4인', 'azul'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '4라운드 후 최고점' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '가로 1줄 완성 시 종료' }
    }
  };
  var AZ_COLORS = ['파랑', '노랑', '빨강', '검정', '하양'];
  var AZ_EMOJI = ['🟦', '🟨', '🟥', '⬛', '⬜'];
  var AZ_FLOOR_PTS = [1, 1, 2, 2, 2, 3, 3];
  function azWallCol(row, color) { return (color - row + 5) % 5; }
  function azWallScore(wall, row, col) {
    var h = 1, v = 1, c, r;
    for (c = col - 1; c >= 0 && wall[row * 5 + c]; c--) h++;
    for (c = col + 1; c < 5 && wall[row * 5 + c]; c++) h++;
    for (r = row - 1; r >= 0 && wall[r * 5 + col]; r--) v++;
    for (r = row + 1; r < 5 && wall[r * 5 + col]; r++) v++;
    if (h > 1 && v > 1) return h + v;
    if (h > 1) return h;
    if (v > 1) return v;
    return 1;
  }
  function azBonuses(wall, row, col, color) {
    var b = 0, i;
    var rowFull = true;
    for (i = 0; i < 5; i++) if (!wall[row * 5 + i]) rowFull = false;
    if (rowFull) b += 2;
    var colFull = true;
    for (i = 0; i < 5; i++) if (!wall[i * 5 + col]) colFull = false;
    if (colFull) b += 7;
    var colorFull = true;
    for (i = 0; i < 5; i++) if (!wall[i * 5 + azWallCol(i, color)]) colorFull = false;
    if (colorFull) b += 10;
    return b;
  }
  function azHasFullRow(wall) {
    for (var r = 0; r < 5; r++) {
      var full = true;
      for (var c = 0; c < 5; c++) if (!wall[r * 5 + c]) full = false;
      if (full) return true;
    }
    return false;
  }
  function azFinalize(s) {
    var best = -1e9, tops = [];
    for (var i = 0; i < s.n; i++) {
      var sc = num(s.players[i].score, 0);
      if (sc > best) { best = sc; tops = [i]; }
      else if (sc === best) tops.push(i);
    }
    s.phase = 'over';
    if (tops.length === 1) { s.winner = tops[0]; s.tied = []; }
    else { s.winner = -1; s.tied = tops; }
    s.lastEvent = { type: 'over', seat: -1, msg: '모자이크 완성! 최고점 ' + best + '점 — ' + (tops.length === 1 ? ((s.players[tops[0]].name || ('P' + (tops[0] + 1))) + '님 승리!') : '동점 무승부!') };
  }

  function azNewPlayer(name, bot) {
    var lines = [];
    for (var i = 0; i < 5; i++) lines.push({ c: -1, k: 0 });
    return { name: name, bot: !!bot, score: 0, lines: lines, wall: fill(25, 0), floor: [] };
  }

  function azCreate(players, setup, rng) {
    var r = rng || Math.random;
    setup = setup || {};
    var gameMode = modeOf(setup);
    var ro = roster(players, setup, AZ_META.min, AZ_META.max);
    var n = ro.n;
    var playersArr = [];
    for (var i = 0; i < n; i++) playersArr.push(azNewPlayer(ro.names[i], ro.bots[i]));
    var bag = [];
    for (var c = 0; c < 5; c++) for (var k = 0; k < 20; k++) bag.push(c);
    shuffleArr(bag, r);
    var F = 2 * n + 1;
    var factories = [];
    for (i = 0; i < F; i++) {
      var f = [];
      for (var j = 0; j < 4; j++) if (bag.length) f.push(bag.pop());
      factories.push(f);
    }
    return {
      v: VERSION, key: 'azul', gameMode: gameMode, n: n,
      players: playersArr,
      factories: factories,
      center: [],
      bag: bag,
      discard: [],
      round: 1, maxRounds: gameMode === 'classic' ? 8 : 4,
      firstSeat: 0, turnSeat: 0,
      phase: 'draft',
      seq: 0, winner: -1, tied: [],
      lastEvent: { type: 'start', seat: -1, msg: '모자이크 타일 시작! 공장 디스크에서 같은 색 타일을 가져오세요.' },
      botSkill: clampSkill(setup.botSkill, 0.7)
    };
  }

  function azEndRound(s, rng) {
    var r = rng || Math.random;
    var p, i, row, f;
    for (p = 0; p < s.n; p++) {
      var pl = s.players[p];
      for (row = 0; row < 5; row++) {
        var L = pl.lines[row];
        if (L.k === row + 1 && L.c >= 0) {
          var col = azWallCol(row, L.c);
          var idx = row * 5 + col;
          if (!pl.wall[idx]) {
            pl.wall[idx] = 1;
            pl.score = num(pl.score, 0) + azWallScore(pl.wall, row, col) + azBonuses(pl.wall, row, col, L.c);
          }
          L.c = -1; L.k = 0;
        }
      }
      var pen = 0;
      for (f = 0; f < pl.floor.length && f < 7; f++) pen += AZ_FLOOR_PTS[f];
      pl.score = num(pl.score, 0) - pen;
      for (f = 0; f < pl.floor.length; f++) s.discard.push(pl.floor[f]);
      pl.floor = [];
    }
    var over = false;
    if (s.gameMode === 'speed') {
      if (s.round >= s.maxRounds) over = true;
    } else {
      for (p = 0; p < s.n && !over; p++) if (azHasFullRow(s.players[p].wall)) over = true;
      if (s.round >= s.maxRounds) over = true;
    }
    if (s.bag.length + s.discard.length === 0) over = true;
    if (over) { azFinalize(s); return; }
    s.round = num(s.round, 1) + 1;
    s.firstSeat = (num(s.firstSeat, 0) + 1) % s.n;
    s.turnSeat = s.firstSeat;
    s.center = [];
    for (i = 0; i < s.factories.length; i++) {
      var ff = [];
      for (var k = 0; k < 4; k++) {
        if (!s.bag.length && s.discard.length) {
          var d = s.discard.slice();
          s.discard = [];
          s.bag = shuffleArr(d, r);
        }
        if (s.bag.length) ff.push(s.bag.pop()); else break;
      }
      s.factories[i] = ff;
    }
    s.lastEvent = { type: 'roundStart', seat: s.firstSeat, msg: num(s.round, 1) + '라운드 시작 — ' + (s.players[s.firstSeat].name || ('P' + (s.firstSeat + 1))) + '님이 먼저 시작합니다.' };
  }

  function azApply(state, seat, action, rng) {
    var r = rng || Math.random;
    if (!state || typeof state !== 'object') return { ok: false, error: 'bad_state' };
    if (!action || typeof action !== 'object') return badAction(state);
    if (state.phase === 'over') return { ok: false, error: 'game_over', state: state };
    var s = clone(state);
    seat = Number(seat);
    if (!(seat >= 0 && seat < s.n)) return { ok: false, error: 'bad_seat', state: state };
    if (seat !== s.turnSeat) return { ok: false, error: 'not_your_turn', state: state };
    var type = action.type || action.act || '';
    if (type !== 'pick' && type !== 'take') return badAction(state);
    var src = String(action.src || action.source || '').toLowerCase();
    if (src === 'f' || src === 'disk') src = 'factory';
    if (src === 'c' || src === 'pool') src = 'center';
    if (src !== 'factory' && src !== 'center') return { ok: false, error: 'bad_src', state: state };
    var color = num(action.color, -1);
    if (!(color >= 0 && color <= 4)) return { ok: false, error: 'bad_color', state: state };
    var line = action.line != null ? num(action.line, -1) : -1;
    if (line !== -1 && !(line >= 0 && line <= 4)) return { ok: false, error: 'bad_line', state: state };

    /* 1) 타일 가져오기 */
    var tiles = 0, i;
    if (src === 'factory') {
      var fidx = num(action.idx, -1);
      if (!(fidx >= 0 && fidx < s.factories.length)) return { ok: false, error: 'bad_factory', state: state };
      var f = s.factories[fidx];
      for (i = 0; i < f.length; i++) if (f[i] === color) tiles++;
      if (!tiles) return { ok: false, error: 'no_color', state: state };
      var rest = [];
      for (i = 0; i < f.length; i++) if (f[i] !== color) rest.push(f[i]);
      s.factories[fidx] = [];
      for (i = 0; i < rest.length; i++) s.center.push(rest[i]);
    } else {
      for (i = 0; i < s.center.length; i++) if (s.center[i] === color) tiles++;
      if (!tiles) return { ok: false, error: 'no_color', state: state };
      var keep = [];
      for (i = 0; i < s.center.length; i++) if (s.center[i] !== color) keep.push(s.center[i]);
      s.center = keep;
    }

    /* 2) 배치 검증 */
    var pl = s.players[seat];
    if (line >= 0) {
      var L2 = pl.lines[line];
      if (L2.k >= line + 1) return { ok: false, error: 'line_full', state: state };
      if (L2.k > 0 && L2.c !== color) return { ok: false, error: 'line_color', state: state };
      var wcol = azWallCol(line, color);
      if (pl.wall[line * 5 + wcol]) return { ok: false, error: 'wall_taken', state: state };
    }

    /* 3) 배치 */
    var placed = 0, overflow = tiles;
    if (line >= 0) {
      var L3 = pl.lines[line];
      placed = Math.min(tiles, line + 1 - L3.k);
      overflow = tiles - placed;
      L3.c = color;
      L3.k += placed;
    }
    for (i = 0; i < overflow; i++) if (pl.floor.length < 7) pl.floor.push(color);

    s.turnSeat = (seat + 1) % s.n;
    bumpSeq(s);
    s.lastEvent = {
      type: 'pick', seat: seat,
      msg: (pl.name || ('P' + (seat + 1))) + '님이 ' + AZ_COLORS[color] + ' ' + tiles + '개를 ' + (line >= 0 ? ('패턴줄 ' + (line + 1) + '칸') : '바닥줄') + '에 놓았어요.'
    };

    var anyTile = s.center.length > 0;
    for (i = 0; i < s.factories.length; i++) if (s.factories[i].length) anyTile = true;
    if (!anyTile) azEndRound(s, r);
    return okState(s);
  }

  function azProject(state, seat) {
    if (!state || typeof state !== 'object') return state;
    var v = clone(state);
    v.viewer = seat;
    v.myTurn = (seat === state.turnSeat);
    v.canPick = (state.phase === 'draft' && seat === state.turnSeat);
    v.bagCount = state.bag.length;
    v.discardCount = state.discard.length;
    v.bag = [];
    v.discard = [];
    v.colors = AZ_COLORS.slice();
    v.floorPts = AZ_FLOOR_PTS.slice();
    v.wallCols = [];
    for (var r = 0; r < 5; r++) {
      var row = [];
      for (var c = 0; c < 5; c++) row.push(azWallCol(r, c));
      v.wallCols.push(row);
    }
    return v;
  }

  function azNormalize(st) {
    if (!st || typeof st !== 'object') return null;
    var s = clone(st);
    s.v = VERSION; s.key = 'azul';
    s.gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
    var pl = toArr(s.players).map(function (p) {
      p = (p && typeof p === 'object') ? p : {};
      var np = azNewPlayer(String(p.name == null ? '플레이어' : p.name), !!p.bot);
      np.score = num(p.score, 0);
      np.lines = fixedArr(p.lines, 5, function (i, L) {
        L = (L && typeof L === 'object') ? L : {};
        return { c: clampInt(L.c, -1, 4, -1), k: clampInt(L.k, 0, 5, 0) };
      });
      np.wall = fixedArr(p.wall, 25, function (i, v) { return v ? 1 : 0; });
      np.floor = toArr(p.floor).slice(0, 7).map(function (x) { return clampInt(x, 0, 4, 0); });
      return np;
    });
    if (pl.length < 2) { for (var a = pl.length; a < 2; a++) pl.push(azNewPlayer('플레이어' + (a + 1), false)); }
    if (pl.length > 4) pl = pl.slice(0, 4);
    s.players = pl;
    s.n = pl.length;
    var n = s.n;
    var F = 2 * n + 1;
    var clampT = function (x) { return clampInt(x, 0, 4, 0); };
    s.factories = fixedArr(s.factories, F, function (i, f) { return toArr(f).slice(0, 4).map(clampT); });
    s.center = toArr(s.center).map(clampT);
    s.bag = toArr(s.bag).map(clampT);
    s.discard = toArr(s.discard).map(clampT);
    s.round = clampInt(s.round, 1, 99, 1);
    s.maxRounds = Math.max(1, num(s.maxRounds, s.gameMode === 'classic' ? 8 : 4));
    s.firstSeat = clampInt(s.firstSeat, 0, n - 1, 0);
    s.turnSeat = clampInt(s.turnSeat, 0, n - 1, 0);
    s.phase = (s.phase === 'over') ? 'over' : 'draft';
    s.seq = Math.max(0, num(s.seq, 0));
    s.winner = clampInt(s.winner, -1, n - 1, -1);
    s.tied = toArr(s.tied).map(function (x) { return clampInt(x, 0, n - 1, 0); });
    var le = (s.lastEvent && typeof s.lastEvent === 'object') ? s.lastEvent : {};
    s.lastEvent = { type: String(le.type == null ? '' : le.type), seat: num(le.seat, -1), msg: String(le.msg == null ? '' : le.msg) };
    s.botSkill = clampSkill(s.botSkill, 0.7);
    return s;
  }

  function azEvalPick(s, seat, color, tiles, line) {
    var pl = s.players[seat];
    var floorBefore = 0, i;
    for (i = 0; i < pl.floor.length && i < 7; i++) floorBefore += AZ_FLOOR_PTS[i];
    var placed = 0, overflow = tiles, val = 0;
    if (line >= 0) {
      var L = pl.lines[line];
      var cap = line + 1;
      placed = Math.min(tiles, cap - L.k);
      overflow = tiles - placed;
      var newK = L.k + placed;
      val += placed * (line + 1) * 0.9;
      if (newK === cap) {
        var wall2 = pl.wall.slice();
        var col = azWallCol(line, color);
        wall2[line * 5 + col] = 1;
        val += azWallScore(wall2, line, col) + azBonuses(wall2, line, col, color) + 2.5;
      }
    }
    var floorAfter = 0;
    var newLen = Math.min(7, pl.floor.length + overflow);
    for (i = 0; i < newLen; i++) floorAfter += AZ_FLOOR_PTS[i];
    val -= (floorAfter - floorBefore) * 1.15;
    if (line < 0) val -= tiles * 0.2;
    return val;
  }

  function azBot(state, seat, rng) {
    if (!state || state.phase !== 'draft') return null;
    seat = Number(seat);
    if (seat !== state.turnSeat) return null;
    var s = state;
    var pl = s.players[seat];
    var cands = [];
    var i, col;
    for (i = 0; i < s.factories.length; i++) {
      var f = s.factories[i];
      var cnt = {};
      for (var k = 0; k < f.length; k++) cnt[f[k]] = (cnt[f[k]] || 0) + 1;
      for (col in cnt) cands.push({ src: 'factory', idx: i, color: Number(col), tiles: cnt[col] });
    }
    var ccnt = {};
    for (i = 0; i < s.center.length; i++) ccnt[s.center[i]] = (ccnt[s.center[i]] || 0) + 1;
    for (col in ccnt) cands.push({ src: 'center', idx: -1, color: Number(col), tiles: ccnt[col] });
    if (!cands.length) return null;
    var bestAction = null, bestVal = -1e9;
    for (var ci = 0; ci < cands.length; ci++) {
      var cd = cands[ci];
      for (var line = -1; line < 5; line++) {
        if (line >= 0) {
          var L = pl.lines[line];
          if (L.k >= line + 1) continue;
          if (L.k > 0 && L.c !== cd.color) continue;
          var wcol = azWallCol(line, cd.color);
          if (pl.wall[line * 5 + wcol]) continue;
        }
        var val = azEvalPick(s, seat, cd.color, cd.tiles, line);
        if (cd.src === 'center') val += 0.05;
        if (val > bestVal) {
          bestVal = val;
          bestAction = { type: 'pick', src: cd.src, idx: cd.idx, color: cd.color, line: line };
        }
      }
    }
    return bestAction;
  }

  var PLUGIN_AZ = buildPlugin(AZ_META, {
    createState: azCreate, applyAction: azApply, projectForPlayer: azProject,
    normalize: azNormalize, nextBotAction: azBot
  });

  /* =====================================================================
     Exports
     ===================================================================== */
  var GAMES = {
    quoridor: PLUGIN_QD,
    cantstop: PLUGIN_CS,
    pointsalad: PLUGIN_PS,
    gangoffour: PLUGIN_GF,
    quixo: PLUGIN_QX,
    azul: PLUGIN_AZ
  };
  var KEYS = ['quoridor', 'cantstop', 'pointsalad', 'gangoffour', 'quixo', 'azul'];

  var PACK = {
    VERSION: VERSION,
    keys: KEYS,
    games: GAMES,
    quoridor: PLUGIN_QD,
    cantstop: PLUGIN_CS,
    pointsalad: PLUGIN_PS,
    gangoffour: PLUGIN_GF,
    quixo: PLUGIN_QX,
    azul: PLUGIN_AZ,
    data: {
      qdSizes: { speed: 7, classic: 9 },
      qdWalls: { speed: 5, classic: 10 },
      psVeg: PS_VEG,
      psConds: PS_CONDS,
      psCardClassic: PS_CARD_CLASSIC,
      psCardSpeed: PS_CARD_SPEED,
      gfCards: GF_CARD,
      gfColors: GF_COLORS,
      gfMultiId: GF_MULTI_ID,
      azColors: AZ_COLORS,
      azEmoji: AZ_EMOJI,
      azFloorPts: AZ_FLOOR_PTS
    },
    helpers: {
      clone: clone,
      toArr: toArr,
      shuffleArr: shuffleArr,
      qdSize: qdSize,
      qdWallStock: qdWallStock,
      qdSide: qdSide,
      qdStartPos: qdStartPos,
      qdGoalReached: qdGoalReached,
      qdDist: qdDist,
      qdDistFrom: qdDistFrom,
      qdMoves: qdMoves,
      qdWallOk: qdWallOk,
      qdBlocked: qdBlocked,
      csHeights: csHeights,
      csSim: csSim,
      csTargetTracks: csTargetTracks,
      psCardDef: psCardDef,
      psCondPoints: psCondPoints,
      psScoreOf: psScoreOf,
      gfCard: gfCard,
      gfClassify: gfClassify,
      gfBeats: gfBeats,
      gfPenalty: gfPenalty,
      gfComboLabel: gfComboLabel,
      qxMarks: qxMarks,
      qxSource: qxSource,
      qxPush: qxPush,
      qxMoves: qxMoves,
      qxWinLine: qxWinLine,
      azWallCol: azWallCol,
      azWallScore: azWallScore,
      azBonuses: azBonuses,
      azHasFullRow: azHasFullRow
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = PACK;
  root.BH_G14 = PACK;

  /* BH_PLUGINS 가 이미 로드돼 있으면 자동 등록 (이미 등록된 key 는 건너뜀) */
  try {
    if (root.BH_PLUGINS && typeof root.BH_PLUGINS.register === 'function') {
      for (var ki = 0; ki < KEYS.length; ki++) {
        var kk = KEYS[ki];
        if (!root.BH_PLUGINS.has(kk)) root.BH_PLUGINS.register(GAMES[kk]);
      }
    }
  } catch (e) { /* 레지스트리 등록 실패는 모듈 사용을 막지 않는다 */ }

})(typeof window !== 'undefined' ? window : globalThis);
