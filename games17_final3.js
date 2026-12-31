/* =====================================================================
   GAMES 17 — ✨ 최종 엄선 3종 독립 플러그인 모듈 (추리·생태·주사위)
     1. cryptid    🕵️ 미지의 흔적 (3~5인)   — 헥스 지형 맵 · 각자 비밀 단서 1개 · 질문(O/X)과 탐색으로 유일 정답 칸 찾기
     2. cascadia   🦌 야생 생태계 (2~4인)   — 5지형·5동물 쌍 드래프트 · 인접 타일 확장 · 서식지·야생동물 점수
     3. rollgalaxy 🎲 은하 주사위 (2~4인)   — 색상별 주사위 컵 · 페이즈 배정/실행 · 타블로 건설 · 승점 칩

   전 게임 ⚡ speed / 👑 classic 2모드 · 봇 AI · 비밀 마스킹(projectForPlayer) · RTDB normalize · JSON 안전 저장 지원.

   Standalone module (parallel-safe — does NOT touch engine.js / protocol.js / app.js / index.html / catalog.js / modes.js / transport.js / firebase-config.js):
     window.BH_G17   /   Node module.exports
   Plugin contract (BH_PLUGINS 호환, 7개 필수 메서드):
     meta, modes, createState(players, setup, rng), applyAction(state, seat, action, rng),
     projectForPlayer(state, seat), normalize(state), nextBotAction(state, seat, rng),
     renderView(state, seat), onAction(state, seat, action)
   Root 가 BH_PLUGINS 를 갖고 있으면 로드 시 3종을 자동 등록한다(이미 있으면 건너뜀).

   모든 테마·문구·맵·단서·타일은 오리지널 창작물이며 원작의 고유 일러스트/문구를 베끼지 않았다.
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
  function fill2(rows, cols, v) { var a = []; for (var r = 0; r < rows; r++) a.push(fill(cols, v)); return a; }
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
  /* 길이 len 고정 숫자 배열 복원 (모자라면 def, 넘치면 잘라냄) */
  function toDenseNum(x, len, def) {
    var raw = toArr(x), out = fill(len, def);
    for (var i = 0; i < len && i < raw.length; i++) {
      var v = raw[i];
      if (typeof v === 'number' && isFinite(v)) out[i] = Math.floor(v);
    }
    return out;
  }
  /* 중첩 가변 배열(배열의 배열) 복원 */
  function toArr2(x, n) {
    var outer = toArr(x), out = [];
    for (var i = 0; i < n; i++) {
      var inner = toArr(outer[i]);
      var a = [];
      for (var j = 0; j < inner.length; j++) if (typeof inner[j] === 'number' && isFinite(inner[j])) a.push(Math.floor(inner[j]));
      out.push(a);
    }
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
     1) CRYPTID — 🕵️ 미지의 흔적  (3~5인 연역 추리)
        헥스(odd-r 오프셋) 지형 맵: 숲·사막·물·산·늪 + 구조물(서 있는 돌 / 버려진 오두막).
        · 각 플레이어는 비밀 단서 1개만 보유(다른 사람 단서는 완전 마스킹).
        · 모든 단서를 동시에 만족하는 칸은 딱 1개(생성 시 전수 검증으로 보장).
        · 행동 ask(질문): 지정 칸에 대해 다른 플레이어들의 단서 일치 여부가 O(1)/X(0)로 공개.
        · 행동 search(탐색): 지정 칸이 모든 단서를 만족하면 즉시 승리! 틀리면 탐색 기회 1회 소모
          (0회가 되면 더는 탐색하지 못하지만 질문은 계속 가능).
        ⚡ speed: 6×6(36칸) · 탐색 2회 · 최대 130턴   /   👑 classic: 6행×9열(54칸) · 탐색 3회 · 최대 200턴
     ===================================================================== */
  var CR_TERR = ['숲', '사막', '물', '산', '늪'];
  var CR_TERR_EMOJI = ['🌲', '🏜️', '🌊', '⛰️', '🌿'];
  var CR_STRUCT = ['구조물', '서 있는 돌', '버려진 오두막']; /* 0 = 아무 구조물(any) */
  var CR_DIRS = [[1, -1, 0], [1, 0, -1], [0, 1, -1], [-1, 1, 0], [-1, 0, 1], [0, -1, 1]];

  function crCubeOf(cols, idx) {
    var r = Math.floor(idx / cols), c = idx % cols;
    var x = c - ((r - (r & 1)) >> 1);
    return { x: x, y: -x - r, z: r };
  }
  function crFromCube(x, z, rows, cols) {
    if (z < 0 || z >= rows) return -1;
    var c = x + ((z - (z & 1)) >> 1);
    if (c < 0 || c >= cols) return -1;
    return z * cols + c;
  }
  function crNeighbors(rows, cols, idx) {
    var cu = crCubeOf(cols, idx), out = [];
    for (var d = 0; d < 6; d++) {
      var nidx = crFromCube(cu.x + CR_DIRS[d][0], cu.z + CR_DIRS[d][2], rows, cols);
      if (nidx >= 0) out.push(nidx);
    }
    return out;
  }
  function crHexDist(rows, cols, a, b) {
    var ca = crCubeOf(cols, a), cb = crCubeOf(cols, b);
    var dx = ca.x - cb.x, dy = ca.y - cb.y, dz = ca.z - cb.z;
    return Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz));
  }
  function crCellLabel(rows, cols, idx) {
    var r = Math.floor(idx / cols), c = idx % cols;
    return String.fromCharCode(65 + c) + (r + 1);
  }

  function crGenMap(rows, cols, rng) {
    var nc = rows * cols, i, pool = [];
    for (i = 0; i < nc; i++) pool.push(i % 5);
    shuffleArr(pool, rng);
    var terrain = pool.slice();
    var struct = fill(nc, 0);
    var sCount = nc <= 36 ? 5 : 7;
    var used = {}, placed = 0;
    while (placed < sCount) {
      var idx = pickIdx(rng, nc);
      if (used[idx]) continue;
      used[idx] = 1;
      struct[idx] = (placed % 2 === 0) ? 1 : 2;
      placed++;
    }
    return { terrain: terrain, struct: struct };
  }

  function crCtx(rows, cols, terrain, struct) {
    var nc = rows * cols, i, t, s;
    var nbrs = [];
    for (i = 0; i < nc; i++) nbrs.push(crNeighbors(rows, cols, i));
    var edge = [];
    for (i = 0; i < nc; i++) {
      var r = Math.floor(i / cols), c = i % cols;
      edge.push((r === 0 || c === 0 || r === rows - 1 || c === cols - 1) ? 1 : 0);
    }
    function bfs(seeds) {
      var dist = fill(nc, 99), q = [], qi = 0, k;
      for (k = 0; k < seeds.length; k++) { dist[seeds[k]] = 0; q.push(seeds[k]); }
      while (qi < q.length) {
        var cur = q[qi++];
        var nb = nbrs[cur];
        for (k = 0; k < nb.length; k++) {
          if (dist[nb[k]] > dist[cur] + 1) { dist[nb[k]] = dist[cur] + 1; q.push(nb[k]); }
        }
      }
      return dist;
    }
    var distT = [];
    for (t = 0; t < 5; t++) {
      var seeds = [];
      for (i = 0; i < nc; i++) if (terrain[i] === t) seeds.push(i);
      distT.push(bfs(seeds));
    }
    var distS = [];
    for (s = 0; s < 3; s++) {
      var sds = [];
      for (i = 0; i < nc; i++) if (s === 0 ? struct[i] !== 0 : struct[i] === s) sds.push(i);
      distS.push(bfs(sds));
    }
    var nbrT = [];
    for (t = 0; t < 5; t++) {
      var arr = fill(nc, 0);
      for (i = 0; i < nc; i++) {
        var cnt = 0, nb2 = nbrs[i];
        for (var k2 = 0; k2 < nb2.length; k2++) if (terrain[nb2[k2]] === t) cnt++;
        arr[i] = cnt;
      }
      nbrT.push(arr);
    }
    return { rows: rows, cols: cols, nc: nc, terrain: terrain, struct: struct, nbrs: nbrs, edge: edge, distT: distT, distS: distS, nbrT: nbrT };
  }

  function crClueOk(clue, ctx, cell) {
    if (!clue || typeof clue !== 'object') return false;
    var t = clue.t, p = num(clue.p, 0), d = num(clue.d, 0), k = num(clue.k, 0);
    switch (t) {
      case 'tIs': return ctx.terrain[cell] === p;
      case 'tNot': return ctx.terrain[cell] !== p;
      case 'nearT': return ctx.distT[p] !== undefined && ctx.distT[p][cell] <= d;
      case 'farT': return ctx.distT[p] !== undefined && ctx.distT[p][cell] > d;
      case 'nearS': return ctx.distS[p] !== undefined && ctx.distS[p][cell] <= d;
      case 'farS': return ctx.distS[p] !== undefined && ctx.distS[p][cell] > d;
      case 'onS': return p === 0 ? ctx.struct[cell] !== 0 : ctx.struct[cell] === p;
      case 'noS': return ctx.struct[cell] === 0;
      case 'nbrT': return ctx.nbrT[p] !== undefined && ctx.nbrT[p][cell] >= k;
      case 'edge': return (ctx.edge[cell] === 1) === (p === 1);
      default: return false;
    }
  }
  function crClueText(clue) {
    if (!clue || typeof clue !== 'object') return '???';
    var p = num(clue.p, 0), d = num(clue.d, 0), k = num(clue.k, 0);
    switch (clue.t) {
      case 'tIs': return '정답은 [' + CR_TERR[p] + '] 지형에 있다';
      case 'tNot': return '정답은 [' + CR_TERR[p] + '] 지형이 아니다';
      case 'nearT': return '정답은 [' + CR_TERR[p] + '] 칸에서 ' + d + '칸 이내에 있다';
      case 'farT': return '정답은 [' + CR_TERR[p] + '] 칸에서 ' + d + '칸보다 멀리 있다';
      case 'nearS': return p === 0 ? ('정답은 아무 구조물에서 ' + d + '칸 이내에 있다') : ('정답은 [' + CR_STRUCT[p] + ']에서 ' + d + '칸 이내에 있다');
      case 'farS': return p === 0 ? ('정답은 아무 구조물에서 ' + d + '칸보다 멀리 있다') : ('정답은 [' + CR_STRUCT[p] + ']에서 ' + d + '칸보다 멀리 있다');
      case 'onS': return p === 0 ? '정답은 구조물이 있는 칸이다' : ('정답은 [' + CR_STRUCT[p] + '] 위 칸이다');
      case 'noS': return '정답은 구조물이 없는 칸이다';
      case 'nbrT': return '정답 칸과 인접한 [' + CR_TERR[p] + '] 칸이 ' + k + '개 이상이다';
      case 'edge': return p === 1 ? '정답은 지도 가장자리 칸이다' : '정답은 지도 가장자리가 아니다';
      default: return '???';
    }
  }

  function crCluePool(ctx, A) {
    var list = [], p, d, k;
    function add(def) {
      if (!crClueOk(def, ctx, A)) return;
      var mask = new Array(ctx.nc), cnt = 0;
      for (var i = 0; i < ctx.nc; i++) { var v = crClueOk(def, ctx, i) ? 1 : 0; mask[i] = v; cnt += v; }
      if (cnt >= ctx.nc) return; /* 항상 참인 단서 제외 */
      list.push({ def: def, mask: mask, cnt: cnt });
    }
    for (p = 0; p < 5; p++) {
      add({ t: 'tIs', p: p, d: 0, k: 0 });
      add({ t: 'tNot', p: p, d: 0, k: 0 });
      for (d = 1; d <= 4; d++) { add({ t: 'nearT', p: p, d: d, k: 0 }); add({ t: 'farT', p: p, d: d, k: 0 }); }
      for (k = 1; k <= 3; k++) add({ t: 'nbrT', p: p, d: 0, k: k });
    }
    for (p = 0; p < 3; p++) {
      for (d = 1; d <= 3; d++) { add({ t: 'nearS', p: p, d: d, k: 0 }); add({ t: 'farS', p: p, d: d, k: 0 }); }
    }
    add({ t: 'onS', p: 0, d: 0, k: 0 }); add({ t: 'onS', p: 1, d: 0, k: 0 }); add({ t: 'onS', p: 2, d: 0, k: 0 });
    add({ t: 'noS', p: 0, d: 0, k: 0 });
    add({ t: 'edge', p: 1, d: 0, k: 0 }); add({ t: 'edge', p: 0, d: 0, k: 0 });
    return list;
  }

  /* 풀에서 n개를 무작위 표본 추출 — 모두 A를 만족하고, 합집합 교집합이 정확히 {A} (가능하면 최소 집합) */
  function crPickClues(pool, nc, n, rng) {
    var plen = pool.length;
    if (plen < n) return null;
    var narrow = [], i;
    for (i = 0; i < plen; i++) if (pool[i].cnt <= Math.ceil(nc / 3)) narrow.push(i);
    for (var attempt = 0; attempt < 500; attempt++) {
      var idxs = [], used = {}, guard = 0, t, j;
      while (idxs.length < n && guard++ < 120) {
        var kk = pickIdx(rng, plen);
        if (idxs.length === 0 && narrow.length && rng() < 0.75) kk = narrow[pickIdx(rng, narrow.length)];
        if (used[kk]) continue;
        used[kk] = 1; idxs.push(kk);
      }
      if (idxs.length < n) continue;
      var cnt = 0;
      for (j = 0; j < nc; j++) {
        var v = 1;
        for (t = 0; t < n; t++) if (!pool[idxs[t]].mask[j]) { v = 0; break; }
        if (v) cnt++;
      }
      if (cnt !== 1) continue;
      var minimal = true;
      for (t = 0; t < n && minimal; t++) {
        var c2 = 0;
        for (j = 0; j < nc; j++) {
          var v2 = 1;
          for (var t2 = 0; t2 < n; t2++) { if (t2 === t) continue; if (!pool[idxs[t2]].mask[j]) { v2 = 0; break; } }
          if (v2) c2++;
        }
        if (c2 === 1) minimal = false;
      }
      if (minimal || attempt > 200) {
        var out = [];
        for (t = 0; t < n; t++) out.push(clone(pool[idxs[t]].def));
        return out;
      }
    }
    return null;
  }

  function crMakePuzzle(rows, cols, n, rng) {
    var nc = rows * cols;
    for (var attempt = 0; attempt < 400; attempt++) {
      var map = crGenMap(rows, cols, rng);
      var ctx = crCtx(rows, cols, map.terrain, map.struct);
      for (var aTry = 0; aTry < 5; aTry++) {
        var A = pickIdx(rng, nc);
        var pool = crCluePool(ctx, A);
        var picked = crPickClues(pool, nc, n, rng);
        if (picked) {
          shuffleArr(picked, rng);
          /* 최종 전수 검증: 모든 단서를 만족하는 칸이 정확히 1개 */
          var sol = crSolutions(map.terrain, map.struct, rows, cols, picked);
          if (sol.length === 1) return { terrain: map.terrain.slice(), struct: map.struct.slice(), clues: picked };
        }
      }
    }
    /* 도달 불가 안전망: 결정적 단서 조합 */
    return crMakeFallback(rows, cols, n, rng);
  }
  function crMakeFallback(rows, cols, n, rng) {
    /* 바닥까지 내려온 경우: 지형 1칸짜리 단서 조합이 나올 때까지 무한 재시도 */
    for (;;) {
      var map = crGenMap(rows, cols, rng);
      var ctx = crCtx(rows, cols, map.terrain, map.struct);
      var A = pickIdx(rng, ctx.nc);
      /* A의 지형 + A 주변 지형 개수 + 구조물 거리 + 가장자리 여부로 조합 */
      var defs = [{ t: 'tIs', p: map.terrain[A], d: 0, k: 0 }];
      var cand = [];
      for (var p = 0; p < 5; p++) for (var k = 1; k <= 6; k++) cand.push({ t: 'nbrT', p: p, d: 0, k: k });
      for (var s = 0; s < 3; s++) for (var d = 1; d <= 3; d++) cand.push({ t: 'farS', p: s, d: d, k: 0 });
      for (var d2 = 1; d2 <= 4; d2++) cand.push({ t: 'farT', p: map.terrain[A] === 0 ? 1 : 0, d: d2, k: 0 });
      var chosen = defs.slice();
      for (var i = 0; i < cand.length && chosen.length < Math.max(n, 1); i++) {
        if (crClueOk(cand[i], ctx, A)) chosen.push(cand[i]);
      }
      while (chosen.length < n) chosen.push({ t: 'edge', p: ctx.edge[A], d: 0, k: 0 });
      var sol = crSolutions(map.terrain, map.struct, rows, cols, chosen);
      if (sol.length === 1) return { terrain: map.terrain, struct: map.struct, clues: chosen.slice(0, n) };
    }
  }

  /* 모든 단서를 만족하는 칸 목록 (테스트·검증용 공개 헬퍼) */
  function crSolutions(terrain, struct, rows, cols, clues) {
    var ctx = crCtx(rows, cols, terrain, struct), out = [];
    for (var i = 0; i < ctx.nc; i++) {
      var ok = true;
      for (var j = 0; j < clues.length; j++) if (!crClueOk(clues[j], ctx, i)) { ok = false; break; }
      if (ok) out.push(i);
    }
    return out;
  }

  function crIsAsked(s, cell) {
    var n = s.n;
    for (var j = 0; j < n; j++) if (s.answers[cell * n + j] >= 0) return true;
    return false;
  }
  function crHasUnasked(s) {
    for (var c = 0; c < s.ncells; c++) if (!crIsAsked(s, c)) return true;
    return false;
  }
  function crEndDraw(s, msg) {
    var n = s.n, tied = [];
    for (var i = 0; i < n; i++) tied.push(i);
    s.phase = 'over'; s.over = true; s.winner = -1; s.tied = tied;
    s.lastEvent = { type: 'end', seat: -1, cell: -1, msg: msg };
  }
  function crNextTurn(s) {
    var n = s.n, i;
    var unasked = crHasUnasked(s);
    var anyLegal = false;
    for (i = 0; i < n; i++) if (!s.players[i].out || unasked) { anyLegal = true; break; }
    if (!anyLegal) { crEndDraw(s, '모두 탐색 기회를 잃고 더 물어볼 칸도 없어 무승부'); return; }
    if (s.turnCount + 1 >= s.maxTurns) { crEndDraw(s, '턴 한도 도달 — 무승부'); return; }
    for (var k = 1; k <= n; k++) {
      var cand = (s.turn + k) % n;
      if (!s.players[cand].out || unasked) {
        if (cand <= s.turn) s.round = num(s.round, 1) + 1;
        s.turn = cand;
        return;
      }
    }
  }

  function crCreate(players, setup, rng) {
    rng = rng || function () { return 0.5; };
    var ro = roster(players, setup, 3, 5);
    var gameMode = modeOf(setup);
    var n = ro.n;
    var rows = 6;
    var cols = gameMode === 'classic' ? 9 : 6;
    var nc = rows * cols;
    var pz = crMakePuzzle(rows, cols, n, rng);
    var tokens = gameMode === 'classic' ? 3 : 2;
    var maxTurns = gameMode === 'classic' ? 200 : 130;
    var pls = [];
    for (var i = 0; i < n; i++) pls.push({ name: ro.names[i], bot: !!ro.bots[i], tokens: tokens, out: 0, asks: 0, fails: 0 });
    return {
      v: VERSION, key: 'cryptid', gameMode: gameMode, n: n, rows: rows, cols: cols, ncells: nc,
      terrain: pz.terrain.slice(), struct: pz.struct.slice(), clues: pz.clues,
      answers: fill(nc * n, -1), players: pls,
      turn: 0, turnCount: 0, round: 1, maxTurns: maxTurns,
      phase: 'play', seq: 0, over: false, winner: -1, tied: [],
      lastEvent: { type: 'start', seat: 0, cell: -1, msg: '미지의 흔적 시작! 각자 비밀 단서 1개 — 질문(O/X)과 탐색으로 유일한 정답 칸을 찾으세요' }
    };
  }

  function crApply(state, seat, action, rng) {
    if (!state || state.phase === 'over' || state.over) return badAction(state, 'over');
    if (!action || typeof action !== 'object') return badAction(state, 'bad_action');
    if (!isInt(seat) || seat < 0 || seat >= state.n) return badAction(state, 'bad_seat');
    if (seat !== state.turn) return badAction(state, 'not_your_turn');
    var type = action.type;
    if (type !== 'ask' && type !== 'search') return badAction(state, 'bad_action');
    var cell = action.cell;
    if (!isInt(cell) || cell < 0 || cell >= state.ncells) return badAction(state, 'bad_cell');
    var s = clone(state);
    var n = s.n, ctx = crCtx(s.rows, s.cols, s.terrain, s.struct);
    var p = s.players[seat];
    var label = crCellLabel(s.rows, s.cols, cell), j;
    if (type === 'ask') {
      if (crIsAsked(s, cell)) return badAction(state, 'already_asked');
      var oCnt = 0, xCnt = 0;
      for (j = 0; j < n; j++) {
        if (j === seat) continue;
        var ok = crClueOk(s.clues[j], ctx, cell) ? 1 : 0;
        s.answers[cell * n + j] = ok;
        if (ok) oCnt++; else xCnt++;
      }
      p.asks++;
      s.lastEvent = {
        type: 'ask', seat: seat, cell: cell,
        msg: p.name + ' — ' + label + ' 질문: ' + (xCnt === 0 ? ('모두 O(' + oCnt + ')! 정답 후보') : ('O ' + oCnt + ' · X ' + xCnt))
      };
      crNextTurn(s);
    } else {
      if (p.out || p.tokens <= 0) return badAction(state, 'no_tokens');
      var allOk = true;
      for (j = 0; j < n; j++) if (!crClueOk(s.clues[j], ctx, cell)) { allOk = false; break; }
      if (allOk) {
        s.phase = 'over'; s.over = true; s.winner = seat; s.tied = [];
        s.lastEvent = { type: 'win', seat: seat, cell: cell, msg: p.name + ' 님이 ' + label + ' 탐색 성공 — 정답! 승리!' };
      } else {
        p.tokens--; p.fails++;
        if (p.tokens <= 0) { p.tokens = 0; p.out = 1; }
        s.lastEvent = {
          type: 'fail', seat: seat, cell: cell,
          msg: p.name + ' — ' + label + ' 탐색 실패! 남은 탐색 기회 ' + p.tokens + '회' + (p.out ? ' (탐색 기회 소진)' : '')
        };
        crNextTurn(s);
      }
    }
    bumpSeq(s);
    s.turnCount = num(s.turnCount, 0) + 1;
    return okState(s);
  }

  function crProject(state, seat) {
    var p = clone(state);
    for (var i = 0; i < p.n; i++) {
      if (i === seat) continue;
      p.clues[i] = { t: 'hidden', p: -1, d: -1, k: -1 };
    }
    return p;
  }

  function crNormalize(s) {
    if (!s || typeof s !== 'object') return s;
    var gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
    var n = clampInt(s.n, 3, 5, 3);
    var rows = num(s.rows, 6); if (rows < 2) rows = 6;
    var cols = num(s.cols, gameMode === 'classic' ? 9 : 6); if (cols < 2) cols = 6;
    var nc = rows * cols;
    var terrain = toDenseNum(s.terrain, nc, 0), struct = toDenseNum(s.struct, nc, 0), i;
    for (i = 0; i < nc; i++) {
      if (terrain[i] < 0 || terrain[i] > 4) terrain[i] = 0;
      if (struct[i] < 0 || struct[i] > 2) struct[i] = 0;
    }
    var rawC = toArr(s.clues), clues = [];
    for (i = 0; i < n; i++) {
      var c = rawC[i];
      if (c && typeof c === 'object' && typeof c.t === 'string') clues.push({ t: c.t, p: num(c.p, 0), d: num(c.d, 0), k: num(c.k, 0) });
      else clues.push({ t: 'tIs', p: 0, d: 0, k: 0 });
    }
    var rawA = toArr(s.answers), answers = fill(nc * n, -1);
    for (i = 0; i < nc * n && i < rawA.length; i++) {
      var a = rawA[i];
      answers[i] = (a === 0 || a === 1) ? a : -1;
    }
    var rawP = toArr(s.players), players = [];
    for (i = 0; i < n; i++) {
      var pp = (rawP[i] && typeof rawP[i] === 'object') ? rawP[i] : {};
      players.push({
        name: str(pp.name, '플레이어' + (i + 1), 12), bot: !!pp.bot,
        tokens: clampInt(pp.tokens, 0, 9, 0), out: pp.out ? 1 : 0,
        asks: Math.max(0, num(pp.asks, 0)), fails: Math.max(0, num(pp.fails, 0))
      });
    }
    var tiedRaw = toArr(s.tied), tied = [];
    for (i = 0; i < tiedRaw.length; i++) { var tv = num(tiedRaw[i], -1); if (tv >= 0 && tv < n && tied.indexOf(tv) < 0) tied.push(tv); }
    var winner = num(s.winner, -1); if (winner < -1 || winner >= n) winner = -1;
    var ev = (s.lastEvent && typeof s.lastEvent === 'object') ? s.lastEvent : {};
    return {
      v: VERSION, key: 'cryptid', gameMode: gameMode, n: n, rows: rows, cols: cols, ncells: nc,
      terrain: terrain, struct: struct, clues: clues, answers: answers, players: players,
      turn: clampInt(s.turn, 0, n - 1, 0), turnCount: Math.max(0, num(s.turnCount, 0)), round: Math.max(0, num(s.round, 0)),
      maxTurns: Math.max(1, num(s.maxTurns, 100) || 100),
      phase: s.phase === 'over' ? 'over' : 'play', seq: Math.max(0, num(s.seq, 0)), over: !!s.over,
      winner: winner, tied: tied,
      lastEvent: { type: str(ev.type, 'start', 12), seat: num(ev.seat, 0), cell: num(ev.cell, -1), msg: str(ev.msg, '', 200) }
    };
  }

  function crBot(state, seat, rng) {
    rng = rng || function () { return 0.5; };
    if (!state || state.phase !== 'play' || state.turn !== seat) return null;
    var n = state.n, nc = state.ncells, j, c, i;
    var ctx = crCtx(state.rows, state.cols, state.terrain, state.struct);
    var own = state.clues[seat];
    var C = [], full = [], unaskedC = [], anyUnasked = -1;
    for (c = 0; c < nc; c++) {
      var anyRec = false, noX = true, allO = true;
      for (j = 0; j < n; j++) {
        if (j === seat) continue;
        var a = state.answers[c * n + j];
        if (a >= 0) anyRec = true;
        if (a === 0) { noX = false; allO = false; }
        else if (a === -1) allO = false;
      }
      if (!anyRec && anyUnasked < 0) anyUnasked = c;
      if (!crClueOk(own, ctx, c)) continue;
      if (!noX) continue;
      C.push(c);
      if (allO) full.push(c);
      if (!anyRec) unaskedC.push(c);
    }
    var p = state.players[seat];
    /* 1) 모두 O로 확인된 칸 → 탐색 승리 */
    if (!p.out && p.tokens > 0 && full.length > 0) return { type: 'search', cell: full[0] };
    /* 2) 후보가 1칸뿐 → 그 칸이 정답 */
    if (!p.out && p.tokens > 0 && C.length === 1) return { type: 'search', cell: C[0] };
    /* 3) 후보 중 안 물어본 칸 → 질문 */
    if (unaskedC.length > 0) return { type: 'ask', cell: unaskedC[pickIdx(rng, unaskedC.length)] };
    /* 4) 후보가 전부 질문된 상태(다른 봇이 물어본 칸은 X가 없으면 정답) → 탐색 */
    if (!p.out && p.tokens > 0 && C.length > 0) return { type: 'search', cell: C[0] };
    /* 5) 탐색 기회 소진 → 아무 안 물어본 칸이나 질문 */
    if (anyUnasked >= 0) return { type: 'ask', cell: anyUnasked };
    return null;
  }

  var META_CRYPTID = {
    key: 'cryptid', name: '🕵️ 미지의 흔적', emoji: '🕵️', genre: 'deduce', genreName: '연역 추리',
    min: 3, max: 5, minP: 3, maxP: 5, bots: true, botTarget: 4, minutes: 20, isNew: true,
    desc: '헥스 지형 지도에서 각자 비밀 단서 1개를 들고 질문(O/X)과 탐색으로 유일한 정답 칸을 찾아내는 추리',
    intro: '모두 단서를 1개씩만 알고 있어요. 질문하면 다른 플레이어들이 자기 단서와 맞는지 O·X로 답하고, 단서를 모두 만족하는 칸은 딱 하나뿐! 자신이 있으면 탐색 — 맞히면 즉시 승리, 틀리면 탐색 기회를 잃어요.',
    tags: ['크립티드', '추리', '연역', '헥스', '단서', 'cryptid'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '6×6 지형(36칸) · 탐색 2회' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '6행×9열 지형(54칸) · 탐색 3회' }
    }
  };
  var PLUGIN_CRYPTID = buildPlugin(META_CRYPTID, {
    createState: crCreate, applyAction: crApply, projectForPlayer: crProject,
    normalize: crNormalize, nextBotAction: crBot,
    extra: {
      helpers: {
        clueOk: crClueOk, clueText: crClueText, solutions: crSolutions, cellLabel: crCellLabel,
        neighbors: crNeighbors, hexDist: crHexDist, isAsked: crIsAsked
      }
    }
  });

  /* =====================================================================
     2) CASCADIA — 🦌 야생 생태계  (2~4인 타일+동물 배치)
        5종 지형(산·숲·초원·습지·강)과 5종 동물(곰·연어·엘크·매·여우) 쌍 드래프트.
        · 시장의 (지형, 동물) 쌍을 골라 내 보드에 타일 배치(첫 타일은 아무 칸, 이후 상하좌우 인접) +
          그 동물이 살 수 있는 지형(곰=산, 연어=강, 엘크=초원, 매=숲, 여우=습지)의 빈 칸에 동물 배치(칸당 1마리).
          둘 곳이 없으면 동물은 버림(animal:-1).
        · 솔방울 토큰: refresh(시장 전체 새로 뽑기) 또는 split(타일은 A쌍, 동물은 B쌍에서 분리 선택).
        · 점수 = 5종 지형별 최대 연결 서식지 크기 점수 합 + 동물별 무늬 점수 합
            곰: 상하좌우 인접 곰 쌍 1쌍당 3점
            연어: 강 그룹별 연어 1~2마리 2점 · 3~4마리 5점 · 5마리+ 9점
            엘크: 가로로 연속된 초원 줄의 엘크 1마리 1점 · 2마리 3점 · 3마리 5점 · 4마리+ 8점
            매: 상하좌우에 다른 매가 없는 고립 매 1마리당 2점
            여우: 습지 그룹별 여우 1마리 4점 · 2마리 2점 · 3마리+ 0점
        ⚡ speed: 4×4 · 10라운드 · 솔방울 1   /   👑 classic: 5×5 · 20라운드 · 솔방울 2
     ===================================================================== */
  var CA_TERR = ['산', '숲', '초원', '습지', '강'];
  var CA_TERR_EMOJI = ['⛰️', '🌲', '🌱', '🪷', '🏞️'];
  var CA_ANIM = ['곰', '연어', '엘크', '매', '여우'];
  var CA_ANIM_EMOJI = ['🐻', '🐟', '🦌', '🦅', '🦊'];
  var CA_ANIM_TERR = [0, 4, 2, 1, 3]; /* 동물 index → 지형 index */
  var CA_HAB_TABLE = [0, 0, 2, 5, 9, 13, 17, 21, 26, 30];

  function caHabScore(size) { if (size <= 0) return 0; if (size <= 9) return CA_HAB_TABLE[size]; return 30 + (size - 9) * 4; }
  function caSalmonScore(k) { if (k <= 0) return 0; if (k <= 2) return 2; if (k <= 4) return 5; return 9; }
  function caElkScore(k) { if (k <= 0) return 0; if (k === 1) return 1; if (k === 2) return 3; if (k === 3) return 5; return 8; }
  function caFoxScore(k) { if (k === 1) return 4; if (k === 2) return 2; return 0; }

  function caAdjacentOwn(board, rows, cols, cell) {
    var r = Math.floor(cell / cols), c = cell % cols;
    if (r > 0 && board[cell - cols] !== 0) return true;
    if (r < rows - 1 && board[cell + cols] !== 0) return true;
    if (c > 0 && board[cell - 1] !== 0) return true;
    if (c < cols - 1 && board[cell + 1] !== 0) return true;
    return false;
  }
  function caEmptyNbrCount(board, rows, cols, cell) {
    var r = Math.floor(cell / cols), c = cell % cols, cnt = 0;
    if (r > 0 && board[cell - cols] === 0) cnt++;
    if (r < rows - 1 && board[cell + cols] === 0) cnt++;
    if (c > 0 && board[cell - 1] === 0) cnt++;
    if (c < cols - 1 && board[cell + 1] === 0) cnt++;
    return cnt;
  }
  function caLegalAnimalCells(board, animals, aIdx, rows, cols) {
    var want = CA_ANIM_TERR[aIdx] + 1, out = [];
    for (var i = 0; i < rows * cols; i++) if (board[i] === want && animals[i] === 0) out.push(i);
    return out;
  }

  /* 5종 지형별 최대 연결 그룹 점수 합 */
  function caHabScoreBoard(board, rows, cols) {
    var nc = rows * cols, total = 0, i, t;
    for (t = 1; t <= 5; t++) {
      var seen = fill(nc, 0), best = 0;
      for (i = 0; i < nc; i++) {
        if (seen[i] || board[i] !== t) continue;
        var q = [i], qi = 0, cur, r, c;
        seen[i] = 1;
        while (qi < q.length) {
          cur = q[qi++]; r = Math.floor(cur / cols); c = cur % cols;
          if (r > 0 && !seen[cur - cols] && board[cur - cols] === t) { seen[cur - cols] = 1; q.push(cur - cols); }
          if (r < rows - 1 && !seen[cur + cols] && board[cur + cols] === t) { seen[cur + cols] = 1; q.push(cur + cols); }
          if (c > 0 && !seen[cur - 1] && board[cur - 1] === t) { seen[cur - 1] = 1; q.push(cur - 1); }
          if (c < cols - 1 && !seen[cur + 1] && board[cur + 1] === t) { seen[cur + 1] = 1; q.push(cur + 1); }
        }
        if (q.length > best) best = q.length;
      }
      total += caHabScore(best);
    }
    return total;
  }

  /* 동물별 점수 패턴 합산 */
  function caWild(ani, board, rows, cols) {
    var nc = rows * cols, i, r, c, score = 0, seen, q, qi, cur;
    /* 곰(1): 상하좌우 인접 곰 쌍 × 3 */
    for (i = 0; i < nc; i++) {
      if (ani[i] !== 1) continue;
      r = Math.floor(i / cols); c = i % cols;
      if (c < cols - 1 && ani[i + 1] === 1) score += 3;
      if (r < rows - 1 && ani[i + cols] === 1) score += 3;
    }
    /* 연어(2): 강(5) 연결 그룹별 연어 수 */
    seen = fill(nc, 0);
    for (i = 0; i < nc; i++) {
      if (seen[i] || board[i] !== 5) continue;
      q = [i]; qi = 0; seen[i] = 1; var sc = 0;
      while (qi < q.length) {
        cur = q[qi++]; if (ani[cur] === 2) sc++;
        r = Math.floor(cur / cols); c = cur % cols;
        if (r > 0 && !seen[cur - cols] && board[cur - cols] === 5) { seen[cur - cols] = 1; q.push(cur - cols); }
        if (r < rows - 1 && !seen[cur + cols] && board[cur + cols] === 5) { seen[cur + cols] = 1; q.push(cur + cols); }
        if (c > 0 && !seen[cur - 1] && board[cur - 1] === 5) { seen[cur - 1] = 1; q.push(cur - 1); }
        if (c < cols - 1 && !seen[cur + 1] && board[cur + 1] === 5) { seen[cur + 1] = 1; q.push(cur + 1); }
      }
      score += caSalmonScore(sc);
    }
    /* 엘크(3): 가로로 연속된 초원(3) 구간별 엘크 수 */
    for (r = 0; r < rows; r++) {
      c = 0;
      while (c < cols) {
        if (board[r * cols + c] !== 3) { c++; continue; }
        var ek = 0;
        while (c < cols && board[r * cols + c] === 3) { if (ani[r * cols + c] === 3) ek++; c++; }
        score += caElkScore(ek);
      }
    }
    /* 매(4): 인접 매가 없는 고립 매 +2 */
    for (i = 0; i < nc; i++) {
      if (ani[i] !== 4) continue;
      r = Math.floor(i / cols); c = i % cols; var adj = 0;
      if (r > 0 && ani[i - cols] === 4) adj++;
      if (r < rows - 1 && ani[i + cols] === 4) adj++;
      if (c > 0 && ani[i - 1] === 4) adj++;
      if (c < cols - 1 && ani[i + 1] === 4) adj++;
      if (adj === 0) score += 2;
    }
    /* 여우(5): 습지(4) 연결 그룹별 여우 수 */
    seen = fill(nc, 0);
    for (i = 0; i < nc; i++) {
      if (seen[i] || board[i] !== 4) continue;
      q = [i]; qi = 0; seen[i] = 1; var fc = 0;
      while (qi < q.length) {
        cur = q[qi++]; if (ani[cur] === 5) fc++;
        r = Math.floor(cur / cols); c = cur % cols;
        if (r > 0 && !seen[cur - cols] && board[cur - cols] === 4) { seen[cur - cols] = 1; q.push(cur - cols); }
        if (r < rows - 1 && !seen[cur + cols] && board[cur + cols] === 4) { seen[cur + cols] = 1; q.push(cur + cols); }
        if (c > 0 && !seen[cur - 1] && board[cur - 1] === 4) { seen[cur - 1] = 1; q.push(cur - 1); }
        if (c < cols - 1 && !seen[cur + 1] && board[cur + 1] === 4) { seen[cur + 1] = 1; q.push(cur + 1); }
      }
      score += caFoxScore(fc);
    }
    return score;
  }

  function caGenStack(total, rng) {
    var ts = [], as = [], i;
    for (i = 0; i < total; i++) { ts.push(i % 5); as.push((i + Math.floor(i / 5)) % 5); }
    shuffleArr(ts, rng); shuffleArr(as, rng);
    var out = [];
    for (i = 0; i < total; i++) out.push(ts[i] * 5 + as[i]);
    return out;
  }

  function caCreate(players, setup, rng) {
    rng = rng || function () { return 0.5; };
    var ro = roster(players, setup, 2, 4);
    var gameMode = modeOf(setup);
    var n = ro.n;
    var rows = gameMode === 'classic' ? 5 : 4, cols = rows;
    var nc = rows * cols;
    var rounds = gameMode === 'classic' ? 20 : 10;
    var M = n + 2;
    var conesInit = gameMode === 'classic' ? 2 : 1;
    var totalPairs = M + rounds * n + n * conesInit * M;
    var stack = caGenStack(totalPairs, rng);
    var market = [];
    for (var i = 0; i < M; i++) market.push(stack.pop());
    var boards = [], animals = [], pls = [];
    for (i = 0; i < n; i++) {
      boards.push(fill(nc, 0)); animals.push(fill(nc, 0));
      pls.push({ name: ro.names[i], bot: !!ro.bots[i], score: 0, placed: 0 });
    }
    return {
      v: VERSION, key: 'cascadia', gameMode: gameMode, n: n, rows: rows, cols: cols, ncells: nc,
      rounds: rounds, round: 1, turn: 0, turnCount: 0, phase: 'play', seq: 0, over: false, winner: -1, tied: [],
      market: market, stack: stack, boards: boards, animals: animals,
      cones: fill(n, conesInit), habScore: fill(n, 0), wildScore: fill(n, 0), players: pls,
      lastEvent: { type: 'start', seat: 0, cell: -1, msg: '야생 생태계 시작! 지형·동물 쌍을 골라 서식지를 넓히세요' }
    };
  }

  function caRefill(s) {
    for (var i = 0; i < s.market.length; i++) if (s.market[i] < 0 && s.stack.length > 0) s.market[i] = s.stack.pop();
  }
  function caEnd(s) {
    var n = s.n, i;
    for (i = 0; i < n; i++) {
      s.habScore[i] = caHabScoreBoard(s.boards[i], s.rows, s.cols);
      s.wildScore[i] = caWild(s.animals[i], s.boards[i], s.rows, s.cols);
      s.players[i].score = s.habScore[i] + s.wildScore[i];
    }
    var best = -1e9, winners = [];
    for (i = 0; i < n; i++) if (s.players[i].score > best) best = s.players[i].score;
    for (i = 0; i < n; i++) if (s.players[i].score === best) winners.push(i);
    s.phase = 'over'; s.over = true;
    s.winner = winners.length === 1 ? winners[0] : -1;
    s.tied = winners.length > 1 ? winners : [];
    s.turn = 0;
    s.lastEvent = {
      type: 'end', seat: s.winner, cell: -1,
      msg: '게임 종료! ' + (winners.length === 1 ? s.players[winners[0]].name + ' 님 승리 (' + best + '점)' : '공동 우승 (' + best + '점)')
    };
  }
  function caAdvance(s) {
    var next = s.turn + 1, i;
    if (next < s.n) { s.turn = next; return; }
    if (s.round >= s.rounds) { caEnd(s); return; }
    var anyPair = false;
    for (i = 0; i < s.market.length; i++) if (s.market[i] >= 0) anyPair = true;
    if (!anyPair) { caEnd(s); return; }
    s.round++;
    s.turn = 0;
    s.lastEvent = { type: 'round', seat: 0, cell: -1, msg: '라운드 ' + s.round + ' 시작 (' + s.round + '/' + s.rounds + ')' };
  }

  function caApply(state, seat, action, rng) {
    if (!state || state.phase === 'over' || state.over) return badAction(state, 'over');
    if (!action || typeof action !== 'object') return badAction(state, 'bad_action');
    if (!isInt(seat) || seat < 0 || seat >= state.n) return badAction(state, 'bad_seat');
    if (seat !== state.turn) return badAction(state, 'not_your_turn');
    var type = action.type;
    var s = clone(state), rows = s.rows, cols = s.cols, nc = s.ncells, M = s.market.length;
    if (type === 'take' || type === 'split') {
      var tilePair, animPair, i;
      if (type === 'take') {
        tilePair = action.pair; animPair = action.pair;
        if (!isInt(tilePair) || tilePair < 0 || tilePair >= M || s.market[tilePair] < 0) return badAction(state, 'bad_pair');
      } else {
        if (s.cones[seat] < 1) return badAction(state, 'no_cone');
        tilePair = action.tilePair; animPair = action.animalPair;
        if (!isInt(tilePair) || tilePair < 0 || tilePair >= M || s.market[tilePair] < 0) return badAction(state, 'bad_pair');
        if (!isInt(animPair) || animPair < 0 || animPair >= M || s.market[animPair] < 0) return badAction(state, 'bad_pair');
        if (tilePair === animPair) return badAction(state, 'same_pair');
      }
      var tIdx = Math.floor(s.market[tilePair] / 5), aIdx = s.market[animPair] % 5;
      var cell = action.tile, acell = action.animal;
      if (!isInt(cell) || cell < 0 || cell >= nc) return badAction(state, 'bad_tile_cell');
      var b = s.boards[seat];
      if (b[cell] !== 0) return badAction(state, 'occupied_tile');
      if (s.players[seat].placed > 0 && !caAdjacentOwn(b, rows, cols, cell)) return badAction(state, 'not_adjacent');
      b[cell] = tIdx + 1;
      var legal = caLegalAnimalCells(b, s.animals[seat], aIdx, rows, cols);
      var animalPlaced = false;
      if (legal.length > 0) {
        if (!isInt(acell) || legal.indexOf(acell) < 0) return badAction(state, 'bad_animal_cell');
        s.animals[seat][acell] = aIdx + 1; animalPlaced = true;
      } else {
        if (!(acell === -1 || acell === undefined || acell === null)) return badAction(state, 'must_discard_animal');
      }
      s.market[tilePair] = -1; s.market[animPair] = -1;
      if (type === 'split') s.cones[seat]--;
      s.players[seat].placed++;
      caRefill(s);
      s.lastEvent = {
        type: type, seat: seat, cell: cell,
        msg: s.players[seat].name + ' — [' + CA_TERR[tIdx] + '] 타일 + [' + CA_ANIM[aIdx] + '] ' +
          (animalPlaced ? ('서식지 배치') : '둘 곳이 없어 버림') + (type === 'split' ? ' · 솔방울 사용(분리 선택)' : '')
      };
      bumpSeq(s);
      s.turnCount = num(s.turnCount, 0) + 1;
      caAdvance(s);
      return okState(s);
    }
    if (type === 'refresh') {
      if (s.cones[seat] < 1) return badAction(state, 'no_cone');
      if (s.stack.length < M) return badAction(state, 'stack_short');
      s.cones[seat]--;
      for (i = 0; i < M; i++) s.market[i] = s.stack.pop();
      s.lastEvent = { type: 'refresh', seat: seat, cell: -1, msg: s.players[seat].name + ' — 솔방울 사용, 시장을 새로 뽑음' };
      bumpSeq(s);
      s.turnCount = num(s.turnCount, 0) + 1;
      caAdvance(s);
      return okState(s);
    }
    return badAction(state, 'bad_action');
  }

  function caProject(state, seat) {
    var p = clone(state);
    p.stack = fill(p.stack.length, -1); /* 남은 타일·동물 쌍 더미는 전원에게 숨김 */
    return p;
  }

  function caNormalize(s) {
    if (!s || typeof s !== 'object') return s;
    var gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
    var n = clampInt(s.n, 2, 4, 2);
    var rows = num(s.rows, gameMode === 'classic' ? 5 : 4); if (rows < 2) rows = gameMode === 'classic' ? 5 : 4;
    var cols = num(s.cols, rows); if (cols < 2) cols = rows;
    var nc = rows * cols, M = n + 2, i;
    var market = toDenseNum(s.market, M, -1);
    for (i = 0; i < M; i++) if (market[i] < 0 || market[i] > 24) market[i] = -1;
    var stackRaw = toArr(s.stack), stack = [];
    for (i = 0; i < stackRaw.length; i++) {
      var v = stackRaw[i];
      if (typeof v === 'number' && isFinite(v) && v >= 0 && v <= 24) stack.push(Math.floor(v));
    }
    var rawB = toArr(s.boards), boards = [], rawA = toArr(s.animals), animals = [];
    for (i = 0; i < n; i++) {
      var bb = toDenseNum(rawB[i], nc, 0), aa = toDenseNum(rawA[i], nc, 0), k;
      for (k = 0; k < nc; k++) {
        if (bb[k] < 0 || bb[k] > 5) bb[k] = 0;
        if (aa[k] < 0 || aa[k] > 5) aa[k] = 0;
      }
      boards.push(bb); animals.push(aa);
    }
    var rawP = toArr(s.players), pls = [];
    for (i = 0; i < n; i++) {
      var pp = (rawP[i] && typeof rawP[i] === 'object') ? rawP[i] : {};
      pls.push({ name: str(pp.name, '플레이어' + (i + 1), 12), bot: !!pp.bot, score: Math.max(0, num(pp.score, 0)), placed: Math.max(0, num(pp.placed, 0)) });
    }
    var tiedRaw = toArr(s.tied), tied = [];
    for (i = 0; i < tiedRaw.length; i++) { var tv = num(tiedRaw[i], -1); if (tv >= 0 && tv < n && tied.indexOf(tv) < 0) tied.push(tv); }
    var winner = num(s.winner, -1); if (winner < -1 || winner >= n) winner = -1;
    var ev = (s.lastEvent && typeof s.lastEvent === 'object') ? s.lastEvent : {};
    return {
      v: VERSION, key: 'cascadia', gameMode: gameMode, n: n, rows: rows, cols: cols, ncells: nc,
      rounds: Math.max(1, num(s.rounds, 10) || 10), round: Math.max(1, num(s.round, 1) || 1),
      turn: clampInt(s.turn, 0, n - 1, 0), turnCount: Math.max(0, num(s.turnCount, 0)),
      phase: s.phase === 'over' ? 'over' : 'play', seq: Math.max(0, num(s.seq, 0)), over: !!s.over,
      winner: winner, tied: tied,
      market: market, stack: stack, boards: boards, animals: animals,
      cones: toDenseNum(s.cones, n, 0), habScore: toDenseNum(s.habScore, n, 0), wildScore: toDenseNum(s.wildScore, n, 0),
      players: pls,
      lastEvent: { type: str(ev.type, 'start', 12), seat: num(ev.seat, 0), cell: num(ev.cell, -1), msg: str(ev.msg, '', 200) }
    };
  }

  function caBot(state, seat, rng) {
    rng = rng || function () { return 0.5; };
    if (!state || state.phase !== 'play' || state.turn !== seat) return null;
    var s = state, rows = s.rows, cols = s.cols, nc = s.ncells;
    var board = s.boards[seat].slice(), ani = s.animals[seat].slice();
    var started = s.players[seat].placed > 0;
    var tileCells = [], i;
    for (i = 0; i < nc; i++) {
      if (board[i] !== 0) continue;
      if (started && !caAdjacentOwn(board, rows, cols, i)) continue;
      tileCells.push(i);
    }
    if (!tileCells.length) return null;
    var baseHab = caHabScoreBoard(board, rows, cols);
    var baseWild = caWild(ani, board, rows, cols);
    var best = null, bestSc = -1e15;
    for (var mi = 0; mi < s.market.length; mi++) {
      var code = s.market[mi];
      if (code < 0) continue;
      var tIdx = Math.floor(code / 5), aIdx = code % 5;
      for (var ti = 0; ti < tileCells.length; ti++) {
        var cell = tileCells[ti];
        board[cell] = tIdx + 1;
        var habDelta = caHabScoreBoard(board, rows, cols) - baseHab;
        var r0 = Math.floor(cell / cols), c0 = cell % cols;
        var tb = -0.001 * (Math.abs(r0 - (rows - 1) / 2) + Math.abs(c0 - (cols - 1) / 2)) + 0.0001 * caEmptyNbrCount(board, rows, cols, cell);
        var legal = caLegalAnimalCells(board, ani, aIdx, rows, cols);
        if (legal.length === 0) {
          var sc0 = habDelta * 10 + tb - 0.5;
          if (sc0 > bestSc) { bestSc = sc0; best = { type: 'take', pair: mi, tile: cell, animal: -1 }; }
        } else {
          for (var li = 0; li < legal.length; li++) {
            var ac = legal[li];
            ani[ac] = aIdx + 1;
            var wd = caWild(ani, board, rows, cols) - baseWild;
            ani[ac] = 0;
            var sc = (habDelta + wd) * 10 + tb;
            if (sc > bestSc) { bestSc = sc; best = { type: 'take', pair: mi, tile: cell, animal: ac }; }
          }
        }
        board[cell] = 0;
      }
    }
    return best;
  }

  var META_CASCADIA = {
    key: 'cascadia', name: '🦌 야생 생태계', emoji: '🦌', genre: 'tile', genreName: '타일·생태 퍼즐',
    min: 2, max: 4, minP: 2, maxP: 4, bots: true, botTarget: 4, minutes: 25, isNew: true,
    desc: '5종 지형 타일과 5종 동물을 짝지어 골라 서식지를 넓히고, 최대 연결 서식지 점수와 동물별 무늬 점수를 겨루는 타일 퍼즐',
    intro: '시장의 (지형, 동물) 쌍을 하나 골라 내 보드에 타일을 놓고(첫 타일은 아무 칸, 이후 상하좌우 인접) 동물은 살 수 있는 지형의 빈 칸에 놓아요. 솔방울 토큰으로 시장을 새로 뽑거나 타일·동물을 서로 다른 쌍에서 분리해 고를 수 있어요. 지형별 최대 연결 서식지 점수 + 동물별 무늬 점수 합이 높은 사람이 승리!',
    tags: ['카스카디아', '생태', '타일', '동물', '퍼즐', 'cascadia'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '4×4 보드 · 10라운드 · 솔방울 1개' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '5×5 보드 · 20라운드 · 솔방울 2개' }
    }
  };
  var PLUGIN_CASCADIA = buildPlugin(META_CASCADIA, {
    createState: caCreate, applyAction: caApply, projectForPlayer: caProject,
    normalize: caNormalize, nextBotAction: caBot,
    extra: {
      helpers: {
        habScore: caHabScore, habScoreBoard: caHabScoreBoard, wild: caWild,
        salmonScore: caSalmonScore, elkScore: caElkScore, foxScore: caFoxScore,
        legalAnimalCells: caLegalAnimalCells, terr: CA_TERR, anim: CA_ANIM, animTerr: CA_ANIM_TERR
      }
    }
  });

  /* =====================================================================
     3) ROLLGALAXY — 🎲 은하 주사위  (2~4인 주사위 엔진빌딩 · 압축)
        색상별 면이 다른 전용 주사위 컵(백·청·금·적)을 가림막 뒤에서 굴리고(남의 미공개 주사위·배정은 마스킹),
        각 주사위를 그 면의 페이즈에 배정하거나 폐기(크레딧 +1)한다.
        · 아무나 1개라도 배정한 페이즈가 탐사→개발→정착→생산→운송 순서로 실행됨.
            탐사(0): 타일 더미에서 1장 뽑아 손에(손이 가득 차면 크레딧 +2) · 탐사 기술마다 크레딧 +1
            개발(1): 손의 기술 타일을 비용(개발 할인 적용) 내고 건설 — 다이스 수만큼 기회
            정착(2): 손의 세계 타일을 비용(정착 할인 적용) 내고 건설 — 다이스 수만큼 기회
            생산(3): 화물 없는 생산 세계 전부에 화물 1개 적재 · 생산 기술마다 크레딧 +1
            운송(4): 화물 1개를 승점 칩으로(운송 기술마다 추가 +1칩)
        · 종료: 승점 칩 소진(vpPool 0) · 누군가 타블로 한도 도달 · 최대 라운드 — 라운드 종료 후 종료.
          점수 = 승점 칩 + 타블로 타일의 승점 합. 최고점 승리.
        ⚡ speed: 주사위 5개 · 타블로 8장 · 승점 칩 15 · 최대 8라운드
        👑 classic: 주사위 7개 · 타블로 12장 · 승점 칩 25 · 최대 12라운드
     ===================================================================== */
  var RG_PHASES = ['탐사', '개발', '정착', '생산', '운송'];
  var RG_PHASE_EMOJI = ['🔭', '🛠️', '🏗️', '⚙️', '🚀'];
  var RG_COLOR_NAMES = ['백색 탐사정', '청색 설계정', '금색 채굴정', '적색 개척정'];
  var RG_FACES = [
    [0, 0, 1, 2, 3, 4], /* 백색 탐사정 */
    [1, 1, 0, 2, 3, 4], /* 청색 설계정 */
    [3, 3, 4, 4, 0, 1], /* 금색 채굴정 */
    [2, 2, 1, 0, 3, 4]  /* 적색 개척정 */
  ];
  var RG_TILES = [
    { id: 0, kind: 0, name: '심우주 지도실', icon: '🗺️', cost: 2, vp: 0, eff: 'exploreCredit', prod: false },
    { id: 1, kind: 0, name: '성간 항법동', icon: '🧭', cost: 3, vp: 1, eff: 'exploreCredit', prod: false },
    { id: 2, kind: 0, name: '자동 설계실', icon: '🖥️', cost: 3, vp: 1, eff: 'developDiscount', prod: false },
    { id: 3, kind: 0, name: '궤도 조선소', icon: '🛰️', cost: 4, vp: 1, eff: 'settleDiscount', prod: false },
    { id: 4, kind: 0, name: '수정 정제소', icon: '💎', cost: 4, vp: 1, eff: 'produceCredit', prod: false },
    { id: 5, kind: 0, name: '초광속 화물창', icon: '🚀', cost: 5, vp: 2, eff: 'shipBonus', prod: false },
    { id: 6, kind: 0, name: '양자 조립 라인', icon: '⚙️', cost: 5, vp: 2, eff: 'developDiscount', prod: false },
    { id: 7, kind: 0, name: '중력장 견인기', icon: '🧲', cost: 4, vp: 2, eff: 'settleDiscount', prod: false },
    { id: 8, kind: 1, name: '붉은 사막 행성', icon: '🪐', cost: 2, vp: 1, eff: '', prod: true },
    { id: 9, kind: 1, name: '얼음 광산 소행성', icon: '🧊', cost: 2, vp: 1, eff: '', prod: true },
    { id: 10, kind: 1, name: '푸른 바다 위성', icon: '🌍', cost: 3, vp: 2, eff: '', prod: true },
    { id: 11, kind: 1, name: '원시 정글 행성', icon: '🌴', cost: 3, vp: 2, eff: '', prod: true },
    { id: 12, kind: 1, name: '황금 고리 정거장', icon: '🪙', cost: 4, vp: 2, eff: '', prod: true },
    { id: 13, kind: 1, name: '폭풍 가스 행성', icon: '🌪️', cost: 5, vp: 3, eff: '', prod: true },
    { id: 14, kind: 1, name: '고대 유적 위성', icon: '🏛️', cost: 5, vp: 3, eff: '', prod: false },
    { id: 15, kind: 1, name: '외딴 관측기지', icon: '🔭', cost: 2, vp: 1, eff: '', prod: false }
  ];
  var RG_COUNTS = [4, 4, 4, 4, 4, 3, 3, 3, 4, 4, 4, 4, 3, 3, 3, 3]; /* 총 57장 */
  var RG_HAND_MAX = 5;

  function rgCup(mode) { return mode === 'classic' ? [0, 0, 1, 1, 2, 2, 3] : [0, 1, 2, 3, 0]; }
  function rgDeck(rng) {
    var out = [], id, c;
    for (id = 0; id < RG_TILES.length; id++) for (c = 0; c < RG_COUNTS[id]; c++) out.push(id);
    shuffleArr(out, rng);
    return out;
  }
  function rgEffCount(s, seat, eff) {
    var tb = s.tableaus[seat], c = 0;
    for (var j = 0; j < tb.length; j++) { var tl = RG_TILES[tb[j]]; if (tl && tl.eff === eff) c++; }
    return c;
  }
  function rgCost(s, seat, kind, tile) {
    var d = rgEffCount(s, seat, kind === 1 ? 'developDiscount' : 'settleDiscount');
    var c = tile.cost - d;
    return c < 0 ? 0 : c;
  }
  function rgCanBuild(s, seat, kind) {
    var need = kind === 1 ? 0 : 1, h = s.handTiles[seat], credits = s.players[seat].credits;
    for (var i = 0; i < h.length; i++) {
      var tl = RG_TILES[h[i]];
      if (tl && tl.kind === need && rgCost(s, seat, kind, tl) <= credits) return true;
    }
    return false;
  }

  function rgCreate(players, setup, rng) {
    rng = rng || function () { return 0.5; };
    var ro = roster(players, setup, 2, 4);
    var gameMode = modeOf(setup), n = ro.n;
    var cup = rgCup(gameMode), dc = cup.length;
    var tableauLimit = gameMode === 'classic' ? 12 : 8;
    var maxRounds = gameMode === 'classic' ? 12 : 8;
    var vpStart = gameMode === 'classic' ? 25 : 15;
    var stack = rgDeck(rng);
    var pls = [], handTiles = [], tableaus = [], cargos = [], dice = [], assigns = [];
    for (var i = 0; i < n; i++) {
      pls.push({ name: ro.names[i], bot: !!ro.bots[i], credits: 2, vpChips: 0 });
      var h = [];
      for (var d = 0; d < 2 && stack.length > 0; d++) h.push(stack.pop());
      handTiles.push(h); tableaus.push([]); cargos.push([]);
      dice.push(fill(dc, -1)); assigns.push(fill(dc, -1));
    }
    return {
      v: VERSION, key: 'rollgalaxy', gameMode: gameMode, n: n, cup: cup.slice(), diceCount: dc,
      tableauLimit: tableauLimit, maxRounds: maxRounds, vpStart: vpStart, vpPool: vpStart,
      round: 1, phase: 'roll', rollTurn: 0, assignTurn: 0, turn: 0, turnCount: 0, seq: 0, over: false, winner: -1, tied: [],
      rolled: fill(n, 0), assigned: fill(n, 0), revealed: 0, chosen: fill(5, 0),
      dice: dice, assigns: assigns, players: pls, handTiles: handTiles, tableaus: tableaus, cargos: cargos,
      stack: stack, endFlag: 0, curPhase: 0, curSeat: 0, pending: { seat: -1, kind: 0, left: 0 },
      scores: fill(n, 0),
      lastEvent: { type: 'start', seat: 0, cell: -1, msg: '은하 주사위 시작! 가림막 뒤에서 굴리고 페이즈를 배정하세요' }
    };
  }

  function rgSyncTurn(s) {
    if (s.phase === 'roll') s.turn = s.rollTurn;
    else if (s.phase === 'assign') s.turn = s.assignTurn;
    else if (s.phase === 'execute') s.turn = s.pending.seat >= 0 ? s.pending.seat : 0;
    else s.turn = 0;
  }
  function rgExplore(s, i) {
    if (s.stack.length > 0) {
      var tid = s.stack.pop();
      if (s.handTiles[i].length < RG_HAND_MAX) s.handTiles[i].push(tid);
      else s.players[i].credits += 2;
    }
    s.players[i].credits += rgEffCount(s, i, 'exploreCredit');
  }
  function rgProduce(s, i) {
    var tb = s.tableaus[i], cg = s.cargos[i];
    for (var j = 0; j < tb.length; j++) {
      var tl = RG_TILES[tb[j]];
      if (tl && tl.kind === 1 && tl.prod && cg[j] === 0) cg[j] = 1;
    }
    s.players[i].credits += rgEffCount(s, i, 'produceCredit');
  }
  function rgShip(s, i) {
    var cg = s.cargos[i], j;
    for (j = 0; j < cg.length; j++) if (cg[j] === 1) break;
    if (j >= cg.length) return;
    cg[j] = 0;
    var gain = 1 + rgEffCount(s, i, 'shipBonus');
    for (var g = 0; g < gain; g++) {
      if (s.vpPool > 0) {
        s.players[i].vpChips++;
        s.vpPool--;
        if (s.vpPool <= 0) { s.vpPool = 0; s.endFlag = 1; }
      }
    }
  }
  function rgFinish(s) {
    var n = s.n, i, j;
    for (i = 0; i < n; i++) {
      var sc = s.players[i].vpChips, tb = s.tableaus[i];
      for (j = 0; j < tb.length; j++) { var tl = RG_TILES[tb[j]]; if (tl) sc += tl.vp; }
      s.scores[i] = sc;
    }
    var best = -1e9, winners = [];
    for (i = 0; i < n; i++) if (s.scores[i] > best) best = s.scores[i];
    for (i = 0; i < n; i++) if (s.scores[i] === best) winners.push(i);
    s.phase = 'over'; s.over = true;
    s.winner = winners.length === 1 ? winners[0] : -1;
    s.tied = winners.length > 1 ? winners : [];
    s.pending = { seat: -1, kind: 0, left: 0 };
    s.turn = 0;
    s.lastEvent = {
      type: 'end', seat: s.winner, cell: -1,
      msg: '게임 종료! ' + (winners.length === 1 ? s.players[winners[0]].name + ' 님 승리 (' + best + '점)' : '공동 우승 (' + best + '점)')
    };
  }
  function rgEndRound(s) {
    if (s.endFlag || s.round >= s.maxRounds) { rgFinish(s); return; }
    s.round++;
    s.phase = 'roll'; s.rollTurn = 0; s.assignTurn = 0;
    for (var i = 0; i < s.n; i++) {
      s.rolled[i] = 0; s.assigned[i] = 0;
      for (var d = 0; d < s.diceCount; d++) { s.dice[i][d] = -1; s.assigns[i][d] = -1; }
    }
    s.revealed = 0; s.chosen = fill(5, 0);
    s.pending = { seat: -1, kind: 0, left: 0 }; s.curPhase = 0; s.curSeat = 0;
    s.turn = 0;
    s.lastEvent = { type: 'round', seat: 0, cell: -1, msg: '라운드 ' + s.round + ' 시작 — 주사위를 굴리세요' };
  }
  function rgAdvance(s) {
    var guard = 0, t, d, k;
    while (guard++ < 600) {
      if (s.phase !== 'execute') return;
      if (s.pending.seat >= 0) return;
      if (s.curPhase > 4) { rgEndRound(s); return; }
      if (s.curSeat >= s.n) { s.curPhase++; s.curSeat = 0; continue; }
      var i = s.curSeat, p = s.curPhase;
      k = 0;
      for (d = 0; d < s.diceCount; d++) if (s.assigns[i][d] === p) k++;
      if (k === 0) { s.curSeat++; continue; }
      if (p === 0) { for (t = 0; t < k; t++) rgExplore(s, i); s.curSeat++; continue; }
      if (p === 1) {
        if (rgCanBuild(s, i, 1)) { s.pending = { seat: i, kind: 1, left: k }; return; }
        s.curSeat++; continue;
      }
      if (p === 2) {
        if (rgCanBuild(s, i, 2)) { s.pending = { seat: i, kind: 2, left: k }; return; }
        s.curSeat++; continue;
      }
      if (p === 3) { for (t = 0; t < k; t++) rgProduce(s, i); s.curSeat++; continue; }
      if (p === 4) { for (t = 0; t < k; t++) rgShip(s, i); s.curSeat++; continue; }
      s.curSeat++;
    }
  }

  function rgApply(state, seat, action, rng) {
    rng = rng || function () { return 0.5; };
    if (!state || state.phase === 'over' || state.over) return badAction(state, 'over');
    if (!action || typeof action !== 'object') return badAction(state, 'bad_action');
    if (!isInt(seat) || seat < 0 || seat >= state.n) return badAction(state, 'bad_seat');
    var s = clone(state), n = s.n, dc = s.diceCount, i, d;
    if (s.phase === 'roll') {
      if (action.type !== 'roll') return badAction(state, 'need_roll');
      if (seat !== s.rollTurn) return badAction(state, 'not_your_turn');
      for (d = 0; d < dc; d++) {
        var faces = RG_FACES[s.cup[d]];
        s.dice[seat][d] = faces[pickIdx(rng, 6)];
      }
      s.rolled[seat] = 1;
      s.rollTurn++;
      if (s.rollTurn >= n) { s.phase = 'assign'; s.assignTurn = 0; }
      s.lastEvent = { type: 'roll', seat: seat, cell: -1, msg: s.players[seat].name + ' 님이 주사위를 굴렸습니다' };
      bumpSeq(s);
      s.turnCount = num(s.turnCount, 0) + 1;
      rgSyncTurn(s);
      return okState(s);
    }
    if (s.phase === 'assign') {
      if (action.type !== 'assign') return badAction(state, 'need_assign');
      if (seat !== s.assignTurn) return badAction(state, 'not_your_turn');
      var arr = action.dice;
      if (!Array.isArray(arr) || arr.length !== dc) return badAction(state, 'bad_assign');
      for (d = 0; d < dc; d++) {
        var v = arr[d];
        if (!isInt(v)) return badAction(state, 'bad_assign');
        if (v === -1) { s.assigns[seat][d] = -1; continue; }
        if (v !== s.dice[seat][d]) return badAction(state, 'invalid_assign');
        s.assigns[seat][d] = v;
      }
      s.assigned[seat] = 1;
      s.assignTurn++;
      s.lastEvent = { type: 'assign', seat: seat, cell: -1, msg: s.players[seat].name + ' 님이 주사위를 배정했습니다' };
      if (s.assignTurn >= n) {
        s.revealed = 1;
        s.chosen = fill(5, 0);
        for (i = 0; i < n; i++) {
          for (d = 0; d < dc; d++) {
            var ph = s.assigns[i][d];
            if (ph >= 0) s.chosen[ph] = 1;
            else s.players[i].credits += 1; /* 폐기 주사위 → 크레딧 +1 */
          }
        }
        s.phase = 'execute'; s.curPhase = 0; s.curSeat = 0; s.pending = { seat: -1, kind: 0, left: 0 };
        rgAdvance(s);
      }
      bumpSeq(s);
      s.turnCount = num(s.turnCount, 0) + 1;
      rgSyncTurn(s);
      return okState(s);
    }
    if (s.phase === 'execute') {
      if (s.pending.seat < 0) return badAction(state, 'no_pending');
      if (seat !== s.pending.seat) return badAction(state, 'not_your_turn');
      if (action.type === 'skip') {
        s.pending = { seat: -1, kind: 0, left: 0 }; s.curSeat++;
        s.lastEvent = { type: 'skip', seat: seat, cell: -1, msg: s.players[seat].name + ' — 건설을 건너뜀' };
        rgAdvance(s);
      } else if (action.type === 'build') {
        var hi = action.tile;
        if (!isInt(hi) || hi < 0 || hi >= s.handTiles[seat].length) return badAction(state, 'bad_tile');
        var tid = s.handTiles[seat][hi], tile = RG_TILES[tid];
        var needKind = s.pending.kind === 1 ? 0 : 1;
        if (!tile || tile.kind !== needKind) return badAction(state, 'wrong_kind');
        var cost = rgCost(s, seat, s.pending.kind, tile);
        if (cost > s.players[seat].credits) return badAction(state, 'no_credits');
        s.players[seat].credits -= cost;
        s.handTiles[seat].splice(hi, 1);
        s.tableaus[seat].push(tid); s.cargos[seat].push(0);
        if (s.tableaus[seat].length >= s.tableauLimit) s.endFlag = 1;
        s.pending.left--;
        if (s.pending.left <= 0 || !rgCanBuild(s, seat, s.pending.kind)) { s.pending = { seat: -1, kind: 0, left: 0 }; s.curSeat++; }
        s.lastEvent = { type: 'build', seat: seat, cell: -1, msg: s.players[seat].name + ' — ' + tile.icon + ' ' + tile.name + ' 건설 (-' + cost + '크레딧)' };
        rgAdvance(s);
      } else return badAction(state, 'bad_action');
      bumpSeq(s);
      s.turnCount = num(s.turnCount, 0) + 1;
      rgSyncTurn(s);
      return okState(s);
    }
    return badAction(state, 'bad_action');
  }

  function rgProject(state, seat) {
    var p = clone(state), i;
    if (!state.revealed) {
      for (i = 0; i < p.n; i++) {
        if (i === seat) continue;
        p.dice[i] = fill(p.diceCount, -1);
        p.assigns[i] = fill(p.diceCount, -1);
      }
    }
    p.stack = fill(p.stack.length, -1); /* 남은 타일 더미는 전원에게 숨김 */
    return p;
  }

  function rgDense(raw, len, def, lo, hi) {
    var out = fill(len, def), src = toArr(raw);
    for (var i = 0; i < len && i < src.length; i++) {
      var v = src[i];
      if (typeof v === 'number' && isFinite(v)) v = Math.floor(v); else v = def;
      if (v < lo || v > hi) v = def;
      out[i] = v;
    }
    return out;
  }
  function rgNormalize(s) {
    if (!s || typeof s !== 'object') return s;
    var gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
    var n = clampInt(s.n, 2, 4, 2), i, d;
    var cupRaw = toArr(s.cup), cup = [];
    for (i = 0; i < cupRaw.length; i++) { var cv = num(cupRaw[i], 0); cup.push((cv >= 0 && cv <= 3) ? cv : 0); }
    if (!cup.length) cup = rgCup(gameMode);
    var dc = cup.length;
    var rawDice = toArr2(s.dice, n), rawAssigns = toArr2(s.assigns, n), dice = [], assigns = [];
    for (i = 0; i < n; i++) { dice.push(rgDense(rawDice[i], dc, -1, -1, 4)); assigns.push(rgDense(rawAssigns[i], dc, -1, -1, 4)); }
    var rawP = toArr(s.players), pls = [];
    for (i = 0; i < n; i++) {
      var pp = (rawP[i] && typeof rawP[i] === 'object') ? rawP[i] : {};
      pls.push({ name: str(pp.name, '플레이어' + (i + 1), 12), bot: !!pp.bot, credits: Math.max(0, num(pp.credits, 0)), vpChips: Math.max(0, num(pp.vpChips, 0)) });
    }
    var rawH = toArr2(s.handTiles, n), rawT = toArr2(s.tableaus, n), rawC = toArr2(s.cargos, n), k;
    var handTiles = [], tableaus = [], cargos = [];
    for (i = 0; i < n; i++) {
      var h = [], tb = [], cg = [];
      for (k = 0; k < rawH[i].length; k++) if (rawH[i][k] >= 0 && rawH[i][k] < RG_TILES.length) h.push(rawH[i][k]);
      for (k = 0; k < rawT[i].length; k++) if (rawT[i][k] >= 0 && rawT[i][k] < RG_TILES.length) tb.push(rawT[i][k]);
      for (k = 0; k < tb.length; k++) cg.push((k < rawC[i].length && rawC[i][k] === 1) ? 1 : 0);
      handTiles.push(h); tableaus.push(tb); cargos.push(cg);
    }
    var stackRaw = toArr(s.stack), stack = [];
    for (i = 0; i < stackRaw.length; i++) { var sv = stackRaw[i]; if (typeof sv === 'number' && isFinite(sv) && sv >= 0 && sv < RG_TILES.length) stack.push(Math.floor(sv)); }
    var tiedRaw = toArr(s.tied), tied = [];
    for (i = 0; i < tiedRaw.length; i++) { var tv = num(tiedRaw[i], -1); if (tv >= 0 && tv < n && tied.indexOf(tv) < 0) tied.push(tv); }
    var winner = num(s.winner, -1); if (winner < -1 || winner >= n) winner = -1;
    var ph2 = s.phase;
    if (ph2 !== 'roll' && ph2 !== 'assign' && ph2 !== 'execute' && ph2 !== 'over') ph2 = 'roll';
    var pend = (s.pending && typeof s.pending === 'object') ? s.pending : {};
    var ev = (s.lastEvent && typeof s.lastEvent === 'object') ? s.lastEvent : {};
    return {
      v: VERSION, key: 'rollgalaxy', gameMode: gameMode, n: n, cup: cup, diceCount: dc,
      tableauLimit: Math.max(1, num(s.tableauLimit, gameMode === 'classic' ? 12 : 8) || 8),
      maxRounds: Math.max(1, num(s.maxRounds, gameMode === 'classic' ? 12 : 8) || 8),
      vpStart: Math.max(1, num(s.vpStart, gameMode === 'classic' ? 25 : 15) || 15),
      vpPool: Math.max(0, num(s.vpPool, 0)),
      round: Math.max(1, num(s.round, 1) || 1), phase: ph2,
      rollTurn: clampInt(s.rollTurn, 0, n, 0), assignTurn: clampInt(s.assignTurn, 0, n, 0),
      turn: clampInt(s.turn, 0, n - 1, 0), turnCount: Math.max(0, num(s.turnCount, 0)),
      seq: Math.max(0, num(s.seq, 0)), over: !!s.over, winner: winner, tied: tied,
      rolled: toDenseNum(s.rolled, n, 0), assigned: toDenseNum(s.assigned, n, 0),
      revealed: s.revealed ? 1 : 0, chosen: toDenseNum(s.chosen, 5, 0),
      dice: dice, assigns: assigns, players: pls, handTiles: handTiles, tableaus: tableaus, cargos: cargos,
      stack: stack, endFlag: s.endFlag ? 1 : 0,
      curPhase: clampInt(s.curPhase, 0, 5, 0), curSeat: clampInt(s.curSeat, 0, n, 0),
      pending: { seat: clampInt(pend.seat, -1, n - 1, -1), kind: clampInt(pend.kind, 0, 2, 0), left: Math.max(0, num(pend.left, 0)) },
      scores: toDenseNum(s.scores, n, 0),
      lastEvent: { type: str(ev.type, 'start', 12), seat: num(ev.seat, 0), cell: num(ev.cell, -1), msg: str(ev.msg, '', 200) }
    };
  }

  function rgBotBuild(s, seat) {
    var kind = s.pending.kind, need = kind === 1 ? 0 : 1;
    var hands = s.handTiles[seat], credits = s.players[seat].credits;
    var best = -1, bestV = -1e9;
    for (var i = 0; i < hands.length; i++) {
      var tile = RG_TILES[hands[i]];
      if (!tile || tile.kind !== need) continue;
      var cost = rgCost(s, seat, kind, tile);
      if (cost > credits) continue;
      var val = tile.vp * 10 + (tile.prod ? 8 : 0) + (tile.eff ? 7 : 0) - cost * 2;
      if (val > bestV) { bestV = val; best = i; }
    }
    if (best < 0) return { type: 'skip' };
    return { type: 'build', tile: best };
  }
  function rgBotAssign(s, seat) {
    var dc = s.diceCount, dice = s.dice[seat], d, i, j;
    var fc = fill(5, 0);
    for (d = 0; d < dc; d++) if (dice[d] >= 0 && dice[d] <= 4) fc[dice[d]]++;
    var credits = s.players[seat].credits, hands = s.handTiles[seat], tb = s.tableaus[seat], cg = s.cargos[seat];
    var cargoReady = 0, prodEmpty = 0;
    for (j = 0; j < tb.length; j++) {
      var tile = RG_TILES[tb[j]];
      if (tile && tile.kind === 1 && tile.prod) { if (cg[j] === 1) cargoReady++; else prodEmpty++; }
    }
    var devAff = 0, settleAff = 0;
    for (i = 0; i < hands.length; i++) {
      var t2 = RG_TILES[hands[i]];
      if (!t2) continue;
      if (t2.kind === 0) { if (rgCost(s, seat, 1, t2) <= credits) devAff++; }
      else { if (rgCost(s, seat, 2, t2) <= credits) settleAff++; }
    }
    var want = [0, 0, 0, 0, 0];
    want[4] = Math.min(cargoReady, fc[4]);
    want[3] = Math.min(prodEmpty, fc[3]);
    want[1] = Math.min(devAff, fc[1]);
    want[2] = Math.min(settleAff, fc[2]);
    var out = [];
    for (d = 0; d < dc; d++) {
      var f = dice[d];
      if (f < 0 || f > 4) { out.push(-1); continue; }
      if (want[f] > 0) { out.push(f); want[f]--; }
      else if (f === 0 && s.stack.length > 0) out.push(0);
      else out.push(-1);
    }
    return { type: 'assign', dice: out };
  }
  function rgBot(state, seat, rng) {
    rng = rng || function () { return 0.5; };
    var s = state;
    if (!s || s.phase === 'over') return null;
    if (s.phase === 'roll') return s.rollTurn === seat ? { type: 'roll' } : null;
    if (s.phase === 'assign') return s.assignTurn === seat ? rgBotAssign(s, seat) : null;
    if (s.phase === 'execute') {
      if (s.pending.seat !== seat) return null;
      return rgBotBuild(s, seat);
    }
    return null;
  }

  var META_ROLLGALAXY = {
    key: 'rollgalaxy', name: '🎲 은하 주사위', emoji: '🎲', genre: 'dice', genreName: '주사위 엔진빌딩',
    min: 2, max: 4, minP: 2, maxP: 4, bots: true, botTarget: 4, minutes: 20, isNew: true,
    desc: '색상별 주사위 컵을 가림막 뒤에서 굴려 탐사·개발·정착·생산·운송 페이즈를 배정·실행하고 타블로와 승점 칩을 모으는 주사위 엔진빌딩',
    intro: '주사위는 굴린 면의 페이즈에만 쓸 수 있어요(폐기하면 크레딧 +1). 누구든 1개라도 배정한 페이즈가 순서대로 실행돼요 — 탐사로 타일을 뽑고, 개발·정착으로 건설하고, 생산으로 화물을 쌓고, 운송으로 승점 칩으로 바꾸세요. 승점 칩이 떨어지거나 누군가 타블로 한도에 닿으면 라운드 끝에 게임이 끝나요!',
    tags: ['롤 포 더 갤럭시', '주사위', '엔진빌딩', '은하', '타블로', 'rollgalaxy'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '주사위 5개 · 타블로 8장 · 승점 칩 15 · 최대 8라운드' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '주사위 7개 · 타블로 12장 · 승점 칩 25 · 최대 12라운드' }
    }
  };
  var PLUGIN_ROLLGALAXY = buildPlugin(META_ROLLGALAXY, {
    createState: rgCreate, applyAction: rgApply, projectForPlayer: rgProject,
    normalize: rgNormalize, nextBotAction: rgBot,
    extra: {
      helpers: {
        phases: RG_PHASES, phaseEmoji: RG_PHASE_EMOJI, faces: RG_FACES, tiles: RG_TILES, counts: RG_COUNTS,
        cost: rgCost, effCount: rgEffCount, canBuild: rgCanBuild
      }
    }
  });

  /* =====================================================================
     Exports
     ===================================================================== */
  var GAMES = {
    cryptid: PLUGIN_CRYPTID,
    cascadia: PLUGIN_CASCADIA,
    rollgalaxy: PLUGIN_ROLLGALAXY
  };
  var KEYS = ['cryptid', 'cascadia', 'rollgalaxy'];

  var PACK = {
    VERSION: VERSION,
    keys: KEYS,
    games: GAMES,
    cryptid: PLUGIN_CRYPTID,
    cascadia: PLUGIN_CASCADIA,
    rollgalaxy: PLUGIN_ROLLGALAXY,
    data: {
      crTerr: CR_TERR, crTerrEmoji: CR_TERR_EMOJI, crStruct: CR_STRUCT,
      caTerr: CA_TERR, caTerrEmoji: CA_TERR_EMOJI, caAnim: CA_ANIM, caAnimEmoji: CA_ANIM_EMOJI, caAnimTerr: CA_ANIM_TERR,
      rgPhases: RG_PHASES, rgPhaseEmoji: RG_PHASE_EMOJI, rgColorNames: RG_COLOR_NAMES, rgFaces: RG_FACES, rgTiles: RG_TILES, rgCounts: RG_COUNTS
    },
    helpers: {
      clone: clone, toArr: toArr, shuffleArr: shuffleArr,
      crClueOk: crClueOk, crClueText: crClueText, crSolutions: crSolutions, crCtx: crCtx,
      crCellLabel: crCellLabel, crNeighbors: crNeighbors, crHexDist: crHexDist,
      caHabScore: caHabScore, caHabScoreBoard: caHabScoreBoard, caWild: caWild,
      caSalmonScore: caSalmonScore, caElkScore: caElkScore, caFoxScore: caFoxScore,
      caLegalAnimalCells: caLegalAnimalCells,
      rgCost: rgCost, rgEffCount: rgEffCount, rgCanBuild: rgCanBuild
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = PACK;
  root.BH_G17 = PACK;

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
