/* =====================================================================
   GAMES 19 — 🚂 철도 연결 (tickettoride) 독립 플러그인 모듈 (2~5인)

   · 전국 20개 도시(클래식) / 16개 도시(스피드) 연결 그래프 맵
     - 8색 노선 + 회색(아무 색) 노선 + 이중 노선(길이 1~5칸)
     - ⚡ speed: 16도시 · 기차 25개 · 압축 덱(색 10장×8 + 무지개 8 = 88장)
     - 👑 classic: 20도시 · 기차 45개 · 표준 덱(색 13장×8 + 무지개 12 = 116장)
   · 열차 카드: 8색 + 무지개 기관차(와일드) · 앞면 공개 5장 · 덱 · 버린 더미 재활용
     - 1턴에 2장 뽑기 · 앞면 무지개는 1장만(첫 장으로 뽑으면 턴 종료) · 앞면 무지개 3장 이상 자동 리셋
   · 노선 점령: 같은 색(또는 회색은 한 가지 색) + 무지개 혼합 지불 → 길이별 즉시 점수
     (1=1, 2=2, 3=4, 4=7, 5=10, 6=15)
     · 이중 노선: 2~3인은 한쪽만, 4~5인은 양쪽 다 점령 가능
   · 목적지 티켓: 시작 3장 중 최소 2장 보관 · 추가 3장 중 최소 1장 보관
     · BFS로 실제 연결 완료 판정(+점수 / 미완성 −점수)
   · 최장 연속 노선 보너스 (+10점, DFS 정확 계산 · 동률이면 공동 수여)
   · 종료 트리거: 누군가 기차 2개 이하 → 전원 1턴씩 마지막 턴 → 티켓·최장 노선 정산
     · (안전장치) 남은 노선이 하나도 없으면 그 턴 종료 시 정산
   · 비밀 마스킹(projectForPlayer): 타인의 열차 카드 목록·목적지 티켓·뽑은 티켓 후보·덱 완전 가림
     (총 장수만 공개 · 종료 후 results.reveal 로 정산 내역 공개)
   · RTDB normalize · JSON 안전 저장 · 똑똑한 봇 AI

   Standalone module (parallel-safe — does NOT touch engine.js / protocol.js /
   app.js / index.html / catalog.js / modes.js / transport.js / firebase-config.js):
     window.BH_G19   /   Node module.exports
   Plugin contract (BH_PLUGINS 호환, 7개 필수 메서드):
     meta, modes, createState(players, setup, rng), applyAction(state, seat, action, rng),
     projectForPlayer(state, seat), normalize(state), nextBotAction(state, seat, rng),
     renderView(state, seat), onAction(state, seat, action)

   모든 규칙 이름·도시 배치·티켓 값·문구는 이 모듈의 오리지널 창작이며 원작의 고유 문구/일러스트를
   베끼지 않았다. 도시 이름은 실제 한국 지명을 사용했다.
   ===================================================================== */
