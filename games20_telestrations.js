/* =====================================================================
   GAMES 20 — 🎨 그림 이어 말하기 (텔레스트레이션 방식) 독립 플러그인 모듈

   오리지널 한국어 테마/룰:
     · 내장 제시어 풀 162개 (쉬움 60 · 보통 56 · 황당 46, 중복 0)
     · 스케치북 전달 릴레이 — 단어 → 그림 → 추측 → 그림 → 추측 … (draw ↔ guess 교대)
     · 그림은 경량 벡터 스트로크 JSON (정수 좌표 0..1000 · 스트로크 수/점 수/전체 점 상한 캡)
     · 비밀 마스킹 — 진행 중에는 '내가 지금 이어받은 스케치북의 직전 페이지만' 보이고
       앞선 원 제시어·이전 페이지는 projectForPlayer에서 완전 마스킹. 최종 공개(reveal)에서만 전체 체인 오픈
     · 최종 공개에서 '가장 웃긴 변질(funny)' / '제시어 적중(hit)' 보너스 투표 → 점수·우승
     · ⚡ speed (최대 3페이지: 단어→그림→단어 압축) / 👑 classic (인원수만큼 풀 체인, 최대 6페이지 캡)
     · 봇 AI — 제시어 아이콘 템플릿(20종) + 즉석 낙서 벡터 스트로크 생성 / 도형 특징으로 그림을 읽어 추측 / 변질 투표

   Standalone module (parallel-safe — engine.js / protocol.js / app.js / index.html /
   catalog.js / modes.js / transport.js / firebase-config.js 무수정):
     window.BH_G20   /   Node module.exports
   Plugin contract (BH_PLUGINS 호환, 7개 필수 메서드):
     meta, modes, createState(players, setup, rng), applyAction(state, seat, action, rng),
     projectForPlayer(state, seat), normalize(state), nextBotAction(state, seat, rng),
     renderView(state, seat), onAction(state, seat, action)
   Root 가 BH_PLUGINS 를 갖고 있으면 로드 시 telestrations 를 자동 등록한다(이미 있으면 건너뜀).

   모든 제시어·문구·아이콘 도형은 오리지널 창작물이며 원작의 고유 일러스트/문구를 베끼지 않았다.
   ===================================================================== */
