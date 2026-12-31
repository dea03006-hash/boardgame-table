/* =====================================================================
   GAMES 18 — 🏝️ 섬의 개척자 (catan) — 9차 대작 1호 독립 플러그인 모듈
     3~4인 · 헥스 19칸 섬 개척 · 주사위 자원 수급 · 건설 · 거래 · 도둑 · 최장 도로/최강 기사단

   오리지널 한국어 테마/용어/문구 사용(원작의 고유 문구·일러스트 복제 없음).
   ⚡ speed   = 목표 7점 · 초기 자원 넉넉([나무2, 벽돌2, 양1, 밀1, 철1] 추가)
   👑 classic = 목표 10점 · 정통 초기 배치(두 번째 정착지 인접 자원만)

   구성
     · 19개 헥스(숲4·목초지4·밀밭4·언덕3·산3·사막1) · 숫자 토큰 2~12(7 없음) 18개
       → 기본으로 6·8(핫 넘버) 인접 배치 금지(옵션 setup.noHotAdjacent=false / hotAdjacent=true 로 해제)
     · 항구 9곳: 3:1 범용 4곳 + 2:1 자원별 5곳(해안 엣지에 배치, 인접 정착지/도시 보유 시 적용)
     · 초기 배치 스네이크 드래프트: 1→2→…→n→n→…→2→1 (정착지+도로), 두 번째 정착지에서 인접 자원 지급
     · 주사위 자원 수급(도둑 헥스 제외) / 7 → 8장 이상 반 버리기 → 도둑 이동 → 인접 플레이어 랜덤 1장 훔치기
     · 건설: 도로(나무+벽돌) · 정착지(나무+벽돌+양+밀, 인접 정착지 거리 2 이상·내 도로 인접) ·
             도시(밀2+철3, 정착지 업그레이드·자원 2배) · 발전 카드(양+밀+철)
     · 발전 카드 25장: 기사14 · 승점5(비공개) · 도로건설2 · 풍년2 · 독점2
     · 거래: 은행 4:1 · 항구 3:1/2:1 · 플레이어 간 1:1 자원 거래 제안/수락/거절(봇 합리적 판단)
     · 특수 보너스: 최장 도로(5칸 이상 +2, DFS 정확한 최단순 경로 계산·상대 건물 차단 반영),
                   최강 기사단(기사 3장 이상 +2)
     · 비밀 마스킹: 타인의 손패 자원 목록·미사용 발전 카드 종류·덱 완전 마스킹(총 장수만 공개)

   Standalone module (parallel-safe — does NOT touch engine.js / protocol.js / app.js / index.html /
   catalog.js / modes.js / transport.js / firebase-config.js / plugin-registry.js):
     window.BH_G18   /   Node module.exports
   Plugin contract (BH_PLUGINS 호환, 7개 필수 메서드):
     meta, modes, createState(players, setup, rng), applyAction(state, seat, action, rng),
     projectForPlayer(state, seat), normalize(state), nextBotAction(state, seat, rng),
     renderView(state, seat), onAction(state, seat, action)
   Root 가 BH_PLUGINS 를 갖고 있으면 로드 시 자동 등록한다(이미 있으면 건너뜀).

   액션 요약(applyAction 의 action)
     {type:'setupSettle', v}            초기 정착지 배치(phase setupSettle)
     {type:'setupRoad', e}              초기 도로 배치(phase setupRoad)
     {type:'roll'}                      주사위 굴리기(phase roll)
     {type:'discard', cards:[5]}        7 반 버리기(phase discard)
     {type:'robber', hex}               도둑 이동(phase robber)
     {type:'steal', seat}               인접 플레이어에게서 랜덤 1장(phase steal)
     {type:'build', kind:'road'|'settle'|'city'|'dev', e?, v?}   건설/발전 카드 구매(phase main)
     {type:'bank', give, get}           은행·항구 교환(phase main)
     {type:'offer', to, give, want}     1:1 자원 거래 제안(phase main)
     {type:'respond', accept}           거래 수락/거절(phase trade, 대상 좌석만)
     {type:'playDev', card, ...}        knight{hex,target} / road / year{picks:[a,b]} / mono{res}
     {type:'placeRoad', e} | {type:'skipRoad'}   도로건설 카드의 무료 도로(phase roadBuild)
     {type:'endTurn'}                   턴 종료(phase main)
   ===================================================================== */
