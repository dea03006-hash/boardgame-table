/* =====================================================================
   GAMES 23 — 🐉 던전 침입 (클랭크! 방식 덱빌딩 레이스) 독립 플러그인 모듈

   오리지널 한국어 테마/룰 (원작의 문구·일러스트·카드명을 복제하지 않은 창작 룰):
     · 던전 그래프 맵 — 지상 입구 → 얕은 층 → 깊은 지하실
         ⚡ speed(14노드 압축) / 👑 classic(20노드 풀)
         노드 종류: entrance(입구) · hall(통로) · treasure(보물) · monster(괴물) ·
                    crystal(수정) · spring(치유 샘) · relic(유물실)
     · 덱빌딩 + 3대 자원 — 매 턴 5장 드로우, 카드를 자동 사용해
         부츠(Boot)=이동 · 검(Sword)=괴물 처치 · 기술(Skill)=시장 구매,
         소음(Clank!) 표시가 있으면 소음 큐브(좌석 색)를 주머니(bag)에 넣는다
     · 유물 훔치기 & 탈출 — 유물 1개를 손에 넣고 지상 입구(0번)로 돌아오면
         탈출 성공(+20 탈출 보너스 + 유물 가치 10점)
     · 드래곤 공격 — 시장에 '드래곤 표식' 카드가 등장할 때마다 주머니에서
         소음 큐브 1개를 추첨 → 주인 체력 감소(얕은 층 -1 · 깊은 층 -2)
         체력 0: 얕은 층이면 구조(점수 유지·유물 반납·탈락), 깊은 층이면 0점 탈락
     · 카운트다운 — 첫 탈출자 발생 후 4턴(classic) / 3턴(speed) 뒤 게임 종료.
         남은 생존자는 드래곤에게 붙잡혀 0점. (안전장치로 전체 턴 상한 maxTurns)
     · 비밀 마스킹 — 타인의 손패·덱은 개수(count)만, 드래곤 주머니(bag)·시장 덱도
         개수만 공개. 자기 손패/자기 덱만 내용이 보인다(projectForPlayer).
     · 똑똑한 봇 AI — 최단 경로 BFS 이동 · 유물 최우선 · 괴물/보물/샘/수정 상황 판단 ·
         덱의 기술 카드 수에 따라 구매 성향을 바꾸는 적응형 시장 구매

   Standalone module (parallel-safe — engine.js / protocol.js / app.js / index.html /
   catalog.js / modes.js / transport.js / firebase-config.js 무수정):
     window.BH_G23   /   Node module.exports
   Plugin contract (BH_PLUGINS 호환, 7개 필수 메서드):
     meta, modes, createState(players, setup, rng), applyAction(state, seat, action, rng),
     projectForPlayer(state, seat), normalize(state), nextBotAction(state, seat, rng),
     renderView(state, seat), onAction(state, seat, action)
   Root 가 BH_PLUGINS 를 갖고 있으면 로드 시 key 'clank' 를 자동 등록한다(이미 있으면 건너뜀).

   모든 카드·맵·문구는 오리지널 창작물이다.
   ===================================================================== */
