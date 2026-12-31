/* =====================================================================
   GAMES 24 — 🚀 화성 개척 (테라포밍 마스 방식) 독립 플러그인 모듈

   오리지널 한국어 테마/룰 (원작의 고유 문구·카드명·일러스트를 복제하지 않은 창작 변형):
     · 3대 글로벌 지표 — 산소(0~14%) · 온도(−30~+8°C, 2°C 단위) · 해양 타일(0~9개)
       세 지표가 모두 최대에 도달하면 그 세대를 마지막 세대로 정산한 뒤 종료.
     · 6종 자원 & 생산력 — 크레딧(MC) · 강철 · 티타늄 · 식물 · 에너지 · 열
       세대 정산: 남은 에너지 → 열 자동 전환 + 생산력 수급 + TR만큼 크레딧 수급.
     · 기업 4종 (고유 시작 자원 · 생산력 · 할인/효과) + 프로젝트 카드 59종
       (그린 27 / 블루 20 / 레드 12, 태그 6종, 조건, 즉시 효과·생산력·승점·타일·약탈/방해)
     · 공용 행동 — 소행성(열 8 → 온도 +1단계) · 녹지(식물 8 → 숲 + 산소 +1) ·
       도시(25 MC) · 해양(18 MC) · 발전소(11 MC) · 마일스톤(선착 3종 각 +5점, 8 MC)
     · 세대 드래프트/구매 — 매 세대 좌석마다 프로젝트 카드 4장이 공개(개인 오퍼)되고
       카드당 3MC에 구매, 나머지는 버린다. projectForPlayer가 타인 손패·미구매(오퍼) 카드·덱을 마스킹.
     · 2모드 — ⚡ speed(산소 8% · 온도 −18~+8°C · 해양 5개 · 시작 생산력 +1, 빠른 5~7세대)
                👑 classic(산소 14% · 온도 −30~+8°C · 해양 9개 · 정통)
     · 똑똑한 봇 AI — 카드 가치 평가(구매/플레이), 자원→지표 전환 우선순위, 마일스톤 선점,
       강철(2MC)·티타늄(3MC) 대체 지불 자동 최적화, 조건/생산력 판단.

   Standalone module (parallel-safe — engine.js / protocol.js / app.js / index.html /
   catalog.js / modes.js / transport.js / firebase-config.js / plugin-registry.js 무수정):
     window.BH_G24   /   Node module.exports
   Plugin contract (BH_PLUGINS 호환, 7개 필수 메서드):
     meta, modes, createState(players, setup, rng), applyAction(state, seat, action, rng),
     projectForPlayer(state, seat), normalize(state), nextBotAction(state, seat, rng),
     renderView(state, seat), onAction(state, seat, action)
   Root 가 BH_PLUGINS 를 갖고 있으면 로드 시 mars 를 자동 등록한다(이미 있으면 건너뜀).
   ===================================================================== */
