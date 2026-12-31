/* =====================================================================
   GAMES 16 — 🏰 타일·덱빌딩·연표·협력 트릭·은하 개척 6종 독립 플러그인 모듈 (추가 엄선3)
     1. carcassonne  🏰 성벽 타일 (2~5인)   — 타일 드로우·회전·변 일치 배치 · 미플(7) · 완성 점수
     2. qwirkle      🔷 도형 라인 (2~4인)   — 6색×6모양 타일 · 줄 배치 · 쿼클(+6) · 교체
     3. timeline     🕰️ 역사 연표 (2~6인)   — 사건 카드 104장 연도 삽입 · 손패 연도 완전 마스킹 · 손패 소진 승
     4. thecrew      🚤 심해 원정 (3~5인)   — 4색 1~9 + 잠수함 1~4 으뜸 · 무언 협력 트릭 미션
     5. dominion     👑 왕국 덱빌딩 (2~4인) — 재화·승점·왕국 액션 10종 · 액션/구매/드로우/셔플
     6. racegalaxy   🌌 은하 개척 (2~4인)   — 동시 역할 선택(탐사·개발·정착·소비·생산) · 카드가 화폐

   전 게임 ⚡ speed / 👑 classic 2모드 · 봇 AI · 비밀 마스킹(projectForPlayer) · RTDB normalize · JSON 안전 저장 지원.

   Standalone module (parallel-safe — does NOT touch engine.js / protocol.js / app.js / index.html):
     window.BH_G16   /   Node module.exports
   Plugin contract (BH_PLUGINS 호환, 7개 필수 메서드):
     meta, modes, createState(players, setup, rng), applyAction(state, seat, action, rng),
     projectForPlayer(state, seat), normalize(state), nextBotAction(state, seat, rng),
     renderView(state, seat), onAction(state, seat, action)
   Root 가 BH_PLUGINS 를 갖고 있으면 로드 시 6종을 자동 등록한다(이미 있으면 건너뜀).

   모든 테마·문구·카드·사건 데이터는 오리지널 창작물이며 원작의 고유 일러스트/문구를 베끼지 않았다.
   ===================================================================== */
