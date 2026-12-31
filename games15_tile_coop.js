/* =====================================================================
   GAMES 15 — 🧩 타일·타일·협력·추리 6종 독립 플러그인 모듈 (추가 엄선2)
     1. blokus      🟦 코너 블록 (2~4인)     — 폴리오미노 조각, 코너 시작·꼭짓점 연결(변 접촉 금지)
     2. kingdomino  🏰 영토 도미노 (2~4인)   — 2칸 지형 타일 드래프트 · 영토 연결 · 크기×왕관
     3. patchwork   🧵 조각보 공방 (2인)     — 원형 트랙 조각 선택 · 시간 이동 · 단추 수입 · 빈칸 감점
     4. justone     🗣️ 딱 한 단어 (3~7인)    — 협력 단어 맞히기 · 중복/유사 힌트 자동 제거
     5. wavelength  🎚️ 마음의 다이얼 (2~8인)  — 스펙트럼 양극단 · 숨겨진 타깃 구간 · 4/3/2/0점
     6. decrypto    🔐 신호 해독 (4~8인)     — 팀 비밀 키워드 · 3자리 코드 힌트 · 해독/가로채기

   전 게임 ⚡ speed / 👑 classic 2모드 · 봇 AI · 비밀 마스킹(projectForPlayer) · RTDB normalize · JSON 안전 저장 지원.

   Standalone module (parallel-safe — does NOT touch engine.js / protocol.js / app.js / index.html):
     window.BH_G15   /   Node module.exports
   Plugin contract (BH_PLUGINS 호환, 7개 필수 메서드):
     meta, modes, createState(players, setup, rng), applyAction(state, seat, action, rng),
     projectForPlayer(state, seat), normalize(state), nextBotAction(state, seat, rng),
     renderView(state, seat), onAction(state, seat, action)
   Root 가 BH_PLUGINS 를 갖고 있으면 로드 시 6종을 자동 등록한다(이미 있으면 건너뜀).

   모든 테마·문구·단어·스펙트럼·조각은 오리지널 창작물이며 원작의 고유 일러스트/문구를 베끼지 않았다.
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

  /* 인원/이름/봇 파싱 공통 */
  function roster(players, setup, minN, maxN) {
    setup = setup || {};
    var names = [], bots = [], i;
    if (Array.isArray(players)) {
      for (i = 0; i < players.length; i++) {
        var p = players[i];
        if (typeof p === 'string') { names.push(p.slice(0, 12)); bots.push(false); }
        else if (p && typeof p === 'object') { names.push(String(p.name || ('플레이어' + (i + 1))).slice(0, 12)); bots.push(!!p.bot); }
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
  function badAction(state, err) { return { ok: false, error: err || 'bad_action', state: state }; }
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
     1) BLOKUS — 🟦 코너 블록  (2~4인)
        자유 폴리오미노(1~5칸) 조각을 8방향(회전·반전)으로 배치.
        · 첫 조각은 내 모서리 칸을 반드시 덮어야 한다.
        · 이후 조각은 내 조각과 꼭짓점(대각선)으로 최소 1칸 닿아야 하고,
          내 조각과 변(상하좌우)으로는 닿으면 안 된다. (상대 조각과의 변 접촉은 허용)
        · 더 놓을 수 없는 플레이어는 패스(=탈락, 보드는 채워지기만 하므로 영구).
        · 점수 = 놓은 칸 수 + (조각 전부 사용 보너스 +15)
        ⚡ speed: 14×14 · 압축 9조각(1~4칸)   /   👑 classic: 20×20 · 21조각(1~5칸)
     ===================================================================== */
  var BL_DEFS = [
    { name: '모노', rows: ['#'] },
    { name: '도미노', rows: ['##'] },
    { name: '일자 삼', rows: ['###'] },
    { name: '꺾임 삼', rows: ['##', '#.'] },
    { name: '네모', rows: ['##', '##'] },
    { name: '일자 사', rows: ['####'] },
    { name: 'T 사', rows: ['###', '.#.'] },
    { name: 'L 사', rows: ['#.', '#.', '##'] },
    { name: '지그 사', rows: ['##.', '.##'] },
    { name: 'F 오', rows: ['.##', '##.', '.#.'] },
    { name: 'I 오', rows: ['#####'] },
    { name: 'L 오', rows: ['#...', '####'] },
    { name: 'P 오', rows: ['##', '##', '#.'] },
    { name: 'N 오', rows: ['.#', '.#', '##', '#.'] },
    { name: 'T 오', rows: ['###', '.#.', '.#.'] },
    { name: 'U 오', rows: ['#.#', '###'] },
    { name: 'V 오', rows: ['#..', '#..', '###'] },
    { name: 'W 오', rows: ['#..', '##.', '.##'] },
    { name: 'X 오', rows: ['.#.', '###', '.#.'] },
    { name: 'Y 오', rows: ['.#..', '####'] },
    { name: 'Z 오', rows: ['##.', '.#.', '.##'] }
  ];
  function blParseRows(rows) {
    var cells = [];
    for (var r = 0; r < rows.length; r++) {
      for (var c = 0; c < rows[r].length; c++) if (rows[r].charAt(c) === '#') cells.push([r, c]);
    }
    return cells;
  }
  function blNorm(cells) {
    var minR = Infinity, minC = Infinity, i;
    for (i = 0; i < cells.length; i++) {
      if (cells[i][0] < minR) minR = cells[i][0];
      if (cells[i][1] < minC) minC = cells[i][1];
    }
    var out = [];
    for (i = 0; i < cells.length; i++) out.push([cells[i][0] - minR, cells[i][1] - minC]);
    out.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    return out;
  }
  function blKeyNorm(cells) { var n = blNorm(cells); var s = ''; for (var i = 0; i < n.length; i++) s += n[i][0] + ',' + n[i][1] + ';'; return s; }
  function blKeyRaw(cells) {
    var t = cells.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    var s = ''; for (var i = 0; i < t.length; i++) s += t[i][0] + ',' + t[i][1] + ';'; return s;
  }
  function blRot(cells) { return cells.map(function (p) { return [p[1], -p[0]]; }); }
  function blFlip(cells) { return cells.map(function (p) { return [p[0], -p[1]]; }); }
  function blOrientations(cells) {
    var seen = {}, list = [];
    for (var f = 0; f < 2; f++) {
      var base = f ? blFlip(cells) : cells.slice();
      for (var r = 0; r < 4; r++) {
        var sh = blNorm(base);
        var k = blKeyNorm(sh);
        if (!seen[k]) { seen[k] = 1; list.push(sh); }
        base = blRot(base);
      }
    }
    return list;
  }
  function blVariants(orients) {
    var seen = {}, list = [];
    for (var oi = 0; oi < orients.length; oi++) {
      var o = orients[oi];
      for (var k = 0; k < o.length; k++) {
        var offs = [];
        for (var i = 0; i < o.length; i++) offs.push([o[i][0] - o[k][0], o[i][1] - o[k][1]]);
        var key = blKeyRaw(offs);
        if (!seen[key]) { seen[key] = 1; list.push(offs); }
      }
    }
    return list;
  }
  var BL_PIECES = (function () {
    var out = [];
    for (var i = 0; i < BL_DEFS.length; i++) {
      var cells = blParseRows(BL_DEFS[i].rows);
      var orients = blOrientations(cells);
      var keys = {};
      for (var o = 0; o < orients.length; o++) keys[blKeyNorm(orients[o])] = 1;
      out.push({
        name: BL_DEFS[i].name, cells: blNorm(cells), size: cells.length,
        orients: orients, oriKeys: keys, variants: blVariants(orients)
      });
    }
    return out;
  })();
  var BL_SPEED_COUNT = 9;

  function blCreate(players, setup, rng) {
    var ro = roster(players, setup, 2, 4);
    var gameMode = modeOf(setup);
    var n = ro.n;
    var size = gameMode === 'classic' ? 20 : 14;
    var pieceCount = gameMode === 'classic' ? BL_PIECES.length : BL_SPEED_COUNT;
    var maskInit = (1 << pieceCount) - 1;
    var pls = [];
    for (var i = 0; i < n; i++) {
      pls.push({ name: ro.names[i], bot: !!ro.bots[i], mask: maskInit, placed: 0, started: 0, out: 0, score: 0 });
    }
    var cornerOrder = n === 2 ? [0, 2] : (n === 3 ? [0, 1, 2] : [0, 1, 2, 3]);
    var cornerCells = [0, size - 1, size * size - 1, (size - 1) * size];
    var corner = [];
    for (i = 0; i < n; i++) corner.push(cornerCells[cornerOrder[i]]);
    return {
      v: VERSION, key: 'blokus', gameMode: gameMode, n: n, size: size, pieceCount: pieceCount,
      players: pls, board: fill(size * size, 0), corner: corner,
      turn: 0, turnCount: 0, phase: 'play', seq: 0, over: false, winner: -1, tied: [],
      lastEvent: { type: 'start', seat: 0, msg: '코너 블록 시작! ' + (gameMode === 'classic' ? '20×20 · 21조각' : '14×14 · 9조각') + ' — 내 모서리부터 놓으세요' }
    };
  }
  function blEnd(s) {
    var n = s.n, best = -1e9, i, winners = [];
    for (i = 0; i < n; i++) {
      var p = s.players[i];
      var sc = p.placed + (p.mask === 0 ? 15 : 0);
      p.score = sc;
      if (sc > best) best = sc;
    }
    for (i = 0; i < n; i++) if (s.players[i].score === best) winners.push(i);
    s.phase = 'over'; s.over = true;
    s.winner = winners.length === 1 ? winners[0] : -1;
    s.tied = winners.length > 1 ? winners : [];
    s.lastEvent = {
      type: 'end', seat: winners.length === 1 ? winners[0] : -1,
      msg: '게임 종료! ' + (winners.length === 1 ? s.players[winners[0]].name + ' 님 승리 (' + best + '점)' : '공동 우승 (' + best + '점)')
    };
  }
  function blNextTurn(s) {
    var n = s.n, i, anyIn = false;
    for (i = 0; i < n; i++) if (!s.players[i].out) anyIn = true;
    if (!anyIn) { blEnd(s); return; }
    for (var k = 1; k <= n; k++) {
      var cand = (s.turn + k) % n;
      if (!s.players[cand].out) { s.turn = cand; return; }
    }
    blEnd(s);
  }
  /* 셀 배치 규칙 검사 (보드 변형 없음) */
  function blTestCells(board, size, own, cornerIdx, started, flat) {
    var i, diag = 0, orth = 0, hasCorner = false;
    for (i = 0; i < flat.length; i++) {
      if (flat[i] < 0 || flat[i] >= board.length) return null;
      if (board[flat[i]] !== 0) return null;
    }
    for (i = 0; i < flat.length; i++) {
      var idx = flat[i];
      var r = Math.floor(idx / size), c = idx % size;
      if (idx === cornerIdx) hasCorner = true;
      if (r > 0 && board[idx - size] === own) orth++;
      if (r < size - 1 && board[idx + size] === own) orth++;
      if (c > 0 && board[idx - 1] === own) orth++;
      if (c < size - 1 && board[idx + 1] === own) orth++;
      if (r > 0 && c > 0 && board[idx - size - 1] === own) diag++;
      if (r > 0 && c < size - 1 && board[idx - size + 1] === own) diag++;
      if (r < size - 1 && c > 0 && board[idx + size - 1] === own) diag++;
      if (r < size - 1 && c < size - 1 && board[idx + size + 1] === own) diag++;
    }
    if (!started) {
      if (!hasCorner) return null;
    } else {
      if (orth > 0) return null;
      if (diag === 0) return null;
    }
    return { diag: diag };
  }
  function blApplyPlace(s, seat, pieceIdx, cells) {
    var size = s.size, own = seat + 1, p = s.players[seat];
    if (!isInt(pieceIdx) || pieceIdx < 0 || pieceIdx >= s.pieceCount) return 'bad_piece';
    if (!((p.mask >> pieceIdx) & 1)) return 'piece_used';
    var piece = BL_PIECES[pieceIdx];
    if (!Array.isArray(cells) || cells.length !== piece.size) return 'bad_shape';
    var seen = {}, abs = [], flat = [], i;
    for (i = 0; i < cells.length; i++) {
      var cc = cells[i];
      if (!Array.isArray(cc) || cc.length !== 2 || !isInt(cc[0]) || !isInt(cc[1])) return 'bad_shape';
      var r = cc[0], c = cc[1];
      if (r < 0 || r >= size || c < 0 || c >= size) return 'out_of_bounds';
      var idx = r * size + c;
      if (seen[idx]) return 'duplicate_cell';
      seen[idx] = 1;
      if (s.board[idx] !== 0) return 'occupied';
      abs.push([r, c]); flat.push(idx);
    }
    if (!piece.oriKeys[blKeyNorm(abs)]) return 'bad_shape';
    var test = blTestCells(s.board, size, own, s.corner[seat], !!p.started, flat);
    if (!test) return p.started ? 'invalid_corner_rule' : 'first_move_corner';
    for (i = 0; i < flat.length; i++) s.board[flat[i]] = own;
    p.mask = p.mask & ~(1 << pieceIdx);
    p.placed += piece.size;
    p.started = 1;
    if (p.mask === 0) p.out = 1;
    return null;
  }
  function blApply(state, seat, action, rng) {
    if (!state || state.phase !== 'play' || state.over) return badAction(state, 'game_over');
    if (!isInt(seat) || seat < 0 || seat >= state.n) return badAction(state, 'bad_seat');
    if (seat !== state.turn) return badAction(state, 'not_your_turn');
    if (!action || typeof action !== 'object') return badAction(state, 'bad_action');
    var s = clone(state);
    var p = s.players[seat];
    if (action.type === 'pass') {
      if (p.out) return badAction(state, 'already_out');
      p.out = 1;
      s.turnCount = num(s.turnCount, 0) + 1;
      bumpSeq(s);
      s.lastEvent = { type: 'pass', seat: seat, msg: p.name + ' 님이 패스 — 더 놓을 조각이 없어요' };
      blNextTurn(s);
      return okState(s);
    }
    if (action.type !== 'place') return badAction(state, 'bad_action');
    var err = blApplyPlace(s, seat, action.piece, action.cells);
    if (err) return badAction(state, err);
    s.turnCount = num(s.turnCount, 0) + 1;
    bumpSeq(s);
    s.lastEvent = { type: 'place', seat: seat, msg: p.name + ' 님이 [' + BL_PIECES[action.piece].name + '] 조각을 놓았어요' };
    blNextTurn(s);
    return okState(s);
  }
  function blCandidates(s, seat, cap) {
    var size = s.size, board = s.board, p = s.players[seat], own = seat + 1;
    var res = [], seenAbs = {};
    var list = [], pi;
    for (pi = 0; pi < s.pieceCount; pi++) if ((p.mask >> pi) & 1) list.push(pi);
    var cornerIdx = s.corner[seat];
    if (!p.started) {
      var cr = Math.floor(cornerIdx / size), cc = cornerIdx % size;
      for (var a = 0; a < list.length; a++) {
        var piece = BL_PIECES[list[a]];
        for (var v = 0; v < piece.variants.length; v++) {
          var offs = piece.variants[v], flat = [], cells = [], okb = true;
          for (var k = 0; k < offs.length; k++) {
            var rr = cr + offs[k][0], c2 = cc + offs[k][1];
            if (rr < 0 || rr >= size || c2 < 0 || c2 >= size) { okb = false; break; }
            flat.push(rr * size + c2); cells.push([rr, c2]);
          }
          if (!okb) continue;
          var key = flat.slice().sort(function (x, y) { return x - y; }).join(',');
          if (seenAbs[key]) continue;
          var tst = blTestCells(board, size, own, cornerIdx, false, flat);
          if (!tst) continue;
          seenAbs[key] = 1;
          res.push({ piece: list[a], cells: cells, size: piece.size, diag: tst.diag });
          if (res.length >= cap) return res;
        }
      }
      return res;
    }
    /* frontier: 내 조각과 대각선으로 닿고, 내 조각과 변으로 닿지 않는 빈칸 */
    var frontier = [];
    for (var idx = 0; idx < board.length; idx++) {
      if (board[idx] !== 0) continue;
      var fr = Math.floor(idx / size), fc = idx % size;
      var d = false, o = false;
      if (fr > 0 && fc > 0 && board[idx - size - 1] === own) d = true;
      if (fr > 0 && fc < size - 1 && board[idx - size + 1] === own) d = true;
      if (fr < size - 1 && fc > 0 && board[idx + size - 1] === own) d = true;
      if (fr < size - 1 && fc < size - 1 && board[idx + size + 1] === own) d = true;
      if (frontier.length >= 0 && d) {
        if (fr > 0 && board[idx - size] === own) o = true;
        if (fr < size - 1 && board[idx + size] === own) o = true;
        if (fc > 0 && board[idx - 1] === own) o = true;
        if (fc < size - 1 && board[idx + 1] === own) o = true;
        if (!o) frontier.push(idx);
      }
    }
    if (!frontier.length) return res;
    for (var a2 = 0; a2 < list.length; a2++) {
      var piece2 = BL_PIECES[list[a2]];
      for (var v2 = 0; v2 < piece2.variants.length; v2++) {
        var offs2 = piece2.variants[v2];
        for (var f = 0; f < frontier.length; f++) {
          var fidx = frontier[f];
          var ar = Math.floor(fidx / size), ac = fidx % size;
          var flat2 = [], cells2 = [], ok2 = true;
          for (var k2 = 0; k2 < offs2.length; k2++) {
            var rr2 = ar + offs2[k2][0], cc2 = ac + offs2[k2][1];
            if (rr2 < 0 || rr2 >= size || cc2 < 0 || cc2 >= size) { ok2 = false; break; }
            flat2.push(rr2 * size + cc2); cells2.push([rr2, cc2]);
          }
          if (!ok2) continue;
          var key2 = flat2.slice().sort(function (x, y) { return x - y; }).join(',');
          if (seenAbs[key2]) continue;
          var tst2 = blTestCells(board, size, own, cornerIdx, true, flat2);
          if (!tst2) continue;
          seenAbs[key2] = 1;
          res.push({ piece: list[a2], cells: cells2, size: piece2.size, diag: tst2.diag });
          if (res.length >= cap) return res;
        }
      }
    }
    return res;
  }
  function blBot(state, seat, rng) {
    if (state.phase !== 'play' || state.turn !== seat) return null;
    var cands = blCandidates(state, seat, 36);
    if (!cands.length) return { type: 'pass' };
    var best = cands[0], bestSc = -1e9;
    for (var i = 0; i < cands.length; i++) {
      var c = cands[i];
      var sc = c.size * 100 + c.diag * 12 + (c.size === 1 ? -30 : 0);
      if (sc > bestSc) { bestSc = sc; best = c; }
    }
    return { type: 'place', piece: best.piece, cells: best.cells };
  }
  function blProject(state, seat) { return clone(state); }
  function blNormalize(state) {
    if (!state || typeof state !== 'object') return state;
    var gameMode = state.gameMode === 'classic' ? 'classic' : 'speed';
    var n = clampInt(state.n, 2, 4, 2);
    var size = clampInt(state.size, 8, 24, gameMode === 'classic' ? 20 : 14);
    var pieceCount = clampInt(state.pieceCount, 1, BL_PIECES.length, gameMode === 'classic' ? BL_PIECES.length : BL_SPEED_COUNT);
    var bA = toArr(state.board), board = [];
    for (var i = 0; i < size * size; i++) board.push(clampInt(bA[i], 0, 4, 0));
    var pA = toArr(state.players), players = [];
    for (i = 0; i < n; i++) {
      var p = (pA[i] && typeof pA[i] === 'object') ? pA[i] : {};
      players.push({
        name: str(p.name, '플레이어' + (i + 1), 12), bot: !!p.bot,
        mask: num(p.mask, 0), placed: num(p.placed, 0), started: num(p.started, 0), out: num(p.out, 0), score: num(p.score, 0)
      });
    }
    var cA = toArr(state.corner), corner = [];
    for (i = 0; i < n; i++) corner.push(clampInt(cA[i], 0, size * size - 1, 0));
    var tA = toArr(state.tied), tied = [];
    for (i = 0; i < tA.length; i++) if (typeof tA[i] === 'number' && isFinite(tA[i])) tied.push(Math.floor(tA[i]));
    var le = (state.lastEvent && typeof state.lastEvent === 'object') ? state.lastEvent : {};
    return {
      v: num(state.v, VERSION), key: 'blokus', gameMode: gameMode, n: n, size: size, pieceCount: pieceCount,
      players: players, board: board, corner: corner,
      turn: clampInt(state.turn, 0, n - 1, 0), turnCount: num(state.turnCount, 0),
      phase: (typeof state.phase === 'string' && state.phase) ? state.phase : 'play',
      seq: num(state.seq, 0), over: state.over === true, winner: num(state.winner, -1), tied: tied,
      lastEvent: { type: str(le.type, '', 16), seat: num(le.seat, -1), msg: str(le.msg, '', 200) }
    };
  }
  var META_BLOKUS = {
    key: 'blokus', name: '🟦 코너 블록', emoji: '🟦', genre: 'tile', genreName: '타일 전략',
    min: 2, max: 4, minP: 2, maxP: 4, bots: true, botTarget: 4, minutes: 15, isNew: true,
    desc: '폴리오미노 조각을 모서리에서 시작해 꼭짓점으로만 이어 붙이는 영토 확장 전략',
    intro: '첫 조각은 내 모서리 칸을 덮어야 하고, 이후 조각은 내 조각과 꼭짓점(대각선)으로만 닿게 놓아요. 변으로 닿으면 안 돼요! 상대와는 변으로 맞닿아도 됩니다. 놓은 칸 수가 많을수록 유리하고, 조각을 전부 쓰면 +15점 보너스!',
    tags: ['블로커스', '폴리오미노', '영토', '코너', '블로커스', 'blokus'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '14×14 보드 · 압축 9조각(1~4칸)' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '20×20 보드 · 21조각(1~5칸)' }
    }
  };
  var PLUGIN_BLOKUS = buildPlugin(META_BLOKUS, {
    createState: blCreate, applyAction: blApply, projectForPlayer: blProject,
    normalize: blNormalize, nextBotAction: blBot
  });

  /* =====================================================================
     2) KINGDOMINO — 🏰 영토 도미노  (2~4인)
        2칸 지형 타일(왕관 0~3)을 라운드마다 공개 → 현재 우선순위대로 하나씩 선택 +
        내 영토에 즉시 배치(회전 가능) → 다음 라운드 우선순위는 고른 타일 번호가 낮은 순.
        · 첫 타일은 내 보드 중앙 칸을 포함해야 하고, 이후 타일은 내 영토에 변으로 이어져야 한다.
        · 점수 = 같은 지형 연결 영역의 (칸 수 × 왕관 합) 총합.
        ⚡ speed: 5×5 · 24타일 덱 · 4라운드   /   👑 classic: 7×7 · 48타일 덱 · 6라운드
     ===================================================================== */
  var KD_TERRAINS = ['들판', '숲', '호수', '초원', '늪', '산'];
  var KD_TILES = (function () {
    var crownSets = [[0, 0], [1, 0], [0, 1], [1, 1], [2, 0], [0, 2], [2, 1], [1, 2], [3, 0], [0, 3], [3, 1], [1, 3], [2, 2]];
    var tiles = [], id = 1, tIdx = 0;
    for (var a = 0; a < 6; a++) {
      for (var b = a; b < 6; b++) {
        var variants = (a === b) ? 3 : 2;
        for (var v = 0; v < variants; v++) {
          var cs = crownSets[(tIdx * 5 + 2) % crownSets.length];
          tiles.push({ id: id, a: a + 1, ca: cs[0], b: b + 1, cb: cs[1] });
          tIdx++; id++;
        }
      }
    }
    return tiles; /* 6*3 + 15*2 = 48 */
  })();
  function kdTileById(id) {
    for (var i = 0; i < KD_TILES.length; i++) if (KD_TILES[i].id === id) return KD_TILES[i];
    return KD_TILES[0];
  }
  function kdCreate(players, setup, rng) {
    var r = rng || Math.random;
    var ro = roster(players, setup, 2, 4);
    var gameMode = modeOf(setup);
    var n = ro.n;
    var size = gameMode === 'classic' ? 7 : 5;
    var totalRounds = gameMode === 'classic' ? 6 : 4;
    var deckPool = [];
    var maxId = gameMode === 'classic' ? KD_TILES.length : 28;
    for (var i = 1; i <= maxId; i++) deckPool.push(i);
    shuffleArr(deckPool, r);
    var pls = [], boards = [];
    for (i = 0; i < n; i++) {
      pls.push({ name: ro.names[i], bot: !!ro.bots[i], score: 0, started: 0 });
      boards.push(fill(size * size, 0));
    }
    var order = [];
    for (i = 0; i < n; i++) order.push(i);
    var market = [], deckPos = 0;
    for (i = 0; i < n; i++) { market.push(deckPool[deckPos]); deckPos++; }
    return {
      v: VERSION, key: 'kingdomino', gameMode: gameMode, n: n, size: size,
      players: pls, boards: boards, market: market, pickedNum: fill(n, 0), order: order,
      round: 1, totalRounds: totalRounds, deck: deckPool, deckPos: deckPos,
      turn: order[0], turnCount: 0, phase: 'play', seq: 0, over: false, winner: -1, tied: [],
      lastEvent: { type: 'start', seat: order[0], msg: '영토 도미노 시작! 라운드 ' + totalRounds + '판 · 중앙 칸부터 영토를 넓히세요' }
    };
  }
  function kdCellVal(terrain, crowns) { return terrain + (crowns << 3); }
  function kdScoreBoard(board, size) {
    var seen = fill(size * size, 0), total = 0;
    for (var start = 0; start < board.length; start++) {
      if (seen[start] || (board[start] & 7) === 0) continue;
      var terr = board[start] & 7;
      var stack = [start], cnt = 0, crowns = 0;
      seen[start] = 1;
      while (stack.length) {
        var idx = stack.pop();
        cnt++; crowns += (board[idx] >> 3);
        var r = Math.floor(idx / size), c = idx % size;
        var nb = [];
        if (r > 0) nb.push(idx - size);
        if (r < size - 1) nb.push(idx + size);
        if (c > 0) nb.push(idx - 1);
        if (c < size - 1) nb.push(idx + 1);
        for (var k = 0; k < nb.length; k++) {
          var ni = nb[k];
          if (!seen[ni] && (board[ni] & 7) === terr) { seen[ni] = 1; stack.push(ni); }
        }
      }
      total += cnt * crowns;
    }
    return total;
  }
  function kdCheckPlace(board, size, started, r1, c1, r2, c2) {
    if (r1 < 0 || r1 >= size || c1 < 0 || c1 >= size) return false;
    if (r2 < 0 || r2 >= size || c2 < 0 || c2 >= size) return false;
    var i1 = r1 * size + c1, i2 = r2 * size + c2;
    if (board[i1] !== 0 || board[i2] !== 0) return false;
    var center = Math.floor(size / 2);
    if (!started) {
      return (r1 === center && c1 === center) || (r2 === center && c2 === center);
    }
    return kdTouches(board, size, r1, c1) || kdTouches(board, size, r2, c2);
  }
  function kdTouches(board, size, r, c) {
    if (r > 0 && board[(r - 1) * size + c] !== 0) return true;
    if (r < size - 1 && board[(r + 1) * size + c] !== 0) return true;
    if (c > 0 && board[r * size + c - 1] !== 0) return true;
    if (c < size - 1 && board[r * size + c + 1] !== 0) return true;
    return false;
  }
  function kdEnd(s) {
    var n = s.n, best = -1e9, i, winners = [];
    for (i = 0; i < n; i++) {
      var sc = kdScoreBoard(s.boards[i], s.size);
      s.players[i].score = sc;
      if (sc > best) best = sc;
    }
    for (i = 0; i < n; i++) if (s.players[i].score === best) winners.push(i);
    s.phase = 'over'; s.over = true;
    s.winner = winners.length === 1 ? winners[0] : -1;
    s.tied = winners.length > 1 ? winners : [];
    s.lastEvent = {
      type: 'end', seat: winners.length === 1 ? winners[0] : -1,
      msg: '게임 종료! ' + (winners.length === 1 ? s.players[winners[0]].name + ' 님 승리 (' + best + '점)' : '공동 우승 (' + best + '점)')
    };
  }
  function kdApply(state, seat, action, rng) {
    if (!state || state.phase !== 'play' || state.over) return badAction(state, 'game_over');
    if (!isInt(seat) || seat < 0 || seat >= state.n) return badAction(state, 'bad_seat');
    if (seat !== state.turn) return badAction(state, 'not_your_turn');
    if (!action || action.type !== 'pick') return badAction(state, 'bad_action');
    var s = clone(state);
    var tileId = action.tileId, slot = -1;
    for (var i = 0; i < s.market.length; i++) if (s.market[i] === tileId) { slot = i; break; }
    if (slot < 0) return badAction(state, 'tile_not_available');
    var r = action.r, c = action.c, dir = action.dir;
    if (!isInt(r) || !isInt(c) || (dir !== 0 && dir !== 1)) return badAction(state, 'bad_placement');
    var r2 = r + (dir === 1 ? 1 : 0), c2 = c + (dir === 0 ? 1 : 0);
    var board = s.boards[seat];
    if (!kdCheckPlace(board, s.size, !!s.players[seat].started, r, c, r2, c2)) return badAction(state, 'invalid_placement');
    var tile = kdTileById(tileId);
    board[r * s.size + c] = kdCellVal(tile.a, tile.ca);
    board[r2 * s.size + c2] = kdCellVal(tile.b, tile.cb);
    s.players[seat].started = 1;
    s.market[slot] = 0;
    s.pickedNum[seat] = tileId;
    s.turnCount = num(s.turnCount, 0) + 1;
    bumpSeq(s);
    var pname = s.players[seat].name;
    s.lastEvent = { type: 'pick', seat: seat, msg: pname + ' 님이 ' + KD_TERRAINS[tile.a - 1] + '/' + KD_TERRAINS[tile.b - 1] + ' 타일(' + tileId + '번)을 붙였어요' };
    /* 모두 골랐는지 확인 */
    var allTaken = true;
    for (i = 0; i < s.market.length; i++) if (s.market[i] !== 0) allTaken = false;
    if (!allTaken) {
      var pos = s.order.indexOf(seat);
      for (var k = 1; k <= s.n; k++) {
        var cand = s.order[(pos + k) % s.n];
        if (s.pickedNum[cand] === 0) { s.turn = cand; break; }
      }
      return okState(s);
    }
    /* 라운드 종료 */
    if (s.round >= s.totalRounds) { kdEnd(s); return okState(s); }
    var newOrder = [];
    for (i = 0; i < s.n; i++) newOrder.push(i);
    newOrder.sort(function (a, b) { return s.pickedNum[a] - s.pickedNum[b] || a - b; });
    s.order = newOrder;
    s.round = num(s.round, 1) + 1;
    s.pickedNum = fill(s.n, 0);
    for (i = 0; i < s.n; i++) {
      s.market[i] = (s.deckPos < s.deck.length) ? s.deck[s.deckPos] : (1 + (i % KD_TILES.length));
      s.deckPos = num(s.deckPos, 0) + 1;
    }
    s.turn = s.order[0];
    s.lastEvent = { type: 'round', seat: s.turn, msg: '라운드 ' + s.round + ' 시작! 우선순위: ' + s.order.map(function (x) { return s.players[x].name; }).join(' → ') };
    return okState(s);
  }
  function kdBot(state, seat, rng) {
    if (state.phase !== 'play' || state.turn !== seat) return null;
    var size = state.size, board = state.boards[seat], started = !!state.players[seat].started;
    var best = null, bestSc = -1e9;
    var dirs = [[0, 1], [0, -1], [1, 0], [-1, 0]];
    for (var m = 0; m < state.market.length; m++) {
      var tid = state.market[m];
      if (!tid) continue;
      var tile = kdTileById(tid);
      for (var r = 0; r < size; r++) {
        for (var c = 0; c < size; c++) {
          for (var d = 0; d < 4; d++) {
            var r2 = r + dirs[d][0], c2 = c + dirs[d][1];
            if (!kdCheckPlace(board, size, started, r, c, r2, c2)) continue;
            var sc = 0;
            /* 즉시 점수 휴리스틱: 같은 지형 인접 · 왕관 가중 · 영역 연결 */
            var idxs = [r * size + c, r2 * size + c2];
            var vals = [tile.a, tile.b], crs = [tile.ca, tile.cb];
            for (var q = 0; q < 2; q++) {
              var rr = Math.floor(idxs[q] / size), cc = idxs[q] % size;
              sc += crs[q] * 4 + 2;
              var nbs = [];
              if (rr > 0) nbs.push(idxs[q] - size);
              if (rr < size - 1) nbs.push(idxs[q] + size);
              if (cc > 0) nbs.push(idxs[q] - 1);
              if (cc < size - 1) nbs.push(idxs[q] + 1);
              for (var w = 0; w < nbs.length; w++) {
                var other = (nbs[w] === idxs[1 - q]) ? vals[1 - q] : (board[nbs[w]] & 7);
                if (other === vals[q]) sc += 5;
              }
            }
            sc += (tile.ca + tile.cb) * 1;
            if (sc > bestSc) {
              bestSc = sc;
              best = { type: 'pick', tileId: tid, r: r, c: c, dir: (dirs[d][0] !== 0) ? 1 : 0 };
              /* dir 만으로는 방향(위/왼쪽)이 부족 → 아래에서 r,c 보정 */
              best = { type: 'pick', tileId: tid, r: (dirs[d][0] < 0 || dirs[d][1] < 0) ? r2 : r, c: (dirs[d][0] < 0 || dirs[d][1] < 0) ? c2 : c, dir: (dirs[d][0] !== 0) ? 1 : 0 };
            }
          }
        }
      }
    }
    return best;
  }
  function kdProject(state, seat) {
    var pj = clone(state);
    if (Array.isArray(pj.deck)) pj.deck = fill(pj.deck.length, 0);
    return pj;
  }
  function kdNormalize(state) {
    if (!state || typeof state !== 'object') return state;
    var gameMode = state.gameMode === 'classic' ? 'classic' : 'speed';
    var n = clampInt(state.n, 2, 4, 2);
    var size = clampInt(state.size, 4, 9, gameMode === 'classic' ? 7 : 5);
    var totalRounds = clampInt(state.totalRounds, 1, 20, gameMode === 'classic' ? 6 : 4);
    var pA = toArr(state.players), players = [];
    for (var i = 0; i < n; i++) {
      var p = (pA[i] && typeof pA[i] === 'object') ? pA[i] : {};
      players.push({ name: str(p.name, '플레이어' + (i + 1), 12), bot: !!p.bot, score: num(p.score, 0), started: num(p.started, 0) });
    }
    var bA = toArr(state.boards), boards = [];
    for (i = 0; i < n; i++) {
      var row = toArr(bA[i]), b = [];
      for (var j = 0; j < size * size; j++) b.push(clampInt(row[j], 0, 31, 0));
      boards.push(b);
    }
    var mA = toArr(state.market), market = [];
    for (i = 0; i < n; i++) market.push(clampInt(mA[i], 0, 48, 0));
    var pkA = toArr(state.pickedNum), pickedNum = [];
    for (i = 0; i < n; i++) pickedNum.push(clampInt(pkA[i], 0, 48, 0));
    var oA = toArr(state.order), order = [];
    for (i = 0; i < n; i++) order.push(clampInt(oA[i], 0, n - 1, i));
    var dA = toArr(state.deck), deck = [];
    for (i = 0; i < dA.length; i++) deck.push(clampInt(dA[i], 0, 48, 0));
    if (!deck.length) { deck = []; for (i = 1; i <= 48; i++) deck.push(i); }
    var tA = toArr(state.tied), tied = [];
    for (i = 0; i < tA.length; i++) if (typeof tA[i] === 'number' && isFinite(tA[i])) tied.push(Math.floor(tA[i]));
    var le = (state.lastEvent && typeof state.lastEvent === 'object') ? state.lastEvent : {};
    return {
      v: num(state.v, VERSION), key: 'kingdomino', gameMode: gameMode, n: n, size: size,
      players: players, boards: boards, market: market, pickedNum: pickedNum, order: order,
      round: clampInt(state.round, 1, 20, 1), totalRounds: totalRounds, deck: deck, deckPos: clampInt(state.deckPos, 0, deck.length, 0),
      turn: clampInt(state.turn, 0, n - 1, 0), turnCount: num(state.turnCount, 0),
      phase: (typeof state.phase === 'string' && state.phase) ? state.phase : 'play',
      seq: num(state.seq, 0), over: state.over === true, winner: num(state.winner, -1), tied: tied,
      lastEvent: { type: str(le.type, '', 16), seat: num(le.seat, -1), msg: str(le.msg, '', 200) }
    };
  }
  var META_KINGDOMINO = {
    key: 'kingdomino', name: '🏰 영토 도미노', emoji: '🏰', genre: 'tile', genreName: '타일 드래프트',
    min: 2, max: 4, minP: 2, maxP: 4, bots: true, botTarget: 4, minutes: 15, isNew: true,
    desc: '2칸 지형 타일을 골라 내 영토에 이어 붙이고, 연결 영역 크기×왕관으로 점수를 내는 타일 드래프트',
    intro: '라운드마다 공개된 2칸 지형 타일을 우선순위대로 하나씩 고르고 즉시 내 영토에 붙여요. 첫 타일은 보드 중앙 칸을 포함해야 하고, 다음 타일은 내 영토에 변으로 이어져야 해요. 같은 지형이 연결된 영역의 (칸 수 × 왕관 합)이 점수! 고른 타일 번호가 낮을수록 다음 라운드에 먼저 고릅니다.',
    tags: ['킹도미노', '도미노', '영토', '드래프트', '타일', 'kingdomino'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '5×5 보드 · 24타일 덱 · 4라운드' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '7×7 보드 · 48타일 덱 · 6라운드' }
    }
  };
  var PLUGIN_KINGDOMINO = buildPlugin(META_KINGDOMINO, {
    createState: kdCreate, applyAction: kdApply, projectForPlayer: kdProject,
    normalize: kdNormalize, nextBotAction: kdBot
  });

  /* =====================================================================
     3) PATCHWORK — 🧵 조각보 공방  (2인)
        원형 트랙에 놓인 조각 중 커서 앞 3개 중 하나를 골라(단추 비용 지불 → 시간 이동)
        내 조각보에 배치. 시간이 뒤처진 사람이 다음 차례(연속 턴 가능).
        타임트랙의 단추 수입 칸을 지나면 단추를 받는다. 양쪽 모두 트랙 끝 또는 조각 소진 시 종료.
        최종 점수 = 남은 단추 − (빈칸 × 2) + (보드 완성 보너스 +7)
        ⚡ speed: 7×7 · 트랙 20칸   /   👑 classic: 9×9 · 트랙 30칸
     ===================================================================== */
  var PW_DEFS = [
    { name: '한 칸', rows: ['#'], cost: 1, time: 1 },
    { name: '두 칸', rows: ['##'], cost: 1, time: 1 },
    { name: '세로 세 칸', rows: ['#', '#', '#'], cost: 2, time: 2 },
    { name: '꺾임 세 칸', rows: ['##', '#.'], cost: 2, time: 2 },
    { name: '가로 네 칸', rows: ['####'], cost: 3, time: 2 },
    { name: '네모', rows: ['##', '##'], cost: 3, time: 3 },
    { name: 'T 네 칸', rows: ['###', '.#.'], cost: 2, time: 3 },
    { name: 'L 네 칸', rows: ['###', '#..'], cost: 3, time: 3 },
    { name: '지그 네 칸', rows: ['##.', '.##'], cost: 3, time: 3 },
    { name: '긴 L 네 칸', rows: ['#.', '#.', '##'], cost: 3, time: 3 },
    { name: '2×3 큰 조각', rows: ['###', '###'], cost: 5, time: 4 },
    { name: '세로 2×3', rows: ['##', '##', '##'], cost: 5, time: 4 },
    { name: '긴 다섯 칸', rows: ['#####'], cost: 5, time: 3 },
    { name: 'U 다섯 칸', rows: ['###', '#.#'], cost: 4, time: 3 },
    { name: '둥근 L 네 칸', rows: ['#..', '###'], cost: 3, time: 3 },
    { name: 'Z 다섯 칸', rows: ['##.', '.#.', '.##'], cost: 4, time: 4 },
    { name: 'T 다섯 칸', rows: ['###', '.#.', '.#.'], cost: 5, time: 4 },
    { name: '오른 T 네 칸', rows: ['#.', '##', '#.'], cost: 2, time: 3 }
  ];
  var PW_PIECES = (function () {
    var out = [];
    for (var i = 0; i < PW_DEFS.length; i++) {
      var base = blNorm(blParseRows(PW_DEFS[i].rows));
      var rots = [base];
      var cur = base;
      for (var r = 0; r < 3; r++) { cur = blNorm(blRot(cur)); rots.push(cur); }
      var maxR = 0, maxC = 0;
      for (var k = 0; k < base.length; k++) { if (base[k][0] > maxR) maxR = base[k][0]; if (base[k][1] > maxC) maxC = base[k][1]; }
      out.push({ id: i + 1, name: PW_DEFS[i].name, cost: PW_DEFS[i].cost, time: PW_DEFS[i].time, size: base.length, rots: rots, h: maxR + 1, w: maxC + 1 });
    }
    return out;
  })();
  var PW_RING_LEN = PW_PIECES.length;
  var PW_INCOME_MARKS = [4, 8, 12, 16, 20, 24, 28, 32, 36];
  var PW_INCOME_VALS = [1, 1, 2, 2, 3, 3, 4, 4, 5];
  function pwIncomeBetween(from, to) {
    var sum = 0;
    for (var i = 0; i < PW_INCOME_MARKS.length; i++) {
      var m = PW_INCOME_MARKS[i];
      if (m > from && m <= to) sum += PW_INCOME_VALS[i];
    }
    return sum;
  }
  function pwPiece(id) { return PW_PIECES[clampInt(id, 1, PW_PIECES.length, 1) - 1]; }
  function pwCreate(players, setup, rng) {
    var r = rng || Math.random;
    var ro = roster(players, setup, 2, 2);
    var gameMode = modeOf(setup);
    var n = ro.n;
    var size = gameMode === 'classic' ? 9 : 7;
    var trackLen = gameMode === 'classic' ? 30 : 20;
    var ring = [];
    for (var i = 1; i <= PW_RING_LEN; i++) ring.push(i);
    shuffleArr(ring, r);
    var pls = [], boards = [];
    for (i = 0; i < n; i++) {
      pls.push({ name: ro.names[i], bot: !!ro.bots[i], buttons: 5, time: 0, done: 0, filled: 0, score: 0 });
      boards.push(fill(size * size, 0));
    }
    return {
      v: VERSION, key: 'patchwork', gameMode: gameMode, n: n, size: size, trackLen: trackLen,
      players: pls, boards: boards, ring: ring, cursor: 0,
      turn: 0, turnCount: 0, phase: 'play', seq: 0, over: false, winner: -1, tied: [],
      lastEvent: { type: 'start', seat: 0, msg: '조각보 공방 시작! 단추 5개 · 타임트랙 ' + trackLen + '칸 · 뒤처진 사람이 먼저 놓아요' }
    };
  }
  function pwAvail(s) {
    var out = [], len = s.ring.length;
    for (var k = 0; k < len && out.length < 3; k++) {
      var idx = (s.cursor + k) % len;
      if (s.ring[idx] !== 0) out.push(idx);
    }
    return out;
  }
  function pwFits(board, size, rotCells, r, c) {
    for (var k = 0; k < rotCells.length; k++) {
      var rr = r + rotCells[k][0], cc = c + rotCells[k][1];
      if (rr < 0 || rr >= size || cc < 0 || cc >= size) return false;
      if (board[rr * size + cc] !== 0) return false;
    }
    return true;
  }
  function pwFinalScore(p, size) {
    return p.buttons - 2 * (size * size - p.filled) + (p.filled === size * size ? 7 : 0);
  }
  function pwEnd(s) {
    var best = -1e9, winners = [], i;
    for (i = 0; i < s.n; i++) {
      var p = s.players[i];
      var sc = pwFinalScore(p, s.size);
      p.score = sc;
      if (sc > best) best = sc;
    }
    for (i = 0; i < s.n; i++) if (s.players[i].score === best) winners.push(i);
    s.phase = 'over'; s.over = true;
    s.winner = winners.length === 1 ? winners[0] : -1;
    s.tied = winners.length > 1 ? winners : [];
    s.lastEvent = {
      type: 'end', seat: winners.length === 1 ? winners[0] : -1,
      msg: '조각보 완성! ' + (winners.length === 1 ? s.players[winners[0]].name + ' 님 승리 (' + best + '점)' : '공동 우승 (' + best + '점)')
    };
  }
  function pwAdvance(s, mover) {
    var active = [];
    for (var i = 0; i < s.n; i++) if (!s.players[i].done) active.push(i);
    if (!active.length) { pwEnd(s); return; }
    if (active.length === 1) { s.turn = active[0]; return; }
    var a = s.players[0].time, b = s.players[1].time;
    if (a < b) s.turn = 0;
    else if (b < a) s.turn = 1;
    else s.turn = 1 - mover;
  }
  function pwRingCleared(s) {
    for (var i = 0; i < s.ring.length; i++) if (s.ring[i] !== 0) return false;
    return true;
  }
  function pwApply(state, seat, action, rng) {
    if (!state || state.phase !== 'play' || state.over) return badAction(state, 'game_over');
    if (!isInt(seat) || seat < 0 || seat >= state.n) return badAction(state, 'bad_seat');
    if (seat !== state.turn) return badAction(state, 'not_your_turn');
    if (!action || typeof action !== 'object') return badAction(state, 'bad_action');
    var s = clone(state);
    var p = s.players[seat];
    var avail = pwAvail(s);
    if (!avail.length) { pwEnd(s); return okState(s); }
    var i;
    if (action.type === 'skip') {
      var gi = avail[0];
      s.ring[gi] = 0;
      s.cursor = (gi + 1) % s.ring.length;
      s.turnCount = num(s.turnCount, 0) + 1;
      bumpSeq(s);
      s.lastEvent = { type: 'skip', seat: seat, msg: p.name + ' 님이 놓을 수 없어 [' + pwPiece(state.ring[gi]).name + '] 조각을 건너뛰었어요' };
      if (pwRingCleared(s)) { pwEnd(s); return okState(s); }
      pwAdvance(s, seat);
      return okState(s);
    }
    if (action.type !== 'take') return badAction(state, 'bad_action');
    var pieceId = action.piece;
    var ringIdx = -1;
    for (i = 0; i < avail.length; i++) if (s.ring[avail[i]] === pieceId) { ringIdx = avail[i]; break; }
    if (ringIdx < 0) return badAction(state, 'piece_not_available');
    var def = pwPiece(pieceId);
    if (p.buttons < def.cost) return badAction(state, 'not_enough_buttons');
    var rot = isInt(action.rot) ? action.rot : 0;
    if (rot < 0 || rot > 3) return badAction(state, 'bad_rotation');
    var r = action.r, c = action.c;
    if (!isInt(r) || !isInt(c)) return badAction(state, 'bad_placement');
    var board = s.boards[seat];
    var rotCells = def.rots[rot];
    if (!pwFits(board, s.size, rotCells, r, c)) return badAction(state, 'invalid_placement');
    for (i = 0; i < rotCells.length; i++) board[(r + rotCells[i][0]) * s.size + (c + rotCells[i][1])] = 1;
    p.buttons -= def.cost;
    p.filled += def.size;
    var oldT = p.time;
    var newT = Math.min(s.trackLen, oldT + def.time);
    var inc = pwIncomeBetween(oldT, newT);
    p.time = newT;
    p.buttons += inc;
    if (newT >= s.trackLen) p.done = 1;
    s.ring[ringIdx] = 0;
    s.cursor = (ringIdx + 1) % s.ring.length;
    s.turnCount = num(s.turnCount, 0) + 1;
    bumpSeq(s);
    s.lastEvent = {
      type: 'take', seat: seat,
      msg: p.name + ' 님이 [' + def.name + '] 조각을 놓았어요 — 단추 ' + def.cost + ' 지불' + (inc ? ' · 수입 +' + inc : '') + ' · 시간 ' + newT
    };
    if (pwRingCleared(s)) { pwEnd(s); return okState(s); }
    pwAdvance(s, seat);
    return okState(s);
  }
  function pwBot(state, seat, rng) {
    if (state.phase !== 'play' || state.turn !== seat) return null;
    var p = state.players[seat], size = state.size, board = state.boards[seat];
    var avail = pwAvail(state);
    if (!avail.length) return null;
    var best = null, bestSc = -1e9;
    for (var a = 0; a < avail.length; a++) {
      var pid = state.ring[avail[a]];
      var def = pwPiece(pid);
      if (p.buttons < def.cost) continue;
      for (var rot = 0; rot < 4; rot++) {
        var cells = def.rots[rot];
        var maxR = 0, maxC = 0;
        for (var k = 0; k < cells.length; k++) { if (cells[k][0] > maxR) maxR = cells[k][0]; if (cells[k][1] > maxC) maxC = cells[k][1]; }
        for (var r = 0; r + maxR < size; r++) {
          for (var c = 0; c + maxC < size; c++) {
            if (!pwFits(board, size, cells, r, c)) continue;
            var adj = 0;
            for (k = 0; k < cells.length; k++) {
              var rr = r + cells[k][0], cc = c + cells[k][1];
              if (rr > 0 && board[(rr - 1) * size + cc]) adj++;
              if (rr < size - 1 && board[(rr + 1) * size + cc]) adj++;
              if (cc > 0 && board[rr * size + cc - 1]) adj++;
              if (cc < size - 1 && board[rr * size + cc + 1]) adj++;
            }
            var sc = def.size * 10 + adj * 2 - def.cost;
            if (sc > bestSc) { bestSc = sc; best = { type: 'take', piece: pid, rot: rot, r: r, c: c }; }
          }
        }
      }
    }
    if (!best) return { type: 'skip' };
    return best;
  }
  function pwProject(state, seat) {
    var pj = clone(state);
    pj.ring = pj.ring.map(function (id) { return id; });
    return pj;
  }
  function pwNormalize(state) {
    if (!state || typeof state !== 'object') return state;
    var gameMode = state.gameMode === 'classic' ? 'classic' : 'speed';
    var n = clampInt(state.n, 2, 2, 2);
    var size = clampInt(state.size, 4, 12, gameMode === 'classic' ? 9 : 7);
    var trackLen = clampInt(state.trackLen, 8, 60, gameMode === 'classic' ? 30 : 20);
    var pA = toArr(state.players), players = [];
    for (var i = 0; i < n; i++) {
      var p = (pA[i] && typeof pA[i] === 'object') ? pA[i] : {};
      players.push({
        name: str(p.name, '플레이어' + (i + 1), 12), bot: !!p.bot,
        buttons: num(p.buttons, 0), time: num(p.time, 0), done: num(p.done, 0), filled: num(p.filled, 0), score: num(p.score, 0)
      });
    }
    var bA = toArr(state.boards), boards = [];
    for (i = 0; i < n; i++) {
      var row = toArr(bA[i]), b = [];
      for (var j = 0; j < size * size; j++) b.push(clampInt(row[j], 0, 1, 0));
      boards.push(b);
    }
    var rA = toArr(state.ring), ring = [];
    for (i = 0; i < rA.length; i++) ring.push(clampInt(rA[i], 0, PW_RING_LEN, 0));
    if (!ring.length) { for (i = 1; i <= PW_RING_LEN; i++) ring.push(i); }
    var tA = toArr(state.tied), tied = [];
    for (i = 0; i < tA.length; i++) if (typeof tA[i] === 'number' && isFinite(tA[i])) tied.push(Math.floor(tA[i]));
    var le = (state.lastEvent && typeof state.lastEvent === 'object') ? state.lastEvent : {};
    return {
      v: num(state.v, VERSION), key: 'patchwork', gameMode: gameMode, n: n, size: size, trackLen: trackLen,
      players: players, boards: boards, ring: ring, cursor: clampInt(state.cursor, 0, ring.length - 1, 0),
      turn: clampInt(state.turn, 0, n - 1, 0), turnCount: num(state.turnCount, 0),
      phase: (typeof state.phase === 'string' && state.phase) ? state.phase : 'play',
      seq: num(state.seq, 0), over: state.over === true, winner: num(state.winner, -1), tied: tied,
      lastEvent: { type: str(le.type, '', 16), seat: num(le.seat, -1), msg: str(le.msg, '', 200) }
    };
  }
  var META_PATCHWORK = {
    key: 'patchwork', name: '🧵 조각보 공방', emoji: '🧵', genre: 'tile', genreName: '2인 타일 퍼즐',
    min: 2, max: 2, minP: 2, maxP: 2, bots: true, botTarget: 2, minutes: 15, isNew: true,
    desc: '원형 트랙에서 조각을 골라 단추를 내고, 시간을 쓰며 내 조각보를 채우는 2인 퍼즐 대결',
    intro: '커서 앞 3개 조각 중 하나를 골라 단추를 지불하고 내 조각보에 놓아요. 조각마다 시간이 흘러 타임트랙이 앞으로 가고, 수입 칸을 지나면 단추를 받아요. 시간이 뒤처진 사람이 다음 차례를 잡으니 연속으로 놓을 수도 있어요! 빈칸은 −2점, 보드를 꽉 채우면 +7점 보너스.',
    tags: ['패치워크', '조각보', '단추', '타임트랙', '2인', 'patchwork'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '7×7 조각보 · 타임트랙 20칸' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '9×9 조각보 · 타임트랙 30칸' }
    }
  };
  var PLUGIN_PATCHWORK = buildPlugin(META_PATCHWORK, {
    createState: pwCreate, applyAction: pwApply, projectForPlayer: pwProject,
    normalize: pwNormalize, nextBotAction: pwBot
  });

  /* =====================================================================
     4) JUST ONE — 🗣️ 딱 한 단어  (3~7인 협력)
        매 라운드 정답자 1명은 제시어를 모른다(완전 마스킹!). 나머지가 각자 한 단어 힌트 제출.
        같은/포함관계(유사) 힌트는 자동으로 전부 제거 → 정답자가 보기 4개 중 1개 추측(1회).
        맞히면 팀 점수 +1. ⚡ speed: 7라운드 / 👑 classic: 13라운드
     ===================================================================== */
  var JO_WORDS = [
    { w: '사과', hints: ['과일', '빨간', '나무', '아침', '과일즙'] },
    { w: '바다', hints: ['파도', '여름', '소금', '휴가', '수평선'] },
    { w: '기차', hints: ['선로', '역', '칙칙폭폭', '여행', '기관사'] },
    { w: '우산', hints: ['비', '장마', '접이식', '소나기', '가방'] },
    { w: '고양이', hints: ['야옹', '사료', '낮잠', '캣타워', '수염'] },
    { w: '피자', hints: ['치즈', '배달', '원형', '오븐', '콜라'] },
    { w: '축구', hints: ['공', '골대', '월드컵', '호날두', '잔디'] },
    { w: '학교', hints: ['교실', '칠판', '종', '급식', '교복'] },
    { w: '병원', hints: ['주사', '의사', '진료', '처방', '간호사'] },
    { w: '커피', hints: ['카페인', '아메리카노', '원두', '잠', '스타벅스'] },
    { w: '눈사람', hints: ['겨울', '당근', '눈', '목도리', '프로스트'] },
    { w: '드럼', hints: ['스틱', '박자', '스네어', '심벌', '밴드'] },
    { w: '김치', hints: ['배추', '매운', '발효', '냉장고', '밥'] },
    { w: '지하철', hints: ['2호선', '환승', '교통카드', '역', '막차'] },
    { w: '휴대폰', hints: ['배터리', '충전', '문자', '앱', '화면'] },
    { w: '치킨', hints: ['튀김', '배달', '맥주', '닭', '후라이드'] },
    { w: '도서관', hints: ['책', '조용', '대출', '공부', '책장'] },
    { w: '산타', hints: ['크리스마스', '선물', '루돌프', '빨간옷', '굴뚝'] },
    { w: '소방차', hints: ['불', '사이렌', '빨간', '119', '호스'] },
    { w: '무지개', hints: ['비', '색깔', '일곱', '하늘', '다리'] },
    { w: '자전거', hints: ['페달', '바퀴', '핸들', '라이딩', '체인'] },
    { w: '라면', hints: ['국물', '끓는', '면', '계란', '봉지'] },
    { w: '영화관', hints: ['팝콘', '스크린', '예매', '좌석', '상영'] },
    { w: '장미', hints: ['가시', '꽃', '빨강', '향기', '발렌타인'] }
  ];
  var JO_INDEX = (function () { var m = {}; for (var i = 0; i < JO_WORDS.length; i++) m[JO_WORDS[i].w] = i; return m; })();
  function joNormHint(t) { return String(t).replace(/\s+/g, '').toLowerCase(); }
  function joCancel(hints, guesser, n) {
    var entries = [], i;
    for (i = 0; i < n; i++) if (i !== guesser) entries.push({ i: i, norm: joNormHint(hints[i]) });
    var cancel = {};
    for (var a = 0; a < entries.length; a++) {
      for (var b = a + 1; b < entries.length; b++) {
        var x = entries[a].norm, y = entries[b].norm;
        if (!x || !y) continue;
        if (x === y || x.indexOf(y) >= 0 || y.indexOf(x) >= 0) { cancel[entries[a].i] = 1; cancel[entries[b].i] = 1; }
      }
    }
    var kept = fill(n, ''), cnt = 0;
    for (i = 0; i < n; i++) {
      if (i === guesser) continue;
      if (!cancel[i] && hints[i]) { kept[i] = hints[i]; cnt++; }
    }
    return { kept: kept, cnt: cnt };
  }
  function joStartRound(s, rng) {
    var r = rng || Math.random;
    var gi = (s.round - 1) % s.n;
    s.guesser = gi;
    var wi = s.deck[s.deckPos];
    s.deckPos = num(s.deckPos, 0) + 1;
    if (wi === undefined || wi < 0 || wi >= JO_WORDS.length) wi = 0;
    var wordObj = JO_WORDS[wi];
    s.word = wordObj.w;
    var opts = [wordObj.w], used = {};
    used[wordObj.w] = 1;
    var guard = 0;
    while (opts.length < 4 && guard < 100) {
      var cand = JO_WORDS[pickIdx(r, JO_WORDS.length)].w;
      if (!used[cand]) { used[cand] = 1; opts.push(cand); }
      guard++;
    }
    while (opts.length < 4) opts.push('단어' + opts.length);
    shuffleArr(opts, r);
    s.options = opts;
    s.hints = fill(s.n, '');
    s.kept = fill(s.n, '');
    s.keptCount = 0;
    s.phase = 'hinting';
    s.turn = (gi + 1) % s.n;
    s.lastEvent = { type: 'round', seat: gi, msg: '라운드 ' + s.round + '/' + s.totalRounds + ' — ' + s.players[gi].name + ' 님이 정답자! 나머지는 한 단어 힌트를 내세요' };
  }
  function joCreate(players, setup, rng) {
    var r = rng || Math.random;
    var ro = roster(players, setup, 3, 7);
    var gameMode = modeOf(setup);
    var n = ro.n;
    var totalRounds = gameMode === 'classic' ? 13 : 7;
    var pls = [];
    for (var i = 0; i < n; i++) pls.push({ name: ro.names[i], bot: !!ro.bots[i] });
    var deck = [];
    for (i = 0; i < JO_WORDS.length; i++) deck.push(i);
    shuffleArr(deck, r);
    var s = {
      v: VERSION, key: 'justone', gameMode: gameMode, n: n, players: pls,
      phase: 'hinting', round: 1, totalRounds: totalRounds, guesser: 0, word: '',
      options: ['', '', '', ''], hints: fill(n, ''), kept: fill(n, ''), keptCount: 0,
      score: 0, perfect: 0, lastWord: '', lastGuess: '', lastCorrect: 0,
      deck: deck, deckPos: 0, turn: 1 % n, turnCount: 0, seq: 0, over: false, winner: -1, tied: [],
      lastEvent: { type: 'start', seat: 0, msg: '딱 한 단어 시작! 정답자는 제시어를 모릅니다 — 중복·유사 힌트는 사라져요' }
    };
    joStartRound(s, r);
    return s;
  }
  function joApply(state, seat, action, rng) {
    if (!state || state.phase === 'over' || state.over) return badAction(state, 'game_over');
    if (!isInt(seat) || seat < 0 || seat >= state.n) return badAction(state, 'bad_seat');
    if (!action || typeof action !== 'object') return badAction(state, 'bad_action');
    var s = clone(state), i;
    if (s.phase === 'hinting') {
      if (action.type !== 'hint') return badAction(state, 'bad_action');
      if (seat === s.guesser) return badAction(state, 'guesser_cannot_hint');
      if (s.hints[seat] !== '') return badAction(state, 'already_hinted');
      var text = str(action.text, '', 24).trim();
      if (!text) return badAction(state, 'empty_hint');
      s.hints[seat] = text;
      s.turnCount = num(s.turnCount, 0) + 1;
      bumpSeq(s);
      var allIn = true;
      for (i = 0; i < s.n; i++) if (i !== s.guesser && s.hints[i] === '') allIn = false;
      if (!allIn) {
        for (var k = 1; k <= s.n; k++) {
          var cand = (seat + k) % s.n;
          if (cand !== s.guesser && s.hints[cand] === '') { s.turn = cand; break; }
        }
        s.lastEvent = { type: 'hint', seat: seat, msg: s.players[seat].name + ' 님이 힌트를 냈어요' };
        return okState(s);
      }
      var res = joCancel(s.hints, s.guesser, s.n);
      s.kept = res.kept;
      s.keptCount = res.cnt;
      s.phase = 'guessing';
      s.turn = s.guesser;
      var removed = (s.n - 1) - res.cnt;
      s.lastEvent = { type: 'hints_done', seat: s.guesser, msg: '힌트 정리 완료! ' + res.cnt + '개 남음' + (removed > 0 ? ' (' + removed + '개 중복·유사로 제거)' : '') + ' — ' + s.players[s.guesser].name + ' 님이 추측하세요' };
      return okState(s);
    }
    if (s.phase === 'guessing') {
      if (action.type !== 'guess') return badAction(state, 'bad_action');
      if (seat !== s.guesser) return badAction(state, 'not_guesser');
      var guess = str(action.word, '', 24).trim();
      if (!guess) return badAction(state, 'empty_guess');
      var correct = (guess === s.word);
      s.lastWord = s.word;
      s.lastGuess = guess;
      s.lastCorrect = correct ? 1 : 0;
      if (correct) { s.score = num(s.score, 0) + 1; s.perfect = num(s.perfect, 0) + 1; }
      s.turnCount = num(s.turnCount, 0) + 1;
      bumpSeq(s);
      if (s.round >= s.totalRounds) {
        s.phase = 'over'; s.over = true; s.winner = -1; s.tied = [];
        s.lastEvent = { type: 'end', seat: -1, msg: '딱 한 단어 종료! 팀 점수 ' + s.score + '/' + s.totalRounds + ' — ' + (correct ? '마지막 문제도 정답!' : '마지막 문제는 아쉽게 빗나갔어요') };
        return okState(s);
      }
      s.round = num(s.round, 1) + 1;
      var prevMsg = correct ? '정답! ' + guess + ' ✓' : '아쉽게 빗나감 — 정답은 [' + s.word + ']';
      joStartRound(s, rng);
      s.lastEvent.msg = prevMsg + ' · ' + s.lastEvent.msg;
      return okState(s);
    }
    return badAction(state, 'bad_action');
  }
  function joBot(state, seat, rng) {
    if (state.phase === 'hinting') {
      if (seat === state.guesser || state.hints[seat] !== '') return null;
      var idx = JO_INDEX[state.word];
      if (idx === undefined) idx = 0;
      var pool = JO_WORDS[idx].hints;
      var pick = pool[pickIdx(rng, pool.length)] || pool[0];
      return { type: 'hint', text: pick };
    }
    if (state.phase === 'guessing') {
      if (seat !== state.guesser) return null;
      var best = state.options[0], bestSc = -1e9;
      for (var o = 0; o < state.options.length; o++) {
        var opt = state.options[o];
        var wi = JO_INDEX[opt];
        var sc = 0;
        if (wi !== undefined) {
          var hs = JO_WORDS[wi].hints;
          for (var i = 0; i < state.kept.length; i++) {
            var k = state.kept[i];
            if (!k) continue;
            if (hs.indexOf(k) >= 0) sc += 3;
            for (var h = 0; h < hs.length; h++) if (hs[h].indexOf(k) >= 0 || k.indexOf(hs[h]) >= 0) sc += 1;
          }
        }
        sc += rng() * 0.4;
        if (sc > bestSc) { bestSc = sc; best = opt; }
      }
      return { type: 'guess', word: best };
    }
    return null;
  }
  function joProject(state, seat) {
    var pj = clone(state);
    var i;
    if (Array.isArray(pj.deck)) pj.deck = fill(pj.deck.length, 0);
    if (pj.phase !== 'over') {
      if (seat === pj.guesser) pj.word = '???'; /* 정답자는 제시어를 끝까지 모른다 — 완전 마스킹 */
      if (pj.phase === 'hinting') {
        for (i = 0; i < pj.n; i++) if (i !== seat) pj.hints[i] = pj.hints[i] ? '●' : '';
        pj.kept = fill(pj.n, '');
      }
    }
    return pj;
  }
  function joNormalize(state) {
    if (!state || typeof state !== 'object') return state;
    var gameMode = state.gameMode === 'classic' ? 'classic' : 'speed';
    var n = clampInt(state.n, 3, 7, 3);
    var pA = toArr(state.players), players = [];
    var i;
    for (i = 0; i < n; i++) {
      var p = (pA[i] && typeof pA[i] === 'object') ? pA[i] : {};
      players.push({ name: str(p.name, '플레이어' + (i + 1), 12), bot: !!p.bot });
    }
    function strArr(x, len, def) {
      var a = toArr(x), out = [];
      for (var j = 0; j < len; j++) out.push(str(a[j], def, 24));
      return out;
    }
    var dA = toArr(state.deck), deck = [];
    for (i = 0; i < dA.length; i++) deck.push(clampInt(dA[i], 0, JO_WORDS.length - 1, 0));
    if (!deck.length) { for (i = 0; i < JO_WORDS.length; i++) deck.push(i); }
    var tA = toArr(state.tied), tied = [];
    for (i = 0; i < tA.length; i++) if (typeof tA[i] === 'number' && isFinite(tA[i])) tied.push(Math.floor(tA[i]));
    var le = (state.lastEvent && typeof state.lastEvent === 'object') ? state.lastEvent : {};
    return {
      v: num(state.v, VERSION), key: 'justone', gameMode: gameMode, n: n, players: players,
      phase: (typeof state.phase === 'string' && state.phase) ? state.phase : 'hinting',
      round: clampInt(state.round, 1, 30, 1), totalRounds: clampInt(state.totalRounds, 1, 30, gameMode === 'classic' ? 13 : 7),
      guesser: clampInt(state.guesser, 0, n - 1, 0), word: str(state.word, '', 24),
      options: strArr(state.options, 4, ''), hints: strArr(state.hints, n, ''), kept: strArr(state.kept, n, ''),
      keptCount: num(state.keptCount, 0), score: num(state.score, 0), perfect: num(state.perfect, 0),
      lastWord: str(state.lastWord, '', 24), lastGuess: str(state.lastGuess, '', 24), lastCorrect: num(state.lastCorrect, 0),
      deck: deck, deckPos: clampInt(state.deckPos, 0, deck.length, 0),
      turn: clampInt(state.turn, 0, n - 1, 0), turnCount: num(state.turnCount, 0),
      seq: num(state.seq, 0), over: state.over === true, winner: num(state.winner, -1), tied: tied,
      lastEvent: { type: str(le.type, '', 16), seat: num(le.seat, -1), msg: str(le.msg, '', 240) }
    };
  }
  var META_JUSTONE = {
    key: 'justone', name: '🗣️ 딱 한 단어', emoji: '🗣️', genre: 'coop', genreName: '협력 단어 추리',
    min: 3, max: 7, minP: 3, maxP: 7, bots: true, botTarget: 4, minutes: 15, isNew: true,
    desc: '정답자만 제시어를 모른 채, 모두가 한 단어 힌트를 내고 중복·유사 힌트를 피해 맞히는 협력 단어 게임',
    intro: '매 라운드 정답자 1명은 제시어를 못 봐요. 나머지가 각자 딱 한 단어만 힌트로 내고, 같은 힌트나 서로 포함되는 유사 힌트는 전부 사라져요. 남은 힌트를 보고 정답자가 보기 4개 중 하나를 고르면 돼요. 팀이 함께 점수를 쌓습니다!',
    tags: ['저스트원', '딱한단어', '협력', '단어', '힌트', 'justone'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '7라운드 · 빠른 협력 한 판' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '13라운드 · 긴 호흡 협력' }
    }
  };
  var PLUGIN_JUSTONE = buildPlugin(META_JUSTONE, {
    createState: joCreate, applyAction: joApply, projectForPlayer: joProject,
    normalize: joNormalize, nextBotAction: joBot
  });

  /* =====================================================================
     5) WAVELENGTH — 🎚️ 마음의 다이얼  (2~8인 · 2팀전 / 2인 협력)
        스펙트럼 양극단 사이(0~100) 숨겨진 타깃 중심을 출제자(psychic)만 보고 한 줄 힌트 제시.
        추측자가 다이얼 위치(0~100)를 고르면 |추측−타깃| 거리로 점수: ≤3 → 4점 · ≤8 → 3점 · ≤13 → 2점 · 그 외 0점.
        팀 점수가 목표 점수에 먼저 닿으면 승리. 2인은 한 팀 협력 모드.
        ⚡ speed: 목표 15점 · 12라운드   /   👑 classic: 목표 25점 · 20라운드
     ===================================================================== */
  var WL_POS = [12, 31, 50, 69, 88];
  var WL_SPECS = [
    { left: '뜨거움', right: '차가움', clues: ['용암', '사우나', '따뜻한 국물', '미지근한 물', '얼음물'] },
    { left: '밝음', right: '어두움', clues: ['한낮 태양', '환한 낮', '해질녘', '촛불', '깜깜한 밤'] },
    { left: '빠름', right: '느림', clues: ['번개', '고속열차', '자전거', '거북이', '달팽이'] },
    { left: '비쌈', right: '저렴', clues: ['명품 시계', '최신폰', '외식', '분식', '공짜'] },
    { left: '달콤함', right: '쓴맛', clues: ['꿀', '초콜릿', '단 사과', '진한 커피', '쓴 약'] },
    { left: '시끄러움', right: '조용함', clues: ['콘서트', '운동장', '카페', '도서관', '새벽 산속'] },
    { left: '무거움', right: '가벼움', clues: ['코끼리', '쇠덩이', '가방', '깃털', '비눗방울'] },
    { left: '높음', right: '낮음', clues: ['에베레스트', '빌딩', '아파트', '단독주택', '땅바닥'] },
    { left: '오래됨', right: '새것', clues: ['고대 유물', '골동품', '90년대', '작년', '갓 산 것'] },
    { left: '위험함', right: '안전함', clues: ['번지점프', '고속도로', '등산', '공원 산책', '방 안'] },
    { left: '자연', right: '도시', clues: ['밀림', '시골 마을', '근교', '번화가', '빌딩 숲'] },
    { left: '귀여움', right: '무서움', clues: ['강아지', '햄스터', '삐뚤 로봇', '해골', '공포 영화'] },
    { left: '여름', right: '겨울', clues: ['한여름 해변', '반팔', '간절기', '패딩', '눈보라'] },
    { left: '흔함', right: '희귀함', clues: ['공기', '흙', '무지개', '운석', '멸종 동물'] },
    { left: '단순함', right: '복잡함', clues: ['주사위', '기본 시계', '자전거', '스마트폰', '우주선'] },
    { left: '아침', right: '밤', clues: ['일출', '모닝커피', '점심', '노을', '한밤중'] },
    { left: '동물', right: '식물', clues: ['사자', '새', '다육이', '나무', '숲'] },
    { left: '전통', right: '현대', clues: ['한복', '한옥', '기와집', '아파트', 'AI 로봇'] },
    { left: '딱딱함', right: '부드러움', clues: ['바위', '쇠', '나무판', '쿠션', '솜사탕'] },
    { left: '슬픔', right: '기쁨', clues: ['장례식', '이별', '월요일 아침', '생일', '합격 발표'] },
    { left: '대중적', right: '전문적', clues: ['유행어', '대중가요', '드라마', '클래식', '학술 논문'] },
    { left: '짜게', right: '싱겁게', clues: ['간장', '젓갈', '김치', '담백한 죽', '물'] },
    { left: '강함', right: '약함', clues: ['타이슨', '무거운 쇠', '근육', '종이', '먼지'] },
    { left: '오래감', right: '짧음', clues: ['거북이', '참나무', '계절', '꽃', '번개'] },
    { left: '가까움', right: '멀음', clues: ['내 방', '앞집', '동네', '해외', '우주'] },
    { left: '맑음', right: '흐림', clues: ['쾌청한 하늘', '옅은 구름', '흐린 날', '먹구름', '장마'] },
    { left: '웃김', right: '심각함', clues: ['개그', '아재개그', '미소', '뉴스', '비극'] },
    { left: '오래된 기술', right: '첨단', clues: ['모스부호', '라디오', 'TV', '스마트폰', '메타버스'] },
    { left: '달리기', right: '멈춤', clues: ['마라톤', '전력질주', '빠른 걷기', '느린 산책', '엎드림'] },
    { left: '강한 향', right: '은은한 향', clues: ['향수', '방향제', '비누', '섬유유연제', '무향'] }
  ];
  function wlTeamMembers(s, team) {
    var out = [];
    for (var i = 0; i < s.n; i++) if (s.players[i].team === team) out.push(i);
    return out;
  }
  function wlStartRound(s, rng) {
    var r = rng || Math.random;
    var si = s.deck[s.deckPos];
    s.deckPos = num(s.deckPos, 0) + 1;
    if (si === undefined || si < 0 || si >= WL_SPECS.length) si = 0;
    s.specIdx = si;
    s.target = 20 + Math.floor(r() * 61);
    s.clue = '';
    var members = wlTeamMembers(s, s.activeTeam);
    var idx = s.teamRounds[s.activeTeam] % members.length;
    s.giver = members[idx];
    s.guesser = members.length > 1 ? members[(idx + 1) % members.length] : members[0];
    s.phase = 'clue';
    s.turn = s.giver;
    var spec = WL_SPECS[si];
    s.lastEvent = {
      type: 'round', seat: s.giver,
      msg: '라운드 ' + s.round + '/' + s.maxRounds + ' [' + spec.left + ' ↔ ' + spec.right + '] — ' + s.players[s.giver].name + ' 님이 다이얼을 보고 한 줄 힌트를 내세요'
    };
  }
  function wlCreate(players, setup, rng) {
    var r = rng || Math.random;
    var ro = roster(players, setup, 2, 8);
    var gameMode = modeOf(setup);
    var n = ro.n;
    var teamCount = n === 2 ? 1 : 2;
    var pls = [];
    for (var i = 0; i < n; i++) pls.push({ name: ro.names[i], bot: !!ro.bots[i], team: teamCount === 1 ? 0 : (i % 2) });
    var deck = [];
    for (i = 0; i < WL_SPECS.length; i++) deck.push(i);
    shuffleArr(deck, r);
    var s = {
      v: VERSION, key: 'wavelength', gameMode: gameMode, n: n, players: pls,
      teamCount: teamCount, teamScore: fill(teamCount, 0), teamRounds: fill(teamCount, 0),
      targetScore: gameMode === 'classic' ? 25 : 15, activeTeam: 0,
      giver: 0, guesser: 0, phase: 'clue', round: 1, maxRounds: gameMode === 'classic' ? 20 : 12,
      specIdx: 0, target: 50, clue: '',
      lastCenter: -1, lastGuess: -1, lastPoints: 0, lastClue: '',
      deck: deck, deckPos: 0, turn: 0, turnCount: 0, seq: 0,
      over: false, winner: -1, winnerTeam: -1, tied: [],
      lastEvent: { type: 'start', seat: 0, msg: '마음의 다이얼 시작! 숨겨진 타깃을 향해 한 줄 힌트를 주고받으세요' }
    };
    wlStartRound(s, r);
    return s;
  }
  function wlPoints(guess, target) {
    var d = Math.abs(guess - target);
    if (d <= 3) return 4;
    if (d <= 8) return 3;
    if (d <= 13) return 2;
    return 0;
  }
  function wlFinish(s) {
    var wt = -1, tied = [];
    if (s.teamCount === 1) {
      wt = s.teamScore[0] >= s.targetScore ? 0 : -1;
      tied = [];
    } else {
      if (s.teamScore[0] > s.teamScore[1]) wt = 0;
      else if (s.teamScore[1] > s.teamScore[0]) wt = 1;
      else { wt = -1; tied = [0, 1]; }
    }
    s.phase = 'over'; s.over = true; s.winnerTeam = wt; s.winner = s.teamCount === 2 ? wt : -1;
    s.tied = tied;
    var msg;
    if (s.teamCount === 1) msg = '게임 종료! 협력 점수 ' + s.teamScore[0] + '/' + s.targetScore + (wt === 0 ? ' — 목표 달성! 🎉' : ' — 목표에 못 미쳤어요');
    else msg = '게임 종료! 팀A ' + s.teamScore[0] + ' · 팀B ' + s.teamScore[1] + (wt < 0 ? ' — 무승부' : ' — ' + (wt === 0 ? '팀A' : '팀B') + ' 승리!');
    s.lastEvent = { type: 'end', seat: -1, msg: msg };
  }
  function wlApply(state, seat, action, rng) {
    if (!state || state.phase === 'over' || state.over) return badAction(state, 'game_over');
    if (!isInt(seat) || seat < 0 || seat >= state.n) return badAction(state, 'bad_seat');
    if (!action || typeof action !== 'object') return badAction(state, 'bad_action');
    var s = clone(state);
    if (s.phase === 'clue') {
      if (action.type !== 'clue') return badAction(state, 'bad_action');
      if (seat !== s.giver) return badAction(state, 'not_giver');
      var text = str(action.text, '', 44).trim();
      if (!text) return badAction(state, 'empty_clue');
      s.clue = text;
      s.phase = 'guess';
      s.turn = s.guesser;
      s.turnCount = num(s.turnCount, 0) + 1;
      bumpSeq(s);
      s.lastEvent = { type: 'clue', seat: seat, msg: s.players[seat].name + ' 님의 힌트: "' + text + '" — ' + s.players[s.guesser].name + ' 님이 다이얼을 맞혀 보세요' };
      return okState(s);
    }
    if (s.phase === 'guess') {
      if (action.type !== 'guess') return badAction(state, 'bad_action');
      if (seat !== s.guesser) return badAction(state, 'not_guesser');
      var v = action.value;
      if (typeof v !== 'number' || !isFinite(v)) return badAction(state, 'bad_value');
      v = Math.max(0, Math.min(100, Math.floor(v)));
      var pts = wlPoints(v, s.target);
      s.teamScore[s.activeTeam] += pts;
      s.lastCenter = s.target;
      s.lastGuess = v;
      s.lastPoints = pts;
      s.lastClue = s.clue;
      s.turnCount = num(s.turnCount, 0) + 1;
      bumpSeq(s);
      var prevMsg = s.players[s.guesser].name + ' 님 추측 ' + v + ' (타깃 ' + s.target + ') → ' + pts + '점!';
      s.round = num(s.round, 1) + 1;
      if (s.teamScore[s.activeTeam] >= s.targetScore || s.round > s.maxRounds) {
        wlFinish(s);
        s.lastEvent.msg = prevMsg + ' ' + s.lastEvent.msg;
        return okState(s);
      }
      s.teamRounds[s.activeTeam] = num(s.teamRounds[s.activeTeam], 0) + 1;
      s.activeTeam = s.teamCount === 2 ? 1 - s.activeTeam : 0;
      wlStartRound(s, rng);
      s.lastEvent.msg = prevMsg + ' · ' + s.lastEvent.msg;
      return okState(s);
    }
    return badAction(state, 'bad_action');
  }
  function wlBot(state, seat, rng) {
    if (state.phase === 'clue') {
      if (seat !== state.giver) return null;
      var spec = WL_SPECS[state.specIdx] || WL_SPECS[0];
      var best = 0, bd = Infinity;
      for (var i = 0; i < WL_POS.length; i++) {
        var d = Math.abs(WL_POS[i] - state.target);
        if (d < bd) { bd = d; best = i; }
      }
      return { type: 'clue', text: spec.clues[best] };
    }
    if (state.phase === 'guess') {
      if (seat !== state.guesser) return null;
      var spec2 = WL_SPECS[state.specIdx] || WL_SPECS[0];
      var idx = spec2.clues.indexOf(state.clue);
      var base = idx >= 0 ? WL_POS[idx] : 50;
      var jitter = Math.floor(rng() * 15) - 7;
      var val = base + jitter;
      if (val < 0) val = 0;
      if (val > 100) val = 100;
      return { type: 'guess', value: val };
    }
    return null;
  }
  function wlProject(state, seat) {
    var pj = clone(state);
    if (Array.isArray(pj.deck)) pj.deck = fill(pj.deck.length, 0);
    if (pj.phase !== 'over' && seat !== pj.giver) pj.target = -1; /* 타깃은 출제자에게만 공개 */
    return pj;
  }
  function wlNormalize(state) {
    if (!state || typeof state !== 'object') return state;
    var gameMode = state.gameMode === 'classic' ? 'classic' : 'speed';
    var n = clampInt(state.n, 2, 8, 2);
    var teamCount = clampInt(state.teamCount, 1, 2, n === 2 ? 1 : 2);
    var i;
    var pA = toArr(state.players), players = [];
    for (i = 0; i < n; i++) {
      var p = (pA[i] && typeof pA[i] === 'object') ? pA[i] : {};
      players.push({ name: str(p.name, '플레이어' + (i + 1), 12), bot: !!p.bot, team: clampInt(p.team, 0, teamCount - 1, 0) });
    }
    var tsA = toArr(state.teamScore), teamScore = [];
    for (i = 0; i < teamCount; i++) teamScore.push(num(tsA[i], 0));
    var trA = toArr(state.teamRounds), teamRounds = [];
    for (i = 0; i < teamCount; i++) teamRounds.push(num(trA[i], 0));
    var dA = toArr(state.deck), deck = [];
    for (i = 0; i < dA.length; i++) deck.push(clampInt(dA[i], 0, WL_SPECS.length - 1, 0));
    if (!deck.length) { for (i = 0; i < WL_SPECS.length; i++) deck.push(i); }
    var tA = toArr(state.tied), tied = [];
    for (i = 0; i < tA.length; i++) if (typeof tA[i] === 'number' && isFinite(tA[i])) tied.push(Math.floor(tA[i]));
    var le = (state.lastEvent && typeof state.lastEvent === 'object') ? state.lastEvent : {};
    return {
      v: num(state.v, VERSION), key: 'wavelength', gameMode: gameMode, n: n, players: players,
      teamCount: teamCount, teamScore: teamScore, teamRounds: teamRounds,
      targetScore: clampInt(state.targetScore, 1, 100, gameMode === 'classic' ? 25 : 15),
      activeTeam: clampInt(state.activeTeam, 0, teamCount - 1, 0),
      giver: clampInt(state.giver, 0, n - 1, 0), guesser: clampInt(state.guesser, 0, n - 1, 0),
      phase: (typeof state.phase === 'string' && state.phase) ? state.phase : 'clue',
      round: clampInt(state.round, 1, 50, 1), maxRounds: clampInt(state.maxRounds, 1, 50, gameMode === 'classic' ? 20 : 12),
      specIdx: clampInt(state.specIdx, 0, WL_SPECS.length - 1, 0), target: num(state.target, 50),
      clue: str(state.clue, '', 48), lastCenter: num(state.lastCenter, -1), lastGuess: num(state.lastGuess, -1),
      lastPoints: num(state.lastPoints, 0), lastClue: str(state.lastClue, '', 48),
      deck: deck, deckPos: clampInt(state.deckPos, 0, deck.length, 0),
      turn: clampInt(state.turn, 0, n - 1, 0), turnCount: num(state.turnCount, 0),
      seq: num(state.seq, 0), over: state.over === true, winner: num(state.winner, -1), winnerTeam: num(state.winnerTeam, -1), tied: tied,
      lastEvent: { type: str(le.type, '', 16), seat: num(le.seat, -1), msg: str(le.msg, '', 400) }
    };
  }
  var META_WAVELENGTH = {
    key: 'wavelength', name: '🎚️ 마음의 다이얼', emoji: '🎚️', genre: 'party', genreName: '팀 심리 파티',
    min: 2, max: 8, minP: 2, maxP: 8, bots: true, botTarget: 4, minutes: 15, isNew: true,
    desc: '양극단 스펙트럼 사이 숨겨진 타깃을 향해 한 줄 힌트로 다이얼을 맞히는 팀 심리 게임',
    intro: '출제자만 숨겨진 타깃 구간을 봐요. 스펙트럼 양극단(뜨거움↔차가움 등)을 보고 한 줄 힌트를 내면, 같은 팀 추측자가 0~100 다이얼을 맞힙니다. 중앙에 가까울수록 4점, 그다음 3점·2점, 바깥은 0점! 2인은 한 팀 협력 모드, 3인 이상은 번갈아 하는 2팀전이에요.',
    tags: ['웨이브렝스', '다이얼', '스펙트럼', '팀전', '힌트', '파티', 'wavelength'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '목표 15점 · 최대 12라운드' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '목표 25점 · 최대 20라운드' }
    }
  };
  var PLUGIN_WAVELENGTH = buildPlugin(META_WAVELENGTH, {
    createState: wlCreate, applyAction: wlApply, projectForPlayer: wlProject,
    normalize: wlNormalize, nextBotAction: wlBot
  });

  /* =====================================================================
     6) DECRYPTO — 🔐 신호 해독  (4~8인 · 2팀전)
        팀마다 비밀 키워드 4개(상대팀에게 완전 마스킹!). 라운드마다 암호화 팀이 3자리 코드(1~4 중 서로 다른 3개)를
        보고 키워드별 힌트 3개 제시 → 아군이 코드를 해독 → 상대팀이 같은 힌트로 가로채기 추측.
        · 아군 해독 실패 = 오독 1회 누적 (오독 한도 도달 → 패배)
        · 상대 가로채기 성공 = 상대팀 가로채기 1회 누적 (가로채기 한도 도달 → 승리)
        ⚡ speed: 가로채기 1 / 오독 1 · 최대 6라운드   /   👑 classic: 2 / 2 · 최대 10라운드
     ===================================================================== */
  var DC_WORDS = [
    { w: '사과', hints: ['과일', '빨간', '뉴턴'] },
    { w: '복숭아', hints: ['과일', '분홍', '털'] },
    { w: '바다', hints: ['파도', '소금', '항해'] },
    { w: '기차', hints: ['선로', '역', '여행'] },
    { w: '우산', hints: ['비', '장마', '접이식'] },
    { w: '고양이', hints: ['야옹', '사료', '수염'] },
    { w: '피자', hints: ['치즈', '배달', '오븐'] },
    { w: '축구', hints: ['골대', '잔디', '호날두'] },
    { w: '학교', hints: ['교실', '칠판', '급식'] },
    { w: '병원', hints: ['주사', '진료', '간호사'] },
    { w: '커피', hints: ['카페인', '원두', '아메리카노'] },
    { w: '눈사람', hints: ['겨울', '당근', '목도리'] },
    { w: '드럼', hints: ['스틱', '박자', '심벌'] },
    { w: '김치', hints: ['배추', '발효', '매운'] },
    { w: '지하철', hints: ['환승', '막차', '역'] },
    { w: '휴대폰', hints: ['배터리', '충전', '화면'] },
    { w: '치킨', hints: ['튀김', '맥주', '후라이드'] },
    { w: '도서관', hints: ['대출', '조용', '책장'] },
    { w: '산타', hints: ['선물', '루돌프', '굴뚝'] },
    { w: '무지개', hints: ['색깔', '일곱', '하늘'] },
    { w: '자전거', hints: ['페달', '핸들', '체인'] },
    { w: '라면', hints: ['국물', '계란', '봉지'] }
  ];
  var DC_INDEX = (function () { var m = {}; for (var i = 0; i < DC_WORDS.length; i++) m[DC_WORDS[i].w] = i; return m; })();
  function dcHintsOf(word) { var gi = DC_INDEX[word]; return gi === undefined ? null : DC_WORDS[gi].hints; }
  function dcMakeCode(rng) {
    var arr = [1, 2, 3, 4];
    shuffleArr(arr, rng);
    return [arr[0], arr[1], arr[2]];
  }
  function dcValidCode(c) {
    if (!Array.isArray(c) || c.length !== 3) return false;
    var seen = {};
    for (var i = 0; i < 3; i++) {
      if (!isInt(c[i]) || c[i] < 1 || c[i] > 4) return false;
      if (seen[c[i]]) return false;
      seen[c[i]] = 1;
    }
    return true;
  }
  function dcEq3(a, b) { return a[0] === b[0] && a[1] === b[1] && a[2] === b[2]; }
  function dcTeamMembers(s, team) {
    var out = [];
    for (var i = 0; i < s.n; i++) if (s.players[i].team === team) out.push(i);
    return out;
  }
  function dcStartRound(s, rng) {
    var r = rng || Math.random;
    s.encTeam = (s.round - 1) % 2;
    var oppTeam = 1 - s.encTeam;
    var mem = dcTeamMembers(s, s.encTeam), opp = dcTeamMembers(s, oppTeam);
    var rotE = s.rot[s.encTeam] % mem.length;
    s.encSeat = mem[rotE];
    s.ownDec = mem[(rotE + 1) % mem.length];
    s.oppDec = opp[s.rot[oppTeam] % opp.length];
    s.code = dcMakeCode(r);
    s.clues = ['', '', ''];
    s.phase = 'clue';
    s.turn = s.encSeat;
    s.lastOwnGuess = [0, 0, 0];
    s.lastInterGuess = [0, 0, 0];
    s.lastOwnCorrect = 0;
    s.lastInterCorrect = 0;
    s.lastEvent = {
      type: 'round', seat: s.encSeat,
      msg: '라운드 ' + s.round + '/' + s.maxRounds + ' — ' + (s.encTeam === 0 ? '팀A' : '팀B') + ' 암호화! ' + s.players[s.encSeat].name + ' 님이 코드를 보고 힌트 3개를 내세요'
    };
  }
  function dcCreate(players, setup, rng) {
    var r = rng || Math.random;
    var ro = roster(players, setup, 4, 8);
    var gameMode = modeOf(setup);
    var n = ro.n;
    var interLimit = gameMode === 'classic' ? 2 : 1;
    var misLimit = gameMode === 'classic' ? 2 : 1;
    var maxRounds = gameMode === 'classic' ? 10 : 6;
    var pls = [];
    for (var i = 0; i < n; i++) pls.push({ name: ro.names[i], bot: !!ro.bots[i], team: i % 2 });
    var pool = [];
    for (i = 0; i < DC_WORDS.length; i++) pool.push(i);
    shuffleArr(pool, r);
    var k0 = [], k1 = [];
    for (i = 0; i < 4; i++) { k0.push(DC_WORDS[pool[i]].w); k1.push(DC_WORDS[pool[i + 4]].w); }
    var s = {
      v: VERSION, key: 'decrypto', gameMode: gameMode, n: n, players: pls,
      keywords: [k0, k1], mis: [0, 0], inter: [0, 0], interLimit: interLimit, misLimit: misLimit,
      encTeam: 0, round: 1, maxRounds: maxRounds, encSeat: 0, ownDec: 0, oppDec: 0,
      code: [1, 2, 3], clues: ['', '', ''], phase: 'clue', rot: [0, 0],
      logClues: fill(maxRounds * 3, ''), logCode: fill(maxRounds * 3, 0),
      lastOwnGuess: [0, 0, 0], lastInterGuess: [0, 0, 0], lastOwnCorrect: 0, lastInterCorrect: 0,
      turn: 0, turnCount: 0, seq: 0, over: false, winner: -1, winnerTeam: -1, tied: [],
      lastEvent: { type: 'start', seat: 0, msg: '신호 해독 시작! 팀별 비밀 키워드 4개 — 상대팀 키워드는 끝까지 볼 수 없어요' }
    };
    dcStartRound(s, r);
    return s;
  }
  function dcFinish(s, winnerTeam) {
    s.phase = 'over'; s.over = true;
    s.winnerTeam = winnerTeam;
    s.winner = winnerTeam;
    s.tied = winnerTeam < 0 ? [0, 1] : [];
    var msg;
    if (winnerTeam < 0) msg = '게임 종료! 완벽한 접전 — 무승부 (팀A ' + s.inter[0] + '가로채기/' + s.mis[0] + '오독 · 팀B ' + s.inter[1] + '가로채기/' + s.mis[1] + '오독)';
    else msg = '게임 종료! ' + (winnerTeam === 0 ? '팀A' : '팀B') + ' 승리! (팀A ' + s.inter[0] + '/' + s.mis[0] + ' · 팀B ' + s.inter[1] + '/' + s.mis[1] + ')';
    s.lastEvent = { type: 'end', seat: -1, msg: msg };
  }
  function dcApply(state, seat, action, rng) {
    if (!state || state.phase === 'over' || state.over) return badAction(state, 'game_over');
    if (!isInt(seat) || seat < 0 || seat >= state.n) return badAction(state, 'bad_seat');
    if (!action || typeof action !== 'object') return badAction(state, 'bad_action');
    var s = clone(state), i;
    var oppTeam = 1 - s.encTeam;
    if (s.phase === 'clue') {
      if (action.type !== 'clues') return badAction(state, 'bad_action');
      if (seat !== s.encSeat) return badAction(state, 'not_encryptor');
      if (!Array.isArray(action.clues) || action.clues.length !== 3) return badAction(state, 'bad_clues');
      var clues = [];
      for (i = 0; i < 3; i++) {
        var t = str(action.clues[i], '', 20).trim();
        if (!t) return badAction(state, 'empty_clue');
        clues.push(t);
      }
      s.clues = clues;
      s.phase = 'decode';
      s.turn = s.ownDec;
      s.turnCount = num(s.turnCount, 0) + 1;
      bumpSeq(s);
      s.lastEvent = { type: 'clues', seat: seat, msg: s.players[seat].name + ' 님의 힌트: "' + clues[0] + ' / ' + clues[1] + ' / ' + clues[2] + '" — 아군이 코드를 해독하세요' };
      return okState(s);
    }
    if (s.phase === 'decode') {
      if (action.type !== 'decode') return badAction(state, 'bad_action');
      if (seat !== s.ownDec) return badAction(state, 'not_decoder');
      if (!dcValidCode(action.code)) return badAction(state, 'bad_code');
      var g = [Math.floor(action.code[0]), Math.floor(action.code[1]), Math.floor(action.code[2])];
      var ok = dcEq3(g, s.code);
      s.lastOwnGuess = g;
      s.lastOwnCorrect = ok ? 1 : 0;
      s.turnCount = num(s.turnCount, 0) + 1;
      bumpSeq(s);
      var prev;
      if (!ok) {
        s.mis[s.encTeam] = num(s.mis[s.encTeam], 0) + 1;
        prev = '아군 해독 실패! 추측 ' + g.join('') + ' ≠ 코드 ' + s.code.join('') + ' — 오독 ' + s.mis[s.encTeam] + '/' + s.misLimit;
        if (s.mis[s.encTeam] >= s.misLimit) {
          dcFinish(s, oppTeam);
          s.lastEvent.msg = prev + ' · ' + s.lastEvent.msg;
          return okState(s);
        }
      } else {
        prev = '아군 해독 성공! 코드 ' + s.code.join('');
      }
      s.phase = 'intercept';
      s.turn = s.oppDec;
      s.lastEvent = { type: 'decode', seat: seat, msg: prev + ' — 상대팀 가로채기 추측 차례' };
      return okState(s);
    }
    if (s.phase === 'intercept') {
      if (action.type !== 'intercept') return badAction(state, 'bad_action');
      if (seat !== s.oppDec) return badAction(state, 'not_interceptor');
      if (!dcValidCode(action.code)) return badAction(state, 'bad_code');
      var g2 = [Math.floor(action.code[0]), Math.floor(action.code[1]), Math.floor(action.code[2])];
      var ok2 = dcEq3(g2, s.code);
      s.lastInterGuess = g2;
      s.lastInterCorrect = ok2 ? 1 : 0;
      s.turnCount = num(s.turnCount, 0) + 1;
      bumpSeq(s);
      var prev2 = ok2 ? '가로채기 성공! 상대팀이 코드 ' + s.code.join('') + '을(를) 맞혔어요 — 가로채기 ' + (s.inter[oppTeam] + 1) + '/' + s.interLimit : '가로채기 실패 — 상대 추측 ' + g2.join('');
      if (ok2) {
        s.inter[oppTeam] = num(s.inter[oppTeam], 0) + 1;
        if (s.inter[oppTeam] >= s.interLimit) {
          dcFinish(s, oppTeam);
          s.lastEvent.msg = prev2 + ' · ' + s.lastEvent.msg;
          return okState(s);
        }
      }
      /* 이번 라운드 공개 기록 (양 팀 모두 코드·힌트를 알게 됨) */
      var base = (s.round - 1) * 3;
      for (i = 0; i < 3; i++) { s.logClues[base + i] = s.clues[i]; s.logCode[base + i] = s.code[i]; }
      if (s.round >= s.maxRounds) {
        var wt = -1;
        if (s.inter[0] !== s.inter[1]) wt = s.inter[0] > s.inter[1] ? 0 : 1;
        else if (s.mis[0] !== s.mis[1]) wt = s.mis[0] < s.mis[1] ? 0 : 1;
        dcFinish(s, wt);
        s.lastEvent.msg = prev2 + ' · ' + s.lastEvent.msg;
        return okState(s);
      }
      s.round = num(s.round, 1) + 1;
      s.rot[0] = num(s.rot[0], 0) + 1;
      s.rot[1] = num(s.rot[1], 0) + 1;
      dcStartRound(s, rng);
      s.lastEvent.msg = prev2 + ' · ' + s.lastEvent.msg;
      return okState(s);
    }
    return badAction(state, 'bad_action');
  }
  function dcEnsureDistinct(code, rng) {
    var used = {};
    for (var i = 0; i < 3; i++) {
      var d = code[i];
      if (!isInt(d) || d < 1 || d > 4 || used[d]) {
        var pool = [];
        for (var x = 1; x <= 4; x++) if (!used[x]) pool.push(x);
        d = pool[pickIdx(rng, pool.length)] || 1;
        code[i] = d;
      }
      used[d] = 1;
    }
    return code;
  }
  function dcBot(state, seat, rng) {
    var i, j;
    if (state.phase === 'clue') {
      if (seat !== state.encSeat) return null;
      var words = state.keywords[state.encTeam];
      var clues = [];
      for (i = 0; i < 3; i++) {
        var kw = words[state.code[i] - 1];
        var hs = dcHintsOf(kw) || ['힌트'];
        clues.push(hs[pickIdx(rng, hs.length)]);
      }
      return { type: 'clues', clues: clues };
    }
    if (state.phase === 'decode') {
      if (seat !== state.ownDec) return null;
      var team = state.players[seat].team;
      var words2 = state.keywords[team];
      var guess = [];
      for (i = 0; i < 3; i++) {
        var idx = -1;
        for (j = 0; j < 4; j++) {
          var hs2 = dcHintsOf(words2[j]);
          if (hs2 && hs2.indexOf(state.clues[i]) >= 0) { idx = j; break; }
        }
        guess.push(idx >= 0 ? idx + 1 : 1 + pickIdx(rng, 4));
      }
      return { type: 'decode', code: dcEnsureDistinct(guess, rng) };
    }
    if (state.phase === 'intercept') {
      if (seat !== state.oppDec) return null;
      var prior = state.round - 1;
      var guess2 = [];
      for (i = 0; i < 3; i++) {
        var clue = state.clues[i];
        var found = 0;
        for (var rr = prior - 1; rr >= 0; rr--) {
          for (j = 0; j < 3; j++) {
            if (state.logClues[rr * 3 + j] === clue) { found = state.logCode[rr * 3 + j]; break; }
          }
          if (found) break;
        }
        guess2.push(found || (1 + pickIdx(rng, 4)));
      }
      return { type: 'intercept', code: dcEnsureDistinct(guess2, rng) };
    }
    return null;
  }
  function dcProject(state, seat) {
    var pj = clone(state);
    var myTeam = (isInt(seat) && seat >= 0 && seat < pj.n) ? pj.players[seat].team : 0;
    var other = 1 - myTeam;
    pj.keywords[other] = ['???', '???', '???', '???']; /* 상대팀 비밀 키워드 완전 마스킹 */
    if (pj.phase !== 'over' && seat !== pj.encSeat) pj.code = [0, 0, 0]; /* 코드는 암호화 담당자만 */
    return pj;
  }
  function dcNormalize(state) {
    if (!state || typeof state !== 'object') return state;
    var gameMode = state.gameMode === 'classic' ? 'classic' : 'speed';
    var n = clampInt(state.n, 4, 8, 4);
    var interLimit = clampInt(state.interLimit, 1, 5, gameMode === 'classic' ? 2 : 1);
    var misLimit = clampInt(state.misLimit, 1, 5, gameMode === 'classic' ? 2 : 1);
    var maxRounds = clampInt(state.maxRounds, 1, 20, gameMode === 'classic' ? 10 : 6);
    var i;
    var pA = toArr(state.players), players = [];
    for (i = 0; i < n; i++) {
      var p = (pA[i] && typeof pA[i] === 'object') ? pA[i] : {};
      players.push({ name: str(p.name, '플레이어' + (i + 1), 12), bot: !!p.bot, team: clampInt(p.team, 0, 1, i % 2) });
    }
    var kwA = toArr(state.keywords), keywords = [];
    for (var t = 0; t < 2; t++) {
      var rowA = toArr(kwA[t]), row = [];
      for (i = 0; i < 4; i++) row.push(str(rowA[i], '', 16));
      keywords.push(row);
    }
    function intArr(x, len) { var a = toArr(x), o = []; for (var k = 0; k < len; k++) o.push(num(a[k], 0)); return o; }
    function strArrLen(x, len, maxLen) { var a = toArr(x), o = []; for (var k = 0; k < len; k++) o.push(str(a[k], '', maxLen)); return o; }
    var codeA = intArr(state.code, 3), cluesA = strArrLen(state.clues, 3, 24);
    for (i = 0; i < 3; i++) { codeA[i] = clampInt(codeA[i], 0, 4, 0); }
    var tA = toArr(state.tied), tied = [];
    for (i = 0; i < tA.length; i++) if (typeof tA[i] === 'number' && isFinite(tA[i])) tied.push(Math.floor(tA[i]));
    var le = (state.lastEvent && typeof state.lastEvent === 'object') ? state.lastEvent : {};
    return {
      v: num(state.v, VERSION), key: 'decrypto', gameMode: gameMode, n: n, players: players,
      keywords: keywords, mis: intArr(state.mis, 2), inter: intArr(state.inter, 2),
      interLimit: interLimit, misLimit: misLimit,
      encTeam: clampInt(state.encTeam, 0, 1, 0), round: clampInt(state.round, 1, 30, 1), maxRounds: maxRounds,
      encSeat: clampInt(state.encSeat, 0, n - 1, 0), ownDec: clampInt(state.ownDec, 0, n - 1, 1), oppDec: clampInt(state.oppDec, 0, n - 1, 2),
      code: codeA, clues: cluesA,
      phase: (typeof state.phase === 'string' && state.phase) ? state.phase : 'clue',
      rot: intArr(state.rot, 2),
      logClues: strArrLen(state.logClues, maxRounds * 3, 24), logCode: intArr(state.logCode, maxRounds * 3),
      lastOwnGuess: intArr(state.lastOwnGuess, 3), lastInterGuess: intArr(state.lastInterGuess, 3),
      lastOwnCorrect: num(state.lastOwnCorrect, 0), lastInterCorrect: num(state.lastInterCorrect, 0),
      turn: clampInt(state.turn, 0, n - 1, 0), turnCount: num(state.turnCount, 0),
      seq: num(state.seq, 0), over: state.over === true, winner: num(state.winner, -1), winnerTeam: num(state.winnerTeam, -1), tied: tied,
      lastEvent: { type: str(le.type, '', 16), seat: num(le.seat, -1), msg: str(le.msg, '', 400) }
    };
  }
  var META_DECRYPTO = {
    key: 'decrypto', name: '🔐 신호 해독', emoji: '🔐', genre: 'team', genreName: '2팀 추리',
    min: 4, max: 8, minP: 4, maxP: 8, bots: true, botTarget: 4, minutes: 15, isNew: true,
    desc: '팀 비밀 키워드로 3자리 코드를 힌트로 전달하고, 상대팀의 가로채기를 막는 2팀 신호 추리전',
    intro: '팀마다 비밀 키워드 4개를 정해요(상대팀은 끝까지 볼 수 없어요). 라운드마다 암호화 팀이 3자리 코드를 보고 키워드별 힌트 3개를 내면, 아군이 코드를 해독하고 상대팀이 같은 힌트로 가로채기를 시도해요. 오독이 한도에 닿으면 패배, 상대를 가로채면 승리! 이전 라운드의 힌트·코드는 공개 기록으로 남아 상대의 추리가 쌓입니다.',
    tags: ['디크립토', '신호', '해독', '팀전', '코드', '추리', 'decrypto'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '가로채기 1회 / 오독 1회 · 최대 6라운드' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '가로채기 2회 / 오독 2회 · 최대 10라운드' }
    }
  };
  var PLUGIN_DECRYPTO = buildPlugin(META_DECRYPTO, {
    createState: dcCreate, applyAction: dcApply, projectForPlayer: dcProject,
    normalize: dcNormalize, nextBotAction: dcBot
  });

  /* =====================================================================
     Exports
     ===================================================================== */
  var GAMES = {
    blokus: PLUGIN_BLOKUS,
    kingdomino: PLUGIN_KINGDOMINO,
    patchwork: PLUGIN_PATCHWORK,
    justone: PLUGIN_JUSTONE,
    wavelength: PLUGIN_WAVELENGTH,
    decrypto: PLUGIN_DECRYPTO
  };
  var KEYS = ['blokus', 'kingdomino', 'patchwork', 'justone', 'wavelength', 'decrypto'];

  var PACK = {
    VERSION: VERSION,
    keys: KEYS,
    games: GAMES,
    blokus: PLUGIN_BLOKUS,
    kingdomino: PLUGIN_KINGDOMINO,
    patchwork: PLUGIN_PATCHWORK,
    justone: PLUGIN_JUSTONE,
    wavelength: PLUGIN_WAVELENGTH,
    decrypto: PLUGIN_DECRYPTO,
    data: {
      blDefs: BL_DEFS, blPieces: BL_PIECES, blSpeedCount: BL_SPEED_COUNT,
      kdTerrains: KD_TERRAINS, kdTiles: KD_TILES,
      pwPieces: PW_PIECES, pwIncomeMarks: PW_INCOME_MARKS, pwIncomeVals: PW_INCOME_VALS,
      joWords: JO_WORDS,
      wlPos: WL_POS, wlSpecs: WL_SPECS,
      dcWords: DC_WORDS
    },
    helpers: {
      clone: clone, toArr: toArr, shuffleArr: shuffleArr,
      blKeyNorm: blKeyNorm, blOrientations: blOrientations, blTestCells: blTestCells, blCandidates: blCandidates,
      kdTileById: kdTileById, kdScoreBoard: kdScoreBoard, kdCheckPlace: kdCheckPlace,
      pwIncomeBetween: pwIncomeBetween, pwAvail: pwAvail, pwPiece: pwPiece, pwFits: pwFits, pwFinalScore: pwFinalScore,
      joCancel: joCancel, joNormHint: joNormHint, joStartRound: joStartRound,
      wlPoints: wlPoints, wlTeamMembers: wlTeamMembers,
      dcValidCode: dcValidCode, dcEq3: dcEq3, dcHintsOf: dcHintsOf, dcTeamMembers: dcTeamMembers
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = PACK;
  root.BH_G15 = PACK;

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