(function (root) {
  'use strict';

  var VERSION = 1;
  var KEY = 'mars';
  var MIN_P = 2, MAX_P = 4;

  /* =====================================================================
     공통 유틸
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
  function toDenseNum(x, len, def) {
    var raw = toArr(x), out = fill(len, def);
    for (var i = 0; i < len && i < raw.length; i++) {
      var v = raw[i];
      if (typeof v === 'number' && isFinite(v)) out[i] = Math.floor(v);
    }
    return out;
  }
  function toDenseBool(x, len) {
    var raw = toArr(x), out = fill(len, false);
    for (var i = 0; i < len && i < raw.length; i++) out[i] = (raw[i] === true);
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
    if (setup.gameMode === 'classic' || setup.mode === 'classic') return 'classic';
    if (setup.gameMode === 'speed' || setup.mode === 'speed') return 'speed';
    return 'speed';
  }
  function badAction(state, err) { return { ok: false, error: err || 'bad_action', state: state }; }
  function okState(s) { return { ok: true, state: s }; }
  function setEvent(s, type, seat, msg) { s.lastEvent = { type: str(type, '', 24), seat: clampInt(seat, -1, s.n - 1, -1), msg: str(msg, '', 480) }; }

  /* =====================================================================
     1. 모드 설정 · 상수
     ===================================================================== */
  var MODES_CFG = {
    speed: { maxO: 8, tempMin: -18, tempMax: 8, maxSea: 5, startProdAll: 1, startMc: 20, maxGen: 20, offerN: 4 },
    classic: { maxO: 14, tempMin: -30, tempMax: 8, maxSea: 9, startProdAll: 0, startMc: 20, maxGen: 30, offerN: 4 }
  };
  var START_TR = 20;
  var MAX_TR = 100;
  var CARD_BUY_COST = 3;
  var MILESTONE_COST = 8;
  var MILESTONE_VP = 5;
  var FOREST_VP = 1;
  var CITY_VP = 1;
  var STANDARD = { asteroidHeat: 8, greeneryPlants: 8, oceanMc: 18, cityMc: 25, powerMc: 11 };
  var RES_KEYS = ['mc', 'steel', 'titanium', 'plants', 'energy', 'heat'];
  var TAGS = ['building', 'space', 'science', 'power', 'plant', 'city'];
  var TAG_NAMES = { building: '건설', space: '우주', science: '과학', power: '동력', plant: '생태', city: '도시' };
  var KIND_NAMES = { green: '그린(즉시)', blue: '블루(지속)', red: '레드(방해)' };
  function params(mode) { return MODES_CFG[mode === 'classic' ? 'classic' : 'speed']; }

  /* =====================================================================
     2. 기업 4종 (고유 시작 자원 · 생산력 · 할인/효과)
     ===================================================================== */
  var CORPS = [
    {
      id: 'dawn', name: '새벽중공업', emoji: '🏗️', tag: '건설 특화',
      desc: '시작 강철 8 · 강철 생산 +1 · 건설 태그 카드 비용 2MC 할인',
      start: { steel: 8 }, prod: { steel: 1 }, discount: { building: 2 }, greeneryDiscount: 0, endHeat: 0
    },
    {
      id: 'greenhouse', name: '푸른온실', emoji: '🌱', tag: '생태 특화',
      desc: '시작 식물 5 · 식물 생산 +1 · 녹지 비용 식물 1 할인(7개)',
      start: { plants: 5 }, prod: { plants: 1 }, discount: null, greeneryDiscount: 1, endHeat: 0
    },
    {
      id: 'starlight', name: '별빛항공', emoji: '🚀', tag: '우주 특화',
      desc: '시작 티타늄 5 · 티타늄 생산 +1 · 우주 태그 카드 비용 2MC 할인',
      start: { titanium: 5 }, prod: { titanium: 1 }, discount: { space: 2 }, greeneryDiscount: 0, endHeat: 0
    },
    {
      id: 'ember', name: '붉은노을 에너지', emoji: '🔥', tag: '동력 특화',
      desc: '시작 에너지 4 · 열 4 · 에너지 생산 +2 · 매 세대 정산 시 열 +2',
      start: { energy: 4, heat: 4 }, prod: { energy: 2 }, discount: null, greeneryDiscount: 0, endHeat: 2
    }
  ];
  var CORP_BY_ID = {};
  (function () { for (var i = 0; i < CORPS.length; i++) CORP_BY_ID[CORPS[i].id] = i; })();

  /* =====================================================================
     3. 프로젝트 카드 59종 (그린 27 · 블루 20 · 레드 12)
        effect 키: res/prod/tr/temp/oxygen/ocean/forest/city/draw/steal/drain/genMc/vpPerForest/vpPerCity
     ===================================================================== */
  function C(name, kind, tags, cost, req, vp, eff, text) {
    return { name: name, kind: kind, tags: tags, cost: cost, req: req || null, vp: vp || 0, eff: eff || {}, text: text };
  }
  var CARDS = [
    /* ── 그린(즉시 효과) 27종 ── */
    C('소형 채굴기', 'green', ['building'], 8, null, 0, { res: { steel: 2 }, prod: { steel: 1 } }, '강철 +2, 강철 생산 +1'),
    C('지열 탐사정', 'green', ['building', 'power'], 6, null, 0, { res: { heat: 4 }, prod: { heat: 1 } }, '열 +4, 열 생산 +1'),
    C('태양광 발전소', 'green', ['power', 'building'], 6, null, 0, { res: { energy: 1 }, prod: { energy: 1 } }, '에너지 +1, 에너지 생산 +1'),
    C('수경 재배 온실', 'green', ['plant', 'building'], 8, null, 0, { res: { plants: 2 }, prod: { plants: 1 } }, '식물 +2, 식물 생산 +1'),
    C('궤도 화물선', 'green', ['space'], 7, null, 0, { res: { titanium: 2, mc: 2 } }, '티타늄 +2, 크레딧 +2'),
    C('소행성 채굴선', 'green', ['space', 'building'], 14, null, 0, { res: { titanium: 2, steel: 2 }, prod: { titanium: 1 } }, '티타늄 +2, 강철 +2, 티타늄 생산 +1'),
    C('이산화탄소 저장탱크', 'green', ['building'], 7, null, 0, { temp: 1 }, '온도 +1단계(TR +1)'),
    C('풍력 발전기', 'green', ['power'], 7, null, 0, { res: { mc: 2 }, prod: { energy: 1 } }, '크레딧 +2, 에너지 생산 +1'),
    C('비료 공장', 'green', ['plant', 'building'], 10, null, 0, { res: { plants: 3 }, prod: { plants: 1 } }, '식물 +3, 식물 생산 +1'),
    C('도시 재개발', 'green', ['city', 'building'], 11, null, 0, { city: 1, prod: { mc: 1 } }, '도시 타일 1개, 크레딧 생산 +1'),
    C('극지 연구소', 'green', ['science'], 7, null, 0, { res: { mc: 3 }, draw: 2 }, '크레딧 +3, 카드 2장 뽑기'),
    C('토양 정화 프로젝트', 'green', ['plant', 'science'], 13, null, 0, { oxygen: 1, forest: 1, res: { plants: 2 } }, '산소 +1%(TR +1), 숲 타일 1개, 식물 +2'),
    C('통신 위성', 'green', ['space', 'science'], 9, null, 0, { res: { mc: 4, titanium: 1 }, draw: 1 }, '크레딧 +4, 티타늄 +1, 카드 1장 뽑기'),
    C('핵융합 시험로', 'green', ['power', 'science'], 16, { prod: { energy: 2 } }, 0, { res: { heat: 4 }, prod: { energy: 3 } }, '[에너지 생산 2 이상] 에너지 생산 +3, 열 +4'),
    C('물류 허브', 'green', ['building', 'city'], 16, { tr: 22 }, 0, { prod: { mc: 2 } }, '[TR 22 이상] 크레딧 생산 +2'),
    C('대기 정화 타워', 'green', ['building', 'science'], 9, null, 0, { oxygen: 1, res: { mc: 2 } }, '산소 +1%(TR +1), 크레딧 +2'),
    C('소규모 운석', 'green', ['space'], 9, null, 0, { temp: 1, res: { heat: 2 } }, '온도 +1단계(TR +1), 열 +2'),
    C('자원 재활용 센터', 'green', ['building', 'science'], 9, null, 0, { res: { steel: 1, titanium: 1 }, prod: { steel: 1 } }, '강철 +1, 티타늄 +1, 강철 생산 +1'),
    C('해빙 수송 함대', 'green', ['space'], 10, null, 0, { ocean: 1, res: { titanium: 1 } }, '해양 +1(TR +1), 티타늄 +1'),
    C('지하수 개발', 'green', ['building'], 9, { oxygen: 1 }, 0, { ocean: 1, res: { plants: 1 } }, '[산소 1% 이상] 해양 +1(TR +1), 식물 +1'),
    C('이끼 농장', 'green', ['plant'], 6, null, 0, { prod: { plants: 1 } }, '식물 생산 +1'),
    C('해조류 양식장', 'green', ['plant', 'space'], 10, null, 0, { oxygen: 1, res: { plants: 2 } }, '산소 +1%(TR +1), 식물 +2'),
    C('대기 생성기', 'green', ['power', 'building'], 12, null, 0, { oxygen: 1, res: { mc: 1 } }, '산소 +1%(TR +1), 크레딧 +1'),
    C('빙하 수송선', 'green', ['space'], 12, null, 0, { ocean: 1, res: { mc: 2 } }, '해양 +1(TR +1), 크레딧 +2'),
    C('화산 분출', 'green', ['power', 'building'], 13, null, 0, { temp: 2 }, '온도 +2단계(TR +2)'),
    C('산소 발생기', 'green', ['science', 'building'], 16, null, 0, { oxygen: 2 }, '산소 +2%(TR +2)'),
    C('심해 열수 탐사', 'green', ['space', 'science'], 12, null, 0, { temp: 1, res: { heat: 3 } }, '온도 +1단계(TR +1), 열 +3'),

    /* ── 블루(지속 · 생산력 · 승점) 20종 ── */
    C('광산 철도', 'blue', ['building'], 5, null, 0, { prod: { steel: 1 } }, '강철 생산 +1'),
    C('태양열 집열기', 'blue', ['power', 'building'], 8, null, 0, { prod: { heat: 2 } }, '열 생산 +2'),
    C('수력 제어 댐', 'blue', ['building'], 9, { oceans: 1 }, 0, { prod: { mc: 1 } }, '[해양 1 이상] 크레딧 생산 +1'),
    C('궤도 엘리베이터', 'blue', ['space', 'building'], 19, { tr: 24 }, 2, { prod: { titanium: 2 } }, '[TR 24 이상] 티타늄 생산 +2, 승점 2'),
    C('과학 아카데미', 'blue', ['science', 'city'], 13, null, 0, { prod: { mc: 1 }, genMc: 1 }, '크레딧 생산 +1, 매 세대 크레딧 +1'),
    C('삼림 관리소', 'blue', ['plant', 'city'], 13, null, 0, { prod: { plants: 1 }, vpPerForest: 1 }, '식물 생산 +1, 내 숲 1개마다 승점 1'),
    C('도시 공원', 'blue', ['city', 'plant'], 9, null, 0, { vpPerCity: 1 }, '내 도시 1개마다 승점 1'),
    C('지하 열교환기', 'blue', ['power'], 10, null, 0, { prod: { heat: 1, energy: 1 } }, '열 생산 +1, 에너지 생산 +1'),
    C('스마트 교통망', 'blue', ['city', 'building'], 12, null, 1, { prod: { mc: 1 } }, '크레딧 생산 +1, 승점 1'),
    C('궤도 정거장', 'blue', ['space', 'city'], 19, { oxygen: 3 }, 2, { prod: { mc: 1, titanium: 1 } }, '[산소 3% 이상] 크레딧 생산 +1, 티타늄 생산 +1, 승점 2'),
    C('바이오 돔', 'blue', ['plant', 'building'], 11, { oxygen: 2 }, 1, { prod: { plants: 1 } }, '[산소 2% 이상] 식물 생산 +1, 승점 1'),
    C('소행성 광산 기지', 'blue', ['space', 'building'], 15, { tr: 22 }, 1, { prod: { titanium: 1, steel: 1 } }, '[TR 22 이상] 티타늄 생산 +1, 강철 생산 +1, 승점 1'),
    C('지구 지원 기지', 'blue', ['science', 'building'], 10, null, 0, { genMc: 2 }, '매 세대 크레딧 +2'),
    C('풍력 터빈 단지', 'blue', ['power'], 11, null, 0, { prod: { energy: 2 } }, '에너지 생산 +2'),
    C('자동화 조립 라인', 'blue', ['building', 'science'], 14, null, 0, { prod: { steel: 1, mc: 1 } }, '강철 생산 +1, 크레딧 생산 +1'),
    C('탄소 포집 설비', 'blue', ['building', 'power'], 11, { oxygen: 1 }, 0, { temp: 1, prod: { heat: 1 } }, '[산소 1% 이상] 온도 +1단계(TR +1), 열 생산 +1'),
    C('지열 발전소', 'blue', ['power', 'building'], 15, null, 0, { prod: { heat: 2, energy: 1 } }, '열 생산 +2, 에너지 생산 +1'),
    C('자동 온실 단지', 'blue', ['plant', 'building'], 14, null, 0, { prod: { plants: 2 } }, '식물 생산 +2'),
    C('궤도 거울', 'blue', ['space', 'power'], 16, null, 0, { temp: 1, prod: { energy: 2 } }, '온도 +1단계(TR +1), 에너지 생산 +2'),
    C('수소 연료 공장', 'blue', ['building', 'power'], 13, null, 0, { prod: { heat: 1, mc: 1 } }, '열 생산 +1, 크레딧 생산 +1'),

    /* ── 레드(방해 · 약탈) 12종 ── */
    C('전력망 마비', 'red', ['power'], 6, null, 0, { drain: { res: 'energy', amt: 2 } }, '모든 상대의 에너지 −2'),
    C('물류 사보타주', 'red', ['space'], 8, null, 0, { steal: { res: 'mc', amt: 2 } }, '상대마다 크레딧 −2, 내가 가져옴'),
    C('농업 방해', 'red', ['plant'], 5, null, 0, { drain: { res: 'plants', amt: 3 } }, '모든 상대의 식물 −3'),
    C('금속 징발', 'red', ['building'], 7, null, 0, { steal: { res: 'steel', amt: 2 } }, '상대마다 강철 −2, 내가 가져옴'),
    C('열기 탈취', 'red', ['power'], 5, null, 0, { steal: { res: 'heat', amt: 3 } }, '상대마다 열 −3, 내가 가져옴'),
    C('티타늄 밀수 단속', 'red', ['space'], 7, null, 0, { steal: { res: 'titanium', amt: 1 } }, '상대마다 티타늄 −1, 내가 가져옴'),
    C('대기 오염 확산', 'red', ['building', 'power'], 8, null, 0, { drain: { res: 'mc', amt: 3 } }, '모든 상대의 크레딧 −3'),
    C('궤도 봉쇄', 'red', ['space'], 10, { tr: 22 }, 0, { drain: { res: 'energy', amt: 3 } }, '[TR 22 이상] 모든 상대의 에너지 −3'),
    C('시장 교란', 'red', ['science'], 9, null, 0, { steal: { res: 'mc', amt: 3 } }, '상대마다 크레딧 −3, 내가 가져옴'),
    C('식량 몰수', 'red', ['building'], 7, null, 0, { steal: { res: 'plants', amt: 2 } }, '상대마다 식물 −2, 내가 가져옴'),
    C('강철 회수 작전', 'red', ['building'], 6, null, 0, { drain: { res: 'steel', amt: 2 } }, '모든 상대의 강철 −2'),
    C('기습 채굴', 'red', ['space'], 10, null, 0, { steal: { res: 'titanium', amt: 2 } }, '상대마다 티타늄 −2, 내가 가져옴')
  ];
  for (var _ci = 0; _ci < CARDS.length; _ci++) CARDS[_ci].id = _ci;

  /* =====================================================================
     4. 마일스톤 3종 (선착 각 +5점 · 8MC)
     ===================================================================== */
  var MILESTONES = [
    { id: 'pioneer', name: '선구자', emoji: '🧭', desc: '프로젝트 카드 3장 이상 플레이' },
    { id: 'engine', name: '엔진 설계자', emoji: '⚙️', desc: '6종 생산력 합계 10 이상' },
    { id: 'terra', name: '대기 조성자', emoji: '🌍', desc: 'TR 24 이상' }
  ];
  function milestoneMet(s, seat, id) {
    var p = s.players[seat];
    if (!p) return false;
    if (id === 'pioneer') return p.played.length >= 3;
    if (id === 'engine') return sumProd(p) >= 10;
    if (id === 'terra') return p.tr >= 24;
    return false;
  }
  function sumProd(p) {
    var pr = p.prod;
    return pr.mc + pr.steel + pr.titanium + pr.plants + pr.energy + pr.heat;
  }

  /* =====================================================================
     5. 규칙 헬퍼 — 지표 · 조건 · 가격/지불 · 카드 효과
     ===================================================================== */
  function allMaxed(s) {
    var cfg = params(s.gameMode);
    return s.oxygen >= cfg.maxO && s.tempC >= cfg.tempMax && s.oceans >= cfg.maxSea;
  }
  function raiseTemp(s, seat, steps) {
    var cfg = params(s.gameMode), done = 0;
    while (steps > 0 && s.tempC < cfg.tempMax) { s.tempC += 2; steps--; done++; }
    if (done) s.players[seat].tr = Math.min(MAX_TR, s.players[seat].tr + done);
    return done;
  }
  function raiseOxygen(s, seat, steps) {
    var cfg = params(s.gameMode), done = 0;
    while (steps > 0 && s.oxygen < cfg.maxO) { s.oxygen += 1; steps--; done++; }
    if (done) s.players[seat].tr = Math.min(MAX_TR, s.players[seat].tr + done);
    return done;
  }
  function raiseOcean(s, seat, steps) {
    var cfg = params(s.gameMode), done = 0;
    while (steps > 0 && s.oceans < cfg.maxSea) { s.oceans += 1; steps--; done++; }
    if (done) s.players[seat].tr = Math.min(MAX_TR, s.players[seat].tr + done);
    return done;
  }
  function refreshFinal(s) { s.finalGen = allMaxed(s); }

  function meetsReq(s, seat, card) {
    var req = card && card.req;
    if (!req) return true;
    var p = s.players[seat];
    if (req.temp != null && s.tempC < req.temp) return false;
    if (req.oxygen != null && s.oxygen < req.oxygen) return false;
    if (req.oceans != null && s.oceans < req.oceans) return false;
    if (req.tr != null && p.tr < req.tr) return false;
    if (req.prod) {
      for (var k in req.prod) {
        if (Object.prototype.hasOwnProperty.call(req.prod, k) && (p.prod[k] || 0) < req.prod[k]) return false;
      }
    }
    return true;
  }

  /* 카드 실비용(기업 할인 반영)과 자동 지불 계획
     · 강철 1개 = 2MC (건설 태그 카드) · 티타늄 1개 = 3MC (우주 태그 카드)
     · 남는 금액은 크레딧. 자원을 최대한 쓰고 MC 를 아끼는 조합을 고른다. */
  function cardPricing(s, seat, card) {
    var p = s.players[seat], corp = CORPS[p.corp] || {};
    var cost = Math.max(0, num(card && card.cost, 0));
    var tags = (card && card.tags) ? card.tags : [];
    if (corp.discount) {
      for (var tag in corp.discount) {
        if (Object.prototype.hasOwnProperty.call(corp.discount, tag) && corp.discount[tag] && tags.indexOf(tag) >= 0) cost -= corp.discount[tag];
      }
    }
    if (cost < 0) cost = 0;
    var canSteel = tags.indexOf('building') >= 0;
    var canTit = tags.indexOf('space') >= 0;
    var maxS = canSteel ? Math.min(p.steel, Math.floor(cost / 2)) : 0;
    var maxT = canTit ? Math.min(p.titanium, Math.floor(cost / 3)) : 0;
    var best = null;
    for (var t = 0; t <= maxT; t++) {
      for (var st = 0; st <= maxS; st++) {
        var paid = 3 * t + 2 * st;
        if (paid > cost) continue;
        var rem = cost - paid;
        if (rem > p.mc) continue;
        if (!best || paid > best.paid || (paid === best.paid && t > best.t)) best = { paid: paid, t: t, st: st, rem: rem };
      }
    }
    if (!best) return { ok: false, cost: cost, payMc: 0, paySteel: 0, payTitanium: 0 };
    return { ok: true, cost: cost, payMc: best.rem, paySteel: best.st, payTitanium: best.t };
  }

  function drawCard(s, rng) {
    if (!s.deck.length) {
      if (!s.discard.length) return -1;
      s.deck = shuffleArr(s.discard.slice(), rng);
      s.discard = [];
    }
    var c = s.deck.pop();
    return isInt(c) ? c : -1;
  }
  function dealOffer(s, seat, rng) {
    var cfg = params(s.gameMode), arr = [];
    for (var i = 0; i < cfg.offerN; i++) {
      var c = drawCard(s, rng);
      if (c >= 0) arr.push(c);
    }
    s.players[seat].offer = arr;
    return arr.length;
  }

  function applyCardEffect(s, seat, card, rng) {
    var p = s.players[seat], e = (card && card.eff) ? card.eff : {}, k, i, j;
    if (e.res) for (k in e.res) if (Object.prototype.hasOwnProperty.call(e.res, k) && p[k] !== undefined) p[k] += num(e.res[k], 0);
    if (e.prod) for (k in e.prod) if (Object.prototype.hasOwnProperty.call(e.prod, k) && p.prod[k] !== undefined) p.prod[k] += num(e.prod[k], 0);
    if (e.tr) p.tr = Math.min(MAX_TR, p.tr + num(e.tr, 0));
    if (e.temp) raiseTemp(s, seat, num(e.temp, 0));
    if (e.oxygen) raiseOxygen(s, seat, num(e.oxygen, 0));
    if (e.ocean) raiseOcean(s, seat, num(e.ocean, 0));
    if (e.forest) p.forest += num(e.forest, 0);
    if (e.city) p.city += num(e.city, 0);
    if (e.draw) {
      for (i = 0; i < num(e.draw, 0); i++) {
        var c = drawCard(s, rng);
        if (c >= 0) p.hand.push(c);
      }
    }
    if (e.steal && e.steal.res && p[e.steal.res] !== undefined) {
      var amt = num(e.steal.amt, 0);
      for (j = 0; j < s.n; j++) {
        if (j === seat) continue;
        var opp = s.players[j];
        var take = Math.min(amt, Math.max(0, opp[e.steal.res]));
        opp[e.steal.res] -= take;
        p[e.steal.res] += take;
      }
    }
    if (e.drain && e.drain.res) {
      var amt2 = num(e.drain.amt, 0);
      for (j = 0; j < s.n; j++) {
        if (j === seat) continue;
        var op2 = s.players[j];
        if (op2[e.drain.res] !== undefined) op2[e.drain.res] = Math.max(0, op2[e.drain.res] - amt2);
      }
    }
  }

  /* 최종 점수 — TR + 타일(숲·도시) + 카드 승점 + 마일스톤(+5) + 지속 승점 효과 */
  function scoreOf(s, seat) {
    var p = s.players[seat], sc = 0, i;
    sc += p.tr + p.forest * FOREST_VP + p.city * CITY_VP;
    for (i = 0; i < p.played.length; i++) {
      var card = CARDS[p.played[i]];
      if (!card) continue;
      sc += num(card.vp, 0);
      var e = card.eff || {};
      if (e.vpPerForest) sc += num(e.vpPerForest, 0) * p.forest;
      if (e.vpPerCity) sc += num(e.vpPerCity, 0) * p.city;
    }
    for (i = 0; i < s.milestones.length; i++) if (s.milestones[i].owner === seat) sc += MILESTONE_VP;
    return sc;
  }

  function finalize(s) {
    var i, scores = [], top = -Infinity, tied = [];
    for (i = 0; i < s.n; i++) {
      var sc = scoreOf(s, i);
      scores.push(sc);
      if (sc > top) top = sc;
    }
    for (i = 0; i < s.n; i++) if (scores[i] === top) tied.push(i);
    s.scores = scores;
    s.tied = tied.length > 1 ? tied.slice() : [];
    s.winner = tied.length === 1 ? tied[0] : -1;
    s.over = true;
    s.phase = 'over';
    s.finalGen = true;
    setEvent(s, 'end', s.winner,
      tied.length === 1
        ? (s.players[s.winner].name + ' 우승! (' + top + '점)')
        : ('공동 우승! (' + top + '점)'));
  }

  /* 세대 정산 — 에너지→열 · 생산력 수급 · TR 크레딧 · 지속 효과 → 종료 판정/다음 세대 */
  function endGeneration(s, rng) {
    var cfg = params(s.gameMode), i, k;
    for (i = 0; i < s.n; i++) {
      var p = s.players[i], corp = CORPS[p.corp] || {};
      p.heat += p.energy;
      p.energy = 0;
      var passiveMc = 0;
      for (k = 0; k < p.played.length; k++) {
        var card = CARDS[p.played[k]];
        if (card && card.eff && card.eff.genMc) passiveMc += num(card.eff.genMc, 0);
      }
      p.mc += p.prod.mc + p.tr + passiveMc;
      p.steel += p.prod.steel;
      p.titanium += p.prod.titanium;
      p.plants += p.prod.plants;
      p.energy += p.prod.energy;
      p.heat += p.prod.heat + num(corp.endHeat, 0);
    }
    refreshFinal(s);
    if (allMaxed(s)) {
      s.endReason = 'terraform';
      finalize(s);
      return;
    }
    if (s.gen >= cfg.maxGen) {
      s.endReason = 'gencap';
      finalize(s);
      return;
    }
    s.gen += 1;
    s.phase = 'draft';
    s.turn = 0;
    s.passed = fill(s.n, false);
    for (i = 0; i < s.n; i++) dealOffer(s, i, rng);
    refreshFinal(s);
    setEvent(s, 'gen', -1, '세대 ' + s.gen + ' 시작 — 프로젝트 카드 4장이 각자에게 공개됩니다.');
  }

  /* =====================================================================
     6. createState — 초기 상태 (RTDB 안전 JSON)
     ===================================================================== */
  function createState(players, setup, rng) {
    if (typeof rng !== 'function') rng = function () { return 0.5; };
    setup = setup || {};
    var mode = modeOf(setup);
    var cfg = params(mode);
    var ros = roster(players, setup, MIN_P, MAX_P);
    var n = ros.n, i, k;

    /* 기업 배정 — setup.corps / players[i].corp 로 지정 가능, 기본은 무작위 중복 없음 배정 */
    var corpIdx = shuffleArr([0, 1, 2, 3], rng).slice(0, n);
    if (Array.isArray(setup.corps)) {
      for (i = 0; i < n; i++) {
        var cv = setup.corps[i];
        if (isInt(cv) && cv >= 0 && cv < CORPS.length) corpIdx[i] = cv;
        else if (typeof cv === 'string' && CORP_BY_ID[cv] !== undefined) corpIdx[i] = CORP_BY_ID[cv];
      }
    } else if (Array.isArray(players)) {
      for (i = 0; i < n; i++) {
        var pl = players[i];
        if (!pl || typeof pl !== 'object') continue;
        if (isInt(pl.corp) && pl.corp >= 0 && pl.corp < CORPS.length) corpIdx[i] = pl.corp;
        else if (typeof pl.corp === 'string' && CORP_BY_ID[pl.corp] !== undefined) corpIdx[i] = CORP_BY_ID[pl.corp];
      }
    }

    var deck = [];
    for (i = 0; i < CARDS.length; i++) deck.push(i);
    shuffleArr(deck, rng);

    var pls = [];
    for (i = 0; i < n; i++) {
      var corp = CORPS[corpIdx[i]];
      var prod = { mc: 0, steel: 0, titanium: 0, plants: 0, energy: 0, heat: 0 };
      for (k = 0; k < RES_KEYS.length; k++) prod[RES_KEYS[k]] += cfg.startProdAll;
      if (corp.prod) for (var pk in corp.prod) if (prod[pk] !== undefined) prod[pk] += corp.prod[pk];
      var obj = {
        name: ros.names[i], bot: ros.bots[i] === true, corp: corpIdx[i],
        tr: START_TR,
        mc: cfg.startMc, steel: 0, titanium: 0, plants: 0, energy: 0, heat: 0,
        prod: prod,
        hand: [], offer: [], played: [],
        forest: 0, city: 0
      };
      if (corp.start) for (var sk in corp.start) if (obj[sk] !== undefined) obj[sk] += corp.start[sk];
      pls.push(obj);
    }

    var ms = [];
    for (i = 0; i < MILESTONES.length; i++) ms.push({ id: MILESTONES[i].id, owner: -1 });

    var s = {
      v: VERSION, key: KEY, gameMode: mode, n: n,
      gen: 1, phase: 'draft', turn: 0,
      passed: fill(n, false), seq: 0,
      over: false, finalGen: false, endReason: '',
      winner: -1, tied: [], scores: fill(n, 0),
      oxygen: 0, tempC: cfg.tempMin, oceans: 0,
      players: pls,
      deck: deck, discard: [],
      milestones: ms,
      lastEvent: { type: 'start', seat: -1, msg: '화성 개척 시작 — ' + (mode === 'speed' ? '스피드' : '클래식') + ' 모드, 프로젝트 카드 4장이 각자에게 공개됩니다.' }
    };
    for (i = 0; i < n; i++) dealOffer(s, i, rng);
    return s;
  }

  /* =====================================================================
     7. applyAction
     ===================================================================== */
  function nextActiveSeat(s) {
    var n = s.n, start = (s.turn + 1) % n, i;
    for (i = 0; i < n; i++) {
      var cand = (start + i) % n;
      if (cand === s.turn) return;
      if (!s.passed[cand]) { s.turn = cand; return; }
    }
  }
  function allPassed(s) {
    for (var i = 0; i < s.n; i++) if (!s.passed[i]) return false;
    return true;
  }
  function hasCard(s, seat, cid) {
    return s.players[seat].hand.indexOf(cid) >= 0;
  }

  function applyAction(state0, seat, action, rng) {
    if (!state0 || typeof state0 !== 'object') return badAction(state0, 'bad_state');
    if (state0.over === true || state0.phase === 'over') return badAction(state0, 'over');
    if (!isInt(seat) || seat < 0 || seat >= state0.n) return badAction(state0, 'bad_seat');
    if (!action || typeof action !== 'object') return badAction(state0, 'bad_action');
    if (state0.turn !== seat) return badAction(state0, 'not_your_turn');
    if (typeof rng !== 'function') rng = function () { return 0.5; };

    var s = clone(state0);
    var p = s.players[seat];
    var cfg = params(s.gameMode);
    var type = action.type;

    /* ── 드래프트 페이즈: 카드 구매/패스 ── */
    if (s.phase === 'draft') {
      if (type !== 'draft') return badAction(state0, 'need_draft');
      var offer = Array.isArray(p.offer) ? p.offer : [];
      var picks = action.picks === undefined || action.picks === null ? [] : action.picks;
      if (!Array.isArray(picks)) return badAction(state0, 'bad_picks');
      var seen = {}, norm = [], i;
      for (i = 0; i < picks.length; i++) {
        var idx = num(picks[i], -1);
        if (!isInt(idx) || idx < 0 || idx >= offer.length) return badAction(state0, 'bad_pick');
        if (seen[idx]) return badAction(state0, 'duplicate_pick');
        seen[idx] = 1; norm.push(idx);
      }
      var cost = CARD_BUY_COST * norm.length;
      if (p.mc < cost) return badAction(state0, 'not_enough_mc');
      for (i = 0; i < norm.length; i++) p.hand.push(offer[norm[i]]);
      for (i = 0; i < offer.length; i++) if (!seen[i]) s.discard.push(offer[i]);
      p.mc -= cost;
      p.offer = [];
      if (s.turn + 1 < s.n) {
        s.turn = s.turn + 1;
        setEvent(s, 'draft', seat, p.name + ' — 카드 ' + norm.length + '장 구매(' + cost + 'MC)');
      } else {
        s.turn = 0;
        s.phase = 'action';
        s.passed = fill(s.n, false);
        setEvent(s, 'draft', seat, p.name + ' — 카드 ' + norm.length + '장 구매, 이제 행동 페이즈입니다.');
      }
      bumpSeq(s);
      return okState(s);
    }

    if (s.phase !== 'action') return badAction(state0, 'bad_phase');
    if (s.passed[seat]) return badAction(state0, 'passed');

    /* ── 행동 페이즈 ── */
    if (type === 'play') {
      var hi = num(action.card, -1);
      if (!isInt(hi) || hi < 0 || hi >= p.hand.length) return badAction(state0, 'bad_card');
      var cid = p.hand[hi];
      var card = CARDS[cid];
      if (!card) return badAction(state0, 'bad_card');
      if (!meetsReq(s, seat, card)) return badAction(state0, 'req_not_met');
      var price = cardPricing(s, seat, card);
      if (!price.ok) return badAction(state0, 'not_enough_payment');
      p.mc -= price.payMc;
      p.steel -= price.paySteel;
      p.titanium -= price.payTitanium;
      p.hand.splice(hi, 1);
      p.played.push(cid);
      applyCardEffect(s, seat, card, rng);
      refreshFinal(s);
      setEvent(s, 'play', seat, p.name + ' — [' + card.name + '] 플레이');
      nextActiveSeat(s);
      bumpSeq(s);
      return okState(s);
    }

    if (type === 'asteroid') {
      if (s.tempC >= cfg.tempMax) return badAction(state0, 'temp_max');
      if (p.heat < STANDARD.asteroidHeat) return badAction(state0, 'not_enough_heat');
      p.heat -= STANDARD.asteroidHeat;
      raiseTemp(s, seat, 1);
      refreshFinal(s);
      setEvent(s, 'asteroid', seat, p.name + ' — 소행성 충돌: 온도 ' + s.tempC + '°C (TR +1)');
      nextActiveSeat(s);
      bumpSeq(s);
      return okState(s);
    }

    if (type === 'greenery') {
      var gcost = Math.max(0, STANDARD.greeneryPlants - num((CORPS[p.corp] || {}).greeneryDiscount, 0));
      if (s.oxygen >= cfg.maxO) return badAction(state0, 'oxygen_max');
      if (p.plants < gcost) return badAction(state0, 'not_enough_plants');
      p.plants -= gcost;
      p.forest += 1;
      raiseOxygen(s, seat, 1);
      refreshFinal(s);
      setEvent(s, 'greenery', seat, p.name + ' — 녹지 조성: 산소 ' + s.oxygen + '% (TR +1)');
      nextActiveSeat(s);
      bumpSeq(s);
      return okState(s);
    }

    if (type === 'ocean') {
      if (s.oceans >= cfg.maxSea) return badAction(state0, 'ocean_max');
      if (p.mc < STANDARD.oceanMc) return badAction(state0, 'not_enough_mc');
      p.mc -= STANDARD.oceanMc;
      raiseOcean(s, seat, 1);
      refreshFinal(s);
      setEvent(s, 'ocean', seat, p.name + ' — 해양 타일 배치: 해양 ' + s.oceans + '/' + cfg.maxSea + ' (TR +1)');
      nextActiveSeat(s);
      bumpSeq(s);
      return okState(s);
    }

    if (type === 'city') {
      if (p.mc < STANDARD.cityMc) return badAction(state0, 'not_enough_mc');
      p.mc -= STANDARD.cityMc;
      p.city += 1;
      p.prod.mc += 1;
      refreshFinal(s);
      setEvent(s, 'city', seat, p.name + ' — 도시 건설: 도시 +1, 크레딧 생산 +1');
      nextActiveSeat(s);
      bumpSeq(s);
      return okState(s);
    }

    if (type === 'power') {
      if (p.mc < STANDARD.powerMc) return badAction(state0, 'not_enough_mc');
      p.mc -= STANDARD.powerMc;
      p.prod.energy += 1;
      refreshFinal(s);
      setEvent(s, 'power', seat, p.name + ' — 발전소 건설: 에너지 생산 +1');
      nextActiveSeat(s);
      bumpSeq(s);
      return okState(s);
    }

    if (type === 'milestone') {
      var mi = -1, mv = action.id;
      if (isInt(mv) && mv >= 0 && mv < s.milestones.length) mi = mv;
      else {
        for (var q = 0; q < s.milestones.length; q++) if (s.milestones[q].id === mv) { mi = q; break; }
      }
      if (mi < 0) return badAction(state0, 'bad_milestone');
      var ms = s.milestones[mi];
      if (ms.owner >= 0) return badAction(state0, 'milestone_taken');
      if (!milestoneMet(s, seat, ms.id)) return badAction(state0, 'milestone_unmet');
      if (p.mc < MILESTONE_COST) return badAction(state0, 'not_enough_mc');
      p.mc -= MILESTONE_COST;
      ms.owner = seat;
      setEvent(s, 'milestone', seat, p.name + ' — 마일스톤 [' + ms.id + '] 선점 (+5점)');
      nextActiveSeat(s);
      bumpSeq(s);
      return okState(s);
    }

    if (type === 'pass') {
      s.passed[seat] = true;
      if (allPassed(s)) {
        endGeneration(s, rng);
      } else {
        setEvent(s, 'pass', seat, p.name + ' — 패스');
        nextActiveSeat(s);
      }
      bumpSeq(s);
      return okState(s);
    }

    return badAction(state0, 'bad_action');
  }

  /* =====================================================================
     8. projectForPlayer — 비밀 완전 마스킹 (원본 불변)
        · 타인의 손패(hand) · 미구매 오퍼 카드(offer) → []
        · 덱(deck) · 버림 더미(discard) → [] + 개수(deckCount/discardCount)
        · 공개 정보: 지표 · TR · 자원 · 생산력 · 플레이한 카드 · 타일 · 마일스톤
     ===================================================================== */
  function projectForPlayer(state, seat) {
    if (!state || typeof state !== 'object') return state;
    var s = clone(state);
    var n = s.n, i;
    var isSeat = isInt(seat) && seat >= 0 && seat < n;
    s.deck = [];
    s.discard = [];
    s.deckCount = Array.isArray(state.deck) ? state.deck.length : 0;
    s.discardCount = Array.isArray(state.discard) ? state.discard.length : 0;
    for (i = 0; i < n; i++) {
      var rawP = (state.players && state.players[i]) ? state.players[i] : {};
      var pj = s.players[i];
      pj.handCount = Array.isArray(rawP.hand) ? rawP.hand.length : 0;
      pj.offerCount = Array.isArray(rawP.offer) ? rawP.offer.length : 0;
      if (!(isSeat && i === seat)) {
        pj.hand = [];
        pj.offer = [];
      }
    }
    return s;
  }

  /* =====================================================================
     9. normalize — RTDB null/빈배열/희소배열 파괴 복구
     ===================================================================== */
  function normCardArr(x) {
    var raw = toArr(x), out = [];
    for (var i = 0; i < raw.length; i++) {
      var v = num(raw[i], -1);
      if (isInt(v) && v >= 0 && v < CARDS.length) out.push(v);
    }
    return out;
  }
  function normRes(obj) {
    var out = {}, src = (obj && typeof obj === 'object') ? obj : {};
    for (var i = 0; i < RES_KEYS.length; i++) {
      var k = RES_KEYS[i];
      out[k] = clampInt(src[k], 0, 9999, 0);
    }
    return out;
  }

  function normalize(state) {
    if (!state || typeof state !== 'object') state = {};
    var mode = state.gameMode === 'classic' ? 'classic' : 'speed';
    var cfg = params(mode);
    var n = clampInt(state.n, MIN_P, MAX_P, MIN_P);
    var i;

    var rawP = toArr(state.players);
    var players = [];
    for (i = 0; i < n; i++) {
      var p = (rawP[i] && typeof rawP[i] === 'object') ? rawP[i] : {};
      var prodRaw = (p.prod && typeof p.prod === 'object') ? p.prod : {};
      var prod = {};
      for (var r = 0; r < RES_KEYS.length; r++) prod[RES_KEYS[r]] = clampInt(prodRaw[RES_KEYS[r]], 0, 99, 0);
      players.push({
        name: str(p.name, '플레이어' + (i + 1), 12),
        bot: p.bot === true,
        corp: clampInt(p.corp, 0, CORPS.length - 1, 0),
        tr: clampInt(p.tr, 0, MAX_TR, START_TR),
        mc: clampInt(p.mc, 0, 9999, 0),
        steel: clampInt(p.steel, 0, 9999, 0),
        titanium: clampInt(p.titanium, 0, 9999, 0),
        plants: clampInt(p.plants, 0, 9999, 0),
        energy: clampInt(p.energy, 0, 9999, 0),
        heat: clampInt(p.heat, 0, 9999, 0),
        prod: prod,
        hand: normCardArr(p.hand),
        offer: normCardArr(p.offer),
        played: normCardArr(p.played),
        forest: clampInt(p.forest, 0, 999, 0),
        city: clampInt(p.city, 0, 999, 0)
      });
    }

    var phase = state.phase;
    if (phase !== 'draft' && phase !== 'action' && phase !== 'over') phase = 'action';
    var over = state.over === true || phase === 'over';
    if (over) phase = 'over';

    /* 온도는 트랙(2°C 단위 · tempMin 기준)에 스냅 */
    var tv = num(state.tempC, cfg.tempMin);
    if (tv < cfg.tempMin) tv = cfg.tempMin;
    if (tv > cfg.tempMax) tv = cfg.tempMax;
    var tStep = Math.round((tv - cfg.tempMin) / 2);
    var tempC = cfg.tempMin + 2 * Math.max(0, Math.min(Math.round((cfg.tempMax - cfg.tempMin) / 2), tStep));

    var er = state.endReason;
    var endReason = (er === 'terraform' || er === 'gencap') ? er : '';

    var rawMs = toArr(state.milestones), ms = [];
    for (i = 0; i < MILESTONES.length; i++) {
      var src = (rawMs[i] && typeof rawMs[i] === 'object') ? rawMs[i] : {};
      ms.push({ id: MILESTONES[i].id, owner: clampInt(src.owner, -1, n - 1, -1) });
    }

    var tiedRaw = toArr(state.tied), tied = [];
    for (i = 0; i < tiedRaw.length; i++) {
      var tv2 = num(tiedRaw[i], -1);
      if (isInt(tv2) && tv2 >= 0 && tv2 < n && tied.indexOf(tv2) < 0) tied.push(tv2);
    }

    var le = (state.lastEvent && typeof state.lastEvent === 'object') ? state.lastEvent : {};
    return {
      v: VERSION, key: KEY, gameMode: mode, n: n,
      gen: Math.max(1, num(state.gen, 1)),
      phase: phase,
      turn: clampInt(state.turn, 0, n - 1, 0),
      passed: toDenseBool(state.passed, n),
      seq: Math.max(0, num(state.seq, 0)),
      over: over,
      finalGen: state.finalGen === true,
      endReason: endReason,
      winner: clampInt(state.winner, -1, n - 1, -1),
      tied: tied,
      scores: toDenseNum(state.scores, n, 0),
      oxygen: clampInt(state.oxygen, 0, cfg.maxO, 0),
      tempC: tempC,
      oceans: clampInt(state.oceans, 0, cfg.maxSea, 0),
      players: players,
      deck: normCardArr(state.deck),
      discard: normCardArr(state.discard),
      milestones: ms,
      lastEvent: { type: str(le.type, '', 24), seat: clampInt(le.seat, -1, n - 1, -1), msg: str(le.msg, '', 480) }
    };
  }

  /* =====================================================================
     10. 봇 AI — 카드 가치 평가 · 지표 전환 · 마일스톤 · 드래프트
     ===================================================================== */
  var RES_W = { mc: 1, steel: 2, titanium: 3, plants: 1.5, energy: 1, heat: 0.75 };
  var PROD_W = { mc: 9, steel: 6, titanium: 7, plants: 7, energy: 5.5, heat: 4 };
  var VP_W = 3;
  var RAISE_W = 18;  /* 공통 지표 1단계 = TR(+4) + 개척 진척(+14) — 해양(18MC)도 이득이 되도록 */

  function cardStaticValue(card, n) {
    var e = card.eff || {}, v = 0, k;
    if (e.res) for (k in e.res) if (Object.prototype.hasOwnProperty.call(e.res, k)) v += num(e.res[k], 0) * (RES_W[k] || 1);
    if (e.prod) for (k in e.prod) if (Object.prototype.hasOwnProperty.call(e.prod, k)) v += num(e.prod[k], 0) * (PROD_W[k] || 4);
    if (e.tr) v += num(e.tr, 0) * 4;
    if (e.temp) v += num(e.temp, 0) * RAISE_W;
    if (e.oxygen) v += num(e.oxygen, 0) * RAISE_W;
    if (e.ocean) v += num(e.ocean, 0) * RAISE_W;
    if (e.forest) v += num(e.forest, 0) * FOREST_VP * VP_W;
    if (e.city) v += num(e.city, 0) * CITY_VP * VP_W;
    if (e.vp) v += num(e.vp, 0) * VP_W;
    if (e.draw) v += num(e.draw, 0) * 2.5;
    if (e.genMc) v += num(e.genMc, 0) * 4;
    if (e.vpPerForest) v += num(e.vpPerForest, 0) * 2 * VP_W;
    if (e.vpPerCity) v += num(e.vpPerCity, 0) * 2 * VP_W;
    if (e.steal) v += num(e.steal.amt, 0) * Math.max(1, (n || 4) - 1) * (RES_W[e.steal.res] || 1) * 0.55;
    if (e.drain) v += num(e.drain.amt, 0) * Math.max(1, (n || 4) - 1) * (RES_W[e.drain.res] || 1) * 0.3;
    return v;
  }

  /* 현재 상태 기준 카드 플레이 가치 (실제 획득분 기준) */
  function cardPlayValue(s, seat, card) {
    var e = card.eff || {}, v = 0, k, j, p = s.players[seat], cfg = params(s.gameMode);
    var leftover = s.finalGen || allMaxed(s);
    if (e.res && !leftover) for (k in e.res) if (Object.prototype.hasOwnProperty.call(e.res, k)) v += num(e.res[k], 0) * (RES_W[k] || 1);
    if (e.prod && !leftover) for (k in e.prod) if (Object.prototype.hasOwnProperty.call(e.prod, k)) v += num(e.prod[k], 0) * (PROD_W[k] || 4);
    if (e.tr) v += num(e.tr, 0) * 4;
    if (e.temp) {
      var tSteps = Math.max(0, Math.min(num(e.temp, 0), Math.round((cfg.tempMax - s.tempC) / 2)));
      v += tSteps * RAISE_W;
    }
    if (e.oxygen) {
      var oSteps = Math.max(0, Math.min(num(e.oxygen, 0), cfg.maxO - s.oxygen));
      v += oSteps * RAISE_W;
    }
    if (e.ocean) {
      var ocSteps = Math.max(0, Math.min(num(e.ocean, 0), cfg.maxSea - s.oceans));
      v += ocSteps * RAISE_W;
    }
    if (e.forest) v += num(e.forest, 0) * FOREST_VP * VP_W;
    if (e.city) v += num(e.city, 0) * CITY_VP * VP_W;
    if (e.vp) v += num(e.vp, 0) * VP_W;
    if (e.draw && !leftover) v += num(e.draw, 0) * 2.5;
    if (e.genMc && !leftover) v += num(e.genMc, 0) * 4;
    if (e.vpPerForest) v += num(e.vpPerForest, 0) * p.forest * VP_W;
    if (e.vpPerCity) v += num(e.vpPerCity, 0) * p.city * VP_W;
    if (e.steal) {
      var amt = num(e.steal.amt, 0);
      for (j = 0; j < s.n; j++) {
        if (j === seat) continue;
        var take = Math.min(amt, Math.max(0, s.players[j][e.steal.res] || 0));
        v += take * (RES_W[e.steal.res] || 1) * 1.15;
      }
    }
    if (e.drain) {
      var amt2 = num(e.drain.amt, 0);
      for (j = 0; j < s.n; j++) {
        if (j === seat) continue;
        var lost = Math.min(amt2, Math.max(0, s.players[j][e.drain.res] || 0));
        v += lost * (RES_W[e.drain.res] || 1) * 0.6;
      }
    }
    return v;
  }

  function botDraft(s, seat) {
    var p = s.players[seat], cfg = params(s.gameMode);
    var offer = Array.isArray(p.offer) ? p.offer : [];
    var list = [], i;
    for (i = 0; i < offer.length; i++) {
      var card = CARDS[offer[i]];
      if (!card) continue;
      var v = cardStaticValue(card, s.n);
      if (!meetsReq(s, seat, card)) v -= 3;
      var corp = CORPS[p.corp] || {};
      if (corp.discount && card.tags) {
        for (var t in corp.discount) if (Object.prototype.hasOwnProperty.call(corp.discount, t) && card.tags.indexOf(t) >= 0) v += corp.discount[t];
      }
      list.push({ i: i, v: v });
    }
    list.sort(function (a, b) { return b.v - a.v || a.i - b.i; });
    /* 바다(18MC)를 노리는 중이면 최소 8MC, 아니면 3MC 유보 */
    var reserve = (s.oceans < cfg.maxSea) ? 8 : 3;
    var budget = p.mc - reserve;
    var picks = [];
    for (i = 0; i < list.length; i++) {
      if (list[i].v < 6) continue;
      if (budget < CARD_BUY_COST) break;
      picks.push(list[i].i);
      budget -= CARD_BUY_COST;
    }
    picks.sort(function (a, b) { return a - b; });
    return { type: 'draft', picks: picks };
  }

  function botAction(s, seat) {
    var p = s.players[seat], cfg = params(s.gameMode);
    var best = null;
    function consider(util, action) {
      if (util > 0.01 && (!best || util > best.util)) best = { util: util, action: action };
    }
    var i;

    /* 1) 공용 행동 — 지표 전환은 개척 진척 보너스가 커서 우선 */
    if (s.tempC < cfg.tempMax && p.heat >= STANDARD.asteroidHeat) {
      consider(RAISE_W + 4 - STANDARD.asteroidHeat * RES_W.heat, { type: 'asteroid' });
    }
    var gcost = Math.max(0, STANDARD.greeneryPlants - num((CORPS[p.corp] || {}).greeneryDiscount, 0));
    if (s.oxygen < cfg.maxO && p.plants >= gcost) {
      consider(RAISE_W + 4 + FOREST_VP * VP_W - gcost * RES_W.plants, { type: 'greenery' });
    }
    if (s.oceans < cfg.maxSea && p.mc >= STANDARD.oceanMc) {
      consider(RAISE_W + 4 - STANDARD.oceanMc * RES_W.mc, { type: 'ocean' });
    }
    if (!s.finalGen && p.mc >= STANDARD.cityMc) {
      var citySyn = 0;
      for (i = 0; i < p.played.length; i++) {
        var pc = CARDS[p.played[i]];
        if (pc && pc.eff && pc.eff.vpPerCity) citySyn += pc.eff.vpPerCity * VP_W;
      }
      var cu = CITY_VP * VP_W + PROD_W.mc * 0.6 + citySyn - STANDARD.cityMc * RES_W.mc;
      if (p.mc >= STANDARD.cityMc + 15) cu = Math.max(cu, 2);   /* 여유 자금이면 도시 승점에 투자 */
      consider(cu, { type: 'city' });
    }
    if (!s.finalGen && p.mc >= STANDARD.powerMc + 19 && p.prod.energy < 3) {
      consider(1.5 + PROD_W.energy * 0.4 - STANDARD.powerMc * 0.5 + 2, { type: 'power' });
    }

    /* 2) 마일스톤 — 선착 +5점 */
    for (i = 0; i < s.milestones.length; i++) {
      var ms = s.milestones[i];
      if (ms.owner < 0 && p.mc >= MILESTONE_COST && milestoneMet(s, seat, ms.id)) {
        consider(MILESTONE_VP * VP_W - MILESTONE_COST, { type: 'milestone', id: ms.id });
      }
    }

    /* 3) 손패 카드 플레이 */
    for (i = 0; i < p.hand.length; i++) {
      var card = CARDS[p.hand[i]];
      if (!card) continue;
      if (!meetsReq(s, seat, card)) continue;
      var price = cardPricing(s, seat, card);
      if (!price.ok) continue;
      var val = cardPlayValue(s, seat, card);
      var payVal = price.payMc * RES_W.mc + price.paySteel * 1.6 + price.payTitanium * 2.6;
      consider(val - payVal, { type: 'play', card: i });
    }

    if (best) return best.action;
    return { type: 'pass' };
  }

  function nextBotAction(state, seat, rng) {
    if (!state || typeof state !== 'object') return null;
    if (state.over === true || state.phase === 'over') return null;
    if (!isInt(seat) || seat < 0 || seat >= state.n) return null;
    if (state.turn !== seat) return null;
    if (state.phase === 'draft') return botDraft(state, seat);
    if (state.phase === 'action') {
      if (state.passed && state.passed[seat]) return null;
      return botAction(state, seat);
    }
    return null;
  }

  /* =====================================================================
     11. 플러그인 조립 · 메타 · 등록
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
        phase: state && state.phase, over: !!(state && state.phase === 'over'),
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
    key: KEY, name: '🚀 화성 개척', emoji: '🚀',
    genre: 'strategy', genreName: '엔진 빌딩 · 테라포밍',
    min: MIN_P, max: MAX_P, minP: MIN_P, maxP: MAX_P,
    bots: true, botTarget: 4, minutes: 35, isNew: true,
    desc: '산소·온도·해양 세 지표를 모두 최대로 끌어올려 화성을 살아 숨 쉬는 행성으로 바꾸는 엔진 빌딩 게임. 기업 4종과 프로젝트 카드 59종으로 생산력을 키우고, 소행성·녹지·도시·해양을 세대마다 넓혀 최고 점수를 노리세요!',
    intro: '당신은 화성 개척 기업의 책임자입니다. 매 세대 시작 시 프로젝트 카드 4장이 공개되면 카드당 3MC로 원하는 장만 사서 손에 넣으세요(안 산 카드는 버려집니다). 행동 차례에는 손의 카드를 내거나, 공용 프로젝트로 소행성(열 8 → 온도 +1단계), 녹지(식물 8 → 숲 + 산소 +1), 도시(25MC), 해양(18MC), 발전소(11MC)를 진행하고, 조건을 만족하면 마일스톤(8MC, 선착 +5점)을 선점합니다. 세대가 끝나면 남은 에너지가 열로 바뀌고, 생산력과 TR만큼의 크레딧을 받습니다. 산소·온도·해양 세 지표가 모두 최대에 닿으면 그 세대를 마지막으로 정산하고 종료! 최종 점수는 TR + 카드 승점 + 타일(숲·도시) + 마일스톤(+5)의 합입니다.',
    tags: ['화성 개척', '테라포밍', '테라포밍 마스', '엔진 빌딩', '전략', '자원 관리', '건설', '우주', 'mars', 'terraform'],
    modes: {
      speed: { name: '⚡ 스피드 개척', emoji: '⚡', desc: '산소 8% · 온도 −18~+8°C · 해양 5개 · 시작 생산력 +1 — 빠른 5~7세대' },
      classic: { name: '👑 클래식 개척', emoji: '👑', desc: '산소 14% · 온도 −30~+8°C · 해양 9개 · 정통 테라포밍' }
    }
  };

  var PLUGIN = buildPlugin(META, {
    createState: createState, applyAction: applyAction, projectForPlayer: projectForPlayer,
    normalize: normalize, nextBotAction: nextBotAction,
    extra: {
      helpers: {
        MODES_CFG: MODES_CFG, STANDARD: STANDARD, RES_KEYS: RES_KEYS, TAGS: TAGS, TAG_NAMES: TAG_NAMES,
        KIND_NAMES: KIND_NAMES, CORPS: CORPS, CORP_BY_ID: CORP_BY_ID, CARDS: CARDS, MILESTONES: MILESTONES,
        CARD_BUY_COST: CARD_BUY_COST, MILESTONE_COST: MILESTONE_COST, MILESTONE_VP: MILESTONE_VP,
        FOREST_VP: FOREST_VP, CITY_VP: CITY_VP, START_TR: START_TR,
        params: params, allMaxed: allMaxed, meetsReq: meetsReq, cardPricing: cardPricing,
        milestoneMet: milestoneMet, sumProd: sumProd, scoreOf: scoreOf,
        cardStaticValue: cardStaticValue, cardPlayValue: cardPlayValue
      }
    }
  });

  /* =====================================================================
     Exports
     ===================================================================== */
  var GAMES = { mars: PLUGIN };
  var PACK = {
    VERSION: VERSION,
    keys: [KEY],
    games: GAMES,
    mars: PLUGIN,
    data: {
      cards: CARDS.map(function (c) { return { id: c.id, name: c.name, kind: c.kind, tags: c.tags.slice(), cost: c.cost, req: c.req ? clone(c.req) : null, vp: c.vp, eff: clone(c.eff), text: c.text }; }),
      corps: CORPS.map(function (c) { return { id: c.id, name: c.name, emoji: c.emoji, tag: c.tag, desc: c.desc, start: clone(c.start), prod: clone(c.prod), discount: c.discount ? clone(c.discount) : null, greeneryDiscount: c.greeneryDiscount || 0, endHeat: c.endHeat || 0 }; }),
      milestones: MILESTONES.map(function (m) { return { id: m.id, name: m.name, emoji: m.emoji, desc: m.desc }; }),
      modes: MODES_CFG, standard: STANDARD, tags: TAGS, tagNames: TAG_NAMES
    },
    helpers: PLUGIN.helpers
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = PACK;
  root.BH_G24 = PACK;

  /* BH_PLUGINS 가 이미 로드돼 있으면 자동 등록 (이미 등록된 key 는 건너뜀) */
  try {
    if (root.BH_PLUGINS && typeof root.BH_PLUGINS.register === 'function') {
      if (!root.BH_PLUGINS.has(KEY)) root.BH_PLUGINS.register(PLUGIN);
    }
  } catch (e) { /* 레지스트리 등록 실패는 모듈 사용을 막지 않는다 */ }
})(typeof window !== 'undefined' ? window : globalThis);
