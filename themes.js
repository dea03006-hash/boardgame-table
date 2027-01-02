/* =====================================================================
   보드게임 테이블 — 🎨 themes.js (비침투적 디자인 레이어)
   ---------------------------------------------------------------------
   1) 유저 선택 테이블 테마 4종   → <html data-theme="wood|midnight|sage|cream">
   2) 게임 장르별 자동 분위기 6종 → <html data-mood="noir|casino|walnut|sunset|space|botanic">
      (게임방에 들어가면 적용 · 로비에서는 유저 테마 유지 · ON/OFF 가능)
   3) 시즌 포인트 5종            → <html data-season="winter|spring|summer|autumn|holiday">
      (KST 월 자동 감지 · ON/OFF · 수동 미리보기)
   - app.js · games*.js · transport*.js · firebase-config.js 는 0줄 수정.
   - app.js 의 전역 App 상태(App.room.status / gameKey / joined)와 #screen 의
     DOM 변경만 관찰(MutationObserver)해서 테마를 맞춘다.
   - 설정은 localStorage(bh.theme · bh.mood.auto · bh.season.on · bh.season.preview)에 저장.
   ===================================================================== */
(function () {
  'use strict';

  var D = document;
  var root = D.documentElement;

  /* -------------------------------------------------------------------
     META
     ------------------------------------------------------------------- */
  var THEMES = [
    { id: 'wood',     emoji: '🪵', name: '우드 클래식',   desc: '다크 월넛 · 황동 골드', dot: '#E3B24A', pageBg: '#22140C', sw: ['#3A2416', '#E3B24A', '#F6ECD9'] },
    { id: 'midnight', emoji: '🌙', name: '미드나잇 네온', desc: '딥 네이비 · 시안',       dot: '#6FE0F0', pageBg: '#0B1020', sw: ['#0F1526', '#6FE0F0', '#6535CC'] },
    { id: 'sage',     emoji: '🍵', name: '세이지 펠트',   desc: '뮤트 그린 · 크림 카드',  dot: '#D8B45C', pageBg: '#1D3229', sw: ['#2C4A3C', '#D8B45C', '#F8F2E2'] },
    { id: 'cream',    emoji: '🌸', name: '크림 파스텔',   desc: '밝은 종이 · 코랄',       dot: '#F08268', pageBg: '#F4EBDD', sw: ['#F4EBDD', '#F08268', '#3A4654'] }
  ];
  var MOODS = {
    noir:    { emoji: '🕵️', name: '다크 누아르',      desc: '딥 네이비 · 크림슨/버건디',   pageBg: '#0E1122' },
    casino:  { emoji: '♠️', name: '에메랄드 펠트',    desc: '에메랄드 그린 · 골드',        pageBg: '#0C3427' },
    walnut:  { emoji: '♟️', name: '월넛 & 아이보리',  desc: '원목 브라운 · 아이보리',      pageBg: '#241810' },
    sunset:  { emoji: '🌇', name: '선셋 팝',          desc: '코랄 · 머스타드 · 딥퍼플',    pageBg: '#271730' },
    space:   { emoji: '🚀', name: '딥 스페이스',      desc: '인디고 · 딥블루 · 시안',      pageBg: '#0C0D2A' },
    botanic: { emoji: '🌿', name: '보타닉 포레스트',  desc: '딥 포레스트 그린 · 테라코타', pageBg: '#102A1F' }
  };
  var SEASONS = {
    winter:  { emoji: '❄️', name: '겨울 · 신정 골드', desc: '은은한 눈결정 + 신정 골드 라인' },
    spring:  { emoji: '🌸', name: '봄 · 벚꽃',        desc: '연한 벚꽃 잎 포인트' },
    summer:  { emoji: '🌊', name: '여름 · 민트 물결', desc: '쿨 민트 · 물결 포인트' },
    autumn:  { emoji: '🍁', name: '가을 · 단풍',      desc: '따뜻한 단풍 · 앰버 포인트' },
    holiday: { emoji: '🎄', name: '홀리데이',         desc: '은은한 골드 · 그린 홀리데이 포인트' }
  };
  var SEASON_ORDER = ['winter', 'spring', 'summer', 'autumn', 'holiday'];
  /* KST 월 → 시즌 (1~2 겨울 · 3~5 봄 · 6~8 여름 · 9~11 가을 · 12 홀리데이) */
  var SEASON_BY_MONTH = { 1: 'winter', 2: 'winter', 3: 'spring', 4: 'spring', 5: 'spring', 6: 'summer', 7: 'summer', 8: 'summer', 9: 'autumn', 10: 'autumn', 11: 'autumn', 12: 'holiday' };
  var GLYPHS = {
    winter:  ['❄', '❅', '✦', '❆', '❄'],
    spring:  ['❀', '✿', '❀', '✾', '✿'],
    summer:  ['≈', '○', '≈', '◦', '○'],
    autumn:  ['🍁', '🍂', '✦', '🍂', '🍁'],
    holiday: ['✦', '✧', '★', '❄', '✧']
  };

  /* -------------------------------------------------------------------
     GAME → MOOD MAP (100종 중 99종 명시 매핑 · 1종은 유저 테마 유지)
       unmapped(기본 테마 유지): themind
     ------------------------------------------------------------------- */
  var MOOD_MAP = {};
  (function () {
    var raw = {
      noir:    'liar werewolf spyfall liarbar court code sheriff dictator avalon mafia insider doubt chameleon timebomb codenames deception tabula clocktower decrypto cryptid citadel clank',
      casino:  'yacht sixline roach uno casino tilemeld skull nothanks holdem sevenpoker badugi blackjack baccarat hula crazy8 dalmuti hearts spades ginrummy rummy skullking canasta ten sleepingqueens cantstop gangoffour pinochle bridge speedcard gems robo77',
      walnut:  'gomoku othello chess worldtrip janggi baduk shogi quoridor quixo blokus qwirkle timeline tickettoride sheriffbag wonders7 dominion catan',
      sunset:  'muffin topten adultpack boomcat wordpack oldmaid jokerfind mao passbomb dixit justone wavelength telestrations letter chinatown',
      space:   'thecrew racegalaxy rollgalaxy mars mindbug',
      botanic: 'pointsalad azul kingdomino patchwork carcassonne cascadia bohnanza wingspan everdell'
    };
    Object.keys(raw).forEach(function (m) {
      raw[m].split(/\s+/).forEach(function (k) { if (k) MOOD_MAP[k] = m; });
    });
  })();

  /* 향후 새 게임이 추가되면 메타(id/name/tags) 키워드로 자동 분류 (fallback) */
  var MOOD_RULES = [
    { mood: 'noir',    re: /마피아|늑대|스파이|추리|암살|비밀|음모|단서|사건|수사|탐정|거짓말|블러핑|저주|종탑|해독|크립티드|코드네임|아발론|의회|보안관|검문|라이어|다우트|deduc|bluff|myster|secret/i },
    { mood: 'space',   re: /우주|은하|화성|스페이스|행성|심해|잠수함|space|galaxy|mars|crew/i },
    { mood: 'botanic', re: /숲|새의|생태|농장|채소|정원|꽃|나무|에버델|윙스팬|카스카디아|아줄|카르카손|패치워크|보난자|forest|garden|nature/i },
    { mood: 'walnut',  re: /체스|장기|바둑|쇼기|쿼리도|퀵소|블로커스|오목|오셀로|연표|추상전략|abstract/i },
    { mood: 'casino',  re: /포커|홀덤|바둑이|블랙잭|바카라|카지노|주사위|다이스|원카드|훌라|러미|트릭|카드|베팅|스컬|노 ?땡스|달무티|브리지|피노클|poker|casino|dice|card/i },
    { mood: 'sunset',  re: /파티|퀴즈|말놀이|그림|단어|초성|병맛|텔레스트레이션|저스트원|웨이브렝스|탑텐|디싯|party|quiz|word/i }
  ];

  /* -------------------------------------------------------------------
     STATE + storage
     ------------------------------------------------------------------- */
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function normalizeTheme(id) {
    for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) return id;
    return 'wood';
  }
  function themeById(id) { for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) return THEMES[i]; return THEMES[0]; }
  function normalizePreview(v) { return (v === 'auto' || SEASONS[v]) ? v : 'auto'; }

  var st = {
    theme: normalizeTheme(lsGet('bh.theme', 'wood')),
    moodAuto: lsGet('bh.mood.auto', '1') !== '0',
    seasonOn: lsGet('bh.season.on', '1') !== '0',
    seasonPreview: normalizePreview(lsGet('bh.season.preview', 'auto'))
  };
  function reloadState() {
    st.theme = normalizeTheme(lsGet('bh.theme', 'wood'));
    st.moodAuto = lsGet('bh.mood.auto', '1') !== '0';
    st.seasonOn = lsGet('bh.season.on', '1') !== '0';
    st.seasonPreview = normalizePreview(lsGet('bh.season.preview', 'auto'));
  }

  /* 현재 KST 월 (1~12) */
  function kstMonth() {
    try {
      var s = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', month: 'numeric' }).format(new Date());
      var m = parseInt(s, 10);
      if (m >= 1 && m <= 12) return m;
    } catch (e) {}
    return new Date().getMonth() + 1;
  }
  function autoSeason() { return SEASON_BY_MONTH[kstMonth()] || 'winter'; }
  function effectiveSeason() {
    if (!st.seasonOn) return null;
    return st.seasonPreview === 'auto' ? autoSeason() : st.seasonPreview;
  }

  /* -------------------------------------------------------------------
     APP STATE → game key / mood
     ------------------------------------------------------------------- */
  function currentGameKey() {
    try {
      var A = window.App;
      if (!A || !A.room || !A.room.gameKey) return null;
      if (A.joined === false) return null;             /* 입장 화면(미참가) */
      if (!A.room.status || A.room.status === 'lobby') return null;  /* 로비·대기실 */
      return String(A.room.gameKey);
    } catch (e) { return null; }
  }
  function moodForGame(key) {
    if (!key) return null;
    if (Object.prototype.hasOwnProperty.call(MOOD_MAP, key)) return MOOD_MAP[key];
    var g = null;
    try { if (window.BH_CATALOG && BH_CATALOG.byKey) g = BH_CATALOG.byKey(key); } catch (e) {}
    var hay = String(key) + ' ' + (g ? [g.name, g.intro, g.desc, g.genreName].concat(g.tags || []).join(' ') : '');
    for (var i = 0; i < MOOD_RULES.length; i++) if (MOOD_RULES[i].re.test(hay)) return MOOD_RULES[i].mood;
    return null;
  }

  /* -------------------------------------------------------------------
     APPLY root attributes
     ------------------------------------------------------------------- */
  var lastSeason = null;
  var lastSig = '';
  var rafId = 0;
  var layer = null;
  var FL_POS = [
    { l: '2.5%', d: 19, dl: -2,  s: 15, sw: '18px' },
    { l: '95%',  d: 24, dl: -8,  s: 13, sw: '-14px' },
    { l: '6%',   d: 28, dl: -14, s: 11, sw: '12px' },
    { l: '91%',  d: 22, dl: -18, s: 16, sw: '-20px' },
    { l: '46%',  d: 30, dl: -10, s: 10, sw: '16px' }
  ];

  function toggleAttr(name, val) {
    if (val) { if (root.getAttribute(name) !== val) root.setAttribute(name, val); }
    else if (root.hasAttribute(name)) root.removeAttribute(name);
  }
  function setMetaTheme(color) {
    try {
      var m = D.querySelector('meta[name="theme-color"]');
      if (m && color) m.setAttribute('content', color);
    } catch (e) {}
  }
  function syncSeasonLayer(season) {
    if (season === lastSeason) return;
    lastSeason = season;
    if (!season) { if (layer) layer.hidden = true; return; }
    if (!layer) {
      layer = D.createElement('div');
      layer.id = 'bh-season-layer';
      layer.setAttribute('aria-hidden', 'true');
      for (var i = 0; i < FL_POS.length; i++) {
        var p = FL_POS[i], sp = D.createElement('span');
        sp.className = 'bh-fl bh-fl' + (i + 1);
        sp.style.left = p.l;
        sp.style.fontSize = p.s + 'px';
        sp.style.setProperty('--dur', p.d + 's');
        sp.style.animationDelay = p.dl + 's';
        sp.style.setProperty('--sway', p.sw);
        layer.appendChild(sp);
      }
      D.body.appendChild(layer);
    }
    layer.hidden = false;
    var gl = GLYPHS[season] || GLYPHS.winter;
    var spans = layer.querySelectorAll('span');
    for (var j = 0; j < spans.length; j++) spans[j].textContent = gl[j % gl.length];
  }

  function apply(force) {
    var key = currentGameKey();
    var mood = (st.moodAuto && key) ? moodForGame(key) : null;
    var season = effectiveSeason();

    /* 같은 상태면 DOM을 다시 건드리지 않는다 (render()마다 불려도 0비용) */
    var sig = st.theme + '|' + (mood || '') + '|' + (season || '') + '|' + (key || '') + '|' + (st.moodAuto ? 1 : 0) + '|' + (st.seasonOn ? 1 : 0) + '|' + st.seasonPreview + '|' + kstMonth();
    if (!force && sig === lastSig) return;
    lastSig = sig;

    toggleAttr('data-theme', st.theme);
    toggleAttr('data-mood', mood);
    toggleAttr('data-season', season);

    var pal = (mood && MOODS[mood] && MOODS[mood].pageBg) || themeById(st.theme).pageBg;
    setMetaTheme(pal);

    if (btn) btn.style.setProperty('--bh-theme-dot', themeById(st.theme).dot);
    syncSeasonLayer(season);
    updatePop(mood, key);
  }
  function scheduleApply() {
    if (rafId) return;
    rafId = (window.requestAnimationFrame || setTimeout)(function () { rafId = 0; apply(); });
  }

  /* -------------------------------------------------------------------
     UI — 🎨 button in .top-right + popover (injected, no app.js edits)
     ------------------------------------------------------------------- */
  var btn = null;
  var pop = null;

  function injectUI() {
    var topRight = D.querySelector('.topbar .top-right') || D.querySelector('.top-right');
    if (!topRight) { setTimeout(injectUI, 300); return; }
    if (D.getElementById('bh-theme-btn')) { btn = D.getElementById('bh-theme-btn'); return; }
    btn = D.createElement('button');
    btn.id = 'bh-theme-btn';
    btn.type = 'button';
    btn.title = '테이블 테마 · 분위기 · 시즌';
    btn.setAttribute('aria-label', '테이블 테마 설정');
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.setAttribute('aria-expanded', 'false');
    btn.textContent = '🎨';
    topRight.appendChild(btn);
    btn.addEventListener('click', function () {
      if (pop && !pop.hidden) closePop(); else openPop();
    });
  }

  function buildPop() {
    if (pop) return;
    pop = D.createElement('div');
    pop.id = 'bh-theme-pop';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', '테이블 테마 설정');
    pop.hidden = true;

    var h = '';
    h += '<div class="bh-pop-head"><b>🎨 테이블 꾸미기</b><button type="button" class="bh-pop-close" data-bh-close aria-label="닫기">✕</button></div>';

    h += '<div class="bh-pop-sec"><div class="bh-pop-label"><span>테이블 테마</span><small>로비 · 대기실에 적용</small></div><div class="bh-theme-grid">';
    for (var i = 0; i < THEMES.length; i++) {
      var t = THEMES[i];
      h += '<button type="button" class="bh-theme-opt" data-bh-theme="' + t.id + '" aria-pressed="false">' +
        '<span class="bh-sw" style="background:linear-gradient(90deg,' + t.sw[0] + ' 0 33%,' + t.sw[1] + ' 33% 66%,' + t.sw[2] + ' 66% 100%)"></span>' +
        '<b>' + t.emoji + ' ' + t.name + '</b><small>' + t.desc + '</small></button>';
    }
    h += '</div></div>';

    h += '<div class="bh-pop-sec"><label class="bh-row" for="bh-mood-auto"><span class="bh-row-txt"><b>🎭 게임별 자동 분위기</b><small id="bh-mood-desc">게임방에서 장르에 맞춰 분위기가 바뀌어요</small></span>' +
      '<span class="bh-switch"><input type="checkbox" id="bh-mood-auto"><i></i></span></label></div>';

    h += '<div class="bh-pop-sec"><label class="bh-row" for="bh-season-on"><span class="bh-row-txt"><b>✨ 시즌 포인트</b><small>계절 장식(눈결정 · 벚꽃 · 단풍 등)</small></span>' +
      '<span class="bh-switch"><input type="checkbox" id="bh-season-on"><i></i></span></label>' +
      '<div class="bh-select-row"><label for="bh-season-preview">시즌 미리보기</label><select id="bh-season-preview">' +
      '<option value="auto">자동 (현재 계절)</option>' +
      '<option value="winter">❄️ 겨울 (1~2월)</option>' +
      '<option value="spring">🌸 봄 (3~5월)</option>' +
      '<option value="summer">🌊 여름 (6~8월)</option>' +
      '<option value="autumn">🍁 가을 (9~11월)</option>' +
      '<option value="holiday">🎄 홀리데이 (12월)</option>' +
      '</select></div>' +
      '<p class="bh-pop-hint" id="bh-season-hint"></p></div>';

    h += '<p class="bh-pop-hint bh-pop-status" id="bh-pop-status"></p>';
    pop.innerHTML = h;
    D.body.appendChild(pop);

    pop.addEventListener('click', function (e) {
      var tg = e.target;
      var closeEl = tg && tg.closest ? tg.closest('[data-bh-close]') : null;
      if (closeEl) { closePop(); return; }
      var opt = tg && tg.closest ? tg.closest('[data-bh-theme]') : null;
      if (opt) {
        st.theme = normalizeTheme(opt.getAttribute('data-bh-theme'));
        lsSet('bh.theme', st.theme);
        apply();
      }
    });
    pop.addEventListener('change', function (e) {
      var id = e.target && e.target.id;
      if (id === 'bh-mood-auto') {
        st.moodAuto = !!e.target.checked;
        lsSet('bh.mood.auto', st.moodAuto ? '1' : '0');
        apply();
      } else if (id === 'bh-season-on') {
        st.seasonOn = !!e.target.checked;
        lsSet('bh.season.on', st.seasonOn ? '1' : '0');
        apply();
      } else if (id === 'bh-season-preview') {
        st.seasonPreview = normalizePreview(e.target.value);
        lsSet('bh.season.preview', st.seasonPreview);
        apply();
      }
    });
  }

  function updatePop(mood, key) {
    if (!pop) return;
    var i, opts = pop.querySelectorAll('[data-bh-theme]');
    for (i = 0; i < opts.length; i++) {
      var on = opts[i].getAttribute('data-bh-theme') === st.theme;
      opts[i].classList.toggle('on', on);
      opts[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    var ma = pop.querySelector('#bh-mood-auto'); if (ma) ma.checked = st.moodAuto;
    var so = pop.querySelector('#bh-season-on'); if (so) so.checked = st.seasonOn;
    var sp = pop.querySelector('#bh-season-preview');
    if (sp) {
      if (sp.value !== st.seasonPreview) sp.value = st.seasonPreview;
      sp.disabled = !st.seasonOn;
      var autoOpt = sp.querySelector('option[value="auto"]');
      if (autoOpt) autoOpt.textContent = '자동 (' + SEASONS[autoSeason()].name.split(' · ')[0] + ' · ' + kstMonth() + '월)';
    }
    var t = themeById(st.theme);
    var tName = t.emoji + ' ' + t.name;
    var md = pop.querySelector('#bh-mood-desc');
    if (md) {
      if (!key) md.textContent = '게임방에서 장르별 자동 변경 (로비: ' + t.name + ')' + (st.moodAuto ? '' : ' — 현재 OFF');
      else if (!st.moodAuto) md.textContent = 'OFF — 게임방에서도 ' + tName + ' 유지';
      else if (mood) md.textContent = 'ON — 이 게임: ' + MOODS[mood].emoji + ' ' + MOODS[mood].name;
      else md.textContent = 'ON — 이 게임은 분위기 미지정 → ' + tName + ' 유지';
    }
    var season = effectiveSeason();
    var sh = pop.querySelector('#bh-season-hint');
    if (sh) {
      if (!season) sh.textContent = '시즌 포인트 OFF — 계절 장식을 숨겼어요.';
      else {
        var sm = SEASONS[season];
        sh.textContent = '적용 중: ' + sm.emoji + ' ' + sm.name + ' — ' + sm.desc + (st.seasonPreview === 'auto' ? ' (KST ' + kstMonth() + '월 자동)' : ' (미리보기)');
      }
    }
    var ps = pop.querySelector('#bh-pop-status');
    if (ps) {
      var parts = [tName];
      if (key && st.moodAuto && mood) parts.push(MOODS[mood].emoji + ' ' + MOODS[mood].name);
      if (season) parts.push(SEASONS[season].emoji + ' ' + SEASONS[season].name.split(' · ')[0]);
      ps.textContent = '지금 적용: ' + parts.join(' · ');
    }
  }

  function positionPop() {
    if (!pop || !btn) return;
    var r = btn.getBoundingClientRect();
    var top = Math.max(8, Math.round(r.bottom + 6));
    pop.style.top = top + 'px';
    pop.style.maxHeight = Math.max(160, (window.innerHeight || 640) - top - 10) + 'px';
  }
  function openPop() {
    buildPop();
    apply(true);
    positionPop();
    pop.hidden = false;
    if (btn) btn.setAttribute('aria-expanded', 'true');
  }
  function closePop() {
    if (!pop) return;
    pop.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }
  function onDocPointerDown(e) {
    if (!pop || pop.hidden) return;
    if (pop.contains(e.target) || (btn && btn.contains(e.target))) return;
    closePop();
  }
  function onDocKeyDown(e) {
    if (e.key === 'Escape' && pop && !pop.hidden) { closePop(); if (btn) btn.focus(); }
  }

  /* -------------------------------------------------------------------
     INIT
     ------------------------------------------------------------------- */
  function init() {
    injectUI();
    D.addEventListener('pointerdown', onDocPointerDown, true);
    D.addEventListener('keydown', onDocKeyDown);
    window.addEventListener('resize', function () { if (pop && !pop.hidden) positionPop(); }, { passive: true });
    window.addEventListener('storage', function (e) {
      if (e && e.key && e.key.indexOf('bh.') === 0) { reloadState(); apply(true); }
    });
    window.addEventListener('pageshow', function () { apply(true); });
    /* 탭이 보이지 않을 때는 시즌 글리프 애니메이션을 멈춰 배터리 소모를 줄인다 */
    D.addEventListener('visibilitychange', function () {
      if (D.hidden) root.classList.add('bh-tab-hidden'); else root.classList.remove('bh-tab-hidden');
    });
    if (D.hidden) root.classList.add('bh-tab-hidden');

    var scr = D.getElementById('screen');
    if (scr && window.MutationObserver) {
      try { new MutationObserver(scheduleApply).observe(scr, { childList: true }); } catch (e) {}
    }
    /* 달이 바뀌면 자동 시즌도 갱신되도록 10분마다 조용히 재적용 (상태 변화 없으면 no-op) */
    try { setInterval(function () { apply(); }, 600000); } catch (e) {}
    apply(true);
  }

  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', init);
  else init();
})();
