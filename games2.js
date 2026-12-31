/* =====================================================================
   GAMES 2 — 6 additional pure, DOM-free game engines for the hub:
     8.  스파이폴 (Spyfall)         3~10인  비밀 장소 추리
     9.  거짓말 주점 (LiarBar)       2~10인  Liar's Deck 메커니즘 · 장난감 룰렛
     10. 궁정 음모 (Court)           1~6인   Coup 메커니즘 · 공작/암살자/사절/선장/백작부인
     11. 비밀 편지 (Letter)          1~6인   Love Letter 메커니즘 · 1~8(+확장 0~9) 덱
     12. 숫자 6줄 (Sixline)          1~10인  6 Nimmt! 메커니즘 · 1~104 · 4줄 · 10라운드
     13. 컵케이크 타임! (Muffin)      1~10인  Muffin Time 메커니즘 · 행동/함정/반격 38종 카드
   Same contract as engine.js: createState(cfg, rnd) · dispatch(state, act, rnd) ·
   botAction(state[, seat]) · BH.projectForPlayer(gameKey, state, seat) projections.
   Loaded right AFTER engine.js (index.html) and works in the browser + Node.
   ===================================================================== */
(function (root) {
  'use strict';
  var BH = root.BH;
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function shuffle(a, rnd) { return BH.shuffle(a, rnd); }
  function normText(t) { return BH.normText(t); }
  function maskVotes(votes, seat) {
    return (votes || []).map(function (v, i) { return i === seat ? v : (v >= 0 ? -2 : -1); });
  }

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
     8. 스파이폴 (Spyfall) — 3~10인 비밀 장소 추리
     ===================================================================== */
  var Spyfall = (function () {
    var PLACES = [
      { id: 'airport', name: '공항', emoji: '✈️', roles: ['안내 데스크 직원', '파일럿', '승무원', '세관원', '여행객', '보안 요원', '짐꾼', '매점 직원'] },
      { id: 'pirate', name: '해적선', emoji: '🏴‍☠️', roles: ['선장', '항해사', '포수', '갑판원', '요리사', '보물지기', '망루지기', '포로'] },
      { id: 'hospital', name: '병원', emoji: '🏥', roles: ['의사', '간호사', '응급구조사', '환자', '약사', '청소부', '보호자', '원무과 직원'] },
      { id: 'station', name: '우주정거장', emoji: '🚀', roles: ['사령관', '과학자', '우주비행사', '정비공', '의무관', '통신 담당', '로봇', '식량 관리자'] },
      { id: 'cafe', name: '카페', emoji: '☕', roles: ['바리스타', '단골손님', '알바생', '디저트 장인', '배달원', '점장', '사진가', '고양이'] },
      { id: 'cinema', name: '영화관', emoji: '🎬', roles: ['매표원', '팝콘 판매원', '영사기사', '관객', '청소 알바', '광고주', '감독', '커플'] },
      { id: 'park', name: '놀이공원', emoji: '🎡', roles: ['놀이기구 정비사', '매표원', '마스코트', '사탕 장수', '안전 요원', '청소부', '사진사', '겁쟁이 손님'] },
      { id: 'submarine', name: '잠수함', emoji: '🌊', roles: ['함장', '조타수', '소나 요원', '기관사', '요리사', '어뢰 담당', '승무원', '밀항자'] },
      { id: 'school', name: '학교', emoji: '🏫', roles: ['담임 선생님', '학생', '교장', '급식 조리사', '체육 선생님', '사서', '경비원', '보건 선생님'] },
      { id: 'bank', name: '은행', emoji: '🏦', roles: ['창구 직원', '경비원', '지점장', '고객', '대출 담당', '금고 관리인', '청소부', '인턴'] },
      { id: 'ski', name: '스키장', emoji: '⛷️', roles: ['스키 강사', '리프트 직원', '구조대원', '스키어', '스노보더', '매점 직원', '렌탈샵 직원', '눈사람'] },
      { id: 'circus', name: '서커스', emoji: '🎪', roles: ['곡예사', '광대', '마술사', '공중그네 요원', '동물 조련사', '링마스터', '매표원', '관객'] },
      { id: 'library', name: '도서관', emoji: '📚', roles: ['사서', '대출 담당', '독서가', '조용히 해달라는 사람', '정리 직원', '경비원', '책 도둑', '사서 보조'] },
      { id: 'museum', name: '박물관', emoji: '🏛️', roles: ['큐레이터', '해설사', '경비원', '관람객', '복원 전문가', '매표원', '기념품점 직원', '도난 경보 담당'] },
      { id: 'train', name: '기차역', emoji: '🚆', roles: ['역무원', '기관사', '승무원', '승객', '매표원', '승강장 안전 요원', '화물 담당', '역 앞 노숙자'] },
      { id: 'beach', name: '해변', emoji: '🏖️', roles: ['인명구조원', '파라솔 대여원', '아이스크림 장수', '관광객', '서퍼', '해녀', '모래성 장인', '갈매기'] },
      { id: 'court', name: '법정', emoji: '⚖️', roles: ['판사', '변호사', '검사', '배심원', '피고인', '증인', '서기', '법정 경위'] },
      { id: 'hotel', name: '호텔', emoji: '🏨', roles: ['프런트 직원', '벨보이', '룸서비스 직원', '투숙객', '청소부', '컨시어지', '요리사', '수영장 관리인'] },
      { id: 'mart', name: '대형마트', emoji: '🛒', roles: ['계산원', '진열 담당', '고객', '정육 코너 직원', '시식 코너 직원', '경비원', '청소부', '셀프계산 도우미'] },
      { id: 'baseball', name: '야구장', emoji: '⚾', roles: ['투수', '포수', '타자', '심판', '관중', '치어리더', '매점 직원', '중계 해설'] },
      { id: 'tv', name: '방송국', emoji: '📺', roles: ['아나운서', 'PD', '카메라 감독', '작가', '출연자', '음향 기사', '분장사', '스태프'] },
      { id: 'pool', name: '수영장', emoji: '🏊', roles: ['수영 강사', '인명구조원', '수영장 이용객', '매표원', '정수 관리원', '튜브 대여원', '매점 직원', '청소부'] },
      { id: 'haunted', name: '유령의 집', emoji: '👻', roles: ['유령 연기 알바', '안내원', '겁먹은 손님', '소품 담당', '매표원', '분장사', '안전 요원', '청소부'] },
      { id: 'camp', name: '캠핑장', emoji: '🏕️', roles: ['캠핑족', '텐트 설치 도우미', '바비큐 담당', '모닥불지기', '등산객', '경비원', '매점 직원', '버스킹 가수'] }
    ];
    function idxArr(n, r) { var a = []; for (var i = 0; i < n; i++) a.push(i); return shuffle(a, r); }
    function createState(cfg, rnd) {
      cfg = cfg || {};
      var r = rnd || Math.random;
      var n = Math.max(3, Math.min(10, Number(cfg.players) || 4));
      var names = [];
      for (var i = 0; i < n; i++) names.push((cfg.names && cfg.names[i]) || ('플레이어' + (i + 1)));
      var sfMode = cfg.gameMode === 'classic' ? 'classic' : 'speed';
      var spyCount = n >= 7 ? (Number(cfg.spyCount) === 2 ? 2 : 1) : 1;
      if (sfMode === 'classic' && cfg.spyCount == null && n >= 7) spyCount = 2;
      var st = { n: n, names: names, gameMode: sfMode, spyCount: spyCount, timerSec: cfg.timerSec || (sfMode === 'classic' ? 480 : 300), round: 1, score: { citizens: 0, spies: 0 } };
      newRound(st, r);
      return st;
    }
    function newRound(st, r) {
      r = r || Math.random;
      var pl = PLACES[Math.floor(r() * PLACES.length)];
      var pool = shuffle(pl.roles, r);
      var spies = idxArr(st.n, r).slice(0, st.spyCount).sort(function (a, b) { return a - b; });
      var roles = [], k = 0;
      for (var i = 0; i < st.n; i++) {
        if (spies.indexOf(i) >= 0) roles.push('스파이');
        else { roles.push(pool[k % pool.length]); k++; }
      }
      st.placeId = pl.id; st.placeName = pl.name; st.placeEmoji = pl.emoji; st.placeRoles = pl.roles.slice();
      st.spies = spies; st.roles = roles;
      st.phase = 'reveal'; st.revealIdx = 0;
      st.readyVote = new Array(st.n).fill(false);
      st.votes = new Array(st.n).fill(-1); st.voteIdx = 0; st.voteRound = 0; st.tied = [];
      st.accused = -1; st.guessIdx = -1; st.spyGuess = null; st.result = null; st.lastTally = null;
    }
    function finish(st, winner, reason, extra) {
      st.phase = 'result';
      st.result = { winner: winner, reason: reason };
      if (extra) for (var k in extra) st.result[k] = extra[k];
      st.score[winner]++;
    }
    function dispatch(st, act, rnd) {
      var s = clone(st);
      if (s.log && s.log.length > 60) s.log = s.log.slice(-60);
      if (act.type === 'revealNext') {
        if (s.phase !== 'reveal') return s;
        if (s.revealIdx < s.n - 1) s.revealIdx++; else s.phase = 'discuss';
        return s;
      }
      if (act.type === 'readyVote') {
        if (s.phase !== 'discuss') return s;
        var seat = act.seat;
        if (!(seat >= 0 && seat < s.n) || s.readyVote[seat]) return s;
        s.readyVote[seat] = true;
        var cnt = s.readyVote.filter(Boolean).length;
        if (cnt >= Math.ceil(s.n / 2)) {
          s.phase = 'vote'; s.votes = new Array(s.n).fill(-1); s.voteIdx = 0; s.voteRound = 0; s.tied = [];
        }
        return s;
      }
      if (act.type === 'toVote') {
        if (s.phase !== 'discuss') return s;
        s.phase = 'vote'; s.votes = new Array(s.n).fill(-1); s.voteIdx = 0; s.voteRound = 0; s.tied = [];
        return s;
      }
      if (act.type === 'vote') {
        if (s.phase !== 'vote') return s;
        var t = act.target;
        if (!(t >= 0 && t < s.n) || t === s.voteIdx) return s;
        if (s.voteRound > 0 && s.tied.indexOf(t) < 0) return s;
        s.votes[s.voteIdx] = t;
        if (s.voteIdx < s.n - 1) { s.voteIdx++; return s; }
        var tally = new Array(s.n).fill(0);
        s.votes.forEach(function (v) { if (v >= 0) tally[v]++; });
        s.lastTally = tally;
        var mx = Math.max.apply(null, tally), top = [];
        tally.forEach(function (v, i) { if (v === mx) top.push(i); });
        if (top.length > 1) {
          if (s.voteRound === 0) { s.voteRound = 1; s.tied = top; s.votes = new Array(s.n).fill(-1); s.voteIdx = 0; return s; }
          finish(s, 'spies', '지목이 끝까지 갈려 아무도 확정되지 않았어요. 스파이 승리!', { accused: -1 });
          return s;
        }
        var c = top[0];
        s.accused = c;
        if (s.spies.indexOf(c) >= 0) { s.phase = 'spyGuess'; s.guessIdx = c; return s; }
        finish(s, 'spies', '지목된 ' + s.names[c] + ' 님은 스파이가 아니었어요! 시민이 아무도 못 잡은 사이 스파이 승리!');
        return s;
      }
      if (act.type === 'spyGuess') {
        var gseat = act.seat;
        if (s.spies.indexOf(gseat) < 0) return s;
        if (s.phase === 'spyGuess' && s.guessIdx !== gseat) return s;
        if (['discuss', 'vote', 'spyGuess'].indexOf(s.phase) < 0) return s;
        var gtxt = String(act.text == null ? '' : act.text).trim().slice(0, 20);
        if (!gtxt) return s;
        var ok = normText(gtxt) === normText(s.placeName);
        s.spyGuess = { seat: gseat, text: gtxt, correct: ok };
        if (ok) finish(s, 'spies', '스파이 ' + s.names[gseat] + ' 님이 장소 "' + s.placeName + '"을(를) 정확히 맞혔어요! 스파이 역전 승리!');
        else finish(s, 'citizens', '스파이 ' + s.names[gseat] + ' 님이 장소를 맞히지 못했어요. 정답은 "' + s.placeName + '". 시민 승리!');
        return s;
      }
      if (act.type === 'nextRound') {
        if (s.phase !== 'result') return s;
        s.round++;
        newRound(s, rnd || Math.random);
        return s;
      }
      return s;
    }
    function botAction(st, seat) {
      var s = st;
      if (seat == null) seat = 0;
      if (s.phase === 'reveal') return s.revealIdx === seat ? { type: 'revealNext' } : null;
      if (s.phase === 'discuss') return s.readyVote[seat] ? null : { type: 'readyVote', seat: seat };
      if (s.phase === 'vote' && s.voteIdx === seat) {
        var cands = [];
        for (var i = 0; i < s.n; i++) if (i !== seat && (s.voteRound === 0 || s.tied.indexOf(i) >= 0)) cands.push(i);
        if (!cands.length) return null;
        return { type: 'vote', target: cands[Math.floor(Math.random() * cands.length)] };
      }
      if (s.phase === 'spyGuess' && s.guessIdx === seat) {
        return { type: 'spyGuess', seat: seat, text: PLACES[Math.floor(Math.random() * PLACES.length)].name };
      }
      return null;
    }
    function projectSpyfall(s, state, seat) {
      var reveal = state.phase === 'result';
      var amSpy = state.spies.indexOf(seat) >= 0;
      s.amSpy = amSpy;
      s.myRole = (seat >= 0 && seat < state.n) ? state.roles[seat] : null;
      s.placeList = PLACES.map(function (p) { return { id: p.id, name: p.name, emoji: p.emoji }; });
      if (reveal) {
        s.roles = state.roles.slice(); s.spies = state.spies.slice(); s.votes = state.votes.slice();
        return s;
      }
      s.roles = state.roles.map(function (r, i) { return i === seat ? r : null; });
      s.spies = [];
      if (amSpy) { s.placeId = null; s.placeName = null; s.placeEmoji = null; s.placeRoles = []; }
      s.votes = maskVotes(state.votes, seat);
      s.spyGuess = null;
      return s;
    }
    return {
      PLACES: PLACES, createState: createState, dispatch: dispatch, botAction: botAction,
      projectForPlayer: projectSpyfall
    };
  })();

  /* =====================================================================
     9. 거짓말 주점 (LiarBar) — 2~10인 · Liar's Deck 메커니즘 · 장난감 룰렛
     ===================================================================== */
  var LiarBar = (function () {
    var RANKS = ['A', 'K', 'Q'];
    var RANK_LABEL = { A: '에이스', K: '킹', Q: '퀸' };
    var SUITS = ['♠', '♥', '♦', '♣'];
    var DECK_HALF = 20;
    function rankOf(cardId) { var i = ((cardId % DECK_HALF) + DECK_HALF) % DECK_HALF; return i < 6 ? 'A' : i < 12 ? 'K' : i < 18 ? 'Q' : 'J'; }
    function suitOf(cardId) { var i = ((cardId % DECK_HALF) + DECK_HALF) % DECK_HALF; return i >= 18 ? '🃏' : SUITS[i % 4]; }
    function cardLabel(cardId) { var r = rankOf(cardId); return r === 'J' ? '조커' : r + suitOf(cardId); }
    function isGood(cardId, baseRank) { var r = rankOf(cardId); return r === baseRank || r === 'J'; }
    function nextAlive(s, from) {
      for (var k = 1; k <= s.n; k++) { var seat = ((from + k) % s.n + s.n) % s.n; if (s.alive[seat]) return seat; }
      return -1;
    }
    function createState(cfg, rnd) {
      cfg = cfg || {};
      var r = rnd || Math.random;
      var plan = seatPlan(cfg, 10, 4);
      if (plan.n < 2) { plan.names.push('🤖 AI 봇 1'); plan.bots.push(true); plan.n = plan.names.length; }
      var mode = cfg.gameMode === 'speed' ? 'speed' : 'classic';
      var st = {
        n: plan.n, humanCount: plan.humanCount, names: plan.names, bots: plan.bots, gameMode: mode,
        chambersMax: mode === 'speed' ? 4 : 6, handSize: mode === 'speed' ? 4 : 5, maxSubmit: mode === 'speed' ? 2 : 3,
        round: 1, baseRank: 'A', hands: [], alive: new Array(plan.n).fill(true),
        pile: [], lastSubmit: null, turn: 0, phase: 'play',
        chambers: 6, bulletAt: 1, lastShot: null, lastReveal: null,
        starter: -1, log: [], result: null, over: false, winner: -1
      };
      startRound(st, r);
      return st;
    }
    function deckCopies(n) { return Math.max(1, Math.ceil((n * 5) / DECK_HALF)); }
    function startRound(s, r) {
      r = r || Math.random;
      s.baseRank = RANKS[Math.floor(r() * RANKS.length)];
      var deckSize = DECK_HALF * deckCopies(s.n);
      var deck = [];
      for (var i = 0; i < deckSize; i++) deck.push(i);
      deck = shuffle(deck, r);
      s.hands = [];
      for (var q = 0; q < s.n; q++) s.hands[q] = [];
      var hs = s.handSize || 5, cm = s.chambersMax || 6;
      for (q = 0; q < s.n; q++) {
        if (!s.alive[q]) continue;
        for (var k = 0; k < hs && deck.length; k++) s.hands[q].push(deck.pop());
      }
      s.pile = []; s.lastSubmit = null; s.chambers = cm; s.bulletAt = 1 + Math.floor(r() * cm);
      s.starter = nextAlive(s, s.starter < 0 ? s.n - 1 : s.starter);
      s.turn = s.starter;
      s.lastReveal = null; s.lastShot = null;
      s.log.push('🍻 라운드 ' + s.round + ' 시작 — 기준 카드: ' + RANK_LABEL[s.baseRank] + ' · 탄창 ' + cm + '칸 · 선: ' + s.names[s.turn]);
    }
    function finish(s) {
      var w = -1;
      for (var i = 0; i < s.n; i++) if (s.alive[i]) w = i;
      s.phase = 'result'; s.over = true; s.winner = w;
      s.result = { winner: w, winnerName: w >= 0 ? s.names[w] : '-', reason: (w >= 0 ? s.names[w] + ' 님이 최후까지 살아남았어요!' : '아무도 살아남지 못했어요!') };
    }
    function dispatch(st, act, rnd) {
      var s = clone(st);
      if (s.log && s.log.length > 60) s.log = s.log.slice(-60);
      if (s.over || s.phase === 'result') return s;
      var seat = act.seat;
      if (act.type === 'submit') {
        if (seat !== s.turn || !s.alive[seat]) return s;
        var cards = (act.cards || []).map(Number);
        if (cards.length < 1 || cards.length > (s.maxSubmit || 3)) return s;
        var hand = s.hands[seat].slice(), picked = [], seen = {};
        for (var i = 0; i < cards.length; i++) {
          var at = hand.indexOf(cards[i]);
          if (at < 0 || seen[cards[i]]) return s;
          seen[cards[i]] = 1; hand.splice(at, 1); picked.push(cards[i]);
        }
        s.hands[seat] = hand;
        s.pile.push({ seat: seat, count: picked.length, cards: picked });
        s.lastSubmit = { seat: seat, cards: picked };
        s.lastReveal = null;
        s.log.push('🂠 ' + s.names[seat] + ' 님이 카드 ' + picked.length + '장을 "' + RANK_LABEL[s.baseRank] + '"이라고 제출했어요.');
        s.turn = nextAlive(s, seat);
        return s;
      }
      if (act.type === 'challenge') {
        if (seat !== s.turn) return s;
        var sub = s.lastSubmit;
        if (!sub || sub.seat === seat) return s;
        var truthful = sub.cards.every(function (c) { return isGood(c, s.baseRank); });
        var shooter = truthful ? seat : sub.seat;
        var fired = s.chambers === s.bulletAt;
        if (fired) s.alive[shooter] = false; else s.chambers--;
        s.lastReveal = { submitter: sub.seat, cards: sub.cards.slice(), truthful: truthful, challenger: seat, shooter: shooter, fired: fired, died: fired };
        s.lastShot = { seat: shooter, fired: fired, died: fired, chambers: s.chambers };
        s.log.push('🤨 ' + s.names[seat] + ' 님의 "거짓말!" → ' + (truthful ? '진짜 ' + RANK_LABEL[s.baseRank] + '였어요!' : '역시 거짓말이었어요!') +
          ' ' + s.names[shooter] + ' 님이 방아쇠를 당김 — ' + (fired ? '💥 격발! 탈락!' : '😌 클릭(빈 칸), 생존!'));
        s.pile = []; s.lastSubmit = null;
        var aliveCount = s.alive.filter(Boolean).length;
        if (aliveCount <= 1) { finish(s); return s; }
        var emptied = -1;
        for (var e = 0; e < s.n; e++) if (s.alive[e] && s.hands[e].length === 0) { emptied = e; break; }
        if (emptied >= 0) {
          s.log.push('🎉 ' + s.names[emptied] + ' 님이 손패를 다 털고 라운드 통과!');
          s.round++; startRound(s, rnd || Math.random); return s;
        }
        s.turn = nextAlive(s, seat);
        return s;
      }
      if (act.type === 'pass') {
        if (seat !== s.turn) return s;
        var ls = s.lastSubmit;
        if (!ls || ls.seat === seat) return s;
        if (!s.alive[ls.seat] || s.hands[ls.seat].length !== 0) return s;
        s.log.push('😌 ' + s.names[seat] + ' 님이 의심 없이 넘어갔어요 — ' + s.names[ls.seat] + ' 님 손패를 다 털고 라운드 통과!');
        s.round++; startRound(s, rnd || Math.random);
        return s;
      }
      return s;
    }
    function botAction(st, seat) {
      var s = st;
      if (s.over || s.phase === 'result') return null;
      if (seat == null) seat = s.turn;
      if (s.turn !== seat) return null;
      var hand = s.hands[seat];
      if (!hand || !hand.length) {
        if (s.lastSubmit && s.lastSubmit.seat !== seat) return { type: 'challenge', seat: seat };
        return { type: 'pass', seat: seat };
      }
      var copies = deckCopies(s.n);
      var valid = hand.filter(function (c) { return isGood(c, s.baseRank); });
      var junk = hand.filter(function (c) { return !isGood(c, s.baseRank); });
      var sub = s.lastSubmit;
      if (sub && sub.seat !== seat) {
        var myGood = valid.length;
        var totalGood = 8 * copies;
        var unseenTotal = (20 * copies) - hand.length - sub.cards.length;
        var frac = Math.min(0.95, Math.max(0.05, (totalGood - myGood) / Math.max(1, unseenTotal)));
        var belief = Math.pow(frac, sub.cards.length);
        var pCh = 1 - belief;
        if (s.hands[sub.seat].length === 0) pCh = Math.max(pCh, 0.45);
        if (Math.random() < pCh) return { type: 'challenge', seat: seat };
      }
      var playN;
      if (hand.length <= 3 && valid.length === hand.length) playN = hand.length;
      else if (valid.length >= 2 && hand.length <= 6) playN = 2;
      else playN = 1;
      playN = Math.min(playN, s.maxSubmit || 3);
      var chosen = [];
      for (var i = 0; i < valid.length && chosen.length < playN; i++) chosen.push(valid[i]);
      if (!chosen.length) chosen.push(junk.length ? junk[0] : hand[0]);
      return { type: 'submit', seat: seat, cards: chosen };
    }
    function projectLiarBar(s, state, seat) {
      s.handCounts = state.hands.map(function (h) { return h.length; });
      s.myHand = (seat >= 0 && seat < state.n) ? state.hands[seat].slice() : [];
      s.hands = state.hands.map(function (h, i) { return i === seat ? h.slice() : []; });
      s.pile = state.pile.map(function (p) { return { seat: p.seat, count: p.count }; });
      s.lastSubmit = state.lastSubmit ? { seat: state.lastSubmit.seat, count: state.lastSubmit.cards.length } : null;
      s.bulletAt = null;
      if (state.phase === 'result') {
        s.hands = state.hands.map(function (h) { return h.slice(); });
        s.pile = []; s.lastSubmit = null;
      }
      return s;
    }
    return {
      RANKS: RANKS, RANK_LABEL: RANK_LABEL, rankOf: rankOf, suitOf: suitOf, cardLabel: cardLabel, deckCopies: deckCopies,
      createState: createState, dispatch: dispatch, botAction: botAction, projectForPlayer: projectLiarBar
    };
  })();

  /* =====================================================================
     10. 궁정 음모 (Court) — 1~6인 (1인 → AI 봇 3명 자동 합류 4인전) · Coup
     ===================================================================== */
  var Court = (function () {
    var ROLE_DEFS = [
      { id: 0, name: '공작', emoji: '👑', short: '세금: 코인 +3. 다른 사람의 원조(+2)를 막을 수 있어요.' },
      { id: 1, name: '암살자', emoji: '🗡️', short: '코인 3을 내고 대상의 영향력 1장 제거 — 백작부인이 막을 수 있어요.' },
      { id: 2, name: '사절', emoji: '📜', short: '덱에서 2장을 뽑아 손패와 교체. 선장의 탈취를 막을 수 있어요.' },
      { id: 3, name: '선장', emoji: '⚓', short: '대상에게서 코인 2개 탈취 — 선장·사절이 막을 수 있어요.' },
      { id: 4, name: '백작부인', emoji: '🎭', short: '암살을 막을 수 있어요.' }
    ];
    var ROLE_LABEL = ['공작', '암살자', '사절', '선장', '백작부인'];
    var ROLE_EMOJI = ['👑', '🗡️', '📜', '⚓', '🎭'];
    function createState(cfg, rnd) {
      cfg = cfg || {};
      var r = rnd || Math.random;
      var plan = seatPlan(cfg, 6, 4);
      var n = plan.n;
      var deck = [];
      for (var c = 0; c < 3; c++) for (var role = 0; role < 5; role++) deck.push(role);
      deck = shuffle(deck, r);
      var cMode = cfg.gameMode === 'speed' ? 'speed' : 'classic';
      var startCoins = cMode === 'speed' ? 4 : 2, coupCost = cMode === 'speed' ? 5 : 7;
      var players = [];
      for (var q = 0; q < n; q++) {
        players.push({ name: plan.names[q], bot: plan.bots[q], coins: startCoins, hand: [deck.pop(), deck.pop()] });
      }
      return {
        n: n, humanCount: plan.humanCount, names: plan.names, bots: plan.bots, gameMode: cMode, coupCost: coupCost, deck: deck,
        players: players, turn: 0, phase: 'act', pending: null, lose: null, exchange: null,
        lastReveal: null, log: [], result: null, over: false, winner: -1, notice: ''
      };
    }
    function isAlive(s, i) { return !!(s.players[i] && s.players[i].hand.length > 0); }
    function aliveSeats(s) { var out = []; for (var i = 0; i < s.n; i++) if (isAlive(s, i)) out.push(i); return out; }
    function othersAlive(s, except) { return aliveSeats(s).filter(function (i) { return i !== except; }); }
    function nextAlive(s, from) {
      for (var k = 1; k <= s.n; k++) { var seat = ((from + k) % s.n + s.n) % s.n; if (isAlive(s, seat)) return seat; }
      return from;
    }
    function drawCard(s) { return s.deck.length ? s.deck.pop() : null; }
    function checkWinner(s) {
      var al = aliveSeats(s);
      if (al.length <= 1) {
        s.phase = 'result'; s.over = true; s.winner = al.length ? al[0] : -1;
        s.result = { winner: s.winner, alive: al };
        s.pending = null; s.lose = null; s.exchange = null;
        return true;
      }
      return false;
    }
    function endTurn(s) {
      s.pending = null; s.exchange = null; s.lose = null;
      if (checkWinner(s)) return;
      s.turn = nextAlive(s, s.turn);
      s.phase = 'act';
    }
    function cancelAction(s) {
      s.pending = null;
      s.log.push('🚫 행동이 취소되었어요.');
      endTurn(s);
    }
    function resolveAction(s) {
      var p = s.pending;
      if (!p) { endTurn(s); return; }
      var actor = p.actor, pl = s.players[actor];
      if (p.type === 'tax') {
        pl.coins += 3; s.log.push('👑 ' + pl.name + ' 님이 공작 세금으로 코인 3을 가져왔어요.'); endTurn(s); return;
      }
      if (p.type === 'foreignAid') {
        pl.coins += 2; s.log.push('💰 ' + pl.name + ' 님이 원조로 코인 2를 받았어요.'); endTurn(s); return;
      }
      if (p.type === 'exchange') {
        var drawn = [];
        for (var i = 0; i < 2; i++) { var c = drawCard(s); if (c != null) drawn.push(c); }
        s.pending = null;
        if (!drawn.length) { s.log.push('📜 덱이 비어 교체할 카드가 없어요.'); endTurn(s); return; }
        s.exchange = { seat: actor, drawn: drawn };
        s.phase = 'exchange';
        return;
      }
      if (p.type === 'assassinate') {
        s.pending = null;
        s.log.push('🗡️ ' + pl.name + ' 님의 암살이 통과했어요!');
        startLose(s, p.target, { kind: 'assassinate' });
        return;
      }
      if (p.type === 'steal') {
        var tg = p.target, amt = Math.min(2, s.players[tg].coins);
        if (amt > 0) { s.players[tg].coins -= amt; pl.coins += amt; }
        s.log.push('⚓ ' + pl.name + ' 님이 ' + s.players[tg].name + '에게서 코인 ' + amt + '개를 탈취했어요.');
        endTurn(s); return;
      }
      endTurn(s);
    }
    function advanceAfterChallenge(s) {
      var p = s.pending;
      if (!p) { endTurn(s); return; }
      if ((p.type === 'assassinate' || p.type === 'steal') && isAlive(s, p.target)) {
        p.step = 'block'; p.respList = [p.target]; p.respIdx = 0; p.blockClaim = -1; p.blocker = -1;
        s.phase = 'response';
        return;
      }
      resolveAction(s);
    }
    function startLose(s, seat, resume) {
      if (!isAlive(s, seat)) { afterLose(s, resume); return; }
      if (s.players[seat].hand.length === 1) {
        var card = s.players[seat].hand.pop();
        s.log.push('💔 ' + s.players[seat].name + ' 님의 ' + ROLE_LABEL[card] + ' 영향력이 공개되어 탈락!');
        afterLose(s, resume);
        return;
      }
      s.lose = { seat: seat, resume: resume };
      s.phase = 'lose';
    }
    function afterLose(s, resume) {
      if (checkWinner(s)) return;
      if (resume.kind === 'actionChallenge') {
        if (resume.truthful) advanceAfterChallenge(s); else cancelAction(s);
      } else if (resume.kind === 'blockChallenge') {
        if (resume.truthful) cancelAction(s); else resolveAction(s);
      } else {
        endTurn(s);
      }
    }
    function dispatch(st, act, rnd) {
      var s = clone(st);
      if (s.log && s.log.length > 60) s.log = s.log.slice(-60);
      s.notice = '';
      if (s.over || s.phase === 'result') return s;
      if (act.type === 'act') {
        if (s.phase !== 'act') return s;
        var seat = (act.seat == null) ? s.turn : act.seat;
        if (seat !== s.turn) return s;
        var pl = s.players[seat];
        if (act.move === 'income') {
          pl.coins += 1; s.log.push('💰 ' + pl.name + ' 님이 소득으로 코인 1을 가져왔어요.'); endTurn(s); return s;
        }
        if (act.move === 'foreignAid') {
          var resp = othersAlive(s, seat);
          s.lastReveal = null;
          if (!resp.length) { pl.coins += 2; endTurn(s); return s; }
          s.pending = { type: 'foreignAid', actor: seat, target: -1, claim: -1, step: 'block', respList: resp, respIdx: 0, blockClaim: -1, blocker: -1 };
          s.phase = 'response';
          return s;
        }
        if (act.move === 'coup') {
          var ct = act.target;
          if (!(ct >= 0 && ct < s.n) || ct === seat || !isAlive(s, ct)) return s;
          var cc = s.coupCost || 7;
          if (pl.coins < cc) return s;
          pl.coins -= cc;
          s.log.push('💥 ' + pl.name + ' 님이 쿠(' + cc + '코인)를 선언! ' + s.players[ct].name + ' 님의 영향력 1장이 사라집니다.');
          startLose(s, ct, { kind: 'coup' });
          return s;
        }
        if (act.move === 'tax' || act.move === 'assassinate' || act.move === 'steal' || act.move === 'exchange') {
          var claim = act.move === 'tax' ? 0 : act.move === 'assassinate' ? 1 : act.move === 'steal' ? 3 : 2;
          var target = -1;
          if (act.move === 'assassinate' || act.move === 'steal') {
            target = act.target;
            if (!(target >= 0 && target < s.n) || target === seat || !isAlive(s, target)) return s;
          }
          if (act.move === 'assassinate' && pl.coins < 3) return s;
          if (act.move === 'assassinate') pl.coins -= 3;
          var list = othersAlive(s, seat);
          s.lastReveal = null;
          s.pending = { type: act.move, actor: seat, target: target, claim: claim, step: 'challenge', respList: list, respIdx: 0, blockClaim: -1, blocker: -1 };
          if (!list.length) { advanceAfterChallenge(s); return s; }
          s.phase = 'response';
          return s;
        }
        return s;
      }
      if (act.type === 'passResponse') {
        if (s.phase !== 'response' || !s.pending) return s;
        var pd = s.pending;
        var pseat = (act.seat == null) ? pd.respList[pd.respIdx] : act.seat;
        if (pd.respList[pd.respIdx] !== pseat) return s;
        pd.respIdx++;
        if (pd.respIdx >= pd.respList.length) {
          if (pd.step === 'challenge') advanceAfterChallenge(s);
          else if (pd.step === 'block') resolveAction(s);
          else if (pd.step === 'blockChallenge') cancelAction(s);
        }
        return s;
      }
      if (act.type === 'block') {
        if (s.phase !== 'response' || !s.pending) return s;
        var pb = s.pending;
        var bseat = (act.seat == null) ? pb.respList[pb.respIdx] : act.seat;
        if (pb.step !== 'block' || pb.respList[pb.respIdx] !== bseat) return s;
        var role = act.role;
        var allowed = pb.type === 'assassinate' ? [4] : pb.type === 'steal' ? [3, 2] : pb.type === 'foreignAid' ? [0] : [];
        if (allowed.indexOf(role) < 0) return s;
        pb.blockClaim = role; pb.blocker = bseat; pb.step = 'blockChallenge';
        pb.respList = othersAlive(s, bseat); pb.respIdx = 0;
        s.log.push('🛡️ ' + s.players[bseat].name + ' 님이 ' + ROLE_LABEL[role] + '(으)로 막아요!');
        if (!pb.respList.length) { cancelAction(s); }
        return s;
      }
      if (act.type === 'challenge') {
        if (s.phase !== 'response' || !s.pending) return s;
        var pc = s.pending;
        var cseat = (act.seat == null) ? pc.respList[pc.respIdx] : act.seat;
        if (pc.respList[pc.respIdx] !== cseat || pc.step === 'block') return s;
        var claimRole = pc.step === 'challenge' ? pc.claim : pc.blockClaim;
        var claimedBy = pc.step === 'challenge' ? pc.actor : pc.blocker;
        if (claimRole < 0 || claimedBy < 0) return s;
        var truthful = s.players[claimedBy].hand.indexOf(claimRole) >= 0;
        s.lastReveal = { kind: pc.step === 'challenge' ? 'action' : 'block', by: claimedBy, role: claimRole, truthful: truthful, challenger: cseat };
        s.log.push('🤨 ' + s.players[cseat].name + ' 님이 ' + s.players[claimedBy].name + ' 님의 "' + ROLE_LABEL[claimRole] + '" 주장에 도전! → ' +
          (truthful ? '진짜였어요!' : '거짓이었어요!'));
        var loser = truthful ? cseat : claimedBy;
        startLose(s, loser, { kind: pc.step === 'challenge' ? 'actionChallenge' : 'blockChallenge', truthful: truthful });
        return s;
      }
      if (act.type === 'loseCard') {
        if (s.phase !== 'lose' || !s.lose) return s;
        var lseat = (act.seat == null) ? s.lose.seat : act.seat;
        if (lseat !== s.lose.seat) return s;
        var hand = s.players[lseat].hand, idx = hand.indexOf(act.role);
        if (idx < 0) return s;
        hand.splice(idx, 1);
        s.log.push('💔 ' + s.players[lseat].name + ' 님의 ' + ROLE_LABEL[act.role] + ' 영향력이 공개되어 탈락!');
        var resume = s.lose.resume; s.lose = null;
        afterLose(s, resume);
        return s;
      }
      if (act.type === 'exchangePick') {
        if (s.phase !== 'exchange' || !s.exchange) return s;
        var eseat = (act.seat == null) ? s.exchange.seat : act.seat;
        if (eseat !== s.exchange.seat) return s;
        var keep = (act.keep || []).map(Number);
        if (keep.length !== s.players[eseat].hand.length) return s;
        var pool = s.players[eseat].hand.concat(s.exchange.drawn), poolCopy = pool.slice();
        for (var k = 0; k < keep.length; k++) {
          var at = poolCopy.indexOf(keep[k]);
          if (at < 0) return s;
          poolCopy.splice(at, 1);
        }
        s.players[eseat].hand = keep.slice();
        s.deck = shuffle(s.deck.concat(poolCopy), rnd || Math.random);
        s.log.push('📜 ' + s.players[eseat].name + ' 님이 사절로 손패를 교체했어요.');
        s.exchange = null;
        endTurn(s);
        return s;
      }
      return s;
    }
    var VAL = [8, 7, 4, 6, 10]; // 0 공작 8, 1 암살자 7, 2 사절 4, 3 선장 6, 4 백작부인 10
    function botAction(st, seat) {
      var s = st;
      if (s.over || s.phase === 'result') return null;
      if (s.phase === 'act') {
        if (seat == null) seat = s.turn;
        if (seat !== s.turn) return null;
        var me = s.players[seat];
        var opps = othersAlive(s, seat).map(function (i) { return { i: i, p: s.players[i] }; });
        opps.sort(function (a, b) { return (b.p.hand.length * 5 + b.p.coins) - (a.p.hand.length * 5 + a.p.coins); });
        var has = function (r) { return me.hand.indexOf(r) >= 0; };
        if (me.coins >= (s.coupCost || 7) && opps.length) return { type: 'act', move: 'coup', target: opps[0].i };
        if (me.coins >= 3 && opps.length && (has(1) || Math.random() < 0.18)) return { type: 'act', move: 'assassinate', target: opps[0].i };
        if (has(0)) return { type: 'act', move: 'tax' };
        if (has(3)) {
          var rich = null;
          opps.forEach(function (o) { if (o.p.coins >= 2 && (!rich || o.p.coins > rich.p.coins)) rich = o; });
          if (rich) return { type: 'act', move: 'steal', target: rich.i };
        }
        if (has(2) && Math.random() < 0.35) return { type: 'act', move: 'exchange' };
        if (me.coins < 2) return { type: 'act', move: 'foreignAid' };
        return { type: 'act', move: Math.random() < 0.5 ? 'foreignAid' : 'income' };
      }
      if (s.phase === 'response' && s.pending) {
        var pd = s.pending;
        var rs = pd.respList[pd.respIdx];
        if (seat == null) seat = rs;
        if (rs !== seat) return null;
        var hand = s.players[seat].hand;
        var count = function (r) { return hand.filter(function (x) { return x === r; }).length; };
        if (pd.step === 'challenge') {
          var hc = count(pd.claim);
          var p1 = hc >= 2 ? 1 : hc === 1 ? 0.22 : 0.13;
          return Math.random() < p1 ? { type: 'challenge' } : { type: 'passResponse' };
        }
        if (pd.step === 'block') {
          var opts = pd.type === 'assassinate' ? [4] : pd.type === 'steal' ? [3, 2] : pd.type === 'foreignAid' ? [0] : [];
          for (var i = 0; i < opts.length; i++) if (count(opts[i]) > 0) return { type: 'block', role: opts[i] };
          if (opts.length && Math.random() < 0.1) return { type: 'block', role: opts[0] };
          return { type: 'passResponse' };
        }
        if (pd.step === 'blockChallenge') {
          var hb = count(pd.blockClaim);
          var p2 = hb >= 2 ? 1 : hb === 1 ? 0.2 : 0.1;
          return Math.random() < p2 ? { type: 'challenge' } : { type: 'passResponse' };
        }
        return { type: 'passResponse' };
      }
      if (s.phase === 'lose' && s.lose) {
        if (seat == null) seat = s.lose.seat;
        if (seat !== s.lose.seat) return null;
        var h2 = s.players[seat].hand, worst = h2[0];
        for (var j = 1; j < h2.length; j++) if ((VAL[h2[j]] || 0) < (VAL[worst] || 0)) worst = h2[j];
        return { type: 'loseCard', role: worst };
      }
      if (s.phase === 'exchange' && s.exchange) {
        if (seat == null) seat = s.exchange.seat;
        if (seat !== s.exchange.seat) return null;
        var pool = s.players[seat].hand.concat(s.exchange.drawn);
        pool.sort(function (a, b) { return (VAL[b] || 0) - (VAL[a] || 0); });
        return { type: 'exchangePick', keep: pool.slice(0, s.players[seat].hand.length) };
      }
      return null;
    }
    function projectCourt(s, state, seat) {
      s.deck = []; s.deckCount = state.deck.length;
      s.players = state.players.map(function (p, i) {
        var cp = clone(p);
        cp.handCount = p.hand.length;
        if (i !== seat && state.phase !== 'result') cp.hand = [];
        return cp;
      });
      s.myHand = (seat >= 0 && state.players[seat]) ? state.players[seat].hand.slice() : [];
      if (state.exchange && state.exchange.seat !== seat) {
        s.exchange = { seat: state.exchange.seat, drawn: [], drawnCount: state.exchange.drawn.length };
      }
      return s;
    }
    return {
      ROLE_DEFS: ROLE_DEFS, ROLE_LABEL: ROLE_LABEL, ROLE_EMOJI: ROLE_EMOJI,
      createState: createState, dispatch: dispatch, botAction: botAction, projectForPlayer: projectCourt
    };
  })();

  /* =====================================================================
     11. 비밀 편지 (Letter) — 1~6인 (1인 → AI 봇 3명 자동 합류 4인전) · Love Letter
     ===================================================================== */
  var Letter = (function () {
    var CARD_INFO = [
      { rank: 0, name: '광대', emoji: '🤡', text: '버려도 아무 일도 일어나지 않아요.' },
      { rank: 1, name: '경비병', emoji: '💂', text: '상대 1명을 지목해 2~8 중 번호를 맞히면 상대 탈락!' },
      { rank: 2, name: '사제', emoji: '⛪', text: '상대 1명의 손패를 몰래 엿봅니다.' },
      { rank: 3, name: '남작', emoji: '🎩', text: '상대 1명과 손패 숫자를 비교해 낮은 쪽이 탈락!' },
      { rank: 4, name: '시녀', emoji: '🙇', text: '다음 내 차례까지 모든 효과로부터 보호됩니다.' },
      { rank: 5, name: '왕자', emoji: '🤴', text: '대상 1명(본인 가능)이 손패를 버리고 새로 뽑아요. 공주면 탈락!' },
      { rank: 6, name: '왕', emoji: '👑', text: '상대 1명과 손패를 맞바꿉니다.' },
      { rank: 7, name: '백작부인', emoji: '👸', text: '효과 없음 — 공주와 함께 들고 있으면 백작부인을 내야 해요.' },
      { rank: 8, name: '공주', emoji: '🎀', text: '이 카드를 버리면(사용하면) 즉시 탈락!' },
      { rank: 9, name: '사절', emoji: '📜', text: '상대 1명의 손패를 엿보고, 버린 뒤 새로 뽑게 합니다. (공주면 탈락)' }
    ];
    var DECK_BASE = [1, 1, 1, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 7, 8];
    var DECK_EXT = [0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 3, 3, 4, 4, 5, 5, 6, 7, 8, 9, 9];
    function infoOf(rank) {
      for (var i = 0; i < CARD_INFO.length; i++) if (CARD_INFO[i].rank === rank) return CARD_INFO[i];
      return null;
    }
    function createState(cfg, rnd) {
      cfg = cfg || {};
      var r = rnd || Math.random;
      var plan = seatPlan(cfg, 6, 4);
      var n = plan.n;
      var lMode = cfg.gameMode === 'speed' ? 'speed' : 'classic';
      var goal = Math.max(1, Math.min(5, Number(cfg.goal) || (lMode === 'speed' ? 2 : 3)));
      var st = {
        n: n, humanCount: plan.humanCount, names: plan.names, bots: plan.bots, gameMode: lMode, goal: goal,
        deck: [], hidden: null, hands: [], out: [], protected: [], tokens: new Array(n).fill(0),
        turn: 0, starter: 0, nextStarter: 0, round: 1, phase: 'play',
        lastPeek: null, lastAction: null, log: [], roundResult: null, result: null, over: false, notice: ''
      };
      setupRound(st, r);
      return st;
    }
    function setupRound(s, r) {
      s.deck = shuffle((s.n >= 5 ? DECK_EXT : DECK_BASE).slice(), r || Math.random);
      s.hands = []; s.out = []; s.protected = [];
      for (var i = 0; i < s.n; i++) { s.hands[i] = [s.deck.pop()]; s.out[i] = false; s.protected[i] = false; }
      s.hidden = s.deck.pop();
      s.lastPeek = null; s.lastAction = null; s.roundResult = null; s.notice = '';
      s.turn = s.starter;
      s.phase = 'play';
      s.log.push('💌 라운드 ' + s.round + ' 시작 — 목표 ' + s.goal + '승');
      beginTurn(s);
    }
    function isAlive(s, i) { return !s.out[i] && s.hands[i] && s.hands[i].length > 0; }
    function aliveSeats(s) { var out = []; for (var i = 0; i < s.n; i++) if (isAlive(s, i)) out.push(i); return out; }
    function nextAlive(s, from) {
      for (var k = 1; k <= s.n; k++) { var seat = ((from + k) % s.n + s.n) % s.n; if (isAlive(s, seat)) return seat; }
      return from;
    }
    function beginTurn(s) {
      var seat = s.turn;
      s.protected[seat] = false;
      if (!s.deck.length) { endRoundByCompare(s); return false; }
      s.hands[seat].push(s.deck.pop());
      return true;
    }
    function eliminate(s, seat) {
      if (s.out[seat]) return;
      s.out[seat] = true; s.hands[seat] = [];
      s.log.push('💥 ' + s.names[seat] + ' 님이 탈락했어요!');
    }
    function discardAndRedraw(s, t) {
      if (!s.hands[t].length) return;
      var c = s.hands[t][0];
      s.hands[t] = [];
      if (c === 8) { s.out[t] = true; s.log.push('🎀 ' + s.names[t] + ' 님의 공주가 버려져 탈락!'); return; }
      if (s.deck.length) { s.hands[t] = [s.deck.pop()]; s.log.push('🔄 ' + s.names[t] + ' 님이 새 카드를 뽑았어요.'); }
      else { s.out[t] = true; s.log.push('🃏 덱이 비어 ' + s.names[t] + ' 님이 탈락했어요.'); }
    }
    function endRoundByCompare(s) {
      var alive = aliveSeats(s);
      if (!alive.length) { endRound(s, [0], '모두 탈락 — 이번 라운드는 무효!'); return; }
      var mx = -1;
      alive.forEach(function (i) { mx = Math.max(mx, s.hands[i][0]); });
      var winners = alive.filter(function (i) { return s.hands[i][0] === mx; });
      endRound(s, winners, '덱이 바닥나 가장 높은 카드(' + mx + '번)를 가진 사람이 승리!');
    }
    function endRound(s, winners, reason) {
      s.roundResult = { winners: winners.slice(), reason: reason, round: s.round };
      winners.forEach(function (w) { s.tokens[w]++; });
      var reached = [];
      for (var i = 0; i < s.n; i++) if (s.tokens[i] >= s.goal) reached.push(i);
      if (reached.length) {
        s.phase = 'result'; s.over = true;
        s.result = { winners: reached, tokens: s.tokens.slice() };
        return;
      }
      s.phase = 'roundEnd';
      s.nextStarter = winners.length ? winners[0] : 0;
    }
    function validTargets(s, seat, allowSelf) {
      var out = [];
      for (var i = 0; i < s.n; i++) {
        if (!allowSelf && i === seat) continue;
        if (!isAlive(s, i)) continue;
        if (s.protected[i]) continue;
        out.push(i);
      }
      return out;
    }
    function checkTarget(s, seat, target) {
      if (!(target >= 0 && target < s.n)) return '대상을 골라 주세요.';
      if (target === seat) return '본인은 대상으로 고를 수 없어요.';
      if (!isAlive(s, target)) return '탈락한 사람은 대상이 될 수 없어요.';
      if (s.protected[target]) return s.names[target] + ' 님은 시녀에게 보호받고 있어요!';
      return '';
    }
    function validatePlay(st, seat, card, target, guess) {
      if (st.over || st.phase !== 'play') return '지금은 카드를 낼 수 없어요.';
      if (st.turn !== seat) return '내 차례가 아니에요.';
      var hand = st.hands[seat] || [];
      if (hand.length < 2) return '아직 카드를 뽑지 않았어요.';
      if (hand.indexOf(card) < 0) return '손에 없는 카드예요.';
      if (hand.indexOf(7) >= 0 && hand.indexOf(8) >= 0 && card !== 7) return '공주와 함께 들고 있으면 백작부인을 내야 해요!';
      if (!infoOf(card)) return '없는 카드예요.';
      if (card === 1 || card === 2 || card === 3 || card === 6 || card === 9) {
        if (target === -1) {
          if (validTargets(st, seat, false).length) return '대상을 골라 주세요.';
          if (card === 1 && !(guess >= 2 && guess <= 8)) return '경비병은 2~8 중 하나를 추측해야 해요.';
          return '';
        }
        var err = checkTarget(st, seat, target);
        if (err) return err;
        if (card === 1 && !(guess >= 2 && guess <= 8)) return '경비병은 2~8 중 하나를 추측해야 해요.';
      } else if (card === 5) {
        if (target !== -1 && target !== seat) {
          var err5 = checkTarget(st, seat, target);
          if (err5) return err5;
        } else if (target === -1) {
          if (validTargets(st, seat, false).length) return '대상을 골라 주세요.';
          return '';
        }
      }
      return '';
    }
    function dispatch(st, act, rnd) {
      var s = clone(st);
      if (s.log && s.log.length > 60) s.log = s.log.slice(-60);
      if (s.over || s.phase === 'result') return s;
      s.notice = '';
      if (act.type === 'clearPeek') {
        if (s.lastPeek && s.lastPeek.forSeat === act.seat) s.lastPeek = null;
        return s;
      }
      if (act.type === 'nextRound') {
        if (s.phase !== 'roundEnd') return s;
        s.round++;
        s.starter = s.nextStarter != null ? s.nextStarter : 0;
        setupRound(s, rnd || Math.random);
        return s;
      }
      if (act.type === 'play') {
        var seat = act.seat, card = act.card, target = act.target, guess = act.guess;
        var err = validatePlay(s, seat, card, target, guess);
        if (err) return s;
        var hand = s.hands[seat];
        hand.splice(hand.indexOf(card), 1);
        s.lastPeek = null;
        s.lastAction = { actor: seat, card: card, target: target, guess: guess };
        s.log.push(CARD_INFO[card].emoji + ' ' + s.names[seat] + ' 님이 [' + CARD_INFO[card].name + '] 카드를 냈어요.');
        if (card === 1) {
          if (target === -1) s.log.push('💂 아무도 지목할 수 없어 효과가 없었어요.');
          else if (s.hands[target][0] === guess) eliminate(s, target);
          else s.log.push('❌ ' + s.names[target] + ' 님은 ' + guess + '번이 아니었어요!');
        } else if (card === 2) {
          if (target >= 0) s.lastPeek = { forSeat: seat, target: target, rank: s.hands[target][0], card: 2 };
        } else if (card === 3) {
          if (target >= 0) {
            var myRank = s.hands[seat][0], tRank = s.hands[target][0];
            if (tRank < myRank) eliminate(s, target);
            else if (myRank < tRank) eliminate(s, seat);
            else s.log.push('🤝 비겼어요 — 아무 일도 없었어요.');
          }
        } else if (card === 4) {
          s.protected[seat] = true;
          s.log.push('🙇 ' + s.names[seat] + ' 님이 시녀에게 보호를 부탁했어요.');
        } else if (card === 5) {
          if (target >= 0) discardAndRedraw(s, target);
        } else if (card === 6) {
          if (target >= 0) {
            if (!s.hands[seat].length || !s.hands[target].length) { /* one side was eliminated (baron etc.) — skip */ }
            else {
              var tmp = s.hands[seat][0]; s.hands[seat][0] = s.hands[target][0]; s.hands[target][0] = tmp;
              s.log.push('👑 ' + s.names[seat] + ' 님과 ' + s.names[target] + ' 님이 손패를 맞바꿨어요.');
            }
          }
        } else if (card === 8) {
          eliminate(s, seat);
        } else if (card === 9) {
          if (target >= 0) {
            s.lastPeek = { forSeat: seat, target: target, rank: s.hands[target][0], card: 9 };
            discardAndRedraw(s, target);
          }
        }
        var alive = aliveSeats(s);
        if (alive.length <= 1) {
          endRound(s, alive.length ? alive : [seat], (alive.length ? s.names[alive[0]] + ' 님이 ' : '') + '마지막까지 살아남아 라운드 승리!');
          return s;
        }
        s.turn = nextAlive(s, seat);
        beginTurn(s);
        return s;
      }
      return s;
    }
    function botAction(st, seat) {
      var s = st;
      if (s.over || s.phase !== 'play') return null;
      if (seat == null) seat = s.turn;
      if (seat !== s.turn) return null;
      var hand = (s.hands[seat] || []).slice();
      if (hand.length < 2) return null;
      var vt = validTargets(s, seat, false);
      var pick = null, best = -1e9;
      for (var k = 0; k < hand.length; k++) {
        var c = hand[k], other = hand[1 - k];
        if (c === 7 && hand.indexOf(8) >= 0) { pick = { card: 7 }; break; }
        var needsTarget = [1, 2, 3, 6, 9].indexOf(c) >= 0;
        if (needsTarget && !vt.length) continue;
        var sc = 0;
        if (c === 0) sc = 30;
        else if (c === 1) sc = 74;
        else if (c === 2) sc = 55;
        else if (c === 3) sc = other >= 5 ? 92 : 16;
        else if (c === 4) sc = 48;
        else if (c === 5) sc = other === 8 ? 2 : 36;
        else if (c === 6) sc = other <= 3 ? 64 : 12;
        else if (c === 7) sc = 26;
        else if (c === 8) sc = 1;
        else if (c === 9) sc = 50;
        sc += Math.random() * 4;
        if (sc > best) { best = sc; pick = { card: c }; }
      }
      if (!pick) {
        // no valid target for targeted cards → fizzle the least bad one (or 5 self / 4 / 7 / 8)
        for (k = 0; k < hand.length; k++) {
          var cc = hand[k];
          if ([1, 2, 3, 6, 9].indexOf(cc) >= 0) { pick = { card: cc }; break; }
        }
        if (!pick) pick = { card: hand[hand.length - 1] };
      }
      var card = pick.card;
      var out = { type: 'play', seat: seat, card: card, target: -1, guess: -1 };
      var otherCard = hand[0] === card ? hand[1] : hand[0];
      if ([1, 2, 3, 6, 9].indexOf(card) >= 0) {
        if (!vt.length) out.target = -1;
        else out.target = vt[Math.floor(Math.random() * vt.length)];
        if (card === 1) {
          if (out.target >= 0) {
            var guesses = [];
            for (var g = 2; g <= 8; g++) if (g !== otherCard) guesses.push(g);
            var gw = guesses.map(function (g2) { return g2 <= 4 ? 3 : g2 <= 6 ? 2 : 1; });
            var tot = 0; gw.forEach(function (w) { tot += w; });
            var rv = Math.random() * tot, acc = 0, gsel = guesses[0];
            for (var gi = 0; gi < guesses.length; gi++) { acc += gw[gi]; if (rv <= acc) { gsel = guesses[gi]; break; } }
            out.guess = gsel;
          } else out.guess = 2;
        }
      } else if (card === 5) {
        if (vt.length && Math.random() < 0.7) out.target = vt[Math.floor(Math.random() * vt.length)];
        else out.target = seat;
      }
      if (validatePlay(s, seat, out.card, out.target, out.guess)) return null;
      return out;
    }
    function projectLetter(s, state, seat) {
      var reveal = state.phase === 'roundEnd' || state.phase === 'result';
      s.deck = []; s.deckCount = state.deck.length; s.hidden = null;
      s.handCounts = state.hands.map(function (h) { return h.length; });
      s.myHand = (seat >= 0 && seat < state.n) ? state.hands[seat].slice() : [];
      s.hands = state.hands.map(function (h, i) { return (reveal || i === seat) ? h.slice() : []; });
      if (state.lastPeek && state.lastPeek.forSeat !== seat) s.lastPeek = null;
      return s;
    }
    return {
      CARD_INFO: CARD_INFO, infoOf: infoOf, validatePlay: validatePlay,
      createState: createState, dispatch: dispatch, botAction: botAction, projectForPlayer: projectLetter
    };
  })();

  /* =====================================================================
     12. 숫자 6줄 (Sixline) — 1~10인 (1인 → AI 봇 3명 자동 합류 4인전) · 6 Nimmt!
     ===================================================================== */
  var Sixline = (function () {
    function penaltyOf(v) { if (v % 11 === 0) return 5; if (v % 10 === 0) return 3; if (v % 10 === 5) return 2; return 1; }
    function rowPenalty(row) { var t = 0; for (var i = 0; i < row.length; i++) t += penaltyOf(row[i]); return t; }
    function createState(cfg, rnd) {
      cfg = cfg || {};
      var r = rnd || Math.random;
      var plan = seatPlan(cfg, 10, 4);
      var n = plan.n;
      var sxMode = cfg.gameMode === 'speed' ? 'speed' : 'classic';
      var sxHand = sxMode === 'speed' ? 6 : 10;
      var st = {
        n: n, humanCount: plan.humanCount, names: plan.names, bots: plan.bots, gameMode: sxMode, handSize: sxHand,
        round: 1, maxRounds: Number(cfg.maxRounds) || (sxMode === 'speed' ? 5 : 10),
        rows: [], hands: [], picked: [], revealPicks: null,
        totals: new Array(n).fill(0), roundScores: new Array(n).fill(0),
        deck: [], deckCount: 0, resolveQueue: [], pickRow: null, lastRound: null, log: [],
        phase: 'choose', result: null, over: false, winners: null
      };
      setupRound(st, r);
      return st;
    }
    function setupRound(s, r) {
      var deck = [];
      for (var i = 1; i <= 104; i++) deck.push(i);
      deck = shuffle(deck, r || Math.random);
      s.rows = [[deck.pop()], [deck.pop()], [deck.pop()], [deck.pop()]];
      s.hands = [];
      var hs = s.handSize || 10;
      for (var p = 0; p < s.n; p++) {
        var h = [];
        for (var k = 0; k < hs; k++) h.push(deck.pop());
        s.hands[p] = h.sort(function (a, b) { return a - b; });
      }
      s.deck = []; s.deckCount = deck.length;
      s.picked = new Array(s.n).fill(null);
      s.revealPicks = null; s.resolveQueue = []; s.pickRow = null;
      s.roundScores = new Array(s.n).fill(0);
      s.phase = 'choose';
      s.log.push('🔢 라운드 ' + s.round + '/' + s.maxRounds + ' 시작 — 카드를 1장씩 비밀리에 고르세요.');
    }
    function continueResolve(s) {
      while (s.resolveQueue.length) {
        var it = s.resolveQueue.shift();
        var best = -1, bestEnd = -1;
        for (var r = 0; r < 4; r++) {
          var end = s.rows[r][s.rows[r].length - 1];
          if (end < it.card && end > bestEnd) { bestEnd = end; best = r; }
        }
        if (best < 0) { s.pickRow = { seat: it.seat, card: it.card }; s.phase = 'pickRow'; return; }
        if (s.rows[best].length === 5) {
          var gain = rowPenalty(s.rows[best]);
          s.roundScores[it.seat] += gain; s.totals[it.seat] += gain;
          s.log.push('💥 ' + s.names[it.seat] + ' 님의 ' + it.card + ' → 6번째 칸! ' + (best + 1) + '번째 줄 [' + s.rows[best].join(', ') + ']을(를) 먹어 벌점 +' + gain);
          s.rows[best] = [it.card];
        } else {
          s.rows[best].push(it.card);
        }
      }
      s.lastRound = { picks: s.revealPicks ? s.revealPicks.slice() : [], gains: s.roundScores.slice(), round: s.round };
      if (s.hands.some(function (h) { return h.length > 0; })) {
        // 다음 트릭: 모두 다시 1장씩 비밀 선택
        s.picked = new Array(s.n).fill(null);
        s.revealPicks = null;
        s.phase = 'choose';
        return;
      }
      if (s.round >= s.maxRounds) {
        s.phase = 'result'; s.over = true;
        var min = Math.min.apply(null, s.totals), winners = [];
        for (var i = 0; i < s.n; i++) if (s.totals[i] === min) winners.push(i);
        s.winners = winners;
        s.result = { winners: winners, totals: s.totals.slice(), min: min };
      } else {
        s.phase = 'roundEnd';
      }
    }
    function dispatch(st, act, rnd) {
      var s = clone(st);
      if (s.log && s.log.length > 60) s.log = s.log.slice(-60);
      if (s.over || s.phase === 'result') return s;
      if (act.type === 'choose') {
        if (s.phase !== 'choose') return s;
        var seat = act.seat, card = act.card;
        if (!(seat >= 0 && seat < s.n) || s.picked[seat] != null) return s;
        var ci = s.hands[seat].indexOf(card);
        if (ci < 0) return s;
        s.hands[seat].splice(ci, 1);
        s.picked[seat] = card;
        if (s.picked.every(function (v) { return v != null; })) {
          s.revealPicks = s.picked.slice();
          s.resolveQueue = [];
          for (var i = 0; i < s.n; i++) s.resolveQueue.push({ seat: i, card: s.picked[i] });
          s.resolveQueue.sort(function (a, b) { return a.card - b.card; });
          s.phase = 'reveal';
          continueResolve(s);
        }
        return s;
      }
      if (act.type === 'pickRow') {
        if (s.phase !== 'pickRow' || !s.pickRow || act.seat !== s.pickRow.seat) return s;
        var r = act.row;
        if (!(r >= 0 && r < 4)) return s;
        var gain = rowPenalty(s.rows[r]);
        s.roundScores[act.seat] += gain; s.totals[act.seat] += gain;
        s.log.push('🐮 ' + s.names[act.seat] + ' 님이 ' + (r + 1) + '번째 줄 [' + s.rows[r].join(', ') + ']을(를) 가져가 벌점 +' + gain);
        s.rows[r] = [s.pickRow.card];
        s.pickRow = null; s.phase = 'reveal';
        continueResolve(s);
        return s;
      }
      if (act.type === 'nextRound') {
        if (s.phase !== 'roundEnd') return s;
        s.round++;
        setupRound(s, rnd || Math.random);
        return s;
      }
      return s;
    }
    function botAction(st, seat) {
      var s = st;
      if (s.over || s.phase === 'result') return null;
      if (s.phase === 'pickRow' && s.pickRow) {
        if (seat == null) seat = s.pickRow.seat;
        if (seat !== s.pickRow.seat) return null;
        var bi = 0, bp = 1e9;
        for (var r = 0; r < 4; r++) { var pen = rowPenalty(s.rows[r]); if (pen < bp) { bp = pen; bi = r; } }
        return { type: 'pickRow', seat: seat, row: bi };
      }
      if (s.phase !== 'choose') return null;
      if (seat == null) {
        for (var q = 0; q < s.n; q++) if (s.bots[q] && s.picked[q] == null) { seat = q; break; }
      }
      if (seat == null || s.picked[seat] != null) return null;
      var hand = s.hands[seat], best = null, bestRisk = 1e9;
      for (var i = 0; i < hand.length; i++) {
        var c = hand[i], row = -1, end = -1;
        for (var r2 = 0; r2 < 4; r2++) {
          var e = s.rows[r2][s.rows[r2].length - 1];
          if (e < c && e > end) { end = e; row = r2; }
        }
        var risk;
        if (row < 0) {
          var minPen = 1e9;
          for (var r3 = 0; r3 < 4; r3++) minPen = Math.min(minPen, rowPenalty(s.rows[r3]));
          risk = minPen * 10 + 60;
        } else if (s.rows[row].length === 5) {
          risk = rowPenalty(s.rows[row]) * 10;
        } else {
          risk = (c - end) * 0.4;
          if (s.rows[row].length === 4) risk += penaltyOf(c) * 1.5 + 2;
        }
        risk += Math.random() * 0.01;
        if (risk < bestRisk) { bestRisk = risk; best = c; }
      }
      return { type: 'choose', seat: seat, card: best };
    }
    function projectSixline(s, state, seat) {
      s.handCounts = state.hands.map(function (h) { return h.length; });
      s.hands = state.hands.map(function (h, i) { return i === seat ? h.slice() : []; });
      if (state.phase === 'choose') {
        s.picked = state.picked.map(function (v, i) { return i === seat ? v : null; });
        s.revealPicks = null;
      } else {
        s.picked = state.revealPicks ? state.revealPicks.slice() : state.picked.slice();
      }
      s.resolveQueue = [];
      return s;
    }
    return {
      penaltyOf: penaltyOf, rowPenalty: rowPenalty,
      createState: createState, dispatch: dispatch, botAction: botAction, projectForPlayer: projectSixline
    };
  })();

  /* =====================================================================
     13. 컵케이크 타임! (Muffin) — 1~10인 (1인 → AI 봇 3명 자동 합류 4인전)
         Muffin Time 메커니즘 · 행동(파랑 16) / 함정(빨강 12) / 반격(노랑 10)
         승리: 자기 턴 시작에 정확히 10장 → "컵케이크 타임!" 선언 → 다음
         자기 턴 시작까지 10장 유지 → 우승!
     ===================================================================== */
  var Muffin = (function () {
    var CARD_DEFS = [
      /* ---- 행동 (파랑, 16) ---- */
      { id: 0, type: 'action', name: '간식 두 봉지', emoji: '🍪', fx: 'draw', n: 2, text: '카드 2장을 뽑아요.' },
      { id: 1, type: 'action', name: '디저트 폭식', emoji: '🍰', fx: 'draw', n: 3, text: '카드 3장을 뽑아요!' },
      { id: 2, type: 'action', name: '한 입만', emoji: '🍬', fx: 'draw', n: 1, text: '카드 1장을 뽑아요.' },
      { id: 3, type: 'action', name: '컵케이크 훔쳐 먹기', emoji: '🧁', fx: 'discard', n: 1, target: true, text: '지정한 상대의 손패 1장을 버려요.' },
      { id: 4, type: 'action', name: '배고픈 친구 둘', emoji: '🍽️', fx: 'discard', n: 2, target: true, text: '지정한 상대의 손패 2장을 버려요.' },
      { id: 5, type: 'action', name: '접시 몰래 빼돌리기', emoji: '🥄', fx: 'steal', n: 1, target: true, text: '지정한 상대의 손패 1장을 뺏어요.' },
      { id: 6, type: 'action', name: '디저트 접시째 가져오기', emoji: '🎂', fx: 'steal', n: 2, target: true, text: '지정한 상대의 손패 2장을 뺏어요.' },
      { id: 7, type: 'action', name: '왼쪽으로 한 바퀴', emoji: '⬅️', fx: 'passAll', dir: 1, text: '모든 플레이어가 손패 1장을 왼쪽 사람에게 넘겨요.' },
      { id: 8, type: 'action', name: '오른쪽으로 한 바퀴', emoji: '➡️', fx: 'passAll', dir: -1, text: '모든 플레이어가 손패 1장을 오른쪽 사람에게 넘겨요.' },
      { id: 9, type: 'action', name: '함정 수거함', emoji: '🧹', fx: 'removeTrap', n: 1, target: true, text: '지정한 상대의 함정 1개를 제거해요.' },
      { id: 10, type: 'action', name: '덱 구경 다녀오기', emoji: '🔁', fx: 'exchange', n: 2, text: '덱에서 2장 뽑고, 손패 2장을 덱으로 돌려보내요.' },
      { id: 11, type: 'action', name: '주머니에 넣고 한 개 흘리기', emoji: '🧺', fx: 'drawDiscard', n: 2, d: 1, text: '카드 2장을 뽑고, 손패 1장을 버려요.' },
      { id: 12, type: 'action', name: '배 터질 뻔했어', emoji: '🤢', fx: 'drawDiscard', n: 3, d: 1, text: '카드 3장을 뽑고, 손패 1장을 버려요.' },
      { id: 13, type: 'action', name: '뺏고 내 것도 챙기기', emoji: '🍮', fx: 'stealDraw', n: 1, d: 1, target: true, text: '지정한 상대의 손패 1장을 뺏고, 카드 1장을 뽑아요.' },
      { id: 14, type: 'action', name: '버리고 두 장 더!', emoji: '🎉', fx: 'discardDraw', n: 1, d: 2, target: true, text: '지정한 상대의 손패 1장을 버리고, 나는 카드 2장을 뽑아요.' },
      { id: 15, type: 'action', name: '다 같이 한 입씩', emoji: '🍻', fx: 'allDiscard', n: 1, text: '모든 플레이어(나 포함)가 손패 1장을 버려요.' },
      /* ---- 함정 (빨강, 12) ---- */
      { id: 16, type: 'trap', cond: 'draw', name: '냉장고 문 열림', emoji: '🚪', fx: 'tDrawSelf', n: 1, text: '누군가 카드를 뽑을 때 → 나도 1장 뽑아요.' },
      { id: 17, type: 'trap', cond: 'draw', name: '미끄러운 바닥', emoji: '🧊', fx: 'tHarmDiscard', n: 1, text: '누군가 카드를 뽑을 때 → 그 사람 손패 1장을 버려요.' },
      { id: 18, type: 'trap', cond: 'draw', name: '빤짝이 손', emoji: '✋', fx: 'tHarmSteal', n: 1, text: '누군가 카드를 뽑을 때 → 그 사람 손패 1장을 뺏어요.' },
      { id: 19, type: 'trap', cond: 'targetMe', name: '충격 고무 함정', emoji: '🧽', fx: 'tHarmDiscard', n: 2, text: '누군가 나에게 행동 카드를 쓸 때 → 그 사람 손패 2장을 버려요.' },
      { id: 20, type: 'trap', cond: 'targetMe', name: '도둑 고양이', emoji: '🐈', fx: 'tHarmSteal', n: 1, text: '누군가 나에게 행동 카드를 쓸 때 → 그 사람 손패 1장을 뺏어요.' },
      { id: 21, type: 'trap', cond: 'targetMe', name: '비상 간식', emoji: '🍫', fx: 'tDrawSelf', n: 2, text: '누군가 나에게 행동 카드를 쓸 때 → 나는 2장 뽑아요.' },
      { id: 22, type: 'trap', cond: 'declare', name: '축하 물폭탄', emoji: '💦', fx: 'tHarmDiscard', n: 1, text: '누군가 10장을 선언할 때 → 그 사람 손패 1장을 버려요.' },
      { id: 23, type: 'trap', cond: 'declare', name: '이중 물폭탄', emoji: '🌊', fx: 'tHarmDiscard', n: 2, text: '누군가 10장을 선언할 때 → 그 사람 손패 2장을 버려요.' },
      { id: 24, type: 'trap', cond: 'declare', name: '케이크 세금', emoji: '💰', fx: 'tHarmSteal', n: 1, text: '누군가 10장을 선언할 때 → 그 사람 손패 1장을 뺏어요.' },
      { id: 25, type: 'trap', cond: 'declare', name: '케이크 몰수', emoji: '🚚', fx: 'tHarmSteal', n: 2, text: '누군가 10장을 선언할 때 → 그 사람 손패 2장을 뺏어요.' },
      { id: 26, type: 'trap', cond: 'discard', name: '흘린 부스러기 줍기', emoji: '🥐', fx: 'tDrawSelf', n: 1, text: '누군가 카드를 버릴 때 → 나는 1장 뽑아요.' },
      { id: 27, type: 'trap', cond: 'discard', name: '민폐 확산', emoji: '🦠', fx: 'tHarmDiscard', n: 1, text: '누군가 카드를 버릴 때 → 그 사람 손패 1장을 더 버려요.' },
      /* ---- 반격 (노랑, 10) ---- */
      { id: 28, type: 'counter', name: '잠깐만!', emoji: '🛑', fx: 'cancel', text: '취소 — 이 효과를 통째로 무효화해요.' },
      { id: 29, type: 'counter', name: '그건 내 컵케이크야!', emoji: '🧁', fx: 'cancel', text: '취소 — 이 효과를 통째로 무효화해요.' },
      { id: 30, type: 'counter', name: '함정 카드 아니야!', emoji: '🃏', fx: 'cancel', text: '취소 — 이 효과를 통째로 무효화해요.' },
      { id: 31, type: 'counter', name: '보이지 않아요~', emoji: '🙈', fx: 'cancel', text: '취소 — 이 효과를 통째로 무효화해요.' },
      { id: 32, type: 'counter', name: '너나 먹어!', emoji: '🍽️', fx: 'reflect', text: '반사 — 이 효과를 건 사람에게 되돌려요.' },
      { id: 33, type: 'counter', name: '방향 잘못 들었어', emoji: '↩️', fx: 'reflect', text: '반사 — 이 효과를 건 사람에게 되돌려요.' },
      { id: 34, type: 'counter', name: '되돌려 드립니다', emoji: '📮', fx: 'reflect', text: '반사 — 이 효과를 건 사람에게 되돌려요.' },
      { id: 35, type: 'counter', name: '난 모르는 척 할게', emoji: '😶', fx: 'draw2', text: '취소 + 나는 2장 뽑아요.' },
      { id: 36, type: 'counter', name: '일단 먹고 생각해', emoji: '🤔', fx: 'draw2', text: '취소 + 나는 2장 뽑아요.' },
      { id: 37, type: 'counter', name: '두 장만 더!', emoji: '✌️', fx: 'draw2', text: '취소 + 나는 2장 뽑아요.' }
    ];
    var DECK_SIZE = CARD_DEFS.length; // 38
    var TYPE_LABEL = { action: '행동', trap: '함정', counter: '반격' };
    var CONDS = {
      draw: '누군가 카드를 뽑을 때',
      targetMe: '누군가 나에게 행동 카드를 쓸 때',
      declare: '누군가 10장을 선언할 때',
      discard: '누군가 카드를 버릴 때'
    };
    function defOf(cardId) { return CARD_DEFS[((cardId % DECK_SIZE) + DECK_SIZE) % DECK_SIZE]; }
    function createState(cfg, rnd) {
      cfg = cfg || {};
      var r = rnd || Math.random;
      var plan = seatPlan(cfg, 10, 4);
      var n = plan.n;
      var copies = n >= 5 ? 2 : 1; // 5~10인은 덱 2벌 자동 확장
      var deck = [];
      for (var c = 0; c < copies; c++) for (var i = 0; i < DECK_SIZE; i++) deck.push(c * DECK_SIZE + i);
      deck = shuffle(deck, r);
      var hands = [], traps = [];
      for (var p = 0; p < n; p++) {
        var h = [];
        for (var k = 0; k < 3; k++) h.push(deck.pop());
        hands.push(h); traps.push([]);
      }
      var mfMode = cfg.gameMode === 'speed' ? 'speed' : 'classic';
      var st = {
        n: n, humanCount: plan.humanCount, names: plan.names, bots: plan.bots, gameMode: mfMode,
        declareN: mfMode === 'speed' ? 7 : 10,
        deck: deck, discard: [], hands: hands, traps: traps,
        declared: new Array(n).fill(false),
        turn: 0, phase: 'play', actionDone: false, trapPlaced: false,
        queue: [], response: null, afterQueue: null,
        lastEvent: null, log: [], winner: -1, result: null, over: false
      };
      beginTurn(st, 0);
      return st;
    }
    function drawOne(s, seat) {
      if (!s.deck.length) {
        if (!s.discard.length) return null;
        s.deck = shuffle(s.discard, Math.random); s.discard = [];
      }
      var c = s.deck.pop();
      s.hands[seat].push(c);
      return c;
    }
    function hasCounter(s, seat) {
      var h = s.hands[seat] || [];
      for (var i = 0; i < h.length; i++) if (defOf(h[i]).type === 'counter') return true;
      return false;
    }
    function updateDeclared(s) {
      var dn = s.declareN || 10;
      for (var i = 0; i < s.n; i++) if (s.declared[i] && s.hands[i].length !== dn) s.declared[i] = false;
    }
    function removeRandCards(s, seat, n) {
      var removed = [];
      for (var i = 0; i < n && s.hands[seat].length; i++) {
        var idx = Math.floor(Math.random() * s.hands[seat].length);
        var c = s.hands[seat].splice(idx, 1)[0];
        removed.push(c); s.discard.push(c);
      }
      return removed;
    }
    function triggerTraps(s, cond, ctx) {
      // 이벤트당 최대 1개의 함정만 발동(템포 보호) — 함정이 함정을 다시 부르지 않는다
      for (var k = 0; k < s.n; k++) {
        var owner = ((ctx.player + k) % s.n + s.n) % s.n;
        if (cond === 'targetMe') { if (owner !== ctx.player) continue; }
        else if (owner === ctx.player) continue;
        var tr = s.traps[owner];
        if (!tr.length) continue;
        var firedIdx = -1;
        for (var i = 0; i < tr.length; i++) if (defOf(tr[i]).cond === cond) { firedIdx = i; break; }
        if (firedIdx < 0) continue;
        var cardId = tr.splice(firedIdx, 1)[0];
        var d = defOf(cardId);
        s.discard.push(cardId);
        s.log.push('🪤 ' + s.names[owner] + ' 님의 함정 [' + d.name + '] 발동!');
        s.lastEvent = { type: 'trap', owner: owner, cond: cond, card: d.name };
        var harmTarget = (cond === 'targetMe' && ctx.actor != null) ? ctx.actor : ctx.player;
        if (d.fx === 'tDrawSelf') s.queue.push({ kind: 'draw', target: owner, n: d.n, triggerTraps: false, by: 'trap' });
        else if (d.fx === 'tHarmDiscard') s.queue.push({ kind: 'harm', fx: 'discard', n: d.n, target: harmTarget, source: owner, triggerTraps: false });
        else if (d.fx === 'tHarmSteal') s.queue.push({ kind: 'harm', fx: 'steal', n: d.n, target: harmTarget, source: owner, triggerTraps: false });
        break;
      }
    }
    function applyHarm(s, t) {
      if (!(t.target >= 0 && t.target < s.n)) return;
      if (t.fx === 'discard') {
        var rm = removeRandCards(s, t.target, t.n);
        if (rm.length) s.log.push('🗑️ ' + s.names[t.target] + ' 님이 손패 ' + rm.length + '장을 버렸어요.');
        updateDeclared(s);
        if (t.triggerTraps) triggerTraps(s, 'discard', { player: t.target });
      } else if (t.fx === 'steal') {
        var got = 0;
        for (var i = 0; i < t.n && s.hands[t.target].length; i++) {
          var idx = Math.floor(Math.random() * s.hands[t.target].length);
          var c = s.hands[t.target].splice(idx, 1)[0];
          s.hands[t.source].push(c); got++;
        }
        if (got) s.log.push('🥄 ' + s.names[t.source] + ' 님이 ' + s.names[t.target] + '에게서 카드 ' + got + '장을 뺏었어요.');
        updateDeclared(s);
      }
    }
    function applyTask(s, t) {
      if (t.kind === 'draw') {
        var cnt = 0;
        for (var i = 0; i < t.n; i++) { if (drawOne(s, t.target) == null) break; cnt++; }
        if (cnt) s.log.push('🃏 ' + s.names[t.target] + ' 님이 카드 ' + cnt + '장을 뽑았어요.');
        if (!cnt && deckEmpty(s)) { winByFullest(s); return; }
        if (t.triggerTraps) triggerTraps(s, 'draw', { player: t.target });
      } else if (t.kind === 'exchange') {
        var drawn = 0;
        for (var k = 0; k < t.n; k++) { if (drawOne(s, t.target) == null) break; drawn++; }
        for (var j = 0; j < drawn; j++) {
          var h = s.hands[t.target];
          if (!h.length) break;
          var idx = Math.floor(Math.random() * h.length);
          s.deck.push(h.splice(idx, 1)[0]);
        }
        s.deck = shuffle(s.deck, Math.random);
        s.log.push('🔁 ' + s.names[t.target] + ' 님이 덱에서 ' + drawn + '장을 바꿨어요.');
      } else if (t.kind === 'selfDiscard') {
        var rm = removeRandCards(s, t.target, t.n);
        if (rm.length) s.log.push('🗑️ ' + s.names[t.target] + ' 님이 손패 ' + rm.length + '장을 버렸어요.');
        updateDeclared(s);
        if (t.triggerTraps) triggerTraps(s, 'discard', { player: t.target });
      } else if (t.kind === 'passAll') {
        var pass = [];
        for (var p = 0; p < s.n; p++) {
          var hp = s.hands[p];
          if (!hp.length) { pass.push(null); continue; }
          var pi = Math.floor(Math.random() * hp.length);
          pass.push(hp.splice(pi, 1)[0]);
        }
        for (p = 0; p < s.n; p++) {
          if (pass[p] == null) continue;
          var to = ((p + t.dir) % s.n + s.n) % s.n;
          s.hands[to].push(pass[p]);
        }
        s.log.push(t.dir > 0 ? '⬅️ 모두 손패 1장을 왼쪽으로 넘겼어요.' : '➡️ 모두 손패 1장을 오른쪽으로 넘겼어요.');
        updateDeclared(s);
      } else if (t.kind === 'removeTrap') {
        var tr = s.traps[t.target];
        if (tr.length) {
          var ri = Math.floor(Math.random() * tr.length);
          s.discard.push(tr.splice(ri, 1)[0]);
          s.log.push('🧹 ' + s.names[t.target] + ' 님의 함정 1개를 치웠어요.');
        }
      }
    }
    function finishQueue(s) {
      if (s.over) return;
      var after = s.afterQueue;
      s.afterQueue = null;
      if (after === 'nextTurn') { endTurn(s); return; }
      s.phase = 'play';
    }
    function pump(s) {
      var guard = 0;
      while (guard++ < 400) {
        if (s.over) return;
        if (s.response) return;
        if (!s.queue.length) break;
        var t = s.queue.shift();
        if (t.kind === 'harm') {
          if (t.target !== t.source && hasCounter(s, t.target)) {
            s.response = { target: t.target, source: t.source, task: t };
            s.phase = 'response';
            return;
          }
          applyHarm(s, t);
          continue;
        }
        applyTask(s, t);
      }
      finishQueue(s);
    }
    function win(s, seat) {
      s.phase = 'result'; s.over = true; s.winner = seat;
      s.result = { winner: seat, reason: s.names[seat] + ' 님이 ' + (s.declareN || 10) + '장을 지켜내고 컵케이크 타임에 성공했어요! 🧁' };
      s.log.push('🏆 ' + s.names[seat] + ' 님 우승!');
    }
    function deckEmpty(s) { return !s.deck.length && !s.discard.length; }
    function winByFullest(s) {
      var mx = -1, winners = [];
      for (var i = 0; i < s.n; i++) {
        var c = s.hands[i].length;
        if (c > mx) { mx = c; winners = [i]; }
        else if (c === mx) winners.push(i);
      }
      s.phase = 'result'; s.over = true; s.winner = winners[0];
      s.result = {
        winner: winners[0], winners: winners,
        reason: '덱이 완전히 바닥났어요! 손패가 가장 많은 ' + s.names[winners[0]] + ' 님(' + mx + '장)이 배부른 승자!'
      };
      s.log.push('🏁 덱 바닥 — 손패 최다 ' + s.names[winners[0]] + ' 님 우승!');
    }
    function beginTurn(s, seat) {
      s.turn = seat; s.actionDone = false; s.trapPlaced = false;
      var dn = s.declareN || 10;
      if (s.declared[seat]) {
        if (s.hands[seat].length === dn) { win(s, seat); return; }
        s.declared[seat] = false;
      }
      s.phase = 'play';
      if (s.hands[seat].length === dn) {
        s.declared[seat] = true;
        s.lastEvent = { type: 'declare', seat: seat };
        s.log.push('🍰 ' + s.names[seat] + ' 님이 "컵케이크 타임!"을 선언했어요! 한 바퀴 버티면 우승!');
        s.queue = []; s.afterQueue = 'stay';
        triggerTraps(s, 'declare', { player: seat });
        if (s.queue.length) { pump(s); return; }
      }
      s.phase = 'play';
    }
    function endTurn(s) {
      s.actionDone = false; s.trapPlaced = false; s.queue = []; s.response = null; s.afterQueue = null;
      if (s.over) return;
      beginTurn(s, (s.turn + 1) % s.n);
    }
    function validatePlayAction(st, seat, card, target) {
      if (st.over || st.phase !== 'play') return '지금은 행동할 수 없어요.';
      if (st.turn !== seat) return '내 차례가 아니에요.';
      if (st.actionDone) return '이번 턴 행동은 이미 끝났어요.';
      var hand = st.hands[seat] || [];
      if (hand.indexOf(card) < 0) return '손에 없는 카드예요.';
      var d = defOf(card);
      if (d.type !== 'action') return '행동 카드만 사용할 수 있어요.';
      if (d.target) {
        if (!(target >= 0 && target < st.n) || target === seat) return '대상을 골라 주세요.';
        if (d.fx === 'removeTrap') { if (!st.traps[target].length) return '그 상대에게는 함정이 없어요.'; }
        else if (!st.hands[target].length) return '그 상대는 손에 카드가 없어요.';
      }
      return '';
    }
    function dispatch(st, act, rnd) {
      var s = clone(st);
      if (s.log && s.log.length > 60) s.log = s.log.slice(-60);
      if (s.over || s.phase === 'result') return s;
      if (act.type === 'placeTrap') {
        if (s.phase !== 'play' || s.turn !== act.seat || s.trapPlaced) return s;
        var hand = s.hands[act.seat], idx = hand.indexOf(act.card);
        if (idx < 0) return s;
        if (defOf(act.card).type !== 'trap') return s;
        if (s.traps[act.seat].length >= 3) return s;
        hand.splice(idx, 1);
        s.traps[act.seat].push(act.card);
        s.trapPlaced = true;
        s.log.push('🪤 ' + s.names[act.seat] + ' 님이 함정 카드를 1장 뒷면으로 설치했어요.');
        updateDeclared(s);
        return s;
      }
      if (act.type === 'pass') {
        if (s.phase !== 'play' || s.turn !== act.seat || s.actionDone) return s;
        s.actionDone = true;
        s.log.push('⏭ ' + s.names[act.seat] + ' 님이 턴을 넘겼어요.');
        endTurn(s);
        return s;
      }
      if (act.type === 'shed') {
        if (s.phase !== 'play' || s.turn !== act.seat || s.actionDone) return s;
        var hi = s.hands[act.seat].indexOf(act.card);
        if (hi < 0) return s;
        s.discard.push(s.hands[act.seat].splice(hi, 1)[0]);
        s.actionDone = true;
        s.log.push('🗑️ ' + s.names[act.seat] + ' 님이 카드 1장을 버렸어요.');
        updateDeclared(s);
        endTurn(s);
        return s;
      }
      if (act.type === 'draw') {
        if (s.phase !== 'play' || s.turn !== act.seat || s.actionDone) return s;
        s.actionDone = true;
        s.queue = [{ kind: 'draw', target: act.seat, n: 1, triggerTraps: true, by: 'base' }];
        s.afterQueue = 'nextTurn';
        pump(s);
        return s;
      }
      if (act.type === 'playAction') {
        if (validatePlayAction(s, act.seat, act.card, act.target)) return s;
        var h2 = s.hands[act.seat];
        h2.splice(h2.indexOf(act.card), 1);
        s.discard.push(act.card);
        var d = defOf(act.card);
        s.actionDone = true;
        s.lastEvent = { type: 'action', seat: act.seat, card: d.name, target: act.target };
        s.log.push('🟦 ' + s.names[act.seat] + ' 님이 [' + d.name + '] 행동 카드를 사용했어요.');
        s.queue = [];
        var tgt = act.target;
        if (d.fx === 'draw') s.queue.push({ kind: 'draw', target: act.seat, n: d.n, triggerTraps: true });
        else if (d.fx === 'discard' || d.fx === 'steal') {
          triggerTraps(s, 'targetMe', { player: tgt, actor: act.seat });
          s.queue.push({ kind: 'harm', fx: d.fx, n: d.n, target: tgt, source: act.seat, triggerTraps: true });
        } else if (d.fx === 'passAll') s.queue.push({ kind: 'passAll', dir: d.dir, source: act.seat });
        else if (d.fx === 'removeTrap') s.queue.push({ kind: 'removeTrap', target: tgt, source: act.seat });
        else if (d.fx === 'exchange') s.queue.push({ kind: 'exchange', target: act.seat, n: d.n });
        else if (d.fx === 'drawDiscard') {
          s.queue.push({ kind: 'draw', target: act.seat, n: d.n, triggerTraps: true });
          s.queue.push({ kind: 'selfDiscard', target: act.seat, n: d.d, triggerTraps: true });
        } else if (d.fx === 'stealDraw') {
          triggerTraps(s, 'targetMe', { player: tgt, actor: act.seat });
          s.queue.push({ kind: 'harm', fx: 'steal', n: d.n, target: tgt, source: act.seat, triggerTraps: true });
          s.queue.push({ kind: 'draw', target: act.seat, n: d.d, triggerTraps: true });
        } else if (d.fx === 'discardDraw') {
          triggerTraps(s, 'targetMe', { player: tgt, actor: act.seat });
          s.queue.push({ kind: 'harm', fx: 'discard', n: d.n, target: tgt, source: act.seat, triggerTraps: true });
          s.queue.push({ kind: 'draw', target: act.seat, n: d.d, triggerTraps: true });
        } else if (d.fx === 'allDiscard') {
          for (var p = 0; p < s.n; p++) {
            if (s.hands[p].length) s.queue.push({ kind: 'harm', fx: 'discard', n: d.n, target: p, source: act.seat, triggerTraps: true });
          }
        }
        s.afterQueue = 'nextTurn';
        updateDeclared(s);
        pump(s);
        return s;
      }
      if (act.type === 'respond') {
        if (s.phase !== 'response' || !s.response || s.response.target !== act.seat) return s;
        var rh = s.hands[act.seat], ri = rh.indexOf(act.card);
        if (ri < 0) return s;
        var rd = defOf(act.card);
        if (rd.type !== 'counter') return s;
        rh.splice(ri, 1); s.discard.push(act.card);
        var resp = s.response; s.response = null;
        s.lastEvent = { type: 'counter', seat: act.seat, card: rd.name, fx: rd.fx };
        s.log.push('🟨 ' + s.names[act.seat] + ' 님이 반격 [' + rd.name + '] — ' + rd.text);
        if (rd.fx === 'reflect') {
          applyHarm(s, { kind: 'harm', fx: resp.task.fx, n: resp.task.n, target: resp.source, source: act.seat, triggerTraps: false });
        } else if (rd.fx === 'draw2') {
          for (var q2 = 0; q2 < 2; q2++) drawOne(s, act.seat);
          s.log.push('🃏 ' + s.names[act.seat] + ' 님이 카드 2장을 뽑았어요.');
        }
        // 반경 카드 보충 1장 (손패 장수 유지 — 10장 선언을 지킬 수 있게)
        if (drawOne(s, act.seat) != null) s.log.push('🃏 ' + s.names[act.seat] + ' 님이 반경 카드 보충으로 1장 뽑았어요.');
        updateDeclared(s);
        s.phase = 'play';
        pump(s);
        return s;
      }
      if (act.type === 'passResponse') {
        if (s.phase !== 'response' || !s.response || s.response.target !== act.seat) return s;
        var r2 = s.response; s.response = null;
        applyHarm(s, r2.task);
        s.phase = 'play';
        pump(s);
        return s;
      }
      return s;
    }
    function optTargets(s, seat, kind) {
      var out = [];
      for (var i = 0; i < s.n; i++) {
        if (i === seat) continue;
        if (kind === 'trap') { if (s.traps[i].length) out.push(i); }
        else if (s.hands[i].length) out.push(i);
      }
      return out;
    }
    function findCard(hand, pred) {
      for (var i = 0; i < hand.length; i++) if (pred(defOf(hand[i]), hand[i])) return hand[i];
      return null;
    }
    function botAction(st, seat) {
      var s = st;
      if (s.over || s.phase === 'result') return null;
      if (s.phase === 'response' && s.response) {
        if (seat == null) seat = s.response.target;
        if (seat !== s.response.target) return null;
        var hc = s.hands[seat], best = null, bs = -1;
        for (var i = 0; i < hc.length; i++) {
          var d = defOf(hc[i]);
          if (d.type !== 'counter') continue;
          var sc0 = d.fx === 'reflect' ? 3 : d.fx === 'cancel' ? 2 : 1.5;
          if (sc0 > bs) { bs = sc0; best = hc[i]; }
        }
        if (best != null) return { type: 'respond', seat: seat, card: best };
        return { type: 'passResponse', seat: seat };
      }
      if (s.phase !== 'play') return null;
      if (seat == null) seat = s.turn;
      if (s.turn !== seat || s.actionDone) return null;
      var dn2 = s.declareN || 10;
      if (s.declared[seat] && s.hands[seat].length === dn2) return { type: 'pass', seat: seat };
      var h = s.hands[seat];
      if (!s.trapPlaced && s.traps[seat].length < 3 && h.length >= 6 && h.length <= 8) {
        var trapCard = findCard(h, function (d) { return d.type === 'trap'; });
        if (trapCard != null && Math.random() < 0.4) return { type: 'placeTrap', seat: seat, card: trapCard };
      }
      var threat = -1, tScore = -1;
      for (var q = 0; q < s.n; q++) {
        if (q === seat || !s.hands[q].length) continue;
        var sc2 = (s.declared[q] ? 100 : 0) + s.hands[q].length;
        if ((s.declared[q] || s.hands[q].length >= dn2) && sc2 > tScore) { tScore = sc2; threat = q; }
      }
      if (threat >= 0 && Math.random() < 0.6) {
        var bestH = -1, bestVal = 0;
        for (var j = 0; j < h.length; j++) {
          var dd = defOf(h[j]);
          if (dd.type === 'action' && dd.target && (dd.fx === 'discard' || dd.fx === 'steal' || dd.fx === 'discardDraw' || dd.fx === 'stealDraw')) {
            var val = dd.n + (dd.d || 0) + (dd.fx === 'steal' || dd.fx === 'stealDraw' ? 0.5 : 0);
            if (val > bestVal) { bestVal = val; bestH = h[j]; }
          }
        }
        if (bestH >= 0 && s.hands[threat].length) {
          return { type: 'playAction', seat: seat, card: bestH, target: threat };
        }
      }
      if (h.length > dn2) {
        var anyAct = findCard(h, function (d) { return d.type === 'action' && (!d.target || optTargets(s, seat, d.fx === 'removeTrap' ? 'trap' : 'cards').length > 0); });
        if (anyAct != null) {
          var da = defOf(anyAct);
          var tg = da.target ? optTargets(s, seat, da.fx === 'removeTrap' ? 'trap' : 'cards')[0] : -1;
          return { type: 'playAction', seat: seat, card: anyAct, target: tg };
        }
        if (!s.trapPlaced && s.traps[seat].length < 3) {
          var tc2 = findCard(h, function (d) { return d.type === 'trap'; });
          if (tc2 != null) return { type: 'placeTrap', seat: seat, card: tc2 };
        }
        return { type: 'shed', seat: seat, card: h[0] };
      }
      if (h.length <= 8) {
        var bestD = -1, bestN = 0;
        for (var k = 0; k < h.length; k++) {
          var db = defOf(h[k]);
          if (db.type === 'action' && (db.fx === 'draw' || db.fx === 'drawDiscard' || db.fx === 'exchange')) {
            var gain = db.fx === 'exchange' ? 0.5 : (db.n - (db.d || 0));
            if (gain > bestN && h.length + gain <= dn2) { bestN = gain; bestD = h[k]; }
          }
        }
        if (bestD >= 0) return { type: 'playAction', seat: seat, card: bestD, target: -1 };
      }
      return { type: 'draw', seat: seat };
    }
    function projectMuffin(s, state, seat) {
      var reveal = state.phase === 'result';
      s.deckCount = state.deck.length; s.deck = [];
      s.discardCount = state.discard.length;
      s.handCounts = state.hands.map(function (h) { return h.length; });
      s.trapCounts = state.traps.map(function (t) { return t.length; });
      if (reveal) return s;
      s.hands = state.hands.map(function (h, i) { return i === seat ? h.slice() : []; });
      s.traps = state.traps.map(function (t, i) { return i === seat ? t.slice() : []; });
      s.queue = [];
      return s;
    }
    return {
      CARD_DEFS: CARD_DEFS, TYPE_LABEL: TYPE_LABEL, CONDS: CONDS, defOf: defOf,
      validatePlayAction: validatePlayAction,
      createState: createState, dispatch: dispatch, botAction: botAction, projectForPlayer: projectMuffin
    };
  })();

  /* ---- export + projection dispatch ---- */
  BH.Spyfall = Spyfall;
  BH.LiarBar = LiarBar;
  BH.Court = Court;
  BH.Letter = Letter;
  BH.Sixline = Sixline;
  BH.Muffin = Muffin;

  var baseProject = BH.projectForPlayer;
  BH.projectForPlayer = function (gameKey, state, seat) {
    if (!state) return null;
    if (typeof seat !== 'number' || isNaN(seat)) seat = -1;
    if (gameKey === 'spyfall') return Spyfall.projectForPlayer(clone(state), state, seat);
    if (gameKey === 'liarbar') return LiarBar.projectForPlayer(clone(state), state, seat);
    if (gameKey === 'court') return Court.projectForPlayer(clone(state), state, seat);
    if (gameKey === 'letter') return Letter.projectForPlayer(clone(state), state, seat);
    if (gameKey === 'sixline') return Sixline.projectForPlayer(clone(state), state, seat);
    if (gameKey === 'muffin') return Muffin.projectForPlayer(clone(state), state, seat);
    return baseProject(gameKey, state, seat);
  };
  root.BH_GAMES2 = { Spyfall: Spyfall, LiarBar: LiarBar, Court: Court, Letter: Letter, Sixline: Sixline, Muffin: Muffin };
})(typeof window !== 'undefined' ? window : globalThis);