(function (root) {
  'use strict';

  var VERSION = 1;
  var GAME_KEY = 'tickettoride';

  /* =====================================================================
     공통 유틸
     ===================================================================== */
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function num(v, d) { var n = Number(v); return isFinite(n) ? Math.floor(n) : d; }
  function clampInt(v, lo, hi, d) { var n = num(v, d); if (n < lo) n = lo; if (n > hi) n = hi; return n; }
  function fill(n, v) { var a = []; for (var i = 0; i < n; i++) a.push(v); return a; }
  function isInt(x) { return typeof x === 'number' && isFinite(x) && Math.floor(x) === x; }
  function str(v, d, max) { var s = (v === undefined || v === null) ? d : String(v); if (max && s.length > max) s = s.slice(0, max); return s; }
  function shuffleArr(a, r) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(r() * (i + 1)) % (i + 1);
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function bumpSeq(s) { s.seq = num(s.seq, 0) + 1; }
  function sum(arr) { var t = 0; for (var i = 0; i < arr.length; i++) t += num(arr[i], 0); return t; }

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
  function toDenseNum(x, len, def) {
    var raw = toArr(x), out = fill(len, def);
    for (var i = 0; i < len && i < raw.length; i++) {
      var v = raw[i];
      if (typeof v === 'number' && isFinite(v)) out[i] = Math.floor(v);
    }
    return out;
  }

  /* 인원/이름/봇 파싱 */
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
  function makeRng(rng) {
    if (typeof rng === 'function') return rng;
    var s = ((Date.now() ^ 0x9e3779b9) >>> 0) || 1;
    return function () { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  }
  function badAction(state, err) { return { ok: false, error: err || 'bad_action', state: state }; }
  function okState(s) { return { ok: true, state: s }; }

  /* =====================================================================
     상수 · 색 · 도시 · 노선 데이터
     ===================================================================== */
  var WILD = 8;       /* 무지개 기관차(와일드) */
  var GRAY = 8;       /* 회색 노선 = 아무 한 가지 색 */
  var EMPTY = -1;     /* 빈 슬롯 / 미점령 */
  var COLOR_KEYS = ['red', 'blue', 'green', 'yellow', 'orange', 'purple', 'black', 'white'];
  var COLOR_NAMES = ['빨강', '파랑', '초록', '노랑', '주황', '보라', '검정', '하양', '무지개'];
  var COLOR_EMOJI = ['🔴', '🔵', '🟢', '🟡', '🟠', '🟣', '⚫', '⚪', '🌈'];
  var ROUTE_SCORE = [0, 1, 2, 4, 7, 10, 15];  /* 길이 1~6 → 즉시 점수 */
  var LONGEST_BONUS = 10;
  var FACE_UP_N = 5;
  var MAX_ROUTE_LEN = 6;

  /* 카드 덱 구성 */
  var CARD_SPEC = {
    speed: { perColor: 10, wild: 8 },
    classic: { perColor: 13, wild: 12 }
  };
  var TRAINS = { speed: 25, classic: 45 };

  /* 클래식 20도시 (좌표 0~1000 렌더링용) */
  var CLASSIC_CITIES = [
    { id: 0, name: '서울', x: 370, y: 185 },
    { id: 1, name: '인천', x: 255, y: 235 },
    { id: 2, name: '수원', x: 345, y: 300 },
    { id: 3, name: '춘천', x: 505, y: 130 },
    { id: 4, name: '강릉', x: 655, y: 175 },
    { id: 5, name: '원주', x: 530, y: 235 },
    { id: 6, name: '청주', x: 425, y: 345 },
    { id: 7, name: '대전', x: 400, y: 430 },
    { id: 8, name: '전주', x: 365, y: 520 },
    { id: 9, name: '광주', x: 295, y: 630 },
    { id: 10, name: '목포', x: 215, y: 745 },
    { id: 11, name: '여수', x: 410, y: 755 },
    { id: 12, name: '대구', x: 610, y: 510 },
    { id: 13, name: '안동', x: 625, y: 360 },
    { id: 14, name: '포항', x: 745, y: 465 },
    { id: 15, name: '경주', x: 665, y: 560 },
    { id: 16, name: '울산', x: 770, y: 595 },
    { id: 17, name: '부산', x: 685, y: 715 },
    { id: 18, name: '진주', x: 520, y: 655 },
    { id: 19, name: '거제', x: 605, y: 800 }
  ];

  /* 노선: [a, b, color(0~7색, 8=회색), length, doubleGroup(0=단일)] — 클래식 도시 인덱스 */
  var ROUTE_SPEC = [
    [0, 1, 1, 2, 1], [0, 1, 8, 2, 1],      /* 서울–인천 (이중) */
    [0, 2, 0, 2, 2], [0, 2, 3, 2, 2],      /* 서울–수원 (이중) */
    [1, 2, 8, 2, 0],                        /* 인천–수원 */
    [0, 3, 2, 3, 0],                        /* 서울–춘천 */
    [0, 5, 4, 3, 0],                        /* 서울–원주 */
    [0, 6, 5, 3, 0],                        /* 서울–청주 */
    [3, 4, 6, 2, 0],                        /* 춘천–강릉 */
    [3, 5, 8, 2, 0],                        /* 춘천–원주 */
    [4, 5, 7, 3, 0],                        /* 강릉–원주 */
    [4, 13, 3, 3, 0],                       /* 강릉–안동 */
    [5, 13, 2, 4, 0],                       /* 원주–안동 */
    [5, 6, 4, 2, 0],                        /* 원주–청주 */
    [2, 6, 1, 3, 0],                        /* 수원–청주 */
    [2, 7, 8, 3, 0],                        /* 수원–대전 */
    [6, 7, 8, 1, 0],                        /* 청주–대전 */
    [6, 8, 1, 2, 0],                        /* 청주–전주 */
    [7, 8, 4, 2, 0],                        /* 대전–전주 */
    [7, 12, 2, 4, 3], [7, 12, 7, 4, 3],    /* 대전–대구 (이중) */
    [7, 13, 3, 3, 0],                       /* 대전–안동 */
    [8, 9, 0, 3, 0],                        /* 전주–광주 */
    [8, 11, 5, 4, 0],                       /* 전주–여수 */
    [8, 12, 8, 3, 0],                       /* 전주–대구 */
    [9, 10, 1, 2, 0],                       /* 광주–목포 */
    [9, 11, 6, 3, 0],                       /* 광주–여수 */
    [9, 18, 7, 3, 4], [9, 18, 8, 3, 4],    /* 광주–진주 (이중) */
    [10, 11, 4, 4, 0],                      /* 목포–여수 */
    [11, 18, 3, 2, 0],                      /* 여수–진주 */
    [11, 19, 8, 3, 0],                      /* 여수–거제 */
    [18, 12, 0, 3, 0],                      /* 진주–대구 */
    [18, 17, 4, 3, 0],                      /* 진주–부산 */
    [18, 19, 3, 2, 0],                      /* 진주–거제 */
    [12, 14, 8, 2, 0],                      /* 대구–포항 */
    [12, 15, 1, 2, 5], [12, 15, 4, 2, 5],  /* 대구–경주 (이중) */
    [12, 13, 2, 2, 0],                      /* 대구–안동 */
    [12, 16, 7, 3, 0],                      /* 대구–울산 */
    [12, 17, 0, 4, 6], [12, 17, 3, 4, 6],  /* 대구–부산 (이중) */
    [13, 14, 6, 3, 0],                      /* 안동–포항 */
    [13, 15, 8, 3, 0],                      /* 안동–경주 */
    [14, 15, 0, 1, 7], [14, 15, 1, 1, 7],  /* 포항–경주 (이중) */
    [14, 16, 7, 2, 0],                      /* 포항–울산 */
    [15, 16, 8, 2, 8], [15, 16, 2, 2, 8],  /* 경주–울산 (이중) */
    [15, 17, 5, 3, 0],                      /* 경주–부산 */
    [16, 17, 0, 2, 9], [16, 17, 1, 2, 9],  /* 울산–부산 (이중) */
    [17, 19, 7, 2, 0],                      /* 부산–거제 */
    [4, 14, 4, 4, 0],                       /* 강릉–포항 */
    [0, 4, 5, 5, 0],                        /* 서울–강릉 */
    [0, 7, 6, 4, 0],                        /* 서울–대전 */
    [0, 12, 1, 5, 0]                        /* 서울–대구 */
  ];

  /* 스피드 16도시 = 클래식 도시 부분집합 (인덱스 재부여) */
  var SPEED_CITY_IDS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 17];

  /* 목적지 티켓 도시 쌍 (클래식 도시 인덱스) */
  var CLASSIC_TICKET_PAIRS = [
    [0, 1], [0, 4], [0, 9], [0, 10], [0, 11], [0, 14], [0, 16], [0, 17], [0, 19],
    [1, 12], [1, 17], [1, 9],
    [2, 4], [2, 11], [2, 17],
    [3, 9], [3, 17], [3, 10],
    [4, 9], [4, 17], [4, 10],
    [5, 17], [5, 11],
    [6, 17], [6, 11],
    [7, 16], [7, 4], [7, 19],
    [8, 17], [8, 14], [8, 10],
    [9, 16], [9, 14], [9, 19],
    [10, 16], [10, 17],
    [11, 17],
    [12, 10], [12, 13],
    [13, 1], [13, 9],
    [14, 2], [15, 9], [16, 8], [19, 6]
  ];

  /* 목적지 티켓 도시 쌍 (스피드 도시 인덱스 0~15) */
  var SPEED_TICKET_PAIRS = [
    [0, 15], [0, 9], [0, 14], [0, 11], [0, 10], [0, 13], [0, 4],
    [1, 12], [1, 15], [1, 9],
    [2, 4], [2, 11], [2, 15],
    [3, 9], [3, 10], [3, 15],
    [4, 9], [4, 15],
    [5, 15], [5, 11],
    [6, 15], [6, 11],
    [7, 14], [7, 4],
    [8, 15], [8, 13],
    [9, 14], [9, 13],
    [10, 14], [10, 15],
    [11, 15],
    [12, 10], [12, 4],
    [13, 2],
    [14, 8]
  ];

  /* 거리(칸 합) → 티켓 점수 표 (노선 점수와 균형을 맞춘 자체 표) */
  var TICKET_PTS = [0, 1, 2, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 26, 29, 32, 35, 38, 41, 44];
  function ticketPoints(dist) {
    var d = Math.floor(Number(dist));
    if (!isFinite(d) || d <= 0) return 0;
    if (d < TICKET_PTS.length) return TICKET_PTS[d];
    return 44 + (d - 20) * 4;
  }

  /* =====================================================================
     맵 빌드 (클래식·스피드)
     ===================================================================== */
  function finalizeMap(map) {
    /* 이중 노선 파트너 연결 */
    var groups = {};
    var i;
    for (i = 0; i < map.routes.length; i++) {
      var r = map.routes[i];
      r.i = i;
      r.partner = -1;
      if (r.group > 0) {
        if (!groups[r.group]) groups[r.group] = [];
        groups[r.group].push(i);
      }
    }
    for (var g in groups) {
      if (!Object.prototype.hasOwnProperty.call(groups, g)) continue;
      var mem = groups[g];
      if (mem.length === 2) {
        map.routes[mem[0]].partner = mem[1];
        map.routes[mem[1]].partner = mem[0];
      }
    }
    /* 인접 리스트 (시티 → 노선 인덱스) */
    map.cityRoutes = [];
    for (i = 0; i < map.cities.length; i++) map.cityRoutes.push([]);
    for (i = 0; i < map.routes.length; i++) {
      map.cityRoutes[map.routes[i].a].push(i);
      map.cityRoutes[map.routes[i].b].push(i);
    }
    map.routeCount = map.routes.length;
    map.cityCount = map.cities.length;
    map.totalLen = 0;
    for (i = 0; i < map.routes.length; i++) map.totalLen += map.routes[i].len;
    return map;
  }

  function buildMaps() {
    var classic = { mode: 'classic', trains: TRAINS.classic, cities: [], routes: [] };
    var i;
    for (i = 0; i < CLASSIC_CITIES.length; i++) {
      var c = CLASSIC_CITIES[i];
      classic.cities.push({ id: i, name: c.name, x: c.x, y: c.y });
    }
    for (i = 0; i < ROUTE_SPEC.length; i++) {
      var sp = ROUTE_SPEC[i];
      classic.routes.push({ a: sp[0], b: sp[1], color: sp[2], len: sp[3], group: sp[4] });
    }
    finalizeMap(classic);

    /* 스피드: 부분집합 도시만, 양 끝이 모두 포함된 노선만 */
    var idMap = {};
    var speed = { mode: 'speed', trains: TRAINS.speed, cities: [], routes: [] };
    for (i = 0; i < SPEED_CITY_IDS.length; i++) {
      var cid = SPEED_CITY_IDS[i];
      idMap[cid] = i;
      var cc = CLASSIC_CITIES[cid];
      speed.cities.push({ id: i, name: cc.name, x: cc.x, y: cc.y });
    }
    for (i = 0; i < ROUTE_SPEC.length; i++) {
      var s2 = ROUTE_SPEC[i];
      if (idMap[s2[0]] === undefined || idMap[s2[1]] === undefined) continue;
      speed.routes.push({ a: idMap[s2[0]], b: idMap[s2[1]], color: s2[2], len: s2[3], group: s2[4] });
    }
    finalizeMap(speed);
    return { speed: speed, classic: classic };
  }

  var MAPS = buildMaps();

  /* 최단 거리(칸 합) 다익스트라 — 티켓 점수 산출용 */
  function shortestDist(map, src, dst) {
    var n = map.cities.length;
    var dist = fill(n, Infinity), done = fill(n, false);
    dist[src] = 0;
    for (var it = 0; it < n; it++) {
      var u = -1, best = Infinity;
      for (var v = 0; v < n; v++) if (!done[v] && dist[v] < best) { best = dist[v]; u = v; }
      if (u < 0) break;
      done[u] = true;
      var list = map.cityRoutes[u];
      for (var k = 0; k < list.length; k++) {
        var r = map.routes[list[k]];
        var to = (r.a === u) ? r.b : r.a;
        if (dist[u] + r.len < dist[to]) dist[to] = dist[u] + r.len;
      }
    }
    return dist[dst];
  }

  function buildTicketDefs(map, pairs) {
    var out = [];
    for (var i = 0; i < pairs.length; i++) {
      var a = pairs[i][0], b = pairs[i][1];
      if (a < 0 || b < 0 || a >= map.cities.length || b >= map.cities.length || a === b) continue;
      var d = shortestDist(map, a, b);
      if (!isFinite(d)) continue;
      out.push({ id: out.length, a: a, b: b, pts: ticketPoints(d), dist: d });
    }
    return out;
  }

  var TICKET_DEFS = {
    speed: buildTicketDefs(MAPS.speed, SPEED_TICKET_PAIRS),
    classic: buildTicketDefs(MAPS.classic, CLASSIC_TICKET_PAIRS)
  };

  /* =====================================================================
     그래프 판정 헬퍼 (BFS 연결 · DFS 최장 연속 노선)
     ===================================================================== */
  function buildAdj(claims, map, seat) {
    var n = map.cities.length;
    var adj = [];
    for (var i = 0; i < n; i++) adj.push([]);
    for (var r = 0; r < map.routes.length; r++) {
      if (claims[r] === seat) {
        var rt = map.routes[r];
        adj[rt.a].push(rt.b);
        adj[rt.b].push(rt.a);
      }
    }
    return adj;
  }

  function bfsReach(adj, a, b) {
    if (a === b) return true;
    var seen = {};
    var q = [a];
    seen[a] = 1;
    while (q.length) {
      var v = q.shift();
      var nb = adj[v] || [];
      for (var i = 0; i < nb.length; i++) {
        var u = nb[i];
        if (seen[u]) continue;
        if (u === b) return true;
        seen[u] = 1;
        q.push(u);
      }
    }
    return false;
  }

  /* 최장 연속 노선 (가중 DFS · 도시 재방문 금지 · 메모 (v, 방문비트마스크)) */
  function longestRoute(claims, map, seat) {
    var n = map.cities.length;
    var adj = [];
    for (var i = 0; i < n; i++) adj.push([]);
    var edgeCount = 0;
    for (var r = 0; r < map.routes.length; r++) {
      if (claims[r] === seat) {
        var rt = map.routes[r];
        adj[rt.a].push([rt.b, rt.len]);
        adj[rt.b].push([rt.a, rt.len]);
        edgeCount++;
      }
    }
    if (!edgeCount) return 0;
    var memo = {};
    function dfs(v, mask) {
      var key = mask * 32 + v;
      var hit = memo[key];
      if (hit !== undefined) return hit;
      var best = 0;
      var list = adj[v];
      for (var k = 0; k < list.length; k++) {
        var u = list[k][0], w = list[k][1];
        if (mask & (1 << u)) continue;
        var val = w + dfs(u, mask | (1 << u));
        if (val > best) best = val;
      }
      memo[key] = best;
      return best;
    }
    var out = 0;
    for (var v2 = 0; v2 < n; v2++) {
      if (!adj[v2].length) continue;
      var val2 = dfs(v2, 1 << v2);
      if (val2 > out) out = val2;
    }
    return out;
  }

  /* =====================================================================
     노선 점령 가능 여부 · 카드 뽑기 도우미
     ===================================================================== */
  function routeAvailable(state, ri) {
    var map = MAPS[state.gameMode] || MAPS.speed;
    if (!isInt(ri) || ri < 0 || ri >= map.routes.length) return false;
    if (state.claims[ri] >= 0) return false;
    var r = map.routes[ri];
    if (r.partner >= 0 && state.n <= 3 && state.claims[r.partner] >= 0) return false;
    return true;
  }
  function anyRouteClaimable(state) {
    var map = MAPS[state.gameMode] || MAPS.speed;
    for (var i = 0; i < map.routes.length; i++) {
      if (routeAvailable(state, i)) return true;
    }
    return false;
  }
  /* 남은 노선 중 어느 누구의 남은 기차로도 점령할 수 있는 노선이 있는가 (교착 안전장치) */
  function anyRouteReachable(state) {
    var map = MAPS[state.gameMode] || MAPS.speed;
    var i, p;
    for (i = 0; i < map.routes.length; i++) {
      if (!routeAvailable(state, i)) continue;
      var len = map.routes[i].len;
      for (p = 0; p < state.n; p++) if (state.players[p].trains >= len) return true;
    }
    return false;
  }
  /* 판에 남은 열차 카드가 한 장이라도 있는가 (덱·버림·앞면) */
  function cardsOnTable(state) {
    var n = state.deck.length + state.discard.length;
    for (var i = 0; i < state.faceUp.length; i++) if (state.faceUp[i] >= 0) n++;
    return n;
  }
  function countWild(faceUp) {
    var c = 0;
    for (var i = 0; i < faceUp.length; i++) if (faceUp[i] === WILD) c++;
    return c;
  }
  function reshuffleDiscard(s, rng) {
    if (!s.discard.length) return false;
    var d = s.discard.slice();
    shuffleArr(d, rng);
    s.deck = d.concat(s.deck);
    s.discard = [];
    return s.deck.length > 0;
  }
  function drawFromDeck(s, rng) {
    if (!s.deck.length) reshuffleDiscard(s, rng);
    if (!s.deck.length) return -1;
    return s.deck.shift();
  }
  function refillFaceUp(s, rng) {
    var i, c;
    for (i = 0; i < FACE_UP_N; i++) {
      if (s.faceUp[i] === EMPTY) {
        c = drawFromDeck(s, rng);
        s.faceUp[i] = (c >= 0) ? c : EMPTY;
      }
    }
    /* 앞면 무지개 3장 이상 → 5장 전부 버리고 새로 5장 */
    var guard = 0;
    while (countWild(s.faceUp) >= 3 && guard < 25) {
      guard++;
      for (i = 0; i < FACE_UP_N; i++) {
        if (s.faceUp[i] >= 0) s.discard.push(s.faceUp[i]);
        s.faceUp[i] = EMPTY;
      }
      var drew = 0;
      for (i = 0; i < FACE_UP_N; i++) {
        c = drawFromDeck(s, rng);
        if (c >= 0) { s.faceUp[i] = c; drew++; }
      }
      if (!drew) break;
      if (countWild(s.faceUp) < 3) break;
      if (!s.deck.length && !s.discard.length) break;
    }
  }

  /* =====================================================================
     점수 정산
     ===================================================================== */
  function finishGame(s) {
    var map = MAPS[s.gameMode];
    var n = s.n;
    var defs = TICKET_DEFS[s.gameMode];
    var res = {
      scores: fill(n, 0), longest: fill(n, 0), bonus: fill(n, 0),
      ticketDelta: fill(n, 0), done: fill(n, 0), missed: fill(n, 0),
      winner: -1, tied: false, best: 0, reveal: []
    };
    var i, seat;
    for (seat = 0; seat < n; seat++) {
      var pl = s.players[seat];
      var adj = buildAdj(s.claims, map, seat);
      var delta = 0, done = 0, missed = 0;
      var row = [];
      for (i = 0; i < pl.tickets.length; i++) {
        var t = defs[pl.tickets[i]];
        if (!t) continue;
        var ok = bfsReach(adj, t.a, t.b);
        if (ok) { delta += t.pts; done++; } else { delta -= t.pts; missed++; }
        row.push({ a: t.a, b: t.b, pts: t.pts, done: ok ? 1 : 0 });
      }
      res.ticketDelta[seat] = delta;
      res.done[seat] = done;
      res.missed[seat] = missed;
      res.reveal.push(row);
      res.longest[seat] = longestRoute(s.claims, map, seat);
    }
    var maxL = 0;
    for (seat = 0; seat < n; seat++) if (res.longest[seat] > maxL) maxL = res.longest[seat];
    if (maxL > 0) {
      for (seat = 0; seat < n; seat++) if (res.longest[seat] === maxL) res.bonus[seat] = 1;
    }
    var best = -Infinity, winner = -1, cnt = 0;
    for (seat = 0; seat < n; seat++) {
      var sc = num(s.players[seat].score, 0) + res.ticketDelta[seat] + res.bonus[seat] * LONGEST_BONUS;
      res.scores[seat] = sc;
      s.players[seat].score = sc;
      if (sc > best) { best = sc; winner = seat; cnt = 1; } else if (sc === best) { cnt++; }
    }
    res.best = best;
    res.winner = winner;
    res.tied = cnt > 1;
    s.results = res;
    s.phase = 'over';
    s.over = true;
    var wname = (s.players[winner] && s.players[winner].name) ? s.players[winner].name : ('플레이어' + (winner + 1));
    var msg = res.tied
      ? ('게임 종료! 공동 1위 ' + best + '점!')
      : ('게임 종료! ' + wname + '님 승리 (' + best + '점)');
    s.lastEvent = { type: 'over', seat: winner, msg: msg };
  }

  /* 턴 종료 · 마지막 라운드 · 맵 소진 처리 */
  function endTurn(s) {
    s.drew = 0;
    if (s.endTrigger >= 0) {
      s.finalRemaining -= 1;
      if (s.finalRemaining <= 0) { finishGame(s); return; }
    }
    var next = (s.turn + 1) % s.n;
    if (next === 0) s.round = num(s.round, 1) + 1;
    s.turn = next;
    s.phase = 'main';
    /* 교착 안전장치: ① 남은 노선 0 ② 아무도 기차로 점령 불가 ③ 카드 고갈 + 지금 지불 가능한 노선 0 */
    if (!anyRouteClaimable(s) || !anyRouteReachable(s)) { finishGame(s); return; }
    if (cardsOnTable(s) === 0) {
      var canAny = false;
      var map = MAPS[s.gameMode];
      for (var ri = 0; ri < map.routes.length && !canAny; ri++) {
        if (!routeAvailable(s, ri)) continue;
        for (var p = 0; p < s.n; p++) if (canAfford(s, p, ri)) { canAny = true; break; }
      }
      if (!canAny) finishGame(s);
    }
  }

  /* =====================================================================
     상태 생성
     ===================================================================== */
  function buildTrainDeck(mode, rng) {
    var spec = CARD_SPEC[mode] || CARD_SPEC.speed;
    var deck = [];
    var c, k;
    for (c = 0; c < 8; c++) for (k = 0; k < spec.perColor; k++) deck.push(c);
    for (k = 0; k < spec.wild; k++) deck.push(WILD);
    return shuffleArr(deck, rng);
  }

  function createState(players, setup, rng) {
    rng = makeRng(rng);
    var ro = roster(players, setup, 2, 5);
    var mode = modeOf(setup);
    var map = MAPS[mode];
    var n = ro.n;
    var defs = TICKET_DEFS[mode];
    var i;

    var ps = [];
    for (i = 0; i < n; i++) {
      ps.push({
        name: ro.names[i], bot: !!ro.bots[i], score: 0, trains: map.trains,
        hand: fill(9, 0), tickets: [], offer: []
      });
    }

    var deck = buildTrainDeck(mode, rng);
    var faceUp = fill(FACE_UP_N, EMPTY);
    for (i = 0; i < FACE_UP_N; i++) {
      var c0 = deck.length ? deck.shift() : EMPTY;
      faceUp[i] = (c0 >= 0) ? c0 : EMPTY;
    }

    var ticketDeck = [];
    for (i = 0; i < defs.length; i++) ticketDeck.push(i);
    shuffleArr(ticketDeck, rng);

    var st = {
      v: VERSION, key: GAME_KEY, gameMode: mode, n: n,
      turn: 0, round: 1, phase: 'init', over: false,
      seq: 0, drew: 0, endTrigger: -1, finalRemaining: 0,
      players: ps, deck: deck, ticketDeck: ticketDeck,
      faceUp: faceUp, discard: [], claims: fill(map.routes.length, EMPTY),
      results: null,
      lastEvent: { type: 'start', seat: -1, msg: mode === 'classic' ? '클래식 철도 연결 시작! 20개 도시 · 기차 45개' : '스피드 철도 연결 시작! 16개 도시 · 기차 25개' }
    };

    /* 시작 목적지 티켓 3장씩 배분 (최소 2장 보관) */
    for (i = 0; i < n; i++) {
      var offer = [];
      for (var k = 0; k < 3 && st.ticketDeck.length; k++) offer.push(st.ticketDeck.shift());
      st.players[i].offer = offer;
    }
    /* 시작 시 앞면 무지개 3장 이상이면 자동 리셋 */
    var guard = 0;
    while (countWild(st.faceUp) >= 3 && guard < 10) {
      guard++;
      for (i = 0; i < FACE_UP_N; i++) { if (st.faceUp[i] >= 0) st.discard.push(st.faceUp[i]); st.faceUp[i] = EMPTY; }
      var any = false;
      for (i = 0; i < FACE_UP_N; i++) {
        if (st.deck.length) { st.faceUp[i] = st.deck.shift(); any = true; }
      }
      if (!any) break;
    }
    return st;
  }

  /* =====================================================================
     액션 처리 조각
     ===================================================================== */
  function doKeep(s, seat, action, isInit) {
    var pl = s.players[seat];
    var offer = pl.offer || [];
    if (!offer.length) return { ok: false, error: 'no_offer' };
    var raw = action.ids;
    if (!Array.isArray(raw)) return { ok: false, error: 'bad_ids' };
    var seen = {};
    var keptCount = 0, i;
    for (i = 0; i < raw.length; i++) {
      var k = raw[i];
      if (!isInt(k) || k < 0 || k >= offer.length) return { ok: false, error: 'bad_index' };
      if (seen[k]) return { ok: false, error: 'dup_index' };
      seen[k] = 1;
      keptCount++;
    }
    var minKeep = isInit ? Math.min(2, offer.length) : Math.min(1, offer.length);
    if (keptCount < minKeep) return { ok: false, error: isInit ? 'keep_at_least_2' : 'keep_at_least_1' };
    for (i = 0; i < offer.length; i++) {
      if (seen[i]) pl.tickets.push(offer[i]);
      else s.ticketDeck.push(offer[i]);   /* 안 고른 티켓은 티켓 덱 맨 아래로 */
    }
    pl.offer = [];
    s.lastEvent = {
      type: isInit ? 'initKeep' : 'ticketsKeep', seat: seat,
      msg: pl.name + '님이 목적지 티켓 ' + keptCount + '장을 보관했습니다.'
    };
    return { ok: true };
  }

  function doClaim(s, seat, action) {
    var map = MAPS[s.gameMode];
    var ri = action.route;
    if (!isInt(ri)) ri = num(action.route, -1);
    if (!isInt(ri) || ri < 0 || ri >= map.routes.length) return { ok: false, error: 'bad_route' };
    if (s.claims[ri] >= 0) return { ok: false, error: 'already_claimed' };
    var r = map.routes[ri];
    if (r.partner >= 0 && s.n <= 3 && s.claims[r.partner] >= 0) return { ok: false, error: 'double_route_closed' };
    var pl = s.players[seat];
    if (pl.trains < r.len) return { ok: false, error: 'not_enough_trains' };

    var useColor = -1, payColor = 0, useWild = 0, c;
    if (r.color < GRAY) {
      useColor = r.color;
      payColor = Math.min(pl.hand[r.color], r.len);
      useWild = r.len - payColor;
      if (pl.hand[WILD] < useWild) return { ok: false, error: 'not_enough_cards' };
    } else {
      var want = (isInt(action.color) && action.color >= 0 && action.color < 8) ? action.color : -1;
      var best = -1, bestWild = 999, bestCount = -1;
      for (c = 0; c < 8; c++) {
        if (want >= 0 && c !== want) continue;
        var cnt = pl.hand[c];
        var w = r.len - Math.min(cnt, r.len);
        if (pl.hand[WILD] >= w) {
          if (w < bestWild || (w === bestWild && cnt > bestCount)) { best = c; bestWild = w; bestCount = cnt; }
        }
      }
      if (best < 0) return { ok: false, error: 'not_enough_cards' };
      useColor = best;
      payColor = Math.min(pl.hand[best], r.len);
      useWild = r.len - payColor;
    }

    pl.hand[useColor] -= payColor;
    pl.hand[WILD] -= useWild;
    var i;
    for (i = 0; i < payColor; i++) s.discard.push(useColor);
    for (i = 0; i < useWild; i++) s.discard.push(WILD);

    s.claims[ri] = seat;
    pl.trains -= r.len;
    var pts = ROUTE_SCORE[Math.min(r.len, ROUTE_SCORE.length - 1)] || 0;
    pl.score = num(pl.score, 0) + pts;

    var ca = map.cities[r.a].name, cb = map.cities[r.b].name;
    var msg = pl.name + '님이 ' + ca + '–' + cb + ' 노선(' + r.len + '칸)을 점령해 +' + pts + '점!';
    if (pl.trains <= 2 && s.endTrigger < 0) {
      s.endTrigger = seat;
      s.finalRemaining = s.n;
      msg += ' 기차가 ' + pl.trains + '개 남아 마지막 라운드에 들어갑니다!';
    }
    s.lastEvent = { type: 'claim', seat: seat, msg: msg };
    return { ok: true };
  }

  function doDrawDeck(s, seat, rng) {
    var pl = s.players[seat];
    var c = drawFromDeck(s, rng);
    if (c < 0) return { ok: false, error: 'deck_empty' };
    pl.hand[c] += 1;
    if (s.phase === 'draw2') {
      s.lastEvent = { type: 'draw', seat: seat, msg: pl.name + '님이 덱에서 카드를 1장 더 뽑았습니다.' };
      endTurn(s);
    } else {
      s.drew = 1;
      s.phase = 'draw2';
      s.lastEvent = { type: 'draw', seat: seat, msg: pl.name + '님이 덱에서 카드를 1장 뽑았습니다. (한 장 더!)' };
    }
    return { ok: true };
  }

  function doDrawFaceUp(s, seat, action, rng) {
    var idx = action.idx;
    if (!isInt(idx)) idx = num(action.index, -1);
    if (!isInt(idx) || idx < 0 || idx >= FACE_UP_N) return { ok: false, error: 'bad_index' };
    var c = s.faceUp[idx];
    if (!(c >= 0)) return { ok: false, error: 'empty_slot' };
    if (s.phase === 'draw2' && c === WILD) return { ok: false, error: 'wild_only_first' };
    var pl = s.players[seat];
    s.faceUp[idx] = EMPTY;
    pl.hand[c] += 1;
    refillFaceUp(s, rng);
    var cname = COLOR_NAMES[c] || '카드';
    if (s.phase === 'main') {
      if (c === WILD) {
        s.lastEvent = { type: 'draw', seat: seat, msg: pl.name + '님이 무지개 기관차를 뽑아 차례를 마칩니다.' };
        endTurn(s);
      } else {
        s.drew = 1;
        s.phase = 'draw2';
        s.lastEvent = { type: 'draw', seat: seat, msg: pl.name + '님이 공개 ' + cname + ' 카드를 뽑았습니다. (한 장 더!)' };
      }
    } else {
      s.lastEvent = { type: 'draw', seat: seat, msg: pl.name + '님이 공개 ' + cname + ' 카드를 1장 더 뽑았습니다.' };
      endTurn(s);
    }
    return { ok: true };
  }

  function doDrawTickets(s, seat) {
    if (!s.ticketDeck.length) return { ok: false, error: 'ticket_deck_empty' };
    var pl = s.players[seat];
    var cnt = Math.min(3, s.ticketDeck.length);
    var drawn = [];
    for (var i = 0; i < cnt; i++) drawn.push(s.ticketDeck.shift());
    pl.offer = drawn;
    s.phase = 'tickets';
    s.lastEvent = { type: 'tickets', seat: seat, msg: pl.name + '님이 목적지 티켓 ' + cnt + '장을 뽑았습니다. 최소 1장을 골라야 합니다.' };
    return { ok: true };
  }

  /* =====================================================================
     applyAction
     ===================================================================== */
  function applyAction(state0, seat, action, rng) {
    rng = makeRng(rng);
    if (!state0 || typeof state0 !== 'object') return badAction(state0, 'no_state');
    if (state0.phase === 'over' || state0.over === true) return badAction(state0, 'game_over');
    if (!isInt(seat) || seat < 0 || seat >= state0.n) return badAction(state0, 'bad_seat');
    if (!action || typeof action !== 'object') return badAction(state0, 'bad_action');
    if (seat !== state0.turn) return badAction(state0, 'not_your_turn');
    var s = clone(state0);
    var ph = s.phase;
    var r;

    if (ph === 'init') {
      if (action.type !== 'keep') return badAction(state0, 'expected_keep');
      r = doKeep(s, seat, action, true);
      if (!r.ok) return badAction(state0, r.error);
      if (s.turn + 1 < s.n) {
        s.turn += 1;
      } else {
        s.turn = 0;
        s.phase = 'main';
        s.round = 1;
        s.lastEvent = { type: 'start', seat: 0, msg: '모두 목적지 티켓을 골랐습니다. ' + s.players[0].name + '님부터 시작!' };
      }
      bumpSeq(s);
      return okState(s);
    }

    if (ph === 'main' || ph === 'draw2') {
      if (action.type === 'claim') {
        if (ph !== 'main') return badAction(state0, 'cannot_claim_now');
        r = doClaim(s, seat, action);
        if (!r.ok) return badAction(state0, r.error);
        endTurn(s);
        bumpSeq(s);
        return okState(s);
      }
      if (action.type === 'drawDeck') {
        r = doDrawDeck(s, seat, rng);
        if (!r.ok) return badAction(state0, r.error);
        bumpSeq(s);
        return okState(s);
      }
      if (action.type === 'drawFaceUp') {
        r = doDrawFaceUp(s, seat, action, rng);
        if (!r.ok) return badAction(state0, r.error);
        bumpSeq(s);
        return okState(s);
      }
      if (action.type === 'drawTickets') {
        if (ph !== 'main') return badAction(state0, 'cannot_draw_tickets_now');
        r = doDrawTickets(s, seat);
        if (!r.ok) return badAction(state0, r.error);
        bumpSeq(s);
        return okState(s);
      }
      if (action.type === 'pass') {
        s.lastEvent = { type: 'pass', seat: seat, msg: s.players[seat].name + '님이 차례를 넘겼습니다.' };
        endTurn(s);
        bumpSeq(s);
        return okState(s);
      }
      return badAction(state0, 'unknown_action');
    }

    if (ph === 'tickets') {
      if (action.type !== 'keep') return badAction(state0, 'expected_keep');
      r = doKeep(s, seat, action, false);
      if (!r.ok) return badAction(state0, r.error);
      endTurn(s);
      bumpSeq(s);
      return okState(s);
    }

    return badAction(state0, 'bad_phase');
  }

  /* =====================================================================
     projectForPlayer — 비밀 완전 마스킹 (원본 불변)
     ===================================================================== */
  function projectForPlayer(state, seat) {
    if (!state || typeof state !== 'object') return state;
    var s = clone(state);
    var n = s.n;
    var i;
    s.deck = [];
    s.deckCount = Array.isArray(state.deck) ? state.deck.length : 0;
    s.ticketDeck = [];
    s.ticketDeckCount = Array.isArray(state.ticketDeck) ? state.ticketDeck.length : 0;
    s.discard = [];
    s.discardCount = Array.isArray(state.discard) ? state.discard.length : 0;
    var isSeat = (typeof seat === 'number' && seat >= 0 && seat < n);
    for (i = 0; i < n; i++) {
      var rawP = (state.players && state.players[i]) ? state.players[i] : {};
      var pj = s.players[i];
      var hand = Array.isArray(rawP.hand) ? rawP.hand : [];
      pj.handCount = sum(hand);
      pj.ticketCount = Array.isArray(rawP.tickets) ? rawP.tickets.length : 0;
      pj.offerCount = Array.isArray(rawP.offer) ? rawP.offer.length : 0;
      if (!(isSeat && i === seat)) {
        pj.hand = fill(9, 0);
        pj.tickets = [];
        pj.offer = [];
      }
    }
    return s;
  }

  /* =====================================================================
     normalize — RTDB null/빈배열/희소배열 파괴 복구
     ===================================================================== */
  function sanitizeResults(r, n, cityCount) {
    if (!r || typeof r !== 'object') return null;
    var out = {
      scores: toDenseNum(r.scores, n, 0),
      longest: toDenseNum(r.longest, n, 0),
      bonus: toDenseNum(r.bonus, n, 0),
      ticketDelta: toDenseNum(r.ticketDelta, n, 0),
      done: toDenseNum(r.done, n, 0),
      missed: toDenseNum(r.missed, n, 0),
      winner: clampInt(r.winner, -1, n - 1, -1),
      tied: r.tied === true,
      best: num(r.best, 0),
      reveal: []
    };
    var rawRev = toArr(r.reveal);
    for (var i = 0; i < n; i++) {
      var rowRaw = toArr(rawRev[i]);
      var row = [];
      for (var j = 0; j < rowRaw.length; j++) {
        var t = rowRaw[j];
        if (!t || typeof t !== 'object') continue;
        row.push({
          a: clampInt(t.a, 0, cityCount - 1, 0),
          b: clampInt(t.b, 0, cityCount - 1, 0),
          pts: num(t.pts, 0),
          done: t.done ? 1 : 0
        });
      }
      out.reveal.push(row);
    }
    return out;
  }

  function normalize(state) {
    if (!state || typeof state !== 'object') state = {};
    var mode = state.gameMode === 'classic' ? 'classic' : 'speed';
    var map = MAPS[mode];
    var T = TICKET_DEFS[mode].length;
    var n = clampInt(state.n, 2, 5, 2);
    var i;

    var rawP = toArr(state.players);
    var players = [];
    for (i = 0; i < n; i++) {
      var p = (rawP[i] && typeof rawP[i] === 'object') ? rawP[i] : {};
      var rawHand = toDenseNum(p.hand, 9, 0);
      for (var h = 0; h < 9; h++) rawHand[h] = clampInt(rawHand[h], 0, 300, 0);
      var tk = toArr(p.tickets), tOut = [];
      for (var a = 0; a < tk.length; a++) { var tv = clampInt(tk[a], -1, T - 1, -1); if (tv >= 0) tOut.push(tv); }
      var of = toArr(p.offer), oOut = [];
      for (var b = 0; b < of.length; b++) { var ov = clampInt(of[b], -1, T - 1, -1); if (ov >= 0) oOut.push(ov); }
      players.push({
        name: str(p.name, '플레이어' + (i + 1), 12),
        bot: p.bot === true,
        score: num(p.score, 0),
        trains: clampInt(p.trains, 0, map.trains, map.trains),
        hand: rawHand,
        tickets: tOut,
        offer: oOut
      });
    }

    var phase = state.over === true ? 'over' : state.phase;
    if (phase !== 'init' && phase !== 'main' && phase !== 'draw2' && phase !== 'tickets' && phase !== 'over') phase = 'main';
    var over = state.over === true || phase === 'over';

    var rawDeck = toArr(state.deck), deck = [];
    for (i = 0; i < rawDeck.length; i++) deck.push(clampInt(rawDeck[i], 0, WILD, 0));
    var rawTkDeck = toArr(state.ticketDeck), ticketDeck = [];
    for (i = 0; i < rawTkDeck.length; i++) { var d = clampInt(rawTkDeck[i], -1, T - 1, -1); if (d >= 0) ticketDeck.push(d); }
    var rawDiscard = toArr(state.discard), discard = [];
    for (i = 0; i < rawDiscard.length; i++) discard.push(clampInt(rawDiscard[i], 0, WILD, 0));
    var faceUp = toDenseNum(state.faceUp, FACE_UP_N, EMPTY);
    for (i = 0; i < FACE_UP_N; i++) faceUp[i] = clampInt(faceUp[i], -1, WILD, EMPTY);
    var rawClaims = toDenseNum(state.claims, map.routes.length, EMPTY);
    for (i = 0; i < map.routes.length; i++) rawClaims[i] = clampInt(rawClaims[i], -1, n - 1, EMPTY);

    var le = (state.lastEvent && typeof state.lastEvent === 'object') ? state.lastEvent : {};
    return {
      v: VERSION, key: GAME_KEY, gameMode: mode, n: n,
      turn: clampInt(state.turn, 0, n - 1, 0),
      round: Math.max(1, num(state.round, 1)),
      phase: phase,
      over: over,
      seq: num(state.seq, 0),
      drew: clampInt(state.drew, 0, 1, 0),
      endTrigger: clampInt(state.endTrigger, -1, n - 1, -1),
      finalRemaining: clampInt(state.finalRemaining, 0, n, 0),
      players: players,
      deck: deck,
      ticketDeck: ticketDeck,
      faceUp: faceUp,
      discard: discard,
      claims: rawClaims,
      results: sanitizeResults(state.results, n, map.cities.length),
      lastEvent: { type: str(le.type, '', 16), seat: clampInt(le.seat, -1, n - 1, -1), msg: str(le.msg, '', 400) }
    };
  }

  /* =====================================================================
     봇 AI — 계획(최단 경로) · 노선 평가 · 카드 선택
     ===================================================================== */
  function seatAdj(s, seat) {
    var map = MAPS[s.gameMode];
    var n = map.cities.length;
    var adj = [];
    for (var i = 0; i < n; i++) adj.push([]);
    for (var r = 0; r < map.routes.length; r++) {
      if (s.claims[r] === seat) {
        var rt = map.routes[r];
        adj[rt.a].push(rt.b);
        adj[rt.b].push(rt.a);
      }
    }
    return adj;
  }

  /* 내 노선은 비용 0 · 점령 가능한 노선은 길이 비용 · 그 외 불가 */
  function planDijkstra(s, seat, src) {
    var map = MAPS[s.gameMode];
    var n = map.cities.length;
    var list = [], i;
    for (i = 0; i < n; i++) list.push([]);
    for (i = 0; i < map.routes.length; i++) {
      var r = map.routes[i];
      var w;
      if (s.claims[i] === seat) w = 0;
      else if (routeAvailable(s, i)) w = r.len;
      else continue;
      list[r.a].push({ to: r.b, w: w, ri: i });
      list[r.b].push({ to: r.a, w: w, ri: i });
    }
    var dist = fill(n, Infinity), prevEdge = fill(n, -1), prevNode = fill(n, -1), done = fill(n, false);
    dist[src] = 0;
    for (var it = 0; it < n; it++) {
      var u = -1, best = Infinity;
      for (var v = 0; v < n; v++) if (!done[v] && dist[v] < best) { best = dist[v]; u = v; }
      if (u < 0) break;
      done[u] = true;
      var edges = list[u];
      for (var k = 0; k < edges.length; k++) {
        var e = edges[k];
        if (dist[u] + e.w < dist[e.to]) {
          dist[e.to] = dist[u] + e.w;
          prevEdge[e.to] = e.ri;
          prevNode[e.to] = u;
        }
      }
    }
    return { dist: dist, prevEdge: prevEdge, prevNode: prevNode };
  }

  function ticketPath(s, seat, a, b) {
    var dj = planDijkstra(s, seat, a);
    var edges = [];
    var cur = b, guard = 0;
    if (!isFinite(dj.dist[b])) return { dist: Infinity, edges: edges };
    while (cur !== a && dj.prevEdge[cur] >= 0 && guard++ < 100) {
      edges.push(dj.prevEdge[cur]);
      cur = dj.prevNode[cur];
    }
    return { dist: dj.dist[b], edges: edges };
  }

  /* 내 손패 기준으로 지금 점령 가능한지 */
  function canAfford(s, seat, ri) {
    var map = MAPS[s.gameMode];
    var r = map.routes[ri];
    var pl = s.players[seat];
    if (!pl || pl.trains < r.len) return false;
    if (r.color < GRAY) return pl.hand[r.color] + pl.hand[WILD] >= r.len;
    for (var c = 0; c < 8; c++) if (pl.hand[c] + pl.hand[WILD] >= r.len) return true;
    return false;
  }

  /* 봇의 목적지 경로 정보 · 필요한 색 가중치 (가장 가까운 '집중 티켓' 우선) */
  function botPlan(s, seat) {
    var map = MAPS[s.gameMode];
    var defs = TICKET_DEFS[s.gameMode];
    var pl = s.players[seat];
    var adj = seatAdj(s, seat);
    var needs = fill(9, 0);
    var pathSet = {};
    var incomplete = [];
    var givenUp = 0;
    var i, k, c;
    for (i = 0; i < pl.tickets.length; i++) {
      var t = defs[pl.tickets[i]];
      if (!t) continue;
      if (bfsReach(adj, t.a, t.b)) continue;
      var pth = ticketPath(s, seat, t.a, t.b);
      /* 남은 기차로 끝낼 수 없는 티켓은 포기하고 노선 점수·종료를 노린다 */
      if (!isFinite(pth.dist) || !pth.edges.length || pth.dist > pl.trains) { givenUp++; continue; }
      incomplete.push({ id: pl.tickets[i], def: t, edges: pth.edges, dist: pth.dist });
    }
    /* 집중 티켓: 남은 경로가 가장 짧은 티켓 (동률이면 점수가 큰 쪽) */
    var focus = -1, bestDist = Infinity, bestPts = -1;
    for (i = 0; i < incomplete.length; i++) {
      var d0 = incomplete[i].dist, p0 = incomplete[i].def.pts;
      if (d0 < bestDist || (d0 === bestDist && p0 > bestPts)) { bestDist = d0; bestPts = p0; focus = i; }
    }
    for (i = 0; i < incomplete.length; i++) {
      var inc = incomplete[i];
      var isFocus = (i === focus);
      var wt = (isFocus ? 1.8 : 0.35) * (1 + inc.def.pts / 16);
      for (k = 0; k < inc.edges.length; k++) {
        var ri = inc.edges[k];
        var pw = isFocus ? 1 : 0.4;
        if (!(pathSet[ri] > pw)) pathSet[ri] = pw;
        if (s.claims[ri] === seat) continue;
        var r = map.routes[ri];
        if (r.color < GRAY) {
          needs[r.color] += wt;
        } else {
          var bc = 0;
          for (c = 1; c < 8; c++) if (pl.hand[c] > pl.hand[bc]) bc = c;
          needs[bc] += wt;
        }
      }
    }
    /* 내 네트워크에 붙는 굵은 노선도 조금 가산 */
    for (i = 0; i < map.routes.length; i++) {
      if (!routeAvailable(s, i)) continue;
      var r2 = map.routes[i];
      if (r2.len < 3) continue;
      if (!(adj[r2.a].length || adj[r2.b].length)) continue;
      if (r2.color < GRAY) needs[r2.color] += 0.3;
      else needs[WILD] += 0.15;
    }
    var maxN = 0;
    for (c = 0; c < 8; c++) if (needs[c] > maxN) maxN = needs[c];
    if (maxN <= 0) {
      /* 목표가 없으면 쓸만한 노선 색을 향해 모은다 */
      for (i = 0; i < map.routes.length; i++) {
        if (!routeAvailable(s, i)) continue;
        var r3 = map.routes[i];
        if (r3.len < 2) continue;
        if (r3.color < GRAY) needs[r3.color] += 0.6;
        else needs[WILD] += 0.2;
      }
      for (c = 0; c < 8; c++) if (needs[c] > maxN) maxN = needs[c];
    }
    if (maxN > 0) needs[WILD] = Math.max(needs[WILD], maxN * 1.05 + 0.1);
    /* 아직 안 가진 티켓 경로 노선의 길이 합 = 목표 달성에 예약해야 할 기차 수 */
    var reserve = 0;
    for (var pr in pathSet) {
      if (!Object.prototype.hasOwnProperty.call(pathSet, pr)) continue;
      var pri = Number(pr);
      if (s.claims[pri] !== seat) reserve += map.routes[pri].len;
    }
    return { needs: needs, incomplete: incomplete, givenUp: givenUp, pathSet: pathSet, focus: focus, reserve: reserve, slack: pl.trains - reserve };
  }

  function claimInfo(s, seat, ri, plan) {
    var map = MAPS[s.gameMode];
    var r = map.routes[ri];
    var val = ROUTE_SCORE[Math.min(r.len, ROUTE_SCORE.length - 1)] || 0;
    var adj = seatAdj(s, seat);
    var touches = adj[r.a].length > 0 || adj[r.b].length > 0;
    val += touches ? 0.6 : 0.1;

    /* 이 노선을 내 것으로 넣었을 때의 연결 그래프 */
    var adj2 = [];
    for (var i = 0; i < adj.length; i++) adj2.push(adj[i].slice());
    adj2[r.a].push(r.b);
    adj2[r.b].push(r.a);

    var inc = plan.incomplete;
    var onPath = false;
    var completes = false;
    var focusHit = false;
    for (var k = 0; k < inc.length; k++) {
      var t = inc[k].def;
      var isFocus = (k === plan.focus);
      var onThis = false;
      for (var e = 0; e < inc[k].edges.length; e++) {
        if (inc[k].edges[e] === ri) { onThis = true; break; }
      }
      if (onThis) onPath = true;
      if (bfsReach(adj2, t.a, t.b)) {
        val += (isFocus ? 5.0 : 2.6) + t.pts * 0.45;   /* 티켓 완성 보너스 */
        completes = true;
        if (isFocus) focusHit = true;
      } else if (onThis) {
        val += (isFocus ? 3.2 : 1.3) + t.pts * 0.05 + (touches ? 0.5 : 0);  /* 최단 경로 위 노선 */
        if (isFocus) focusHit = true;
      }
    }
    /* 티켓 경로 밖 노선은 목표 색 카드를 아끼도록 약간 감점 */
    if (!onPath && !completes && plan.needs[r.color] > 0.5) val -= 0.6;
    /* 회색 노선은 손패에 많은 색으로 지불하므로 약간의 보정 */
    if (r.color === GRAY) val += 0.1;
    return { val: val, onPath: onPath, completes: completes, focusHit: focusHit };
  }
  function evalClaim(s, seat, ri, plan) { return claimInfo(s, seat, ri, plan).val; }

  function botKeepInit(s, seat) {
    var defs = TICKET_DEFS[s.gameMode];
    var map = MAPS[s.gameMode];
    var offer = s.players[seat].offer;
    if (!offer || !offer.length) return null;
    var arr = [];
    for (var i = 0; i < offer.length; i++) {
      var t = defs[offer[i]];
      arr.push({ idx: i, pts: t ? t.pts : 0, dist: t ? t.dist : 0 });
    }
    arr.sort(function (a, b) { return b.pts - a.pts; });
    /* 기차 수에 비해 3번째 티켓까지 감당할 수 있는지(짧은 티켓이면 추가 보관) */
    var budget = Math.round(map.trains * 0.62);
    var minKeep = Math.min(2, arr.length);
    var keep = [], used = 0;
    for (var j = 0; j < arr.length; j++) {
      var it = arr[j];
      if (keep.length < minKeep) {
        keep.push(it.idx);
        used += it.dist;
      } else if (it.pts >= 9 && used + it.dist * 0.6 <= budget) {
        keep.push(it.idx);
        used += it.dist;
      }
    }
    keep.sort(function (a, b) { return a - b; });
    return { type: 'keep', ids: keep };
  }

  function botKeepTickets(s, seat) {
    var defs = TICKET_DEFS[s.gameMode];
    var offer = s.players[seat].offer;
    if (!offer || !offer.length) return null;
    var pl = s.players[seat];
    var adj = seatAdj(s, seat);
    var budgetLeft = Math.max(0, pl.trains * 0.55);
    var arr = [];
    for (var i = 0; i < offer.length; i++) {
      var t = defs[offer[i]];
      var pts = t ? t.pts : 0;
      var dist = t ? t.dist : 99;
      var connected = t ? bfsReach(adj, t.a, t.b) : false;
      var can = connected || (pts >= 9 && dist <= budgetLeft);
      arr.push({ idx: i, pts: pts, connected: connected, can: can });
    }
    var keep = [];
    for (var j = 0; j < arr.length; j++) if (arr[j].can) keep.push(arr[j].idx);
    if (!keep.length) {
      var best = arr[0];
      for (var k = 1; k < arr.length; k++) if (arr[k].pts > best.pts) best = arr[k];
      keep.push(best.idx);
    }
    keep.sort(function (a, b) { return a - b; });
    return { type: 'keep', ids: keep };
  }

  function botDrawChoice(s, seat, plan, isSecond, rng) {
    var map = MAPS[s.gameMode];
    var spec = CARD_SPEC[s.gameMode] || CARD_SPEC.speed;
    var needs = plan.needs;
    var canDeck = (s.deck.length + s.discard.length) > 0;
    var totalSpec = 8 * spec.perColor + spec.wild;
    var sumColorNeeds = 0;
    for (var c = 0; c < 8; c++) sumColorNeeds += needs[c];
    var expDeck = (spec.perColor * sumColorNeeds + spec.wild * needs[WILD]) / totalSpec;

    var bestIdx = -1, bestW = 0;
    for (var i = 0; i < FACE_UP_N; i++) {
      var card = s.faceUp[i];
      if (!(card >= 0)) continue;
      if (isSecond && card === WILD) continue;  /* 앞면 무지개는 두 번째 카드로 불가 */
      var w = needs[card];
      if (card === WILD) w = needs[WILD];
      if (w > bestW) { bestW = w; bestIdx = i; }
    }
    if (bestIdx >= 0 && bestW > expDeck + 0.05 && bestW > 0.1) return { type: 'drawFaceUp', idx: bestIdx };
    if (canDeck) return { type: 'drawDeck' };
    if (bestIdx >= 0) return { type: 'drawFaceUp', idx: bestIdx };
    /* 덱·버림이 비었고 원하는 색도 없으면 앞면에 남은 아무 카드나 집는다 (안 그러면 영원히 pass) */
    for (var j = 0; j < FACE_UP_N; j++) {
      var cj = s.faceUp[j];
      if (!(cj >= 0)) continue;
      if (isSecond && cj === WILD) continue;
      return { type: 'drawFaceUp', idx: j };
    }
    return { type: 'pass' };
  }

  function nextBotAction(state, seat, rng) {
    rng = makeRng(rng);
    if (!state || typeof state !== 'object') return null;
    if (state.phase === 'over' || state.over === true) return null;
    if (!isInt(seat) || seat < 0 || seat >= state.n) return null;
    if (seat !== state.turn) return null;
    var map = MAPS[state.gameMode];
    var pl = state.players[seat];

    if (state.phase === 'init') return botKeepInit(state, seat);
    if (state.phase === 'tickets') return botKeepTickets(state, seat);

    if (state.phase === 'main') {
      /* 1) 점령 후보 평가 — 채택 가능한 노선 중 가치가 가장 큰 것 */
      var plan = botPlan(state, seat);
      var handTotal = sum(pl.hand);
      var noTicketGoal = plan.incomplete.length === 0;
      /* 채택 조건: ① 티켓 경로/완성 직결 ② 남은 기차에 여유가 있을 때만 목표 밖 굵은 노선
         ③ 목표 티켓이 없을 때 ④ 손패가 많이 쌓임 ⑤ 마지막 라운드엔 남은 카드·기차 소진 */
      var bestRi = -1, bestVal = -Infinity, fallbackRi = -1, fallbackVal = -Infinity;
      for (var i = 0; i < map.routes.length; i++) {
        if (!routeAvailable(state, i)) continue;
        if (!canAfford(state, seat, i)) continue;
        var info = claimInfo(state, seat, i, plan);
        var slackOk = map.routes[i].len <= plan.slack;
        var accept = false;
        if (info.completes || info.onPath) accept = true;
        else if (noTicketGoal && info.val >= 1.8) accept = true;
        else if (slackOk && info.val >= 4.0) accept = true;
        else if (slackOk && handTotal >= 9 && info.val >= 1.2) accept = true;
        else if (state.endTrigger >= 0 && info.val >= 1.0) accept = true;
        if (accept && info.val > bestVal) { bestVal = info.val; bestRi = i; }
        if (info.val > fallbackVal) { fallbackVal = info.val; fallbackRi = i; }
      }
      if (bestRi >= 0) {
        return { type: 'claim', route: bestRi };
      }
      /* 뽑을 카드가 하나도 없으면 지불 가능한 노선이라도 점령한다 (영원한 pass 방지) */
      if (cardsOnTable(state) === 0 && fallbackRi >= 0) {
        return { type: 'claim', route: fallbackRi };
      }

      /* 2) 완성한 목적지가 없고 티켓이 여유 있으면 새 목적지 뽑기 */
      if (plan.incomplete.length === 0 && state.endTrigger < 0 &&
          state.ticketDeck.length >= 1 && pl.tickets.length < 4) {
        return { type: 'drawTickets' };
      }

      /* 3) 카드 뽑기 */
      return botDrawChoice(state, seat, plan, false, rng);
    }

    if (state.phase === 'draw2') {
      var plan2 = botPlan(state, seat);
      return botDrawChoice(state, seat, plan2, true, rng);
    }

    return null;
  }

  /* =====================================================================
     플러그인 조립 · 메타
     ===================================================================== */
  var META = {
    key: GAME_KEY, name: '🚂 철도 연결', emoji: '🚂', genre: 'route', genreName: '노선 연결',
    min: 2, max: 5, minP: 2, maxP: 5, bots: true, botTarget: 4, minutes: 30, isNew: true,
    desc: '전국 도시를 잇는 노선에 열차를 깔고 숨은 목적지 티켓을 완성하는 정통 노선 연결 보드게임',
    intro: '차례마다 ① 열차 카드를 2장 뽑거나(앞면 무지개 기관차는 1장만·앞면 무지개 3장이면 자동 리셋) ② 같은 색 카드(무지개 혼합 가능)를 내서 노선을 점령해 길이별 즉시 점수를 얻거나 ③ 목적지 티켓 3장을 뽑아 최소 1장을 고릅니다. 시작 때 받은 목적지 티켓 3장 중 최소 2장은 반드시 보관! 누군가 기차를 2개 이하로 남기면 모두 한 번씩 더 두고, 보관한 목적지 티켓의 실제 연결 여부(완성 +점수 / 미완성 −점수)와 최장 연속 노선(+10점)을 정산해 가장 높은 점수가 승리합니다.',
    tags: ['철도', '기차', '노선', '목적지', '티켓', '전략', 'tickettoride'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '16도시 · 기차 25개 · 압축 덱 88장' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '20도시 · 기차 45개 · 표준 덱 116장' }
    }
  };

  var PLUGIN = {
    meta: META,
    modes: META.modes,
    createState: createState,
    applyAction: applyAction,
    projectForPlayer: projectForPlayer,
    normalize: normalize,
    nextBotAction: nextBotAction,
    renderView: null,
    onAction: null
  };
  PLUGIN.renderView = function (state, seat) {
    var view = PLUGIN.projectForPlayer(state, seat);
    return {
      key: META.key,
      name: META.name,
      emoji: META.emoji,
      phase: state && state.phase,
      over: !!(state && (state.phase === 'over' || state.over === true)),
      viewer: (typeof seat === 'number') ? seat : -1,
      message: (state && state.lastEvent && state.lastEvent.msg) ? state.lastEvent.msg : '',
      view: view
    };
  };
  PLUGIN.onAction = function (state, seat, action) {
    return PLUGIN.applyAction(state, seat, action, function () { return 0.5; });
  };

  /* =====================================================================
     Exports
     ===================================================================== */
  var PACK = {
    VERSION: VERSION,
    key: GAME_KEY,
    keys: [GAME_KEY],
    games: { tickettoride: PLUGIN },
    tickettoride: PLUGIN,
    meta: META,
    data: {
      COLOR_KEYS: COLOR_KEYS, COLOR_NAMES: COLOR_NAMES, COLOR_EMOJI: COLOR_EMOJI,
      WILD: WILD, GRAY: GRAY, EMPTY: EMPTY,
      ROUTE_SCORE: ROUTE_SCORE, LONGEST_BONUS: LONGEST_BONUS, FACE_UP_N: FACE_UP_N,
      CARD_SPEC: CARD_SPEC, TRAINS: TRAINS,
      MAPS: MAPS, TICKET_DEFS: TICKET_DEFS,
      CLASSIC_CITIES: CLASSIC_CITIES, ROUTE_SPEC: ROUTE_SPEC, SPEED_CITY_IDS: SPEED_CITY_IDS,
      CLASSIC_TICKET_PAIRS: CLASSIC_TICKET_PAIRS, SPEED_TICKET_PAIRS: SPEED_TICKET_PAIRS
    },
    helpers: {
      clone: clone, toArr: toArr, fill: fill, sum: sum, shuffleArr: shuffleArr,
      shortestDist: shortestDist, ticketPoints: ticketPoints,
      buildAdj: buildAdj, bfsReach: bfsReach, longestRoute: longestRoute,
      routeAvailable: routeAvailable, anyRouteClaimable: anyRouteClaimable,
      anyRouteReachable: anyRouteReachable, cardsOnTable: cardsOnTable,
      countWild: countWild, seatAdj: seatAdj, planDijkstra: planDijkstra,
      canAfford: canAfford, botPlan: botPlan, evalClaim: evalClaim, claimInfo: claimInfo
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = PACK;
  root.BH_G19 = PACK;

  /* BH_PLUGINS 가 이미 로드돼 있으면 자동 등록 (이미 등록된 key 는 건너뜀) */
  try {
    if (root.BH_PLUGINS && typeof root.BH_PLUGINS.register === 'function') {
      if (!root.BH_PLUGINS.has(GAME_KEY)) root.BH_PLUGINS.register(PLUGIN);
    }
  } catch (e) { /* 레지스트리 등록 실패는 모듈 사용을 막지 않는다 */ }

})(typeof window !== 'undefined' ? window : globalThis);
