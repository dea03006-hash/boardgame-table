/* =====================================================================
   GAMES 4 — 3 finale tabletop engines for the hub (3차 B 피날레):
     19. 세계일주 보드 (WorldTrip)  1~4인  부루마불 방식 · 28칸 트랙 · 주사위 2개 · 건물 3단계
     20. 타일 멜드 (TileMeld)       1~4인  루미큐브 방식 · 106타일 · 그룹/런 · 최초 30점 · 테이블 재배치
     21. 황야의 보안관 (Sheriff)    1~7인  뱅! 방식 · 역할 배분 · 원형 거리·사거리 · 카드 총격전
   Same contract as engine.js / games2.js / games3.js:
     createState(cfg, rnd) · dispatch(state, act, rnd) · botAction(state[, seat])
     + BH.projectForPlayer(gameKey, state, seat) projections (secret separation).
   Loaded right AFTER games3.js (index.html) and works in the browser + Node.
   All names/themes/artwork are original — no trademarked illustrations.
   ===================================================================== */
(function (root) {
  'use strict';
  var BH = root.BH;
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function shuffle(a, rnd) { return BH.shuffle(a, rnd); }

  /* Shared seat planner: `targetN` seat table when a single person plays
     (auto-adds AI bots up to targetN), otherwise uses the given players as-is. */
  function seatPlan(cfg, maxN, targetN) {
    var humanCount = Math.max(1, Math.min(maxN, Number(cfg.players) || targetN));
    var names = [], bots = [];
    for (var i = 0; i < humanCount; i++) {
      names.push((cfg.names && cfg.names[i]) || (i === 0 ? '나' : '플레이어' + (i + 1)));
      bots.push(false);
    }
    var autoBots = 0;
    if (humanCount === 1 && cfg.fillBots !== false && targetN > 1) autoBots = Math.min(maxN, targetN) - 1;
    for (var b = 0; b < autoBots; b++) { names.push('🤖 AI 봇 ' + (b + 1)); bots.push(true); }
    return { humanCount: humanCount, n: names.length, names: names, bots: bots };
  }

  /* =====================================================================
     19. 세계일주 보드 (WorldTrip) — 1~4인 (1인 → AI 봇 3명 4인전)
     - 정사각형 트랙 28칸 (8×8 외곽) · 도시 18곳(6색 그룹 × 3) · 출발·무인도·우주여행·올림픽
     - 황금열쇠 14종 · 세금 · 복지기금
     - 주사위 2개: 더블이면 한 번 더, 3연속 더블이면 무인도!
     - 빈 땅 구매 → 별장 → 빌딩 → 호텔 (+ 랜드마크 · 인수)
     - 현금 부족 시 소유 도시 자동 매각(투자액 50%) → 그래도 부족하면 파산
     - 최후 생존 1인 또는 maxRounds 라운드 종료 시 총자산(현금+투자 가치) 1위 우승
     ===================================================================== */
  var WorldTrip = (function () {
    var SALARY = 20, START_CASH = 100, BAIL = 15, JAIL_TURNS = 3, BUYOUT_MULT = 1.5;
    var TOLL_MULT = [0.15, 0.4, 0.8, 1.5];
    var LEVEL_KR = ['빈 땅', '별장', '빌딩', '호텔'];
    var LEVEL_EMOJI = ['', '🏕️', '🏢', '🏨'];
    var SIZE_SPEED = 28, SIZE_CLASSIC = 40, CLASSIC_MAX_ROUNDS = 120;
    var GROUPS = {
      K: { name: '한국', color: '#E07A5F' },
      A: { name: '아시아', color: '#3D82C4' },
      O: { name: '오세아니아', color: '#4CAF7A' },
      F: { name: '아프리카', color: '#E2B33C' },
      E: { name: '유럽', color: '#9B6BD3' },
      M: { name: '아메리카', color: '#E0609A' }
    };
    var TILE_SPEC = [
      ['start', '출발', '출발', '🚩'],
      ['city', '부산', '부산', '🌊', 'K', 5],
      ['city', '대구', '대구', '🍎', 'K', 6],
      ['city', '제주', '제주', '🍊', 'K', 7],
      ['gold', '황금열쇠', '황금', '🗝️'],
      ['city', '싱가포르', '싱가폴', '🦁', 'A', 9],
      ['city', '두바이', '두바이', '🏙️', 'A', 10],
      ['island', '무인도', '무인도', '🏝️'],
      ['city', '도쿄', '도쿄', '🗾', 'A', 12],
      ['gold', '황금열쇠', '황금', '🗝️'],
      ['city', '시드니', '시드니', '🦘', 'O', 13],
      ['city', '오클랜드', '오클랜', '🥝', 'O', 14],
      ['tax', '세금', '세금', '🧾', 10],
      ['city', '하와이', '하와이', '🌺', 'O', 15],
      ['travel', '우주여행', '우주선', '🚀'],
      ['city', '카이로', '카이로', '🐫', 'F', 16],
      ['gold', '황금열쇠', '황금', '🗝️'],
      ['city', '케이프타운', '케이프', '🐧', 'F', 17],
      ['city', '마라케시', '마라케', '🕌', 'F', 18],
      ['city', '로마', '로마', '🏛️', 'E', 20],
      ['fund', '복지기금', '복지', '🎁', 5],
      ['festival', '올림픽', '축제', '🏅'],
      ['gold', '황금열쇠', '황금', '🗝️'],
      ['city', '파리', '파리', '🥐', 'E', 22],
      ['city', '런던', '런던', '🎡', 'E', 24],
      ['city', '리우', '리우', '🏖️', 'M', 26],
      ['city', 'LA', 'LA', '🎬', 'M', 28],
      ['city', '뉴욕', '뉴욕', '🗽', 'M', 30]
    ];
    var TILES = TILE_SPEC.map(function (t, i) {
      var o = { i: i, type: t[0], name: t[1], short: t[2], emoji: t[3] };
      if (t[0] === 'city') { o.g = t[4]; o.price = t[5]; }
      if (t[0] === 'tax' || t[0] === 'fund') o.amount = t[4];
      return o;
    });

    /* =====================================================================
       👑 클래식: 정통 40칸(11×11 외곽) 부루마불
       - 코너 4곳: 출발(0) · 무인도(10) · 우주여행(20) · 사회복지기금(30)
       - 도시 26곳 (8색 그룹: 3×6 + 4×2) · 관광지 2 · 이동수단 2(국제공항·크루즈) · 황금열쇠 6칸
       - 황금열쇠 22종 · 별장→빌딩→호텔(최대 3단계) · 올림픽/랜드마크/인수 없음
       - 무제한 파산 → 최후 1인 승리 (장기화 대비 안전 라운드 캡 120)
       ===================================================================== */
    var GROUPS_CLASSIC = {
      A1: { name: '아시아 I', color: '#E07A5F' },
      A2: { name: '아시아 II', color: '#E2B33C' },
      E1: { name: '동아시아', color: '#3D82C4' },
      S1: { name: '남아시아', color: '#2E9E9E' },
      AF: { name: '중동·아프리카', color: '#4CAF7A' },
      EU1: { name: '유럽 I', color: '#9B6BD3' },
      EU2: { name: '유럽 II', color: '#C06BC0' },
      AM: { name: '아메리카·오세아니아', color: '#E0609A' }
    };
    var TILE_SPEC_CLASSIC = [
      ['start', '출발', '출발', '🚩'],                 // 0
      ['city', '타이베이', '타이베', '🏙️', 'A1', 5],   // 1
      ['city', '홍콩', '홍콩', '🌆', 'A1', 6],         // 2
      ['city', '마카오', '마카오', '🎲', 'A1', 6],     // 3
      ['gold', '황금열쇠', '황금', '🗝️'],               // 4
      ['city', '상하이', '상하이', '🌃', 'A2', 8],     // 5
      ['city', '베이징', '베이징', '🏯', 'A2', 9],     // 6
      ['city', '서울', '서울', '🏰', 'A2', 10],        // 7
      ['tour', '그랜드 캐니언', '캐니언', '🏜️', 10],   // 8 (관광 수입 10만)
      ['city', '도쿄', '도쿄', '🗾', 'E1', 11],        // 9
      ['island', '무인도', '무인도', '🏝️'],             // 10 (코너)
      ['city', '오사카', '오사카', '🏯', 'E1', 12],    // 11
      ['city', '교토', '교토', '⛩️', 'E1', 12],        // 12
      ['gold', '황금열쇠', '황금', '🗝️'],               // 13
      ['city', '싱가포르', '싱가폴', '🦁', 'S1', 13],  // 14
      ['city', '방콕', '방콕', '🛕', 'S1', 14],        // 15
      ['city', '뭄바이', '뭄바이', '🕉️', 'S1', 15],    // 16
      ['transit', '국제공항', '공항', '✈️', 'airport'], // 17
      ['city', '두바이', '두바이', '🏙️', 'AF', 16],    // 18
      ['city', '카이로', '카이로', '🐫', 'AF', 17],    // 19
      ['travel', '우주여행', '우주선', '🚀'],           // 20 (코너)
      ['city', '케이프타운', '케이프', '🐧', 'AF', 18], // 21
      ['gold', '황금열쇠', '황금', '🗝️'],               // 22
      ['city', '로마', '로마', '🏛️', 'EU1', 19],       // 23
      ['city', '파리', '파리', '🥐', 'EU1', 20],       // 24
      ['city', '베를린', '베를린', '🚪', 'EU1', 21],   // 25
      ['transit', '크루즈 여객선', '크루즈', '🚢', 'cruise'], // 26 (3칸 전진)
      ['city', '런던', '런던', '🎡', 'EU2', 22],       // 27
      ['city', '마드리드', '마드리', '💃', 'EU2', 23], // 28
      ['city', '암스테르담', '암스텔', '🌷', 'EU2', 24], // 29
      ['fund', '사회복지기금', '복지기금', '🎁'],       // 30 (코너: 기금 수령)
      ['city', '모스크바', '모스크', '⛪', 'EU2', 25], // 31
      ['gold', '황금열쇠', '황금', '🗝️'],               // 32
      ['city', '뉴욕', '뉴욕', '🗽', 'AM', 26],        // 33
      ['city', '시카고', '시카고', '🏢', 'AM', 26],    // 34
      ['city', '리우', '리우', '🏖️', 'AM', 28],        // 35
      ['gold', '황금열쇠', '황금', '🗝️'],               // 36
      ['city', '시드니', '시드니', '🦘', 'AM', 30],    // 37
      ['tour', '몰타 휴양지', '몰타', '🏖️', 0],        // 38 (휴식)
      ['gold', '황금열쇠', '황금', '🗝️']                // 39
    ];
    var TILES_CLASSIC = TILE_SPEC_CLASSIC.map(function (t, i) {
      var o = { i: i, type: t[0], name: t[1], short: t[2], emoji: t[3] };
      if (t[0] === 'city') { o.g = t[4]; o.price = t[5]; }
      if (t[0] === 'tour') o.amount = t[4];
      if (t[0] === 'transit') o.kind = t[4];
      return o;
    });

    function isClassic(s) { return !!(s && s.gameMode === 'classic'); }
    function tilesOf(s) { return isClassic(s) ? TILES_CLASSIC : TILES; }
    function sizeOf(s) {
      if (s && s.boardSize) return s.boardSize;
      return isClassic(s) ? SIZE_CLASSIC : SIZE_SPEED;
    }
    function jailIdxOf(s) { return isClassic(s) ? 10 : 7; }
    function travelIdxOf(s) { return isClassic(s) ? 20 : 14; }
    function groupsOf(s) { return isClassic(s) ? GROUPS_CLASSIC : GROUPS; }

    function aliveList(s) { var o = []; for (var i = 0; i < s.n; i++) if (!s.out[i]) o.push(i); return o; }
    function aliveCount(s) { return aliveList(s).length; }
    function isCity(i, s) { var ts = s ? tilesOf(s) : TILES; return !!(ts[i] && ts[i].type === 'city'); }
    function investValue(s, i) {
      var t = tilesOf(s)[i]; if (!t || t.type !== 'city') return 0;
      return t.price * (1 + (s.level[i] || 0)) + (s.landmark[i] ? t.price * 2 : 0);
    }
    function saleValue(s, i) { return Math.round(investValue(s, i) * 0.5); }
    function buyoutCost(i) { return Math.round(TILES[i].price * BUYOUT_MULT); }
    function tollOf(s, i) {
      var t = tilesOf(s)[i]; if (!t || t.type !== 'city') return 0;
      var lvl = s.level[i] || 0;
      var toll = Math.max(1, Math.round(t.price * TOLL_MULT[lvl]));
      if (s.landmark[i]) toll *= 2;
      var own = s.owner[i];
      if (own >= 0 && s.festivalSeat === own) toll *= 2;
      return toll;
    }
    function netWorth(s, seat) {
      var w = s.money[seat] || 0, sz = sizeOf(s);
      for (var i = 0; i < sz; i++) if (s.owner[i] === seat) w += investValue(s, i);
      return w;
    }

    function createState(cfg, rnd) {
      cfg = cfg || {};
      var plan = seatPlan(cfg, 4, 4);
      var n = plan.n;
      var classic = cfg.gameMode === 'classic';
      var sz = classic ? SIZE_CLASSIC : SIZE_SPEED;
      var mr = Number(cfg.maxRounds);
      var maxRounds = classic ? CLASSIC_MAX_ROUNDS : ([12, 15, 20].indexOf(mr) >= 0 ? mr : 15);
      var st = {
        n: n, humanCount: plan.humanCount, names: plan.names, bots: plan.bots,
        gameMode: classic ? 'classic' : 'speed', boardSize: sz,
        maxRounds: maxRounds, round: 1, turnCount: 0,
        money: [], pos: [], jail: [], escCards: [], out: [],
        owner: [], level: [], landmark: [],
        fund: 0,
        turn: 0, phase: 'roll', dice: null, doubles: 0, extraRoll: false, festivalSeat: -1,
        lastLanding: null, lastCard: null,
        over: false, result: null, log: [], notice: '', seq: 0
      };
      for (var i = 0; i < n; i++) { st.money.push(START_CASH); st.pos.push(0); st.jail.push(0); st.escCards.push(0); st.out.push(false); }
      for (var t = 0; t < sz; t++) { st.owner.push(-1); st.level.push(0); st.landmark.push(false); }
      st.log.push(classic
        ? ('🌍 세계일주 보드 👑 클래식 — 정통 40칸 부루마불 · ' + n + '명 · 출발 자금 ' + START_CASH + '만원 · 월급 ' + SALARY + '만원 · 최후 1인 승리 (안전 캡 ' + CLASSIC_MAX_ROUNDS + '라운드)')
        : ('🌍 세계일주 보드 시작 — ' + n + '명 · ' + maxRounds + '라운드 · 출발 자금 ' + START_CASH + '만원'));
      return st;
    }

    function finishSurvival(s, w) {
      var rows = [];
      for (var i = 0; i < s.n; i++) rows.push({ seat: i, worth: s.out[i] ? 0 : netWorth(s, i), out: !!s.out[i] });
      rows.sort(function (a, b) { return (a.out - b.out) || (b.worth - a.worth) || (a.seat - b.seat); });
      s.over = true; s.phase = 'result';
      s.result = { type: 'survival', winners: [w], max: netWorth(s, w), ranking: rows, reason: '최후 생존 우승! (남은 자산 ' + netWorth(s, w) + '만원)' };
      s.log.push('🏆 ' + s.names[w] + ' 님이 최후 생존으로 우승!');
    }
    function finishAssets(s) {
      var rows = [];
      for (var i = 0; i < s.n; i++) rows.push({ seat: i, worth: s.out[i] ? 0 : netWorth(s, i), out: !!s.out[i] });
      rows.sort(function (a, b) { return (a.out - b.out) || (b.worth - a.worth) || (a.seat - b.seat); });
      var max = -1, winners = [];
      for (i = 0; i < rows.length; i++) {
        if (rows[i].out) continue;
        if (rows[i].worth > max) { max = rows[i].worth; winners = [rows[i].seat]; }
        else if (rows[i].worth === max) winners.push(rows[i].seat);
      }
      if (!winners.length) { winners = [rows[0].seat]; max = rows[0].worth; }
      s.over = true; s.phase = 'result';
      var rc = isClassic(s) ? ('안전 라운드 캡 ' + CLASSIC_MAX_ROUNDS + ' 도달 — 총자산 1위 우승! (' + max + '만원)') : ('라운드 종료 — 총자산 1위 우승! (' + max + '만원)');
      s.result = { type: 'assets', winners: winners, max: max, ranking: rows, reason: rc };
      s.log.push('🏆 ' + (isClassic(s) ? '안전 라운드 캡 도달 — ' : '라운드 종료 — ') + '총자산 1위: ' + winners.map(function (w) { return s.names[w]; }).join(', ') + ' (' + max + '만원)');
    }
    function bankrupt(s, seat) {
      var sz = sizeOf(s);
      s.out[seat] = true; s.money[seat] = 0; s.jail[seat] = 0;
      for (var i = 0; i < sz; i++) if (s.owner[i] === seat) { s.owner[i] = -1; s.level[i] = 0; s.landmark[i] = false; }
      s.log.push('💀 ' + s.names[seat] + ' 님이 파산했어요!');
      var al = aliveList(s);
      if (al.length === 1) finishSurvival(s, al[0]);
      else if (al.length === 0) finishAssets(s);
    }
    function pay(s, seat, amount, creditor) {
      if (amount <= 0) return true;
      var sz = sizeOf(s), ts = tilesOf(s);
      var need = amount - s.money[seat];
      while (need > 0) {
        var pick = -1, pv = Infinity;
        for (var i = 0; i < sz; i++) {
          if (s.owner[i] !== seat) continue;
          var v = saleValue(s, i);
          if (v < pv) { pv = v; pick = i; }
        }
        if (pick < 0) break;
        s.money[seat] += pv; need -= pv;
        s.owner[pick] = -1; s.level[pick] = 0; s.landmark[pick] = false;
        s.log.push('🏚️ ' + s.names[seat] + ' 님이 현금 부족으로 ' + ts[pick].name + '을(를) ' + pv + '만원에 자동 매각');
      }
      if (s.money[seat] >= amount) {
        s.money[seat] -= amount;
        if (creditor >= 0) s.money[creditor] += amount;
        return true;
      }
      var left = s.money[seat];
      if (creditor >= 0) s.money[creditor] += left;
      s.money[seat] = 0;
      s.log.push('💸 ' + s.names[seat] + ' 님이 ' + amount + '만원을 낼 수 없어 파산!');
      bankrupt(s, seat);
      return false;
    }
    function sendToJail(s, seat) {
      s.jail[seat] = JAIL_TURNS; s.pos[seat] = jailIdxOf(s);
      s.phase = 'jail';
      s.extraRoll = false;
      s.log.push('🏝️ ' + s.names[seat] + ' 님이 무인도로 향했어요 — ' + JAIL_TURNS + '턴을 기다려야 해요.');
    }
    function nextAlive(s, from) {
      for (var k = 1; k <= s.n; k++) { var i = (from + k) % s.n; if (!s.out[i]) return i; }
      return -1;
    }
    function endTurnInternal(s) {
      if (s.over) return;
      var cur = s.turn, ns = nextAlive(s, cur);
      s.doubles = 0; s.extraRoll = false; s.dice = null;
      if (ns < 0) return;
      if (ns <= cur) s.round++;
      if (s.round > s.maxRounds) { finishAssets(s); return; }
      s.turn = ns; s.phase = s.jail[ns] > 0 ? 'jail' : 'roll'; s.turnCount++;
      s.log.push('▶ ' + s.names[ns] + ' 님 차례 (라운드 ' + s.round + '/' + s.maxRounds + ')' + (s.jail[ns] > 0 ? ' — 무인도 ' + s.jail[ns] + '턴 남음' : ''));
    }

    /* ---- 황금열쇠 공통 ---- */
    function taxPay(s, seat, amt) {
      var ok = pay(s, seat, amt, -1);
      if (s.over) return ok;
      if (!ok && s.turn === seat && s.phase !== 'jail') endTurnInternal(s);
      return ok;
    }
    function fundPay(s, seat, amt) {
      var ok = pay(s, seat, amt, -1);
      if (ok && !s.over) s.fund = (s.fund || 0) + amt;
      if (!ok && !s.over && s.turn === seat && s.phase !== 'jail') endTurnInternal(s);
      return ok;
    }
    function countCitiesOf(s, seat) {
      var c = 0, sz = sizeOf(s), ts = tilesOf(s);
      for (var i = 0; i < sz; i++) if (s.owner[i] === seat && ts[i].type === 'city') c++;
      return c;
    }
    function countHotelsOf(s, seat) {
      var c = 0, sz = sizeOf(s), ts = tilesOf(s);
      for (var i = 0; i < sz; i++) if (s.owner[i] === seat && ts[i].type === 'city' && (s.level[i] || 0) >= 3) c++;
      return c;
    }

    /* ---- 황금열쇠 (⚡ 스피드 14종) ---- */
    var GOLD_CARDS = [
      { id: 0, title: '은행 배당금', text: '은행에서 15만원을 받습니다.', fn: function (s, seat) { s.money[seat] += 15; } },
      { id: 1, title: '지역 축제 보조금', text: '보조금 10만원을 받습니다.', fn: function (s, seat) { s.money[seat] += 10; } },
      { id: 2, title: '재산세', text: '재산세 8만원을 냅니다.', fn: function (s, seat) { taxPay(s, seat, 8); } },
      { id: 3, title: '무인도 탈출권', text: '무인도 탈출권을 1장 받습니다.', fn: function (s, seat) { s.escCards[seat] += 1; } },
      { id: 4, title: '출발지로 이동', text: '출발지로 돌아가 월급 20만원을 받습니다.', fn: function (s, seat) { s.pos[seat] = 0; s.money[seat] += SALARY; } },
      { id: 5, title: '대륙 횡단 열차', text: '시계 방향으로 5칸 이동합니다.', fn: function (s, seat, r, depth) { if (depth < 2 && !s.over) moveSteps(s, seat, 5, depth + 1, r); } },
      { id: 6, title: '월급 두 배', text: '월급 보너스 20만원을 받습니다.', fn: function (s, seat) { s.money[seat] += 20; } },
      { id: 7, title: '과속 딱지', text: '벌금 5만원을 냅니다.', fn: function (s, seat) { taxPay(s, seat, 5); } },
      { id: 8, title: '생일 축하', text: '모든 플레이어에게 3만원씩 받습니다.', fn: function (s, seat) {
          for (var i = 0; i < s.n && !s.over; i++) if (i !== seat && !s.out[i]) pay(s, i, 3, seat);
        } },
      { id: 9, title: '병원비', text: '병원비 8만원을 냅니다.', fn: function (s, seat) { taxPay(s, seat, 8); } },
      { id: 10, title: '보험금 수령', text: '보험금 12만원을 받습니다.', fn: function (s, seat) { s.money[seat] += 12; } },
      { id: 11, title: '주식 배당금', text: '배당금 7만원을 받습니다.', fn: function (s, seat) { s.money[seat] += 7; } },
      { id: 12, title: '무인도 유배', text: '무인도로 가서 3턴을 기다립니다.', fn: function (s, seat) { sendToJail(s, seat); } },
      { id: 13, title: '도시 청소 지원금', text: '가진 도시 1곳당 2만원을 받습니다.', fn: function (s, seat) {
          s.money[seat] += countCitiesOf(s, seat) * 2;
        } }
    ];

    /* ---- 👑 클래식 황금열쇠 22종 (세금·기부금은 사회복지기금에 적립) ---- */
    var GOLD_CARDS_CLASSIC = [
      { id: 0, title: '은행 배당금', text: '은행에서 15만원을 받습니다.', fn: function (s, seat) { s.money[seat] += 15; } },
      { id: 1, title: '지역 축제 보조금', text: '축제 보조금 10만원을 받습니다.', fn: function (s, seat) { s.money[seat] += 10; } },
      { id: 2, title: '재산세', text: '재산세 8만원을 내고 사회복지기금에 적립됩니다.', fn: function (s, seat) { fundPay(s, seat, 8); } },
      { id: 3, title: '무인도 탈출권', text: '무인도 탈출권을 1장 받습니다.', fn: function (s, seat) { s.escCards[seat] += 1; } },
      { id: 4, title: '출발지로 이동', text: '출발지로 돌아가 월급 20만원을 받습니다.', fn: function (s, seat) { s.pos[seat] = 0; s.money[seat] += SALARY; } },
      { id: 5, title: '대륙 횡단 열차', text: '시계 방향으로 5칸 이동합니다.', fn: function (s, seat, r, depth) { if (depth < 2 && !s.over) moveSteps(s, seat, 5, depth + 1, r); } },
      { id: 6, title: '월급 두 배', text: '월급 보너스 20만원을 받습니다.', fn: function (s, seat) { s.money[seat] += 20; } },
      { id: 7, title: '과속 딱지', text: '벌금 5만원을 내고 사회복지기금에 적립됩니다.', fn: function (s, seat) { fundPay(s, seat, 5); } },
      { id: 8, title: '생일 축하', text: '모든 플레이어에게 3만원씩 받습니다.', fn: function (s, seat) {
          for (var i = 0; i < s.n && !s.over; i++) if (i !== seat && !s.out[i]) pay(s, i, 3, seat);
        } },
      { id: 9, title: '병원비', text: '병원비 8만원을 냅니다.', fn: function (s, seat) { taxPay(s, seat, 8); } },
      { id: 10, title: '보험금 수령', text: '보험금 12만원을 받습니다.', fn: function (s, seat) { s.money[seat] += 12; } },
      { id: 11, title: '주식 배당금', text: '배당금 7만원을 받습니다.', fn: function (s, seat) { s.money[seat] += 7; } },
      { id: 12, title: '무인도 유배', text: '무인도로 가서 3턴을 기다립니다.', fn: function (s, seat) { sendToJail(s, seat); } },
      { id: 13, title: '도시 청소 지원금', text: '가진 도시 1곳당 2만원을 받습니다.', fn: function (s, seat) { s.money[seat] += countCitiesOf(s, seat) * 2; } },
      { id: 14, title: '사회복지기금 기부', text: '사회복지기금에 10만원을 기부합니다.', fn: function (s, seat) { fundPay(s, seat, 10); } },
      { id: 15, title: '국제 박람회 개최', text: '내 도시를 박람회장으로! 가진 도시 1곳당 3만원을 받습니다.', fn: function (s, seat) { s.money[seat] += countCitiesOf(s, seat) * 3; } },
      { id: 16, title: '노벨상 수상', text: '상금 20만원을 받습니다.', fn: function (s, seat) { s.money[seat] += 20; } },
      { id: 17, title: '호텔 리모델링 지원금', text: '호텔(최고 등급) 1곳당 10만원을 받습니다.', fn: function (s, seat) { s.money[seat] += countHotelsOf(s, seat) * 10; } },
      { id: 18, title: '문화유산 답사', text: '답사 비용 5만원을 내고 사회복지기금에 적립됩니다.', fn: function (s, seat) { fundPay(s, seat, 5); } },
      { id: 19, title: '세금 환급', text: '세금 환급 10만원을 받습니다.', fn: function (s, seat) { s.money[seat] += 10; } },
      { id: 20, title: '도시 재개발 보조금', text: '가진 도시 1곳당 4만원을 받습니다.', fn: function (s, seat) { s.money[seat] += countCitiesOf(s, seat) * 4; } },
      { id: 21, title: '크루즈 승선', text: '크루즈를 타고 시계 방향으로 3칸 이동합니다.', fn: function (s, seat, r, depth) { if (depth < 2 && !s.over) moveSteps(s, seat, 3, depth + 1, r); } }
    ];

    function drawGold(s, seat, r, depth) {
      var cards = isClassic(s) ? GOLD_CARDS_CLASSIC : GOLD_CARDS;
      var id = Math.abs(Math.floor(r() * cards.length)) % cards.length;
      var c = cards[id];
      s.lastCard = { id: c.id, title: c.title, text: c.text };
      s.log.push('🗝️ ' + s.names[seat] + ' 황금열쇠 — ' + c.title + ': ' + c.text);
      s.phase = 'act';
      c.fn(s, seat, r, depth || 0);
    }

    function moveSteps(s, seat, steps, depth, r) {
      var sz = sizeOf(s);
      for (var k = 0; k < steps; k++) {
        s.pos[seat] = (s.pos[seat] + 1) % sz;
        if (s.pos[seat] === 0) { s.money[seat] += SALARY; s.log.push('💰 ' + s.names[seat] + ' 님이 출발을 지나 월급 ' + SALARY + '만원을 받았어요.'); }
      }
      landOn(s, seat, s.pos[seat], depth, r);
    }

    function landOn(s, seat, idx, depth, r) {
      var ts = tilesOf(s);
      var t = ts[idx];
      s.lastLanding = { seat: seat, idx: idx, type: t.type, name: t.name };
      s.phase = 'act';
      if (t.type === 'city') {
        var ow = s.owner[idx];
        if (ow < 0) {
          s.log.push('🏙️ ' + s.names[seat] + ' 님이 ' + t.name + '에 도착 — 빈 땅 (' + t.price + '만원). 구매하거나 턴을 넘기세요.');
        } else if (ow === seat) {
          s.log.push('🏠 ' + s.names[seat] + ' 님이 내 도시 ' + t.name + '에 도착 — 증축할 수 있어요. (현재 ' + LEVEL_KR[s.level[idx]] + ')');
        } else {
          var toll = tollOf(s, idx);
          s.lastLanding.toll = toll; s.lastLanding.owner = ow;
          s.log.push('💸 ' + s.names[seat] + ' 님이 ' + s.names[ow] + ' 님의 ' + t.name + '에 입장 — 통행료 ' + toll + '만원');
          var paid = pay(s, seat, toll, ow);
          if (s.over) return;
          if (!paid) { if (s.turn === seat) endTurnInternal(s); return; }
        }
      } else if (t.type === 'gold') {
        drawGold(s, seat, r, depth);
      } else if (t.type === 'tax') {
        s.log.push('🧾 ' + s.names[seat] + ' 님이 세금 ' + t.amount + '만원을 냈어요.');
        taxPay(s, seat, t.amount);
      } else if (t.type === 'fund') {
        if (isClassic(s)) {
          /* 👑 클래식 코너: 사회복지기금에 쌓인 돈을 수령 */
          var pot = s.fund || 0;
          s.fund = 0; s.money[seat] += pot;
          s.log.push(pot > 0 ? ('🎁 ' + s.names[seat] + ' 님이 사회복지기금 ' + pot + '만원을 받았어요!') : '🎁 사회복지기금이 비어 있어요.');
        } else {
          s.log.push('🎁 ' + s.names[seat] + ' 님이 복지기금 ' + t.amount + '만원을 기부했어요.');
          taxPay(s, seat, t.amount);
        }
      } else if (t.type === 'tour') {
        if (t.amount > 0) {
          s.money[seat] += t.amount;
          s.log.push('🏜️ ' + s.names[seat] + ' 님이 ' + t.name + ' 관광 수입으로 ' + t.amount + '만원을 받았어요.');
        } else {
          s.log.push('🏖️ ' + s.names[seat] + ' 님이 ' + t.name + '에서 한숨 돌렸어요. (아무 일 없음)');
        }
      } else if (t.type === 'transit') {
        if (t.kind === 'airport') {
          s.pos[seat] = 0; s.money[seat] += SALARY;
          s.lastLanding = { seat: seat, idx: 0, type: 'start', name: '출발 (국제공항 경유)' };
          s.log.push('✈️ ' + s.names[seat] + ' 님이 국제공항에서 출발지로 날아가 월급 ' + SALARY + '만원을 받았어요.');
        } else {
          s.log.push('🚢 ' + s.names[seat] + ' 님이 크루즈 여객선을 타고 3칸 앞으로 이동!');
          if (depth < 2 && !s.over) moveSteps(s, seat, 3, depth + 1, r);
        }
      } else if (t.type === 'island') {
        sendToJail(s, seat);
        if (!s.over && s.turn === seat) endTurnInternal(s);
      } else if (t.type === 'travel') {
        s.phase = depth > 0 ? 'act' : 'travel';
        s.log.push('🚀 ' + s.names[seat] + ' 님이 우주여행에 도착 — ' + (depth > 0 ? '이번에는 이동하지 않아요.' : '원하는 도시로 이동할 수 있어요!'));
      } else if (t.type === 'festival') {
        s.festivalSeat = seat;
        s.log.push('🏅 ' + s.names[seat] + ' 님이 올림픽 개최! 다음 올림픽까지 내 도시 통행료가 2배예요.');
      } else if (t.type === 'start') {
        s.money[seat] += SALARY;
        s.log.push('🚩 ' + s.names[seat] + ' 님이 출발에 정확히 도착 — 도착 보너스 ' + SALARY + '만원!');
      }
    }

    function done(s, st) {
      if (s.log && s.log.length > 160) s.log = s.log.slice(-160);
      s.seq = (st.seq || 0) + 1;
      return s;
    }

    function dispatch(st, act, rnd) {
      if (!act || !st || st.over) return st;
      var r = rnd || Math.random;
      var s = clone(st);
      var seat = act.seat;
      var me = s.turn;
      if (me < 0 || me >= s.n) return st;
      var sz = sizeOf(s), ts = tilesOf(s);
      var classic = isClassic(s);

      if (act.type === 'roll') {
        if (s.phase !== 'roll' || seat !== me || s.out[me]) return st;
        var d1 = 1 + Math.floor(r() * 6), d2 = 1 + Math.floor(r() * 6);
        s.dice = [d1, d2];
        if (d1 === d2) {
          s.doubles++;
          if (s.doubles >= 3) {
            s.log.push('🎲🎲🎲 ' + s.names[me] + ' 님이 3연속 더블! 무인도로 향합니다.');
            sendToJail(s, me);
            endTurnInternal(s);
            return done(s, st);
          }
          s.extraRoll = true;
        }
        s.log.push('🎲 ' + s.names[me] + ' 님 주사위: ' + d1 + ' + ' + d2 + ' = ' + (d1 + d2) + (d1 === d2 ? ' (더블! 한 번 더)' : ''));
        moveSteps(s, me, d1 + d2, 0, r);
        if (!s.over && s.turn === me && s.jail[me] > 0) endTurnInternal(s);
        return done(s, st);
      }
      if (act.type === 'jailBail') {
        if (s.phase !== 'jail' || seat !== me || s.jail[me] <= 0) return st;
        if (s.money[me] < BAIL) return st;
        s.money[me] -= BAIL; s.jail[me] = 0; s.phase = 'roll';
        s.log.push('💰 ' + s.names[me] + ' 님이 보석금 ' + BAIL + '만원을 내고 무인도에서 나왔어요.');
        return done(s, st);
      }
      if (act.type === 'jailCard') {
        if (s.phase !== 'jail' || seat !== me || s.jail[me] <= 0 || s.escCards[me] <= 0) return st;
        s.escCards[me] -= 1; s.jail[me] = 0; s.phase = 'roll';
        s.log.push('🎫 ' + s.names[me] + ' 님이 무인도 탈출권을 사용했어요.');
        return done(s, st);
      }
      if (act.type === 'jailRoll') {
        if (s.phase !== 'jail' || seat !== me || s.jail[me] <= 0) return st;
        var j1 = 1 + Math.floor(r() * 6), j2 = 1 + Math.floor(r() * 6);
        s.dice = [j1, j2];
        if (j1 === j2) {
          s.jail[me] = 0; s.extraRoll = false; s.doubles = 0;
          s.log.push('🎲 ' + s.names[me] + ' 님이 더블(' + j1 + ', ' + j2 + ')로 무인도를 탈출!');
          moveSteps(s, me, j1 + j2, 0, r);
          if (!s.over && s.turn === me && s.jail[me] > 0) endTurnInternal(s);
        } else {
          s.jail[me] -= 1;
          s.log.push('🎲 무인도 탈출 실패 (' + j1 + ', ' + j2 + ') — ' + (s.jail[me] > 0 ? '앞으로 ' + s.jail[me] + '턴 더 기다려요.' : '다음 턴에 풀려나요.'));
          endTurnInternal(s);
        }
        return done(s, st);
      }
      if (act.type === 'travel') {
        if (s.phase !== 'travel' || seat !== me) return st;
        var ti = act.idx;
        if (!(ti >= 0 && ti < sz) || ti === travelIdxOf(s)) return st;
        if (classic && ts[ti].type !== 'city') return st;
        s.pos[me] = ti;
        s.log.push('🚀 ' + s.names[me] + ' 님이 우주여행으로 ' + ts[ti].name + '에 이동!');
        landOn(s, me, ti, 1, r);
        if (!s.over && s.turn === me && s.jail[me] > 0) endTurnInternal(s);
        return done(s, st);
      }
      if (act.type === 'buy' || act.type === 'build' || act.type === 'landmark' || act.type === 'buyout' || act.type === 'sell') {
        if (act.type !== 'sell' && s.phase !== 'act') return st;
        if (act.type === 'sell' && s.phase !== 'act' && s.phase !== 'roll') return st;
        if (seat !== me) return st;
        if (classic && (act.type === 'landmark' || act.type === 'buyout')) return st; // 클래식: 랜드마크·인수 없음
        var idx = act.idx;
        if (!(idx >= 0 && idx < sz) || ts[idx].type !== 'city') return st;
        var tt = ts[idx];
        if (act.type === 'sell') {
          if (s.owner[idx] !== me) return st;
          var sv = saleValue(s, idx);
          s.money[me] += sv; s.owner[idx] = -1; s.level[idx] = 0; s.landmark[idx] = false;
          s.log.push('💸 ' + s.names[me] + ' 님이 ' + tt.name + '을(를) ' + sv + '만원에 매각했어요.');
          return done(s, st);
        }
        if (idx !== s.pos[me]) return st;
        if (act.type === 'buy') {
          if (s.owner[idx] >= 0 || s.money[me] < tt.price) return st;
          s.money[me] -= tt.price; s.owner[idx] = me; s.level[idx] = 0; s.landmark[idx] = false;
          s.log.push('🏠 ' + s.names[me] + ' 님이 ' + tt.name + '을(를) ' + tt.price + '만원에 구매! (통행료 ' + tollOf(s, idx) + '만원)');
          return done(s, st);
        }
        if (act.type === 'build') {
          if (s.owner[idx] !== me || s.level[idx] >= 3 || s.money[me] < tt.price) return st;
          s.money[me] -= tt.price; s.level[idx]++;
          s.log.push('🏗️ ' + s.names[me] + ' 님이 ' + tt.name + '을(를) [' + LEVEL_KR[s.level[idx]] + ']으로 증축! (통행료 ' + tollOf(s, idx) + '만원)');
          return done(s, st);
        }
        if (act.type === 'landmark') {
          if (s.owner[idx] !== me || s.level[idx] !== 3 || s.landmark[idx] || s.money[me] < tt.price * 2) return st;
          s.money[me] -= tt.price * 2; s.landmark[idx] = true;
          s.log.push('🗼 ' + s.names[me] + ' 님이 ' + tt.name + '에 랜드마크 건설! (통행료 ' + tollOf(s, idx) + '만원)');
          return done(s, st);
        }
        if (act.type === 'buyout') {
          var oc = s.owner[idx];
          var bc = buyoutCost(idx);
          if (oc < 0 || oc === me || s.level[idx] !== 0 || s.landmark[idx] || s.money[me] < bc) return st;
          s.money[me] -= bc; s.money[oc] += bc; s.owner[idx] = me; s.level[idx] = 0;
          s.log.push('🤝 ' + s.names[me] + ' 님이 ' + s.names[oc] + ' 님의 ' + tt.name + '을(를) ' + bc + '만원에 인수!');
          return done(s, st);
        }
      }
      if (act.type === 'endTurn') {
        if (s.phase !== 'act' || seat !== me) return st;
        if (s.extraRoll) {
          s.extraRoll = false; s.phase = 'roll';
          s.log.push('🎲 더블 보너스 — ' + s.names[me] + ' 님이 한 번 더 굴려요!');
          return done(s, st);
        }
        endTurnInternal(s);
        return done(s, st);
      }
      return st;
    }

    function botAction(st, seat) {
      var s = st;
      if (!s || s.over || s.phase === 'result') return null;
      if (seat == null) seat = s.turn;
      if (s.turn !== seat || s.out[seat]) return null;
      var ph = s.phase, idx = s.pos[seat], ts = tilesOf(s), sz = sizeOf(s), t = ts[idx];
      var classic = isClassic(s);
      if (ph === 'roll') return { type: 'roll', seat: seat };
      if (ph === 'jail') {
        if (s.escCards[seat] > 0) return { type: 'jailCard', seat: seat };
        if (s.money[seat] >= BAIL + 12) return { type: 'jailBail', seat: seat };
        return { type: 'jailRoll', seat: seat };
      }
      if (ph === 'travel') {
        var best = -1, bv = -1;
        for (var i = 0; i < sz; i++) {
          var tt = ts[i];
          if (tt.type === 'city' && s.owner[i] < 0 && s.money[seat] >= tt.price + 6 && tt.price > bv) { bv = tt.price; best = i; }
        }
        if (best < 0) {
          for (var i2 = 0; i2 < sz; i2++) if (ts[i2].type === 'city' && s.owner[i2] < 0) { best = i2; break; }
        }
        if (best < 0) best = classic ? 1 : 0;
        return { type: 'travel', seat: seat, idx: best };
      }
      if (ph === 'act') {
        if (t.type === 'city') {
          if (s.owner[idx] < 0) {
            if (s.money[seat] >= t.price + 6) return { type: 'buy', seat: seat, idx: idx };
          } else if (s.owner[idx] === seat) {
            if (s.level[idx] < 3 && s.money[seat] >= t.price + 15) return { type: 'build', seat: seat, idx: idx };
            if (!classic && s.level[idx] === 3 && !s.landmark[idx] && s.money[seat] >= t.price * 2 + 25) return { type: 'landmark', seat: seat, idx: idx };
          } else if (!classic && s.level[idx] === 0 && !s.landmark[idx]) {
            var cost = buyoutCost(idx);
            if (s.money[seat] >= cost + 20) return { type: 'buyout', seat: seat, idx: idx };
          }
        }
        return { type: 'endTurn', seat: seat };
      }
      return null;
    }

    function projectWorldTrip(s) { return s; } // 모든 정보 공개 (현금·도시·건물)

    return {
      SALARY: SALARY, START_CASH: START_CASH, BAIL: BAIL, JAIL_TURNS: JAIL_TURNS, TOLL_MULT: TOLL_MULT,
      LEVEL_KR: LEVEL_KR, LEVEL_EMOJI: LEVEL_EMOJI, GROUPS: GROUPS, TILES: TILES, GOLD_CARDS: GOLD_CARDS,
      GROUPS_CLASSIC: GROUPS_CLASSIC, TILES_CLASSIC: TILES_CLASSIC, GOLD_CARDS_CLASSIC: GOLD_CARDS_CLASSIC,
      SIZE_SPEED: SIZE_SPEED, SIZE_CLASSIC: SIZE_CLASSIC, CLASSIC_MAX_ROUNDS: CLASSIC_MAX_ROUNDS,
      isClassic: isClassic, tilesOf: tilesOf, sizeOf: sizeOf, groupsOf: groupsOf,
      aliveList: aliveList, aliveCount: aliveCount, isCity: isCity, investValue: investValue, saleValue: saleValue,
      buyoutCost: buyoutCost, tollOf: tollOf, netWorth: netWorth,
      createState: createState, dispatch: dispatch, botAction: botAction, projectForPlayer: projectWorldTrip
    };
  })();

  /* =====================================================================
     20. 타일 멜드 (TileMeld) — 1~4인 (1인 → AI 봇 3명 4인전) · 루미큐브 방식
     - 4색(빨강·파랑·노랑·검정) 1~13 각 2장 + 조커 2장 = 106장 · 각자 14장 시작
     - 그룹(같은 숫자 · 서로 다른 색 3~4장) & 런(같은 색 · 연속 숫자 3장 이상) — 조커 치환 포함
     - 최초 등록: 내 손패만으로 합 30점 이상 (테이블 세트는 건드리지 않음)
     - 등록 후: 테이블 세트 분해·합체·재배치 후 확정 (내 손에서 1장 이상 냈을 때만 성공)
     - 낼 타일 없으면 1장 뽑고 턴 넘김 · 손패 0장이면 우승 · 덱 소진 시 남은 점수 최저 우승
     ===================================================================== */
  var TileMeld = (function () {
    var COLORS = ['red', 'blue', 'yellow', 'black'];
    var COLOR_KR = ['빨강', '파랑', '노랑', '검정'];
    var JOKER_A = 104, JOKER_B = 105, TOTAL = 106, HAND_SIZE = 14, FIRST_MIN = 30, JOKER_PTS = 30;
    function isJoker(id) { return id === JOKER_A || id === JOKER_B; }
    function tileOf(id) {
      if (isJoker(id)) return { c: 4, v: 0, joker: true, id: id };
      var c = Math.floor(id / 26), r = id % 26;
      return { c: c, v: Math.floor(r / 2) + 1, joker: false, copy: r % 2, id: id };
    }
    function tilePts(id) { var t = tileOf(id); return t.joker ? JOKER_PTS : t.v; }
    function tileLabel(id) { var t = tileOf(id); return t.joker ? '★' : String(t.v); }
    function sortHand(ids) {
      return ids.slice().sort(function (a, b) {
        var x = tileOf(a), y = tileOf(b);
        if (x.joker !== y.joker) return x.joker ? 1 : -1;
        if (x.joker) return a - b;
        return (x.c - y.c) || (x.v - y.v) || (a - b);
      });
    }
    function sortSet(ids) {
      return ids.slice().sort(function (a, b) {
        var x = tileOf(a), y = tileOf(b);
        if (x.joker !== y.joker) return x.joker ? 1 : -1;
        if (x.joker) return a - b;
        return (x.v - y.v) || (x.c - y.c) || (a - b);
      });
    }
    function handPoints(hand) { var v = 0; for (var i = 0; i < hand.length; i++) v += tilePts(hand[i]); return v; }

    /* 세트 판정: 'group' | 'run' | null (조커 치환 포함) */
    function analyzeSet(ids) {
      if (!Array.isArray(ids) || ids.length < 3 || ids.length > 13) return null;
      var nat = [], jokers = 0, seen = {}, i;
      for (i = 0; i < ids.length; i++) {
        var id = ids[i];
        if (typeof id !== 'number' || id < 0 || id >= TOTAL || Math.floor(id) !== id) return null;
        if (seen[id]) return null;
        seen[id] = 1;
        if (isJoker(id)) jokers++;
        else nat.push(tileOf(id));
      }
      if (!nat.length) return null;
      /* 그룹: 같은 숫자 · 서로 다른 색 (3~4장) */
      var gv = nat[0].v, gok = true, cols = {};
      for (i = 0; i < nat.length; i++) {
        if (nat[i].v !== gv || cols[nat[i].c]) { gok = false; break; }
        cols[nat[i].c] = 1;
      }
      if (gok && ids.length <= 4) return 'group';
      /* 런: 같은 색 · 연속 숫자 (3장 이상) */
      var rc = nat[0].c, rok = true, vals = [];
      for (i = 0; i < nat.length; i++) {
        if (nat[i].c !== rc) { rok = false; break; }
        vals.push(nat[i].v);
      }
      if (rok) {
        vals.sort(function (a, b) { return a - b; });
        var dup = false;
        for (i = 1; i < vals.length; i++) if (vals[i] === vals[i - 1]) dup = true;
        if (!dup) {
          var holes = (vals[vals.length - 1] - vals[0] + 1) - vals.length;
          var rest = jokers - holes;
          var slots = (vals[0] - 1) + (13 - vals[vals.length - 1]);
          if (holes >= 0 && rest >= 0 && rest <= slots) return 'run';
        }
      }
      return null;
    }
    function isValidSet(ids) { return analyzeSet(ids) !== null; }
    function setPoints(ids) { var v = 0; for (var i = 0; i < ids.length; i++) v += tilePts(ids[i]); return v; }

    function createState(cfg, rnd) {
      cfg = cfg || {};
      var r = rnd || Math.random;
      var plan = seatPlan(cfg, 4, 4);
      var n = plan.n;
      var all = [];
      for (var i = 0; i < TOTAL; i++) all.push(i);
      var deck = shuffle(all, r);
      var hands = [];
      for (var p = 0; p < n; p++) hands.push([]);
      for (var k = 0; k < HAND_SIZE; k++) for (var q = 0; q < n; q++) hands[q].push(deck.pop());
      for (p = 0; p < n; p++) hands[p] = sortHand(hands[p]);
      var tmMode = cfg.gameMode === 'speed' ? 'speed' : 'classic';
      var st = {
        n: n, humanCount: plan.humanCount, names: plan.names, bots: plan.bots, gameMode: tmMode,
        firstMin: tmMode === 'speed' ? 15 : FIRST_MIN,
        deck: deck, hands: hands, table: [], initialDone: hands.map(function () { return false; }),
        turn: 0, phase: 'play', over: false, result: null, lastConfirm: null,
        log: [], notice: '', seq: 0
      };
      st.log.push('🧩 타일 멜드 시작 — 106타일 · ' + n + '명 손패 ' + HAND_SIZE + '장 · 최초 등록 ' + st.firstMin + '점 이상!');
      return st;
    }

    function multiset(list) { var m = {}; for (var i = 0; i < list.length; i++) m[list[i]] = (m[list[i]] || 0) + 1; return m; }
    function sameMultiset(a, b) {
      if (a.length !== b.length) return false;
      var ma = multiset(a), mb = multiset(b), k;
      for (k in ma) if (ma[k] !== mb[k]) return false;
      for (k in mb) if (ma[k] !== mb[k]) return false;
      return true;
    }
    function tileKey(ids) { return ids.slice().sort(function (a, b) { return a - b; }).join(','); }

    /* 확정 검증 — 실패 시 {ok:false, error} */
    function validatePlay(s, seat, table, hand) {
      if (!Array.isArray(table) || !Array.isArray(hand)) return { ok: false, error: '잘못된 요청이에요.' };
      if (!(seat >= 0 && seat < s.n)) return { ok: false, error: '플레이어를 찾을 수 없어요.' };
      var h0 = s.hands[seat], t0 = s.table, i, j;
      var flatT = [];
      for (i = 0; i < table.length; i++) {
        var set = table[i];
        if (!Array.isArray(set)) return { ok: false, error: '세트 형식이 잘못됐어요.' };
        if (!set.length) return { ok: false, error: '빈 세트가 있어요.' };
        for (j = 0; j < set.length; j++) flatT.push(set[j]);
      }
      var flat0 = [];
      for (i = 0; i < t0.length; i++) for (j = 0; j < t0[i].length; j++) flat0.push(t0[i][j]);
      for (i = 0; i < h0.length; i++) flat0.push(h0[i]);
      var combined = flatT.concat(hand);
      var seen = {};
      for (i = 0; i < combined.length; i++) {
        var id = combined[i];
        if (typeof id !== 'number' || id < 0 || id >= TOTAL || Math.floor(id) !== id) return { ok: false, error: '없는 타일이에요.' };
        if (seen[id]) return { ok: false, error: '같은 타일이 두 번 들어갔어요.' };
        seen[id] = 1;
      }
      if (!sameMultiset(combined, flat0)) return { ok: false, error: '타일 구성이 원래와 달라요.' };
      var h0set = {};
      for (i = 0; i < h0.length; i++) h0set[h0[i]] = 1;
      for (i = 0; i < hand.length; i++) if (!h0set[hand[i]]) return { ok: false, error: '테이블 타일은 손으로 가져올 수 없어요.' };
      if (hand.length >= h0.length) return { ok: false, error: '손에서 타일을 1장 이상 내야 해요.' };
      for (i = 0; i < table.length; i++) if (!isValidSet(table[i])) return { ok: false, error: (i + 1) + '번 세트가 그룹·런 규칙에 맞지 않아요.' };
      if (!s.initialDone[seat]) {
        if (table.length < t0.length) return { ok: false, error: '최초 등록 전에는 테이블 세트를 바꿀 수 없어요.' };
        for (i = 0; i < t0.length; i++) if (tileKey(table[i]) !== tileKey(t0[i])) return { ok: false, error: '최초 등록 전에는 테이블 세트를 건드릴 수 없어요.' };
        var sum = 0;
        for (i = t0.length; i < table.length; i++) for (j = 0; j < table[i].length; j++) {
          var tid = table[i][j];
          if (!h0set[tid]) return { ok: false, error: '최초 등록은 내 손패만으로 해야 해요.' };
          sum += tilePts(tid);
        }
        var fmin = s.firstMin || FIRST_MIN;
        if (sum < fmin) return { ok: false, error: '최초 등록은 합 ' + fmin + '점 이상이어야 해요. (현재 ' + sum + '점)' };
        return { ok: true, played: h0.length - hand.length, first: true };
      }
      return { ok: true, played: h0.length - hand.length, first: false };
    }

    function endByPoints(s) {
      var scores = [], best = -1, winners = [], i;
      for (i = 0; i < s.n; i++) scores.push(handPoints(s.hands[i]));
      for (i = 0; i < s.n; i++) {
        if (best < 0 || scores[i] < best) { best = scores[i]; winners = [i]; }
        else if (scores[i] === best) winners.push(i);
      }
      s.over = true; s.phase = 'over';
      s.result = { type: 'deckEmpty', winners: winners, winner: winners[0], scores: scores, reason: '덱 소진 — 남은 타일 점수가 가장 낮은 사람 우승! (' + best + '점)' };
      s.log.push('🏆 ' + winners.map(function (w) { return s.names[w]; }).join(', ') + ' — ' + s.result.reason);
    }
    function done(s, st) {
      if (s.log && s.log.length > 140) s.log = s.log.slice(-140);
      s.seq = (st.seq || 0) + 1;
      return s;
    }

    function dispatch(st, act, rnd) {
      if (!act || !st || st.over || st.phase === 'over') return st;
      var s = clone(st);
      var seat = act.seat;
      if (act.type === 'draw') {
        if (seat !== s.turn) return st;
        if (!s.deck.length) { endByPoints(s); return done(s, st); }
        var drew = s.deck.pop();
        s.hands[s.turn].push(drew);
        s.hands[s.turn] = sortHand(s.hands[s.turn]);
        s.log.push('🃏 ' + s.names[s.turn] + ' 님이 타일 1장을 뽑았어요.');
        s.turn = (s.turn + 1) % s.n;
        return done(s, st);
      }
      if (act.type === 'confirm') {
        if (seat !== s.turn) return st;
        var table = act.table.map(function (x) { return Array.isArray(x) ? x.slice() : x; });
        var hand = Array.isArray(act.hand) ? act.hand.slice() : [];
        var vr = validatePlay(s, seat, table, hand);
        if (!vr.ok) return st;
        var normTable = table.map(function (x) { return sortSet(x); });
        s.table = normTable.splice(0, normTable.length);
        s.hands[seat] = sortHand(hand);
        s.initialDone[seat] = true;
        s.lastConfirm = { seat: seat, played: vr.played, sets: s.table.length, first: vr.first };
        s.log.push('✅ ' + s.names[seat] + ' 님이 타일 ' + vr.played + '장을 내려놨어요. (테이블 ' + s.table.length + '세트)' + (vr.first ? ' — 최초 등록 완료!' : ''));
        if (s.hands[seat].length === 0) {
          s.over = true; s.phase = 'over';
          s.result = { type: 'empty', winner: seat, winners: [seat], reason: '손패 0장 달성!', scores: s.hands.map(function (h) { return handPoints(h); }) };
          s.log.push('🏆 ' + s.names[seat] + ' 님이 손패를 모두 비워 우승!');
          return done(s, st);
        }
        s.turn = (s.turn + 1) % s.n;
        return done(s, st);
      }
      return st;
    }

    /* ---------- AI 봇 ---------- */
    function enumerateMelds(tiles) {
      var jokers = [], byColor = [[], [], [], []], i, c, v;
      for (i = 0; i < tiles.length; i++) {
        var t = tileOf(tiles[i]);
        if (t.joker) jokers.push(tiles[i]);
        else if (!byColor[t.c][t.v]) byColor[t.c][t.v] = tiles[i];
      }
      var jk = jokers.length, cands = [];
      /* 런 후보 */
      for (c = 0; c < 4; c++) {
        for (var st0 = 1; st0 <= 13; st0++) {
          for (var en = st0 + 2; en <= 13; en++) {
            var ids = [], missing = 0, sum = 0;
            for (v = st0; v <= en; v++) { if (byColor[c][v]) ids.push(byColor[c][v]); else missing++; sum += v; }
            if (missing > jk) break;
            if (!ids.length) continue;
            var full = ids.concat(jokers.slice(0, missing));
            if (full.length !== (en - st0 + 1)) continue;
            cands.push({ ids: sortSet(full), kind: 'run', value: sum });
          }
        }
      }
      /* 그룹 후보 */
      for (var gv = 1; gv <= 13; gv++) {
        for (var mask = 0; mask < 16; mask++) {
          var S = [];
          for (c = 0; c < 4; c++) if (mask & (1 << c)) S.push(c);
          if (S.length < 3) continue;
          var natIds = [], miss = 0;
          for (i = 0; i < S.length; i++) { if (byColor[S[i]][gv]) natIds.push(byColor[S[i]][gv]); else miss++; }
          if (!natIds.length || miss > jk) continue;
          cands.push({ ids: sortSet(natIds.concat(jokers.slice(0, miss))), kind: 'group', value: gv * S.length });
        }
      }
      return cands;
    }
    function chooseMelds(tiles) {
      var cands = enumerateMelds(tiles);
      cands.sort(function (a, b) { return (b.value - a.value) || (b.ids.length - a.ids.length); });
      var best = { value: 0, melds: [] }, nodes = 0;
      function dfs(from, used, cur, val) {
        if (val > best.value) best = { value: val, melds: cur.slice() };
        for (var k = from; k < cands.length; k++) {
          if (++nodes > 5000) return;
          var cd = cands[k], clash = false, j;
          for (j = 0; j < cd.ids.length; j++) if (used[cd.ids[j]]) { clash = true; break; }
          if (clash) continue;
          for (j = 0; j < cd.ids.length; j++) used[cd.ids[j]] = 1;
          cur.push(cd.ids);
          dfs(k + 1, used, cur, val + cd.value);
          cur.pop();
          for (j = 0; j < cd.ids.length; j++) delete used[cd.ids[j]];
        }
      }
      dfs(0, {}, [], 0);
      return { value: best.value, melds: best.melds };
    }
    function botPlan(st, seat) {
      var s = st, hand = s.hands[seat].slice(), table = s.table.map(function (x) { return x.slice(); });
      if (!s.initialDone[seat]) {
        var pick = chooseMelds(hand);
        if (!pick.melds.length || pick.value < (s.firstMin || FIRST_MIN)) return null;
        var used0 = {};
        pick.melds.forEach(function (m) { m.forEach(function (id) { used0[id] = 1; }); });
        var rest0 = hand.filter(function (id) { return !used0[id]; });
        return { type: 'confirm', seat: seat, table: table.concat(pick.melds.map(sortSet)), hand: sortHand(rest0) };
      }
      var used = {};
      /* 1) 기존 세트에 붙이기 */
      for (var si = 0; si < table.length; si++) {
        var set = table[si], changed = true;
        while (changed) {
          changed = false;
          for (var hi = 0; hi < hand.length; hi++) {
            var hid = hand[hi];
            if (used[hid]) continue;
            var cand = sortSet(set.concat([hid]));
            if (isValidSet(cand)) { set = cand; table[si] = set; used[hid] = 1; changed = true; }
          }
        }
      }
      /* 2) 남은 손패로 새 세트 */
      var restTiles = hand.filter(function (id) { return !used[id]; });
      var pick2 = chooseMelds(restTiles);
      var newMelds = pick2.melds.map(sortSet);
      newMelds.forEach(function (m) { m.forEach(function (id) { used[id] = 1; }); });
      var usedCount = hand.filter(function (id) { return used[id]; }).length;
      if (!usedCount) return null;
      var rest = hand.filter(function (id) { return !used[id]; });
      return { type: 'confirm', seat: seat, table: table.concat(newMelds), hand: sortHand(rest) };
    }
    function botAction(st, seat) {
      var s = st;
      if (!s || s.over || s.phase === 'over') return null;
      if (seat == null) seat = s.turn;
      if (s.turn !== seat) return null;
      var plan = botPlan(s, seat);
      if (plan) return plan;
      return { type: 'draw', seat: seat };
    }

    function projectTileMeld(s, state, seat) {
      s.handCounts = state.hands.map(function (h) { return h.length; });
      s.hands = state.hands.map(function (h, i) { return (i === seat || state.over) ? h.slice() : []; });
      s.deckCount = state.deck.length;
      s.deck = [];
      s.handPoints = state.hands.map(function (h) { return handPoints(h); });
      return s;
    }

    return {
      COLORS: COLORS, COLOR_KR: COLOR_KR, JOKER_A: JOKER_A, JOKER_B: JOKER_B, TOTAL: TOTAL, HAND_SIZE: HAND_SIZE,
      FIRST_MIN: FIRST_MIN, JOKER_PTS: JOKER_PTS,
      isJoker: isJoker, tileOf: tileOf, tilePts: tilePts, tileLabel: tileLabel, sortHand: sortHand, sortSet: sortSet,
      handPoints: handPoints, analyzeSet: analyzeSet, isValidSet: isValidSet, setPoints: setPoints,
      validatePlay: validatePlay, createState: createState, dispatch: dispatch, botAction: botAction, botPlan: botPlan,
      projectForPlayer: projectTileMeld
    };
  })();

  /* =====================================================================
     21. 황야의 보안관 (Sheriff) — 1~7인 (1인 → AI 봇 4명 5인전) · 뱅! 방식
     - 역할: 보안관(공개, HP+1) · 부관 · 무법자 · 배신자 (비공개)
     - 원형 거리: 생존자 좌석 간 시계/반시계 최소 거리 + 무기 사거리(기본 1, 2·3·4·5)
       + 조준경(-1) / 야생마(+1)
     - 카드: 빵! · 빗나감! · 맥주 · 주점 · 마차 · 역마차 · 강탈 · 파쇄 · 결투 · 인디언 습격 ·
             기관총 · 잡화점 · 통 · 다이너마이트 · 감옥 + 무기 5종·조준경·야생마
     - 승리: 무법자+배신자 전원 탈락 = 보안관·부관 승 / 보안관 탈락: 최후 1인이 배신자면 배신자 승,
             아니면 무법자 승
     ===================================================================== */
  var Sheriff = (function () {
    var ROLES_KR = { sheriff: '보안관', deputy: '부관', outlaw: '무법자', renegade: '배신자' };
    var ROLE_GOAL = {
      sheriff: '모든 무법자와 배신자를 탈락시키면 승리!',
      deputy: '보안관을 지키고 무법자·배신자를 모두 탈락시키면 승리!',
      outlaw: '보안관을 쓰러뜨리면 승리!',
      renegade: '다른 모두를 제거한 뒤 최후의 1인이 되면 승리!'
    };
    var WEAPON_RANGE = { volcanic: 1, schofield: 2, remington: 3, carbine: 4, winchester: 5 };
    var EQUIP_SLOTS = ['weapon', 'barrel', 'scope', 'mustang'];
    var CARDS = {
      bang: { name: '빵!', emoji: '💥', desc: '사거리 안의 대상에게 1대미지 (턴당 1회 · 볼캐닉은 무제한)' },
      missed: { name: '빗나감!', emoji: '💨', desc: '빵! 공격을 무효화하는 대응 카드' },
      beer: { name: '맥주', emoji: '🍺', desc: '체력 1 회복 (2명만 남으면 효과 없음)' },
      saloon: { name: '주점', emoji: '🍻', desc: '모든 생존자 체력 1 회복' },
      stagecoach: { name: '마차', emoji: '🐎', desc: '카드 2장 뽑기' },
      wellsfargo: { name: '역마차', emoji: '🛻', desc: '카드 3장 뽑기' },
      panic: { name: '강탈', emoji: '🤏', desc: '거리 1인 대상의 카드 1장 가져오기' },
      catbalou: { name: '파쇄', emoji: '💣', desc: '거리 무관, 대상의 카드 1장 버리기' },
      duel: { name: '결투', emoji: '🤺', desc: '대상과 번갈아 빵!을 내고, 못 내면 1대미지' },
      indians: { name: '인디언 습격', emoji: '🏹', desc: '다른 모두가 빵!을 못 내면 1대미지' },
      gatling: { name: '기관총', emoji: '🔫', desc: '다른 모두가 빗나감!을 못 내면 1대미지' },
      generalstore: { name: '잡화점', emoji: '🏪', desc: '생존자 수만큼 카드를 공개해 한 장씩 나눠 갖기' },
      barrel: { name: '통', emoji: '🛢️', desc: '장착 — 빵! 맞을 때 카드를 뽑아 ♥면 자동 회피' },
      dynamite: { name: '다이너마이트', emoji: '🧨', desc: '내 앞에 설치 — 내 턴 시작에 ♠면 3대미지, 아니면 다음 사람에게' },
      jail: { name: '감옥', emoji: '⛓️', desc: '대상 앞에 설치 — 대상 턴 시작에 ♥면 탈출, 아니면 한 턴 쉼' },
      volcanic: { name: '볼캐닉', emoji: '🌋', desc: '무기(사거리 1) — 빵! 무제한' },
      schofield: { name: '스코필드', emoji: '🎯', desc: '무기(사거리 2)' },
      remington: { name: '레밍턴', emoji: '🏹', desc: '무기(사거리 3)' },
      carbine: { name: '카빈', emoji: '🔫', desc: '무기(사거리 4)' },
      winchester: { name: '윈체스터', emoji: '🔫', desc: '무기(사거리 5)' },
      scope: { name: '조준경', emoji: '🔭', desc: '장착 — 내 공격 거리 -1' },
      mustang: { name: '야생마', emoji: '🐎', desc: '장착 — 나를 향한 거리 +1' }
    };
    var DECK_SPEC = [
      ['bang', 18], ['missed', 10], ['beer', 6], ['saloon', 2], ['stagecoach', 2], ['wellsfargo', 2],
      ['panic', 3], ['catbalou', 3], ['duel', 3], ['indians', 2], ['gatling', 1], ['generalstore', 2],
      ['barrel', 2], ['dynamite', 2], ['jail', 3],
      ['volcanic', 1], ['schofield', 1], ['remington', 1], ['carbine', 1], ['winchester', 1],
      ['scope', 2], ['mustang', 2]
    ];
    var SUITS = ['♠', '♥', '♦', '♣'];
    var INST = [];
    (function build() {
      var id = 0;
      for (var d = 0; d < DECK_SPEC.length; d++) {
        for (var k = 0; k < DECK_SPEC[d][1]; k++) {
          INST.push({ id: id, t: DECK_SPEC[d][0], suit: SUITS[id % 4], rank: 1 + (id % 13) });
          id++;
        }
      }
    })();
    var DECK_SIZE = INST.length;
    function cardOf(id) { return id >= 0 && id < INST.length ? INST[id] : null; }
    function cardType(id) { var c = cardOf(id); return c ? c.t : null; }
    function isWeaponType(t) { return WEAPON_RANGE[t] != null; }
    function findType(hand, t) { for (var i = 0; i < hand.length; i++) if (cardType(hand[i]) === t) return i; return -1; }
    function indexOfType(front, t) { for (var i = 0; i < front.length; i++) if (cardType(front[i]) === t) return i; return -1; }

    function rolesFor(n) {
      if (n <= 2) return ['sheriff', 'outlaw'];
      if (n === 3) return ['sheriff', 'outlaw', 'renegade'];
      if (n === 4) return ['sheriff', 'outlaw', 'outlaw', 'renegade'];
      if (n === 5) return ['sheriff', 'deputy', 'outlaw', 'outlaw', 'renegade'];
      if (n === 6) return ['sheriff', 'deputy', 'outlaw', 'outlaw', 'outlaw', 'renegade'];
      return ['sheriff', 'deputy', 'deputy', 'outlaw', 'outlaw', 'outlaw', 'renegade'];
    }
    function aliveList(s) { var o = []; for (var i = 0; i < s.n; i++) if (s.alive[i]) o.push(i); return o; }
    function aliveCount(s) { return aliveList(s).length; }
    function dist(s, a, b) {
      if (a === b) return 0;
      var list = aliveList(s);
      var ia = list.indexOf(a), ib = list.indexOf(b);
      if (ia < 0 || ib < 0) return 99;
      var d = Math.abs(ia - ib);
      return Math.min(d, list.length - d);
    }
    function effRange(s, a, b) {
      var d = dist(s, a, b);
      if (b != null && s.equip[b].mustang >= 0) d += 1;
      if (s.equip[a].scope >= 0) d -= 1;
      return Math.max(1, d);
    }
    function weaponRange(s, seat) {
      var w = s.equip[seat].weapon;
      if (w < 0) return 1;
      return WEAPON_RANGE[cardType(w)] || 1;
    }
    function bangLimit(s, seat) {
      var w = s.equip[seat].weapon;
      if (w >= 0 && cardType(w) === 'volcanic') return 99;
      return 1;
    }
    function canBang(s, seat, target) {
      return s.alive[seat] && s.alive[target] && seat !== target && effRange(s, seat, target) <= weaponRange(s, seat);
    }
    function hasEquip(s, seat) {
      var eq = s.equip[seat];
      for (var i = 0; i < EQUIP_SLOTS.length; i++) if (eq[EQUIP_SLOTS[i]] >= 0) return true;
      return false;
    }
    function nextAliveSeat(s, from) {
      for (var k = 1; k <= s.n; k++) { var i = (from + k) % s.n; if (s.alive[i]) return i; }
      return -1;
    }

    function checkVictory(s) {
      var al = aliveList(s), i;
      var hasSheriff = s.alive[s.sheriffSeat];
      if (!hasSheriff) {
        if (al.length === 1 && s.roles[al[0]] === 'renegade') {
          s.over = true; s.phase = 'over';
          s.result = { team: 'renegade', winners: [al[0]], reason: '보안관 탈락 후 최후의 1인 — 배신자 승리!' };
          s.log.push('🏆 배신자 승리! (' + s.names[al[0]] + ')');
        } else {
          var outs = [];
          for (i = 0; i < al.length; i++) if (s.roles[al[i]] === 'outlaw') outs.push(al[i]);
          s.over = true; s.phase = 'over';
          s.result = { team: 'outlaw', winners: outs, reason: '보안관 탈락 — 무법자 승리!' };
          s.log.push('🏆 무법자 승리!');
        }
        return;
      }
      var law = true;
      for (i = 0; i < al.length; i++) if (s.roles[al[i]] === 'outlaw' || s.roles[al[i]] === 'renegade') law = false;
      if (law) {
        s.over = true; s.phase = 'over';
        s.result = { team: 'law', winners: al.slice(), reason: '무법자·배신자 모두 탈락 — 보안관·부관 승리!' };
        s.log.push('🏆 보안관·부관 승리!');
      }
    }
    function kill(s, victim, by, r) {
      s.alive[victim] = false;
      var i;
      for (i = 0; i < s.hands[victim].length; i++) s.discard.push(s.hands[victim][i]);
      for (i = 0; i < s.inFront[victim].length; i++) s.discard.push(s.inFront[victim][i]);
      for (i = 0; i < EQUIP_SLOTS.length; i++) {
        var sl = EQUIP_SLOTS[i];
        if (s.equip[victim][sl] >= 0) { s.discard.push(s.equip[victim][sl]); s.equip[victim][sl] = -1; }
      }
      s.hands[victim] = []; s.inFront[victim] = [];
      s.log.push('☠️ ' + s.names[victim] + ' 님이 쓰러졌어요! (역할: ' + ROLES_KR[s.roles[victim]] + ')');
      if (by != null && by >= 0 && by !== victim && s.alive[by] && s.roles[victim] === 'outlaw') {
        var cs = drawCards(s, 3, r);
        s.hands[by] = s.hands[by].concat(cs);
        s.log.push('🎁 ' + s.names[by] + ' 님이 무법자를 쓰러뜨려 카드 ' + cs.length + '장을 뽑았어요.');
      }
      checkVictory(s);
    }
    function damage(s, victim, amount, by, r) {
      if (!s.alive[victim] || amount <= 0) return;
      s.hp[victim] -= amount;
      if (by != null && by >= 0 && by !== victim) s.threat[by] = (s.threat[by] || 0) + amount;
      s.log.push('💥 ' + s.names[victim] + ' 님이 ' + amount + '대미지' + (by != null && by >= 0 && by !== victim ? ' (' + s.names[by] + ' 님)' : '') + ' — HP ' + Math.max(0, s.hp[victim]));
      if (s.hp[victim] <= 0) kill(s, victim, by, r);
    }
    function refill(s, r) { if (!s.deck.length && s.discard.length) { s.deck = shuffle(s.discard.slice(), r); s.discard = []; } }
    function drawOne(s, r) { refill(s, r); return s.deck.length ? s.deck.pop() : null; }
    function drawCards(s, k, r) { var o = []; for (var i = 0; i < k; i++) { var c = drawOne(s, r); if (c == null) break; o.push(c); } return o; }

    function advanceTurn(s, r) {
      if (s.over) return 0;
      var cur = s.turn;
      for (var k = 1; k <= s.n; k++) {
        var ns = (cur + k) % s.n;
        if (s.alive[ns]) {
          s.turn = ns; s.pending = null; s.phase = 'play';
          return beginTurn(s, r || Math.random);
        }
      }
      return 0;
    }
    function beginTurn(s, r) {
      if (s.over) return 0;
      var seat = s.turn;
      if (!s.alive[seat]) return advanceTurn(s, r);
      s.bangsThisTurn = 0;
      /* 감옥 */
      var ji = indexOfType(s.inFront[seat], 'jail');
      if (ji >= 0) {
        var jid = s.inFront[seat].splice(ji, 1)[0];
        s.discard.push(jid);
        var jc = drawOne(s, r);
        if (jc != null) {
          s.discard.push(jc);
          if (cardOf(jc).suit === '♥') s.log.push('⛓️ ' + s.names[seat] + ' 님이 감옥에서 풀려났어요! (뽑은 카드 ♥)');
          else { s.log.push('⛓️ ' + s.names[seat] + ' 님이 감옥에 갇혀 이번 턴을 쉬어요.'); return advanceTurn(s, r); }
        }
      }
      /* 다이너마이트 */
      var di = indexOfType(s.inFront[seat], 'dynamite');
      if (di >= 0) {
        var did = s.inFront[seat].splice(di, 1)[0];
        var dc = drawOne(s, r);
        if (dc != null) {
          s.discard.push(dc);
          if (cardOf(dc).suit === '♠') {
            s.discard.push(did);
            s.log.push('🧨 ' + s.names[seat] + ' 님 앞 다이너마이트 폭발! (뽑은 카드 ♠) 3대미지');
            damage(s, seat, 3, -1, r);
            if (s.over) return 0;
            if (!s.alive[seat]) return advanceTurn(s, r);
          } else {
            var nb = nextAliveSeat(s, seat);
            if (nb >= 0 && nb !== seat) { s.inFront[nb].push(did); s.log.push('🧨 다이너마이트가 ' + s.names[nb] + ' 님에게 넘어갔어요.'); }
            else s.discard.push(did);
          }
        } else s.discard.push(did);
      }
      var cs = drawCards(s, 2, r);
      for (var k = 0; k < cs.length; k++) s.hands[seat].push(cs[k]);
      s.log.push('▶ ' + s.names[seat] + ' 님 차례 — 카드 ' + cs.length + '장 뽑음');
      s.phase = 'play'; s.pending = null;
      return 1;
    }

    function createState(cfg, rnd) {
      cfg = cfg || {};
      var r = rnd || Math.random;
      var plan = seatPlan(cfg, 7, 5);
      var n = plan.n;
      var roles = shuffle(rolesFor(n), r);
      var sheriffSeat = roles.indexOf('sheriff');
      var shMode = cfg.gameMode === 'speed' ? 'speed' : 'classic';
      var hpSheriff = shMode === 'speed' ? 4 : 5, hpOther = shMode === 'speed' ? 3 : 4;
      var st = {
        n: n, humanCount: plan.humanCount, names: plan.names, bots: plan.bots, gameMode: shMode,
        roles: roles, sheriffSeat: sheriffSeat,
        alive: [], hp: [], maxHp: [], hands: [], equip: [], inFront: [],
        deck: [], discard: [],
        turn: sheriffSeat, phase: 'play', pending: null, bangsThisTurn: 0,
        threat: [], over: false, result: null, lastEvent: null, log: [], notice: '', seq: 0
      };
      for (var i = 0; i < n; i++) {
        st.alive.push(true);
        st.maxHp.push(roles[i] === 'sheriff' ? hpSheriff : hpOther);
        st.hp.push(roles[i] === 'sheriff' ? hpSheriff : hpOther);
        st.hands.push([]);
        st.equip.push({ weapon: -1, barrel: -1, scope: -1, mustang: -1 });
        st.inFront.push([]);
        st.threat.push(0);
      }
      var ids = [];
      for (i = 0; i < DECK_SIZE; i++) ids.push(i);
      st.deck = shuffle(ids, r);
      for (var k = 0; k < 3; k++) for (i = 0; i < n; i++) st.hands[i].push(st.deck.pop());
      st.log.push('🤠 황야의 보안관 시작 — ' + n + '명 · 보안관: ' + st.names[sheriffSeat] + ' (보안관은 손패 ' + (st.hands[sheriffSeat].length + 2) + '장으로 시작)');
      beginTurn(st, r);
      return st;
    }

    function done(s, st) {
      if (s.log && s.log.length > 160) s.log = s.log.slice(-160);
      s.seq = (st.seq || 0) + 1;
      return s;
    }

    function dispatch(st, act, rnd) {
      if (!act || !st || st.over || st.phase === 'over') return st;
      var r = rnd || Math.random;
      var s = clone(st);
      var seat = act.seat;
      var i, j;

      /* ---------- 대응 단계 (빗나감! / 그냥 맞기) ---------- */
      if (s.phase === 'respond') {
        var pd = s.pending;
        if (!pd || seat !== pd.to) return st;
        if (act.type === 'missed') {
          var mcard = act.card;
          if (mcard == null || mcard < 0) {
            var mi = findType(s.hands[seat], 'missed');
            if (mi < 0) return st;
            mcard = s.hands[seat][mi];
          }
          var at = s.hands[seat].indexOf(mcard);
          if (at < 0 || cardType(mcard) !== 'missed') return st;
          s.hands[seat].splice(at, 1); s.discard.push(mcard);
          s.log.push('💨 ' + s.names[seat] + ' 님이 빗나감! — ' + s.names[pd.by] + ' 님의 빵!을(를) 막았어요!');
          s.pending = null; s.phase = 'play';
          return done(s, st);
        }
        if (act.type === 'pass') {
          var shooter = pd.by;
          s.pending = null; s.phase = 'play';
          s.log.push('🩸 ' + s.names[seat] + ' 님이 빵!을(를) 그냥 맞았어요!');
          damage(s, seat, 1, shooter, r);
          return done(s, st);
        }
        return st;
      }

      /* ---------- 버리기 단계 ---------- */
      if (s.phase === 'discard') {
        if (seat !== s.turn || act.type !== 'discard') return st;
        var need = s.hands[seat].length - Math.max(0, s.hp[seat]);
        var cards = act.cards;
        if (!Array.isArray(cards) || cards.length !== need) return st;
        var hh = s.hands[seat].slice(), outs = [];
        for (i = 0; i < cards.length; i++) {
          var p2 = hh.indexOf(cards[i]);
          if (p2 < 0) return st;
          hh.splice(p2, 1); outs.push(cards[i]);
        }
        for (i = 0; i < outs.length; i++) s.discard.push(outs[i]);
        s.hands[seat] = hh;
        s.log.push('🗑️ ' + s.names[seat] + ' 님이 카드 ' + cards.length + '장을 버렸어요.');
        advanceTurn(s, r);
        return done(s, st);
      }

      if (s.phase !== 'play' || seat !== s.turn) return st;
      var hand = s.hands[seat];

      if (act.type === 'bang') {
        var bi = hand.indexOf(act.card);
        if (bi < 0 || cardType(act.card) !== 'bang') return st;
        var tgt = act.target;
        if (!(tgt >= 0 && tgt < s.n) || tgt === seat || !s.alive[tgt]) return st;
        if (!canBang(s, seat, tgt)) return st;
        if (s.bangsThisTurn >= bangLimit(s, seat)) return st;
        hand.splice(bi, 1); s.discard.push(act.card); s.bangsThisTurn++;
        s.log.push('💥 ' + s.names[seat] + ' 님이 ' + s.names[tgt] + ' 님에게 빵! (거리 ' + effRange(s, seat, tgt) + ' ≤ 사거리 ' + weaponRange(s, seat) + ')');
        if (s.equip[tgt].barrel >= 0) {
          var bdraw = drawOne(s, r);
          if (bdraw != null) {
            s.discard.push(bdraw);
            if (cardOf(bdraw).suit === '♥') {
              s.log.push('🛢️ ' + s.names[tgt] + ' 님의 통! 뽑은 카드 ♥ — 빵!을 자동 회피!');
              return done(s, st);
            }
            s.log.push('🛢️ ' + s.names[tgt] + ' 님의 통 — 뽑은 카드 ' + cardOf(bdraw).suit + '… 실패, 빗나감!으로 막아야 해요.');
          }
        }
        s.pending = { type: 'bang', by: seat, to: tgt };
        s.phase = 'respond';
        return done(s, st);
      }
      if (act.type === 'beer') {
        var ib = hand.indexOf(act.card);
        if (ib < 0 || cardType(act.card) !== 'beer') return st;
        if (s.hp[seat] >= s.maxHp[seat] || aliveCount(s) <= 2) return st;
        hand.splice(ib, 1); s.discard.push(act.card); s.hp[seat]++;
        s.log.push('🍺 ' + s.names[seat] + ' 님이 맥주를 마셔 체력 1 회복 (' + s.hp[seat] + '/' + s.maxHp[seat] + ')');
        return done(s, st);
      }
      if (act.type === 'saloon') {
        var isl = hand.indexOf(act.card);
        if (isl < 0 || cardType(act.card) !== 'saloon') return st;
        hand.splice(isl, 1); s.discard.push(act.card);
        var healed = 0;
        for (i = 0; i < s.n; i++) if (s.alive[i] && s.hp[i] < s.maxHp[i]) { s.hp[i]++; healed++; }
        s.log.push('🍻 ' + s.names[seat] + ' 님의 주점! 생존자 ' + healed + '명 체력 +1');
        return done(s, st);
      }
      if (act.type === 'stagecoach' || act.type === 'wellsfargo') {
        var isc = hand.indexOf(act.card);
        if (isc < 0 || cardType(act.card) !== act.type) return st;
        hand.splice(isc, 1); s.discard.push(act.card);
        var cnt = act.type === 'stagecoach' ? 2 : 3;
        var drawn = drawCards(s, cnt, r);
        s.hands[seat] = s.hands[seat].concat(drawn);
        s.log.push((act.type === 'stagecoach' ? '🐎 마차' : '🛻 역마차') + ' — ' + s.names[seat] + ' 님이 카드 ' + drawn.length + '장을 뽑았어요.');
        return done(s, st);
      }
      if (act.type === 'panic') {
        var ipn = hand.indexOf(act.card);
        if (ipn < 0 || cardType(act.card) !== 'panic') return st;
        var tp = act.target;
        if (!(tp >= 0 && tp < s.n) || tp === seat || !s.alive[tp]) return st;
        if (effRange(s, seat, tp) > 1) return st;
        if (s.hands[tp].length) {
          var pi = Math.abs(Math.floor(r() * s.hands[tp].length)) % s.hands[tp].length;
          var gained = s.hands[tp].splice(pi, 1)[0];
          hand.splice(ipn, 1); s.discard.push(act.card);
          s.hands[seat].push(gained);
          s.log.push('🤏 ' + s.names[seat] + ' 님이 ' + s.names[tp] + ' 님의 카드 1장을 강탈!');
          return done(s, st);
        }
        var slotTaken = null;
        for (i = 0; i < EQUIP_SLOTS.length; i++) if (s.equip[tp][EQUIP_SLOTS[i]] >= 0) { slotTaken = EQUIP_SLOTS[i]; break; }
        if (!slotTaken) return st;
        var ec = s.equip[tp][slotTaken]; s.equip[tp][slotTaken] = -1;
        hand.splice(ipn, 1); s.discard.push(act.card);
        s.hands[seat].push(ec);
        s.log.push('🤏 ' + s.names[seat] + ' 님이 ' + s.names[tp] + ' 님의 장비 [' + CARDS[cardType(ec)].name + ']을(를) 강탈!');
        return done(s, st);
      }
      if (act.type === 'catbalou') {
        var icb = hand.indexOf(act.card);
        if (icb < 0 || cardType(act.card) !== 'catbalou') return st;
        var tc = act.target;
        if (!(tc >= 0 && tc < s.n) || tc === seat || !s.alive[tc]) return st;
        var pk = act.pick || { kind: 'hand' };
        if (pk.kind === 'equip' && EQUIP_SLOTS.indexOf(pk.slot) >= 0 && s.equip[tc][pk.slot] >= 0) {
          var eqc = s.equip[tc][pk.slot]; s.equip[tc][pk.slot] = -1; s.discard.push(eqc);
          hand.splice(icb, 1); s.discard.push(act.card);
          s.log.push('💣 ' + s.names[seat] + ' 님의 파쇄! ' + s.names[tc] + ' 님의 장비 [' + CARDS[cardType(eqc)].name + '] 파괴!');
          return done(s, st);
        }
        if (!s.hands[tc].length) return st;
        var ci = Math.abs(Math.floor(r() * s.hands[tc].length)) % s.hands[tc].length;
        var discarded = s.hands[tc].splice(ci, 1)[0];
        s.discard.push(discarded);
        hand.splice(icb, 1); s.discard.push(act.card);
        s.log.push('💣 ' + s.names[seat] + ' 님의 파쇄! ' + s.names[tc] + ' 님의 카드 1장을 버렸어요.');
        return done(s, st);
      }
      if (act.type === 'duel') {
        var idu = hand.indexOf(act.card);
        if (idu < 0 || cardType(act.card) !== 'duel') return st;
        var du = act.target;
        if (!(du >= 0 && du < s.n) || du === seat || !s.alive[du]) return st;
        hand.splice(idu, 1); s.discard.push(act.card);
        s.log.push('🤺 ' + s.names[seat] + ' 님이 ' + s.names[du] + ' 님에게 결투를 신청!');
        var cur = du, other = seat, guard = 0;
        while (guard++ < 40) {
          var dbi = findType(s.hands[cur], 'bang');
          if (dbi >= 0) {
            var dcd = s.hands[cur].splice(dbi, 1)[0]; s.discard.push(dcd);
            s.log.push('💥 ' + s.names[cur] + ' 님이 결투에서 빵!로 응수!');
            var tmpd = cur; cur = other; other = tmpd;
          } else {
            damage(s, cur, 1, other, r);
            break;
          }
        }
        return done(s, st);
      }
      if (act.type === 'indians') {
        var iin = hand.indexOf(act.card);
        if (iin < 0 || cardType(act.card) !== 'indians') return st;
        hand.splice(iin, 1); s.discard.push(act.card);
        s.log.push('🏹 ' + s.names[seat] + ' 님의 인디언 습격!');
        for (i = 1; i < s.n && !s.over; i++) {
          var vi = (seat + i) % s.n;
          if (!s.alive[vi]) continue;
          var b2 = findType(s.hands[vi], 'bang');
          if (b2 >= 0) { var c2 = s.hands[vi].splice(b2, 1)[0]; s.discard.push(c2); s.log.push('💥 ' + s.names[vi] + ' 님이 빵!로 방어!'); }
          else damage(s, vi, 1, seat, r);
        }
        return done(s, st);
      }
      if (act.type === 'gatling') {
        var iga = hand.indexOf(act.card);
        if (iga < 0 || cardType(act.card) !== 'gatling') return st;
        hand.splice(iga, 1); s.discard.push(act.card);
        s.log.push('🔫 ' + s.names[seat] + ' 님의 기관총 난사!');
        for (i = 1; i < s.n && !s.over; i++) {
          var vg = (seat + i) % s.n;
          if (!s.alive[vg]) continue;
          var m2 = findType(s.hands[vg], 'missed');
          if (m2 >= 0) { var c3 = s.hands[vg].splice(m2, 1)[0]; s.discard.push(c3); s.log.push('💨 ' + s.names[vg] + ' 님이 빗나감!로 회피!'); }
          else damage(s, vg, 1, seat, r);
        }
        return done(s, st);
      }
      if (act.type === 'generalstore') {
        var igs = hand.indexOf(act.card);
        if (igs < 0 || cardType(act.card) !== 'generalstore') return st;
        hand.splice(igs, 1); s.discard.push(act.card);
        var order = [];
        for (i = 0; i < s.n; i++) { var w4 = (seat + i) % s.n; if (s.alive[w4]) order.push(w4); }
        var pool = shuffle(drawCards(s, order.length, r), r);
        s.log.push('🏪 잡화점 — 공개 카드: ' + pool.map(function (x) { return CARDS[cardType(x)].name; }).join(', '));
        for (i = 0; i < order.length && i < pool.length; i++) s.hands[order[i]].push(pool[i]);
        return done(s, st);
      }
      if (act.type === 'equip') {
        var ieq = hand.indexOf(act.card);
        if (ieq < 0) return st;
        var teq = cardType(act.card);
        if (isWeaponType(teq)) {
          var oldw = s.equip[seat].weapon;
          if (oldw === act.card) return st;
          if (oldw >= 0) s.discard.push(oldw);
          s.equip[seat].weapon = act.card; hand.splice(ieq, 1);
          s.log.push('🔫 ' + s.names[seat] + ' 님이 무기 [' + CARDS[teq].name + '] (사거리 ' + WEAPON_RANGE[teq] + ') 장착' + (teq === 'volcanic' ? ' — 빵! 무제한!' : ''));
          return done(s, st);
        }
        if (teq === 'barrel' || teq === 'scope' || teq === 'mustang') {
          if (s.equip[seat][teq] >= 0) return st;
          s.equip[seat][teq] = act.card; hand.splice(ieq, 1);
          s.log.push('🎒 ' + s.names[seat] + ' 님이 [' + CARDS[teq].name + '] 장착');
          return done(s, st);
        }
        return st;
      }
      if (act.type === 'dynamite') {
        var idy = hand.indexOf(act.card);
        if (idy < 0 || cardType(act.card) !== 'dynamite') return st;
        if (indexOfType(s.inFront[seat], 'dynamite') >= 0) return st;
        hand.splice(idy, 1); s.inFront[seat].push(act.card);
        s.log.push('🧨 ' + s.names[seat] + ' 님이 자기 앞에 다이너마이트를 설치했어요!');
        return done(s, st);
      }
      if (act.type === 'jail') {
        var ijl = hand.indexOf(act.card);
        if (ijl < 0 || cardType(act.card) !== 'jail') return st;
        var tj = act.target;
        if (!(tj >= 0 && tj < s.n) || tj === seat || !s.alive[tj]) return st;
        if (indexOfType(s.inFront[tj], 'jail') >= 0) return st;
        hand.splice(ijl, 1); s.inFront[tj].push(act.card);
        s.log.push('⛓️ ' + s.names[seat] + ' 님이 ' + s.names[tj] + ' 님 앞에 감옥을 설치했어요!');
        return done(s, st);
      }
      if (act.type === 'endTurn') {
        if (hand.length > Math.max(0, s.hp[seat])) {
          s.phase = 'discard';
          s.log.push('🗑️ ' + s.names[seat] + ' 님은 체력(' + s.hp[seat] + ')보다 카드가 많아 ' + (hand.length - s.hp[seat]) + '장을 버려야 해요.');
          return done(s, st);
        }
        advanceTurn(s, r);
        return done(s, st);
      }
      return st;
    }

    /* ---------- AI 봇 ---------- */
    function discardScore(id) {
      var t = cardType(id);
      var keep = { missed: 9, bang: 8, beer: 5, scope: 4, mustang: 4, barrel: 4, stagecoach: 3, wellsfargo: 3, panic: 3, catbalou: 3, duel: 3, jail: 3, saloon: 3, generalstore: 3, indians: 3, gatling: 3 };
      if (isWeaponType(t)) return 6;
      if (t === 'dynamite') return 1;
      return keep[t] != null ? keep[t] : 2;
    }
    function pickTarget(s, seat, filter) {
      var my = s.roles[seat], best = -1, bs = -1e9;
      var ac = aliveCount(s);
      for (var c = 0; c < s.n; c++) {
        if (c === seat || !s.alive[c] || !filter(c)) continue;
        var th = s.threat[c] || 0;
        var sc = 0;
        if (my === 'outlaw') sc = (c === s.sheriffSeat ? 100 : 0) + th * 10 - s.hp[c] * 3;
        else if (my === 'renegade') sc = th * 10 + (c === s.sheriffSeat ? (ac <= 2 ? 60 : -40) : 5) - s.hp[c] * 2;
        else sc = th * 15 + (c === s.sheriffSeat ? -500 : 0) - s.hp[c] * 2;
        if (my !== 'outlaw' && my !== 'renegade' && th === 0 && ac > 3) sc -= 20000;
        if (sc > bs) { bs = sc; best = c; }
      }
      if (bs <= -19000) return -1;
      return best;
    }
    function botAction(st, seat) {
      var s = st;
      if (!s || s.over || s.phase === 'over') return null;
      if (seat == null) seat = s.turn;
      if (s.phase === 'respond') {
        if (!s.pending || s.pending.to !== seat) return null;
        var mi = findType(s.hands[seat], 'missed');
        if (mi >= 0) return { type: 'missed', seat: seat, card: s.hands[seat][mi] };
        return { type: 'pass', seat: seat };
      }
      if (s.phase === 'discard') {
        if (s.turn !== seat) return null;
        var need = s.hands[seat].length - Math.max(0, s.hp[seat]);
        if (need <= 0) return null;
        var order = s.hands[seat].slice().sort(function (a, b) { return discardScore(a) - discardScore(b); });
        return { type: 'discard', seat: seat, cards: order.slice(0, need) };
      }
      if (s.phase !== 'play' || s.turn !== seat) return null;
      var hand = s.hands[seat];
      function hfind(t) { for (var i = 0; i < hand.length; i++) if (cardType(hand[i]) === t) return hand[i]; return -1; }
      var i;
      /* 1) 무기·장비 */
      var curRange = weaponRange(s, seat), bestW = -1, bestWR = curRange;
      for (i = 0; i < hand.length; i++) {
        var tt = cardType(hand[i]);
        if (WEAPON_RANGE[tt] != null && WEAPON_RANGE[tt] > bestWR) { bestWR = WEAPON_RANGE[tt]; bestW = hand[i]; }
      }
      if (bestW >= 0) return { type: 'equip', seat: seat, card: bestW };
      var eqTypes = ['barrel', 'scope', 'mustang'];
      for (i = 0; i < eqTypes.length; i++) {
        var eCard = hfind(eqTypes[i]);
        if (eCard >= 0 && s.equip[seat][eqTypes[i]] < 0) return { type: 'equip', seat: seat, card: eCard };
      }
      /* 2) 회복 */
      if (s.hp[seat] < s.maxHp[seat]) {
        var beerC = hfind('beer');
        if (beerC >= 0 && aliveCount(s) > 2) return { type: 'beer', seat: seat, card: beerC };
        var salC = hfind('saloon');
        if (salC >= 0) return { type: 'saloon', seat: seat, card: salC };
      }
      /* 3) 카드 뽑기 */
      var scc = hfind('stagecoach'); if (scc >= 0) return { type: 'stagecoach', seat: seat, card: scc };
      var wfc = hfind('wellsfargo'); if (wfc >= 0) return { type: 'wellsfargo', seat: seat, card: wfc };
      var gsc = hfind('generalstore'); if (gsc >= 0) return { type: 'generalstore', seat: seat, card: gsc };
      /* 4) 감옥 */
      var jailC = hfind('jail');
      if (jailC >= 0) {
        var jt = pickTarget(s, seat, function (c) { return indexOfType(s.inFront[c], 'jail') < 0 && c !== s.sheriffSeat; });
        if (jt < 0) jt = pickTarget(s, seat, function (c) { return indexOfType(s.inFront[c], 'jail') < 0; });
        if (jt >= 0) return { type: 'jail', seat: seat, card: jailC, target: jt };
      }
      /* 5) 다이너마이트 (가끔) */
      var dynC = hfind('dynamite');
      if (dynC >= 0 && indexOfType(s.inFront[seat], 'dynamite') < 0 && Math.random() < 0.5) return { type: 'dynamite', seat: seat, card: dynC };
      /* 6) 광역 */
      var indC = hfind('indians'); if (indC >= 0) return { type: 'indians', seat: seat, card: indC };
      var gatC = hfind('gatling'); if (gatC >= 0) return { type: 'gatling', seat: seat, card: gatC };
      /* 7) 결투 */
      var duelC = hfind('duel');
      if (duelC >= 0) {
        var dt = pickTarget(s, seat, function () { return true; });
        if (dt >= 0) return { type: 'duel', seat: seat, card: duelC, target: dt };
      }
      /* 8) 빵! */
      if (s.bangsThisTurn < bangLimit(s, seat)) {
        var bangC = hfind('bang');
        if (bangC >= 0) {
          var bt = pickTarget(s, seat, function (c) { return canBang(s, seat, c); });
          if (bt >= 0) return { type: 'bang', seat: seat, card: bangC, target: bt };
        }
      }
      /* 9) 파쇄 / 강탈 */
      var cbC = hfind('catbalou');
      if (cbC >= 0) {
        var cbt = pickTarget(s, seat, function (c) { return s.hands[c].length > 0 || hasEquip(s, c); });
        if (cbt >= 0) {
          var slot = null;
          for (i = 0; i < EQUIP_SLOTS.length; i++) if (s.equip[cbt][EQUIP_SLOTS[i]] >= 0) { slot = EQUIP_SLOTS[i]; break; }
          if (s.hands[cbt].length === 0 && slot) return { type: 'catbalou', seat: seat, card: cbC, target: cbt, pick: { kind: 'equip', slot: slot } };
          return { type: 'catbalou', seat: seat, card: cbC, target: cbt, pick: { kind: 'hand' } };
        }
      }
      var panC = hfind('panic');
      if (panC >= 0) {
        var pt = pickTarget(s, seat, function (c) { return effRange(s, seat, c) <= 1 && (s.hands[c].length > 0 || hasEquip(s, c)); });
        if (pt >= 0) return { type: 'panic', seat: seat, card: panC, target: pt };
      }
      return { type: 'endTurn', seat: seat };
    }

    function projectSheriff(s, state, seat) {
      s.handCounts = state.hands.map(function (h) { return h.length; });
      s.hands = state.hands.map(function (h, i) { return i === seat ? h.slice() : []; });
      s.deckCount = state.deck.length; s.deck = [];
      s.discardCount = state.discard.length;
      s.discard = state.discard.slice(-1);
      if (!state.over) {
        s.roles = state.roles.map(function (r, i) { return (r === 'sheriff' || i === seat) ? r : null; });
      }
      s.myRole = (seat >= 0 && seat < state.n) ? state.roles[seat] : null;
      return s;
    }

    return {
      ROLES_KR: ROLES_KR, ROLE_GOAL: ROLE_GOAL, WEAPON_RANGE: WEAPON_RANGE, EQUIP_SLOTS: EQUIP_SLOTS, CARDS: CARDS,
      DECK_SPEC: DECK_SPEC, INST: INST, DECK_SIZE: DECK_SIZE, SUITS: SUITS,
      cardOf: cardOf, cardType: cardType, isWeaponType: isWeaponType, rolesFor: rolesFor,
      aliveList: aliveList, aliveCount: aliveCount, dist: dist, effRange: effRange, weaponRange: weaponRange,
      bangLimit: bangLimit, canBang: canBang, hasEquip: hasEquip,
      createState: createState, dispatch: dispatch, botAction: botAction, projectForPlayer: projectSheriff
    };
  })();

  /* =====================================================================
     FIREBASE RTDB 안전 복원 — RTDB 는 null·빈 배열을 지우고, 중간이 빈 배열은
     객체로 돌려준다. 저장 후 다시 읽은 state 도 항상 같은 모양이 되도록
     누락된 필드를 기본값으로 채워 새 상태를 돌려준다 (순수 함수).
     ===================================================================== */
  function numArr(x) {
    if (x == null) return [];
    if (Array.isArray(x)) return x.slice();
    var out = [], ks = Object.keys(x).map(Number).sort(function (a, b) { return a - b; });
    for (var i = 0; i < ks.length; i++) out.push(x[ks[i]]);
    return out;
  }
  function strArr(x) {
    if (x == null) return [];
    if (Array.isArray(x)) return x.slice();
    var out = [], ks = Object.keys(x).map(Number).sort(function (a, b) { return a - b; });
    for (var i = 0; i < ks.length; i++) out.push(x[ks[i]]);
    return out;
  }
  function arrOfArr(x) {
    if (x == null) return [];
    var out = [], ks, i;
    if (Array.isArray(x)) { for (i = 0; i < x.length; i++) if (x[i]) out.push(numArr(x[i])); return out; }
    ks = Object.keys(x).map(Number).sort(function (a, b) { return a - b; });
    for (i = 0; i < ks.length; i++) if (x[ks[i]]) out.push(numArr(x[ks[i]]));
    return out;
  }
  function fillArr(x, n, fn) {
    var out = [];
    for (var i = 0; i < n; i++) {
      var v = (x != null && x[i] != null) ? x[i] : undefined;
      out.push(v !== undefined ? v : fn(i));
    }
    return out;
  }
  function normalizeWorldTrip(s) {
    if (!s) return s;
    var n = s.n || 1;
    s.money = fillArr(s.money, n, function () { return 100; });
    s.pos = fillArr(s.pos, n, function () { return 0; });
    s.jail = fillArr(s.jail, n, function () { return 0; });
    s.escCards = fillArr(s.escCards, n, function () { return 0; });
    s.out = fillArr(s.out, n, function () { return false; }).map(function (b) { return !!b; });
    var wsz = s.boardSize || (s.gameMode === 'classic' ? 40 : 28);
    s.boardSize = wsz;
    if (s.gameMode !== 'classic' && s.gameMode !== 'speed') s.gameMode = wsz === 40 ? 'classic' : 'speed';
    s.owner = fillArr(s.owner, wsz, function () { return -1; });
    s.level = fillArr(s.level, wsz, function () { return 0; });
    s.landmark = fillArr(s.landmark, wsz, function () { return false; }).map(function (b) { return !!b; });
    if (s.fund == null) s.fund = 0;
    s.log = strArr(s.log);
    s.dice = s.dice || null; s.lastLanding = s.lastLanding || null; s.lastCard = s.lastCard || null;
    if (s.festivalSeat == null) s.festivalSeat = -1;
    if (s.doubles == null) s.doubles = 0;
    s.extraRoll = !!s.extraRoll;
    if (s.round == null) s.round = 1;
    if (s.turnCount == null) s.turnCount = 0;
    if (s.maxRounds == null) s.maxRounds = 15;
    s.result = s.result || null;
    if (s.notice == null) s.notice = '';
    if (s.seq == null) s.seq = 0;
    if (s.turn == null) s.turn = 0;
    if (!s.phase) s.phase = 'roll';
    s.over = !!s.over;
    return s;
  }
  function normalizeTileMeld(s) {
    if (!s) return s;
    var n = s.n || 1;
    s.deck = numArr(s.deck);
    s.hands = fillArr(s.hands, n, function () { return []; }).map(function (h) { return numArr(h); });
    s.table = arrOfArr(s.table);
    s.initialDone = fillArr(s.initialDone, n, function () { return false; }).map(function (b) { return !!b; });
    s.log = strArr(s.log);
    s.result = s.result || null;
    s.lastConfirm = s.lastConfirm || null;
    if (s.turn == null) s.turn = 0;
    if (s.seq == null) s.seq = 0;
    if (s.notice == null) s.notice = '';
    if (!s.phase) s.phase = 'play';
    s.over = !!s.over;
    return s;
  }
  function normalizeSheriff(s) {
    if (!s) return s;
    var n = s.n || 1;
    s.roles = fillArr(s.roles, n, function () { return 'outlaw'; });
    s.alive = fillArr(s.alive, n, function () { return true; }).map(function (b) { return !!b; });
    s.hp = fillArr(s.hp, n, function () { return 4; });
    s.maxHp = fillArr(s.maxHp, n, function () { return 4; });
    s.threat = fillArr(s.threat, n, function () { return 0; });
    s.hands = fillArr(s.hands, n, function () { return []; }).map(function (h) { return numArr(h); });
    s.equip = fillArr(s.equip, n, function () { return {}; }).map(function (e) {
      e = e || {};
      return {
        weapon: e.weapon == null ? -1 : e.weapon, barrel: e.barrel == null ? -1 : e.barrel,
        scope: e.scope == null ? -1 : e.scope, mustang: e.mustang == null ? -1 : e.mustang
      };
    });
    s.inFront = fillArr(s.inFront, n, function () { return []; }).map(function (f) { return numArr(f); });
    s.deck = numArr(s.deck);
    s.discard = numArr(s.discard);
    s.log = strArr(s.log);
    if (s.sheriffSeat == null) s.sheriffSeat = 0;
    if (s.bangsThisTurn == null) s.bangsThisTurn = 0;
    s.pending = s.pending || null;
    s.result = s.result || null;
    if (s.turn == null) s.turn = 0;
    if (s.seq == null) s.seq = 0;
    if (!s.phase) s.phase = 'play';
    s.over = !!s.over;
    return s;
  }
  function normalizeGameState(gameKey, state) {
    if (!state) return state;
    var c = clone(state);
    if (gameKey === 'worldtrip') return normalizeWorldTrip(c);
    if (gameKey === 'tilemeld') return normalizeTileMeld(c);
    if (gameKey === 'sheriff') return normalizeSheriff(c);
    return c;
  }

  /* ---- export + projection dispatch ---- */
  BH.WorldTrip = WorldTrip;
  BH.TileMeld = TileMeld;
  BH.Sheriff = Sheriff;
  BH.normalizeGameState = normalizeGameState;
  BH.NORMALIZE_KEYS = ['worldtrip', 'tilemeld', 'sheriff'];

  var baseProject = BH.projectForPlayer;
  BH.projectForPlayer = function (gameKey, state, seat) {
    if (!state) return null;
    if (typeof seat !== 'number' || isNaN(seat)) seat = -1;
    if (gameKey === 'worldtrip' || gameKey === 'tilemeld' || gameKey === 'sheriff') state = normalizeGameState(gameKey, state);
    var pj;
    if (gameKey === 'worldtrip') { pj = WorldTrip.projectForPlayer(clone(state), state, seat); pj.viewer = seat; return pj; }
    if (gameKey === 'tilemeld') { pj = TileMeld.projectForPlayer(clone(state), state, seat); pj.viewer = seat; return pj; }
    if (gameKey === 'sheriff') { pj = Sheriff.projectForPlayer(clone(state), state, seat); pj.viewer = seat; return pj; }
    return baseProject(gameKey, state, seat);
  };
  root.BH_GAMES4 = { WorldTrip: WorldTrip, TileMeld: TileMeld, Sheriff: Sheriff };
})(typeof window !== 'undefined' ? window : globalThis);
