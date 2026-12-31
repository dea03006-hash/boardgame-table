/* =====================================================================
   GAMES 5 — 4차 신작 6종 for the hub (총 27종 + 전 게임 ⚡ 스피드전 / 👑 클래식):
     22. 탑텐 TV (TopTen)          2~10인  사람 전용 · 테마 질문 + 비밀 숫자(1~10) + 캡틴 정렬
     23. 어른들의 진실 질문 (Adult)  2~10인  사람 전용 · 밸런스/손가락 접기/이 중에 누가?/진실 혹은 도전
     24. 비밀 의회 (Dictator)       5~10인  봇 지원 · 개혁파 vs 수구파 vs 비밀 수장 · 입법·특별 권한·거부권
     25. 국경 검문소 (SheriffBag)    3~6인   봇 지원 · 합법 물품 4 + 밀수품 4 · 선언·뇌물·검문
     26. 폭탄냥이 (BoomCat)         2~6인   봇 지원 · 폭탄/해체/공격/건너뛰기/미래보기/셔플/부탁/아니야!/고양이 콤보
     27. 숫자 77 (Robo77)           1~8인   봇 지원 · 합계 77 초과 시 목숨 -1 · ×2·−10·0·방향 전환·2장
   Same contract as engine.js / games2~4.js:
     createState(cfg, rnd) · dispatch(state, act, rnd) · botAction(state[, seat])
     + BH.projectForPlayer(gameKey, state, seat) projections (secret separation)
     + BH.normalizeGameState(...) for Firebase RTDB round-trips (null / empty arrays vanish).
   Loaded right AFTER games4.js (index.html) and works in the browser + Node.
   All names/themes/artwork are original — no trademarked illustrations.
   ===================================================================== */
