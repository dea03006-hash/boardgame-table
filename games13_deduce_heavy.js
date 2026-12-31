/* =====================================================================
   GAMES 13 — 🕵️ 추리·흥행 대형 6종 독립 플러그인 모듈 (7차)
     1. codenames   🕵️ 시크릿 코드워드 (4~10인) — 2팀 · 5×5/4×4 단어판 · 팀장 힌트 · 암살자 즉패
     2. deception   🔎 사건파일: 단서 추리 (4~8인) — 수사반장 현장 단서 타일 · 범인 비밀 조합 · 지목 투표
     3. dixit       🎨 이야기 그림카드 (3~6인) — 96장 오리지널 카드 · 한 줄 힌트 · 익명 공개 · 투표 점수
     4. wonders7    🏛️ 고대 7대 불가사의 (3~7인) — 시대별 카드 드래프트 · 자원/과학/군사/상업/길드/불가사의
     5. tabula      🐺 보름달의 늑대 (5~10인) — 늑대인간·선지자·보디가드·마녀·사냥꾼·촌장 · 밤 행동 비밀
     6. clocktower  🕰️ 종탑의 저주 (5~10인) — 스토리텔러 AI · 마을주민/외지인/하수인/악마 · 유령 투표 1회

   전 게임 ⚡ speed / 👑 classic 2모드 · 봇 AI · 비밀 마스킹(projectForPlayer) · RTDB normalize · JSON 안전 저장 지원.

   Standalone module (parallel-safe — does NOT touch engine.js / protocol.js / app.js / index.html):
     window.BH_G13   /   Node module.exports
   Plugin contract (BH_PLUGINS 호환, 7개 필수 메서드):
     meta, modes, createState(players, setup, rng), applyAction(state, seat, action, rng),
     projectForPlayer(state, seat), normalize(state), nextBotAction(state, seat, rng),
     renderView(state, seat), onAction(state, seat, action)
   Root 가 BH_PLUGINS 를 갖고 있으면 로드 시 6종을 자동 등록한다(이미 있으면 건너뜀).

   모든 테마·문구·단어 사전·카드·불가사의·역할 이름은 오리지널 창작물이며 원작의 고유 일러스트/문구를 베끼지 않았다.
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
     1) CODENAMES — 🕵️ 시크릿 코드워드 (4~10인 · 2팀전)
        빨강 9 / 파랑 8 / 중립 7 / 암살자 1 (classic 5×5=25단어)
        빨강 6 / 파랑 5 / 중립 4 / 암살자 1 (speed 4×4=16단어)
        키카드는 양 팀 팀장(스파이마스터)에게만 공개 — projectForPlayer 완전 마스킹.
        팀장 힌트(단어+숫자) → 팀원 추리 → 암살자 즉패 / 상대턴 전환.
     ===================================================================== */
  var CN_WORDS_RAW = [
    '산', '강', '바다', '하늘', '구름', '햇살', '달빛', '별', '안개', '이슬', '서리', '눈송이', '무지개', '폭풍', '번개',
    '천둥', '화산', '빙하', '사막', '초원', '숲', '호수', '폭포', '동굴', '절벽', '언덕', '계곡', '섬', '모래', '자갈', '흙', '숯', '불꽃', '연기', '바람',
    '호랑이', '사자', '곰', '여우', '늑대', '토끼', '고양이', '강아지', '말', '소', '돼지', '양', '염소', '닭', '오리', '거위',
    '독수리', '까마귀', '참새', '비둘기', '올빼미', '펭귄', '고래', '돌고래', '상어', '문어', '해파리', '거북이', '악어', '뱀', '개구리', '사슴',
    '고슴도치', '다람쥐', '너구리', '박쥐', '나비', '꿀벌', '개미', '거미', '잠자리', '메뚜기', '달팽이', '코끼리', '기린', '원숭이', '하마', '코뿔소',
    '얼룩말', '캥거루', '판다', '낙타', '타조', '앵무새', '백조', '제비', '매', '부엉이',
    '우산', '연필', '지우개', '공책', '가방', '시계', '거울', '열쇠', '자물쇠', '손전등', '등불', '촛불', '성냥', '사다리', '망치', '톱', '삽', '도끼',
    '끈', '밧줄', '그물', '사슬', '솥', '냄비', '프라이팬', '주전자', '컵', '접시', '숟가락', '젓가락', '그릇', '도마', '칼', '가위', '바늘', '실뭉치',
    '단추', '빗', '비누', '수건', '베개', '이불', '담요', '돗자리', '커튼', '촛대', '풍선', '연', '팽이', '딱지', '구슬', '블록', '인형', '퍼즐', '주사위',
    '카드', '편지', '봉투', '우표', '신문', '잡지', '지도', '나침반', '망원경', '현미경', '돋보기', '카메라', '라디오', '전화기', '자전거', '기차', '배',
    '비행기', '헬리콥터', '자동차', '버스', '소방차', '구급차', '트럭', '잠수함', '로켓', '열기구', '썰매', '스케이트', '그네', '미끄럼틀', '시소',
    '사과', '배나무', '포도', '복숭아', '자두', '딸기', '수박', '참외', '멜론', '귤', '오렌지', '레몬', '바나나', '키위', '망고', '체리', '감', '밤',
    '대추', '무화과', '떡볶이', '김밥', '만두', '순대', '어묵', '라면', '국수', '수제비', '죽', '빵', '도넛', '와플', '케이크', '쿠키', '파이', '사탕',
    '젤리', '초콜릿', '아이스크림', '꿀', '잼', '버터', '치즈', '우유', '요구르트', '커피', '녹차', '주스', '식혜', '수정과', '호떡', '붕어빵', '군밤', '떡',
    '엿', '인절미', '송편', '팝콘', '피자', '샌드위치', '김치', '된장', '간장', '소금', '설탕', '계란', '두부', '오이', '당근', '양파', '마늘', '고추',
    '고구마', '감자', '옥수수', '콩', '팥', '배추', '토마토', '호박', '버섯', '도라지', '인삼',
    '도서관', '박물관', '병원', '학교', '교회', '시장', '공항', '항구', '기차역', '광장', '공원', '놀이공원', '동물원', '식물원', '수족관', '영화관',
    '극장', '미술관', '서점', '카페', '식당', '빵집', '약국', '우체국', '소방서', '경찰서', '창고', '공장', '다리', '터널', '성', '탑', '궁궐', '사원',
    '폐허', '감옥', '등대', '정자', '우물', '분수', '오솔길', '골목', '지붕', '옥상', '지하실',
    '왕관', '왕좌', '보석', '반지', '목걸이', '동전', '금화', '은화', '깃발', '방패', '검', '활', '화살', '갑옷', '투구', '북', '피리', '기타', '피아노',
    '바이올린', '첼로', '드럼', '종', '풍경', '노래', '악보', '지휘봉', '가면', '망토',
    '봄', '여름', '가을', '겨울', '아침', '점심', '저녁', '자정', '새벽', '노을',
    '심장', '뼈', '날개', '꼬리', '뿔', '발톱', '깃털', '비늘', '눈동자', '손바닥'
  ];
  function cnDedupe(list) {
    var seen = {}, out = [];
    for (var i = 0; i < list.length; i++) {
      var w = String(list[i]).trim();
      if (!w || seen[w]) continue;
      seen[w] = true; out.push(w);
    }
    return out;
  }
  var CN_WORDS = cnDedupe(CN_WORDS_RAW);
  var CN_CLUES = cnDedupe([
    '빛', '소리', '냄새', '기억', '꿈', '비밀', '약속', '어린시절', '여행', '첫사랑', '겨울밤', '축제', '운명', '모험', '용기', '두려움', '웃음',
    '눈물', '정적', '속도', '무게', '온도', '건강', '행운', '위험', '자유', '고요', '혼자', '함께', '집', '시골', '도시', '초록', '빨강', '하양',
    '검정', '황금', '은빛', '보물', '마법', '전설', '영웅', '악당', '친구', '가족', '이웃', '손님', '선물', '축하', '추억', '시간', '날씨', '계절',
    '공기', '물방울', '그림자', '소원', '침묵', '질문', '대답', '출발', '도착', '반짝', '두근', '조용', '시끌', '오래', '잠깐'
  ]);

  var CN_TEAM_COLORS = ['red', 'blue'];
  function cnColorCounts(mode) {
    return mode === 'classic' ? [9, 8, 7, 1] : [6, 5, 4, 1];
  }
  function cnSpySeat(state, team) {
    for (var i = 0; i < state.n; i++) if (state.teams[i] === team && state.isSpymaster[i]) return i;
    return -1;
  }
  function cnGuessers(state, team) {
    var out = [];
    for (var i = 0; i < state.n; i++) if (state.teams[i] === team && !state.isSpymaster[i]) out.push(i);
    return out;
  }
  function cnCurrentGuesserOk(state) {
    return state.currentGuesser >= 0 && state.teams[state.currentGuesser] === state.turnTeam && !state.isSpymaster[state.currentGuesser];
  }
  function cnNextGuesserAfter(state, seat) {
    var g = cnGuessers(state, state.turnTeam);
    if (!g.length) return -1;
    for (var i = 0; i < g.length; i++) if (g[i] > seat) return g[i];
    return g[0];
  }
  function cnStartTurn(state, team) {
    state.turnTeam = team;
    state.phase = 'hint';
    state.hintWord = ''; state.hintNumber = 0; state.hintTeam = -1; state.hintBy = -1;
    state.guessesLeft = 0; state.currentGuesser = -1;
    state.turnSeat = cnSpySeat(state, team);
  }
  function cnEnd(state, winningTeam, msg) {
    state.phase = 'over';
    state.winnerTeam = winningTeam === 0 || winningTeam === 'red' ? 'red' : 'blue';
    state.winner = -1; state.tied = [];
    state.lastEvent = { type: 'end', seat: -1, msg: msg };
  }
  function cnCreate(players, setup, rng) {
    var r = rng || Math.random;
    setup = setup || {};
    var ro = roster(players, setup, 4, 10);
    var gameMode = modeOf(setup);
    var n = ro.n, i;
    var g = gameMode === 'classic' ? 5 : 4;
    var total = g * g;
    var cc = cnColorCounts(gameMode);
    var words = shuffleArr(CN_WORDS.slice(), r).slice(0, total);
    var colors = [];
    for (i = 0; i < cc[0]; i++) colors.push('red');
    for (i = 0; i < cc[1]; i++) colors.push('blue');
    for (i = 0; i < cc[2]; i++) colors.push('neutral');
    colors.push('assassin');
    shuffleArr(colors, r);
    var playersArr = [], teams = [], isSpy = [];
    for (i = 0; i < n; i++) {
      playersArr.push({ name: ro.names[i], bot: !!ro.bots[i] });
      teams.push(i % 2);
      isSpy.push(false);
    }
    isSpy[0] = true; isSpy[1] = true;
    var s = {
      v: VERSION, key: 'codenames', gameMode: gameMode, n: n,
      players: playersArr,
      grid: g, total: total,
      words: words, colors: colors, revealed: fill(total, false),
      teams: teams, isSpymaster: isSpy,
      turnTeam: 0, phase: 'hint', turnSeat: 0,
      hintWord: '', hintNumber: 0, hintTeam: -1, hintBy: -1,
      guessesLeft: 0, currentGuesser: -1,
      remaining: [cc[0], cc[1]],
      hints: [],
      seq: 0, winner: -1, tied: [], winnerTeam: '',
      lastEvent: { type: 'start', seat: 0, msg: '빨강 팀부터 시작! 팀장이 단어와 숫자를 불러 주세요.' }
    };
    s.currentGuesser = -1;
    return s;
  }
  function cnApply(state, seat, action, rng) {
    var r = rng || Math.random;
    if (!state || typeof state !== 'object') return { ok: false, error: 'bad_state' };
    if (!action || typeof action !== 'object') return badAction(state);
    if (state.phase === 'over') return { ok: false, error: 'game_over', state: state };
    var s = clone(state);
    seat = Number(seat);
    if (!(seat >= 0 && seat < s.n)) return { ok: false, error: 'bad_seat', state: state };
    var type = action.type || action.act || '';

    if (s.phase === 'hint') {
      if (type !== 'hint' && type !== 'clue') return { ok: false, error: 'bad_phase', state: state };
      if (seat !== cnSpySeat(s, s.turnTeam)) return { ok: false, error: 'not_spymaster', state: state };
      var word = String(action.word != null ? action.word : (action.text != null ? action.text : '')).trim().slice(0, 12);
      if (!word) return { ok: false, error: 'empty_hint', state: state };
      for (var w = 0; w < s.words.length; w++) if (s.words[w] === word) return { ok: false, error: 'hint_is_board_word', state: state };
      var number = num(action.number, -1);
      if (!(number >= 1 && number <= 5)) return { ok: false, error: 'bad_number', state: state };
      s.hintWord = word; s.hintNumber = number; s.hintTeam = s.turnTeam; s.hintBy = seat;
      s.guessesLeft = number + 1;
      s.hints.push({ team: s.turnTeam, word: word, number: number });
      s.phase = 'guess';
      var gs = cnGuessers(s, s.turnTeam);
      s.currentGuesser = gs.length ? gs[0] : -1;
      s.turnSeat = s.currentGuesser;
      s.lastEvent = { type: 'hint', seat: seat, msg: s.players[seat].name + ' 팀장: 「' + word + '」 ' + number + ' → 최대 ' + (number + 1) + '번 추리!' };
      bumpSeq(s);
      return okState(s);
    }
    if (s.phase === 'guess') {
      if (seat !== s.currentGuesser || !cnCurrentGuesserOk(s)) return { ok: false, error: 'not_your_turn', state: state };
      if (type === 'stop' || type === 'pass') {
        var other = 1 - s.turnTeam;
        cnStartTurn(s, other);
        s.lastEvent = { type: 'stop', seat: seat, msg: s.players[seat].name + ' 님이 추리를 멈췄어요. 이제 ' + (other === 0 ? '빨강' : '파랑') + ' 팀 차례!' };
        bumpSeq(s);
        return okState(s);
      }
      if (type !== 'guess' && type !== 'pick') return { ok: false, error: 'bad_phase', state: state };
      var idx = num(action.idx != null ? action.idx : action.card, -1);
      if (!(idx >= 0 && idx < s.total)) return { ok: false, error: 'bad_card', state: state };
      if (s.revealed[idx]) return { ok: false, error: 'already_revealed', state: state };
      s.revealed[idx] = true;
      var col = s.colors[idx];
      var cardWord = s.words[idx];
      if (col === 'assassin') {
        var winTeam = 1 - s.turnTeam;
        cnEnd(s, winTeam, '💀 암살자 카드 「' + cardWord + '」! ' + (winTeam === 0 ? '빨강' : '파랑') + ' 팀 즉시 승리!');
        bumpSeq(s);
        return okState(s);
      }
      if (col === 'red') s.remaining[0] = Math.max(0, s.remaining[0] - 1);
      else if (col === 'blue') s.remaining[1] = Math.max(0, s.remaining[1] - 1);
      var teamColor = s.turnTeam === 0 ? 'red' : 'blue';
      if (col === teamColor) {
        if (s.remaining[s.turnTeam] <= 0) {
          cnEnd(s, s.turnTeam, '🎉 「' + cardWord + '」 공개! ' + (s.turnTeam === 0 ? '빨강' : '파랑') + ' 팀이 모든 카드를 찾았어요!');
          bumpSeq(s);
          return okState(s);
        }
        s.guessesLeft -= 1;
        if (s.guessesLeft <= 0) {
          var otherT = 1 - s.turnTeam;
          cnStartTurn(s, otherT);
          s.lastEvent = { type: 'guess', seat: seat, msg: '「' + cardWord + '」 정답! 추리 기회를 다 써서 ' + (otherT === 0 ? '빨강' : '파랑') + ' 팀 차례로 넘어가요.' };
        } else {
          s.currentGuesser = cnNextGuesserAfter(s, seat);
          s.turnSeat = s.currentGuesser;
          s.lastEvent = { type: 'guess', seat: seat, msg: '「' + cardWord + '」 정답! 남은 추리 ' + s.guessesLeft + '번.' };
        }
        bumpSeq(s);
        return okState(s);
      }
      if (col === 'neutral') {
        var otherN = 1 - s.turnTeam;
        cnStartTurn(s, otherN);
        s.lastEvent = { type: 'guess', seat: seat, msg: '「' + cardWord + '」 은(는) 중립! ' + (otherN === 0 ? '빨강' : '파랑') + ' 팀 차례.' };
        bumpSeq(s);
        return okState(s);
      }
      /* 상대 팀 카드 */
      var otherC = 1 - s.turnTeam;
      if (s.remaining[otherC] <= 0) {
        cnEnd(s, otherC, '「' + cardWord + '」 는 상대 팀의 마지막 카드! ' + (otherC === 0 ? '빨강' : '파랑') + ' 팀 승리!');
        bumpSeq(s);
        return okState(s);
      }
      cnStartTurn(s, otherC);
      s.lastEvent = { type: 'guess', seat: seat, msg: '「' + cardWord + '」 는 상대 팀 카드! ' + (otherC === 0 ? '빨강' : '파랑') + ' 팀 차례로 넘어가요.' };
      bumpSeq(s);
      return okState(s);
    }
    return { ok: false, error: 'bad_phase', state: state };
  }
  function cnProject(state, seat) {
    if (!state || typeof state !== 'object') return null;
    var p = clone(state);
    var sv = (typeof seat === 'number' && seat >= 0 && seat < p.n) ? seat : -1;
    var amSpy = sv >= 0 && !!state.isSpymaster[sv];
    var revealed = p.phase === 'over';
    p.colors = state.colors.map(function (c, i) {
      return (revealed || amSpy || state.revealed[i]) ? c : '?';
    });
    p.viewer = sv;
    p.amSpymaster = amSpy;
    p.myTeam = sv >= 0 ? state.teams[sv] : -1;
    p.myRole = sv >= 0 ? (amSpy ? '팀장' : '팀원') : '?';
    p.isMyTurn = sv >= 0 && state.turnSeat === sv;
    p.canHint = p.phase === 'hint' && sv >= 0 && state.turnTeam === state.teams[sv] && amSpy;
    p.canGuess = p.phase === 'guess' && sv >= 0 && state.currentGuesser === sv;
    p.allRevealed = revealed;
    return p;
  }
  function cnNormalize(st) {
    if (!st || typeof st !== 'object') return null;
    var s = clone(st);
    s.v = VERSION; s.key = 'codenames';
    s.gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
    s.grid = s.gameMode === 'classic' ? 5 : 4;
    s.total = s.grid * s.grid;
    s.players = toArr(s.players).map(function (p) {
      p = (p && typeof p === 'object') ? p : {};
      return { name: String(p.name == null ? '플레이어' : p.name), bot: !!p.bot };
    });
    if (!s.players.length) s.players = [{ name: '플레이어1', bot: false }, { name: '플레이어2', bot: false }, { name: '플레이어3', bot: false }, { name: '플레이어4', bot: false }];
    if (s.players.length > 10) s.players = s.players.slice(0, 10);
    s.n = s.players.length;
    var n = s.n, total = s.total, i;
    s.words = toArr(s.words).map(function (w) { return String(w == null ? '' : w); });
    while (s.words.length < total) s.words.push('');
    if (s.words.length > total) s.words = s.words.slice(0, total);
    s.colors = toArr(s.colors).map(function (c) { return String(c == null || c === '' ? 'neutral' : c); });
    while (s.colors.length < total) s.colors.push('neutral');
    if (s.colors.length > total) s.colors = s.colors.slice(0, total);
    s.revealed = seatArr(s.revealed, total, function (k, v) { return !!v; });
    s.teams = seatArr(s.teams, n, function (k, v) { return num(v, k % 2) === 1 ? 1 : 0; });
    s.isSpymaster = seatArr(s.isSpymaster, n, function (k, v) { return v == null ? (k < 2) : !!v; });
    s.turnTeam = num(s.turnTeam, 0) === 1 ? 1 : 0;
    s.phase = (s.phase === 'guess' || s.phase === 'over') ? s.phase : 'hint';
    s.turnSeat = clampInt(s.turnSeat, 0, n - 1, 0);
    s.hintWord = String(s.hintWord == null ? '' : s.hintWord);
    s.hintNumber = clampInt(s.hintNumber, 0, 5, 0);
    s.hintTeam = clampInt(s.hintTeam, -1, 1, -1);
    s.hintBy = clampInt(s.hintBy, -1, n - 1, -1);
    s.guessesLeft = clampInt(s.guessesLeft, 0, 6, 0);
    s.currentGuesser = clampInt(s.currentGuesser, -1, n - 1, -1);
    var rem = toArr(s.remaining).map(function (x) { return Math.max(0, num(x, 0)); });
    while (rem.length < 2) rem.push(0);
    s.remaining = [rem[0], rem[1]];
    s.hints = toArr(s.hints).map(function (h) {
      h = (h && typeof h === 'object') ? h : {};
      return { team: num(h.team, 0) === 1 ? 1 : 0, word: String(h.word == null ? '' : h.word), number: Math.max(0, num(h.number, 0)) };
    });
    s.seq = num(s.seq, 0);
    s.winner = num(s.winner, -1);
    s.tied = toArr(s.tied).map(function (x) { return num(x, 0); });
    s.winnerTeam = (s.winnerTeam === 'red' || s.winnerTeam === 'blue') ? s.winnerTeam : '';
    var le = (s.lastEvent && typeof s.lastEvent === 'object') ? s.lastEvent : {};
    s.lastEvent = { type: String(le.type == null ? '' : le.type), seat: num(le.seat, -1), msg: String(le.msg == null ? '' : le.msg) };
    return s;
  }
  function cnBot(state, seat, rng) {
    var r = rng || Math.random;
    if (!state || state.phase === 'over') return null;
    seat = Number(seat);
    if (state.phase === 'hint') {
      if (seat !== cnSpySeat(state, state.turnTeam)) return null;
      var word = '', t;
      for (t = 0; t < 40; t++) {
        var cand = CN_CLUES[pickIdx(r, CN_CLUES.length)];
        if (state.words.indexOf(cand) < 0) { word = cand; break; }
      }
      for (t = 0; t < 80 && !word; t++) {
        var gen = '힌트' + (t + 1) + '번';
        if (state.words.indexOf(gen) < 0) word = gen;
      }
      if (!word) word = '암시';
      var own = state.remaining[state.turnTeam];
      var number = 1;
      if (own >= 3) number = 2;
      if (own >= 4 && r() < 0.4) number = 3;
      if (own >= 2 && r() < 0.3) number = 2;
      if (number > own && own > 0) number = own;
      if (!(number >= 1)) number = 1;
      return { type: 'hint', word: word, number: number };
    }
    if (state.phase === 'guess') {
      if (seat !== state.currentGuesser) return null;
      var myColor = state.turnTeam === 0 ? 'red' : 'blue';
      var ownIdx = [], allIdx = [], i;
      for (i = 0; i < state.total; i++) {
        if (state.revealed[i]) continue;
        allIdx.push(i);
        if (state.colors[i] === myColor) ownIdx.push(i);
      }
      if (!allIdx.length) return { type: 'stop' };
      var idx;
      if (ownIdx.length && r() < 0.82) idx = ownIdx[pickIdx(r, ownIdx.length)];
      else idx = allIdx[pickIdx(r, allIdx.length)];
      return { type: 'guess', idx: idx };
    }
    return null;
  }
  var META_CN = {
    key: 'codenames', name: '시크릿 코드워드', emoji: '🕵️',
    genre: 'deduce', genreName: '추리·팀전',
    min: 4, max: 10, minP: 4, maxP: 10, bots: true, botTarget: 4, minutes: 15, isNew: true,
    desc: '5×5 단어판에서 숨은 색을 찾아내는 2팀 스파이 추리 게임',
    intro: '빨강·파랑 두 팀으로 나뉘어 25개(스피드전 16개) 단어판에 깔린 비밀 색을 찾습니다. 양 팀 팀장만 키카드를 보고, 팀원에게 단어 하나와 숫자로 힌트를 줍니다. 팀원들은 암살자를 피해 자기 팀 카드를 모두 찾으면 승리!',
    tags: ['코드네임', '추리', '팀전', '단어', '스파이', '2팀', '4~10인', 'codenames'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '4×4 16단어 · 빨강 6/파랑 5/중립 4/암살자 1' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '5×5 25단어 · 빨강 9/파랑 8/중립 7/암살자 1' }
    }
  };
  var PLUGIN_CN = buildPlugin(META_CN, {
    createState: cnCreate, applyAction: cnApply, projectForPlayer: cnProject,
    normalize: cnNormalize, nextBotAction: cnBot
  });

  /* =====================================================================
     2) DECEPTION — 🔎 사건파일: 단서 추리 (4~8인)
        수사반장(현장 단서 타일 선택) vs 범인(살인수단+현장단서 비밀 조합) vs 공범(classic) vs 수사관들.
        라운드마다 수사반장이 단서 타일을 2장씩 고르고(누적 공개), 마지막 라운드 뒤 수사관들이 범인을 지목 투표.
        ⚡ speed: 2라운드 · 공범 없음  /  👑 classic: 3라운드 · 5인 이상 공범 1명.
     ===================================================================== */
  var DC_TILES = [
    { cat: '시간대', label: '새벽' }, { cat: '시간대', label: '한낮' }, { cat: '시간대', label: '해질녘' }, { cat: '시간대', label: '자정' },
    { cat: '장소', label: '창고' }, { cat: '장소', label: '주방' }, { cat: '장소', label: '옥상' }, { cat: '장소', label: '골목' },
    { cat: '흔적', label: '물웅덩이' }, { cat: '흔적', label: '재더미' }, { cat: '흔적', label: '유리조각' }, { cat: '흔적', label: '발자국' },
    { cat: '동기', label: '돈' }, { cat: '동기', label: '질투' }, { cat: '동기', label: '복수' }, { cat: '동기', label: '은폐' },
    { cat: '분위기', label: '정적' }, { cat: '분위기', label: '소란' }, { cat: '분위기', label: '축제' }, { cat: '분위기', label: '장례' },
    { cat: '소지품', label: '우산' }, { cat: '소지품', label: '회중시계' }, { cat: '소지품', label: '편지' }, { cat: '소지품', label: '열쇠' }
  ];
  var DC_MEANS = ['쇠지렛대', '밧줄', '깨진 유리병', '독약', '전선', '장식용 칼', '무거운 서책', '등유통'];
  var DC_CLUES = ['젖은 장갑', '뒤집힌 의자', '불타는 촛불', '열린 창문', '떨어진 단추', '익명의 쪽지', '멈춘 시계', '향긋한 꽃다발'];
  var DC_MEANS_HINTS = [
    [10, 15, 4], [11, 16, 7], [10, 5, 0], [5, 19, 1],
    [9, 3, 6], [16, 13, 22], [22, 12, 2], [9, 2, 15]
  ];
  var DC_CLUE_HINTS = [
    [8, 4], [17, 5], [3, 18], [6, 0],
    [11, 7], [22, 15], [21, 3], [19, 18]
  ];
  function dcTally(state) {
    var n = state.n, tally = fill(n, 0), i;
    for (i = 0; i < state.voters.length; i++) {
      var v = state.voters[i];
      var t = state.votes[v];
      if (t >= 0 && t < n) tally[t] += 1;
    }
    var max = 0;
    for (i = 0; i < n; i++) if (tally[i] > max) max = tally[i];
    var tops = [];
    if (max > 0) for (i = 0; i < n; i++) if (tally[i] === max) tops.push(i);
    return { tally: tally, max: max, tops: tops, accused: tops.length === 1 ? tops[0] : -1 };
  }
  function dcCreate(players, setup, rng) {
    var r = rng || Math.random;
    setup = setup || {};
    var ro = roster(players, setup, 4, 8);
    var gameMode = modeOf(setup);
    var n = ro.n, i;
    var playersArr = [];
    for (i = 0; i < n; i++) playersArr.push({ name: ro.names[i], bot: !!ro.bots[i] });
    var leader = pickIdx(r, n);
    var others = [];
    for (i = 0; i < n; i++) if (i !== leader) others.push(i);
    var murderer = others[pickIdx(r, others.length)];
    var accomplice = -1;
    if (gameMode === 'classic' && n >= 5) {
      var rest = others.filter(function (x) { return x !== murderer; });
      accomplice = rest[pickIdx(r, rest.length)];
    }
    var roles = fill(n, '수사관');
    roles[leader] = '수사반장';
    roles[murderer] = '범인';
    if (accomplice >= 0) roles[accomplice] = '공범';
    var s = {
      v: VERSION, key: 'deception', gameMode: gameMode, n: n,
      players: playersArr, roles: roles,
      leader: leader, murderer: murderer, accomplice: accomplice,
      means: DC_MEANS.slice(), clues: DC_CLUES.slice(),
      secretMeans: pickIdx(r, DC_MEANS.length), secretClue: pickIdx(r, DC_CLUES.length),
      pickedTiles: [],
      round: 1, totalRounds: gameMode === 'classic' ? 3 : 2, picksPerRound: 2, picksLeft: 2,
      phase: 'hint', turnSeat: leader,
      voters: [], voteIdx: 0, votes: fill(n, -1),
      accused: -1, caught: false,
      seq: 0, winner: -1, tied: [], winnerTeam: '',
      lastEvent: { type: 'start', seat: leader, msg: '수사반장 ' + playersArr[leader].name + ' 님이 현장 단서 타일을 골라 단서를 안내합니다.' }
    };
    return s;
  }
  function dcApply(state, seat, action, rng) {
    var r = rng || Math.random;
    if (!state || typeof state !== 'object') return { ok: false, error: 'bad_state' };
    if (!action || typeof action !== 'object') return badAction(state);
    if (state.phase === 'over') return { ok: false, error: 'game_over', state: state };
    var s = clone(state);
    seat = Number(seat);
    if (!(seat >= 0 && seat < s.n)) return { ok: false, error: 'bad_seat', state: state };
    var type = action.type || action.act || '';

    if (s.phase === 'hint') {
      if (type !== 'pick' && type !== 'tile' && type !== 'hint') return { ok: false, error: 'bad_phase', state: state };
      if (seat !== s.leader) return { ok: false, error: 'not_leader', state: state };
      var tile = num(action.tile != null ? action.tile : action.idx, -1);
      if (!(tile >= 0 && tile < DC_TILES.length)) return { ok: false, error: 'bad_tile', state: state };
      if (s.pickedTiles.indexOf(tile) >= 0) return { ok: false, error: 'tile_used', state: state };
      s.pickedTiles.push(tile);
      s.picksLeft -= 1;
      if (s.picksLeft <= 0) {
        if (s.round < s.totalRounds) {
          s.round += 1;
          s.picksLeft = s.picksPerRound;
          s.lastEvent = { type: 'pick', seat: seat, msg: '단서 타일 「' + DC_TILES[tile].label + '」 공개 — ' + s.round + '라운드 단서를 고르세요.' };
        } else {
          s.phase = 'accuse';
          s.voters = [];
          for (var i = 0; i < s.n; i++) if (i !== s.leader) s.voters.push(i);
          s.voteIdx = 0;
          s.votes = fill(s.n, -1);
          s.turnSeat = s.voters.length ? s.voters[0] : -1;
          s.lastEvent = { type: 'accuse', seat: s.turnSeat, msg: '단서 공개 완료! 수사관들은 범인이라고 생각하는 사람에게 지목 투표하세요.' };
        }
      } else {
        s.lastEvent = { type: 'pick', seat: seat, msg: '단서 타일 「' + DC_TILES[tile].label + '」 공개 — 한 장 더 고르세요.' };
      }
      bumpSeq(s);
      return okState(s);
    }
    if (s.phase === 'accuse') {
      if (type !== 'vote' && type !== 'accuse') return { ok: false, error: 'bad_phase', state: state };
      if (s.voteIdx >= s.voters.length) return { ok: false, error: 'bad_phase', state: state };
      if (seat !== s.voters[s.voteIdx] || seat !== s.turnSeat) return { ok: false, error: 'not_your_turn', state: state };
      var target = num(action.target != null ? action.target : action.vote, -1);
      if (!(target >= 0 && target < s.n)) return { ok: false, error: 'bad_target', state: state };
      if (target === s.leader) return { ok: false, error: 'cannot_accuse_leader', state: state };
      if (target === seat) return { ok: false, error: 'cannot_accuse_self', state: state };
      s.votes[seat] = target;
      s.voteIdx += 1;
      if (s.voteIdx < s.voters.length) {
        s.turnSeat = s.voters[s.voteIdx];
        s.lastEvent = { type: 'vote', seat: seat, msg: s.players[seat].name + ' 님이 ' + s.players[target].name + ' 님을 지목했어요.' };
      } else {
        var res = dcTally(s);
        s.accused = res.accused;
        s.caught = res.accused === s.murderer;
        s.phase = 'over';
        s.winnerTeam = s.caught ? 'investigator' : 'culprit';
        s.winner = -1; s.tied = [];
        s.lastEvent = {
          type: 'end', seat: s.accused,
          msg: (s.caught ? '🔎 수사 성공! 범인은 ' + s.players[s.murderer].name + ' 님 — 진실: ' + s.means[s.secretMeans] + ' + ' + s.clues[s.secretClue]
            : '🌫️ 범인을 놓쳤어요! 진짜 범인은 ' + s.players[s.murderer].name + ' 님 — 진실: ' + s.means[s.secretMeans] + ' + ' + s.clues[s.secretClue])
        };
      }
      bumpSeq(s);
      return okState(s);
    }
    return { ok: false, error: 'bad_phase', state: state };
  }
  function dcProject(state, seat) {
    if (!state || typeof state !== 'object') return null;
    var p = clone(state);
    var sv = (typeof seat === 'number' && seat >= 0 && seat < p.n) ? seat : -1;
    var revealed = p.phase === 'over';
    var isCulprit = sv >= 0 && (sv === state.murderer || sv === state.accomplice);
    var isLeader = sv >= 0 && sv === state.leader;
    var knowsSecret = isCulprit || isLeader;
    p.roles = state.roles.map(function (role, i) { return (i === sv || revealed) ? role : '?'; });
    if (revealed) {
      p.secretMeans = state.secretMeans; p.secretClue = state.secretClue;
      p.murderer = state.murderer; p.accomplice = state.accomplice;
    } else {
      if (!knowsSecret) { p.secretMeans = -1; p.secretClue = -1; }
      if (!(isCulprit || isLeader)) p.murderer = -1;
      if (!isCulprit) p.accomplice = -1;
    }
    p.viewer = sv;
    p.myRole = sv >= 0 ? state.roles[sv] : '?';
    p.amLeader = isLeader;
    p.amMurderer = sv >= 0 && sv === state.murderer;
    p.amAccomplice = sv >= 0 && sv === state.accomplice;
    p.knowsSecret = knowsSecret || revealed;
    p.isMyTurn = sv >= 0 && state.turnSeat === sv;
    p.canPick = p.phase === 'hint' && sv >= 0 && sv === state.leader;
    p.canVote = p.phase === 'accuse' && sv >= 0 && state.turnSeat === sv;
    p.allRevealed = revealed;
    return p;
  }
  function dcNormalize(st) {
    if (!st || typeof st !== 'object') return null;
    var s = clone(st);
    s.v = VERSION; s.key = 'deception';
    s.gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
    s.totalRounds = s.gameMode === 'classic' ? 3 : 2;
    s.players = toArr(s.players).map(function (p) {
      p = (p && typeof p === 'object') ? p : {};
      return { name: String(p.name == null ? '플레이어' : p.name), bot: !!p.bot };
    });
    if (!s.players.length) s.players = [{ name: '플레이어1', bot: false }, { name: '플레이어2', bot: false }, { name: '플레이어3', bot: false }, { name: '플레이어4', bot: false }];
    if (s.players.length > 8) s.players = s.players.slice(0, 8);
    s.n = s.players.length;
    var n = s.n;
    s.roles = seatArr(s.roles, n, function (i, v) { return String(v == null || v === '' ? '수사관' : v); });
    s.leader = clampInt(s.leader, 0, n - 1, 0);
    s.murderer = clampInt(s.murderer, 0, n - 1, 0);
    s.accomplice = clampInt(s.accomplice, -1, n - 1, -1);
    s.means = toArr(s.means).map(function (x) { return String(x == null ? '' : x); });
    while (s.means.length < DC_MEANS.length) s.means.push(DC_MEANS[s.means.length]);
    if (s.means.length > DC_MEANS.length) s.means = s.means.slice(0, DC_MEANS.length);
    s.clues = toArr(s.clues).map(function (x) { return String(x == null ? '' : x); });
    while (s.clues.length < DC_CLUES.length) s.clues.push(DC_CLUES[s.clues.length]);
    if (s.clues.length > DC_CLUES.length) s.clues = s.clues.slice(0, DC_CLUES.length);
    s.secretMeans = clampInt(s.secretMeans, 0, DC_MEANS.length - 1, 0);
    s.secretClue = clampInt(s.secretClue, 0, DC_CLUES.length - 1, 0);
    s.pickedTiles = toArr(s.pickedTiles).map(function (x) { return clampInt(x, 0, DC_TILES.length - 1, 0); });
    s.round = clampInt(s.round, 1, s.totalRounds, 1);
    s.picksPerRound = 2;
    s.picksLeft = clampInt(s.picksLeft, 0, 2, 2);
    s.phase = (s.phase === 'accuse' || s.phase === 'over') ? s.phase : 'hint';
    s.turnSeat = clampInt(s.turnSeat, -1, n - 1, 0);
    s.voters = toArr(s.voters).map(function (x) { return clampInt(x, 0, n - 1, 0); });
    s.voteIdx = clampInt(s.voteIdx, 0, s.voters.length, 0);
    s.votes = seatArr(s.votes, n, function (i, v) { return clampInt(v, -1, n - 1, -1); });
    s.accused = clampInt(s.accused, -1, n - 1, -1);
    s.caught = !!s.caught;
    s.seq = num(s.seq, 0);
    s.winner = num(s.winner, -1);
    s.tied = toArr(s.tied).map(function (x) { return num(x, 0); });
    s.winnerTeam = (s.winnerTeam === 'investigator' || s.winnerTeam === 'culprit') ? s.winnerTeam : '';
    var le = (s.lastEvent && typeof s.lastEvent === 'object') ? s.lastEvent : {};
    s.lastEvent = { type: String(le.type == null ? '' : le.type), seat: num(le.seat, -1), msg: String(le.msg == null ? '' : le.msg) };
    return s;
  }
  function dcBot(state, seat, rng) {
    var r = rng || Math.random;
    if (!state || state.phase === 'over') return null;
    seat = Number(seat);
    if (state.phase === 'hint') {
      if (seat !== state.leader) return null;
      var pref = DC_MEANS_HINTS[state.secretMeans].concat(DC_CLUE_HINTS[state.secretClue]);
      var pick = -1, i;
      for (i = 0; i < pref.length; i++) if (state.pickedTiles.indexOf(pref[i]) < 0) { pick = pref[i]; break; }
      if (pick < 0) for (i = 0; i < DC_TILES.length; i++) if (state.pickedTiles.indexOf(i) < 0) { pick = i; break; }
      if (pick < 0) return null;
      return { type: 'pick', tile: pick };
    }
    if (state.phase === 'accuse') {
      if (seat !== state.turnSeat) return null;
      var choices = [], i2;
      for (i2 = 0; i2 < state.n; i2++) if (i2 !== state.leader && i2 !== seat) choices.push(i2);
      if (!choices.length) return null;
      var amCulprit = seat === state.murderer || seat === state.accomplice;
      var target;
      if (amCulprit) {
        var innocents = choices.filter(function (c) { return c !== state.murderer; });
        target = innocents.length ? innocents[pickIdx(r, innocents.length)] : choices[pickIdx(r, choices.length)];
      } else if (state.murderer !== seat && state.murderer !== state.leader && r() < 0.55) {
        target = state.murderer;
      } else {
        target = choices[pickIdx(r, choices.length)];
      }
      return { type: 'vote', target: target };
    }
    return null;
  }
  var META_DC = {
    key: 'deception', name: '사건파일: 단서 추리', emoji: '🔎',
    genre: 'deduce', genreName: '추리·수사',
    min: 4, max: 8, minP: 4, maxP: 8, bots: true, botTarget: 4, minutes: 15, isNew: true,
    desc: '수사반장의 현장 단서 타일만 보고 범인의 살인수단과 단서를 맞혀내는 수사 추리 게임',
    intro: '범인은 살인수단과 현장 단서를 비밀로 고르고, 수사반장은 그 진실을 알고도 말없이 현장 단서 타일만 2장씩 공개합니다. 수사관들은 누적된 단서를 조합해 마지막 라운드 뒤 범인을 지목하세요. 클래식에서는 공범이 범인을 돕습니다!',
    tags: ['사건파일', '추리', '수사', '단서', '역할', '투표', '4~8인', 'deception'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '2라운드 · 누적 단서 타일 4장 · 공범 없음' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '3라운드 · 누적 단서 타일 6장 · 5인 이상 공범' }
    }
  };
  var PLUGIN_DC = buildPlugin(META_DC, {
    createState: dcCreate, applyAction: dcApply, projectForPlayer: dcProject,
    normalize: dcNormalize, nextBotAction: dcBot
  });

  /* =====================================================================
     3) DIXIT — 🎨 이야기 그림카드 (3~6인)
        오리지널 카드 96장(이모지 12장면 × 8분위기 조합).
        이야기꾼이 손패 1장 + 한 줄 힌트 → 모두 유사 카드 1장 제출 → 셔플 후 익명 공개 → 맞히기 투표.
        정통 점수: 전원 정답/전원 오답이면 이야기꾼 0점·나머지 +2점,
                   아니면 이야기꾼 +3점·정답자 +3점·내 카드에 투표받은 만큼 +1점.
        ⚡ speed: 목표 15점 · 손패 4장  /  👑 classic: 목표 30점 · 손패 5장.
     ===================================================================== */
  var DX_SCENES = [
    { e: '🌙', n: '달빛' }, { e: '🌊', n: '파도' }, { e: '🕯️', n: '촛불' }, { e: '🌳', n: '고목' },
    { e: '🪁', n: '연' }, { e: '🏰', n: '성' }, { e: '🚂', n: '기차' }, { e: '🎠', n: '회전목마' },
    { e: '🪞', n: '거울' }, { e: '🧭', n: '나침반' }, { e: '⚓', n: '닻' }, { e: '🕰️', n: '시계탑' }
  ];
  var DX_MOODS = ['잠든', '춤추는', '고요한', '뒤틀린', '수줍은', '타오르는', '잊힌', '부서진'];
  var DX_CARDS = [];
  (function () {
    for (var a = 0; a < DX_SCENES.length; a++) {
      for (var b = 0; b < DX_MOODS.length; b++) {
        DX_CARDS.push({ id: DX_CARDS.length, emoji: DX_SCENES[a].e, name: DX_MOODS[b] + ' ' + DX_SCENES[a].n });
      }
    }
  })();
  var DX_CLUE_LINES = [
    '어쩐지 그리운 장면', '한여름 밤의 꿈', '돌아가고 싶은 곳', '비 오는 날의 기억', '숨겨 둔 비밀', '첫 번째 약속',
    '끝나지 않은 이야기', '누군가의 마지막', '작고 단단한 소원', '멀리서 부르는 소리', '식탁 위의 행복', '겨울이 오면',
    '아무도 모르는 길', '잠들기 전 생각', '반짝이는 순간', '돌아온 여행자', '용기 내어 한 걸음', '오래된 편지',
    '새벽 네 시', '작별 인사', '다시 만난 날', '조용한 축제', '빛을 품은 것', '손끝의 온기', '우연한 만남',
    '작은 반란', '끝내 웃음', '천천히 걷기', '문 너머의 세계', '별을 세는 밤'
  ];
  function dxModeCfg(mode) {
    return mode === 'classic'
      ? { targetScore: 30, handSize: 5, maxRounds: 34 }
      : { targetScore: 15, handSize: 4, maxRounds: 24 };
  }
  function dxDraw(s, seat, count, r) {
    var pl = s.players[seat];
    for (var k = 0; k < count; k++) {
      if (!s.pile.length) {
        if (!s.discard.length) break;
        var recycled = shuffleArr(s.discard.slice(), r);
        s.pile = recycled;
        s.discard = [];
      }
      pl.hand.push(s.pile.pop());
    }
  }
  function dxNextSubmitter(s) {
    for (var step = 1; step <= s.n; step++) {
      var seat = (s.storyteller + step) % s.n;
      if (seat === s.storyteller) continue;
      if (s.submittedCard[seat] < 0) return seat;
    }
    return -1;
  }
  function dxNextVoter(s) {
    for (var step = 1; step <= s.n; step++) {
      var seat = (s.storyteller + step) % s.n;
      if (seat === s.storyteller) continue;
      if (s.votes[seat] < 0) return seat;
    }
    return -1;
  }
  function dxStartRound(s) {
    s.clue = '';
    s.secretCard = -1;
    s.submittedCard = fill(s.n, -1);
    s.reveal = [];
    s.revealOwner = [];
    s.votes = fill(s.n, -1);
    s.roundResult = { correct: 0, gains: fill(s.n, 0), storytellerCard: -1, msg: '' };
    s.phase = 'clue';
    s.turnSeat = s.storyteller;
    s.lastEvent = { type: 'round', seat: s.storyteller, msg: s.round + '라운드 — 이야기꾼 ' + s.players[s.storyteller].name + ' 님이 카드 한 장과 한 줄 힌트를 준비합니다.' };
  }
  function dxFinalize(s) {
    var best = -1, winners = [], i;
    for (i = 0; i < s.n; i++) {
      var sc = s.players[i].score || 0;
      if (sc > best) { best = sc; winners = [i]; }
      else if (sc === best) winners.push(i);
    }
    s.phase = 'over';
    s.winner = winners.length === 1 ? winners[0] : -1;
    s.tied = winners.length > 1 ? winners : [];
    s.lastEvent = { type: 'end', seat: s.winner, msg: '게임 종료! 최고 점수 ' + best + '점 — ' + (winners.length === 1 ? s.players[winners[0]].name + ' 님 승리!' : '공동 우승!') };
  }
  function dxCreate(players, setup, rng) {
    var r = rng || Math.random;
    setup = setup || {};
    var ro = roster(players, setup, 3, 6);
    var gameMode = modeOf(setup);
    var cfg = dxModeCfg(gameMode);
    var n = ro.n, i;
    var playersArr = [];
    for (i = 0; i < n; i++) playersArr.push({ name: ro.names[i], bot: !!ro.bots[i], score: 0, hand: [] });
    var ids = [];
    for (i = 0; i < DX_CARDS.length; i++) ids.push(i);
    shuffleArr(ids, r);
    var s = {
      v: VERSION, key: 'dixit', gameMode: gameMode, n: n,
      players: playersArr,
      pile: ids, discard: [],
      round: 1, maxRounds: cfg.maxRounds, targetScore: cfg.targetScore, handSize: cfg.handSize,
      storyteller: 0, clue: '', secretCard: -1,
      submittedCard: fill(n, -1), reveal: [], revealOwner: [], votes: fill(n, -1),
      roundResult: { correct: 0, gains: fill(n, 0), storytellerCard: -1, msg: '' },
      phase: 'clue', turnSeat: 0,
      seq: 0, winner: -1, tied: [], winnerTeam: '',
      lastEvent: { type: '', seat: -1, msg: '' }
    };
    for (i = 0; i < n; i++) dxDraw(s, i, cfg.handSize, r);
    s.storyteller = pickIdx(r, n);
    dxStartRound(s);
    return s;
  }
  function dxResolve(s) {
    var n = s.n, st = s.storyteller, i, slot;
    var targetSlot = -1;
    for (slot = 0; slot < s.reveal.length; slot++) if (s.revealOwner[slot] === st) targetSlot = slot;
    var correct = 0;
    for (i = 0; i < n; i++) if (i !== st && s.votes[i] === targetSlot) correct += 1;
    var gains = fill(n, 0);
    var voters = n - 1;
    if (correct === 0 || correct === voters) {
      for (i = 0; i < n; i++) if (i !== st) gains[i] += 2;
    } else {
      gains[st] += 3;
      for (i = 0; i < n; i++) if (i !== st && s.votes[i] === targetSlot) gains[i] += 3;
      var voteCount = fill(n, 0);
      for (i = 0; i < n; i++) if (i !== st && s.votes[i] >= 0 && s.votes[i] < n) voteCount[s.votes[i]] += 1;
      for (slot = 0; slot < n; slot++) {
        var owner = s.revealOwner[slot];
        if (owner !== st && owner >= 0) gains[owner] += voteCount[slot];
      }
    }
    for (i = 0; i < n; i++) s.players[i].score = num(s.players[i].score, 0) + gains[i];
    var summary;
    if (correct === 0) summary = '아무도 정답을 못 맞혔어요! 이야기꾼 0점 · 모두 +2점';
    else if (correct === voters) summary = '전원 정답! 이야기꾼 0점 · 모두 +2점';
    else summary = '정답 ' + correct + '명! 이야기꾼 +3점 · 정답자 +3점 · 득표 카드 +1점';
    s.roundResult = { correct: correct, gains: gains, storytellerCard: s.secretCard, msg: summary };
    var reached = false;
    for (i = 0; i < n; i++) if (s.players[i].score >= s.targetScore) reached = true;
    if (reached || s.round >= s.maxRounds) {
      dxFinalize(s);
      s.lastEvent = { type: 'roundEnd', seat: s.winner, msg: summary + ' — ' + s.lastEvent.msg };
    } else {
      s.phase = 'roundEnd';
      s.turnSeat = 0;
      s.lastEvent = { type: 'roundEnd', seat: st, msg: summary + ' — [다음 라운드]를 누르세요.' };
    }
  }
  function dxApply(state, seat, action, rng) {
    var r = rng || Math.random;
    if (!state || typeof state !== 'object') return { ok: false, error: 'bad_state' };
    if (!action || typeof action !== 'object') return badAction(state);
    if (state.phase === 'over') return { ok: false, error: 'game_over', state: state };
    var s = clone(state);
    seat = Number(seat);
    if (!(seat >= 0 && seat < s.n)) return { ok: false, error: 'bad_seat', state: state };
    var type = action.type || action.act || '';

    if (s.phase === 'roundEnd') {
      if (type !== 'next') return { ok: false, error: 'bad_phase', state: state };
      if (s.secretCard >= 0) s.discard.push(s.secretCard);
      for (var i = 0; i < s.n; i++) if (i !== s.storyteller && s.submittedCard[i] >= 0) s.discard.push(s.submittedCard[i]);
      s.round += 1;
      s.storyteller = (s.storyteller + 1) % s.n;
      for (i = 0; i < s.n; i++) {
        var need = s.handSize - s.players[i].hand.length;
        if (need > 0) dxDraw(s, i, need, r);
      }
      dxStartRound(s);
      bumpSeq(s);
      return okState(s);
    }
    if (seat !== s.turnSeat) return { ok: false, error: 'not_your_turn', state: state };

    if (s.phase === 'clue') {
      if (type !== 'clue' && type !== 'hint') return { ok: false, error: 'bad_phase', state: state };
      if (seat !== s.storyteller) return { ok: false, error: 'not_storyteller', state: state };
      var text = String(action.text != null ? action.text : (action.clue != null ? action.clue : '')).trim().slice(0, 30);
      if (!text) return { ok: false, error: 'empty_clue', state: state };
      var card = num(action.card != null ? action.card : action.idx, -1);
      var hand = s.players[seat].hand;
      var hi = hand.indexOf(card);
      if (hi < 0) return { ok: false, error: 'bad_card', state: state };
      hand.splice(hi, 1);
      s.clue = text; s.secretCard = card;
      s.phase = 'submit';
      s.turnSeat = dxNextSubmitter(s);
      s.lastEvent = { type: 'clue', seat: seat, msg: '이야기꾼의 힌트: 「' + text + '」 — 모두 카드를 한 장씩 내 주세요.' };
      bumpSeq(s);
      return okState(s);
    }
    if (s.phase === 'submit') {
      if (type !== 'submit' && type !== 'card') return { ok: false, error: 'bad_phase', state: state };
      var sc = num(action.card != null ? action.card : action.idx, -1);
      var hand2 = s.players[seat].hand;
      var ci = hand2.indexOf(sc);
      if (ci < 0) return { ok: false, error: 'bad_card', state: state };
      hand2.splice(ci, 1);
      s.submittedCard[seat] = sc;
      var next = dxNextSubmitter(s);
      if (next >= 0) {
        s.turnSeat = next;
        s.lastEvent = { type: 'submit', seat: seat, msg: s.players[seat].name + ' 님이 카드를 냈어요.' };
      } else {
        var poolList = [s.secretCard], owners = [s.storyteller];
        var order = [];
        for (var q = 1; q < s.n; q++) order.push((s.storyteller + q) % s.n);
        for (var oi = 0; oi < order.length; oi++) {
          poolList.push(s.submittedCard[order[oi]]);
          owners.push(order[oi]);
        }
        /* 익명 공개: 카드-소유자 짝을 함께 섞는다 */
        var idxs = [];
        for (var z = 0; z < poolList.length; z++) idxs.push(z);
        shuffleArr(idxs, r);
        s.reveal = [];
        s.revealOwner = [];
        for (var k = 0; k < idxs.length; k++) { s.reveal.push(poolList[idxs[k]]); s.revealOwner.push(owners[idxs[k]]); }
        s.phase = 'vote';
        s.votes = fill(s.n, -1);
        s.turnSeat = dxNextVoter(s);
        s.lastEvent = { type: 'reveal', seat: s.turnSeat, msg: '카드 공개! 이야기꾼의 카드라고 생각하는 쪽에 투표하세요.' };
      }
      bumpSeq(s);
      return okState(s);
    }
    if (s.phase === 'vote') {
      if (type !== 'vote' && type !== 'guess') return { ok: false, error: 'bad_phase', state: state };
      var slot = num(action.slot != null ? action.slot : action.idx, -1);
      if (!(slot >= 0 && slot < s.reveal.length)) return { ok: false, error: 'bad_slot', state: state };
      if (s.revealOwner[slot] === seat) return { ok: false, error: 'cannot_vote_own_card', state: state };
      if (s.votes[seat] >= 0) return { ok: false, error: 'already_voted', state: state };
      s.votes[seat] = slot;
      var nv = dxNextVoter(s);
      if (nv >= 0) {
        s.turnSeat = nv;
        s.lastEvent = { type: 'vote', seat: seat, msg: s.players[seat].name + ' 님이 투표했어요.' };
      } else {
        dxResolve(s);
      }
      bumpSeq(s);
      return okState(s);
    }
    return { ok: false, error: 'bad_phase', state: state };
  }
  function dxProject(state, seat) {
    if (!state || typeof state !== 'object') return null;
    var p = clone(state);
    var sv = (typeof seat === 'number' && seat >= 0 && seat < p.n) ? seat : -1;
    var revealed = p.phase === 'roundEnd' || p.phase === 'over';
    var n = p.n;
    p.players = state.players.map(function (pl, i) {
      var q = { name: pl.name, bot: pl.bot, score: pl.score, hand: (i === sv) ? pl.hand.slice() : [], handCount: pl.hand.length };
      return q;
    });
    p.pile = [];
    p.pileCount = state.pile.length;
    p.discardCount = state.discard.length;
    if (!revealed) {
      if (!(sv >= 0 && sv === state.storyteller)) p.secretCard = -1;
      p.submittedCard = state.submittedCard.map(function (c, i) { return (i === sv && i !== state.storyteller) ? c : -1; });
      p.revealOwner = state.revealOwner.map(function () { return -1; });
      p.votes = state.votes.map(function (v, i) { return (i === sv && state.phase === 'vote') ? v : -1; });
      p.roundResult = { correct: 0, gains: fill(state.n, 0), storytellerCard: -1, msg: '' };
    }
    p.viewer = sv;
    p.amStoryteller = sv >= 0 && sv === state.storyteller;
    p.isMyTurn = sv >= 0 && state.turnSeat === sv;
    p.canClue = p.phase === 'clue' && p.amStoryteller;
    p.canSubmit = p.phase === 'submit' && p.isMyTurn;
    p.canVote = p.phase === 'vote' && p.isMyTurn;
    p.canNext = p.phase === 'roundEnd';
    p.allRevealed = revealed;
    return p;
  }
  function dxNormalize(st) {
    if (!st || typeof st !== 'object') return null;
    var s = clone(st);
    s.v = VERSION; s.key = 'dixit';
    s.gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
    var cfg = dxModeCfg(s.gameMode);
    s.maxRounds = cfg.maxRounds; s.targetScore = cfg.targetScore; s.handSize = cfg.handSize;
    function cardId(v) { return clampInt(v, 0, DX_CARDS.length - 1, 0); }
    s.players = toArr(s.players).map(function (p) {
      p = (p && typeof p === 'object') ? p : {};
      return {
        name: String(p.name == null ? '플레이어' : p.name), bot: !!p.bot,
        score: num(p.score, 0),
        hand: toArr(p.hand).map(cardId)
      };
    });
    if (!s.players.length) s.players = [{ name: '플레이어1', bot: false, score: 0, hand: [] }, { name: '플레이어2', bot: false, score: 0, hand: [] }, { name: '플레이어3', bot: false, score: 0, hand: [] }];
    if (s.players.length > 6) s.players = s.players.slice(0, 6);
    s.n = s.players.length;
    var n = s.n;
    s.pile = toArr(s.pile).map(cardId).filter(function (x) { return x >= 0; });
    s.discard = toArr(s.discard).map(cardId).filter(function (x) { return x >= 0; });
    s.round = clampInt(s.round, 1, s.maxRounds, 1);
    s.storyteller = clampInt(s.storyteller, 0, n - 1, 0);
    s.clue = String(s.clue == null ? '' : s.clue);
    s.secretCard = clampInt(s.secretCard, -1, DX_CARDS.length - 1, -1);
    s.submittedCard = seatArr(s.submittedCard, n, function (i, v) { return clampInt(v, -1, DX_CARDS.length - 1, -1); });
    s.reveal = toArr(s.reveal).map(cardId);
    s.revealOwner = toArr(s.revealOwner).map(function (x) { return clampInt(x, 0, n - 1, 0); });
    while (s.revealOwner.length < s.reveal.length) s.revealOwner.push(0);
    if (s.revealOwner.length > s.reveal.length) s.revealOwner = s.revealOwner.slice(0, s.reveal.length);
    s.votes = seatArr(s.votes, n, function (i, v) { return clampInt(v, -1, n - 1, -1); });
    var rr = (s.roundResult && typeof s.roundResult === 'object') ? s.roundResult : {};
    s.roundResult = {
      correct: Math.max(0, num(rr.correct, 0)),
      gains: seatArr(rr.gains, n, function (i, v) { return num(v, 0); }),
      storytellerCard: clampInt(rr.storytellerCard, -1, DX_CARDS.length - 1, -1),
      msg: String(rr.msg == null ? '' : rr.msg)
    };
    s.phase = ['clue', 'submit', 'vote', 'roundEnd', 'over'].indexOf(s.phase) >= 0 ? s.phase : 'clue';
    s.turnSeat = clampInt(s.turnSeat, 0, n - 1, 0);
    s.seq = num(s.seq, 0);
    s.winner = clampInt(s.winner, -1, n - 1, -1);
    s.tied = toArr(s.tied).map(function (x) { return clampInt(x, 0, n - 1, 0); });
    s.winnerTeam = '';
    var le = (s.lastEvent && typeof s.lastEvent === 'object') ? s.lastEvent : {};
    s.lastEvent = { type: String(le.type == null ? '' : le.type), seat: num(le.seat, -1), msg: String(le.msg == null ? '' : le.msg) };
    return s;
  }
  function dxBot(state, seat, rng) {
    var r = rng || Math.random;
    if (!state || state.phase === 'over') return null;
    seat = Number(seat);
    if (state.phase === 'roundEnd') return seat === 0 ? { type: 'next' } : null;
    if (seat !== state.turnSeat) return null;
    if (state.phase === 'clue') {
      if (seat !== state.storyteller) return null;
      var hand = state.players[seat].hand;
      if (!hand.length) return null;
      var card = hand[pickIdx(r, hand.length)];
      var line = DX_CLUE_LINES[pickIdx(r, DX_CLUE_LINES.length)];
      return { type: 'clue', card: card, text: line };
    }
    if (state.phase === 'submit') {
      var hand2 = state.players[seat].hand;
      if (!hand2.length) return null;
      return { type: 'submit', card: hand2[pickIdx(r, hand2.length)] };
    }
    if (state.phase === 'vote') {
      var targetSlot = -1, mySlot = -1, i;
      for (i = 0; i < state.reveal.length; i++) {
        if (state.revealOwner[i] === state.storyteller) targetSlot = i;
        if (state.revealOwner[i] === seat) mySlot = i;
      }
      var options = [];
      for (i = 0; i < state.reveal.length; i++) if (i !== mySlot) options.push(i);
      if (!options.length) return null;
      var pick;
      if (targetSlot >= 0 && targetSlot !== mySlot && r() < 0.65) pick = targetSlot;
      else pick = options[pickIdx(r, options.length)];
      if (pick === mySlot) pick = options[pickIdx(r, options.length)];
      return { type: 'vote', slot: pick };
    }
    return null;
  }
  var META_DX = {
    key: 'dixit', name: '이야기 그림카드', emoji: '🎨',
    genre: 'deduce', genreName: '추리·스토리텔링',
    min: 3, max: 6, minP: 3, maxP: 6, bots: true, botTarget: 4, minutes: 15, isNew: true,
    desc: '한 줄 힌트와 그림카드로 마음을 주고받는 이야기 추리 게임',
    intro: '오리지널 카드 96장 중 이야기꾼이 카드 한 장을 고르고 한 줄 힌트를 말합니다. 모두가 힌트에 어울리는 카드를 한 장씩 내고, 섞인 카드 중 이야기꾼의 카드를 투표로 찾아내세요. 정답이 한 명도 없거나 전원이 맞히면 이야기꾼은 점수를 못 받습니다!',
    tags: ['디싯', '그림카드', '이야기', '힌트', '투표', '창의력', '3~6인', 'dixit'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '목표 15점 · 손패 4장' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '목표 30점 · 손패 5장' }
    }
  };
  var PLUGIN_DX = buildPlugin(META_DX, {
    createState: dxCreate, applyAction: dxApply, projectForPlayer: dxProject,
    normalize: dxNormalize, nextBotAction: dxBot
  });

  /* =====================================================================
     4) WONDERS7 — 🏛️ 고대 7대 불가사의 (3~7인)
        자원 5종(목재·점토·석재·유리·천) · 과학 심볼 3종(제곱 + 3종 세트 +7)
        군사력: 시대 종료 시 양옆 이웃과 방어막 비교(+시대 점수) · 상업/길드/불가사의 3단계 건설.
        시대별 7장 드래프트(한 명씩 고르고 손패 전달 — 1시대 왼쪽, 2시대 오른쪽, 3시대 왼쪽).
        ⚡ speed: 2시대 압축  /  👑 classic: 3시대 정통.
     ===================================================================== */
  var W7_RES = ['목재', '점토', '석재', '유리', '천'];
  var W7_SCI = ['바퀴', '약초', '악보'];
  function w7Tpl(id, name, cost, give, vp, sci, shields, coins, guild) {
    return {
      c: id, name: name,
      cost: cost || [0, 0, 0, 0, 0],
      give: give || [0, 0, 0, 0, 0],
      vp: vp || 0, sci: (sci == null ? -1 : sci), shields: shields || 0, coins: coins || 0,
      guild: guild || ''
    };
  }
  var W7_CARDS = {
    1: [
      w7Tpl('a1_wood', '벌목장', null, [1, 0, 0, 0, 0]),
      w7Tpl('a1_clay', '점토 채굴장', null, [0, 1, 0, 0, 0]),
      w7Tpl('a1_stone', '채석장', null, [0, 0, 1, 0, 0]),
      w7Tpl('a1_glass', '유리 공방', null, [0, 0, 0, 1, 0]),
      w7Tpl('a1_cloth', '직조 공방', null, [0, 0, 0, 0, 1]),
      w7Tpl('a1_wood2', '탄벌목장', null, [2, 0, 0, 0, 0]),
      w7Tpl('a1_clay2', '벽돌 가마', null, [0, 2, 0, 0, 0]),
      w7Tpl('a1_sci0', '별자리 관측소', [1, 0, 0, 0, 0], null, 0, 0),
      w7Tpl('a1_sci1', '약초 정원', [0, 0, 1, 0, 0], null, 0, 1),
      w7Tpl('a1_sci2', '악보 서재', [0, 0, 0, 0, 1], null, 0, 2),
      w7Tpl('a1_mil1', '성벽 수비대', [0, 1, 0, 0, 0], null, 0, -1, 1),
      w7Tpl('a1_mil2', '경비 초소', [1, 0, 0, 0, 0], null, 1, -1, 1),
      w7Tpl('a1_vp1', '시장 광장', [0, 0, 1, 0, 0], null, 3),
      w7Tpl('a1_vp2', '극장', [1, 1, 0, 0, 0], null, 2, -1, 0, 1),
      w7Tpl('a1_com1', '여관', [1, 0, 0, 0, 0], null, 0, -1, 0, 2),
      w7Tpl('a1_com2', '가죽 상단', [0, 1, 0, 0, 0], null, 1, -1, 0, 1)
    ],
    2: [
      w7Tpl('a2_lumber', '제재소', [1, 0, 0, 0, 0], [2, 0, 0, 0, 0]),
      w7Tpl('a2_brick', '대형 벽돌 가마', [0, 1, 0, 0, 0], [0, 2, 0, 0, 0]),
      w7Tpl('a2_quarry', '대리석 광산', [0, 0, 1, 0, 0], [0, 0, 2, 0, 0]),
      w7Tpl('a2_glass', '예술 유리 공방', [1, 0, 0, 0, 0], [0, 0, 0, 2, 0]),
      w7Tpl('a2_cloth', '염색 직조소', [0, 1, 0, 0, 0], [0, 0, 0, 0, 2]),
      w7Tpl('a2_duo', '조합 공방', [1, 1, 0, 0, 0], [1, 1, 0, 0, 0]),
      w7Tpl('a2_sci0', '천문대', [1, 0, 0, 0, 0], null, 1, 0),
      w7Tpl('a2_sci1', '연금술 실험실', [0, 0, 1, 0, 0], null, 1, 1),
      w7Tpl('a2_sci2', '대성당 합창단', [0, 0, 0, 0, 1], null, 1, 2),
      w7Tpl('a2_lib', '학사원', [1, 0, 1, 0, 0], null, 2, 2),
      w7Tpl('a2_mil1', '기사단 훈련장', [0, 1, 1, 0, 0], null, 0, -1, 2),
      w7Tpl('a2_mil2', '성채', [1, 0, 1, 0, 0], null, 1, -1, 2),
      w7Tpl('a2_vp1', '대극장', [1, 1, 0, 0, 0], null, 5),
      w7Tpl('a2_vp2', '사원', [0, 0, 1, 0, 1], null, 4, -1, 0, 1),
      w7Tpl('a2_com1', '상인 회관', [1, 0, 0, 0, 0], null, 1, -1, 0, 3),
      w7Tpl('a2_com2', '카라반 숙소', [0, 1, 0, 0, 0], null, 2, -1, 0, 2)
    ],
    3: [
      w7Tpl('a3_lumber', '대목재 상회', [1, 1, 0, 0, 0], [3, 0, 0, 0, 0]),
      w7Tpl('a3_stone', '왕실 채석장', [0, 1, 1, 0, 0], [0, 0, 3, 0, 0]),
      w7Tpl('a3_glass', '유리 대공방', [1, 0, 0, 0, 0], [0, 0, 0, 2, 0]),
      w7Tpl('a3_sci0', '왕립 천문원', [1, 0, 0, 1, 0], null, 2, 0),
      w7Tpl('a3_sci1', '왕실 약학원', [0, 0, 1, 0, 1], null, 2, 1),
      w7Tpl('a3_sci2', '대성당 오르간', [1, 0, 0, 0, 1], null, 2, 2),
      w7Tpl('a3_mil1', '왕궁 근위대', [0, 1, 1, 0, 0], null, 0, -1, 3),
      w7Tpl('a3_mil2', '요새', [1, 1, 0, 0, 0], null, 2, -1, 2),
      w7Tpl('a3_vp1', '대성당', [1, 0, 1, 1, 0], null, 7),
      w7Tpl('a3_vp2', '왕궁', [0, 1, 1, 1, 0], null, 6, -1, 0, 2),
      w7Tpl('a3_guild_sci', '학자 길드', [0, 0, 1, 0, 1], null, 0, -1, 0, 0, 'sci'),
      w7Tpl('a3_guild_mil', '용병 길드', [1, 1, 0, 0, 0], null, 0, -1, 0, 0, 'mil'),
      w7Tpl('a3_guild_trade', '상인 길드', [1, 0, 0, 0, 1], null, 0, -1, 0, 0, 'trade'),
      w7Tpl('a3_com1', '국제 시장', [1, 0, 0, 0, 0], null, 1, -1, 0, 4),
      w7Tpl('a3_com2', '보물 창고', [0, 1, 0, 0, 0], null, 2, -1, 0, 3),
      w7Tpl('a3_vp3', '개선문', [1, 0, 1, 0, 0], null, 5, -1, 0, 1)
    ]
  };
  var W7_WONDERS = [
    { name: '달빛 정원', stages: [
      { cost: [0, 1, 0, 0, 0], vp: 0, shields: 0, coins: 3, sci: -1 },
      { cost: [1, 0, 1, 0, 0], vp: 4, shields: 0, coins: 0, sci: -1 },
      { cost: [1, 0, 1, 1, 0], vp: 7, shields: 0, coins: 0, sci: -1 }
    ] },
    { name: '노을의 등대', stages: [
      { cost: [1, 0, 0, 0, 0], vp: 3, shields: 0, coins: 0, sci: -1 },
      { cost: [0, 1, 1, 0, 0], vp: 0, shields: 2, coins: 0, sci: -1 },
      { cost: [1, 1, 0, 1, 0], vp: 8, shields: 0, coins: 0, sci: -1 }
    ] },
    { name: '구름 신전', stages: [
      { cost: [0, 0, 1, 0, 0], vp: 0, shields: 0, coins: 4, sci: -1 },
      { cost: [1, 0, 0, 0, 1], vp: 0, shields: 0, coins: 0, sci: 0 },
      { cost: [0, 1, 1, 0, 1], vp: 7, shields: 0, coins: 0, sci: -1 }
    ] },
    { name: '별의 탑', stages: [
      { cost: [1, 0, 0, 0, 0], vp: 0, shields: 0, coins: 0, sci: 1 },
      { cost: [1, 0, 1, 0, 0], vp: 4, shields: 0, coins: 0, sci: -1 },
      { cost: [0, 1, 1, 1, 0], vp: 8, shields: 0, coins: 0, sci: -1 }
    ] },
    { name: '바람의 다리', stages: [
      { cost: [0, 1, 0, 0, 0], vp: 1, shields: 1, coins: 0, sci: -1 },
      { cost: [0, 0, 1, 1, 0], vp: 0, shields: 0, coins: 4, sci: -1 },
      { cost: [1, 1, 0, 0, 1], vp: 7, shields: 0, coins: 0, sci: -1 }
    ] }
  ];
  function w7Afford(me, cost) {
    var missing = 0;
    for (var r = 0; r < 5; r++) if (cost[r] > me.res[r]) missing += cost[r] - me.res[r];
    var coinNeed = missing * 2;
    return { ok: me.coins >= coinNeed, missing: missing, coinNeed: coinNeed };
  }
  function w7Pay(me, cost) {
    for (var r = 0; r < 5; r++) {
      var take = Math.min(me.res[r], cost[r]);
      me.res[r] -= take;
      var miss = cost[r] - take;
      me.coins -= miss * 2;
    }
  }
  function w7ApplyTpl(me, t) {
    for (var r = 0; r < 5; r++) me.res[r] += t.give[r];
    me.coins += t.coins;
    me.shields += t.shields;
    me.vp += t.vp;
    if (t.sci >= 0) me.sci[t.sci] += 1;
    if (t.guild) me.guilds.push(t.guild);
    me.cards.push(t.c);
  }
  function w7ApplyStage(me, st) {
    me.coins += st.coins;
    me.shields += st.shields;
    me.vp += st.vp;
    if (st.sci >= 0) me.sci[st.sci] += 1;
  }
  function w7SciScore(sci) {
    var sc = sci[0] * sci[0] + sci[1] * sci[1] + sci[2] * sci[2];
    var sets = Math.min(sci[0], Math.min(sci[1], sci[2]));
    return sc + 7 * sets;
  }
  function w7GuildScore(pl) {
    var v = 0;
    for (var g = 0; g < pl.guilds.length; g++) {
      var k = pl.guilds[g];
      if (k === 'sci') v += pl.sci[0] + pl.sci[1] + pl.sci[2];
      else if (k === 'mil') v += pl.shields;
      else if (k === 'trade') v += Math.floor(pl.coins / 2);
    }
    return v;
  }
  function w7Scores(s) {
    var out = [];
    for (var i = 0; i < s.n; i++) {
      var pl = s.players[i];
      out.push(pl.vp + pl.milVp + w7SciScore(pl.sci) + Math.floor(pl.coins / 3) + w7GuildScore(pl));
    }
    return out;
  }
  function w7DealAge(s, r) {
    var need = 7 * s.n, tpls = W7_CARDS[s.age], list = [];
    for (var i = 0; i < need; i++) list.push(i % tpls.length);
    shuffleArr(list, r);
    var hands = [];
    for (var p = 0; p < s.n; p++) hands.push(list.slice(p * 7, p * 7 + 7));
    s.hands = hands;
  }
  function w7PassHands(s) {
    var n = s.n, dir = s.passDir, nh = [];
    for (var i = 0; i < n; i++) nh.push([]);
    for (i = 0; i < n; i++) nh[(i + dir + n) % n] = s.hands[i];
    s.hands = nh;
  }
  function w7ResolveAge(s, r) {
    var n = s.n, val = s.age, i;
    for (i = 0; i < n; i++) {
      var me = s.players[i];
      var left = (i - 1 + n) % n, right = (i + 1) % n;
      if (me.shields > s.players[left].shields) me.milVp += val;
      else if (me.shields < s.players[left].shields) me.milVp -= val;
      if (me.shields > s.players[right].shields) me.milVp += val;
      else if (me.shields < s.players[right].shields) me.milVp -= val;
    }
    s.ageLog.push(s.age + '시대 군사력 판정 완료');
    if (s.age < s.totalAges) {
      s.age += 1;
      s.pickRound = 0; s.pickSeat = 0;
      s.passDir = (s.age % 2 === 1) ? 1 : -1;
      w7DealAge(s, r || Math.random);
      s.lastEvent = { type: 'age', seat: -1, msg: s.age + '시대 시작! 새 손패 7장이 배분됐어요.' };
    } else {
      w7Finish(s);
    }
  }
  function w7Finish(s) {
    s.scores = w7Scores(s);
    var best = -1e9, winners = [], i;
    for (i = 0; i < s.n; i++) {
      if (s.scores[i] > best) { best = s.scores[i]; winners = [i]; }
      else if (s.scores[i] === best) winners.push(i);
    }
    s.phase = 'over';
    s.winner = winners.length === 1 ? winners[0] : -1;
    s.tied = winners.length > 1 ? winners : [];
    s.lastEvent = { type: 'end', seat: s.winner, msg: '문명 완성! 최고 점수 ' + best + '점 — ' + (winners.length === 1 ? s.players[winners[0]].name + ' 님 승리!' : '공동 우승!') };
  }
  function w7Create(players, setup, rng) {
    var r = rng || Math.random;
    setup = setup || {};
    var ro = roster(players, setup, 3, 7);
    var gameMode = modeOf(setup);
    var n = ro.n, i;
    var wonderOrder = [];
    for (i = 0; i < W7_WONDERS.length; i++) wonderOrder.push(i);
    shuffleArr(wonderOrder, r);
    var playersArr = [];
    for (i = 0; i < n; i++) {
      playersArr.push({
        name: ro.names[i], bot: !!ro.bots[i],
        coins: 3, res: [0, 0, 0, 0, 0], sci: [0, 0, 0], shields: 0, vp: 0, milVp: 0,
        cards: [], guilds: [], wonder: wonderOrder[i % wonderOrder.length], wonderBuilt: 0
      });
    }
    var s = {
      v: VERSION, key: 'wonders7', gameMode: gameMode, n: n,
      players: playersArr,
      age: 1, totalAges: gameMode === 'classic' ? 3 : 2,
      pickRound: 0, pickSeat: 0, passDir: 1,
      hands: [],
      phase: 'draft',
      scores: fill(n, 0),
      ageLog: [],
      seq: 0, winner: -1, tied: [], winnerTeam: '',
      lastEvent: { type: '', seat: -1, msg: '' }
    };
    w7DealAge(s, r);
    s.lastEvent = { type: 'start', seat: 0, msg: '1시대 시작! 손패 7장에서 카드를 하나씩 골라 건설·불가사의·화폐로 쓰세요.' };
    return s;
  }
  function w7Apply(state, seat, action, rng) {
    var r = rng || Math.random;
    if (!state || typeof state !== 'object') return { ok: false, error: 'bad_state' };
    if (!action || typeof action !== 'object') return badAction(state);
    if (state.phase === 'over') return { ok: false, error: 'game_over', state: state };
    var s = clone(state);
    seat = Number(seat);
    if (!(seat >= 0 && seat < s.n)) return { ok: false, error: 'bad_seat', state: state };
    var type = action.type || action.act || '';
    if (s.phase !== 'draft') return { ok: false, error: 'bad_phase', state: state };
    if (type !== 'pick' && type !== 'play') return { ok: false, error: 'bad_phase', state: state };
    if (seat !== s.pickSeat) return { ok: false, error: 'not_your_turn', state: state };
    var hand = s.hands[seat];
    var cardIdx = num(action.cardIdx != null ? action.cardIdx : action.idx, -1);
    if (!(cardIdx >= 0 && cardIdx < hand.length)) return { ok: false, error: 'bad_card', state: state };
    var tpl = W7_CARDS[s.age][hand[cardIdx]];
    var use = (action.use === 'discard' || action.use === 'wonder') ? action.use : 'build';
    var me = s.players[seat];
    var msg;
    if (use === 'build') {
      var aff = w7Afford(me, tpl.cost);
      if (!aff.ok) return { ok: false, error: 'cannot_afford', state: state };
      w7Pay(me, tpl.cost);
      w7ApplyTpl(me, tpl);
      hand.splice(cardIdx, 1);
      msg = me.name + ' 님이 「' + tpl.name + '」 건설' + (aff.coinNeed > 0 ? ' (이웃 상인에게 ' + aff.coinNeed + '코인 구매)' : '') + '.';
    } else if (use === 'wonder') {
      if (me.wonderBuilt >= 3) return { ok: false, error: 'wonder_complete', state: state };
      var st = W7_WONDERS[me.wonder].stages[me.wonderBuilt];
      var aff2 = w7Afford(me, st.cost);
      if (!aff2.ok) return { ok: false, error: 'cannot_afford', state: state };
      w7Pay(me, st.cost);
      w7ApplyStage(me, st);
      me.wonderBuilt += 1;
      hand.splice(cardIdx, 1);
      msg = me.name + ' 님이 불가사의 「' + W7_WONDERS[me.wonder].name + '」 ' + me.wonderBuilt + '단계 건설!';
    } else {
      me.coins += 3;
      hand.splice(cardIdx, 1);
      msg = me.name + ' 님이 「' + tpl.name + '」을(를) 화폐로 바꿔 +3코인.';
    }
    s.pickSeat = (s.pickSeat + 1) % s.n;
    if (s.pickSeat === 0) {
      s.pickRound += 1;
      if (s.pickRound >= 7) {
        w7ResolveAge(s, r);
        if (s.phase !== 'over') msg = msg + ' ' + s.age + '시대 시작!';
        else msg = s.lastEvent.msg;
      } else {
        w7PassHands(s);
      }
    }
    s.lastEvent = { type: 'pick', seat: seat, msg: msg };
    if (s.phase === 'over') s.lastEvent = { type: 'end', seat: s.winner, msg: s.lastEvent.type === 'end' ? s.lastEvent.msg : msg };
    bumpSeq(s);
    return okState(s);
  }
  function w7Project(state, seat) {
    if (!state || typeof state !== 'object') return null;
    var p = clone(state);
    var sv = (typeof seat === 'number' && seat >= 0 && seat < p.n) ? seat : -1;
    p.hands = state.hands.map(function (h, i) { return i === sv ? h.slice() : []; });
    p.handCounts = state.hands.map(function (h) { return h.length; });
    p.viewer = sv;
    p.isMyTurn = sv >= 0 && state.pickSeat === sv;
    p.allRevealed = p.phase === 'over';
    return p;
  }
  function w7Normalize(st) {
    if (!st || typeof st !== 'object') return null;
    var s = clone(st);
    s.v = VERSION; s.key = 'wonders7';
    s.gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
    s.totalAges = s.gameMode === 'classic' ? 3 : 2;
    s.players = toArr(s.players).map(function (p) {
      p = (p && typeof p === 'object') ? p : {};
      return {
        name: String(p.name == null ? '플레이어' : p.name), bot: !!p.bot,
        coins: num(p.coins, 0),
        res: seatArr(p.res, 5, function (i, v) { return Math.max(0, num(v, 0)); }),
        sci: seatArr(p.sci, 3, function (i, v) { return Math.max(0, num(v, 0)); }),
        shields: num(p.shields, 0), vp: num(p.vp, 0), milVp: num(p.milVp, 0),
        cards: toArr(p.cards).map(function (x) { return String(x == null ? '' : x); }),
        guilds: toArr(p.guilds).map(function (x) { return String(x == null ? '' : x); }),
        wonder: clampInt(p.wonder, 0, W7_WONDERS.length - 1, 0),
        wonderBuilt: clampInt(p.wonderBuilt, 0, 3, 0)
      };
    });
    if (s.players.length < 3) {
      while (s.players.length < 3) s.players.push({ name: '플레이어' + (s.players.length + 1), bot: false, coins: 3, res: [0, 0, 0, 0, 0], sci: [0, 0, 0], shields: 0, vp: 0, milVp: 0, cards: [], guilds: [], wonder: s.players.length % W7_WONDERS.length, wonderBuilt: 0 });
    }
    if (s.players.length > 7) s.players = s.players.slice(0, 7);
    s.n = s.players.length;
    var n = s.n;
    s.age = clampInt(s.age, 1, s.totalAges, 1);
    s.pickRound = clampInt(s.pickRound, 0, 7, 0);
    s.pickSeat = clampInt(s.pickSeat, 0, n - 1, 0);
    s.passDir = num(s.passDir, 1) === -1 ? -1 : 1;
    s.hands = seatArr(s.hands, n, function (i, v) { return toArr(v).map(function (x) { return clampInt(x, 0, 15, 0); }); });
    s.phase = s.phase === 'over' ? 'over' : 'draft';
    s.scores = seatArr(s.scores, n, function (i, v) { return num(v, 0); });
    s.ageLog = toArr(s.ageLog).map(function (x) { return String(x == null ? '' : x); });
    s.seq = num(s.seq, 0);
    s.winner = clampInt(s.winner, -1, n - 1, -1);
    s.tied = toArr(s.tied).map(function (x) { return clampInt(x, 0, n - 1, 0); });
    s.winnerTeam = '';
    var le = (s.lastEvent && typeof s.lastEvent === 'object') ? s.lastEvent : {};
    s.lastEvent = { type: String(le.type == null ? '' : le.type), seat: num(le.seat, -1), msg: String(le.msg == null ? '' : le.msg) };
    return s;
  }
  function w7CardValue(me, t) {
    var val = t.vp * 1.0 + (t.sci >= 0 ? 3.2 : 0) + t.shields * 1.1 + t.coins * 0.55;
    val += (t.give[0] + t.give[1] + t.give[2] + t.give[3] + t.give[4]) * 1.0;
    if (t.guild === 'sci') val += (me.sci[0] + me.sci[1] + me.sci[2]) * 0.5 + 2.0;
    else if (t.guild === 'mil') val += me.shields * 0.5 + 2.0;
    else if (t.guild === 'trade') val += Math.floor(me.coins / 2) * 0.5 + 2.0;
    return val;
  }
  function w7Bot(state, seat, rng) {
    var r = rng || Math.random;
    if (!state || state.phase !== 'draft') return null;
    seat = Number(seat);
    if (seat !== state.pickSeat) return null;
    var hand = state.hands[seat];
    if (!hand.length) return null;
    var me = state.players[seat];
    var tpls = W7_CARDS[state.age];
    var best = null, bestScore = -1e9, i;
    for (i = 0; i < hand.length; i++) {
      var t = tpls[hand[i]];
      var aff = w7Afford(me, t.cost);
      if (aff.ok) {
        var val = w7CardValue(me, t) - aff.coinNeed * 0.35 + r() * 0.4;
        if (val > bestScore) { bestScore = val; best = { type: 'pick', cardIdx: i, use: 'build' }; }
      }
      if (me.wonderBuilt < 3) {
        var st = W7_WONDERS[me.wonder].stages[me.wonderBuilt];
        var aff2 = w7Afford(me, st.cost);
        if (aff2.ok) {
          var wval = 4.2 + st.vp * 1.0 + st.shields * 0.8 + st.coins * 0.5 + (st.sci >= 0 ? 3 : 0) - aff2.coinNeed * 0.35 + r() * 0.4;
          if (wval > bestScore) { bestScore = wval; best = { type: 'pick', cardIdx: i, use: 'wonder' }; }
        }
      }
      var dval = 2.4 + r() * 0.4;
      if (dval > bestScore) { bestScore = dval; best = { type: 'pick', cardIdx: i, use: 'discard' }; }
    }
    return best;
  }
  var META_W7 = {
    key: 'wonders7', name: '고대 7대 불가사의', emoji: '🏛️',
    genre: 'strategy', genreName: '전략·드래프트',
    min: 3, max: 7, minP: 3, maxP: 7, bots: true, botTarget: 4, minutes: 25, isNew: true,
    desc: '시대별 카드 드래프트로 자원·과학·군사·불가사의 문명을 키우는 전략 게임',
    intro: '시대마다 손패 7장을 이웃에게 돌려 가며 카드 한 장씩 고릅니다. 카드를 건설하거나, 불가사의 3단계를 올리거나, 화폐로 바꾸세요. 과학은 같은 심볼 제곱과 3종 세트에 점수를 주고, 군사력은 시대 끝에 양옆 이웃과 비교해 점수를 주고받습니다.',
    tags: ['7원더스', '문명', '드래프트', '자원', '과학', '전략', '3~7인', 'wonders7'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '2시대 압축 · 2×7장 드래프트' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '3시대 정통 · 3×7장 드래프트' }
    }
  };
  var PLUGIN_W7 = buildPlugin(META_W7, {
    createState: w7Create, applyAction: w7Apply, projectForPlayer: w7Project,
    normalize: w7Normalize, nextBotAction: w7Bot
  });

  /* =====================================================================
     5) TABULA — 🐺 보름달의 늑대 (5~10인 · 마피아 확장형)
        밤: 보디가드 보호 → 늑대인간 습격 → 마녀(살리기·독약) → 선지자 조사 (역할별 비밀 행동 완전 마스킹)
        낮: 사망 발표 → (사냥꾼 발포) → 지목 투표(촌장 2표) → 처형 → 유언 → 밤.
        ⚡ speed: 늑대 1(7인 이상 2) + 선지자 + 주민 · 단축 밤  /  👑 classic: 보디가드·마녀·사냥꾼·촌장 풀 특수직.
     ===================================================================== */
  var TB_ROLES = ['늑대인간', '선지자', '보디가드', '마녀', '사냥꾼', '촌장', '주민'];
  var TB_LAST_WORDS = ['마을의 평화를 빕니다…', '내가 본 것을 믿어 주세요!', '저를 죽인 자를 기억해 주세요.', '부디 늑대를 찾아내세요.', '좋은 밤 되세요…'];
  function tbRoleList(mode, n, r) {
    var list = [];
    if (mode === 'classic') {
      var comp = {
        5: ['늑대인간', '선지자', '보디가드', '마녀', '주민'],
        6: ['늑대인간', '선지자', '보디가드', '마녀', '사냥꾼', '주민'],
        7: ['늑대인간', '선지자', '보디가드', '마녀', '사냥꾼', '촌장', '주민'],
        8: ['늑대인간', '늑대인간', '선지자', '보디가드', '마녀', '사냥꾼', '촌장', '주민'],
        9: ['늑대인간', '늑대인간', '선지자', '보디가드', '마녀', '사냥꾼', '촌장', '주민', '주민'],
        10: ['늑대인간', '늑대인간', '선지자', '보디가드', '마녀', '사냥꾼', '촌장', '주민', '주민', '주민']
      };
      list = comp[n].slice();
    } else {
      list.push('늑대인간');
      if (n >= 7) list.push('늑대인간');
      list.push('선지자');
      while (list.length < n) list.push('주민');
    }
    return shuffleArr(list, r);
  }
  function tbAliveSeats(s) {
    var out = [];
    for (var i = 0; i < s.n; i++) if (s.players[i].alive) out.push(i);
    return out;
  }
  function tbSeatWithRole(s, role) {
    for (var i = 0; i < s.n; i++) if (s.roles[i] === role) return i;
    return -1;
  }
  function tbActorForStep(s, step) {
    var role = step === 'bodyguard' ? '보디가드' : (step === 'wolves' ? '늑대인간' : (step === 'witch' ? '마녀' : (step === 'seer' ? '선지자' : '')));
    if (!role) return -1;
    for (var i = 0; i < s.n; i++) if (s.players[i].alive && s.roles[i] === role) return i;
    return -1;
  }
  function tbNightOrder(mode) { return mode === 'classic' ? ['bodyguard', 'wolves', 'witch', 'seer'] : ['wolves', 'seer']; }
  function tbGoNightStep(s, fromIdx) {
    var order = tbNightOrder(s.gameMode);
    for (var i = fromIdx; i < order.length; i++) {
      var actor = tbActorForStep(s, order[i]);
      if (actor >= 0) { s.nightStep = order[i]; s.turnSeat = actor; return true; }
    }
    s.nightStep = ''; s.turnSeat = -1;
    return false;
  }
  function tbEnd(s, team, msg) {
    s.phase = 'over';
    s.winnerTeam = team;
    s.winner = -1; s.tied = [];
    s.nightStep = ''; s.dayStep = ''; s.turnSeat = -1;
    s.lastEvent = { type: 'end', seat: -1, msg: msg };
  }
  function tbCheckWin(s) {
    var wolves = 0, alive = 0, i;
    for (i = 0; i < s.n; i++) {
      if (!s.players[i].alive) continue;
      alive += 1;
      if (s.roles[i] === '늑대인간') wolves += 1;
    }
    if (wolves === 0) { tbEnd(s, 'village', '🎉 마을의 승리! 모든 늑대인간이 사라졌어요.'); return true; }
    if (wolves >= alive - wolves) { tbEnd(s, 'wolf', '🐺 늑대인간의 승리! 마을을 장악했어요.'); return true; }
    return false;
  }
  function tbStartNight(s) {
    s.phase = 'night'; s.nightStep = ''; s.dayStep = '';
    s.nightTarget = -1; s.protectTarget = -1; s.witchSave = false; s.witchPoison = -1;
    s.lastNightDeaths = []; s.votes = fill(s.n, -1); s.voters = []; s.voteIdx = 0;
    s.executedSeat = -1; s.hunterPending = false;
    s.nightNum += 1;
    if (!tbGoNightStep(s, 0)) tbResolveNight(s);
  }
  function tbResolveNight(s) {
    var deaths = [], i;
    if (s.nightTarget >= 0 && s.players[s.nightTarget].alive) {
      var guarded = s.protectTarget === s.nightTarget;
      var saved = s.witchSave === true;
      if (!guarded && !saved) deaths.push(s.nightTarget);
    }
    if (s.witchPoison >= 0 && s.players[s.witchPoison].alive && deaths.indexOf(s.witchPoison) < 0) deaths.push(s.witchPoison);
    for (i = 0; i < deaths.length; i++) s.players[deaths[i]].alive = false;
    s.lastNightDeaths = deaths;
    s.nightTarget = -1; s.protectTarget = -1; s.witchSave = false; s.witchPoison = -1;
    var hunter = tbSeatWithRole(s, '사냥꾼');
    s.hunterPending = hunter >= 0 && deaths.indexOf(hunter) >= 0 && !s.hunterShot;
    if (deaths.length) {
      var names = [];
      for (i = 0; i < deaths.length; i++) names.push(s.players[deaths[i]].name);
      s.log.push('밤 ' + s.nightNum + ': ' + names.join(', ') + ' 님이 습격당했습니다.');
    } else {
      s.log.push('밤 ' + s.nightNum + ': 아무도 다치지 않았습니다.');
    }
    tbBeginDay(s);
  }
  function tbBeginDay(s) {
    s.phase = 'day';
    s.day += 1;
    s.votes = fill(s.n, -1); s.voters = []; s.voteIdx = 0; s.executedSeat = -1; s.lastWord = '';
    s.nightStep = '';
    if (tbCheckWin(s)) return;
    if (s.hunterPending) {
      s.dayStep = 'hunter';
      s.turnSeat = tbSeatWithRole(s, '사냥꾼');
      s.lastEvent = { type: 'day', seat: s.turnSeat, msg: s.day + '일차 아침 — 사냥꾼이 쓰러지며 마지막 발포를 준비합니다!' };
      return;
    }
    tbStartVote(s);
  }
  function tbStartVote(s) {
    s.dayStep = 'vote';
    s.voters = tbAliveSeats(s);
    s.voteIdx = 0;
    s.votes = fill(s.n, -1);
    s.turnSeat = s.voters.length ? s.voters[0] : -1;
    s.lastEvent = { type: 'day', seat: s.turnSeat, msg: s.day + '일차 낮 — 생존자 ' + s.voters.length + '명, 지목 투표를 시작합니다.' };
  }
  function tbTally(s) {
    var n = s.n, tally = fill(n, 0), i;
    for (i = 0; i < s.voters.length; i++) {
      var v = s.voters[i];
      var t = s.votes[v];
      if (t >= 0 && t < n && s.players[t] && s.players[t].alive) {
        var w = (s.roles[v] === '촌장' && s.players[v].alive) ? 2 : 1;
        tally[t] += w;
      }
    }
    var max = 0;
    for (i = 0; i < n; i++) if (tally[i] > max) max = tally[i];
    if (max <= 0) return -1;
    var tops = [];
    for (i = 0; i < n; i++) if (tally[i] === max) tops.push(i);
    return tops.length === 1 ? tops[0] : -1;
  }
  function tbAfterDay(s) {
    if (tbCheckWin(s)) return;
    if (s.day >= s.maxDays) { tbEnd(s, 'wolf', '🌙 마을이 시간 안에 늑대를 찾지 못했습니다. 늑대인간의 승리!'); return; }
    tbStartNight(s);
  }
  function tbVotesDone(s) {
    var ex = tbTally(s);
    if (ex >= 0) {
      s.executedSeat = ex;
      s.players[ex].alive = false;
      s.log.push(s.day + '일차: ' + s.players[ex].name + ' 님이 처형됐습니다.');
      var hunter = tbSeatWithRole(s, '사냥꾼');
      if (hunter === ex && !s.hunterShot) {
        s.dayStep = 'hunter'; s.turnSeat = ex; s.hunterPending = true;
        s.lastEvent = { type: 'vote', seat: ex, msg: s.players[ex].name + ' 님이 처형됐지만 사냥꾼! 마지막 발포를 합니다.' };
      } else {
        s.dayStep = 'lastWord'; s.turnSeat = ex;
        s.lastEvent = { type: 'vote', seat: ex, msg: s.players[ex].name + ' 님이 처형됐습니다. 유언을 남기세요.' };
      }
    } else {
      s.log.push(s.day + '일차: 표가 갈려 처형 없이 넘어갔습니다.');
      s.lastEvent = { type: 'vote', seat: -1, msg: '표가 갈려 아무도 처형되지 않았습니다.' };
      tbAfterDay(s);
    }
  }
  function tbCreate(players, setup, rng) {
    var r = rng || Math.random;
    setup = setup || {};
    var ro = roster(players, setup, 5, 10);
    var gameMode = modeOf(setup);
    var n = ro.n, i;
    var playersArr = [];
    for (i = 0; i < n; i++) playersArr.push({ name: ro.names[i], bot: !!ro.bots[i], alive: true });
    var roles = tbRoleList(gameMode, n, r);
    var s = {
      v: VERSION, key: 'tabula', gameMode: gameMode, n: n,
      players: playersArr, roles: roles,
      phase: 'night', nightStep: '', dayStep: '', turnSeat: 0,
      nightNum: 0, day: 0, maxDays: gameMode === 'classic' ? 10 : 8,
      nightTarget: -1, protectTarget: -1, witchSave: false, witchPoison: -1,
      witchSaveLeft: 1, witchPoisonLeft: 1,
      hunterShot: false, hunterPending: false,
      lastNightDeaths: [], seerLog: [],
      votes: fill(n, -1), voters: [], voteIdx: 0,
      executedSeat: -1, lastWord: '',
      log: [], seq: 0, winner: -1, tied: [], winnerTeam: '',
      lastEvent: { type: 'start', seat: 0, msg: '보름달이 떴습니다… 밤이 시작됩니다.' }
    };
    tbStartNight(s);
    return s;
  }
  function tbApply(state, seat, action, rng) {
    var r = rng || Math.random;
    if (!state || typeof state !== 'object') return { ok: false, error: 'bad_state' };
    if (!action || typeof action !== 'object') return badAction(state);
    if (state.phase === 'over') return { ok: false, error: 'game_over', state: state };
    var s = clone(state);
    seat = Number(seat);
    if (!(seat >= 0 && seat < s.n)) return { ok: false, error: 'bad_seat', state: state };
    var type = action.type || action.act || '';
    if (seat !== s.turnSeat) return { ok: false, error: 'not_your_turn', state: state };

    if (s.phase === 'night') {
      var step = s.nightStep;
      var order = tbNightOrder(s.gameMode);
      var idx = order.indexOf(step);
      if (idx < 0) return { ok: false, error: 'bad_phase', state: state };
      if (step === 'bodyguard') {
        if (type !== 'protect' && type !== 'guard') return { ok: false, error: 'bad_phase', state: state };
        var bt = num(action.target, -1);
        if (!(bt >= 0 && bt < s.n) || !s.players[bt].alive || bt === seat) return { ok: false, error: 'bad_target', state: state };
        s.protectTarget = bt;
        s.lastEvent = { type: 'night', seat: seat, msg: s.players[seat].name + ' 님이 한 사람을 지키고 있습니다.' };
      } else if (step === 'wolves') {
        if (type !== 'kill' && type !== 'attack') return { ok: false, error: 'bad_phase', state: state };
        var wt = num(action.target, -1);
        if (!(wt >= 0 && wt < s.n) || !s.players[wt].alive || wt === seat) return { ok: false, error: 'bad_target', state: state };
        s.nightTarget = wt;
        s.lastEvent = { type: 'night', seat: seat, msg: '늑대인간이 몰래 먹잇감을 노리고 있습니다…' };
      } else if (step === 'witch') {
        if (type !== 'witch' && type !== 'potion') return { ok: false, error: 'bad_phase', state: state };
        var save = !!action.save;
        var poison = num(action.poison, -1);
        if (save) {
          if (s.witchSaveLeft <= 0) return { ok: false, error: 'no_save_potion', state: state };
          if (s.nightTarget < 0) return { ok: false, error: 'no_victim', state: state };
        }
        if (poison >= 0) {
          if (s.witchPoisonLeft <= 0) return { ok: false, error: 'no_poison_potion', state: state };
          if (!(poison < s.n) || !s.players[poison].alive || poison === seat || poison === s.nightTarget) return { ok: false, error: 'bad_poison_target', state: state };
        }
        if (save) { s.witchSave = true; s.witchSaveLeft -= 1; }
        if (poison >= 0) { s.witchPoison = poison; s.witchPoisonLeft -= 1; }
        s.lastEvent = { type: 'night', seat: seat, msg: '마녀가 약병을 들고 고민합니다…' };
      } else if (step === 'seer') {
        if (type !== 'inspect' && type !== 'seer') return { ok: false, error: 'bad_phase', state: state };
        var st = num(action.target, -1);
        if (!(st >= 0 && st < s.n) || !s.players[st].alive || st === seat) return { ok: false, error: 'bad_target', state: state };
        var isWolf = s.roles[st] === '늑대인간';
        s.seerLog.push({ night: s.nightNum, target: st, isWolf: isWolf });
        s.lastEvent = { type: 'night', seat: seat, msg: '선지자가 수정구슬을 들여다봅니다…' };
      }
      if (!tbGoNightStep(s, idx + 1)) tbResolveNight(s);
      bumpSeq(s);
      return okState(s);
    }
    if (s.phase === 'day') {
      if (s.dayStep === 'hunter') {
        if (type !== 'shoot') return { ok: false, error: 'bad_phase', state: state };
        var ht = num(action.target, -1);
        if (!(ht >= 0 && ht < s.n) || !s.players[ht].alive || ht === seat) return { ok: false, error: 'bad_target', state: state };
        s.players[ht].alive = false;
        s.hunterShot = true; s.hunterPending = false;
        s.log.push(s.players[seat].name + ' 사냥꾼의 최후의 발포: ' + s.players[ht].name + ' 님 사망.');
        if (tbCheckWin(s)) { bumpSeq(s); return okState(s); }
        if (s.executedSeat === seat) {
          s.dayStep = 'lastWord'; s.turnSeat = seat;
          s.lastEvent = { type: 'day', seat: seat, msg: s.players[ht].name + ' 님에게 발포! 이제 유언을 남기세요.' };
        } else {
          tbStartVote(s);
        }
        bumpSeq(s);
        return okState(s);
      }
      if (s.dayStep === 'vote') {
        if (type !== 'vote') return { ok: false, error: 'bad_phase', state: state };
        if (s.voteIdx >= s.voters.length) return { ok: false, error: 'bad_phase', state: state };
        var vt = num(action.target, -1);
        if (vt !== -1 && (!(vt >= 0 && vt < s.n) || !s.players[vt].alive || vt === seat)) return { ok: false, error: 'bad_target', state: state };
        s.votes[seat] = vt;
        s.voteIdx += 1;
        if (s.voteIdx < s.voters.length) {
          s.turnSeat = s.voters[s.voteIdx];
          s.lastEvent = { type: 'vote', seat: seat, msg: s.players[seat].name + ' 님이 ' + (vt >= 0 ? s.players[vt].name + ' 님을 지목' : '기권') + '했습니다.' };
        } else {
          tbVotesDone(s);
        }
        bumpSeq(s);
        return okState(s);
      }
      if (s.dayStep === 'lastWord') {
        if (type !== 'lastWord' && type !== 'word' && type !== 'say') return { ok: false, error: 'bad_phase', state: state };
        var lw = String(action.text != null ? action.text : '').trim().slice(0, 40);
        s.lastWord = lw;
        s.lastEvent = { type: 'lastWord', seat: seat, msg: '유언: 「' + lw + '」' };
        tbAfterDay(s);
        bumpSeq(s);
        return okState(s);
      }
    }
    return { ok: false, error: 'bad_phase', state: state };
  }
  function tbProject(state, seat) {
    if (!state || typeof state !== 'object') return null;
    var p = clone(state);
    var sv = (typeof seat === 'number' && seat >= 0 && seat < p.n) ? seat : -1;
    var revealed = p.phase === 'over';
    var myRole = sv >= 0 ? state.roles[sv] : '';
    p.roles = state.roles.map(function (rl, i) { return (i === sv || revealed) ? rl : '?'; });
    if (!revealed) {
      if (myRole !== '선지자') p.seerLog = [];
      if (myRole !== '늑대인간' && myRole !== '마녀') p.nightTarget = -1;
      if (myRole !== '보디가드') p.protectTarget = -1;
      if (myRole !== '마녀') {
        p.witchSave = false; p.witchPoison = -1; p.witchSaveLeft = 0; p.witchPoisonLeft = 0;
      }
    }
    p.viewer = sv;
    p.myRole = sv >= 0 ? state.roles[sv] : '?';
    p.amAlive = sv >= 0 ? !!state.players[sv].alive : false;
    p.isMyTurn = sv >= 0 && state.turnSeat === sv;
    p.canNightAct = p.phase === 'night' && p.isMyTurn;
    p.canVote = p.phase === 'day' && state.dayStep === 'vote' && p.isMyTurn;
    p.canShoot = p.phase === 'day' && state.dayStep === 'hunter' && p.isMyTurn;
    p.canLastWord = p.phase === 'day' && state.dayStep === 'lastWord' && p.isMyTurn;
    p.allRevealed = revealed;
    return p;
  }
  function tbNormalize(st) {
    if (!st || typeof st !== 'object') return null;
    var s = clone(st);
    s.v = VERSION; s.key = 'tabula';
    s.gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
    s.maxDays = s.gameMode === 'classic' ? 10 : 8;
    s.players = toArr(s.players).map(function (p) {
      p = (p && typeof p === 'object') ? p : {};
      return { name: String(p.name == null ? '플레이어' : p.name), bot: !!p.bot, alive: p.alive == null ? true : !!p.alive };
    });
    while (s.players.length < 5) s.players.push({ name: '플레이어' + (s.players.length + 1), bot: false, alive: true });
    if (s.players.length > 10) s.players = s.players.slice(0, 10);
    s.n = s.players.length;
    var n = s.n;
    s.roles = seatArr(s.roles, n, function (i, v) { return (typeof v === 'string' && v !== '') ? v : '주민'; });
    s.phase = (s.phase === 'day' || s.phase === 'over') ? s.phase : 'night';
    s.nightStep = ['bodyguard', 'wolves', 'witch', 'seer'].indexOf(s.nightStep) >= 0 ? s.nightStep : '';
    s.dayStep = ['hunter', 'vote', 'lastWord'].indexOf(s.dayStep) >= 0 ? s.dayStep : '';
    s.turnSeat = clampInt(s.turnSeat, -1, n - 1, 0);
    s.nightNum = Math.max(0, num(s.nightNum, 0));
    s.day = Math.max(0, num(s.day, 0));
    s.nightTarget = clampInt(s.nightTarget, -1, n - 1, -1);
    s.protectTarget = clampInt(s.protectTarget, -1, n - 1, -1);
    s.witchSave = !!s.witchSave;
    s.witchPoison = clampInt(s.witchPoison, -1, n - 1, -1);
    s.witchSaveLeft = Math.max(0, num(s.witchSaveLeft, 0));
    s.witchPoisonLeft = Math.max(0, num(s.witchPoisonLeft, 0));
    s.hunterShot = !!s.hunterShot;
    s.hunterPending = !!s.hunterPending;
    s.lastNightDeaths = toArr(s.lastNightDeaths).map(function (x) { return clampInt(x, 0, n - 1, 0); });
    s.seerLog = toArr(s.seerLog).map(function (e) {
      e = (e && typeof e === 'object') ? e : {};
      return { night: Math.max(0, num(e.night, 0)), target: clampInt(e.target, 0, n - 1, 0), isWolf: !!e.isWolf };
    });
    s.votes = seatArr(s.votes, n, function (i, v) { return clampInt(v, -1, n - 1, -1); });
    s.voters = toArr(s.voters).map(function (x) { return clampInt(x, 0, n - 1, 0); });
    s.voteIdx = clampInt(s.voteIdx, 0, s.voters.length, 0);
    s.executedSeat = clampInt(s.executedSeat, -1, n - 1, -1);
    s.lastWord = String(s.lastWord == null ? '' : s.lastWord);
    s.log = toArr(s.log).map(function (x) { return String(x == null ? '' : x); });
    s.seq = num(s.seq, 0);
    s.winner = num(s.winner, -1);
    s.tied = toArr(s.tied).map(function (x) { return num(x, 0); });
    s.winnerTeam = (s.winnerTeam === 'village' || s.winnerTeam === 'wolf') ? s.winnerTeam : '';
    var le = (s.lastEvent && typeof s.lastEvent === 'object') ? s.lastEvent : {};
    s.lastEvent = { type: String(le.type == null ? '' : le.type), seat: num(le.seat, -1), msg: String(le.msg == null ? '' : le.msg) };
    return s;
  }
  function tbBot(state, seat, rng) {
    var r = rng || Math.random;
    if (!state || state.phase === 'over') return null;
    seat = Number(seat);
    if (seat !== state.turnSeat) return null;
    var n = state.n, i;
    var aliveSeats = [], wolfSeats = [];
    for (i = 0; i < n; i++) {
      if (state.players[i].alive) aliveSeats.push(i);
      if (state.roles[i] === '늑대인간') wolfSeats.push(i);
    }
    if (state.phase === 'night') {
      var step = state.nightStep;
      if (step === 'bodyguard') {
        var bopts = aliveSeats.filter(function (x) { return x !== seat; });
        if (!bopts.length) return null;
        var seer = -1;
        for (i = 0; i < n; i++) if (state.players[i].alive && state.roles[i] === '선지자') seer = i;
        var bpick = (seer >= 0 && seer !== seat && r() < 0.6) ? seer : bopts[pickIdx(r, bopts.length)];
        return { type: 'protect', target: bpick };
      }
      if (step === 'wolves') {
        var wopts = aliveSeats.filter(function (x) { return state.roles[x] !== '늑대인간'; });
        if (!wopts.length) wopts = aliveSeats.filter(function (x) { return x !== seat; });
        if (!wopts.length) return null;
        var specials = wopts.filter(function (x) { return state.roles[x] === '선지자' || state.roles[x] === '마녀' || state.roles[x] === '보디가드'; });
        var wt = (specials.length && r() < 0.5) ? specials[pickIdx(r, specials.length)] : wopts[pickIdx(r, wopts.length)];
        return { type: 'kill', target: wt };
      }
      if (step === 'witch') {
        var save = false, poison = -1;
        if (state.nightTarget >= 0 && state.witchSaveLeft > 0) {
          var vt = state.nightTarget, vr = state.roles[vt];
          if (vr !== '늑대인간' && (vt === seat || vr === '선지자' || vr === '보디가드' || r() < 0.25)) save = true;
        }
        if (!save && state.witchPoisonLeft > 0 && r() < 0.45) {
          var popts = aliveSeats.filter(function (x) { return state.roles[x] === '늑대인간' && x !== seat && x !== state.nightTarget; });
          if (popts.length) poison = popts[pickIdx(r, popts.length)];
        }
        return { type: 'witch', save: save, poison: poison };
      }
      if (step === 'seer') {
        var sopts = aliveSeats.filter(function (x) { return x !== seat; });
        if (!sopts.length) return null;
        return { type: 'inspect', target: sopts[pickIdx(r, sopts.length)] };
      }
      return null;
    }
    if (state.phase === 'day') {
      if (state.dayStep === 'hunter') {
        var hopts = aliveSeats.filter(function (x) { return x !== seat; });
        if (!hopts.length) return null;
        var hwolves = hopts.filter(function (x) { return state.roles[x] === '늑대인간'; });
        var ht = hwolves.length ? hwolves[pickIdx(r, hwolves.length)] : hopts[pickIdx(r, hopts.length)];
        return { type: 'shoot', target: ht };
      }
      if (state.dayStep === 'vote') {
        var vopts = aliveSeats.filter(function (x) { return x !== seat; });
        if (!vopts.length) return { type: 'vote', target: -1 };
        var amWolf = state.roles[seat] === '늑대인간';
        var target;
        if (amWolf) {
          var nonWolves = vopts.filter(function (x) { return state.roles[x] !== '늑대인간'; });
          target = nonWolves.length ? nonWolves[pickIdx(r, nonWolves.length)] : vopts[pickIdx(r, vopts.length)];
        } else {
          var wAlive = vopts.filter(function (x) { return state.roles[x] === '늑대인간'; });
          if (wAlive.length && r() < 0.35) target = wAlive[pickIdx(r, wAlive.length)];
          else target = vopts[pickIdx(r, vopts.length)];
        }
        return { type: 'vote', target: target };
      }
      if (state.dayStep === 'lastWord') {
        return { type: 'lastWord', text: TB_LAST_WORDS[pickIdx(r, TB_LAST_WORDS.length)] };
      }
    }
    return null;
  }
  var META_TB = {
    key: 'tabula', name: '보름달의 늑대', emoji: '🐺',
    genre: 'social', genreName: '마피아·추리',
    min: 5, max: 10, minP: 5, maxP: 10, bots: true, botTarget: 6, minutes: 20, isNew: true,
    desc: '밤마다 습격하는 늑대인간과 특수직 마을 사람들의 밤낮 심리 추리',
    intro: '마을에 숨어든 늑대인간을 찾아내세요. 밤에는 보디가드·늑대인간·마녀·선지자가 각자 비밀 행동을 하고, 낮에는 지목 투표로 한 명을 처형합니다. 촌장은 2표, 사냥꾼은 죽으며 한 명을 끌고 갑니다.',
    tags: ['마피아', '늑대인간', '역할', '밤낮', '투표', '심리', '5~10인', 'tabula'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '간편직 — 늑대인간(7인 이상 2명)·선지자·주민, 단축 밤' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '풀 특수직 — 보디가드·마녀(살리기/독약)·사냥꾼·촌장' }
    }
  };
  var PLUGIN_TB = buildPlugin(META_TB, {
    createState: tbCreate, applyAction: tbApply, projectForPlayer: tbProject,
    normalize: tbNormalize, nextBotAction: tbBot
  });

  /* =====================================================================
     6) CLOCKTOWER — 🕰️ 종탑의 저주 (5~10인)
        스토리텔러 AI 자동 진행 · 마을주민 / 외지인 / 하수인 / 악마.
        밤: 수호자 → 사기꾼 → 악마 → 정보 역할(수정구슬지기·등대지기·기록가 / 술주정뱅이는 거짓 정보).
        낮: 밤 정보 공개 → 지명 → 투표(마을원로 2표 · 사망자는 유령 투표 1회 권리) → 처형.
        승리: 악마가 처형되면 선(마을) 승리 · 생존자 2명 이하 또는 시간 초과면 악 승리.
        ⚡ speed: 5~10인 간편판(악마 1 + 마을주민, 외지인·하수인 없음)  /  👑 classic: 표준(외지인·하수인 포함).
     ===================================================================== */
  var CT_DEMON = '종탑의 악마';
  var CT_TOWNSFOLK = ['수정구슬지기', '등대지기', '기록가', '수호자', '마을원로', '참새'];
  var CT_OUTSIDERS = ['술주정뱅이', '방랑자'];
  var CT_MINION = '사기꾼';
  var CT_INFO_KINDS = { '수정구슬지기': 'see1', '등대지기': 'see2', '기록가': 'record' };
  var CT_INFO_ROLES = ['수정구슬지기', '등대지기', '기록가'];
  var CT_COMP = {
    5: [4, 0, 0, 1], 6: [3, 1, 1, 1], 7: [4, 1, 1, 1], 8: [5, 1, 1, 1], 9: [5, 2, 1, 1], 10: [6, 2, 1, 1]
  };
  function ctRoleList(mode, n, r) {
    var list = [], i;
    var tfPool = shuffleArr(CT_TOWNSFOLK.slice(), r);
    if (mode === 'classic') {
      var c = CT_COMP[n];
      var T = c[0], O = c[1], M = c[2], D = c[3];
      for (i = 0; i < T; i++) list.push(i < tfPool.length ? tfPool[i] : '참새');
      var outs = shuffleArr(CT_OUTSIDERS.slice(), r);
      for (i = 0; i < O; i++) list.push(outs[i % outs.length]);
      for (i = 0; i < M; i++) list.push(CT_MINION);
      for (i = 0; i < D; i++) list.push(CT_DEMON);
    } else {
      var TT = n - 1;
      for (i = 0; i < TT; i++) list.push(i < tfPool.length ? tfPool[i] : '참새');
      list.push(CT_DEMON);
    }
    return shuffleArr(list, r);
  }
  function ctAliveSeats(s) {
    var out = [];
    for (var i = 0; i < s.n; i++) if (s.players[i].alive) out.push(i);
    return out;
  }
  function ctIsEvil(s, seat) { return s.roles[seat] === CT_DEMON || s.roles[seat] === CT_MINION; }
  function ctIsTownsfolk(s, seat) { return CT_TOWNSFOLK.indexOf(s.roles[seat]) >= 0; }
  function ctRoleLabel(s, seat) {
    if (s.roles[seat] === '술주정뱅이') return s.drunkFake || '수정구슬지기';
    return s.roles[seat];
  }
  function ctEnd(s, team, msg) {
    s.phase = 'over';
    s.winnerTeam = team;
    s.winner = -1; s.tied = [];
    s.dayStep = ''; s.turnSeat = -1;
    s.lastEvent = { type: 'end', seat: -1, msg: msg };
  }
  function ctCheckEnd(s) {
    var demonAlive = false, alive = 0, i;
    for (i = 0; i < s.n; i++) {
      if (!s.players[i].alive) continue;
      alive += 1;
      if (s.roles[i] === CT_DEMON) demonAlive = true;
    }
    if (!demonAlive) { ctEnd(s, 'good', '🕰️ 종탑의 저주가 풀렸습니다! 악마가 처형되어 마을의 승리!'); return true; }
    if (alive <= 2) { ctEnd(s, 'evil', '🌑 생존자가 둘뿐… 악마의 승리!'); return true; }
    return false;
  }
  function ctBuildNightActs(s) {
    var acts = [], i;
    for (i = 0; i < s.n; i++) if (s.players[i].alive && s.roles[i] === '수호자') acts.push({ seat: i, kind: 'protect' });
    for (i = 0; i < s.n; i++) if (s.players[i].alive && s.roles[i] === CT_MINION && !s.tricksterUsed) acts.push({ seat: i, kind: 'curse' });
    for (i = 0; i < s.n; i++) if (s.players[i].alive && s.roles[i] === CT_DEMON) acts.push({ seat: i, kind: 'kill' });
    for (i = 0; i < s.n; i++) {
      if (!s.players[i].alive) continue;
      if (CT_INFO_KINDS[s.roles[i]]) acts.push({ seat: i, kind: CT_INFO_KINDS[s.roles[i]] });
      else if (s.roles[i] === '술주정뱅이' && s.drunkFake && CT_INFO_KINDS[s.drunkFake]) acts.push({ seat: i, kind: CT_INFO_KINDS[s.drunkFake] });
    }
    return acts;
  }
  function ctStartNight(s) {
    s.phase = 'night'; s.dayStep = '';
    s.nightKill = -1; s.nightKillBy = -1; s.protectTarget = -1; s.curseTarget = -1;
    s.lastNightDeaths = [];
    s.nightNum += 1;
    s.dayInfo = [];
    s.nightActs = ctBuildNightActs(s);
    s.nightIdx = 0;
    if (!s.nightActs.length) { ctResolveNight(s); return; }
    s.turnSeat = s.nightActs[0].seat;
    s.lastEvent = { type: 'night', seat: s.turnSeat, msg: '밤 ' + s.nightNum + ' — 종탑 아래에서 그림자들이 움직입니다.' };
  }
  function ctResolveNight(s) {
    var deaths = [], i, k;
    if (s.nightKill >= 0 && s.nightKill !== s.protectTarget && s.players[s.nightKill].alive) {
      s.players[s.nightKill].alive = false;
      deaths.push(s.nightKill);
    }
    s.lastNightDeaths = deaths;
    if (ctCheckEnd(s)) return;
    var info = [];
    for (i = 0; i < s.n; i++) {
      var arr = toArr(s.infoLog[i]);
      for (k = 0; k < arr.length; k++) {
        if (arr[k] && arr[k].night === s.nightNum) info.push(ctRoleLabel(s, i) + ' — ' + arr[k].text);
      }
    }
    s.dayInfo = info;
    s.day += 1;
    s.phase = 'day'; s.dayStep = 'nominate';
    s.nominated = fill(s.n, false);
    s.nominations = [];
    s.votes = fill(s.n, -1); s.voters = []; s.voteIdx = 0;
    s.executed = -1;
    s.nightActs = []; s.nightIdx = 0;
    s.nightKill = -1; s.nightKillBy = -1; s.protectTarget = -1; s.curseTarget = -1;
    s.turnSeat = ctNextNominator(s);
    var deathMsg = deaths.length ? s.players[deaths[0]].name + ' 님이 밤에 사망했습니다.' : '아무도 사망하지 않았습니다.';
    s.lastEvent = { type: 'day', seat: s.turnSeat, msg: s.day + '일차 낮 — ' + deathMsg + ' 지명을 시작하세요.' };
  }
  function ctNextNominator(s) {
    for (var i = 0; i < s.n; i++) if (s.players[i].alive && !s.nominated[i]) return i;
    return -1;
  }
  function ctUniqueNominees(s) {
    var out = [];
    for (var i = 0; i < s.nominations.length; i++) {
      var t = s.nominations[i].target;
      if (out.indexOf(t) < 0) out.push(t);
    }
    return out;
  }
  function ctFinishDay(s) {
    if (ctCheckEnd(s)) return;
    if (s.day >= s.maxDays) { ctEnd(s, 'evil', '🌙 마을이 시간 안에 악마를 찾지 못했습니다. 악마의 승리!'); return; }
    ctStartNight(s);
  }
  function ctTally(s) {
    var n = s.n, tally = fill(n, 0), i, aliveCount = 0;
    for (i = 0; i < n; i++) if (s.players[i].alive) aliveCount += 1;
    var threshold = Math.floor(aliveCount / 2) + 1;
    for (i = 0; i < s.voters.length; i++) {
      var v = s.voters[i];
      var t = s.votes[v];
      if (t >= 0 && t < n) {
        var w = (s.players[v].alive && s.roles[v] === '마을원로') ? 2 : 1;
        tally[t] += w;
      }
    }
    var targets = ctUniqueNominees(s);
    var best = 0, bestT = -1, tie = false;
    for (i = 0; i < targets.length; i++) {
      var tv = tally[targets[i]];
      if (tv > best) { best = tv; bestT = targets[i]; tie = false; }
      else if (tv === best && best > 0) tie = true;
    }
    return { executed: (best >= threshold && !tie) ? bestT : -1, threshold: threshold, tally: tally, best: best };
  }
  function ctCreate(players, setup, rng) {
    var r = rng || Math.random;
    setup = setup || {};
    var ro = roster(players, setup, 5, 10);
    var gameMode = modeOf(setup);
    var n = ro.n, i;
    var playersArr = [];
    for (i = 0; i < n; i++) playersArr.push({ name: ro.names[i], bot: !!ro.bots[i], alive: true });
    var roles = ctRoleList(gameMode, n, r);
    var drunkFake = '';
    if (roles.indexOf('술주정뱅이') >= 0) drunkFake = CT_INFO_ROLES[pickIdx(r, CT_INFO_ROLES.length)];
    var s = {
      v: VERSION, key: 'clocktower', gameMode: gameMode, n: n,
      players: playersArr, roles: roles,
      drunkFake: drunkFake,
      garbled: fill(n, false), tricksterUsed: false,
      day: 0, nightNum: 0, maxDays: gameMode === 'classic' ? 6 : 5,
      phase: 'night', dayStep: '', turnSeat: 0,
      nightActs: [], nightIdx: 0,
      nightKill: -1, nightKillBy: -1, protectTarget: -1, curseTarget: -1,
      lastNightDeaths: [],
      infoLog: [], dayInfo: [],
      nominated: fill(n, false), nominations: [],
      voters: [], voteIdx: 0, votes: fill(n, -1), ghostUsed: fill(n, false),
      executed: -1,
      log: [], seq: 0, winner: -1, tied: [], winnerTeam: '',
      lastEvent: { type: 'start', seat: 0, msg: '종탑에 저주가 내렸습니다… 밤이 시작됩니다.' }
    };
    /* infoLog 는 좌석별 독립 배열이어야 한다 */
    for (i = 0; i < n; i++) s.infoLog[i] = [];
    ctStartNight(s);
    return s;
  }
  function ctPushInfo(s, seat, text) {
    s.infoLog[seat].push({ night: s.nightNum, text: text });
  }
  function ctApply(state, seat, action, rng) {
    var r = rng || Math.random;
    if (!state || typeof state !== 'object') return { ok: false, error: 'bad_state' };
    if (!action || typeof action !== 'object') return badAction(state);
    if (state.phase === 'over') return { ok: false, error: 'game_over', state: state };
    var s = clone(state);
    seat = Number(seat);
    if (!(seat >= 0 && seat < s.n)) return { ok: false, error: 'bad_seat', state: state };
    var type = action.type || action.act || '';
    if (seat !== s.turnSeat) return { ok: false, error: 'not_your_turn', state: state };

    if (s.phase === 'night') {
      var act = s.nightActs[s.nightIdx];
      if (!act || act.seat !== seat) return { ok: false, error: 'bad_phase', state: state };
      var kind = act.kind;
      var garbledNow = (s.roles[seat] === '술주정뱅이') || s.garbled[seat] === true;
      if (kind === 'protect') {
        if (type !== 'protect') return { ok: false, error: 'bad_phase', state: state };
        var pt = num(action.target, -1);
        if (!(pt >= 0 && pt < s.n) || !s.players[pt].alive || pt === seat) return { ok: false, error: 'bad_target', state: state };
        s.protectTarget = pt;
        s.lastEvent = { type: 'night', seat: seat, msg: '수호자가 한 사람 곁을 지킵니다.' };
      } else if (kind === 'curse') {
        if (type !== 'curse') return { ok: false, error: 'bad_phase', state: state };
        var ct = num(action.target, -1);
        if (!(ct >= 0 && ct < s.n) || !s.players[ct].alive || ct === seat) return { ok: false, error: 'bad_target', state: state };
        s.curseTarget = ct;
        s.garbled[ct] = true;
        s.tricksterUsed = true;
        s.lastEvent = { type: 'night', seat: seat, msg: '사기꾼이 한 사람의 정보를 뒤틀어 놓았습니다.' };
      } else if (kind === 'kill') {
        if (type !== 'kill') return { ok: false, error: 'bad_phase', state: state };
        var kt = num(action.target, -1);
        if (!(kt >= 0 && kt < s.n) || !s.players[kt].alive || kt === seat) return { ok: false, error: 'bad_target', state: state };
        s.nightKill = kt; s.nightKillBy = seat;
        s.lastEvent = { type: 'night', seat: seat, msg: '종탑의 악마가 한 사람을 지목했습니다…' };
      } else if (kind === 'see1') {
        if (type !== 'see1' && type !== 'inspect') return { ok: false, error: 'bad_phase', state: state };
        var st1 = num(action.target, -1);
        if (!(st1 >= 0 && st1 < s.n) || !s.players[st1].alive || st1 === seat) return { ok: false, error: 'bad_target', state: state };
        var evil = garbledNow ? (r() < 0.5) : ctIsEvil(s, st1);
        var txt1 = '「' + s.players[st1].name + '」 님에게서 ' + (evil ? '악한 기운' : '선한 기운') + '이 느껴집니다';
        ctPushInfo(s, seat, txt1);
        if (s.roles[seat] !== '술주정뱅이' && s.garbled[seat] === true) s.garbled[seat] = false;
        s.lastEvent = { type: 'night', seat: seat, msg: '수정구슬지기가 한 사람의 기운을 봅니다.' };
      } else if (kind === 'see2') {
        if (type !== 'see2' && type !== 'inspect2') return { ok: false, error: 'bad_phase', state: state };
        var a = num(action.a != null ? action.a : action.target, -1);
        var b = num(action.b != null ? action.b : action.target2, -1);
        if (!(a >= 0 && a < s.n) || !(b >= 0 && b < s.n) || a === b) return { ok: false, error: 'bad_target', state: state };
        if (!s.players[a].alive || !s.players[b].alive || a === seat || b === seat) return { ok: false, error: 'bad_target', state: state };
        var trueCount = (ctIsEvil(s, a) ? 1 : 0) + (ctIsEvil(s, b) ? 1 : 0);
        var cnt = garbledNow ? pickIdx(r, 3) : trueCount;
        var txt2 = '「' + s.players[a].name + '」와 「' + s.players[b].name + '」 중 악한 기운은 ' + cnt + '명입니다';
        ctPushInfo(s, seat, txt2);
        if (s.roles[seat] !== '술주정뱅이' && s.garbled[seat] === true) s.garbled[seat] = false;
        s.lastEvent = { type: 'night', seat: seat, msg: '등대지기가 두 사람 사이의 어둠을 살핍니다.' };
      } else if (kind === 'record') {
        if (type !== 'record' && type !== 'check') return { ok: false, error: 'bad_phase', state: state };
        var rt = num(action.target, -1);
        if (!(rt >= 0 && rt < s.n) || !s.players[rt].alive || rt === seat) return { ok: false, error: 'bad_target', state: state };
        var tf = garbledNow ? (r() < 0.5) : ctIsTownsfolk(s, rt);
        var txt3 = '「' + s.players[rt].name + '」 님은 ' + (tf ? '마을주민' : '마을주민이 아니') + '라고 기록되어 있습니다';
        ctPushInfo(s, seat, txt3);
        if (s.roles[seat] !== '술주정뱅이' && s.garbled[seat] === true) s.garbled[seat] = false;
        s.lastEvent = { type: 'night', seat: seat, msg: '기록가가 종탑의 장부를 넘깁니다.' };
      } else {
        return { ok: false, error: 'bad_phase', state: state };
      }
      s.nightIdx += 1;
      if (s.nightIdx < s.nightActs.length) {
        s.turnSeat = s.nightActs[s.nightIdx].seat;
      } else {
        ctResolveNight(s);
      }
      bumpSeq(s);
      return okState(s);
    }
    if (s.phase === 'day') {
      if (s.dayStep === 'nominate') {
        if (type === 'pass' || (type === 'nominate' && num(action.target, -1) < 0)) {
          s.nominated[seat] = true;
          s.lastEvent = { type: 'nominate', seat: seat, msg: s.players[seat].name + ' 님이 지명을 건너뛰었습니다.' };
        } else if (type === 'nominate' || type === 'nom') {
          var nt = num(action.target, -1);
          if (!(nt >= 0 && nt < s.n) || !s.players[nt].alive || nt === seat) return { ok: false, error: 'bad_target', state: state };
          s.nominated[seat] = true;
          s.nominations.push({ seat: seat, target: nt });
          s.lastEvent = { type: 'nominate', seat: seat, msg: s.players[seat].name + ' 님이 ' + s.players[nt].name + ' 님을 지명했습니다!' };
        } else {
          return { ok: false, error: 'bad_phase', state: state };
        }
        var nextN = ctNextNominator(s);
        if (nextN >= 0) {
          s.turnSeat = nextN;
        } else if (!s.nominations.length) {
          s.lastEvent = { type: 'day', seat: -1, msg: '지명이 없어 처형 없이 밤으로 넘어갑니다.' };
          ctFinishDay(s);
        } else {
          s.dayStep = 'vote';
          s.voters = [];
          for (var vi = 0; vi < s.n; vi++) if (s.players[vi].alive || !s.ghostUsed[vi]) s.voters.push(vi);
          s.voteIdx = 0;
          s.votes = fill(s.n, -1);
          s.turnSeat = s.voters.length ? s.voters[0] : -1;
          s.lastEvent = { type: 'vote', seat: s.turnSeat, msg: '지명 완료! 생존자와 유령 투표권이 있는 사망자가 투표합니다.' };
        }
        bumpSeq(s);
        return okState(s);
      }
      if (s.dayStep === 'vote') {
        if (type !== 'vote') return { ok: false, error: 'bad_phase', state: state };
        if (s.voteIdx >= s.voters.length) return { ok: false, error: 'bad_phase', state: state };
        var vt = num(action.target, -1);
        var nominees = ctUniqueNominees(s);
        if (vt !== -1 && nominees.indexOf(vt) < 0) return { ok: false, error: 'bad_target', state: state };
        s.votes[seat] = vt;
        if (!s.players[seat].alive && vt >= 0) s.ghostUsed[seat] = true;
        s.voteIdx += 1;
        if (s.voteIdx < s.voters.length) {
          s.turnSeat = s.voters[s.voteIdx];
          s.lastEvent = { type: 'vote', seat: seat, msg: s.players[seat].name + ' 님이 ' + (vt >= 0 ? s.players[vt].name + ' 님에게' : '기권') + ' 투표했습니다.' };
        } else {
          var res = ctTally(s);
          if (res.executed >= 0) {
            s.executed = res.executed;
            s.players[res.executed].alive = false;
            s.log.push(s.day + '일차: ' + s.players[res.executed].name + ' 님이 처형됐습니다.');
            s.lastEvent = { type: 'vote', seat: res.executed, msg: s.players[res.executed].name + ' 님이 처형됐습니다! (찬성 ' + res.best + '표 / 기준 ' + res.threshold + '표)' };
          } else {
            s.log.push(s.day + '일차: 처형 없음.');
            s.lastEvent = { type: 'vote', seat: -1, msg: '기준 표를 넘긴 지명이 없어 처형 없이 넘어갑니다.' };
          }
          s.dayStep = '';
          ctFinishDay(s);
        }
        bumpSeq(s);
        return okState(s);
      }
    }
    return { ok: false, error: 'bad_phase', state: state };
  }
  function ctProject(state, seat) {
    if (!state || typeof state !== 'object') return null;
    var p = clone(state);
    var sv = (typeof seat === 'number' && seat >= 0 && seat < p.n) ? seat : -1;
    var revealed = p.phase === 'over';
    p.roles = state.roles.map(function (rl, i) {
      if (revealed) return rl;
      if (i === sv) return (rl === '술주정뱅이' && state.drunkFake) ? state.drunkFake : rl;
      return '?';
    });
    if (!revealed) {
      p.infoLog = state.infoLog.map(function (arr, i) { return i === sv ? arr.map(function (e) { return { night: e.night, text: e.text }; }) : []; });
      p.nightKill = -1; p.nightKillBy = -1; p.protectTarget = -1; p.curseTarget = -1;
      p.garbled = fill(state.n, false);
      p.drunkFake = '';
      p.nightActs = state.nightActs.map(function (a) { return { seat: a.seat, kind: a.seat === sv ? a.kind : '?' }; });
    }
    p.viewer = sv;
    p.myRole = sv >= 0 ? ((state.roles[sv] === '술주정뱅이' && state.drunkFake) ? state.drunkFake : state.roles[sv]) : '?';
    p.amAlive = sv >= 0 ? !!state.players[sv].alive : false;
    p.amEvil = sv >= 0 && ctIsEvil(state, sv);
    p.isMyTurn = sv >= 0 && state.turnSeat === sv;
    p.myNightKind = (p.phase === 'night' && sv >= 0 && state.nightActs[state.nightIdx] && state.nightActs[state.nightIdx].seat === sv) ? state.nightActs[state.nightIdx].kind : '';
    p.canNightAct = p.phase === 'night' && p.isMyTurn;
    p.canNominate = p.phase === 'day' && state.dayStep === 'nominate' && p.isMyTurn;
    p.canVote = p.phase === 'day' && state.dayStep === 'vote' && p.isMyTurn;
    p.hasGhostVote = sv >= 0 ? (!state.players[sv].alive && !state.ghostUsed[sv]) : false;
    p.allRevealed = revealed;
    return p;
  }
  function ctNormalize(st) {
    if (!st || typeof st !== 'object') return null;
    var s = clone(st);
    s.v = VERSION; s.key = 'clocktower';
    s.gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
    s.maxDays = s.gameMode === 'classic' ? 6 : 5;
    s.players = toArr(s.players).map(function (p) {
      p = (p && typeof p === 'object') ? p : {};
      return { name: String(p.name == null ? '플레이어' : p.name), bot: !!p.bot, alive: p.alive == null ? true : !!p.alive };
    });
    while (s.players.length < 5) s.players.push({ name: '플레이어' + (s.players.length + 1), bot: false, alive: true });
    if (s.players.length > 10) s.players = s.players.slice(0, 10);
    s.n = s.players.length;
    var n = s.n;
    s.roles = seatArr(s.roles, n, function (i, v) { return (typeof v === 'string' && v !== '') ? v : '참새'; });
    s.drunkFake = (CT_INFO_ROLES.indexOf(s.drunkFake) >= 0) ? s.drunkFake : '';
    s.garbled = seatArr(s.garbled, n, function (i, v) { return !!v; });
    s.tricksterUsed = !!s.tricksterUsed;
    s.day = Math.max(0, num(s.day, 0));
    s.nightNum = Math.max(0, num(s.nightNum, 0));
    s.phase = (s.phase === 'day' || s.phase === 'over') ? s.phase : 'night';
    s.dayStep = (s.dayStep === 'nominate' || s.dayStep === 'vote') ? s.dayStep : '';
    s.turnSeat = clampInt(s.turnSeat, -1, n - 1, 0);
    s.nightActs = toArr(s.nightActs).map(function (a) {
      a = (a && typeof a === 'object') ? a : {};
      return { seat: clampInt(a.seat, 0, n - 1, 0), kind: String(a.kind == null ? '' : a.kind) };
    });
    s.nightIdx = clampInt(s.nightIdx, 0, s.nightActs.length, 0);
    s.nightKill = clampInt(s.nightKill, -1, n - 1, -1);
    s.nightKillBy = clampInt(s.nightKillBy, -1, n - 1, -1);
    s.protectTarget = clampInt(s.protectTarget, -1, n - 1, -1);
    s.curseTarget = clampInt(s.curseTarget, -1, n - 1, -1);
    s.lastNightDeaths = toArr(s.lastNightDeaths).map(function (x) { return clampInt(x, 0, n - 1, 0); });
    s.infoLog = seatArr(s.infoLog, n, function (i, v) {
      return toArr(v).map(function (e) {
        e = (e && typeof e === 'object') ? e : {};
        return { night: Math.max(0, num(e.night, 0)), text: String(e.text == null ? '' : e.text) };
      });
    });
    s.dayInfo = toArr(s.dayInfo).map(function (x) { return String(x == null ? '' : x); });
    s.nominated = seatArr(s.nominated, n, function (i, v) { return !!v; });
    s.nominations = toArr(s.nominations).map(function (nm) {
      nm = (nm && typeof nm === 'object') ? nm : {};
      return { seat: clampInt(nm.seat, 0, n - 1, 0), target: clampInt(nm.target, 0, n - 1, 0) };
    });
    s.voters = toArr(s.voters).map(function (x) { return clampInt(x, 0, n - 1, 0); });
    s.voteIdx = clampInt(s.voteIdx, 0, s.voters.length, 0);
    s.votes = seatArr(s.votes, n, function (i, v) { return clampInt(v, -1, n - 1, -1); });
    s.ghostUsed = seatArr(s.ghostUsed, n, function (i, v) { return !!v; });
    s.executed = clampInt(s.executed, -1, n - 1, -1);
    s.log = toArr(s.log).map(function (x) { return String(x == null ? '' : x); });
    s.seq = num(s.seq, 0);
    s.winner = num(s.winner, -1);
    s.tied = toArr(s.tied).map(function (x) { return num(x, 0); });
    s.winnerTeam = (s.winnerTeam === 'good' || s.winnerTeam === 'evil') ? s.winnerTeam : '';
    var le = (s.lastEvent && typeof s.lastEvent === 'object') ? s.lastEvent : {};
    s.lastEvent = { type: String(le.type == null ? '' : le.type), seat: num(le.seat, -1), msg: String(le.msg == null ? '' : le.msg) };
    return s;
  }
  function ctBot(state, seat, rng) {
    var r = rng || Math.random;
    if (!state || state.phase === 'over') return null;
    seat = Number(seat);
    if (seat !== state.turnSeat) return null;
    var n = state.n, i;
    var aliveSeats = [];
    for (i = 0; i < n; i++) if (state.players[i].alive) aliveSeats.push(i);
    if (state.phase === 'night') {
      var act = state.nightActs[state.nightIdx];
      if (!act || act.seat !== seat) return null;
      var kind = act.kind;
      var others = aliveSeats.filter(function (x) { return x !== seat; });
      if (!others.length) return null;
      var goodOthers = others.filter(function (x) { return !ctIsEvil(state, x); });
      if (kind === 'protect') {
        var infos = others.filter(function (x) { return CT_INFO_ROLES.indexOf(state.roles[x]) >= 0; });
        var pp = (infos.length && r() < 0.7) ? infos[pickIdx(r, infos.length)] : (goodOthers.length ? goodOthers[pickIdx(r, goodOthers.length)] : others[pickIdx(r, others.length)]);
        return { type: 'protect', target: pp };
      }
      if (kind === 'curse') {
        var cinfo = others.filter(function (x) { return CT_INFO_ROLES.indexOf(state.roles[x]) >= 0 || state.roles[x] === '술주정뱅이'; });
        var ct = cinfo.length ? cinfo[pickIdx(r, cinfo.length)] : others[pickIdx(r, others.length)];
        return { type: 'curse', target: ct };
      }
      if (kind === 'kill') {
        var kinfo = goodOthers.filter(function (x) { return CT_INFO_ROLES.indexOf(state.roles[x]) >= 0; });
        var kt = (kinfo.length && r() < 0.7) ? kinfo[pickIdx(r, kinfo.length)] : (goodOthers.length ? goodOthers[pickIdx(r, goodOthers.length)] : others[pickIdx(r, others.length)]);
        return { type: 'kill', target: kt };
      }
      if (kind === 'see1' || kind === 'record') {
        return { type: kind === 'see1' ? 'inspect' : 'check', target: others[pickIdx(r, others.length)] };
      }
      if (kind === 'see2') {
        if (others.length < 2) return null;
        var i1 = pickIdx(r, others.length);
        var i2 = pickIdx(r, others.length - 1);
        if (i2 >= i1) i2 += 1;
        return { type: 'inspect2', a: others[i1], b: others[i2] };
      }
      return null;
    }
    if (state.phase === 'day') {
      if (state.dayStep === 'nominate') {
        var nOthers = aliveSeats.filter(function (x) { return x !== seat; });
        if (!nOthers.length) return { type: 'pass' };
        if (r() < 0.25) return { type: 'pass' };
        var amEvil = ctIsEvil(state, seat);
        var target;
        if (amEvil) {
          var innocents = nOthers.filter(function (x) { return !ctIsEvil(state, x); });
          target = innocents.length ? innocents[pickIdx(r, innocents.length)] : nOthers[pickIdx(r, nOthers.length)];
        } else {
          var demon = -1;
          for (i = 0; i < n; i++) if (state.players[i].alive && state.roles[i] === CT_DEMON) demon = i;
          if (demon >= 0 && demon !== seat && r() < 0.42) target = demon;
          else target = nOthers[pickIdx(r, nOthers.length)];
        }
        return { type: 'nominate', target: target };
      }
      if (state.dayStep === 'vote') {
        var nominees = ctUniqueNominees(state);
        if (!nominees.length) return { type: 'vote', target: -1 };
        var amEvil2 = ctIsEvil(state, seat);
        var pick;
        if (amEvil2) {
          var goodN = nominees.filter(function (x) { return !ctIsEvil(state, x); });
          pick = goodN.length ? goodN[pickIdx(r, goodN.length)] : nominees[pickIdx(r, nominees.length)];
        } else {
          var demonN = nominees.filter(function (x) { return state.roles[x] === CT_DEMON; });
          if (demonN.length && r() < 0.55) pick = demonN[0];
          else pick = nominees[pickIdx(r, nominees.length)];
        }
        return { type: 'vote', target: pick };
      }
    }
    return null;
  }
  var META_CT = {
    key: 'clocktower', name: '종탑의 저주', emoji: '🕰️',
    genre: 'social', genreName: '마피아·추리',
    min: 5, max: 10, minP: 5, maxP: 10, bots: true, botTarget: 6, minutes: 25, isNew: true,
    desc: '스토리텔러가 진행하는 종탑 마을의 악마 찾기 — 지명·투표·유령 투표권',
    intro: '종탑 마을에 악마가 숨어들었습니다. 밤마다 마을주민 능력자가 정보를 얻고 악마는 한 명을 노립니다. 낮에는 지명과 투표로 한 명을 처형하세요. 악마가 처형되면 마을 승리, 생존자가 둘뿐이 되면 악마 승리! 죽은 사람도 유령 투표권을 한 번은 쓸 수 있습니다.',
    tags: ['종탑', '블러드온더클락타워', '사회추리', '역할', '지명', '투표', '5~10인', 'clocktower'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '간편판 — 악마 1 + 마을주민(외지인·하수인 없음) · 최대 5일' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '표준 — 외지인(술주정뱅이·방랑자)·하수인(사기꾼) 포함 · 최대 6일' }
    }
  };
  var PLUGIN_CT = buildPlugin(META_CT, {
    createState: ctCreate, applyAction: ctApply, projectForPlayer: ctProject,
    normalize: ctNormalize, nextBotAction: ctBot
  });

  /* =====================================================================
     Exports
     ===================================================================== */
  var GAMES = {
    codenames: PLUGIN_CN,
    deception: PLUGIN_DC,
    dixit: PLUGIN_DX,
    wonders7: PLUGIN_W7,
    tabula: PLUGIN_TB,
    clocktower: PLUGIN_CT
  };
  var KEYS = ['codenames', 'deception', 'dixit', 'wonders7', 'tabula', 'clocktower'];

  var PACK = {
    VERSION: VERSION,
    keys: KEYS,
    games: GAMES,
    codenames: PLUGIN_CN,
    deception: PLUGIN_DC,
    dixit: PLUGIN_DX,
    wonders7: PLUGIN_W7,
    tabula: PLUGIN_TB,
    clocktower: PLUGIN_CT,
    data: {
      cnWords: CN_WORDS,
      cnClues: CN_CLUES,
      dcTiles: DC_TILES,
      dcMeans: DC_MEANS,
      dcClues: DC_CLUES,
      dcMeansHints: DC_MEANS_HINTS,
      dcClueHints: DC_CLUE_HINTS,
      dxCards: DX_CARDS,
      dxScenes: DX_SCENES,
      dxMoods: DX_MOODS,
      dxClueLines: DX_CLUE_LINES,
      w7Res: W7_RES,
      w7Sci: W7_SCI,
      w7Cards: W7_CARDS,
      w7Wonders: W7_WONDERS,
      tbRoles: TB_ROLES,
      ctTownsfolk: CT_TOWNSFOLK,
      ctOutsiders: CT_OUTSIDERS,
      ctMinion: CT_MINION,
      ctDemon: CT_DEMON,
      ctInfoRoles: CT_INFO_ROLES,
      ctComp: CT_COMP
    },
    helpers: {
      clone: clone,
      toArr: toArr,
      shuffleArr: shuffleArr,
      cnColorCounts: cnColorCounts,
      cnSpySeat: cnSpySeat,
      cnGuessers: cnGuessers,
      dcTally: dcTally,
      dxModeCfg: dxModeCfg,
      w7Afford: w7Afford,
      w7SciScore: w7SciScore,
      w7GuildScore: w7GuildScore,
      w7Scores: w7Scores,
      tbRoleList: tbRoleList,
      tbTally: tbTally,
      tbNightOrder: tbNightOrder,
      ctRoleList: ctRoleList,
      ctIsEvil: ctIsEvil,
      ctIsTownsfolk: ctIsTownsfolk,
      ctUniqueNominees: ctUniqueNominees,
      ctTally: ctTally,
      ctBuildNightActs: ctBuildNightActs
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = PACK;
  root.BH_G13 = PACK;

  /* BH_PLUGINS 가 이미 로드돼 있으면 자동 등록 (이미 등록된 key 는 건너뜀) */
  try {
    if (root.BH_PLUGINS && typeof root.BH_PLUGINS.register === 'function') {
      for (var gi = 0; gi < KEYS.length; gi++) {
        var gk = KEYS[gi];
        if (!root.BH_PLUGINS.has(gk)) root.BH_PLUGINS.register(GAMES[gk]);
      }
    }
  } catch (e) { /* 레지스트리 등록 실패는 모듈 사용을 막지 않는다 */ }
})(typeof window !== 'undefined' ? window : globalThis);