(function (root) {
  'use strict';

  var VERSION = 1;
  var KEY = 'catan';
  var MINP = 3, MAXP = 4;
  var GOAL_SPEED = 7, GOAL_CLASSIC = 10;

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
  /* 클라이언트 입력 검증: 정수 & 범위 안이면 그 값, 아니면 -1 (clamp 금지 — 999 같은 값이 가장자리로 둔갑하지 않게) */
  function reqInt(v, lo, hi) { return (isInt(v) && v >= lo && v <= hi) ? v : -1; }
  function str(v, d, max) { var s = (v === undefined || v === null) ? d : String(v); if (max && s.length > max) s = s.slice(0, max); return s; }
  function sum5(a) { return num(a[0], 0) + num(a[1], 0) + num(a[2], 0) + num(a[3], 0) + num(a[4], 0); }

  /* RTDB 가 희소 배열을 숫자 키 객체로 돌려줘도 dense 배열로 복원 */
  function toArr(x) {
    if (Array.isArray(x)) return x.slice();
    if (x && typeof x === 'object') {
      var ks = Object.keys(x).filter(function (k) { return /^\d+$/.test(k); }).map(Number).sort(function (a, b) { return a - b; });
      if (!ks.length) return [];
      var out = [], max = ks[ks.length - 1];
      for (var i = 0; i <= max; i++) out.push(undefined);
      for (var j = 0; j < ks.length; j++) out[ks[j]] = x[String(ks[j])];
      return out;
    }
    return [];
  }
  function intArr(x, len, lo, hi, d) {
    var a = toArr(x), out = [];
    for (var i = 0; i < len; i++) out.push(clampInt(a[i], lo, hi, d));
    return out;
  }
  function makeRng(rng) {
    if (typeof rng === 'function') return rng;
    var s = ((Date.now() ^ 0x9e3779b9) >>> 0) || 1;
    return function () { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  }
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
  function OK() { return { ok: true }; }
  function E(code) { return { ok: false, error: code }; }

  /* =====================================================================
     게임 상수 (오리지널 한국어 명칭)
     ===================================================================== */
  var RES = ['wood', 'brick', 'wool', 'grain', 'ore'];
  var RES_KO = ['나무', '벽돌', '양', '밀', '철'];
  var RES_EMOJI = ['🪵', '🧱', '🐑', '🌾', '⛰️'];
  var TERR_KO = ['숲', '목초지', '밀밭', '언덕', '산', '사막'];
  var TERR_EMOJI = ['🌲', '🐑', '🌾', '🧱', '⛰️', '🏜️'];
  /* 지형 id → 자원 id (숲→나무, 목초지→양, 밀밭→밀, 언덕→벽돌, 산→철, 사막→없음) */
  var TERR_RES = [0, 2, 3, 1, 4, -1];
  var TERR_POOL = [0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5];
  var NUM_POOL = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];
  var PIP = [0, 0, 1, 2, 3, 4, 5, 0, 5, 4, 3, 2, 1]; /* 숫자 → 확률 가중치(7은 0) */
  var ROAD_COST = [1, 1, 0, 0, 0];
  var SETTLE_COST = [1, 1, 1, 1, 0];
  var CITY_COST = [0, 0, 0, 2, 3];
  var DEV_COST = [0, 0, 1, 1, 1];
  var SPEED_BONUS = [2, 2, 1, 1, 1];
  var DEV_KINDS = ['knight', 'vp', 'road', 'year', 'mono'];
  var DEV_KO = { knight: '기사', vp: '승점', road: '도로건설', year: '풍년', mono: '독점' };
  var DEV_DECK_COUNTS = { knight: 14, vp: 5, road: 2, year: 2, mono: 2 };
  var PHASES = ['setupSettle', 'setupRoad', 'roll', 'discard', 'robber', 'steal', 'main', 'trade', 'roadBuild', 'over'];

  /* =====================================================================
     고정 헥스 기하 (19헥스 · 54정점 · 72엣지)
       축 좌표(q, r) 19칸, 정점은 (c1, c2) 정수 격자로 표현:
         중심(c1,c2) = (2q + r, r - q), 모서리 6개 = (+1,0)(0,+1)(-1,+1)(-1,0)(0,-1)(+1,-1)
     ===================================================================== */
  var GEO = (function buildGeo() {
    var ax = [], r, q, h, k, i;
    for (r = -2; r <= 2; r++) for (q = -2; q <= 2; q++) if (Math.abs(q + r) <= 2) ax.push([q, r]);
    ax.sort(function (a, b) { return (a[1] - b[1]) || (a[0] - b[0]); });
    var HC = ax.length; /* 19 */
    var coordByKey = {}, hexC = [];
    for (h = 0; h < HC; h++) {
      q = ax[h][0]; r = ax[h][1];
      var c1 = 2 * q + r, c2 = r - q;
      var cs = [[c1 + 1, c2], [c1, c2 + 1], [c1 - 1, c2 + 1], [c1 - 1, c2], [c1, c2 - 1], [c1 + 1, c2 - 1]];
      hexC.push(cs);
      for (k = 0; k < 6; k++) coordByKey[cs[k][0] + ',' + cs[k][1]] = cs[k];
    }
    var keys = Object.keys(coordByKey);
    keys.sort(function (a, b) {
      var pa = coordByKey[a], pb = coordByKey[b];
      return (pa[1] - pb[1]) || (pa[0] - pb[0]);
    });
    var V = keys.length; /* 54 */
    var vIdx = {};
    for (i = 0; i < V; i++) vIdx[keys[i]] = i;
    var hexVerts = [];
    for (h = 0; h < HC; h++) {
      var arr = [];
      for (k = 0; k < 6; k++) arr.push(vIdx[hexC[h][k][0] + ',' + hexC[h][k][1]]);
      hexVerts.push(arr);
    }
    /* 엣지 수집 */
    var eKeyMap = {}, edgeList = [];
    for (h = 0; h < HC; h++) for (k = 0; k < 6; k++) {
      var u0 = hexVerts[h][k], w0 = hexVerts[h][(k + 1) % 6];
      var a0 = Math.min(u0, w0), b0 = Math.max(u0, w0);
      var ek = a0 + '-' + b0;
      if (eKeyMap[ek] === undefined) { eKeyMap[ek] = edgeList.length; edgeList.push([a0, b0]); }
    }
    var E = edgeList.length; /* 72 */
    var hexEdges = [];
    for (h = 0; h < HC; h++) {
      var ae = [];
      for (k = 0; k < 6; k++) {
        var u1 = hexVerts[h][k], w1 = hexVerts[h][(k + 1) % 6];
        ae.push(eKeyMap[Math.min(u1, w1) + '-' + Math.max(u1, w1)]);
      }
      hexEdges.push(ae);
    }
    var edgeHexes = [];
    for (i = 0; i < E; i++) edgeHexes.push([]);
    for (h = 0; h < HC; h++) for (k = 0; k < 6; k++) {
      var e1 = hexEdges[h][k];
      if (edgeHexes[e1].indexOf(h) < 0) edgeHexes[e1].push(h);
    }
    for (i = 0; i < E; i++) edgeHexes[i].sort(function (x, y) { return x - y; });
    var vertexHexes = [];
    for (i = 0; i < V; i++) vertexHexes.push([]);
    for (h = 0; h < HC; h++) for (k = 0; k < 6; k++) {
      var vv = hexVerts[h][k];
      if (vertexHexes[vv].indexOf(h) < 0) vertexHexes[vv].push(h);
    }
    for (i = 0; i < V; i++) vertexHexes[i].sort(function (x, y) { return x - y; });
    var vertexEdges = [];
    for (i = 0; i < V; i++) vertexEdges.push([]);
    for (i = 0; i < E; i++) {
      vertexEdges[edgeList[i][0]].push(i);
      vertexEdges[edgeList[i][1]].push(i);
    }
    for (i = 0; i < V; i++) vertexEdges[i].sort(function (x, y) { return x - y; });
    var vertexNbrs = [];
    for (i = 0; i < V; i++) {
      var nb = [];
      for (k = 0; k < vertexEdges[i].length; k++) {
        var ee = edgeList[vertexEdges[i][k]];
        var other = ee[0] === i ? ee[1] : ee[0];
        if (nb.indexOf(other) < 0) nb.push(other);
      }
      nb.sort(function (x, y) { return x - y; });
      vertexNbrs.push(nb);
    }
    var hexNbrs = [];
    for (h = 0; h < HC; h++) {
      var hn = [];
      for (k = 0; k < 6; k++) {
        var eh = edgeHexes[hexEdges[h][k]];
        for (i = 0; i < eh.length; i++) if (eh[i] !== h && hn.indexOf(eh[i]) < 0) hn.push(eh[i]);
      }
      hn.sort(function (x, y) { return x - y; });
      hexNbrs.push(hn);
    }
    /* 해안 엣지 + 둘레 순환 순서 */
    var coastEdges = [];
    for (i = 0; i < E; i++) if (edgeHexes[i].length === 1) coastEdges.push(i);
    var vCoast = {};
    for (i = 0; i < coastEdges.length; i++) {
      var ce = edgeList[coastEdges[i]];
      (vCoast[ce[0]] = vCoast[ce[0]] || []).push(coastEdges[i]);
      (vCoast[ce[1]] = vCoast[ce[1]] || []).push(coastEdges[i]);
    }
    var coastCycle = [];
    if (coastEdges.length) {
      var e0 = coastEdges[0];
      coastCycle.push(e0);
      var curV = edgeList[e0][1], prevE = e0, guard = 0;
      while (guard++ < 200) {
        var lst = vCoast[curV] || [];
        var ne = lst[0] === prevE ? lst[1] : lst[0];
        if (ne === undefined || ne === e0) break;
        coastCycle.push(ne);
        var uv = edgeList[ne];
        curV = uv[0] === curV ? uv[1] : uv[0];
        prevE = ne;
      }
    }
    return {
      HC: HC, V: V, E: E, ax: ax, edges: edgeList,
      hexVerts: hexVerts, hexEdges: hexEdges, edgeHexes: edgeHexes,
      vertexHexes: vertexHexes, vertexEdges: vertexEdges, vertexNbrs: vertexNbrs,
      hexNbrs: hexNbrs, coastEdges: coastEdges, coastCycle: coastCycle
    };
  })();

  /* =====================================================================
     보드 생성
     ===================================================================== */
  function hotOk(numbers) {
    for (var h = 0; h < GEO.HC; h++) {
      var n = numbers[h];
      if (n !== 6 && n !== 8) continue;
      var nb = GEO.hexNbrs[h];
      for (var i = 0; i < nb.length; i++) {
        var m = numbers[nb[i]];
        if (m === 6 || m === 8) return false;
      }
    }
    return true;
  }
  function placeNumbers(terrain, rng, noHot) {
    var nonDesert = [], h, i;
    for (h = 0; h < GEO.HC; h++) if (terrain[h] !== 5) nonDesert.push(h);
    var tokens = NUM_POOL.slice();
    var numbers, attempt;
    for (attempt = 0; attempt < 400; attempt++) {
      shuffleArr(tokens, rng);
      numbers = fill(GEO.HC, 0);
      for (i = 0; i < nonDesert.length; i++) numbers[nonDesert[i]] = tokens[i];
      if (!noHot || hotOk(numbers)) return numbers;
    }
    /* 폴백: 6·8 토큰을 서로 인접하지 않게 먼저 배치 */
    numbers = fill(GEO.HC, 0);
    var hot = [6, 6, 8, 8], rest = [];
    for (i = 0; i < tokens.length; i++) { var t = tokens[i]; if (t === 6 || t === 8) hot.push(t); else rest.push(t); }
    hot = [6, 6, 8, 8];
    rest = [];
    for (i = 0; i < NUM_POOL.length; i++) if (NUM_POOL[i] !== 6 && NUM_POOL[i] !== 8) rest.push(NUM_POOL[i]);
    shuffleArr(rest, rng);
    var pool = nonDesert.slice();
    shuffleArr(pool, rng);
    var placed = 0;
    for (var tries = 0; tries < 500 && placed < 4; tries++) {
      /* 후보 중 아직 비었고 이미 놓은 6·8과 인접하지 않은 칸 */
      var cands = [];
      for (i = 0; i < pool.length; i++) {
        var x = pool[i];
        if (numbers[x] !== 0) continue;
        var ok = true, nb = GEO.hexNbrs[x];
        for (var j = 0; j < nb.length; j++) if (numbers[nb[j]] === 6 || numbers[nb[j]] === 8) { ok = false; break; }
        if (ok) cands.push(x);
      }
      if (!cands.length) { numbers = fill(GEO.HC, 0); placed = 0; continue; }
      var x2 = cands[pickIdx(rng, cands.length)];
      numbers[x2] = hot[placed];
      placed++;
    }
    for (i = 0; i < pool.length; i++) {
      var hx = pool[i];
      if (numbers[hx] === 0) numbers[hx] = rest.pop();
    }
    return numbers;
  }
  function genHarbors(rng) {
    var types = ['any', 'any', 'any', 'any', 0, 1, 2, 3, 4];
    shuffleArr(types, rng);
    var gaps = [3, 3, 3, 3, 3, 3, 4, 4, 4];
    shuffleArr(gaps, rng);
    var cyc = GEO.coastCycle, L = cyc.length; /* 30 */
    var pos = pickIdx(rng, L), out = [];
    for (var i = 0; i < 9; i++) {
      var e = cyc[pos % L];
      var uv = GEO.edges[e];
      var ty = types[i];
      out.push({ e: e, v0: uv[0], v1: uv[1], type: ty, ratio: ty === 'any' ? 3 : 2 });
      pos += gaps[i];
    }
    return out;
  }
  function genBoard(rng, noHot) {
    var terrain = TERR_POOL.slice();
    shuffleArr(terrain, rng);
    var numbers = placeNumbers(terrain, rng, noHot);
    var harbors = genHarbors(rng);
    return { terrain: terrain, numbers: numbers, harbors: harbors };
  }
  function buildDeck(rng) {
    var deck = [];
    for (var i = 0; i < DEV_KINDS.length; i++) {
      var kd = DEV_KINDS[i], cnt = DEV_DECK_COUNTS[kd];
      for (var j = 0; j < cnt; j++) deck.push(kd);
    }
    shuffleArr(deck, rng);
    return deck;
  }

  /* =====================================================================
     상태 생성
     ===================================================================== */
  function setupSeatFor(n, idx) { return idx < n ? idx : (2 * n - 1 - idx); }

  function createState(players, setup, rng) {
    rng = makeRng(rng);
    setup = setup || {};
    var ros = roster(players, setup, MINP, MAXP);
    var n = ros.n, i;
    var mode = modeOf(setup);
    var target = mode === 'classic' ? GOAL_CLASSIC : GOAL_SPEED;
    var noHot = !(setup.hotAdjacent === true || setup.noHotAdjacent === false);
    var board = genBoard(rng, noHot);
    var pls = [];
    for (i = 0; i < n; i++) {
      pls.push({
        name: ros.names[i], bot: !!ros.bots[i],
        hand: [0, 0, 0, 0, 0],
        devs: { knight: 0, vp: 0, road: 0, year: 0, mono: 0 },
        settles: [], cities: [], roads: []
      });
    }
    var desert = board.terrain.indexOf(5);
    if (desert < 0) desert = 0;
    var st = {
      v: VERSION, key: KEY, gameMode: mode, n: n, target: target,
      players: pls, board: board, robber: desert,
      deck: buildDeck(rng),
      phase: 'setupSettle', turn: 0, round: 0,
      setupIdx: 0, setupVertex: -1,
      lastRoll: [0, 0],
      discardQueue: [], discardNeed: fill(n, 0), discardPos: 0,
      stealTargets: [],
      tradeActive: false, tradeFrom: -1, tradeTo: -1, tradeGive: -1, tradeWant: -1,
      offeredThisTurn: false, devPlayed: false, boughtDev: false,
      roadBuildLeft: 0,
      knights: fill(n, 0),
      longestRoad: -1, largestArmy: -1,
      over: false, winner: -1, tied: false, finalScores: [],
      lastEvent: { type: 'start', seat: -1, msg: '섬의 개척자가 시작되었습니다. 초기 정착지 배치를 진행하세요(1→' + n + '→' + n + '→1).' },
      seq: 0
    };
    return st;
  }

  /* =====================================================================
     규칙 헬퍼
     ===================================================================== */
  function ev(s, seat, type, msg) {
    s.lastEvent = { type: type, seat: seat, msg: msg };
  }
  function buildingAt(s, v) {
    for (var i = 0; i < s.n; i++) {
      var p = s.players[i];
      if (p.settles.indexOf(v) >= 0) return { seat: i, kind: 'settle' };
      if (p.cities.indexOf(v) >= 0) return { seat: i, kind: 'city' };
    }
    return null;
  }
  function roadOwnerAt(s, e) {
    for (var i = 0; i < s.n; i++) if (s.players[i].roads.indexOf(e) >= 0) return i;
    return -1;
  }
  function handTotalOf(p) { return sum5(p.hand); }
  function afford(hand, cost) {
    for (var r = 0; r < 5; r++) if (num(hand[r], 0) < cost[r]) return false;
    return true;
  }
  function pay(hand, cost) {
    for (var r = 0; r < 5; r++) hand[r] = num(hand[r], 0) - cost[r];
  }

  function canSettleAt(s, seat, v, isSetup) {
    if (v < 0 || v >= GEO.V) return false;
    var p = s.players[seat];
    if (p.settles.length >= 5) return false;
    if (buildingAt(s, v)) return false;
    var nb = GEO.vertexNbrs[v];
    for (var i = 0; i < nb.length; i++) if (buildingAt(s, nb[i])) return false;
    if (!isSetup) {
      var ve = GEO.vertexEdges[v], own = false;
      for (var j = 0; j < ve.length; j++) if (p.roads.indexOf(ve[j]) >= 0) { own = true; break; }
      if (!own) return false;
    }
    return true;
  }
  function canRoadAt(s, seat, e, isSetup) {
    if (e < 0 || e >= GEO.E) return false;
    var p = s.players[seat];
    if (p.roads.length >= 15) return false;
    if (roadOwnerAt(s, e) >= 0) return false;
    var uv = GEO.edges[e], u = uv[0], v = uv[1];
    if (isSetup) return (u === s.setupVertex || v === s.setupVertex);
    for (var k = 0; k < 2; k++) {
      var x = k === 0 ? u : v;
      var occ = buildingAt(s, x);
      if (occ) {
        if (occ.seat === seat) return true;
        continue; /* 상대 건물이 있는 정점은 통과 불가 */
      }
      var ve = GEO.vertexEdges[x];
      for (var j = 0; j < ve.length; j++) {
        if (ve[j] !== e && p.roads.indexOf(ve[j]) >= 0) return true;
      }
    }
    return false;
  }
  function legalRoadEdges(s, seat) {
    var out = [];
    for (var e = 0; e < GEO.E; e++) if (canRoadAt(s, seat, e, false)) out.push(e);
    return out;
  }

  /* 최장 도로: 플레이어 도로 엣지 부분그래프에서 "상대 건물 정점은 통과 불가" 조건의
     최장 단순 경로(엣지 수) — DFS 백트래킹으로 정확히 계산 */
  function longestRoadLen(s, seat) {
    var p = s.players[seat];
    if (!p.roads || !p.roads.length) return 0;
    var blocked = fill(GEO.V, false), i, k;
    for (i = 0; i < s.n; i++) {
      if (i === seat) continue;
      var q = s.players[i];
      for (k = 0; k < q.settles.length; k++) blocked[q.settles[k]] = true;
      for (k = 0; k < q.cities.length; k++) blocked[q.cities[k]] = true;
    }
    var adj = [];
    for (i = 0; i < GEO.V; i++) adj.push([]);
    for (k = 0; k < p.roads.length; k++) {
      var e0 = p.roads[k];
      if (e0 < 0 || e0 >= GEO.E) continue;
      var uv = GEO.edges[e0];
      adj[uv[0]].push([e0, uv[1]]);
      adj[uv[1]].push([e0, uv[0]]);
    }
    var used = fill(GEO.E, false), best = 0;
    function dfs(curV, depth) {
      if (depth > best) best = depth;
      if (blocked[curV]) return; /* 상대 건물 정점에서는 더 뻗지 못한다(도로 자체는 유효) */
      var list = adj[curV];
      for (var j = 0; j < list.length; j++) {
        var e = list[j][0];
        if (used[e]) continue;
        used[e] = true;
        dfs(list[j][1], depth + 1);
        used[e] = false;
      }
    }
    for (k = 0; k < p.roads.length; k++) {
      var e1 = p.roads[k];
      if (e1 < 0 || e1 >= GEO.E) continue;
      var uv1 = GEO.edges[e1];
      used[e1] = true;
      dfs(uv1[1], 1);
      dfs(uv1[0], 1);
      used[e1] = false;
    }
    return best;
  }
  function updateLongestRoad(s) {
    var lens = [], i, maxLen = 0, maxSeats = [];
    for (i = 0; i < s.n; i++) lens.push(longestRoadLen(s, i));
    for (i = 0; i < s.n; i++) {
      if (lens[i] > maxLen) { maxLen = lens[i]; maxSeats = [i]; }
      else if (lens[i] === maxLen && maxLen > 0) maxSeats.push(i);
    }
    var holder = s.longestRoad, nh;
    if (maxLen < 5) nh = -1;
    else if (holder >= 0 && holder < s.n && lens[holder] === maxLen) nh = holder; /* 동률이면 기존 보유자 유지 */
    else if (maxSeats.length === 1) nh = maxSeats[0];
    else nh = -1; /* 동률 신규면 아무도 없다가 다음 기회에 */
    s.longestRoad = nh;
  }
  function updateLargestArmy(s, seat) {
    var h = s.largestArmy;
    if (s.knights[seat] >= 3 && (h < 0 || s.knights[seat] > s.knights[h])) s.largestArmy = seat;
  }
  function harborRatios(s, seat) {
    var best = [4, 4, 4, 4, 4];
    var p = s.players[seat];
    var mine = p.settles.concat(p.cities);
    var hs = s.board.harbors;
    for (var i = 0; i < hs.length; i++) {
      var h = hs[i];
      if (mine.indexOf(h.v0) < 0 && mine.indexOf(h.v1) < 0) continue;
      if (h.type === 'any') {
        for (var r = 0; r < 5; r++) if (best[r] > 3) best[r] = 3;
      } else {
        var rr = num(h.type, -1);
        if (rr >= 0 && rr < 5 && best[rr] > 2) best[rr] = 2;
      }
    }
    return best;
  }
  function totalVp(s, seat) {
    var p = s.players[seat];
    var vp = p.settles.length + 2 * p.cities.length + num(p.devs.vp, 0);
    if (s.longestRoad === seat) vp += 2;
    if (s.largestArmy === seat) vp += 2;
    return vp;
  }
  function publicVp(s, seat) {
    var p = s.players[seat];
    var vp = p.settles.length + 2 * p.cities.length;
    if (s.longestRoad === seat) vp += 2;
    if (s.largestArmy === seat) vp += 2;
    return vp;
  }
  function eligibleStealTargets(s, seat, hex) {
    var out = [];
    for (var i = 0; i < s.n; i++) {
      if (i === seat) continue;
      var p = s.players[i];
      var adj = false, k;
      for (k = 0; k < p.settles.length; k++) if (GEO.vertexHexes[p.settles[k]].indexOf(hex) >= 0) { adj = true; break; }
      if (!adj) for (k = 0; k < p.cities.length; k++) if (GEO.vertexHexes[p.cities[k]].indexOf(hex) >= 0) { adj = true; break; }
      if (adj && handTotalOf(p) > 0) out.push(i);
    }
    return out;
  }
  function stealOneRandom(s, from, to, rng) {
    var h = s.players[from].hand, tot = sum5(h);
    if (tot <= 0) return -1;
    var pick = pickIdx(rng, tot), r = -1;
    for (var j = 0; j < 5; j++) {
      if (pick < h[j]) { r = j; break; }
      pick -= h[j];
    }
    if (r < 0) r = 0;
    h[r] -= 1;
    s.players[to].hand[r] += 1;
    return r;
  }
  function advanceTurn(s) {
    s.turn = (s.turn + 1) % s.n;
    s.round = num(s.round, 1) + 1;
    s.phase = 'roll';
    s.devPlayed = false; s.boughtDev = false; s.offeredThisTurn = false;
    s.roadBuildLeft = 0;
    s.tradeActive = false; s.tradeFrom = -1; s.tradeTo = -1; s.tradeGive = -1; s.tradeWant = -1;
    s.stealTargets = []; s.discardQueue = []; s.discardPos = 0; s.discardNeed = fill(s.n, 0);
    s.setupVertex = -1;
  }
  function finalize(s) {
    if (s.over) return;
    var best = -1, bestVp = 0, tie = false, i;
    for (i = 0; i < s.n; i++) {
      var vp = totalVp(s, i);
      if (vp > bestVp) { bestVp = vp; best = i; tie = false; }
      else if (vp === bestVp && vp > 0) tie = true;
    }
    if (bestVp >= s.target && best >= 0) {
      s.over = true; s.phase = 'over'; s.winner = best; s.tied = tie;
      var fs = [];
      for (i = 0; i < s.n; i++) fs.push(totalVp(s, i));
      s.finalScores = fs;
      s.stealTargets = []; s.tradeActive = false; s.tradeFrom = -1; s.tradeTo = -1; s.tradeGive = -1; s.tradeWant = -1;
      s.discardQueue = []; s.discardPos = 0; s.discardNeed = fill(s.n, 0); s.roadBuildLeft = 0; s.setupVertex = -1;
      s.lastEvent = { type: 'win', seat: best, msg: s.players[best].name + '님이 ' + bestVp + '점을 달성해 승리했습니다!' };
    }
  }

  /* =====================================================================
     액션 처리
     ===================================================================== */
  function actSetupSettle(s, seat, a) {
    if (s.phase !== 'setupSettle') return E('bad_phase');
    if (seat !== s.turn) return E('not_your_turn');
    var v = reqInt(a.v, 0, GEO.V - 1);
    if (v < 0 || !canSettleAt(s, seat, v, true)) return E('illegal_vertex');
    var p = s.players[seat];
    p.settles.push(v);
    s.setupVertex = v;
    var second = s.setupIdx >= s.n;
    if (second) {
      var vh = GEO.vertexHexes[v];
      for (var i = 0; i < vh.length; i++) {
        var r = TERR_RES[s.board.terrain[vh[i]]];
        if (r >= 0) p.hand[r] += 1;
      }
      if (s.gameMode === 'speed') {
        for (var rr = 0; rr < 5; rr++) p.hand[rr] += SPEED_BONUS[rr];
      }
    }
    s.phase = 'setupRoad';
    ev(s, seat, 'setupSettle', p.name + '님이 ' + (second ? '두 번째 ' : '') + '정착지를 배치했습니다.' + (second ? ' 인접 자원을 받았습니다.' : ''));
    return OK();
  }
  function actSetupRoad(s, seat, a) {
    if (s.phase !== 'setupRoad') return E('bad_phase');
    if (seat !== s.turn) return E('not_your_turn');
    var e = reqInt(a.e, 0, GEO.E - 1);
    if (e < 0 || !canRoadAt(s, seat, e, true)) return E('bad_edge');
    var p = s.players[seat];
    p.roads.push(e);
    s.setupIdx += 1;
    s.setupVertex = -1;
    updateLongestRoad(s);
    if (s.setupIdx >= 2 * s.n) {
      s.turn = 0; s.phase = 'roll'; s.round = 1;
      ev(s, 0, 'setupDone', '초기 배치가 끝났습니다. ' + s.players[0].name + '님부터 주사위를 굴립니다.');
    } else {
      s.turn = setupSeatFor(s.n, s.setupIdx);
      s.phase = 'setupSettle';
      ev(s, s.turn, 'setupRoad', p.name + '님이 도로를 연결했습니다. ' + s.players[s.turn].name + '님이 정착지를 배치하세요.');
    }
    return OK();
  }
  function actRoll(s, seat, a, rng) {
    if (s.phase !== 'roll') return E('bad_phase');
    if (seat !== s.turn) return E('not_your_turn');
    var d1 = 1 + pickIdx(rng, 6), d2 = 1 + pickIdx(rng, 6);
    s.lastRoll = [d1, d2];
    var sum = d1 + d2;
    ev(s, seat, 'roll', s.players[seat].name + '님 주사위: ' + d1 + ' + ' + d2 + ' = ' + sum);
    if (sum === 7) {
      var queue = [], need = fill(s.n, 0);
      for (var i = 0; i < s.n; i++) {
        var t = handTotalOf(s.players[i]);
        if (t >= 8) { need[i] = Math.floor(t / 2); queue.push(i); }
      }
      if (queue.length) {
        s.phase = 'discard'; s.discardQueue = queue; s.discardNeed = need; s.discardPos = 0;
        s.lastEvent.msg += ' — 7! 카드 8장 이상인 플레이어가 절반을 버립니다.';
      } else {
        s.phase = 'robber'; s.discardQueue = []; s.discardNeed = fill(s.n, 0); s.discardPos = 0;
        s.lastEvent.msg += ' — 7! 도둑을 옮기세요.';
      }
      return OK();
    }
    /* 자원 수급 */
    for (var h = 0; h < GEO.HC; h++) {
      if (h === s.robber || s.board.numbers[h] !== sum) continue;
      var r = TERR_RES[s.board.terrain[h]];
      if (r < 0) continue;
      for (var p2 = 0; p2 < s.n; p2++) {
        var pl = s.players[p2], got = 0;
        for (var k = 0; k < pl.settles.length; k++) if (GEO.vertexHexes[pl.settles[k]].indexOf(h) >= 0) got += 1;
        for (var k2 = 0; k2 < pl.cities.length; k2++) if (GEO.vertexHexes[pl.cities[k2]].indexOf(h) >= 0) got += 2;
        if (got) pl.hand[r] += got;
      }
    }
    s.phase = 'main';
    return OK();
  }
  function actDiscard(s, seat, a) {
    if (s.phase !== 'discard') return E('bad_phase');
    if (s.discardPos >= s.discardQueue.length) return E('bad_phase');
    if (seat !== s.discardQueue[s.discardPos]) return E('not_your_discard');
    var need = s.discardNeed[seat];
    var cards = a.cards;
    if (!Array.isArray(cards) || cards.length !== 5) return E('bad_cards');
    var p = s.players[seat], i, tot = 0;
    for (i = 0; i < 5; i++) {
      if (!isInt(cards[i]) || cards[i] < 0) return E('bad_cards');
      if (cards[i] > p.hand[i]) return E('bad_cards');
      tot += cards[i];
    }
    if (tot !== need) return E('bad_cards');
    for (i = 0; i < 5; i++) p.hand[i] -= cards[i];
    s.discardPos += 1;
    ev(s, seat, 'discard', p.name + '님이 카드 ' + need + '장을 버렸습니다.');
    if (s.discardPos >= s.discardQueue.length) {
      s.discardQueue = []; s.discardPos = 0; s.discardNeed = fill(s.n, 0);
      s.phase = 'robber';
      s.lastEvent.msg += ' 도둑을 옮기세요.';
    }
    return OK();
  }
  function actRobber(s, seat, a) {
    if (s.phase !== 'robber') return E('bad_phase');
    if (seat !== s.turn) return E('not_your_turn');
    var hex = reqInt(a.hex, 0, GEO.HC - 1);
    if (hex < 0 || hex === s.robber) return E('illegal_hex');
    s.robber = hex;
    var eligible = eligibleStealTargets(s, seat, hex);
    ev(s, seat, 'robber', s.players[seat].name + '님이 도둑을 ' + TERR_KO[s.board.terrain[hex]] + ' 헥스로 옮겼습니다.');
    if (eligible.length) {
      s.phase = 'steal'; s.stealTargets = eligible;
      s.lastEvent.msg += ' 훔칠 상대를 고르세요.';
    } else {
      s.stealTargets = [];
      advanceTurn(s);
      ev(s, s.turn, 'turn', s.players[s.turn].name + '님 차례입니다(훔칠 자원이 없어 넘어갑니다). 주사위를 굴리세요.');
    }
    return OK();
  }
  function actSteal(s, seat, a, rng) {
    if (s.phase !== 'steal') return E('bad_phase');
    if (seat !== s.turn) return E('not_your_turn');
    var target = reqInt(a.seat, 0, s.n - 1);
    if (target < 0 || s.stealTargets.indexOf(target) < 0) return E('bad_target');
    stealOneRandom(s, target, seat, rng);
    s.stealTargets = [];
    ev(s, seat, 'steal', s.players[seat].name + '님이 ' + s.players[target].name + '에게서 자원 1장을 훔쳤습니다.');
    advanceTurn(s);
    return OK();
  }
  function actBuild(s, seat, a, rng) {
    if (s.phase !== 'main') return E('bad_phase');
    if (seat !== s.turn) return E('not_your_turn');
    var p = s.players[seat], kind = str(a.kind, '');
    if (kind === 'road') {
      var e = reqInt(a.e, 0, GEO.E - 1);
      if (e < 0 || !canRoadAt(s, seat, e, false)) return E('bad_edge');
      if (!afford(p.hand, ROAD_COST)) return E('no_resource');
      pay(p.hand, ROAD_COST);
      p.roads.push(e);
      updateLongestRoad(s);
      ev(s, seat, 'build', p.name + '님이 도로를 건설했습니다.');
      return OK();
    }
    if (kind === 'settle') {
      var v = reqInt(a.v, 0, GEO.V - 1);
      if (v < 0 || !canSettleAt(s, seat, v, false)) return E('illegal_vertex');
      if (!afford(p.hand, SETTLE_COST)) return E('no_resource');
      pay(p.hand, SETTLE_COST);
      p.settles.push(v);
      ev(s, seat, 'build', p.name + '님이 정착지를 건설했습니다.');
      return OK();
    }
    if (kind === 'city') {
      var cv = reqInt(a.v, 0, GEO.V - 1);
      var idx = cv < 0 ? -1 : p.settles.indexOf(cv);
      if (idx < 0) return E('illegal_vertex');
      if (p.cities.length >= 4) return E('no_piece');
      if (!afford(p.hand, CITY_COST)) return E('no_resource');
      pay(p.hand, CITY_COST);
      p.settles.splice(idx, 1);
      p.cities.push(cv);
      ev(s, seat, 'build', p.name + '님이 정착지를 도시로 발전시켰습니다.');
      return OK();
    }
    if (kind === 'dev') {
      if (!s.deck.length) return E('deck_empty');
      if (!afford(p.hand, DEV_COST)) return E('no_resource');
      pay(p.hand, DEV_COST);
      var card = s.deck.shift();
      if (!p.devs[card] && p.devs[card] !== 0) card = 'knight';
      p.devs[card] = num(p.devs[card], 0) + 1;
      s.boughtDev = true;
      ev(s, seat, 'dev', p.name + '님이 발전 카드 1장을 구매했습니다.');
      return OK();
    }
    return E('bad_action');
  }
  function actBank(s, seat, a) {
    if (s.phase !== 'main') return E('bad_phase');
    if (seat !== s.turn) return E('not_your_turn');
    var give = reqInt(a.give, 0, 4), get = reqInt(a.get, 0, 4);
    if (give < 0 || get < 0 || give === get) return E('bad_action');
    var p = s.players[seat], ratios = harborRatios(s, seat), ratio = ratios[give];
    if (p.hand[give] < ratio) return E('no_resource');
    p.hand[give] -= ratio;
    p.hand[get] += 1;
    ev(s, seat, 'bank', p.name + '님이 교환했습니다: ' + RES_KO[give] + ' ' + ratio + '장 → ' + RES_KO[get] + ' 1장.');
    return OK();
  }
  function actOffer(s, seat, a) {
    if (s.phase !== 'main') return E('bad_phase');
    if (seat !== s.turn) return E('not_your_turn');
    if (s.offeredThisTurn) return E('already_offered');
    var to = reqInt(a.to, 0, s.n - 1);
    var give = reqInt(a.give, 0, 4), want = reqInt(a.want, 0, 4);
    if (to < 0 || to === seat) return E('bad_target');
    if (give < 0 || want < 0 || give === want) return E('bad_action');
    var p = s.players[seat];
    if (p.hand[give] < 1) return E('no_resource');
    s.tradeActive = true; s.tradeFrom = seat; s.tradeTo = to; s.tradeGive = give; s.tradeWant = want;
    s.offeredThisTurn = true;
    s.phase = 'trade';
    ev(s, seat, 'offer', p.name + '님이 ' + s.players[to].name + '님에게 거래를 제안했습니다: ' + RES_KO[give] + ' 1장 ↔ ' + RES_KO[want] + ' 1장.');
    return OK();
  }
  function actRespond(s, seat, a) {
    if (s.phase !== 'trade') return E('bad_phase');
    if (seat !== s.tradeTo) return E('not_your_trade');
    var from = s.tradeFrom, to = s.tradeTo, give = s.tradeGive, want = s.tradeWant;
    var pf = s.players[from], pt = s.players[to];
    var ok = (a.accept === true || a.accept === 1 || a.accept === 'true');
    s.tradeActive = false; s.tradeFrom = -1; s.tradeTo = -1; s.tradeGive = -1; s.tradeWant = -1;
    s.phase = 'main';
    if (ok && pf.hand[give] >= 1 && pt.hand[want] >= 1) {
      pf.hand[give] -= 1; pt.hand[give] += 1;
      pt.hand[want] -= 1; pf.hand[want] += 1;
      ev(s, to, 'trade', pt.name + '님이 거래를 수락했습니다: ' + RES_KO[give] + ' ↔ ' + RES_KO[want] + '.');
    } else {
      ev(s, to, 'trade', pt.name + '님이 거래를 거절했습니다.');
    }
    return OK();
  }
  function actPlayDev(s, seat, a, rng) {
    if (s.phase !== 'main') return E('bad_phase');
    if (seat !== s.turn) return E('not_your_turn');
    if (s.devPlayed) return E('already_played_dev');
    if (s.boughtDev) return E('bought_dev_same_turn');
    var p = s.players[seat], card = str(a.card, '');
    if (card === 'vp') return E('cant_play_vp');
    if (DEV_KINDS.indexOf(card) < 0 || card === 'vp') return E('bad_action');
    if (num(p.devs[card], 0) < 1) return E('no_dev_card');
    if (card === 'knight') {
      var hex = reqInt(a.hex, 0, GEO.HC - 1);
      if (hex < 0 || hex === s.robber) return E('illegal_hex');
      var eligible = eligibleStealTargets(s, seat, hex);
      var target = -1;
      if (a.target !== undefined && a.target !== null && a.target !== -1) {
        target = reqInt(a.target, 0, s.n - 1);
        if (target < 0) return E('bad_target');
      }
      if (eligible.length) {
        if (target === -1) target = eligible[pickIdx(rng, eligible.length)];
        else if (eligible.indexOf(target) < 0) return E('bad_target');
      } else {
        target = -1;
      }
      p.devs.knight -= 1; s.knights[seat] += 1; s.devPlayed = true;
      s.robber = hex;
      if (target >= 0) stealOneRandom(s, target, seat, rng);
      updateLargestArmy(s, seat);
      ev(s, seat, 'knight', p.name + '님이 기사를 소집해 도둑을 ' + TERR_KO[s.board.terrain[hex]] + ' 헥스로 옮겼습니다.' + (target >= 0 ? ' ' + s.players[target].name + '에게서 자원 1장을 훔쳤습니다.' : ''));
      return OK();
    }
    if (card === 'road') {
      p.devs.road -= 1; s.devPlayed = true;
      s.roadBuildLeft = 2;
      if (legalRoadEdges(s, seat).length === 0) {
        s.roadBuildLeft = 0;
        ev(s, seat, 'dev', p.name + '님이 도로건설 카드를 사용했지만 놓을 곳이 없었습니다.');
      } else {
        s.phase = 'roadBuild';
        ev(s, seat, 'dev', p.name + '님이 도로건설 카드를 사용했습니다. 무료 도로 2개를 배치하세요.');
      }
      return OK();
    }
    if (card === 'year') {
      var picks = a.picks;
      if (!Array.isArray(picks) || picks.length !== 2) return E('bad_action');
      if (!isInt(picks[0]) || !isInt(picks[1])) return E('bad_action');
      var r1 = reqInt(picks[0], 0, 4), r2 = reqInt(picks[1], 0, 4);
      if (r1 < 0 || r2 < 0) return E('bad_action');
      p.devs.year -= 1; s.devPlayed = true;
      p.hand[r1] += 1; p.hand[r2] += 1;
      ev(s, seat, 'dev', p.name + '님이 풍년 카드로 ' + RES_KO[r1] + ' 1장, ' + RES_KO[r2] + ' 1장을 얻었습니다.');
      return OK();
    }
    if (card === 'mono') {
      var res = reqInt(a.res, 0, 4);
      if (res < 0) return E('bad_action');
      p.devs.mono -= 1; s.devPlayed = true;
      var got = 0;
      for (var i = 0; i < s.n; i++) {
        if (i === seat) continue;
        var take = num(s.players[i].hand[res], 0);
        s.players[i].hand[res] = 0;
        p.hand[res] += take; got += take;
      }
      ev(s, seat, 'dev', p.name + '님이 독점 카드로 ' + RES_KO[res] + ' ' + got + '장을 모두 가져왔습니다.');
      return OK();
    }
    return E('bad_action');
  }
  function actPlaceRoad(s, seat, a) {
    if (s.phase !== 'roadBuild') return E('bad_phase');
    if (seat !== s.turn) return E('not_your_turn');
    if (s.roadBuildLeft <= 0) return E('bad_phase');
    var e = reqInt(a.e, 0, GEO.E - 1);
    if (e < 0 || !canRoadAt(s, seat, e, false)) return E('bad_edge');
    var p = s.players[seat];
    p.roads.push(e);
    s.roadBuildLeft -= 1;
    updateLongestRoad(s);
    ev(s, seat, 'road', p.name + '님이 무료 도로를 배치했습니다.');
    if (s.roadBuildLeft > 0 && legalRoadEdges(s, seat).length === 0) s.roadBuildLeft = 0;
    if (s.roadBuildLeft <= 0) { s.roadBuildLeft = 0; s.phase = 'main'; }
    return OK();
  }
  function actSkipRoad(s, seat) {
    if (s.phase !== 'roadBuild') return E('bad_phase');
    if (seat !== s.turn) return E('not_your_turn');
    s.roadBuildLeft = 0;
    s.phase = 'main';
    ev(s, seat, 'road', s.players[seat].name + '님이 남은 무료 도로를 건너뛰었습니다.');
    return OK();
  }
  function actEndTurn(s, seat) {
    if (s.phase !== 'main') return E('bad_phase');
    if (seat !== s.turn) return E('not_your_turn');
    advanceTurn(s);
    ev(s, s.turn, 'turn', s.players[s.turn].name + '님 차례입니다. 주사위를 굴리세요.');
    return OK();
  }
  function dispatch(s, seat, a, rng) {
    switch (a.type) {
      case 'setupSettle': return actSetupSettle(s, seat, a);
      case 'setupRoad': return actSetupRoad(s, seat, a);
      case 'roll': return actRoll(s, seat, a, rng);
      case 'discard': return actDiscard(s, seat, a);
      case 'robber': return actRobber(s, seat, a);
      case 'steal': return actSteal(s, seat, a, rng);
      case 'build': return actBuild(s, seat, a, rng);
      case 'bank': return actBank(s, seat, a);
      case 'offer': return actOffer(s, seat, a);
      case 'respond': return actRespond(s, seat, a);
      case 'playDev': return actPlayDev(s, seat, a, rng);
      case 'placeRoad': return actPlaceRoad(s, seat, a);
      case 'skipRoad': return actSkipRoad(s, seat);
      case 'endTurn': return actEndTurn(s, seat);
      default: return E('unknown_action');
    }
  }
  function applyAction(state, seat, action, rng) {
    rng = makeRng(rng);
    if (!state || typeof state !== 'object') return { ok: false, error: 'no_state', state: state };
    if (state.over === true || state.phase === 'over') return { ok: false, error: 'over', state: state };
    if (!action || typeof action !== 'object') return { ok: false, error: 'bad_action', state: state };
    if (!isInt(seat) || seat < 0 || seat >= (state.n || MINP)) return { ok: false, error: 'bad_seat', state: state };
    var s = clone(state);
    if (!Array.isArray(s.discardNeed)) s.discardNeed = fill(s.n, 0);
    if (!Array.isArray(s.discardQueue)) s.discardQueue = [];
    if (!Array.isArray(s.stealTargets)) s.stealTargets = [];
    var res = dispatch(s, seat, action, rng);
    if (!res.ok) return { ok: false, error: res.error || 'bad_action', state: state };
    s.seq = num(state.seq, 0) + 1;
    finalize(s);
    return { ok: true, state: s };
  }

  /* =====================================================================
     비밀 마스킹 — 타인 손패 자원·미사용 발전 카드 종류·덱 완전 가림(총 장수만)
     ===================================================================== */
  function projectForPlayer(state, seat) {
    var s = clone(state);
    s.deckCount = Array.isArray(state.deck) ? state.deck.length : 0;
    s.deck = [];
    var i, r;
    for (i = 0; i < s.players.length; i++) {
      var p = s.players[i];
      var ht = 0;
      for (r = 0; r < 5; r++) ht += num(p.hand[r], 0);
      p.handCount = ht;
      p.devCount = num(p.devs.knight, 0) + num(p.devs.vp, 0) + num(p.devs.road, 0) + num(p.devs.year, 0) + num(p.devs.mono, 0);
      if (i !== seat) {
        p.hand = [];
        p.devs = { knight: 0, vp: 0, road: 0, year: 0, mono: 0 };
        p.devsHidden = true;
      } else {
        p.devsHidden = false;
      }
    }
    var pub = [];
    for (i = 0; i < s.players.length; i++) pub.push(publicVp(state, i));
    s.pubScores = pub;
    return s;
  }

  /* =====================================================================
     RTDB normalize — null·빈배열·빈객체 삭제/희소배열 복구 후 정규 상태와 동일
     ===================================================================== */
  function normalize(state) {
    var s0 = (state && typeof state === 'object') ? state : {};
    var n = clampInt(s0.n, MINP, MAXP, MINP);
    var mode = s0.gameMode === 'classic' ? 'classic' : 'speed';
    var target = clampInt(s0.target, 5, 20, mode === 'classic' ? GOAL_CLASSIC : GOAL_SPEED);
    var i, r, h;

    var players0 = toArr(s0.players), players = [];
    for (i = 0; i < n; i++) {
      var p0 = (players0[i] && typeof players0[i] === 'object') ? players0[i] : {};
      var handA = toArr(p0.hand), hand = [];
      for (r = 0; r < 5; r++) hand.push(Math.max(0, clampInt(handA[r], 0, 999, 0)));
      var d0 = (p0.devs && typeof p0.devs === 'object') ? p0.devs : {};
      var devs = {};
      for (var di = 0; di < DEV_KINDS.length; di++) devs[DEV_KINDS[di]] = Math.max(0, clampInt(d0[DEV_KINDS[di]], 0, 99, 0));
      var sa = toArr(p0.settles), sArr = [];
      for (h = 0; h < sa.length; h++) sArr.push(clampInt(sa[h], 0, GEO.V - 1, 0));
      var ca = toArr(p0.cities), cArr = [];
      for (h = 0; h < ca.length; h++) cArr.push(clampInt(ca[h], 0, GEO.V - 1, 0));
      var ra = toArr(p0.roads), rArr = [];
      for (h = 0; h < ra.length; h++) rArr.push(clampInt(ra[h], 0, GEO.E - 1, 0));
      players.push({
        name: str(p0.name, '플레이어' + (i + 1), 16), bot: !!p0.bot,
        hand: hand, devs: devs, settles: sArr, cities: cArr, roads: rArr
      });
    }

    var b0 = (s0.board && typeof s0.board === 'object') ? s0.board : {};
    var terrain = intArr(b0.terrain, GEO.HC, 0, 5, 0);
    var numbers = intArr(b0.numbers, GEO.HC, 0, 12, 0);
    var ha = toArr(b0.harbors), harbors = [];
    for (i = 0; i < ha.length; i++) {
      var hh = (ha[i] && typeof ha[i] === 'object') ? ha[i] : {};
      var ty = hh.type;
      if (ty !== 'any') ty = clampInt(ty, 0, 4, 0);
      harbors.push({
        e: clampInt(hh.e, 0, GEO.E - 1, 0),
        v0: clampInt(hh.v0, 0, GEO.V - 1, 0),
        v1: clampInt(hh.v1, 0, GEO.V - 1, 0),
        type: ty, ratio: ty === 'any' ? 3 : 2
      });
    }
    var board = { terrain: terrain, numbers: numbers, harbors: harbors };

    var dkA = toArr(s0.deck), deck = [];
    for (i = 0; i < dkA.length; i++) {
      var c = dkA[i];
      deck.push(DEV_KINDS.indexOf(c) >= 0 ? c : 'knight');
    }

    var phase = PHASES.indexOf(s0.phase) >= 0 ? s0.phase : 'roll';
    var turn = clampInt(s0.turn, 0, n - 1, 0);
    var round = Math.max(0, num(s0.round, 0));
    var setupIdx = clampInt(s0.setupIdx, 0, 2 * n, 0);
    var setupVertex = clampInt(s0.setupVertex, -1, GEO.V - 1, -1);
    var lr = intArr(s0.lastRoll, 2, 0, 6, 0);
    var discA = toArr(s0.discardQueue), discardQueue = [];
    for (i = 0; i < discA.length; i++) { var dq = clampInt(discA[i], -1, n - 1, -1); if (dq >= 0) discardQueue.push(dq); }
    var discardNeed = intArr(s0.discardNeed, n, 0, 999, 0);
    var discardPos = clampInt(s0.discardPos, 0, discardQueue.length, 0);
    var stA = toArr(s0.stealTargets), stealTargets = [];
    for (i = 0; i < stA.length; i++) { var stt = clampInt(stA[i], -1, n - 1, -1); if (stt >= 0) stealTargets.push(stt); }
    var over = s0.over === true;
    var winner = clampInt(s0.winner, -1, n - 1, -1);
    var tied = s0.tied === true;
    var fs = [];
    if (over) {
      var fa = toArr(s0.finalScores);
      for (i = 0; i < n; i++) fs.push(Math.max(0, clampInt(fa[i], 0, 99, 0)));
    }
    var le0 = (s0.lastEvent && typeof s0.lastEvent === 'object') ? s0.lastEvent : {};
    var lastEvent = {
      type: str(le0.type, '', 24), seat: clampInt(le0.seat, -1, n - 1, -1), msg: str(le0.msg, '', 400)
    };

    return {
      v: VERSION, key: KEY, gameMode: mode, n: n, target: target,
      players: players, board: board,
      robber: clampInt(s0.robber, 0, GEO.HC - 1, 0),
      deck: deck,
      phase: phase, turn: turn, round: round,
      setupIdx: setupIdx, setupVertex: setupVertex,
      lastRoll: lr,
      discardQueue: discardQueue, discardNeed: discardNeed, discardPos: discardPos,
      stealTargets: stealTargets,
      tradeActive: s0.tradeActive === true,
      tradeFrom: clampInt(s0.tradeFrom, -1, n - 1, -1),
      tradeTo: clampInt(s0.tradeTo, -1, n - 1, -1),
      tradeGive: clampInt(s0.tradeGive, -1, 4, -1),
      tradeWant: clampInt(s0.tradeWant, -1, 4, -1),
      offeredThisTurn: s0.offeredThisTurn === true,
      devPlayed: s0.devPlayed === true,
      boughtDev: s0.boughtDev === true,
      roadBuildLeft: clampInt(s0.roadBuildLeft, 0, 2, 0),
      knights: intArr(s0.knights, n, 0, 99, 0),
      longestRoad: clampInt(s0.longestRoad, -1, n - 1, -1),
      largestArmy: clampInt(s0.largestArmy, -1, n - 1, -1),
      over: over, winner: winner, tied: tied, finalScores: fs,
      lastEvent: lastEvent,
      seq: Math.max(0, num(s0.seq, 0))
    };
  }

  /* =====================================================================
     봇 AI
     ===================================================================== */
  var RES_WEIGHT = [1.0, 1.05, 1.1, 1.15, 1.2];
  function spotScore(s, v, seat) {
    var sc = 0, seen = {}, vh = GEO.vertexHexes[v];
    for (var i = 0; i < vh.length; i++) {
      var h = vh[i], nm = s.board.numbers[h];
      if (!nm) continue;
      var w = PIP[nm];
      if (s.robber === h) w *= 0.4;
      sc += w;
      var r = TERR_RES[s.board.terrain[h]];
      if (r >= 0 && !seen[r]) { seen[r] = 1; sc += 0.6; }
    }
    return sc;
  }
  function canDistanceFree(s, v) {
    if (buildingAt(s, v)) return false;
    var nb = GEO.vertexNbrs[v];
    for (var i = 0; i < nb.length; i++) if (buildingAt(s, nb[i])) return false;
    return true;
  }
  function hasLegalSettle(s, seat) {
    for (var v = 0; v < GEO.V; v++) if (canSettleAt(s, seat, v, false)) return true;
    return false;
  }
  function botSetupSettle(s, seat, rng, legalOnly) {
    var best = -1, bestV = -Infinity;
    for (var v = 0; v < GEO.V; v++) {
      if (!canSettleAt(s, seat, v, !legalOnly)) continue;
      var sc = spotScore(s, v, seat) + rng() * 0.01;
      if (sc > bestV) { bestV = sc; best = v; }
    }
    return best;
  }
  function botSetupRoad(s, seat, rng) {
    var v0 = s.setupVertex, list = GEO.vertexEdges[v0], best = -1, bestV = -Infinity;
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (!canRoadAt(s, seat, e, true)) continue;
      var uv = GEO.edges[e], y = uv[0] === v0 ? uv[1] : uv[0];
      var sc = 0;
      if (canDistanceFree(s, y)) sc = Math.max(sc, spotScore(s, y, seat));
      var nb = GEO.vertexNbrs[y];
      for (var j = 0; j < nb.length; j++) if (canDistanceFree(s, nb[j])) sc = Math.max(sc, spotScore(s, nb[j], seat) * 0.9);
      sc += rng() * 0.01;
      if (sc > bestV) { bestV = sc; best = e; }
    }
    return best;
  }
  function costMissing(hand, cost) {
    var t = 0;
    for (var r = 0; r < 5; r++) if (hand[r] < cost[r]) t += cost[r] - hand[r];
    return t;
  }
  function botGoal(s, seat) {
    var p = s.players[seat], h = p.hand, opts = [];
    if (p.settles.length < 5 && hasLegalSettle(s, seat)) opts.push(SETTLE_COST);
    if (p.settles.length > 0 && p.cities.length < 4) opts.push(CITY_COST);
    if (s.deck.length > 0) opts.push(DEV_COST);
    if (!opts.length) opts.push(p.roads.length < 15 ? ROAD_COST : DEV_COST);
    var best = opts[0], bm = costMissing(h, best);
    for (var i = 1; i < opts.length; i++) {
      var m = costMissing(h, opts[i]);
      if (m < bm) { bm = m; best = opts[i]; }
    }
    return best;
  }
  function botRobberHex(s, seat, rng) {
    var best = -1, bestV = -Infinity;
    for (var h = 0; h < GEO.HC; h++) {
      if (h === s.robber) continue;
      var sc = 0, nm = s.board.numbers[h];
      if (nm) {
        var pip = PIP[nm];
        for (var i = 0; i < s.n; i++) {
          var p = s.players[i], cnt = 0, k;
          for (k = 0; k < p.settles.length; k++) if (GEO.vertexHexes[p.settles[k]].indexOf(h) >= 0) cnt += 1;
          for (k = 0; k < p.cities.length; k++) if (GEO.vertexHexes[p.cities[k]].indexOf(h) >= 0) cnt += 2;
          if (cnt) sc += (i === seat ? -2.0 : 1.0) * cnt * pip;
        }
      } else sc = 0.02;
      sc += rng() * 0.05;
      if (sc > bestV) { bestV = sc; best = h; }
    }
    return best;
  }
  function botStealTarget(s, seat, hex, rng) {
    var cands = eligibleStealTargets(s, seat, hex);
    if (!cands.length) return -1;
    var best = cands[0], bt = -1;
    for (var i = 0; i < cands.length; i++) {
      var t = handTotalOf(s.players[cands[i]]) + rng() * 0.01;
      if (t > bt) { bt = t; best = cands[i]; }
    }
    return best;
  }
  function robberOnOwnHex(s, seat) {
    var p = s.players[seat], k;
    for (k = 0; k < p.settles.length; k++) if (GEO.vertexHexes[p.settles[k]].indexOf(s.robber) >= 0) return true;
    for (k = 0; k < p.cities.length; k++) if (GEO.vertexHexes[p.cities[k]].indexOf(s.robber) >= 0) return true;
    return false;
  }
  function botYearPicks(s, seat) {
    var p = s.players[seat], h = p.hand, goal = botGoal(s, seat);
    var defs = [];
    for (var r = 0; r < 5; r++) defs.push({ r: r, d: Math.max(0, goal[r] - h[r]) });
    defs.sort(function (a, b) { return (b.d - a.d) || (a.r - b.r); });
    var first = defs[0].d > 0 ? defs[0].r : (h.indexOf(Math.min.apply(null, h)) >= 0 ? h.indexOf(Math.min.apply(null, h)) : 0);
    var second = first;
    if (defs[0].d <= 1) {
      for (var i = 1; i < defs.length; i++) if (defs[i].r !== first && (defs[i].d > 0 || defs[i].r === 3 || defs[i].r === 4)) { second = defs[i].r; break; }
      if (second === first) second = first === 4 ? 3 : 4;
    }
    return [first, second];
  }
  function botMonoRes(s, seat) {
    var p = s.players[seat], h = p.hand, goal = botGoal(s, seat);
    var best = 0, bv = -Infinity;
    for (var r = 0; r < 5; r++) {
      var v = (goal[r] - h[r]) * 2 - h[r];
      if (v > bv) { bv = v; best = r; }
    }
    return best;
  }
  function botBankTrade(s, seat) {
    var p = s.players[seat], h = p.hand, goal = botGoal(s, seat);
    var ratios = harborRatios(s, seat);
    var needRes = -1, maxDef = 0, r;
    for (r = 0; r < 5; r++) {
      var d = goal[r] - h[r];
      if (d > maxDef) { maxDef = d; needRes = r; }
    }
    if (needRes < 0) return null;
    var give = -1, bestSur = 0;
    for (r = 0; r < 5; r++) {
      if (r === needRes) continue;
      var ratio = ratios[r];
      if (h[r] >= ratio) {
        var sur = h[r] - goal[r];
        if (sur > bestSur || (sur === bestSur && h[r] > h[give])) { bestSur = sur; give = r; }
      }
    }
    if (give < 0) return null;
    return { type: 'bank', give: give, get: needRes };
  }
  function roadEdgeScore(s, seat, e) {
    var uv = GEO.edges[e], best = 0;
    for (var k = 0; k < 2; k++) {
      var y = k === 0 ? uv[0] : uv[1];
      var nb = GEO.vertexNbrs[y];
      if (canDistanceFree(s, y)) best = Math.max(best, spotScore(s, y, seat));
      for (var j = 0; j < nb.length; j++) if (canDistanceFree(s, nb[j])) best = Math.max(best, spotScore(s, nb[j], seat) * 0.85);
    }
    return best;
  }
  function botRoadEdge(s, seat, rng) {
    var list = legalRoadEdges(s, seat), best = -1, bestV = 1.0;
    for (var i = 0; i < list.length; i++) {
      var sc = roadEdgeScore(s, seat, list[i]) + rng() * 0.01;
      if (sc > bestV) { bestV = sc; best = list[i]; }
    }
    return best;
  }
  function botOffer(s, seat, rng) {
    var p = s.players[seat], h = p.hand, goal = botGoal(s, seat), r;
    var give = -1;
    for (r = 0; r < 5; r++) {
      if (h[r] >= 3 && h[r] - goal[r] >= 2 && (give < 0 || h[r] > h[give])) give = r;
    }
    if (give < 0) return null;
    var want = -1;
    for (r = 0; r < 5; r++) {
      if (r === give) continue;
      var d = goal[r] - h[r];
      if (d > 0 && (want < 0 || d > goal[want] - h[want])) want = r;
    }
    if (want < 0) return null;
    if (rng() > 0.55) return null;
    var cands = [];
    for (var i = 0; i < s.n; i++) if (i !== seat && handTotalOf(s.players[i]) >= 1) cands.push(i);
    if (!cands.length) return null;
    var to = cands[pickIdx(rng, cands.length)];
    return { type: 'offer', to: to, give: give, want: want };
  }
  function botRespond(s) {
    var h = s.players[s.tradeTo].hand;
    var give = s.tradeGive, want = s.tradeWant; /* 제안자: give 를 주고 want 를 받는다 → 수신자는 want 를 주고 give 를 받는다 */
    var accept = (h[want] >= 2) && (h[give] === 0 || h[want] >= 3);
    return { type: 'respond', accept: accept };
  }
  function botDiscard(s, seat) {
    var h = s.players[seat].hand.slice(), need = s.discardNeed[seat];
    var cards = [0, 0, 0, 0, 0];
    for (var k = 0; k < need; k++) {
      var pick = -1;
      for (var r = 0; r < 5; r++) {
        if (h[r] <= 0) continue;
        if (pick < 0 || h[r] > h[pick] || (h[r] === h[pick] && RES_WEIGHT[r] < RES_WEIGHT[pick])) pick = r;
      }
      if (pick < 0) break;
      h[pick] -= 1; cards[pick] += 1;
    }
    return { type: 'discard', cards: cards };
  }
  function botMain(s, seat, rng) {
    var p = s.players[seat], h = p.hand, i;

    /* 1. 도시 업그레이드(가장 좋은 정착지부터) */
    if (afford(h, CITY_COST) && p.settles.length > 0 && p.cities.length < 4) {
      var bv = -1, bs = -Infinity;
      for (i = 0; i < p.settles.length; i++) {
        var sv = p.settles[i], sc = spotScore(s, sv, seat);
        if (sc > bs) { bs = sc; bv = sv; }
      }
      if (bv >= 0) return { type: 'build', kind: 'city', v: bv };
    }
    /* 2. 정착지 */
    if (afford(h, SETTLE_COST) && p.settles.length < 5) {
      var cv = botSetupSettle(s, seat, rng, true);
      if (cv >= 0) return { type: 'build', kind: 'settle', v: cv };
    }
    /* 3. 발전 카드 사용(한 턴 1장, 구매한 턴 불가) */
    if (!s.devPlayed && !s.boughtDev) {
      if (p.devs.knight > 0) {
        var rob = botRobberHex(s, seat, rng);
        var targets = eligibleStealTargets(s, seat, rob);
        if (rob >= 0 && (robberOnOwnHex(s, seat) || targets.length > 0 || s.knights[seat] >= 2)) {
          var tg = botStealTarget(s, seat, rob, rng);
          return { type: 'playDev', card: 'knight', hex: rob, target: tg };
        }
      }
      if (p.devs.road > 0 && p.roads.length < 15 && legalRoadEdges(s, seat).length > 0) {
        return { type: 'playDev', card: 'road' };
      }
      if (p.devs.year > 0) {
        return { type: 'playDev', card: 'year', picks: botYearPicks(s, seat) };
      }
      if (p.devs.mono > 0) {
        return { type: 'playDev', card: 'mono', res: botMonoRes(s, seat) };
      }
    }
    /* 4. 발전 카드 구매 */
    var devInHand = p.devs.knight + p.devs.vp + p.devs.road + p.devs.year + p.devs.mono;
    if (s.deck.length > 0 && afford(h, DEV_COST) && devInHand < 3) {
      return { type: 'build', kind: 'dev' };
    }
    /* 5. 은행·항구 교환 */
    var bt = botBankTrade(s, seat);
    if (bt) return bt;
    /* 6. 도로 건설(정착지 자리가 없거나 목재/벽돌이 남을 때) */
    if (afford(h, ROAD_COST) && p.roads.length < 15 && (!hasLegalSettle(s, seat) || h[0] >= 2 || h[1] >= 2)) {
      var re = botRoadEdge(s, seat, rng);
      if (re >= 0) return { type: 'build', kind: 'road', e: re };
    }
    /* 7. 플레이어 간 1:1 거래 제안 */
    if (!s.offeredThisTurn) {
      var off = botOffer(s, seat, rng);
      if (off) return off;
    }
    return { type: 'endTurn' };
  }
  function nextBotAction(state, seat, rng) {
    rng = makeRng(rng);
    if (!state || typeof state !== 'object') return null;
    if (state.over === true || state.phase === 'over') return null;
    var ph = state.phase;
    if (seat < 0 || seat >= state.n) return null;
    if (ph === 'setupSettle') {
      if (seat !== state.turn) return null;
      var v = botSetupSettle(state, seat, rng, false);
      return v >= 0 ? { type: 'setupSettle', v: v } : null;
    }
    if (ph === 'setupRoad') {
      if (seat !== state.turn) return null;
      var e = botSetupRoad(state, seat, rng);
      return e >= 0 ? { type: 'setupRoad', e: e } : null;
    }
    if (ph === 'roll') return seat === state.turn ? { type: 'roll' } : null;
    if (ph === 'discard') {
      if (state.discardPos >= state.discardQueue.length) return null;
      if (seat !== state.discardQueue[state.discardPos]) return null;
      return botDiscard(state, seat);
    }
    if (ph === 'robber') {
      if (seat !== state.turn) return null;
      var hex = botRobberHex(state, seat, rng);
      return hex >= 0 ? { type: 'robber', hex: hex } : null;
    }
    if (ph === 'steal') {
      if (seat !== state.turn) return null;
      var list = state.stealTargets;
      if (!list || !list.length) return null;
      var bestT = list[0], btv = -Infinity;
      for (var si = 0; si < list.length; si++) {
        var tv = handTotalOf(state.players[list[si]]) + rng() * 0.01;
        if (tv > btv) { btv = tv; bestT = list[si]; }
      }
      return { type: 'steal', seat: bestT };
    }
    if (ph === 'trade') {
      if (seat !== state.tradeTo) return null;
      return botRespond(state);
    }
    if (ph === 'roadBuild') {
      if (seat !== state.turn) return null;
      if (state.roadBuildLeft <= 0) return { type: 'skipRoad' };
      var le = legalRoadEdges(state, seat);
      if (!le.length) return { type: 'skipRoad' };
      var best = le[0], bv = -Infinity;
      for (var i = 0; i < le.length; i++) {
        var sc = roadEdgeScore(state, seat, le[i]) + rng() * 0.01;
        if (sc > bv) { bv = sc; best = le[i]; }
      }
      return { type: 'placeRoad', e: best };
    }
    if (ph === 'main') {
      if (seat !== state.turn) return null;
      return botMain(state, seat, rng);
    }
    return null;
  }

  /* =====================================================================
     플러그인 조립
     ===================================================================== */
  var meta = {
    key: KEY,
    name: '🏝️ 섬의 개척자',
    emoji: '🏝️',
    genre: 'engine',
    genreName: '헥스 개척·교역',
    min: MINP, max: MAXP, minP: MINP, maxP: MAXP,
    bots: true, botTarget: 4, minutes: 45, isNew: true,
    desc: '19칸 헥스 섬에서 자원을 캐고 도로·정착지·도시를 세워 최고 점수를 노리는 정통 개척 보드게임',
    intro: '19개 헥스(숲·목초지·밀밭·언덕·산·사막)로 이루어진 섬에 정착지와 도로를 배치하며 시작해요. 매 턴 주사위를 굴려 인접한 땅의 자원을 얻고, 도로·정착지·도시·발전 카드를 건설하고 은행·항구·다른 플레이어와 자원을 맞바꿔요. 주사위 7이 나오면 도둑이 움직여 자원을 훔치고, 카드가 8장 이상이면 절반을 버려야 해요. 최장 도로(5칸 이상, +2점)와 최강 기사단(기사 3장 이상, +2점) 보너스까지 합쳐 목표 점수(⚡스피드 7점 / 👑클래식 10점)를 먼저 달성하면 승리!',
    tags: ['헥스', '개척', '자원', '교역', '주사위', '건설', '도둑', '최장도로', '기사단', '3~4인', 'catan', '섬의개척자'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '목표 7점 · 초기 자원 넉넉(나무2·벽돌2·양1·밀1·철1 추가)' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '목표 10점 · 정통 초기 배치(두 번째 정착지 인접 자원만)' }
    }
  };

  var PLUGIN = {
    meta: meta,
    modes: meta.modes,
    createState: createState,
    applyAction: applyAction,
    projectForPlayer: projectForPlayer,
    normalize: normalize,
    nextBotAction: nextBotAction,
    renderView: function (state, seat) {
      var view = projectForPlayer(state, seat);
      return {
        key: KEY, name: meta.name, emoji: meta.emoji,
        phase: state && state.phase,
        over: !!(state && (state.over === true || state.phase === 'over')),
        viewer: (typeof seat === 'number') ? seat : -1,
        message: (state && state.lastEvent && state.lastEvent.msg) ? state.lastEvent.msg : '',
        target: state && state.target,
        pubScores: view.pubScores || [],
        view: view
      };
    },
    onAction: function (state, seat, action) {
      return applyAction(state, seat, action, function () { return 0.5; });
    }
  };

  var HELP = {
    GEO: GEO, PIP: PIP, RES: RES, RES_KO: RES_KO, TERR_RES: TERR_RES, TERR_KO: TERR_KO,
    ROAD_COST: ROAD_COST, SETTLE_COST: SETTLE_COST, CITY_COST: CITY_COST, DEV_COST: DEV_COST,
    SPEED_BONUS: SPEED_BONUS, DEV_KINDS: DEV_KINDS, DEV_DECK_COUNTS: DEV_DECK_COUNTS,
    GOAL_SPEED: GOAL_SPEED, GOAL_CLASSIC: GOAL_CLASSIC,
    longestRoadLen: longestRoadLen, canSettleAt: canSettleAt, canRoadAt: canRoadAt,
    harborRatios: harborRatios, totalVp: totalVp, publicVp: publicVp, afford: afford,
    buildingAt: buildingAt, roadOwnerAt: roadOwnerAt, eligibleStealTargets: eligibleStealTargets,
    setupSeatFor: setupSeatFor, genBoard: genBoard, hotOk: hotOk, legalRoadEdges: legalRoadEdges
  };

  var PACK = {
    VERSION: VERSION,
    keys: [KEY],
    games: { catan: PLUGIN },
    catan: PLUGIN,
    meta: meta,
    modes: meta.modes,
    data: {
      RES: RES, RES_KO: RES_KO, TERR_KO: TERR_KO, TERR_RES: TERR_RES, PIP: PIP,
      ROAD_COST: ROAD_COST, SETTLE_COST: SETTLE_COST, CITY_COST: CITY_COST, DEV_COST: DEV_COST,
      SPEED_BONUS: SPEED_BONUS, DEV_DECK_COUNTS: DEV_DECK_COUNTS, GOAL_SPEED: GOAL_SPEED, GOAL_CLASSIC: GOAL_CLASSIC
    },
    helpers: HELP
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = PACK;
  root.BH_G18 = PACK;

  /* BH_PLUGINS 가 이미 로드돼 있으면 자동 등록(이미 등록된 key 는 건너뜀) */
  try {
    if (root.BH_PLUGINS && typeof root.BH_PLUGINS.register === 'function') {
      if (!root.BH_PLUGINS.has(KEY)) root.BH_PLUGINS.register(PLUGIN);
    }
  } catch (e) { /* 레지스트리 등록 실패는 모듈 사용을 막지 않는다 */ }
})(typeof window !== 'undefined' ? window : globalThis);