(function (root) {
  'use strict';

  var VERSION = 1;
  var KEY = 'clank';

  /* =====================================================================
     0. 공통 유틸
     ===================================================================== */
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function num(v, d) { if (v === null || v === undefined || v === '') return d; var n = Number(v); return isFinite(n) ? Math.floor(n) : d; }
  function clampInt(v, lo, hi, d) { var n = num(v, d); if (n < lo) n = lo; if (n > hi) n = hi; return n; }
  function fill(n, v) { var a = []; for (var i = 0; i < n; i++) a.push(v); return a; }
  function shuffleArr(a, r) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(r() * (i + 1)) % (i + 1);
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function isInt(x) { return typeof x === 'number' && isFinite(x) && Math.floor(x) === x; }
  function str(v, d, max) { var s = (v === undefined || v === null) ? d : String(v); if (max && s.length > max) s = s.slice(0, max); return s; }
  function has(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }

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

  /* 인원/이름/봇 파싱 공통 (2~4인) */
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
    } else if (players && typeof players === 'object' && Array.isArray(players.names)) {
      return roster(players.names, setup, minN, maxN);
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

  /* =====================================================================
     1. 상수 · 카드 정의
     ===================================================================== */
  var MAX_HP = 8;
  var HAND_SIZE = 5;
  var ESCAPE_BONUS = 20;   /* 유물 들고 입구 귀환 = 탈출 성공 보너스 */
  var RELIC_VALUE = 10;    /* 탈출 성공 시에만 인정되는 유물 가치 */
  var LOOT_VALUE = 5;      /* 보물 창고/금고 1회 */
  var CRYSTAL_VALUE = 4;   /* 수정 채굴 1회 (+소음 2개) */
  var CRYSTAL_CLANK = 2;
  var HEAL_AMOUNT = 2;
  var MINE_CHANCE = 0.75;  /* 봇이 수정을 캘 확률 */
  var DAMAGE_SHALLOW = 1;
  var DAMAGE_DEEP = 2;

  function cardDef(id, o) {
    return {
      id: id, name: o.name, art: o.art || '', kind: o.kind || '',
      boot: o.boot || 0, sword: o.sword || 0, skill: o.skill || 0, clank: o.clank || 0,
      cost: o.cost || 0, market: o.market ? 1 : 0, dragon: o.dragon ? 1 : 0, desc: o.desc || ''
    };
  }

  var CARD_LIST = [
    /* --- 기본 카드 (시작 덱 10장 · 구매 불가) --- */
    cardDef('b1', { name: '민첩한 발놀림', art: '🥾', kind: 'boot', boot: 1, desc: '부츠 +1' }),
    cardDef('s1', { name: '녹슨 단검', art: '🗡️', kind: 'sword', sword: 1, desc: '검 +1' }),
    cardDef('k1', { name: '얕은 숨결', art: '📜', kind: 'skill', skill: 1, desc: '기술 +1' }),
    cardDef('cl', { name: '시끄러운 숨소리', art: '🔔', kind: 'clank', clank: 1, desc: '소음 +1 (사용 시 주머니에 내 소음 큐브 1개)' }),
    /* --- 시장 카드 (기술로 구매) --- */
    cardDef('b2', { name: '도약 부츠', art: '🥾', kind: 'boot', boot: 2, cost: 2, market: 1, desc: '부츠 +2' }),
    cardDef('s2', { name: '강철 장검', art: '⚔️', kind: 'sword', sword: 2, cost: 2, market: 1, desc: '검 +2' }),
    cardDef('k2', { name: '비전의 서', art: '📖', kind: 'skill', skill: 2, cost: 2, market: 1, desc: '기술 +2' }),
    cardDef('sc', { name: '정찰꾼의 지도', art: '🗺️', kind: 'hybrid', boot: 1, sword: 1, skill: 1, cost: 3, market: 1, desc: '부츠 +1 · 검 +1 · 기술 +1' }),
    cardDef('qb', { name: '고요한 발소리', art: '👣', kind: 'boot', boot: 2, cost: 3, market: 1, desc: '부츠 +2 · 소음 없음' }),
    cardDef('rb', { name: '전장의 함성', art: '📣', kind: 'noisy', boot: 1, sword: 2, clank: 2, cost: 4, market: 1, desc: '부츠 +1 · 검 +2 · 소음 +2' }),
    cardDef('b3', { name: '폭풍 장화', art: '🌪️', kind: 'boot', boot: 3, clank: 1, cost: 4, market: 1, desc: '부츠 +3 · 소음 +1' }),
    cardDef('s3', { name: '결투 도끼', art: '🪓', kind: 'sword', sword: 3, clank: 1, cost: 4, market: 1, desc: '검 +3 · 소음 +1' }),
    cardDef('k3', { name: '탐욕의 고서', art: '📕', kind: 'skill', skill: 3, clank: 1, cost: 5, market: 1, desc: '기술 +3 · 소음 +1' }),
    cardDef('ti', { name: '강철 거인', art: '🗿', kind: 'noisy', sword: 4, clank: 2, cost: 5, market: 1, desc: '검 +4 · 소음 +2' }),
    /* --- 드래곤 표식 (시장 더미 전용 · 등장 시 드래곤 공격 후 폐기) --- */
    cardDef('dg', { name: '드래곤 표식', art: '🐉', kind: 'dragon', dragon: 1, desc: '시장에 등장하면 드래곤이 공격해 주머니에서 소음 큐브 1개를 뽑는다' })
  ];
  var CARDS = {};
  var CARD_IDS = [];
  (function () {
    for (var i = 0; i < CARD_LIST.length; i++) { CARDS[CARD_LIST[i].id] = CARD_LIST[i]; CARD_IDS.push(CARD_LIST[i].id); }
  })();

  /* 시작 덱 10장: 부츠 3 · 검 2 · 기술 3 · 소음 2 */
  var START_DECK = ['b1', 'b1', 'b1', 's1', 's1', 'k1', 'k1', 'k1', 'cl', 'cl'];
  /* 시장 더미 30장: 일반/강화 카드 22 + 드래곤 표식 8 */
  var MARKET_TEMPLATE = [
    'b2', 'b2', 'b2', 's2', 's2', 's2', 'k2', 'k2', 'k2',
    'sc', 'sc', 'qb', 'qb', 'rb', 'rb',
    'b3', 'b3', 's3', 's3', 'k3', 'k3', 'ti',
    'dg', 'dg', 'dg', 'dg', 'dg', 'dg', 'dg', 'dg'
  ];

  function isPlayableCard(id) { return typeof id === 'string' && has(CARDS, id) && !CARDS[id].dragon; }
  function isMarketCard(id) { return typeof id === 'string' && has(CARDS, id) && CARDS[id].market === 1; }
  function isMarketOrDragon(id) { return typeof id === 'string' && has(CARDS, id) && (CARDS[id].market === 1 || CARDS[id].dragon === 1); }

  /* =====================================================================
     2. 던전 그래프 맵 (speed 14노드 · classic 20노드)
        모든 간선은 양방향 대칭. 0번 = 지상 입구(탈출 지점).
     ===================================================================== */
  var MAP_DEFS = {
    speed: {
      rowSize: 4, countdown: 3, maxTurns: 24,
      nodes: [
        { id: 0, name: '지상 입구', kind: 'entrance', layer: 0, edges: [1, 2] },
        { id: 1, name: '안뜰 통로', kind: 'hall', layer: 1, edges: [0, 3, 4] },
        { id: 2, name: '무너진 계단', kind: 'hall', layer: 1, edges: [0, 4, 5] },
        { id: 3, name: '습기 창고', kind: 'treasure', layer: 1, edges: [1, 6] },
        { id: 4, name: '괴물 초소', kind: 'monster', layer: 1, edges: [1, 2, 6, 7], monsterHp: 2, monsterReward: 3 },
        { id: 5, name: '수정 틈새', kind: 'crystal', layer: 1, edges: [2, 7] },
        { id: 6, name: '유물실', kind: 'relic', layer: 2, edges: [3, 4, 8, 9], relicName: '고대의 황금 성배' },
        { id: 7, name: '잊힌 회랑', kind: 'hall', layer: 2, edges: [4, 5, 9, 10] },
        { id: 8, name: '보물 금고', kind: 'treasure', layer: 2, edges: [6, 11] },
        { id: 9, name: '괴물 통로', kind: 'monster', layer: 2, edges: [6, 7, 12], monsterHp: 3, monsterReward: 5 },
        { id: 10, name: '치유 샘', kind: 'spring', layer: 2, edges: [7, 13] },
        { id: 11, name: '수정 동굴', kind: 'crystal', layer: 2, edges: [8, 13] },
        { id: 12, name: '유물 제단', kind: 'relic', layer: 2, edges: [9, 13], relicName: '별빛 왕관' },
        { id: 13, name: '심연 통로', kind: 'hall', layer: 2, edges: [10, 11, 12] }
      ]
    },
    classic: {
      rowSize: 5, countdown: 4, maxTurns: 32,
      nodes: [
        { id: 0, name: '지상 입구', kind: 'entrance', layer: 0, edges: [1, 2] },
        { id: 1, name: '안뜰 통로', kind: 'hall', layer: 1, edges: [0, 3, 4] },
        { id: 2, name: '무너진 계단', kind: 'hall', layer: 1, edges: [0, 4, 5] },
        { id: 3, name: '습기 창고', kind: 'treasure', layer: 1, edges: [1, 6] },
        { id: 4, name: '괴물 초소', kind: 'monster', layer: 1, edges: [1, 2, 6, 7], monsterHp: 2, monsterReward: 3 },
        { id: 5, name: '수정 틈새', kind: 'crystal', layer: 1, edges: [2, 7, 8] },
        { id: 6, name: '버려진 사당', kind: 'hall', layer: 1, edges: [3, 4, 9] },
        { id: 7, name: '잊힌 회랑', kind: 'hall', layer: 2, edges: [4, 5, 10, 11] },
        { id: 8, name: '꺼진 등불길', kind: 'hall', layer: 1, edges: [5, 12] },
        { id: 9, name: '유물실', kind: 'relic', layer: 2, edges: [6, 10, 13], relicName: '고대의 황금 성배' },
        { id: 10, name: '괴물 통로', kind: 'monster', layer: 2, edges: [7, 9, 14], monsterHp: 3, monsterReward: 5 },
        { id: 11, name: '보물 금고', kind: 'treasure', layer: 2, edges: [7, 15] },
        { id: 12, name: '수정 동굴', kind: 'crystal', layer: 2, edges: [8, 16] },
        { id: 13, name: '치유 샘', kind: 'spring', layer: 2, edges: [9, 17] },
        { id: 14, name: '가라앉은 다리', kind: 'hall', layer: 2, edges: [10, 16, 18] },
        { id: 15, name: '유물 제단', kind: 'relic', layer: 2, edges: [11, 18], relicName: '별빛 왕관' },
        { id: 16, name: '수정 광맥', kind: 'crystal', layer: 2, edges: [12, 14, 19] },
        { id: 17, name: '고요한 묘실', kind: 'relic', layer: 2, edges: [13, 19], relicName: '달의 목걸이' },
        { id: 18, name: '보물 창고', kind: 'treasure', layer: 2, edges: [14, 15, 19] },
        { id: 19, name: '심연 통로', kind: 'hall', layer: 2, edges: [16, 17, 18] }
      ]
    }
  };

  /* 맵 정의 → 상태용 노드 배열(동적 카운터 포함) */
  function buildNodes(gameMode) {
    var def = MAP_DEFS[gameMode === 'classic' ? 'classic' : 'speed'];
    var out = [];
    for (var i = 0; i < def.nodes.length; i++) {
      var dn = def.nodes[i];
      var isTreasure = dn.kind === 'treasure', isCrystal = dn.kind === 'crystal', isSpring = dn.kind === 'spring';
      var isMonster = dn.kind === 'monster', isRelic = dn.kind === 'relic';
      out.push({
        id: i, name: dn.name, kind: dn.kind, layer: dn.layer, edges: dn.edges.slice(),
        loot: isTreasure ? 1 : 0,
        crystal: isCrystal ? 1 : 0,
        spring: isSpring ? 1 : 0,
        monsterHp: isMonster ? dn.monsterHp : 0,
        monsterReward: isMonster ? dn.monsterReward : 0,
        relicLeft: isRelic ? 2 : 0,
        relicMax: isRelic ? 2 : 0,
        relicName: isRelic ? dn.relicName : ''
      });
    }
    return out;
  }

  /* 그래프 거리(에지 수) — 도달 불가 -1 */
  function distances(nodes, from) {
    var dist = [], i;
    for (i = 0; i < nodes.length; i++) dist.push(-1);
    if (!nodes || !nodes[from]) return dist;
    dist[from] = 0;
    var q = [from], qi = 0;
    while (qi < q.length) {
      var cur = q[qi++];
      var es = (nodes[cur] && Array.isArray(nodes[cur].edges)) ? nodes[cur].edges : [];
      for (i = 0; i < es.length; i++) {
        var nx = es[i];
        if (nx >= 0 && nx < nodes.length && dist[nx] < 0) { dist[nx] = dist[cur] + 1; q.push(nx); }
      }
    }
    return dist;
  }
  /* from → to 최단 경로의 첫 걸음(이웃 노드). 같으면 -1 */
  function bfsNext(nodes, from, to) {
    if (from === to) return -1;
    var dist = distances(nodes, to);
    if (!(dist[from] > 0)) return -1;
    var es = nodes[from].edges, best = -1, bestD = 1e9;
    for (var i = 0; i < es.length; i++) {
      var nx = es[i];
      if (dist[nx] >= 0 && dist[nx] < bestD) { bestD = dist[nx]; best = nx; }
    }
    return best;
  }

  /* 손패 카드 합산 */
  function handTotals(hand) {
    var t = { boot: 0, sword: 0, skill: 0, clank: 0, count: 0 };
    if (!Array.isArray(hand)) return t;
    for (var i = 0; i < hand.length; i++) {
      var c = CARDS[hand[i]];
      if (!c || c.dragon) continue;
      t.boot += c.boot; t.sword += c.sword; t.skill += c.skill; t.clank += c.clank; t.count += 1;
    }
    return t;
  }

  /* =====================================================================
     3. 상태 생성
     ===================================================================== */
  function clCreate(players, setup, rng) {
    /* (configObject, rng) 형태 호출 호환 */
    if (typeof setup === 'function' && typeof rng !== 'function' && players && typeof players === 'object' && !Array.isArray(players)) {
      rng = setup; setup = players; players = setup.players != null ? setup.players : setup.names;
    }
    rng = (typeof rng === 'function') ? rng : function () { return 0.5; };
    setup = setup || {};
    var ro = roster(players, setup, 2, 4);
    var gameMode = modeOf(setup);
    var def = MAP_DEFS[gameMode];
    var n = ro.n, i;
    var s = {
      v: VERSION, key: KEY, gameMode: gameMode, n: n, rowSize: def.rowSize, maxTurns: def.maxTurns,
      turn: 0, round: 1, turnCount: 0, phase: 'play', over: false, seq: 0,
      countdown: -1, firstEscaper: -1,
      res: { boot: 0, sword: 0, skill: 0 },
      players: [], nodes: buildNodes(gameMode),
      hands: [], decks: [], discards: [], bag: [],
      market: [], marketDeck: [], winner: -1, tied: [],
      lastEvent: { type: 'start', seat: 0, node: 0, msg: '🐉 던전 침입 시작! 유물을 챙겨 지상 입구로 탈출하세요' }
    };
    for (i = 0; i < n; i++) {
      s.players.push({
        name: ro.names[i], bot: !!ro.bots[i], hp: MAX_HP, maxHp: MAX_HP, score: 0,
        pos: 0, relic: '', relicFrom: -1, status: 0, turns: 0
      });
      s.hands.push([]);
      s.decks.push(shuffleArr(START_DECK.slice(), rng));
      s.discards.push([]);
    }
    s.marketDeck = shuffleArr(MARKET_TEMPLATE.slice(), rng);
    for (i = 0; i < s.rowSize; i++) s.market.push({ id: '' });
    refillMarket(s, rng); /* 시작 시 주머니가 비어 있어 드래곤 표식은 조용히 지나간다 */
    beginTurn(s, 0, rng);
    return s;
  }

  /* =====================================================================
     4. 진행 헬퍼 — 턴 시작/종료 · 시장 리필 · 드래곤 공격 · 기절/구조 · 탈출 · 종료
     ===================================================================== */
  function beginTurn(s, seat, rng) {
    s.turn = seat;
    s.turnCount += 1;
    s.round = Math.ceil(s.turnCount / s.n);
    var p = s.players[seat];
    p.turns += 1;
    var h = [], k;
    for (k = 0; k < HAND_SIZE; k++) {
      if (!s.decks[seat].length) {
        if (!s.discards[seat].length) break;
        s.decks[seat] = shuffleArr(s.discards[seat].slice(), rng);
        s.discards[seat] = [];
      }
      h.push(s.decks[seat].pop());
    }
    s.hands[seat] = h;
    var t = handTotals(h);
    s.res = { boot: t.boot, sword: t.sword, skill: t.skill };
    for (k = 0; k < t.clank; k++) s.bag.push(seat);
    s.seq += 1;
    s.lastEvent = {
      type: 'turn', seat: seat, node: p.pos,
      msg: p.name + ' 님의 차례! 카드 ' + h.length + '장을 뽑았어요' + (t.clank > 0 ? ' · 소음 ' + t.clank + '개가 주머니에 들어갔어요' : '')
    };
  }

  /* 시장 빈 칸을 시장 더미에서 채운다. 드래곤 표식이 나오면 즉시 공격 후 폐기. */
  function refillMarket(s, rng) {
    var guard = 0;
    for (var i = 0; i < s.rowSize; i++) {
      while (s.market[i].id === '' && s.marketDeck.length > 0 && guard < 400) {
        guard += 1;
        var id = s.marketDeck.pop();
        var c = CARDS[id];
        if (!c) continue;
        if (c.dragon) { dragonAttack(s, rng); continue; }
        if (c.market) s.market[i] = { id: id };
      }
    }
  }

  /* 드래곤 공격: 주머니에서 소음 큐브 1개 추첨 → 주인 체력 감소(얕은 층 1 · 깊은 층 2) */
  function dragonAttack(s, rng) {
    if (!s.bag.length) {
      s.lastEvent = { type: 'dragon', seat: -1, node: -1, msg: '🐉 드래곤 표식이 시장에 나타났지만 소음 주머니가 비어 있어 조용히 지나갔어요' };
      return -1;
    }
    var idx = Math.floor(rng() * s.bag.length);
    if (!(idx >= 0 && idx < s.bag.length)) idx = 0;
    var victim = s.bag[idx];
    s.bag.splice(idx, 1);
    var p = s.players[victim];
    if (!p || p.status !== 0) { s.bag = s.bag.filter(function (x) { return x !== victim; }); return -1; }
    var layer = s.nodes[p.pos] ? s.nodes[p.pos].layer : 0;
    var dmg = layer >= 2 ? DAMAGE_DEEP : DAMAGE_SHALLOW;
    p.hp = Math.max(0, p.hp - dmg);
    if (p.hp <= 0) { collapse(s, victim); return victim; }
    s.lastEvent = {
      type: 'dragon', seat: victim, node: p.pos,
      msg: '🐉 드래곤의 공격! 주머니에서 ' + p.name + ' 님의 소음 큐브가 나와 체력 -' + dmg + ' (' + p.hp + '/' + p.maxHp + ')'
    };
    return victim;
  }

  /* 체력 0 — 얕은 층(layer 0·1)이면 구조(점수 유지·유물 반납·탈락), 깊은 층(layer 2)이면 0점 탈락 */
  function collapse(s, v) {
    var p = s.players[v];
    var layer = s.nodes[p.pos] ? s.nodes[p.pos].layer : 0;
    s.bag = s.bag.filter(function (x) { return x !== v; });
    if (p.relic) {
      if (p.relicFrom >= 0 && s.nodes[p.relicFrom] && s.nodes[p.relicFrom].kind === 'relic') {
        s.nodes[p.relicFrom].relicLeft = Math.min(s.nodes[p.relicFrom].relicMax, s.nodes[p.relicFrom].relicLeft + 1);
      }
      p.relic = ''; p.relicFrom = -1;
    }
    p.hp = 0;
    if (layer <= 1) {
      p.status = 2; p.pos = 0;
      s.lastEvent = { type: 'rescue', seat: v, node: 0, msg: '🛖 ' + p.name + ' 님이 얕은 층에서 기절해 구조됐어요! 점수 ' + p.score + '점은 지켰지만 유물은 놓쳤어요' };
    } else {
      p.status = 3; p.score = 0;
      s.lastEvent = { type: 'fall', seat: v, node: p.pos, msg: '💀 ' + p.name + ' 님이 깊은 층에서 기절해 0점 탈락했어요…' };
    }
  }

  /* 유물을 들고 입구(0번)로 귀환 → 탈출 성공 */
  function escape(s, seat, rng) {
    var p = s.players[seat];
    p.status = 1;
    p.score += ESCAPE_BONUS + RELIC_VALUE;
    s.bag = s.bag.filter(function (x) { return x !== seat; });
    var first = s.firstEscaper < 0;
    if (first) {
      s.firstEscaper = seat;
      s.countdown = MAP_DEFS[s.gameMode] ? MAP_DEFS[s.gameMode].countdown : 4;
    }
    s.seq += 1;
    s.lastEvent = {
      type: 'escape', seat: seat, node: 0,
      msg: '🏃 ' + p.name + ' 님이 유물을 들고 탈출 성공! (+' + (ESCAPE_BONUS + RELIC_VALUE) + '점)' + (first ? ' 카운트다운 ' + s.countdown + '턴 시작!' : '')
    };
    finishTurn(s, rng, first);
    return s;
  }

  function finalize(s, reason) {
    var i, p;
    for (i = 0; i < s.n; i++) {
      p = s.players[i];
      if (p.status === 0) { p.status = 4; p.score = 0; p.relic = ''; p.relicFrom = -1; }
    }
    s.bag = [];
    var best = -1e9, winners = [];
    for (i = 0; i < s.n; i++) if (s.players[i].score > best) best = s.players[i].score;
    for (i = 0; i < s.n; i++) if (s.players[i].score === best) winners.push(i);
    s.phase = 'over'; s.over = true; s.turn = 0;
    s.res = { boot: 0, sword: 0, skill: 0 };
    var msg;
    if (best <= 0) msg = '🌑 게임 종료 — 아무도 점수를 얻지 못했어요';
    else if (winners.length === 1) msg = '🏆 게임 종료! ' + s.players[winners[0]].name + ' 님 승리 (' + best + '점)';
    else {
      var nm = [];
      for (i = 0; i < winners.length; i++) nm.push(s.players[winners[i]].name);
      msg = '🤝 게임 종료! 공동 우승 — ' + nm.join(', ') + ' (' + best + '점)';
    }
    if (reason === 'countdown') msg = '🐉 드래곤이 깨어났어요! ' + msg;
    else if (reason === 'timeout') msg = '⏳ 던전이 무너져 내려요! ' + msg;
    s.winner = (best > 0 && winners.length === 1) ? winners[0] : -1;
    s.tied = (best > 0 && winners.length > 1) ? winners : [];
    s.seq += 1;
    s.lastEvent = { type: 'over', seat: s.winner, node: -1, msg: msg };
  }

  function finishTurn(s, rng, noCountdown) {
    var seat = s.turn;
    s.discards[seat] = s.discards[seat].concat(s.hands[seat]);
    s.hands[seat] = [];
    s.res = { boot: 0, sword: 0, skill: 0 };
    if (!noCountdown && s.countdown > 0) s.countdown -= 1;
    if (s.countdown === 0) { finalize(s, 'countdown'); return; }
    if (s.turnCount >= s.maxTurns) { finalize(s, 'timeout'); return; }
    var next = -1;
    for (var k = 1; k <= s.n; k++) {
      var j = (seat + k) % s.n;
      if (s.players[j].status === 0) { next = j; break; }
    }
    if (next < 0) { finalize(s, 'allexit'); return; }
    beginTurn(s, next, rng);
  }

  /* =====================================================================
     5. 액션 처리
     ===================================================================== */
  function clApply(state, seat, action, rng) {
    rng = (typeof rng === 'function') ? rng : function () { return 0.5; };
    if (!state || typeof state !== 'object') return badAction(state, 'bad_state');
    if (state.phase === 'over' || state.over) return badAction(state, 'over');
    if (!action || typeof action !== 'object') return badAction(state, 'bad_action');
    if (!isInt(seat) || seat < 0 || seat >= state.n) return badAction(state, 'bad_seat');
    if (seat !== state.turn) return badAction(state, 'not_your_turn');
    var s = clone(state);
    var p = s.players[seat];
    if (!p || p.status !== 0) return badAction(state, 'not_active');
    var type = action.type;
    var node = s.nodes[p.pos];

    /* --- 이동 (부츠 1) --- */
    if (type === 'move') {
      var to = action.to;
      if (!isInt(to) || to < 0 || to >= s.nodes.length) return badAction(state, 'bad_node');
      if (node.edges.indexOf(to) < 0) return badAction(state, 'not_adjacent');
      if (s.res.boot < 1) return badAction(state, 'no_boot');
      s.res.boot -= 1;
      p.pos = to;
      s.seq += 1;
      if (to === 0 && p.relic) return okState(escape(s, seat, rng));
      s.lastEvent = { type: 'move', seat: seat, node: to, msg: p.name + ' 님이 ' + s.nodes[to].name + '에 도착했어요 (부츠 ' + s.res.boot + ' 남음)' };
      return okState(s);
    }

    /* --- 보물 줍기 (+5점 · 노드당 1회) --- */
    if (type === 'loot') {
      if (node.kind !== 'treasure' || node.loot < 1) return badAction(state, 'no_loot');
      node.loot -= 1;
      p.score += LOOT_VALUE;
      s.seq += 1;
      s.lastEvent = { type: 'loot', seat: seat, node: p.pos, msg: p.name + ' 님이 ' + node.name + '의 보물을 챙겼어요 (+' + LOOT_VALUE + '점)' };
      return okState(s);
    }

    /* --- 수정 채굴 (+4점 · 소음 2개 · 노드당 1회) --- */
    if (type === 'mine') {
      if (node.kind !== 'crystal' || node.crystal < 1) return badAction(state, 'no_crystal');
      node.crystal -= 1;
      p.score += CRYSTAL_VALUE;
      for (var mc = 0; mc < CRYSTAL_CLANK; mc++) s.bag.push(seat);
      s.seq += 1;
      s.lastEvent = { type: 'mine', seat: seat, node: p.pos, msg: p.name + ' 님이 ' + node.name + '에서 수정을 캤어요 (+' + CRYSTAL_VALUE + '점 · 소음 ' + CRYSTAL_CLANK + '개)' };
      return okState(s);
    }

    /* --- 치유 샘 (+2 HP · 노드당 1회) --- */
    if (type === 'heal') {
      if (node.kind !== 'spring' || node.spring < 1) return badAction(state, 'no_spring');
      if (p.hp >= p.maxHp) return badAction(state, 'hp_full');
      var before = p.hp;
      p.hp = Math.min(p.maxHp, p.hp + HEAL_AMOUNT);
      node.spring -= 1;
      s.seq += 1;
      s.lastEvent = { type: 'heal', seat: seat, node: p.pos, msg: p.name + ' 님이 ' + node.name + '에서 체력을 회복했어요 (+' + (p.hp - before) + ' HP)' };
      return okState(s);
    }

    /* --- 괴물 처치 (검 == 괴물 체력 소비) --- */
    if (type === 'fight') {
      if (node.kind !== 'monster' || node.monsterHp < 1) return badAction(state, 'no_monster');
      if (s.res.sword < node.monsterHp) return badAction(state, 'not_enough_sword');
      s.res.sword -= node.monsterHp;
      p.score += node.monsterReward;
      var killed = node.monsterHp;
      node.monsterHp = 0;
      s.seq += 1;
      s.lastEvent = { type: 'fight', seat: seat, node: p.pos, msg: p.name + ' 님이 ' + node.name + '의 괴물(검 ' + killed + ')을 처치했어요 (+' + node.monsterReward + '점)' };
      return okState(s);
    }

    /* --- 유물 획득 (유물실 · 1인 1개) --- */
    if (type === 'takeRelic') {
      if (node.kind !== 'relic') return badAction(state, 'no_relic_room');
      if (node.relicLeft < 1) return badAction(state, 'no_relic');
      if (p.relic) return badAction(state, 'has_relic');
      node.relicLeft -= 1;
      p.relic = node.relicName;
      p.relicFrom = p.pos;
      s.seq += 1;
      s.lastEvent = { type: 'relic', seat: seat, node: p.pos, msg: '💎 ' + p.name + ' 님이 유물 \'' + node.relicName + '\'을(를) 손에 넣었어요! 이제 지상 입구로 탈출하세요' };
      return okState(s);
    }

    /* --- 시장 구매 (기술 지불 → 버림 더미 → 시장 리필, 드래곤 표식 등장 가능) --- */
    if (type === 'buy') {
      var slot = action.slot;
      if (!isInt(slot) || slot < 0 || slot >= s.rowSize) return badAction(state, 'bad_slot');
      var cid = s.market[slot].id;
      if (!cid) return badAction(state, 'empty_slot');
      var card = CARDS[cid];
      if (!card || !card.market) return badAction(state, 'not_for_sale');
      if (s.res.skill < card.cost) return badAction(state, 'not_enough_skill');
      s.res.skill -= card.cost;
      s.discards[seat].push(cid);
      s.market[slot] = { id: '' };
      s.seq += 1;
      s.lastEvent = { type: 'buy', seat: seat, node: p.pos, msg: '🛒 ' + p.name + ' 님이 \'' + card.name + '\' 카드를 샀어요 (-' + card.cost + ' 기술)' };
      refillMarket(s, rng);
      if (p.status !== 0) finishTurn(s, rng, false);
      return okState(s);
    }

    /* --- 턴 종료 --- */
    if (type === 'endTurn') {
      s.seq += 1;
      finishTurn(s, rng, false);
      return okState(s);
    }
    return badAction(state, 'bad_action');
  }

  /* =====================================================================
     6. 비밀 마스킹 — 타인 손패·덱·드래곤 주머니·시장 더미는 개수만
     ===================================================================== */
  function clProject(state, seat) {
    if (!state || typeof state !== 'object') return state;
    var p = clone(state);
    var n = p.n, i;
    var hands = [], decks = [];
    for (i = 0; i < n; i++) {
      var hArr = Array.isArray((p.hands || [])[i]) ? p.hands[i] : [];
      var dArr = Array.isArray((p.decks || [])[i]) ? p.decks[i] : [];
      if (i === seat) { hands.push(hArr.slice()); decks.push(dArr.slice()); }
      else { hands.push({ count: hArr.length }); decks.push({ count: dArr.length }); }
    }
    p.hands = hands;
    p.decks = decks;
    var bagLen = Array.isArray(p.bag) ? p.bag.length : 0;
    p.bag = { count: bagLen };
    var mdLen = Array.isArray(p.marketDeck) ? p.marketDeck.length : 0;
    p.marketDeck = { count: mdLen };
    return p;
  }

  /* =====================================================================
     7. RTDB normalize — null/빈배열/희소배열 복구
     ===================================================================== */
  function normCardArr(raw, marketToo) {
    var a = toArr(raw), out = [];
    for (var j = 0; j < a.length; j++) {
      var id = a[j];
      if (marketToo ? isMarketOrDragon(id) : isPlayableCard(id)) out.push(id);
    }
    return out;
  }

  function clNormalize(s) {
    if (!s || typeof s !== 'object') return s;
    var gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
    var def = MAP_DEFS[gameMode];
    var n = clampInt(s.n, 2, 4, 2), i;
    var rowSize = def.rowSize;
    var maxTurns = clampInt(s.maxTurns, 4, 80, def.maxTurns);

    /* 노드: 정적 정의 + 저장된 동적 카운터 */
    var rawNodes = toArr(s.nodes), nodes = [];
    for (i = 0; i < def.nodes.length; i++) {
      var dn = def.nodes[i];
      var sn = (rawNodes[i] && typeof rawNodes[i] === 'object') ? rawNodes[i] : {};
      var isTreasure = dn.kind === 'treasure', isCrystal = dn.kind === 'crystal', isSpring = dn.kind === 'spring';
      var isMonster = dn.kind === 'monster', isRelic = dn.kind === 'relic';
      nodes.push({
        id: i, name: dn.name, kind: dn.kind, layer: dn.layer, edges: dn.edges.slice(),
        loot: isTreasure ? clampInt(sn.loot, 0, 9, 1) : 0,
        crystal: isCrystal ? clampInt(sn.crystal, 0, 9, 1) : 0,
        spring: isSpring ? clampInt(sn.spring, 0, 9, 1) : 0,
        monsterHp: isMonster ? clampInt(sn.monsterHp, 0, 9, dn.monsterHp) : 0,
        monsterReward: isMonster ? dn.monsterReward : 0,
        relicLeft: isRelic ? clampInt(sn.relicLeft, 0, 2, 2) : 0,
        relicMax: isRelic ? 2 : 0,
        relicName: isRelic ? dn.relicName : ''
      });
    }
    var M = nodes.length;

    var rawP = toArr(s.players), players = [];
    for (i = 0; i < n; i++) {
      var pp = (rawP[i] && typeof rawP[i] === 'object') ? rawP[i] : {};
      players.push({
        name: str(pp.name, '플레이어' + (i + 1), 12),
        bot: !!pp.bot,
        hp: clampInt(pp.hp, 0, MAX_HP, MAX_HP),
        maxHp: MAX_HP,
        score: Math.max(0, num(pp.score, 0)),
        pos: clampInt(pp.pos, 0, M - 1, 0),
        relic: str(pp.relic, '', 24),
        relicFrom: clampInt(pp.relicFrom, -1, M - 1, -1),
        status: clampInt(pp.status, 0, 4, 0),
        turns: Math.max(0, num(pp.turns, 0))
      });
    }

    var rawHands = toArr(s.hands), rawDecks = toArr(s.decks), rawDisc = toArr(s.discards);
    var hands = [], decks = [], discards = [];
    for (i = 0; i < n; i++) {
      hands.push(normCardArr(rawHands[i], false));
      decks.push(normCardArr(rawDecks[i], false));
      discards.push(normCardArr(rawDisc[i], false));
    }

    var rawBag = toArr(s.bag), bag = [];
    for (i = 0; i < rawBag.length; i++) {
      var bv = rawBag[i];
      if (isInt(bv) && bv >= 0 && bv < n) bag.push(bv);
    }

    var rawMk = toArr(s.market), market = [];
    for (i = 0; i < rowSize; i++) {
      var sl = (rawMk[i] && typeof rawMk[i] === 'object') ? rawMk[i] : {};
      market.push({ id: isMarketCard(sl.id) ? sl.id : '' });
    }
    var marketDeck = normCardArr(s.marketDeck, true);

    var rr = (s.res && typeof s.res === 'object') ? s.res : {};
    var res = { boot: Math.max(0, num(rr.boot, 0)), sword: Math.max(0, num(rr.sword, 0)), skill: Math.max(0, num(rr.skill, 0)) };

    var over = !!s.over || s.phase === 'over';
    var phase = over ? 'over' : 'play';

    var rawTied = toArr(s.tied), tied = [];
    for (i = 0; i < rawTied.length; i++) {
      var tv = rawTied[i];
      if (isInt(tv) && tv >= 0 && tv < n && tied.indexOf(tv) < 0) tied.push(tv);
    }

    var ev = (s.lastEvent && typeof s.lastEvent === 'object') ? s.lastEvent : {};
    var lastEvent = {
      type: str(ev.type, 'start', 12),
      seat: clampInt(ev.seat, -1, n - 1, -1),
      node: clampInt(ev.node, -1, M - 1, -1),
      msg: str(ev.msg, '', 180)
    };

    return {
      v: VERSION, key: KEY, gameMode: gameMode, n: n, rowSize: rowSize, maxTurns: maxTurns,
      turn: clampInt(s.turn, 0, n - 1, 0),
      round: Math.max(1, num(s.round, 1)),
      turnCount: Math.max(0, num(s.turnCount, 0)),
      phase: phase, over: over, seq: Math.max(0, num(s.seq, 0)),
      countdown: clampInt(s.countdown, -1, 4, -1),
      firstEscaper: clampInt(s.firstEscaper, -1, n - 1, -1),
      res: res, players: players, nodes: nodes,
      hands: hands, decks: decks, discards: discards, bag: bag,
      market: market, marketDeck: marketDeck,
      winner: clampInt(s.winner, -1, n - 1, -1), tied: tied,
      lastEvent: lastEvent
    };
  }

  /* =====================================================================
     8. 봇 AI — 최단 경로 이동 · 유물 최우선 · 상황 판단 · 적응형 구매
     ===================================================================== */
  function skillCardCount(s, seat) {
    var cnt = 0, i, j;
    var zones = [s.decks[seat], s.discards[seat], s.hands[seat]];
    for (i = 0; i < zones.length; i++) {
      var z = zones[i] || [];
      for (j = 0; j < z.length; j++) { var c = CARDS[z[j]]; if (c && c.skill > 0) cnt += 1; }
    }
    return cnt;
  }

  function clBot(state, seat, rng) {
    rng = (typeof rng === 'function') ? rng : function () { return 0.5; };
    if (!state || state.phase === 'over' || state.over) return null;
    if (!isInt(seat) || seat < 0 || seat >= state.n) return null;
    if (seat !== state.turn) return null;
    var p = state.players[seat];
    if (!p || p.status !== 0) return null;
    var node = state.nodes[p.pos];
    var res = state.res;

    /* 1) 지금 서 있는 노드에서 할 수 있는 일 */
    if (node.kind === 'relic' && node.relicLeft > 0 && !p.relic) return { type: 'takeRelic' };
    if (node.kind === 'monster' && node.monsterHp > 0 && res.sword >= node.monsterHp) return { type: 'fight' };
    if (node.kind === 'treasure' && node.loot > 0) return { type: 'loot' };
    if (node.kind === 'spring' && node.spring > 0 && p.hp < p.maxHp) return { type: 'heal' };
    if (node.kind === 'crystal' && node.crystal > 0 && p.hp >= 4 && rng() < MINE_CHANCE) return { type: 'mine' };

    /* 2) 이동 — 유물이 있으면 입구로, 없으면 가장 가까운 남은 유물실로 */
    if (res.boot >= 1) {
      var target = -1, i;
      if (p.relic) {
        target = 0;
      } else {
        var dist = distances(state.nodes, p.pos);
        var bestD = 1e9;
        for (i = 0; i < state.nodes.length; i++) {
          var nd = state.nodes[i];
          if (nd.kind === 'relic' && nd.relicLeft > 0 && dist[i] >= 0 && dist[i] < bestD) { bestD = dist[i]; target = i; }
        }
      }
      if (target >= 0 && target !== p.pos) {
        var step = bfsNext(state.nodes, p.pos, target);
        if (step >= 0) return { type: 'move', to: step };
      }
    }

    /* 3) 시장 구매 — 덱에 기술 카드가 적을 때는 기술 카드 가치를 높게 본다 */
    if (res.skill >= 2) {
      var skillWeight = skillCardCount(state, seat) <= 3 ? 1.6 : 0.7;
      var bestSlot = -1, bestVal = -1;
      for (var sl = 0; sl < state.rowSize; sl++) {
        var cid = state.market[sl] ? state.market[sl].id : '';
        if (!cid) continue;
        var c = CARDS[cid];
        if (!c || !c.market || c.cost > res.skill) continue;
        var val = c.boot * 1.8 + c.sword * 0.6 + c.skill * skillWeight - c.clank * 0.8;
        val += (val / Math.max(1, c.cost)) * 0.35;
        if (val > bestVal) { bestVal = val; bestSlot = sl; }
      }
      if (bestSlot >= 0) return { type: 'buy', slot: bestSlot };
    }

    /* 4) 남은 이동력이 부족하거나 할 일을 다 했으면 턴 종료 */
    return { type: 'endTurn' };
  }

  /* =====================================================================
     9. 플러그인 조립 · 메타 · 등록
     ===================================================================== */
  function buildPlugin(meta, impl) {
    var plugin = {
      meta: meta, modes: meta.modes,
      createState: impl.createState, applyAction: impl.applyAction,
      projectForPlayer: impl.projectForPlayer, normalize: impl.normalize,
      nextBotAction: impl.nextBotAction,
      renderView: null, onAction: null
    };
    plugin.renderView = impl.renderView || function (state, seat) {
      var view = plugin.projectForPlayer(state, seat);
      return {
        key: meta.key, name: meta.name, emoji: meta.emoji,
        phase: state && state.phase, over: !!(state && (state.phase === 'over' || state.over)),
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

  var META = {
    key: KEY, name: '🐉 던전 침입', emoji: '🐉',
    genre: 'deckbuilding', genreName: '덱빌딩 레이스',
    min: 2, max: 4, minP: 2, maxP: 4, bots: true, botTarget: 4,
    minutes: 25, isNew: true,
    desc: '카드를 사서 덱을 키우고, 부츠로 던전을 누비고, 검으로 괴물을 처치하며, 유물을 챙겨 지상 입구로 먼저 탈출하는 덱빌딩 레이스! 소음을 내면 드래곤의 공격을 부릅니다.',
    intro: '매 턴 5장을 뽑아 부츠(이동) · 검(괴물) · 기술(구매)을 씁니다. 카드에 붙은 소음(Clank!)만큼 주머니에 내 소음 큐브가 들어가고, 시장에 드래곤 표식이 등장하면 드래곤이 주머니에서 큐브 1개를 뽑아 그 주인에게 피해를 줘요(깊은 층은 -2!). 깊은 지하실의 유물실에서 유물 1개를 챙겨 지상 입구로 돌아오면 탈출 성공(+20 보너스 + 유물 10점)! 첫 탈출 뒤 카운트다운(클래식 4턴·스피드 3턴)이 끝나면 던전에 남은 사람은 0점이에요. 체력 0이 되면 얕은 층은 구조(점수 유지), 깊은 층은 0점 탈락!',
    tags: ['던전 침입', '클랭크', '덱빌딩', '레이스', '드래곤', '유물', '탈출', '소음', 'clank', 'deckbuilding'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '14노드 압축 던전 · 시장 4칸 · 탈출 후 카운트다운 3턴' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '20노드 풀 던전 · 시장 5칸 · 탈출 후 카운트다운 4턴' }
    }
  };

  var HELPERS = {
    CARDS: CARDS, CARD_IDS: CARD_IDS, CARD_LIST: CARD_LIST,
    START_DECK: START_DECK, MARKET_TEMPLATE: MARKET_TEMPLATE,
    MAP_DEFS: MAP_DEFS,
    constants: {
      MAX_HP: MAX_HP, HAND_SIZE: HAND_SIZE, ESCAPE_BONUS: ESCAPE_BONUS, RELIC_VALUE: RELIC_VALUE,
      LOOT_VALUE: LOOT_VALUE, CRYSTAL_VALUE: CRYSTAL_VALUE, CRYSTAL_CLANK: CRYSTAL_CLANK,
      HEAL_AMOUNT: HEAL_AMOUNT, MINE_CHANCE: MINE_CHANCE,
      DAMAGE_SHALLOW: DAMAGE_SHALLOW, DAMAGE_DEEP: DAMAGE_DEEP
    },
    buildNodes: buildNodes, distances: distances, bfsNext: bfsNext, handTotals: handTotals,
    isPlayableCard: isPlayableCard, isMarketCard: isMarketCard, isMarketOrDragon: isMarketOrDragon,
    skillCardCount: skillCardCount, cardOf: function (id) { return CARDS[id] || null; }
  };

  var PLUGIN = buildPlugin(META, {
    createState: clCreate, applyAction: clApply, projectForPlayer: clProject,
    normalize: clNormalize, nextBotAction: clBot,
    extra: { helpers: HELPERS }
  });

  /* =====================================================================
     Exports
     ===================================================================== */
  var GAMES = { clank: PLUGIN };
  var PACK = {
    VERSION: VERSION,
    keys: [KEY],
    games: GAMES,
    clank: PLUGIN,
    data: {
      cards: CARD_LIST.slice(),
      cardIds: CARD_IDS.slice(),
      startDeck: START_DECK.slice(),
      marketTemplate: MARKET_TEMPLATE.slice(),
      maps: {
        speed: { count: MAP_DEFS.speed.nodes.length, rowSize: MAP_DEFS.speed.rowSize, countdown: MAP_DEFS.speed.countdown, maxTurns: MAP_DEFS.speed.maxTurns },
        classic: { count: MAP_DEFS.classic.nodes.length, rowSize: MAP_DEFS.classic.rowSize, countdown: MAP_DEFS.classic.countdown, maxTurns: MAP_DEFS.classic.maxTurns }
      },
      constants: HELPERS.constants
    },
    helpers: HELPERS
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = PACK;
  root.BH_G23 = PACK;

  /* BH_PLUGINS 가 이미 로드돼 있으면 자동 등록 (이미 등록된 key 는 건너뜀) */
  try {
    if (root.BH_PLUGINS && typeof root.BH_PLUGINS.register === 'function') {
      if (!root.BH_PLUGINS.has(KEY)) root.BH_PLUGINS.register(PLUGIN);
    }
  } catch (e) { /* 레지스트리 등록 실패는 모듈 사용을 막지 않는다 */ }
})(typeof window !== 'undefined' ? window : globalThis);