(function (root) {
  'use strict';

  var VERSION = 1;
  var PACK_DATA = {};
  var PACK_HELP = {};
  var PLUGIN_CARCASSONNE = null, PLUGIN_QWIRKLE = null, PLUGIN_TIMELINE = null,
      PLUGIN_THECREW = null, PLUGIN_DOMINION = null, PLUGIN_RACEGALAXY = null;

  /* =====================================================================
     공통 유틸
     ===================================================================== */
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function num(v, d) { var n = Number(v); return isFinite(n) ? Math.floor(n) : d; }
  function clampInt(v, lo, hi, d) { var n = num(v, d); if (n < lo) n = lo; if (n > hi) n = hi; return n; }
  function fill(n, v) { var a = []; for (var i = 0; i < n; i++) a.push(v); return a; }
  function isInt(x) { return typeof x === 'number' && isFinite(x) && Math.floor(x) === x; }
  function shuffleArr(a, r) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(r() * (i + 1)) % (i + 1);
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function pickIdx(r, len) { if (!(len > 0)) return -1; var k = Math.floor(r() * len); return (k >= 0 && k < len) ? k : 0; }
  function bumpSeq(s) { s.seq = num(s.seq, 0) + 1; }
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
  function intList(x, lo, hi, d) {
    var a = toArr(x), out = [];
    for (var i = 0; i < a.length; i++) out.push(clampInt(a[i], lo, hi, d));
    return out;
  }
  /* 0-based 정수 목록 (0 허용) */
  function idxList(x, hi, d) {
    var a = toArr(x), out = [];
    for (var i = 0; i < a.length; i++) out.push(clampInt(a[i], -1, hi, d));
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
  function makeRng(rng) {
    if (typeof rng === 'function') return rng;
    var s = ((Date.now() ^ 0x9e3779b9) >>> 0) || 1;
    return function () { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  }
  function badAction(state, err) { return { ok: false, error: err || 'bad_action', state: state }; }
  function okState(s) { return { ok: true, state: s }; }
  function maxScoreSeat(players, n) {
    var best = -1, bs = -Infinity, cnt = 0;
    for (var s = 0; s < n; s++) {
      var sc = num(players[s] && players[s].score, 0);
      if (sc > bs) { bs = sc; best = s; cnt = 1; } else if (sc === bs) cnt++;
    }
    return { winner: best, tied: cnt > 1, best: bs };
  }
  function winnerText(players, n) {
    var w = maxScoreSeat(players, n);
    if (w.tied) return '무승부!';
    return (players[w.winner] ? players[w.winner].name : ('P' + w.winner)) + '님 승리!';
  }
  function listStr(arr) {
    var out = [];
    for (var i = 0; i < arr.length; i++) out.push(String(arr[i]));
    return out.join(',');
  }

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
        over: !!(state && (state.phase === 'over' || state.over === true)),
        viewer: (typeof seat === 'number') ? seat : -1,
        message: (state && state.lastEvent && state.lastEvent.msg) ? state.lastEvent.msg : '',
        view: view
      };
    };
    plugin.onAction = impl.onAction || function (state, seat, action) {
      return plugin.applyAction(state, seat, action, function () { return 0.5; });
    };
    return plugin;
  }

  /* =====================================================================
     1) CARCASSONNE — 🏰 성벽 타일  (2~5인)
        · 길(R)·성벽/도시(C)·들판(F, 간편화로 점수 없음) 타일을 뽑아 회전 후 인접 변 일치 배치
        · 배치한 타일의 기능(도시 구역·길 구역·수도원)에 미플 배치(선택, 각 7개)
        · 완성된 도시(타일당 2점 + 깃발 2점)·길(타일당 1점)·수도원(둘레 8칸 완성 9점) 즉시 점수 + 미플 반환
        · 종료 시 미완성: 도시 타일당 1점(+깃발 1점)·길 타일당 1점·수도원 1+둘레 타일 수
        · ⚡ speed: 압축 24타일 / 👑 classic: 표준 48타일
     ===================================================================== */
  var CG_DX = [0, 1, 0, -1]; /* N E S W */
  var CG_DY = [-1, 0, 1, 0];
  var CG_TYPES = [
    { id: 0,  name: '외곽 성문',       edges: 'CFRF', city: [[0]],          road: [[2]],    mon: false, pen: false },
    { id: 1,  name: '수도원',         edges: 'FFFF', city: [],             road: [],       mon: true,  pen: false },
    { id: 2,  name: '들판',           edges: 'FFFF', city: [],             road: [],       mon: false, pen: false },
    { id: 3,  name: '성벽 끝',         edges: 'CFFF', city: [[0]],          road: [],       mon: false, pen: false },
    { id: 4,  name: '깃발 성벽',       edges: 'CFFF', city: [[0]],          road: [],       mon: false, pen: true  },
    { id: 5,  name: '성벽 굽이',       edges: 'CCFF', city: [[0, 1]],       road: [],       mon: false, pen: false },
    { id: 6,  name: '마주보는 성벽',     edges: 'CFFC', city: [[0], [3]],     road: [],       mon: false, pen: false },
    { id: 7,  name: '삼면 성벽',       edges: 'CCCF', city: [[0, 1, 2]],    road: [],       mon: false, pen: false },
    { id: 8,  name: '대성벽',         edges: 'CCCC', city: [[0, 1, 2, 3]], road: [],       mon: false, pen: true  },
    { id: 9,  name: '성벽과 막다른 길',   edges: 'CFFR', city: [[0]],          road: [[3]],    mon: false, pen: false },
    { id: 10, name: '성벽 둘과 길',     edges: 'CFCR', city: [[0], [2]],     road: [[3]],    mon: false, pen: false },
    { id: 11, name: '굽은 성벽과 길',    edges: 'CCRF', city: [[0, 1]],       road: [[2]],    mon: false, pen: false },
    { id: 12, name: '곧은 길',         edges: 'FRFR', city: [],             road: [[1, 3]], mon: false, pen: false },
    { id: 13, name: '굽은 길',         edges: 'RFFR', city: [],             road: [[0, 3]], mon: false, pen: false },
    { id: 14, name: '갈림길',         edges: 'RRRF', city: [],             road: [[0, 1, 2]], mon: false, pen: false },
    { id: 15, name: '네거리',         edges: 'RRRR', city: [],             road: [[0, 1, 2, 3]], mon: false, pen: false },
    { id: 16, name: '막다른 길',       edges: 'RFFF', city: [],             road: [[0]],    mon: false, pen: false },
    { id: 17, name: '수도원과 길',      edges: 'FRFR', city: [],             road: [[1, 3]], mon: true,  pen: false }
  ];
  /* 시작 타일(id 0)을 제외한 덱 구성 */
  var CG_SPEED_COUNTS = { 1: 2, 2: 1, 3: 2, 4: 1, 5: 2, 6: 1, 7: 1, 8: 1, 9: 2, 10: 1, 11: 1, 12: 2, 13: 3, 14: 1, 15: 1, 16: 1, 17: 1 };
  var CG_CLASSIC_COUNTS = { 1: 3, 2: 2, 3: 4, 4: 2, 5: 4, 6: 2, 7: 2, 8: 2, 9: 4, 10: 2, 11: 2, 12: 4, 13: 6, 14: 2, 15: 2, 16: 3, 17: 2 };

  function cgType(t) { return CG_TYPES[t] || CG_TYPES[0]; }
  function cgRotEdges(tp, rot) {
    var out = ['', '', '', ''];
    for (var d = 0; d < 4; d++) out[d] = tp.edges.charAt((d - rot + 8) % 4);
    return out;
  }
  function cgRotSegs(segs, rot) {
    var out = [];
    for (var i = 0; i < segs.length; i++) {
      var s = [];
      for (var k = 0; k < segs[i].length; k++) s.push((segs[i][k] + rot) % 4);
      out.push(s);
    }
    return out;
  }
  function cgKey(x, y) { return x + ',' + y; }
  function cgMap(board) {
    var m = {};
    for (var i = 0; i < board.length; i++) m[cgKey(board[i].x, board[i].y)] = i;
    return m;
  }
  function cgCanPlace(board, map, t, x, y, rot) {
    if (!isInt(x) || !isInt(y)) return false;
    if (x < -40 || x > 40 || y < -40 || y > 40) return false;
    if (map[cgKey(x, y)] !== undefined) return false;
    var tp = cgType(t);
    var myE = cgRotEdges(tp, rot);
    var any = false;
    for (var d = 0; d < 4; d++) {
      var ni = map[cgKey(x + CG_DX[d], y + CG_DY[d])];
      if (ni === undefined) continue;
      any = true;
      var nb = board[ni];
      var nbE = cgRotEdges(cgType(nb.t), nb.rot);
      if (nbE[(d + 2) % 4] !== myE[d]) return false;
    }
    return any;
  }
  function cgCandidateCells(board, map) {
    var seen = {}, out = [];
    for (var i = 0; i < board.length; i++) {
      for (var d = 0; d < 4; d++) {
        var x = board[i].x + CG_DX[d], y = board[i].y + CG_DY[d];
        var k = cgKey(x, y);
        if (map[k] !== undefined || seen[k]) continue;
        seen[k] = 1;
        out.push([x, y]);
      }
    }
    return out;
  }
  function cgLegalPlacements(board, t) {
    var map = cgMap(board);
    var cells = cgCandidateCells(board, map);
    var out = [];
    for (var i = 0; i < cells.length; i++) {
      for (var rot = 0; rot < 4; rot++) {
        if (cgCanPlace(board, map, t, cells[i][0], cells[i][1], rot)) out.push({ x: cells[i][0], y: cells[i][1], rot: rot });
      }
    }
    return out;
  }

  /* 도시('c')/길('r') 구역 BFS — 같은 구역의 타일·완성 여부·깃발·미플을 모은다 */
  function cgComp(board, map, startTi, kind, startSi) {
    var edgeCh = kind === 'c' ? 'C' : 'R';
    var visited = {}, tiles = {}, stack = [[startTi, startSi]];
    var complete = true, pennant = false, count = 0;
    while (stack.length) {
      var cur = stack.pop();
      var ti = cur[0], si = cur[1];
      var key = ti + ':' + si;
      if (visited[key]) continue;
      visited[key] = true;
      var tile = board[ti];
      if (!tile) continue;
      var tp = cgType(tile.t);
      if (!tiles[ti]) { tiles[ti] = true; count++; }
      if (tp.pen) pennant = true;
      var segs = cgRotSegs(kind === 'c' ? tp.city : tp.road, tile.rot);
      var edges = segs[si] || [];
      for (var k = 0; k < edges.length; k++) {
        var d = edges[k];
        var ni = map[cgKey(tile.x + CG_DX[d], tile.y + CG_DY[d])];
        if (ni === undefined) { complete = false; continue; }
        var nt = board[ni];
        var ntp = cgType(nt.t);
        var nE = cgRotEdges(ntp, nt.rot);
        var opp = (d + 2) % 4;
        if (nE[opp] !== edgeCh) { complete = false; continue; }
        var nsegs = cgRotSegs(kind === 'c' ? ntp.city : ntp.road, nt.rot);
        var found = -1;
        for (var j = 0; j < nsegs.length; j++) {
          if (nsegs[j].indexOf(opp) >= 0) { found = j; break; }
        }
        if (found < 0) { complete = false; continue; }
        stack.push([ni, found]);
      }
    }
    return { visited: visited, tiles: tiles, count: count, complete: complete, pennant: pennant };
  }
  function cgCompMeeples(board, comp, kind) {
    var out = [];
    for (var ti in comp.tiles) {
      if (!Object.prototype.hasOwnProperty.call(comp.tiles, ti)) continue;
      var t = board[num(ti, 0)];
      if (!t || !(t.ms >= 0) || !t.mf) continue;
      if (t.mf === 'm') continue;
      if (t.mf.charAt(0) !== kind) continue;
      var si = num(t.mf.slice(1), 0);
      if (comp.visited[ti + ':' + si]) out.push({ ti: num(ti, 0), seat: t.ms });
    }
    return out;
  }
  function cgMonasteryInfo(board, map, ti) {
    var t = board[ti];
    var around = 0;
    for (var dx = -1; dx <= 1; dx++) {
      for (var dy = -1; dy <= 1; dy++) {
        if (dx === 0 && dy === 0) continue;
        if (map[cgKey(t.x + dx, t.y + dy)] !== undefined) around++;
      }
    }
    return { around: around, complete: around === 8 };
  }
  /* 방금 놓은 타일(마지막 board 인덱스)에 둘 수 있는 미플 자리 목록 */
  function cgMeepleOptions(state, ti) {
    var board = state.board, map = cgMap(board);
    var t = board[ti], tp = cgType(t.t);
    var opts = [];
    var csegs = cgRotSegs(tp.city, t.rot);
    for (var i = 0; i < csegs.length; i++) {
      var comp = cgComp(board, map, ti, 'c', i);
      if (cgCompMeeples(board, comp, 'c').length === 0) {
        opts.push({ feat: 'c' + i, kind: 'c', complete: comp.complete, size: comp.count, pennant: comp.pennant ? 1 : 0 });
      }
    }
    var rsegs = cgRotSegs(tp.road, t.rot);
    for (var j = 0; j < rsegs.length; j++) {
      var comp2 = cgComp(board, map, ti, 'r', j);
      if (cgCompMeeples(board, comp2, 'r').length === 0) {
        opts.push({ feat: 'r' + j, kind: 'r', complete: comp2.complete, size: comp2.count, pennant: 0 });
      }
    }
    if (tp.mon) {
      var mi = cgMonasteryInfo(board, map, ti);
      opts.push({ feat: 'm', kind: 'm', complete: mi.complete, size: 1, around: mi.around, pennant: 0 });
    }
    return opts;
  }
  function cgFeatLabel(feat) {
    if (feat === 'm') return '수도원';
    if (feat.charAt(0) === 'c') return '도시';
    if (feat.charAt(0) === 'r') return '길';
    return '기능';
  }
  /* 완성된 기능 정산 — 미플 소유자에게 점수, 미플 반환 */
  function cgResolve(state) {
    var board = state.board;
    var map = cgMap(board);
    var scored = [];
    for (var ti = 0; ti < board.length; ti++) {
      var t = board[ti];
      if (!(t.ms >= 0) || t.mf !== 'm') continue;
      var info = cgMonasteryInfo(board, map, ti);
      if (info.complete) {
        state.players[t.ms].score += 9;
        state.players[t.ms].meeples = Math.min(7, num(state.players[t.ms].meeples, 0) + 1);
        scored.push({ seat: t.ms, pts: 9, what: '수도원' });
        t.ms = -1; t.mf = '';
      }
    }
    for (var i = 0; i < board.length; i++) {
      var tile = board[i];
      if (!(tile.ms >= 0) || !tile.mf || tile.mf === 'm') continue;
      var kind = tile.mf.charAt(0);
      if (kind !== 'c' && kind !== 'r') continue;
      var si = num(tile.mf.slice(1), 0);
      var comp = cgComp(board, map, i, kind, si);
      if (!comp.complete) continue;
      var pts = kind === 'c' ? (2 * comp.count + (comp.pennant ? 2 : 0)) : comp.count;
      if (pts <= 0) continue;
      var ms = cgCompMeeples(board, comp, kind);
      for (var k = 0; k < ms.length; k++) {
        state.players[ms[k].seat].score += pts;
        state.players[ms[k].seat].meeples = Math.min(7, num(state.players[ms[k].seat].meeples, 0) + 1);
        scored.push({ seat: ms[k].seat, pts: pts, what: kind === 'c' ? '도시' : '길' });
        var tt = board[ms[k].ti];
        tt.ms = -1; tt.mf = '';
      }
    }
    return scored;
  }
  function cgScoreMsg(state, scored) {
    var parts = [];
    for (var i = 0; i < scored.length; i++) {
      var sc = scored[i];
      parts.push((state.players[sc.seat] ? state.players[sc.seat].name : ('P' + sc.seat)) + ' +' + sc.pts + '(' + sc.what + ')');
    }
    return '점수: ' + parts.join(', ');
  }
  /* 종료 시 미완성 기능 점수 계산 + 승자 */
  function cgFinalScore(state) {
    var board = state.board;
    var map = cgMap(board);
    for (var i = 0; i < board.length; i++) {
      var tile = board[i];
      if (!(tile.ms >= 0)) continue;
      if (tile.mf === 'm') {
        var info = cgMonasteryInfo(board, map, i);
        state.players[tile.ms].score += 1 + info.around;
        state.players[tile.ms].meeples = Math.min(7, num(state.players[tile.ms].meeples, 0) + 1);
        tile.ms = -1; tile.mf = '';
        continue;
      }
      var kind = tile.mf.charAt(0);
      if (kind !== 'c' && kind !== 'r') { tile.ms = -1; tile.mf = ''; continue; }
      var si = num(tile.mf.slice(1), 0);
      var comp = cgComp(board, map, i, kind, si);
      var p;
      if (kind === 'c') p = comp.complete ? (2 * comp.count + (comp.pennant ? 2 : 0)) : (comp.count + (comp.pennant ? 1 : 0));
      else p = comp.count;
      var ms = cgCompMeeples(board, comp, kind);
      for (var k = 0; k < ms.length; k++) {
        state.players[ms[k].seat].score += p;
        state.players[ms[k].seat].meeples = Math.min(7, num(state.players[ms[k].seat].meeples, 0) + 1);
        var tt = board[ms[k].ti];
        tt.ms = -1; tt.mf = '';
      }
    }
    var w = maxScoreSeat(state.players, state.n);
    state.winner = w.winner;
    state.tied = w.tied;
    state.over = true;
    state.phase = 'over';
    state.lastEvent = { type: 'over', seat: -1, msg: '게임 종료! ' + winnerText(state.players, state.n) };
  }
  function cgDrawNext(state, rng) {
    while (state.deck.length > 0) {
      var t = num(state.deck.pop(), 1);
      if (cgLegalPlacements(state.board, t).length > 0) {
        state.current = t;
        state.phase = 'place';
        return true;
      }
      state.discardCount = num(state.discardCount, 0) + 1;
    }
    state.current = -1;
    cgFinalScore(state);
    return false;
  }
  function cgAfterTurn(state, rng) {
    state.turn = (state.turn + 1) % state.n;
    state.round = num(state.round, 1) + 1;
    cgDrawNext(state, rng);
  }

  function cgCreate(players, setup, rng) {
    rng = makeRng(rng);
    var ro = roster(players, setup, 2, 5);
    var mode = modeOf(setup);
    var n = ro.n;
    var counts = mode === 'classic' ? CG_CLASSIC_COUNTS : CG_SPEED_COUNTS;
    var deck = [];
    for (var id in counts) {
      if (!Object.prototype.hasOwnProperty.call(counts, id)) continue;
      for (var c = 0; c < counts[id]; c++) deck.push(num(id, 1));
    }
    shuffleArr(deck, rng);
    var ps = [];
    for (var i = 0; i < n; i++) ps.push({ name: ro.names[i], bot: !!ro.bots[i], score: 0, meeples: 7 });
    var s = {
      v: VERSION, key: 'carcassonne', gameMode: mode, n: n,
      players: ps,
      board: [{ x: 0, y: 0, t: 0, rot: 0, ms: -1, mf: '' }],
      deck: deck, discardCount: 0, current: -1,
      phase: 'place', turn: 0, round: 1, over: false,
      winner: -1, tied: false,
      lastEvent: { type: 'start', seat: -1, msg: '외곽 성문 타일에서 시작합니다.' },
      seq: 0
    };
    cgDrawNext(s, rng);
    return s;
  }

  function cgApply(state0, seat, action, rng) {
    rng = makeRng(rng);
    if (!state0 || typeof state0 !== 'object') return badAction(state0, 'no_state');
    if (state0.phase === 'over' || state0.over === true) return badAction(state0, 'game_over');
    if (!isInt(seat) || seat < 0 || seat >= state0.n) return badAction(state0, 'bad_seat');
    if (!action || typeof action !== 'object') return badAction(state0, 'bad_action');
    if (seat !== state0.turn) return badAction(state0, 'not_your_turn');
    var s = clone(state0);
    if (s.phase === 'place') {
      if (action.type !== 'place') return badAction(state0, 'expected_place');
      var x = num(action.x, -999), y = num(action.y, -999), rot = clampInt(action.rot, 0, 3, 0);
      var map = cgMap(s.board);
      if (!cgCanPlace(s.board, map, s.current, x, y, rot)) return badAction(state0, 'illegal_place');
      s.board.push({ x: x, y: y, t: s.current, rot: rot, ms: -1, mf: '' });
      s.current = -1;
      var ti = s.board.length - 1;
      var pl = s.players[seat];
      s.lastEvent = { type: 'place', seat: seat, msg: pl.name + '님이 ' + cgType(s.board[ti].t).name + ' 타일을 놓았습니다.' };
      var opts = pl.meeples > 0 ? cgMeepleOptions(s, ti) : [];
      if (opts.length > 0) {
        s.phase = 'meeple';
        bumpSeq(s);
        return okState(s);
      }
      var sc = cgResolve(s);
      if (sc.length) s.lastEvent.msg += ' ' + cgScoreMsg(s, sc);
      cgAfterTurn(s, rng);
      bumpSeq(s);
      return okState(s);
    }
    if (s.phase === 'meeple') {
      var ti2 = s.board.length - 1;
      var pl2 = s.players[seat];
      var opts2 = cgMeepleOptions(s, ti2);
      if (action.type === 'skip') {
        s.lastEvent = { type: 'skip', seat: seat, msg: pl2.name + '님이 미플을 놓지 않았습니다.' };
      } else if (action.type === 'meeple') {
        var feat = str(action.feat, '', 8);
        var found = false;
        for (var i = 0; i < opts2.length; i++) if (opts2[i].feat === feat) found = true;
        if (!found) return badAction(state0, 'illegal_meeple');
        if (pl2.meeples <= 0) return badAction(state0, 'no_meeples');
        s.board[ti2].ms = seat;
        s.board[ti2].mf = feat;
        pl2.meeples--;
        s.lastEvent = { type: 'meeple', seat: seat, msg: pl2.name + '님이 ' + cgFeatLabel(feat) + '에 미플을 놓았습니다.' };
      } else {
        return badAction(state0, 'expected_meeple_or_skip');
      }
      var sc2 = cgResolve(s);
      if (sc2.length) s.lastEvent.msg += ' ' + cgScoreMsg(s, sc2);
      cgAfterTurn(s, rng);
      bumpSeq(s);
      return okState(s);
    }
    return badAction(state0, 'bad_phase');
  }

  function cgProject(state, seat) {
    var s = clone(state);
    s.deck = [];
    s.deckCount = (state && state.deck) ? state.deck.length : 0;
    return s;
  }

  function cgNormalize(state) {
    if (!state || typeof state !== 'object') state = {};
    var n = clampInt(state.n, 2, 5, 2);
    var ps = toArr(state.players);
    var players = [];
    for (var i = 0; i < n; i++) {
      var p = (ps[i] && typeof ps[i] === 'object') ? ps[i] : {};
      players.push({
        name: str(p.name, '플레이어' + (i + 1), 12),
        bot: !!p.bot,
        score: num(p.score, 0),
        meeples: clampInt(p.meeples, 0, 7, 7)
      });
    }
    var rawBoard = toArr(state.board);
    var board = [];
    for (var b = 0; b < rawBoard.length; b++) {
      var t = (rawBoard[b] && typeof rawBoard[b] === 'object') ? rawBoard[b] : {};
      board.push({
        x: clampInt(t.x, -40, 40, 0), y: clampInt(t.y, -40, 40, 0),
        t: clampInt(t.t, 0, CG_TYPES.length - 1, 0),
        rot: clampInt(t.rot, 0, 3, 0),
        ms: clampInt(t.ms, -1, n - 1, -1),
        mf: str(t.mf, '', 8)
      });
    }
    if (!board.length) board.push({ x: 0, y: 0, t: 0, rot: 0, ms: -1, mf: '' });
    var rawDeck = toArr(state.deck);
    var deck = [];
    for (var k = 0; k < rawDeck.length; k++) deck.push(clampInt(rawDeck[k], 1, CG_TYPES.length - 1, 1));
    var le = (state.lastEvent && typeof state.lastEvent === 'object') ? state.lastEvent : {};
    var phase = (state.phase === 'meeple' || state.phase === 'over' || state.phase === 'place') ? state.phase : 'place';
    return {
      v: VERSION, key: 'carcassonne',
      gameMode: state.gameMode === 'classic' ? 'classic' : 'speed',
      n: n, players: players, board: board, deck: deck,
      discardCount: num(state.discardCount, 0),
      current: clampInt(state.current, -1, CG_TYPES.length - 1, -1),
      phase: phase,
      turn: clampInt(state.turn, 0, n - 1, 0),
      round: num(state.round, 1),
      over: state.over === true,
      winner: clampInt(state.winner, -1, n - 1, -1),
      tied: state.tied === true,
      lastEvent: { type: str(le.type, '', 16), seat: clampInt(le.seat, -1, n - 1, -1), msg: str(le.msg, '', 400) },
      seq: num(state.seq, 0)
    };
  }

  function cgOptPts(o) {
    if (o.kind === 'c') return 2 * o.size + 2 * o.pennant;
    if (o.kind === 'r') return o.size;
    return 9;
  }
  /* 봇 배치 평가 — 보드를 잠시 push/pop 하여 완성 점수를 훑는다 */
  function cgEvalPlace(state, x, y, rot) {
    var board = state.board;
    board.push({ x: x, y: y, t: state.current, rot: rot, ms: -1, mf: '' });
    var ti = board.length - 1;
    var map = cgMap(board);
    var tp = cgType(state.current);
    var v = 0;
    var adj = 0;
    for (var d = 0; d < 4; d++) if (map[cgKey(x + CG_DX[d], y + CG_DY[d])] !== undefined) adj++;
    v += adj * 0.6;
    var csegs = cgRotSegs(tp.city, 0);
    for (var i = 0; i < csegs.length; i++) {
      var comp = cgComp(board, map, ti, 'c', i);
      var ms = cgCompMeeples(board, comp, 'c');
      if (comp.complete) {
        var p = 2 * comp.count + (comp.pennant ? 2 : 0);
        v += ms.length ? (4 + p * 0.5) : 0.8;
      } else {
        v += comp.count * 0.5 + (comp.pennant ? 0.5 : 0) + (ms.length ? 0.3 : 0);
      }
    }
    var rsegs = cgRotSegs(tp.road, 0);
    for (var j = 0; j < rsegs.length; j++) {
      var comp2 = cgComp(board, map, ti, 'r', j);
      var ms2 = cgCompMeeples(board, comp2, 'r');
      if (comp2.complete) v += ms2.length ? (2 + comp2.count * 0.5) : 0.3;
      else v += comp2.count * 0.15;
    }
    if (tp.mon) {
      var mi = cgMonasteryInfo(board, map, ti);
      v += mi.around * 0.6 + (mi.complete ? 0.8 : 0);
    }
    board.pop();
    return v;
  }
  function cgBot(state, seat, rng) {
    rng = makeRng(rng);
    if (!state || typeof state !== 'object') return null;
    if (state.phase === 'over' || state.over === true) return null;
    if (seat !== state.turn) return null;
    if (state.phase === 'place') {
      var list = cgLegalPlacements(state.board, state.current);
      if (!list.length) return null;
      var best = null, bestV = -Infinity;
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        var v = cgEvalPlace(state, c.x, c.y, c.rot) + rng() * 0.4;
        if (v > bestV) { bestV = v; best = c; }
      }
      return best ? { type: 'place', x: best.x, y: best.y, rot: best.rot } : null;
    }
    if (state.phase === 'meeple') {
      var ti = state.board.length - 1;
      var pl = state.players[seat];
      if (!pl || pl.meeples <= 0) return { type: 'skip' };
      var opts = cgMeepleOptions(state, ti);
      if (!opts.length) return { type: 'skip' };
      var pick = null, pv = -Infinity;
      for (var k = 0; k < opts.length; k++) {
        var o = opts[k];
        var val;
        if (o.kind === 'c') val = o.complete ? 100 + cgOptPts(o) : (o.size * 3 + o.pennant * 2);
        else if (o.kind === 'r') val = o.complete ? 100 + cgOptPts(o) : (o.size * 1.5);
        else val = o.complete ? 109 : (9 - o.around) * 1.2;
        if (val > pv) { pv = val; pick = o; }
      }
      if (!pick) return { type: 'skip' };
      var take = false;
      if (pick.complete) take = true;
      else if (pl.meeples >= 5) take = rng() < 0.85;
      else if (pl.meeples >= 3) take = rng() < 0.6;
      else take = rng() < 0.3;
      return take ? { type: 'meeple', feat: pick.feat } : { type: 'skip' };
    }
    return null;
  }

  var META_CARCASSONNE = {
    key: 'carcassonne', name: '🏰 성벽 타일', emoji: '🏰', genre: 'tile', genreName: '타일 배치',
    min: 2, max: 5, minP: 2, maxP: 5, bots: true, botTarget: 3, minutes: 25, isNew: true,
    desc: '성벽·길·수도원 타일을 이어 붙이고 미플을 보내 도시와 길을 점령하는 클래식 타일 배치 게임',
    intro: '차례마다 타일을 1장 뽑아 회전시키고, 인접한 타일과 변(도시·길·들판)이 맞는 곳에 이어 붙여요. 원하면 그 타일의 도시·길·수도원에 미플을 1개 놓아 영역을 차지합니다(각 7개). 도시·길·수도원이 완성되는 순간 미플 소유자가 점수를 받고 미플이 돌아와요. 덱이 떨어지면 미완성 영역도 점수로 정산해 가장 높은 점수가 승리!',
    tags: ['카르카손', '타일', '영토', '미플', '전략', 'carcassonne'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '압축 24타일 · 미플 7개' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '표준 48타일 · 미플 7개' }
    }
  };
  PLUGIN_CARCASSONNE = buildPlugin(META_CARCASSONNE, {
    createState: cgCreate, applyAction: cgApply, projectForPlayer: cgProject,
    normalize: cgNormalize, nextBotAction: cgBot
  });
  PACK_DATA.cgTypes = CG_TYPES;
  PACK_DATA.cgSpeedCounts = CG_SPEED_COUNTS;
  PACK_DATA.cgClassicCounts = CG_CLASSIC_COUNTS;
  PACK_HELP.cgLegalPlacements = cgLegalPlacements;
  PACK_HELP.cgComp = cgComp;
  PACK_HELP.cgCanPlace = cgCanPlace;
  PACK_HELP.cgMeepleOptions = cgMeepleOptions;
  PACK_HELP.cgMap = cgMap;
  PACK_HELP.cgMonasteryInfo = cgMonasteryInfo;
  PACK_HELP.cgResolve = cgResolve;

  /* =====================================================================
     2) QWIRKLE — 🔷 도형 라인  (2~4인)
        · 6색 × 6모양 = 36종 타일, 손패 6장
        · 같은 줄(가로 또는 세로)에 이웃하며 “같은 색 전부” 또는 “같은 모양 전부”(중복 불가)로 1~6장 배치
        · 줄 점수 = 줄 길이(새로 만들거나 늘린 모든 줄 합산 · 고립된 1장은 1점), 6장 완성 = 쿼클 +6
        · 교체: 손패 1~6장을 주머니와 맞바꾸기(주머니에 남은 수만큼) · 통과는 주머니가 비었을 때만
        · 손패를 비우고 주머니도 비면 +6 보너스 후 최고 점수 승리
        · ⚡ speed: 54타일 / 👑 classic: 108타일(전 종류 3장씩)
     ===================================================================== */
  var QW_COLORS = ['빨강', '주황', '노랑', '초록', '파랑', '보라'];
  var QW_SHAPES = ['원', '사각', '삼각', '별', '십자', '다이아'];
  var QW_HAND = 6;
  var QW_DX = [1, -1, 0, 0];
  var QW_DY = [0, 0, 1, -1];
  function qwColor(t) { return Math.floor(t / 6); }
  function qwShape(t) { return t % 6; }
  function qwName(t) { return QW_COLORS[qwColor(t) || 0] + ' ' + QW_SHAPES[qwShape(t) || 0]; }
  function qwKey(x, y) { return x + ',' + y; }
  function qwBuildOcc(board) {
    var m = {};
    for (var i = 0; i < board.length; i++) m[qwKey(board[i].x, board[i].y)] = board[i].t;
    return m;
  }
  function qwLineValid(types) {
    if (!types.length) return false;
    var sameColor = true, sameShape = true, seen = {};
    for (var i = 0; i < types.length; i++) {
      if (qwColor(types[i]) !== qwColor(types[0])) sameColor = false;
      if (qwShape(types[i]) !== qwShape(types[0])) sameShape = false;
      if (seen[types[i]]) return false;
      seen[types[i]] = 1;
    }
    return sameColor || sameShape;
  }
  /* 핵심 검사 + 점수: occ(기존 보드 맵), boardCount, cells[{x,y,t}] */
  function qwCheck(occ, boardCount, cells) {
    if (!Array.isArray(cells) || cells.length < 1 || cells.length > QW_HAND) return { ok: false, error: 'bad_cells' };
    var addMap = {}, i, c, k;
    var norm = [];
    for (i = 0; i < cells.length; i++) {
      c = cells[i];
      if (!c || typeof c !== 'object') return { ok: false, error: 'bad_cell' };
      if (!isInt(c.x) || !isInt(c.y)) return { ok: false, error: 'bad_cell' };
      var x = c.x, y = c.y, t = num(c.t, -1);
      if (x < -60 || x > 60 || y < -60 || y > 60) return { ok: false, error: 'out_of_range' };
      if (t < 0 || t > 35) return { ok: false, error: 'bad_tile' };
      k = qwKey(x, y);
      if (addMap[k] !== undefined) return { ok: false, error: 'dup_cell' };
      if (occ[k] !== undefined) return { ok: false, error: 'occupied' };
      addMap[k] = t;
      norm.push({ x: x, y: y, t: t });
    }
    var sameRow = true, sameCol = true;
    for (i = 1; i < norm.length; i++) {
      if (norm[i].y !== norm[0].y) sameRow = false;
      if (norm[i].x !== norm[0].x) sameCol = false;
    }
    if (!sameRow && !sameCol) return { ok: false, error: 'not_a_line' };
    if (norm.length > 1) {
      var sorted = norm.slice().sort(function (a, b) { return sameRow ? (a.x - b.x) : (a.y - b.y); });
      for (i = 1; i < sorted.length; i++) {
        var step = sameRow ? (sorted[i].x - sorted[i - 1].x) : (sorted[i].y - sorted[i - 1].y);
        if (step !== 1) return { ok: false, error: 'gap' };
      }
    }
    function at(ax, ay) { var kk = qwKey(ax, ay); var v = addMap[kk]; return v !== undefined ? v : occ[kk]; }
    if (boardCount === 0) {
      var ts = [];
      for (i = 0; i < norm.length; i++) ts.push(norm[i].t);
      if (!qwLineValid(ts)) return { ok: false, error: 'line_mismatch' };
    } else {
      var touches = false;
      for (i = 0; i < norm.length && !touches; i++) {
        var tx = norm[i].x, ty = norm[i].y;
        if (occ[qwKey(tx + 1, ty)] !== undefined || occ[qwKey(tx - 1, ty)] !== undefined ||
            occ[qwKey(tx, ty + 1)] !== undefined || occ[qwKey(tx, ty - 1)] !== undefined) touches = true;
      }
      if (!touches) return { ok: false, error: 'not_connected' };
    }
    var lines = {};
    for (i = 0; i < norm.length; i++) {
      var cx = norm[i].x, cy = norm[i].y;
      var lx = cx, rx = cx, x2;
      while (at(lx - 1, cy) !== undefined) lx--;
      while (at(rx + 1, cy) !== undefined) rx++;
      if (rx - lx + 1 > 6) return { ok: false, error: 'row_too_long' };
      var rowT = [];
      for (x2 = lx; x2 <= rx; x2++) rowT.push(at(x2, cy));
      if (rowT.length > 1 && !qwLineValid(rowT)) return { ok: false, error: 'row_invalid' };
      if (rowT.length > 1) lines['R' + cy + ':' + lx] = rowT.length;
      var uy = cy, dy = cy, y2;
      while (at(cx, uy - 1) !== undefined) uy--;
      while (at(cx, dy + 1) !== undefined) dy++;
      if (dy - uy + 1 > 6) return { ok: false, error: 'col_too_long' };
      var colT = [];
      for (y2 = uy; y2 <= dy; y2++) colT.push(at(cx, y2));
      if (colT.length > 1 && !qwLineValid(colT)) return { ok: false, error: 'col_invalid' };
      if (colT.length > 1) lines['C' + cx + ':' + uy] = colT.length;
    }
    var score = 0, counted = 0, qwirkles = 0;
    for (var key in lines) {
      if (!Object.prototype.hasOwnProperty.call(lines, key)) continue;
      var len = lines[key];
      score += len; counted++;
      if (len === 6) { score += 6; qwirkles++; }
    }
    if (!counted) score = 1;
    return { ok: true, score: score, qwirkles: qwirkles, cells: norm };
  }
  function qwDrawTo(st, seat) {
    var p = st.players[seat];
    while (p.hand.length < QW_HAND && st.deck.length > 0) p.hand.push(num(st.deck.pop(), 0));
  }
  function qwFinish(st, msg) {
    st.over = true;
    st.phase = 'over';
    var w = maxScoreSeat(st.players, st.n);
    st.winner = w.winner;
    st.tied = w.tied;
    st.lastEvent = { type: 'over', seat: -1, msg: '게임 종료! ' + (msg ? msg + ' ' : '') + winnerText(st.players, st.n) };
  }
  function qwNextTurn(st) {
    st.turn = (st.turn + 1) % st.n;
    if (st.turn === 0) st.round = num(st.round, 1) + 1;
  }

  function qwCreate(players, setup, rng) {
    rng = makeRng(rng);
    var ro = roster(players, setup, 2, 4);
    var mode = modeOf(setup);
    var n = ro.n;
    var deck = [], t, i;
    if (mode === 'classic') {
      for (t = 0; t < 36; t++) for (i = 0; i < 3; i++) deck.push(t);
    } else {
      for (t = 0; t < 36; t++) deck.push(t);
      var ids = [];
      for (i = 0; i < 36; i++) ids.push(i);
      shuffleArr(ids, rng);
      for (i = 0; i < 18; i++) deck.push(ids[i]);
    }
    shuffleArr(deck, rng);
    var ps = [];
    for (i = 0; i < n; i++) ps.push({ name: ro.names[i], bot: !!ro.bots[i], score: 0, hand: [] });
    var st = {
      v: VERSION, key: 'qwirkle', gameMode: mode, n: n, players: ps,
      board: [], deck: deck, turn: 0, phase: 'play',
      passRun: 0, stale: 0, round: 1, over: false, winner: -1, tied: false,
      lastEvent: { type: 'start', seat: -1, msg: '첫 타일은 같은 색 또는 같은 모양으로 줄을 만들어 놓으세요.' }, seq: 0
    };
    for (i = 0; i < n; i++) qwDrawTo(st, i);
    return st;
  }

  function qwApply(state0, seat, action, rng) {
    rng = makeRng(rng);
    if (!state0 || typeof state0 !== 'object') return badAction(state0, 'no_state');
    if (state0.phase === 'over' || state0.over === true) return badAction(state0, 'game_over');
    if (!isInt(seat) || seat < 0 || seat >= state0.n) return badAction(state0, 'bad_seat');
    if (!action || typeof action !== 'object') return badAction(state0, 'bad_action');
    if (seat !== state0.turn) return badAction(state0, 'not_your_turn');
    var s = clone(state0);
    var pl = s.players[seat];
    var i;
    if (action.type === 'place') {
      if (!Array.isArray(action.cells)) return badAction(state0, 'bad_cells');
      var cells = [];
      for (i = 0; i < action.cells.length; i++) {
        var cc = action.cells[i];
        if (!cc || typeof cc !== 'object') return badAction(state0, 'bad_cell');
        cells.push({ x: num(cc.x, -999), y: num(cc.y, -999), t: num(cc.t, -1) });
      }
      if (cells.length < 1 || cells.length > QW_HAND) return badAction(state0, 'bad_cells');
      /* 손패 소지 확인(검사 전에 먼저) */
      var need = {};
      for (i = 0; i < cells.length; i++) {
        var nt = cells[i].t;
        if (nt < 0 || nt > 35) return badAction(state0, 'bad_tile');
        need[nt] = (need[nt] || 0) + 1;
        if (need[nt] > pl.hand.filter(function (x) { return x === nt; }).length) return badAction(state0, 'not_in_hand');
      }
      var occ = qwBuildOcc(s.board);
      var res = qwCheck(occ, s.board.length, cells);
      if (!res.ok) return badAction(state0, res.error);
      /* 손패 소모 */
      var tmp = pl.hand.slice();
      for (i = 0; i < res.cells.length; i++) {
        var ix = tmp.indexOf(res.cells[i].t);
        if (ix < 0) return badAction(state0, 'not_in_hand');
        tmp.splice(ix, 1);
      }
      pl.hand = tmp;
      for (i = 0; i < res.cells.length; i++) s.board.push({ x: res.cells[i].x, y: res.cells[i].y, t: res.cells[i].t });
      pl.score += res.score;
      qwDrawTo(s, seat);
      s.passRun = 0; s.stale = 0;
      s.lastEvent = {
        type: 'place', seat: seat,
        msg: pl.name + '님이 ' + res.cells.length + '장 배치 (+' + res.score + '점' + (res.qwirkles ? ', 쿼클 +' + (6 * res.qwirkles) : '') + ')'
      };
      if (pl.hand.length === 0) {
        pl.score += 6;
        qwFinish(s, pl.name + '님이 마지막 타일을 놓아 +6!');
      } else {
        qwNextTurn(s);
      }
      bumpSeq(s);
      return okState(s);
    }
    if (action.type === 'swap') {
      if (!Array.isArray(action.tiles) || action.tiles.length < 1 || action.tiles.length > QW_HAND) return badAction(state0, 'bad_swap');
      var tiles = [];
      for (i = 0; i < action.tiles.length; i++) tiles.push(num(action.tiles[i], -1));
      if (s.deck.length < tiles.length) return badAction(state0, 'bag_too_small');
      var tmp2 = pl.hand.slice();
      for (i = 0; i < tiles.length; i++) {
        var ix2 = tmp2.indexOf(tiles[i]);
        if (ix2 < 0) return badAction(state0, 'not_in_hand');
        tmp2.splice(ix2, 1);
      }
      for (i = 0; i < tiles.length; i++) s.deck.push(tiles[i]);
      shuffleArr(s.deck, rng);
      pl.hand = tmp2;
      for (i = 0; i < tiles.length; i++) { if (s.deck.length) pl.hand.push(num(s.deck.pop(), 0)); }
      qwDrawTo(s, seat);
      s.stale++; s.passRun = 0;
      s.lastEvent = { type: 'swap', seat: seat, msg: pl.name + '님이 타일 ' + tiles.length + '장을 교체했습니다.' };
      if (s.stale >= s.n * 2) qwFinish(s, '교체가 길어져 게임을 마칩니다.');
      else qwNextTurn(s);
      bumpSeq(s);
      return okState(s);
    }
    if (action.type === 'pass') {
      if (!(s.deck.length === 0 || s.stale >= s.n)) return badAction(state0, 'pass_not_allowed');
      s.stale++; s.passRun++;
      s.lastEvent = { type: 'pass', seat: seat, msg: pl.name + '님이 차례를 넘겼습니다.' };
      if (s.passRun >= s.n || s.stale >= s.n * 2) qwFinish(s, '모두 놓을 타일이 없어 게임을 마칩니다.');
      else qwNextTurn(s);
      bumpSeq(s);
      return okState(s);
    }
    return badAction(state0, 'bad_action_type');
  }

  function qwProject(state, seat) {
    var s = clone(state);
    s.deck = [];
    s.deckCount = state.deck ? state.deck.length : 0;
    for (var i = 0; i < s.players.length; i++) {
      var raw = (state.players[i] && state.players[i].hand) ? state.players[i].hand : [];
      s.players[i].hand = (i === seat) ? raw.slice() : [];
      s.players[i].handCount = raw.length;
    }
    return s;
  }

  function qwNormalize(state) {
    if (!state || typeof state !== 'object') state = {};
    var n = clampInt(state.n, 2, 4, 2);
    var ps = toArr(state.players);
    var players = [];
    for (var i = 0; i < n; i++) {
      var p = (ps[i] && typeof ps[i] === 'object') ? ps[i] : {};
      players.push({
        name: str(p.name, '플레이어' + (i + 1), 12),
        bot: !!p.bot,
        score: num(p.score, 0),
        hand: intList(p.hand, 0, 35, 0)
      });
    }
    var rawBoard = toArr(state.board);
    var board = [];
    for (var b = 0; b < rawBoard.length; b++) {
      var t = (rawBoard[b] && typeof rawBoard[b] === 'object') ? rawBoard[b] : {};
      board.push({ x: clampInt(t.x, -60, 60, 0), y: clampInt(t.y, -60, 60, 0), t: clampInt(t.t, 0, 35, 0) });
    }
    var deck = intList(state.deck, 0, 35, 0);
    var le = (state.lastEvent && typeof state.lastEvent === 'object') ? state.lastEvent : {};
    var phase = (state.phase === 'over') ? 'over' : 'play';
    return {
      v: VERSION, key: 'qwirkle',
      gameMode: state.gameMode === 'classic' ? 'classic' : 'speed',
      n: n, players: players, board: board, deck: deck,
      turn: clampInt(state.turn, 0, n - 1, 0),
      phase: phase,
      passRun: num(state.passRun, 0), stale: num(state.stale, 0),
      round: num(state.round, 1), over: state.over === true,
      winner: clampInt(state.winner, -1, n - 1, -1), tied: state.tied === true,
      lastEvent: { type: str(le.type, '', 16), seat: clampInt(le.seat, -1, n - 1, -1), msg: str(le.msg, '', 400) },
      seq: num(state.seq, 0)
    };
  }

  /* 봇: 기존 줄을 양 끝으로 늘리는 최적 확장 찾기 */
  function qwBestExtension(state, occ, hand) {
    var board = state.board;
    var rowsSeen = {}, colsSeen = {}, lines = [];
    var i, j, k;
    for (i = 0; i < board.length; i++) {
      var b = board[i];
      /* row line */
      var lx = b.x, rx = b.x;
      while (occ[qwKey(lx - 1, b.y)] !== undefined) lx--;
      while (occ[qwKey(rx + 1, b.y)] !== undefined) rx++;
      var rk = b.y + ':' + lx;
      if (!rowsSeen[rk]) {
        rowsSeen[rk] = 1;
        var rt = [];
        for (j = lx; j <= rx; j++) rt.push(occ[qwKey(j, b.y)]);
        lines.push({ dir: 'R', fixed: b.y, start: lx, end: rx, types: rt });
      }
      /* col line */
      var uy = b.y, dy = b.y;
      while (occ[qwKey(b.x, uy - 1)] !== undefined) uy--;
      while (occ[qwKey(b.x, dy + 1)] !== undefined) dy++;
      var ck = b.x + ':' + uy;
      if (!colsSeen[ck]) {
        colsSeen[ck] = 1;
        var ct = [];
        for (j = uy; j <= dy; j++) ct.push(occ[qwKey(b.x, j)]);
        lines.push({ dir: 'C', fixed: b.x, start: uy, end: dy, types: ct });
      }
    }
    var handUniq = [];
    for (i = 0; i < hand.length; i++) if (handUniq.indexOf(hand[i]) < 0) handUniq.push(hand[i]);
    handUniq.sort(function (a, b2) { return a - b2; });
    var best = null, bestScore = 0;
    for (i = 0; i < lines.length; i++) {
      var ln = lines[i];
      var L = ln.types.length;
      if (L >= 6) continue;
      var attrs = [];
      if (L === 1) {
        attrs.push({ isColor: true, v: qwColor(ln.types[0]) });
        attrs.push({ isColor: false, v: qwShape(ln.types[0]) });
      } else {
        var sameC = true, sameS = true;
        for (j = 1; j < L; j++) {
          if (qwColor(ln.types[j]) !== qwColor(ln.types[0])) sameC = false;
          if (qwShape(ln.types[j]) !== qwShape(ln.types[0])) sameS = false;
        }
        if (sameC) attrs.push({ isColor: true, v: qwColor(ln.types[0]) });
        if (sameS) attrs.push({ isColor: false, v: qwShape(ln.types[0]) });
      }
      var maxAdd = 6 - L;
      for (var a = 0; a < attrs.length; a++) {
        var at = attrs[a];
        var compat = [];
        for (j = 0; j < handUniq.length; j++) {
          var tt = handUniq[j];
          if (at.isColor ? (qwColor(tt) !== at.v) : (qwShape(tt) !== at.v)) continue;
          if (ln.types.indexOf(tt) >= 0) continue;
          compat.push(tt);
        }
        if (!compat.length) continue;
        var maxK = Math.min(maxAdd, compat.length);
        for (k = maxK; k >= 1; k--) {
          var chosen = compat.slice(0, k);
          for (var endSide = 0; endSide < 2; endSide++) {
            var cells = [];
            for (j = 0; j < chosen.length; j++) {
              if (ln.dir === 'R') {
                cells.push({ x: endSide === 0 ? ln.start - chosen.length + j : ln.end + 1 + j, y: ln.fixed, t: chosen[j] });
              } else {
                cells.push({ x: ln.fixed, y: endSide === 0 ? ln.start - chosen.length + j : ln.end + 1 + j, t: chosen[j] });
              }
            }
            var res = qwCheck(occ, board.length, cells);
            if (res.ok && res.score > bestScore) { bestScore = res.score; best = { cells: res.cells, score: res.score }; }
          }
        }
      }
    }
    return best;
  }

  function qwBot(state, seat, rng) {
    rng = makeRng(rng);
    if (!state || typeof state !== 'object') return null;
    if (state.phase === 'over' || state.over === true) return null;
    if (seat !== state.turn) return null;
    var pl = state.players[seat];
    if (!pl || !Array.isArray(pl.hand) || !pl.hand.length) return null;
    var i, j;
    var occ = qwBuildOcc(state.board);
    if (state.board.length === 0) {
      var bestCells = null, bestScore = -1;
      for (var attr = 0; attr < 12; attr++) {
        var isColor = attr < 6, val = attr % 6;
        var group = [];
        for (i = 0; i < pl.hand.length; i++) {
          var t = pl.hand[i];
          if ((isColor ? qwColor(t) === val : qwShape(t) === val) && group.indexOf(t) < 0) group.push(t);
        }
        if (!group.length) continue;
        group.sort(function (x, y) { return x - y; });
        var cells = [];
        for (i = 0; i < group.length; i++) cells.push({ x: i, y: 0, t: group[i] });
        var res = qwCheck(occ, 0, cells);
        if (res.ok && res.score > bestScore) { bestScore = res.score; bestCells = res.cells; }
      }
      if (bestCells) return { type: 'place', cells: bestCells };
      return { type: 'place', cells: [{ x: 0, y: 0, t: pl.hand[0] }] };
    }
    var cand = {};
    for (i = 0; i < state.board.length; i++) {
      var bt = state.board[i];
      for (var d = 0; d < 4; d++) {
        var nx = bt.x + QW_DX[d], ny = bt.y + QW_DY[d];
        var kk = qwKey(nx, ny);
        if (occ[kk] === undefined) cand[kk] = [nx, ny];
      }
    }
    var uniq = [];
    for (i = 0; i < pl.hand.length; i++) if (uniq.indexOf(pl.hand[i]) < 0) uniq.push(pl.hand[i]);
    var bestSingle = null, bestSingleScore = -1, bestJitter = -1;
    for (var key in cand) {
      if (!Object.prototype.hasOwnProperty.call(cand, key)) continue;
      var cx = cand[key][0], cy = cand[key][1];
      for (j = 0; j < uniq.length; j++) {
        var r1 = qwCheck(occ, state.board.length, [{ x: cx, y: cy, t: uniq[j] }]);
        if (!r1.ok) continue;
        var jt = rng();
        if (r1.score > bestSingleScore || (r1.score === bestSingleScore && jt > bestJitter)) {
          bestSingleScore = r1.score; bestJitter = jt; bestSingle = r1.cells;
        }
      }
    }
    var ext = null;
    if (rng() < 0.8) ext = qwBestExtension(state, occ, pl.hand);
    if (ext && ext.score >= bestSingleScore) {
      if (!bestSingle || ext.score > bestSingleScore || rng() < 0.5) return { type: 'place', cells: ext.cells };
    }
    if (bestSingle) return { type: 'place', cells: bestSingle };
    /* 놓을 수 없음 → 교체(주머니에 여유 있을 때) 또는 통과 */
    if (state.deck.length > 0) {
      var sw = Math.min(pl.hand.length, state.deck.length, QW_HAND);
      if (sw >= 1) return { type: 'swap', tiles: pl.hand.slice(0, sw) };
    }
    return { type: 'pass' };
  }

  var META_QWIRKLE = {
    key: 'qwirkle', name: '🔷 도형 라인', emoji: '🔷', genre: 'tile', genreName: '타일 배치',
    min: 2, max: 4, minP: 2, maxP: 4, bots: true, botTarget: 3, minutes: 25, isNew: true,
    desc: '6색×6모양 타일을 같은 색 또는 같은 모양의 줄로 이어 붙이며 6장 완성 쿼클 보너스를 노리는 타일 게임',
    intro: '손에 타일 6장을 들고, 가로 또는 세로 한 줄에 “전부 같은 색” 또는 “전부 같은 모양”(같은 타일 중복 불가)으로 1~6장을 이어 붙여요. 새로 늘린 줄마다 길이만큼 점수를 얻고, 6장을 채워 쿼클을 완성하면 +6점! 놓을 타일이 없으면 일부를 주머니와 바꿀 수 있어요. 주머니가 비고 누군가 손패를 다 비우면 게임 종료(+6점 보너스) 후 최고 점수가 승리!',
    tags: ['쿼클', '타일', '색', '모양', '라인', 'qwirkle'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '54타일(36종+18장 추가)' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '108타일(36종×3장)' }
    }
  };
  PLUGIN_QWIRKLE = buildPlugin(META_QWIRKLE, {
    createState: qwCreate, applyAction: qwApply, projectForPlayer: qwProject,
    normalize: qwNormalize, nextBotAction: qwBot
  });
  PACK_DATA.qwColors = QW_COLORS;
  PACK_DATA.qwShapes = QW_SHAPES;
  PACK_HELP.qwCheck = qwCheck;
  PACK_HELP.qwBuildOcc = qwBuildOcc;
  PACK_HELP.qwLineValid = qwLineValid;
  PACK_HELP.qwName = qwName;
  PACK_HELP.qwColor = qwColor;
  PACK_HELP.qwShape = qwShape;


  /* =====================================================================
     3) TIMELINE — 🕰️ 역사 연표  (2~6인)
        · 한국사·세계사·과학·문화 사건 카드 104장(정확한 연도, 모두 다른 연도)
        · 중앙 연표(오름차순) 사이에 손패의 사건 카드를 끼워 넣기 → 맞으면 연표에 공개 배치, 틀리면 버리고 새 카드 1장
        · 손패를 먼저 비우면 승리 · ⚡ speed: 손패 3장 / 👑 classic: 손패 5장
        · projectForPlayer: 손패의 연도는 본인 포함 전원에게 완전 마스킹 (본인은 사건 이름·분류만, 타인은 장수만)
     ===================================================================== */
  var TL_EVENTS = (function () {
    var raw = [
      [-490, '마라톤 전투', '세계사'],
      [-431, '펠로폰네소스 전쟁 발발', '세계사'],
      [-334, '알렉산드로스 대왕의 동방 원정 시작', '세계사'],
      [-221, '진 시황제의 중국 통일', '세계사'],
      [-44, '율리우스 카이사르 암살', '세계사'],
      [-27, '아우구스투스 로마 황제 즉위', '세계사'],
      [80, '콜로세움 완공', '세계사'],
      [313, '밀라노 칙령 반포', '세계사'],
      [395, '로마 제국 동서 분열', '세계사'],
      [476, '서로마 제국 멸망', '세계사'],
      [622, '무함마드의 헤지라', '세계사'],
      [800, '샤를마뉴 대관', '세계사'],
      [1066, '노르만 정복', '세계사'],
      [1095, '제1차 십자군 소집', '세계사'],
      [1145, '삼국사기 편찬', '한국사'],
      [1206, '칭기즈칸의 몽골 통일', '세계사'],
      [1215, '마그나 카르타', '세계사'],
      [1251, '팔만대장경 완성', '한국사'],
      [1337, '백년전쟁 시작', '세계사'],
      [1347, '흑사병 유럽 상륙', '세계사'],
      [1377, '직지심체요절 간행', '한국사'],
      [1418, '세종 즉위', '한국사'],
      [1441, '측우기 제작', '한국사'],
      [1446, '훈민정음 반포', '한국사'],
      [1453, '콘스탄티노폴리스 함락', '세계사'],
      [1455, '구텐베르크 성경 인쇄', '문화'],
      [1485, '동국통감 편찬', '한국사'],
      [1492, '콜럼버스 신대륙 도착', '세계사'],
      [1504, '미켈란젤로 다비드상 완성', '문화'],
      [1517, '루터 95개조 반박문', '세계사'],
      [1519, '마젤란 함대 세계일주 출발', '세계사'],
      [1543, '코페르니쿠스 지동설 발표', '과학'],
      [1592, '임진왜란 발발', '한국사'],
      [1597, '명량대첩', '한국사'],
      [1610, '갈릴레이 목성 위성 관측', '과학'],
      [1620, '메이플라워호 신대륙 도착', '세계사'],
      [1636, '병자호란', '한국사'],
      [1687, '뉴턴 프린키피아 출간', '과학'],
      [1688, '영국 명예혁명', '세계사'],
      [1769, '와트 증기기관 특허', '과학'],
      [1776, '미국 독립선언', '세계사'],
      [1789, '프랑스 혁명 시작', '세계사'],
      [1796, '수원 화성 완공', '한국사'],
      [1815, '나폴레옹 워털루 전투', '세계사'],
      [1824, '베토벤 교향곡 9번 초연', '문화'],
      [1829, '스티븐슨 로켓호', '과학'],
      [1837, '빅토리아 여왕 즉위', '세계사'],
      [1848, '공산당 선언 발표', '세계사'],
      [1859, '다윈 종의 기원 출간', '과학'],
      [1861, '미국 남북전쟁 발발', '세계사'],
      [1866, '멘델 유전법칙 발표', '과학'],
      [1868, '메이지 유신', '세계사'],
      [1876, '강화도 조약', '한국사'],
      [1879, '에디슨 전구 실용화', '과학'],
      [1894, '갑오개혁', '한국사'],
      [1896, '제1회 아테네 올림픽', '문화'],
      [1897, '대한제국 선포', '한국사'],
      [1901, '제1회 노벨상 시상', '문화'],
      [1903, '라이트 형제 최초 동력 비행', '과학'],
      [1904, '러일전쟁 발발', '세계사'],
      [1905, '을사늑약', '한국사'],
      [1909, '안중근 하얼빈 의거', '한국사'],
      [1910, '한일병탄', '한국사'],
      [1912, '타이타닉 침몰', '세계사'],
      [1914, '제1차 세계대전 발발', '세계사'],
      [1917, '러시아 10월 혁명', '세계사'],
      [1919, '3·1 운동', '한국사'],
      [1928, '페니실린 발견', '과학'],
      [1929, '대공황 시작', '세계사'],
      [1930, '제1회 FIFA 월드컵', '문화'],
      [1936, '베를린 올림픽 손기정 금메달', '한국사'],
      [1939, '제2차 세계대전 발발', '세계사'],
      [1945, '8·15 광복', '한국사'],
      [1947, '마셜 플랜 발표', '세계사'],
      [1948, '대한민국 정부 수립', '한국사'],
      [1949, '중화인민공화국 수립', '세계사'],
      [1950, '한국전쟁 발발', '한국사'],
      [1953, 'DNA 이중나선 구조 규명', '과학'],
      [1957, '스푸트니크 1호 발사', '과학'],
      [1960, '4·19 혁명', '한국사'],
      [1961, '5·16 군사정변', '한국사'],
      [1963, '워싱턴 대행진 연설', '문화'],
      [1964, '비틀즈 미국 데뷔', '문화'],
      [1969, '아폴로 11호 달 착륙', '과학'],
      [1970, '경부고속도로 개통', '한국사'],
      [1972, '유신 헌법 공포', '한국사'],
      [1977, '스타워즈 개봉', '문화'],
      [1978, '중국 개혁개방 시작', '세계사'],
      [1980, '5·18 민주화운동', '한국사'],
      [1987, '6월 민주항쟁', '한국사'],
      [1988, '서울 올림픽', '문화'],
      [1989, '베를린 장벽 붕괴', '세계사'],
      [1991, '소련 해체', '세계사'],
      [1993, '유럽연합(EU) 출범', '세계사'],
      [1996, '복제 양 돌리 탄생', '과학'],
      [1997, 'IMF 구제금융 요청', '한국사'],
      [1999, '유로화 도입', '세계사'],
      [2001, '9·11 테러', '세계사'],
      [2002, '한일 월드컵 개최', '문화'],
      [2003, '인간 게놈 지도 완성', '과학'],
      [2007, '아이폰 발표', '과학'],
      [2008, '글로벌 금융위기', '세계사'],
      [2012, '힉스 입자 발견', '과학'],
      [2020, '코로나19 팬데믹 선언', '세계사']
    ];
    var out = [];
    for (var i = 0; i < raw.length; i++) out.push({ id: i, year: raw[i][0], label: raw[i][1], cat: raw[i][2] });
    return out;
  })();
  var TL_MAX_TURNS = 800;
  function tlEvent(id) { return (id >= 0 && id < TL_EVENTS.length) ? TL_EVENTS[id] : null; }
  function tlPub(ev) { return { id: ev.id, year: ev.year, label: ev.label, cat: ev.cat }; }
  function tlYearStr(y) { return y < 0 ? ('기원전 ' + (-y) + '년') : (y + '년'); }

  function tlNextTurn(s) {
    s.turnCount = num(s.turnCount, 0) + 1;
    s.turn = (s.turn + 1) % s.n;
    if (s.turn === 0) s.round = num(s.round, 1) + 1;
  }
  function tlCreate(players, setup, rng) {
    rng = makeRng(rng);
    var ro = roster(players, setup, 2, 6);
    var mode = modeOf(setup);
    var n = ro.n;
    var handSize = mode === 'classic' ? 5 : 3;
    var deck = [];
    for (var i = 0; i < TL_EVENTS.length; i++) deck.push(i);
    shuffleArr(deck, rng);
    var startId = num(deck.pop(), 0);
    var ev = TL_EVENTS[startId];
    var timeline = [tlPub(ev)];
    var ps = [];
    for (var p = 0; p < n; p++) ps.push({ name: ro.names[p], bot: !!ro.bots[p], hand: [] });
    for (var h = 0; h < handSize; h++) {
      for (var q = 0; q < n; q++) { if (deck.length) ps[q].hand.push(num(deck.pop(), 0)); }
    }
    return {
      v: VERSION, key: 'timeline', gameMode: mode, n: n, players: ps,
      timeline: timeline, deck: deck, discard: [],
      turn: 0, phase: 'play', round: 1, turnCount: 0, over: false, winner: -1, tied: false,
      lastEvent: { type: 'start', seat: -1, msg: '연표의 시작 사건: ' + ev.label + ' (' + tlYearStr(ev.year) + ')' },
      seq: 0
    };
  }

  function tlApply(state0, seat, action, rng) {
    rng = makeRng(rng);
    if (!state0 || typeof state0 !== 'object') return badAction(state0, 'no_state');
    if (state0.phase === 'over' || state0.over === true) return badAction(state0, 'game_over');
    if (!isInt(seat) || seat < 0 || seat >= state0.n) return badAction(state0, 'bad_seat');
    if (!action || typeof action !== 'object') return badAction(state0, 'bad_action');
    if (seat !== state0.turn) return badAction(state0, 'not_your_turn');
    if (action.type !== 'place') return badAction(state0, 'expected_place');
    var s = clone(state0);
    var pl = s.players[seat];
    var hi = num(action.hi, -1), gap = num(action.gap, -1);
    if (hi < 0 || hi >= pl.hand.length) return badAction(state0, 'bad_hand_index');
    var L = s.timeline.length;
    if (gap < 0 || gap > L) return badAction(state0, 'bad_gap');
    var cardId = pl.hand[hi];
    var ev = tlEvent(cardId);
    if (!ev) return badAction(state0, 'bad_card');
    var left = gap > 0 ? s.timeline[gap - 1] : null;
    var right = gap < L ? s.timeline[gap] : null;
    var correct = (!left || left.year < ev.year) && (!right || ev.year < right.year);
    pl.hand.splice(hi, 1);
    if (correct) {
      s.timeline.splice(gap, 0, tlPub(ev));
      s.lastEvent = { type: 'correct', seat: seat, msg: pl.name + '님 정답! "' + ev.label + '"은 ' + tlYearStr(ev.year) + ' (' + ev.cat + ')' };
      if (pl.hand.length === 0) {
        s.over = true; s.phase = 'over'; s.winner = seat; s.tied = false;
        s.lastEvent.msg += ' — 손패를 모두 비우고 승리!';
      } else tlNextTurn(s);
    } else {
      s.discard.push(cardId);
      if (s.deck.length === 0 && s.discard.length > 0) {
        s.deck = s.discard.slice();
        s.discard = [];
        shuffleArr(s.deck, rng);
      }
      if (s.deck.length > 0) pl.hand.push(num(s.deck.pop(), 0));
      s.lastEvent = { type: 'wrong', seat: seat, msg: pl.name + '님 오답! 카드를 버리고 새 카드를 1장 뽑습니다.' };
      if (pl.hand.length === 0) {
        s.over = true; s.phase = 'over'; s.winner = seat; s.tied = false;
        s.lastEvent.msg += ' — 손패를 모두 비우고 승리!';
      } else tlNextTurn(s);
    }
    if (!s.over && s.turnCount >= TL_MAX_TURNS) {
      var best = 0, fewest = Infinity, cnt = 0;
      for (var i = 0; i < s.n; i++) {
        var hc = s.players[i].hand.length;
        if (hc < fewest) { fewest = hc; best = i; cnt = 1; } else if (hc === fewest) cnt++;
      }
      s.over = true; s.phase = 'over'; s.winner = best; s.tied = cnt > 1;
      s.lastEvent = { type: 'over', seat: -1, msg: '게임 종료! 남은 손패가 가장 적은 ' + s.players[best].name + '님 승리!' };
    }
    bumpSeq(s);
    return okState(s);
  }

  function tlProject(state, seat) {
    var s = clone(state);
    s.deck = [];
    s.discard = [];
    s.deckCount = state.deck ? state.deck.length : 0;
    s.discardCount = state.discard ? state.discard.length : 0;
    for (var i = 0; i < s.players.length; i++) {
      var raw = (state.players[i] && state.players[i].hand) ? state.players[i].hand : [];
      var out = [];
      if (i === seat) {
        for (var k = 0; k < raw.length; k++) {
          var ev = tlEvent(raw[k]);
          out.push(ev ? { label: ev.label, cat: ev.cat } : { label: '?', cat: '' });
        }
      }
      s.players[i].hand = out;
      s.players[i].handCount = raw.length;
    }
    return s;
  }

  function tlNormalize(state) {
    if (!state || typeof state !== 'object') state = {};
    var n = clampInt(state.n, 2, 6, 2);
    var ps = toArr(state.players);
    var players = [];
    for (var i = 0; i < n; i++) {
      var p = (ps[i] && typeof ps[i] === 'object') ? ps[i] : {};
      players.push({
        name: str(p.name, '플레이어' + (i + 1), 12),
        bot: !!p.bot,
        hand: intList(p.hand, 0, TL_EVENTS.length - 1, 0)
      });
    }
    var rawTl = toArr(state.timeline);
    var timeline = [];
    for (var k = 0; k < rawTl.length; k++) {
      var e = (rawTl[k] && typeof rawTl[k] === 'object') ? rawTl[k] : {};
      var id = clampInt(e.id, 0, TL_EVENTS.length - 1, 0);
      timeline.push(tlPub(TL_EVENTS[id]));
    }
    if (!timeline.length) timeline.push(tlPub(TL_EVENTS[0]));
    var le = (state.lastEvent && typeof state.lastEvent === 'object') ? state.lastEvent : {};
    var phase = (state.phase === 'over') ? 'over' : 'play';
    return {
      v: VERSION, key: 'timeline',
      gameMode: state.gameMode === 'classic' ? 'classic' : 'speed',
      n: n, players: players, timeline: timeline,
      deck: intList(state.deck, 0, TL_EVENTS.length - 1, 0),
      discard: intList(state.discard, 0, TL_EVENTS.length - 1, 0),
      turn: clampInt(state.turn, 0, n - 1, 0),
      phase: phase, round: num(state.round, 1), turnCount: num(state.turnCount, 0),
      over: state.over === true,
      winner: clampInt(state.winner, -1, n - 1, -1), tied: state.tied === true,
      lastEvent: { type: str(le.type, '', 16), seat: clampInt(le.seat, -1, n - 1, -1), msg: str(le.msg, '', 400) },
      seq: num(state.seq, 0)
    };
  }

  function tlBot(state, seat, rng) {
    rng = makeRng(rng);
    if (!state || typeof state !== 'object') return null;
    if (state.phase === 'over' || state.over === true) return null;
    if (seat !== state.turn) return null;
    var pl = state.players[seat];
    if (!pl || !Array.isArray(pl.hand) || !pl.hand.length) return null;
    var hi = pickIdx(rng, pl.hand.length);
    var ev = tlEvent(pl.hand[hi]);
    if (!ev) return null;
    var L = state.timeline.length;
    var gap = 0;
    for (var i = 0; i < L; i++) if (state.timeline[i].year < ev.year) gap++;
    if (rng() < 0.08) gap = pickIdx(rng, L + 1);
    return { type: 'place', hi: hi, gap: gap };
  }

  var META_TIMELINE = {
    key: 'timeline', name: '🕰️ 역사 연표', emoji: '🕰️', genre: 'quiz', genreName: '지식 추리',
    min: 2, max: 6, minP: 2, maxP: 6, bots: true, botTarget: 4, minutes: 15, isNew: true,
    desc: '사건 카드의 연도를 보지 않고 연표의 올바른 자리에 끼워 넣는 역사 지식 카드 게임',
    intro: '중앙에 공개된 연표가 있어요. 내 손패의 사건 카드는 사건 이름만 보이고 연도는 아무도 볼 수 없어요! 차례마다 카드 1장을 골라 연표에서 맞는 자리(사건 사이 또는 맨 앞·뒤)에 끼워 넣으세요. 맞히면 연표에 공개 배치되고, 틀리면 그 카드를 버리고 새 카드를 뽑아요. 손패를 먼저 다 비우는 사람이 승리!',
    tags: ['타임라인', '연표', '역사', '상식', '지식', 'timeline'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '손패 3장 시작' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '손패 5장 시작' }
    }
  };
  PLUGIN_TIMELINE = buildPlugin(META_TIMELINE, {
    createState: tlCreate, applyAction: tlApply, projectForPlayer: tlProject,
    normalize: tlNormalize, nextBotAction: tlBot
  });
  PACK_DATA.tlEvents = TL_EVENTS;
  PACK_HELP.tlEvent = tlEvent;
  PACK_HELP.tlYearStr = tlYearStr;


  /* =====================================================================
     4) THECREW — 🚤 심해 원정  (3~5인 협력 트릭테이킹)
        · 카드: 4색(산호·노랑·해조·보라) 1~9 = 36장 + 잠수함 1~4 (으뜸색, 가장 높은 잠수함이 이김) = 40장
        · 팔로우 규칙: 리드한 색이 있으면 반드시 그 색을 내고, 없으면 아무거나(잠수함 포함)
        · 미션 과제: 공개된 과제 {좌석, 카드} — 해당 좌석이 그 카드가 나온 트릭을 가져가면 성공, 아니면 실패(즉시 원정 실패)
        · 트릭 정산 후 과제 전부 성공이면 다음 미션(새 손패·새 과제)으로 · 최종 미션까지 성공하면 협력 승리
        · ⚡ speed: 미션 1개 × 과제 3단계 / 👑 classic: 미션 3개 × 과제 5단계
     ===================================================================== */
  var TC_SUITS = ['🔴 산호', '🟡 노랑', '🟢 해조', '🟣 보라', '🚤 잠수함'];
  function tcSuit(card) { return card < 36 ? Math.floor(card / 9) : 4; }
  function tcRank(card) { return card < 36 ? (card % 9) + 1 : (card - 35); }
  function tcCardName(card) {
    if (card < 36) return TC_SUITS[tcSuit(card)] + ' ' + tcRank(card);
    return '🚤 잠수함 ' + tcRank(card);
  }
  function tcCardPower(card) { return card < 36 ? tcRank(card) : 20 + tcRank(card); }
  /* trick: [{seat, card}] → 이기는 좌석 */
  function tcTrickWinner(trick) {
    if (!trick || !trick.length) return -1;
    var ledSuit = tcSuit(trick[0].card);
    var bestIdx = 0, bestIsTrump = false, bestRank = -1;
    for (var i = 0; i < trick.length; i++) {
      var c = trick[i].card, s = tcSuit(c), r = tcRank(c);
      if (i === 0) { bestIdx = 0; bestIsTrump = (s === 4); bestRank = r; continue; }
      if (s === 4) {
        if (!bestIsTrump || r > bestRank) { bestIdx = i; bestIsTrump = true; bestRank = r; }
      } else if (!bestIsTrump && s === ledSuit && r > bestRank) {
        bestIdx = i; bestRank = r;
      }
    }
    return trick[bestIdx].seat;
  }
  function tcLegalMoves(state, seat) {
    var pl = state.players[seat];
    var hand = (pl && Array.isArray(pl.hand)) ? pl.hand : [];
    if (!state.trick || !state.trick.length) return hand.slice();
    var ledSuit = tcSuit(state.trick[0].card);
    var must = [], i;
    for (i = 0; i < hand.length; i++) if (tcSuit(hand[i]) === ledSuit) must.push(hand[i]);
    if (must.length) return must;
    return hand.slice();
  }
  /* 새 미션 거래: 40장(3인은 잠수함 4 제거 → 39장) 섞어 균등 배분 + 과제 선정 */
  function tcDealMission(state, rng) {
    var n = state.n;
    var mode = state.gameMode;
    var deck = [], i;
    for (i = 0; i < 40; i++) deck.push(i);
    if (n === 3) {
      var filtered = [];
      for (i = 0; i < deck.length; i++) if (deck[i] !== 39) filtered.push(deck[i]);
      deck = filtered;
    }
    shuffleArr(deck, rng);
    var hands = [];
    for (i = 0; i < n; i++) hands.push([]);
    for (i = 0; i < deck.length; i++) hands[i % n].push(deck[i]);
    for (i = 0; i < n; i++) {
      hands[i].sort(function (a, b) { return a - b; });
      state.players[i].hand = hands[i];
    }
    state.trick = [];
    state.leader = 0;
    state.turn = 0;
    state.trickNo = 0;
    var kTasks = mode === 'classic' ? 5 : 3;
    var seatsOrder = [];
    for (i = 0; i < n; i++) seatsOrder.push(i);
    shuffleArr(seatsOrder, rng);
    var tasks = [], used = {}, trumpUsed = false;
    for (var t = 0; t < kTasks; t++) {
      var seat = seatsOrder[t % n];
      var hand = state.players[seat].hand;
      var nontrump = [], trumps = [];
      for (i = 0; i < hand.length; i++) {
        if (used[hand[i]]) continue;
        if (tcSuit(hand[i]) === 4) trumps.push(hand[i]); else nontrump.push(hand[i]);
      }
      var pool = [];
      if (nontrump.length) {
        /* 성공 가능성이 높은 강한 일반 카드(9·8 위주)만 후보로 — 잠수함 과제는 미션당 최대 1개 */
        nontrump.sort(function (a, b) { return tcCardPower(b) - tcCardPower(a); });
        pool = nontrump.slice(0, Math.min(2, nontrump.length));
      } else if (!trumpUsed && trumps.length) {
        trumps.sort(function (a, b) { return tcCardPower(b) - tcCardPower(a); });
        pool = [trumps[0]];
      }
      if (!pool.length) continue;
      var best = pool[pickIdx(rng, pool.length)];
      if (tcSuit(best) === 4) trumpUsed = true;
      used[best] = 1;
      tasks.push({ seat: seat, card: best, st: 0 });
    }
    state.tasks = tasks;
  }
  function tcTaskText(state) {
    var parts = [];
    for (var i = 0; i < state.tasks.length; i++) {
      var t = state.tasks[i];
      var nm = state.players[t.seat] ? state.players[t.seat].name : ('P' + t.seat);
      parts.push(nm + '→' + tcCardName(t.card));
    }
    return parts.join(' / ');
  }

  function tcCreate(players, setup, rng) {
    rng = makeRng(rng);
    var ro = roster(players, setup, 3, 5);
    var mode = modeOf(setup);
    var n = ro.n;
    var missions = mode === 'classic' ? 3 : 1;
    var ps = [];
    for (var i = 0; i < n; i++) ps.push({ name: ro.names[i], bot: !!ro.bots[i], hand: [] });
    var s = {
      v: VERSION, key: 'thecrew', gameMode: mode, n: n, players: ps,
      mission: 0, missions: missions, missionsWon: 0,
      tasks: [], trick: [], leader: 0, turn: 0, trickNo: 0,
      round: 1, phase: 'play', over: false, win: false,
      lastEvent: { type: 'start', seat: -1, msg: '' }, seq: 0
    };
    tcDealMission(s, rng);
    s.lastEvent = { type: 'start', seat: -1, msg: '미션 1/' + missions + ' 시작 — 과제: ' + tcTaskText(s) };
    return s;
  }

  function tcApply(state0, seat, action, rng) {
    rng = makeRng(rng);
    if (!state0 || typeof state0 !== 'object') return badAction(state0, 'no_state');
    if (state0.phase === 'over' || state0.over === true) return badAction(state0, 'game_over');
    if (!isInt(seat) || seat < 0 || seat >= state0.n) return badAction(state0, 'bad_seat');
    if (!action || typeof action !== 'object') return badAction(state0, 'bad_action');
    if (seat !== state0.turn) return badAction(state0, 'not_your_turn');
    if (action.type !== 'play') return badAction(state0, 'expected_play');
    var s = clone(state0);
    var pl = s.players[seat];
    var card = num(action.card, -1);
    if (pl.hand.indexOf(card) < 0) return badAction(state0, 'not_in_hand');
    var legal = tcLegalMoves(s, seat);
    if (legal.indexOf(card) < 0) return badAction(state0, 'must_follow_suit');
    pl.hand.splice(pl.hand.indexOf(card), 1);
    s.trick.push({ seat: seat, card: card });
    s.lastEvent = { type: 'play', seat: seat, msg: pl.name + '님이 ' + tcCardName(card) + '을(를) 냈습니다.' };
    if (s.trick.length < s.n) {
      s.turn = (s.leader + s.trick.length) % s.n;
      bumpSeq(s);
      return okState(s);
    }
    /* 트릭 정산 */
    var winner = tcTrickWinner(s.trick);
    var inTrick = {};
    for (var i = 0; i < s.trick.length; i++) inTrick[s.trick[i].card] = 1;
    var failedTask = null;
    for (var t = 0; t < s.tasks.length; t++) {
      var task = s.tasks[t];
      if (task.st !== 0) continue;
      if (!inTrick[task.card]) continue;
      if (task.seat === winner) task.st = 1;
      else { task.st = 2; failedTask = task; }
    }
    var allDone = true, anyFailed = false;
    for (var t2 = 0; t2 < s.tasks.length; t2++) {
      if (s.tasks[t2].st === 0) allDone = false;
      if (s.tasks[t2].st === 2) anyFailed = true;
    }
    s.trick = [];
    s.leader = winner;
    if (anyFailed) {
      s.over = true; s.phase = 'over'; s.win = false;
      s.lastEvent = {
        type: 'fail', seat: winner,
        msg: '트릭 승자 ' + s.players[winner].name + ' — 과제 실패(목표: ' + s.players[failedTask.seat].name + '→' + tcCardName(failedTask.card) + ')! 원정 실패…'
      };
    } else if (allDone) {
      s.missionsWon++;
      if (s.mission + 1 >= s.missions) {
        s.over = true; s.phase = 'over'; s.win = true;
        s.lastEvent = { type: 'win', seat: -1, msg: '미션 ' + (s.mission + 1) + '/' + s.missions + ' 성공! 원정 성공! 🎉' };
      } else {
        s.mission++;
        s.round = s.mission + 1;
        tcDealMission(s, rng);
        s.lastEvent = { type: 'mission', seat: -1, msg: '미션 ' + (s.mission + 1) + '/' + s.missions + ' 시작 — 과제: ' + tcTaskText(s) };
      }
    } else {
      var anyCards = false;
      for (var h = 0; h < s.n; h++) if (s.players[h].hand.length > 0) anyCards = true;
      if (!anyCards) {
        s.over = true; s.phase = 'over'; s.win = false;
        s.lastEvent = { type: 'fail', seat: -1, msg: '카드를 모두 썼지만 과제를 다 마치지 못했습니다. 원정 실패…' };
      } else {
        s.trickNo++;
        s.turn = s.leader;
        s.lastEvent = { type: 'trick', seat: winner, msg: s.players[winner].name + '님이 트릭을 가져갑니다.' };
      }
    }
    bumpSeq(s);
    return okState(s);
  }

  function tcProject(state, seat) {
    var s = clone(state);
    for (var i = 0; i < s.players.length; i++) {
      var raw = (state.players[i] && state.players[i].hand) ? state.players[i].hand : [];
      s.players[i].hand = (i === seat) ? raw.slice() : [];
      s.players[i].handCount = raw.length;
    }
    return s;
  }

  function tcNormalize(state) {
    if (!state || typeof state !== 'object') state = {};
    var n = clampInt(state.n, 3, 5, 3);
    var ps = toArr(state.players);
    var players = [];
    for (var i = 0; i < n; i++) {
      var p = (ps[i] && typeof ps[i] === 'object') ? ps[i] : {};
      players.push({
        name: str(p.name, '플레이어' + (i + 1), 12),
        bot: !!p.bot,
        hand: intList(p.hand, 0, 39, 0)
      });
    }
    var rawTasks = toArr(state.tasks), tasks = [];
    for (var t = 0; t < rawTasks.length; t++) {
      var tk = (rawTasks[t] && typeof rawTasks[t] === 'object') ? rawTasks[t] : {};
      tasks.push({ seat: clampInt(tk.seat, 0, n - 1, 0), card: clampInt(tk.card, 0, 39, 0), st: clampInt(tk.st, 0, 2, 0) });
    }
    var rawTrick = toArr(state.trick), trick = [];
    for (var k = 0; k < rawTrick.length; k++) {
      var tr = (rawTrick[k] && typeof rawTrick[k] === 'object') ? rawTrick[k] : {};
      trick.push({ seat: clampInt(tr.seat, 0, n - 1, 0), card: clampInt(tr.card, 0, 39, 0) });
    }
    var missions = clampInt(state.missions, 1, 5, 1);
    var le = (state.lastEvent && typeof state.lastEvent === 'object') ? state.lastEvent : {};
    var phase = (state.phase === 'over') ? 'over' : 'play';
    return {
      v: VERSION, key: 'thecrew',
      gameMode: state.gameMode === 'classic' ? 'classic' : 'speed',
      n: n, players: players, mission: clampInt(state.mission, 0, missions - 1, 0),
      missions: missions, missionsWon: num(state.missionsWon, 0),
      tasks: tasks, trick: trick,
      leader: clampInt(state.leader, 0, n - 1, 0),
      turn: clampInt(state.turn, 0, n - 1, 0),
      trickNo: num(state.trickNo, 0), round: num(state.round, 1),
      phase: phase, over: state.over === true, win: state.win === true,
      lastEvent: { type: str(le.type, '', 16), seat: clampInt(le.seat, -1, n - 1, -1), msg: str(le.msg, '', 400) },
      seq: num(state.seq, 0)
    };
  }

  function tcBotCard(state, seat, legal, rng) {
    if (!legal.length) return -1;
    var sorted = legal.slice().sort(function (a, b) { return tcCardPower(a) - tcCardPower(b); });
    var trick = state.trick || [];
    var i;
    function winnerWith(card) {
      var t = trick.slice();
      t.push({ seat: seat, card: card });
      return tcTrickWinner(t);
    }
    if (!trick.length) {
      var mine = [];
      for (i = 0; i < state.tasks.length; i++) {
        var tk = state.tasks[i];
        if (tk.st === 0 && tk.seat === seat && legal.indexOf(tk.card) >= 0) mine.push(tk.card);
      }
      if (mine.length) {
        mine.sort(function (a, b) { return tcCardPower(b) - tcCardPower(a); });
        return mine[0];
      }
      for (i = 0; i < sorted.length; i++) if (tcSuit(sorted[i]) !== 4) return sorted[i];
      return sorted[0];
    }
    var curWinner = tcTrickWinner(trick);
    var inTrick = {};
    for (i = 0; i < trick.length; i++) inTrick[trick[i].card] = 1;
    var myTaskHere = false, otherSeat = -1;
    for (i = 0; i < state.tasks.length; i++) {
      var task = state.tasks[i];
      if (task.st !== 0 || !inTrick[task.card]) continue;
      if (task.seat === seat) myTaskHere = true;
      else otherSeat = task.seat;
    }
    if (myTaskHere) {
      if (curWinner === seat) {
        for (i = 0; i < sorted.length; i++) if (winnerWith(sorted[i]) === seat) return sorted[i];
        return sorted[0];
      }
      for (i = 0; i < sorted.length; i++) if (winnerWith(sorted[i]) === seat) return sorted[i];
      return sorted[0];
    }
    if (otherSeat >= 0) {
      for (i = 0; i < sorted.length; i++) if (winnerWith(sorted[i]) === otherSeat) return sorted[i];
      for (i = 0; i < sorted.length; i++) if (winnerWith(sorted[i]) !== seat) return sorted[i];
      return sorted[0];
    }
    /* 이 트릭에 내 과제 카드는 아직 없지만, 지금 내면 내가 이기는 경우 → 지금 확보 */
    for (i = 0; i < state.tasks.length; i++) {
      var tk2 = state.tasks[i];
      if (tk2.st !== 0 || tk2.seat !== seat) continue;
      if (inTrick[tk2.card]) continue;
      if (legal.indexOf(tk2.card) < 0) continue;
      if (winnerWith(tk2.card) === seat) return tk2.card;
    }
    for (i = 0; i < sorted.length; i++) if (winnerWith(sorted[i]) !== seat) return sorted[i];
    return sorted[0];
  }
  function tcBot(state, seat, rng) {
    rng = makeRng(rng);
    if (!state || typeof state !== 'object') return null;
    if (state.phase === 'over' || state.over === true) return null;
    if (seat !== state.turn) return null;
    var legal = tcLegalMoves(state, seat);
    if (!legal.length) return null;
    var card = tcBotCard(state, seat, legal, rng);
    if (card < 0) return null;
    return { type: 'play', card: card };
  }

  var META_THECREW = {
    key: 'thecrew', name: '🚤 심해 원정', emoji: '🚤', genre: 'trick', genreName: '협력 트릭테이킹',
    min: 3, max: 5, minP: 3, maxP: 5, bots: true, botTarget: 4, minutes: 20, isNew: true,
    desc: '말 없이 호흡을 맞춰 미션 과제(특정 좌석이 특정 카드의 트릭을 가져가기)를 모두 성공시키는 협력 트릭테이킹',
    intro: '4색 1~9 카드 36장과 으뜸색인 잠수함 1~4(4장)로 즐기는 협력 트릭테이킹이에요. 미션마다 공개된 과제 카드(좌석→카드)가 주어지고, 모든 플레이어가 한 팀이 되어 그 좌석이 해당 카드가 나온 트릭을 가져가도록 해요. 리드한 색이 있으면 반드시 따라야 하고, 없으면 잠수함을 낼 수도 있어요(잠수함 중 가장 높은 숫자가 최강). 과제 하나라도 어긋나면 즉시 원정 실패! 최종 미션까지 성공하면 승리!',
    tags: ['더크루', '협력', '트릭테이킹', '미션', '잠수함', 'thecrew'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '미션 1개 · 과제 3단계' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '미션 3개 · 과제 5단계' }
    }
  };
  PLUGIN_THECREW = buildPlugin(META_THECREW, {
    createState: tcCreate, applyAction: tcApply, projectForPlayer: tcProject,
    normalize: tcNormalize, nextBotAction: tcBot
  });
  PACK_DATA.tcSuits = TC_SUITS;
  PACK_HELP.tcSuit = tcSuit;
  PACK_HELP.tcRank = tcRank;
  PACK_HELP.tcCardName = tcCardName;
  PACK_HELP.tcTrickWinner = tcTrickWinner;
  PACK_HELP.tcLegalMoves = tcLegalMoves;
  PACK_HELP.tcCardPower = tcCardPower;


  /* =====================================================================
     5) DOMINION — 👑 왕국 덱빌딩  (2~4인)
        · 기본: 동화(1)·은화(2)·금화(3) / 사유지(1점)·공작령(3점)·속주(6점) / 저주(-1점, 구매 불가)
        · 왕국 액션 10종(마을·대장간·시장·실험실·민병대·예배당·마녀·정원·목재소·해자) — 오리지널 한국어명
        · 턴 구조: 액션 1회 → 구매 1회 → 드로우 5장. 보물은 액션 종료 시 자동으로 동전 전환
        · 종료: 속주 더미 소진 또는 3개 더미 소진. 최종 점수 = 카드 승점 + 정원(덱 10장당 1점)
        · ⚡ speed: 속주 6장·간편 왕국 6종·더미 6장씩 / 👑 classic: 속주 8~12장·왕국 10종·더미 10~12장
     ===================================================================== */
  var DOM_CARDS = {
    copper: { key: 'copper', name: '동화', kind: 'treasure', cost: 0, vp: 0, coins: 1 },
    silver: { key: 'silver', name: '은화', kind: 'treasure', cost: 3, vp: 0, coins: 2 },
    gold: { key: 'gold', name: '금화', kind: 'treasure', cost: 6, vp: 0, coins: 3 },
    estate: { key: 'estate', name: '사유지', kind: 'victory', cost: 2, vp: 1 },
    duchy: { key: 'duchy', name: '공작령', kind: 'victory', cost: 5, vp: 3 },
    province: { key: 'province', name: '속주', kind: 'victory', cost: 8, vp: 6 },
    curse: { key: 'curse', name: '저주', kind: 'curse', cost: 0, vp: -1 },
    village: { key: 'village', name: '마을', kind: 'action', cost: 3, vp: 0, draw: 1, actions: 2 },
    smithy: { key: 'smithy', name: '대장간', kind: 'action', cost: 4, vp: 0, draw: 3 },
    market: { key: 'market', name: '시장', kind: 'action', cost: 5, vp: 0, draw: 1, actions: 1, buys: 1, coins: 1 },
    lab: { key: 'lab', name: '실험실', kind: 'action', cost: 5, vp: 0, draw: 2, actions: 1 },
    militia: { key: 'militia', name: '민병대', kind: 'action', cost: 4, vp: 0, coins: 2, attack: 'militia' },
    chapel: { key: 'chapel', name: '예배당', kind: 'action', cost: 2, vp: 0, trashWorst: true },
    witch: { key: 'witch', name: '마녀', kind: 'action', cost: 5, vp: 0, draw: 2, attack: 'witch' },
    gardens: { key: 'gardens', name: '정원', kind: 'victory', cost: 4, vp: 0, gardens: true },
    woodcutter: { key: 'woodcutter', name: '목재소', kind: 'action', cost: 3, vp: 0, coins: 2, buys: 1 },
    moat: { key: 'moat', name: '해자', kind: 'action', cost: 2, vp: 0, draw: 2, shield: true }
  };
  var DOM_ALL_KEYS = ['copper', 'silver', 'gold', 'estate', 'duchy', 'province', 'curse', 'village', 'smithy', 'market', 'lab', 'militia', 'chapel', 'witch', 'gardens', 'woodcutter', 'moat'];
  var DOM_KINGDOM_CLASSIC = ['village', 'smithy', 'market', 'lab', 'militia', 'chapel', 'witch', 'gardens', 'woodcutter', 'moat'];
  var DOM_KINGDOM_SPEED = ['village', 'smithy', 'market', 'lab', 'woodcutter', 'moat'];
  function domDef(name) { return Object.prototype.hasOwnProperty.call(DOM_CARDS, name) ? DOM_CARDS[name] : null; }
  function domKeyList(x) {
    var a = toArr(x), out = [];
    for (var i = 0; i < a.length; i++) {
      var s = str(a[i], '', 16);
      if (s && domDef(s)) out.push(s);
    }
    return out;
  }
  function domStrList(x) {
    var a = toArr(x), out = [];
    for (var i = 0; i < a.length; i++) {
      var s = str(a[i], '', 16);
      if (s && domDef(s)) out.push(s);
    }
    return out;
  }
  function domSetupPiles(mode, n) {
    var piles = {}, i;
    for (i = 0; i < DOM_ALL_KEYS.length; i++) piles[DOM_ALL_KEYS[i]] = 0;
    var kingdom = mode === 'classic' ? DOM_KINGDOM_CLASSIC : DOM_KINGDOM_SPEED;
    if (mode === 'classic') {
      piles.copper = 30; piles.silver = 30; piles.gold = 30;
      var vc = n <= 2 ? 8 : 12;
      piles.estate = vc; piles.duchy = vc; piles.province = vc;
      piles.curse = (n - 1) * 10;
      for (i = 0; i < kingdom.length; i++) piles[kingdom[i]] = 10;
    } else {
      piles.copper = 20; piles.silver = 20; piles.gold = 20;
      piles.estate = 6; piles.duchy = 6; piles.province = 6;
      piles.curse = (n - 1) * 4;
      for (i = 0; i < kingdom.length; i++) piles[kingdom[i]] = 6;
    }
    var active = [];
    for (i = 0; i < DOM_ALL_KEYS.length; i++) if (piles[DOM_ALL_KEYS[i]] > 0) active.push(DOM_ALL_KEYS[i]);
    return { piles: piles, active: active, kingdom: kingdom.slice() };
  }
  function domDraw(s, seat, count, rng) {
    var p = s.players[seat];
    for (var i = 0; i < count; i++) {
      if (!p.deck.length) {
        if (!p.discard.length) break;
        p.deck = shuffleArr(p.discard.slice(), rng);
        p.discard = [];
      }
      p.hand.push(p.deck.pop());
    }
  }
  function domCountCard(p, name) {
    var c = 0, arrs = [p.deck, p.hand, p.discard, p.play];
    for (var a = 0; a < arrs.length; a++) for (var i = 0; i < arrs[a].length; i++) if (arrs[a][i] === name) c++;
    return c;
  }
  function domDiscardRank(name) {
    if (name === 'curse') return 0;
    if (name === 'estate') return 1;
    if (name === 'copper') return 2;
    if (name === 'gardens') return 3;
    if (name === 'silver') return 4;
    var d = domDef(name);
    return 10 + (d ? d.cost : 0);
  }
  function domChapelHas(p) {
    return p.hand.indexOf('curse') >= 0 || p.hand.indexOf('estate') >= 0 || p.hand.indexOf('copper') >= 0;
  }
  function domChapelTrash(p) {
    var order = ['curse', 'estate', 'copper'];
    for (var k = 0; k < order.length; k++) {
      var ix = p.hand.indexOf(order[k]);
      if (ix >= 0) { p.hand.splice(ix, 1); return order[k]; }
    }
    return null;
  }
  /* 공격 카드: 해자를 손에 쥔 상대는 무효 */
  function domApplyAttack(s, seat, kind) {
    for (var o = 0; o < s.n; o++) {
      if (o === seat) continue;
      var op = s.players[o];
      if (op.hand.indexOf('moat') >= 0) continue;
      if (kind === 'militia') {
        while (op.hand.length > 3) {
          var worst = 0;
          for (var i = 1; i < op.hand.length; i++) if (domDiscardRank(op.hand[i]) < domDiscardRank(op.hand[worst])) worst = i;
          var c = op.hand.splice(worst, 1)[0];
          op.discard.push(c);
        }
      } else if (kind === 'witch') {
        if (s.piles.curse > 0) { s.piles.curse--; op.discard.push('curse'); }
      }
    }
  }
  function domFinalize(s) {
    var scores = [];
    for (var i = 0; i < s.n; i++) {
      var p = s.players[i];
      var all = [];
      var arrs = [p.deck, p.hand, p.discard, p.play];
      for (var a = 0; a < arrs.length; a++) for (var k = 0; k < arrs[a].length; k++) all.push(arrs[a][k]);
      var vp = 0, gardensCnt = 0;
      for (var j = 0; j < all.length; j++) {
        var d = domDef(all[j]);
        if (!d) continue;
        vp += d.vp || 0;
        if (d.gardens) gardensCnt++;
      }
      vp += gardensCnt * Math.floor(all.length / 10);
      scores.push(vp);
    }
    s.finalScores = scores;
    s.over = true;
    s.phase = 'over';
    var best = 0, cnt = 0;
    for (var q = 1; q < s.n; q++) if (scores[q] > scores[best]) best = q;
    for (var r = 0; r < s.n; r++) if (scores[r] === scores[best]) cnt++;
    s.winner = best;
    s.tied = cnt > 1;
    var parts = [];
    for (var t = 0; t < s.n; t++) parts.push(s.players[t].name + ' ' + scores[t] + '점');
    s.lastEvent = {
      type: 'over', seat: -1,
      msg: '게임 종료! 최종 점수 — ' + parts.join(' · ') + ' → ' + (cnt > 1 ? '무승부!' : (s.players[best].name + '님 승리!'))
    };
  }

  function domCreate(players, setup, rng) {
    rng = makeRng(rng);
    var ro = roster(players, setup, 2, 4);
    var mode = modeOf(setup);
    var n = ro.n;
    var sp = domSetupPiles(mode, n);
    var ps = [];
    for (var i = 0; i < n; i++) {
      var deck = [];
      for (var c = 0; c < 7; c++) deck.push('copper');
      for (var e = 0; e < 3; e++) deck.push('estate');
      shuffleArr(deck, rng);
      ps.push({ name: ro.names[i], bot: !!ro.bots[i], deck: deck, hand: [], discard: [], play: [] });
    }
    var s = {
      v: VERSION, key: 'dominion', gameMode: mode, n: n, players: ps,
      piles: sp.piles, activePiles: sp.active, kingdomPiles: sp.kingdom,
      turn: 0, phase: 'action', actions: 1, buys: 1, coins: 0,
      turnCount: 0, round: 1, over: false, winner: -1, tied: false, finalScores: [],
      lastEvent: { type: 'start', seat: -1, msg: '동화 7장·사유지 3장으로 시작합니다. 손패 5장을 뽑으세요!' }, seq: 0
    };
    for (var p = 0; p < n; p++) domDraw(s, p, 5, rng);
    return s;
  }

  function domApply(state0, seat, action, rng) {
    rng = makeRng(rng);
    if (!state0 || typeof state0 !== 'object') return badAction(state0, 'no_state');
    if (state0.phase === 'over' || state0.over === true) return badAction(state0, 'game_over');
    if (!isInt(seat) || seat < 0 || seat >= state0.n) return badAction(state0, 'bad_seat');
    if (!action || typeof action !== 'object') return badAction(state0, 'bad_action');
    if (seat !== state0.turn) return badAction(state0, 'not_your_turn');
    var s = clone(state0);
    var pl = s.players[seat];
    var i;
    if (s.phase === 'action') {
      if (action.type === 'play') {
        var name = str(action.card, '', 16);
        var def = domDef(name);
        if (!def || def.kind !== 'action') return badAction(state0, 'not_action_card');
        if (s.actions <= 0) return badAction(state0, 'no_actions');
        var ix = pl.hand.indexOf(name);
        if (ix < 0) return badAction(state0, 'not_in_hand');
        pl.hand.splice(ix, 1);
        pl.play.push(name);
        s.actions = s.actions - 1 + (def.actions || 0);
        s.coins += (def.coins || 0);
        s.buys += (def.buys || 0);
        var msg = pl.name + '님이 ' + def.name + '을(를) 사용했습니다.';
        if (def.draw) domDraw(s, seat, def.draw, rng);
        if (def.trashWorst) {
          var tr = domChapelTrash(pl);
          if (tr) msg += ' ' + domDef(tr).name + '을(를) 폐기.';
        }
        if (def.attack) {
          domApplyAttack(s, seat, def.attack);
          msg += def.attack === 'militia' ? ' 상대들은 3장까지 버립니다.' : ' 상대들은 저주를 얻습니다.';
        }
        s.lastEvent = { type: 'play', seat: seat, msg: msg };
        bumpSeq(s);
        return okState(s);
      }
      if (action.type === 'endAction') {
        var extra = 0;
        for (i = pl.hand.length - 1; i >= 0; i--) {
          var d2 = domDef(pl.hand[i]);
          if (d2 && d2.kind === 'treasure') {
            extra += d2.coins || 0;
            pl.play.push(pl.hand[i]);
            pl.hand.splice(i, 1);
          }
        }
        s.coins += extra;
        s.phase = 'buy';
        s.lastEvent = {
          type: 'endAction', seat: seat,
          msg: pl.name + '님이 보물로 ' + extra + '동전을 얻고 구매 단계로 갑니다. (동전 ' + s.coins + ' · 구매 ' + s.buys + ')'
        };
        bumpSeq(s);
        return okState(s);
      }
      return badAction(state0, 'expected_play_or_endAction');
    }
    if (s.phase === 'buy') {
      if (action.type === 'buy') {
        var bname = str(action.card, '', 16);
        var bdef = domDef(bname);
        if (!bdef) return badAction(state0, 'unknown_card');
        if (bname === 'curse') return badAction(state0, 'cannot_buy_curse');
        if (s.buys <= 0) return badAction(state0, 'no_buys');
        if (s.piles[bname] === undefined || s.piles[bname] <= 0) return badAction(state0, 'empty_pile');
        if (s.coins < bdef.cost) return badAction(state0, 'not_enough_coins');
        s.coins -= bdef.cost;
        s.buys--;
        s.piles[bname]--;
        pl.discard.push(bname);
        s.lastEvent = { type: 'buy', seat: seat, msg: pl.name + '님이 ' + bdef.name + '을(를) 구매했습니다. (남은 동전 ' + s.coins + ')' };
        var emptyCount = 0;
        for (i = 0; i < s.activePiles.length; i++) if (s.piles[s.activePiles[i]] <= 0) emptyCount++;
        if (s.piles.province <= 0 || emptyCount >= 3) domFinalize(s);
        bumpSeq(s);
        return okState(s);
      }
      if (action.type === 'endTurn') {
        for (i = 0; i < pl.hand.length; i++) pl.discard.push(pl.hand[i]);
        pl.hand = [];
        for (i = 0; i < pl.play.length; i++) pl.discard.push(pl.play[i]);
        pl.play = [];
        s.turn = (s.turn + 1) % s.n;
        s.turnCount = num(s.turnCount, 0) + 1;
        if (s.turn === 0) s.round = num(s.round, 1) + 1;
        domDraw(s, s.turn, 5, rng);
        s.actions = 1;
        s.buys = 1;
        s.coins = 0;
        s.phase = 'action';
        s.lastEvent = { type: 'endTurn', seat: s.turn, msg: s.players[s.turn].name + '님 차례입니다.' };
        bumpSeq(s);
        return okState(s);
      }
      return badAction(state0, 'expected_buy_or_endTurn');
    }
    return badAction(state0, 'bad_phase');
  }

  function domProject(state, seat) {
    var s = clone(state);
    for (var i = 0; i < s.players.length; i++) {
      var p = state.players[i] || {};
      s.players[i].deck = [];
      if (i !== seat) s.players[i].hand = [];
      s.players[i].handCount = (p.hand || []).length;
      s.players[i].deckCount = (p.deck || []).length;
    }
    return s;
  }

  function domNormalize(state) {
    if (!state || typeof state !== 'object') state = {};
    var n = clampInt(state.n, 2, 4, 2);
    var ps = toArr(state.players);
    var players = [];
    for (var i = 0; i < n; i++) {
      var p = (ps[i] && typeof ps[i] === 'object') ? ps[i] : {};
      players.push({
        name: str(p.name, '플레이어' + (i + 1), 12),
        bot: !!p.bot,
        deck: domStrList(p.deck),
        hand: domStrList(p.hand),
        discard: domStrList(p.discard),
        play: domStrList(p.play)
      });
    }
    var rawPiles = (state.piles && typeof state.piles === 'object') ? state.piles : {};
    var piles = {};
    for (var k = 0; k < DOM_ALL_KEYS.length; k++) {
      var key = DOM_ALL_KEYS[k];
      piles[key] = Math.max(0, num(rawPiles[key], 0));
    }
    var rawScores = toArr(state.finalScores), finalScores = [];
    for (var f = 0; f < rawScores.length; f++) finalScores.push(num(rawScores[f], 0));
    var le = (state.lastEvent && typeof state.lastEvent === 'object') ? state.lastEvent : {};
    var phase = (state.phase === 'buy' || state.phase === 'over' || state.phase === 'action') ? state.phase : 'action';
    return {
      v: VERSION, key: 'dominion',
      gameMode: state.gameMode === 'classic' ? 'classic' : 'speed',
      n: n, players: players, piles: piles,
      activePiles: domKeyList(state.activePiles),
      kingdomPiles: domKeyList(state.kingdomPiles),
      turn: clampInt(state.turn, 0, n - 1, 0),
      phase: phase,
      actions: Math.max(0, num(state.actions, 0)),
      buys: Math.max(0, num(state.buys, 0)),
      coins: Math.max(0, num(state.coins, 0)),
      turnCount: num(state.turnCount, 0), round: num(state.round, 1),
      over: state.over === true,
      winner: clampInt(state.winner, -1, n - 1, -1), tied: state.tied === true,
      finalScores: finalScores,
      lastEvent: { type: str(le.type, '', 16), seat: clampInt(le.seat, -1, n - 1, -1), msg: str(le.msg, '', 400) },
      seq: num(state.seq, 0)
    };
  }

  function domBotCount(state, seat, name) {
    var p = state.players[seat];
    if (!p) return 0;
    return domCountCard(p, name);
  }
  function domBotBuy(state, seat) {
    var c = state.coins, piles = state.piles;
    var provLeft = piles.province || 0;
    if (c >= 8 && provLeft > 0) return 'province';
    if (c >= 6 && (piles.gold || 0) > 0) return 'gold';
    if (c >= 5 && provLeft <= 4 && (piles.duchy || 0) > 0) return 'duchy';
    if (c >= 5 && (piles.market || 0) > 0 && domBotCount(state, seat, 'market') < 1) return 'market';
    if (c >= 5 && (piles.witch || 0) > 0 && (piles.curse || 0) > 0 && domBotCount(state, seat, 'witch') < 1 && state.n >= 3) return 'witch';
    if (c >= 5 && (piles.duchy || 0) > 0) return 'duchy';
    if (c >= 4 && (piles.smithy || 0) > 0 && domBotCount(state, seat, 'smithy') < 2) return 'smithy';
    if (c >= 4 && (piles.militia || 0) > 0 && domBotCount(state, seat, 'militia') < 1 && state.n >= 3) return 'militia';
    if (c >= 3 && (piles.silver || 0) > 0) return 'silver';
    return null;
  }
  function domBot(state, seat, rng) {
    rng = makeRng(rng);
    if (!state || typeof state !== 'object') return null;
    if (state.phase === 'over' || state.over === true) return null;
    if (seat !== state.turn) return null;
    var p = state.players[seat];
    if (!p) return null;
    if (state.phase === 'action') {
      if (state.actions > 0) {
        var order = ['village', 'lab', 'market', 'chapel', 'smithy', 'witch', 'militia', 'woodcutter', 'moat'];
        for (var i = 0; i < order.length; i++) {
          var nm = order[i];
          if (p.hand.indexOf(nm) < 0) continue;
          if (nm === 'chapel' && !domChapelHas(p)) continue;
          return { type: 'play', card: nm };
        }
      }
      return { type: 'endAction' };
    }
    if (state.phase === 'buy') {
      if (state.buys > 0) {
        var pick = domBotBuy(state, seat);
        if (pick) return { type: 'buy', card: pick };
      }
      return { type: 'endTurn' };
    }
    return null;
  }

  var META_DOMINION = {
    key: 'dominion', name: '👑 왕국 덱빌딩', emoji: '👑', genre: 'deck', genreName: '덱빌딩',
    min: 2, max: 4, minP: 2, maxP: 4, bots: true, botTarget: 3, minutes: 30, isNew: true,
    desc: '동화·은화·금화로 왕국 액션 카드와 영지를 사들이며 덱을 키우는 클래식 덱빌딩 게임',
    intro: '손패 5장으로 시작해 차례마다 액션 카드 1장을 쓰고(마을·대장간·시장·실험실 등) 구매 단계에서 동전으로 새 카드를 사요. 보물 카드(동화·은화·금화)는 액션 종료 시 자동으로 동전이 되고, 구매한 카드는 버림더미에 쌓여 덱을 순환해요. 속주 더미가 비거나 3개 더미가 바닥나면 종료! 카드의 승점(사유지 1·공작령 3·속주 6, 저주 -1, 정원은 덱 10장당 1점)이 가장 높은 사람이 승리!',
    tags: ['도미니언', '덱빌딩', '왕국', '카드', '전략', 'dominion'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '속주 6장 · 간편 왕국 6종 · 더미 6장씩' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '속주 8~12장 · 왕국 10종 · 더미 10~12장' }
    }
  };
  PLUGIN_DOMINION = buildPlugin(META_DOMINION, {
    createState: domCreate, applyAction: domApply, projectForPlayer: domProject,
    normalize: domNormalize, nextBotAction: domBot
  });
  PACK_DATA.domCards = DOM_CARDS;
  PACK_DATA.domAllKeys = DOM_ALL_KEYS;
  PACK_DATA.domKingdomClassic = DOM_KINGDOM_CLASSIC;
  PACK_DATA.domKingdomSpeed = DOM_KINGDOM_SPEED;
  PACK_HELP.domDef = domDef;
  PACK_HELP.domDiscardRank = domDiscardRank;
  PACK_HELP.domFinalize = domFinalize;


  /* =====================================================================
     6) RACEGALAXY — 🌌 은하 개척  (2~4인)
        · 동시 액션 선택(비밀): 탐사·개발·정착·소비·생산 중 1개 → 모두 고르면 공개·선택된 역할만 고정 순서로 해결
        · 카드 자체가 화폐: 손패의 다른 카드를 버려 비용 지불. 군사 행성은 군사력(누적) 이상이면 무료 정착
        · 생산 역할: 생산 시설에 화물 1개 · 소비 역할: 화물 1개당 1칩(+소비 설비 1칩, 소비 선택자 +1칩)
        · 역할 선택자 보너스: 탐사 +1장 / 개발·정착 비용·군사요구 -1 / 소비 +1칩 / 생산 +1장
        · 종료: 누군가 타블로 8장(speed)·12장(classic) 도달 또는 승점 칩 바닥 · 최종 점수 = 타블로 승점 + 승점 칩
     ===================================================================== */
  var RG_CARDS = [
    { id: 0, name: '새벽 초원', kind: 'planet', mil: 0, cost: 1, vp: 1, prod: true, cons: false, milBonus: 0 },
    { id: 1, name: '붉은 사막', kind: 'planet', mil: 0, cost: 2, vp: 1, prod: true, cons: false, milBonus: 0 },
    { id: 2, name: '청록 농장', kind: 'planet', mil: 0, cost: 2, vp: 2, prod: true, cons: true, milBonus: 0 },
    { id: 3, name: '고요한 호수', kind: 'planet', mil: 0, cost: 3, vp: 2, prod: true, cons: false, milBonus: 0 },
    { id: 4, name: '유리 온실', kind: 'planet', mil: 0, cost: 3, vp: 2, prod: true, cons: true, milBonus: 0 },
    { id: 5, name: '은빛 광산', kind: 'planet', mil: 0, cost: 3, vp: 1, prod: true, cons: false, milBonus: 0 },
    { id: 6, name: '황금 항구', kind: 'planet', mil: 0, cost: 4, vp: 3, prod: false, cons: true, milBonus: 0 },
    { id: 7, name: '학술 도시', kind: 'planet', mil: 0, cost: 4, vp: 3, prod: false, cons: false, milBonus: 0 },
    { id: 8, name: '대성당 행성', kind: 'planet', mil: 0, cost: 5, vp: 4, prod: false, cons: true, milBonus: 0 },
    { id: 9, name: '정원 세계', kind: 'planet', mil: 0, cost: 5, vp: 4, prod: true, cons: true, milBonus: 0 },
    { id: 10, name: '고대 유적', kind: 'planet', mil: 0, cost: 4, vp: 4, prod: false, cons: false, milBonus: 0 },
    { id: 11, name: '무역 거점', kind: 'planet', mil: 0, cost: 3, vp: 2, prod: true, cons: false, milBonus: 0 },
    { id: 12, name: '전초 기지', kind: 'planet', mil: 1, cost: 0, vp: 1, prod: false, cons: false, milBonus: 1 },
    { id: 13, name: '전쟁 요새', kind: 'planet', mil: 2, cost: 0, vp: 2, prod: false, cons: false, milBonus: 1 },
    { id: 14, name: '약탈 행성', kind: 'planet', mil: 1, cost: 0, vp: 2, prod: true, cons: false, milBonus: 0 },
    { id: 15, name: '항무지 함대', kind: 'planet', mil: 3, cost: 0, vp: 3, prod: false, cons: false, milBonus: 1 },
    { id: 16, name: '군수 공장', kind: 'planet', mil: 2, cost: 0, vp: 2, prod: true, cons: true, milBonus: 0 },
    { id: 17, name: '외계 성채', kind: 'planet', mil: 4, cost: 0, vp: 4, prod: false, cons: false, milBonus: 2 },
    { id: 18, name: '변경 행성', kind: 'planet', mil: 1, cost: 0, vp: 1, prod: true, cons: false, milBonus: 0 },
    { id: 19, name: '해적 소굴', kind: 'planet', mil: 2, cost: 0, vp: 3, prod: false, cons: true, milBonus: 0 },
    { id: 20, name: '수확 기술', kind: 'tech', mil: 0, cost: 2, vp: 1, prod: true, cons: false, milBonus: 0 },
    { id: 21, name: '소비 설비', kind: 'tech', mil: 0, cost: 2, vp: 1, prod: false, cons: true, milBonus: 0 },
    { id: 22, name: '군사 훈련', kind: 'tech', mil: 0, cost: 2, vp: 1, prod: false, cons: false, milBonus: 1 },
    { id: 23, name: '함대 증강', kind: 'tech', mil: 0, cost: 3, vp: 2, prod: false, cons: false, milBonus: 2 },
    { id: 24, name: '개척자 길잡이', kind: 'tech', mil: 0, cost: 1, vp: 1, prod: false, cons: false, milBonus: 0 },
    { id: 25, name: '유전 공학', kind: 'tech', mil: 0, cost: 3, vp: 2, prod: true, cons: false, milBonus: 0 },
    { id: 26, name: '무역 네트워크', kind: 'tech', mil: 0, cost: 2, vp: 2, prod: false, cons: true, milBonus: 0 },
    { id: 27, name: '행성 방어망', kind: 'tech', mil: 0, cost: 4, vp: 3, prod: false, cons: false, milBonus: 1 },
    { id: 28, name: '에너지 순환', kind: 'tech', mil: 0, cost: 3, vp: 2, prod: true, cons: true, milBonus: 0 },
    { id: 29, name: '심우주 지도', kind: 'tech', mil: 0, cost: 4, vp: 4, prod: false, cons: false, milBonus: 0 },
    { id: 30, name: '자동화 공장', kind: 'tech', mil: 0, cost: 4, vp: 3, prod: true, cons: false, milBonus: 0 },
    { id: 31, name: '황금 행성', kind: 'planet', mil: 0, cost: 4, vp: 4, prod: false, cons: false, milBonus: 0 },
    { id: 32, name: '군사 기지', kind: 'planet', mil: 1, cost: 0, vp: 2, prod: true, cons: true, milBonus: 0 },
    { id: 33, name: '비밀 연구소', kind: 'tech', mil: 0, cost: 3, vp: 3, prod: false, cons: false, milBonus: 0 },
    { id: 34, name: '대장간 위성', kind: 'planet', mil: 0, cost: 2, vp: 1, prod: true, cons: true, milBonus: 0 },
    { id: 35, name: '전설의 유물', kind: 'planet', mil: 0, cost: 5, vp: 5, prod: false, cons: false, milBonus: 0 }
  ];
  var RG_ROLE_NAMES = ['🔭 탐사', '🛠️ 개발', '🚀 정착', '♻️ 소비', '🏭 생산'];
  var RG_TARGET_SPEED = 8, RG_TARGET_CLASSIC = 12;
  var RG_POOL_SPEED = 36, RG_POOL_CLASSIC = 54;
  function rgCard(id) { return (id >= 0 && id < RG_CARDS.length) ? RG_CARDS[id] : null; }
  function rgMil(p) {
    var m = 0;
    for (var i = 0; i < p.tableau.length; i++) { var c = rgCard(p.tableau[i]); if (c) m += c.milBonus || 0; }
    return m;
  }
  function rgHasCons(p) {
    for (var i = 0; i < p.tableau.length; i++) { var c = rgCard(p.tableau[i]); if (c && c.cons) return true; }
    return false;
  }
  function rgCostFor(state, seat, card, role) {
    var chooser = state.choices[seat] === role;
    return Math.max(0, (card.cost || 0) - (chooser ? 1 : 0));
  }
  /* 역할별 지금 당장 합법적인 카드 id 목록 (손패) */
  function rgFeasibleIds(state, seat, role) {
    var p = state.players[seat];
    var out = [];
    if (!p) return out;
    var mil = rgMil(p);
    for (var i = 0; i < p.hand.length; i++) {
      var id = p.hand[i];
      var c = rgCard(id);
      if (!c) continue;
      if (role === 1) {
        if (c.kind !== 'tech') continue;
        var cost = rgCostFor(state, seat, c, 1);
        if (p.hand.length - 1 >= cost) out.push(id);
      } else if (role === 2) {
        if (c.kind !== 'planet') continue;
        if ((c.mil || 0) > 0) {
          var need = Math.max(0, c.mil - (state.choices[seat] === 2 ? 1 : 0));
          if (mil >= need) out.push(id);
        } else {
          var cost2 = rgCostFor(state, seat, c, 2);
          if (p.hand.length - 1 >= cost2) out.push(id);
        }
      }
    }
    return out;
  }
  function rgKeepValue(c) {
    if (!c) return 0;
    return (c.vp || 0) * 2 + (c.prod ? 2 : 0) + (c.cons ? 1 : 0) + (c.milBonus || 0) * 2 - (c.cost || 0);
  }
  /* 비용 지불: 그 카드를 제외한 손패에서 유지 가치가 낮은 것부터 cost장 */
  function rgPickPayment(p, excludeId, cost) {
    var arr = p.hand.slice();
    var ix = arr.indexOf(excludeId);
    if (ix >= 0) arr.splice(ix, 1);
    var scored = [];
    for (var i = 0; i < arr.length; i++) scored.push({ idx: i, v: rgKeepValue(rgCard(arr[i])) * 100 + (arr[i] % 100) });
    scored.sort(function (a, b) { return a.v - b.v; });
    var out = [];
    for (var k = 0; k < cost && k < scored.length; k++) out.push(arr[scored[k].idx]);
    return out;
  }
  function rgDraw(state, seat, n) {
    var p = state.players[seat];
    for (var i = 0; i < n; i++) {
      if (!state.deck.length) break;
      p.hand.push(num(state.deck.pop(), 0));
      state.progress = true;
    }
  }
  function rgDiscardFromHand(state, seat, ids) {
    var p = state.players[seat];
    for (var i = 0; i < ids.length; i++) {
      var ix = p.hand.indexOf(ids[i]);
      if (ix >= 0) { p.hand.splice(ix, 1); state.discard.push(ids[i]); }
    }
  }
  function rgResolveExplore(state) {
    for (var s = 0; s < state.n; s++) rgDraw(state, s, state.choices[s] === 0 ? 2 : 1);
  }
  function rgResolveConsume(state) {
    for (var s = 0; s < state.n; s++) {
      var p = state.players[s];
      var g = 0, i;
      for (i = 0; i < p.loaded.length; i++) if (p.loaded[i]) g++;
      if (g <= 0) continue;
      var base = g;
      var bonus = (rgHasCons(p) ? 1 : 0) + (state.choices[s] === 3 ? 1 : 0);
      var want = base + bonus;
      var gain = Math.min(want, state.chips);
      if (gain > 0) {
        state.chips -= gain;
        p.chips += gain;
        state.progress = true;
      }
      p.loaded = fill(p.tableau.length, 0);
    }
  }
  function rgResolveProduce(state) {
    for (var s = 0; s < state.n; s++) {
      var p = state.players[s];
      for (var i = 0; i < p.tableau.length; i++) {
        var c = rgCard(p.tableau[i]);
        if (c && c.prod && !p.loaded[i]) { p.loaded[i] = 1; state.progress = true; }
      }
      if (state.choices[s] === 4) rgDraw(state, s, 1);
    }
  }
  function rgFinalize(state, stall) {
    var scores = [];
    var best = -1, bs = -Infinity, cnt = 0;
    for (var q = 0; q < state.n; q++) {
      var p = state.players[q];
      var vp = num(p.chips, 0);
      for (var i = 0; i < p.tableau.length; i++) { var c = rgCard(p.tableau[i]); if (c) vp += c.vp || 0; }
      scores.push(vp);
      if (vp > bs) { bs = vp; best = q; cnt = 1; } else if (vp === bs) cnt++;
    }
    state.finalScores = scores;
    state.winner = best;
    state.tied = cnt > 1;
    state.over = true;
    state.phase = 'over';
    var parts = [];
    for (var k = 0; k < state.n; k++) parts.push(state.players[k].name + ' ' + scores[k] + '점');
    state.lastEvent = {
      type: 'over', seat: -1,
      msg: (stall ? '더 진행할 수 없어 게임을 마칩니다. ' : '게임 종료! ') + parts.join(' · ') + ' → ' + (cnt > 1 ? '무승부!' : (state.players[best].name + '님 승리!'))
    };
  }
  function rgCheckEnd(state) {
    var target = state.gameMode === 'classic' ? RG_TARGET_CLASSIC : RG_TARGET_SPEED;
    var end = state.chips <= 0;
    for (var s = 0; s < state.n; s++) if (state.players[s].tableau.length >= target) end = true;
    if (end) { rgFinalize(state, false); return true; }
    return false;
  }
  function rgAdvance(state, rng) {
    var guard = 0;
    while (guard++ < 100) {
      if (state.roleIdx >= state.roles.length) {
        if (rgCheckEnd(state)) return;
        if (!state.progress) { rgFinalize(state, true); return; }
        state.round = num(state.round, 1) + 1;
        state.choices = fill(state.n, -1);
        state.roles = [];
        state.roleIdx = 0;
        state.pending = [];
        state.pendingPos = 0;
        state.phase = 'choose';
        state.turn = 0;
        state.progress = false;
        state.lastEvent = { type: 'round', seat: -1, msg: '라운드 ' + state.round + ' — 모두 역할을 비밀리에 고르세요.' };
        return;
      }
      var role = state.roles[state.roleIdx];
      if (role === 0) { rgResolveExplore(state); state.roleIdx++; state.pending = []; state.pendingPos = 0; continue; }
      if (role === 3) { rgResolveConsume(state); state.roleIdx++; state.pending = []; state.pendingPos = 0; continue; }
      if (role === 4) { rgResolveProduce(state); state.roleIdx++; state.pending = []; state.pendingPos = 0; continue; }
      if (role === 1 || role === 2) {
        if (!state.pending.length && state.pendingPos === 0) {
          var pend = [];
          for (var s = 0; s < state.n; s++) if (rgFeasibleIds(state, s, role).length > 0) pend.push(s);
          state.pending = pend;
          state.pendingPos = 0;
        }
        if (state.pendingPos >= state.pending.length) {
          state.pending = [];
          state.pendingPos = 0;
          state.roleIdx++;
          continue;
        }
        state.phase = role === 1 ? 'develop' : 'settle';
        state.turn = state.pending[state.pendingPos];
        state.lastEvent = {
          type: state.phase, seat: state.turn,
          msg: state.players[state.turn].name + '님 — ' + (role === 1 ? '개발(기술 배치)' : '정착(행성 배치)') + '을 할까요? (건너뛰기 가능)'
        };
        return;
      }
      state.roleIdx++;
      state.pending = [];
      state.pendingPos = 0;
    }
  }

  function rgCreate(players, setup, rng) {
    rng = makeRng(rng);
    var ro = roster(players, setup, 2, 4);
    var mode = modeOf(setup);
    var n = ro.n;
    var deck = [], i;
    var copies = mode === 'classic' ? 2 : 1;
    for (var cp = 0; cp < copies; cp++) for (i = 0; i < RG_CARDS.length; i++) deck.push(i);
    shuffleArr(deck, rng);
    var ps = [];
    for (i = 0; i < n; i++) ps.push({ name: ro.names[i], bot: !!ro.bots[i], hand: [], tableau: [], loaded: [], chips: 0 });
    var st = {
      v: VERSION, key: 'racegalaxy', gameMode: mode, n: n, players: ps,
      deck: deck, discard: [],
      chips: mode === 'classic' ? RG_POOL_CLASSIC : RG_POOL_SPEED,
      round: 1, phase: 'choose', turn: 0,
      choices: fill(n, -1), roles: [], roleIdx: 0, pending: [], pendingPos: 0, progress: false,
      over: false, winner: -1, tied: false, finalScores: [],
      lastEvent: { type: 'start', seat: -1, msg: '모두 역할을 비밀리에 고르세요. (탐사·개발·정착·소비·생산)' }, seq: 0
    };
    for (i = 0; i < n; i++) rgDraw(st, i, 4);
    return st;
  }

  function rgApply(state0, seat, action, rng) {
    rng = makeRng(rng);
    if (!state0 || typeof state0 !== 'object') return badAction(state0, 'no_state');
    if (state0.phase === 'over' || state0.over === true) return badAction(state0, 'game_over');
    if (!isInt(seat) || seat < 0 || seat >= state0.n) return badAction(state0, 'bad_seat');
    if (!action || typeof action !== 'object') return badAction(state0, 'bad_action');
    if (seat !== state0.turn) return badAction(state0, 'not_your_turn');
    var s = clone(state0);
    var p = s.players[seat];
    var i;
    if (s.phase === 'choose') {
      if (action.type !== 'choose') return badAction(state0, 'expected_choose');
      if (s.choices[seat] !== -1) return badAction(state0, 'already_chosen');
      var role = num(action.role, -1);
      if (role < 0 || role > 4) return badAction(state0, 'bad_role');
      s.choices[seat] = role;
      var next = -1;
      for (i = 1; i <= s.n; i++) {
        var cand = (seat + i) % s.n;
        if (s.choices[cand] === -1) { next = cand; break; }
      }
      if (next >= 0) {
        s.turn = next;
        s.lastEvent = { type: 'choose', seat: seat, msg: p.name + '님이 역할을 골랐습니다.' };
      } else {
        var roles = [];
        for (var r = 0; r < 5; r++) {
          for (i = 0; i < s.n; i++) if (s.choices[i] === r) { roles.push(r); break; }
        }
        s.roles = roles;
        s.roleIdx = 0;
        s.pending = [];
        s.pendingPos = 0;
        var parts = [];
        for (i = 0; i < s.n; i++) parts.push(s.players[i].name + '→' + RG_ROLE_NAMES[s.choices[i]]);
        s.lastEvent = { type: 'reveal', seat: -1, msg: '역할 공개: ' + parts.join(', ') };
        rgAdvance(s, rng);
      }
      bumpSeq(s);
      return okState(s);
    }
    if (s.phase === 'develop' || s.phase === 'settle') {
      if (action.type !== 'resolve') return badAction(state0, 'expected_resolve');
      var roleCur = s.phase === 'develop' ? 1 : 2;
      var cardId = num(action.card, -1);
      if (cardId >= 0) {
        var feas = rgFeasibleIds(s, seat, roleCur);
        if (feas.indexOf(cardId) < 0) return badAction(state0, 'illegal_develop_or_settle');
        var c = rgCard(cardId);
        if (!c) return badAction(state0, 'bad_card');
        var cost = (c.mil || 0) > 0 ? 0 : rgCostFor(s, seat, c, roleCur);
        var pay = rgPickPayment(p, cardId, cost);
        var ix = p.hand.indexOf(cardId);
        p.hand.splice(ix, 1);
        rgDiscardFromHand(s, seat, pay);
        p.tableau.push(cardId);
        p.loaded.push(0);
        s.progress = true;
        s.lastEvent = {
          type: roleCur === 1 ? 'develop' : 'settle', seat: seat,
          msg: p.name + '님이 ' + (roleCur === 1 ? '기술' : '행성') + ' "' + c.name + '"을(를) 배치했습니다.' + (pay.length ? ' (카드 ' + pay.length + '장 지불)' : '')
        };
      } else {
        s.lastEvent = { type: 'skip', seat: seat, msg: p.name + '님이 ' + (roleCur === 1 ? '개발' : '정착') + '을 건너뛰었습니다.' };
      }
      s.pendingPos++;
      rgAdvance(s, rng);
      bumpSeq(s);
      return okState(s);
    }
    return badAction(state0, 'bad_phase');
  }

  function rgProject(state, seat) {
    var s = clone(state);
    s.deck = [];
    s.deckCount = state.deck ? state.deck.length : 0;
    for (var i = 0; i < s.players.length; i++) {
      var raw = (state.players[i] && state.players[i].hand) ? state.players[i].hand : [];
      s.players[i].hand = (i === seat) ? raw.slice() : [];
      s.players[i].handCount = raw.length;
    }
    /* 비밀 동시 선택: choose 단계에서는 다른 좌석 선택을 가린다 */
    if (state.phase === 'choose' && Array.isArray(s.choices)) {
      for (var c = 0; c < s.choices.length; c++) if (c !== seat) s.choices[c] = -1;
    }
    return s;
  }

  function rgNormalize(state) {
    if (!state || typeof state !== 'object') state = {};
    var n = clampInt(state.n, 2, 4, 2);
    var ps = toArr(state.players);
    var players = [];
    for (var i = 0; i < n; i++) {
      var p = (ps[i] && typeof ps[i] === 'object') ? ps[i] : {};
      var tab = intList(p.tableau, 0, RG_CARDS.length - 1, 0);
      var rawLoaded = toArr(p.loaded);
      var loaded = [];
      for (var l = 0; l < tab.length; l++) loaded.push(rawLoaded[l] ? 1 : 0);
      players.push({
        name: str(p.name, '플레이어' + (i + 1), 12),
        bot: !!p.bot,
        hand: intList(p.hand, 0, RG_CARDS.length - 1, 0),
        tableau: tab,
        loaded: loaded,
        chips: Math.max(0, num(p.chips, 0))
      });
    }
    var rawCh = toArr(state.choices), choices = [];
    for (var c = 0; c < n; c++) choices.push(clampInt(rawCh[c], -1, 4, -1));
    var rawRoles = toArr(state.roles), roles = [];
    for (var r = 0; r < rawRoles.length; r++) roles.push(clampInt(rawRoles[r], 0, 4, 0));
    var rawPend = toArr(state.pending), pending = [];
    for (var q = 0; q < rawPend.length; q++) pending.push(clampInt(rawPend[q], 0, n - 1, 0));
    var rawScores = toArr(state.finalScores), finalScores = [];
    for (var f = 0; f < rawScores.length; f++) finalScores.push(num(rawScores[f], 0));
    var le = (state.lastEvent && typeof state.lastEvent === 'object') ? state.lastEvent : {};
    var phase = (state.phase === 'develop' || state.phase === 'settle' || state.phase === 'over' || state.phase === 'choose') ? state.phase : 'choose';
    return {
      v: VERSION, key: 'racegalaxy',
      gameMode: state.gameMode === 'classic' ? 'classic' : 'speed',
      n: n, players: players,
      deck: intList(state.deck, 0, RG_CARDS.length - 1, 0),
      discard: intList(state.discard, 0, RG_CARDS.length - 1, 0),
      chips: Math.max(0, num(state.chips, 0)),
      round: num(state.round, 1), phase: phase,
      turn: clampInt(state.turn, 0, n - 1, 0),
      choices: choices, roles: roles,
      roleIdx: Math.max(0, num(state.roleIdx, 0)),
      pending: pending,
      pendingPos: Math.max(0, num(state.pendingPos, 0)),
      progress: state.progress === true,
      over: state.over === true,
      winner: clampInt(state.winner, -1, n - 1, -1), tied: state.tied === true,
      finalScores: finalScores,
      lastEvent: { type: str(le.type, '', 16), seat: clampInt(le.seat, -1, n - 1, -1), msg: str(le.msg, '', 400) },
      seq: num(state.seq, 0)
    };
  }

  function rgBotRole(state, seat, rng) {
    var p = state.players[seat];
    var w = [0, 0, 0, 0, 0];
    var i;
    w[0] = state.deck.length > 0 ? 4 : 0.2;
    w[1] = rgFeasibleIds(state, seat, 1).length > 0 ? 3 : 0.1;
    w[2] = rgFeasibleIds(state, seat, 2).length > 0 ? 4 : 0.1;
    var hasGoods = false;
    for (i = 0; i < p.loaded.length; i++) if (p.loaded[i]) hasGoods = true;
    w[3] = hasGoods ? 4 : 0.1;
    var canProduce = false;
    for (i = 0; i < p.tableau.length; i++) {
      var c = rgCard(p.tableau[i]);
      if (c && c.prod && !p.loaded[i]) canProduce = true;
    }
    w[4] = canProduce ? 3 : 0.1;
    var tot = 0;
    for (i = 0; i < 5; i++) tot += w[i];
    var r = rng() * tot;
    for (i = 0; i < 5; i++) { r -= w[i]; if (r <= 0) return i; }
    return 4;
  }
  function rgBotResolve(state, seat, role, rng) {
    var feas = rgFeasibleIds(state, seat, role);
    if (!feas.length) return -1;
    var best = -1, bestV = -Infinity;
    for (var i = 0; i < feas.length; i++) {
      var c = rgCard(feas[i]);
      var v = (c.vp || 0) * 2 + (c.prod ? 2 : 0) + (c.cons ? 1 : 0) + (c.milBonus || 0) * 2 - (c.cost || 0) * 0.8 - (c.mil || 0) * 0.5;
      if (v > bestV) { bestV = v; best = feas[i]; }
    }
    return best;
  }
  function rgBot(state, seat, rng) {
    rng = makeRng(rng);
    if (!state || typeof state !== 'object') return null;
    if (state.phase === 'over' || state.over === true) return null;
    if (seat !== state.turn) return null;
    if (state.phase === 'choose') return { type: 'choose', role: rgBotRole(state, seat, rng) };
    if (state.phase === 'develop') return { type: 'resolve', card: rgBotResolve(state, seat, 1, rng) };
    if (state.phase === 'settle') return { type: 'resolve', card: rgBotResolve(state, seat, 2, rng) };
    return null;
  }

  var META_RACEGALAXY = {
    key: 'racegalaxy', name: '🌌 은하 개척', emoji: '🌌', genre: 'engine', genreName: '동시 선택 엔진빌딩',
    min: 2, max: 4, minP: 2, maxP: 4, bots: true, botTarget: 3, minutes: 20, isNew: true,
    desc: '동시에 역할을 비밀리에 골라 행성·기술을 개척하고 화물을 승점 칩으로 바꾸는 압축 은하 개척 게임',
    intro: '매 라운드 모두가 탐사·개발·정착·소비·생산 중 하나를 비밀리에 고르면 공개되고, 선택된 역할만 순서대로 해결돼요. 카드 자체가 화폐라서 손패의 다른 카드를 버려 비용을 지불하고 행성·기술을 타블로에 배치해요. 군사 행성은 군사력이 충분하면 공짜! 생산으로 화물을 채우고 소비로 승점 칩으로 바꾸며, 누군가 타블로 8장(스피드)·12장(클래식)을 채우거나 승점 칩이 바닥나면 종료! 타블로 승점 + 승점 칩이 가장 높은 사람이 승리!',
    tags: ['레이스', '은하', '엔진빌딩', '동시선택', '카드', 'racegalaxy'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '타블로 8장 목표 · 승점 칩 36개 · 덱 1세트' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '타블로 12장 목표 · 승점 칩 54개 · 덱 2세트' }
    }
  };
  PLUGIN_RACEGALAXY = buildPlugin(META_RACEGALAXY, {
    createState: rgCreate, applyAction: rgApply, projectForPlayer: rgProject,
    normalize: rgNormalize, nextBotAction: rgBot
  });
  PACK_DATA.rgCards = RG_CARDS;
  PACK_DATA.rgRoleNames = RG_ROLE_NAMES;
  PACK_DATA.rgTargetSpeed = RG_TARGET_SPEED;
  PACK_DATA.rgTargetClassic = RG_TARGET_CLASSIC;
  PACK_DATA.rgPoolSpeed = RG_POOL_SPEED;
  PACK_DATA.rgPoolClassic = RG_POOL_CLASSIC;
  PACK_HELP.rgCard = rgCard;
  PACK_HELP.rgMil = rgMil;
  PACK_HELP.rgFeasibleIds = rgFeasibleIds;
  PACK_HELP.rgPickPayment = rgPickPayment;


  /* =====================================================================
     Exports
     ===================================================================== */
  var GAMES = {};
  var KEYS = [];
  if (PLUGIN_CARCASSONNE) { GAMES.carcassonne = PLUGIN_CARCASSONNE; KEYS.push('carcassonne'); }
  if (PLUGIN_QWIRKLE) { GAMES.qwirkle = PLUGIN_QWIRKLE; KEYS.push('qwirkle'); }
  if (PLUGIN_TIMELINE) { GAMES.timeline = PLUGIN_TIMELINE; KEYS.push('timeline'); }
  if (PLUGIN_THECREW) { GAMES.thecrew = PLUGIN_THECREW; KEYS.push('thecrew'); }
  if (PLUGIN_DOMINION) { GAMES.dominion = PLUGIN_DOMINION; KEYS.push('dominion'); }
  if (PLUGIN_RACEGALAXY) { GAMES.racegalaxy = PLUGIN_RACEGALAXY; KEYS.push('racegalaxy'); }

  var PACK = {
    VERSION: VERSION,
    keys: KEYS,
    games: GAMES,
    carcassonne: PLUGIN_CARCASSONNE,
    qwirkle: PLUGIN_QWIRKLE,
    timeline: PLUGIN_TIMELINE,
    thecrew: PLUGIN_THECREW,
    dominion: PLUGIN_DOMINION,
    racegalaxy: PLUGIN_RACEGALAXY,
    data: PACK_DATA,
    helpers: PACK_HELP
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = PACK;
  root.BH_G16 = PACK;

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