(function (root) {
  'use strict';

  var VERSION = 1;
  var KEY = 'telestrations';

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
  function toDenseNum(x, len, def) {
    var raw = toArr(x), out = fill(len, def);
    for (var i = 0; i < len && i < raw.length; i++) {
      var v = raw[i];
      if (typeof v === 'number' && isFinite(v)) out[i] = Math.floor(v);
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

  /* =====================================================================
     1. 내장 제시어 풀 162개 (쉬움 60 · 보통 56 · 황당 46 · 중복 0)
     ===================================================================== */
  var DIFF_NAMES = ['쉬움', '보통', '황당'];
  var DIFF_KEYS = ['easy', 'normal', 'wacky'];
  var RAW_EASY = '집,해,나무,고양이,자동차,물고기,별,하트,사과,커피,책,시계,산,꽃,우산,눈사람,로켓,왕관,열쇠,유령,달,구름,비,눈,불,물,바다,강,돌,풀,새,개,소,돼지,토끼,사자,호랑이,코끼리,원숭이,뱀,개구리,나비,벌,개미,거북이,펭귄,닭,계란,빵,우유,사탕,아이스크림,피자,김밥,라면,신발,모자,안경,가방,침대'.split(',');
  var RAW_NORMAL = '축구,야구,농구,수영,자전거,기차,비행기,배,버스,택시,소방차,경찰차,헬리콥터,잠수함,텐트,낚시,등산,소풍,생일,결혼식,졸업,태풍,무지개,번개,일출,보름달,지구본,망원경,로봇,컴퓨터,휴대폰,이어폰,카메라,연필,가위,지도,편지,달력,텔레비전,냉장고,세탁기,청소기,선풍기,프라이팬,주전자,숟가락,젓가락,도시락,케이크,붕어빵,치킨,떡볶이,수박,딸기,바나나,해바라기'.split(',');
  var RAW_WACKY = '좀비 아파트,외계인 김장,날아다니는 김치,눈물 흘리는 냉장고,치즈를 신은 고양이,양말을 먹는 세탁기,수영하는 로봇,커피를 마시는 공룡,우주에서 이사,퇴근하는 달,염색한 호랑이,화난 꽃병,줄넘기하는 코끼리,양치하는 악어,잠자는 유령,쇼핑하는 외계인,낚시하는 고양이,노래하는 냄비,줄 서는 펭귄,김치를 거부하는 외계인,안경 쓴 두부,우산 쓴 물고기,운동하는 만두,도망가는 붕어빵,수염 난 달걀,염색한 사자,비행하는 코뿔소,춤추는 붓,셀카 찍는 유인원,게임하는 할머니,테니스 치는 문어,요리하는 갈매기,울고 있는 피자,줄넘기하는 지렁이,스키 타는 거북이,면도하는 고릴라,낙하산 탄 햄스터,마술하는 토끼,노트북 든 고릴라,잠수하는 닭,비 오는 날 바비큐,배달 가는 달팽이,양궁하는 백조,벌을 기다리는 곰,이불 속 아침,이발하는 양'.split(',');

  var WORDS = []; /* { w, d } — d: 0 쉬움 / 1 보통 / 2 황당 */
  (function buildPool() {
    var groups = [RAW_EASY, RAW_NORMAL, RAW_WACKY];
    var seen = {};
    for (var d = 0; d < groups.length; d++) {
      for (var i = 0; i < groups[d].length; i++) {
        var w = String(groups[d][i]).trim();
        if (!w || seen[w]) continue;
        seen[w] = 1;
        WORDS.push({ w: w, d: d });
      }
    }
  })();

  /* 아이콘 템플릿 매핑 — 정확히 일치하는 제시어만 (봇 그림/추측용) */
  var WORD_ICON = {
    '집': 'house', '해': 'sun', '나무': 'tree', '고양이': 'cat', '자동차': 'car',
    '물고기': 'fish', '별': 'star', '하트': 'heart', '사과': 'apple', '커피': 'cup',
    '책': 'book', '시계': 'clock', '산': 'mountain', '꽃': 'flower', '우산': 'umbrella',
    '눈사람': 'snowman', '로켓': 'rocket', '왕관': 'crown', '열쇠': 'key', '유령': 'ghost'
  };

  /* =====================================================================
     2. 경량 벡터 스트로크 — 좌표 정수 0..1000 · 상한 캡
     ===================================================================== */
  var CANVAS = 1000;
  var LIMITS = {
    maxStrokes: 24,          /* 그림 1장 최대 스트로크 수 */
    maxPtsPerStroke: 48,     /* 스트로크 1개 최대 숫자 수 (= 점 24개) */
    maxTotalPts: 360,        /* 그림 1장 최대 숫자 수 (= 점 180개) */
    maxWordLen: 24,          /* 추측 단어 최대 글자 */
    colors: 8,               /* 0..7 팔레트 */
    minWidth: 1, maxWidth: 3
  };
  var MAX_COLOR = LIMITS.colors - 1;
  function isFiniteNum(v) { return typeof v === 'number' && isFinite(v); }

  /* 어떤 입력이 와도 RTDB 안전한 정수 스트로크 배열로 정제 (상한 캡) */
  function sanitizeStrokes(raw) {
    if (!Array.isArray(raw)) return [];
    var out = [], total = 0;
    for (var i = 0; i < raw.length && out.length < LIMITS.maxStrokes; i++) {
      var st = raw[i];
      if (!st || typeof st !== 'object' || Array.isArray(st)) continue;
      var p = st.p;
      if (!Array.isArray(p) || p.length < 2) continue;
      var ok = true, pts = [];
      for (var j = 0; j < p.length; j++) {
        if (!isFiniteNum(p[j])) { ok = false; break; }
        var iv = Math.round(p[j]);
        if (iv < 0) iv = 0; if (iv > CANVAS) iv = CANVAS;
        pts.push(iv);
      }
      if (!ok) continue;
      if (pts.length % 2 === 1) pts.pop();
      if (pts.length > LIMITS.maxPtsPerStroke) pts = pts.slice(0, LIMITS.maxPtsPerStroke);
      if (pts.length < 2) continue;
      if (total + pts.length > LIMITS.maxTotalPts) {
        var room = LIMITS.maxTotalPts - total;
        room -= room % 2;
        if (room < 2) break;
        pts = pts.slice(0, room);
      }
      total += pts.length;
      out.push({ c: clampInt(st.c, 0, MAX_COLOR, 0), w: clampInt(st.w, LIMITS.minWidth, LIMITS.maxWidth, 2), p: pts });
    }
    return out;
  }

  function cleanWord(v) {
    if (typeof v !== 'string' && typeof v !== 'number') return '';
    var s = String(v).replace(/\s+/g, ' ').trim();
    if (s.length > LIMITS.maxWordLen) s = s.slice(0, LIMITS.maxWordLen).trim();
    return s;
  }
  function normWord(v) { return String(v == null ? '' : v).toLowerCase().replace(/\s+/g, ''); }

  /* =====================================================================
     3. 봇 그림 아이콘 템플릿 20종 + 도형 특징 인식
     ===================================================================== */
  function tLine(x1, y1, x2, y2) {
    return [clampInt(x1, 0, CANVAS, 0), clampInt(y1, 0, CANVAS, 0), clampInt(x2, 0, CANVAS, 0), clampInt(y2, 0, CANVAS, 0)];
  }
  function tLoop(list) {
    var p = [];
    for (var i = 0; i < list.length; i++) p.push(clampInt(list[i][0], 0, CANVAS, 0), clampInt(list[i][1], 0, CANVAS, 0));
    p.push(p[0], p[1]);
    return p;
  }
  function tCircle(cx, cy, r, n, rot) {
    n = n || 12; rot = rot || 0;
    var p = [];
    for (var i = 0; i < n; i++) {
      var a = rot + Math.PI * 2 * i / n;
      p.push(clampInt(cx + r * Math.cos(a), 0, CANVAS, 0), clampInt(cy + r * Math.sin(a), 0, CANVAS, 0));
    }
    p.push(p[0], p[1]);
    return p;
  }
  function tEllipse(cx, cy, rx, ry, n) {
    n = n || 14;
    var p = [];
    for (var i = 0; i < n; i++) {
      var a = Math.PI * 2 * i / n;
      p.push(clampInt(cx + rx * Math.cos(a), 0, CANVAS, 0), clampInt(cy + ry * Math.sin(a), 0, CANVAS, 0));
    }
    p.push(p[0], p[1]);
    return p;
  }
  function tStar(cx, cy, ro, ri, n) {
    var p = [];
    for (var i = 0; i < n * 2; i++) {
      var a = -Math.PI / 2 + Math.PI * i / n;
      var r = (i % 2 === 0) ? ro : ri;
      p.push(clampInt(cx + r * Math.cos(a), 0, CANVAS, 0), clampInt(cy + r * Math.sin(a), 0, CANVAS, 0));
    }
    p.push(p[0], p[1]);
    return p;
  }
  function tHeart(cx, cy, s) {
    var p = [], N = 20;
    for (var i = 0; i < N; i++) {
      var t = Math.PI * 2 * i / N;
      var x = 16 * Math.pow(Math.sin(t), 3);
      var y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
      p.push(clampInt(cx + x * s, 0, CANVAS, 0), clampInt(cy - y * s, 0, CANVAS, 0));
    }
    p.push(p[0], p[1]);
    return p;
  }
  function tDot(x, y) { return [clampInt(x, 0, CANVAS, 0), clampInt(y, 0, CANVAS, 0)]; }

  var TEMPLATE_SPECS = [
    { key: 'house', word: '집', build: function () {
      return [
        { c: 1, w: 3, p: tLine(150, 470, 500, 190) },
        { c: 1, w: 3, p: tLine(500, 190, 850, 470) },
        { c: 6, w: 3, p: tLoop([[150, 470], [850, 470], [850, 820], [150, 820]]) },
        { c: 0, w: 3, p: tLoop([[430, 640], [570, 640], [570, 820], [430, 820]]) },
        { c: 4, w: 3, p: tLoop([[230, 540], [350, 540], [350, 660], [230, 660]]) }
      ];
    } },
    { key: 'sun', word: '해', build: function () {
      var a = [{ c: 2, w: 3, p: tCircle(500, 500, 200, 12) }];
      for (var k = 0; k < 8; k++) {
        var an = Math.PI / 4 * k;
        a.push({ c: 2, w: 2, p: tLine(500 + 285 * Math.cos(an), 500 + 285 * Math.sin(an), 500 + 405 * Math.cos(an), 500 + 405 * Math.sin(an)) });
      }
      return a;
    } },
    { key: 'tree', word: '나무', build: function () {
      return [
        { c: 3, w: 3, p: tCircle(500, 360, 230, 12) },
        { c: 3, w: 3, p: tCircle(300, 480, 130, 10) },
        { c: 6, w: 3, p: tLine(500, 590, 500, 850) },
        { c: 6, w: 2, p: tLine(500, 690, 610, 630) }
      ];
    } },
    { key: 'cat', word: '고양이', build: function () {
      return [
        { c: 0, w: 3, p: tCircle(500, 570, 210, 12) },
        { c: 0, w: 3, p: tLoop([[330, 430], [360, 220], [500, 350]]) },
        { c: 0, w: 3, p: tLoop([[670, 430], [640, 220], [500, 350]]) },
        { c: 3, w: 3, p: tDot(420, 560) },
        { c: 3, w: 3, p: tDot(580, 560) },
        { c: 0, w: 2, p: tLine(260, 610, 110, 585) },
        { c: 0, w: 2, p: tLine(740, 610, 890, 585) }
      ];
    } },
    { key: 'car', word: '자동차', build: function () {
      return [
        { c: 1, w: 3, p: tLoop([[120, 600], [880, 600], [880, 740], [120, 740]]) },
        { c: 4, w: 3, p: tLoop([[280, 600], [390, 440], [610, 440], [720, 600]]) },
        { c: 0, w: 3, p: tCircle(300, 760, 80, 10) },
        { c: 0, w: 3, p: tCircle(700, 760, 80, 10) },
        { c: 2, w: 3, p: tDot(840, 650) }
      ];
    } },
    { key: 'fish', word: '물고기', build: function () {
      return [
        { c: 4, w: 3, p: tEllipse(460, 500, 260, 160, 14) },
        { c: 4, w: 3, p: tLoop([[700, 500], [880, 360], [880, 640]]) },
        { c: 0, w: 3, p: tDot(330, 450) },
        { c: 1, w: 2, p: tLine(230, 540, 310, 560) },
        { c: 4, w: 2, p: tLine(430, 430, 470, 350) }
      ];
    } },
    { key: 'star', word: '별', build: function () {
      return [{ c: 2, w: 3, p: tStar(500, 520, 320, 140, 5) }];
    } },
    { key: 'heart', word: '하트', build: function () {
      return [
        { c: 1, w: 3, p: tHeart(500, 500, 15) },
        { c: 5, w: 3, p: tDot(790, 250) }
      ];
    } },
    { key: 'apple', word: '사과', build: function () {
      return [
        { c: 1, w: 3, p: tCircle(500, 580, 230, 14) },
        { c: 6, w: 3, p: tLine(500, 350, 530, 240) },
        { c: 3, w: 3, p: tLoop([[520, 300], [680, 260], [600, 370]]) }
      ];
    } },
    { key: 'cup', word: '커피', build: function () {
      return [
        { c: 6, w: 3, p: tLoop([[320, 380], [680, 380], [620, 700], [380, 700]]) },
        { c: 6, w: 3, p: tCircle(720, 520, 90, 10) },
        { c: 7, w: 2, p: tLine(430, 320, 410, 220) },
        { c: 7, w: 2, p: tLine(560, 320, 580, 220) }
      ];
    } },
    { key: 'book', word: '책', build: function () {
      return [
        { c: 6, w: 3, p: tLoop([[180, 300], [820, 300], [820, 760], [180, 760]]) },
        { c: 0, w: 3, p: tLine(180, 300, 180, 760) },
        { c: 4, w: 2, p: tLine(300, 420, 700, 420) },
        { c: 4, w: 2, p: tLine(300, 520, 700, 520) }
      ];
    } },
    { key: 'clock', word: '시계', build: function () {
      return [
        { c: 0, w: 3, p: tCircle(500, 500, 280, 14) },
        { c: 1, w: 3, p: tLine(500, 500, 500, 300) },
        { c: 1, w: 3, p: tLine(500, 500, 650, 580) }
      ];
    } },
    { key: 'mountain', word: '산', build: function () {
      return [
        { c: 7, w: 3, p: tLoop([[120, 800], [380, 320], [640, 800]]) },
        { c: 7, w: 3, p: tLoop([[420, 800], [640, 420], [860, 800]]) },
        { c: 2, w: 3, p: tCircle(760, 260, 80, 10) }
      ];
    } },
    { key: 'flower', word: '꽃', build: function () {
      var a = [{ c: 2, w: 3, p: tCircle(500, 380, 80, 10) }];
      for (var k = 0; k < 5; k++) {
        var an = Math.PI * 2 * k / 5 - Math.PI / 2;
        a.push({ c: 1, w: 3, p: tCircle(500 + 155 * Math.cos(an), 380 + 155 * Math.sin(an), 90, 10) });
      }
      a.push({ c: 3, w: 3, p: tLine(500, 470, 500, 860) });
      a.push({ c: 3, w: 3, p: tLoop([[500, 680], [660, 600], [640, 740]]) });
      return a;
    } },
    { key: 'umbrella', word: '우산', build: function () {
      var arc = [];
      for (var i = 0; i <= 10; i++) {
        var a = Math.PI + Math.PI * i / 10;
        arc.push([500 + 360 * Math.cos(a), 520 + 360 * Math.sin(a)]);
      }
      return [
        { c: 5, w: 3, p: tLoop(arc) },
        { c: 0, w: 3, p: tLine(500, 520, 500, 800) },
        { c: 0, w: 3, p: tLine(500, 800, 580, 850) },
        { c: 0, w: 3, p: tLine(580, 850, 630, 800) },
        { c: 4, w: 3, p: tDot(300, 700) },
        { c: 4, w: 3, p: tDot(720, 680) }
      ];
    } },
    { key: 'snowman', word: '눈사람', build: function () {
      return [
        { c: 7, w: 3, p: tCircle(500, 690, 190, 12) },
        { c: 7, w: 3, p: tCircle(500, 400, 140, 12) },
        { c: 0, w: 3, p: tDot(450, 370) },
        { c: 0, w: 3, p: tDot(550, 370) },
        { c: 2, w: 3, p: tLine(500, 410, 560, 430) },
        { c: 6, w: 2, p: tLine(370, 480, 200, 420) },
        { c: 6, w: 2, p: tLine(630, 480, 800, 420) }
      ];
    } },
    { key: 'rocket', word: '로켓', build: function () {
      return [
        { c: 7, w: 3, p: tLoop([[500, 120], [640, 340], [600, 660], [400, 660], [360, 340]]) },
        { c: 1, w: 3, p: tLoop([[400, 520], [260, 720], [400, 660]]) },
        { c: 1, w: 3, p: tLoop([[600, 520], [740, 720], [600, 660]]) },
        { c: 4, w: 3, p: tCircle(500, 380, 70, 10) },
        { c: 2, w: 3, p: tLine(440, 680, 470, 820) },
        { c: 2, w: 3, p: tLine(560, 680, 530, 820) }
      ];
    } },
    { key: 'crown', word: '왕관', build: function () {
      return [
        { c: 2, w: 3, p: tLoop([[200, 700], [240, 380], [380, 560], [500, 330], [620, 560], [760, 380], [800, 700]]) },
        { c: 1, w: 3, p: tDot(300, 650) },
        { c: 4, w: 3, p: tDot(500, 620) },
        { c: 3, w: 3, p: tDot(700, 650) }
      ];
    } },
    { key: 'key', word: '열쇠', build: function () {
      return [
        { c: 7, w: 3, p: tCircle(300, 400, 130, 12) },
        { c: 7, w: 3, p: tLine(430, 400, 820, 400) },
        { c: 7, w: 3, p: tLine(720, 400, 720, 500) },
        { c: 7, w: 3, p: tLine(800, 400, 800, 480) }
      ];
    } },
    { key: 'ghost', word: '유령', build: function () {
      return [
        { c: 5, w: 3, p: tLoop([[300, 780], [300, 400], [380, 260], [500, 220], [620, 260], [700, 400], [700, 780], [620, 720], [540, 780], [460, 720], [380, 780]]) },
        { c: 0, w: 3, p: tDot(430, 420) },
        { c: 0, w: 3, p: tDot(570, 420) },
        { c: 0, w: 2, p: tLine(450, 520, 550, 520) }
      ];
    } }
  ];

  /* 도형 특징 — 스트로크 수/닫힌 고리/점/색 비트마스크/가로세로비/중심 */
  function popcount(x) { var c = 0; while (x) { x &= (x - 1); c++; } return c; }
  function sketchFeatures(strokes) {
    var sc = 0, loops = 0, dots = 0, mask = 0;
    var minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9, pts = 0;
    var arr = Array.isArray(strokes) ? strokes : [];
    for (var i = 0; i < arr.length; i++) {
      var st = arr[i];
      if (!st || !Array.isArray(st.p) || st.p.length < 2) continue;
      sc++;
      mask |= (1 << clampInt(st.c, 0, MAX_COLOR, 0));
      var p = st.p, nPts = Math.floor(p.length / 2);
      if (nPts <= 1) dots++;
      else {
        var dx = p[0] - p[p.length - 2], dy = p[1] - p[p.length - 1];
        if (Math.abs(dx) <= 16 && Math.abs(dy) <= 16) loops++;
      }
      for (var j = 0; j + 1 < p.length; j += 2) {
        var x = p[j], y = p[j + 1];
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        pts++;
      }
    }
    var aspect = 1, cx = 500, cy = 500;
    if (pts > 0) {
      var w = (maxX - minX) + 1, h = (maxY - minY) + 1;
      aspect = w / h;
      if (!isFinite(aspect) || aspect < 0.1) aspect = 0.1;
      if (aspect > 10) aspect = 10;
      cx = (minX + maxX) / 2; cy = (minY + maxY) / 2;
    }
    return { sc: sc, loops: loops, dots: dots, mask: mask, aspect: aspect, cx: cx, cy: cy };
  }
  function featureDist(a, b) {
    return Math.abs(a.sc - b.sc) * 10
      + Math.abs(a.loops - b.loops) * 8
      + Math.abs(a.dots - b.dots) * 8
      + popcount(a.mask ^ b.mask) * 3
      + Math.abs(a.aspect - b.aspect) * 6
      + (Math.abs(a.cx - b.cx) + Math.abs(a.cy - b.cy)) / 1000 * 8;
  }

  var TEMPLATES = [];
  var TPL_BY_KEY = {};
  (function buildTemplates() {
    for (var i = 0; i < TEMPLATE_SPECS.length; i++) {
      var sp = TEMPLATE_SPECS[i];
      var strokes = sp.build();
      var t = { key: sp.key, word: sp.word, strokes: strokes, feat: sketchFeatures(strokes) };
      TEMPLATES.push(t);
      TPL_BY_KEY[sp.key] = t;
    }
  })();
  var RECOG_THRESHOLD = 6.0;

  function jitterStrokes(strokes, rng) {
    var out = [];
    for (var i = 0; i < strokes.length; i++) {
      var s = strokes[i], p = [];
      for (var j = 0; j + 1 < s.p.length; j += 2) {
        var dx = Math.floor(rng() * 9) - 4, dy = Math.floor(rng() * 9) - 4;
        p.push(clampInt(s.p[j] + dx, 0, CANVAS, 0), clampInt(s.p[j + 1] + dy, 0, CANVAS, 0));
      }
      out.push({ c: s.c, w: s.w, p: p });
    }
    return out;
  }
  /* 아이콘 템플릿이 없는 제시어 → 즉석 낙서(고리·꺾은선·선) */
  function doodleStrokes(rng) {
    var sc = 3 + Math.floor(rng() * 4);
    var out = [];
    for (var i = 0; i < sc; i++) {
      var kind = Math.floor(rng() * 3);
      var color = Math.floor(rng() * LIMITS.colors);
      var width = 1 + Math.floor(rng() * 3);
      var cx = 150 + rng() * 700, cy = 150 + rng() * 700;
      if (kind === 0) {
        var r0 = 60 + rng() * 180;
        out.push({ c: color, w: width, p: tCircle(cx, cy, r0, 8 + Math.floor(rng() * 5), rng() * 6.28) });
      } else if (kind === 1) {
        var n = 3 + Math.floor(rng() * 3), arr = [];
        for (var j = 0; j < n; j++) arr.push(clampInt(cx + (rng() - 0.5) * 400, 0, CANVAS, 0), clampInt(cy + (rng() - 0.5) * 400, 0, CANVAS, 0));
        out.push({ c: color, w: width, p: arr });
      } else {
        out.push({ c: color, w: width, p: tLine(cx, cy, cx + (rng() - 0.5) * 500, cy + (rng() - 0.5) * 500) });
      }
    }
    return out;
  }
  /* 제시어 텍스트 → 봇 스트로크 (아이콘 템플릿 + 지터, 없으면 낙서) */
  function botSketch(text, rng) {
    rng = rng || function () { return 0.5; };
    var t = String(text == null ? '' : text).trim();
    var iconKey = WORD_ICON[t];
    if (iconKey && TPL_BY_KEY[iconKey]) return jitterStrokes(TPL_BY_KEY[iconKey].strokes, rng);
    return doodleStrokes(rng);
  }
  /* 그림 스트로크 → 봇 추측 (가장 가까운 아이콘 템플릿, 애매하면 풀에서 무작위) */
  function botGuess(strokes, rng) {
    rng = rng || function () { return 0.5; };
    var f = sketchFeatures(strokes);
    if (f.sc > 0) {
      var best = null, bestD = 1e9;
      for (var i = 0; i < TEMPLATES.length; i++) {
        var d = featureDist(f, TEMPLATES[i].feat);
        if (d < bestD) { bestD = d; best = TEMPLATES[i]; }
      }
      if (best && bestD <= RECOG_THRESHOLD) return best.word;
    }
    return WORDS[pickIdx(rng, WORDS.length)].w;
  }

  /* =====================================================================
     4. 상태 생성
     ===================================================================== */
  function pickWords(n, diffKey, rng) {
    var pool = [], i;
    for (i = 0; i < WORDS.length; i++) {
      if (diffKey === 'mix' || DIFF_KEYS[WORDS[i].d] === diffKey) pool.push(WORDS[i]);
    }
    if (pool.length < n) pool = WORDS.slice();
    var idx = [];
    for (i = 0; i < pool.length; i++) idx.push(i);
    shuffleArr(idx, rng);
    var out = [];
    for (i = 0; i < n; i++) out.push(pool[idx[i]]);
    return out;
  }
  function diffOf(setup) {
    setup = setup || {};
    var d = setup.diff || setup.difficulty;
    return (d === 'easy' || d === 'normal' || d === 'wacky') ? d : 'mix';
  }
  function chainLenOf(gameMode, n) {
    return gameMode === 'classic' ? Math.min(n, 6) : 3;
  }

  function tsCreate(players, setup, rng) {
    rng = rng || function () { return 0.5; };
    setup = setup || {};
    var ro = roster(players, setup, 3, 8);
    var gameMode = modeOf(setup), n = ro.n;
    var chainLen = chainLenOf(gameMode, n);
    var diff = diffOf(setup);
    var words = pickWords(n, diff, rng);
    var pls = [], books = [];
    for (var i = 0; i < n; i++) {
      pls.push({ name: ro.names[i], bot: !!ro.bots[i], score: 0, votes: 0, hit: 0 });
      books.push({ owner: i, pages: [{ t: 0, w: words[i].w, d: words[i].d, by: i }] });
    }
    return {
      v: VERSION, key: KEY, gameMode: gameMode, n: n,
      chainLen: chainLen, maxRounds: chainLen - 1,
      round: 1, phase: 'play', turn: 0, turnCount: 0, seq: 0, over: false, winner: -1, tied: [],
      diff: diff,
      players: pls, books: books,
      votes: fill(n, -1), voteKinds: fill(n, 0), scores: fill(n, 0),
      lastEvent: { type: 'start', seat: 0, cell: -1, msg: '그림 이어 말하기 시작! 각자 스케치북에 제시어가 적혀 있어요' }
    };
  }

  /* =====================================================================
     5. 체인 판정 헬퍼
     ===================================================================== */
  function bookOfRound(s, seat) { return ((seat - s.round) % s.n + s.n) % s.n; }
  function bookOutcome(s, b) {
    var pages = (s.books[b] && Array.isArray(s.books[b].pages)) ? s.books[b].pages : [];
    var orig = pages.length && pages[0] ? String(pages[0].w || '') : '';
    var lastGuess = null;
    for (var j = pages.length - 1; j >= 0; j--) {
      if (pages[j] && pages[j].t === 2) { lastGuess = pages[j]; break; }
    }
    var finalW = lastGuess ? String(lastGuess.w || '') : '';
    var hit = !!(lastGuess && orig && normWord(finalW) === normWord(orig));
    return { orig: orig, finalW: finalW, hit: hit, guesser: lastGuess ? lastGuess.by : -1, hasGuess: !!lastGuess };
  }
  function bookHits(s, b) { return bookOutcome(s, b).hit; }

  /* =====================================================================
     6. 액션 처리 — play(그리기/추측) → reveal(공개·투표) → over
     ===================================================================== */
  function finalize(s) {
    var n = s.n, i, b;
    var hitFlag = fill(n, 0), finalBy = fill(n, -1);
    for (b = 0; b < n; b++) {
      var o = bookOutcome(s, b);
      if (o.hit) { hitFlag[b] = 1; finalBy[b] = o.guesser; }
    }
    var scores = fill(n, 0), funnyRcv = fill(n, 0);
    for (b = 0; b < n; b++) if (hitFlag[b] && finalBy[b] >= 0 && finalBy[b] < n) scores[finalBy[b]] += 3;
    for (i = 0; i < n; i++) {
      var vb = s.votes[i];
      if (!(vb >= 0 && vb < n)) continue;
      if (s.voteKinds[i] === 1) {
        if (hitFlag[vb] && finalBy[vb] >= 0) scores[finalBy[vb]] += 2;
      } else {
        scores[vb] += 2;
        funnyRcv[vb] += 1;
      }
    }
    for (i = 0; i < n; i++) {
      s.players[i].score = scores[i];
      s.players[i].votes = funnyRcv[i];
      s.players[i].hit = hitFlag[i];
    }
    s.scores = scores;
    var best = -1e9, winners = [];
    for (i = 0; i < n; i++) if (scores[i] > best) best = scores[i];
    for (i = 0; i < n; i++) if (scores[i] === best) winners.push(i);
    s.phase = 'over'; s.over = true; s.turn = 0;
    s.winner = winners.length === 1 ? winners[0] : -1;
    s.tied = winners.length > 1 ? winners : [];
    s.lastEvent = {
      type: 'end', seat: s.winner, cell: -1,
      msg: '게임 종료! ' + (winners.length === 1 ? s.players[winners[0]].name + ' 님 승리 (' + best + '점)' : '공동 우승 (' + best + '점)')
    };
  }

  function tsApply(state, seat, action, rng) {
    rng = rng || function () { return 0.5; };
    if (!state || state.phase === 'over' || state.over) return badAction(state, 'over');
    if (!action || typeof action !== 'object') return badAction(state, 'bad_action');
    if (!isInt(seat) || seat < 0 || seat >= state.n) return badAction(state, 'bad_seat');
    var s = clone(state), n = s.n, i;

    if (s.phase === 'play') {
      var wantKind = (s.round % 2 === 1) ? 'draw' : 'guess';
      if (action.type !== wantKind) return badAction(state, wantKind === 'draw' ? 'need_draw' : 'need_guess');
      if (seat !== s.turn) return badAction(state, 'not_your_turn');
      var b = bookOfRound(s, seat);
      var bk = s.books[b];
      if (!bk || bk.pages.length !== s.round) return badAction(state, 'bad_book');
      var ev;
      if (wantKind === 'draw') {
        var st = sanitizeStrokes(action.strokes);
        if (!st.length) return badAction(state, 'empty_drawing');
        bk.pages.push({ t: 1, by: seat, st: st });
        ev = { type: 'draw', seat: seat, cell: b, msg: s.players[seat].name + ' 님이 스케치북 ' + (b + 1) + '번에 그림을 이어 그렸어요' };
      } else {
        var w = cleanWord(action.word);
        if (!w) return badAction(state, 'empty_guess');
        bk.pages.push({ t: 2, by: seat, w: w });
        ev = { type: 'guess', seat: seat, cell: b, msg: s.players[seat].name + ' 님이 그림을 보고 단어를 적었어요' };
      }
      s.turnCount = num(s.turnCount, 0) + 1;
      bumpSeq(s);
      s.turn++;
      if (s.turn >= n) {
        if (s.round >= s.maxRounds) {
          s.phase = 'reveal';
          s.round = s.chainLen;
          s.turn = 0;
          s.votes = fill(n, -1);
          s.voteKinds = fill(n, 0);
          ev = { type: 'reveal', seat: 0, cell: -1, msg: '모든 스케치북 공개! 가장 웃긴 변질 또는 제시어 적중에 투표하세요' };
        } else {
          s.round++;
          s.turn = 0;
        }
      }
      s.lastEvent = ev;
      return okState(s);
    }

    if (s.phase === 'reveal') {
      if (action.type !== 'vote') return badAction(state, 'need_vote');
      if (seat !== s.turn) return badAction(state, 'not_your_turn');
      var vb = action.book;
      if (!isInt(vb) || vb < 0 || vb >= n) return badAction(state, 'bad_book');
      if (vb === seat) return badAction(state, 'own_book');
      var kind = (action.kind === 'hit') ? 1 : 0;
      if (kind === 1 && !bookHits(s, vb)) return badAction(state, 'not_hit');
      s.votes[seat] = vb;
      s.voteKinds[seat] = kind;
      s.turn++;
      s.turnCount = num(s.turnCount, 0) + 1;
      bumpSeq(s);
      if (s.turn >= n) {
        finalize(s);
      } else {
        s.lastEvent = { type: 'vote', seat: seat, cell: -1, msg: s.players[seat].name + ' 님이 투표를 마쳤어요' };
      }
      return okState(s);
    }
    return badAction(state, 'bad_action');
  }

  /* =====================================================================
     7. 비밀 마스킹 — 진행 중에는 '내가 이어받을 직전 페이지만'
     ===================================================================== */
  var HIDDEN_PAGE = { t: -1, by: -1 };
  function tsProject(state, seat) {
    var p = clone(state), n = p.n, i, b, j;
    if (p.phase === 'play') {
      for (b = 0; b < n; b++) {
        var bk = p.books[b];
        if (!bk || !Array.isArray(bk.pages)) continue;
        var pages = bk.pages, len = pages.length, front = len - 1;
        var nextReader = (b + len) % n; /* 다음에 이 스케치북을 이어받을 좌석 */
        for (j = 0; j < len; j++) {
          var visible = (j === front) && (seat === nextReader || (j === 0 && seat === b));
          if (!visible) pages[j] = { t: HIDDEN_PAGE.t, by: HIDDEN_PAGE.by };
        }
      }
    } else if (p.phase === 'reveal') {
      /* 투표는 비밀 투표 — 자기 표만 보임 */
      for (i = 0; i < n; i++) {
        if (i === seat) continue;
        p.votes[i] = -1;
        p.voteKinds[i] = 0;
      }
    }
    return p;
  }

  /* =====================================================================
     8. RTDB normalize — null/빈배열/희소배열 복구
     ===================================================================== */
  function normPageArray(raw, owner, n, chainLen) {
    var arr = toArr(raw), out = [];
    for (var j = 0; j < arr.length && j < chainLen; j++) {
      var pg = arr[j];
      if (!pg || typeof pg !== 'object') continue;
      var by = clampInt(pg.by, 0, n - 1, owner);
      if (pg.t === 0) out.push({ t: 0, w: str(pg.w, '???', LIMITS.maxWordLen) || '???', d: clampInt(pg.d, 0, 2, 0), by: by });
      else if (pg.t === 1) out.push({ t: 1, by: by, st: sanitizeStrokes(pg.st) });
      else if (pg.t === 2) out.push({ t: 2, w: str(pg.w, '', LIMITS.maxWordLen), by: by });
    }
    return out;
  }
  function tsNormalize(s) {
    if (!s || typeof s !== 'object') return s;
    var gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
    var n = clampInt(s.n, 3, 8, 3), i, b;
    var chainLen = clampInt(s.chainLen, 3, 6, chainLenOf(gameMode, n));
    var diff = (s.diff === 'easy' || s.diff === 'normal' || s.diff === 'wacky') ? s.diff : 'mix';
    var phase = (s.phase === 'play' || s.phase === 'reveal' || s.phase === 'over') ? s.phase : 'play';
    var rawP = toArr(s.players), players = [];
    for (i = 0; i < n; i++) {
      var pp = (rawP[i] && typeof rawP[i] === 'object') ? rawP[i] : {};
      players.push({
        name: str(pp.name, '플레이어' + (i + 1), 12), bot: !!pp.bot,
        score: Math.max(0, num(pp.score, 0)), votes: Math.max(0, num(pp.votes, 0)), hit: pp.hit ? 1 : 0
      });
    }
    var rawB = toArr(s.books), books = [];
    for (b = 0; b < n; b++) {
      var bb = (rawB[b] && typeof rawB[b] === 'object') ? rawB[b] : {};
      books.push({ owner: b, pages: normPageArray(bb.pages, b, n, chainLen) });
    }
    var votesRaw = toArr(s.votes), votes = [];
    for (i = 0; i < n; i++) votes.push(clampInt(votesRaw[i], -1, n - 1, -1));
    var vkRaw = toArr(s.voteKinds), voteKinds = [];
    for (i = 0; i < n; i++) voteKinds.push(num(vkRaw[i], 0) ? 1 : 0);
    var tiedRaw = toArr(s.tied), tied = [];
    for (i = 0; i < tiedRaw.length; i++) {
      var tv = num(tiedRaw[i], -1);
      if (tv >= 0 && tv < n && tied.indexOf(tv) < 0) tied.push(tv);
    }
    var winner = clampInt(s.winner, -1, n - 1, -1);
    var ev = (s.lastEvent && typeof s.lastEvent === 'object') ? s.lastEvent : {};
    return {
      v: VERSION, key: KEY, gameMode: gameMode, n: n,
      chainLen: chainLen, maxRounds: Math.max(1, chainLen - 1),
      round: clampInt(s.round, 1, chainLen, 1), phase: phase,
      turn: clampInt(s.turn, 0, n - 1, 0),
      turnCount: Math.max(0, num(s.turnCount, 0)), seq: Math.max(0, num(s.seq, 0)),
      over: !!s.over, winner: winner, tied: tied, diff: diff,
      players: players, books: books, votes: votes, voteKinds: voteKinds,
      scores: toDenseNum(s.scores, n, 0),
      lastEvent: { type: str(ev.type, 'start', 12), seat: num(ev.seat, 0), cell: num(ev.cell, -1), msg: str(ev.msg, '', 200) }
    };
  }

  /* =====================================================================
     9. 봇 AI — 그림 그리기 / 그림 읽고 추측 / 변질 투표
     ===================================================================== */
  function botVote(s, seat, rng) {
    var n = s.n, others = [], b;
    for (b = 0; b < n; b++) {
      if (b === seat) continue;
      var o = bookOutcome(s, b);
      var sc = o.hit ? 0 : 4;
      if (o.finalW && o.finalW !== o.orig) sc += 2;
      sc += Math.min(4, Math.abs(o.finalW.length - o.orig.length) / 2);
      others.push({ b: b, sc: sc, hit: o.hit });
    }
    others.sort(function (x, y) { if (y.sc !== x.sc) return y.sc - x.sc; return x.b - y.b; });
    if (!others.length) return null;
    var hitCand = -1;
    for (var i = 0; i < others.length; i++) if (others[i].hit) { hitCand = others[i].b; break; }
    if (hitCand >= 0 && rng() < 0.35) return { type: 'vote', book: hitCand, kind: 'hit' };
    return { type: 'vote', book: others[0].b, kind: 'funny' };
  }
  function tsBot(state, seat, rng) {
    rng = rng || function () { return 0.5; };
    var s = state;
    if (!s || s.phase === 'over' || s.over) return null;
    if (!isInt(seat) || seat < 0 || seat >= s.n) return null;
    if (s.phase === 'play') {
      if (s.turn !== seat) return null;
      var b = bookOfRound(s, seat);
      var bk = s.books[b];
      var pages = (bk && bk.pages) ? bk.pages : [];
      var front = pages[pages.length - 1];
      if (!front) return null;
      if (s.round % 2 === 1) {
        var txt = (front.t === 0 || front.t === 2) ? String(front.w || '') : '';
        if (!txt) txt = WORDS[pickIdx(rng, WORDS.length)].w;
        return { type: 'draw', strokes: botSketch(txt, rng) };
      }
      var st = (front.t === 1 && Array.isArray(front.st)) ? front.st : [];
      return { type: 'guess', word: botGuess(st, rng) };
    }
    if (s.phase === 'reveal') {
      if (s.turn !== seat) return null;
      return botVote(s, seat, rng);
    }
    return null;
  }

  /* =====================================================================
     10. 플러그인 조립 · 메타 · 등록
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
    key: KEY, name: '🎨 그림 이어 말하기', emoji: '🎨',
    genre: 'party', genreName: '그림 릴레이 파티',
    min: 3, max: 8, minP: 3, maxP: 8, bots: true, botTarget: 4,
    minutes: 15, isNew: true,
    desc: '스케치북에 제시어를 적고 이웃에게 넘기면 그림 → 추측 → 그림 → 추측으로 이어지며 점점 변질되는 릴레이 파티 게임. 공개 후 가장 웃긴 변질에 투표!',
    intro: '각자 받은 제시어에서 출발해요. 스케치북을 옆 사람에게 넘길 때마다 그림을 그리고, 그림만 보고 단어를 추측하고, 또 그림을 그리는 식으로 체인이 이어져요. 마지막에 모든 스케치북을 펼쳐 원래 제시어가 어떻게 변질됐는지 보고, 가장 웃긴 변질(funny) 또는 제시어를 끝까지 맞힌 체인(hit)에 투표하세요. 웃음 투표 +2점, 적중 투표 +2점, 적중 보너스 +3점!',
    tags: ['텔레스트레이션', '그림 이어 말하기', '그림', '릴레이', '파티', '스케치북', '변질', 'telestrations'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '최대 3페이지 압축 체인 (단어 → 그림 → 단어)' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '인원수만큼 풀 체인 (최대 6페이지 캡) · 그림↔추측 반복' }
    }
  };

  var PLUGIN = buildPlugin(META, {
    createState: tsCreate, applyAction: tsApply, projectForPlayer: tsProject,
    normalize: tsNormalize, nextBotAction: tsBot,
    extra: {
      helpers: {
        LIMITS: LIMITS, CANVAS: CANVAS, DIFF_NAMES: DIFF_NAMES, DIFF_KEYS: DIFF_KEYS,
        sanitizeStrokes: sanitizeStrokes, cleanWord: cleanWord, normWord: normWord,
        sketchFeatures: sketchFeatures, featureDist: featureDist, botSketch: botSketch, botGuess: botGuess,
        bookOutcome: bookOutcome, bookOfRound: bookOfRound, bookHits: bookHits,
        wordIcon: WORD_ICON, templates: TEMPLATES, recognThreshold: RECOG_THRESHOLD
      }
    }
  });

  /* =====================================================================
     Exports
     ===================================================================== */
  var GAMES = { telestrations: PLUGIN };
  var PACK = {
    VERSION: VERSION,
    keys: [KEY],
    games: GAMES,
    telestrations: PLUGIN,
    data: {
      words: WORDS.map(function (x) { return x.w; }),
      difficulties: WORDS.map(function (x) { return x.d; }),
      diffNames: DIFF_NAMES, diffKeys: DIFF_KEYS,
      wordDefs: WORDS.slice(),
      wordIcon: WORD_ICON,
      templates: TEMPLATES.map(function (t) { return { key: t.key, word: t.word }; }),
      limits: LIMITS, canvas: CANVAS
    },
    helpers: PLUGIN.helpers
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = PACK;
  root.BH_G20 = PACK;

  /* BH_PLUGINS 가 이미 로드돼 있으면 자동 등록 (이미 등록된 key 는 건너뜀) */
  try {
    if (root.BH_PLUGINS && typeof root.BH_PLUGINS.register === 'function') {
      if (!root.BH_PLUGINS.has(KEY)) root.BH_PLUGINS.register(PLUGIN);
    }
  } catch (e) { /* 레지스트리 등록 실패는 모듈 사용을 막지 않는다 */ }
})(typeof window !== 'undefined' ? window : globalThis);