(function (root) {
  'use strict';
  var BH = root.BH;
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function shuffle(a, rnd) { return BH.shuffle(a, rnd); }
  function ri(r, n) { var v = Math.floor((r || Math.random)() * n); return v < 0 ? 0 : (v >= n ? n - 1 : v); }

  /* Shared seat planner (same as games4): 1 human → auto AI bots up to targetN. */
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
     22. 탑텐 TV (TopTen) — 2~10인 · 사람 전용 (디코 음성 파티)
     - 테마 질문 카드 49종 (일상 22 · 드립 14 · 상상 13)
     - 캡틴(리더)을 제외한 모든 플레이어에게 1~10 중 서로 다른 비밀 숫자 배분
     - 각자 자기 숫자에 맞는 힌트를 음성으로 말함 → 캡틴이 화살표로 정렬 → 오름차순 정답 공개
     - ⚡ 스피드: 3라운드 · 실패 3회면 조기 종료 · 일상+드립 테마 · 성공 모두 +1
     - 👑 클래식: 5라운드 · 전체 테마 · 완벽 정렬 모두 +2 + 캡틴 유니콘 +1 · 실패 시 캡틴은 맞힌 자리 수만큼 점수
     - 🦄 유니콘 = 완벽 정렬 달성 횟수 / 💩 똥칩 = 캡틴 실패 횟수 (동점 tie-breaker)
     ===================================================================== */
  var TopTen = (function () {
    var THEMES = [
      { id: 1, cat: 'daily', text: '내가 아침에 제일 먼저 하는 일' },
      { id: 2, cat: 'daily', text: '내 인생 최고의 야식' },
      { id: 3, cat: 'daily', text: '출근길에 제일 듣고 싶은 노래' },
      { id: 4, cat: 'daily', text: '내가 제일 무서워하는 벌레' },
      { id: 5, cat: 'daily', text: '내 방에서 제일 비싼 물건' },
      { id: 6, cat: 'daily', text: '주말에 제일 많이 하는 짓' },
      { id: 7, cat: 'daily', text: '내가 제일 자주 하는 핑계' },
      { id: 8, cat: 'daily', text: '내 가방에 항상 있는 물건' },
      { id: 9, cat: 'daily', text: '내가 제일 아끼는 옷' },
      { id: 10, cat: 'daily', text: '밥 먹을 때 제일 먼저 집는 반찬' },
      { id: 11, cat: 'daily', text: '내 첫 월급으로 산 것' },
      { id: 12, cat: 'daily', text: '내가 제일 많이 쓰는 이모티콘' },
      { id: 13, cat: 'daily', text: '내 인생 최고의 여행지' },
      { id: 14, cat: 'daily', text: '내가 제일 좋아하는 계절' },
      { id: 15, cat: 'daily', text: '술 마시면 제일 먼저 하는 말' },
      { id: 16, cat: 'daily', text: '내 지갑 속 필수템' },
      { id: 17, cat: 'daily', text: '초등학교 때 내 장래희망' },
      { id: 18, cat: 'daily', text: '내가 제일 자주 가는 카페 메뉴' },
      { id: 19, cat: 'daily', text: '내 폰 배경화면' },
      { id: 20, cat: 'daily', text: '내가 제일 잘하는 요리' },
      { id: 21, cat: 'daily', text: '심심할 때 제일 먼저 여는 앱' },
      { id: 22, cat: 'daily', text: '내가 제일 최근에 산 물건' },
      { id: 23, cat: 'drip', text: '제일 맛없는 이름의 음식' },
      { id: 24, cat: 'drip', text: '이름만 들으면 무서운 직업' },
      { id: 25, cat: 'drip', text: '세상에서 제일 쓸모없는 초능력' },
      { id: 26, cat: 'drip', text: '꼭 한 번 써먹고 싶은 별명' },
      { id: 27, cat: 'drip', text: '로봇이 대신 해줬으면 하는 일' },
      { id: 28, cat: 'drip', text: '제일 어이없는 변명' },
      { id: 29, cat: 'drip', text: '이모티콘만으로 표현한 직장인 감정' },
      { id: 30, cat: 'drip', text: '누가 들어도 웃긴 팀 이름' },
      { id: 31, cat: 'drip', text: '제일 멋있는 호랑이 이름' },
      { id: 32, cat: 'drip', text: '카톡에서 제일 짜증 나는 말' },
      { id: 33, cat: 'drip', text: '회식에서 제일 피하고 싶은 순간' },
      { id: 34, cat: 'drip', text: '제일 부러운 동물의 하루' },
      { id: 35, cat: 'drip', text: '한 줄로 압축한 인생 영화 제목' },
      { id: 36, cat: 'drip', text: '누구나 공감하는 지하철 풍경' },
      { id: 37, cat: 'fantasy', text: '하루 동안 투명 인간이 된다면 제일 먼저 하는 일' },
      { id: 38, cat: 'fantasy', text: '대통령이 되면 제일 먼저 하는 일' },
      { id: 39, cat: 'fantasy', text: '타임머신을 타고 10년 전으로 간다면 제일 먼저 하는 일' },
      { id: 40, cat: 'fantasy', text: '동물과 대화할 수 있다면 제일 먼저 묻는 질문' },
      { id: 41, cat: 'fantasy', text: '세상에 하나뿐인 가게를 연다면 파는 것' },
      { id: 42, cat: 'fantasy', text: '슈퍼히어로가 된다면 갖고 싶은 능력' },
      { id: 43, cat: 'fantasy', text: '무인도에 하나만 가져간다면' },
      { id: 44, cat: 'fantasy', text: '100억이 생기면 제일 먼저 하는 일' },
      { id: 45, cat: 'fantasy', text: '다른 사람의 하루를 체험할 수 있다면 골라볼 사람' },
      { id: 46, cat: 'fantasy', text: '달에 이사를 간다면 제일 먼저 챙길 것' },
      { id: 47, cat: 'fantasy', text: '내일이 세상의 마지막 날이라면 마지막으로 먹을 음식' },
      { id: 48, cat: 'fantasy', text: '게임 속 NPC가 된다면 외칠 대사' },
      { id: 49, cat: 'fantasy', text: '악당 보스라면 비밀 본부를 차릴 장소' }
    ];
    var CAT_LABEL = { daily: '🏠 일상', drip: '😆 드립', fantasy: '🪐 상상' };
    var CFG = {
      speed: { rounds: 3, failLimit: 3, cats: ['daily', 'drip'] },
      classic: { rounds: 5, failLimit: 0, cats: ['daily', 'drip', 'fantasy'] }
    };
    function cfgOf(mode) { return mode === 'classic' ? CFG.classic : CFG.speed; }
    function nonCaptains(s) { var out = []; for (var i = 0; i < s.n; i++) if (i !== s.captain) out.push(i); return out; }
    function deal(s, rnd) {
      var r = rnd || Math.random;
      var c = cfgOf(s.gameMode);
      var pool = THEMES.filter(function (t) { return c.cats.indexOf(t.cat) >= 0 && s.used.indexOf(t.id) < 0; });
      if (!pool.length) { s.used = []; pool = THEMES.filter(function (t) { return c.cats.indexOf(t.cat) >= 0; }); }
      var th = pool[ri(r, pool.length)];
      s.used.push(th.id);
      s.theme = { id: th.id, cat: th.cat, text: th.text };
      var vals = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], r);
      var ncs = nonCaptains(s);
      s.numbers = [];
      for (var i = 0; i < s.n; i++) s.numbers.push(-1);
      ncs.forEach(function (seat, k) { s.numbers[seat] = vals[k]; });
      s.ready = [];
      for (var j = 0; j < s.n; j++) s.ready.push(false);
      s.order = shuffle(ncs.slice(), r);
      s.roundResult = null;
      s.lastPoints = null;
      s.phase = 'hint';
      s.log.push('📺 라운드 ' + s.round + ' — 캡틴: ' + s.names[s.captain] + ' · 테마: ' + th.text);
    }
    function createState(cfg, rnd) {
      cfg = cfg || {};
      var r = rnd || Math.random;
      var plan = seatPlan(cfg, 10, 0);
      var n = plan.n, gm = cfg.gameMode === 'classic' ? 'classic' : 'speed';
      var c = cfgOf(gm);
      var s = {
        n: n, humanCount: plan.humanCount, names: plan.names, bots: plan.bots, gameMode: gm, seq: 0,
        maxRounds: c.rounds, failLimit: c.failLimit, round: 1, fails: 0,
        captain: 0, phase: 'hint', theme: null, used: [],
        numbers: [], ready: [], order: [],
        scores: plan.names.map(function () { return 0; }),
        unicorns: plan.names.map(function () { return 0; }),
        dung: plan.names.map(function () { return 0; }),
        roundResult: null, lastPoints: null,
        log: [], result: null, over: false
      };
      s.log.push('📺 탑텐 TV 시작 — ' + n + '명 · ' + gm + ' · ' + c.rounds + '라운드');
      deal(s, r);
      return s;
    }
    function finish(s) {
      s.over = true; s.phase = 'result';
      var best = -1, winners = [];
      for (var i = 0; i < s.n; i++) {
        if (s.scores[i] > best) best = s.scores[i];
      }
      var cand = [];
      for (var j = 0; j < s.n; j++) if (s.scores[j] === best) cand.push(j);
      var maxU = -1;
      cand.forEach(function (k) { if (s.unicorns[k] > maxU) maxU = s.unicorns[k]; });
      var cand2 = cand.filter(function (k) { return s.unicorns[k] === maxU; });
      var minD = Infinity;
      cand2.forEach(function (k) { if (s.dung[k] < minD) minD = s.dung[k]; });
      winners = cand2.filter(function (k) { return s.dung[k] === minD; });
      s.result = {
        winners: winners, scores: s.scores.slice(),
        reason: winners.map(function (w) { return s.names[w]; }).join(', ') + ' 우승! (' + best + '점' + (maxU > 0 ? ' · 🦄 ' + maxU : '') + ')'
      };
      s.log.push('🏆 ' + s.result.reason);
    }
    function _dispatch(st, act, rnd) {
      var s = clone(st);
      if (s.log && s.log.length > 90) s.log = s.log.slice(-90);
      if (s.over || s.phase === 'result') return s;
      if (act.type === 'ready') {
        if (s.phase !== 'hint') return s;
        var seat = act.seat;
        if (!(seat >= 0 && seat < s.n) || seat === s.captain || s.ready[seat]) return s;
        s.ready[seat] = true;
        var ncs = nonCaptains(s);
        var all = ncs.every(function (k) { return s.ready[k]; });
        if (all) {
          s.phase = 'order';
          s.log.push('🙋 모두 힌트를 외쳤어요 — ' + s.names[s.captain] + ' 캡틴 정렬 차례!');
        }
        return s;
      }
      if (act.type === 'move') {
        if (s.phase !== 'order' || act.seat !== s.captain) return s;
        var idx = Number(act.idx), dir = Number(act.dir) < 0 ? -1 : 1;
        var j = idx + dir;
        if (!(idx >= 0 && idx < s.order.length) || !(j >= 0 && j < s.order.length)) return s;
        var tmp = s.order[idx]; s.order[idx] = s.order[j]; s.order[j] = tmp;
        return s;
      }
      if (act.type === 'submit') {
        if (s.phase !== 'order' || act.seat !== s.captain) return s;
        var ncs2 = nonCaptains(s);
        var actual = ncs2.slice().sort(function (a, b) { return s.numbers[a] - s.numbers[b]; });
        var correct = 0;
        for (var p = 0; p < actual.length; p++) if (s.order[p] === actual[p]) correct++;
        var perfect = correct === actual.length;
        var pts = s.names.map(function () { return 0; });
        if (s.gameMode === 'classic') {
          if (perfect) {
            for (var q = 0; q < s.n; q++) pts[q] += 2;
            pts[s.captain] += 1; s.unicorns[s.captain]++;
            s.log.push('🦄 완벽 정렬! 모두 +2 · 캡틴 유니콘 +1');
          } else {
            pts[s.captain] += correct; s.dung[s.captain]++;
            s.log.push('💩 빗나감 — 캡틴은 맞힌 자리 ' + correct + '점 · 똥칩 +1');
          }
        } else {
          if (perfect) {
            for (var q2 = 0; q2 < s.n; q2++) pts[q2] += 1;
            s.unicorns[s.captain]++;
            s.log.push('🦄 완벽 정렬! 모두 +1');
          } else {
            s.fails++; s.dung[s.captain]++;
            s.log.push('💩 빗나감 — 실패 ' + s.fails + '/' + s.failLimit + ' · 똥칩 +1');
          }
        }
        for (var z = 0; z < s.n; z++) s.scores[z] += pts[z];
        s.lastPoints = pts;
        s.roundResult = {
          round: s.round, order: s.order.slice(), actual: actual, correct: correct, perfect: perfect,
          points: pts, captain: s.captain, numbers: s.numbers.slice()
        };
        var endNow = s.round >= s.maxRounds || (s.gameMode === 'speed' && s.fails >= s.failLimit);
        s.roundResult.final = endNow;
        s.phase = 'reveal';
        return s;
      }
      if (act.type === 'next') {
        if (s.phase !== 'reveal') return s;
        var rr = s.roundResult || {};
        if (rr.final || s.round >= s.maxRounds || (s.gameMode === 'speed' && s.fails >= s.failLimit)) {
          finish(s);
          return s;
        }
        s.round++;
        s.captain = (s.captain + 1) % s.n;
        deal(s, rnd || Math.random);
        return s;
      }
      return s;
    }
    function botAction() { return null; } // 사람 전용
    function projectForPlayer(s, state, seat) {
      var reveal = state.phase === 'reveal' || state.phase === 'result';
      s.myNumber = (seat >= 0 && seat < state.n) ? state.numbers[seat] : -1;
      if (!reveal) s.numbers = state.numbers.map(function (v) { return v >= 0 ? -2 : -1; });
      return s;
    }
    function dispatch(st, act, rnd) {
      var out = _dispatch(st, act, rnd);
      if (out && st && out !== st && JSON.stringify(out) !== JSON.stringify(st)) out.seq = (st.seq || 0) + 1;
      return out;
    }
    return {
      THEMES: THEMES, CAT_LABEL: CAT_LABEL, CFG: CFG,
      createState: createState, dispatch: dispatch, botAction: botAction, projectForPlayer: projectForPlayer
    };
  })();

  /* =====================================================================
     23. 어른들의 진실 질문 (AdultPack) — 2~10인 · 사람 전용 · 술자리 파티팩
     4종 미니게임: 밸런스 게임 · 손가락 접기 · 이 중에 누가? · 진실 혹은 도전
     수위 토글: 순한맛(mild) / 매운맛 19+(spicy) — 노골적 음란물 없이 아찔·유쾌·솔직한 술자리 톤
     ⚡ 스피드: 10라운드 · 대기실에서 고른 미니게임 한 가지 · 이 중에 누가는 공개 지목
     👑 클래식: 20라운드 · 4종 미니게임 셔플 · 이 중에 누가는 비밀 지목 · 점수/벌칙 누적
     점수: 밸런스 다수파 +1(동률 전원 +1) · 손가락 "안 해봤다" +1(해봤다 = 접기 벌칙) ·
           누가 최다 지목 +2 · 진실 +1 / 도전 +2 / 패스 = 벌칙 +1
     ===================================================================== */
  var AdultPack = (function () {
    var MODES = [
      { id: 'balance', name: '밸런스 게임', emoji: '⚖️', desc: 'A vs B, 다수파가 이긴다!' },
      { id: 'finger', name: '손가락 접기', emoji: '✋', desc: '해봤다면 손가락 접기 — 안 해본 사람이 +1!' },
      { id: 'who', name: '이 중에 누가?', emoji: '👉', desc: '가장 ~한 사람을 지목 — 최다 득표 +2!' },
      { id: 'truth', name: '진실 혹은 도전', emoji: '🎲', desc: '진실 +1 · 도전 +2 · 패스는 벌칙 +1' }
    ];
    var PACKS = {
      balance: {
        mild: [
          { a: '민트초코', b: '파인애플 피자' }, { a: '아침형 인간', b: '저녁형 인간' },
          { a: '치킨엔 콜라', b: '치킨엔 맥주' }, { a: '계획 여행', b: '즉흥 여행' },
          { a: '첫사랑과 재회', b: '새로운 인연' }, { a: '연상 연인', b: '연하 연인' },
          { a: '1분 카톡 답장', b: '긴 전화 통화' }, { a: '집에서 휴가', b: '해외 여행' },
          { a: '평생 매운맛 포기', b: '평생 단맛 포기' }, { a: '로또 10억 일시불', b: '매달 300만 원 평생' },
          { a: '월요일 새벽 5시 기상', b: '금요일 밤 야근' }, { a: '노래방 100점', b: '회식 인기 폭발' },
          { a: '과거로 1년', b: '미래로 1년' }, { a: '연인과 24시간 붙어 있기', b: '연인과 1주일 연락 끊기' }
        ],
        spicy: [
          { a: '연인의 옛 연인 스토리 끝까지 듣기', b: '내 옛 연인 이야기를 연인에게 고백하기' },
          { a: '술자리에서 첫인상 솔직하게 듣기', b: '내 과거 흑역사 전부 고백하기' },
          { a: '연인과 1주일 냉전', b: '연인과 격정적인 싸움 한 판' },
          { a: '3년 뒤 결혼하는 연인', b: '지금 당장 설레는 썸' },
          { a: '연인과 휴대폰 비밀번호 공유', b: '연인의 과거 사진첩 열람' },
          { a: '취해서 첫 고백', b: '술 없이 냉정하게 고백' },
          { a: '연인 몰래 밤샘 놀다 들키기', b: '연인에게 거짓말하다 바로 들키기' },
          { a: '전 연인과 우연히 마주친 날', b: '연인 친구가 나를 마음에 들어 하는 날' },
          { a: '연인과 첫 여행 바로 떠나기', b: '6개월간 손도 못 잡고 연애하기' },
          { a: '내 폰 갤러리 전부 공개', b: '내 통화 내역 전부 공개' },
          { a: '연인 친구 목록 1번에 저장된 이름 밝히기', b: '내가 제일 무서워하는 연인의 질투 포인트 밝히기' },
          { a: '소개팅에서 바로 결혼 얘기', b: '3년 연애 끝에 결혼 얘기' },
          { a: '술자리에서 연애 상담 전부 공개', b: '술자리에서 19금 질문에 솔직하게 답하기' },
          { a: '연인 앞에서 완전 민낯', b: '연인 앞에서 첫 눈물' }
        ]
      },
      finger: {
        mild: [
          '몰래 학원을 땡땡이쳐봤다', '길에서 모르는 사람에게 길을 물어봤다', '노래방에서 100점을 받아봤다',
          '하루 종일 잠만 자봤다', '새벽에 편의점 라면을 먹어봤다', '소개팅을 해봤다',
          '친구에게 돈을 빌려봤다', '길에서 넘어져 봤다', '비 오는 날 우산 없이 뛰어봤다',
          '먹고 싶은 걸 참아봤다', '가보지 못한 나라를 상상해봤다', '연인의 생일을 까먹어봤다',
          '폰 보며 걸어가다 부딪혀 봤다', '혼자 영화관에 가봤다'
        ],
        spicy: [
          '썸 타던 사람에게 고백을 해봤다', '연인이 있는 사람을 좋아해 봤다', '전 연인에게 먼저 연락해 봤다',
          '소개팅 상대에게 매력을 느껴봤다', '술자리에서 첫인상 1위를 지목해봤다',
          '연인 몰래 이성 친구와 단둘이 술을 마셔봤다', '연인을 질투하게 만들어봤다',
          '연인과의 싸움에서 먼저 사과해봤다', '연인 앞에서 술 취해 욕을 해봤다',
          '전 연인 SNS를 몰래 염탐해봤다', '연인에게 19금 질문을 직접 해봤다',
          '술자리에서 이상형 순위를 말해봤다', '연인과 한 방에서 밤을 보내봤다',
          '짝사랑하는 사람의 SNS를 매일 확인해봤다'
        ]
      },
      who: {
        mild: [
          '이 중에 제일 웃음이 밝은 사람', '이 중에 제일 늦잠을 잘 자는 것 같은 사람',
          '이 중에 드라마를 제일 많이 본 것 같은 사람', '이 중에 제일 귀여운 척을 잘할 것 같은 사람',
          '이 중에 요리를 제일 잘할 것 같은 사람', '이 중에 제일 먼저 결혼할 것 같은 사람',
          '이 중에 돈을 제일 많이 모을 것 같은 사람', '이 중에 고집이 제일 셀 것 같은 사람',
          '이 중에 여행을 제일 많이 다닐 것 같은 사람', '이 중에 제일 상태가 안 좋아 보이는 사람',
          '이 중에 욕을 제일 잘할 것 같은 사람', '이 중에 사랑에 제일 빠지기 쉬운 사람',
          '이 중에 필터 없이 말할 것 같은 사람', '이 중에 나와 술이 제일 맞을 것 같은 사람'
        ],
        spicy: [
          '이 중에 연애 한 판을 제일 잘할 것 같은 사람', '이 중에 인기가 많아서 연인이 질투할 것 같은 사람',
          '이 중에 도도하게 찰 것 같은 사람', '이 중에 술자리에서 고백을 할 것 같은 사람',
          '이 중에 19금 농담을 제일 잘 던질 것 같은 사람', '이 중에 연인에게 제일 집착할 것 같은 사람',
          '이 중에 썸남·썸녀를 제일 많이 만날 것 같은 사람', '이 중에 연인과의 싸움에서 이길 것 같은 사람',
          '이 중에 전 연인을 제일 잊지 못할 것 같은 사람', '이 중에 술 취하면 애교를 제일 부릴 것 같은 사람',
          '이 중에 제일 먼저 연애를 시작할 것 같은 사람', '이 중에 밤에 연락이 제일 잘 되는 사람',
          '이 중에 연인의 휴대폰을 제일 뒤질 것 같은 사람', '이 중에 오늘 밤 고백받을 것 같은 사람'
        ]
      },
      truth: {
        mild: [
          { t: '내 인생 최고의 흑역사를 말해 보세요.', d: '애교 3단 콤보를 선보이세요.' },
          { t: '가장 최근에 한 거짓말은?', d: '왼쪽 사람의 칭찬을 30초 동안 하세요.' },
          { t: '내가 가장 부러워하는 사람은 누구인가요?', d: '노래 한 소절을 불러보세요.' },
          { t: '내가 제일 아끼는 물건은?', d: '그 자리에서 러브송 가사를 읊어보세요.' },
          { t: '생애 첫인상이 나빴던 사람은?', d: '상대가 말한 단어로 3행시를 지으세요.' },
          { t: '초등학교 시절 별명은?', d: '오늘 입은 옷을 소개하는 패션쇼를 하세요.' },
          { t: '내가 가진 가장 쓸데없는 능력은?', d: '그 능력을 지금 보여주세요.' },
          { t: '내 방에서 제일 부끄러운 물건은?', d: '휴대폰 배경화면을 공개하세요.' },
          { t: '가장 최근에 울었던 이유는?', d: '울끈한 표정을 10초 지어보세요.' },
          { t: '내가 제일 후회하는 선택은?', d: '지금 다시 그 선택을 하는 연기를 하세요.' },
          { t: '내 인생에서 제일 맛있었던 음식은?', d: '그 음식을 먹는 표정을 리얼하게 연기하세요.' },
          { t: '내가 가장 많이 하는 거짓말은?', d: '그 거짓말을 발뺌하는 연기를 하세요.' }
        ],
        spicy: [
          { t: '지금 이 자리에서 제일 눈에 들어오는 사람은?', d: '마음에 드는 사람에게 오늘 가장 설레는 말을 30초간 하세요.' },
          { t: '연애할 때 내가 제일 못하는 것은?', d: '연인에게 애교 섞은 사과를 연기해 보세요.' },
          { t: '전 연인에게 마지막으로 보낸 메시지는?', d: '그 메시지를 감성 낭독하세요.' },
          { t: '술 취하면 내가 하는 가장 위험한 행동은?', d: '그 행동을 하는 척 10초 연기하세요.' },
          { t: '이 중에 썸 타면 제일 재미있을 것 같은 사람은?', d: '그 사람에게 첫 고백을 하세요.' },
          { t: '연인에게 숨긴 비밀 한 가지는?', d: '그 비밀을 털어놓는 척 연기하세요.' },
          { t: '가장 격했던 연애의 순간은?', d: '그 순간을 재연해 보세요.' },
          { t: '내 이상형 3가지를 말해 보세요.', d: '지금 이 자리에서 이상형 1위에게 점수를 주세요.' },
          { t: '내가 받아본 최고의 고백은?', d: '그 고백을 다시 재연하세요.' },
          { t: '연인 몰래 한 가장 큰 비밀은?', d: '오른쪽 사람에게 비밀스러운 눈빛을 10초 보내세요.' },
          { t: '19금 농담을 들으면 나는 어떤 반응인가요?', d: '가장 아찔한 표정을 지어보세요.' },
          { t: '지금까지의 연애 중 가장 아찔했던 순간은?', d: '그 순간을 한 장면처럼 연기하세요.' }
        ]
      }
    };
    var MINI_LABEL = { balance: '⚖️ 밸런스 게임', finger: '✋ 손가락 접기', who: '👉 이 중에 누가?', truth: '🎲 진실 혹은 도전' };
    function modeAt(s, idx) { return s.seqList[idx - 1]; }
    function pickPrompt(s, mode, rnd) {
      var r = rnd || Math.random;
      var pool = PACKS[mode][s.spice] || PACKS[mode].mild;
      var key = mode + ':' + s.spice + ':';
      var avail = [];
      for (var i = 0; i < pool.length; i++) if (s.used.indexOf(key + i) < 0) avail.push(i);
      if (!avail.length) {
        s.used = s.used.filter(function (u) { return u.indexOf(key) !== 0; });
        for (var j = 0; j < pool.length; j++) avail.push(j);
      }
      var idx = avail[ri(r, avail.length)];
      s.used.push(key + idx);
      return idx;
    }
    function deal(s, rnd) {
      var r = rnd || Math.random;
      var mode = modeAt(s, s.round);
      s.mode = mode;
      var idx = pickPrompt(s, mode, r);
      var raw = PACKS[mode][s.spice][idx];
      s.prompt = { idx: idx, mode: mode };
      if (mode === 'balance') { s.prompt.a = raw.a; s.prompt.b = raw.b; s.prompt.text = raw.a + ' vs ' + raw.b; }
      else if (mode === 'truth') { s.prompt.t = raw.t; s.prompt.d = raw.d; s.prompt.text = raw.t; }
      else { s.prompt.text = raw; }
      s.choices = [];
      for (var i = 0; i < s.n; i++) s.choices.push(null);
      s.roundResult = null;
      s.phase = 'play';
      s.log.push('🔥 라운드 ' + s.round + '/' + s.maxRounds + ' — ' + MINI_LABEL[mode] + ' · ' + (s.spice === 'spicy' ? '매운맛 19+' : '순한맛'));
    }
    function createState(cfg, rnd) {
      cfg = cfg || {};
      var r = rnd || Math.random;
      var plan = seatPlan(cfg, 10, 0);
      var n = plan.n, gm = cfg.gameMode === 'classic' ? 'classic' : 'speed';
      var spice = cfg.spice === 'spicy' ? 'spicy' : 'mild';
      var mini = ['balance', 'finger', 'who', 'truth'].indexOf(cfg.mini) >= 0 ? cfg.mini : 'balance';
      var maxRounds = gm === 'classic' ? 20 : 10;
      var seqList = [];
      var order = ['balance', 'finger', 'who', 'truth'];
      if (gm === 'classic') {
        var all = [];
        for (var k = 0; k < maxRounds; k++) all.push(order[k % 4]);
        seqList = shuffle(all, r);
      } else {
        for (var m = 0; m < maxRounds; m++) seqList.push(mini);
      }
      var s = {
        n: n, humanCount: plan.humanCount, names: plan.names, bots: plan.bots, gameMode: gm, seq: 0,
        spice: spice, mini: mini, maxRounds: maxRounds, round: 1, seqList: seqList,
        mode: seqList[0], prompt: null, used: [], choices: [],
        scores: plan.names.map(function () { return 0; }),
        folds: plan.names.map(function () { return 0; }),
        roundResult: null, log: [], result: null, over: false, phase: 'play'
      };
      s.seqList = seqList;
      s.log.push('🔥 어른들의 진실 질문 시작 — ' + n + '명 · ' + (spice === 'spicy' ? '매운맛 19+' : '순한맛') + ' · ' + maxRounds + '라운드');
      deal(s, r);
      return s;
    }
    function finish(s) {
      s.over = true; s.phase = 'result';
      var best = -1;
      for (var i = 0; i < s.n; i++) if (s.scores[i] > best) best = s.scores[i];
      var cand = [];
      for (var j = 0; j < s.n; j++) if (s.scores[j] === best) cand.push(j);
      var minF = Infinity;
      cand.forEach(function (k) { if (s.folds[k] < minF) minF = s.folds[k]; });
      var winners = cand.filter(function (k) { return s.folds[k] === minF; });
      s.result = { winners: winners, scores: s.scores.slice(), folds: s.folds.slice(),
        reason: winners.map(function (w) { return s.names[w]; }).join(', ') + ' 우승! (' + best + '점 · 벌칙 ' + minF + '회)' };
      s.log.push('🏆 ' + s.result.reason);
    }
    function validChoice(s, seat, v) {
      if (s.mode === 'balance') return v === 'a' || v === 'b';
      if (s.mode === 'finger') return v === 'yes' || v === 'no';
      if (s.mode === 'truth') return v === 'truth' || v === 'dare' || v === 'pass';
      if (s.mode === 'who') {
        var t = Number(v);
        return Number.isInteger(t) && t >= 0 && t < s.n && t !== seat;
      }
      return false;
    }
    function resolve(s) {
      var mode = s.mode, pts = s.names.map(function () { return 0; }), lines = [], tally = null, i;
      if (mode === 'balance') {
        var ca = 0, cb = 0;
        for (i = 0; i < s.n; i++) { if (s.choices[i] === 'a') ca++; else if (s.choices[i] === 'b') cb++; }
        tally = { a: ca, b: cb };
        if (ca === cb) { for (i = 0; i < s.n; i++) pts[i] = 1; lines.push('⚖️ ' + ca + ' : ' + cb + ' 무승부 — 모두 +1!'); }
        else {
          var win = ca > cb ? 'a' : 'b';
          for (i = 0; i < s.n; i++) if (s.choices[i] === win) pts[i] = 1;
          lines.push('⚖️ ' + ca + ' : ' + cb + ' — ' + (win === 'a' ? s.prompt.a : s.prompt.b) + ' 다수파 +1!');
        }
      } else if (mode === 'finger') {
        var yes = 0, no = 0;
        for (i = 0; i < s.n; i++) {
          if (s.choices[i] === 'yes') { yes++; s.folds[i]++; } else { no++; pts[i] = 1; }
        }
        tally = { yes: yes, no: no };
        lines.push('✋ 해봤다 ' + yes + '명(접기 벌칙) · 안 해봤다 ' + no + '명(+1)');
      } else if (mode === 'who') {
        var cnt = s.names.map(function () { return 0; });
        for (i = 0; i < s.n; i++) { var t = Number(s.choices[i]); if (t >= 0 && t < s.n) cnt[t]++; }
        tally = cnt;
        var mx = 0;
        for (i = 0; i < s.n; i++) if (cnt[i] > mx) mx = cnt[i];
        for (i = 0; i < s.n; i++) if (cnt[i] === mx && mx > 0) { pts[i] = 2; lines.push('👉 ' + s.names[i] + ' 님이 ' + mx + '표로 최다 지목 — +2!'); }
      } else if (mode === 'truth') {
        var tr = 0, da = 0, pa = 0;
        for (i = 0; i < s.n; i++) {
          if (s.choices[i] === 'truth') { tr++; pts[i] = 1; }
          else if (s.choices[i] === 'dare') { da++; pts[i] = 2; }
          else { pa++; s.folds[i]++; }
        }
        tally = { truth: tr, dare: da, pass: pa };
        lines.push('🎲 진실 ' + tr + '명(+1) · 도전 ' + da + '명(+2) · 패스 ' + pa + '명(벌칙 +1)');
      }
      for (i = 0; i < s.n; i++) s.scores[i] += pts[i];
      var endNow = s.round >= s.maxRounds;
      s.roundResult = { round: s.round, mode: mode, choices: s.choices.slice(), tally: tally, points: pts, lines: lines, final: endNow };
      s.phase = 'reveal';
      lines.forEach(function (l) { s.log.push(l); });
    }
    function _dispatch(st, act, rnd) {
      var s = clone(st);
      if (s.log && s.log.length > 90) s.log = s.log.slice(-90);
      if (s.over || s.phase === 'result') return s;
      if (act.type === 'choose') {
        if (s.phase !== 'play') return s;
        var seat = act.seat;
        if (!(seat >= 0 && seat < s.n) || s.choices[seat] != null) return s;
        if (!validChoice(s, seat, act.value)) return s;
        s.choices[seat] = s.mode === 'who' ? Number(act.value) : act.value;
        var all = s.choices.every(function (c) { return c != null; });
        if (all) resolve(s);
        return s;
      }
      if (act.type === 'next') {
        if (s.phase !== 'reveal') return s;
        if (s.round >= s.maxRounds) { finish(s); return s; }
        s.round++;
        deal(s, rnd || Math.random);
        return s;
      }
      return s;
    }
    function botAction() { return null; } // 사람 전용
    function projectForPlayer(s, state, seat) {
      var live = state.phase !== 'play';
      if (state.phase === 'play' && state.mode === 'who' && state.gameMode === 'speed') live = true; // 공개 지목
      s.choices = state.choices.map(function (v, i) {
        if (live) return v;
        if (i === seat) return v;
        return v == null ? null : 'hidden';
      });
      s.submittedCount = state.choices.filter(function (c) { return c != null; }).length;
      return s;
    }
    function dispatch(st, act, rnd) {
      var out = _dispatch(st, act, rnd);
      if (out && st && out !== st && JSON.stringify(out) !== JSON.stringify(st)) out.seq = (st.seq || 0) + 1;
      return out;
    }
    return {
      MODES: MODES, PACKS: PACKS, MINI_LABEL: MINI_LABEL,
      createState: createState, dispatch: dispatch, botAction: botAction, projectForPlayer: projectForPlayer
    };
  })();

  /* =====================================================================
     24. 비밀 의회 (Dictator) — 5~10인 · 봇 지원 (5~10인 권장, 최소 5인 봇 보충)
     개혁파 🕊️ vs 수구파 🏛️ vs 비밀 수장 🎩 (의장 후보)
     - 의장이 총리 후보 지명 → 전원 비밀 찬반 투표(Ja/Nein, 공개 집계) → 과반 찬성이면 당선
     - 입법: 의장이 정책 3장 중 1장 폐기 → 총리가 남은 2장 중 1장 통과·1장 폐기
     - 특별 권한(수구 정책 누적 시): 조사 · 특별 지명 · 정책 엿보기 · 처형 + 거부권(Veto)
     - ⚡ 스피드: 개혁 4장 / 수구 5장 통과 시 승리 (빠른 템포) · 거부권은 수구 3장부터
     - 👑 클래식: 정통 개혁 5장 / 수구 6장 · 수구 3장 이후 비밀 수장이 총리 당선 시 즉시 수구파 승리
     - 표결 3회 연속 무산 → 카오스(덱 맨 위 정책 자동 통과) · 생존 3명 이하 시 비밀 수장 생존 여부로 승패
     ===================================================================== */
  var Dictator = (function () {
    var ROLE_PLAN = {
      5: { lib: 3, fas: 1, hitler: 1 }, 6: { lib: 4, fas: 1, hitler: 1 },
      7: { lib: 4, fas: 2, hitler: 1 }, 8: { lib: 5, fas: 2, hitler: 1 },
      9: { lib: 5, fas: 3, hitler: 1 }, 10: { lib: 6, fas: 3, hitler: 1 }
    };
    var ROLE_KR = { lib: '개혁파', fas: '수구파', hitler: '비밀 수장' };
    var ROLE_EMOJI = { lib: '🕊️', fas: '🏛️', hitler: '🎩' };
    var ROLE_GOAL = {
      lib: '수구 정책을 막고 개혁 정책을 목표 장수만큼 통과시키세요. (비밀 수장을 처형해도 승리!)',
      fas: '수구 정책을 통과시키거나, 수구 3장 이후 비밀 수장을 총리로 앉히면 승리!',
      hitler: '정체를 숨기세요. 수구 3장이 통과된 뒤 총리에 당선되면 즉시 승리!'
    };
    var POWER_KR = { investigate: '조사', exec: '처형', special: '특별 지명', peek: '정책 엿보기' };
    var POWER_EMOJI = { investigate: '🔍', exec: '⚡', special: '🎯', peek: '👀' };
    var POWER_DESC = {
      investigate: '한 명의 정체를 비밀리에 확인합니다 (개혁파/수구파 — 비밀 수장은 개혁파로 보임)',
      exec: '한 명을 의회에서 제명합니다 — 비밀 수장이면 개혁파 즉시 승리!',
      special: '다음 의장을 직접 지명합니다 (정상 순번을 건너뜀)',
      peek: '덱 맨 위 3장을 비밀리에 확인합니다'
    };
    function powerFor(n, fas) {
      if (n <= 6) return ({ 3: 'peek', 4: 'exec', 5: 'exec' })[fas] || null;
      if (n <= 8) return ({ 2: 'investigate', 3: 'special', 4: 'exec', 5: 'exec' })[fas] || null;
      return ({ 1: 'investigate', 2: 'investigate', 3: 'special', 4: 'exec', 5: 'exec' })[fas] || null;
    }
    function cfgOf(mode) {
      return mode === 'classic'
        ? { libWin: 5, fasWin: 6, libCards: 6, fasCards: 11, veto: 5 }
        : { libWin: 4, fasWin: 5, libCards: 6, fasCards: 6, veto: 3 };
    }
    function aliveCount(s) { var c = 0; for (var i = 0; i < s.n; i++) if (s.alive[i]) c++; return c; }
    function nextAlive(s, from) { for (var k = 1; k <= s.n; k++) { var t = (from + k) % s.n; if (s.alive[t]) return t; } return from; }
    function buildDeck(c) { var d = []; for (var i = 0; i < c.libCards; i++) d.push('lib'); for (var j = 0; j < c.fasCards; j++) d.push('fas'); return d; }
    function drawPolicy(s, rnd) {
      if (!s.deck.length) {
        if (s.discard.length) { s.deck = shuffle(s.discard, rnd); s.discard = []; s.log.push('♻️ 정책 덱 재섞기'); }
        else { s.deck = shuffle(buildDeck(cfgOf(s.gameMode)), rnd); s.log.push('♻️ 정책 덱 새로 채움'); }
      }
      return s.deck.pop();
    }
    function ensureDeck(s, rnd, n) {
      var guard = 0;
      while (s.deck.length < n && guard++ < 5) {
        if (s.discard.length) { s.deck = shuffle(s.deck.concat(s.discard), rnd); s.discard = []; }
        else s.deck = shuffle(s.deck.concat(buildDeck(cfgOf(s.gameMode))), rnd);
      }
    }
    function ineligible(s, t) {
      if (aliveCount(s) >= 5) return t === s.prevPresident || t === s.prevChancellor;
      return t === s.prevChancellor;
    }
    function eligibleTargets(s) {
      var out = [];
      for (var i = 0; i < s.n; i++) {
        if (i === s.president || !s.alive[i]) continue;
        if (ineligible(s, i)) continue;
        out.push(i);
      }
      return out;
    }
    function aliveOthers(s, seat) {
      var out = [];
      for (var i = 0; i < s.n; i++) if (i !== seat && s.alive[i]) out.push(i);
      return out;
    }
    function finish(s, side, reason) {
      s.over = true; s.phase = 'result';
      s.result = { side: side, reason: reason };
      s.log.push('🏆 ' + reason);
    }
    function checkWin(s) {
      if (s.lib >= s.libWin) { finish(s, 'lib', '개혁파가 개혁 정책 ' + s.lib + '장을 통과시켜 승리!'); return true; }
      if (s.fas >= s.fasWin) { finish(s, 'fas', '수구파가 수구 정책 ' + s.fas + '장을 통과시켜 승리!'); return true; }
      return false;
    }
    function nextRound(s) {
      s.phase = 'nominate'; s.chancellorCand = -1; s.chancellor = -1; s.votes = [];
      s.presidentHand = []; s.chancellorHand = []; s.pendingPower = null;
      s.vetoRequest = false; s.vetoAsked = false; s.peekCards = null; s.peekBy = -1;
    }
    function chaosEnact(s, rnd) {
      var card = drawPolicy(s, rnd);
      if (card === 'lib') s.lib++; else s.fas++;
      s.log.push('🗳️ 표결 3회 연속 무산 — 카오스! 덱 맨 위 ' + (card === 'lib' ? '🕊️ 개혁' : '🏛️ 수구') + ' 정책 자동 통과 (' + s.lib + '/' + s.fas + ')');
      s.electionTracker = 0; s.prevPresident = -1; s.prevChancellor = -1;
      if (checkWin(s)) return;
      s.president = nextAlive(s, s.president);
      nextRound(s);
    }
    function afterEnact(s, card, rnd) {
      s.prevPresident = s.president; s.prevChancellor = s.chancellor;
      if (checkWin(s)) return;
      if (card === 'fas') {
        var p = powerFor(s.n, s.fas);
        if (p) {
          s.pendingPower = { type: p, by: s.president };
          s.phase = 'power'; s.vetoRequest = false; s.vetoAsked = false;
          if (p === 'peek') { ensureDeck(s, rnd, 3); s.peekCards = s.deck.slice(-3).reverse(); s.peekBy = s.president; }
          return;
        }
      }
      s.president = nextAlive(s, s.president);
      nextRound(s);
    }
    function afterPower(s) {
      s.pendingPower = null; s.peekCards = null; s.peekBy = -1; s.vetoRequest = false;
      s.president = nextAlive(s, s.president);
      nextRound(s);
    }
    function resolveElection(s, rnd) {
      var ja = 0, nein = 0;
      for (var i = 0; i < s.n; i++) if (s.alive[i]) { if (s.votes[i] === 'ja') ja++; else if (s.votes[i] === 'nein') nein++; }
      var aliveN = aliveCount(s);
      var passed = ja > aliveN / 2;
      s.lastElection = { president: s.president, candidate: s.chancellorCand, votes: s.votes.slice(), ja: ja, nein: nein, passed: passed };
      if (passed) {
        s.chancellor = s.chancellorCand; s.electionTracker = 0;
        s.log.push('🗳️ 찬성 ' + ja + ' · 반대 ' + nein + ' — ' + s.names[s.chancellorCand] + ' 총리 당선!');
        if (s.roles[s.chancellor] === 'hitler' && s.fas >= 3) {
          finish(s, 'fas', '비밀 수장 ' + s.names[s.chancellor] + ' 님이 총리에 당선됐다! 수구파 승리!');
          return;
        }
        for (var k = 0; k < 3; k++) s.presidentHand.push(drawPolicy(s, rnd));
        s.phase = 'presDiscard'; s.vetoRequest = false; s.vetoAsked = false;
      } else {
        s.electionTracker++;
        s.log.push('🗳️ 찬성 ' + ja + ' · 반대 ' + nein + ' — 부결! (표결 무산 ' + s.electionTracker + '/3)');
        if (s.electionTracker >= 3) { chaosEnact(s, rnd); return; }
        s.president = nextAlive(s, s.president);
        nextRound(s);
      }
    }
    function createState(cfg, rnd) {
      cfg = cfg || {};
      var r = rnd || Math.random;
      var plan = seatPlan(cfg, 10, 5);
      var names = plan.names.slice(), bots = plan.bots.slice();
      var humanCount = plan.humanCount;
      while (names.length < 5) { names.push('🤖 AI 봇 ' + (names.length - humanCount)); bots.push(true); }
      var n = names.length;
      var gm = cfg.gameMode === 'classic' ? 'classic' : 'speed';
      var c = cfgOf(gm);
      var rp = ROLE_PLAN[n] || ROLE_PLAN[10];
      var roles = [];
      for (var i = 0; i < rp.lib; i++) roles.push('lib');
      for (var j = 0; j < rp.fas; j++) roles.push('fas');
      roles.push('hitler');
      roles = shuffle(roles, r);
      var s = {
        n: n, humanCount: humanCount, names: names, bots: bots, gameMode: gm, seq: 0,
        roles: roles, alive: names.map(function () { return true; }),
        lib: 0, fas: 0, libWin: c.libWin, fasWin: c.fasWin, vetoUnlock: c.veto,
        deck: shuffle(buildDeck(c), r), discard: [],
        phase: 'nominate', president: ri(r, n), chancellorCand: -1, chancellor: -1,
        prevPresident: -1, prevChancellor: -1, electionTracker: 0, votes: [],
        presidentHand: [], chancellorHand: [], pendingPower: null, peekCards: null, peekBy: -1,
        investResult: null, vetoRequest: false, vetoAsked: false, lastElection: null,
        log: [], result: null, over: false
      };
      s.log.push('🎩 비밀 의회 시작 — ' + n + '명 · ' + gm + ' · 개혁 ' + c.libWin + ' / 수구 ' + c.fasWin + ' 목표');
      s.log.push('👑 첫 의장: ' + s.names[s.president]);
      return s;
    }
    function _dispatch(st, act, rnd) {
      var s = clone(st);
      var r = rnd || Math.random;
      if (s.log && s.log.length > 120) s.log = s.log.slice(-120);
      if (s.over || s.phase === 'result') return s;
      if (act.type === 'nominate') {
        if (s.phase !== 'nominate' || act.seat !== s.president) return s;
        var t = Number(act.target);
        if (!(t >= 0 && t < s.n) || !s.alive[t] || t === s.president || ineligible(s, t)) return s;
        s.chancellorCand = t;
        s.votes = [];
        for (var i = 0; i < s.n; i++) s.votes.push(null);
        s.phase = 'vote';
        s.log.push('👑 ' + s.names[s.president] + ' 의장이 ' + s.names[t] + ' 님을 총리 후보로 지명!');
        return s;
      }
      if (act.type === 'vote') {
        if (s.phase !== 'vote') return s;
        var vs = act.seat;
        if (!(vs >= 0 && vs < s.n) || !s.alive[vs] || s.votes[vs] != null) return s;
        if (act.value !== 'ja' && act.value !== 'nein') return s;
        s.votes[vs] = act.value;
        var allVoted = true;
        for (var k = 0; k < s.n; k++) if (s.alive[k] && s.votes[k] == null) { allVoted = false; break; }
        if (allVoted) resolveElection(s, r);
        return s;
      }
      if (act.type === 'presDiscard') {
        if (s.phase !== 'presDiscard' || act.seat !== s.president) return s;
        var idx = Number(act.idx);
        if (!(idx >= 0 && idx < 3) || s.presidentHand.length < 3) return s;
        var card = s.presidentHand[idx];
        s.presidentHand.splice(idx, 1);
        s.discard.push(card);
        s.chancellorHand = s.presidentHand.slice();
        s.presidentHand = [];
        s.vetoRequest = false; s.vetoAsked = false;
        s.phase = 'chanEnact';
        s.log.push('📜 의장이 정책 1장을 폐기하고 2장을 총리에게 넘겼어요.');
        return s;
      }
      if (act.type === 'enact') {
        if (s.phase !== 'chanEnact' || act.seat !== s.chancellor) return s;
        var ei = Number(act.idx);
        if (!(ei >= 0 && ei < 2) || s.chancellorHand.length < 2) return s;
        var ecard = s.chancellorHand[ei], other = s.chancellorHand[1 - ei];
        s.chancellorHand = []; s.presidentHand = [];
        s.discard.push(other);
        if (ecard === 'lib') s.lib++; else s.fas++;
        s.log.push('📜 총리가 정책 통과: ' + (ecard === 'lib' ? '🕊️ 개혁' : '🏛️ 수구') + ' — 누적 개혁 ' + s.lib + ' / 수구 ' + s.fas);
        afterEnact(s, ecard, r);
        return s;
      }
      if (act.type === 'vetoAsk') {
        if (s.phase !== 'chanEnact' || act.seat !== s.chancellor || s.vetoRequest || s.vetoAsked) return s;
        if (s.fas < s.vetoUnlock) return s;
        s.vetoRequest = true; s.vetoAsked = true;
        s.log.push('🛑 총리가 거부권을 요청했어요 — 의장이 수락하거나 거절해야 해요.');
        return s;
      }
      if (act.type === 'vetoAccept') {
        if (s.phase !== 'chanEnact' || act.seat !== s.president || !s.vetoRequest) return s;
        (s.chancellorHand || []).forEach(function (c) { s.discard.push(c); });
        s.presidentHand = []; s.chancellorHand = []; s.vetoRequest = false;
        s.electionTracker++;
        s.log.push('🛑 의장이 거부권을 수락 — 두 정책 모두 폐기! (표결 무산 ' + s.electionTracker + '/3)');
        if (s.electionTracker >= 3) { chaosEnact(s, r); return s; }
        s.president = nextAlive(s, s.president);
        nextRound(s);
        return s;
      }
      if (act.type === 'vetoReject') {
        if (s.phase !== 'chanEnact' || act.seat !== s.president || !s.vetoRequest) return s;
        s.vetoRequest = false;
        s.log.push('🚫 의장이 거부권을 거절 — 총리가 1장을 통과시켜야 해요.');
        return s;
      }
      if (act.type === 'investigate' || act.type === 'execute' || act.type === 'special') {
        if (s.phase !== 'power' || act.seat !== s.president || !s.pendingPower) return s;
        var want = act.type === 'investigate' ? 'investigate' : act.type === 'execute' ? 'exec' : 'special';
        if (s.pendingPower.type !== want) return s;
        var pt2 = Number(act.target);
        if (!(pt2 >= 0 && pt2 < s.n) || !s.alive[pt2] || pt2 === s.president) return s;
        if (act.type === 'investigate') {
          var res = s.roles[pt2] === 'fas' ? 'fas' : 'lib';
          s.investResult = { by: s.president, target: pt2, result: res };
          s.log.push('🔍 ' + s.names[s.president] + ' 의장이 ' + s.names[pt2] + ' 님을 조사했어요 (결과는 의장만 확인).');
          afterPower(s);
          return s;
        }
        if (act.type === 'execute') {
          s.alive[pt2] = false;
          s.log.push('⚡ ' + s.names[s.president] + ' 의장이 ' + s.names[pt2] + ' 님을 처형했어요!');
          if (s.roles[pt2] === 'hitler') {
            finish(s, 'lib', '처형된 자가 비밀 수장이었다! 개혁파 승리!');
            return s;
          }
          var ac = aliveCount(s);
          if (ac <= 3) {
            var hitlerAlive = false;
            for (var h = 0; h < s.n; h++) if (s.alive[h] && s.roles[h] === 'hitler') hitlerAlive = true;
            if (hitlerAlive) finish(s, 'fas', '생존자가 ' + ac + '명으로 줄었고 비밀 수장이 살아 있다! 수구파 승리!');
            else finish(s, 'lib', '생존자가 ' + ac + '명으로 줄었고 비밀 수장이 사라졌다! 개혁파 승리!');
            return s;
          }
          afterPower(s);
          return s;
        }
        s.log.push('🎯 ' + s.names[s.president] + ' 의장이 ' + s.names[pt2] + ' 님을 다음 의장으로 특별 지명!');
        s.president = pt2;
        nextRound(s);
        return s;
      }
      if (act.type === 'powerDone') {
        if (s.phase !== 'power' || act.seat !== s.president || !s.pendingPower) return s;
        if (s.pendingPower.type !== 'peek') return s;
        s.log.push('👀 의장이 덱 맨 위 3장을 확인했어요 (비공개).');
        afterPower(s);
        return s;
      }
      return s;
    }
    function botAction(st, seat) {
      var s = st;
      if (!s || s.over || s.phase === 'result') return null;
      if (seat == null) seat = s.phase === 'vote' ? -1 : s.president;
      if (s.phase === 'nominate' && seat === s.president) {
        var el = eligibleTargets(s);
        if (!el.length) return null;
        var me = s.roles[seat], pick = null;
        var mates = el.filter(function (t) { return me === 'lib' ? s.roles[t] === 'lib' : (s.roles[t] === 'fas' || s.roles[t] === 'hitler'); });
        if (mates.length) pick = mates[ri(Math.random, mates.length)];
        if (pick == null) pick = el[ri(Math.random, el.length)];
        return { type: 'nominate', seat: seat, target: pick };
      }
      if (s.phase === 'vote') {
        var vs = seat;
        if (!(vs >= 0 && vs < s.n) || !s.alive[vs] || s.votes[vs] != null) return null;
        return { type: 'vote', seat: vs, value: 'ja' };
      }
      if (s.phase === 'presDiscard' && seat === s.president) {
        var h = s.presidentHand || [];
        if (h.length < 3) return null;
        var me2 = s.roles[seat], idx = 0;
        if (me2 === 'lib') { idx = h.indexOf('fas'); if (idx < 0) idx = 0; }
        else { idx = h.indexOf('lib'); if (idx < 0) idx = 0; }
        return { type: 'presDiscard', seat: seat, idx: idx };
      }
      if (s.phase === 'chanEnact' && seat === s.chancellor && !s.vetoRequest) {
        var ch = s.chancellorHand || [];
        if (ch.length < 2) return null;
        var me3 = s.roles[seat], ei = 0;
        if (me3 === 'lib') { ei = ch.indexOf('lib'); if (ei < 0) ei = 0; }
        else { ei = ch.indexOf('fas'); if (ei < 0) ei = 0; }
        return { type: 'enact', seat: seat, idx: ei };
      }
      if (s.phase === 'power' && s.president === seat && s.pendingPower) {
        var pt = s.pendingPower.type;
        if (pt === 'peek') return { type: 'powerDone', seat: seat };
        var pool2 = aliveOthers(s, seat);
        if (!pool2.length) return { type: 'powerDone', seat: seat };
        var tp = pool2[ri(Math.random, pool2.length)];
        if (pt === 'investigate') return { type: 'investigate', seat: seat, target: tp };
        if (pt === 'exec') return { type: 'execute', seat: seat, target: tp };
        if (pt === 'special') return { type: 'special', seat: seat, target: tp };
      }
      return null;
    }
    function projectForPlayer(s, state, seat) {
      var reveal = state.phase === 'result' || state.over;
      s.myRole = (seat >= 0 && seat < state.n) ? state.roles[seat] : null;
      s.roles = reveal ? state.roles.slice() : state.roles.map(function (r, i) { return i === seat ? r : 'hidden'; });
      s.teammates = [];
      if (!reveal && seat >= 0) {
        var mr = state.roles[seat];
        if (mr === 'fas' || mr === 'hitler') {
          for (var i = 0; i < state.n; i++) if (i !== seat && state.alive[i] && (state.roles[i] === 'fas' || state.roles[i] === 'hitler')) s.teammates.push(i);
        }
      }
      s.deckCount = state.deck.length; s.deck = [];
      s.discardCount = state.discard.length; s.discard = [];
      if (seat !== state.president || state.phase !== 'presDiscard') s.presidentHand = [];
      if (seat !== state.chancellor || state.phase !== 'chanEnact') s.chancellorHand = [];
      if (state.phase === 'vote') s.votes = state.votes.map(function (v, i) { return i === seat ? v : (v != null ? 'done' : null); });
      else s.votes = state.votes.slice();
      s.investResult = (state.investResult && state.investResult.by === seat) ? state.investResult : null;
      s.peekCards = (state.peekCards && state.peekBy === seat) ? state.peekCards.slice() : null;
      return s;
    }
    function dispatch(st, act, rnd) {
      var out = _dispatch(st, act, rnd);
      if (out && st && out !== st && JSON.stringify(out) !== JSON.stringify(st)) out.seq = (st.seq || 0) + 1;
      return out;
    }
    return {
      ROLE_KR: ROLE_KR, ROLE_EMOJI: ROLE_EMOJI, ROLE_GOAL: ROLE_GOAL, ROLE_PLAN: ROLE_PLAN,
      POWER_KR: POWER_KR, POWER_EMOJI: POWER_EMOJI, POWER_DESC: POWER_DESC, powerFor: powerFor, cfgOf: cfgOf,
      createState: createState, dispatch: dispatch, botAction: botAction, projectForPlayer: projectForPlayer
    };
  })();

  /* =====================================================================
     25. 국경 검문소 (SheriffBag) — 3~6인 · 봇 지원 · 노팅엄의 지방관 방식
     합법 물품 4종(사과·치즈·빵·닭) + 밀수품 4종(석궁·후추·비단·금화)
     - 상인들은 손패에서 1~5장을 가방에 넣고 "합법 물품 OO N개"라고 선언 (뇌물 제안 가능)
     - 보안관은 통과(뇌물 수령) 또는 검문: 밀수품이 나오면 압수+벌금, 합법이면 보안관이 보상금 지불
     - ⚡ 스피드: 인당 1회 보안관 교대 (빠른 1바퀴) · 킹/퀸 보너스 없음
     - 👑 클래식: 인당 2회 보안관 교대 (정통 풀 게임) · 매 라운드 각 합법 품목 최다 판매자 킹/퀸 보너스 +5닢
     - 시작 자금 20닢 · 라운드 종료 시 보관한 물품을 시장에 팔아 현금화 · 최종 현금 1위 우승
     ===================================================================== */
  var SheriffBag = (function () {
    var GOODS = [
      { id: 'apple', name: '사과', emoji: '🍎', value: 2 },
      { id: 'cheese', name: '치즈', emoji: '🧀', value: 3 },
      { id: 'bread', name: '빵', emoji: '🍞', value: 3 },
      { id: 'chicken', name: '닭', emoji: '🍗', value: 4 }
    ];
    var CONTRABAND = [
      { id: 'crossbow', name: '석궁', emoji: '🏹', value: 8 },
      { id: 'pepper', name: '후추', emoji: '🌶️', value: 6 },
      { id: 'silk', name: '비단', emoji: '🧣', value: 6 },
      { id: 'gold', name: '금화', emoji: '🪙', value: 5 }
    ];
    var KINDS = {};
    GOODS.concat(CONTRABAND).forEach(function (k) { KINDS[k.id] = k; });
    function isLegal(k) { return KINDS[k] && GOODS.indexOf(KINDS[k]) >= 0; }
    var START_MONEY = 20, HAND_SIZE = 6, KING_BONUS = 5;
    var DECK_SPEC = [['apple', 10], ['cheese', 10], ['bread', 10], ['chicken', 10], ['crossbow', 4], ['pepper', 5], ['silk', 5], ['gold', 5]];
    function freshDeck(s, rnd) {
      var raw = [];
      DECK_SPEC.forEach(function (sp) { for (var i = 0; i < sp[1]; i++) raw.push(sp[0]); });
      raw = shuffle(raw, rnd || Math.random);
      return raw.map(function (k) { return { id: s.nextUid++, k: k }; });
    }
    function drawCard(s, rnd) {
      if (!s.deck.length) {
        if (s.discard.length) { s.deck = shuffle(s.discard, rnd || Math.random); s.discard = []; }
        else s.deck = freshDeck(s, rnd);
      }
      return s.deck.pop();
    }
    function startRound(s, rnd) {
      var i, k;
      s.sheriff = (s.round - 1) % s.n;
      s.bags = []; s.declares = []; s.revealed = []; s.resolved = [];
      for (i = 0; i < s.n; i++) { s.bags.push([]); s.declares.push(null); s.revealed.push(false); s.resolved.push(false); }
      s.turnOrder = [];
      for (k = 1; k < s.n; k++) s.turnOrder.push((s.sheriff + k) % s.n);
      s.packIdx = 0; s.inspectIdx = 0; s.roundResult = null; s.phase = 'pack';
      for (i = 0; i < s.n; i++) while (s.hands[i].length < HAND_SIZE) s.hands[i].push(drawCard(s, rnd));
      s.log.push('🚚 라운드 ' + s.round + '/' + s.totalRounds + ' — 보안관: ' + s.names[s.sheriff]);
    }
    function createState(cfg, rnd) {
      cfg = cfg || {};
      var r = rnd || Math.random;
      var plan = seatPlan(cfg, 6, 4);
      var names = plan.names.slice(), bots = plan.bots.slice();
      var humanCount = plan.humanCount;
      while (names.length < 3) { names.push('🤖 AI 봇 ' + (names.length - humanCount)); bots.push(true); }
      var n = names.length;
      var gm = cfg.gameMode === 'classic' ? 'classic' : 'speed';
      var s = {
        n: n, humanCount: humanCount, names: names, bots: bots, gameMode: gm, seq: 0,
        totalRounds: gm === 'classic' ? n * 2 : n, round: 1, sheriff: 0, phase: 'pack',
        hands: [], bags: [], declares: [], revealed: [], resolved: [],
        turnOrder: [], packIdx: 0, inspectIdx: 0,
        money: names.map(function () { return START_MONEY; }),
        bonus: names.map(function () { return 0; }),
        nextUid: 1, deck: [], discard: [], roundResult: null,
        log: [], result: null, over: false
      };
      for (var i = 0; i < n; i++) s.hands.push([]);
      s.deck = freshDeck(s, r);
      s.log.push('💼 국경 검문소 시작 — ' + n + '명 · ' + (gm === 'classic' ? '👑 클래식 (인당 2회 보안관)' : '⚡ 스피드 (인당 1회 보안관)') + ' · 시작 자금 ' + START_MONEY + '닢');
      startRound(s, r);
      return s;
    }
    function settleRound(s) {
      var i, sales = [], king = [], roundSold = [];
      for (i = 0; i < s.n; i++) { sales.push(0); king.push(0); roundSold.push({}); }
      s.turnOrder.forEach(function (seat) {
        var bag = s.bags[seat] || [], pay = 0;
        bag.forEach(function (c) {
          pay += KINDS[c.k].value;
          if (isLegal(c.k)) roundSold[seat][c.k] = (roundSold[seat][c.k] || 0) + 1;
          s.discard.push(c);
        });
        sales[seat] = pay;
        s.money[seat] += pay;
        s.bags[seat] = [];
      });
      var kingKinds = [];
      if (s.gameMode === 'classic') {
        GOODS.forEach(function (g) {
          var mx = 0, winners = [];
          for (var q = 0; q < s.n; q++) {
            var c = roundSold[q][g.id] || 0;
            if (c > mx) mx = c;
          }
          if (mx <= 0) return;
          for (var q2 = 0; q2 < s.n; q2++) if ((roundSold[q2][g.id] || 0) === mx) { winners.push(q2); king[q2] += KING_BONUS; s.bonus[q2] += KING_BONUS; s.money[q2] += KING_BONUS; }
          kingKinds.push({ kind: g.id, winners: winners, count: mx });
        });
      }
      var lines = [];
      var parts = [];
      for (var p = 0; p < s.n; p++) parts.push(s.names[p] + ' +' + sales[p] + (king[p] ? '(👑+' + king[p] + ')' : ''));
      lines.push('📊 라운드 ' + s.round + ' 판매 정산 — ' + parts.join(' · '));
      kingKinds.forEach(function (kk) {
        var g = KINDS[kk.kind];
        lines.push(g.emoji + ' ' + g.name + ' 킹/퀸 +' + KING_BONUS + '닢: ' + kk.winners.map(function (w) { return s.names[w]; }).join(', ') + ' (' + kk.count + '개)');
      });
      s.roundResult = { round: s.round, sales: sales, king: king, kingKinds: kingKinds, lines: lines };
      lines.forEach(function (l) { s.log.push(l); });
      s.phase = 'roundEnd';
    }
    function finish(s) {
      s.over = true; s.phase = 'result';
      var best = -1, i;
      for (i = 0; i < s.n; i++) if (s.money[i] > best) best = s.money[i];
      var winners = [];
      for (i = 0; i < s.n; i++) if (s.money[i] === best) winners.push(i);
      s.result = { winners: winners, money: s.money.slice(), reason: winners.map(function (w) { return s.names[w]; }).join(', ') + ' 우승! (최종 ' + best + '닢)' };
      s.log.push('🏆 ' + s.result.reason);
    }
    function _dispatch(st, act, rnd) {
      var s = clone(st);
      var r = rnd || Math.random;
      if (s.log && s.log.length > 120) s.log = s.log.slice(-120);
      if (s.over || s.phase === 'result') return s;
      if (act.type === 'pack') {
        if (s.phase !== 'pack') return s;
        var seat = s.turnOrder[s.packIdx];
        if (act.seat !== seat) return s;
        var cards = Array.isArray(act.cards) ? act.cards.map(Number) : [];
        if (cards.length < 1 || cards.length > 5) return s;
        var seen = {}, chosen = [];
        for (var i = 0; i < cards.length; i++) {
          if (seen[cards[i]]) return s;
          seen[cards[i]] = true;
          var card = null, hi = -1;
          for (var h = 0; h < s.hands[seat].length; h++) if (s.hands[seat][h].id === cards[i]) { card = s.hands[seat][h]; hi = h; break; }
          if (!card) return s;
          chosen.push(card);
        }
        if (!isLegal(act.kind)) return s;
        var bribe = Math.max(0, Math.min(s.money[seat], Math.floor(Number(act.bribe) || 0)));
        s.hands[seat] = s.hands[seat].filter(function (c) { return cards.indexOf(c.id) < 0; });
        s.bags[seat] = chosen;
        s.declares[seat] = { kind: act.kind, count: chosen.length, bribe: bribe };
        s.log.push('💰 ' + s.names[seat] + ' 님이 가방을 내밀었어요: "합법 물품 ' + KINDS[act.kind].name + ' ' + chosen.length + '개"' + (bribe > 0 ? ' · 보안관에게 ' + bribe + '닢 뇌물 제안' : ''));
        s.packIdx++;
        if (s.packIdx >= s.turnOrder.length) { s.phase = 'inspect'; s.inspectIdx = 0; }
        return s;
      }
      if (act.type === 'pass' || act.type === 'inspect') {
        if (s.phase !== 'inspect') return s;
        if (act.seat !== s.sheriff) return s;
        var tgt = s.turnOrder[s.inspectIdx];
        if (s.resolved[tgt]) return s;
        var d = s.declares[tgt];
        if (!d) return s;
        if (act.type === 'pass') {
          if (d.bribe > 0) { s.money[tgt] -= d.bribe; s.money[s.sheriff] += d.bribe; }
          s.resolved[tgt] = true;
          s.log.push('✅ 보안관이 ' + s.names[tgt] + ' 님의 가방을 통과시켰어요.' + (d.bribe > 0 ? ' (뇌물 ' + d.bribe + '닢 수령)' : ''));
        } else {
          s.revealed[tgt] = true;
          var bag = s.bags[tgt] || [];
          var contra = bag.filter(function (c) { return !isLegal(c.k); });
          if (contra.length) {
            var fine = 0;
            contra.forEach(function (c) { fine += KINDS[c.k].value; s.discard.push(c); });
            s.bags[tgt] = bag.filter(function (c) { return isLegal(c.k); });
            var paid = Math.min(s.money[tgt], fine);
            s.money[tgt] -= paid;
            s.log.push('🔍 적발! ' + s.names[tgt] + ' 님의 밀수품 ' + contra.length + '장 압수 · 벌금 ' + paid + '닢!');
          } else {
            var comp = d.count * KINDS[d.kind].value;
            var paidC = Math.min(s.money[s.sheriff], comp);
            s.money[s.sheriff] -= paidC; s.money[tgt] += paidC;
            s.log.push('🔍 검문 결과 합법! 보안관이 ' + s.names[tgt] + ' 님에게 보상금 ' + paidC + '닢 지불.');
          }
          s.resolved[tgt] = true;
        }
        s.inspectIdx++;
        if (s.inspectIdx >= s.turnOrder.length) settleRound(s);
        return s;
      }
      if (act.type === 'next') {
        if (s.phase !== 'roundEnd') return s;
        if (s.round >= s.totalRounds) { finish(s); return s; }
        s.round++;
        startRound(s, r);
        return s;
      }
      return s;
    }
    function botAction(st, seat) {
      var s = st;
      if (!s || s.over || s.phase === 'result') return null;
      if (s.phase === 'pack') {
        var cur = s.turnOrder[s.packIdx];
        if (seat !== cur) return null;
        var hand = s.hands[seat] || [];
        if (!hand.length) return null;
        var contra = hand.filter(function (c) { return !isLegal(c.k); });
        var legal = hand.filter(function (c) { return isLegal(c.k); });
        var smuggle = contra.length > 0 && Math.random() < 0.65;
        var chosen = [];
        if (smuggle) {
          chosen.push(contra[0]);
          if (contra.length > 1 && Math.random() < 0.4 && chosen.length < 3) chosen.push(contra[1]);
          var fill = 1 + ri(Math.random, 2);
          legal.slice(0, fill).forEach(function (c) { if (chosen.length < 5) chosen.push(c); });
        } else {
          var pool = legal.length ? legal : hand;
          var cnt = Math.min(pool.length, 1 + ri(Math.random, 3));
          chosen = pool.slice(0, cnt);
        }
        if (!chosen.length) chosen = [hand[0]];
        if (chosen.length > 5) chosen = chosen.slice(0, 5);
        var counts = {};
        chosen.forEach(function (c) { if (isLegal(c.k)) counts[c.k] = (counts[c.k] || 0) + 1; });
        var kind = GOODS[0].id, best = 0;
        GOODS.forEach(function (g) { if ((counts[g.id] || 0) > best) { best = counts[g.id]; kind = g.id; } });
        if (!best) kind = GOODS[ri(Math.random, GOODS.length)].id;
        var bribe = 0;
        if (smuggle && s.money[seat] > 0) bribe = Math.min(s.money[seat], 2 + ri(Math.random, 2));
        return { type: 'pack', seat: seat, cards: chosen.map(function (c) { return c.id; }), kind: kind, bribe: bribe };
      }
      if (s.phase === 'inspect') {
        if (seat !== s.sheriff) return null;
        var tgt = s.turnOrder[s.inspectIdx];
        if (tgt == null || s.resolved[tgt]) return null;
        var d = s.declares[tgt];
        if (!d) return null;
        var suspicious = d.count >= 4 || Math.random() < 0.35;
        if (d.bribe >= 2 && Math.random() < 0.8) suspicious = false;
        return { type: suspicious ? 'inspect' : 'pass', seat: seat, target: tgt };
      }
      return null;
    }
    function projectForPlayer(s, state, seat) {
      var showBags = state.phase === 'roundEnd' || state.phase === 'result' || state.over;
      s.handCounts = state.hands.map(function (h) { return h.length; });
      s.hands = state.hands.map(function (h, i) { return i === seat ? h.slice() : []; });
      s.bagCounts = state.bags.map(function (b) { return b.length; });
      s.bags = state.bags.map(function (b, i) { return (i === seat || state.revealed[i] || showBags) ? b.slice() : []; });
      s.deckCount = state.deck.length; s.deck = [];
      s.discardCount = state.discard.length; s.discard = [];
      return s;
    }
    function dispatch(st, act, rnd) {
      var out = _dispatch(st, act, rnd);
      if (out && st && out !== st && JSON.stringify(out) !== JSON.stringify(st)) out.seq = (st.seq || 0) + 1;
      return out;
    }
    return {
      GOODS: GOODS, CONTRABAND: CONTRABAND, KINDS: KINDS, START_MONEY: START_MONEY, HAND_SIZE: HAND_SIZE, KING_BONUS: KING_BONUS,
      isLegal: isLegal, createState: createState, dispatch: dispatch, botAction: botAction, projectForPlayer: projectForPlayer
    };
  })();

  /* =====================================================================
     26. 폭탄냥이 (BoomCat) — 2~6인 · 봇 지원 · 폭탄고양이(Exploding Kittens) 방식
     - 폭탄냥이를 뽑았을 때 간식(해체)이 없으면 폭발 탈락! 최후 1인 우승
     - 카드: 할퀴기(공격: 다음 사람 2턴) · 건너뛰기 · 미래보기(맨 위 3장) · 셔플 ·
             부탁(대상에게서 카드 1장 받기) · 아니야!(부탁/콤보/할퀴기 취소 응답) · 고양이 콤보(고양이 2장 → 랜덤 스틸)
     - ⚡ 스피드: 소형 덱 — 폭탄 1장 · 간식 1장 · 특수 카드 압축 · 손패 2장
     - 👑 클래식: 정통 풀 덱 — 폭탄 (인원-1)장 · 간식 (인원+1)장(손에 1장씩 + 1장 덱) · 기본 손패 5장 + 간식 1장
     ===================================================================== */
  var BoomCat = (function () {
    var CARDS = {
      bomb: { name: '폭탄냥이', emoji: '💣', desc: '뽑으면 간식(해체) 없이는 탈락!' },
      defuse: { name: '간식', emoji: '🍤', desc: '폭탄냥이 해체 — 뽑았을 때 사용' },
      attack: { name: '할퀴기', emoji: '🐾', desc: '공격: 내 턴을 끝내고 다음 사람에게 2턴을 몰아줍니다' },
      skip: { name: '건너뛰기', emoji: '💨', desc: '뽑지 않고 턴을 바로 넘깁니다' },
      see: { name: '미래보기', emoji: '🔮', desc: '덱 맨 위 3장을 몰래 봅니다' },
      shuffle: { name: '셔플', emoji: '🌀', desc: '덱을 무작위로 섞습니다' },
      favor: { name: '부탁', emoji: '🙏', desc: '대상 한 명에게서 카드 1장을 받아옵니다 (아니야!로 거절 가능)' },
      nope: { name: '아니야!', emoji: '🙅', desc: '상대의 부탁·콤보·할퀴기를 취소합니다 (응답 전용)' },
      cat_tap: { name: '탭탭냥', emoji: '🐱', desc: '고양이 콤보 재료 — 고양이 2장으로 대상의 카드를 랜덤으로 뺏어요', cat: true },
      cat_water: { name: '수박냥', emoji: '🍉', desc: '고양이 콤보 재료', cat: true },
      cat_meow: { name: '야옹냥', emoji: '😺', desc: '고양이 콤보 재료', cat: true },
      cat_fluff: { name: '털뭉치냥', emoji: '🐈', desc: '고양이 콤보 재료', cat: true }
    };
    function isCat(t) { return !!(CARDS[t] && CARDS[t].cat); }
    var CLASSIC_SPEC = [['attack', 4], ['skip', 4], ['see', 5], ['shuffle', 4], ['favor', 4], ['nope', 5], ['cat_tap', 4], ['cat_water', 4], ['cat_meow', 4], ['cat_fluff', 4]];
    var SPEED_SPEC = [['attack', 2], ['skip', 3], ['see', 1], ['shuffle', 1], ['favor', 1], ['nope', 1], ['cat_tap', 2], ['cat_water', 2]];
    function mk(s, t) { return { id: s.nextUid++, t: t }; }
    function aliveCount(s) { var c = 0; for (var i = 0; i < s.n; i++) if (!s.eliminated[i]) c++; return c; }
    function nextAlive(s, from) { for (var k = 1; k <= s.n; k++) { var t = (from + k) % s.n; if (!s.eliminated[t]) return t; } return from; }
    function finish(s) {
      s.over = true; s.phase = 'result';
      var alive = [];
      for (var i = 0; i < s.n; i++) if (!s.eliminated[i]) alive.push(i);
      s.result = { winners: alive, reason: alive.map(function (w) { return s.names[w]; }).join(', ') + ' 우승! 마지막 생존자!' };
      s.log.push('🏆 ' + s.result.reason);
    }
    function advanceTurn(s) {
      if (s.turnsLeft > 1) { s.turnsLeft--; s.peek = null; s.phase = 'play'; return; }
      s.turnsLeft = 1;
      s.turn = nextAlive(s, s.turn);
      s.peek = null; s.phase = 'play';
    }
    function eliminate(s, seat) {
      s.eliminated[seat] = true;
      s.hands[seat].forEach(function (c) { s.discard.push(c); });
      s.hands[seat] = [];
      s.log.push('☠️ ' + s.names[seat] + ' 님이 탈락했어요!');
      if (aliveCount(s) <= 1) { finish(s); return; }
      if (s.phase !== 'result') {
        s.turn = nextAlive(s, seat);
        s.turnsLeft = 1; s.phase = 'play'; s.peek = null;
      }
    }
    function createState(cfg, rnd) {
      cfg = cfg || {};
      var r = rnd || Math.random;
      var plan = seatPlan(cfg, 6, 4);
      var n = plan.n, gm = cfg.gameMode === 'classic' ? 'classic' : 'speed';
      var s = {
        n: n, humanCount: plan.humanCount, names: plan.names, bots: plan.bots, gameMode: gm, seq: 0,
        handSize: gm === 'classic' ? 6 : 2,
        deck: [], discard: [], hands: [], eliminated: [], turn: 0, turnsLeft: 1,
        phase: 'play', pending: null, peek: null, nextUid: 1,
        log: [], result: null, over: false
      };
      for (var i = 0; i < n; i++) { s.hands.push([]); s.eliminated.push(false); }
      var i2, k;
      if (gm === 'classic') {
        // 간식 1장씩 + 특수 5장씩 배분, 남은 특수 + 간식 1장 + 폭탄 (n-1)장 → 덱
        var pool = [];
        CLASSIC_SPEC.forEach(function (sp) { for (var j = 0; j < sp[1]; j++) pool.push(sp[0]); });
        pool = shuffle(pool, r);
        for (i2 = 0; i2 < n; i2++) {
          s.hands[i2].push(mk(s, 'defuse'));
          for (k = 0; k < 5; k++) s.hands[i2].push(mk(s, pool.pop()));
        }
        var rest = pool.map(function (t) { return mk(s, t); });
        rest.push(mk(s, 'defuse'));
        for (k = 0; k < n - 1; k++) rest.push(mk(s, 'bomb'));
        s.deck = shuffle(rest, r);
      } else {
        // 소형 덱: 특수 압축 + 간식 1장을 섞어 2장씩 배분, 남은 카드 + 폭탄 1장 → 덱
        var pool2 = [];
        SPEED_SPEC.forEach(function (sp) { for (var j2 = 0; j2 < sp[1]; j2++) pool2.push(sp[0]); });
        pool2.push('defuse');
        pool2 = shuffle(pool2, r);
        for (i2 = 0; i2 < n; i2++) for (k = 0; k < 2; k++) if (pool2.length) s.hands[i2].push(mk(s, pool2.pop()));
        var rest2 = pool2.map(function (t) { return mk(s, t); });
        rest2.push(mk(s, 'bomb'));
        s.deck = shuffle(rest2, r);
      }
      s.log.push('💣 폭탄냥이 시작 — ' + n + '명 · ' + gm + ' · ' + (gm === 'classic' ? '폭탄 ' + (n - 1) + '장 풀 덱' : '폭탄 1장 소형 덱') + ' · 손패 ' + (gm === 'classic' ? '5장+간식' : '2장'));
      s.log.push('👉 ' + s.names[0] + ' 님부터 시작!');
      return s;
    }
    function removeById(hand, id) {
      for (var i = 0; i < hand.length; i++) if (hand[i].id === id) return hand.splice(i, 1)[0];
      return null;
    }
    function _dispatch(st, act, rnd) {
      var s = clone(st);
      var r = rnd || Math.random;
      if (s.log && s.log.length > 120) s.log = s.log.slice(-120);
      if (s.over || s.phase === 'result') return s;
      if (act.type === 'play') {
        if (s.phase !== 'play') return s;
        var seat = act.seat;
        if (seat !== s.turn || seat == null || s.eliminated[seat]) return s;
        var hand = s.hands[seat];
        var cid = Number(act.card);
        var card = null, ci = -1;
        for (var i = 0; i < hand.length; i++) if (hand[i].id === cid) { card = hand[i]; ci = i; break; }
        if (!card) return s;
        var def = CARDS[card.t];
        if (!def) return s;
        if (card.t === 'nope' || card.t === 'defuse' || card.t === 'bomb') return s;
        if (def.cat) {
          var c2id = Number(act.card2);
          if (c2id === cid) return s;
          var idx2 = -1;
          for (var j = 0; j < hand.length; j++) if (hand[j].id === c2id && isCat(hand[j].t)) { idx2 = j; break; }
          if (idx2 < 0) return s;
          var tgt = Number(act.target);
          if (!(tgt >= 0 && tgt < s.n) || tgt === seat || s.eliminated[tgt] || !s.hands[tgt].length) return s;
          var c2 = hand[idx2];
          s.hands[seat] = hand.filter(function (c) { return c.id !== cid && c.id !== c2id; });
          s.discard.push(card); s.discard.push(c2);
          s.pending = { kind: 'combo', from: seat, to: tgt };
          s.phase = 'response';
          s.log.push('🐱 ' + s.names[seat] + ' 님의 고양이 콤보! 대상: ' + s.names[tgt]);
          return s;
        }
        if (card.t === 'favor') {
          var tf = Number(act.target);
          if (!(tf >= 0 && tf < s.n) || tf === seat || s.eliminated[tf] || !s.hands[tf].length) return s;
          s.hands[seat] = hand.filter(function (c) { return c.id !== cid; });
          s.discard.push(card);
          s.pending = { kind: 'favor', from: seat, to: tf };
          s.phase = 'response';
          s.log.push('🙏 ' + s.names[seat] + ' 님이 ' + s.names[tf] + ' 님에게 부탁 — 카드 1장을 받아요!');
          return s;
        }
        if (card.t === 'attack') {
          s.hands[seat] = hand.filter(function (c) { return c.id !== cid; });
          s.discard.push(card);
          var nxt = nextAlive(s, seat);
          s.pending = { kind: 'attack', from: seat, to: nxt, newTurns: 2 + Math.max(0, s.turnsLeft - 1) };
          s.phase = 'response';
          s.log.push('🐾 ' + s.names[seat] + ' 님의 할퀴기! ' + s.names[nxt] + ' 님에게 ' + s.pending.newTurns + '턴이 몰아쳐요!');
          return s;
        }
        if (card.t === 'skip') {
          s.hands[seat] = hand.filter(function (c) { return c.id !== cid; });
          s.discard.push(card);
          s.log.push('💨 ' + s.names[seat] + ' 님이 건너뛰기 — 뽑지 않고 턴을 넘겨요.');
          s.turnsLeft--;
          if (s.turnsLeft <= 0) { s.turnsLeft = 1; s.turn = nextAlive(s, seat); }
          s.peek = null;
          return s;
        }
        if (card.t === 'see') {
          s.hands[seat] = hand.filter(function (c) { return c.id !== cid; });
          s.discard.push(card);
          s.peek = { seat: seat, cards: s.deck.slice(-3).reverse() };
          s.log.push('🔮 ' + s.names[seat] + ' 님이 덱 맨 위 3장을 몰래 봤어요.');
          return s;
        }
        if (card.t === 'shuffle') {
          s.hands[seat] = hand.filter(function (c) { return c.id !== cid; });
          s.discard.push(card);
          s.deck = shuffle(s.deck.slice(), r);
          s.peek = null;
          s.log.push('🌀 ' + s.names[seat] + ' 님이 덱을 섞었어요.');
          return s;
        }
        return s;
      }
      if (act.type === 'draw') {
        if (s.phase !== 'play' || act.seat !== s.turn || s.eliminated[s.turn]) return s;
        if (!s.deck.length) {
          if (s.discard.length) { s.deck = shuffle(s.discard, r); s.discard = []; s.log.push('♻️ 버린 카드를 다시 덱으로 섞어요.'); }
          else { advanceTurn(s); return s; }
        }
        var drawn = s.deck.pop();
        s.peek = null;
        if (drawn.t === 'bomb') {
          s.discard.push(drawn);
          var hasDef = s.hands[act.seat].some(function (c) { return c.t === 'defuse'; });
          if (hasDef) {
            s.phase = 'defuse'; s.pending = { kind: 'defuse', seat: act.seat };
            s.log.push('💣 ' + s.names[act.seat] + ' 님이 폭탄냥이를 뽑았다! 간식으로 해체할 수 있어요!');
          } else {
            s.log.push('💥 ' + s.names[act.seat] + ' 님이 폭탄냥이를 뽑았는데 간식이 없어요!');
            s.pending = null; s.phase = 'play';
            eliminate(s, act.seat);
          }
          return s;
        }
        s.hands[act.seat].push(drawn);
        s.log.push('🂠 ' + s.names[act.seat] + ' 님이 카드를 1장 뽑았어요.');
        advanceTurn(s);
        return s;
      }
      if (act.type === 'defuse') {
        if (s.phase !== 'defuse' || !s.pending || act.seat !== s.pending.seat) return s;
        var ds = s.pending.seat;
        var di = -1;
        for (var q = 0; q < s.hands[ds].length; q++) if (s.hands[ds][q].t === 'defuse') { di = q; break; }
        if (di < 0) return s;
        var dc = s.hands[ds].splice(di, 1)[0];
        s.discard.push(dc);
        s.pending = null; s.phase = 'play';
        s.log.push('🍤 ' + s.names[ds] + ' 님이 간식으로 폭탄냥이를 해체했어요!');
        advanceTurn(s);
        return s;
      }
      if (act.type === 'nope') {
        if (s.phase !== 'response' || !s.pending || act.seat !== s.pending.to) return s;
        var np = null, ni = -1;
        for (var w = 0; w < s.hands[act.seat].length; w++) if (s.hands[act.seat][w].t === 'nope') { np = s.hands[act.seat][w]; ni = w; break; }
        if (!np) return s;
        s.hands[act.seat].splice(ni, 1);
        s.discard.push(np);
        var pk = s.pending.kind, pf = s.pending.from;
        s.pending = null;
        if (pk === 'attack') {
          s.turnsLeft = 1; s.turn = nextAlive(s, pf); s.phase = 'play'; s.peek = null;
        } else { s.phase = 'play'; }
        s.log.push('🙅 ' + s.names[act.seat] + ' 님의 아니야! — ' + (pk === 'attack' ? '할퀴기' : pk === 'favor' ? '부탁' : '고양이 콤보') + ' 취소!');
        return s;
      }
      if (act.type === 'give') {
        if (s.phase !== 'response' || !s.pending || s.pending.kind !== 'favor' || act.seat !== s.pending.to) return s;
        var g = removeById(s.hands[act.seat], Number(act.card));
        if (!g) return s;
        s.hands[s.pending.from].push(g);
        var gf = s.pending.from;
        s.pending = null; s.phase = 'play';
        s.log.push('🎁 ' + s.names[act.seat] + ' 님이 ' + s.names[gf] + ' 님에게 카드 1장을 건넸어요.');
        return s;
      }
      if (act.type === 'accept') {
        if (s.phase !== 'response' || !s.pending || act.seat !== s.pending.to) return s;
        var pd = s.pending;
        if (pd.kind === 'combo') {
          var th = s.hands[pd.to];
          if (th.length) {
            var rk = ri(r, th.length);
            var stolen = th.splice(rk, 1)[0];
            s.hands[pd.from].push(stolen);
            s.log.push('🐾 ' + s.names[pd.from] + ' 님이 ' + s.names[pd.to] + ' 님의 카드 1장을 랜덤으로 뺏었어요!');
          }
          s.pending = null; s.phase = 'play';
          return s;
        }
        if (pd.kind === 'attack') {
          s.pending = null;
          s.turn = pd.to; s.turnsLeft = pd.newTurns; s.phase = 'play'; s.peek = null;
          return s;
        }
        return s;
      }
      return s;
    }
    function botAction(st, seat) {
      var s = st;
      if (!s || s.over || s.phase === 'result') return null;
      if (s.phase === 'defuse') {
        if (!s.pending || seat !== s.pending.seat) return null;
        var hasD = s.hands[seat].some(function (c) { return c.t === 'defuse'; });
        return hasD ? { type: 'defuse', seat: seat } : null;
      }
      if (s.phase === 'response' && s.pending && s.pending.to === seat) {
        var nopeC = null;
        for (var i = 0; i < s.hands[seat].length; i++) if (s.hands[seat][i].t === 'nope') { nopeC = s.hands[seat][i]; break; }
        if (nopeC) return { type: 'nope', seat: seat, card: nopeC.id };
        if (s.pending.kind === 'favor') {
          var h = s.hands[seat];
          if (!h.length) return null;
          var give = null;
          for (var j = 0; j < h.length; j++) if (isCat(h[j].t)) { give = h[j]; break; }
          if (!give) for (var k = 0; k < h.length; k++) if (h[k].t === 'skip') { give = h[k]; break; }
          if (!give) give = h[0];
          return { type: 'give', seat: seat, card: give.id };
        }
        return { type: 'accept', seat: seat };
      }
      if (s.phase !== 'play' || seat !== s.turn || s.eliminated[seat]) return null;
      var hand = s.hands[seat] || [];
      if (!hand.length) return { type: 'draw', seat: seat };
      var targets = [];
      for (var t = 0; t < s.n; t++) if (t !== seat && !s.eliminated[t] && s.hands[t].length) targets.push(t);
      var cats = hand.filter(function (c) { return isCat(c.t); });
      if (cats.length >= 2 && targets.length) {
        var tgt = targets.slice().sort(function (a, b) { return s.hands[b].length - s.hands[a].length; })[0];
        return { type: 'play', seat: seat, card: cats[0].id, card2: cats[1].id, target: tgt };
      }
      var pick = function (type) { for (var q = 0; q < hand.length; q++) if (hand[q].t === type) return hand[q]; return null; };
      var favor = pick('favor');
      if (favor && targets.length) return { type: 'play', seat: seat, card: favor.id, target: targets[0] };
      var attack = pick('attack');
      if (attack) return { type: 'play', seat: seat, card: attack.id };
      var peekTopBomb = s.peek && s.peek.seat === seat && s.peek.cards && s.peek.cards[0] && s.peek.cards[0].t === 'bomb';
      if (peekTopBomb) {
        var sh = pick('shuffle'); if (sh) return { type: 'play', seat: seat, card: sh.id };
        var sk2 = pick('skip'); if (sk2) return { type: 'play', seat: seat, card: sk2.id };
      }
      var see = pick('see');
      if (see && !s.peek) return { type: 'play', seat: seat, card: see.id };
      var skip = pick('skip');
      if (skip) return { type: 'play', seat: seat, card: skip.id };
      return { type: 'draw', seat: seat };
    }
    function projectForPlayer(s, state, seat) {
      s.handCounts = state.hands.map(function (h) { return h.length; });
      s.hands = state.hands.map(function (h, i) { return i === seat ? h.slice() : []; });
      s.deckCount = state.deck.length; s.deck = [];
      s.discardCount = state.discard.length;
      s.discard = state.discard.slice(-3);
      s.peek = (state.peek && state.peek.seat === seat) ? { seat: seat, cards: (state.peek.cards || []).slice() } : null;
      return s;
    }
    function dispatch(st, act, rnd) {
      var out = _dispatch(st, act, rnd);
      if (out && st && out !== st && JSON.stringify(out) !== JSON.stringify(st)) out.seq = (st.seq || 0) + 1;
      return out;
    }
    return {
      CARDS: CARDS, isCat: isCat, CLASSIC_SPEC: CLASSIC_SPEC, SPEED_SPEC: SPEED_SPEC,
      createState: createState, dispatch: dispatch, botAction: botAction, projectForPlayer: projectForPlayer
    };
  })();

  /* =====================================================================
     27. 숫자 77 (Robo77) — 1~8인 · 봇 지원 · 로보77 방식
     - 중앙 합계에 카드를 더해 77을 넘기면 목숨(칩) 1개 차감! (합계는 0으로 리셋)
     - 카드: +2~+10 · 0 · −10 · ×2 · ↩ 방향 전환 · 🃏2 (한 번에 2장)
     - ⚡ 스피드: 목숨 1개(서든데스) · 손패 5장
     - 👑 클래식: 목숨 3개 · 손패 5장 · 합계가 11·22·33·44·55·66에 정확히 안착하면 ⭐ 보너스(+1, 동점 시 우선)
     - 최후 생존 1인 우승 (모두 탈락하면 ⭐ 최다)
     ===================================================================== */
  var Robo77 = (function () {
    var MAX = 77, HAND = 5, BONUS_NUMS = [11, 22, 33, 44, 55, 66];
    var KIND = {
      num: { label: '+', desc: '숫자만큼 합계에 더하기' }, zero: { label: '0', desc: '합계 그대로' },
      minus10: { label: '−10', desc: '합계 10 줄이기 (0 아래로는 안 내려감)' }, double: { label: '×2', desc: '합계 두 배' },
      reverse: { label: '↩', desc: '진행 방향 반대로' }, two: { label: '🃏2', desc: '이번 턴에 카드를 한 장 더 낼 수 있어요' }
    };
    function cardText(c) {
      if (c.k === 'num') return '+' + c.v;
      if (c.k === 'zero') return '0';
      if (c.k === 'minus10') return '−10';
      if (c.k === 'double') return '×2';
      if (c.k === 'reverse') return '↩ 방향 전환';
      if (c.k === 'two') return '🃏 한 번에 2장';
      return '?';
    }
    function buildRaw(n) {
      var raw = [], v, i;
      for (v = 2; v <= 10; v++) for (i = 0; i < n + 2; i++) raw.push({ k: 'num', v: v });
      for (i = 0; i < n; i++) raw.push({ k: 'zero', v: 0 });
      for (i = 0; i < n + 1; i++) raw.push({ k: 'minus10', v: -10 });
      for (i = 0; i < n; i++) raw.push({ k: 'double', v: 0 });
      for (i = 0; i < n; i++) raw.push({ k: 'reverse', v: 0 });
      for (i = 0; i < n; i++) raw.push({ k: 'two', v: 0 });
      return raw;
    }
    function freshDeck(s, rnd) {
      return shuffle(buildRaw(s.n), rnd || Math.random).map(function (c) { return { id: s.nextUid++, k: c.k, v: c.v }; });
    }
    function drawTo(s, seat, rnd) {
      var guard = 0;
      while (s.hands[seat].length < HAND && guard++ < 20) {
        if (!s.deck.length) {
          if (s.discard.length) { s.deck = shuffle(s.discard, rnd || Math.random); s.discard = []; }
          else s.deck = freshDeck(s, rnd);
        }
        if (!s.deck.length) break;
        s.hands[seat].push(s.deck.pop());
      }
    }
    function aliveList(s) { var a = []; for (var i = 0; i < s.n; i++) if (!s.out[i]) a.push(i); return a; }
    function nextAliveDir(s, from, dir) {
      for (var k = 1; k <= s.n; k++) {
        var t = ((from + dir * k) % s.n + s.n) % s.n;
        if (!s.out[t]) return t;
      }
      return from;
    }
    function checkEnd(s) {
      var alive = aliveList(s);
      if (alive.length <= 1) {
        s.over = true; s.phase = 'result';
        var winners;
        if (alive.length === 1) winners = alive.slice();
        else {
          var mx = -1;
          for (var i = 0; i < s.n; i++) if (s.bonus[i] > mx) mx = s.bonus[i];
          winners = [];
          for (var j = 0; j < s.n; j++) if (s.bonus[j] === mx) winners.push(j);
        }
        s.result = { winners: winners, reason: winners.map(function (w) { return s.names[w]; }).join(', ') + ' 우승! (' + (alive.length === 1 ? '최후 생존' : '⭐ 보너스 최다') + ')' };
        s.log.push('🏆 ' + s.result.reason);
        return true;
      }
      return false;
    }
    function applyVal(sum, c) {
      if (c.k === 'num') return sum + c.v;
      if (c.k === 'minus10') return Math.max(0, sum - 10);
      if (c.k === 'double') return sum * 2;
      return sum;
    }
    function createState(cfg, rnd) {
      cfg = cfg || {};
      var r = rnd || Math.random;
      var plan = seatPlan(cfg, 8, 4);
      var n = plan.n, gm = cfg.gameMode === 'classic' ? 'classic' : 'speed';
      var lives0 = gm === 'classic' ? 3 : 1;
      var s = {
        n: n, humanCount: plan.humanCount, names: plan.names, bots: plan.bots, gameMode: gm, seq: 0,
        maxLives: lives0, lives: plan.names.map(function () { return lives0; }),
        out: plan.names.map(function () { return false; }),
        bonus: plan.names.map(function () { return 0; }),
        bonusNums: gm === 'classic' ? BONUS_NUMS.slice() : [],
        sum: 0, dir: 1, hands: [], handSize: HAND, deck: [], discard: [], nextUid: 1,
        turn: 0, playsLeft: 1, phase: 'play', lastPlay: null,
        log: [], result: null, over: false
      };
      for (var i = 0; i < n; i++) s.hands.push([]);
      s.deck = freshDeck(s, r);
      for (var q = 0; q < n; q++) drawTo(s, q, r);
      s.log.push('🔢 숫자 77 시작 — ' + n + '명 · ' + (gm === 'classic' ? '👑 클래식 (목숨 3 · ⭐ 보너스 11·22·33·44·55·66)' : '⚡ 스피드 (목숨 1 · 서든데스)') + ' · 손패 5장');
      return s;
    }
    function _dispatch(st, act, rnd) {
      var s = clone(st);
      var r = rnd || Math.random;
      if (s.log && s.log.length > 120) s.log = s.log.slice(-120);
      if (s.over || s.phase === 'result') return s;
      if (act.type === 'play') {
        var seat = act.seat;
        if (seat !== s.turn || seat == null || s.out[seat] || s.playsLeft <= 0) return s;
        var hand = s.hands[seat] || [];
        var cid = Number(act.card), ci = -1;
        for (var i = 0; i < hand.length; i++) if (hand[i].id === cid) { ci = i; break; }
        if (ci < 0) return s;
        var card = hand.splice(ci, 1)[0];
        s.discard.push(card);
        var before = s.sum;
        if (card.k === 'num') s.sum += card.v;
        else if (card.k === 'minus10') s.sum = Math.max(0, s.sum - 10);
        else if (card.k === 'double') s.sum = s.sum * 2;
        else if (card.k === 'reverse') { if (s.n > 1) s.dir = -s.dir; }
        else if (card.k === 'two') { s.playsLeft += 1; }
        s.playsLeft -= 1;
        if (!s.hands[seat].length) s.playsLeft = 0;
        var bonusHit = false;
        if (s.gameMode === 'classic' && s.sum !== before && s.bonusNums.indexOf(s.sum) >= 0) { bonusHit = true; s.bonus[seat]++; }
        var afterVal = s.sum;
        if (afterVal > MAX) {
          s.lives[seat] = Math.max(0, s.lives[seat] - 1);
          var dead = s.lives[seat] <= 0;
          if (dead) s.out[seat] = true;
          s.log.push('💥 ' + s.names[seat] + ' 님이 ' + cardText(card) + ' → 합계 ' + afterVal + ' (77 초과!) 목숨 -1' + (dead ? ' · 탈락!' : ''));
          if (bonusHit) s.log.push('⭐ (보너스도 함께!) ' + s.names[seat] + ' 보너스 스타 +1');
          s.lastPlay = { seat: seat, k: card.k, v: card.v, text: cardText(card), before: before, after: afterVal, bust: true, bonus: bonusHit, dead: dead };
          s.sum = 0; s.playsLeft = 0;
          if (checkEnd(s)) return s;
          s.turn = nextAliveDir(s, seat, s.dir);
          s.playsLeft = 1;
          drawTo(s, seat, r);
          return s;
        }
        s.lastPlay = { seat: seat, k: card.k, v: card.v, text: cardText(card), before: before, after: afterVal, bust: false, bonus: bonusHit, dead: false };
        s.log.push((bonusHit ? '⭐ ' : '🎯 ') + s.names[seat] + ' 님 ' + cardText(card) + ' → 합계 ' + afterVal + (bonusHit ? ' · 보너스 스타 +1!' : ''));
        if (s.playsLeft <= 0) {
          s.playsLeft = 1;
          drawTo(s, seat, r);
          s.turn = nextAliveDir(s, seat, s.dir);
        }
        return s;
      }
      return s;
    }
    function botAction(st, seat) {
      var s = st;
      if (!s || s.over || s.phase === 'result') return null;
      if (seat == null) seat = s.turn;
      if (seat !== s.turn || s.out[seat] || s.playsLeft <= 0) return null;
      var hand = s.hands[seat] || [];
      if (!hand.length) return null;
      var safe = hand.filter(function (c) { return applyVal(s.sum, c) <= MAX; });
      var pick = null;
      if (safe.length) {
        if (s.gameMode === 'classic') {
          for (var b = 0; b < safe.length; b++) {
            var bv = applyVal(s.sum, safe[b]);
            if (bv !== s.sum && s.bonusNums.indexOf(bv) >= 0) { pick = safe[b]; break; }
          }
        }
        if (!pick) {
          var best = -Infinity;
          safe.forEach(function (c) {
            var e = applyVal(s.sum, c);
            var sc = c.k === 'reverse' ? -2 : (c.k === 'two' ? -1 : (c.k === 'zero' ? 0 : e));
            if (sc > best) { best = sc; pick = c; }
          });
        }
      } else {
        var worst = null, minV = Infinity;
        hand.forEach(function (c) {
          var e = applyVal(s.sum, c);
          if (e > MAX && e < minV) { minV = e; worst = c; }
        });
        pick = worst || hand[0];
      }
      return { type: 'play', seat: seat, card: pick.id };
    }
    function projectForPlayer(s, state, seat) {
      s.handCounts = state.hands.map(function (h) { return h.length; });
      s.hands = state.hands.map(function (h, i) { return i === seat ? h.slice() : []; });
      s.deckCount = state.deck.length; s.deck = [];
      s.discardCount = state.discard.length; s.discard = state.discard.slice(-4);
      return s;
    }
    function dispatch(st, act, rnd) {
      var out = _dispatch(st, act, rnd);
      if (out && st && out !== st && JSON.stringify(out) !== JSON.stringify(st)) out.seq = (st.seq || 0) + 1;
      return out;
    }
    return {
      MAX: MAX, HAND: HAND, BONUS_NUMS: BONUS_NUMS, KIND: KIND, cardText: cardText, applyVal: applyVal,
      createState: createState, dispatch: dispatch, botAction: botAction, projectForPlayer: projectForPlayer
    };
  })();

  /* =====================================================================
     normalizeGameState — Firebase RTDB 왕복 (null / 빈 배열 소실) 복원
     ===================================================================== */
  function fillArr(x, n, fn) {
    var a = [];
    if (x && typeof x === 'object' && !Array.isArray(x)) {
      var keys = Object.keys(x);
      for (var k = 0; k < keys.length; k++) { var idx = parseInt(keys[k], 10); if (!isNaN(idx)) a[idx] = x[keys[k]]; }
    } else if (Array.isArray(x)) a = x.slice();
    for (var i = 0; i < n; i++) if (a[i] === undefined || a[i] === null) a[i] = fn ? fn(i) : null;
    a.length = n;
    return a;
  }
  function numArr(x) { return Array.isArray(x) ? x.slice() : (x && typeof x === 'object' ? Object.keys(x).sort(function (a, b) { return a - b; }).map(function (k) { return x[k]; }) : []); }
  function strArr(x) { return Array.isArray(x) ? x.slice() : []; }
  function objArr(x, n) { return fillArr(x, n, function () { return []; }); }
  function normalizeTopTen(s) {
    s.numbers = numArr(s.numbers); s.ready = numArr(s.ready).map(function (v) { return !!v; });
    s.order = numArr(s.order); s.used = numArr(s.used);
    s.scores = numArr(s.scores); s.unicorns = numArr(s.unicorns); s.dung = numArr(s.dung);
    s.log = strArr(s.log);
    s.theme = s.theme || null; s.roundResult = s.roundResult || null; s.lastPoints = s.lastPoints || null;
    s.result = s.result || null;
    if (s.seq == null) s.seq = 0;
    if (s.fails == null) s.fails = 0;
    if (!s.phase) s.phase = 'hint';
    s.over = !!s.over;
    return s;
  }
  function normalizeAdult(s) {
    s.seqList = numArr(s.seqList); if (!s.seqList.length) s.seqList = ['balance'];
    s.used = strArr(s.used);
    s.choices = fillArr(s.choices, s.n || 2, function () { return null; });
    s.scores = numArr(s.scores); s.folds = numArr(s.folds);
    s.log = strArr(s.log);
    s.prompt = s.prompt || null; s.roundResult = s.roundResult || null; s.result = s.result || null;
    if (s.seq == null) s.seq = 0;
    if (!s.phase) s.phase = 'play';
    if (!s.spice) s.spice = 'mild';
    if (!s.mini) s.mini = 'balance';
    s.over = !!s.over;
    return s;
  }
  function normalizeDictator(s) {
    s.roles = strArr(s.roles);
    s.alive = fillArr(s.alive, s.n || 5, function () { return true; }).map(function (v) { return !!v; });
    s.deck = strArr(s.deck); s.discard = strArr(s.discard);
    s.votes = fillArr(s.votes, s.n || 5, function () { return null; });
    s.presidentHand = strArr(s.presidentHand); s.chancellorHand = strArr(s.chancellorHand);
    s.pendingPower = s.pendingPower || null; s.peekCards = strArr(s.peekCards); if (!s.peekCards.length) s.peekCards = null;
    s.investResult = s.investResult || null; s.lastElection = s.lastElection || null;
    s.log = strArr(s.log);
    if (s.peekBy == null) s.peekBy = -1;
    if (s.chancellorCand == null) s.chancellorCand = -1;
    if (s.chancellor == null) s.chancellor = -1;
    if (s.prevPresident == null) s.prevPresident = -1;
    if (s.prevChancellor == null) s.prevChancellor = -1;
    if (s.electionTracker == null) s.electionTracker = 0;
    if (s.lib == null) s.lib = 0; if (s.fas == null) s.fas = 0;
    if (s.seq == null) s.seq = 0;
    if (!s.phase) s.phase = 'nominate';
    s.over = !!s.over;
    return s;
  }
  function normalizeSheriffBag(s) {
    var n = s.n || 3;
    s.hands = objArr(s.hands, n); s.bags = objArr(s.bags, n);
    s.declares = fillArr(s.declares, n, function () { return null; });
    s.revealed = fillArr(s.revealed, n, function () { return false; }).map(function (v) { return !!v; });
    s.resolved = fillArr(s.resolved, n, function () { return false; }).map(function (v) { return !!v; });
    s.turnOrder = numArr(s.turnOrder);
    s.money = numArr(s.money); s.bonus = numArr(s.bonus);
    s.deck = strArr(s.deck); s.discard = strArr(s.discard);
    s.log = strArr(s.log);
    if (s.packIdx == null) s.packIdx = 0;
    if (s.inspectIdx == null) s.inspectIdx = 0;
    if (s.nextUid == null) s.nextUid = 1;
    if (!s.phase) s.phase = 'pack';
    s.roundResult = s.roundResult || null; s.result = s.result || null;
    s.over = !!s.over;
    return s;
  }
  function normalizeBoomCat(s) {
    var n = s.n || 2;
    s.hands = objArr(s.hands, n);
    s.eliminated = fillArr(s.eliminated, n, function () { return false; }).map(function (v) { return !!v; });
    s.deck = strArr(s.deck); s.discard = strArr(s.discard);
    s.log = strArr(s.log);
    s.pending = s.pending || null; s.peek = s.peek || null;
    /* RTDB는 빈 배열([])을 지운다 — peek:{seat, cards:[]} 의 cards가 사라져 돌아와도 []로 복원
       (projectForPlayer·botAction 이 peek.cards.slice() / peek.cards[0] 를 쓰므로 없으면 예외) */
    if (s.peek && !Array.isArray(s.peek.cards)) s.peek.cards = [];
    if (s.turnsLeft == null || s.turnsLeft < 1) s.turnsLeft = 1;
    if (s.nextUid == null) s.nextUid = 1;
    if (!s.phase) s.phase = 'play';
    s.result = s.result || null;
    s.over = !!s.over;
    return s;
  }
  function normalizeRobo77(s) {
    var n = s.n || 1;
    s.lives = numArr(s.lives);
    s.out = fillArr(s.out, n, function () { return false; }).map(function (v) { return !!v; });
    s.bonus = numArr(s.bonus);
    s.bonusNums = numArr(s.bonusNums);
    s.hands = objArr(s.hands, n);
    s.deck = strArr(s.deck); s.discard = strArr(s.discard);
    s.log = strArr(s.log);
    if (s.sum == null) s.sum = 0;
    if (s.dir == null) s.dir = 1;
    if (s.playsLeft == null || s.playsLeft < 1) s.playsLeft = 1;
    if (s.nextUid == null) s.nextUid = 1;
    s.lastPlay = s.lastPlay || null; s.result = s.result || null;
    if (!s.phase) s.phase = 'play';
    s.over = !!s.over;
    return s;
  }
  var NEW_KEYS = ['topten', 'adultpack', 'dictator', 'sheriffbag', 'boomcat', 'robo77'];
  var baseNormalize = BH.normalizeGameState;
  function normalizeGameState(gameKey, state) {
    if (!state) return state;
    if (NEW_KEYS.indexOf(gameKey) < 0) return baseNormalize ? baseNormalize(gameKey, state) : state;
    var c = clone(state);
    if (gameKey === 'topten') return normalizeTopTen(c);
    if (gameKey === 'adultpack') return normalizeAdult(c);
    if (gameKey === 'dictator') return normalizeDictator(c);
    if (gameKey === 'sheriffbag') return normalizeSheriffBag(c);
    if (gameKey === 'boomcat') return normalizeBoomCat(c);
    if (gameKey === 'robo77') return normalizeRobo77(c);
    return c;
  }

  /* ---- export + projection dispatch ---- */
  BH.TopTen = TopTen;
  BH.AdultPack = AdultPack;
  BH.Dictator = Dictator;
  BH.SheriffBag = SheriffBag;
  BH.BoomCat = BoomCat;
  BH.Robo77 = Robo77;
  BH.normalizeGameState = normalizeGameState;
  BH.NORMALIZE_KEYS = (BH.NORMALIZE_KEYS || ['worldtrip', 'tilemeld', 'sheriff']).concat(NEW_KEYS);

  var baseProject = BH.projectForPlayer;
  BH.projectForPlayer = function (gameKey, state, seat) {
    if (!state) return null;
    if (typeof seat !== 'number' || isNaN(seat)) seat = -1;
    if (NEW_KEYS.indexOf(gameKey) < 0) return baseProject(gameKey, state, seat);
    state = normalizeGameState(gameKey, state);
    var pj;
    if (gameKey === 'topten') pj = TopTen.projectForPlayer(clone(state), state, seat);
    else if (gameKey === 'adultpack') pj = AdultPack.projectForPlayer(clone(state), state, seat);
    else if (gameKey === 'dictator') pj = Dictator.projectForPlayer(clone(state), state, seat);
    else if (gameKey === 'sheriffbag') pj = SheriffBag.projectForPlayer(clone(state), state, seat);
    else if (gameKey === 'boomcat') pj = BoomCat.projectForPlayer(clone(state), state, seat);
    else pj = Robo77.projectForPlayer(clone(state), state, seat);
    pj.viewer = seat;
    return pj;
  };
  root.BH_GAMES5 = { TopTen: TopTen, AdultPack: AdultPack, Dictator: Dictator, SheriffBag: SheriffBag, BoomCat: BoomCat, Robo77: Robo77 };
})(typeof window !== 'undefined' ? window : globalThis);
