/* =====================================================================
   APP — real-time online board game hub UI (rooms, lobby, 7 game views).
   Uses: engine.js (BH), protocol.js (BH_ROOM), transport.js (BHTransport).
   Every game screen renders BH.projectForPlayer(...) so each phone only
   sees its own secret word / role / hand / reserved cards.
   ===================================================================== */
'use strict';

/* ---------------- storage & tiny helpers ---------------- */
var LS = {
  get: function (k, d) { try { var v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
  set: function (k, v) { try { localStorage.setItem(k, String(v)); } catch (e) {} },
  del: function (k) { try { localStorage.removeItem(k); } catch (e) {} }
};
var SS = {
  get: function (k, d) { try { var v = sessionStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
  set: function (k, v) { try { sessionStorage.setItem(k, String(v)); } catch (e) {} },
  del: function (k) { try { sessionStorage.removeItem(k); } catch (e) {} }
};
function $(s, el) { return (el || document).querySelector(s); }
function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
var PCOLORS = ['#E07A5F', '#3D82C4', '#4CAF7A', '#E2B33C', '#9B6BD3', '#E0609A', '#3FB5B0', '#E08A3C', '#9AA85B', '#B06A4A'];
function pdot(i) { return '<span class="dot" style="background:' + PCOLORS[((i % 10) + 10) % 10] + '"></span>'; }
function gemHtml(c) { return '<i class="gem g' + c + '"></i>'; }
function fmtMs(ms) {
  var s = Math.max(0, Math.ceil(ms / 1000));
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}
function dieHtml(val, opts) {
  opts = opts || {};
  var cls = 'die' + (opts.cls ? ' ' + opts.cls : '');
  if (val == null) return '<div class="' + cls + ' blank">?</div>';
  var pips = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] }[val] || [];
  var inner = pips.map(function (p) {
    var r = Math.ceil(p / 3), c = ((p - 1) % 3) + 1;
    return '<i class="pip" style="grid-area:' + r + '/' + c + '"></i>';
  }).join('');
  return '<div class="' + cls + '">' + inner + (opts.tag ? '<span class="hold-tag">' + opts.tag + '</span>' : '') + '</div>';
}

var toastT = null;
function toast(msg) {
  var t = $('#toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(function () { t.classList.remove('show'); }, 2200);
}

/* ---------------- sound (optional, guarded) ---------------- */
var sfxOn = LS.get('bgh.online.sfx', '1') === '1';
var audioCtx = null;
function sfx(kind) {
  if (!sfxOn) return;
  var AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  try {
    if (!audioCtx) audioCtx = new AC();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    var now = audioCtx.currentTime;
    var tone = function (f, t0, dur, type, vol) {
      var o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = type || 'sine'; o.frequency.setValueAtTime(f, t0);
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol || 0.08, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(audioCtx.destination); o.start(t0); o.stop(t0 + dur + 0.02);
    };
    if (kind === 'tap') tone(520, now, 0.07, 'triangle', 0.06);
    else if (kind === 'dice') { tone(700, now, 0.05, 'triangle', 0.07); tone(920, now + 0.055, 0.06, 'triangle', 0.06); }
    else if (kind === 'win') [523, 659, 784, 1047].forEach(function (f, i) { tone(f, now + i * 0.11, 0.22, 'triangle', 0.1); });
    else if (kind === 'err') tone(180, now, 0.12, 'sawtooth', 0.05);
  } catch (e) {}
}

/* ---------------- game metadata ---------------- */
var GAME_ORDER = (window.BH_CATALOG && BH_CATALOG.GAMES ? BH_CATALOG.GAMES.map(function (g) { return g.key; }) : ['gomoku', 'othello', 'yacht', 'gems', 'liar', 'werewolf', 'citadel', 'spyfall', 'liarbar', 'court', 'letter', 'sixline', 'muffin', 'roach', 'uno', 'casino', 'code', 'chess', 'worldtrip', 'tilemeld', 'sheriff']);
var GAME_INFO = {
  gomoku:   { name: '오목',        emoji: '⚫', tag: '2인',    desc: '15×15 · 5목 승부 · 무르기 1회' },
  othello:  { name: '오셀로',      emoji: '⚪', tag: '2인',    desc: '8×8 · 돌 뒤집기 · 합법수 힌트' },
  yacht:    { name: '야추 주사위', emoji: '🎲', tag: '1~10인', desc: '5주사위 × 3굴림 · 12칸 점수표' },
  gems:     { name: '보석 상인',   emoji: '💎', tag: '2~4인',  desc: '보석 모으기 · 카드 구매 할인 · 15점' },
  liar:     { name: '라이어 게임', emoji: '🕵️', tag: '3~10인', desc: '제시어 추리 · 비밀 투표 · 역전 추측' },
  werewolf: { name: '한밤의 늑대', emoji: '🐺', tag: '3~10인', desc: '역할 배분 · 밤 행동 · 낮 토론 · 최후 투표' },
  citadel:  { name: '성채의 도시', emoji: '🏰', tag: '1~10인', desc: '역할 드래프트 · 31종 구역 · 최후의 도시' },
  spyfall:  { name: '스파이폴',    emoji: '🕵️‍♂️', tag: '3~10인', desc: '비밀 장소 24곳 · 질문 토론 · 지목 투표 vs 장소 역전 추측' },
  liarbar:  { name: '거짓말 주점', emoji: '🍻', tag: '2~10인', desc: "라이어스 바(Liar's Deck) 방식 · 기준 카드 에이스/킹/퀸 · 장난감 룰렛 1/6" },
  court:    { name: '궁정 음모',   emoji: '👑', tag: '1~6인',  desc: '쿠(Coup) 방식 · 공작·암살자·사절·선장·백작부인 · 15장 덱 · 도전/막기' },
  letter:   { name: '비밀 편지',   emoji: '💌', tag: '1~6인',  desc: '러브레터 방식 · 경비병·사제·남작·시녀·왕자·왕·공주 · 3승 목표' },
  sixline:  { name: '숫자 6줄',    emoji: '🔢', tag: '1~10인', desc: '6 Nimmt! 방식 · 1~104 카드 · 4줄 · 10라운드 · 최저 벌점 우승' },
  muffin:   { name: '컵케이크 타임!', emoji: '🧁', tag: '1~10인', desc: '머핀 타임(Muffin Time) 방식 · 행동·함정·반격 38종 카드 · 10장 선언 → 한 바퀴 버티면 우승!' },
  roach:    { name: '벌레 포커',   emoji: '🪳', tag: '1~6인',  desc: '바퀴벌레 포커 방식 · 8종 벌레 × 8장 = 64장 · 진짜/거짓 판정 또는 몰래 보고 넘기기 · 같은 벌레 4장이면 패배' },
  uno:      { name: '컬러 원카드', emoji: '🌈', tag: '1~10인', desc: '우노(Uno) 방식 · 4색 0~9·스킵·리버스·+2·와일드·+4 · 원카드 선언 · +2/+4 누적 스택' },
  casino:   { name: '카지노 다이스', emoji: '🎰', tag: '1~6인', desc: '라스베가스(Las Vegas) 방식 · 주사위 8개 · 6곳 카지노 지폐 · 4라운드 · 동률 상쇄 후 독식' },
  code:     { name: '비밀 코드',   emoji: '🔐', tag: '1~4인',  desc: '다빈치 코드 방식 · 흑/백 0~11 24장 · 자동 오름차순 정렬 · 맞히면 공개+계속, 틀리면 뽑은 타일 공개' },
  chess:    { name: '체스',        emoji: '♞', tag: '1~2인',  desc: '체스(Chess) 방식 · 체크/체크메이트/스테일메이트 · 캐슬링·앙파상·승격 · 3회 동형/50수 무승부' },
  worldtrip: { name: '세계일주 보드', emoji: '🌍', tag: '1~4인', desc: '부루마불 방식 · 28칸 트랙 · 도시 18곳 6색 그룹 · 무인도·황금열쇠 14종·우주여행·올림픽 · 출발 자금 100만원 · 15라운드' },
  tilemeld: { name: '타일 멜드',   emoji: '🧩', tag: '1~4인',  desc: '루미큐브 방식 · 4색 1~13 × 2 + 조커 2 = 106타일 · 그룹/런 · 최초 30점 · 테이블 재배치' },
  sheriff:  { name: '황야의 보안관', emoji: '🤠', tag: '1~7인', desc: '뱅! 방식 · 역할 배분 · 원형 거리 + 무기 사거리(1~5)·조준경·야생마 · 빵!/빗나감!/맥주/통/다이너마이트/감옥 등 22종 카드' },
  topten:   { name: '탑텐 TV', emoji: '📺', tag: '2~10인', desc: '탑텐(Top Ten) 방식 · 테마 질문 49종 · 비밀 숫자 1~10 · 캡틴 정렬 · 🦄 유니콘/💩 똥칩' },
  adultpack:{ name: '어른들의 진실 질문', emoji: '🔥', tag: '2~10인', desc: '4종 미니게임 · 순한맛/매운맛 19+ · 밸런스·손가락 접기·이 중에 누가?·진실 혹은 도전' },
  dictator: { name: '비밀 의회', emoji: '🎩', tag: '5~10인', desc: '시크릿 히틀러 방식 · 개혁파 vs 수구파 vs 비밀 수장 · 입법·특별 권한·거부권' },
  sheriffbag:{ name: '국경 검문소', emoji: '💼', tag: '3~6인', desc: '노팅엄의 지방관 방식 · 합법 4종 + 밀수품 4종 · 선언·뇌물·검문 · 킹/퀸 보너스' },
  boomcat:  { name: '폭탄냥이', emoji: '💣', tag: '2~6인', desc: '익스플로딩 키튼 방식 · 폭탄냥이/간식(해체) · 할퀴기·건너뛰기·미래보기·부탁·아니야!·고양이 콤보' },
  robo77:   { name: '숫자 77', emoji: '🔢', tag: '1~8인', desc: '로보77 방식 · +2~+10·0·−10·×2·방향 전환·한 번에 2장 · 77 초과 시 목숨 -1' },
  janggi:   { name: '장기',      emoji: '🀄', tag: '2인',    desc: '9×10 한·초 포진 · 차·마·상·사·궁·포·졸/병 · 외통·빅장 금지 · ⚡ 30수/우세 판정 · 👑 정통' },
  baduk:    { name: '바둑',      emoji: '🪨', tag: '2인',    desc: '활로·따내기·자충수·단패 금지 · 패스 2회 면적 집 계산 · ⚡ 9×9 · 👑 13×13(19×19 옵션)' },
  shogi:    { name: '쇼기',      emoji: '🎴', tag: '2인',    desc: '승격(성말)·잡은 말 손패 드롭(타기)·2보 금지 · ⚡ 5×5 미니 · 👑 9×9 정통' },
  skull:    { name: '스컬',      emoji: '💀', tag: '3~6인',  desc: '꽃 3 + 해골 1 · 깔기→입찰/패스→본인 스택 먼저 뒤집기 · 실패 시 1장 폐기 · ⚡ 1승 · 👑 2승' },
  nothanks: { name: '노 땡스!',  emoji: '🎫', tag: '3~7인',  desc: '3~35 카드 · 칩으로 거절/받기 · 연속 숫자 최소만 점수 · 최저점 우승 · ⚡ 18장/칩 8 · 👑 24장/칩 11' },
  holdem:   { name: '텍사스 홀덤', emoji: '🃏', tag: '2~8인',  desc: '가상 칩 홀덤 · 홀카드 2 + 보드 5 · 폴드·체크·콜·레이즈·올인 · 사이드 팟' },
  avalon:   { name: '아발론',      emoji: '🏰', tag: '5~10인', desc: '팀 지명 → 찬반 투표 → 퀘스트 성패(3승) · 멀린·퍼시벌·모르가나·암살자' },
  mafia:    { name: '마피아',      emoji: '🕶️', tag: '4~10인', desc: '밤(공격·치료·조사) → 낮 토론·투표 → 승패 · 시민·마피아·의사·경찰' },
  insider:  { name: '인사이더 게임', emoji: '🤫', tag: '4~8인',  desc: '제시어 추리 · 질문 → 정답 → 인사이더 지목 · 사람 전용' },
  themind:  { name: '더 마인드',   emoji: '🧠', tag: '2~4인',  desc: '1~100 숫자 카드 오름차순 무언 제출 협동 · 목숨 · 수리검' },
  wordpack: { name: '한국어 말놀이 통합팩', emoji: '🔤', tag: '1~10인', desc: '20가지 한국어 말놀이·퀴즈 · 5/10라운드 · 힌트/패스 · 봇 가능' }
};
/* 독립 플러그인(BH_PLUGINS) 게임 메타를 동적으로 합친다 (games9~25 + 향후 추가분 자동) */
if (window.BH_PLUGIN_ADAPTER) {
  var _pgm = BH_PLUGIN_ADAPTER.gameInfoMap();
  for (var _pgk in _pgm) { if (Object.prototype.hasOwnProperty.call(_pgm, _pgk) && !GAME_INFO[_pgk]) GAME_INFO[_pgk] = _pgm[_pgk]; }
}
var WW_ROLE_ORDER = ['wolf', 'minion', 'seer', 'robber', 'troublemaker', 'insomniac', 'hunter', 'tanner', 'villager'];
var WW_NIGHT_INFO = {
  wolf: { title: '늑대 차례', emoji: '🐺', who: '늑대인 사람만 화면을 봐 주세요.', btn: '🐺 늑대다 — 동료 확인' },
  minion: { title: '하수인 차례', emoji: '😈', who: '하수인인 사람만 화면을 봐 주세요.', btn: '😈 하수인이다 — 늑대 확인' },
  seer: { title: '예언자 차례', emoji: '🔮', who: '예언자인 사람만 화면을 봐 주세요.', btn: '🔮 예언자다 — 엿보기' },
  robber: { title: '도둑 차례', emoji: '🦝', who: '도둑인 사람만 화면을 봐 주세요.', btn: '🦝 도둑이다 — 카드 바꾸기' },
  troublemaker: { title: '말썽쟁이 차례', emoji: '😜', who: '말썽쟁인 사람만 화면을 봐 주세요.', btn: '😜 말썽쟁이 — 두 명 바꾸기' },
  insomniac: { title: '수면자 차례', emoji: '😴', who: '수면자인 사람만 화면을 봐 주세요.', btn: '😴 수면자다 — 내 카드 보기' }
};

/* ---------------- app state ---------------- */
function freshUi() {
  return {
    selTokens: [], selCard: null, guess: '', twSel: [], confirmRestart: false, othHint: LS.get('bgh.online.othHint', '1') === '1',
    q: '', genre: 'all', onlyAvail: false,
    homeQ: '', homeGenre: 'all', homePlayers: 0, homeOnlyAvail: true,
    sfGuess: '', lbSel: [], ctAct: '', ctKeep: [], ltSel: null, mfCard: null,
    rqCard: null, rqTo: null, rqClaim: null, unoSel: null, unoColor: null, unoDeclare: true,
    cdTgt: null, chSel: null, chPromo: null,
    tm: null, shSel: null, shDisc: [],
    sbSel: [], sbKind: null, sbBribe: 0, bcSel: null,
    jgSel: null, sgSel: null, sgDrop: null,
    avTeam: [], hmRaise: '', wpAnswer: '', wpMsg: '', maLast: '', inQuestion: '', inGuess: ''
  };
}
var App = {
  booted: false, mode: 'local', modeLabel: '', modeDetail: '', status: 'online',
  code: null, room: null, me: null, joined: false,
  enter: { name: '', code: '' },
  ui: freshUi(),
  unsub: null, botTimer: null, botFailRev: -1, timers: {},
  quickBusy: false, starting: false, renderError: null, healError: null
};

/* ---------------- device identity (per-tab token, per-device memory) ---------------- */
function tabId() {
  var t = SS.get('bgh.online.tab', null);
  if (!t) { t = 't' + Math.random().toString(36).slice(2, 10); SS.set('bgh.online.tab', t); }
  return t;
}
function tkeys(code) {
  return { ss: 'bgh.online.' + code + '.token', ls: 'bgh.online.' + code + '.token', claim: 'bgh.online.' + code + '.claim.' };
}
function myTokenFor(code) {
  var k = tkeys(code);
  var sst = SS.get(k.ss, null);
  if (sst) return sst;
  var lst = LS.get(k.ls, null);
  if (!lst) return null;
  var claim = null;
  try { claim = JSON.parse(LS.get(k.claim + lst, 'null')); } catch (e) { claim = null; }
  if (claim && claim.owner !== tabId() && (Date.now() - claim.at) < 4000) return null; // another live tab owns this device token
  return lst;
}
function claimPing(code, token) {
  LS.set(tkeys(code).claim + token, JSON.stringify({ owner: tabId(), at: Date.now() }));
}
function rememberToken(code, token) {
  var k = tkeys(code);
  SS.set(k.ss, token); LS.set(k.ls, token); claimPing(code, token);
}
function forgetToken(code, token) {
  var k = tkeys(code);
  if (SS.get(k.ss, null) === token) SS.del(k.ss);
  if (LS.get(k.ls, null) === token) LS.del(k.ls);
}
setInterval(function () {
  if (App.code && App.me && App.me.token) claimPing(App.code, App.me.token);
}, 2000);

/* ---------------- timers (local countdown for discussion phases) ---------------- */
function ensureTimer(key, sig, sec) {
  var t = App.timers[key];
  if (!t || t.sig !== sig) App.timers[key] = { sig: sig, total: sec * 1000, endAt: Date.now() + sec * 1000 };
}
function timerInfo(key) {
  var t = App.timers[key];
  if (!t) return null;
  var ms = Math.max(0, t.endAt - Date.now());
  return { ms: ms, pct: t.total ? ms / t.total : 0, expired: ms <= 0, total: t.total };
}
function paintTimers() {
  $$('[data-timer]').forEach(function (el) {
    var key = el.getAttribute('data-timer'), info = timerInfo(key);
    if (!info) return;
    el.textContent = fmtMs(info.ms);
    var wrap = el.closest('[data-timerwrap]');
    if (wrap) wrap.classList.toggle('warn', info.pct <= 0.2);
  });
  $$('[data-timerbar]').forEach(function (el) {
    var key = el.getAttribute('data-timerbar'), info = timerInfo(key);
    if (!info) return;
    el.style.width = (info.pct * 100) + '%';
  });
}

/* ---------------- networking helpers ---------------- */
function inviteLink() {
  var base = location.origin + location.pathname;
  if (location.protocol === 'file:') base = location.href.split('?')[0];
  return base + '?room=' + (App.code || '');
}
function copyText(txt) {
  var done = function () { toast('📋 초대 링크를 복사했어요!'); sfx('tap'); };
  var fallback = function () {
    try {
      var ta = document.createElement('textarea');
      ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      if (ok) done(); else toast('복사가 막혔어요 — 아래 링크를 길게 눌러 복사해 주세요.');
    } catch (e) { toast('복사가 막혔어요 — 아래 링크를 길게 눌러 복사해 주세요.'); }
  };
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(done, fallback);
    } else fallback();
  } catch (e) { fallback(); }
}

function act(action) {
  if (!App.room || !App.me) return Promise.resolve(null);
  var err = null;
  var roomLevel = action && (action.type === '__restart' || action.type === '__again');
  return BHTransport.updateRoom(App.code, function (room) {
    if (!room) { err = '방이 없어요.'; return null; }
    if (!roomLevel && room.status !== 'playing') { err = '게임이 진행 중이 아니에요.'; return null; }
    var r = BH_ROOM.applyAction(room, App.me.id, action);
    if (!r.ok) { err = r.error; return null; }
    return r.room;
  }).then(function (out) {
    if (err) { toast(err); sfx('err'); }
    else if (out && out.aborted && out.error) toast(out.error);
    else if (out && out.ok) sfx('tap');
    return out;
  });
}
function lobbyMut(fn, opts) {
  if (!App.room || !App.me) return Promise.resolve(null);
  var err = null;
  return BHTransport.updateRoom(App.code, function (room) {
    if (!room) { err = '방이 없어요.'; return null; }
    var r = fn(room);
    if (!r) return null;
    if (!r.ok) { err = r.error || '할 수 없어요.'; return null; }
    if (r.remove) return { __remove: true };
    return r.room;
  }).then(function (out) {
    if (out && out.ok && out.room) onRoom(out.room); /* 쓰기 성공 즉시 반영 (구독 에코를 기다리지 않음) */
    if (err) {
      /* 이미 다른 요청(재시도 포함)으로 게임이 시작된 경우 — 에러 대신 현재 방을 보여 준다 */
      if (opts && opts.skipIfPlaying && App.room && App.room.status === 'playing') return out;
      toast(err); sfx('err');
    }
    else if (out && out.aborted && out.error) toast(out.error);
    else if (out && out.ok) sfx('tap');
    return out;
  });
}

/* ---------------- room entry / subscription ---------------- */
function enterRoomFlow(code) {
  if (App.unsub) { try { App.unsub(); } catch (e) {} App.unsub = null; }
  if (App.botTimer) { clearTimeout(App.botTimer); App.botTimer = null; }
  App.code = code; App.room = null; App.joined = false; App.me = null;
  App.botFailRev = -1; App.timers = {}; App.ui = freshUi(); App.starting = false;
  syncBotDriver(null);
  App.unsub = BHTransport.subscribe(code, onRoom);
  render();
}
/* ---------------- Firebase RTDB 왕복 복원 (null·빈 배열 소실 → 상태 복구) ---------------- */
function healRoomData(room) {
  if (!room || !room.state || !room.gameKey) return room;
  if (typeof BH === 'undefined' || !BH.healRoomState) return room;
  try {
    var healed = BH.healRoomState(room.gameKey, room.state, room.stateShape);
    if (healed) room.state = healed;
    App.healError = null;
  } catch (e) {
    App.healError = room.gameKey + ' 상태 복원 오류: ' + (e && e.message);
  }
  return room;
}
function onRoom(room) {
  if (!room) {
    var wasJoined = App.joined;
    App.room = null; App.joined = false;
    if (wasJoined) toast('방이 닫혔어요.');
    render();
    return;
  }
  room = healRoomData(room);
  /* 늦게 도착한 옛 스냅샷(rev가 더 작음)이 이미 반영한 최신 화면을 되돌리지 않게 한다 */
  if (App.room && typeof App.room.rev === 'number' && typeof room.rev === 'number' && App.room.code === room.code && room.rev < App.room.rev) return;
  // drop tokens of players? (UI never renders tokens)
  var prev = App.room;
  App.room = room;
  if (!App.joined) {
    var tok = myTokenFor(App.code);
    if (tok) {
      var p = BH_ROOM.findByToken(room, tok);
      if (p) {
        App.me = { id: p.id, token: p.token, name: p.name };
        App.joined = true;
        SS.set(tkeys(App.code).ss, tok);
        claimPing(App.code, tok);
      }
    }
  }
  if (App.joined) {
    var still = BH_ROOM.playerOf(room, App.me.id);
    if (!still) { // kicked/left elsewhere
      App.joined = false; App.me = null;
    } else if (still.name) App.me.name = still.name;
  }
  if (prev && prev.rev !== room.rev) onRoomChanged(prev, room);
  render();
  if (App.joined && room.status === 'playing') scheduleBot();
  syncBotDriver(room);
}
/* 봇을 돌리는 방장 탭은 백그라운드에서도 폴링을 유지하도록 transport에 알린다 (SSE 절전 예외) */
function syncBotDriver(room) {
  if (!BHTransport || !BHTransport.setBotDriver) return;
  var on = !!(room && App.joined && App.me && room.status === 'playing' && BH_ROOM.isHost(room, App.me.id));
  BHTransport.setBotDriver(on);
}
function onRoomChanged(prev, room) {
  if (prev.gameKey !== room.gameKey || prev.status !== room.status) { App.ui.confirmRestart = false; App.ui = freshUi(); return; }
  if (turnSig(prev) !== turnSig(room)) {
    App.ui.selTokens = []; App.ui.selCard = null; App.ui.twSel = [];
    App.ui.lbSel = []; App.ui.ctAct = ''; App.ui.ctKeep = []; App.ui.ltSel = null; App.ui.mfCard = null;
    App.ui.rqCard = null; App.ui.rqTo = null; App.ui.rqClaim = null; App.ui.unoSel = null; App.ui.unoColor = null;
    App.ui.cdTgt = null; App.ui.chSel = null; App.ui.chPromo = null;
    App.ui.tm = null; App.ui.shSel = null; App.ui.shDisc = [];
    App.ui.sbSel = []; App.ui.sbKind = null; App.ui.sbBribe = 0; App.ui.bcSel = null;
    App.ui.jgSel = null; App.ui.sgSel = null; App.ui.sgDrop = null;
    App.ui.avTeam = []; App.ui.hmRaise = '';
    var s = room.state;
    if (!s || s.phase !== 'guess') App.ui.guess = '';
    if (!s || s.phase !== 'spyGuess') App.ui.sfGuess = '';
  }
}
function turnSig(room) {
  var s = room.state; if (!s) return '';
  return [room.gameKey, s.turn, s.phase, s.actor, s.voteIdx, s.revealIdx, s.dealIdx, s.stepIdx, s.guessIdx,
    s.draft && s.draft.pickIdx, s.over, s.round, s.rollsUsed, s.buildsThisTurn, s.actionDone,
    s.pending ? (s.pending.respIdx + ':' + s.pending.step) : '', s.lose ? s.lose.seat : '', s.exchange ? s.exchange.seat : '',
    s.declared ? s.declared.map(function (d) { return d ? 1 : 0; }).join('') : '',
    s.readyVote ? s.readyVote.filter(Boolean).length : '', s.pickRow ? s.pickRow.seat : '',
    s.response ? s.response.target : '', s.lastPeek ? (s.lastPeek.target + ':' + s.lastPeek.rank) : '',
    s.voteRound,
    s.pending ? (s.pending.from + ':' + s.pending.to + ':' + s.pending.peeked) : '',
    s.hasDrawn ? (s.hasDrawn + ':' + s.drawnCard) : '', s.unoPending, s.unoDeclared ? s.unoDeclared.map(function (d) { return d ? 1 : 0; }).join('') : '',
    s.drawStack, s.dir, s.rolled ? s.rolled.length : '', s.starter,
    s.drawn == null ? '-' : s.drawn, s.guessedRight ? 1 : 0,
    s.lastMove ? (s.lastMove.from + '-' + s.lastMove.to) : '', s.history ? s.history.length : '', s.check ? 1 : 0, s.status || '',
    s.packIdx == null ? '' : s.packIdx, s.inspectIdx == null ? '' : s.inspectIdx, s.sheriff == null ? '' : s.sheriff,
    s.chancellorCand == null ? '' : s.chancellorCand, s.chancellor == null ? '' : s.chancellor,
    s.pendingPower ? (s.pendingPower.type + ':' + s.pendingPower.by) : '', s.vetoRequest ? 1 : 0, s.electionTracker == null ? '' : s.electionTracker,
    s.sum == null ? '' : s.sum, s.playsLeft == null ? '' : s.playsLeft, s.turnsLeft == null ? '' : s.turnsLeft,
    s.peek ? s.peek.seat : '', s.submittedCount == null ? '' : s.submittedCount, s.captain == null ? '' : s.captain,
    s.choices ? s.choices.map(function (c) { return c == null ? '_' : 'x'; }).join('') : '',
    s.seq == null ? '' : s.seq,
    s.lastMove ? (s.lastMove.from + '-' + s.lastMove.to + '-' + (s.lastMove.i == null ? '' : s.lastMove.i)) : '',
    s.moveNo == null ? '' : s.moveNo, s.passes == null ? '' : s.passes, s.lastPass ? 1 : 0,
    s.bid == null ? '' : s.bid, s.bidBy == null ? '' : s.bidBy, s.reveal ? (s.reveal.pos.join('') + ':' + s.reveal.count) : '',
    s.lastRound ? (s.lastRound.round + ':' + (s.lastRound.success ? 1 : 0)) : '',
    s.chipsOnCard == null ? '' : s.chipsOnCard, s.deckIdx == null ? '' : s.deckIdx, s.currentCard == null ? '' : s.currentCard,
    s.prompt ? (s.prompt.mode + ':' + s.prompt.idx + ':' + (s.prompt.ans == null ? '' : s.prompt.ans)) : '', s.cat || '', s.round, s.challenger == null ? '' : s.challenger].join('|');
}

function createFlow() {
  var name = BH_ROOM.cleanName(App.enter.name) || '방장';
  App.enter.name = name; LS.set('bgh.online.name', name);
  var code = BH_ROOM.genCode(), id = BH_ROOM.newId('p'), token = BH_ROOM.newToken();
  var room = BH_ROOM.createRoom({ code: code, id: id, name: name, token: token });
  BHTransport.createRoom(code, room).then(function (res) {
    if (!res.ok) { toast(res.error || '방을 만들지 못했어요.'); return; }
    App.me = { id: id, token: token, name: name };
    App.joined = true; App.enter.code = code;
    rememberToken(code, token);
    syncUrl(code);
    enterRoomFlow(code);
  });
}
/* ---------------- one-click quick play (home game cards) ---------------- */
function quickPlay(gameKey) {
  if (App.quickBusy) return;
  var g = null;
  if (window.BH_CATALOG && BH_CATALOG.GAMES) {
    for (var i = 0; i < BH_CATALOG.GAMES.length; i++) if (BH_CATALOG.GAMES[i].key === gameKey) { g = BH_CATALOG.GAMES[i]; break; }
  }
  if (!g || !BH_ROOM.GAMES[gameKey]) { toast('없는 게임이에요.'); return; }
  App.quickBusy = true;
  sfx('tap');
  toast('게임 준비 중…');
  var name = BH_ROOM.cleanName(App.enter.name) || '플레이어';
  App.enter.name = name; LS.set('bgh.online.name', name);
  var code = BH_ROOM.genCode(), id = BH_ROOM.newId('p'), token = BH_ROOM.newToken();
  var room = BH_ROOM.createRoom({ code: code, id: id, name: name, token: token });
  BHTransport.createRoom(code, room).then(function (res) {
    if (!res || !res.ok) {
      App.quickBusy = false;
      toast((res && res.error) || '방을 만들지 못했어요.');
      return;
    }
    App.me = { id: id, token: token, name: name };
    App.joined = true; App.enter.code = code;
    rememberToken(code, token);
    syncUrl(code);
    enterRoomFlow(code);
    if (!g.bots) {
      /* 사람끼리만 하는 게임 → 대기실에서 해당 게임이 선택된 상태로 */
      BHTransport.updateRoom(code, function (rm) {
        if (!rm) return null;
        var r = BH_ROOM.setGame(rm, id, gameKey);
        return r.ok ? r.room : null;
      }).then(function (out) {
        App.quickBusy = false;
        if (out && out.ok) toast('초대 링크를 복사해 디코 친구를 불러 오세요!');
        else toast('대기실에서 게임을 골라 주세요.');
      });
      return;
    }
    /* 봇 게임 → 게임 선택 + AI 봇 자동 채우기 + 게임 시작까지 한 번에 */
    var errMsg = null;
    BHTransport.updateRoom(code, function (rm) {
      errMsg = null;
      if (!rm) { errMsg = '방이 없어요.'; return null; }
      var r1 = BH_ROOM.setGame(rm, id, gameKey);
      if (!r1.ok) { errMsg = r1.error; return null; }
      var cur = r1.room, gg = BH_ROOM.GAMES[gameKey];
      var target = Math.min(gg.max, Math.max(gg.min, gg.botTarget || gg.min));
      while (cur.players.length < target) {
        var rb = BH_ROOM.addBot(cur, id);
        if (!rb.ok) break;
        cur = rb.room;
      }
      var r2 = BH_ROOM.startGame(cur, id);
      if (!r2.ok) { errMsg = r2.error; return null; }
      return r2.room;
    }).then(function (out) {
      App.quickBusy = false;
      if (out && out.ok) {
        sfx('dice');
        toast(g.name + ' 시작!');
      } else {
        toast((errMsg || (out && out.error) || '게임을 시작하지 못했어요.') + ' — 대기실에서 이어서 해 주세요.');
      }
    });
  });
}
function joinFlow() {
  var code = BH_ROOM.normCode(App.enter.code);
  if (!BH_ROOM.validCode(code)) { toast('방 코드는 영문·숫자 4~6자리예요 (예: ABCD)'); return; }
  var name = BH_ROOM.cleanName(App.enter.name) || '플레이어';
  App.enter.name = name; LS.set('bgh.online.name', name);
  var id = BH_ROOM.newId('p'), token = BH_ROOM.newToken();
  var err = null, player = null, rejoined = false;
  BHTransport.updateRoom(code, function (room) {
    if (!room) { err = '방을 찾을 수 없어요 — 코드를 확인해 주세요.'; return null; }
    var r = BH_ROOM.joinRoom(room, { id: id, name: name, token: token });
    if (!r.ok) { err = r.error; return null; }
    player = r.player; rejoined = !!r.rejoined;
    return r.room;
  }).then(function (out) {
    if (err) { toast(err); sfx('err'); return; }
    if (!out || !out.ok) { toast((out && out.error) || '입장하지 못했어요.'); return; }
    App.enter.code = code;
    App.me = { id: player.id, token: player.token, name: name };
    App.joined = true;
    rememberToken(code, player.token);
    syncUrl(code);
    sfx('tap');
    enterRoomFlow(code);
  });
}
function syncUrl(code) {
  try {
    var url = location.pathname + '?room=' + code + (location.search.indexOf('mode=local') >= 0 ? '&mode=local' : '');
    history.replaceState(null, '', url);
  } catch (e) {}
}
function goHome() {
  if (App.unsub) { try { App.unsub(); } catch (e) {} App.unsub = null; }
  if (App.botTimer) { clearTimeout(App.botTimer); App.botTimer = null; }
  App.code = null; App.room = null; App.me = null; App.joined = false; App.timers = {}; App.ui = freshUi(); App.starting = false;
  syncBotDriver(null);
  try { history.replaceState(null, '', location.pathname + (location.search.indexOf('mode=local') >= 0 ? '?mode=local' : '')); } catch (e) {}
  render();
}
function doLeave() {
  if (!App.room || !App.me) { goHome(); return; }
  var code = App.code, id = App.me.id, token = App.me.token;
  BHTransport.updateRoom(code, function (room) {
    if (!room) return null;
    var r = BH_ROOM.leaveRoom(room, id);
    if (!r.ok) return null;
    if (r.remove) return { __remove: true };
    return r.room;
  }).then(function () {
    forgetToken(code, token);
    goHome();
  });
}

/* ---------------- host bot driver ---------------- */
function scheduleBot() {
  if (App.botTimer) return;
  var room = App.room;
  if (!room || room.status !== 'playing' || !App.me) return;
  if (!BH_ROOM.isHost(room, App.me.id)) return;
  if (App.botFailRev === room.rev) return;
  var step = BH_ROOM.nextBotStep(room);
  if (!step) return;
  App.botTimer = setTimeout(function () {
    App.botTimer = null;
    var cur = App.room;
    if (!cur || cur.status !== 'playing' || !App.me) return;
    if (App.botFailRev === cur.rev) return;
    if (!BH_ROOM.isHost(cur, App.me.id)) return;
    var failRev = cur.rev, done = false;
    BHTransport.updateRoom(App.code, function (latest) {
      if (!latest || latest.status !== 'playing') return null;
      var s3 = BH_ROOM.nextBotStep(latest);
      if (!s3) return null;
      var r = BH_ROOM.applyAction(latest, s3.actorId, s3.action);
      if (!r.ok) {
        if (s3.fallbackEnd && latest.state && latest.state.phase === 'act') {
          var r2 = BH_ROOM.applyAction(latest, s3.actorId, { type: 'endTurn' });
          if (r2.ok) { done = true; return r2.room; }
        }
        return null;
      }
      done = true; return r.room;
    }).then(function () {
      if (!done) App.botFailRev = failRev;
      scheduleBot();
    });
  }, 620);
}

/* =====================================================================
   RENDER — root
   ===================================================================== */
function paintDynamicCounts() {
  var n = (window.BH_CATALOG && BH_CATALOG.GAMES) ? BH_CATALOG.GAMES.length : 0;
  if (!n) return;
  try {
    document.title = '보드게임 테이블 · 실시간 온라인 (1~10인 · ' + n + '종)';
    var bc = document.getElementById('brandCount');
    if (bc) bc.textContent = '실시간 온라인 · 디코 공유용 · ' + n + '종 게임 · 1~10인';
    var md = document.querySelector('meta[name="description"]');
    if (md) md.setAttribute('content', '디코 공유용 실시간 멀티플레이 보드게임 테이블 — 전체 ' + n + '종 게임 도감 · 검색/장르/인원 필터 · AI 봇 대전 (1~10인)');
  } catch (e) {}
}
function paintBadge() {
  var badge = $('#modeBadge'), txt = $('#modeText');
  if (!badge || !txt) return;
  badge.classList.remove('firebase', 'local', 'reconnecting');
  if (App.status === 'reconnecting') { badge.classList.add('reconnecting'); txt.textContent = '재연결 중…'; }
  else if (App.mode === 'firebase') { badge.classList.add('firebase'); txt.textContent = '온라인'; }
  else { badge.classList.add('local'); txt.textContent = '데모 모드'; }
  badge.title = App.modeDetail || '';
  var chip = $('#roomChip');
  if (chip) { if (App.code) { chip.hidden = false; chip.textContent = '방 ' + App.code; } else chip.hidden = true; }
}
function render() {
  paintBadge();
  var scr = $('#screen');
  if (!scr) return;
  var ae = document.activeElement;
  var keep = (ae && ae.id) ? { id: ae.id, v: ae.value, s: ae.selectionStart, e: ae.selectionEnd } : null;
  var html;
  try {
    if (!App.booted) html = '<div class="wait-note">연결 중…</div>';
    else if (!App.code) html = viewHome();
    else if (!App.room) html = viewNoRoom();
    else if (!App.joined) html = viewJoin();
    else if (App.room.status === 'lobby') html = viewLobby();
    else html = viewGame();
    App.renderError = null;
  } catch (e) {
    App.renderError = (e && e.message) || String(e);
    try { if (window.console && console.warn) console.warn('[render]', e); } catch (e0) {}
    html = '<section class="panel" id="renderError"><div class="panel-head"><h3>⚠️ 화면을 그리지 못했어요</h3><span class="sub">' + esc((App.room && App.room.gameKey) || '') + '</span></div>' +
      '<p class="small-note">게임은 계속 진행 중이에요. 새로고침하거나 처음으로 돌아가 주세요.</p>' +
      '<p class="small-note" style="overflow-wrap:anywhere"><b>오류:</b> ' + esc(App.renderError) + '</p>' +
      '<div class="row mt10"><button class="btn amber" data-act="reloadNow">🔄 새로고침</button><button class="btn" data-act="home">🏠 처음으로</button></div></section>';
  }
  scr.innerHTML = html;
  if (window.BH_PLUGIN_VIEW && typeof BH_PLUGIN_VIEW.afterRender === 'function') {
    try { BH_PLUGIN_VIEW.afterRender(scr); } catch (e) {}
  }
  if (keep) {
    var el = document.getElementById(keep.id);
    if (el && 'value' in el) {
      try {
        el.focus();
        if (keep.s != null && el.setSelectionRange && el.type !== 'checkbox') el.setSelectionRange(keep.s, keep.e);
      } catch (e) {}
    }
  }
  paintTimers();
}

/* =====================================================================
   CATALOG — 13종 게임 도감 + 검색/장르/인원 필터 (홈 + 대기실 공용)
   ===================================================================== */
function genreChipsHtml(scope, current) {
  return BH_CATALOG.GENRES.map(function (gn) {
    return '<button class="chip sm' + (current === gn.id ? ' on' : '') + '" data-act="pickGenre" data-scope="' + scope + '" data-v="' + gn.id + '">' + esc(gn.name) + '</button>';
  }).join('');
}
function catalogMetaHtml(g) {
  return '<div class="gcard-meta"><span class="gcard-tag">' + g.min + '~' + g.max + '인</span>' +
    '<span class="gcard-genre">' + esc(g.genreName) + '</span>' +
    '<span class="gcard-bots' + (g.bots ? ' on' : '') + '">' + (g.bots ? '🤖 봇 가능' : '👥 사람만') + '</span></div>';
}
function homeCatalogCardHtml(g) {
  var cta = g.bots ? '▶ 봇이랑 바로 시작' : '🎉 방 만들고 초대하기';
  return '<div class="gcard home-gcard">' + (g.isNew ? '<span class="gcard-new">NEW</span>' : '') +
    '<button type="button" class="gcard-main" data-act="quickPlay" data-game="' + esc(g.key) + '" aria-label="' + esc(g.name) + ' — ' + cta + '">' +
    '<div class="gcard-top"><span class="gcard-emoji">' + g.emoji + '</span><span class="gcard-name">' + esc(g.name) + '</span></div>' +
    catalogMetaHtml(g) +
    '<span class="gcard-desc">' + esc(g.intro) + '</span>' +
    '<span class="gcard-info">⏱ ' + g.minutes + '분 · ' + esc(g.desc) + '</span>' +
    '<span class="gcard-cta' + (g.bots ? ' bots' : ' guests') + '">' + cta + '</span>' +
    '</button></div>';
}
function homeCatalogHtml() {
  var ui = App.ui;
  var list = BH_CATALOG.filterGames({ query: ui.homeQ, genre: ui.homeGenre, players: ui.homePlayers, onlyAvail: ui.homeOnlyAvail });
  var dirty = !!(ui.homeQ || ui.homeGenre !== 'all' || (ui.homePlayers && ui.homeOnlyAvail));
  var h = '<section class="panel catalog-panel" id="homeCatalog"><div class="panel-head"><h3>🎮 게임 도감 (총 ' + BH_CATALOG.GAMES.length + '종)</h3><span class="sub">' + list.length + ' / ' + BH_CATALOG.GAMES.length + '종</span></div>';
  h += '<div class="filter-box">';
  h += '<input class="input search-input" id="homeSearch" data-chg="homeSearch" placeholder="🔍 게임 이름·한 줄 소개·태그·장르 검색 (예: 스파이, 블러핑, 6줄)" value="' + esc(ui.homeQ) + '" autocomplete="off" maxlength="30">';
  h += '<div class="chip-row">' + genreChipsHtml('home', ui.homeGenre) + '</div>';
  h += '<div class="chip-row"><span class="small-note f-label">인원</span>' +
    '<button class="chip sm' + (ui.homePlayers === 0 ? ' on' : '') + '" data-act="homePlayers" data-v="0">전체</button>' +
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(function (n) { return '<button class="chip sm' + (ui.homePlayers === n ? ' on' : '') + '" data-act="homePlayers" data-v="' + n + '">' + n + '</button>'; }).join('') + '</div>';
  h += '<div class="chip-row"><button class="chip sm' + (ui.homeOnlyAvail ? ' on' : '') + '" data-act="homeAvail">' + (ui.homePlayers ? '✓ ' + ui.homePlayers + '인 가능한 게임만 보기' : '✓ 선택 인원 가능한 게임만 보기') + '</button>' +
    (dirty ? '<button class="link-btn" data-act="resetFilter" data-scope="home">필터 초기화</button>' : '') + '</div>';
  h += '</div>';
  if (!list.length) {
    h += '<div class="empty-note">조건에 맞는 게임이 없어요. <button class="btn sm" data-act="resetFilter" data-scope="home">🔄 필터 초기화</button></div>';
  } else {
    h += '<div class="game-grid">' + list.map(homeCatalogCardHtml).join('') + '</div>';
  }
  h += '</section>';
  return h;
}

/* =====================================================================
   HOME / JOIN / NO-ROOM screens
   ===================================================================== */
function viewHome() {
  var h = '';
  h += '<section class="home-hero"><div style="font-size:44px;line-height:1">🎲</div><h2>친구와 같이 하는 실시간 보드게임 테이블</h2>' +
    '<p>방을 만들고 링크를 디스코드에 붙여넣으면, 각자 폰으로 바로 입장!</p></section>';
  h += '<div class="join-grid">';
  h += '<section class="panel"><div class="panel-head"><h3>방 만들기</h3><span class="sub">내가 방장</span></div>' +
    '<div class="row" style="margin-bottom:8px"><input class="input" id="homeName" data-chg="homeName" maxlength="12" placeholder="닉네임 (최대 12자)" value="' + esc(App.enter.name) + '" autocomplete="off"></div>' +
    '<button class="btn amber big block" data-act="createRoom">🎉 방 만들기</button>' +
    '<button class="btn bot-quick big block mt10" data-act="botQuickScroll">🤖 혼자 봇이랑 바로 하기</button>' +
    '<p class="small-note mt6">4자리 방 코드와 초대 링크가 바로 만들어져요.</p></section>';
  h += '<section class="panel"><div class="panel-head"><h3>방 코드로 입장</h3><span class="sub">4~6자리</span></div>' +
    '<div class="row" style="margin-bottom:8px"><input class="input code-input" id="homeCode" data-chg="homeCode" maxlength="6" placeholder="ABCD" value="' + esc(App.enter.code) + '" autocomplete="off" autocapitalize="characters"></div>' +
    '<button class="btn big block" data-act="joinRoom">🚪 입장하기</button>' +
    '<p class="small-note mt6">디코에 공유된 초대 링크를 열면 코드가 자동으로 채워져요.</p></section>';
  h += '</div>';
  h += '<section class="panel"><div class="panel-head"><h3>연결 상태</h3><span class="sub">' + esc(App.modeLabel || '') + '</span></div>' +
    '<p class="small-note">' + esc(App.modeDetail || '') + '</p>' +
    '<p class="small-note mt6">① 방 만들기 → ② [📋 초대 링크 복사] → ③ 디코 채팅방에 붙여넣기 → ④ 친구가 링크 클릭 → ⑤ 대기실에서 게임 선택·시작!</p>' +
    '<a class="btn dark big block mt10" href="solo.html">📱 한 폰으로 돌려쓰기 (오프라인) 모드</a></section>';
  h += homeCatalogHtml();
  return h;
}
function viewNoRoom() {
  return '<div class="panel" style="margin-top:14px;text-align:center"><div style="font-size:40px">🔍</div>' +
    '<h3 style="font-family:Jua,sans-serif;font-weight:400;font-size:20px;margin:6px 0">방을 찾을 수 없어요</h3>' +
    '<p class="small-note">코드 <b>' + esc(App.code) + '</b> 인 방이 없거나 닫혔어요. 코드를 다시 확인해 주세요.</p>' +
    '<button class="btn amber big block mt10" data-act="home">🏠 처음으로</button></div>';
}
function viewJoin() {
  var room = App.room, n = room.players.length, g = room.gameKey ? BH_ROOM.GAMES[room.gameKey] : null;
  var hostP = BH_ROOM.playerOf(room, room.hostId);
  var h = '<div class="panel"><div class="panel-head"><h3>방 ' + esc(room.code) + '에 입장</h3><span class="sub">' + n + '/10명</span></div>';
  if (room.status !== 'lobby') {
    h += '<div class="screen-note">이미 게임이 시작된 방이에요' + (g ? ' (' + esc(g.name) + ')' : '') + '. 방장이 새 게임을 열면 들어올 수 있어요.</div>' +
      '<button class="btn big block mt10" data-act="home">🏠 처음으로</button></div>';
    return h;
  }
  if (n >= 10) {
    h += '<div class="screen-note">방이 가득 찼어요 (최대 10명).</div><button class="btn big block mt10" data-act="home">🏠 처음으로</button></div>';
    return h;
  }
  h += '<p class="small-note">방장: ' + esc(hostP ? hostP.name : '-') + ' · 게임: ' + (g ? g.name : '아직 고르지 않음') + '</p>';
  h += '<div class="player-pills">' + room.players.map(function (p, i) { return '<span class="ppill">' + pdot(i) + esc(p.name) + (p.bot ? ' 🤖' : '') + '</span>'; }).join('') + '</div>';
  h += '<div class="row" style="margin-bottom:8px"><input class="input" id="joinName" data-chg="homeName" maxlength="12" placeholder="닉네임 (최대 12자)" value="' + esc(App.enter.name) + '" autocomplete="off"></div>';
  h += '<button class="btn amber big block" data-act="joinThisRoom">🚪 이 방에 입장</button>' +
    '<button class="btn block mt10" data-act="home">🏠 처음으로</button></div>';
  return h;
}

/* =====================================================================
   LOBBY
   ===================================================================== */
function viewLobby() {
  var room = App.room, me = BH_ROOM.playerOf(room, App.me.id);
  var host = BH_ROOM.isHost(room, App.me.id);
  var n = room.players.length;
  var h = '';
  // invite
  h += '<section class="panel"><div class="panel-head"><h3>초대 · 방 코드</h3><span class="sub">1~10명</span></div>' +
    '<div class="code-box"><span class="code-big">' + esc(room.code) + '</span><button class="btn amber" data-act="copyLink">📋 초대 링크 복사</button>' +
    '<div class="link-box">' + esc(inviteLink()) + '</div></div>' +
    '<p class="small-note">이 링크를 디코·카톡에 붙여넣으면 친구는 클릭 한 번으로 입장해요.</p></section>';

  // players
  var hostP = BH_ROOM.playerOf(room, room.hostId);
  h += '<section class="panel"><div class="panel-head"><h3>참가자 (' + n + '/10)</h3><span class="sub">방장: ' + esc(hostP ? hostP.name : '-') + '</span></div><div class="plist">';
  room.players.forEach(function (p, i) {
    h += '<div class="prow' + (p.id === App.me.id ? ' me' : '') + '">' + pdot(i) +
      '<span class="pname">' + esc(p.name) + '</span>' +
      (p.id === room.hostId ? '<span class="pbadge host">👑 방장</span>' : '') +
      (p.id === App.me.id ? '<span class="pbadge me">나</span>' : '') +
      (p.bot ? '<span class="pbadge bot">🤖 AI 봇</span>' : '') +
      (!p.bot && p.id !== room.hostId ? (p.ready ? '<span class="pbadge ready">✓ 준비 완료</span>' : '<span class="pbadge">… 준비 중</span>') : '') +
      (host && p.bot ? '<span class="pact"><button class="btn sm" data-act="removeBot" data-id="' + esc(p.id) + '">빼기</button></span>' : '') +
      '</div>';
  });
  h += '</div><div class="row mt10">';
  if (me && !me.bot && !host) h += '<button class="btn ' + (me.ready ? '' : 'amber') + '" data-act="toggleReady">' + (me.ready ? '준비 취소' : '✓ 준비 완료') + '</button>';
  h += '<button class="btn" data-act="leaveRoom">🚪 나가기</button>';
  h += '</div>';
  if (host) {
    h += '<p class="small-note mt6">👑 방장은 준비 버튼 없이 바로 <b>🚀 게임 시작</b>을 누르면 돼요. (함께 들어온 사람만 준비 완료를 누르면 됩니다)</p>';
    h += '<div class="row mt10"><button class="btn" data-act="addBot">🤖 AI 봇 하나 넣기</button>' +
      '<button class="btn" data-act="fillBots">🤖 AI 봇 채우기</button></div>' +
      '<p class="small-note mt6">AI 봇은 오목·오셀로·야추·보석 상인·성채의 도시·거짓말 주점·궁정 음모·비밀 편지·숫자 6줄·컵케이크 타임!·벌레 포커·컬러 원카드·카지노 다이스·비밀 코드·체스·세계일주 보드·타일 멜드·황야의 보안관·비밀 의회·국경 검문소·폭탄냥이·숫자 77·장기·바둑·쇼기·스컬·노 땡스!·텍사스 홀덤·아발론·마피아·한국어 말놀이 통합팩에서 쓸 수 있어요. (라이어 게임·한밤의 늑대·스파이폴·탑텐 TV·어른들의 진실 질문·인사이더 게임·더 마인드는 사람끼리!)</p>';
  } else {
    h += '<p class="small-note mt6">방장이 게임을 고르고 시작하면 알려드릴게요. 준비 완료를 눌러 주세요!</p>';
  }
  h += '</section>';

  // game selection (검색·장르·인원 필터 포함)
  h += lobbyGameSelectHtml(room, host, n);

  // setup
  if (room.gameKey) h += lobbySetupHtml(room, host);

  // start
  var cs = BH_ROOM.canStart(room);
  h += '<section class="panel">';
  if (host) {
    var starting = !!App.starting;
    h += '<button class="btn amber big block" data-act="startGame"' + ((cs.ok && !starting) ? '' : ' disabled') + '>' +
      (starting ? '⏳ 시작 중…' : ('🚀 게임 시작' + (room.gameKey ? ' · ' + BH_ROOM.GAMES[room.gameKey].name : '') + ' (' + n + '명)')) + '</button>';
    if (!cs.ok && !starting) h += '<p class="small-note center mt6">⚠️ ' + esc(cs.error) + '</p>';
  } else {
    h += '<p class="wait-note">' + (room.gameKey ? '방장이 게임을 시작하길 기다리는 중…' : '방장이 게임을 고르길 기다리는 중…') + '</p>';
  }
  h += '</section>';
  return h;
}

function lobbyGameSelectHtml(room, host, n) {
  var ui = App.ui;
  var list = BH_CATALOG.filterGames({ query: ui.q, genre: ui.genre, players: n, onlyAvail: ui.onlyAvail });
  var dirty = !!(ui.q || ui.genre !== 'all' || ui.onlyAvail);
  var h = '<section class="panel" id="lobbyGames"><div class="panel-head"><h3>게임 선택</h3><span class="sub">' +
    (host ? '방장이 고르면 모두에게 적용' : (room.gameKey ? BH_ROOM.GAMES[room.gameKey].name : '방장이 고르는 중…')) + '</span></div>';
  h += '<div class="filter-box">';
  h += '<input class="input search-input" id="gameSearch" data-chg="gameSearch" placeholder="🔍 게임 이름·장르·태그 검색 (예: 스파이, 블러핑, 6줄)" value="' + esc(ui.q) + '" autocomplete="off" maxlength="30">';
  h += '<div class="chip-row">' + genreChipsHtml('lobby', ui.genre) + '</div>';
  h += '<div class="chip-row"><button class="chip sm' + (ui.onlyAvail ? ' on' : '') + '" data-act="toggleAvail">' + (ui.onlyAvail ? '✓ ' : '') + '현재 인원(' + n + '명) 가능만 보기</button>' +
    '<span class="small-note">' + list.length + ' / ' + BH_CATALOG.GAMES.length + '종</span>' +
    (dirty ? '<button class="link-btn" data-act="resetFilter" data-scope="lobby">필터 초기화</button>' : '') + '</div>';
  h += '</div>';
  if (!list.length) {
    h += '<div class="empty-note">조건에 맞는 게임이 없어요. <button class="btn sm" data-act="resetFilter" data-scope="lobby">🔄 필터 초기화</button></div>';
  } else {
    h += '<div class="game-grid">';
    list.forEach(function (g) {
      var key = g.key, info = GAME_INFO[key], gg = BH_ROOM.GAMES[key];
      var sel = room.gameKey === key;
      var sup = n >= gg.min && n <= gg.max;
      h += '<div class="gcard' + (sel ? ' sel' : '') + (sup ? '' : ' dim') + '">' +
        (g.isNew ? '<span class="gcard-new">NEW</span>' : '') +
        '<button class="gcard-main" data-act="pickGame" data-key="' + key + '"' + (host ? '' : ' disabled style="opacity:1"') + '>' +
        (sel ? '<span class="gcard-badge">✅</span>' : '') +
        '<div class="gcard-top"><span class="gcard-emoji">' + info.emoji + '</span><span class="gcard-name">' + info.name + '</span></div>' +
        catalogMetaHtml(g) +
        '<span class="gcard-desc">' + esc(info.desc) + '</span>' +
        (sel ? '<span class="gcard-mode">' + BH_MODES.label(room.setup && room.setup.gameMode) + ' · ' + esc(BH_MODES.info(key, room.setup && room.setup.gameMode)) + '</span>' : '') +
        '<span class="gcard-info">⏱ ' + g.minutes + '분 · ' + (g.bots ? 'AI 봇 가능' : '사람끼리만') + '</span>' +
        '<span class="gcard-setup">' + (sup ? '지금 ' + n + '명 OK' : (n < gg.min ? '최소 ' + gg.min + '명 — ' + (gg.bots ? '봇/친구 필요' : '친구 필요') : '최대 ' + gg.max + '명 — 인원 줄이기')) + '</span></button></div>';
    });
    h += '</div>';
  }
  h += '</section>';
  return h;
}

function lobbyModeBoxHtml(key, mode, host, dis) {
  var M = BH_MODES;
  var h = '<div class="mode-box"><div class="mode-box-head"><b>🎚 게임 모드</b><span class="small-note">' +
    (host ? '방장이 고르면 모두에게 적용' : '방장이 고르는 모드') + '</span></div><div class="mode-btns">';
  M.MODES.forEach(function (m) {
    h += '<button class="mode-btn mode-' + m.id + (mode === m.id ? ' on' : '') + '" data-act="lSetup" data-k="gameMode" data-v="' + m.id + '"' + dis + '>' +
      '<span class="mb-name">' + m.emoji + ' ' + m.name + '</span><span class="mb-tag">' + m.tagline + '</span></button>';
  });
  h += '</div><div class="mode-sum mode-sum-' + mode + '"><span class="ms-badge">' + M.label(mode) + '</span><span class="ms-txt">' + esc(M.info(key, mode)) + '</span></div></div>';
  return h;
}
function lobbySetupHtml(room, host) {
  var st = room.setup || {}, key = room.gameKey, n = room.players.length;
  var dis = host ? '' : ' disabled';
  var mode = BH_MODES.norm(key, st.gameMode);
  var h = '<section class="panel"><div class="panel-head"><h3>세팅' + (host ? '' : ' (방장 전용)') + '</h3><span class="sub">' + GAME_INFO[key].name + '</span></div>';
  h += lobbyModeBoxHtml(key, mode, host, dis);
  if (key === 'liar') {
    h += '<div class="setup-row"><span class="small-note">라이어 수</span>' +
      '<button class="chip' + (st.liarCount === 1 ? ' on' : '') + '" data-act="lSetup" data-k="liarCount" data-v="1"' + dis + '>1명</button>' +
      '<button class="chip' + (st.liarCount === 2 ? ' on' : '') + '" data-act="lSetup" data-k="liarCount" data-v="2"' + (n < 7 ? ' disabled' : dis) + '>2명' + (n < 7 ? ' (7인↑)' : '') + '</button></div>';
    h += '<label class="switch" style="margin-bottom:8px"><input type="checkbox" data-chg="liarFool" ' + (st.foolMode ? 'checked' : '') + dis + '> 😈 바보 모드 — 라이어에게도 다른 제시어를 줘서 자기가 라이어인 줄 모르게</label>';
    h += '<div class="setup-row"><span class="small-note">주제</span>' +
      '<button class="chip' + (st.topic === 'random' ? ' on' : '') + '" data-act="lSetup" data-k="topic" data-v="random"' + dis + '>🎲 랜덤</button>' +
      BH.Liar.PACKS.map(function (p) { return '<button class="chip' + (st.topic === p.id ? ' on' : '') + '" data-act="lSetup" data-k="topic" data-v="' + p.id + '"' + dis + '>' + p.name + '</button>'; }).join('') + '</div>';
    h += '<div class="setup-row"><span class="small-note">토론 타이머</span>' +
      [120, 180, 300].map(function (sec) { return '<button class="chip' + (st.timerSec === sec ? ' on' : '') + '" data-act="lSetup" data-k="timerSec" data-v="' + sec + '"' + dis + '>' + (sec / 60) + '분</button>'; }).join('') + '</div>';
    var tname = st.topic === 'random' ? '랜덤' : ((BH.Liar.PACKS.filter(function (p) { return p.id === st.topic; })[0] || {}).name || st.topic);
    h += '<p class="small-note">세팅 요약: ' + n + '명 · 라이어 ' + st.liarCount + '명 · 주제 ' + tname + ' · ' + (st.timerSec / 60) + '분' + (st.foolMode ? ' · 바보 모드' : '') + (mode === 'classic' ? ' · 3판 2선승' : ' · 라운드 점수전') + '</p>';
  } else if (key === 'werewolf') {
    var counts = st.counts || BH.Werewolf.recommendRoles(Math.max(3, n));
    var err = BH.Werewolf.validateCounts(n, counts), tot = BH.Werewolf.totalCounts(counts);
    h += '<p class="small-note" style="margin-bottom:6px">플레이어 ' + n + '명 + 중앙 카드 3장 = ' + (n + 3) + '장. ±로 역할 수를 조절하세요.</p>';
    WW_ROLE_ORDER.forEach(function (k) {
      var R = BH.Werewolf.ROLES[k], c = counts[k] || 0;
      h += '<div class="role-step-row"><span class="rs-emoji">' + R.emoji + '</span><span class="rs-info"><span class="rs-name">' + R.name + '</span><span class="rs-desc">' + R.night + '</span></span>' +
        '<button class="rs-btn" data-act="wwStep" data-k="' + k + '" data-d="-1"' + (c <= 0 || !host ? ' disabled' : '') + ' aria-label="줄이기">−</button>' +
        '<span class="rs-count">' + c + '</span>' +
        '<button class="rs-btn plus" data-act="wwStep" data-k="' + k + '" data-d="1"' + (c >= 12 || !host ? ' disabled' : '') + ' aria-label="늘리기">+</button></div>';
    });
    h += '<div class="row between mt10"><span class="small-note" style="font-weight:800">' + (err ? '⚠️ ' + esc(err) : '✅ 카드 ' + tot + '장 — 준비 완료!') + '</span>' +
      (host ? '<button class="link-btn felt" data-act="wwRecommend">추천 세팅으로</button>' : '') + '</div>';
    h += '<div class="setup-row mt10"><span class="small-note">낮 토론 타이머</span>' +
      [180, 300].map(function (sec) { return '<button class="chip' + (st.timerSec === sec ? ' on' : '') + '" data-act="lSetup" data-k="timerSec" data-v="' + sec + '"' + dis + '>' + (sec / 60) + '분</button>'; }).join('') + '</div>';
  } else if (key === 'citadel') {
    var plan = BH.Citadel.makePlan(n, { fillBots: st.fillBots, extension: st.extension || mode === 'classic', gameMode: mode });
    h += '<div class="setup-row"><span class="small-note">목표 구역</span>' +
      [6, 7, 8].map(function (t) { return '<button class="chip' + (st.target === t ? ' on' : '') + '" data-act="cTarget" data-v="' + t + '"' + dis + '>' + t + '채' + (t === 6 ? ' (빠른)' : t === 8 ? ' (여유)' : ' (기본)') + '</button>'; }).join('') + '</div>';
    if (n < 4) h += '<label class="switch" style="margin-bottom:8px"><input type="checkbox" data-chg="cFillBots" ' + (st.fillBots ? 'checked' : '') + dis + '> 🤖 AI 봇 자동 합류 → 4인전 정식 세팅 (앞면 2/뒷면 1 제외)</label>';
    if (n === 8) h += '<label class="switch" style="margin-bottom:8px"><input type="checkbox" data-chg="cExt" ' + (st.extension ? 'checked' : '') + dis + '> ✨ 확장 역할(9 연금술사 · 10 귀족) 포함</label>';
    h += '<p class="small-note">세팅 요약: ' + plan.n + '인전' + (plan.botsAdded ? ' (' + n + '인 + 🤖 봇 ' + plan.botsAdded + '명)' : '') + ' · ' + (plan.mode === 'draft' ? (plan.useExt ? '확장 10역할' : '기본 8역할') + ' 드래프트(앞면 ' + plan.faceUp + '/뒷면 ' + plan.faceDown + ' 제외)' : '간소 규칙 — 역할 1장씩 무작위 배정') + ' · 목표 ' + st.target + '채</p>';
  } else if (key === 'spyfall') {
    h += '<div class="setup-row"><span class="small-note">스파이 수</span>' +
      '<button class="chip' + (st.spyCount === 1 ? ' on' : '') + '" data-act="lSetup" data-k="spyCount" data-v="1"' + dis + '>1명</button>' +
      '<button class="chip' + (st.spyCount === 2 ? ' on' : '') + '" data-act="lSetup" data-k="spyCount" data-v="2"' + (n < 7 ? ' disabled' : dis) + '>2명' + (n < 7 ? ' (7인↑)' : '') + '</button></div>';
    h += '<div class="setup-row"><span class="small-note">질문 타이머</span>' +
      [180, 300, 480].map(function (sec) { return '<button class="chip' + (st.timerSec === sec ? ' on' : '') + '" data-act="lSetup" data-k="timerSec" data-v="' + sec + '"' + dis + '>' + (sec / 60) + '분</button>'; }).join('') + '</div>';
    h += '<p class="small-note">세팅 요약: ' + n + '명 · 스파이 ' + (st.spyCount || 1) + '명 · 장소 ' + BH.Spyfall.PLACES.length + '곳 중 1곳 무작위 · 질문 ' + Math.round((st.timerSec || 300) / 60) + '분</p>';
  } else if (key === 'letter') {
    h += '<div class="setup-row"><span class="small-note">목표 승수</span>' +
      [2, 3, 5].map(function (t) { return '<button class="chip' + ((st.goal || 3) === t ? ' on' : '') + '" data-act="lSetup" data-k="goal" data-v="' + t + '"' + dis + '>' + t + '승' + (t === 3 ? ' (기본)' : '') + '</button>'; }).join('') + '</div>';
    h += '<p class="small-note">세팅 요약: ' + n + '명' + (n === 1 ? ' → 🤖 AI 봇 3명 자동 합류 4인전' : '') + ' · 덱 ' + (n >= 5 ? '확장 21장(0~9)' : '16장(1~8)') + ' · 목표 ' + (st.goal || 3) + '승</p>';
  } else if (key === 'liarbar') {
    h += '<p class="small-note">세팅 요약: ' + n + '명' + (n === 1 ? ' → 🤖 AI 봇 3명 자동 합류 4인전' : '') + ' · ' + (mode === 'speed' ? '손패 4장 · 최대 2장 제출 · 룰렛 4칸' : '손패 5장 · 최대 3장 제출 · 룰렛 6칸') + ' · 기준 카드 에이스/킹/퀸 + 조커(만능) · 덱 ' + (n >= 5 ? '자동 확장(' + BH.LiarBar.deckCopies(Math.max(2, n)) + '벌)' : '20장') + '</p>';
  } else if (key === 'court') {
    h += '<p class="small-note">세팅 요약: ' + n + '명' + (n === 1 ? ' → 🤖 AI 봇 3명 자동 합류 4인전' : '') + ' · ' + (mode === 'speed' ? '코인 4개 시작 · 쿠 5코인' : '코인 2개 시작 · 쿠 7코인') + ' · 영향력 카드 2장(비밀) · 15장 덱(역할당 3장) · 최후 생존 1인 우승</p>';
  } else if (key === 'sixline') {
    h += '<p class="small-note">세팅 요약: ' + n + '명' + (n === 1 ? ' → 🤖 AI 봇 3명 자동 합류 4인전' : '') + ' · 1~104 카드 ' + (mode === 'speed' ? '6장씩 · 5라운드' : '10장씩 · 10라운드') + ' · 4줄 · 최저 벌점 우승</p>';
  } else if (key === 'muffin') {
    h += '<p class="small-note">세팅 요약: ' + n + '명' + (n === 1 ? ' → 🤖 AI 봇 3명 자동 합류 4인전' : '') + ' · 손패 3장 시작 · 덱 ' + (n >= 5 ? '2벌 76장' : '1벌 38장') + ' · 행동·함정·반격 38종 · ' + (mode === 'speed' ? '7장' : '10장') + ' 선언 후 한 바퀴 버티면 우승!</p>';
  } else if (key === 'roach') {
    h += '<p class="small-note">세팅 요약: ' + n + '명' + (n === 1 ? ' → 🤖 AI 봇 3명 자동 합류 4인전' : '') + ' · 벌레 ' + (mode === 'speed' ? (n <= 2 ? '5종 40장' : '6종 48장') : (n <= 2 ? '6종 48장' : '8종 64장')) + ' · 같은 벌레 ' + (mode === 'speed' ? '3장' : '4장') + '을 앞에 모으면 패배!</p>';
  } else if (key === 'uno') {
    h += '<div class="setup-row"><span class="small-note">+2/+4 누적 스택</span>' +
      '<button class="chip' + (st.stacking !== false ? ' on' : '') + '" data-act="lSetup" data-k="stacking" data-v="1"' + dis + '>ON (기본)</button>' +
      '<button class="chip' + (st.stacking === false ? ' on' : '') + '" data-act="lSetup" data-k="stacking" data-v="0"' + dis + '>OFF</button></div>';
    h += '<p class="small-note">세팅 요약: ' + n + '명' + (n === 1 ? ' → 🤖 AI 봇 3명 자동 합류 4인전' : '') + ' · 덱 ' + (n >= 5 ? '2벌 216장' : '1벌 108장') + ' · 4색 0~9·스킵·리버스·+2·와일드·+4 · 손패 7장 · 스택 ' + (st.stacking !== false ? 'ON' : 'OFF') + '</p>';
  } else if (key === 'casino') {
    h += '<p class="small-note">세팅 요약: ' + n + '명' + (n === 1 ? ' → 🤖 AI 봇 3명 자동 합류 4인전' : '') + ' · 주사위 ' + (mode === 'speed' ? '6개 · 2라운드' : '8개 · 4라운드') + ' · 1~6번 카지노(최소 5만원 이상 지폐) · 동률 상쇄 후 최다 독식!</p>';
  } else if (key === 'code') {
    h += '<div class="setup-row"><span class="small-note">조커 타일</span>' +
      '<button class="chip' + (!st.joker ? ' on' : '') + '" data-act="lSetup" data-k="joker" data-v="0"' + dis + '>OFF (기본)</button>' +
      '<button class="chip' + (st.joker ? ' on' : '') + '" data-act="lSetup" data-k="joker" data-v="1"' + dis + '>ON</button></div>';
    h += '<p class="small-note">세팅 요약: ' + n + '명' + (n === 1 ? ' → 🤖 AI 봇 3명 자동 합류 4인전' : '') + ' · 타일 ' + (mode === 'speed' ? (n >= 4 ? '2장' : '3장') : (n >= 4 ? '3장' : '4장')) + '씩 비공개(흑 < 백 정렬) · 흑/백 0~11 ' + (st.joker ? '26장(조커 포함)' : '24장') + ' · 최후 생존 우승</p>';
  } else if (key === 'chess') {
    h += '<p class="small-note">세팅 요약: ' + n + '명' + (n === 1 ? ' → 🤖 AI 봇과 대전 (나는 백)' : '') + ' · ' + (mode === 'speed' ? '8×8 스피드 체스 · 상대 기물 5개 사냥 시 즉시 승리(체크메이트도 승리)' : '8×8 정통 체스 · 캐슬링·앙파상·승격 · 체크메이트/스테일메이트/3회 동형/50수 무승부') + '</p>';
  } else if (key === 'worldtrip') {
    var wtMr = st.maxRounds || 15;
    if (mode === 'classic') {
      h += '<p class="small-note">세팅 요약: ' + n + '명' + (n === 1 ? ' → 🤖 AI 봇 3명 자동 합류 4인전' : '') + ' · 👑 정통 40칸(11×11 외곽) · 도시 26곳(8색 그룹) · 관광지 2 · 이동수단 2(국제공항·크루즈) · 황금열쇠 6칸(22종) · 출발 자금 100만원 · 월급 20만원 · 별장→빌딩→호텔 · 무제한 파산 최후 1인 승리 (안전 캡 120라운드)</p>';
    } else {
      h += '<div class="setup-row"><span class="small-note">라운드 수</span>' +
        [12, 15, 20].map(function (t) { return '<button class="chip' + (wtMr === t ? ' on' : '') + '" data-act="lSetup" data-k="maxRounds" data-v="' + t + '"' + dis + '>' + t + '라운드' + (t === 15 ? ' (기본)' : t === 12 ? ' (빠른)' : ' (여유)') + '</button>'; }).join('') + '</div>';
      h += '<p class="small-note">세팅 요약: ' + n + '명' + (n === 1 ? ' → 🤖 AI 봇 3명 자동 합류 4인전' : '') + ' · 28칸 트랙 · 도시 18곳(6색 그룹) · 출발 자금 100만원 · 월급 20만원 · ' + wtMr + '라운드 후 총자산 1위 우승!</p>';
    }
  } else if (key === 'tilemeld') {
    h += '<p class="small-note">세팅 요약: ' + n + '명' + (n === 1 ? ' → 🤖 AI 봇 3명 자동 합류 4인전' : '') + ' · 4색 1~13 × 2 + 조커 2 = 106타일 · 손패 14장 · 그룹(같은 숫자 3~4색)/런(같은 색 연속 3장↑) · 최초 등록 ' + (mode === 'speed' ? '15점' : '30점') + '↑ · 손패 0장 우승!</p>';
  } else if (key === 'sheriff') {
    h += '<p class="small-note">세팅 요약: ' + n + '명' + (n === 1 ? ' → 🤖 AI 봇 4명 자동 합류 5인전' : '') + ' · 역할: 보안관(HP ' + (mode === 'speed' ? '4' : '5') + ')·부관·무법자·배신자(HP ' + (mode === 'speed' ? '3' : '4') + ') · 원형 거리 + 무기 사거리(기본 1~5)·조준경·야생마 · 카드 ' + BH.Sheriff.DECK_SIZE + '장</p>';
  } else if (key === 'topten') {
    h += '<p class="small-note">세팅 요약: ' + n + '명 (사람끼리 · 디코 음성 추천) · ' + (mode === 'speed' ? '⚡ 3라운드 · 실패 3회면 조기 종료 · 일상+드립 테마' : '👑 5라운드 · 전체 테마(일상+드립+상상) · 정통 점수') + ' · 캡틴을 뺀 전원에게 비밀 숫자 1~10 배분 · 🦄 유니콘/💩 똥칩</p>';
  } else if (key === 'adultpack') {
    h += '<div class="setup-row"><span class="small-note">수위</span>' +
      '<button class="chip' + ((st.spice || 'mild') === 'mild' ? ' on' : '') + '" data-act="lSetup" data-k="spice" data-v="mild"' + dis + '>🍼 순한맛</button>' +
      '<button class="chip' + (st.spice === 'spicy' ? ' on' : '') + '" data-act="lSetup" data-k="spice" data-v="spicy"' + dis + '>🌶️ 매운맛 19+</button></div>';
    if (mode === 'speed') {
      h += '<div class="setup-row"><span class="small-note">미니게임</span>' +
        BH.AdultPack.MODES.map(function (m) { return '<button class="chip' + (!st.cat && (st.mini || 'balance') === m.id ? ' on' : '') + '" data-act="lSetup" data-k="mini" data-v="' + m.id + '"' + dis + '>' + m.emoji + ' ' + m.name + '</button>'; }).join('') + '</div>';
    }
    h += '<div class="setup-row"><span class="small-note">v2 카테고리</span>' +
      '<button class="chip' + (!st.cat ? ' on' : '') + '" data-act="lSetup" data-k="cat" data-v="none"' + dis + '>기본 ' + (mode === 'speed' ? '미니게임' : '4종 셔플') + '</button>' +
      (BH.AdultPack.CATS || []).map(function (c) { return '<button class="chip' + (st.cat === c.id ? ' on' : '') + '" data-act="lSetup" data-k="cat" data-v="' + c.id + '"' + dis + '>' + c.emoji + ' ' + c.name + '</button>'; }).join('') + '</div>';
    var catName = st.cat && BH.AdultPack.catOf ? (BH.AdultPack.catOf(st.cat).emoji + ' ' + BH.AdultPack.catOf(st.cat).name) : '';
    h += '<p class="small-note">세팅 요약: ' + n + '명 (사람끼리 · 술자리 파티) · ' + ((st.spice || 'mild') === 'spicy' ? '🌶️ 매운맛 19+ (성인 전용)' : '🍼 순한맛') + ' · ' +
      (st.cat ? catName + ' 카테고리로 ' + (mode === 'speed' ? 10 : 20) + '라운드' : (mode === 'speed' ? '10라운드 · ' + BH.AdultPack.MINI_LABEL[st.mini || 'balance'] + ' 한 가지 · 공개 지목' : '20라운드 · 4종 미니게임 셔플 · 비밀 지목 · 점수/벌칙 누적')) + ' · 게임 중에도 방장이 카테고리 칩으로 전환 가능</p>';
  } else if (key === 'dictator') {
    h += '<p class="small-note">세팅 요약: ' + n + '명' + (n < 5 ? ' · ⚠️ 최소 5명 — 🤖 AI 봇을 채워 주세요' : '') + ' · 개혁파 vs 수구파 vs 비밀 수장(의장 후보) · ' + (mode === 'speed' ? '⚡ 개혁 4 / 수구 5 승리 · 거부권은 수구 3장부터' : '👑 개혁 5 / 수구 6 승리 · 수구 3장 이후 비밀 수장 총리 당선 시 즉시 승리 · 거부권은 수구 5장부터') + '</p>';
  } else if (key === 'sheriffbag') {
    h += '<p class="small-note">세팅 요약: ' + n + '명' + (n < 3 ? ' → 🤖 AI 봇 자동 합류 3인전' : '') + ' · ' + (mode === 'speed' ? '인당 1회 보안관 (총 ' + n + '라운드) · 킹/퀸 보너스 없음' : '인당 2회 보안관 (총 ' + (n * 2) + '라운드) · 품목별 킹/퀸 +5닢') + ' · 시작 20닢 · 합법 4종(사과·치즈·빵·닭) + 밀수품 4종(석궁·후추·비단·금화)</p>';
  } else if (key === 'boomcat') {
    h += '<p class="small-note">세팅 요약: ' + n + '명' + (n === 1 ? ' → 🤖 AI 봇 3명 자동 합류 4인전' : '') + ' · ' + (mode === 'speed' ? '⚡ 소형 덱: 폭탄 1장 · 간식 1장 · 손패 2장' : '👑 정통 풀 덱: 폭탄 ' + (n - 1) + '장 · 간식 ' + (n + 1) + '장 · 손패 5장+간식 1장') + ' · 할퀴기·건너뛰기·미래보기·셔플·부탁·아니야!·고양이 콤보</p>';
  } else if (key === 'robo77') {
    h += '<p class="small-note">세팅 요약: ' + n + '명' + (n === 1 ? ' → 🤖 AI 봇 3명 자동 합류 4인전' : '') + ' · ' + (mode === 'speed' ? '⚡ 목숨 1개(서든데스)' : '👑 목숨 3개 · ⭐ 11·22·33·44·55·66 보너스') + ' · 손패 5장 · 합계 77 초과 시 목숨 -1 · +2~+10·0·−10·×2·방향 전환·한 번에 2장</p>';
  } else if (key === 'janggi') {
    h += '<p class="small-note">세팅 요약: 2인 대전 (' + esc(room.players[0] ? room.players[0].name : 'P1') + ' 초 vs ' + esc(room.players[1] ? room.players[1].name : 'P2') + ' 한) · ' + (mode === 'speed' ? '⚡ 30수 제한 또는 기물 점수 15점 우세 조기 판정' : '👑 정통 — 외통·빅장 금지·항복 · 300수 안전 캡') + ' · 9×10 기본 포진(차·마·상·사·궁·포·졸/병) · AI 봇 대전 가능</p>';
  } else if (key === 'baduk') {
    if (mode === 'classic') {
      h += '<div class="setup-row"><span class="small-note">판 크기</span>' +
        [13, 19].map(function (bs) { return '<button class="chip' + ((st.boardSize || 13) === bs ? ' on' : '') + '" data-act="lSetup" data-k="boardSize" data-v="' + bs + '"' + dis + '>' + bs + '×' + bs + (bs === 13 ? ' (기본)' : ' (대국)') + '</button>'; }).join('') + '</div>';
    }
    h += '<p class="small-note">세팅 요약: 2인 대전 (흑 vs 백) · ' + (mode === 'speed' ? '⚡ 9×9 빠른 대국' : '👑 ' + (st.boardSize || 13) + '×' + (st.boardSize || 13) + ' 정통') + ' · 교차점 착수·활로 0 따내기·자충수/단패 금지·패스 2회 종료 · 중국식 면적 계산 + 백 덤 6.5집 · AI 봇 대전 가능</p>';
  } else if (key === 'shogi') {
    h += '<p class="small-note">세팅 요약: 2인 대전 (선수 vs 후수) · ' + (mode === 'speed' ? '⚡ 5×5 미니 쇼기(왕·비·각·금·은·보 3)' : '👑 9×9 정통 쇼기(왕·비·각·금·은·계·향·보 9)') + ' · 상대 진영에서 자동 승격(성말)·잡은 말 손패 드롭·2보 금지·체크메이트 · AI 봇 대전 가능</p>';
  } else if (key === 'skull') {
    h += '<p class="small-note">세팅 요약: ' + n + '명' + (n < 3 ? ' · ⚠️ 최소 3명 — AI 봇을 채워 주세요' : '') + ' · ' + (mode === 'speed' ? '⚡ 1승 선취' : '👑 2승 선취') + ' · 각자 꽃 3 + 해골 1 · 2차례 깔기 → 입찰/패스 → 본인 스택 먼저 뒤집기 · 해골 나오면 1장 무작위 폐기</p>';
  } else if (key === 'nothanks') {
    h += '<p class="small-note">세팅 요약: ' + n + '명' + (n < 3 ? ' · ⚠️ 최소 3명 — AI 봇을 채워 주세요' : '') + ' · ' + (mode === 'speed' ? '⚡ 카드 18장(15장 제외) · 시작 칩 8개' : '👑 카드 24장(9장 제외) · 시작 칩 11개') + ' · 3~35 카드 · 거절(칩 1개)/받기 · 연속 숫자 최소만 점수 − 남은 칩 · 최저점 승리</p>';
  } else if (key === 'holdem') {
    h += '<p class="small-note">세팅 요약: ' + n + '명' + (n < 2 ? ' · ⚠️ 최소 2명 — AI 봇을 채워 주세요' : '') + ' · ' + (mode === 'speed' ? '⚡ 가상 칩 500 · 최대 30핸드 · 블라인드 4핸드마다 2배' : '👑 가상 칩 1,500 · 최대 60핸드 · 블라인드 8핸드마다 2배') + ' · 블라인드 10/20 · 폴드·체크·콜·레이즈·올인 · 사이드 팟 정산 · 가상 칩 전용(현금 없음)</p>';
  } else if (key === 'avalon') {
    h += '<p class="small-note">세팅 요약: ' + n + '명' + (n < 5 ? ' · ⚠️ 최소 5명 — AI 봇을 채워 주세요' : '') + ' · ' + (mode === 'speed' ? '⚡ 기본 레지스탕스 룰(특수 역할·암살 없음)' : '👑 멀린·퍼시벌·모르가나·암살자 + 암살 페이즈') + ' · 악역 ' + (n >= 10 ? 4 : (n >= 7 ? 3 : 2)) + '명 · 퀘스트 3승 선취 · 5연속 부결 시 악 승리</p>';
  } else if (key === 'mafia') {
    h += '<p class="small-note">세팅 요약: ' + n + '명' + (n < 4 ? ' · ⚠️ 최소 4명 — AI 봇을 채워 주세요' : '') + ' · 마피아 ' + (n >= 9 ? 3 : (n >= 6 ? 2 : 1)) + '명 · ' + (mode === 'speed' ? '⚡ 30초 토론 · 간편 밤(마피아 공격 + 경찰 조사) · 유언 없음' : '👑 의사·경찰 풀 · 마피아→의사→경찰 · 처형 후 유언 · 60초 토론') + ' · 낮 투표로 처형</p>';
  } else if (key === 'insider') {
    h += '<p class="small-note">세팅 요약: ' + n + '명 (사람끼리 · 4~8인) · ' + (mode === 'speed' ? '⚡ 1라운드 · 질문 2분' : '👑 3라운드 점수제 · 질문 3분') + ' · 마스터·인사이더만 제시어 확인 → 질문·정답 맞히기 → 인사이더 지목</p>';
  } else if (key === 'themind') {
    h += '<p class="small-note">세팅 요약: ' + n + '명 (사람끼리 협동 · 2~4인) · ' + (mode === 'speed' ? '목표 레벨 5' : '목표 레벨 10') + ' · 목숨 = 인원수 · 수리검 1 · 1~100 숫자 카드 낮은 순서대로 무언 제출</p>';
  } else if (key === 'wordpack') {
    var wpSub = (window.BH_G78 && BH_G78.subModes()) || [];
    h += '<div class="setup-row"><span class="small-note">말놀이 모드</span>' +
      '<button class="chip' + ((st.subMode || 'random') === 'random' ? ' on' : '') + '" data-act="lSetup" data-k="subMode" data-v="random"' + dis + '>🎲 랜덤(매 라운드)</button>' +
      wpSub.map(function (sm) { return '<button class="chip' + (st.subMode === sm.id ? ' on' : '') + '" data-act="lSetup" data-k="subMode" data-v="' + sm.id + '"' + dis + '>' + sm.emoji + ' ' + esc(sm.name) + '</button>'; }).join('') + '</div>';
    h += '<p class="small-note">세팅 요약: ' + n + '명 (1~10인) · ' + (mode === 'speed' ? '⚡ 5라운드 · 힌트/패스 없이 빠른 승부' : '👑 10라운드 · 힌트(힌트당 −25점)/패스 가능') + ' · 20모드 698문항 + 끝말잇기 사전 689낱말 · 정답 100점 + 연속 보너스 · 봇 가능</p>';
  } else if (window.BH_PLUGIN_ADAPTER && BH_PLUGIN_ADAPTER.has(key)) {
    var pgInfo = GAME_INFO[key] || {};
    var pgG = BH_ROOM.GAMES[key] || {};
    h += '<p class="small-note">세팅 요약: ' + n + '명' + (n < pgG.min ? ' · ⚠️ 최소 ' + pgG.min + '명 — 🤖 AI 봇을 채워 주세요' : '') + ' · ' + (mode === 'speed' ? '⚡ 스피드전' : '👑 클래식') + ' · ' + esc(pgInfo.desc || '') + '</p>';
  } else if (key === 'yacht') {
    h += '<p class="small-note">세팅 요약: ' + n + '명 순차 진행 · 5주사위 × 최대 3굴림 · 12라운드 · 상단 63점↑ 보너스 +35' + (mode === 'classic' ? ' · 정통 점수표(풀하우스 25·S 30·L 40·추가 야추 +100)' : '') + '</p>';
  } else if (key === 'gems') {
    var tk = BH.Gems.tokenCountFor(n);
    h += '<p class="small-note">세팅 요약: ' + n + '인 · 보석 색당 ' + tk + '개 · 황금 5 · 귀족 ' + (mode === 'classic' ? 5 : (n + 1)) + '장 · ' + (mode === 'classic' ? '18점' : '15점') + ' 도달 라운드 종료</p>';
  } else if (key === 'gomoku' || key === 'othello') {
    h += '<p class="small-note">세팅 요약: ' + n + '인 대전 (흑 ' + esc(room.players[0] ? room.players[0].name : 'P1') + ' vs 백 ' + esc(room.players[1] ? room.players[1].name : 'P2') + ') · ' + (key === 'gomoku' ? (mode === 'classic' ? '19×19 정통 바둑판 · 5목(장목 포함) · 무르기 없음' : '15×15 · 5목 · 무르기 1회') : (mode === 'classic' ? '정통 8×8 · 빈칸 승자 귀속 · 힌트 없음' : '8×8 · 합법수 힌트 · 빈칸 비례 점수')) + '</p>';
  }
  h += '</section>';
  return h;
}

/* =====================================================================
   GAME VIEW — shared shell + dispatcher
   ===================================================================== */
function viewGame() {
  var room = App.room, gk = room.gameKey, st = room.state;
  var seat = BH_ROOM.seatOfPlayer(room, App.me.id);
  var ps = BH.projectForPlayer(gk, st, seat);
  var host = BH_ROOM.isHost(room, App.me.id);
  var info = GAME_INFO[gk];
  var gm = BH_MODES.norm(gk, (st && (st.gameMode || st.mode)) || (room.setup && room.setup.gameMode));
  var h = '<div class="gv-head"><div class="gv-title">' + info.emoji + ' ' + info.name + ' <span class="room-mini">방 ' + esc(room.code) + '</span></div>' +
    (host ? '<button class="btn ghost sm" data-act="restartAsk">새 게임</button>' : '') + '</div>' +
    '<div class="gv-mode-line mode-line-' + gm + '"><span class="gv-mode-badge mode-' + gm + '">' + BH_MODES.label(gm) + '</span><span class="gv-mode-txt">' + esc(BH_MODES.info(gk, gm)) + '</span></div>';
  if (App.ui.confirmRestart && host) {
    h += '<div class="confirm-bar"><span>지금 판을 끝내고 모두 대기실로 돌아갈까요?</span><span class="row"><button class="btn sm amber" data-act="restartYes">대기실로</button><button class="btn sm" data-act="restartNo">취소</button></span></div>';
  }
  var views = { gomoku: viewGomoku, othello: viewOthello, yacht: viewYacht, gems: viewGems, liar: viewLiar, werewolf: viewWerewolf, citadel: viewCitadel,
    spyfall: viewSpyfall, liarbar: viewLiarBar, court: viewCourt, letter: viewLetter, sixline: viewSixline, muffin: viewMuffin,
    roach: viewRoach, uno: viewUno, casino: viewCasino, code: viewCode, chess: viewChess,
    worldtrip: viewWorldTrip, tilemeld: viewTileMeld, sheriff: viewSheriff,
    topten: viewTopTen, adultpack: viewAdult, dictator: viewDictator,
    sheriffbag: viewSheriffBag, boomcat: viewBoomCat, robo77: viewRobo,
    janggi: viewJanggi, baduk: viewBaduk, shogi: viewShogi, skull: viewSkull, nothanks: viewNoThanks,
    holdem: viewHoldem, avalon: viewAvalon, mafia: viewMafia, insider: viewInsider, themind: viewTheMind, wordpack: viewWordpack } ;
  if (views[gk]) h += views[gk](room, ps, seat);
  else if (window.BH_PLUGIN_VIEW && BH_PLUGIN_VIEW.has(gk)) {
    /* 뷰에는 projectForPlayer 마스킹 사본만 담은 방을 건네고(room.state = ps),
       액션 검증·종료 판정에 필요한 전체 상태는 4번째 인자로 따로 넘긴다 — 전체 state 가 화면 쪽으로 새지 않게 */
    var viewRoom = room;
    if (ps && typeof ps === 'object') {
      viewRoom = {};
      for (var vrk in room) if (Object.prototype.hasOwnProperty.call(room, vrk)) viewRoom[vrk] = room[vrk];
      viewRoom.state = ps;
    }
    h += BH_PLUGIN_VIEW.render(viewRoom, ps, seat, st);
  }
  else h += '<div class="screen-note">이 게임의 화면을 준비 중이에요.</div>';
  return h;
}
function pillsHtml(room, activeSeat, extraFor) {
  var out = '<div class="player-pills">';
  for (var i = 0; i < room.seatCount; i++) {
    var left = room.players[i] && room.players[i].left;
    out += '<span class="ppill' + (i === activeSeat ? ' on' : '') + '">' + pdot(i) + esc(room.seatNames[i] || ('P' + (i + 1))) +
      (room.seatBots[i] ? ' 🤖' : '') + (i === App.mySeat() ? ' <b>(나)</b>' : '') + (left ? ' (나감)' : '') +
      (extraFor ? extraFor(i) : '') + '</span>';
  }
  return out + '</div>';
}
App.mySeat = function () {
  if (!App.room || !App.me) return -1;
  return BH_ROOM.seatOfPlayer(App.room, App.me.id);
};
function hostTag(room, html) { return BH_ROOM.isHost(room, App.me.id) ? html : ''; }

/* ---------------- 1. 오목 ---------------- */
function viewGomoku(room, s, seat) {
  var nm = function (side) { return room.seatNames[side - 1] || ('플레이어' + side); };
  var mySide = seat + 1;
  var myTurn = !s.over && s.turn === mySide;
  var h = '';
  var status;
  if (s.over) status = s.winner ? '🏆 ' + esc(nm(s.winner)) + ' 승리!' : '무승부!';
  else if (myTurn) status = '👉 내 차례 (' + esc(nm(mySide)) + ')';
  else status = '차례: ' + esc(nm(s.turn)) + (room.seatBots[s.turn - 1] ? ' 🤖 생각 중…' : '');
  h += pillsHtml(room, s.over ? -1 : s.turn - 1);
  h += '<div class="turn-bar"><span class="stone-dot"></span><span class="grow">' + status + '</span><span class="sub">' + (s.size || 15) + '×' + (s.size || 15) + ' · 무르기 ' + s.undoLeft + '회</span></div>';

  var GS = s.size || 15;
  var svg = '<svg viewBox="-0.7 -0.7 ' + (GS + 1.4) + ' ' + (GS + 1.4) + '" role="img" aria-label="오목 판">';
  svg += '<defs><radialGradient id="gb" cx="35%" cy="30%" r="75%"><stop offset="0%" stop-color="#6d6d6d"/><stop offset="100%" stop-color="#050505"/></radialGradient>' +
    '<radialGradient id="gw" cx="35%" cy="30%" r="75%"><stop offset="0%" stop-color="#ffffff"/><stop offset="100%" stop-color="#c9c1ae"/></radialGradient></defs>';
  var gStar = GS === 19 ? [[3, 3], [3, 9], [3, 15], [9, 3], [9, 9], [9, 15], [15, 3], [15, 9], [15, 15]] : [[3, 3], [3, 11], [11, 3], [11, 11], [7, 7]];
  for (var i = 0; i < GS; i++) {
    svg += '<line x1="0" y1="' + i + '" x2="' + (GS - 1) + '" y2="' + i + '" stroke="#5a3a1a" stroke-width="0.045"/>';
    svg += '<line x1="' + i + '" y1="0" x2="' + i + '" y2="' + (GS - 1) + '" stroke="#5a3a1a" stroke-width="0.045"/>';
  }
  gStar.forEach(function (p) { svg += '<circle cx="' + p[1] + '" cy="' + p[0] + '" r="0.13" fill="#5a3a1a"/>'; });
  var winSet = {};
  (s.winLine || []).forEach(function (rc) { winSet[rc[0] * GS + rc[1]] = 1; });
  var last = s.last;
  for (var r = 0; r < GS; r++) {
    for (var c = 0; c < GS; c++) {
      var v = s.board[r * GS + c];
      if (v) {
        svg += '<circle cx="' + c + '" cy="' + r + '" r="0.42" fill="url(#' + (v === 1 ? 'gb' : 'gw') + ')"' + (winSet[r * GS + c] ? ' stroke="#F2B544" stroke-width="0.09"' : '') + '/>';
        if (last && last.r === r && last.c === c) svg += '<circle cx="' + c + '" cy="' + r + '" r="0.11" fill="' + (v === 1 ? '#F2B544' : '#A93226') + '"/>';
      } else if (myTurn) {
        svg += '<rect class="hit" x="' + (c - 0.5) + '" y="' + (r - 0.5) + '" width="1" height="1" fill="transparent" data-act="gPlace" data-r="' + r + '" data-c="' + c + '"/>';
      }
    }
  }
  svg += '</svg>';
  h += '<div class="gomoku-wrap"><div class="gomoku-board">' + svg + '</div></div>';
  var canUndo = !s.over && s.undoLeft > 0 && s.moves.length > 0 && s.moves[s.moves.length - 1].p === mySide;
  h += '<div class="row center mt10"><button class="btn" data-act="undo"' + (canUndo ? '' : ' disabled') + '>↩ 무르기 (' + s.undoLeft + '회)</button></div>';
  if (s.over) {
    h += '<div class="banner amber mt10">' + (s.winner ? '🏆 ' + esc(nm(s.winner)) + ' 승리!' : '판이 가득 찼어요. 무승부!') + '</div>' +
      hostTag(room, '<div class="row center mt10"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button></div>');
  } else if (!myTurn && !room.seatBots[s.turn - 1]) {
    h += '<p class="felt-note center mt6">' + esc(nm(s.turn)) + ' 님 차례를 기다리는 중…</p>';
  }
  return h;
}

/* ---------------- 2. 오셀로 ---------------- */
function viewOthello(room, s, seat) {
  var nm = function (side) { return room.seatNames[side - 1] || ('플레이어' + side); };
  var mySide = seat + 1;
  var myTurn = !s.over && s.turn === mySide;
  var ct = BH.Othello.counts(s.board);
  var legal = s.over ? [] : BH.Othello.legalMoves(s.board, s.turn);
  var legalSet = {};
  legal.forEach(function (m) { legalSet[m.r * 8 + m.c] = 1; });
  var oCx = s.gameMode === 'classic';
  var hint = !oCx && App.ui.othHint;
  var flipSet = {};
  (s.lastFlips || []).forEach(function (i) { flipSet[i] = 1; });
  var h = pillsHtml(room, s.over ? -1 : s.turn - 1);
  var status;
  if (s.over) {
    var fs = s.finalScore || {};
    var sc1 = s.gameMode === 'classic' && fs[1] != null ? fs[1] : ct[1];
    var sc2 = s.gameMode === 'classic' && fs[2] != null ? fs[2] : ct[2];
    status = s.winner ? '🏆 ' + esc(nm(s.winner)) + ' 승리! (' + sc1 + ' : ' + sc2 + ')' : '무승부! (' + sc1 + ' : ' + sc2 + ')';
  }
  else if (myTurn) status = '👉 내 차례 (' + esc(nm(mySide)) + ')';
  else status = '차례: ' + esc(nm(s.turn)) + (room.seatBots[s.turn - 1] ? ' 🤖 생각 중…' : '');
  h += '<div class="turn-bar"><span class="oth-count"><span class="mini-stone b"></span>' + ct[1] + '</span>' +
    '<span class="oth-count"><span class="mini-stone w"></span>' + ct[2] + '</span>' +
    '<span class="grow">' + status + '</span>' +
    (oCx ? '<span class="small-note">👑 정통: 힌트 없음</span>' : '<button class="chip' + (hint ? ' on' : '') + '" data-act="othHint">힌트 ' + (hint ? 'ON' : 'OFF') + '</button>') + '</div>';
  if (s.pass && !s.over) h += '<div class="banner dark">⏭ ' + esc(nm(s.pass)) + ' 둘 곳이 없어 자동 패스 — ' + esc(nm(s.turn)) + '가 한 번 더 둡니다.</div>';
  h += '<div class="oth-wrap"><div class="oth-board">';
  for (var r = 0; r < 8; r++) {
    for (var c = 0; c < 8; c++) {
      var i = r * 8 + c, v = s.board[i], inner = '';
      if (v) {
        var cls = 'oth-stone ' + (v === 1 ? 'b' : 'w');
        if (flipSet[i]) cls += ' flip';
        if (s.lastMove && s.lastMove.r === r && s.lastMove.c === c) cls += ' last';
        inner = '<span class="' + cls + '"></span>';
      } else if (hint && legalSet[i] && myTurn) inner = '<span class="oth-hint"></span>';
      var canClick = myTurn && !!legalSet[i];
      h += '<button class="oth-cell" data-act="oPlace" data-r="' + r + '" data-c="' + c + '"' + (canClick ? '' : ' disabled style="opacity:1"') + ' aria-label="' + r + ',' + c + '">' + inner + '</button>';
    }
  }
  h += '</div></div>';
  if (s.over) {
    h += '<div class="banner amber mt10">' + status + '</div>' + hostTag(room, '<div class="row center mt10"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button></div>');
  } else if (!myTurn && !room.seatBots[s.turn - 1]) {
    h += '<p class="felt-note center mt6">' + esc(nm(s.turn)) + ' 님 차례를 기다리는 중…</p>';
  }
  return h;
}

/* ---------------- 3. 야추 주사위 ---------------- */
function viewYacht(room, s, seat) {
  var names = room.seatNames, bots = room.seatBots;
  var cur = s.turn;
  var yc = s.gameMode === 'classic';
  var yCat = function (id) { for (var yi = 0; yi < BH.Yacht.CATS.length; yi++) if (BH.Yacht.CATS[yi].id === id) return BH.Yacht.CATS[yi]; return null; };
  var tot = s.scores.map(function (sc, pi) { return BH.Yacht.totals(sc, s.yachtBonus ? s.yachtBonus[pi] : 0); });
  var myTurn = !s.over && cur === seat && !bots[cur];
  var h = '<div class="turn-bar"><span class="grow">' + (s.over ? '🏁 게임 종료' : '라운드 ' + s.round + '/12 · ' + esc(names[cur]) + (bots[cur] ? ' 🤖 생각 중…' : ' 차례')) + '</span><span class="sub">' + s.n + '명</span></div>';
  h += '<div class="player-pills">';
  for (var p = 0; p < s.n; p++) {
    h += '<span class="ppill' + (p === cur && !s.over ? ' on' : '') + '">' + pdot(p) + esc(names[p]) + (p === seat ? ' <b>(나)</b>' : '') + ' <b>' + tot[p].total + '</b></span>';
  }
  h += '</div>';
  if (!s.over) {
    h += '<div class="dice-row">';
    for (var d = 0; d < 5; d++) {
      var val = s.rollsUsed > 0 ? s.dice[d] : null;
      var held = s.holds[d] && s.rollsUsed > 0 && s.rollsUsed < 3;
      h += '<button style="border:none;background:none;padding:0;min-height:0" data-act="yHold" data-i="' + d + '"' + (myTurn && s.rollsUsed >= 1 && s.rollsUsed < 3 ? '' : ' disabled') + ' aria-label="주사위 ' + (d + 1) + '">' +
        dieHtml(val, { cls: held ? 'held' : '', tag: held ? '고정' : '' }) + '</button>';
    }
    h += '</div>';
    h += '<div class="row center"><button class="btn amber big" data-act="yRoll"' + (myTurn && s.rollsUsed < 3 ? '' : ' disabled') + '>🎲 굴리기 (' + (3 - s.rollsUsed) + '번 남음)</button></div>';
    h += '<p class="felt-note center mt6">' + (myTurn
      ? (s.rollsUsed === 0 ? '주사위를 굴려 턴을 시작하세요.' : s.rollsUsed < 3 ? '고정할 주사위를 누른 뒤 다시 굴리거나, 아래 점수 칸을 고르세요.' : '마지막 굴림! 아래에서 점수 칸을 고르세요.')
      : esc(names[cur]) + (bots[cur] ? ' 봇이 굴리는 중…' : ' 님이 굴리는 중…')) + '</p>';
  }
  var sc = s.scores[cur] || new Array(12).fill(null);
  var t = BH.Yacht.totals(sc, s.yachtBonus ? s.yachtBonus[cur] : 0);
  h += '<div class="panel"><div class="panel-head"><h3>' + (s.over ? '최종 점수' : esc(names[cur]) + ' 점수표') + '</h3><span class="sub">상단 ' + t.upper + ' · 하단 ' + t.lower + (t.extra ? ' · 추가 야추 +' + t.extra : '') + ' · 합계 ' + t.total + '</span></div><div class="yacht-table">';
  for (var i = 0; i < 12; i++) {
    if (i === 6) h += '<div class="ybonus"><span>상단 보너스 (63점↑)</span><span class="' + (t.bonus ? 'on' : '') + '">' + (t.bonus ? '+35 달성! 🎉' : ((63 - t.upper) > 0 ? (63 - t.upper) + '점 남음' : '0점')) + '</span></div>';
    var cat = BH.Yacht.CATS[i], filled = sc[i] !== null;
    var preview = (!filled && s.rollsUsed > 0) ? BH.Yacht.scoreCat(s.dice, cat.id, s.gameMode) : null;
    var canPick = myTurn && !filled && s.rollsUsed > 0;
    h += '<button class="ycell ' + (filled ? 'filled' : 'open') + '" data-act="yScore" data-cat="' + cat.id + '"' + (canPick ? '' : ' disabled') + '>' +
      '<span class="yl"><span class="yname">' + cat.name + '</span><span class="yval' + (preview != null ? ' pre' : '') + '">' + (filled ? sc[i] : (preview != null ? '→ ' + preview : '–')) + '</span></span>' +
      '<span class="yhint">' + (yc ? ({ fullHouse: '3개+2개 → 25', smallStraight: '연속 4개 → 30', largeStraight: '연속 5개 → 40', yacht: '같은 눈 5개 → 50 (+추가 +100)' }[cat.id] || cat.hint) : cat.hint) + '</span></button>';
  }
  h += '</div>';
  if (s.over) {
    var rows = names.map(function (nm, idx) { return { idx: idx, name: nm, t: tot[idx] }; });
    rows.sort(function (a, b) { return b.t.total - a.t.total; });
    h += '<table class="res-table mt10"><tr><th>순위</th><th>이름</th><th class="num">상단</th><th class="num">보너스</th><th class="num">하단</th><th class="num">총점</th></tr>';
    rows.forEach(function (r, k) {
      var win = s.winners.indexOf(r.idx) >= 0;
      h += '<tr class="' + (win ? 'win' : '') + '"><td>' + (win ? '🏆' : (k + 1)) + '</td><td>' + pdot(r.idx) + ' ' + esc(r.name) + '</td>' +
        '<td class="num">' + r.t.upper + '</td><td class="num">' + r.t.bonus + '</td><td class="num">' + r.t.lower + '</td><td class="num"><b>' + r.t.total + '</b></td></tr>';
    });
    h += '</table><p class="small-note center mt6">🏆 우승: ' + s.winners.map(function (w) { return esc(names[w]); }).join(', ') + '</p>';
    h += hostTag(room, '<div class="row center mt10"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button></div>');
  }
  h += '</div>';
  return h;
}

/* ---------------- 4. 보석 상인 ---------------- */
function gemsCardHtml(card, ctx) {
  var p = ctx.p, bon = ctx.bonuses, costHtml = '';
  for (var c = 0; c < 5; c++) {
    if (!card.cost[c]) continue;
    var covered = bon[c] >= card.cost[c];
    var short = !covered && (card.cost[c] - bon[c] - p.tokens[c] > 0);
    costHtml += '<span class="costitem' + (covered ? ' covered' : '') + (short ? ' short' : '') + '">' + gemHtml(c) + card.cost[c] + '</span>';
  }
  return '<button class="gemcard' + (ctx.sel ? ' sel' : '') + '" data-act="gCard" data-src="' + ctx.mode + '" data-lv="' + (ctx.level || '') + '" data-id="' + card.id + '"' + (ctx.disabled ? ' disabled' : '') + ' aria-label="보너스 ' + BH.Gems.COLORS[card.bonus].name + ' 카드">' +
    '<span class="gc-top"><span class="gem" style="background:' + BH.Gems.COLORS[card.bonus].hex + '"></span><span class="gc-pts">' + (card.pts ? card.pts + '점' : '') + '</span></span>' +
    '<span class="gc-name">' + BH.Gems.COLORS[card.bonus].name + ' 보너스</span><span class="gc-cost">' + costHtml + '</span></button>';
}
function gemsFindSel(s, sel) {
  if (!sel) return null;
  var p = s.players[s.turn];
  if (sel.src === 'face') {
    var c = (s.face[sel.lv] || []).find(function (x) { return x.id === sel.id; });
    if (c) return { card: c, src: { type: 'face', level: sel.lv, cardId: c.id }, mode: 'face' };
  } else if (sel.src === 'reserved') {
    var c2 = (p.reserved || []).find(function (x) { return x.id === sel.id; });
    if (c2) return { card: c2, src: { type: 'reserved', cardId: c2.id }, mode: 'reserved' };
  }
  return null;
}
function viewGems(room, s, seat) {
  var cur = s.turn, p = s.players[cur], mine = cur === seat && !room.seatBots[cur];
  var bon = BH.Gems.bonuses(p);
  var h = '<div class="turn-bar"><span class="grow">라운드 ' + s.round + ' · ' + esc(p.name) + (room.seatBots[cur] ? ' 🤖 생각 중…' : (mine ? ' — 내 차례' : ' 차례')) + '</span><span class="sub">🎯 15점 → 라운드 종료</span></div>';
  if (s.lastRound && !s.over) h += '<div class="banner ruby">🔥 최종 라운드! ' + esc(s.names[s.lastTrigger]) + ' 님이 15점에 도달 — 남은 사람이 마치면 우승자를 가립니다.</div>';
  h += '<div class="player-pills">';
  for (var i = 0; i < s.n; i++) {
    var q = s.players[i];
    h += '<span class="ppill' + (i === cur && !s.over ? ' on' : '') + '">' + pdot(i) + esc(q.name) + (i === seat ? ' <b>(나)</b>' : '') + ' <b>' + q.points + '점</b>' + (q.gold ? ' · 🪙' + q.gold : '') + '</span>';
  }
  h += '</div>';
  if (s.over) {
    var rank = s.players.map(function (q2, idx) { return { idx: idx, p: q2 }; });
    rank.sort(function (a, b) { return b.p.points - a.p.points || a.p.cards.length - b.p.cards.length; });
    h += '<div class="result-box"><h3>🏆 우승: ' + s.winners.map(function (w) { return esc(s.players[w].name); }).join(', ') + '</h3>' +
      '<table class="res-table"><tr><th>순위</th><th>이름</th><th class="num">점수</th><th class="num">카드</th><th class="num">귀족</th></tr>';
    rank.forEach(function (r, k) {
      var win = s.winners.indexOf(r.idx) >= 0;
      h += '<tr class="' + (win ? 'win' : '') + '"><td>' + (win ? '🏆' : (k + 1)) + '</td><td>' + pdot(r.idx) + ' ' + esc(r.p.name) + '</td>' +
        '<td class="num"><b>' + r.p.points + '</b></td><td class="num">' + r.p.cards.length + '</td><td class="num">' + r.p.nobles.length + '</td></tr>';
    });
    h += '</table></div>';
  }
  // wallet of current player (public: tokens / gold / bought cards; reserved only for owner)
  var resCount = s.reservedCounts ? s.reservedCounts[cur] : (p.reserved ? p.reserved.length : 0);
  h += '<div class="panel"><div class="panel-head"><h3>' + esc(p.name) + '의 지갑' + (mine ? ' (나)' : '') + '</h3><span class="sub">카드 ' + p.cards.length + ' · 예약 ' + resCount + '/3 · 👑 귀족 ' + p.nobles.length + '</span></div><div class="wallet-row">';
  for (var c = 0; c < 5; c++) h += '<span class="wchip">' + gemHtml(c) + p.tokens[c] + '</span>';
  h += '<span class="wchip"><i class="gem gold"></i>' + p.gold + '</span><span class="small-note">할인</span>';
  for (var c2 = 0; c2 < 5; c2++) h += '<span class="wchip" style="opacity:' + (bon[c2] ? 1 : .4) + '">' + gemHtml(c2) + '×' + bon[c2] + '</span>';
  h += '</div>';
  if (mine && p.reserved && p.reserved.length) {
    h += '<div class="small-note mt10" style="font-weight:800">예약한 카드 (탭해서 구매)</div><div class="gcards-row" style="grid-template-columns:repeat(4,minmax(0,1fr))">';
    p.reserved.forEach(function (rc) {
      h += gemsCardHtml(rc, { mode: 'reserved', level: '', sel: App.ui.selCard && App.ui.selCard.src === 'reserved' && App.ui.selCard.id === rc.id, p: p, bonuses: bon, disabled: s.over });
    });
    h += '</div>';
  } else if (!mine && resCount > 0) {
    h += '<p class="small-note mt6">예약 카드 ' + resCount + '장은 본인만 볼 수 있어요.</p>';
  }
  h += '</div>';
  // nobles
  h += '<div class="panel"><div class="panel-head"><h3>귀족 (' + s.nobles.length + ')</h3><span class="sub">보너스 조건을 채우면 자동 방문 +3점</span></div><div class="gemrow">';
  s.nobles.forEach(function (nb) {
    var req = '';
    for (var c3 = 0; c3 < 5; c3++) if (nb.req[c3]) req += gemHtml(c3) + nb.req[c3] + ' ';
    h += '<span class="noble-chip"><b>3</b>' + req + '</span>';
  });
  if (!s.nobles.length) h += '<span class="small-note">남은 귀족이 없어요.</span>';
  h += '</div></div>';
  // bank
  h += '<div class="panel"><div class="panel-head"><h3>보석 은행</h3><span class="sub">' + (mine ? '칩 탭 = 3색 선택 · [×2] = 같은 색 2개(4개↑)' : '내 차례에만 선택할 수 있어요') + '</span></div><div class="gemrow">';
  for (var c4 = 0; c4 < 5; c4++) {
    var cnt = s.bank.tokens[c4], sel = App.ui.selTokens.indexOf(c4) >= 0;
    h += '<div style="display:flex;flex-direction:column;gap:4px;align-items:center">' +
      '<button class="token-chip bank' + (sel ? ' sel' : '') + '" data-act="gSelToken" data-c="' + c4 + '"' + (mine && !s.over && cnt >= 1 ? '' : ' disabled') + '><span class="gem g' + c4 + '"></span><b>' + cnt + '</b></button>' +
      '<button class="token-chip small" data-act="gTake2" data-c="' + c4 + '"' + (mine && !s.over && BH.Gems.legalTake2(s, cur, c4) ? '' : ' disabled') + '>×2</button></div>';
  }
  h += '<div style="display:flex;flex-direction:column;gap:4px;align-items:center"><span class="token-chip bank" style="cursor:default"><i class="gem gold"></i><b>' + s.bank.gold + '</b></span><span class="small-note">황금</span></div></div>';
  if (mine && !s.over) {
    var legal3 = BH.Gems.legalTake3(s, cur, App.ui.selTokens);
    h += '<div class="row between mt10"><span class="small-note" style="font-weight:800">선택: ' + (App.ui.selTokens.length ? App.ui.selTokens.map(function (cc) { return gemHtml(cc); }).join(' ') : '없음') + ' (' + App.ui.selTokens.length + '/3)</span>' +
      '<span class="row"><button class="btn sm amber" data-act="gTake3"' + (legal3 ? '' : ' disabled') + '>선택한 색 가져오기</button>' +
      (App.ui.selTokens.length ? '<button class="btn sm" data-act="gSelClear">지우기</button>' : '') + '</span></div>';
  }
  h += '</div>';
  var chosen = gemsFindSel(s, App.ui.selCard);
  if (chosen && mine && !s.over) {
    var plan = BH.Gems.payPlan(s, cur, chosen.card);
    var canRes = chosen.mode === 'face' && p.reserved.length < 3;
    h += '<div class="sel-detail"><span class="sd-title">' + gemHtml(chosen.card.bonus) + ' ' + BH.Gems.COLORS[chosen.card.bonus].name + ' 보너스 카드' + (chosen.card.pts ? ' · ' + chosen.card.pts + '점' : '') + '</span>' +
      '<span class="small-note" style="color:var(--text-on-felt-sub)">결제: ' + (function () {
        var parts = [];
        for (var cc = 0; cc < 5; cc++) if (plan.gems[cc]) parts.push(gemHtml(cc) + plan.gems[cc]);
        if (plan.gold) parts.push('<i class="gem gold"></i>' + plan.gold);
        return parts.length ? parts.join(' ') : '무료!';
      })() + (plan.ok ? '' : ' · 부족!') + '</span>' +
      '<div class="row"><button class="btn amber" data-act="gBuy"' + (plan.ok ? '' : ' disabled') + '>구매하기</button>' +
      (chosen.mode === 'face' ? '<button class="btn" data-act="gReserve"' + (canRes ? '' : ' disabled') + '>예약하기 (황금 +1)</button>' : '') +
      '<button class="btn ghost" data-act="gUnsel">취소</button></div></div>';
  }
  for (var lv = 3; lv >= 1; lv--) {
    var deckN = s.deckCounts ? s.deckCounts[lv] : (s.deck[lv] ? s.deck[lv].length : 0);
    h += '<div class="panel" style="padding:10px 8px"><div class="panel-head" style="padding:0 4px"><h3>레벨 ' + lv + ' 카드</h3><span class="sub">덱 ' + deckN + '장</span></div><div class="level-row"><div class="gcards-row">';
    s.face[lv].forEach(function (card) {
      h += gemsCardHtml(card, { mode: 'face', level: lv, sel: App.ui.selCard && App.ui.selCard.src === 'face' && App.ui.selCard.id === card.id, p: p, bonuses: bon, disabled: !mine || s.over });
    });
    h += '</div><button class="deck-btn" data-act="gPickDeck" data-lv="' + lv + '"' + (mine && !s.over && deckN > 0 && p.reserved.length < 3 ? '' : ' disabled') + ' aria-label="레벨 ' + lv + ' 덱 맨 위 예약"><span class="lv">L' + lv + '</span>맨 위<br>예약</button></div></div>';
  }
  if (s.over) h += hostTag(room, '<div class="row center mt10"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button></div>');
  else if (!mine) h += '<p class="felt-note center mt6">' + esc(p.name) + (room.seatBots[cur] ? ' 봇이 플레이 중…' : ' 님 차례를 기다리는 중…') + '</p>';
  return h;
}

/* ---------------- 5. 라이어 게임 ---------------- */
function viewLiar(room, s, seat) {
  var host = BH_ROOM.isHost(room, App.me.id);
  var h = '';
  h += pillsHtml(room, s.phase === 'reveal' ? s.revealIdx : s.phase === 'vote' ? s.voteIdx : -1);
  h += '<div class="turn-bar"><span class="grow">🕵️ 라이어 게임 · 라운드 ' + s.round + '</span><span class="sub">시민 ' + s.score.citizens + ' : 라이어 ' + s.score.liars + '</span></div>';

  if (s.phase === 'reveal') {
    var idx = s.revealIdx, nm = s.names[idx];
    if (seat === idx) {
      var w = s.myWord;
      if (w === null) {
        h += '<div class="curtain"><div class="word-card liar"><div class="topic">주제 · ' + esc(s.topicName) + '</div><div class="word">😈 당신은 라이어!</div>' +
          '<div class="note">제시어를 받지 못했어요. 다른 사람들의 말을 잘 듣고 아는 척하며 자연스럽게 섞이세요!</div></div>' +
          '<button class="btn amber big" data-act="lRevealNext">✅ 확인했어요 · 다음 사람</button></div>';
      } else {
        h += '<div class="curtain"><div class="word-card"><div class="topic">주제 · ' + esc(s.topicName) + '</div><div class="word">' + esc(w) + '</div>' +
          '<div class="note">' + (s.foolMode ? '바보 모드 — 누군가는 나와 다른 제시어를 받았어요.' : '제시어를 기억하고, 티 나지 않게 설명하세요!') + '</div></div>' +
          '<button class="btn amber big" data-act="lRevealNext">✅ 확인했어요 · 다음 사람</button></div>';
      }
    } else {
      h += '<div class="curtain"><div class="big-emoji">🙈</div><h3>' + esc(nm) + ' 님이 제시어를 확인 중… (' + (idx + 1) + '/' + s.n + ')</h3>' +
        '<p>각자 자기 폰에서만 제시어를 볼 수 있어요. 순서대로 확인하면 토론이 시작됩니다.</p></div>';
    }
    h += '<p class="felt-note center">제시어 확인 ' + (idx + 1) + ' / ' + s.n + '명</p>';
    return h;
  }

  if (s.phase === 'discuss') {
    ensureTimer('liar', room.code + ':liar:' + s.round, s.timerSec);
    var info = timerInfo('liar');
    var warn = info && info.pct <= 0.2 ? ' warn' : '';
    h += '<div class="curtain" style="border-style:solid"><div class="topic" style="font-weight:800;color:var(--amber);font-size:13px">주제 · ' + esc(s.topicName) + '</div>' +
      '<h3>토론 시간!</h3>' +
      '<div class="timer-face' + warn + '" style="color:var(--ivory);font-size:52px" data-timerwrap="liar"><span data-timer="liar">' + fmtMs(info.ms) + '</span></div>' +
      '<div class="bar' + warn + '" style="max-width:320px" data-timerwrap="liar"><i data-timerbar="liar" style="width:' + (info.pct * 100) + '%"></i></div>' +
      (info.expired ? '<div class="banner ruby" style="width:100%;max-width:360px">⏰ 시간 종료! 투표하러 가세요.</div>'
        : '<p>한 명씩 돌아가며 제시어를 설명하고, 서로 질문하며 라이어를 찾아내세요.</p>') +
      (host ? '<button class="btn amber big" data-act="lToVote">🗳️ 토론 끝 · 투표 시작</button>'
        : '<p class="felt-note">방장이 투표를 시작하면 투표 화면으로 넘어가요.</p>') + '</div>';
    h += '<p class="felt-note center">내 제시어: <b>' + (s.myWord ? esc(s.myWord) : '😈 없음 (라이어)') + '</b> · 라이어 ' + s.liarCount + '명</p>';
    return h;
  }

  if (s.phase === 'vote') {
    var v = s.voteIdx, vnm = s.names[v];
    if (seat === v) {
      var opts = '';
      for (var t = 0; t < s.n; t++) {
        if (t === seat) continue;
        if (s.voteRound > 0 && s.tied.indexOf(t) < 0) continue;
        opts += '<button class="opt-btn" data-act="lVote" data-t="' + t + '"><span class="ob-emoji">' + pdot(t) + '</span><span class="ob-main">' + esc(s.names[t]) + '</span><span>👉</span></button>';
      }
      h += '<div class="curtain"><h3>🗳️ ' + esc(vnm) + ' 님, 누가 라이어일까요?' + (s.voteRound > 0 ? ' (재투표)' : '') + '</h3>' +
        (s.voteRound > 0 ? '<p>동점 후보: ' + s.tied.map(function (x) { return esc(s.names[x]); }).join(', ') + ' — 이 중에서만 고를 수 있어요.</p>' : '<p>본인을 제외한 1명을 지목하세요. 내 선택은 결과 전까지 다른 사람에게 보이지 않아요.</p>') +
        '<div class="opt-list">' + opts + '</div></div>';
    } else {
      h += '<div class="curtain"><div class="big-emoji">🗳️</div><h3>' + esc(vnm) + ' 님이 지목 중… (' + (v + 1) + '/' + s.n + ')</h3><p>차례대로 한 명씩 비밀 투표해요.</p></div>';
    }
    return h;
  }

  if (s.phase === 'guess') {
    var gn = s.names[s.guessIdx];
    if (seat === s.guessIdx) {
      h += '<div class="curtain"><div class="word-card liar"><div class="topic">😈 ' + esc(gn) + ' 님, 최후의 추측</div>' +
        '<div class="word" style="font-size:24px">시민들의 제시어는?</div>' +
        '<div class="note" style="margin-bottom:10px">다른 사람에게 보여주지 마세요!</div>' +
        '<input class="input" id="guessInput" data-chg="guess" value="' + esc(App.ui.guess) + '" placeholder="제시어를 입력" maxlength="20" autocomplete="off"></div>' +
        '<button class="btn amber big" data-act="lGuessSubmit">제출하고 결과 보기</button></div>';
    } else {
      h += '<div class="curtain"><div class="big-emoji">😈</div><h3>라이어로 지목된 ' + esc(gn) + ' 님</h3>' +
        '<p>마지막 역전 기회! 라이어가 제시어를 맞히면 라이어 승리, 틀리면 시민 승리예요.</p></div>';
    }
    return h;
  }

  if (s.phase === 'result') {
    var r = s.result;
    h += '<div class="result-box"><h3>' + (r.winner === 'citizens' ? '🎉 시민 승리!' : '😈 라이어 승리!') + '</h3><div class="rs-msg">' + esc(r.reason) + '</div>' +
      '<div class="row center" style="margin-bottom:8px"><span class="noble-chip">주제 ' + esc(s.topicName) + '</span><span class="noble-chip"><b>정답</b> ' + esc(s.answer) + '</span>' +
      (s.foolMode ? '<span class="noble-chip"><b>바보 제시어</b> ' + esc(s.decoy) + '</span>' : '') + '</div>' +
      '<div class="opt-list">' + s.names.map(function (n2, i) {
        var isL = s.liars.indexOf(i) >= 0;
        var word = s.hands[i] === null ? '제시어 없음' : s.hands[i];
        return '<div class="opt-btn" style="cursor:default"><span class="ob-emoji">' + (isL ? '😈' : pdot(i)) + '</span><span class="ob-main">' + esc(n2) +
          (isL ? ' <b style="color:var(--ruby)">라이어</b>' : '') + '<span class="ob-sub">' + esc(word) + '</span></span></div>';
      }).join('') + '</div>' +
      '<p class="small-note center mt10">누적 점수 — 시민 ' + s.score.citizens + ' : 라이어 ' + s.score.liars + '</p></div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="lNextRound">🔄 다음 라운드</button></div>'
      : '<p class="felt-note center">방장이 다음 라운드를 시작해요.</p>';
    return h;
  }
  return h;
}

/* ---------------- 6. 한밤의 늑대 ---------------- */
function wwRoleCardHtml(role, opts) {
  var R = BH.Werewolf.ROLES[role];
  if (!R) return '';
  var cls = 'role-card';
  if (R.team === 'wolf' && role === 'wolf') cls += ' wolf';
  else if (R.team === 'tanner') cls += ' tanner';
  else if (role === 'minion') cls += ' minion';
  var teamTxt = R.team === 'village' ? '마을 진영' : R.team === 'wolf' ? (role === 'minion' ? '늑대 편 (하수인)' : '늑대 진영') : '무두장이 (혼자)';
  return '<div class="' + cls + '"><div class="rc-emoji">' + R.emoji + '</div>' +
    '<div class="rc-num">' + (opts && opts.num ? opts.num + '번 · ' : '') + teamTxt + '</div>' +
    '<div class="rc-name">' + R.name + '</div><div class="rc-desc">' + R.night + '</div></div>';
}
function viewWerewolf(room, s, seat) {
  var W = BH.Werewolf;
  var host = BH_ROOM.isHost(room, App.me.id);
  var h = '';
  var phaseTxt = { deal: '카드 확인', night: '밤 ' + (s.phase === 'night' ? (s.stepIdx + 1) + '/' + s.steps.length : ''), day: '낮 토론', vote: '최종 투표', result: '결과' }[s.phase] || '';
  h += pillsHtml(room, s.phase === 'vote' ? s.voteIdx : s.phase === 'deal' ? s.dealIdx : -1);
  h += '<div class="turn-bar"><span class="grow">🐺 한밤의 늑대 · 라운드 ' + s.round + ' · ' + phaseTxt + '</span><span class="sub">' + s.n + '명</span></div>';

  if (s.phase === 'deal') {
    var idx = s.dealIdx, nm = s.names[idx];
    if (seat === idx) {
      h += '<div class="curtain">' + wwRoleCardHtml(s.myRole, { num: idx + 1 }) +
        '<button class="btn amber big" data-act="wwDealNext">✅ 확인했어요 · 다음 사람</button></div>';
    } else {
      h += '<div class="curtain"><div class="big-emoji">🎭</div><h3>' + esc(nm) + ' 님이 역할 카드를 확인 중… (' + (idx + 1) + '/' + s.n + ')</h3>' +
        '<p>각자 자기 폰에서만 역할을 볼 수 있어요. 역할 카드는 비밀이에요!</p></div>';
    }
    h += '<p class="felt-note center">역할 확인 ' + (idx + 1) + ' / ' + s.n + '명</p>';
    return h;
  }

  if (s.phase === 'night') {
    var step = s.steps[s.stepIdx];
    var info = WW_NIGHT_INFO[step] || { title: step, emoji: '🌙', who: '', btn: '' };
    var prog = '<p class="felt-note center">진행: ' + s.steps.map(function (k3, i3) { return (i3 < s.stepIdx ? '✔' : (i3 === s.stepIdx ? '▶' : '·')) + W.ROLES[k3].emoji; }).join(' ') + '</p>';
    if (s.lastPeek) {
      h += '<div class="curtain"><div class="peep-card"><div class="topic">' + esc(s.lastPeek.title) + '</div><div class="word">' + esc(s.lastPeek.text) + '</div>' +
        '<div class="note">나만 확인했어요. 다른 사람에게 보여주지 마세요!</div></div>' +
        '<button class="btn amber big" data-act="wwPeekOk">🙈 확인 · 화면 가리기</button></div>';
      return h;
    }
    if (s.youAreNightActor) {
      h += '<div class="curtain" style="border-style:solid;background:#0b1f2e"><div class="small-note" style="color:#9fc3dd;font-weight:800">🌙 밤 ' + (s.stepIdx + 1) + ' / ' + s.steps.length + ' 단계</div>' +
        '<div class="big-emoji">' + info.emoji + '</div><h3>' + info.title + '</h3>';
      if (step === 'wolf' || step === 'minion') {
        if (s.wolfMates) h += '<p>이번 판 늑대: <b>' + s.wolfMates.map(esc).join(', ') + '</b></p>'; else h += '<p>이번 판에는 늑대가 없어요.</p>';
        h += '<button class="btn amber big" data-act="wwLook">' + info.btn + '</button>';
        h += '<button class="btn ghost sm" data-act="wwNightNext">확인 끝 · 다음 단계 →</button>';
      } else if (step === 'seer') {
        h += '<p>엿볼 대상을 고르세요: 플레이어 1명 또는 중앙 카드 2장.</p><div class="opt-list">';
        s.names.forEach(function (n2, i) {
          h += '<button class="opt-btn" data-act="wwSeerPlayer" data-t="' + i + '"><span class="ob-emoji">' + pdot(i) + '</span><span class="ob-main">' + esc(n2) + ' 님의 카드</span><span>🔮</span></button>';
        });
        h += '<button class="opt-btn" data-act="wwSeerCenter"><span class="ob-emoji">🃏</span><span class="ob-main">중앙 카드 2장 엿보기</span><span>🔮</span></button></div>';
      } else if (step === 'robber') {
        h += '<p>바꿀 상대를 고르세요. 안 바꿔도 됩니다.</p><div class="opt-list">';
        s.names.forEach(function (n2, i) {
          if (i === seat) return;
          h += '<button class="opt-btn" data-act="wwRobber" data-t="' + i + '"><span class="ob-emoji">' + pdot(i) + '</span><span class="ob-main">' + esc(n2) + ' 님과 맞바꾸기</span><span>🦝</span></button>';
        });
        h += '</div><button class="btn ghost sm" data-act="wwNightNext">안 바꾸고 넘어가기 →</button>';
      } else if (step === 'troublemaker') {
        h += '<p>맞바꿀 다른 플레이어 <b>2명</b>을 고르세요 (나 제외).</p><div class="opt-list">';
        s.names.forEach(function (n2, i) {
          if (i === seat) return;
          var on = App.ui.twSel.indexOf(i) >= 0;
          h += '<button class="opt-btn' + (on ? ' on' : '') + '" data-act="wwTwToggle" data-t="' + i + '"><span class="ob-emoji">' + pdot(i) + '</span><span class="ob-main">' + esc(n2) + '</span><span>' + (on ? '✅' : '') + '</span></button>';
        });
        h += '</div><button class="btn amber big" data-act="wwTrouble"' + (App.ui.twSel.length === 2 ? '' : ' disabled') + '>😜 두 명 맞바꾸기 (' + App.ui.twSel.length + '/2)</button>' +
          '<button class="btn ghost sm" data-act="wwNightNext">안 하고 넘어가기 →</button>';
      } else if (step === 'insomniac') {
        h += '<p>밤이 끝나갈 때, 내 최종 카드를 몰래 확인합니다.</p><button class="btn amber big" data-act="wwInsomnia">' + info.btn + '</button>';
      }
      h += '</div>' + prog;
      return h;
    }
    if (s.stepAbsent) {
      h += '<div class="curtain" style="border-style:solid;background:#0b1f2e"><div class="small-note" style="color:#9fc3dd;font-weight:800">🌙 밤 ' + (s.stepIdx + 1) + ' / ' + s.steps.length + ' 단계</div>' +
        '<div class="big-emoji">' + info.emoji + '</div><h3>' + info.title + '</h3><p>이 역할 카드는 이번 판에 없어요 — 곧 다음 단계로 넘어갑니다.</p>' +
        (host ? '<button class="btn ghost sm" data-act="wwNightNext">다음 단계로 →</button>' : '') + '</div>' + prog;
      return h;
    }
    h += '<div class="curtain" style="border-style:solid;background:#0b1f2e"><div class="small-note" style="color:#9fc3dd;font-weight:800">🌙 밤 ' + (s.stepIdx + 1) + ' / ' + s.steps.length + ' 단계</div>' +
      '<div class="big-emoji">' + info.emoji + '</div><h3>' + info.title + '</h3>' +
      '<p>' + info.who + ' 다른 사람은 눈을 감고 기다려 주세요.</p>' +
      '<p class="felt-note">해당 역할인 분의 폰에서만 버튼이 보여요.</p></div>' + prog;
    return h;
  }

  if (s.phase === 'day') {
    if (s.lastPeek) {
      h += '<div class="curtain"><div class="peep-card"><div class="topic">' + esc(s.lastPeek.title) + '</div><div class="word">' + esc(s.lastPeek.text) + '</div>' +
        '<div class="note">나만 확인했어요. 다른 사람에게 보여주지 마세요!</div></div>' +
        '<button class="btn amber big" data-act="wwPeekOk">🙈 확인 · 화면 가리기</button></div>';
      return h;
    }
    ensureTimer('ww', room.code + ':ww:' + s.round, s.timerSec);
    var dinfo = timerInfo('ww');
    var dwarn = dinfo && dinfo.pct <= 0.2 ? ' warn' : '';
    h += '<div class="curtain" style="border-style:solid;background:#3a2c12;border-color:var(--amber)">' +
      '<div class="big-emoji">☀️</div><h3>아침이 밝았습니다!</h3>' +
      '<p>밤에 있었던 일을 떠올리며, 누가 늑대였는지 자유롭게 토론하세요.</p>' +
      '<div class="timer-face' + dwarn + '" style="color:var(--ivory)" data-timerwrap="ww"><span data-timer="ww">' + fmtMs(dinfo.ms) + '</span></div>' +
      '<div class="bar' + dwarn + '" style="max-width:320px" data-timerwrap="ww"><i data-timerbar="ww" style="width:' + (dinfo.pct * 100) + '%"></i></div>' +
      (dinfo.expired ? '<div class="banner ruby" style="width:100%;max-width:360px">⏰ 시간 종료! 투표를 시작하세요.</div>' : '') +
      (host ? '<button class="btn amber big" data-act="wwToVote">🗳️ 토론 끝 · 투표 시작</button>' : '<p class="felt-note">방장이 투표를 시작하면 투표 화면으로 넘어가요.</p>') + '</div>';
    h += '<p class="felt-note center">내가 처음 받은 카드: <b>' + (s.myRole ? W.ROLES[s.myRole].emoji + ' ' + W.ROLES[s.myRole].name : '-') + '</b></p>';
    return h;
  }

  if (s.phase === 'vote') {
    var v = s.voteIdx, vnm = s.names[v];
    if (seat === v) {
      var opts = '';
      for (var t = 0; t < s.n; t++) {
        if (t === seat) continue;
        opts += '<button class="opt-btn" data-act="wwVote" data-t="' + t + '"><span class="ob-emoji">' + pdot(t) + '</span><span class="ob-main">' + esc(s.names[t]) + '</span><span>👉</span></button>';
      }
      h += '<div class="curtain"><h3>🗳️ ' + esc(vnm) + ' 님, 누가 늑대일까요?</h3><p>본인을 제외한 1명에게 비밀 투표하세요.</p><div class="opt-list">' + opts + '</div></div>';
    } else {
      h += '<div class="curtain"><div class="big-emoji">🗳️</div><h3>' + esc(vnm) + ' 님이 최종 투표 중… (' + (v + 1) + '/' + s.n + ')</h3><p>차례대로 한 명씩 비밀 투표해요.</p></div>';
    }
    return h;
  }

  if (s.phase === 'result') {
    var r = s.result;
    var wTxt = r.winner === 'village' ? '🎉 마을 진영 승리!' : r.winner === 'tanner' ? '🎭 무두장이 승리!' : '🐺 늑대 진영 승리!';
    h += '<div class="result-box"><h3>' + wTxt + '</h3><div class="rs-msg">' + esc(r.msg) + '</div>';
    h += '<div class="small-note center" style="margin-bottom:6px">최종 지목: ' + (s.eliminated.length ? s.eliminated.map(function (i) { return esc(s.names[i]) + '(' + r.tally[i] + '표)'; }).join(', ') : '없음') + '</div>';
    h += '<table class="res-table"><tr><th>플레이어</th><th class="num">득표</th><th>처음 카드</th><th>최종 카드</th></tr>';
    s.names.forEach(function (n2, i) {
      var fin = r.finalRoles[i], ini = r.initialHands[i];
      var Rf = W.ROLES[fin], Ri = W.ROLES[ini];
      var changed = fin !== ini;
      h += '<tr class="' + (s.eliminated.indexOf(i) >= 0 ? 'win' : '') + '"><td>' + pdot(i) + ' ' + esc(n2) + '</td><td class="num">' + r.tally[i] + '</td>' +
        '<td>' + Ri.emoji + ' ' + Ri.name + '</td><td><b>' + Rf.emoji + ' ' + Rf.name + '</b>' + (changed ? '<div class="small-note">↪ 바뀜!</div>' : '') + '</td></tr>';
    });
    h += '</table>';
    h += '<div class="small-note center mt6">중앙 카드 3장: ' + r.center.map(function (k) { return W.ROLES[k].emoji + ' ' + W.ROLES[k].name; }).join(' · ') + '</div>';
    if (r.log && r.log.length) h += '<div class="small-note mt6"><b>밤 기록</b><br>' + r.log.map(esc).join('<br>') + '</div>';
    h += '</div>';
    if (host) h += '<div class="row center"><button class="btn amber big" data-act="again">🔄 새 판 (같은 세팅)</button><button class="btn" data-act="restartAsk">대기실로</button></div>';
    else h += '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
    return h;
  }
  return h;
}

/* ---------------- 7. 성채의 도시 ---------------- */
function citadelCityPanel(s) {
  var C = BH.Citadel;
  var h = '<div class="panel"><div class="panel-head"><h3>모든 도시</h3><span class="sub">목표 ' + s.target + '채 · 점수 = 구역 비용 합</span></div>';
  s.players.forEach(function (p, i) {
    var base = p.districts.reduce(function (a, id) { return a + C.CARD_DEFS[id].cost; }, 0);
    h += '<div class="row" style="margin-bottom:5px;align-items:flex-start"><span style="flex:0 0 auto;min-width:96px;font-weight:800;font-size:12.5px">' + pdot(i) + ' ' + esc(p.name) + ' <span class="small-note">' + p.districts.length + '/' + s.target + ' · ' + base + '점</span></span>' +
      '<span class="row" style="gap:4px;flex:1 1 60%">';
    if (!p.districts.length) h += '<span class="small-note">아직 구역 없음</span>';
    p.districts.forEach(function (id) {
      var d = C.CARD_DEFS[id];
      h += '<span class="district-chip dc-' + d.color + '">' + d.name + ' ' + d.cost + '</span>';
    });
    h += '</span></div>';
  });
  h += '<div class="color-legend mt6">' + C.COLORS.map(function (c, ci) { return '<span class="district-chip dc-' + ci + '">' + c.name + '</span>'; }).join(' ') + '<span>· 5색 모두 지으면 +3점 · 최초 완성 +4 · 이후 완성 +2</span></div>';
  h += '</div>';
  return h;
}
function viewCitadel(room, s, seat) {
  var C = BH.Citadel;
  var host = BH_ROOM.isHost(room, App.me.id);
  var h = '';
  var activeSeat = (s.phase === 'act') ? s.actor : (s.phase === 'draft' && s.draft ? s.draft.order[s.draft.pickIdx] : -1);
  h += '<div class="turn-bar"><span class="grow">🏰 라운드 ' + s.round + ' · 목표 ' + s.target + '채 · 선(先): ' + esc(s.names[s.firstPlayer]) + '</span><span class="sub">🪙 금화 · 🏛️ 구역</span></div>';
  h += '<div class="player-pills">';
  s.players.forEach(function (p, i) {
    h += '<span class="ppill' + (i === activeSeat ? ' on' : '') + '">' + pdot(i) + esc(p.name) + (room.seatBots[i] ? ' 🤖' : '') + (i === seat ? ' <b>(나)</b>' : '') + ' · 🪙' + p.gold + ' · 🏛️' + p.districts.length + '/' + s.target + '</span>';
  });
  h += '</div>';
  var myRoleTxt = s.myRole ? C.ROLE_DEFS[s.myRole].emoji + ' ' + s.myRole + '번 ' + C.ROLE_DEFS[s.myRole].name : '';
  if (myRoleTxt) h += '<p class="felt-note center" style="margin:2px 0 6px">내 역할: <b>' + myRoleTxt + '</b> (비밀 — 다른 사람에게 보여주지 마세요)</p>';

  if (s.phase === 'draft') {
    var d = s.draft, picker = d.order[d.pickIdx], pname = s.names[picker];
    var faceTxt = d.faceUp && d.faceUp.length ? d.faceUp.map(function (r) { return C.ROLE_DEFS[r].emoji + ' ' + r + ' ' + C.ROLE_DEFS[r].name; }).join(', ') : '';
    h += '<div class="curtain" style="border-style:solid"><div class="big-emoji">🃏</div>';
    if (picker === seat) {
      h += '<h3>역할 드래프트 — 내 차례 (' + (d.pickIdx + 1) + '/' + d.order.length + ')</h3>' +
        '<p>남은 역할 ' + d.pool.length + '장 중 1장을 골라 나만 확인합니다. 고르지 않은 카드는 다음 사람에게 넘어가요.</p>' +
        (faceTxt ? '<p>공개 제외된 역할: ' + esc(faceTxt) + '</p>' : '') +
        '<div class="opt-list">' + d.pool.slice().sort(function (a, b) { return a - b; }).map(function (r) {
          var R = C.ROLE_DEFS[r];
          return '<button class="opt-btn" data-act="cDraft" data-role="' + r + '"><span class="ob-emoji">' + R.emoji + '</span><span class="ob-main">' + r + '번 ' + R.name + '<span class="ob-sub">' + R.short + '</span></span></button>';
        }).join('') + '</div>';
    } else {
      h += '<h3>' + esc(pname) + ' 님이 역할을 고르는 중… (' + (d.pickIdx + 1) + '/' + d.order.length + ')</h3><p>고른 역할은 각자 비밀로 유지돼요.</p>' +
        (faceTxt ? '<p>공개 제외된 역할: ' + esc(faceTxt) + '</p>' : '');
    }
    h += '</div>';
    return h;
  }

  if (s.phase === 'call') {
    var r = s.callRole, R2 = C.ROLE_DEFS[r];
    h += '<div class="curtain" style="border-style:solid"><div class="big-emoji">' + R2.emoji + '</div><h3>' + r + '번 ' + R2.name + '</h3>';
    if (r === s.killedRole) {
      h += '<p>이번 라운드에는 응답이 없습니다 — 암살당했어요!</p><button class="btn amber big" data-act="cNoClaim">다음 역할로 →</button>';
    } else if (s.callRoleHolder === -1) {
      h += '<p>이 역할은 이번 판에 없어요.</p><button class="btn amber" data-act="cNoClaim">다음 역할로 →</button>';
    } else if (s.myRole === r) {
      h += '<p>내 역할 차례가 왔어요! 다른 사람에게 화면을 보여주지 마세요.</p>' +
        '<button class="btn amber big" data-act="cClaim">✋ 내가 ' + R2.name + '다 — 차례 시작</button>';
    } else {
      h += '<p>' + R2.emoji + ' ' + R2.name + ' 역할을 가진 분이 [차례 시작]을 눌러 주세요. 다른 사람은 기다려 주세요.</p>' +
        (host ? '<button class="btn ghost sm" data-act="cNoClaim">응답 없음 · 넘기기</button>' : '');
    }
    h += '</div>';
    return h;
  }

  if (s.phase === 'act') {
    var actor = s.actor, p = s.players[actor], roleNum = s.callRole, R3 = C.ROLE_DEFS[roleNum];
    var isMe = actor === seat, isBot = !!room.seatBots[actor];
    if (!isMe) {
      h += '<div class="curtain" style="border-style:solid"><div class="big-emoji">' + R3.emoji + '</div>' +
        '<h3>' + R3.name + ' 차례 — ' + esc(p.name) + (isBot ? ' 🤖 진행 중…' : ' 님이 행동 중…') + '</h3>' +
        '<p>다른 사람의 손패는 보이지 않아요. 차례가 끝나면 자동으로 넘어갑니다.</p></div>';
      if (s.turnLog && s.turnLog.length) h += '<div class="screen-note">' + s.turnLog.map(esc).join('<br>') + '</div>';
      h += citadelCityPanel(s);
      return h;
    }
    h += '<div class="turn-bar"><span class="grow">' + R3.emoji + ' ' + R3.name + ' — 내 차례</span><button class="btn sm amber" data-act="cEndTurn"' + (s.pending ? ' disabled' : '') + '>턴 종료 ▶</button></div>';
    h += '<div class="screen-note" style="margin-top:0"><b>' + R3.name + ':</b> ' + R3.short + '</div>';
    if (s.notice) h += '<div class="banner ruby">' + esc(s.notice) + '</div>';
    if (s.pending && s.drawn) {
      h += '<div class="panel"><div class="panel-head"><h3>카드 1장 선택</h3><span class="sub">나머지 ' + (s.drawn.length - 1) + '장은 버려져요</span></div><div class="opt-list">';
      s.drawn.forEach(function (id) {
        var dd = C.CARD_DEFS[id];
        h += '<button class="opt-btn" data-act="cChooseCard" data-id="' + id + '"><span class="ob-emoji"><span class="district-chip dc-' + dd.color + '">' + dd.name + '</span></span>' +
          '<span class="ob-main">' + dd.name + ' <span class="ob-sub">' + C.COLORS[dd.color].name + ' · 비용 ' + dd.cost + ' 금화</span></span></button>';
      });
      h += '</div></div>';
    } else {
      h += '<div class="panel"><div class="panel-head"><h3>행동 선택</h3><span class="sub">' + (s.actionDone ? '✅ 행동 완료' : '이번 턴 1번: 금화 2개 또는 카드 뽑기') + '</span></div>' +
        '<div class="row"><button class="btn amber" data-act="cTakeGold"' + (s.actionDone ? ' disabled' : '') + '>💰 금화 2개</button>' +
        '<button class="btn" data-act="cTakeCards"' + (s.actionDone ? ' disabled' : '') + '>🃏 카드 뽑기 (' + (roleNum === 7 ? '3장 중 1장' : '2장 중 1장') + ')</button></div>';
      if (!s.abilityUsed) {
        h += '<div class="panel-head" style="margin-top:12px"><h3>역할 능력 (턴에 1회)</h3><span class="sub">원치 않으면 그냥 넘어가세요</span></div>';
        if (roleNum === 1) {
          h += '<div class="small-note" style="margin-bottom:5px">암살할 역할 번호를 고르세요 (1번 자신 제외).</div>';
          for (var rr = 2; rr <= s.plan.totalRoles; rr++) {
            h += '<button class="chip" style="margin:3px" data-act="cKill" data-role="' + rr + '"' + (rr === s.killedRole ? ' disabled' : '') + '>' + rr + ' ' + C.ROLE_DEFS[rr].name + (rr === s.killedRole ? ' (이미 지목)' : '') + '</button>';
          }
        } else if (roleNum === 2) {
          h += '<div class="small-note" style="margin-bottom:5px">금화를 노릴 역할 번호를 고르세요 (2번 자신 제외). 그 역할 차례에 금화를 전부 가져옵니다.</div>';
          for (var rs = 1; rs <= s.plan.totalRoles; rs++) {
            if (rs === 2) continue;
            h += '<button class="chip" style="margin:3px" data-act="cSteal" data-role="' + rs + '"' + (rs === s.stealRole ? ' disabled' : '') + '>' + rs + ' ' + C.ROLE_DEFS[rs].name + (rs === s.stealRole ? ' (노림)' : '') + '</button>';
          }
        } else if (roleNum === 3) {
          h += '<div class="small-note" style="margin-bottom:5px">손패를 맞바꿀 상대를 고르세요.</div><div class="row">';
          s.players.forEach(function (q, qi) {
            if (qi === actor) return;
            var hc = s.handCounts ? s.handCounts[qi] : q.hand.length;
            h += '<button class="btn sm" data-act="cSwap" data-t="' + qi + '">' + esc(q.name) + '와 교환 (' + hc + '장)</button>';
          });
          h += '</div>';
        } else if (roleNum === 8) {
          h += '<div class="small-note" style="margin-bottom:5px">파괴할 상대 구역을 고르세요 — 비용 (구역 비용-1) 금화. 주교의 도시·완성된 도시는 불가.</div>';
          var anyTarget = false;
          s.players.forEach(function (q, qi) {
            if (qi === actor || !q.districts.length) return;
            anyTarget = true;
            h += '<div class="row" style="margin-bottom:4px"><span class="small-note" style="font-weight:800;min-width:86px">' + pdot(qi) + ' ' + esc(q.name) + (qi === s.protectedPid ? ' 🛡️주교' : '') + '</span><span class="row" style="gap:4px">';
            q.districts.forEach(function (id) {
              var dd2 = C.CARD_DEFS[id], pc = Math.max(0, dd2.cost - 1);
              var blocked = qi === s.protectedPid || q.districts.length >= s.target || p.gold < pc;
              h += '<button class="btn sm ruby" data-act="cDestroy" data-t="' + qi + '" data-id="' + id + '"' + (blocked ? ' disabled' : '') + '>' + dd2.name + ' 💥 ' + pc + '🪙</button>';
            });
            h += '</span></div>';
          });
          if (!anyTarget) h += '<div class="small-note">파괴할 수 있는 상대 구역이 없어요.</div>';
        } else if (roleNum === 9) {
          h += '<button class="btn" data-act="cAlch"' + (p.gold < 1 ? ' disabled' : '') + '>⚗️ 금화 1 → 카드 3장 중 1장 얻기</button>';
        } else if (roleNum === 10) {
          h += '<div class="row">';
          s.players.forEach(function (q, qi) {
            if (qi === actor) return;
            h += '<button class="btn sm" data-act="cNoble" data-t="' + qi + '"' + (q.gold < 1 ? ' disabled' : '') + '>💎 ' + esc(q.name) + '에게서 금화 1 (' + q.gold + ')</button>';
          });
          h += '</div>';
        } else {
          h += '<div class="small-note">' + (roleNum === 4 ? '👑 왕: 왕관을 받아 다음 라운드의 선(先)이 됩니다 (자동).' :
            roleNum === 5 ? '⛪ 주교: 종교 구역당 +1금화(자동 지급 완료) · 이번 라운드 내 구역은 장군이 파괴할 수 없습니다.' :
            roleNum === 6 ? '⚖️ 상인: 금화 +1, 상업 구역당 +1금화(자동 지급 완료).' :
            roleNum === 7 ? '🏗️ 건축가: 이번 턴 구역을 최대 3채까지 건설할 수 있습니다.' : '별도의 능력 버튼이 없습니다.') + '</div>';
        }
      } else {
        h += '<p class="small-note mt10">✔ 이번 턴 역할 능력을 사용했어요.</p>';
      }
      h += '<div class="panel-head" style="margin-top:12px"><h3>내 손패 (' + p.hand.length + ')</h3><span class="sub">건설 ' + s.buildsThisTurn + ' / ' + s.buildLimit + '채 · 🪙 ' + p.gold + '</span></div>';
      if (!p.hand.length) h += '<div class="small-note">손에 든 구역 카드가 없어요. ‘카드 뽑기’로 모아 보세요.</div>';
      else {
        h += '<div class="row">';
        p.hand.slice().sort(function (a, b) { return C.CARD_DEFS[a].cost - C.CARD_DEFS[b].cost; }).forEach(function (id) {
          var hd = C.CARD_DEFS[id];
          var blocked2 = s.buildsThisTurn >= s.buildLimit || p.gold < hd.cost;
          h += '<button class="btn sm" data-act="cBuild" data-id="' + id + '"' + (blocked2 ? ' disabled' : '') + '>' +
            '<span class="district-chip dc-' + hd.color + '">' + hd.name + '</span> ' + hd.cost + '🪙</button>';
        });
        h += '</div>';
      }
      h += '</div>';
    }
    if (s.turnLog && s.turnLog.length) h += '<div class="screen-note">' + s.turnLog.map(esc).join('<br>') + '</div>';
    h += citadelCityPanel(s);
    return h;
  }

  if (s.phase === 'result') {
    var r2 = s.result;
    h += '<div class="result-box"><h3>🏆 우승: ' + r2.winners.map(function (w) { return esc(s.names[w]); }).join(', ') + '</h3>' +
      '<div class="rs-msg">목표 ' + r2.target + '채 달성 · 라운드 ' + s.round + ' 종료 · 건물 비용 합 + 5색 보너스 + 완성 보너스</div>';
    var rws = r2.rows.slice().sort(function (a, b) { return b.total - a.total; });
    h += '<table class="res-table"><tr><th>이름</th><th class="num">구역</th><th class="num">기본</th><th class="num">5색</th><th class="num">완성</th><th class="num">합계</th></tr>';
    rws.forEach(function (row) {
      var win = r2.winners.indexOf(row.pid) >= 0;
      h += '<tr class="' + (win ? 'win' : '') + '"><td>' + (win ? '🏆 ' : '') + pdot(row.pid) + ' ' + esc(s.names[row.pid]) + '</td>' +
        '<td class="num">' + row.count + '</td><td class="num">' + row.base + '</td><td class="num">' + (row.five ? '+3' : '0') + '</td>' +
        '<td class="num">' + (row.complete ? '+' + row.complete : '0') + '</td><td class="num"><b>' + row.total + '</b></td></tr>';
    });
    h += '</table>' + (r2.crownPid >= 0 ? '<div class="small-note center mt6">👑 왕관: ' + esc(s.names[r2.crownPid]) + '</div>' : '') + '</div>';
    h += citadelCityPanel(s);
    if (host) h += '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 새 판</button><button class="btn" data-act="restartAsk">대기실로</button></div>';
    else h += '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
    return h;
  }
  return h;
}

/* ---------------- 8. 스파이폴 ---------------- */
function sfPlaceListHtml(s) {
  return '<div class="place-grid">' + (s.placeList || []).map(function (p) {
    return '<span class="place-chip">' + p.emoji + ' ' + esc(p.name) + '</span>';
  }).join('') + '</div>';
}
function viewSpyfall(room, s, seat) {
  var host = BH_ROOM.isHost(room, App.me.id);
  var h = '';
  h += pillsHtml(room, s.phase === 'reveal' ? s.revealIdx : s.phase === 'vote' ? s.voteIdx : -1);
  h += '<div class="turn-bar"><span class="grow">🕵️‍♂️ 스파이폴 · 라운드 ' + s.round + '</span><span class="sub">시민 ' + s.score.citizens + ' : 스파이 ' + s.score.spies + '</span></div>';

  if (s.phase === 'reveal') {
    var idx = s.revealIdx, nm = s.names[idx];
    if (seat === idx) {
      if (s.amSpy) {
        h += '<div class="curtain"><div class="word-card liar"><div class="topic">😈 당신은 스파이!</div><div class="word" style="font-size:24px">장소를 모릅니다</div>' +
          '<div class="note">주변 질문에 자연스럽게 섞이고, 아래 장소 목록을 보며 진짜 장소를 추리하세요! 토론 중 언제든 "장소 역전 추측"으로 역전할 수 있어요.</div>' +
          '<div class="small-note" style="margin-top:8px;font-weight:800">장소 목록 (' + s.placeList.length + '곳 중 어디일까?)</div>' + sfPlaceListHtml(s) + '</div>' +
          '<button class="btn amber big" data-act="sfRevealNext">✅ 확인했어요 · 다음 사람</button></div>';
      } else {
        h += '<div class="curtain"><div class="word-card"><div class="topic">📍 ' + s.placeEmoji + ' ' + esc(s.placeName) + '</div>' +
          '<div class="word" style="font-size:26px">' + esc(s.myRole) + '</div>' +
          '<div class="note">당신의 역할입니다. 스파이는 장소를 모릅니다 — 티 내지 않게 질문하며 찾아내세요!<br>이 장소의 역할: ' + esc((s.placeRoles || []).join(', ')) + '</div></div>' +
          '<button class="btn amber big" data-act="sfRevealNext">✅ 확인했어요 · 다음 사람</button></div>';
      }
    } else {
      h += '<div class="curtain"><div class="big-emoji">🙈</div><h3>' + esc(nm) + ' 님이 역할을 확인 중… (' + (idx + 1) + '/' + s.n + ')</h3>' +
        '<p>각자 자기 폰에서만 장소·역할을 볼 수 있어요.</p></div>';
    }
    h += '<p class="felt-note center">역할 확인 ' + (idx + 1) + ' / ' + s.n + '명</p>';
    return h;
  }

  if (s.phase === 'discuss' || s.phase === 'vote') {
    ensureTimer('sf', room.code + ':sf:' + s.round, s.timerSec);
    var info = timerInfo('sf');
    var warn = info && info.pct <= 0.2 ? ' warn' : '';
    if (s.phase === 'discuss') {
      var agree = (s.readyVote || []).filter(Boolean).length;
      h += '<div class="curtain" style="border-style:solid">' +
        '<div class="topic" style="font-weight:800;color:var(--amber);font-size:13px">내 정보 (비밀)</div>' +
        (s.amSpy
          ? '<h3>😈 스파이 — 장소 비공개</h3><p>장소 목록을 보며 질문으로 진짜 장소를 추리하세요.</p>' + sfPlaceListHtml(s)
          : '<h3>' + s.placeEmoji + ' ' + esc(s.placeName) + '</h3><p>내 역할: <b>' + esc(s.myRole) + '</b><br>이 장소의 역할: ' + esc((s.placeRoles || []).join(', ')) + '</p>') +
        '<div class="timer-face' + warn + '" style="color:var(--ivory);font-size:44px" data-timerwrap="sf"><span data-timer="sf">' + fmtMs(info.ms) + '</span></div>' +
        '<div class="bar' + warn + '" style="max-width:320px" data-timerwrap="sf"><i data-timerbar="sf" style="width:' + (info.pct * 100) + '%"></i></div>' +
        '<p>한 명씩 질문을 주고받으며 스파이를 찾아내세요. 방장 또는 과반 동의로 지목 투표를 시작해요.</p>' +
        '<div class="row center">' +
        '<button class="btn ' + (s.readyVote[seat] ? '' : 'amber') + '" data-act="sfReady"' + (s.readyVote[seat] ? ' disabled' : '') + '>' + (s.readyVote[seat] ? '✓ 투표 개시 동의함' : '🙋 투표 개시 동의') + '</button>' +
        (host ? '<button class="btn amber big" data-act="sfToVote">🗳️ 지금 투표 시작</button>' : '') +
        '</div>' +
        '<p class="small-note">동의 ' + agree + ' / ' + Math.ceil(s.n / 2) + ' (과반이면 자동으로 투표 시작)' +
        (s.amSpy ? ' · 스파이는 언제든 장소를 역전 추측할 수 있어요' : '') + '</p>' +
        (s.amSpy ? '<div class="row"><input class="input" id="sfGuessInput" data-chg="sfGuess" placeholder="진짜 장소 이름을 입력" maxlength="20" value="' + esc(App.ui.sfGuess) + '" autocomplete="off"><button class="btn ruby" data-act="sfGuessSubmit">🎯 장소 역전 추측</button></div>' : '') +
        '</div>';
    } else {
      var v = s.voteIdx, vnm = s.names[v];
      if (seat === v) {
        var opts = '';
        for (var t = 0; t < s.n; t++) {
          if (t === seat) continue;
          if (s.voteRound > 0 && s.tied.indexOf(t) < 0) continue;
          opts += '<button class="opt-btn" data-act="sfVote" data-t="' + t + '"><span class="ob-emoji">' + pdot(t) + '</span><span class="ob-main">' + esc(s.names[t]) + '</span><span>👉</span></button>';
        }
        h += '<div class="curtain"><h3>🗳️ ' + esc(vnm) + ' 님, 누가 스파이일까요?' + (s.voteRound > 0 ? ' (재투표)' : '') + '</h3>' +
          (s.voteRound > 0 ? '<p>동점 후보: ' + s.tied.map(function (x) { return esc(s.names[x]); }).join(', ') + '</p>' : '<p>본인을 제외한 1명을 지목하세요.</p>') +
          '<div class="opt-list">' + opts + '</div></div>';
      } else {
        h += '<div class="curtain"><div class="big-emoji">🗳️</div><h3>' + esc(vnm) + ' 님이 지목 중… (' + (v + 1) + '/' + s.n + ')</h3><p>차례대로 한 명씩 지목해요.</p></div>';
      }
    }
    return h;
  }

  if (s.phase === 'spyGuess') {
    var gn = s.names[s.guessIdx];
    if (seat === s.guessIdx) {
      h += '<div class="curtain"><div class="word-card liar"><div class="topic">😈 ' + esc(gn) + ' 님, 최후의 역전 기회</div>' +
        '<div class="word" style="font-size:22px">여기는 어디일까요?</div>' +
        '<div class="note" style="margin-bottom:10px">장소를 맞히면 스파이 승리, 틀리면 시민 승리!</div>' +
        '<input class="input" id="sfGuessInput2" data-chg="sfGuess" placeholder="장소 이름을 입력" maxlength="20" value="' + esc(App.ui.sfGuess) + '" autocomplete="off"></div>' +
        '<button class="btn amber big" data-act="sfGuessSubmit">제출하고 결과 보기</button></div>';
    } else {
      h += '<div class="curtain"><div class="big-emoji">😈</div><h3>스파이 ' + esc(gn) + ' 님이 장소를 추측 중…</h3><p>맞히면 스파이 승리, 틀리면 시민 승리!</p></div>';
    }
    return h;
  }

  if (s.phase === 'result') {
    var r = s.result;
    h += '<div class="result-box"><h3>' + (r.winner === 'citizens' ? '🎉 시민 승리!' : '😈 스파이 승리!') + '</h3><div class="rs-msg">' + esc(r.reason) + '</div>' +
      '<div class="row center" style="margin-bottom:8px"><span class="noble-chip">📍 ' + s.placeEmoji + ' ' + esc(s.placeName) + '</span><span class="noble-chip"><b>스파이</b> ' + s.spies.map(function (i) { return esc(s.names[i]); }).join(', ') + '</span>' +
      (s.spyGuess ? '<span class="noble-chip"><b>스파이 추측</b> ' + esc(s.spyGuess.text) + (s.spyGuess.correct ? ' ✅' : ' ❌') + '</span>' : '') + '</div>' +
      '<div class="opt-list">' + s.names.map(function (n2, i) {
        var isSpy = s.spies.indexOf(i) >= 0;
        return '<div class="opt-btn" style="cursor:default"><span class="ob-emoji">' + (isSpy ? '🕵️' : s.placeEmoji) + '</span><span class="ob-main">' + esc(n2) +
          (isSpy ? ' <b style="color:var(--ruby)">스파이</b>' : '') + '<span class="ob-sub">' + esc(s.roles[i]) + '</span></span></div>';
      }).join('') + '</div>' +
      '<p class="small-note center mt10">누적 점수 — 시민 ' + s.score.citizens + ' : 스파이 ' + s.score.spies + '</p></div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="sfNextRound">🔄 다음 라운드</button></div>' : '<p class="felt-note center">방장이 다음 라운드를 시작해요.</p>';
    return h;
  }
  return h;
}

/* ---------------- 9. 거짓말 주점 (Liar's Deck) ---------------- */
function viewLiarBar(room, s, seat) {
  var LB = BH.LiarBar;
  var host = BH_ROOM.isHost(room, App.me.id);
  var myTurn = !s.over && s.turn === seat;
  var h = '';
  h += '<div class="turn-bar"><span class="grow">🍻 거짓말 주점 · 라운드 ' + s.round + ' · 기준 카드 <b>' + LB.RANK_LABEL[s.baseRank] + '</b></span><span class="sub">🎯 장난감 룰렛 ' + s.chambers + '/' + (s.chambersMax || 6) + '칸</span></div>';
  h += '<div class="player-pills">';
  for (var i = 0; i < s.n; i++) {
    h += '<span class="ppill' + (i === s.turn && !s.over ? ' on' : '') + (s.alive[i] ? '' : ' dead') + '">' + pdot(i) + esc(s.names[i]) + (room.seatBots[i] ? ' 🤖' : '') + (i === seat ? ' <b>(나)</b>' : '') + ' · 🂠' + (s.handCounts ? s.handCounts[i] : 0) + (s.alive[i] ? '' : ' ☠️') + '</span>';
  }
  h += '</div>';
  if (s.over || s.phase === 'result') {
    h += '<div class="result-box"><h3>🏆 ' + esc(s.result.winnerName || (s.names[s.result.winner] || '-')) + ' 우승!</h3><div class="rs-msg">' + esc(s.result.reason) + '</div></div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button><button class="btn" data-act="restartAsk">대기실로</button></div>' : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
    return h;
  }
  if (s.lastReveal) {
    var lr = s.lastReveal;
    h += '<div class="banner ' + (lr.truthful ? 'dark' : 'ruby') + '">🔎 공개: ' + esc(s.names[lr.submitter]) + ' 님 제출 [' + lr.cards.map(LB.cardLabel).map(esc).join(', ') + '] → ' +
      (lr.truthful ? '진짜 ' + LB.RANK_LABEL[s.baseRank] + '!' : '거짓!') + ' · ' + esc(s.names[lr.shooter]) + ' 방아쇠 → ' + (lr.fired ? '💥 격발! 탈락' : '😌 빈 칸, 생존') + '</div>';
  }
  if (s.lastSubmit) {
    h += '<div class="screen-note">🂠 <b>' + esc(s.names[s.lastSubmit.seat]) + '</b> 님이 "' + LB.RANK_LABEL[s.baseRank] + '"이라고 카드 <b>' + s.lastSubmit.count + '</b>장을 냈어요.' + (s.handCounts[s.lastSubmit.seat] === 0 ? ' (손패를 다 털었어요 — 의심하지 않으면 통과!)' : '') + '</div>';
  }
  var hand = s.myHand || [];
  h += '<div class="panel"><div class="panel-head"><h3>내 손패 (' + hand.length + '장)</h3><span class="sub">' + (s.alive[seat] ? '기준 카드: ' + LB.RANK_LABEL[s.baseRank] + ' · 조커는 만능' : '탈락') + '</span></div>';
  if (s.alive[seat]) {
    h += '<div class="lb-hand">';
    hand.forEach(function (cid) {
      var sel = App.ui.lbSel.indexOf(cid) >= 0;
      h += '<button class="lb-card' + (sel ? ' sel' : '') + '" data-act="lbSel" data-c="' + cid + '"' + (myTurn ? '' : ' disabled') + '>' +
        '<span class="lb-rank">' + (LB.rankOf(cid) === 'J' ? '🃏' : LB.rankOf(cid)) + '</span><span class="lb-suit">' + LB.suitOf(cid) + '</span></button>';
    });
    h += '</div>';
    if (myTurn) {
      var selN = App.ui.lbSel.length;
      h += '<p class="small-note mt6">카드를 1~3장 골라 기준 카드(' + LB.RANK_LABEL[s.baseRank] + ')라고 주장하세요.' + (s.lastSubmit ? ' 직전 제출이 의심스러우면 "거짓말!"을 누르세요.' : '') + '</p>';
      h += '<div class="row mt6">' +
        '<button class="btn amber" data-act="lbSubmit"' + (selN >= 1 && selN <= 3 ? '' : ' disabled') + '>🂠 뒷면으로 제출 (' + selN + '/3)</button>' +
        (s.lastSubmit && s.lastSubmit.seat !== seat ? '<button class="btn ruby" data-act="lbChallenge">🤨 거짓말! (의심)</button>' : '') +
        (s.lastSubmit && s.lastSubmit.seat !== seat && s.alive[s.lastSubmit.seat] && s.handCounts[s.lastSubmit.seat] === 0 ? '<button class="btn" data-act="lbPass">😌 통과 (의심 안 함)</button>' : '') +
        '</div>';
    } else {
      h += '<p class="felt-note center mt6">' + esc(s.names[s.turn]) + (room.seatBots[s.turn] ? ' 🤖 생각 중…' : ' 님 차례를 기다리는 중…') + '</p>';
    }
  } else {
    h += '<p class="small-note">💀 탈락했어요 — 관전 중입니다.</p>';
  }
  h += '</div>';
  if (s.log && s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-6).map(esc).join('<br>') + '</div>';
  return h;
}

/* ---------------- 10. 궁정 음모 (Coup) ---------------- */
function ctMoveLabel(m) { return { assassinate: '🗡️ 암살 — 대상 선택', steal: '⚓ 탈취 — 대상 선택', coup: '💥 쿠 — 대상 선택' }[m] || m; }
function viewCourt(room, s, seat) {
  var C = BH.Court;
  var host = BH_ROOM.isHost(room, App.me.id);
  var hcnt = function (i) { return s.players[i].handCount != null ? s.players[i].handCount : s.players[i].hand.length; };
  var h = '';
  h += '<div class="turn-bar"><span class="grow">👑 궁정 음모 · ' + (s.phase === 'act' ? esc(s.names[s.turn]) + ' 차례' : s.phase === 'result' ? '게임 종료' : '응답 대기') + '</span><span class="sub">🪙 코인 · 🎭 영향력 2장</span></div>';
  h += '<div class="player-pills">';
  s.players.forEach(function (p, i) {
    var activeSeat = s.phase === 'act' ? s.turn : (s.phase === 'response' && s.pending ? s.pending.respList[s.pending.respIdx] : -1);
    h += '<span class="ppill' + (i === activeSeat ? ' on' : '') + '">' + pdot(i) + esc(p.name) + (s.bots[i] ? ' 🤖' : '') + (i === seat ? ' <b>(나)</b>' : '') + ' · 🪙' + p.coins + ' · 🎭' + hcnt(i) + '</span>';
  });
  h += '</div>';
  if (s.phase === 'result') {
    h += '<div class="result-box"><h3>🏆 우승: ' + esc(s.names[s.result.winner] || '-') + '</h3><div class="rs-msg">최후까지 영향력을 지킨 궁정의 주인이 되었어요!</div></div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 새 판</button><button class="btn" data-act="restartAsk">대기실로</button></div>' : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
    return h;
  }
  if (s.myHand && (s.myHand.length > 0 || !hcnt(seat))) {
    h += '<div class="panel"><div class="panel-head"><h3>내 영향력 카드 (비밀)</h3><span class="sub">🪙 ' + s.players[seat].coins + ' 코인</span></div><div class="row">';
    (s.myHand || []).forEach(function (role) {
      h += '<span class="noble-chip"><b>' + C.ROLE_EMOJI[role] + ' ' + C.ROLE_LABEL[role] + '</b></span>';
    });
    if (!s.myHand || !s.myHand.length) h += '<span class="small-note">남은 영향력이 없어요 (탈락)</span>';
    h += '</div></div>';
  }
  if (s.lastReveal) {
    h += '<div class="banner ' + (s.lastReveal.truthful ? 'dark' : 'ruby') + '">🤨 ' + esc(s.names[s.lastReveal.challenger]) + ' 님의 도전 → ' + esc(s.names[s.lastReveal.by]) + ' 님의 "' + C.ROLE_EMOJI[s.lastReveal.role] + ' ' + C.ROLE_LABEL[s.lastReveal.role] + '" 주장은 ' + (s.lastReveal.truthful ? '진짜였어요!' : '거짓이었어요!') + '</div>';
  }

  if (s.phase === 'act') {
    if (s.turn === seat) {
      var me = s.players[seat];
      if (App.ui.ctAct) {
        h += '<div class="panel"><div class="panel-head"><h3>대상 선택</h3><span class="sub">' + esc(ctMoveLabel(App.ui.ctAct)) + '</span></div><div class="opt-list">';
        for (var t = 0; t < s.n; t++) {
          if (t === seat || hcnt(t) <= 0) continue;
          h += '<button class="opt-btn" data-act="ctTarget" data-t="' + t + '"><span class="ob-emoji">' + pdot(t) + '</span><span class="ob-main">' + esc(s.names[t]) + ' <span class="ob-sub">🪙' + s.players[t].coins + ' · 🎭' + hcnt(t) + '</span></span><span>👉</span></button>';
        }
        h += '</div><button class="btn ghost sm mt6" data-act="ctCancel">취소</button></div>';
      } else {
        h += '<div class="panel"><div class="panel-head"><h3>행동 선택</h3><span class="sub">🪙 ' + me.coins + ' 코인</span></div>' +
          '<div class="row">' +
          '<button class="btn" data-act="ctMove" data-m="income">💰 소득 (+1)</button>' +
          '<button class="btn" data-act="ctMove" data-m="foreignAid">🤝 원조 (+2 · 공작이 막을 수 있음)</button>' +
          '<button class="btn" data-act="ctMove" data-m="tax">👑 세금 — 공작 주장 (+3)</button>' +
          '<button class="btn" data-act="ctMove" data-m="exchange">📜 교환 — 사절 주장 (덱 2장)</button>' +
          '<button class="btn" data-act="ctMove" data-m="steal">⚓ 탈취 — 선장 주장 (2코인)</button>' +
          '<button class="btn" data-act="ctMove" data-m="assassinate"' + (me.coins >= 3 ? '' : ' disabled') + '>🗡️ 암살 — 암살자 주장 (3코인)</button>' +
          '<button class="btn ruby" data-act="ctMove" data-m="coup"' + (me.coins >= (s.coupCost || 7) ? '' : ' disabled') + '>💥 쿠 (' + (s.coupCost || 7) + '코인 · 막기 불가)</button>' +
          '</div>';
        h += '<p class="small-note mt6">주장은 거짓이어도 됩니다 — 도전당해 거짓이 들키면 영향력 1장을 잃어요.</p></div>';
      }
    } else {
      h += '<div class="curtain" style="border-style:solid"><div class="big-emoji">👑</div><h3>' + esc(s.names[s.turn]) + (s.bots[s.turn] ? ' 🤖 생각 중…' : ' 님이 행동 중…') + '</h3><p>상대의 손패는 보이지 않아요.</p></div>';
    }
  } else if (s.phase === 'response' && s.pending) {
    var pd = s.pending;
    var rs = pd.respList[pd.respIdx];
    var moveTxt = { tax: '세금(공작)', foreignAid: '원조(+2)', assassinate: '암살', steal: '탈취', exchange: '교환(사절)' }[pd.type] || pd.type;
    h += '<div class="curtain" style="border-style:solid"><div class="big-emoji">' + (pd.step === 'challenge' ? '🤨' : '🛡️') + '</div>';
    if (pd.step === 'challenge') h += '<h3>' + esc(s.names[pd.actor]) + ' 님의 "' + esc(moveTxt) + '" — 정말 ' + C.ROLE_EMOJI[pd.claim] + ' ' + C.ROLE_LABEL[pd.claim] + '일까요?</h3>';
    else if (pd.step === 'block') h += '<h3>' + esc(s.names[pd.actor]) + ' 님의 ' + esc(moveTxt) + (pd.type === 'assassinate' || pd.type === 'steal' ? ' — ' + esc(s.names[pd.target]) + ' 님이 막을까요?' : ' — 공작이 막을까요?') + '</h3>';
    else h += '<h3>' + esc(s.names[pd.blocker]) + ' 님의 "' + C.ROLE_LABEL[pd.blockClaim] + '" 막기 — 진짜일까요?</h3>';
    if (rs === seat) {
      h += '<p>👉 응답 차례예요. 화면을 다른 사람에게 보여주지 마세요.</p><div class="row center">';
      if (pd.step === 'challenge' || pd.step === 'blockChallenge') h += '<button class="btn ruby" data-act="ctChallenge">🤨 거짓말! (도전)</button>';
      if (pd.step === 'block') {
        var opts2 = pd.type === 'assassinate' ? [4] : pd.type === 'steal' ? [3, 2] : pd.type === 'foreignAid' ? [0] : [];
        opts2.forEach(function (rr) {
          h += '<button class="btn amber" data-act="ctBlock" data-role="' + rr + '">🛡️ ' + C.ROLE_LABEL[rr] + '(으)로 막기</button>';
        });
      }
      h += '<button class="btn" data-act="ctPassResp">' + (pd.step === 'block' ? '막지 않기' : '통과') + '</button></div>';
    } else {
      h += '<p>' + esc(s.names[rs]) + (s.bots[rs] ? ' 🤖 생각 중…' : ' 님의 응답을 기다리는 중…') + '</p>';
    }
    h += '</div>';
  } else if (s.phase === 'lose' && s.lose) {
    if (s.lose.seat === seat) {
      h += '<div class="curtain"><h3>💔 영향력 1장을 잃어요 — 공개할 카드를 고르세요</h3><div class="opt-list">';
      (s.myHand || []).forEach(function (role) {
        h += '<button class="opt-btn" data-act="ctLose" data-role="' + role + '"><span class="ob-emoji">' + C.ROLE_EMOJI[role] + '</span><span class="ob-main">' + C.ROLE_LABEL[role] + '</span><span>💔</span></button>';
      });
      h += '</div></div>';
    } else {
      h += '<div class="curtain"><div class="big-emoji">💔</div><h3>' + esc(s.names[s.lose.seat]) + ' 님이 영향력을 잃는 중…</h3></div>';
    }
  } else if (s.phase === 'exchange' && s.exchange) {
    if (s.exchange.seat === seat) {
      var pool = (s.myHand || []).concat(s.exchange.drawn || []);
      var keepN = (s.myHand || []).length;
      h += '<div class="curtain"><h3>📜 사절 — 손패 ' + keepN + '장을 남기고 나머지는 덱으로 돌려보내요</h3><p>남길 카드 ' + keepN + '장을 고르세요 (' + App.ui.ctKeep.length + '/' + keepN + ')</p><div class="opt-list">';
      pool.forEach(function (role, idx) {
        var on = App.ui.ctKeep.indexOf(idx) >= 0;
        h += '<button class="opt-btn' + (on ? ' on' : '') + '" data-act="ctKeep" data-i="' + idx + '"><span class="ob-emoji">' + C.ROLE_EMOJI[role] + '</span><span class="ob-main">' + C.ROLE_LABEL[role] + '</span><span>' + (on ? '✅' : '') + '</span></button>';
      });
      h += '</div><button class="btn amber big mt6" data-act="ctExPick"' + (App.ui.ctKeep.length === keepN ? '' : ' disabled') + '>이 카드들 남기기</button></div>';
    } else {
      h += '<div class="curtain"><div class="big-emoji">📜</div><h3>' + esc(s.names[s.exchange.seat]) + ' 님이 사절로 손패를 교체 중…</h3></div>';
    }
  }
  h += '<div class="panel"><div class="panel-head"><h3>역할 안내 (5종)</h3><span class="sub">역할당 3장 · 15장 덱</span></div>';
  C.ROLE_DEFS.forEach(function (R) {
    h += '<div class="ct-role"><b>' + R.emoji + ' ' + R.name + '</b> — ' + esc(R.short) + '</div>';
  });
  h += '</div>';
  if (s.log && s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-6).map(esc).join('<br>') + '</div>';
  return h;
}

/* ---------------- 11. 비밀 편지 (Love Letter) ---------------- */
function viewLetter(room, s, seat) {
  var L = BH.Letter;
  var host = BH_ROOM.isHost(room, App.me.id);
  var h = '';
  h += '<div class="turn-bar"><span class="grow">💌 비밀 편지 · 라운드 ' + s.round + ' · 목표 ' + s.goal + '승</span><span class="sub">🎯 라운드 승리 = 토큰 1</span></div>';
  h += '<div class="player-pills">';
  for (var i = 0; i < s.n; i++) {
    h += '<span class="ppill' + (i === s.turn && s.phase === 'play' ? ' on' : '') + '">' + pdot(i) + esc(s.names[i]) + (s.bots[i] ? ' 🤖' : '') + (i === seat ? ' <b>(나)</b>' : '') + ' · 🏅' + s.tokens[i] + (s.out[i] ? ' ☠️' : '') + (s.protected[i] ? ' 🛡️' : '') + '</span>';
  }
  h += '</div>';

  if (s.phase === 'result') {
    h += '<div class="result-box"><h3>🏆 우승: ' + s.result.winners.map(function (w) { return esc(s.names[w]); }).join(', ') + '</h3><div class="rs-msg">목표 ' + s.goal + '승 달성!</div>';
    h += '<table class="res-table"><tr><th>이름</th><th class="num">토큰</th></tr>' + s.names.map(function (n2, i2) {
      return '<tr class="' + (s.result.winners.indexOf(i2) >= 0 ? 'win' : '') + '"><td>' + pdot(i2) + ' ' + esc(n2) + '</td><td class="num"><b>' + s.tokens[i2] + '</b></td></tr>';
    }).join('') + '</table></div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 새 판</button><button class="btn" data-act="restartAsk">대기실로</button></div>' : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
    return h;
  }
  if (s.phase === 'roundEnd') {
    var rr = s.roundResult || { winners: [], reason: '' };
    h += '<div class="result-box"><h3>🎉 라운드 ' + s.round + ' 승리: ' + rr.winners.map(function (w) { return esc(s.names[w]); }).join(', ') + '</h3><div class="rs-msg">' + esc(rr.reason) + '</div>';
    h += '<div class="opt-list">' + s.names.map(function (n2, i2) {
      var hand = (s.hands[i2] || []);
      var rk = hand.length ? hand[0] : -1;
      var info = rk >= 0 ? L.CARD_INFO[rk] : null;
      return '<div class="opt-btn" style="cursor:default"><span class="ob-emoji">' + (info ? info.emoji : (s.out[i2] ? '💀' : '–')) + '</span><span class="ob-main">' + esc(n2) + ' <span class="ob-sub">' + (info ? rk + ' ' + info.name : (s.out[i2] ? '탈락' : '카드 없음')) + ' · 토큰 ' + s.tokens[i2] + '</span></span></div>';
    }).join('') + '</div></div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="ltNextRound">🔄 다음 라운드</button></div>' : '<p class="felt-note center">방장이 다음 라운드를 시작해요.</p>';
    return h;
  }

  var myHand = s.myHand || [];
  if (s.lastPeek && s.lastPeek.forSeat === seat) {
    var pk = L.CARD_INFO[s.lastPeek.rank];
    h += '<div class="banner amber">👁 살짝 봤어요 — ' + esc(s.names[s.lastPeek.target]) + ' 님의 카드: <b>' + s.lastPeek.rank + ' ' + pk.name + '</b> ' + pk.emoji + ' <button class="btn sm" data-act="ltPeekOk">확인</button></div>';
  }
  h += '<div class="panel"><div class="panel-head"><h3>내 손패 (' + myHand.length + ')</h3><span class="sub">' + (s.turn === seat ? '내 차례 — 카드 1장을 내세요' : esc(s.names[s.turn]) + (s.bots[s.turn] ? ' 🤖 생각 중…' : ' 님 차례')) + '</span></div>';
  if (myHand.length) {
    h += '<div class="lt-hand">';
    myHand.forEach(function (rk) {
      var info = L.CARD_INFO[rk];
      h += '<div class="lt-card"><div class="lt-top"><span class="lt-num">' + rk + '</span><span class="lt-emoji">' + info.emoji + '</span></div><div class="lt-name">' + info.name + '</div><div class="lt-text">' + esc(info.text) + '</div>' +
        (s.turn === seat ? '<button class="btn sm amber block mt6" data-act="ltPick" data-card="' + rk + '">이 카드 내기</button>' : '') + '</div>';
    });
    h += '</div>';
    if (s.turn === seat && App.ui.ltSel) {
      var sel = App.ui.ltSel, sc = L.CARD_INFO[sel.card];
      var needT = [1, 2, 3, 5, 6, 9].indexOf(sel.card) >= 0;
      h += '<div class="sel-detail"><span class="sd-title">' + sc.emoji + ' ' + sc.name + ' — ' + esc(sc.text) + '</span>';
      if (needT && sel.target === -1) {
        h += '<div class="small-note" style="margin-bottom:5px">대상을 고르세요' + (sel.card === 5 ? ' (본인도 가능)' : '') + '</div><div class="row">';
        for (var t2 = 0; t2 < s.n; t2++) {
          if (sel.card !== 5 && t2 === seat) continue;
          if (s.out[t2] || (s.handCounts[t2] || 0) <= 0) continue;
          if (s.protected[t2] && t2 !== seat) continue;
          h += '<button class="btn sm" data-act="ltTarget" data-t="' + t2 + '">' + pdot(t2) + esc(s.names[t2]) + '</button>';
        }
        h += '</div>';
      }
      if (sel.card === 1 && sel.target !== -1 && sel.guess === -1) {
        h += '<div class="small-note" style="margin-top:8px;margin-bottom:5px">2~8 중 추측할 번호</div><div class="row center">';
        for (var g = 2; g <= 8; g++) h += '<button class="btn sm" data-act="ltGuess" data-g="' + g + '">' + g + '</button>';
        h += '</div>';
      }
      var ready = !needT || (sel.target !== -1 && (sel.card !== 1 || sel.guess !== -1));
      h += '<div class="row mt10"><button class="btn amber" data-act="ltSubmit"' + (ready ? '' : ' disabled') + '>✅ 이 카드 내기</button><button class="btn ghost" data-act="ltCancel">취소</button></div></div>';
    }
  } else {
    h += '<p class="small-note">' + (s.out[seat] ? '💀 이번 라운드에서 탈락했어요.' : '카드가 없어요.') + '</p>';
  }
  h += '</div>';
  if (s.lastAction) {
    var la = L.CARD_INFO[s.lastAction.card];
    h += '<div class="screen-note">마지막 카드: <b>' + esc(s.names[s.lastAction.actor]) + '</b> — ' + la.emoji + ' ' + la.name +
      (s.lastAction.target >= 0 ? ' → ' + esc(s.names[s.lastAction.target]) : ' (효과 없음)') + (s.lastAction.card === 1 && s.lastAction.guess >= 0 ? ' (' + s.lastAction.guess + ' 추측)' : '') + '</div>';
  }
  if (s.log && s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-5).map(esc).join('<br>') + '</div>';
  h += '<div class="panel"><div class="panel-head"><h3>카드 안내</h3><span class="sub">' + (s.n >= 5 ? '확장 0~9 · 21장' : '1~8 · 16장') + '</span></div>';
  L.CARD_INFO.forEach(function (ci) {
    if (s.n < 5 && (ci.rank === 0 || ci.rank === 9)) return;
    h += '<div class="ct-role"><b>' + ci.rank + ' ' + ci.emoji + ' ' + ci.name + '</b> — ' + esc(ci.text) + '</div>';
  });
  h += '</div>';
  return h;
}

/* ---------------- 12. 숫자 6줄 (6 Nimmt!) ---------------- */
function sxRowHtml(row, opts) {
  var h = '<div class="sx-row' + (opts && opts.pickBtn ? ' pickable' : '') + '">';
  row.forEach(function (v) {
    var pen = BH.Sixline.penaltyOf(v);
    h += '<span class="sx-card p' + pen + '"><b>' + v + '</b><i>' + '🐮'.repeat(pen) + '</i></span>';
  });
  if (opts && opts.pickBtn) {
    h += '<button class="btn sm amber" data-act="sxPickRow" data-r="' + opts.r + '">가져오기 (+' + BH.Sixline.rowPenalty(row) + '점)</button>';
  }
  return h + '</div>';
}
function viewSixline(room, s, seat) {
  var host = BH_ROOM.isHost(room, App.me.id);
  var h = '';
  h += '<div class="turn-bar"><span class="grow">🔢 숫자 6줄 · 라운드 ' + s.round + '/' + s.maxRounds + '</span><span class="sub">🎯 최저 벌점 우승</span></div>';
  h += '<div class="player-pills">';
  for (var i = 0; i < s.n; i++) {
    h += '<span class="ppill' + ((s.phase === 'pickRow' && s.pickRow && s.pickRow.seat === i) ? ' on' : '') + '">' + pdot(i) + esc(s.names[i]) + (s.bots[i] ? ' 🤖' : '') + (i === seat ? ' <b>(나)</b>' : '') + ' · 🐮' + s.totals[i] + (s.roundScores[i] ? ' <b>(+' + s.roundScores[i] + ')</b>' : '') + '</span>';
  }
  h += '</div>';

  if (s.phase === 'result') {
    var ord = s.names.map(function (n2, i2) { return { i: i2, n: n2, t: s.totals[i2] }; }).sort(function (a, b) { return a.t - b.t; });
    h += '<div class="result-box"><h3>🏆 우승: ' + s.result.winners.map(function (w) { return esc(s.names[w]); }).join(', ') + '</h3><div class="rs-msg">최저 벌점 ' + s.result.min + '점!</div>' +
      '<table class="res-table"><tr><th>순위</th><th>이름</th><th class="num">총 벌점</th></tr>';
    ord.forEach(function (r, k) {
      var win = s.result.winners.indexOf(r.i) >= 0;
      h += '<tr class="' + (win ? 'win' : '') + '"><td>' + (win ? '🏆' : (k + 1)) + '</td><td>' + pdot(r.i) + ' ' + esc(r.n) + '</td><td class="num"><b>' + r.t + '</b></td></tr>';
    });
    h += '</table></div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button><button class="btn" data-act="restartAsk">대기실로</button></div>' : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
    return h;
  }
  if (s.phase === 'roundEnd') {
    var lr = s.lastRound || { picks: [], gains: [] };
    h += '<div class="result-box"><h3>라운드 ' + s.round + ' 종료</h3>';
    h += '<div class="small-note" style="margin-bottom:6px">' + s.names.map(function (n2, i2) { return esc(n2) + ' ' + (lr.picks[i2] != null ? lr.picks[i2] : '-') + ' (+' + (lr.gains[i2] || 0) + ')'; }).join(' · ') + '</div>';
    h += '<table class="res-table"><tr><th>이름</th><th class="num">누적 벌점</th></tr>' + s.names.map(function (n2, i2) { return '<tr><td>' + pdot(i2) + ' ' + esc(n2) + '</td><td class="num"><b>' + s.totals[i2] + '</b></td></tr>'; }).join('') + '</table></div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="sxNextRound">🔄 라운드 ' + (s.round + 1) + ' 시작</button></div>' : '<p class="felt-note center">방장이 다음 라운드를 시작해요.</p>';
    return h;
  }

  h += '<div class="panel"><div class="panel-head"><h3>4개 줄</h3><span class="sub">내 카드보다 작은 끝값 중 가장 큰 줄에 붙어요 · 6번째 칸이면 줄을 먹어요</span></div>';
  for (var r = 0; r < 4; r++) {
    var canPick = s.phase === 'pickRow' && s.pickRow && s.pickRow.seat === seat;
    h += sxRowHtml(s.rows[r], { r: r, pickBtn: canPick });
  }
  h += '</div>';
  if (s.phase === 'pickRow' && s.pickRow) {
    h += '<div class="banner ' + (s.pickRow.seat === seat ? 'ruby' : 'dark') + '">' + (s.pickRow.seat === seat ? '👉 ' + s.pickRow.card + '은(는) 어느 줄보다도 작아요! 가져올 줄을 하나 고르세요.' : esc(s.names[s.pickRow.seat]) + ' 님이 ' + s.pickRow.card + '로 줄을 고르는 중…') + '</div>';
  }
  if (s.phase === 'reveal') h += '<div class="banner dark">카드 공개 · 차례대로 배치 중…</div>';
  var hand = s.hands[seat] || [];
  var picked = s.picked[seat];
  h += '<div class="panel"><div class="panel-head"><h3>내 손패 (' + hand.length + '장)</h3><span class="sub">' + (s.phase === 'choose' ? (picked != null ? '제출 완료 — 다른 사람 기다리는 중' : '카드 1장 비밀 선택') : '') + '</span></div>';
  h += '<div class="sx-hand">';
  hand.forEach(function (v) {
    var pen = BH.Sixline.penaltyOf(v);
    var can = s.phase === 'choose' && picked == null;
    h += '<button class="sx-card p' + pen + (can ? ' btnable' : '') + '" data-act="sxPick" data-v="' + v + '"' + (can ? '' : ' disabled') + '><b>' + v + '</b><i>' + '🐮'.repeat(pen) + '</i></button>';
  });
  h += '</div>';
  if (picked != null && s.phase === 'choose') h += '<p class="small-note center mt6">내가 낸 카드: <b>' + picked + '</b> — 다른 사람을 기다리는 중…</p>';
  h += '</div>';
  if (s.log && s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-5).map(esc).join('<br>') + '</div>';
  return h;
}

/* ---------------- 13. 컵케이크 타임! (Muffin Time) ---------------- */
function mfCardHtml(cid, ctx) {
  var d = BH.Muffin.defOf(cid);
  var cls = 'mc-card mc-' + d.type + (ctx && ctx.sel ? ' sel' : '');
  var h = '<div class="' + cls + '"><div class="mc-top"><span class="mc-emoji">' + d.emoji + '</span><span class="mc-type">' + BH.Muffin.TYPE_LABEL[d.type] + '</span></div>' +
    '<div class="mc-name">' + esc(d.name) + '</div><div class="mc-text">' + esc(d.text) + '</div>';
  if (ctx && ctx.actions) h += '<div class="mc-actions">' + ctx.actions + '</div>';
  return h + '</div>';
}
function mfHandSection(s, seat, hand, myTurn, full) {
  var h = '<div class="panel"><div class="panel-head"><h3>내 손패 (' + hand.length + '장)</h3><span class="sub">' + (s.declared[seat] ? '🍰 ' + (s.declareN || 10) + '장 선언 중!' : '정확히 ' + (s.declareN || 10) + '장을 맞추면 선언!') + '</span></div>';
  if (full && full.traps && full.traps[seat] && full.traps[seat].length) {
    h += '<div class="small-note" style="margin-bottom:6px;font-weight:800">내 함정 존 (' + full.traps[seat].length + '/3 · 뒷면)</div><div class="mc-grid">';
    full.traps[seat].forEach(function (cid) { h += mfCardHtml(cid, {}); });
    h += '</div>';
  }
  h += '<div class="mc-grid">';
  hand.forEach(function (cid, idx) {
    var d = BH.Muffin.defOf(cid);
    var actions = '';
    if (myTurn && full && !full.actionDone) {
      if (d.type === 'action') {
        actions = '<button class="btn sm amber" data-act="mfPick" data-i="' + idx + '">' + (d.target ? '▶ 사용 (대상 선택)' : '▶ 사용') + '</button>';
      } else if (d.type === 'trap' && !full.trapPlaced && full.traps[seat].length < 3) {
        actions = '<button class="btn sm" data-act="mfTrap" data-i="' + idx + '">🪤 설치</button>';
      }
    }
    if (myTurn && hand.length > 10) {
      actions += '<button class="btn sm" data-act="mfShed" data-i="' + idx + '">🗑️ 버리기</button>';
    }
    h += mfCardHtml(cid, { sel: App.ui.mfCard === cid, actions: actions });
  });
  h += '</div>';
  if (myTurn && full && App.ui.mfCard != null) {
    var cid2 = App.ui.mfCard, d2 = BH.Muffin.defOf(cid2);
    if (hand.indexOf(cid2) >= 0 && d2.target) {
      h += '<div class="sel-detail"><span class="sd-title">' + d2.emoji + ' ' + esc(d2.name) + ' — 대상 선택</span><div class="row">';
      for (var t = 0; t < s.n; t++) {
        if (t === seat) continue;
        if (d2.fx === 'removeTrap') { if (!s.trapCounts[t]) continue; }
        else if (!s.handCounts[t]) continue;
        h += '<button class="btn sm" data-act="mfTarget" data-t="' + t + '">' + pdot(t) + esc(s.names[t]) + ' (' + (d2.fx === 'removeTrap' ? '🪤' + s.trapCounts[t] : '🃏' + s.handCounts[t]) + ')</button>';
      }
      h += '<button class="btn sm ghost" data-act="mfCancel">취소</button></div></div>';
    }
  }
  h += '</div>';
  if (s.log && s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-6).map(esc).join('<br>') + '</div>';
  return h;
}
function viewMuffin(room, s, seat) {
  var host = BH_ROOM.isHost(room, App.me.id);
  var hand = s.hands[seat] || [];
  var myTurn = s.phase === 'play' && s.turn === seat;
  var h = '';
  h += '<div class="turn-bar"><span class="grow">🧁 컵케이크 타임! · ' + (s.phase === 'result' ? '게임 종료' : s.phase === 'response' ? '🟨 반격 대기' : '⏳ ' + esc(s.names[s.turn]) + (s.bots[s.turn] ? ' 🤖 생각 중…' : ' 차례')) + '</span><span class="sub">내 손패 ' + hand.length + '장</span></div>';
  h += '<div class="player-pills">';
  for (var i = 0; i < s.n; i++) {
    h += '<span class="ppill' + (i === s.turn && s.phase === 'play' ? ' on' : '') + '">' + pdot(i) + esc(s.names[i]) + (s.bots[i] ? ' 🤖' : '') + (i === seat ? ' <b>(나)</b>' : '') + ' · 🃏' + s.handCounts[i] + (s.declared[i] ? ' 🍰' + (s.declareN || 10) + '장!' : '') + (s.trapCounts[i] ? ' · 🪤' + s.trapCounts[i] : '') + '</span>';
  }
  h += '</div>';
  if (s.phase === 'result') {
    h += '<div class="result-box"><h3>🏆 ' + esc(s.names[s.result.winner]) + ' 우승!</h3><div class="rs-msg">' + esc(s.result.reason) + '</div></div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button><button class="btn" data-act="restartAsk">대기실로</button></div>' : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
    return h;
  }
  for (var d2 = 0; d2 < s.n; d2++) {
    if (s.declared[d2]) h += '<div class="banner amber">🍰 <b>' + esc(s.names[d2]) + '</b> 님이 "컵케이크 타임!" 선언 — 다음 자기 턴까지 ' + (s.declareN || 10) + '장을 지키면 우승!</div>';
  }
  if (s.phase === 'response' && s.response) {
    var rp = s.response, tk = rp.task;
    var fxTxt = tk.fx === 'discard' ? '손패 ' + tk.n + '장 버리기' : '손패 ' + tk.n + '장 뺏기';
    if (rp.target === seat) {
      h += '<div class="panel"><div class="panel-head"><h3>🟨 반격 대기! ' + esc(s.names[rp.source]) + ' 님이 나에게 ' + fxTxt + '</h3><span class="sub">반격 카드를 써서 막아보세요</span></div>';
      var counters = hand.filter(function (cid) { return BH.Muffin.defOf(cid).type === 'counter'; });
      h += '<div class="mc-grid">';
      counters.forEach(function (cid) {
        var d = BH.Muffin.defOf(cid);
        h += '<button class="mc-card mc-counter" data-act="mfCounter" data-c="' + cid + '"><div class="mc-top"><span class="mc-emoji">' + d.emoji + '</span><span class="mc-type">반격</span></div><div class="mc-name">' + esc(d.name) + '</div><div class="mc-text">' + esc(d.text) + '</div><div class="mc-actions"><span class="btn sm amber">이 반격 사용</span></div></button>';
      });
      h += '</div><button class="btn mt6" data-act="mfPassResp">그냥 받기 (' + fxTxt + ')</button></div>';
      return h + mfHandSection(s, seat, hand, false);
    }
    h += '<div class="curtain" style="border-style:solid"><div class="big-emoji">🟨</div><h3>' + esc(s.names[rp.target]) + ' 님이 반격을 고민 중…</h3><p>' + esc(s.names[rp.source]) + ' 님의 ' + fxTxt + '</p></div>';
  }
  if (myTurn) {
    h += '<div class="panel"><div class="panel-head"><h3>내 차례</h3><span class="sub">' + (s.actionDone ? '✅ 이번 턴 행동 완료' : '행동 1번: 카드 뽑기 OR 행동 카드 1장 (+ 함정 설치는 옵션)') + '</span></div>';
    h += '<div class="row">' +
      '<button class="btn amber" data-act="mfDraw"' + (s.actionDone ? ' disabled' : '') + '>🃏 카드 1장 뽑기</button>' +
      '<button class="btn" data-act="mfPass"' + (s.actionDone ? ' disabled' : '') + '>⏭ 턴 넘기기' + (s.declared[seat] ? ' (' + (s.declareN || 10) + '장 유지!)' : '') + '</button>' +
      '</div>';
    if (s.actionDone) h += '<p class="small-note mt6">이번 턴 행동을 마쳤어요. 곧 다음 사람 차례로 넘어갑니다…</p>';
    if (!s.trapPlaced && s.traps[seat].length < 3) h += '<p class="small-note mt6">🪤 손에 있는 함정 카드는 이번 턴에 1장까지 뒷면으로 설치할 수 있어요 (최대 3장 · 현재 ' + s.traps[seat].length + '장).</p>';
    if (s.declared[seat] && hand.length === (s.declareN || 10)) h += '<p class="small-note mt6"><b>🍰 ' + (s.declareN || 10) + '장 선언 중!</b> 카드를 뽑거나 쓰면 ' + (s.declareN || 10) + '장이 깨져요. "턴 넘기기"로 한 바퀴를 버텨내세요!</p>';
    h += '</div>';
  } else if (s.phase === 'play') {
    h += '<p class="felt-note center">' + esc(s.names[s.turn]) + (s.bots[s.turn] ? ' 🤖 생각 중…' : ' 님 차례를 기다리는 중…') + '</p>';
  }
  return h + mfHandSection(s, seat, hand, myTurn, s);
}

/* ---------------- 14. 벌레 포커 (바퀴벌레 포커) ---------------- */
function viewRoach(room, s, seat) {
  var R = BH.Roach;
  var host = BH_ROOM.isHost(room, App.me.id);
  var h = '';
  h += '<div class="turn-bar"><span class="grow">🪳 벌레 포커 · 같은 벌레 ' + (s.loseCount || 4) + '장을 앞에 모으면 패배!</span><span class="sub">🂠 내 손패 ' + ((s.handCounts && s.handCounts[seat]) || 0) + '장</span></div>';
  h += '<div class="player-pills">';
  for (var i = 0; i < s.n; i++) {
    var tb = {};
    (s.table[i] || []).forEach(function (t) { tb[t] = (tb[t] || 0) + 1; });
    var near = false, dead = false;
    for (var t in tb) { if (tb[t] >= 4) dead = true; else if (tb[t] === 3) near = true; }
    var active = (s.phase === 'pass' && s.turn === i) || (s.phase === 'pending' && s.pending && s.pending.to === i);
    h += '<span class="ppill' + (active ? ' on' : '') + '">' + pdot(i) + esc(s.names[i]) + (room.seatBots[i] ? ' 🤖' : '') + (i === seat ? ' <b>(나)</b>' : '') +
      ' · 🃏' + s.handCounts[i] + ' · 앞 ' + (s.table[i] || []).length + (near ? ' ⚠️' : '') + (dead ? ' ☠️' : '') + '</span>';
  }
  h += '</div>';

  if (s.phase === 'result' || s.over) {
    h += '<div class="result-box"><h3>💀 ' + esc(s.names[s.result.loser]) + ' 패배!</h3><div class="rs-msg">' + esc(s.result.reason) + '</div>' +
      '<div class="small-note center">🏆 승리: ' + s.result.winners.map(function (w) { return esc(s.names[w]); }).join(', ') + '</div></div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button><button class="btn" data-act="restartAsk">대기실로</button></div>'
      : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
    return h;
  }

  if (s.lastReveal) {
    var lr = s.lastReveal;
    h += '<div class="banner ' + (lr.truthful ? 'dark' : 'ruby') + '">⚖️ ' + esc(s.names[lr.judge]) + ' 판정: "' + R.BUGS[lr.claim].name + '" → 실제 ' + R.BUGS[lr.card].emoji + ' ' + R.BUGS[lr.card].name +
      ' · ' + (lr.correct ? '정답!' : '오답!') + ' → ' + esc(s.names[lr.loser]) + ' 앞에 놓임</div>';
  }

  if (s.phase === 'pending' && s.pending) {
    var pd = s.pending;
    var pathTxt = pd.path.map(function (x) { return esc(s.names[x]); }).join(' → ');
    h += '<div class="panel"><div class="panel-head"><h3>🂠 ' + esc(s.names[pd.from]) + ' 님의 주장: "이건 ' + R.BUGS[pd.claim].emoji + ' ' + esc(R.BUGS[pd.claim].name) + '"</h3><span class="sub">' + pathTxt + '</span></div>';
    if (seat === pd.to) {
      if (pd.peeked === seat && pd.card != null) {
        var def = R.BUGS[pd.card];
        h += '<div class="banner amber">👀 몰래 봤어요 — 진짜 정체는 <b>' + def.emoji + ' ' + esc(def.name) + '</b></div>';
        var tg = [];
        for (var q = 0; q < s.n; q++) if (q !== seat && pd.path.indexOf(q) < 0) tg.push(q);
        h += '<div class="small-note" style="margin:6px 0 5px;font-weight:800">넘길 사람</div><div class="row wrap">';
        tg.forEach(function (q2) {
          h += '<button class="chip' + (App.ui.rqTo === q2 ? ' on' : '') + '" data-act="rqPassTo" data-t="' + q2 + '">' + pdot(q2) + esc(s.names[q2]) + '</button>';
        });
        h += '</div><div class="small-note" style="margin:8px 0 5px;font-weight:800">주장할 벌레</div><div class="chip-row">';
        R.BUGS.slice(0, s.typeCount).forEach(function (b) {
          h += '<button class="chip sm' + (App.ui.rqClaim === b.id ? ' on' : '') + '" data-act="rqPassClaim" data-v="' + b.id + '">' + b.emoji + ' ' + esc(b.name) + '</button>';
        });
        h += '</div><button class="btn amber big block mt10" data-act="rqPassOn"' + (App.ui.rqTo != null && App.ui.rqClaim != null ? '' : ' disabled') + '>🂠 뒷면으로 넘기기</button>';
      } else {
        h += '<p class="small-note">진짜인지 거짓인지 맞혀 보세요! 틀리면 내 앞에, 맞히면 보낸 사람 앞에 앞면으로 놓여요.</p>';
        h += '<div class="row"><button class="btn amber" data-act="rqJudge" data-v="true">✅ 진짜야</button><button class="btn ruby" data-act="rqJudge" data-v="false">❌ 거짓이야</button></div>';
        var canPass = false;
        for (var q3 = 0; q3 < s.n; q3++) if (q3 !== seat && pd.path.indexOf(q3) < 0) canPass = true;
        if (canPass) h += '<button class="btn mt10 block" data-act="rqPeek">👀 몰래 보고 다른 사람에게 넘기기</button>';
        else h += '<p class="small-note mt6">아직 안 본 사람이 없어 판정만 할 수 있어요.</p>';
      }
    } else {
      h += '<p class="small-note">' + esc(s.names[pd.to]) + (room.seatBots[pd.to] ? ' 🤖 생각 중…' : ' 님이 판정/전달 중…') + '</p>';
    }
    h += '</div>';
  } else if (s.phase === 'pass') {
    if (s.turn === seat) {
      var hand = s.hands[seat] || [];
      h += '<div class="panel"><div class="panel-head"><h3>내 손패 (' + hand.length + '장)</h3><span class="sub">넘길 벌레 1장을 고르세요</span></div><div class="rq-hand">';
      hand.forEach(function (t, idx) {
        h += '<button class="rq-card' + (App.ui.rqCard === idx ? ' sel' : '') + '" data-act="rqPick" data-i="' + idx + '"><span class="rq-emoji">' + R.BUGS[t].emoji + '</span><span class="rq-name">' + esc(R.BUGS[t].name) + '</span></button>';
      });
      h += '</div>';
      if (App.ui.rqCard != null && hand[App.ui.rqCard] != null) {
        h += '<div class="small-note" style="margin:8px 0 5px;font-weight:800">받을 사람</div><div class="row wrap">';
        for (var q4 = 0; q4 < s.n; q4++) if (q4 !== seat) h += '<button class="chip' + (App.ui.rqTo === q4 ? ' on' : '') + '" data-act="rqTarget" data-t="' + q4 + '">' + pdot(q4) + esc(s.names[q4]) + '</button>';
        h += '</div><div class="small-note" style="margin:8px 0 5px;font-weight:800">🐛 주장할 벌레 (거짓말해도 돼요!)</div><div class="chip-row">';
        R.BUGS.slice(0, s.typeCount).forEach(function (b) {
          h += '<button class="chip sm' + (App.ui.rqClaim === b.id ? ' on' : '') + '" data-act="rqClaim" data-v="' + b.id + '">' + b.emoji + ' ' + esc(b.name) + '</button>';
        });
        h += '</div><button class="btn amber big block mt10" data-act="rqSubmit"' + (App.ui.rqTo != null && App.ui.rqClaim != null ? '' : ' disabled') + '>🂠 "이건 ';
        h += (App.ui.rqClaim != null ? esc(R.BUGS[App.ui.rqClaim].name) : '?') + '"이라고 넘기기</button>';
      }
      h += '</div>';
    } else {
      h += '<p class="felt-note center">' + esc(s.names[s.turn]) + (room.seatBots[s.turn] ? ' 🤖 생각 중…' : ' 님이 카드를 고르는 중…') + '</p>';
    }
  }

  h += '<div class="panel"><div class="panel-head"><h3>앞면으로 쌓인 벌레</h3><span class="sub">같은 벌레 ' + (s.loseCount || 4) + '장 = 패배</span></div>';
  for (var p = 0; p < s.n; p++) {
    h += '<div class="rq-row"><span class="rq-who">' + pdot(p) + ' ' + esc(s.names[p]) + '</span><span class="rq-table">';
    if (!(s.table[p] || []).length) h += '<span class="small-note">(없음)</span>';
    (s.table[p] || []).forEach(function (t) { h += '<span class="rq-mini" title="' + esc(R.BUGS[t].name) + '">' + R.BUGS[t].emoji + '</span>'; });
    h += '</span></div>';
  }
  h += '</div>';
  if (s.log && s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-6).map(esc).join('<br>') + '</div>';
  return h;
}

/* ---------------- 15. 컬러 원카드 (우노) ---------------- */
function unoLabel(d) {
  if (d.v === 'skip') return '⛔<small>스킵</small>';
  if (d.v === 'rev') return '🔄<small>리버스</small>';
  if (d.v === 'd2') return '+2';
  if (d.v === 'wild') return '🌈<small>색 변경</small>';
  if (d.v === 'wild4') return '+4<small>와일드</small>';
  return d.v;
}
function unoCardHtml(id) {
  var d = BH.Uno.cardOf(id);
  return '<div class="un-card un-c' + (d.c === 4 ? 'w' : d.c) + '">' + unoLabel(d) + '</div>';
}
function viewUno(room, s, seat) {
  var UN = BH.Uno;
  var host = BH_ROOM.isHost(room, App.me.id);
  var hand = s.hands[seat] || [];
  var myTurn = !s.over && s.turn === seat;
  var top = s.discard[s.discard.length - 1];
  var h = '';
  h += '<div class="turn-bar"><span class="grow">🌈 컬러 원카드 · ' + (s.over ? '게임 종료' : myTurn ? '👉 내 차례' : esc(s.names[s.turn]) + (room.seatBots[s.turn] ? ' 🤖 생각 중…' : ' 차례')) + '</span><span class="sub">' + (s.dir === 1 ? '↻ 시계 방향' : '↺ 반시계 방향') + ' · ' + (s.decks > 1 ? '2벌 덱' : '1벌 덱') + '</span></div>';
  h += '<div class="player-pills">';
  for (var i = 0; i < s.n; i++) {
    h += '<span class="ppill' + (s.turn === i && !s.over ? ' on' : '') + '">' + pdot(i) + esc(s.names[i]) + (room.seatBots[i] ? ' 🤖' : '') + (i === seat ? ' <b>(나)</b>' : '') + ' · 🃏' + s.handCounts[i] + (s.unoDeclared[i] ? ' 📣원카드' : '') + '</span>';
  }
  h += '</div>';
  if (s.over) {
    h += '<div class="result-box"><h3>🏆 ' + esc(s.names[s.result.winner]) + ' 우승!</h3><div class="rs-msg">' + esc(s.result.reason) + '</div>' +
      '<table class="res-table"><tr><th>이름</th><th class="num">남은 카드</th></tr>' + s.names.map(function (n2, i2) {
        return '<tr class="' + (i2 === s.result.winner ? 'win' : '') + '"><td>' + pdot(i2) + ' ' + esc(n2) + '</td><td class="num"><b>' + s.handCounts[i2] + '</b></td></tr>';
      }).join('') + '</table></div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button><button class="btn" data-act="restartAsk">대기실로</button></div>'
      : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
    return h;
  }
  h += '<div class="panel un-center"><div class="un-pile">' +
    '<div class="un-top-wrap">' + unoCardHtml(top) + '<span class="un-color-dot un-c' + s.color + '"></span></div>' +
    '<div class="un-deckbox"><div class="un-deck">🂠<small>' + s.deckCount + '장</small></div></div>' +
    '</div>';
  h += '<div class="row center mt6"><span class="noble-chip">현재 색: <b>' + UN.COLOR_KR[UN.COLORS[s.color]] + '</b></span>' +
    (s.drawStack > 0 ? '<span class="noble-chip" style="background:#b23a48;color:#fff"><b>+' + s.drawStack + ' 누적!</b> 스택 가능</span>' : '') + '</div></div>';
  if (s.unoPending >= 0 && !s.unoDeclared[s.unoPending]) {
    if (s.unoPending === seat) h += '<div class="banner amber">📣 카드가 1장! "원카드!"를 외치세요! <button class="btn sm amber" data-act="unUno">📣 원카드!</button></div>';
    else h += '<div class="banner ruby">👀 <b>' + esc(s.names[s.unoPending]) + '</b> 님이 원카드를 안 외쳤어요! <button class="btn sm ruby" data-act="unCatch">✋ 잡았다! (+2장)</button></div>';
  }
  h += '<div class="panel"><div class="panel-head"><h3>내 손패 (' + hand.length + '장)</h3><span class="sub">' +
    (myTurn ? (s.hasDrawn ? '뽑은 카드만 낼 수 있어요' : '낼 카드를 고르세요') : esc(s.names[s.turn]) + (room.seatBots[s.turn] ? ' 🤖 생각 중…' : ' 님 차례')) + '</span></div>';
  if (myTurn && hand.length === 2) {
    h += '<label class="switch" style="margin-bottom:8px"><input type="checkbox" data-chg="unoDeclare" ' + (App.ui.unoDeclare ? 'checked' : '') + '> 📣 원카드! 외치기 (안 외치면 벌칙 2장!)</label>';
  }
  h += '<div class="un-hand">';
  hand.forEach(function (cid) {
    var d = UN.cardOf(cid);
    var okPlay = myTurn && UN.canPlay(s, cid) && (!s.hasDrawn || cid === s.drawnCard);
    h += '<button class="un-card un-c' + (d.c === 4 ? 'w' : d.c) + (App.ui.unoSel === cid ? ' sel' : '') + (okPlay ? '' : ' dim') + '" data-act="unPick" data-c="' + cid + '"' + (okPlay ? '' : ' disabled') + '>' + unoLabel(d) + '</button>';
  });
  h += '</div>';
  if (App.ui.unoSel != null && hand.indexOf(App.ui.unoSel) >= 0 && UN.cardOf(App.ui.unoSel).c === 4) {
    h += '<div class="sel-detail"><span class="sd-title">🌈 ' + (UN.cardOf(App.ui.unoSel).v === 'wild4' ? '+4 와일드' : '와일드') + ' — 바꿀 색을 고르세요</span><div class="row center">';
    UN.COLOR_KR.forEach(function (nm, ci) {
      h += '<button class="chip un-pick-c un-c' + ci + (App.ui.unoColor === ci ? ' on' : '') + '" data-act="unColor" data-v="' + ci + '">' + nm + '</button>';
    });
    h += '</div><div class="row mt6"><button class="btn amber" data-act="unPlayWild"' + (App.ui.unoColor == null ? ' disabled' : '') + '>이 색으로 내기</button><button class="btn ghost sm" data-act="unCancel">취소</button></div></div>';
  }
  if (myTurn) {
    h += '<div class="row mt6">';
    if (!s.hasDrawn) h += '<button class="btn" data-act="unDraw">🃏 카드 1장 뽑기' + (s.drawStack > 0 ? ' (+' + s.drawStack + ' 받기)' : '') + '</button>';
    else h += '<button class="btn" data-act="unPass">⏭ 턴 넘기기</button>';
    h += '</div>';
    if (s.drawStack > 0) h += '<p class="small-note mt6">+' + s.drawStack + '를 받기 싫으면 낼 수 있는 +2/+4 카드로 스택하세요! (스택 ' + (s.stacking ? 'ON' : 'OFF') + ')</p>';
  } else if (s.phase === 'play') {
    h += '<p class="felt-note center mt6">' + esc(s.names[s.turn]) + (room.seatBots[s.turn] ? ' 🤖 생각 중…' : ' 님 차례를 기다리는 중…') + '</p>';
  }
  h += '</div>';
  if (s.log && s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-6).map(esc).join('<br>') + '</div>';
  return h;
}

/* ---------------- 16. 카지노 다이스 (라스베가스) ---------------- */
function viewCasino(room, s, seat) {
  var host = BH_ROOM.isHost(room, App.me.id);
  var myTurn = !s.over && s.turn === seat && (s.phase === 'roll' || s.phase === 'place');
  var h = '';
  h += '<div class="turn-bar"><span class="grow">🎰 카지노 다이스 · 라운드 ' + s.round + '/' + s.maxRounds + '</span><span class="sub">' +
    (s.over ? '게임 종료' : s.phase === 'roundEnd' ? '라운드 정산' : myTurn ? '👉 내 차례' : esc(s.names[s.turn]) + (room.seatBots[s.turn] ? ' 🤖 주사위 굴리는 중…' : ' 차례')) + '</span></div>';
  h += '<div class="player-pills">';
  for (var i = 0; i < s.n; i++) {
    h += '<span class="ppill' + (s.turn === i && !s.over && s.phase !== 'roundEnd' ? ' on' : '') + '">' + pdot(i) + esc(s.names[i]) + (room.seatBots[i] ? ' 🤖' : '') + (i === seat ? ' <b>(나)</b>' : '') +
      ' · 🎲' + s.diceLeft[i] + ' · 💰' + s.money[i] + '만</span>';
  }
  h += '</div>';
  if (s.over || s.phase === 'result') {
    var order = s.names.map(function (n2, i2) { return { i: i2, n: n2, m: s.money[i2] }; }).sort(function (a, b) { return b.m - a.m; });
    h += '<div class="result-box"><h3>🏆 우승: ' + s.result.winners.map(function (w) { return esc(s.names[w]); }).join(', ') + '</h3><div class="rs-msg">최종 상금 ' + s.result.max + '만원!</div>' +
      '<table class="res-table"><tr><th>순위</th><th>이름</th><th class="num">총 상금</th></tr>' + order.map(function (r, k) {
        var win = s.result.winners.indexOf(r.i) >= 0;
        return '<tr class="' + (win ? 'win' : '') + '"><td>' + (win ? '🏆' : (k + 1)) + '</td><td>' + pdot(r.i) + ' ' + esc(r.n) + '</td><td class="num"><b>' + r.m + '만</b></td></tr>';
      }).join('') + '</table></div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button><button class="btn" data-act="restartAsk">대기실로</button></div>'
      : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
    return h;
  }
  if (s.phase === 'roundEnd' && s.lastRound) {
    var lr = s.lastRound;
    h += '<div class="result-box"><h3>라운드 ' + lr.round + ' 정산</h3><div class="rs-msg">' + s.names.map(function (nm, i3) { return esc(nm) + ' +' + lr.gains[i3] + '만'; }).join(' · ') + '</div></div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="caNextRound">🔄 라운드 ' + (s.round + 1) + ' 시작</button></div>'
      : '<p class="felt-note center">방장이 다음 라운드를 시작해요.</p>';
  }
  h += '<div class="panel"><div class="panel-head"><h3>카지노 6곳</h3><span class="sub">동률은 상쇄 · 최다 주사위가 지폐 독식</span></div><div class="ca-grid">';
  for (var c = 0; c < 6; c++) {
    var cs = s.casinos[c];
    h += '<div class="ca-box"><div class="ca-head"><span class="ca-num">' + cs.num + '🎲</span><span class="ca-bills">' + cs.bills.map(function (b) { return '<span class="ca-bill">' + b.v + '만</span>'; }).join('') + '</span></div><div class="ca-dice">';
    var any = false;
    for (var p = 0; p < s.n; p++) {
      if (!cs.counts[p]) continue;
      any = true;
      h += '<span class="ca-count">' + pdot(p) + ' ×' + cs.counts[p] + '</span>';
    }
    if (!any) h += '<span class="small-note">아직 없음</span>';
    h += '</div>';
    if (s.phase === 'roundEnd' && s.lastRound) {
      var pr = s.lastRound.per[c];
      if (pr.winner >= 0) h += '<div class="small-note" style="color:#9a6414;font-weight:800">🏆 ' + esc(s.names[pr.winner]) + ' +' + pr.amount + '만' + (pr.tiedOut.length ? ' (동률 상쇄: ' + pr.tiedOut.map(function (x) { return esc(s.names[x]); }).join(', ') + ')' : '') + '</div>';
      else h += '<div class="small-note" style="font-weight:800">' + (pr.tiedOut.length ? '⚖️ 동률 상쇄로 수령자 없음' : '수령자 없음') + '</div>';
    }
    h += '</div>';
  }
  h += '</div></div>';
  h += '<div class="panel"><div class="panel-head"><h3>내 주사위 (' + s.diceLeft[seat] + '개 남음)</h3><span class="sub">' +
    (myTurn ? (s.phase === 'roll' ? '남은 주사위를 모두 굴리세요' : '눈 하나를 골라 같은 눈을 모두 배치!') : '') + '</span></div>';
  if (s.phase === 'place' && s.turn === seat) {
    h += '<div class="ca-rolled">';
    s.rolled.forEach(function (f) { h += dieHtml(f); });
    h += '</div><div class="row center mt6">';
    var faces = {};
    s.rolled.forEach(function (f) { faces[f] = (faces[f] || 0) + 1; });
    Object.keys(faces).sort(function (a, b) { return a - b; }).forEach(function (f) {
      h += '<button class="btn sm amber" data-act="caPlace" data-f="' + f + '">' + f + '번 카지노에 ×' + faces[f] + ' 배치</button>';
    });
    h += '</div>';
  } else if (myTurn && s.phase === 'roll') {
    h += '<button class="btn amber big block" data-act="caRoll">🎲 주사위 ' + s.diceLeft[seat] + '개 굴리기</button>';
  } else if (s.phase !== 'roundEnd') {
    h += '<p class="felt-note center">' + esc(s.names[s.turn]) + (room.seatBots[s.turn] ? ' 🤖 주사위 굴리는 중…' : ' 님 차례를 기다리는 중…') + '</p>';
  }
  h += '</div>';
  if (s.log && s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-5).map(esc).join('<br>') + '</div>';
  return h;
}

/* ---------------- 17. 비밀 코드 (다빈치 코드) ---------------- */
function viewCode(room, s, seat) {
  var host = BH_ROOM.isHost(room, App.me.id);
  var myTurn = !s.over && s.turn === seat;
  var h = '';
  h += '<div class="turn-bar"><span class="grow">🔐 비밀 코드 · ' + (s.over ? '게임 종료' : myTurn ? (s.phase === 'draw' ? '👉 내 차례 — 흑/백 타일 뽑기' : '👉 내 차례 — 상대 타일 추리') : esc(s.names[s.turn]) + (room.seatBots[s.turn] ? ' 🤖 생각 중…' : ' 차례')) +
    '</span><span class="sub">흑 ' + s.blackCount + ' · 백 ' + s.whiteCount + ' 남음</span></div>';
  h += '<div class="player-pills">';
  for (var i = 0; i < s.n; i++) {
    h += '<span class="ppill' + (s.turn === i && !s.over ? ' on' : '') + '">' + pdot(i) + esc(s.names[i]) + (room.seatBots[i] ? ' 🤖' : '') + (i === seat ? ' <b>(나)</b>' : '') + (s.out[i] ? ' ☠️' : '') + '</span>';
  }
  h += '</div>';
  if (s.over) {
    h += '<div class="result-box"><h3>🏆 ' + esc(s.names[s.result.winner]) + ' 우승!</h3><div class="rs-msg">' + esc(s.result.reason) + '</div></div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button><button class="btn" data-act="restartAsk">대기실로</button></div>'
      : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
  } else {
    if (s.lastReveal) {
      var lr = s.lastReveal;
      if (lr.correct) h += '<div class="banner dark">🎯 ' + esc(s.names[lr.by]) + ' 적중! ' + esc(s.names[lr.target]) + ' 님의 [' + esc(lr.tile) + '] 공개 — 계속 추리하거나 멈추세요!</div>';
      else h += '<div class="banner ruby">❌ ' + esc(s.names[lr.by]) + ' 틀림! 뽑은 타일 [' + esc(lr.tile || '없음') + '] 공개!</div>';
    }
  }
  for (var p = 0; p < s.n; p++) {
    var rack = s.racks[p] || [];
    h += '<div class="panel cd-rack"><div class="panel-head"><h3>' + pdot(p) + ' ' + esc(s.names[p]) + (p === seat ? ' <b>(나)</b>' : '') + (s.out[p] ? ' ☠️ 탈락' : '') + '</h3><span class="sub">' + (p === seat ? '내 타일 — 오름차순(흑 < 백)' : '덮인 타일 ? · 공개된 타일만 숫자 보임') + '</span></div><div class="cd-tiles">';
    rack.forEach(function (e, idx) {
      var colCls = e.c === 'b' ? ' black' : ' white';
      if (p === seat) {
        h += '<div class="cd-tile' + colCls + (e.rev ? ' rev' : '') + '">' + (e.joker ? '—' : e.v) + '</div>';
      } else if (e.rev) {
        h += '<div class="cd-tile' + colCls + ' rev">' + (e.joker ? '—' : e.v) + '</div>';
      } else {
        var canSel = myTurn && s.phase === 'guess';
        var sel = App.ui.cdTgt && App.ui.cdTgt.p === p && App.ui.cdTgt.i === idx;
        h += '<button class="cd-tile' + colCls + ' hidden' + (sel ? ' sel' : '') + '" data-act="cdPick" data-p="' + p + '" data-i="' + idx + '"' + (canSel ? '' : ' disabled') + '>?</button>';
      }
    });
    h += '</div></div>';
  }
  if (!s.over) {
    if (myTurn) {
      if (s.phase === 'draw') {
        h += '<div class="panel"><div class="panel-head"><h3>타일 뽑기</h3><span class="sub">뽑은 타일은 내 손패에 비공개로 정렬 삽입</span></div><div class="row center">' +
          '<button class="btn amber" data-act="cdDraw" data-p="b"' + (s.blackCount ? '' : ' disabled') + '>⬛ 흑 타일 뽑기 (' + s.blackCount + ')</button>' +
          '<button class="btn" data-act="cdDraw" data-p="w"' + (s.whiteCount ? '' : ' disabled') + '>⬜ 백 타일 뽑기 (' + s.whiteCount + ')</button></div></div>';
      } else {
        var drawnTxt = '';
        if (s.drawn != null && s.hands != null) {
          var dt = BH.Code.tileOf(s.drawn);
          drawnTxt = '이번 턴 뽑은 타일: <b>' + (dt.c === 'b' ? '⬛ 흑 ' : '⬜ 백 ') + (dt.joker ? '—' : dt.v) + '</b>';
        }
        h += '<div class="panel"><div class="panel-head"><h3>숫자 추리</h3><span class="sub">' + drawnTxt + '</span></div>';
        if (App.ui.cdTgt) {
          h += '<p class="small-note" style="font-weight:800">' + esc(s.names[App.ui.cdTgt.p]) + ' 님의 ' + (App.ui.cdTgt.i + 1) + '번째 타일 — 숫자를 고르세요 (0~11)</p><div class="row wrap center">';
          for (var v = 0; v <= 11; v++) h += '<button class="btn sm" data-act="cdVal" data-v="' + v + '">' + v + '</button>';
          h += '</div><button class="btn ghost sm mt6" data-act="cdCancel">취소</button>';
        } else {
          h += '<p class="small-note">상대의 덮인 타일(?)을 골라 숫자를 추측하세요. 맞히면 공개 & 계속, 틀리면 뽑은 타일이 공개돼요.</p>';
        }
        if (s.guessedRight) h += '<div class="row center mt10"><button class="btn amber" data-act="cdStop">✋ 여기서 멈추기</button></div>';
        h += '</div>';
      }
    } else {
      h += '<p class="felt-note center">' + esc(s.names[s.turn]) + (room.seatBots[s.turn] ? ' 🤖 생각 중…' : ' 님 차례를 기다리는 중…') + '</p>';
    }
  }
  if (s.log && s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-6).map(esc).join('<br>') + '</div>';
  return h;
}

/* ---------------- 18. 체스 ---------------- */
function chessPieceChar(pc) {
  var W = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙' };
  var B = { K: '♚', Q: '♛', R: '♜', B: '♝', N: '♞', P: '♟' };
  return pc[0] === 'w' ? W[pc[1]] : B[pc[1]];
}
function viewChess(room, s, seat) {
  var C = BH.Chess;
  var host = BH_ROOM.isHost(room, App.me.id);
  var myColor = seat === 0 ? 'w' : 'b';
  var myTurn = !s.over && s.turn === myColor;
  var h = '';
  var chStatus = s.over ? '게임 종료' : myTurn ? ('👉 내 차례 (' + (myColor === 'w' ? '백' : '흑') + ')') : (esc(s.names[s.turn === 'w' ? 0 : 1]) + (room.seatBots[s.turn === 'w' ? 0 : 1] ? ' 🤖 생각 중…' : ' 차례'));
  if (s.check && !s.over) chStatus += ' · <b style="color:#ffb4a2">체크!</b>';
  h += '<div class="turn-bar"><span class="grow">♞ 체스' + (s.gameMode === 'speed' ? ' ⚡' : ' 👑') + ' · ' + chStatus + '</span><span class="sub">' + esc(s.names[0]) + '(백) vs ' + esc(s.names[1]) + '(흑)' +
    (s.gameMode === 'speed' ? ' · 🎯 백 ' + ((s.captures && s.captures.w) || 0) + '/5 · 흑 ' + ((s.captures && s.captures.b) || 0) + '/5' : '') + '</span></div>';
  var legal = myTurn ? C.legalMoves(s, myColor) : [];
  var sel = App.ui.chSel;
  var targets = [];
  if (sel != null) legal.forEach(function (m) { if (m.from === sel && targets.indexOf(m.to) < 0) targets.push(m.to); });
  h += '<div class="ch-wrap"><div class="ch-board">';
  for (var i = 0; i < 64; i++) {
    var r = Math.floor(i / 8), c = i % 8;
    var pc = s.board[i];
    var cls = 'ch-sq ' + ((r + c) % 2 === 1 ? 'dark' : 'light');
    if (s.lastMove && (s.lastMove.from === i || s.lastMove.to === i)) cls += ' last';
    if (targets.indexOf(i) >= 0) cls += ' target';
    if (sel === i) cls += ' sel';
    if (s.check && pc && pc[0] === s.turn && pc[1] === 'K') cls += ' check';
    var clickable = myTurn && ((pc && pc[0] === myColor) || targets.indexOf(i) >= 0);
    h += '<button class="' + cls + '" data-act="chSq" data-i="' + i + '"' + (clickable ? '' : ' disabled') + '>' + (pc ? chessPieceChar(pc) : '') + '</button>';
  }
  h += '</div></div>';
  if (s.over) {
    var r2 = s.result;
    h += '<div class="result-box"><h3>' + (r2.winner ? '🏆 ' + esc(s.names[r2.winnerSeat]) + ' (' + (r2.winner === 'w' ? '백' : '흑') + ') 승리!' : '🤝 무승부') + '</h3><div class="rs-msg">' + esc(r2.reason) + '</div></div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button><button class="btn" data-act="restartAsk">대기실로</button></div>'
      : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
  } else if (App.ui.chPromo) {
    var pr = App.ui.chPromo;
    h += '<div class="panel"><div class="panel-head"><h3>♕ 폰 승격 — 기물을 고르세요</h3><span class="sub">' + BH.Chess.sqName(pr.to) + ' 도착</span></div><div class="row center">';
    [['q', '퀸 ♕'], ['r', '룩 ♖'], ['b', '비숍 ♗'], ['n', '나이트 ♘']].forEach(function (pp) {
      h += '<button class="btn amber" data-act="chPromo" data-p="' + pp[0] + '">' + pp[1] + '</button>';
    });
    h += '<button class="btn ghost sm" data-act="chPromoCancel">취소</button></div></div>';
  } else if (myTurn) {
    h += '<p class="felt-note center mt6">' + (sel != null ? '초록 칸 중 이동할 곳을 고르세요.' : '내 기물(' + (myColor === 'w' ? '백' : '흑') + ')을 골라 이동하세요.') + '</p>';
  } else {
    h += '<p class="felt-note center mt6">' + esc(s.names[s.turn === 'w' ? 0 : 1]) + (room.seatBots[s.turn === 'w' ? 0 : 1] ? ' 🤖 생각 중…' : ' 님 차례를 기다리는 중…') + '</p>';
  }
  h += '<div class="panel"><div class="panel-head"><h3>기보</h3><span class="sub">' + s.history.length + '수</span></div><div class="ch-moves">' +
    (s.history.length ? s.history.map(function (mv, k) { return '<span class="ch-mv">' + (k % 2 === 0 ? (k / 2 + 1) + '.' : '') + esc(mv.san) + '</span>'; }).join(' ') : '<span class="small-note">아직 이동 없음</span>') + '</div></div>';
  return h;
}

/* ---------------- 19. 세계일주 보드 (부루마불) ---------------- */
function wtRC(i, size) {
  if (size === 40) {
    /* 11×11 외곽: 0=우하단 출발 → 아래(우→좌) → 왼쪽(아래→위) → 위(좌→우) → 오른쪽(위→아래) */
    if (i <= 10) return [11, 11 - i];
    if (i <= 20) return [11 - (i - 10), 1];
    if (i <= 30) return [1, 1 + (i - 20)];
    return [1 + (i - 30), 11];
  }
  if (i === 0) return [8, 8];
  if (i <= 6) return [8, 8 - i];
  if (i === 7) return [8, 1];
  if (i <= 13) return [15 - i, 1];
  if (i === 14) return [1, 1];
  if (i <= 20) return [1, i - 13];
  if (i === 21) return [1, 8];
  return [i - 20, 8];
}
function viewWorldTrip(room, s, seat) {
  var T = BH.WorldTrip;
  var classic = s.gameMode === 'classic';
  var sz = s.boardSize || (classic ? T.SIZE_CLASSIC : T.SIZE_SPEED);
  var TS = classic ? T.TILES_CLASSIC : T.TILES;
  var GR = classic ? T.GROUPS_CLASSIC : T.GROUPS;
  var jailIdx = classic ? 10 : 7;
  var travelIdx = classic ? 20 : 14;
  var host = BH_ROOM.isHost(room, App.me.id);
  var myTurn = !s.over && s.turn === seat;
  var ph = s.phase;
  var h = '';
  var stTxt;
  if (s.over) stTxt = '게임 종료';
  else if (!myTurn) stTxt = esc(s.names[s.turn]) + (room.seatBots[s.turn] ? ' 🤖 생각 중…' : ' 차례');
  else if (ph === 'roll') stTxt = '👉 내 차례 — 주사위 두 개를 굴리세요';
  else if (ph === 'jail') stTxt = '👉 내 차례 — 무인도 (' + s.jail[seat] + '턴 남음)';
  else if (ph === 'travel') stTxt = '👉 내 차례 — 우주여행: ' + (classic ? '이동할 도시를 고르세요' : '이동할 칸을 고르세요');
  else stTxt = '👉 내 차례 — 행동을 고르세요';
  h += '<div class="turn-bar"><span class="grow">🌍 세계일주 보드' + (classic ? ' 👑 클래식 40칸' : '') + ' · 라운드 ' + Math.min(s.round, s.maxRounds) + '/' + s.maxRounds +
    (classic ? ' <span class="wt-cap-note">(안전 캡)</span>' : '') + (classic ? ' · 🎁 기금 ' + (s.fund || 0) + '만' : '') + '</span><span class="sub">' + stTxt + '</span></div>';
  h += '<div class="player-pills">';
  for (var i = 0; i < s.n; i++) {
    h += '<span class="ppill' + (s.turn === i && !s.over ? ' on' : '') + (s.out[i] ? ' dead' : '') + '">' + pdot(i) + esc(s.names[i]) + (room.seatBots[i] ? ' 🤖' : '') + (i === seat ? ' <b>(나)</b>' : '') +
      ' · 💰' + s.money[i] + '만 · ' + (s.out[i] ? '💀 파산' : esc(TS[s.pos[i]].short) + (s.jail[i] > 0 ? ' 🏝️' + s.jail[i] : '')) + '</span>';
  }
  h += '</div>';

  h += '<div class="wt-wrap"><div class="wt-board' + (classic ? ' wt-b40' : '') + '">';
  for (var idx = 0; idx < sz; idx++) {
    var t = TS[idx], rc = wtRC(idx, sz);
    var own = s.owner[idx];
    var cls = 'wt-cell wt-' + t.type + (own >= 0 ? ' owned' : '');
    var inner = '';
    if (t.type === 'city') {
      inner += '<span class="wt-strip" style="background:' + GR[t.g].color + '"></span>';
      inner += '<span class="wt-emoji">' + t.emoji + '</span><span class="wt-name">' + esc(t.short) + '</span>';
      if (own >= 0) inner += '<span class="wt-own" style="background:' + PCOLORS[own % 10] + '"></span>';
      if (own >= 0 && (s.level[idx] > 0 || s.landmark[idx])) inner += '<span class="wt-lvl">' + (s.landmark[idx] ? '🗼' : T.LEVEL_EMOJI[s.level[idx]]) + '</span>';
      inner += '<span class="wt-price">' + t.price + '</span>';
    } else {
      inner += '<span class="wt-emoji">' + t.emoji + '</span><span class="wt-name">' + esc(t.short) + '</span>';
      if (t.amount) inner += '<span class="wt-price">' + t.amount + '</span>';
    }
    var toks = '';
    for (var q = 0; q < s.n; q++) if (!s.out[q] && s.pos[q] === idx) toks += '<i class="wt-tok" style="background:' + PCOLORS[q % 10] + '"></i>';
    if (toks) inner += '<span class="wt-toks">' + toks + '</span>';
    h += '<div class="' + cls + '" style="grid-row:' + rc[0] + ';grid-column:' + rc[1] + '">' + inner + '</div>';
  }
  /* center panel */
  h += '<div class="wt-center" style="grid-area:' + (classic ? '2 / 2 / 11 / 11' : '2 / 2 / 8 / 8') + '">';
  h += '<div class="wt-dice">' + dieHtml(s.dice ? s.dice[0] : null, { cls: 'wt-die' }) + dieHtml(s.dice ? s.dice[1] : null, { cls: 'wt-die' }) + '</div>';
  if (!s.over && s.lastLanding) {
    h += '<div class="wt-land">' + esc(s.lastLanding.name) + (s.lastLanding.toll ? ' · 통행료 ' + s.lastLanding.toll + '만' : '') + '</div>';
  }
  if (!s.over && s.lastLanding && s.lastLanding.type === 'gold' && s.lastCard) {
    h += '<div class="wt-card">🗝️ ' + esc(s.lastCard.title) + '</div>';
  }
  if (s.over) {
    h += '<div class="wt-endtxt">게임 종료</div>';
  } else if (myTurn) {
    if (ph === 'roll') {
      h += '<button class="btn amber wt-btn" data-act="wtRoll">🎲 주사위 굴리기</button>';
    } else if (ph === 'jail') {
      if (s.escCards[seat] > 0) h += '<button class="btn amber wt-btn" data-act="wtJailCard">🎫 탈출권 사용 (' + s.escCards[seat] + ')</button>';
      h += '<button class="btn wt-btn" data-act="wtJailRoll">🎲 더블 도전</button>';
      if (s.money[seat] >= T.BAIL) h += '<button class="btn wt-btn" data-act="wtJailBail">💰 보석금 ' + T.BAIL + '만원</button>';
    } else if (ph === 'travel') {
      h += '<div class="wt-travel-tip">' + (classic ? '이동할 도시 선택' : '이동할 칸 선택') + '</div><div class="wt-travel-grid">';
      for (idx = 0; idx < sz; idx++) {
        if (classic) { if (TS[idx].type === 'city') h += '<button class="wt-tbtn" data-act="wtTravel" data-i="' + idx + '">' + esc(TS[idx].short) + '</button>'; }
        else if (idx !== travelIdx) h += '<button class="wt-tbtn" data-act="wtTravel" data-i="' + idx + '">' + esc(TS[idx].short) + '</button>';
      }
      h += '</div>';
    } else if (ph === 'act') {
      var idxA = s.pos[seat], tA = TS[idxA];
      if (tA.type === 'city') {
        if (s.owner[idxA] < 0 && s.money[seat] >= tA.price) h += '<button class="btn amber wt-btn" data-act="wtBuy" data-i="' + idxA + '">🏠 ' + tA.price + '만원 구매</button>';
        if (s.owner[idxA] === seat) {
          if (s.level[idxA] < 3 && s.money[seat] >= tA.price) h += '<button class="btn amber wt-btn" data-act="wtBuild" data-i="' + idxA + '">🏗️ ' + T.LEVEL_KR[s.level[idxA] + 1] + ' (' + tA.price + '만원)</button>';
          else if (!classic && s.level[idxA] === 3 && !s.landmark[idxA] && s.money[seat] >= tA.price * 2) h += '<button class="btn amber wt-btn" data-act="wtLandmark" data-i="' + idxA + '">🗼 랜드마크 (' + (tA.price * 2) + '만원)</button>';
        }
        if (!classic && s.owner[idxA] >= 0 && s.owner[idxA] !== seat && s.level[idxA] === 0 && !s.landmark[idxA] && s.money[seat] >= T.buyoutCost(idxA))
          h += '<button class="btn wt-btn" data-act="wtBuyout" data-i="' + idxA + '">🤝 ' + T.buyoutCost(idxA) + '만원 인수</button>';
      }
      h += '<button class="btn wt-btn" data-act="wtEndTurn">' + (s.extraRoll ? '🎲 더블! 한 번 더' : '⏭ 턴 넘기기') + '</button>';
    }
  } else {
    h += '<div class="wt-wait">' + esc(s.names[s.turn]) + (room.seatBots[s.turn] ? ' 🤖 생각 중…' : ' 차례를 기다리는 중…') + '</div>';
  }
  h += '</div>'; /* wt-center */
  h += '</div></div>'; /* wt-board, wt-wrap */

  if (s.over) {
    var res = s.result || {};
    var rank = res.ranking || [];
    h += '<div class="result-box"><h3>🏆 우승: ' + (res.winners || []).map(function (w) { return esc(s.names[w]); }).join(', ') + '</h3><div class="rs-msg">' + esc(res.reason || '') + '</div>' +
      '<table class="res-table"><tr><th>순위</th><th>이름</th><th class="num">총자산</th></tr>' + rank.map(function (r, k) {
        var win = (res.winners || []).indexOf(r.seat) >= 0;
        return '<tr class="' + (win ? 'win' : '') + '"><td>' + (win ? '🏆' : (k + 1)) + '</td><td>' + pdot(r.seat) + ' ' + esc(s.names[r.seat]) + (r.out ? ' 💀' : '') + '</td><td class="num"><b>' + r.worth + '만</b></td></tr>';
      }).join('') + '</table></div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button><button class="btn" data-act="restartAsk">대기실로</button></div>'
      : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
    if (s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-8).map(esc).join('<br>') + '</div>';
    return h;
  }

  h += '<div class="panel"><div class="panel-head"><h3>내 정보</h3><span class="sub">💰 현금 ' + s.money[seat] + '만 · 🏦 총자산 ' + T.netWorth(s, seat) + '만 · 🎫 탈출권 ' + s.escCards[seat] + '</span></div>';
  var mine = [];
  for (idx = 0; idx < sz; idx++) if (s.owner[idx] === seat) mine.push(idx);
  if (mine.length) {
    h += '<div class="wt-mine">' + mine.map(function (mi) {
      var mt = TS[mi];
      var lbl = ((s.landmark[mi] ? '🗼' : T.LEVEL_EMOJI[s.level[mi]]) || '·') + ' ' + esc(mt.short) + ' <span class="wt-mine-toll">통행료 ' + T.tollOf(s, mi) + '만</span>';
      if (myTurn && ph === 'act') return '<span class="wt-mine-item">' + lbl + ' <button class="wt-sell" data-act="wtSell" data-i="' + mi + '">💸 ' + T.saleValue(s, mi) + '만 매각</button></span>';
      return '<span class="wt-mine-item">' + lbl + '</span>';
    }).join('') + '</div>';
  } else {
    h += '<p class="small-note">아직 가진 도시가 없어요. 빈 땅에 도착하면 구매할 수 있어요.</p>';
  }
  h += '<p class="small-note mt6">' + (classic
    ? '👑 정통 40칸 부루마불 · 출발(월급 ' + T.SALARY + '만) · 도시 구매→별장→빌딩→호텔(최대 3단계, 랜드마크·인수 없음) · 황금열쇠 22종(세금·기부금은 🎁 사회복지기금에 적립 → 도착 시 수령) · 무제한 파산 최후 1인 승리 (안전 캡 ' + T.CLASSIC_MAX_ROUNDS + '라운드)'
    : '출발(월급 ' + T.SALARY + '만) · 도시 구매→증축(별장→빌딩→호텔)→랜드마크 · 남의 빈 땅은 1.5배 인수 · 현금 부족 시 자동 매각(투자액 50%) → 파산') + '</p></div>';
  if (s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-6).map(esc).join('<br>') + '</div>';
  return h;
}

/* ---------------- 20. 타일 멜드 (루미큐브) ---------------- */
function tmSelHas(sel, z, set, id) {
  if (!sel) return false;
  for (var i = 0; i < sel.length; i++) if (sel[i].z === z && sel[i].id === id && (z !== 'table' || sel[i].s === set)) return true;
  return false;
}
function tmTileBtn(id, opts) {
  var T = BH.TileMeld, t = T.tileOf(id);
  var cls = 'tm-tile' + (t.joker ? ' joker' : ' c' + t.c) + (opts.sel ? ' sel' : '') + (opts.taken ? ' taken' : '') + (opts.z === 'table' ? ' ontable' : '');
  var da = opts.z === 'hand' ? ' data-act="tmTap" data-z="hand" data-id="' + id + '"' : ' data-act="tmTap" data-z="table" data-s="' + opts.set + '" data-id="' + id + '"';
  return '<button class="' + cls + '"' + da + (opts.dis ? ' disabled' : '') + '>' + (t.joker ? '★' : t.v) + '</button>';
}
function viewTileMeld(room, s, seat) {
  var T = BH.TileMeld;
  var host = BH_ROOM.isHost(room, App.me.id);
  var myTurn = !s.over && s.turn === seat;
  var h = '';
  var stTxt = s.over ? '게임 종료' : myTurn ? '👉 내 차례 — 타일을 내거나 1장 뽑으세요' : (esc(s.names[s.turn]) + (room.seatBots[s.turn] ? ' 🤖 생각 중…' : ' 차례'));
  h += '<div class="turn-bar"><span class="grow">🧩 타일 멜드</span><span class="sub">' + stTxt + '</span></div>';
  h += '<div class="player-pills">';
  for (var i = 0; i < s.n; i++) {
    h += '<span class="ppill' + (s.turn === i && !s.over ? ' on' : '') + '">' + pdot(i) + esc(s.names[i]) + (room.seatBots[i] ? ' 🤖' : '') + (i === seat ? ' <b>(나)</b>' : '') +
      ' · 🂠' + s.handCounts[i] + (s.initialDone[i] ? ' ✅' : ' ·⏳' + (s.firstMin || 30) + '점') + '</span>';
  }
  h += '</div>';
  if (s.over) {
    var res = s.result || {};
    var wl = (res.winners || []).map(function (w) { return esc(s.names[w]); }).join(', ');
    h += '<div class="result-box"><h3>🏆 ' + wl + ' 우승!</h3><div class="rs-msg">' + esc(res.reason || '') + '</div>';
    if (res.scores) h += '<table class="res-table"><tr><th>이름</th><th class="num">남은 타일 점수</th></tr>' + s.names.map(function (nm, k) {
      return '<tr class="' + ((res.winners || []).indexOf(k) >= 0 ? 'win' : '') + '"><td>' + pdot(k) + ' ' + esc(nm) + '</td><td class="num"><b>' + res.scores[k] + '점</b> · ' + s.handCounts[k] + '장</td></tr>';
    }).join('') + '</table>';
    h += '</div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button><button class="btn" data-act="restartAsk">대기실로</button></div>'
      : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
    if (s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-8).map(esc).join('<br>') + '</div>';
    return h;
  }
  var draft = App.ui.tm;
  var table = draft ? draft.table : s.table;
  var hand = draft ? draft.hand : (s.hands[seat] || []);
  var sel = draft ? draft.sel : [];
  var focus = draft ? draft.focus : -1;
  var k, si;
  h += '<div class="panel"><div class="panel-head"><h3>테이블 세트</h3><span class="sub">' + table.length + '세트 · ' + (draft ? '작업 중' : '현재') + ' · 덱 ' + s.deckCount + '장</span></div>';
  if (!table.length) h += '<p class="small-note">아직 테이블에 세트가 없어요. 내 손패로 첫 세트(합 ' + (s.firstMin || 30) + '점 이상)를 내려놓으세요!</p>';
  h += '<div class="tm-table">';
  for (si = 0; si < table.length; si++) {
    var set = table[si];
    var okSet = T.isValidSet(set);
    h += '<div class="tm-set' + (okSet ? ' ok' : ' bad') + (focus === si ? ' focus' : '') + '">';
    h += '<span class="tm-set-no">' + (si + 1) + '</span>';
    for (k = 0; k < set.length; k++) h += tmTileBtn(set[k], { z: 'table', set: si, sel: tmSelHas(sel, 'table', si, set[k]), dis: !myTurn });
    h += (okSet ? '' : '<span class="tm-bad">⚠️</span>') + '</div>';
  }
  h += '</div></div>';

  h += '<div class="panel"><div class="panel-head"><h3>내 손패 (' + hand.length + '장)</h3><span class="sub">' + (myTurn ? '탭해서 선택 → 아래 버튼으로 세트 만들기' : '내 차례에만 조작할 수 있어요') + '</span></div><div class="tm-hand">';
  for (k = 0; k < hand.length; k++) h += tmTileBtn(hand[k], { z: 'hand', sel: tmSelHas(sel, 'hand', null, hand[k]), taken: !!(draft && draft.taken.indexOf(hand[k]) >= 0), dis: !myTurn });
  if (!hand.length) h += '<span class="small-note">손패가 비었어요!</span>';
  h += '</div>';
  if (draft && draft.taken.length) h += '<p class="small-note tm-warn">⚠️ 테이블에서 빼온 타일 ' + draft.taken.length + '장 — 다른 세트에 다시 넣어야 확정할 수 있어요.</p>';
  if (myTurn) {
    var anySel = sel.length > 0;
    var tableSel = sel.some(function (x) { return x.z === 'table'; });
    h += '<div class="tm-actions">';
    h += '<button class="btn sm amber" data-act="tmNewSet"' + (anySel ? '' : ' disabled') + '>➕ 새 세트로 내리기</button>';
    h += '<button class="btn sm" data-act="tmAttach"' + (anySel && focus >= 0 ? '' : ' disabled') + '>📎 기존 세트에 붙이기' + (focus >= 0 ? ' (' + (focus + 1) + ')' : '') + '</button>';
    h += '<button class="btn sm" data-act="tmTake"' + (tableSel ? '' : ' disabled') + '>✂️ 세트에서 빼오기</button>';
    h += '<button class="btn sm amber" data-act="tmConfirm"' + (draft ? '' : ' disabled') + '>✅ 확정하기</button>';
    h += '<button class="btn sm ghost" data-act="tmReset"' + (draft ? '' : ' disabled') + '>↩ 되돌리기</button>';
    h += '<button class="btn sm" data-act="tmDraw">🃏 1장 뽑기 (턴 넘기기)</button>';
    h += '</div>';
    if (draft) h += '<p class="small-note">선택 ' + sel.length + '장' + (focus >= 0 ? ' · 붙일 세트: ' + (focus + 1) + '번' : ' · 세트 타일을 탭하면 붙일 세트가 정해져요') + '</p>';
  }
  h += '</div>';
  if (s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-6).map(esc).join('<br>') + '</div>';
  return h;
}

/* ---------------- 21. 황야의 보안관 (뱅!) ---------------- */
function shCardMeta(id) {
  var SD = BH.Sheriff;
  var t = SD.cardType(id);
  return SD.CARDS[t] || { name: '?', emoji: '🂠', desc: '' };
}
function viewSheriff(room, s, seat) {
  var SD = BH.Sheriff;
  var host = BH_ROOM.isHost(room, App.me.id);
  var myTurn = !s.over && s.turn === seat && s.phase === 'play';
  var h = '', i, k;
  var stTxt;
  if (s.over) stTxt = '게임 종료';
  else if (s.phase === 'respond') stTxt = (s.pending && s.pending.to === seat) ? '🛡️ 빵! 공격을 받았어요 — 빗나감!을 낼까요?' : (esc(s.names[s.pending.to]) + (room.seatBots[s.pending.to] ? ' 🤖 대응 중…' : ' 님이 대응 중…'));
  else if (s.phase === 'discard') stTxt = s.turn === seat ? '🗑️ 카드를 버려 주세요' : (esc(s.names[s.turn]) + ' 님이 카드를 버리는 중…');
  else if (myTurn) stTxt = '👉 내 차례 — 카드를 사용하거나 턴을 넘기세요';
  else stTxt = esc(s.names[s.turn]) + (room.seatBots[s.turn] ? ' 🤖 생각 중…' : ' 차례');
  h += '<div class="turn-bar"><span class="grow">🤠 황야의 보안관</span><span class="sub">' + stTxt + '</span></div>';
  h += '<div class="sh-players">';
  for (i = 0; i < s.n; i++) {
    var role = s.roles[i];
    var eq = s.equip[i];
    h += '<div class="sh-pl' + (s.turn === i && !s.over ? ' on' : '') + (s.alive[i] ? '' : ' dead') + (i === seat ? ' me' : '') + '">';
    h += '<div class="sh-pl-head">' + pdot(i) + ' <b>' + esc(s.names[i]) + '</b>' + (room.seatBots[i] ? ' 🤖' : '') + (i === seat ? ' <i>(나)</i>' : '') + '</div>';
    if (s.alive[i]) {
      h += '<div class="sh-role">' + (role ? (role === 'sheriff' ? '⭐ ' : '') + SD.ROLES_KR[role] : '❔ 역할 비공개') + '</div>';
      var hearts = '';
      for (k = 0; k < s.maxHp[i]; k++) hearts += (k < s.hp[i] ? '❤️' : '🖤');
      h += '<div class="sh-hp">' + hearts + '</div>';
      h += '<div class="sh-eqrow">';
      if (eq.weapon >= 0) h += '<span class="sh-eq" title="' + esc(shCardMeta(eq.weapon).name) + ' (사거리 ' + SD.weaponRange(s, i) + ')">' + shCardMeta(eq.weapon).emoji + '</span>';
      if (eq.barrel >= 0) h += '<span class="sh-eq" title="통">🛢️</span>';
      if (eq.scope >= 0) h += '<span class="sh-eq" title="조준경">🔭</span>';
      if (eq.mustang >= 0) h += '<span class="sh-eq" title="야생마">🐎</span>';
      h += '<span class="sh-cards">🂠 ' + s.handCounts[i] + '</span></div>';
      if (i !== seat) h += '<div class="sh-dist">거리 ' + SD.effRange(s, seat, i) + ' / 내 사거리 ' + SD.weaponRange(s, seat) + '</div>';
      if (s.inFront[i].length) h += '<div class="sh-front">' + s.inFront[i].map(function (id) { var m = shCardMeta(id); return m.emoji + m.name; }).join(' ') + '</div>';
    } else {
      h += '<div class="sh-role">☠️ 탈락' + (role ? ' · ' + SD.ROLES_KR[role] : '') + '</div>';
    }
    h += '</div>';
  }
  h += '</div>';

  if (s.over) {
    var res = s.result || {};
    h += '<div class="result-box"><h3>🏆 ' + esc(res.reason || '승리!') + '</h3><div class="rs-msg">' + (res.winners && res.winners.length ? '승리: ' + res.winners.map(function (w) { return esc(s.names[w]); }).join(', ') : '') + '</div></div>';
    h += '<div class="panel"><div class="panel-head"><h3>역할 공개</h3><span class="sub">게임 종료</span></div><div class="sh-reveal-wrap">' + s.names.map(function (nm, k2) {
      return '<span class="sh-reveal">' + pdot(k2) + ' ' + esc(nm) + ' · ' + SD.ROLES_KR[s.roles[k2]] + (s.alive[k2] ? ' (생존)' : ' (탈락)') + '</span>';
    }).join('') + '</div></div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button><button class="btn" data-act="restartAsk">대기실로</button></div>'
      : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
    if (s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-10).map(esc).join('<br>') + '</div>';
    return h;
  }

  h += '<div class="banner dark">내 역할: <b>' + SD.ROLES_KR[s.myRole] + '</b> — ' + esc(SD.ROLE_GOAL[s.myRole] || '') + '</div>';

  if (s.phase === 'respond' && s.pending && s.pending.to === seat) {
    var mi = -1;
    (s.hands[seat] || []).forEach(function (id) { if (mi < 0 && SD.cardType(id) === 'missed') mi = id; });
    h += '<div class="panel sh-respond"><div class="panel-head"><h3>💥 ' + esc(s.names[s.pending.by]) + ' 님의 빵! 공격!</h3><span class="sub">빗나감!으로 막거나 그냥 맞으세요 (1대미지)</span></div><div class="row center">';
    if (mi >= 0) h += '<button class="btn amber" data-act="shMissed" data-c="' + mi + '">💨 빗나감! 내기</button>';
    h += '<button class="btn" data-act="shPass">💥 그냥 맞기 (-1 HP)</button></div></div>';
  }

  if (s.phase === 'discard' && s.turn === seat) {
    var need = (s.hands[seat] || []).length - Math.max(0, s.hp[seat]);
    var disc = App.ui.shDisc || [];
    h += '<div class="panel"><div class="panel-head"><h3>🗑️ 카드 버리기</h3><span class="sub">' + need + '장을 골라 버려 주세요 (' + s.hands[seat].length + '장 → ' + s.hp[seat] + '장)</span></div><div class="sh-hand">';
    (s.hands[seat] || []).forEach(function (id) {
      var m = shCardMeta(id);
      h += '<button class="sh-card' + (disc.indexOf(id) >= 0 ? ' sel' : '') + '" data-act="shDiscTap" data-c="' + id + '"><span class="sh-emo">' + m.emoji + '</span><span class="sh-nm">' + esc(m.name) + '</span></button>';
    });
    h += '</div><div class="row center mt6"><button class="btn amber" data-act="shDoDiscard"' + (disc.length === need && need > 0 ? '' : ' disabled') + '>버리기 (' + disc.length + '/' + need + ')</button></div></div>';
  }

  if (myTurn) {
    var sel = App.ui.shSel;
    h += '<div class="panel"><div class="panel-head"><h3>내 손패 (' + s.hands[seat].length + '장)</h3><span class="sub">' + (sel != null ? '선택한 카드의 대상·사용법을 고르세요' : '카드를 탭하면 사용 메뉴가 열려요') + '</span></div>';
    h += '<div class="sh-hand">';
    (s.hands[seat] || []).forEach(function (id) {
      var m = shCardMeta(id);
      h += '<button class="sh-card' + (sel === id ? ' sel' : '') + '" data-act="shCard" data-c="' + id + '"><span class="sh-emo">' + m.emoji + '</span><span class="sh-nm">' + esc(m.name) + '</span></button>';
    });
    h += '</div>';
    if (sel != null) {
      var selId = sel;
      var sm = shCardMeta(selId), stype = SD.cardType(selId);
      h += '<div class="sh-actionbox"><p class="small-note" style="font-weight:800">' + sm.emoji + ' ' + esc(sm.name) + ' — ' + esc(sm.desc) + '</p>';
      if (stype === 'bang') {
        var tg = [];
        for (var q = 0; q < s.n; q++) if (q !== seat && s.alive[q] && SD.canBang(s, seat, q)) tg.push(q);
        if (s.bangsThisTurn >= SD.bangLimit(s, seat)) h += '<p class="small-note tm-warn">이번 턴 빵!은 이미 사용했어요 (볼캐닉은 무제한).</p>';
        else if (!tg.length) h += '<p class="small-note tm-warn">사거리 안에 공격할 대상이 없어요. (내 사거리 ' + SD.weaponRange(s, seat) + ')</p>';
        else h += '<div class="sh-targets">' + tg.map(function (q) { return '<button class="btn sm amber" data-act="shTarget" data-c="' + selId + '" data-t="' + q + '">🎯 ' + esc(s.names[q]) + ' (HP ' + s.hp[q] + ')</button>'; }).join('') + '</div>';
      } else if (stype === 'duel' || stype === 'jail' || stype === 'panic') {
        var tg2 = [];
        for (var q2 = 0; q2 < s.n; q2++) {
          if (q2 === seat || !s.alive[q2]) continue;
          if (stype === 'jail' && s.inFront[q2].length > 0) continue;
          if (stype === 'panic' && !(SD.effRange(s, seat, q2) <= 1 && (s.handCounts[q2] > 0 || SD.hasEquip(s, q2)))) continue;
          tg2.push(q2);
        }
        if (!tg2.length) h += '<p class="small-note tm-warn">지금은 대상이 없어요.</p>';
        else h += '<div class="sh-targets">' + tg2.map(function (q) { return '<button class="btn sm amber" data-act="shTarget" data-c="' + selId + '" data-t="' + q + '">🎯 ' + esc(s.names[q]) + ' (HP ' + s.hp[q] + ')</button>'; }).join('') + '</div>';
      } else if (stype === 'catbalou') {
        var catOpts = '';
        for (var q3 = 0; q3 < s.n; q3++) {
          if (q3 === seat || !s.alive[q3]) continue;
          if (s.handCounts[q3] > 0) catOpts += '<button class="btn sm" data-act="shCat" data-c="' + selId + '" data-t="' + q3 + '" data-k="hand">🎴 ' + esc(s.names[q3]) + ' 손패 1장</button>';
          SD.EQUIP_SLOTS.forEach(function (sl) {
            if (s.equip[q3][sl] >= 0) {
              var em = shCardMeta(s.equip[q3][sl]);
              catOpts += '<button class="btn sm" data-act="shCat" data-c="' + selId + '" data-t="' + q3 + '" data-k="equip" data-slot="' + sl + '">' + em.emoji + ' ' + esc(s.names[q3]) + ' ' + esc(em.name) + ' 파괴</button>';
            }
          });
        }
        if (!catOpts) h += '<p class="small-note tm-warn">버릴 카드가 있는 대상이 없어요.</p>';
        else h += '<div class="sh-targets">' + catOpts + '</div>';
      } else {
        h += '<div class="row center"><button class="btn amber" data-act="shUse" data-c="' + selId + '">▶ 사용하기</button></div>';
      }
      h += '</div>';
    }
    h += '<div class="row center mt6"><button class="btn" data-act="shEndTurn">⏭ 턴 넘기기</button></div></div>';
  }

  if (s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-8).map(esc).join('<br>') + '</div>';
  return h;
}

/* ---------------- 22. 탑텐 TV (📺) ---------------- */
function viewTopTen(room, s, seat) {
  var host = BH_ROOM.isHost(room, App.me.id);
  var TT = BH.TopTen;
  var h = '', i;
  var cap = s.captain, isCap = seat === cap;
  h += '<div class="turn-bar"><span class="grow">📺 탑텐 TV</span><span class="sub">라운드 ' + s.round + '/' + s.maxRounds + ' · 캡틴 ' + esc(s.names[cap]) + '</span></div>';
  h += '<div class="player-pills">';
  for (i = 0; i < s.n; i++) {
    h += '<span class="ppill' + (i === cap ? ' on' : '') + '">' + pdot(i) + esc(s.names[i]) + (i === seat ? ' <b>(나)</b>' : '') + (i === cap ? ' 🎤' : '') + ' · ' + s.scores[i] + '점' + (s.unicorns[i] ? ' 🦄' + s.unicorns[i] : '') + (s.dung[i] ? ' 💩' + s.dung[i] : '') + '</span>';
  }
  h += '</div>';
  if (s.over) {
    var rw = s.result.winners || [];
    h += '<div class="result-box"><h3>🏆 ' + esc(rw.map(function (w) { return s.names[w]; }).join(', ')) + ' 우승!</h3><div class="rs-msg">' + esc(s.result.reason) + '</div></div>';
    h += '<div class="panel"><div class="panel-head"><h3>최종 점수</h3></div>' + s.names.map(function (nm, k) { return '<div class="tt-row"><b>' + esc(nm) + '</b> <span>' + s.scores[k] + '점</span> <span class="sub">🦄 ' + s.unicorns[k] + ' · 💩 ' + s.dung[k] + '</span></div>'; }).join('') + '</div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button><button class="btn" data-act="restartAsk">대기실로</button></div>' : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
    if (s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-10).map(esc).join('<br>') + '</div>';
    return h;
  }
  h += '<div class="panel tt-theme"><div class="panel-head"><h3>🎭 테마 질문 #' + s.theme.id + '</h3><span class="sub">' + TT.CAT_LABEL[s.theme.cat] + '</span></div><div class="tt-theme-text">' + esc(s.theme.text) + '</div><p class="small-note">디코 음성으로 각자 자기 숫자에 맞는 힌트를 말하세요. 숫자가 낮을수록 약하게, 높을수록 세게!</p></div>';
  if (s.phase === 'hint' || s.phase === 'order') {
    if (!isCap) {
      h += '<div class="panel tt-num-box"><div class="panel-head"><h3>🤫 내 비밀 숫자</h3><span class="sub">나만 보여요</span></div><div class="tt-num">' + s.myNumber + '</div><p class="small-note">이 숫자에 딱 맞는 힌트를 외치세요 (1 = 가장 약함 · 10 = 가장 셈)</p></div>';
    } else {
      h += '<div class="banner dark">🎤 캡틴은 숫자가 없어요 — 모두의 힌트를 듣고 1→10 순서로 정렬하세요!</div>';
    }
  }
  if (s.phase === 'hint') {
    var readyN = 0;
    for (i = 0; i < s.n; i++) if (i !== cap && s.ready[i]) readyN++;
    h += '<div class="panel"><div class="panel-head"><h3>🙋 힌트 현황 (' + readyN + '/' + (s.n - 1) + ')</h3></div><div class="row wrap center">';
    for (i = 0; i < s.n; i++) if (i !== cap) h += '<span class="ppill' + (s.ready[i] ? ' on' : '') + '">' + esc(s.names[i]) + (s.ready[i] ? ' ✅' : ' …') + '</span>';
    h += '</div>';
    if (!isCap) h += '<div class="row center mt10"><button class="btn amber" data-act="ttReady"' + (s.ready[seat] ? ' disabled' : '') + '>' + (s.ready[seat] ? '✅ 힌트 말했어요' : '🙋 힌트 말했어요!') + '</button></div>';
    else h += '<p class="small-note center mt6">모두가 힌트를 말하면 정렬 단계로 넘어가요.</p>';
    h += '</div>';
  }
  if (s.phase === 'order') {
    h += '<div class="panel"><div class="panel-head"><h3>📊 ' + (isCap ? '순서 정렬 (약한 힌트 → 센 힌트)' : '캡틴이 정렬 중인 순서') + '</h3><span class="sub">' + (isCap ? '◀ ▶로 자리를 바꾸고 제출하세요' : '기다려 주세요') + '</span></div><div class="tt-order">';
    s.order.forEach(function (os, idx) {
      h += '<div class="tt-item"><span class="tt-pos">' + (idx + 1) + '</span><span class="tt-name">' + pdot(os) + esc(s.names[os]) + (os === seat ? ' <b>(나)</b>' : '') + '</span>';
      if (isCap) h += '<span class="row"><button class="btn sm" data-act="ttMove" data-i="' + idx + '" data-d="-1"' + (idx === 0 ? ' disabled' : '') + '>◀</button><button class="btn sm" data-act="ttMove" data-i="' + idx + '" data-d="1"' + (idx === s.order.length - 1 ? ' disabled' : '') + '>▶</button></span>';
      h += '</div>';
    });
    h += '</div>';
    if (isCap) h += '<div class="row center mt10"><button class="btn amber big" data-act="ttSubmit">✅ 이 순서로 제출!</button></div>';
    h += '</div>';
  }
  if (s.phase === 'reveal' && s.roundResult) {
    var rr = s.roundResult;
    h += '<div class="banner ' + (rr.perfect ? 'dark' : 'ruby') + '">' + (rr.perfect ? '🦄 완벽 정렬! ' + (s.gameMode === 'classic' ? '모두 +2 · 캡틴 유니콘 +1' : '모두 +1') : '💩 빗나감! 정답은 아래 오름차순 — ' + (s.gameMode === 'classic' ? '캡틴 +' + rr.correct + '점' : '실패 ' + s.fails + '/' + s.failLimit)) + '</div>';
    h += '<div class="panel"><div class="panel-head"><h3>🎬 정답 공개 (오름차순)</h3><span class="sub">맞힌 자리 ' + rr.correct + '/' + rr.actual.length + '</span></div><div class="tt-order">';
    rr.actual.forEach(function (as, idx) {
      var okPos = rr.order[idx] === as;
      h += '<div class="tt-item ' + (okPos ? 'ok' : 'bad') + '"><span class="tt-pos">' + (idx + 1) + '</span><span class="tt-numbadge">' + rr.numbers[as] + '</span><span class="tt-name">' + pdot(as) + esc(s.names[as]) + '</span><span class="tt-mark">' + (okPos ? '✅' : '❌') + '</span></div>';
    });
    h += '</div>' + (rr.points && rr.points.some(function (v) { return v > 0; }) ? '<p class="small-note">이번 라운드 점수: ' + rr.points.map(function (v, k) { return v > 0 ? esc(s.names[k]) + ' +' + v : ''; }).filter(Boolean).join(' · ') + '</p>' : '') + '</div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="ttNext">' + (rr.final ? '🏁 최종 결과 보기' : '▶ 다음 라운드') + '</button></div>' : '<p class="felt-note center">방장이 다음으로 넘기길 기다리는 중…</p>';
  }
  if (s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-8).map(esc).join('<br>') + '</div>';
  return h;
}

/* ---------------- 23. 어른들의 진실 질문 (🔥) + v2 카테고리 확장 ---------------- */
function apChoiceLabel(s, rr, k) {
  var c = rr.choices ? rr.choices[k] : null;
  var kind = rr.kind, p = s.prompt || {};
  if (kind === 'judge') {
    if (k === s.challenger) return c === 'done' ? '🗣 설명 도전' : '🙈 포기(벌칙)';
    return c === 'ok' ? '👍 인정' : (c === 'no' ? '👎 불인정' : '?');
  }
  if (kind === 'who') return (c != null && c !== 'hidden') ? ('👉 ' + esc(s.names[c])) : '?';
  if (kind === 'history') return c === 'tell' ? '🫣 폭로' : '⏭ 패스(벌칙)';
  if (kind === 'balance') return c === 'a' ? p.a : (c === 'b' ? p.b : '?');
  if (kind === 'quiz') { var qv = Number(c); return (p.opts && p.opts[qv] ? p.opts[qv] : '?') + (qv === p.ans ? ' ✅' : ' ❌'); }
  if (kind === 'spin') return c === 'go' ? '🔥 도전' : '🙈 포기(벌칙)';
  if (kind === 'secret') return c === 'confess' ? '🤫 고백' : '🤐 비밀';
  if (kind === 'dare') return c === 'a' ? p.a : (c === 'b' ? p.b : '⏭ 패스(벌칙)');
  if (rr.mode === 'balance') return c === 'a' ? p.a : (c === 'b' ? p.b : '?');
  if (rr.mode === 'finger') return c === 'yes' ? '🙋 해봤다' : '🙅 안 해봤다';
  if (rr.mode === 'truth') return c === 'truth' ? '🗣️ 진실' : (c === 'dare' ? '🎯 도전' : '⏭ 패스');
  return (c != null && c !== 'hidden') ? ('👉 ' + esc(s.names[c])) : '?';
}
function viewAdult(room, s, seat) {
  var host = BH_ROOM.isHost(room, App.me.id);
  var AP = BH.AdultPack;
  var h = '', i;
  var myCh = s.choices[seat];
  var placed = myCh != null;
  var V2 = AP.catOf && AP.CATS;
  var modeName = AP.MINI_LABEL[s.mode] || (V2 && AP.catOf(s.mode) ? (AP.catOf(s.mode).emoji + ' ' + AP.catOf(s.mode).name) : s.mode);
  var kind = s.prompt && s.prompt.kind;
  h += '<div class="turn-bar"><span class="grow">🔥 어른들의 진실 질문</span><span class="sub">라운드 ' + s.round + '/' + s.maxRounds + ' · ' + modeName + ' · ' + (s.spice === 'spicy' ? '🌶️ 매운맛 19+' : '🍼 순한맛') + (s.gameMode === 'classic' ? ' · 👑' : ' · ⚡') + '</span></div>';
  h += '<div class="player-pills">';
  for (i = 0; i < s.n; i++) h += '<span class="ppill' + (i === seat ? ' on' : '') + '">' + pdot(i) + esc(s.names[i]) + (i === seat ? ' <b>(나)</b>' : '') + ' · ' + s.scores[i] + '점' + (s.folds[i] ? ' · 벌칙' + s.folds[i] : '') + '</span>';
  h += '</div>';
  if (s.over) {
    h += '<div class="result-box"><h3>🏆 ' + esc(s.result.winners.map(function (w) { return s.names[w]; }).join(', ')) + ' 우승!</h3><div class="rs-msg">' + esc(s.result.reason) + '</div></div>';
    h += '<div class="panel"><div class="panel-head"><h3>최종 점수</h3></div>' + s.names.map(function (nm, k) { return '<div class="tt-row"><b>' + esc(nm) + '</b> <span>' + s.scores[k] + '점</span> <span class="sub">벌칙 ' + s.folds[k] + '회</span></div>'; }).join('') + '</div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button><button class="btn" data-act="restartAsk">대기실로</button></div>' : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
    if (s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-10).map(esc).join('<br>') + '</div>';
    return h;
  }
  /* v2 카테고리 칩 (대기실에서 고른 카테고리 + 게임 중 방장 즉시 전환) */
  if (V2 && AP.CATS && AP.CATS.length) {
    h += '<div class="panel ap-catpanel"><div class="panel-head"><h3>🎚 카테고리</h3><span class="sub">' + (host ? '방장이 누르면 이번 라운드가 그 카테고리로 바뀜' : '방장이 고르는 카테고리') + '</span></div><div class="row wrap">' +
      AP.CATS.map(function (c) {
        return '<button class="chip sm ap-cat' + (s.cat === c.id ? ' on' : '') + '" data-act="apCat" data-v="' + c.id + '"' + (host ? '' : ' disabled') + '>' + c.emoji + ' ' + c.name + '</button>';
      }).join('') + '</div></div>';
  }
  h += '<div class="panel ap-prompt"><div class="panel-head"><h3>' + modeName + ' · 라운드 ' + s.round + '</h3><span class="sub">' + (s.spice === 'spicy' ? '19+ 매운맛' : '순한맛') + '</span></div>';
  if (s.mode === 'taboo') {
    h += '<div class="ap-text">🚫 금지어 없이 설명하세요!</div>';
    h += '<div class="ap-taboo-topic">' + esc(s.prompt.topic) + '</div>';
    h += '<div class="ap-banned">금지어: ' + (s.prompt.banned || []).map(function (b) { return '<span class="ap-ban">' + esc(b) + '</span>'; }).join(' ') + '</div>';
  } else if (s.mode === 'choseong') {
    h += '<div class="ap-text">🔤 초성 퀴즈 — ' + esc(s.prompt.tip) + '</div>';
    h += '<div class="ap-hint">' + esc(s.prompt.hint) + '</div>';
  } else if (s.mode === 'roulette') {
    h += '<div class="ap-text">🎰 수위 랜덤 룰렛 — ' + esc((AP.LV_LABEL && AP.LV_LABEL[s.prompt.level]) || '') + '</div>';
    h += '<div class="ap-text">' + esc(s.prompt.text) + '</div>';
  } else if (s.mode === 'redflag') {
    h += '<div class="ap-text">🚩 이 행동, 레드 플래그일까?</div>';
    h += '<div class="ap-text">' + esc(s.prompt.q) + '</div>';
  } else if (s.mode === 'dare') {
    h += '<div class="ap-text">🔥 둘 중 하나는 꼭!</div>';
    h += '<div class="ap-truth"><div class="ap-tbox"><b>A</b><p>' + esc(s.prompt.a) + '</p></div><div class="ap-tbox"><b>B</b><p>' + esc(s.prompt.b) + '</p></div></div>';
  } else {
    h += '<div class="ap-text">' + esc(s.prompt.text) + '</div>';
  }
  if (s.phase === 'play') {
    if (!placed) {
      if (kind === 'judge') {
        if (seat === s.challenger) {
          h += '<div class="banner dark">🎤 이번 도전자는 <b>' + esc(s.names[seat]) + ' (나)</b>! 금지어를 쓰지 않고 주제를 설명하세요.</div>';
          h += '<div class="row wrap center mt10"><button class="btn amber" data-act="apChoose" data-v="done">🗣 설명 완료! (+2)</button><button class="btn" data-act="apChoose" data-v="pass">🙈 못 하겠어요 (벌칙 +1)</button></div>';
        } else {
          h += '<div class="banner dark">🎤 도전자: <b>' + esc(s.names[s.challenger]) + '</b> — 설명을 듣고 인정 여부를 투표하세요!</div>';
          h += '<div class="row wrap center mt10"><button class="btn amber" data-act="apChoose" data-v="ok">👍 인정! (성공 +2)</button><button class="btn" data-act="apChoose" data-v="no">👎 불인정 (벌칙 +1)</button></div>';
        }
      } else if (kind === 'who') {
        h += '<p class="small-note">👉 ' + (s.gameMode === 'speed' ? '공개 지목 — 누구를 지목하는지 바로 보여요!' : '비밀 지목 — 모두 고르면 공개!') + ' (' + (s.submittedCount || 0) + '/' + s.n + ' 완료)</p>';
        h += '<div class="row wrap center">';
        for (var q = 0; q < s.n; q++) if (q !== seat) h += '<button class="btn sm" data-act="apChoose" data-v="' + q + '">👉 ' + esc(s.names[q]) + '</button>';
        h += '</div>';
      } else if (kind === 'history') {
        h += '<div class="row wrap center mt10"><button class="btn amber" data-act="apChoose" data-v="tell">🫣 폭로하기 (+2)</button><button class="btn" data-act="apChoose" data-v="pass">⏭ 패스 (벌칙 +1)</button></div>';
      } else if (kind === 'balance') {
        h += '<div class="row wrap center mt10"><button class="btn amber" data-act="apChoose" data-v="a">' + esc(s.prompt.a) + '</button><button class="btn amber" data-act="apChoose" data-v="b">' + esc(s.prompt.b) + '</button></div>';
      } else if (kind === 'quiz') {
        h += '<div class="row wrap center mt10">' + (s.prompt.opts || []).map(function (op, oi) {
          return '<button class="btn amber" data-act="apChoose" data-v="' + oi + '">' + esc(op) + '</button>';
        }).join('') + '</div>';
      } else if (kind === 'spin') {
        h += '<div class="row wrap center mt10"><button class="btn amber" data-act="apChoose" data-v="go">🔥 도전! (+2)</button><button class="btn" data-act="apChoose" data-v="fold">🙈 포기 (벌칙 +1)</button></div>';
      } else if (kind === 'secret') {
        h += '<div class="row wrap center mt10"><button class="btn amber" data-act="apChoose" data-v="confess">🤫 고백한다 (+2 · 혼자만이면 +3!)</button><button class="btn" data-act="apChoose" data-v="hide">🤐 비밀 지킨다 (0점)</button></div>';
      } else if (kind === 'dare') {
        h += '<div class="row wrap center mt10"><button class="btn amber" data-act="apChoose" data-v="a">A. ' + esc(s.prompt.a) + ' (+2)</button><button class="btn amber" data-act="apChoose" data-v="b">B. ' + esc(s.prompt.b) + ' (+2)</button><button class="btn" data-act="apChoose" data-v="pass">⏭ 패스 (벌칙 +1)</button></div>';
      } else if (s.mode === 'balance') {
        h += '<div class="row wrap center mt10"><button class="btn amber" data-act="apChoose" data-v="a">' + esc(s.prompt.a) + '</button><button class="btn amber" data-act="apChoose" data-v="b">' + esc(s.prompt.b) + '</button></div>';
      } else if (s.mode === 'finger') {
        h += '<div class="row wrap center mt10"><button class="btn amber" data-act="apChoose" data-v="yes">🙋 해봤다 (손가락 접기)</button><button class="btn" data-act="apChoose" data-v="no">🙅 안 해봤다 (+1점)</button></div>';
      } else if (s.mode === 'truth') {
        h += '<div class="ap-truth"><div class="ap-tbox"><b>🗣️ 진실</b><p>' + esc(s.prompt.t) + '</p></div><div class="ap-tbox"><b>🎯 도전</b><p>' + esc(s.prompt.d) + '</p></div></div>';
        h += '<div class="row wrap center mt10"><button class="btn amber" data-act="apChoose" data-v="truth">🗣️ 진실 (+1)</button><button class="btn amber" data-act="apChoose" data-v="dare">🎯 도전 (+2)</button><button class="btn" data-act="apChoose" data-v="pass">⏭ 패스 (벌칙 +1)</button></div>';
      } else {
        h += '<p class="small-note">👉 ' + (s.gameMode === 'speed' ? '공개 지목 — 누구를 지목하는지 바로 보여요!' : '비밀 지목 — 모두 고르면 공개!') + ' (' + (s.submittedCount || 0) + '/' + s.n + ' 완료)</p>';
        h += '<div class="row wrap center">';
        for (var q3 = 0; q3 < s.n; q3++) if (q3 !== seat) h += '<button class="btn sm" data-act="apChoose" data-v="' + q3 + '">👉 ' + esc(s.names[q3]) + '</button>';
        h += '</div>';
      }
    } else {
      h += '<p class="small-note mt10">✅ 선택 완료! 다른 사람을 기다리는 중… (' + (s.submittedCount || 0) + '/' + s.n + ')</p>';
      if (kind === 'who' && s.gameMode === 'speed') {
        h += '<div class="row wrap center mt10">';
        for (var q2 = 0; q2 < s.n; q2++) {
          var chv = s.choices[q2];
          h += '<span class="ppill' + (chv != null ? ' on' : '') + '">' + esc(s.names[q2]) + ((chv === 'hidden' || chv == null) ? ' …' : ' → ' + esc(s.names[chv])) + '</span>';
        }
        h += '</div>';
      }
    }
    h += '</div>';
  } else if (s.phase === 'reveal' && s.roundResult) {
    h += '</div>';
    var rr = s.roundResult;
    h += '<div class="panel"><div class="panel-head"><h3>📊 공개 결과</h3></div>';
    rr.lines.forEach(function (l) { h += '<div class="banner dark">' + esc(l) + '</div>'; });
    h += '<div class="tt-order">';
    s.names.forEach(function (nm, k) {
      var c = rr.choices[k], txt = apChoiceLabel(s, rr, k);
      h += '<div class="tt-item ' + (rr.points[k] > 0 ? 'ok' : '') + '"><span class="tt-name">' + pdot(k) + esc(nm) + (k === seat ? ' <b>(나)</b>' : '') + '</span><span class="sub">' + txt + '</span>' + (rr.points[k] > 0 ? '<span class="tt-mark">+' + rr.points[k] + '</span>' : '') + '</div>';
    });
    h += '</div></div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="apNext">' + (rr.final ? '🏁 최종 결과 보기' : '▶ 다음 라운드') + '</button></div>' : '<p class="felt-note center">방장이 다음으로 넘기길 기다리는 중…</p>';
  } else { h += '</div>'; }
  if (s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-8).map(esc).join('<br>') + '</div>';
  return h;
}

/* ---------------- 24. 비밀 의회 (🎩) ---------------- */
function viewDictator(room, s, seat) {
  var host = BH_ROOM.isHost(room, App.me.id);
  var DC = BH.Dictator;
  var h = '', i;
  var aliveN = 0;
  for (i = 0; i < s.n; i++) if (s.alive[i]) aliveN++;
  var myRole = s.myRole;
  var phaseTxt = { nominate: '👑 의장 지명', vote: '🗳️ 찬반 투표', presDiscard: '📜 의장 정책 폐기', chanEnact: '📜 총리 정책 통과', power: '⚡ 특별 권한', result: '🏁 결과' }[s.phase] || s.phase;
  h += '<div class="turn-bar"><span class="grow">🎩 비밀 의회</span><span class="sub">' + phaseTxt + ' · 개혁 ' + s.lib + '/' + s.libWin + ' · 수구 ' + s.fas + '/' + s.fasWin + '</span></div>';
  h += '<div class="dc-top"><div class="dc-track">표결 무산 ' + [0, 1, 2].map(function (t) { return t < s.electionTracker ? '🔴' : '⚪'; }).join('') + '</div><div class="dc-cards">덱 ' + s.deckCount + ' · 폐기 ' + s.discardCount + '</div></div>';
  h += '<div class="dc-players">';
  for (i = 0; i < s.n; i++) {
    var isPres = i === s.president && s.alive[i];
    var isCand = i === s.chancellorCand && s.alive[i];
    var isChan = i === s.chancellor && s.alive[i] && s.phase === 'chanEnact';
    var roleTxt = '';
    if (s.phase === 'result' || s.over) roleTxt = DC.ROLE_EMOJI[s.roles[i]] + ' ' + DC.ROLE_KR[s.roles[i]];
    else if (i === seat) roleTxt = DC.ROLE_EMOJI[myRole] + ' 나';
    else if (s.teammates && s.teammates.indexOf(i) >= 0) roleTxt = DC.ROLE_EMOJI[s.roles[i]] + ' 동료';
    h += '<div class="dc-pl' + (isPres ? ' pres' : '') + (i === seat ? ' me' : '') + (s.alive[i] ? '' : ' dead') + '">' + pdot(i) + ' <b>' + esc(s.names[i]) + '</b>' + (room.seatBots[i] ? ' 🤖' : '') + (i === seat ? ' <i>(나)</i>' : '') +
      (s.alive[i] ? '' : ' ☠️') + (isPres ? ' <span class="dc-badge pres">👑 의장</span>' : '') + (isChan ? ' <span class="dc-badge chan">🎖 총리</span>' : '') + (isCand && !isChan ? ' <span class="dc-badge cand">후보</span>' : '') +
      (roleTxt ? '<div class="dc-role">' + roleTxt + '</div>' : '') + '</div>';
  }
  h += '</div>';
  if (s.over) {
    var side = s.result.side;
    h += '<div class="result-box"><h3>🏆 ' + (side === 'lib' ? '🕊️ 개혁파 승리!' : '🏛️ 수구파 승리!') + '</h3><div class="rs-msg">' + esc(s.result.reason) + '</div></div>';
    h += '<div class="panel"><div class="panel-head"><h3>역할 공개</h3></div><div class="row wrap center">' + s.names.map(function (nm, k) { return '<span class="ppill">' + esc(nm) + ' · ' + DC.ROLE_EMOJI[s.roles[k]] + ' ' + DC.ROLE_KR[s.roles[k]] + '</span>'; }).join('') + '</div></div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button><button class="btn" data-act="restartAsk">대기실로</button></div>' : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
    if (s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-10).map(esc).join('<br>') + '</div>';
    return h;
  }
  if (myRole) {
    h += '<div class="banner ' + (myRole === 'lib' ? 'dark' : 'ruby') + '">내 정체: ' + DC.ROLE_EMOJI[myRole] + ' <b>' + DC.ROLE_KR[myRole] + '</b> — ' + esc(DC.ROLE_GOAL[myRole]) + (s.teammates && s.teammates.length ? ' · 동료: ' + s.teammates.map(function (t) { return esc(s.names[t]) + '(' + DC.ROLE_KR[s.roles[t]] + ')'; }).join(', ') : '') + '</div>';
  }
  if (s.investResult) {
    h += '<div class="banner dark">🔍 조사 결과 — ' + esc(s.names[s.investResult.target]) + ' 님: <b>' + (s.investResult.result === 'fas' ? '🏛️ 수구파' : '🕊️ 개혁파') + '</b></div>';
  }
  if (s.lastElection && s.phase === 'nominate') {
    var le = s.lastElection;
    h += '<div class="screen-note"><b>지난 표결</b> ' + esc(s.names[le.president]) + ' 의장 → ' + esc(s.names[le.candidate]) + ' 후보: 찬성 ' + le.ja + ' · 반대 ' + le.nein + ' — ' + (le.passed ? '당선 ✅' : '부결 ❌') + '<br>' + s.names.map(function (nm, k) { var v = le.votes[k]; return (v === 'ja' || v === 'nein') ? esc(nm) + ' ' + (v === 'ja' ? '🟢' : '🔴') : ''; }).filter(Boolean).join(' · ') + '</div>';
  }
  if (s.phase === 'nominate') {
    if (seat === s.president) {
      h += '<div class="panel"><div class="panel-head"><h3>👑 총리 후보 지명</h3><span class="sub">' + esc(s.names[seat]) + ' 의장 — 후보를 고르세요</span></div><div class="row wrap center">';
      for (i = 0; i < s.n; i++) {
        if (i === seat || !s.alive[i]) continue;
        var block = (aliveN >= 5 ? (i === s.prevPresident || i === s.prevChancellor) : (i === s.prevChancellor));
        h += '<button class="btn ' + (block ? '' : 'amber') + '" data-act="dcNominate" data-t="' + i + '"' + (block ? ' disabled' : '') + '>' + esc(s.names[i]) + (block ? ' (연임 제한)' : '') + '</button>';
      }
      h += '</div><p class="small-note mt6">' + (aliveN >= 5 ? '직전 의장·직전 총리는 지명할 수 없어요.' : '4인 이하 생존 — 직전 총리만 지명 불가.') + '</p></div>';
    } else {
      h += '<p class="felt-note center">👑 ' + esc(s.names[s.president]) + (room.seatBots[s.president] ? ' 🤖' : '') + ' 의장이 총리 후보를 지명하는 중…</p>';
    }
  } else if (s.phase === 'vote') {
    var myVote = s.votes[seat];
    if (s.alive[seat] && myVote == null) {
      h += '<div class="panel"><div class="panel-head"><h3>🗳️ 찬반 투표</h3><span class="sub">' + esc(s.names[s.president]) + ' 의장 → ' + esc(s.names[s.chancellorCand]) + ' 총리 후보</span></div><div class="row center"><button class="btn amber big" data-act="dcVote" data-v="ja">🟢 찬성 (Ja)</button><button class="btn big" data-act="dcVote" data-v="nein">🔴 반대 (Nein)</button></div><p class="small-note center mt6">과반 찬성이면 당선! (현재 생존 ' + aliveN + '명)</p></div>';
    } else {
      var doneV = 0;
      for (i = 0; i < s.n; i++) if (s.alive[i] && s.votes[i] != null) doneV++;
      h += '<p class="felt-note center">🗳️ 투표 중… (' + doneV + '/' + aliveN + ') ' + (s.alive[seat] ? '내 표: ' + (myVote === 'ja' ? '🟢 찬성' : '🔴 반대') : '탈락 — 투표 불가') + '</p>';
    }
  } else if (s.phase === 'presDiscard') {
    if (seat === s.president) {
      h += '<div class="panel"><div class="panel-head"><h3>📜 정책 3장 — 1장을 폐기하세요</h3><span class="sub">나만 보임 · 남은 2장은 총리에게</span></div><div class="row wrap center">';
      (s.presidentHand || []).forEach(function (card, idx) {
        h += '<button class="btn ' + (card === 'lib' ? '' : 'amber') + ' dc-cardbtn" data-act="dcDiscard" data-i="' + idx + '">' + (card === 'lib' ? '🕊️ 개혁 정책' : '🏛️ 수구 정책') + '<br><small>🗑️ 이 정책 폐기</small></button>';
      });
      h += '</div></div>';
    } else {
      h += '<p class="felt-note center">📜 ' + esc(s.names[s.president]) + (room.seatBots[s.president] ? ' 🤖' : '') + ' 의장이 정책 3장 중 1장을 고르는 중…</p>';
    }
  } else if (s.phase === 'chanEnact') {
    if (s.vetoRequest && seat === s.president) {
      h += '<div class="panel"><div class="panel-head"><h3>🛑 총리의 거부권 요청</h3><span class="sub">수락하면 두 정책 모두 폐기 · 표결 무산 +1</span></div><div class="row center"><button class="btn amber" data-act="dcVetoAccept">수락 (정책 폐기)</button><button class="btn" data-act="dcVetoReject">거절 (총리가 1장 통과)</button></div></div>';
    } else if (seat === s.chancellor) {
      h += '<div class="panel"><div class="panel-head"><h3>📜 정책 2장 — 1장을 통과시키세요</h3><span class="sub">나만 보임 · 나머지 1장은 폐기</span></div><div class="row wrap center">';
      (s.chancellorHand || []).forEach(function (card, idx) {
        h += '<button class="btn ' + (card === 'lib' ? '' : 'amber') + ' dc-cardbtn" data-act="dcEnact" data-i="' + idx + '">' + (card === 'lib' ? '🕊️ 개혁 정책' : '🏛️ 수구 정책') + '<br><small>✅ 이 정책 통과</small></button>';
      });
      h += '</div>';
      if (s.fas >= s.vetoUnlock && !s.vetoAsked && !s.vetoRequest) h += '<div class="row center mt10"><button class="btn ghost sm" data-act="dcVetoAsk">🛑 거부권 요청 (두 장 모두 폐기 제안)</button></div>';
      h += '</div>';
      if (s.vetoRequest) h += '<p class="felt-note center">🛑 의장이 거부권을 수락할지 결정 중…</p>';
    } else if (s.vetoRequest) {
      h += '<p class="felt-note center">🛑 총리가 거부권을 요청 — ' + esc(s.names[s.president]) + ' 의장이 결정 중…</p>';
    } else {
      h += '<p class="felt-note center">📜 ' + esc(s.names[s.chancellor]) + (room.seatBots[s.chancellor] ? ' 🤖' : '') + ' 총리가 정책 2장 중 1장을 고르는 중…</p>';
    }
  } else if (s.phase === 'power' && s.pendingPower) {
    var pwt = s.pendingPower.type;
    if (seat === s.president) {
      h += '<div class="panel"><div class="panel-head"><h3>' + DC.POWER_EMOJI[pwt] + ' 특별 권한 — ' + DC.POWER_KR[pwt] + '</h3><span class="sub">' + esc(s.names[seat]) + ' 의장 전용</span></div><p class="small-note">' + esc(DC.POWER_DESC[pwt]) + '</p>';
      if (pwt === 'peek') {
        h += '<div class="row wrap center mt10">' + (s.peekCards || []).map(function (c) { return '<span class="dc-peek ' + c + '">' + (c === 'lib' ? '🕊️ 개혁' : '🏛️ 수구') + '</span>'; }).join('') + '</div><div class="row center mt10"><button class="btn amber" data-act="dcPowerDone">👀 확인했어요</button></div>';
      } else {
        h += '<div class="row wrap center">';
        var pwAct = pwt === 'investigate' ? 'dcInvestigate' : (pwt === 'exec' ? 'dcExecute' : 'dcSpecial');
        for (i = 0; i < s.n; i++) if (i !== seat && s.alive[i]) h += '<button class="btn ' + (pwt === 'exec' ? '' : 'amber') + '" data-act="' + pwAct + '" data-t="' + i + '">' + (pwt === 'investigate' ? '🔍 ' : pwt === 'exec' ? '⚡ ' : '🎯 ') + esc(s.names[i]) + '</button>';
        h += '</div>';
      }
      h += '</div>';
    } else {
      h += '<p class="felt-note center">' + DC.POWER_EMOJI[pwt] + ' ' + esc(s.names[s.president]) + (room.seatBots[s.president] ? ' 🤖' : '') + ' 의장이 특별 권한(' + DC.POWER_KR[pwt] + ')을 쓰는 중…</p>';
    }
  }
  if (s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-10).map(esc).join('<br>') + '</div>';
  return h;
}

/* ---------------- 25. 국경 검문소 (💼) ---------------- */
function viewSheriffBag(room, s, seat) {
  var host = BH_ROOM.isHost(room, App.me.id);
  var SB = BH.SheriffBag;
  var h = '', i;
  var curPacker = s.phase === 'pack' ? s.turnOrder[s.packIdx] : -1;
  var curTgt = s.phase === 'inspect' ? s.turnOrder[s.inspectIdx] : -1;
  h += '<div class="turn-bar"><span class="grow">💼 국경 검문소</span><span class="sub">라운드 ' + s.round + '/' + s.totalRounds + ' · 보안관 ' + esc(s.names[s.sheriff]) + '</span></div>';
  h += '<div class="sb-players">';
  for (i = 0; i < s.n; i++) {
    var dcl = s.declares[i];
    var bag = s.bags[i] || [];
    var bagVisible = i === seat || s.revealed[i] || s.phase === 'roundEnd' || s.phase === 'result';
    h += '<div class="sb-pl' + (i === s.sheriff ? ' sheriff' : '') + (i === seat ? ' me' : '') + '">';
    h += '<div class="sb-pl-head">' + pdot(i) + ' <b>' + esc(s.names[i]) + '</b>' + (i === seat ? ' <i>(나)</i>' : '') + (room.seatBots[i] ? ' 🤖' : '') + (i === s.sheriff ? ' <span class="sb-badge">⭐ 보안관</span>' : '') + '</div>';
    h += '<div class="sb-money">💰 ' + s.money[i] + '닢' + (s.bonus[i] ? ' · 👑보너스 ' + s.bonus[i] : '') + ' · 🂠 손 ' + s.handCounts[i] + '장</div>';
    if (i !== s.sheriff) {
      if (dcl) {
        h += '<div class="sb-decl">선언: 합법 <b>' + SB.KINDS[dcl.kind].emoji + ' ' + SB.KINDS[dcl.kind].name + ' ' + dcl.count + '개</b>' + (dcl.bribe > 0 ? ' · 🤝 뇌물 ' + dcl.bribe + '닢' : '') + ' ' + (s.resolved[i] ? (s.revealed[i] ? '· 🔍 검문됨' : '· ✅ 통과') : '') + '</div>';
        if (bagVisible && bag.length) h += '<div class="sb-bag">' + bag.map(function (c) { var k = SB.KINDS[c.k]; return k.emoji + k.name; }).join(' ') + '</div>';
        else if (bag.length) h += '<div class="sb-bag hidden">🂠 가방 ' + bag.length + '장 (비공개)</div>';
      }
    }
    h += '</div>';
  }
  h += '</div>';
  if (s.over) {
    h += '<div class="result-box"><h3>🏆 ' + esc(s.result.winners.map(function (w) { return s.names[w]; }).join(', ')) + ' 우승!</h3><div class="rs-msg">' + esc(s.result.reason) + '</div></div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button><button class="btn" data-act="restartAsk">대기실로</button></div>' : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
    if (s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-10).map(esc).join('<br>') + '</div>';
    return h;
  }
  if (s.phase === 'pack') {
    if (seat === curPacker) {
      var sel = App.ui.sbSel || [], kind = App.ui.sbKind || null, bribe = App.ui.sbBribe || 0;
      h += '<div class="panel"><div class="panel-head"><h3>🎒 가방 싸기 — ' + esc(s.names[seat]) + ' 님 차례</h3><span class="sub">손패에서 1~5장 선택 · 합법 물품 종류 선언</span></div>';
      h += '<div class="sb-hand">';
      (s.hands[seat] || []).forEach(function (c) {
        var k = SB.KINDS[c.k], on = sel.indexOf(c.id) >= 0;
        h += '<button class="sb-card' + (on ? ' sel' : '') + (SB.isLegal(c.k) ? '' : ' contra') + '" data-act="sbPick" data-c="' + c.id + '"><span class="sb-emo">' + k.emoji + '</span><span class="sb-nm">' + esc(k.name) + '</span><span class="sb-val">' + k.value + '닢</span></button>';
      });
      h += '</div>';
      h += '<p class="small-note mt6">선택 ' + sel.length + '장 (최대 5장)' + (sel.length > 0 ? ' · <button class="link-btn" data-act="sbClearSel">선택 지우기</button>' : '') + '</p>';
      h += '<div class="setup-row"><span class="small-note">선언할 합법 물품</span>';
      SB.GOODS.forEach(function (g) { h += '<button class="chip' + (kind === g.id ? ' on' : '') + '" data-act="sbKind" data-k="' + g.id + '">' + g.emoji + ' ' + g.name + '</button>'; });
      h += '</div>';
      h += '<div class="setup-row"><span class="small-note">뇌물 제안</span>';
      [0, 1, 2, 3, 4, 5].forEach(function (b) { h += '<button class="chip' + (bribe === b ? ' on' : '') + '" data-act="sbBribe" data-v="' + b + '"' + (b > s.money[seat] ? ' disabled' : '') + '>' + (b === 0 ? '없음' : b + '닢') + '</button>'; });
      h += '</div>';
      h += '<div class="row center mt10"><button class="btn amber big" data-act="sbPack"' + (sel.length >= 1 && sel.length <= 5 && kind ? '' : ' disabled') + '>🎒 가방 제출하고 선언!</button></div>';
      h += '</div>';
    } else {
      h += '<p class="felt-note center">🎒 ' + esc(s.names[curPacker] || '') + (room.seatBots[curPacker] ? ' 🤖' : '') + ' 님이 가방을 싸고 있어요… (' + (s.packIdx + 1) + '/' + s.turnOrder.length + ')</p>';
    }
  } else if (s.phase === 'inspect') {
    var d = s.declares[curTgt];
    if (seat === s.sheriff) {
      h += '<div class="panel"><div class="panel-head"><h3>🔍 검문 — ' + esc(s.names[curTgt]) + ' 님의 가방</h3><span class="sub">' + (s.inspectIdx + 1) + '/' + s.turnOrder.length + '</span></div>';
      if (d) h += '<div class="banner dark">선언: 합법 <b>' + SB.KINDS[d.kind].emoji + ' ' + SB.KINDS[d.kind].name + ' ' + d.count + '개</b> · 가방 ' + (s.bagCounts[curTgt] || 0) + '장' + (d.bribe > 0 ? ' · 🤝 뇌물 <b>' + d.bribe + '닢</b> 제안됨' : ' · 뇌물 없음') + '</div>';
      h += '<div class="row wrap center mt10"><button class="btn amber" data-act="sbPass">✅ 통과' + (d && d.bribe > 0 ? ' (뇌물 ' + d.bribe + '닢 받기)' : '') + '</button><button class="btn" data-act="sbInspect">🔍 검문 (거짓이면 압수·벌금!)</button></div>';
      h += '<p class="small-note mt6">검문해서 합법이면 보안관이 보상금 ' + (d ? (d.count * SB.KINDS[d.kind].value) : 0) + '닢을 물어요.</p></div>';
    } else {
      h += '<p class="felt-note center">🔍 ' + esc(s.names[s.sheriff]) + (room.seatBots[s.sheriff] ? ' 🤖' : '') + ' 보안관이 ' + esc(s.names[curTgt] || '') + ' 님의 가방을 살피는 중…</p>';
    }
  } else if (s.phase === 'roundEnd') {
    var rr = s.roundResult || {};
    h += '<div class="panel"><div class="panel-head"><h3>📊 라운드 ' + s.round + ' 정산</h3></div>';
    (rr.lines || []).forEach(function (l) { h += '<div class="banner dark">' + esc(l) + '</div>'; });
    h += '</div>';
    if (host) h += '<div class="row center"><button class="btn amber big" data-act="sbNext">' + (s.round >= s.totalRounds ? '🏁 최종 결과 보기' : '▶ 다음 라운드') + '</button></div>';
    else h += '<p class="felt-note center">방장이 다음 라운드로 넘기길 기다리는 중…</p>';
  }
  if (s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-8).map(esc).join('<br>') + '</div>';
  return h;
}

/* ---------------- 26. 폭탄냥이 (💣) ---------------- */
function viewBoomCat(room, s, seat) {
  var host = BH_ROOM.isHost(room, App.me.id);
  var BC = BH.BoomCat;
  var h = '', i;
  var myTurn = !s.over && s.phase === 'play' && s.turn === seat;
  var aliveN = 0;
  for (i = 0; i < s.n; i++) if (!s.eliminated[i]) aliveN++;
  var stTxt;
  if (s.over) stTxt = '게임 종료';
  else if (s.phase === 'defuse') stTxt = (s.pending && s.pending.seat === seat) ? '💣 폭탄냥이! 간식으로 해체하세요!' : esc(s.names[s.pending.seat]) + ' 님이 폭탄냥이를 뽑았어요!';
  else if (s.phase === 'response' && s.pending) stTxt = s.pending.to === seat ? '❓ 응답하세요!' : esc(s.names[s.pending.to]) + ' 님이 응답 중…';
  else if (myTurn) stTxt = '👉 내 차례' + (s.turnsLeft > 1 ? ' (남은 턴 ' + s.turnsLeft + ')' : '');
  else stTxt = esc(s.names[s.turn]) + (room.seatBots[s.turn] ? ' 🤖 생각 중…' : ' 차례') + (s.turnsLeft > 1 ? ' (턴 ' + s.turnsLeft + ')' : '');
  h += '<div class="turn-bar"><span class="grow">💣 폭탄냥이</span><span class="sub">' + stTxt + ' · 생존 ' + aliveN + '/' + s.n + ' · 덱 ' + s.deckCount + '장</span></div>';
  h += '<div class="player-pills">';
  for (i = 0; i < s.n; i++) h += '<span class="ppill' + (s.turn === i && !s.over && !s.eliminated[i] ? ' on' : '') + '">' + pdot(i) + esc(s.names[i]) + (i === seat ? ' <b>(나)</b>' : '') + (s.eliminated[i] ? ' ☠️' : ' 🂠' + s.handCounts[i]) + '</span>';
  h += '</div>';
  if (s.over) {
    h += '<div class="result-box"><h3>🏆 ' + esc(s.result.winners.map(function (w) { return s.names[w]; }).join(', ')) + ' 우승!</h3><div class="rs-msg">' + esc(s.result.reason) + '</div></div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button><button class="btn" data-act="restartAsk">대기실로</button></div>' : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
    if (s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-10).map(esc).join('<br>') + '</div>';
    return h;
  }
  if (s.peek) {
    h += '<div class="banner dark">🔮 미래보기 — 덱 맨 위 3장: ' + (s.peek.cards || []).map(function (c) { var d = BC.CARDS[c.t]; return d.emoji + ' ' + d.name; }).join(' → ') + '</div>';
  }
  if (s.phase === 'defuse' && s.pending && s.pending.seat === seat) {
    var hasD = (s.hands[seat] || []).some(function (c) { return c.t === 'defuse'; });
    h += '<div class="panel"><div class="panel-head"><h3>💣 폭탄냥이를 뽑았다!</h3><span class="sub">간식(해체)이 있으면 살아남아요</span></div><div class="row center">' + (hasD ? '<button class="btn amber big" data-act="bcDefuse">🍤 간식으로 해체!</button>' : '<p class="small-note tm-warn">간식이 없어요…</p>') + '</div></div>';
  }
  if (s.phase === 'response' && s.pending) {
    var pd = s.pending;
    if (pd.to === seat) {
      var nopeC = null;
      (s.hands[seat] || []).forEach(function (c) { if (!nopeC && c.t === 'nope') nopeC = c; });
      h += '<div class="panel"><div class="panel-head"><h3>' + (pd.kind === 'favor' ? '🙏 부탁을 받았어요!' : pd.kind === 'combo' ? '🐱 고양이 콤보 대상이 됐어요!' : '🐾 할퀴기 공격을 받았어요!') + '</h3><span class="sub">' + esc(s.names[pd.from]) + ' 님의 행동</span></div>';
      if (pd.kind === 'attack') h += '<p class="small-note">수락하면 ' + pd.newTurns + '턴을 몰아서 치러야 해요!</p>';
      if (pd.kind === 'favor') {
        h += '<p class="small-note">건넬 카드를 고르세요:</p><div class="bc-hand">';
        (s.hands[seat] || []).forEach(function (c) { var d = BC.CARDS[c.t]; h += '<button class="bc-card" data-act="bcGive" data-c="' + c.id + '"><span class="bc-emo">' + d.emoji + '</span><span class="bc-nm">' + esc(d.name) + '</span></button>'; });
        h += '</div>';
      }
      h += '<div class="row wrap center mt10">' + (pd.kind !== 'favor' ? '<button class="btn amber" data-act="bcAccept">😤 그냥 받아들이기</button>' : '') + (nopeC ? '<button class="btn" data-act="bcNope">🙅 아니야! (거절)</button>' : '') + '</div></div>';
    } else {
      h += '<p class="felt-note center">⏳ ' + esc(s.names[pd.to]) + (room.seatBots[pd.to] ? ' 🤖 응답 중…' : ' 님의 응답을 기다리는 중…') + '</p>';
    }
  }
  if (s.phase === 'play' && !s.eliminated[seat]) {
    if (myTurn) {
      var sel = App.ui.bcSel;
      h += '<div class="panel"><div class="panel-head"><h3>내 손패 (' + (s.hands[seat] || []).length + '장)</h3><span class="sub">' + (sel != null ? '선택한 카드의 사용법을 고르세요' : '카드를 탭하면 사용 메뉴가 열려요') + '</span></div><div class="bc-hand">';
      (s.hands[seat] || []).forEach(function (c) {
        var d = BC.CARDS[c.t];
        h += '<button class="bc-card' + (sel === c.id ? ' sel' : '') + (c.t === 'defuse' ? ' defuse' : '') + '" data-act="bcCard" data-c="' + c.id + '"' + (c.t === 'defuse' ? ' disabled' : '') + '><span class="bc-emo">' + d.emoji + '</span><span class="bc-nm">' + esc(d.name) + '</span></button>';
      });
      h += '</div>';
      if (sel != null) {
        var sc = null;
        (s.hands[seat] || []).forEach(function (c) { if (c.id === sel) sc = c; });
        if (sc) {
          var sd = BC.CARDS[sc.t];
          h += '<div class="bc-actionbox"><p class="small-note" style="font-weight:800">' + sd.emoji + ' ' + esc(sd.name) + ' — ' + esc(sd.desc) + '</p>';
          var others = [];
          for (var q = 0; q < s.n; q++) if (q !== seat && !s.eliminated[q] && s.handCounts[q] > 0) others.push(q);
          if (sc.t === 'attack' || sc.t === 'skip' || sc.t === 'see' || sc.t === 'shuffle') {
            h += '<div class="row center"><button class="btn amber" data-act="bcPlay" data-c="' + sc.id + '">▶ 사용하기</button></div>';
          } else if (sc.t === 'favor') {
            if (others.length) h += '<div class="row wrap center">' + others.map(function (q) { return '<button class="btn sm amber" data-act="bcPlay" data-c="' + sc.id + '" data-t="' + q + '">🙏 ' + esc(s.names[q]) + ' (' + s.handCounts[q] + '장)</button>'; }).join('') + '</div>';
            else h += '<p class="small-note tm-warn">대상이 없어요.</p>';
          } else if (sd.cat) {
            var otherCat = null;
            (s.hands[seat] || []).forEach(function (c) { if (!otherCat && c.id !== sc.id && BC.isCat(c.t)) otherCat = c; });
            if (otherCat && others.length) h += '<div class="row wrap center">' + others.map(function (q) { return '<button class="btn sm amber" data-act="bcCombo" data-c="' + sc.id + '" data-c2="' + otherCat.id + '" data-t="' + q + '">🐱 콤보 → ' + esc(s.names[q]) + ' (' + s.handCounts[q] + '장)</button>'; }).join('') + '</div>';
            else h += '<p class="small-note tm-warn">고양이가 한 장 더 있어야 콤보를 쓸 수 있어요.</p>';
          } else if (sc.t === 'nope') {
            h += '<p class="small-note">🙅 아니야!는 다른 사람의 행동에 대한 응답으로만 쓸 수 있어요.</p>';
          }
          h += '</div>';
        }
      }
      h += '<div class="row center mt10"><button class="btn ' + (sel == null ? 'amber' : '') + '" data-act="bcDraw">🂠 덱에서 카드 뽑기 (' + s.deckCount + '장)</button></div></div>';
    } else {
      h += '<p class="felt-note center">' + stTxt + '</p>';
    }
  }
  if (s.discard && s.discard.length) h += '<p class="small-note center">🗑️ 최근 버린 카드: ' + s.discard.map(function (c) { var d = BC.CARDS[c.t]; return d.emoji + d.name; }).join(', ') + '</p>';
  if (s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-8).map(esc).join('<br>') + '</div>';
  return h;
}

/* ---------------- 27. 숫자 77 (🔢) ---------------- */
function viewRobo(room, s, seat) {
  var host = BH_ROOM.isHost(room, App.me.id);
  var RB = BH.Robo77;
  var h = '', i;
  var myTurn = !s.over && s.turn === seat && !s.out[seat];
  h += '<div class="turn-bar"><span class="grow">🔢 숫자 77</span><span class="sub">' + (s.over ? '게임 종료' : myTurn ? '👉 내 차례' + (s.playsLeft > 1 ? ' — 카드 ' + s.playsLeft + '장 더!' : '') : esc(s.names[s.turn]) + (room.seatBots[s.turn] ? ' 🤖 생각 중…' : ' 차례')) + ' · 방향 ' + (s.dir > 0 ? '↻' : '↺') + '</span></div>';
  var pct = Math.max(0, Math.min(100, Math.round(s.sum / 77 * 100)));
  var danger = pct >= 85 ? ' danger' : (pct >= 60 ? ' warn' : '');
  h += '<div class="panel rb-sum-panel"><div class="rb-sum' + danger + '"><span class="rb-sum-label">중앙 합계</span><span class="rb-sum-val">' + s.sum + '</span><span class="rb-sum-max">/ 77</span></div><div class="rb-bar"><span style="width:' + pct + '%"></span></div>';
  if (s.gameMode === 'classic') h += '<p class="small-note center mt6">⭐ 보너스 안착: ' + s.bonusNums.map(function (n) { return '<b class="' + (s.sum === n ? 'rb-hit' : '') + '">' + n + '</b>'; }).join(' · ') + '</p>';
  h += '</div>';
  h += '<div class="player-pills">';
  for (i = 0; i < s.n; i++) {
    var hearts = '';
    for (var k = 0; k < s.maxLives; k++) hearts += (k < s.lives[i] ? '❤️' : '🖤');
    h += '<span class="ppill' + (s.turn === i && !s.over && !s.out[i] ? ' on' : '') + '">' + pdot(i) + esc(s.names[i]) + (i === seat ? ' <b>(나)</b>' : '') + ' ' + (s.out[i] ? '☠️' : hearts) + (s.bonus[i] ? ' ⭐' + s.bonus[i] : '') + ' · 🂠' + s.handCounts[i] + '</span>';
  }
  h += '</div>';
  if (s.over) {
    h += '<div class="result-box"><h3>🏆 ' + esc(s.result.winners.map(function (w) { return s.names[w]; }).join(', ')) + ' 우승!</h3><div class="rs-msg">' + esc(s.result.reason) + '</div></div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button><button class="btn" data-act="restartAsk">대기실로</button></div>' : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
    if (s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-10).map(esc).join('<br>') + '</div>';
    return h;
  }
  if (s.lastPlay) {
    var lp = s.lastPlay;
    h += '<div class="banner ' + (lp.bust ? 'ruby' : 'dark') + '">' + (lp.bust ? '💥 ' : (lp.bonus ? '⭐ ' : '🎯 ')) + esc(s.names[lp.seat]) + ' 님: ' + esc(lp.text) + ' → ' + lp.before + (lp.bust ? ' → ' + lp.after + ' (77 초과! 목숨 -1)' : ' → ' + lp.after) + (lp.bonus ? ' · ⭐ 보너스!' : '') + '</div>';
  }
  if (myTurn) {
    h += '<div class="panel"><div class="panel-head"><h3>내 손패 (' + (s.hands[seat] || []).length + '장)</h3><span class="sub">' + (s.playsLeft > 1 ? '이번 턴 ' + s.playsLeft + '장 더 낼 수 있어요!' : '카드를 내면 합계에 적용 (77 초과 = 💥)') + '</span></div><div class="rb-hand">';
    (s.hands[seat] || []).forEach(function (c) {
      var after = RB.applyVal(s.sum, c);
      var bust = after > 77;
      var lbl = RB.cardText(c);
      var delta = '';
      if (c.k !== 'reverse' && c.k !== 'two') delta = '→ ' + after;
      h += '<button class="rb-card rb-' + c.k + (bust ? ' bust' : '') + '" data-act="rbPlay" data-c="' + c.id + '"><span class="rb-lbl">' + esc(lbl) + '</span><span class="rb-after">' + (bust ? '💥 ' + after : delta) + '</span></button>';
    });
    h += '</div><p class="small-note center mt6">' + (s.dir > 0 ? '↻ 시계 방향' : '↺ 반시계 방향') + ' · ' + (s.n > 1 ? '다음: ' + esc(s.names[((s.turn + s.dir) % s.n + s.n) % s.n]) : '혼자 도전 중') + '</p></div>';
  } else {
    h += '<p class="felt-note center">' + esc(s.names[s.turn]) + (room.seatBots[s.turn] ? ' 🤖 생각 중…' : ' 님 차례를 기다리는 중…') + '</p>';
  }
  if (s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-8).map(esc).join('<br>') + '</div>';
  return h;
}

/* =====================================================================
   EVENTS
   ===================================================================== */
/* =====================================================================
   28~32. 5차A 신작 5종 뷰 (장기 · 바둑 · 쇼기 · 스컬 · 노 땡스!)
   ===================================================================== */
function jgPieceKo(p) {
  var nm = { C: '차', P: '포', M: '마', E: '상', A: '사', G: '궁', J: p.s === 0 ? '졸' : '병' }[p.t] || '?';
  return nm;
}
function viewJanggi(room, s, seat) {
  var JG = BH.Janggi, host = BH_ROOM.isHost(room, App.me.id);
  var myTurn = !s.over && s.turn === seat;
  var h = '';
  var stTxt = s.over ? '게임 종료' : myTurn ? ('👉 내 차례 (' + (seat === 0 ? '초' : '한') + ')') : esc(s.names[s.turn]) + (room.seatBots[s.turn] ? ' 🤖 생각 중…' : ' 차례');
  if (s.check && !s.over) stTxt += ' · <b style="color:#ffb4a2">체크!</b>';
  h += '<div class="turn-bar"><span class="grow">🀄 장기' + (s.gameMode === 'speed' ? ' ⚡' : ' 👑') + ' · ' + stTxt + '</span><span class="sub">' + esc(s.names[0]) + '(초) vs ' + esc(s.names[1]) + '(한) · ' + s.moveNo + '/' + s.plyLimit + '수</span></div>';
  h += '<div class="jg-score"><span class="jg-sc0">초 기물 <b>' + s.material[0] + '</b></span><span class="jg-sc1">한 기물 <b>' + s.material[1] + '</b></span></div>';
  var legal = myTurn ? JG.legalMoves(s, seat) : [];
  var sel = App.ui.jgSel;
  var targets = [];
  if (sel != null) legal.forEach(function (m) { if (m.from === sel) targets.push(m.to); });
  h += '<div class="jg-board">';
  for (var i = 0; i < 90; i++) {
    var r = Math.floor(i / 9), c = i % 9, pc = s.board[i];
    var cls = 'jg-cell';
    if (c >= 3 && c <= 5 && (r <= 2 || r >= 7)) cls += ' palace';
    if (pc) cls += ' has jg-s' + pc.s;
    if (s.lastMove && (s.lastMove.from === i || s.lastMove.to === i)) cls += ' last';
    if (targets.indexOf(i) >= 0) cls += ' target';
    if (sel === i) cls += ' sel';
    if (pc && pc.t === 'G' && s.check && pc.s === s.turn) cls += ' check';
    var clickable = myTurn && ((pc && pc.s === seat) || targets.indexOf(i) >= 0);
    h += '<button class="' + cls + '" data-act="jgCell" data-i="' + i + '"' + (clickable ? '' : ' disabled') + '>' + (pc ? jgPieceKo(pc) : '') + '</button>';
  }
  h += '</div>';
  if (s.over) {
    h += '<div class="result-box"><h3>' + (s.winner === -1 ? '🤝 무승부' : '🏆 ' + esc(s.names[s.winner]) + ' (' + (s.winner === 0 ? '초' : '한') + ') 승리!') + '</h3><div class="rs-msg">' + esc(s.reason) + '</div></div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button><button class="btn" data-act="restartAsk">대기실로</button></div>'
      : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
  } else if (myTurn) {
    h += '<p class="felt-note center mt6">' + (sel != null ? '초록 칸 중 이동할 곳을 고르세요.' : '내 기물(' + (seat === 0 ? '초·아래' : '한·위') + ')을 골라 이동하세요.') + '</p>';
    if (s.gameMode === 'classic') h += '<div class="row center mt6"><button class="btn sm" data-act="jgResign">🏳 항복</button></div>';
  } else {
    h += '<p class="felt-note center mt6">' + esc(s.names[s.turn]) + (room.seatBots[s.turn] ? ' 🤖 생각 중…' : ' 님 차례를 기다리는 중…') + '</p>';
  }
  h += '<div class="panel"><div class="panel-head"><h3>기보</h3><span class="sub">' + s.moveNo + '수</span></div><div class="ch-moves">' +
    (s.history.length ? s.history.slice(-24).map(function (mv) { return '<span class="ch-mv">' + esc(mv) + '</span>'; }).join(' ') : '<span class="small-note">아직 이동 없음</span>') + '</div></div>';
  return h;
}

function viewBaduk(room, s, seat) {
  var host = BH_ROOM.isHost(room, App.me.id);
  var myP = seat + 1;
  var myTurn = !s.over && (s.turn - 1) === seat;
  var h = '';
  var stTxt = s.over ? '게임 종료' : myTurn ? ('👉 내 차례 (' + (myP === 1 ? '흑' : '백') + ')') : esc(s.names[s.turn - 1]) + (room.seatBots[s.turn - 1] ? ' 🤖 생각 중…' : ' 차례');
  h += '<div class="turn-bar"><span class="grow">🪨 바둑' + (s.gameMode === 'speed' ? ' ⚡ 9×9' : ' 👑 ' + s.size + '×' + s.size) + ' · ' + stTxt + '</span><span class="sub">' + esc(s.names[0]) + '(흑) vs ' + esc(s.names[1]) + '(백) · ' + s.moveNo + '수</span></div>';
  h += '<div class="bd-info"><span>⚫ 흑 따냄 ' + (s.captures[1] || 0) + '</span><span>⚪ 백 따냄 ' + (s.captures[2] || 0) + '</span><span>' + (s.passes > 0 ? '⏭ 연속 패스 ' + s.passes + '/2' : '') + '</span></div>';
  h += '<div class="bd-board bd-n' + s.size + '" style="grid-template-columns:repeat(' + s.size + ',1fr)">';
  for (var i = 0; i < s.size * s.size; i++) {
    var v = s.board[i];
    var cls = 'bd-cell' + (v === 1 ? ' b' : v === 2 ? ' w' : '');
    if (s.lastMove && s.lastMove.i === i) cls += ' last';
    var clickable = myTurn && v === 0;
    h += '<button class="' + cls + '" data-act="bdPoint" data-i="' + i + '"' + (clickable ? '' : ' disabled') + ' aria-label="' + (i + 1) + '"></button>';
  }
  h += '</div>';
  if (s.over) {
    var sc = s.score || {};
    h += '<div class="result-box"><h3>' + (s.winner === 1 ? '⚫' : '⚪') + ' 🏆 ' + esc(s.names[s.winner - 1]) + ' 승리!</h3><div class="rs-msg">' + esc(s.reason) + '</div>' +
      '<p class="small-note">면적 점수 — 흑 ' + sc.black + ' (돌 ' + sc.blackStones + ' + 집 ' + sc.blackTerritory + ') · 백 ' + sc.white + ' (돌 ' + sc.whiteStones + ' + 집 ' + sc.whiteTerritory + ' + 덤 ' + sc.komi + ')</p></div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button><button class="btn" data-act="restartAsk">대기실로</button></div>'
      : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
  } else if (myTurn) {
    h += '<div class="row center mt6"><button class="btn" data-act="bdPass">⏭ 패스 (2회 연속이면 종료)</button><button class="btn sm" data-act="bdResign">🏳 기권</button></div>';
    h += '<p class="felt-note center mt6">빈 교차점을 눌러 내 돌(' + (myP === 1 ? '흑' : '백') + ')을 놓으세요. 활로가 0이 된 상대 돌은 자동으로 따내요.</p>';
  } else {
    h += '<p class="felt-note center mt6">' + esc(s.names[s.turn - 1]) + (room.seatBots[s.turn - 1] ? ' 🤖 생각 중…' : ' 님 차례를 기다리는 중…') + '</p>';
  }
  if (s.log && s.log.length) h += '<div class="panel"><div class="panel-head"><h3>기보</h3><span class="sub">최근 ' + Math.min(8, s.log.length) + '수</span></div><div class="ch-moves">' + s.log.slice(-8).map(function (l) { return '<span class="ch-mv">' + esc(l) + '</span>'; }).join(' ') + '</div></div>';
  return h;
}

function sgPieceChar(code) {
  var base = code[1], pro = code.length > 2;
  var nm = pro ? ({ R: '龍', B: '馬', S: '全', N: '圭', L: '杏', P: 'と' }[base] || base) : ({ K: '王', R: '飛', B: '角', G: '金', S: '銀', N: '桂', L: '香', P: '歩' }[base] || base);
  return nm;
}
function viewShogi(room, s, seat) {
  var SG = BH.Shogi, host = BH_ROOM.isHost(room, App.me.id);
  var myTurn = !s.over && s.turn === seat;
  var h = '';
  var stTxt = s.over ? '게임 종료' : myTurn ? ('👉 내 차례 (' + (seat === 0 ? '선수·아래' : '후수·위') + ')') : esc(s.names[s.turn]) + (room.seatBots[s.turn] ? ' 🤖 생각 중…' : ' 차례');
  if (s.check && !s.over) stTxt += ' · <b style="color:#ffb4a2">체크!</b>';
  h += '<div class="turn-bar"><span class="grow">🎴 쇼기' + (s.gameMode === 'speed' ? ' ⚡ 5×5' : ' 👑 9×9') + ' · ' + stTxt + '</span><span class="sub">' + esc(s.names[0]) + '(선) vs ' + esc(s.names[1]) + '(후) · ' + s.moveNo + '/' + s.capPlies + '수</span></div>';
  h += '<div class="sg-hands"><b>내 손패</b> ';
  var myHand = (s.hands && s.hands[seat]) || [];
  if (!myHand.length) h += '<span class="small-note">없음 (상대 기물을 잡으면 손패로 들어와요)</span>';
  else {
    var seen = {};
    myHand.forEach(function (t) {
      seen[t] = (seen[t] || 0) + 1;
    });
    Object.keys(seen).forEach(function (t) {
      var picked = App.ui.sgDrop === t;
      h += '<button class="btn sm' + (picked ? ' amber' : '') + '" data-act="sgHandPick" data-t="' + t + '"' + (myTurn ? '' : ' disabled') + '>' + sgPieceChar('0' + t) + ' ×' + seen[t] + (picked ? ' — 놓을 칸!' : '') + '</button> ';
    });
  }
  h += '</div>';
  var legal = myTurn ? SG.genMoves(s, seat) : [];
  var sel = App.ui.sgSel, tgts = [];
  if (sel != null) legal.forEach(function (m) { if (m.type === 'move' && m.from === sel) tgts.push(m.to); });
  if (App.ui.sgDrop) { legal.forEach(function (m) { if (m.type === 'drop' && m.t === App.ui.sgDrop && tgts.indexOf(m.to) < 0) tgts.push(m.to); }); }
  h += '<div class="sg-board sg-n' + s.size + '" style="grid-template-columns:repeat(' + s.size + ',1fr)">';
  for (var i = 0; i < s.size * s.size; i++) {
    var code = s.board[i], r = Math.floor(i / s.size), c = i % s.size;
    var cls = 'sg-cell';
    if (code) cls += ' has sg-s' + code[0];
    if (s.lastMove && s.lastMove.to === i) cls += ' last';
    if (tgts.indexOf(i) >= 0) cls += ' target';
    if (sel === i) cls += ' sel';
    var clickable = myTurn && ((code && +code[0] === seat) || tgts.indexOf(i) >= 0);
    h += '<button class="' + cls + '" data-act="sgCell" data-i="' + i + '"' + (clickable ? '' : ' disabled') + '>' +
      (code ? '<span class="sg-pc">' + sgPieceChar(code) + '</span>' : '') + (code && code.length > 2 ? '<i class="sg-pro"></i>' : '') + '</button>';
  }
  h += '</div>';
  if (s.over) {
    h += '<div class="result-box"><h3>' + (s.winner === -1 ? '🤝 무승부' : '🏆 ' + esc(s.names[s.winner]) + ' (' + (s.winner === 0 ? '선수' : '후수') + ') 승리!') + '</h3><div class="rs-msg">' + esc(s.reason) + '</div></div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button><button class="btn" data-act="restartAsk">대기실로</button></div>'
      : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
  } else if (myTurn) {
    h += '<p class="felt-note center mt6">' + (App.ui.sgDrop ? '초록 칸을 눌러 손패의 기물을 드롭하세요. (2보 금지: 같은 줄에 보가 있으면 불가)' : sel != null ? '초록 칸 중 이동할 곳을 고르세요. 상대 진영(끝줄)에 들어가면 자동 승격!' : '내 기물을 고르거나, 손패 기물을 눌러 드롭하세요.') + '</p>';
    h += '<div class="row center mt6"><button class="btn sm" data-act="sgResign">🏳 기권</button></div>';
  } else {
    h += '<p class="felt-note center mt6">' + esc(s.names[s.turn]) + (room.seatBots[s.turn] ? ' 🤖 생각 중…' : ' 님 차례를 기다리는 중…') + '</p>';
  }
  h += '<div class="panel"><div class="panel-head"><h3>기보</h3><span class="sub">' + s.moveNo + '수</span></div><div class="ch-moves">' +
    (s.history.length ? s.history.slice(-20).map(function (mv) { return '<span class="ch-mv">' + esc(mv) + '</span>'; }).join(' ') : '<span class="small-note">아직 이동 없음</span>') + '</div></div>';
  return h;
}

function skStackHtml(st, mine) {
  if (!st.length) return '<span class="small-note">비어 있음</span>';
  var out = '';
  for (var i = st.length - 1; i >= 0; i--) {
    var t = st[i];
    var cls = 'sk-tile' + (t === 's' ? ' skull' : t === 'f' ? ' flower' : ' hidden');
    var lbl = t === 's' ? '💀' : t === 'f' ? '🌹' : '🂠';
    out += '<span class="' + cls + '">' + (mine || t === '?' ? lbl : lbl) + '</span>';
  }
  return out;
}
function viewSkull(room, s, seat) {
  var host = BH_ROOM.isHost(room, App.me.id);
  var h = '', i;
  var totalTiles = 0;
  for (i = 0; i < s.n; i++) totalTiles += s.stacks[i].length;
  var phaseTxt = s.over ? '게임 종료' : s.phase === 'place' ? ('깔기 ' + s.placeRound + '/' + s.maxPlaceRounds + '차') : s.phase === 'bid' ? '입찰' : '뒤집기';
  h += '<div class="turn-bar"><span class="grow">💀 스컬' + (s.gameMode === 'speed' ? ' ⚡ 1승' : ' 👑 2승') + ' · 라운드 ' + s.round + ' · ' + phaseTxt + '</span><span class="sub">목표 ' + s.targetWins + '승 · 테이블 타일 ' + totalTiles + '장</span></div>';
  h += '<div class="player-pills">';
  for (i = 0; i < s.n; i++) {
    h += '<span class="ppill' + (i === s.turn ? ' on' : '') + (s.eliminated[i] ? ' out' : '') + '">' + pdot(i) + esc(s.names[i]) + (i === seat ? ' <b>(나)</b>' : '') + (room.seatBots[i] ? ' 🤖' : '') +
      ' · 🏆' + s.wins[i] + (s.eliminated[i] ? ' ☠ 탈락' : '') + (s.bidBy === i && s.phase !== 'place' ? ' · 🗣️ ' + s.bid + '개' : '') + '</span>';
  }
  h += '</div>';
  if (s.lastRound) {
    var lr = s.lastRound;
    h += '<div class="banner ' + (lr.success ? 'dark' : 'ruby') + '">' + (lr.success ? '🏆 라운드 ' + lr.round + ' — ' + esc(s.names[lr.by]) + ' 님이 ' + lr.amount + '개 선언 성공!' : '💀 라운드 ' + lr.round + ' — ' + esc(s.names[lr.by]) + ' 님 실패! ' + (lr.removed ? (lr.removed.tile === 's' ? '해골' : '꽃') + ' 1장 무작위 폐기' : '')) + '</div>';
    if (lr.flips && lr.flips.length) {
      h += '<div class="sk-flips"><span class="small-note">뒤집은 순서:</span> ' + lr.flips.map(function (f) { return '<span class="sk-tile ' + (f.tile === 's' ? 'skull' : 'flower') + '">' + (f.tile === 's' ? '💀' : '🌹') + '</span><sub>' + esc(s.names[f.seat]) + '</sub>'; }).join(' ') + '</div>';
    }
  }
  if (s.over) {
    h += '<div class="result-box"><h3>' + (s.winner >= 0 ? '🏆 ' + esc(s.names[s.winner]) + ' 우승!' : '🤝 무승부') + '</h3><div class="rs-msg">' + esc(s.reason) + '</div></div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button><button class="btn" data-act="restartAsk">대기실로</button></div>' : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
  } else if (s.phase === 'place') {
    h += '<div class="panel"><div class="panel-head"><h3>🂠 깔기 ' + s.placeRound + '/' + s.maxPlaceRounds + '차</h3><span class="sub">' + esc(s.names[s.turn]) + (s.turn === seat ? ' (나)' : '') + ' 차례</span></div>' +
      '<p class="small-note">각자 자기 앞 스택에 한 장씩 뒤집어 놓습니다. 꽃 3장 + 해골 1장 — 두 번째 차례까지 깔고 나면 입찰이 시작돼요.</p>';
    if (s.turn === seat) {
      var mh = s.hands[seat];
      h += '<div class="row center mt10">' +
        '<button class="btn amber" data-act="skPlace" data-t="f"' + (mh.f > 0 ? '' : ' disabled') + '>🌹 꽃 깔기 (' + mh.f + '장)</button>' +
        '<button class="btn" data-act="skPlace" data-t="s"' + (mh.s > 0 ? '' : ' disabled') + '>💀 해골 깔기 (' + mh.s + '장)</button></div>';
    } else h += '<p class="felt-note center mt6">' + esc(s.names[s.turn]) + (room.seatBots[s.turn] ? ' 🤖 깔는 중…' : ' 님이 깔기를 기다리는 중…') + '</p>';
    h += '</div>';
  } else if (s.phase === 'bid') {
    h += '<div class="panel"><div class="panel-head"><h3>🗣️ 입찰</h3><span class="sub">' + (s.bid > 0 ? esc(s.names[s.bidBy]) + ' 님이 ' + s.bid + '개 선언' : '아직 선언 없음') + '</span></div>' +
      '<p class="small-note">자기 스택은 내가 어떤 타일을 깔았는지 보여요. 이번에 꽃을 ' + (s.bid + 1) + '개 이상 꽃을 수 있다고 생각되면 숫자를 올리고, 아니면 패스! (손패가 남았으면 한 장 더 깔아도 돼요)</p>';
    if (s.turn === seat) {
      var bh = s.hands[seat], handN = bh.f + bh.s;
      h += '<div class="row wrap center mt10">';
      for (var amt = s.bid + 1; amt <= totalTiles; amt++) {
        h += '<button class="btn sm' + (amt === s.bid + 1 ? ' amber' : '') + '" data-act="skBid" data-v="' + amt + '">' + amt + '개 선언</button>';
      }
      h += '</div><div class="row center mt10">';
      if (s.bid > 0) h += '<button class="btn" data-act="skPass">🙅 패스</button>';
      if (handN > 0) h += '<button class="btn" data-act="skPlace" data-t="f"' + (bh.f > 0 ? '' : ' disabled') + '>🌹 한 장 더 깔기 (' + bh.f + ')</button><button class="btn" data-act="skPlace" data-t="s"' + (bh.s > 0 ? '' : ' disabled') + '>💀 해골 더 깔기 (' + bh.s + ')</button>';
      h += '</div>';
    } else h += '<p class="felt-note center mt6">' + esc(s.names[s.turn]) + (room.seatBots[s.turn] ? ' 🤖 입찰 중…' : ' 님 차례를 기다리는 중…') + '</p>';
    h += '</div>';
  } else if (s.phase === 'reveal' && s.reveal) {
    var rv = s.reveal;
    h += '<div class="panel"><div class="panel-head"><h3>🔍 뒤집기 — ' + esc(s.names[rv.by]) + ' 님의 ' + rv.amount + '개 선언</h3><span class="sub">꽃 ' + rv.count + '/' + rv.amount + '</span></div>';
    h += '<p class="small-note">본인 스택부터 위에서 차례로 뒤집습니다. 해골이 나오면 즉시 실패! 본인 스택이 모두 꽃이면 상대 스택을 하나씩 골라 뒤집어요.</p>';
    var ownDone = rv.pos[rv.by] >= s.stacks[rv.by].length;
    if (rv.by === seat && ownDone && !rv.failed) {
      h += '<div class="row wrap center mt10">';
      for (i = 0; i < s.n; i++) {
        if (i === seat) continue;
        var left = s.stacks[i].length - rv.pos[i];
        h += '<button class="btn amber" data-act="skFlip" data-t="' + i + '"' + (left > 0 ? '' : ' disabled') + '>' + esc(s.names[i]) + ' 스택 뒤집기 (' + left + '장)</button>';
      }
      h += '</div>';
    } else if (rv.by !== seat) h += '<p class="felt-note center mt6">' + esc(s.names[rv.by]) + ' 님이 뒤집는 중…</p>';
    h += '</div>';
  }
  h += '<div class="panel"><div class="panel-head"><h3>🂠 테이블 스택</h3><span class="sub">내 스택만 앞면이 보여요</span></div>';
  for (i = 0; i < s.n; i++) {
    var stk = s.stacks[i] || [];
    h += '<div class="sk-row' + (i === seat ? ' me' : '') + (s.eliminated[i] ? ' out' : '') + '"><span class="sk-name">' + pdot(i) + esc(s.names[i]) + (i === seat ? ' <b>(나)</b>' : '') + (room.seatBots[i] ? ' 🤖' : '') + '</span>' +
      '<span class="sk-stack">' + skStackHtml(stk, i === seat) + '</span>' +
      '<span class="sub">손패 ' + (i === seat ? (s.hands[i].f + '🌹 ' + s.hands[i].s + '💀') : ('타일 ' + s.hands[i].total + '장')) + '</span></div>';
  }
  h += '</div>';
  if (s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-8).map(esc).join('<br>') + '</div>';
  return h;
}

function viewNoThanks(room, s, seat) {
  var host = BH_ROOM.isHost(room, App.me.id);
  var NT = BH.NoThanks;
  var h = '', i;
  var myTurn = !s.over && s.turn === seat;
  var stTxt = s.over ? '게임 종료' : myTurn ? '👉 내 차례' : esc(s.names[s.turn]) + (room.seatBots[s.turn] ? ' 🤖 생각 중…' : ' 차례');
  h += '<div class="turn-bar"><span class="grow">🎫 노 땡스!' + (s.gameMode === 'speed' ? ' ⚡' : ' 👑') + ' · ' + stTxt + '</span><span class="sub">카드 ' + s.round + '/' + s.cardCount + ' · 남은 덱 ' + Math.max(0, s.deck.length - s.deckIdx) + '장</span></div>';
  h += '<div class="player-pills">';
  for (i = 0; i < s.n; i++) {
    var rs = NT.runScore(s.cards[i]);
    h += '<span class="ppill' + (i === s.turn ? ' on' : '') + '">' + pdot(i) + esc(s.names[i]) + (i === seat ? ' <b>(나)</b>' : '') + (room.seatBots[i] ? ' 🤖' : '') +
      ' · 카드 ' + s.cards[i].length + ' · 칩 ' + s.chips[i] + ' · 점수 ' + (rs - s.chips[i]) + '</span>';
  }
  h += '</div>';
  if (s.over && s.result) {
    h += '<div class="result-box"><h3>🏆 ' + esc(s.result.winners.map(function (w) { return s.names[w]; }).join(', ')) + ' 우승!</h3><div class="rs-msg">' + esc(s.result.reason) + '</div></div>';
    h += '<div class="panel"><div class="panel-head"><h3>최종 점수 (낮을수록 좋아요)</h3></div>';
    for (i = 0; i < s.n; i++) {
      var arr = s.cards[i].slice().sort(function (a, b) { return a - b; });
      var runs = [];
      for (var k = 0; k < arr.length; k++) if (k === 0 || arr[k] !== arr[k - 1] + 1) runs.push(arr[k]);
      h += '<div class="tt-row"><b>' + esc(s.names[i]) + (i === seat ? ' <b>(나)</b>' : '') + '</b><span>' + s.scores[i] + '점</span><span class="sub">카드합 ' + s.result.runs[i] + ' (' + runs.join('+') + ') − 칩 ' + s.chips[i] + ' · 카드 ' + arr.join(', ') + '</span></div>';
    }
    h += '</div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button><button class="btn" data-act="restartAsk">대기실로</button></div>'
      : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
    if (s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-8).map(esc).join('<br>') + '</div>';
    return h;
  }
  h += '<div class="panel nt-cardbox"><div class="panel-head"><h3>🎫 공개 카드</h3><span class="sub">' + esc(s.names[s.turn]) + ' 님 차례</span></div>' +
    '<div class="nt-card"><div class="nt-num">' + s.currentCard + '</div><div class="nt-chips">🪙 위에 쌓인 칩 <b>' + s.chipsOnCard + '</b>개</div></div>' +
    '<p class="small-note">받으면 이 카드와 쌓인 칩을 모두 가져요. 거절하면 칩 1개를 올리고 다음 사람에게 넘겨요. 칩이 0개면 무조건 받아야 해요.</p>';
  if (myTurn) {
    h += '<div class="row center mt10">' +
      '<button class="btn amber big" data-act="ntTake">🙌 받기 (카드 ' + s.currentCard + ' + 칩 ' + s.chipsOnCard + ')</button>' +
      '<button class="btn big" data-act="ntPay"' + (s.chips[seat] > 0 ? '' : ' disabled') + '>💸 거절 (칩 1개 올리기 · 남은 칩 ' + s.chips[seat] + ')</button></div>';
  } else {
    h += '<p class="felt-note center mt6">' + esc(s.names[s.turn]) + (room.seatBots[s.turn] ? ' 🤖 고민 중…' : ' 님을 기다리는 중…') + '</p>';
  }
  h += '</div>';
  h += '<div class="panel"><div class="panel-head"><h3>🃏 내 카드</h3><span class="sub">연속 숫자 묶음은 가장 작은 숫자만 점수 · 칩은 마이너스</span></div>';
  for (i = 0; i < s.n; i++) {
    var mine = s.cards[i].slice().sort(function (a, b) { return a - b; });
    h += '<div class="nt-row' + (i === seat ? ' me' : '') + '"><span class="nt-name">' + pdot(i) + esc(s.names[i]) + (i === seat ? ' <b>(나)</b>' : '') + '</span>' +
      (i === seat ? '<span class="nt-cards">' + (mine.length ? mine.map(function (v) { return '<span class="nt-chip">' + v + '</span>'; }).join('') : '<span class="small-note">없음</span>') + '</span>' : '<span class="sub">카드 ' + mine.length + '장</span>') +
      '<span class="sub">칩 ' + s.chips[i] + ' · 현재 ' + (NT.runScore(s.cards[i]) - s.chips[i]) + '점</span></div>';
  }
  h += '</div>';
  if (s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-6).map(esc).join('<br>') + '</div>';
  return h;
}

/* =====================================================================
   33~38. 5차B·5차C 신작 6종 뷰 (홀덤 · 아발론 · 마피아 · 인사이더 · 더 마인드 · 말놀이 통합팩)
   — 모두 BH.projectForPlayer()가 비밀을 가린 투영 상태 s 로만 그린다.
   ===================================================================== */
function hmCardHtml(c, extra) {
  var lbl = (window.BH_GAMES7 && BH_GAMES7.holdem) ? BH_GAMES7.holdem.cardLabel(c) : '?';
  var red = /[♥♦]/.test(lbl) ? ' red' : '';
  return '<span class="hm-card' + red + (extra ? ' ' + extra : '') + '">' + esc(lbl) + '</span>';
}

/* ---------------- 33. 텍사스 홀덤 (🃏) ---------------- */
function viewHoldem(room, s, seat) {
  var G7 = window.BH_GAMES7;
  var host = BH_ROOM.isHost(room, App.me.id);
  var h = '', i;
  var myTurn = !s.over && s.turn === seat && s.phase !== 'showdown' && s.phase !== 'over';
  var phaseTxt = { preflop: '프리플랍', flop: '플랍', turn: '턴', river: '리버', showdown: '쇼다운', over: '게임 종료' }[s.phase] || s.phase;
  var potNow = s.pot; for (i = 0; i < s.n; i++) potNow += s.bet[i];
  h += '<div class="turn-bar"><span class="grow">🃏 텍사스 홀덤 · ' + phaseTxt + ' · 핸드 ' + s.handNo + '/' + s.maxHands + '</span><span class="sub">블라인드 ' + s.sb + '/' + s.bb + ' · 팟 ' + potNow + '</span></div>';
  h += '<div class="hm-players">';
  for (i = 0; i < s.n; i++) {
    h += '<div class="hm-p' + (i === seat ? ' me' : '') + (s.folded[i] ? ' folded' : '') + (s.turn === i && !s.over && s.phase !== 'showdown' ? ' on' : '') + '">' +
      '<span class="hm-p-top">' + pdot(i) + '<b>' + esc(s.names[i]) + '</b>' + (i === seat ? ' (나)' : '') + (room.seatBots[i] ? ' 🤖' : '') + (s.dealer === i ? ' <span class="hm-tag">딜러</span>' : '') + '</span>' +
      '<span class="hm-p-chips">🪙 ' + s.chips[i] + (s.bet[i] > 0 ? ' · 베팅 ' + s.bet[i] : '') + '</span>' +
      (s.folded[i] ? '<span class="hm-tag off">폴드</span>' : (s.allIn[i] ? '<span class="hm-tag">올인</span>' : '')) +
      '</div>';
  }
  h += '</div>';
  h += '<div class="panel hm-board-panel"><div class="panel-head"><h3>🏁 보드</h3><span class="sub">' + s.board.length + '/5장 · 팟 ' + potNow + '</span></div><div class="hm-cards">';
  if (!s.board.length) h += '<span class="small-note">아직 보드 카드가 없어요</span>';
  for (i = 0; i < s.board.length; i++) h += hmCardHtml(s.board[i]);
  h += '</div></div>';
  var myHole = (s.hole && s.hole[seat]) || [];
  h += '<div class="panel"><div class="panel-head"><h3>🂠 내 홀카드</h3><span class="sub">' + (myHole.length === 2 && G7 ? esc(G7.holdem.holeLabel(myHole)) : '') + '</span></div><div class="hm-cards">';
  if (myHole.length) { for (i = 0; i < myHole.length; i++) h += hmCardHtml(myHole[i], 'big'); }
  else h += '<span class="small-note">이번 핸드에는 홀카드가 없어요</span>';
  h += '</div></div>';
  if (s.lastAction && s.lastAction.text) h += '<div class="banner dark">' + esc(s.lastAction.text) + '</div>';
  if (s.handResult) {
    var hr = s.handResult;
    h += '<div class="panel"><div class="panel-head"><h3>🎯 핸드 결과</h3><span class="sub">' + esc(hr.reason || '') + '</span></div>';
    if (hr.winners && hr.winners.length) h += '<p class="small-note"><b>승자: ' + hr.winners.map(function (w) { return esc(s.names[w]); }).join(', ') + '</b></p>';
    (hr.hands || []).forEach(function (hd) {
      h += '<div class="hm-res-line">' + pdot(hd.seat) + '<b>' + esc(hd.name || s.names[hd.seat]) + '</b> <span class="sub">' + esc(hd.handName || '') + '</span> <span class="hm-mini">' + esc(hd.cardsText || '') + '</span></div>';
    });
    h += '</div>';
  }
  if (s.over) {
    var rr = s.result || {};
    h += '<div class="result-box"><h3>🏆 ' + esc((rr.winners || []).map(function (w) { return s.names[w]; }).join(', ')) + ' 우승!</h3><div class="rs-msg">' + esc(rr.reason || '') + '</div></div>';
    h += '<div class="panel"><div class="panel-head"><h3>최종 칩</h3></div>';
    for (i = 0; i < s.n; i++) h += '<div class="tt-row"><b>' + pdot(i) + esc(s.names[i]) + (i === seat ? ' (나)' : '') + '</b><span>' + (rr.chips ? rr.chips[i] : s.chips[i]) + ' 칩</span></div>';
    h += '</div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button><button class="btn" data-act="restartAsk">대기실로</button></div>'
      : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
    if (s.log && s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-10).map(esc).join('<br>') + '</div>';
    return h;
  }
  if (s.phase === 'showdown') {
    h += '<p class="felt-note center">🃏 핸드 정산 완료 — 다음 핸드를 시작하세요.</p>';
    h += '<div class="row center mt10"><button class="btn amber big" data-act="hmNext">▶ 다음 핸드</button></div>';
  } else if (myTurn) {
    var la = G7 ? G7.holdem.legalActions(s, seat) : null;
    var toCall = Math.max(0, s.currentBet - s.bet[seat]);
    h += '<div class="panel"><div class="panel-head"><h3>👉 내 차례</h3><span class="sub">' + (toCall > 0 ? '콜 ' + Math.min(toCall, s.chips[seat]) : '체크 가능') + ' · 내 칩 ' + s.chips[seat] + '</span></div><div class="row wrap center">';
    h += '<button class="btn" data-act="hmFold">폴드</button>';
    if (la && la.check) h += '<button class="btn amber" data-act="hmCheck">체크</button>';
    else if (la && la.call > 0) h += '<button class="btn amber" data-act="hmCall">콜 (' + la.call + ')</button>';
    if (la && la.allin) h += '<button class="btn" data-act="hmAllin">올인 (' + s.chips[seat] + ')</button>';
    h += '</div>';
    if (la && la.minRaiseTo > 0) {
      h += '<div class="hm-raise"><span class="small-note">레이즈 금액(총 베팅액)</span>' +
        '<input class="input hm-raise-input" id="hmRaiseTo" data-chg="hmRaiseTo" inputmode="numeric" value="' + esc(App.ui.hmRaise || String(la.minRaiseTo)) + '" placeholder="' + la.minRaiseTo + '">' +
        '<button class="btn amber sm" data-act="hmRaise">레이즈</button></div>' +
        '<div class="row wrap center mt6"><button class="btn sm" data-act="hmRaiseMin" data-v="' + la.minRaiseTo + '">최소 (' + la.minRaiseTo + ')</button>' +
        '<button class="btn sm" data-act="hmRaiseMax" data-v="' + la.maxRaiseTo + '">전체 (' + la.maxRaiseTo + ')</button></div>' +
        '<p class="small-note mt6">최소 ' + la.minRaiseTo + ' ~ 최대 ' + la.maxRaiseTo + ' (이번 스트리트 총 베팅액)</p>';
    }
    h += '</div>';
  } else {
    h += '<p class="felt-note center">' + esc(s.names[s.turn] || '?') + (room.seatBots[s.turn] ? ' 🤖 생각 중…' : ' 님 차례를 기다리는 중…') + '</p>';
  }
  if (s.log && s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-8).map(esc).join('<br>') + '</div>';
  return h;
}

/* ---------------- 34. 아발론 (🏰) ---------------- */
function viewAvalon(room, s, seat) {
  var host = BH_ROOM.isHost(room, App.me.id);
  var G7 = window.BH_GAMES7;
  var h = '', i;
  var RI = (G7 && G7.avalon && G7.avalon.ROLE_INFO) || {};
  var ri = RI[s.yourRole] || { name: s.roleName || '?', emoji: '❔' };
  var qSize = s.questSizes[s.questNo] || 0;
  var phaseTxt = { team: '팀 지명', vote: '찬반 투표', quest: '퀘스트 수행', reveal: '결과 공개', assassin: '암살', over: '게임 종료' }[s.phase] || s.phase;
  var sideTxt = s.yourSide === 'good' ? '선 진영 (아서의 충신)' : (s.yourSide === 'evil' ? '악 진영 (모드레드의 수하)' : '');
  h += '<div class="turn-bar"><span class="grow">🏰 아발론 · 퀘스트 ' + (s.questNo + 1) + '/5 · ' + phaseTxt + '</span><span class="sub">' + (s.mode === 'classic' ? '👑 클래식' : '⚡ 스피드') + '</span></div>';
  h += '<div class="panel av-role"><div class="panel-head"><h3>' + (ri.emoji || '') + ' 내 역할: ' + esc(ri.name || s.yourRole || '?') + '</h3><span class="sub">' + esc(sideTxt) + '</span></div>';
  if (s.knownEvil && s.knownEvil.length) h += '<p class="small-note">😈 알고 있는 악역: <b>' + s.knownEvil.map(function (x) { return esc(s.names[x]); }).join(', ') + '</b></p>';
  if (s.knownMerlinPair && s.knownMerlinPair.length) h += '<p class="small-note">🔮 멀린 후보 2명: <b>' + s.knownMerlinPair.map(function (x) { return esc(s.names[x]); }).join(' / ') + '</b> (누가 멀린인지는 모릅니다)</p>';
  h += '</div>';
  h += '<div class="panel"><div class="panel-head"><h3>🗺 퀘스트 현황</h3><span class="sub">연속 부결 ' + s.rejects + '/5</span></div><div class="av-track">';
  for (i = 0; i < 5; i++) {
    var res = s.questResults[i];
    var cls = res ? (res.passed ? ' pass' : ' fail') : (i === s.questNo && !s.over ? ' cur' : '');
    h += '<div class="av-quest' + cls + '"><span class="av-q-no">Q' + (i + 1) + '</span><span class="av-q-size">' + s.questSizes[i] + '명' + (i === 3 && s.n >= 7 ? '·2실패' : '') + '</span>' +
      '<span class="av-q-res">' + (res ? (res.passed ? '✅' : '❌ ' + res.fails) : '—') + '</span></div>';
  }
  h += '</div></div>';
  h += '<div class="player-pills">';
  for (i = 0; i < s.n; i++) {
    var extra = '';
    if (s.phase === 'vote' && s.votes[i] >= 0) extra = s.votes[i] === 1 ? ' 👍' : ' 👎';
    if (s.phase === 'quest' && s.team.indexOf(i) >= 0) extra = ' 🗡';
    if (s.phase === 'assassin' && s.assassinSeat === i) extra = ' 🗡';
    h += '<span class="ppill' + (s.leader === i && s.phase === 'team' ? ' on' : '') + '">' + pdot(i) + esc(s.names[i]) + (i === seat ? ' <b>(나)</b>' : '') + (room.seatBots[i] ? ' 🤖' : '') + extra + '</span>';
  }
  h += '</div>';
  if (s.over) {
    var rv = s.result || {};
    h += '<div class="result-box"><h3>' + (rv.winner === 'good' ? '🎉 선 진영 승리!' : '😈 악 진영 승리!') + '</h3><div class="rs-msg">' + esc(rv.reason || '') + '</div>' +
      (rv.merlinSeat != null && rv.merlinSeat >= 0 ? '<p class="small-note">🔮 멀린: ' + esc(s.names[rv.merlinSeat] || '') + (rv.assassinSeat >= 0 ? ' · 🗡️ 암살자: ' + esc(s.names[rv.assassinSeat] || '') : '') + '</p>' : '') + '</div>';
    if (s.roles && s.roles.length) h += '<div class="panel"><div class="panel-head"><h3>역할 공개</h3></div>' + s.roles.map(function (r, idx) { return '<div class="tt-row"><b>' + pdot(idx) + esc(s.names[idx]) + '</b><span>' + esc((RI[r] && RI[r].name) || r) + '</span></div>'; }).join('') + '</div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button><button class="btn" data-act="restartAsk">대기실로</button></div>'
      : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
    if (s.log && s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-10).map(esc).join('<br>') + '</div>';
    return h;
  }
  if (s.phase === 'team') {
    if (seat === s.leader) {
      var sel = App.ui.avTeam || [];
      h += '<div class="panel"><div class="panel-head"><h3>👑 리더 — 퀘스트 ' + (s.questNo + 1) + ' 팀 ' + qSize + '명 지명</h3><span class="sub">' + sel.length + '/' + qSize + '</span></div><div class="av-grid">';
      for (i = 0; i < s.n; i++) {
        var on = sel.indexOf(i) >= 0;
        h += '<button class="av-pick' + (on ? ' on' : '') + (i === seat ? ' me' : '') + '" data-act="avPick" data-t="' + i + '">' + pdot(i) + esc(s.names[i]) + (on ? ' ✓' : '') + '</button>';
      }
      h += '</div><div class="row center mt10"><button class="btn amber big" data-act="avTeamConfirm"' + (sel.length === qSize ? '' : ' disabled') + '>🗡️ 팀 지명 확정</button></div></div>';
    } else {
      h += '<p class="felt-note center">👑 리더 ' + esc(s.names[s.leader]) + (room.seatBots[s.leader] ? ' 🤖' : '') + ' 님이 팀을 지명하는 중…</p>';
    }
  } else if (s.phase === 'vote') {
    var myVote = s.votes[seat];
    h += '<div class="panel"><div class="panel-head"><h3>🗳️ 찬반 투표</h3><span class="sub">팀: ' + (s.team.map(function (x) { return esc(s.names[x]); }).join(', ') || '—') + '</span></div>';
    if (myVote === -1) h += '<div class="row center"><button class="btn amber big" data-act="avVote" data-v="1">👍 찬성</button><button class="btn big" data-act="avVote" data-v="0">👎 반대</button></div>';
    else h += '<p class="small-note center">내 표: ' + (myVote === 1 ? '👍 찬성' : '👎 반대') + ' — 다른 사람을 기다리는 중…</p>';
    h += '<p class="small-note center mt6">과반 찬성 시 가결 (동수 = 부결 · 5연속 부결 시 악 승리)</p></div>';
  } else if (s.phase === 'quest') {
    var onTeam = s.team.indexOf(seat) >= 0;
    var myChoice = s.questChoice[seat];
    h += '<div class="panel"><div class="panel-head"><h3>🗡️ 퀘스트 ' + (s.questNo + 1) + ' 수행</h3><span class="sub">팀: ' + s.team.map(function (x) { return esc(s.names[x]); }).join(', ') + '</span></div>';
    if (onTeam && myChoice === 0) {
      h += '<p class="small-note">성공/실패 카드를 비밀로 냅니다. ' + (s.yourSide === 'evil' ? '악역은 실패를 낼 수 있어요.' : '선 진영은 성공만 낼 수 있어요.') + '</p><div class="row center">' +
        '<button class="btn amber big" data-act="avQuest" data-v="success">✅ 성공</button>' +
        (s.yourSide === 'evil' ? '<button class="btn big" data-act="avQuest" data-v="fail">❌ 실패</button>' : '') + '</div>';
    } else { h += '<p class="felt-note center">팀원들의 선택을 기다리는 중…</p>'; }
    h += '</div>';
  } else if (s.phase === 'reveal') {
    var lastQ = s.questResults[s.questResults.length - 1];
    h += '<div class="panel"><div class="panel-head"><h3>' + (lastQ && lastQ.passed ? '✅ 퀘스트 성공!' : '❌ 퀘스트 실패!') + '</h3><span class="sub">' + (lastQ ? '실패 카드 ' + lastQ.fails + '장 · 팀 ' + lastQ.team.map(function (x) { return esc(s.names[x]); }).join(', ') : '') + '</span></div>' +
      '<div class="row center mt10"><button class="btn amber big" data-act="avNext">▶ 다음 퀘스트</button></div></div>';
  } else if (s.phase === 'assassin') {
    if (seat === s.assassinSeat) {
      h += '<div class="panel"><div class="panel-head"><h3>🗡️ 암살자 — 멀린을 지목하세요</h3><span class="sub">맞히면 악 승리!</span></div>';
      for (i = 0; i < s.n; i++) if (i !== seat) h += '<button class="opt-btn" data-act="avAssassinate" data-t="' + i + '"><span class="ob-emoji">' + pdot(i) + '</span><span class="ob-main">' + esc(s.names[i]) + '</span><span>🗡</span></button>';
      h += '</div>';
    } else h += '<p class="felt-note center">🗡️ 암살자 ' + esc(s.names[s.assassinSeat] || '?') + ' 님이 멀린을 찾는 중…</p>';
  }
  if (s.log && s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-8).map(esc).join('<br>') + '</div>';
  return h;
}

/* ---------------- 35. 마피아 (🕶️) ---------------- */
function viewMafia(room, s, seat) {
  var host = BH_ROOM.isHost(room, App.me.id);
  var G7 = window.BH_GAMES7;
  var h = '', i;
  var RI = (G7 && G7.mafia && G7.mafia.ROLE_INFO) || {};
  var ri = RI[s.yourRole] || { name: s.roleName || '?', emoji: '❔' };
  var aliveN = 0; for (i = 0; i < s.n; i++) if (s.alive[i]) aliveN++;
  var stepTxt = { mafia: '마피아 습격', doctor: '의사 치료', police: '경찰 조사' }[s.nightStep] || '';
  var phaseTxt = s.phase === 'night' ? ('밤 ' + s.day + '일차 · ' + stepTxt) : s.phase === 'discussion' ? ('낮 ' + s.day + '일차 토론') : s.phase === 'vote' ? ('낮 ' + s.day + '일차 투표') : s.phase === 'lastwords' ? '처형자 유언' : '게임 종료';
  h += '<div class="turn-bar"><span class="grow">🕶️ 마피아 · ' + esc(phaseTxt) + '</span><span class="sub">생존 ' + aliveN + '/' + s.n + ' · ' + (s.mode === 'classic' ? '👑 클래식' : '⚡ 스피드') + '</span></div>';
  h += '<div class="panel"><div class="panel-head"><h3>' + (ri.emoji || '') + ' 내 역할: ' + esc(ri.name || s.roleName || s.yourRole || '?') + '</h3><span class="sub">' + (s.alive[seat] ? '생존' : '☠️ 사망') + '</span></div>';
  if (s.yourRole === 'mafia' && s.allies && s.allies.length) h += '<p class="small-note">🔪 동료 마피아: <b>' + s.allies.map(function (x) { return esc(s.names[x]); }).join(', ') + '</b></p>';
  if (s.yourRole === 'police' && s.policeReports && s.policeReports.length) {
    h += '<p class="small-note">🔍 조사 기록: ' + s.policeReports.map(function (r) { return esc(s.names[r.target]) + (r.mafia ? ' → <b>마피아</b>' : ' → 시민'); }).join(' · ') + '</p>';
  }
  h += '</div>';
  h += '<div class="player-pills">';
  for (i = 0; i < s.n; i++) {
    h += '<span class="ppill' + (s.alive[i] ? '' : ' out') + '">' + pdot(i) + esc(s.names[i]) + (i === seat ? ' <b>(나)</b>' : '') + (room.seatBots[i] ? ' 🤖' : '') + (s.alive[i] ? '' : ' ☠️') +
      (s.phase === 'vote' && s.votes[i] >= 0 ? ' 🗳' : '') + (s.phase === 'discussion' && s.alive[i] && s.ready[i] ? ' ✓' : '') + '</span>';
  }
  h += '</div>';
  if (s.over) {
    var rv = s.result || {};
    h += '<div class="result-box"><h3>' + (rv.winner === 'mafia' ? '🔪 마피아 승리!' : '🎉 시민 승리!') + '</h3><div class="rs-msg">' + esc(rv.reason || '') + '</div>' +
      (rv.mafiaSeats && rv.mafiaSeats.length ? '<p class="small-note">마피아: ' + rv.mafiaSeats.map(function (x) { return esc(s.names[x]); }).join(', ') + '</p>' : '') + '</div>';
    if (s.roles && s.roles.length) h += '<div class="panel"><div class="panel-head"><h3>역할 공개</h3></div>' + s.roles.map(function (r, idx) { return '<div class="tt-row"><b>' + pdot(idx) + esc(s.names[idx]) + '</b><span>' + esc((RI[r] && RI[r].name) || r) + '</span></div>'; }).join('') + '</div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button><button class="btn" data-act="restartAsk">대기실로</button></div>'
      : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
    if (s.log && s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-10).map(esc).join('<br>') + '</div>';
    return h;
  }
  if (s.voteResult && (s.phase === 'vote' || s.phase === 'lastwords')) {
    var vr = s.voteResult;
    h += '<div class="banner dark">🗳️ 투표 결과: ' + s.names.map(function (nm, idx) { return esc(nm) + ' ' + (vr.tally ? (vr.tally[idx] || 0) : 0); }).join(' · ') +
      (vr.tie ? ' — 동표(처형 없음)' : (vr.executed >= 0 ? ' → ' + esc(s.names[vr.executed]) + ' 처형' : ' — 처형 없음')) + '</div>';
  }
  if (s.lastWords) h += '<div class="banner dark">🕯️ 유언: ' + esc(s.lastWords) + '</div>';
  if (s.phase === 'night') {
    if (s.nightStep === 'mafia' && s.yourRole === 'mafia' && s.alive[seat]) {
      if (s.nightPick[seat] === -2) {
        h += '<div class="panel"><div class="panel-head"><h3>🔪 습격 대상 선택</h3><span class="sub">마피아만 볼 수 있어요</span></div>';
        for (i = 0; i < s.n; i++) if (s.alive[i] && s.roles[i] !== 'mafia' && !(s.allies && s.allies.indexOf(i) >= 0) && i !== seat) h += '<button class="opt-btn" data-act="maKill" data-t="' + i + '"><span class="ob-emoji">' + pdot(i) + '</span><span class="ob-main">' + esc(s.names[i]) + '</span><span>🔪</span></button>';
        h += '<div class="row center mt10"><button class="btn sm" data-act="maKill" data-t="-1">🌙 이번 밤은 패스</button></div></div>';
      } else h += '<p class="felt-note center">🔪 지목 완료: ' + esc(s.names[s.nightPick[seat]] || '패스') + ' — 다른 마피아를 기다리는 중…</p>';
    } else if (s.nightStep === 'doctor' && s.yourRole === 'doctor' && s.alive[seat]) {
      if (s.doctorTarget === -2) {
        h += '<div class="panel"><div class="panel-head"><h3>💉 치료할 사람 선택</h3><span class="sub">의사만 볼 수 있어요' + (s.doctorLast >= 0 ? ' · 지난밤 ' + esc(s.names[s.doctorLast]) + ' 치료 불가' : '') + '</span></div>';
        for (i = 0; i < s.n; i++) if (s.alive[i] && i !== s.doctorLast) h += '<button class="opt-btn" data-act="maHeal" data-t="' + i + '"><span class="ob-emoji">' + pdot(i) + '</span><span class="ob-main">' + esc(s.names[i]) + '</span><span>💉</span></button>';
        h += '<div class="row center mt10"><button class="btn sm" data-act="maHeal" data-t="-1">🌙 치료하지 않기</button></div></div>';
      } else h += '<p class="felt-note center">💉 치료 대상을 골랐어요 — 밤이 지나가는 중…</p>';
    } else if (s.nightStep === 'police' && s.yourRole === 'police' && s.alive[seat]) {
      if (s.policeTarget === -2) {
        h += '<div class="panel"><div class="panel-head"><h3>🔍 조사할 사람 선택</h3><span class="sub">경찰만 볼 수 있어요</span></div>';
        for (i = 0; i < s.n; i++) {
          if (!s.alive[i] || i === seat) continue;
          if ((s.policeReports || []).some(function (r) { return r.target === i; })) continue;
          h += '<button class="opt-btn" data-act="maInvestigate" data-t="' + i + '"><span class="ob-emoji">' + pdot(i) + '</span><span class="ob-main">' + esc(s.names[i]) + '</span><span>🔍</span></button>';
        }
        h += '<div class="row center mt10"><button class="btn sm" data-act="maInvestigate" data-t="-1">🌙 조사하지 않기</button></div></div>';
      } else h += '<p class="felt-note center">🔍 조사 대상을 골랐어요 — 밤이 지나가는 중…</p>';
    } else h += '<p class="felt-note center">🌙 밤이 지나가는 중… (' + esc(stepTxt) + ')</p>';
  } else if (s.phase === 'discussion') {
    ensureTimer('mafia', room.code + ':mafia:' + s.day, s.discussSeconds || 30);
    var di = timerInfo('mafia');
    var dwarn = di && di.pct <= 0.2 ? ' warn' : '';
    h += '<div class="panel"><div class="panel-head"><h3>☀️ 낮 토론</h3><span class="sub">' + (s.discussSeconds || 30) + '초 타이머</span></div>' +
      '<div class="timer-face' + dwarn + '" style="font-size:40px;text-align:center" data-timerwrap="mafia"><span data-timer="mafia">' + fmtMs(di ? di.ms : 0) + '</span></div>' +
      '<div class="bar' + dwarn + '" data-timerwrap="mafia"><i data-timerbar="mafia" style="width:' + (di ? di.pct * 100 : 0) + '%"></i></div>' +
      (s.alive[seat] ? (s.ready[seat] ? '<p class="small-note center mt6">✓ 준비 완료 — 다른 사람을 기다리는 중…</p>' : '<div class="row center mt10"><button class="btn amber big" data-act="maReady">✓ 토론 끝 · 준비 완료</button></div>') : '<p class="small-note center mt6">☠️ 관전 중</p>') +
      '<div class="row center mt6"><button class="btn sm" data-act="maEndDiscuss">⏰ 토론 바로 끝내고 투표로</button></div></div>';
  } else if (s.phase === 'vote') {
    if (s.alive[seat] && s.votes[seat] === -1) {
      h += '<div class="panel"><div class="panel-head"><h3>🗳️ 마피아 지목 투표</h3><span class="sub">1명을 지목하거나 기권하세요</span></div>';
      for (i = 0; i < s.n; i++) if (s.alive[i] && i !== seat) h += '<button class="opt-btn" data-act="maVote" data-t="' + i + '"><span class="ob-emoji">' + pdot(i) + '</span><span class="ob-main">' + esc(s.names[i]) + '</span><span>🗳</span></button>';
      h += '<div class="row center mt10"><button class="btn sm" data-act="maVote" data-t="' + s.n + '">🙊 기권</button></div></div>';
    } else h += '<p class="felt-note center">🗳️ 투표 중… (' + s.votes.filter(function (v) { return v >= 0; }).length + '/' + aliveN + ')</p>';
  } else if (s.phase === 'lastwords') {
    if (seat === s.lastWordsSeat) {
      h += '<div class="panel"><div class="panel-head"><h3>🕯️ 유언을 남기세요</h3><span class="sub">처형된 사람만</span></div>' +
        '<input class="input" id="maLastwords" data-chg="maLastwords" value="' + esc(App.ui.maLast || '') + '" placeholder="유언 (최대 120자)" maxlength="120" autocomplete="off">' +
        '<div class="row center mt10"><button class="btn amber big" data-act="maLastwords">유언 남기기</button><button class="btn" data-act="maSkip">건너뛰기</button></div></div>';
    } else h += '<p class="felt-note center">🕯️ ' + esc(s.names[s.lastWordsSeat] || '?') + ' 님의 유언을 기다리는 중…</p>';
  }
  if (s.deathLog && s.deathLog.length) h += '<div class="screen-note"><b>사망 기록</b><br>' + s.deathLog.map(function (d) { return d.day + '일차 · ' + esc(s.names[d.seat]) + ' (' + (d.cause === 'night' ? '밤 습격' : '투표 처형') + ')'; }).join('<br>') + '</div>';
  if (s.log && s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-6).map(esc).join('<br>') + '</div>';
  return h;
}

/* ---------------- 36. 인사이더 게임 (🤫) ---------------- */
function viewInsider(room, s, seat) {
  var host = BH_ROOM.isHost(room, App.me.id);
  var h = '', i;
  var phaseTxt = { question: '질문 시간', answer: '정답 맞히기', accuse: '인사이더 지목', result: '라운드 결과', over: '게임 종료' }[s.phase] || s.phase;
  h += '<div class="turn-bar"><span class="grow">🤫 인사이더 게임 · 라운드 ' + s.round + '/' + s.maxRounds + ' · ' + phaseTxt + '</span><span class="sub">' + (s.mode === 'classic' ? '👑 클래식' : '⚡ 스피드') + '</span></div>';
  var roleLbl = { master: '🎩 마스터', insider: '🤫 인사이더', citizen: '👤 시민' }[s.yourRole] || s.yourRole || '? ';
  h += '<div class="panel"><div class="panel-head"><h3>내 역할: ' + esc(roleLbl) + '</h3><span class="sub">' + (s.yourRole === 'citizen' ? '제시어는 ' + (s.wordLength || 0) + '글자' : '제시어를 아는 사람') + '</span></div>';
  if (s.word) h += '<div class="word-card" style="margin:8px auto"><div class="word">' + esc(s.word) + '</div><div class="note">다른 사람에게 보여주지 마세요! (마스터·인사이더만 보여요)</div></div>';
  else h += '<p class="small-note">제시어는 ' + (s.wordLength || 0) + '글자예요. 질문으로 정답을 이끌어 내세요!</p>';
  h += '</div>';
  h += '<div class="player-pills">';
  for (i = 0; i < s.n; i++) h += '<span class="ppill">' + pdot(i) + esc(s.names[i]) + (i === seat ? ' <b>(나)</b>' : '') + (s.master === i ? ' 🎩' : '') + ' · ' + s.scores[i] + '점</span>';
  h += '</div>';
  if (s.over) {
    var rv = s.result || {};
    h += '<div class="result-box"><h3>🏆 ' + esc((rv.winners || []).map(function (w) { return s.names[w]; }).join(', ')) + ' 우승!</h3><div class="rs-msg">' + esc(rv.reason || '') + '</div>' +
      '<p class="small-note">점수: ' + s.scores.map(function (sc, idx) { return esc(s.names[idx]) + ' ' + sc; }).join(' · ') + '</p></div>';
    if (s.roundResults && s.roundResults.length) h += '<div class="panel"><div class="panel-head"><h3>라운드 요약</h3></div>' + s.roundResults.map(function (rr) { return '<div class="tt-row"><b>' + rr.round + 'R</b><span>정답 ' + esc(rr.word) + '</span><span class="sub">인사이더 ' + esc(s.names[rr.insider] || '?') + ' · ' + (rr.caught ? '지목 성공' : '도주') + ' · ' + (rr.solved ? '정답' : '실패') + '</span></div>'; }).join('') + '</div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button><button class="btn" data-act="restartAsk">대기실로</button></div>'
      : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
    if (s.log && s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-10).map(esc).join('<br>') + '</div>';
    return h;
  }
  if (s.phase === 'question') {
    ensureTimer('insider', room.code + ':insider:' + s.round, s.questionSeconds || 120);
    var qi = timerInfo('insider');
    var qwarn = qi && qi.pct <= 0.2 ? ' warn' : '';
    h += '<div class="panel"><div class="panel-head"><h3>❓ 질문 시간</h3><span class="sub">' + Math.round((s.questionSeconds || 120) / 60) + '분 타이머</span></div>' +
      '<div class="timer-face' + qwarn + '" style="font-size:40px;text-align:center" data-timerwrap="insider"><span data-timer="insider">' + fmtMs(qi ? qi.ms : 0) + '</span></div>' +
      '<div class="bar' + qwarn + '" data-timerwrap="insider"><i data-timerbar="insider" style="width:' + (qi ? qi.pct * 100 : 0) + '%"></i></div>';
    if (s.questions && s.questions.length) h += '<div class="screen-note" style="margin-top:8px"><b>질문 기록</b><br>' + s.questions.slice(-8).map(function (q) { return esc(s.names[q.seat]) + ': ' + esc(q.text); }).join('<br>') + '</div>';
    h += '<div class="hm-raise"><input class="input" id="inQuestion" data-chg="inQuestion" value="' + esc(App.ui.inQuestion || '') + '" placeholder="예/아니오로 답할 질문 (선택)" maxlength="60" autocomplete="off"><button class="btn sm" data-act="inAsk">질문 추가</button></div>' +
      '<div class="row center mt10"><button class="btn amber big" data-act="inToAnswer">🔎 질문 끝 · 정답 단계로</button></div></div>';
  } else if (s.phase === 'answer') {
    h += '<div class="panel"><div class="panel-head"><h3>🔎 정답 맞히기</h3><span class="sub">누구나 입력 가능 · 오답 ' + (s.attempts || 0) + '/12</span></div>' +
      '<div class="hm-raise"><input class="input" id="inGuess" data-chg="inGuess" value="' + esc(App.ui.inGuess || '') + '" placeholder="제시어를 입력하세요" maxlength="20" autocomplete="off"><button class="btn amber" data-act="inGuess">정답 제출</button></div>' +
      '<div class="row center mt10"><button class="btn sm" data-act="inGiveUp">🏳️ 포기하고 지목으로</button></div>' +
      (s.wrongGuesses && s.wrongGuesses.length ? '<p class="small-note mt6">오답: ' + s.wrongGuesses.slice(-8).map(esc).join(', ') + '</p>' : '') + '</div>';
  } else if (s.phase === 'accuse') {
    if (s.votes[seat] === -1) {
      h += '<div class="panel"><div class="panel-head"><h3>🕵️ 인사이더 지목 투표</h3><span class="sub">' + (s.solved ? '정답! 이제 인사이더를 찾으세요' : '아쉽지만 인사이더를 찾아보세요') + '</span></div>';
      for (i = 0; i < s.n; i++) if (i !== seat) h += '<button class="opt-btn" data-act="inAccuse" data-t="' + i + '"><span class="ob-emoji">' + pdot(i) + '</span><span class="ob-main">' + esc(s.names[i]) + (s.master === i ? ' <span class="ob-sub">마스터(공개)</span>' : '') + '</span><span>👉</span></button>';
      h += '</div>';
    } else h += '<p class="felt-note center">🕵️ 지목 완료 — 다른 사람을 기다리는 중… (' + s.votes.filter(function (v) { return v >= 0; }).length + '/' + s.n + ')</p>';
  } else if (s.phase === 'result') {
    var rr = s.roundResults[s.roundResults.length - 1];
    if (rr) {
      h += '<div class="panel"><div class="panel-head"><h3>📋 라운드 ' + rr.round + ' 결과</h3><span class="sub">' + (rr.winner === 'citizens' ? '시민 승' : rr.winner === 'insider' ? '인사이더 승' : '무승부') + '</span></div>' +
        '<p class="small-note">제시어: <b>' + esc(rr.word) + '</b> · 마스터 ' + esc(s.names[rr.master]) + ' · 인사이더 ' + esc(s.names[rr.insider]) + ' · ' + (rr.solved ? '정답' : '실패') + ' · ' + (rr.accused >= 0 ? esc(s.names[rr.accused]) + ' 지목' : '지목 무효') + (rr.caught ? ' → 지목 성공!' : ' → 인사이더 도주') + '</p>' +
        '<p class="small-note">점수: ' + s.scores.map(function (sc, idx) { return esc(s.names[idx]) + ' ' + sc; }).join(' · ') + '</p>' +
        '<div class="row center mt10"><button class="btn amber big" data-act="inNext">' + (s.round >= s.maxRounds ? '🏁 최종 결과 보기' : '▶ 다음 라운드') + '</button></div></div>';
    }
  }
  if (s.log && s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-6).map(esc).join('<br>') + '</div>';
  return h;
}

/* ---------------- 37. 더 마인드 (🧠) ---------------- */
function viewTheMind(room, s, seat) {
  var host = BH_ROOM.isHost(room, App.me.id);
  var h = '', i;
  var myHand = (s.hands && s.hands[seat]) || [];
  var phaseTxt = { shuriken: '수리검 투표', play: '카드 제출', levelClear: '레벨 클리어!', over: '게임 종료' }[s.phase] || s.phase;
  var hearts = ''; for (i = 0; i < s.maxLives; i++) hearts += (i < s.lives ? '❤️' : '🖤');
  h += '<div class="turn-bar"><span class="grow">🧠 더 마인드 · 레벨 ' + s.level + '/' + s.targetLevel + ' · ' + phaseTxt + '</span><span class="sub">' + hearts + ' · 수리검 ' + s.shuriken + '</span></div>';
  h += '<div class="player-pills">';
  for (i = 0; i < s.n; i++) h += '<span class="ppill">' + pdot(i) + esc(s.names[i]) + (i === seat ? ' <b>(나)</b>' : '') + ' · 🂠' + ((s.handCounts && s.handCounts[i] != null) ? s.handCounts[i] : 0) + '</span>';
  h += '</div>';
  if (s.over) {
    var rv = s.result || {};
    h += '<div class="result-box"><h3>' + (rv.win ? '🎉 승리!' : '💀 패배…') + '</h3><div class="rs-msg">' + esc(rv.reason || '') + ' (레벨 ' + (rv.level || s.level) + '/' + (rv.targetLevel || s.targetLevel) + ')</div></div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button><button class="btn" data-act="restartAsk">대기실로</button></div>'
      : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
    if (s.log && s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-10).map(esc).join('<br>') + '</div>';
    return h;
  }
  if (s.phase === 'shuriken') {
    h += '<div class="panel"><div class="panel-head"><h3>🌟 수리검을 쓸까요?</h3><span class="sub">만장일치로 사용 시 모두의 가장 낮은 카드 1장씩 폐기</span></div>';
    if (s.starVotes[seat] === -1) h += '<div class="row center"><button class="btn amber big" data-act="tmShuriken" data-v="1">🌟 쓰기</button><button class="btn big" data-act="tmShuriken" data-v="0">🙅 아끼기</button></div>';
    else h += '<p class="small-note center">내 선택: ' + (s.starVotes[seat] === 1 ? '🌟 쓰기' : '🙅 아끼기') + ' — 다른 사람을 기다리는 중…</p>';
    h += '<p class="small-note center mt6">찬성 ' + s.starVotes.filter(function (v) { return v === 1; }).length + ' / ' + s.n + '</p></div>';
  }
  if (s.phase === 'play') {
    h += '<div class="panel"><div class="panel-head"><h3>🂠 내 손패 (' + myHand.length + '장)</h3><span class="sub">가장 낮은 카드부터 내야 해요 — 말 없이!</span></div><div class="tm-hand">';
    myHand.forEach(function (c) { h += '<button class="tm-card" data-act="tmPlay" data-c="' + c + '">' + c + '</button>'; });
    h += '</div>';
    if (s.played && s.played.length) h += '<p class="small-note mt6">지금까지 낸 카드: ' + s.played.map(function (c) { return '<span class="tm-played">' + c + '</span>'; }).join(' ') + '</p>';
    h += '</div>';
  }
  if (s.lastMistake) h += '<div class="banner ruby">💥 실수! ' + esc(s.names[s.lastMistake.seat]) + ' 님이 ' + s.lastMistake.card + '를 냈지만 더 낮은 카드가 있었어요 — 폐기: ' + (s.lastMistake.lost || []).join(', ') + ' · 남은 목숨 ' + s.lastMistake.lives + '</div>';
  if (s.phase === 'levelClear') {
    h += '<div class="panel"><div class="panel-head"><h3>✅ 레벨 ' + s.level + ' 클리어!</h3><span class="sub">다음 레벨은 ' + (s.level + 1) + '장씩</span></div><div class="row center"><button class="btn amber big" data-act="tmNext">▶ 다음 레벨</button></div></div>';
  }
  if (s.log && s.log.length) h += '<div class="screen-note"><b>기록</b><br>' + s.log.slice(-8).map(esc).join('<br>') + '</div>';
  return h;
}

/* ---------------- 38. 한국어 말놀이 통합팩 (🔤 · 20모드) ---------------- */
function viewWordpack(room, s, seat) {
  var host = BH_ROOM.isHost(room, App.me.id);
  var G8 = window.BH_GAMES8_WORD;
  var h = '', i;
  var sm = (G8 && G8.subModes) ? G8.subModes.filter(function (x) { return x.id === (s.q && s.q.mode ? s.q.mode : s.subMode); })[0] : null;
  var smName = sm ? (sm.emoji + ' ' + sm.name) : (s.subMode || '');
  var phaseTxt = { answer: '정답 도전', reveal: '정답 공개', over: '게임 종료' }[s.phase] || s.phase;
  h += '<div class="turn-bar"><span class="grow">🔤 ' + esc(smName) + ' · 라운드 ' + s.round + '/' + s.totalRounds + '</span><span class="sub">' + phaseTxt + ' · ' + (s.gameMode === 'classic' ? '👑 클래식' : '⚡ 스피드') + '</span></div>';
  // scoreboard
  h += '<div class="player-pills">';
  for (i = 0; i < s.players.length; i++) {
    var pl = s.players[i];
    h += '<span class="ppill' + (s.phase === 'answer' && s.turnSeat === i ? ' on' : '') + (s.locked && s.locked[i] ? ' out' : '') + '">' + pdot(i) + esc(pl.name) + (i === seat ? ' <b>(나)</b>' : '') + (pl.bot ? ' 🤖' : '') + ' · ' + pl.score + '점' + (pl.streak > 1 ? ' 🔥' + pl.streak : '') + (s.locked && s.locked[i] ? ' ✕' : '') + '</span>';
  }
  h += '</div>';
  if (s.phase === 'over') {
    var order = s.players.map(function (p, idx) { return { i: idx, score: p.score, name: p.name }; }).sort(function (a, b) { return b.score - a.score; });
    h += '<div class="result-box"><h3>' + (s.winner >= 0 ? '🏆 ' + esc(s.players[s.winner].name) + ' 우승!' : '🤝 무승부!') + '</h3><div class="rs-msg">' + (s.tied && s.tied.length > 1 ? s.tied.map(function (w) { return esc(s.players[w].name); }).join(', ') + ' 공동 우승' : '최종 점수') + '</div></div>';
    h += '<div class="panel"><div class="panel-head"><h3>최종 순위</h3></div>';
    order.forEach(function (o, rk) { h += '<div class="tt-row"><b>' + (rk + 1) + '위 ' + pdot(o.i) + esc(o.name) + (o.i === seat ? ' (나)' : '') + '</b><span>' + o.score + '점</span><span class="sub">정답 ' + s.players[o.i].correct + ' · 힌트 ' + s.players[o.i].hints + ' · 패스 ' + s.players[o.i].passed + '</span></div>'; });
    h += '</div>';
    if (s.history && s.history.length) h += '<div class="panel"><div class="panel-head"><h3>라운드 기록</h3></div>' + s.history.map(function (x) { return '<div class="tt-row"><b>' + x.round + 'R</b><span>' + esc(x.answer) + '</span><span class="sub">' + (x.winnerSeat >= 0 ? esc(s.players[x.winnerSeat].name) + ' +' + x.gained : '아무도 못 맞힘') + '</span></div>'; }).join('') + '</div>';
    h += host ? '<div class="row center"><button class="btn amber big" data-act="again">🔄 같은 세팅으로 한 판 더</button><button class="btn" data-act="restartAsk">대기실로</button></div>'
      : '<p class="felt-note center">방장이 새 판을 시작하길 기다리는 중…</p>';
    return h;
  }
  if (s.q) {
    h += '<div class="panel wp-qpanel"><div class="panel-head"><h3>❓ 문제</h3><span class="sub">' + (s.q.hints ? '힌트 ' + s.q.hintsShown + '/' + (s.q.hintTotal != null ? s.q.hintTotal : s.q.hintsShown) : '') + '</span></div>' +
      '<div class="wp-prompt">' + esc(s.q.prompt) + '</div>';
    if (s.q.mode === 'chain') {
      h += '<div class="wp-chain"><span class="small-note">이어 쓸 낱말</span><b>' + (esc(s.chain && s.chain.last) || '—') + '</b>' + (s.chainLeft != null ? '<span class="small-note">이어쓸 수 있는 낱말 ' + s.chainLeft + '개</span>' : '') + '</div>';
      if (s.chain && s.chain.used && s.chain.used.length) h += '<p class="small-note">이미 나온 낱말: ' + s.chain.used.slice(-10).map(function (w) { return '<span class="wp-chip">' + esc(w) + '</span>'; }).join(' ') + '</p>';
      h += '<p class="small-note">※ 이어쓰기 사전(689낱말)에 있는 낱말만 정답으로 인정돼요. 두음법칙 허용.</p>';
    }
    if (s.q.hints && s.q.hints.length) h += '<ul class="wp-hints">' + s.q.hints.map(function (ht) { return '<li>' + esc(ht) + '</li>'; }).join('') + '</ul>';
    h += '</div>';
  }
  if (s.phase === 'answer') {
    if (s.myTurn) {
      h += '<div class="panel"><div class="panel-head"><h3>👉 내 차례 — 정답을 입력하세요</h3><span class="sub">' + (s.gameMode === 'classic' ? '클래식: 힌트 −25점 · 패스 가능' : '스피드: 힌트·패스 없음') + '</span></div>' +
        '<div class="hm-raise"><input class="input" id="wpAnswer" data-chg="wpAnswer" value="' + esc(App.ui.wpAnswer || '') + '" placeholder="정답 입력" maxlength="20" autocomplete="off"><button class="btn amber" data-act="wpSubmit">제출</button></div>' +
        '<div class="row wrap center mt10">' + (s.canHint ? '<button class="btn sm" data-act="wpHint">💡 힌트 보기 (−25점)</button>' : '') + (s.canPass ? '<button class="btn sm" data-act="wpPass">⏭ 패스</button>' : '') + '</div></div>';
    } else {
      h += '<p class="felt-note center">' + esc(s.players[s.turnSeat] ? s.players[s.turnSeat].name : '?') + (s.players[s.turnSeat] && s.players[s.turnSeat].bot ? ' 🤖 생각 중…' : ' 님 차례를 기다리는 중…') + '</p>';
    }
  } else if (s.phase === 'reveal') {
    var lr = s.lastResult || {};
    h += '<div class="panel wp-reveal"><div class="panel-head"><h3>✅ 정답: ' + esc(s.q ? s.q.a : '') + '</h3><span class="sub">' + (lr.winnerSeat >= 0 ? esc(s.players[lr.winnerSeat].name) + ' +' + lr.gained + '점' : '아무도 맞히지 못했어요') + '</span></div>' +
      (s.q && s.q.explain ? '<p class="small-note">' + esc(s.q.explain) + '</p>' : '') +
      (s.q && s.q.accept && s.q.accept.length > 1 ? '<p class="small-note">인정 답안: ' + s.q.accept.map(esc).join(', ') + '</p>' : '') +
      '<div class="row center mt10"><button class="btn amber big" data-act="wpNext">' + (s.round >= s.totalRounds ? '🏁 최종 결과 보기' : '▶ 다음 문제') + '</button></div></div>';
  }
  if (s.history && s.history.length && s.phase === 'answer') h += '<p class="small-note center">지난 라운드: ' + s.history.slice(-4).map(function (x) { return x.round + 'R ' + esc(x.answer) + (x.winnerSeat >= 0 ? ' (' + esc(s.players[x.winnerSeat].name) + ')' : ''); }).join(' · ') + '</p>';
  return h;
}

function onClick(e) {
  var el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  var actName = el.getAttribute('data-act');
  var room = App.room, me = App.me;
  var seat = App.mySeat();
  var host = room && me && BH_ROOM.isHost(room, me.id);

  /* ---- home / join ---- */
  if (actName === 'home') { goHome(); return; }
  if (actName === 'reloadNow') { try { location.reload(); } catch (e) {} return; }
  if (actName === 'createRoom') { createFlow(); return; }
  if (actName === 'quickPlay') { quickPlay(el.getAttribute('data-game')); return; }
  if (actName === 'botQuickScroll') {
    var hcat = document.getElementById('homeCatalog');
    if (hcat) {
      try { hcat.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { try { hcat.scrollIntoView(); } catch (e2) {} }
    }
    sfx('tap');
    toast('원하는 게임 카드를 누르면 봇이랑 바로 시작돼요!');
    return;
  }
  if (actName === 'joinRoom') { joinFlow(); return; }
  if (actName === 'joinThisRoom') {
    var nm = BH_ROOM.cleanName(App.enter.name) || '플레이어';
    App.enter.name = nm; LS.set('bgh.online.name', nm);
    var code = App.code, id = BH_ROOM.newId('p'), token = BH_ROOM.newToken(), err = null, player = null;
    BHTransport.updateRoom(code, function (rm) {
      if (!rm) { err = '방이 없어요.'; return null; }
      var r = BH_ROOM.joinRoom(rm, { id: id, name: nm, token: token });
      if (!r.ok) { err = r.error; return null; }
      player = r.player; return r.room;
    }).then(function (out) {
      if (err) { toast(err); return; }
      if (!out || !out.ok) { toast((out && out.error) || '입장하지 못했어요.'); return; }
      App.me = { id: player.id, token: player.token, name: nm };
      App.joined = true;
      rememberToken(code, player.token);
      sfx('tap'); render();
      if (App.room && App.room.status === 'playing') scheduleBot();
    });
    return;
  }
  if (actName === 'copyLink') { copyText(inviteLink()); return; }
  if (actName === 'leaveRoom') { doLeave(); return; }
  /* ---- 검색/장르/인원 필터 (홈 + 대기실 게임 선택) ---- */
  if (actName === 'pickGenre') {
    var gsc = el.getAttribute('data-scope'), gv = el.getAttribute('data-v');
    if (gsc === 'home') App.ui.homeGenre = gv; else App.ui.genre = gv;
    sfx('tap'); render(); return;
  }
  if (actName === 'toggleAvail') { App.ui.onlyAvail = !App.ui.onlyAvail; sfx('tap'); render(); return; }
  if (actName === 'homeAvail') { App.ui.homeOnlyAvail = !App.ui.homeOnlyAvail; sfx('tap'); render(); return; }
  if (actName === 'homePlayers') { App.ui.homePlayers = +el.getAttribute('data-v'); sfx('tap'); render(); return; }
  if (actName === 'resetFilter') {
    var rsc = el.getAttribute('data-scope');
    if (rsc === 'home') { App.ui.homeQ = ''; App.ui.homeGenre = 'all'; App.ui.homePlayers = 0; App.ui.homeOnlyAvail = true; }
    else { App.ui.q = ''; App.ui.genre = 'all'; App.ui.onlyAvail = false; }
    sfx('tap'); render(); return;
  }
  if (!room || !me || !App.joined) return;
  /* ---- 독립 플러그인 게임 화면(plugin-view.js) 액션 ---- */
  if (actName === 'pv') { if (window.BH_PLUGIN_VIEW) BH_PLUGIN_VIEW.onClick(el); return; }

  /* ---- lobby ---- */
  if (actName === 'toggleReady') {
    var mp = BH_ROOM.playerOf(room, me.id);
    lobbyMut(function (rm) { return BH_ROOM.setReady(rm, me.id, !(BH_ROOM.playerOf(rm, me.id) || {}).ready); });
    return;
  }
  if (actName === 'addBot') { lobbyMut(function (rm) { return BH_ROOM.addBot(rm, me.id); }); return; }
  if (actName === 'fillBots') { lobbyMut(function (rm) { return BH_ROOM.fillBots(rm, me.id); }); return; }
  if (actName === 'removeBot') { var bid = el.getAttribute('data-id'); lobbyMut(function (rm) { return BH_ROOM.removeBot(rm, me.id, bid); }); return; }
  if (actName === 'pickGame') { var gk = el.getAttribute('data-key'); lobbyMut(function (rm) { return BH_ROOM.setGame(rm, me.id, gk); }); return; }
  if (actName === 'lSetup') {
    var k = el.getAttribute('data-k'), v = el.getAttribute('data-v');
    var patch = {};
    if (k === 'liarCount' || k === 'timerSec' || k === 'spyCount' || k === 'goal' || k === 'maxRounds') patch[k] = +v;
    else if (k === 'stacking' || k === 'joker') patch[k] = v === '1';
    else if (k === 'gameMode') patch[k] = v;
    else if (k === 'spice' || k === 'mini' || k === 'cat' || k === 'subMode') patch[k] = v;
    else if (k === 'boardSize') patch[k] = +v;
    else patch.topic = v;
    lobbyMut(function (rm) { return BH_ROOM.updateSetup(rm, me.id, patch); });
    return;
  }
  if (actName === 'wwStep') {
    var rk = el.getAttribute('data-k'), dk = parseInt(el.getAttribute('data-d'), 10);
    lobbyMut(function (rm) {
      var counts = JSON.parse(JSON.stringify(rm.setup.counts || BH.Werewolf.recommendRoles(rm.players.length)));
      counts[rk] = Math.max(0, (counts[rk] || 0) + dk);
      return BH_ROOM.updateSetup(rm, me.id, { counts: counts });
    });
    return;
  }
  if (actName === 'wwRecommend') {
    lobbyMut(function (rm) { return BH_ROOM.updateSetup(rm, me.id, { counts: BH.Werewolf.recommendRoles(Math.max(3, Math.min(10, rm.players.length))) }); });
    return;
  }
  if (actName === 'cTarget') {
    var tv = +el.getAttribute('data-v');
    lobbyMut(function (rm) { return BH_ROOM.updateSetup(rm, me.id, { target: tv }); });
    return;
  }
  if (actName === 'startGame') {
    if (App.starting) return; /* 연타 가드 — 두 번째 클릭으로 '이미 게임이 진행 중' 오류가 뜨지 않게 */
    App.starting = true;
    sfx('tap'); render();
    lobbyMut(function (rm) { return BH_ROOM.startGame(rm, App.me.id); }, { skipIfPlaying: true }).then(function () {
      App.starting = false;
      render();
    });
    return;
  }

  /* ---- in-game shared ---- */
  if (actName === 'restartAsk') { if (host) { App.ui.confirmRestart = true; render(); } return; }
  if (actName === 'restartNo') { App.ui.confirmRestart = false; render(); return; }
  if (actName === 'restartYes') { App.ui.confirmRestart = false; act({ type: '__restart' }); return; }
  if (actName === 'again') { act({ type: '__again' }); return; }
  if (!room || room.status !== 'playing') return;

  /* ---- gomoku / othello ---- */
  if (actName === 'gPlace' || actName === 'oPlace') { act({ type: 'place', r: +el.getAttribute('data-r'), c: +el.getAttribute('data-c') }); return; }
  if (actName === 'undo') { act({ type: 'undo' }); return; }
  if (actName === 'othHint') { App.ui.othHint = !App.ui.othHint; LS.set('bgh.online.othHint', App.ui.othHint ? '1' : '0'); render(); return; }

  /* ---- yacht ---- */
  if (actName === 'yRoll') { act({ type: 'roll' }); return; }
  if (actName === 'yHold') { act({ type: 'hold', i: +el.getAttribute('data-i') }); return; }
  if (actName === 'yScore') { act({ type: 'score', cat: el.getAttribute('data-cat') }); return; }

  /* ---- gems ---- */
  if (actName === 'gSelToken') {
    var c = +el.getAttribute('data-c'), at = App.ui.selTokens.indexOf(c);
    if (at >= 0) App.ui.selTokens.splice(at, 1);
    else if (App.ui.selTokens.length < 3) App.ui.selTokens.push(c);
    sfx('tap'); render(); return;
  }
  if (actName === 'gSelClear') { App.ui.selTokens = []; render(); return; }
  if (actName === 'gUnsel') { App.ui.selCard = null; render(); return; }
  if (actName === 'gTake3') { act({ type: 'take3', colors: App.ui.selTokens.slice() }); return; }
  if (actName === 'gTake2') { act({ type: 'take2', color: +el.getAttribute('data-c') }); return; }
  if (actName === 'gCard') {
    var src = el.getAttribute('data-src'), lv = el.getAttribute('data-lv'), id = +el.getAttribute('data-id');
    App.ui.selCard = src === 'reserved' ? { src: 'reserved', lv: '', id: id } : { src: 'face', lv: lv, id: id };
    sfx('tap'); render(); return;
  }
  if (actName === 'gPickDeck') { act({ type: 'reserve', source: { type: 'deck', level: +el.getAttribute('data-lv') } }); return; }
  if (actName === 'gBuy' || actName === 'gReserve') {
    var st = room.state;
    var sel = null;
    if (App.ui.selCard) {
      var curP = st.players[st.turn];
      if (App.ui.selCard.src === 'face') {
        var cc = (st.face[App.ui.selCard.lv] || []).find(function (x) { return x.id === App.ui.selCard.id; });
        if (cc) sel = { type: 'face', level: +App.ui.selCard.lv, cardId: cc.id };
      } else {
        var rc = curP.reserved.find(function (x) { return x.id === App.ui.selCard.id; });
        if (rc) sel = { type: 'reserved', cardId: rc.id };
      }
    }
    if (!sel) return;
    act({ type: actName === 'gBuy' ? 'buy' : 'reserve', source: sel }).then(function (out) {
      if (out && out.ok) { App.ui.selCard = null; App.ui.selTokens = []; render(); }
    });
    return;
  }

  /* ---- liar ---- */
  if (actName === 'lRevealNext') { act({ type: 'revealNext' }); return; }
  if (actName === 'lToVote') { act({ type: 'toVote' }); return; }
  if (actName === 'lVote') { act({ type: 'vote', target: +el.getAttribute('data-t') }); return; }
  if (actName === 'lGuessSubmit') {
    var inp = document.getElementById('guessInput');
    var txt = inp ? inp.value : App.ui.guess;
    if (!txt || !txt.trim()) { toast('제시어를 입력해 주세요.'); return; }
    act({ type: 'guess', text: txt }).then(function (out) { if (out && out.ok) { App.ui.guess = ''; } });
    return;
  }
  if (actName === 'lNextRound') { act({ type: 'nextRound' }); return; }

  /* ---- werewolf ---- */
  if (actName === 'wwDealNext') { act({ type: 'dealNext' }); return; }
  if (actName === 'wwLook') { act({ type: 'nightLook' }); return; }
  if (actName === 'wwPeekOk') { act({ type: 'clearPeek' }); return; }
  if (actName === 'wwSeerPlayer') { act({ type: 'seerPlayer', target: +el.getAttribute('data-t') }); return; }
  if (actName === 'wwSeerCenter') { act({ type: 'seerCenter' }); return; }
  if (actName === 'wwRobber') { act({ type: 'robberSwap', target: +el.getAttribute('data-t') }); return; }
  if (actName === 'wwTwToggle') {
    var ti = +el.getAttribute('data-t'), ta = App.ui.twSel.indexOf(ti);
    if (ta >= 0) App.ui.twSel.splice(ta, 1);
    else if (App.ui.twSel.length < 2) App.ui.twSel.push(ti);
    sfx('tap'); render(); return;
  }
  if (actName === 'wwTrouble') {
    if (App.ui.twSel.length !== 2) return;
    act({ type: 'troubleSwap', a: App.ui.twSel[0], b: App.ui.twSel[1] });
    return;
  }
  if (actName === 'wwInsomnia') { act({ type: 'insomniacLook' }); return; }
  if (actName === 'wwNightNext') { act({ type: 'nightNext' }); return; }
  if (actName === 'wwToVote') { act({ type: 'toVote' }); return; }
  if (actName === 'wwVote') { act({ type: 'vote', target: +el.getAttribute('data-t') }); return; }

  /* ---- citadel ---- */
  if (actName === 'cDraft') { act({ type: 'draftPick', role: +el.getAttribute('data-role') }); return; }
  if (actName === 'cClaim') { act({ type: 'claim' }); return; }
  if (actName === 'cNoClaim') { act({ type: 'noClaim' }); return; }
  if (actName === 'cTakeGold') { act({ type: 'takeGold' }); return; }
  if (actName === 'cTakeCards') { act({ type: 'takeCards' }); return; }
  if (actName === 'cChooseCard') { act({ type: 'chooseCard', cardId: +el.getAttribute('data-id') }); return; }
  if (actName === 'cKill') { act({ type: 'assassinKill', role: +el.getAttribute('data-role') }); return; }
  if (actName === 'cSteal') { act({ type: 'thiefSteal', role: +el.getAttribute('data-role') }); return; }
  if (actName === 'cSwap') { act({ type: 'magicianSwap', target: +el.getAttribute('data-t') }); return; }
  if (actName === 'cAlch') { act({ type: 'alchemist' }); return; }
  if (actName === 'cNoble') { act({ type: 'nobleCollect', target: +el.getAttribute('data-t') }); return; }
  if (actName === 'cBuild') { act({ type: 'build', cardId: +el.getAttribute('data-id') }); return; }
  if (actName === 'cDestroy') { act({ type: 'destroy', target: +el.getAttribute('data-t'), cardId: +el.getAttribute('data-id') }); return; }
  if (actName === 'cEndTurn') {
    if (room.state.pending) { toast('먼저 가져갈 카드를 골라 주세요.'); return; }
    act({ type: 'endTurn' }); return;
  }

  /* ---- 8. 스파이폴 ---- */
  if (actName === 'sfRevealNext') { act({ type: 'revealNext' }); return; }
  if (actName === 'sfReady') { act({ type: 'readyVote' }); return; }
  if (actName === 'sfToVote') { act({ type: 'toVote' }); return; }
  if (actName === 'sfVote') { act({ type: 'vote', target: +el.getAttribute('data-t') }); return; }
  if (actName === 'sfGuessSubmit') {
    var sfi = document.getElementById('sfGuessInput') || document.getElementById('sfGuessInput2');
    var sftxt = sfi ? sfi.value : App.ui.sfGuess;
    if (!sftxt || !sftxt.trim()) { toast('장소를 입력해 주세요.'); return; }
    act({ type: 'spyGuess', text: sftxt }).then(function (out) { if (out && out.ok) { App.ui.sfGuess = ''; } });
    return;
  }
  if (actName === 'sfNextRound') { act({ type: 'nextRound' }); return; }

  /* ---- 9. 거짓말 주점 ---- */
  if (actName === 'lbSel') {
    var lbc = +el.getAttribute('data-c'), lbi = App.ui.lbSel.indexOf(lbc);
    if (lbi >= 0) App.ui.lbSel.splice(lbi, 1);
    else if (App.ui.lbSel.length < 3) App.ui.lbSel.push(lbc);
    sfx('tap'); render(); return;
  }
  if (actName === 'lbSubmit') {
    if (!App.ui.lbSel.length) return;
    act({ type: 'submit', cards: App.ui.lbSel.slice() }).then(function (out) { if (out && out.ok) { App.ui.lbSel = []; render(); } });
    return;
  }
  if (actName === 'lbChallenge') {
    act({ type: 'challenge' }).then(function (out) { if (out && out.ok) { App.ui.lbSel = []; render(); } });
    return;
  }
  if (actName === 'lbPass') { act({ type: 'pass' }); return; }

  /* ---- 10. 궁정 음모 ---- */
  if (actName === 'ctMove') {
    var ctm = el.getAttribute('data-m');
    if (ctm === 'assassinate' || ctm === 'steal' || ctm === 'coup') { App.ui.ctAct = ctm; render(); return; }
    act({ type: ctm }); return;
  }
  if (actName === 'ctTarget') {
    var ctmm = App.ui.ctAct; if (!ctmm) return;
    App.ui.ctAct = ''; act({ type: ctmm, target: +el.getAttribute('data-t') }); return;
  }
  if (actName === 'ctCancel') { App.ui.ctAct = ''; render(); return; }
  if (actName === 'ctChallenge') { act({ type: 'challenge' }); return; }
  if (actName === 'ctBlock') { act({ type: 'block', role: +el.getAttribute('data-role') }); return; }
  if (actName === 'ctPassResp') { act({ type: 'passResponse' }); return; }
  if (actName === 'ctLose') { act({ type: 'loseCard', role: +el.getAttribute('data-role') }); return; }
  if (actName === 'ctKeep') {
    var kci = +el.getAttribute('data-i'), kcp = App.ui.ctKeep.indexOf(kci);
    var pj = BH.projectForPlayer('court', room.state, seat);
    var needN = (pj.myHand || []).length;
    if (kcp >= 0) App.ui.ctKeep.splice(kcp, 1);
    else if (App.ui.ctKeep.length < needN) App.ui.ctKeep.push(kci);
    sfx('tap'); render(); return;
  }
  if (actName === 'ctExPick') {
    var pj2 = BH.projectForPlayer('court', room.state, seat);
    var pool2 = (pj2.myHand || []).concat((pj2.exchange && pj2.exchange.drawn) || []);
    var keep2 = App.ui.ctKeep.slice().sort(function (a, b) { return a - b; }).map(function (ix) { return pool2[ix]; });
    if (keep2.some(function (x) { return x == null; })) return;
    act({ type: 'exchangePick', keep: keep2 }).then(function (out) { if (out && out.ok) { App.ui.ctKeep = []; render(); } });
    return;
  }

  /* ---- 11. 비밀 편지 ---- */
  if (actName === 'ltPick') {
    var lc = +el.getAttribute('data-card');
    if ([0, 4, 7, 8].indexOf(lc) >= 0) { App.ui.ltSel = null; act({ type: 'play', card: lc, target: -1, guess: -1 }); return; }
    var psL = BH.projectForPlayer('letter', room.state, seat);
    var hasT = false;
    for (var lt3 = 0; lt3 < psL.n; lt3++) {
      if (lc !== 5 && lt3 === seat) continue;
      if (psL.out[lt3] || (psL.handCounts[lt3] || 0) <= 0) continue;
      if (psL.protected[lt3] && lt3 !== seat) continue;
      hasT = true; break;
    }
    if (!hasT) { App.ui.ltSel = null; act({ type: 'play', card: lc, target: -1, guess: lc === 1 ? 2 : -1 }); return; }
    App.ui.ltSel = { card: lc, target: -1, guess: -1 };
    sfx('tap'); render(); return;
  }
  if (actName === 'ltTarget') { if (!App.ui.ltSel) return; App.ui.ltSel.target = +el.getAttribute('data-t'); sfx('tap'); render(); return; }
  if (actName === 'ltGuess') { if (!App.ui.ltSel) return; App.ui.ltSel.guess = +el.getAttribute('data-g'); sfx('tap'); render(); return; }
  if (actName === 'ltCancel') { App.ui.ltSel = null; render(); return; }
  if (actName === 'ltSubmit') {
    var lsel = App.ui.ltSel; if (!lsel) return;
    act({ type: 'play', card: lsel.card, target: lsel.target, guess: lsel.guess }).then(function (out) { if (out && out.ok) { App.ui.ltSel = null; render(); } });
    return;
  }
  if (actName === 'ltPeekOk') { act({ type: 'clearPeek' }); return; }
  if (actName === 'ltNextRound') { act({ type: 'nextRound' }); return; }

  /* ---- 12. 숫자 6줄 ---- */
  if (actName === 'sxPick') { act({ type: 'choose', card: +el.getAttribute('data-v') }); return; }
  if (actName === 'sxPickRow') { act({ type: 'pickRow', row: +el.getAttribute('data-r') }); return; }
  if (actName === 'sxNextRound') { act({ type: 'nextRound' }); return; }

  /* ---- 13. 컵케이크 타임! ---- */
  if (actName === 'mfDraw') { act({ type: 'draw' }); return; }
  if (actName === 'mfPass') { act({ type: 'pass' }); return; }
  if (actName === 'mfTrap' || actName === 'mfShed') {
    var pm = BH.projectForPlayer('muffin', room.state, seat);
    var mic = (pm.hands[seat] || [])[+el.getAttribute('data-i')];
    if (mic == null) return;
    if (actName === 'mfTrap') act({ type: 'placeTrap', card: mic }); else act({ type: 'shed', card: mic });
    return;
  }
  if (actName === 'mfPick') {
    var pm2 = BH.projectForPlayer('muffin', room.state, seat);
    var mcard = (pm2.hands[seat] || [])[+el.getAttribute('data-i')];
    if (mcard == null) return;
    var mdef = BH.Muffin.defOf(mcard);
    if (mdef.target) { App.ui.mfCard = mcard; sfx('tap'); render(); return; }
    App.ui.mfCard = null; act({ type: 'playAction', card: mcard, target: -1 }); return;
  }
  if (actName === 'mfTarget') {
    var mc2 = App.ui.mfCard; if (mc2 == null) return;
    App.ui.mfCard = null; act({ type: 'playAction', card: mc2, target: +el.getAttribute('data-t') }); return;
  }
  if (actName === 'mfCancel') { App.ui.mfCard = null; render(); return; }
  if (actName === 'mfCounter') { act({ type: 'respond', card: +el.getAttribute('data-c') }); return; }
  if (actName === 'mfPassResp') { act({ type: 'passResponse' }); return; }

  /* ---- 14. 벌레 포커 ---- */
  if (actName === 'rqPick') {
    var rqi = +el.getAttribute('data-i');
    var rqP = BH.projectForPlayer('roach', room.state, seat);
    var rqHand = rqP.hands[seat] || [];
    App.ui.rqCard = rqi;
    if (rqHand[rqi] != null) App.ui.rqClaim = rqHand[rqi];
    sfx('tap'); render(); return;
  }
  if (actName === 'rqTarget') { App.ui.rqTo = +el.getAttribute('data-t'); sfx('tap'); render(); return; }
  if (actName === 'rqClaim') { App.ui.rqClaim = +el.getAttribute('data-v'); sfx('tap'); render(); return; }
  if (actName === 'rqSubmit') {
    var rqP2 = BH.projectForPlayer('roach', room.state, seat);
    var rqHand2 = rqP2.hands[seat] || [];
    if (App.ui.rqCard == null || rqHand2[App.ui.rqCard] == null || App.ui.rqTo == null || App.ui.rqClaim == null) return;
    act({ type: 'pass', card: rqHand2[App.ui.rqCard], to: App.ui.rqTo, claim: App.ui.rqClaim }).then(function (out) {
      if (out && out.ok) { App.ui.rqCard = null; App.ui.rqTo = null; App.ui.rqClaim = null; render(); }
    });
    return;
  }
  if (actName === 'rqPeek') { act({ type: 'peek' }); return; }
  if (actName === 'rqJudge') { act({ type: 'judge', call: el.getAttribute('data-v') }); return; }
  if (actName === 'rqPassTo') { App.ui.rqTo = +el.getAttribute('data-t'); sfx('tap'); render(); return; }
  if (actName === 'rqPassClaim') { App.ui.rqClaim = +el.getAttribute('data-v'); sfx('tap'); render(); return; }
  if (actName === 'rqPassOn') {
    if (App.ui.rqTo == null || App.ui.rqClaim == null) return;
    act({ type: 'passOn', to: App.ui.rqTo, claim: App.ui.rqClaim }).then(function (out) {
      if (out && out.ok) { App.ui.rqTo = null; App.ui.rqClaim = null; render(); }
    });
    return;
  }

  /* ---- 15. 컬러 원카드 ---- */
  if (actName === 'unPick') {
    var unc = +el.getAttribute('data-c');
    if (BH.Uno.cardOf(unc).c === 4) { App.ui.unoSel = unc; App.ui.unoColor = null; sfx('tap'); render(); return; }
    App.ui.unoSel = null;
    act({ type: 'play', card: unc, declare: App.ui.unoDeclare });
    return;
  }
  if (actName === 'unColor') { App.ui.unoColor = +el.getAttribute('data-v'); sfx('tap'); render(); return; }
  if (actName === 'unPlayWild') {
    if (App.ui.unoSel == null || App.ui.unoColor == null) return;
    var ucw = App.ui.unoSel, ucc = App.ui.unoColor;
    App.ui.unoSel = null; App.ui.unoColor = null;
    act({ type: 'play', card: ucw, color: ucc, declare: App.ui.unoDeclare });
    return;
  }
  if (actName === 'unCancel') { App.ui.unoSel = null; App.ui.unoColor = null; render(); return; }
  if (actName === 'unDraw') { act({ type: 'draw' }); return; }
  if (actName === 'unPass') { act({ type: 'pass' }); return; }
  if (actName === 'unUno') { act({ type: 'declareUno' }); return; }
  if (actName === 'unCatch') { act({ type: 'catchUno' }); return; }

  /* ---- 16. 카지노 다이스 ---- */
  if (actName === 'caRoll') { act({ type: 'roll' }); return; }
  if (actName === 'caPlace') { act({ type: 'place', face: +el.getAttribute('data-f') }); return; }
  if (actName === 'caNextRound') { act({ type: 'nextRound' }); return; }

  /* ---- 17. 비밀 코드 ---- */
  if (actName === 'cdDraw') { act({ type: 'draw', pile: el.getAttribute('data-p') }); return; }
  if (actName === 'cdPick') { App.ui.cdTgt = { p: +el.getAttribute('data-p'), i: +el.getAttribute('data-i') }; sfx('tap'); render(); return; }
  if (actName === 'cdCancel') { App.ui.cdTgt = null; render(); return; }
  if (actName === 'cdVal') {
    var cdv = App.ui.cdTgt;
    if (!cdv) return;
    App.ui.cdTgt = null;
    act({ type: 'guess', target: cdv.p, idx: cdv.i, value: +el.getAttribute('data-v') });
    return;
  }
  if (actName === 'cdStop') { App.ui.cdTgt = null; act({ type: 'stop' }); return; }

  /* ---- 18. 체스 ---- */
  if (actName === 'chSq') {
    var chI = +el.getAttribute('data-i');
    var st8 = room.state;
    var myC = seat === 0 ? 'w' : 'b';
    var pc8 = st8.board[chI];
    if (pc8 && pc8[0] === myC) {
      App.ui.chSel = (App.ui.chSel === chI) ? null : chI;
      App.ui.chPromo = null;
      sfx('tap'); render(); return;
    }
    if (App.ui.chSel == null) return;
    var moves8 = BH.Chess.legalMoves(st8, myC).filter(function (m) { return m.from === App.ui.chSel && m.to === chI; });
    if (!moves8.length) return;
    if (moves8.some(function (m) { return !!m.promo; })) { App.ui.chPromo = { from: App.ui.chSel, to: chI }; sfx('tap'); render(); return; }
    var cf = App.ui.chSel, ct = chI;
    App.ui.chSel = null; App.ui.chPromo = null;
    act({ type: 'move', from: cf, to: ct });
    return;
  }
  if (actName === 'chPromo') {
    var cpp = App.ui.chPromo;
    if (!cpp) return;
    App.ui.chPromo = null; App.ui.chSel = null;
    act({ type: 'move', from: cpp.from, to: cpp.to, promo: el.getAttribute('data-p') });
    return;
  }
  if (actName === 'chPromoCancel') { App.ui.chPromo = null; render(); return; }

  /* ---- 19. 세계일주 보드 ---- */
  if (actName === 'wtRoll') { act({ type: 'roll' }); return; }
  if (actName === 'wtJailBail') { act({ type: 'jailBail' }); return; }
  if (actName === 'wtJailCard') { act({ type: 'jailCard' }); return; }
  if (actName === 'wtJailRoll') { act({ type: 'jailRoll' }); return; }
  if (actName === 'wtTravel') { act({ type: 'travel', idx: +el.getAttribute('data-i') }); return; }
  if (actName === 'wtBuy') { act({ type: 'buy', idx: +el.getAttribute('data-i') }); return; }
  if (actName === 'wtBuild') { act({ type: 'build', idx: +el.getAttribute('data-i') }); return; }
  if (actName === 'wtLandmark') { act({ type: 'landmark', idx: +el.getAttribute('data-i') }); return; }
  if (actName === 'wtBuyout') { act({ type: 'buyout', idx: +el.getAttribute('data-i') }); return; }
  if (actName === 'wtSell') { act({ type: 'sell', idx: +el.getAttribute('data-i') }); return; }
  if (actName === 'wtEndTurn') { act({ type: 'endTurn' }); return; }

  /* ---- 20. 타일 멜드 ---- */
  if (actName === 'tmTap') {
    var tz = el.getAttribute('data-z'), tid = +el.getAttribute('data-id'), ts = +el.getAttribute('data-s');
    if (!App.ui.tm) {
      var rawT = BH.normalizeGameState ? BH.normalizeGameState('tilemeld', room.state) : room.state;
      if (rawT.turn !== seat || rawT.over) return;
      App.ui.tm = { table: JSON.parse(JSON.stringify(rawT.table)), hand: rawT.hands[seat].slice(), taken: [], sel: [], focus: -1 };
    }
    var dft = App.ui.tm, hitIdx = -1, ti;
    for (ti = 0; ti < dft.sel.length; ti++) {
      var x = dft.sel[ti];
      if (x.z === tz && x.id === tid && (tz !== 'table' || x.s === ts)) { hitIdx = ti; break; }
    }
    if (hitIdx >= 0) dft.sel.splice(hitIdx, 1);
    else if (tz === 'table') {
      if (!dft.table[ts] || dft.table[ts].indexOf(tid) < 0) return;
      dft.sel.push({ z: 'table', s: ts, id: tid }); dft.focus = ts;
    } else {
      if (dft.hand.indexOf(tid) < 0) return;
      dft.sel.push({ z: 'hand', id: tid });
    }
    sfx('tap'); render(); return;
  }
  if (actName === 'tmNewSet') {
    var d2 = App.ui.tm; if (!d2 || !d2.sel.length) return;
    var picked = [], si2, hi2, sj, sx;
    for (si2 = 0; si2 < d2.sel.length; si2++) {
      sx = d2.sel[si2];
      if (sx.z === 'hand') { hi2 = d2.hand.indexOf(sx.id); if (hi2 >= 0) { d2.hand.splice(hi2, 1); picked.push(sx.id); } }
      else if (d2.table[sx.s]) { sj = d2.table[sx.s].indexOf(sx.id); if (sj >= 0) { d2.table[sx.s].splice(sj, 1); picked.push(sx.id); } }
    }
    d2.table = d2.table.filter(function (a) { return a.length > 0; });
    d2.sel = [];
    if (!picked.length) { render(); return; }
    d2.table.push(BH.TileMeld.sortSet(picked));
    d2.focus = d2.table.length - 1;
    sfx('tap'); render(); return;
  }
  if (actName === 'tmAttach') {
    var d3 = App.ui.tm; if (!d3 || !d3.sel.length || d3.focus < 0 || !d3.table[d3.focus]) return;
    var tgtSet = d3.table[d3.focus], moved = [], si3, ax, hii, arr, jj;
    for (si3 = 0; si3 < d3.sel.length; si3++) {
      ax = d3.sel[si3];
      if (ax.z === 'hand') { hii = d3.hand.indexOf(ax.id); if (hii >= 0) { d3.hand.splice(hii, 1); moved.push(ax.id); } }
      else if (ax.s !== d3.focus) { arr = d3.table[ax.s]; if (arr) { jj = arr.indexOf(ax.id); if (jj >= 0) { arr.splice(jj, 1); moved.push(ax.id); } } }
    }
    var newSetArr = moved.length ? BH.TileMeld.sortSet(tgtSet.concat(moved)) : tgtSet;
    d3.table[d3.focus] = newSetArr;
    d3.table = d3.table.filter(function (a) { return a.length > 0; });
    d3.focus = d3.table.indexOf(newSetArr);
    d3.sel = [];
    sfx('tap'); render(); return;
  }
  if (actName === 'tmTake') {
    var d4 = App.ui.tm; if (!d4) return;
    var hasTbl = false, si4, tx, a4, j4;
    for (si4 = 0; si4 < d4.sel.length; si4++) {
      tx = d4.sel[si4];
      if (tx.z !== 'table') continue;
      a4 = d4.table[tx.s]; if (!a4) continue;
      j4 = a4.indexOf(tx.id); if (j4 < 0) continue;
      a4.splice(j4, 1); d4.hand.push(tx.id);
      if (d4.taken.indexOf(tx.id) < 0) d4.taken.push(tx.id);
      hasTbl = true;
    }
    if (hasTbl) {
      d4.table = d4.table.filter(function (a) { return a.length > 0; });
      d4.hand = BH.TileMeld.sortHand(d4.hand);
    }
    d4.sel = []; d4.focus = -1;
    sfx('tap'); render(); return;
  }
  if (actName === 'tmReset') { App.ui.tm = null; render(); return; }
  if (actName === 'tmConfirm') {
    var d5 = App.ui.tm; if (!d5) return;
    var payload = {
      type: 'confirm',
      table: d5.table.map(function (a) { return BH.TileMeld.sortSet(a); }),
      hand: BH.TileMeld.sortHand(d5.hand.slice())
    };
    act(payload).then(function (out) { if (out && out.ok) { App.ui.tm = null; render(); } });
    return;
  }
  if (actName === 'tmDraw') {
    act({ type: 'draw' }).then(function (out) { if (out && out.ok) { App.ui.tm = null; render(); } });
    return;
  }

  /* ---- 21. 황야의 보안관 ---- */
  if (actName === 'shCard') {
    var scid = +el.getAttribute('data-c');
    App.ui.shSel = (App.ui.shSel === scid) ? null : scid;
    sfx('tap'); render(); return;
  }
  if (actName === 'shUse') {
    var uc = +el.getAttribute('data-c');
    var ut = BH.Sheriff.cardType(uc);
    if (!ut) return;
    act({ type: ut, card: uc }).then(function (out) { if (out && out.ok) { App.ui.shSel = null; render(); } });
    return;
  }
  if (actName === 'shTarget') {
    var sc2 = +el.getAttribute('data-c'), stt = +el.getAttribute('data-t');
    var sct = BH.Sheriff.cardType(sc2);
    if (!sct) return;
    act({ type: sct, card: sc2, target: stt }).then(function (out) { if (out && out.ok) { App.ui.shSel = null; render(); } });
    return;
  }
  if (actName === 'shCat') {
    var cc2 = +el.getAttribute('data-c'), tt2 = +el.getAttribute('data-t'), kk2 = el.getAttribute('data-k');
    var pick2 = kk2 === 'equip' ? { kind: 'equip', slot: el.getAttribute('data-slot') } : { kind: 'hand' };
    act({ type: 'catbalou', card: cc2, target: tt2, pick: pick2 }).then(function (out) { if (out && out.ok) { App.ui.shSel = null; render(); } });
    return;
  }
  if (actName === 'shMissed') { act({ type: 'missed', card: +el.getAttribute('data-c') }); return; }
  if (actName === 'shPass') { act({ type: 'pass' }); return; }
  if (actName === 'shEndTurn') { App.ui.shSel = null; act({ type: 'endTurn' }); return; }
  if (actName === 'shDiscTap') {
    var did2 = +el.getAttribute('data-c');
    var di2 = App.ui.shDisc.indexOf(did2);
    var shRaw = BH.normalizeGameState ? BH.normalizeGameState('sheriff', room.state) : room.state;
    var needD = (shRaw.hands[seat] || []).length - Math.max(0, shRaw.hp[seat]);
    if (di2 >= 0) App.ui.shDisc.splice(di2, 1);
    else if (App.ui.shDisc.length < needD) App.ui.shDisc.push(did2);
    sfx('tap'); render(); return;
  }
  if (actName === 'shDoDiscard') {
    act({ type: 'discard', cards: App.ui.shDisc.slice() }).then(function (out) { if (out && out.ok) { App.ui.shDisc = []; render(); } });
    return;
  }

  /* ---- 22. 탑텐 TV ---- */
  if (actName === 'ttReady') { act({ type: 'ready' }); return; }
  if (actName === 'ttMove') { act({ type: 'move', idx: +el.getAttribute('data-i'), dir: +el.getAttribute('data-d') }); return; }
  if (actName === 'ttSubmit') { act({ type: 'submit' }); return; }
  if (actName === 'ttNext') { act({ type: 'next' }); return; }

  /* ---- 23. 어른들의 진실 질문 ---- */
  if (actName === 'apChoose') {
    var apv = el.getAttribute('data-v');
    if (room.state && room.state.mode === 'who' && /^\d+$/.test(apv)) apv = +apv;
    act({ type: 'choose', value: apv }); return;
  }
  if (actName === 'apNext') { act({ type: 'next' }); return; }
  if (actName === 'apCat') { act({ type: 'cat', cat: el.getAttribute('data-v') }); return; }

  /* ---- 24. 비밀 의회 ---- */
  if (actName === 'dcNominate') { act({ type: 'nominate', target: +el.getAttribute('data-t') }); return; }
  if (actName === 'dcVote') { act({ type: 'vote', value: el.getAttribute('data-v') }); return; }
  if (actName === 'dcDiscard') { act({ type: 'presDiscard', idx: +el.getAttribute('data-i') }); return; }
  if (actName === 'dcEnact') { act({ type: 'enact', idx: +el.getAttribute('data-i') }); return; }
  if (actName === 'dcVetoAsk') { act({ type: 'vetoAsk' }); return; }
  if (actName === 'dcVetoAccept') { act({ type: 'vetoAccept' }); return; }
  if (actName === 'dcVetoReject') { act({ type: 'vetoReject' }); return; }
  if (actName === 'dcInvestigate') { act({ type: 'investigate', target: +el.getAttribute('data-t') }); return; }
  if (actName === 'dcExecute') { act({ type: 'execute', target: +el.getAttribute('data-t') }); return; }
  if (actName === 'dcSpecial') { act({ type: 'special', target: +el.getAttribute('data-t') }); return; }
  if (actName === 'dcPowerDone') { act({ type: 'powerDone' }); return; }

  /* ---- 25. 국경 검문소 ---- */
  if (actName === 'sbPick') {
    var sbc = +el.getAttribute('data-c');
    var sbsel = App.ui.sbSel || (App.ui.sbSel = []);
    var sbi2 = sbsel.indexOf(sbc);
    if (sbi2 >= 0) sbsel.splice(sbi2, 1); else if (sbsel.length < 5) sbsel.push(sbc);
    sfx('tap'); render(); return;
  }
  if (actName === 'sbClearSel') { App.ui.sbSel = []; render(); return; }
  if (actName === 'sbKind') { App.ui.sbKind = el.getAttribute('data-k'); sfx('tap'); render(); return; }
  if (actName === 'sbBribe') { App.ui.sbBribe = +el.getAttribute('data-v'); sfx('tap'); render(); return; }
  if (actName === 'sbPack') {
    if (!App.ui.sbSel || !App.ui.sbSel.length || !App.ui.sbKind) return;
    act({ type: 'pack', cards: App.ui.sbSel.slice(), kind: App.ui.sbKind, bribe: App.ui.sbBribe || 0 }).then(function (out) {
      if (out && out.ok) { App.ui.sbSel = []; App.ui.sbKind = null; App.ui.sbBribe = 0; render(); }
    });
    return;
  }
  if (actName === 'sbPass' || actName === 'sbInspect') { act({ type: actName === 'sbPass' ? 'pass' : 'inspect' }); return; }
  if (actName === 'sbNext') { act({ type: 'next' }); return; }

  /* ---- 26. 폭탄냥이 ---- */
  if (actName === 'bcCard') {
    var bcid = +el.getAttribute('data-c');
    App.ui.bcSel = (App.ui.bcSel === bcid) ? null : bcid;
    sfx('tap'); render(); return;
  }
  if (actName === 'bcPlay') {
    var bca = { type: 'play', card: +el.getAttribute('data-c') };
    if (el.getAttribute('data-t') != null) bca.target = +el.getAttribute('data-t');
    act(bca).then(function (out) { if (out && out.ok) { App.ui.bcSel = null; render(); } });
    return;
  }
  if (actName === 'bcCombo') {
    act({ type: 'play', card: +el.getAttribute('data-c'), card2: +el.getAttribute('data-c2'), target: +el.getAttribute('data-t') }).then(function (out) { if (out && out.ok) { App.ui.bcSel = null; render(); } });
    return;
  }
  if (actName === 'bcDraw') { App.ui.bcSel = null; act({ type: 'draw' }); return; }
  if (actName === 'bcDefuse') { act({ type: 'defuse' }); return; }
  if (actName === 'bcNope') { act({ type: 'nope' }); return; }
  if (actName === 'bcGive') { act({ type: 'give', card: +el.getAttribute('data-c') }); return; }
  if (actName === 'bcAccept') { act({ type: 'accept' }); return; }

  /* ---- 27. 숫자 77 ---- */
  if (actName === 'rbPlay') { act({ type: 'play', card: +el.getAttribute('data-c') }); return; }

  /* ---- 28. 장기 ---- */
  if (actName === 'jgCell') {
    var ji = +el.getAttribute('data-i'), jst = room.state;
    if (!jst || jst.over || jst.turn !== seat) return;
    var jpc = jst.board[ji];
    if (jpc && jpc.s === seat) { App.ui.jgSel = (App.ui.jgSel === ji) ? null : ji; sfx('tap'); render(); return; }
    if (App.ui.jgSel == null) return;
    var jmoves = BH.Janggi.legalMoves(jst, seat);
    var jok = jmoves.some(function (m) { return m.from === App.ui.jgSel && m.to === ji; });
    if (!jok) return;
    var jf0 = App.ui.jgSel; App.ui.jgSel = null;
    act({ type: 'move', from: jf0, to: ji });
    return;
  }
  if (actName === 'jgResign') { act({ type: 'resign' }); return; }

  /* ---- 29. 바둑 ---- */
  if (actName === 'bdPoint') { act({ type: 'place', idx: +el.getAttribute('data-i') }); return; }
  if (actName === 'bdPass') { act({ type: 'pass' }); return; }
  if (actName === 'bdResign') { act({ type: 'resign' }); return; }

  /* ---- 30. 쇼기 ---- */
  if (actName === 'sgCell') {
    var si = +el.getAttribute('data-i'), sst = room.state;
    if (!sst || sst.over || sst.turn !== seat) return;
    if (App.ui.sgDrop) {
      var sdt = App.ui.sgDrop; App.ui.sgDrop = null;
      act({ type: 'drop', t: sdt, to: si });
      return;
    }
    var spc = sst.board[si];
    if (spc && +spc[0] === seat) { App.ui.sgSel = (App.ui.sgSel === si) ? null : si; sfx('tap'); render(); return; }
    if (App.ui.sgSel == null) return;
    var sf0 = App.ui.sgSel; App.ui.sgSel = null;
    act({ type: 'move', from: sf0, to: si });
    return;
  }
  if (actName === 'sgHandPick') { var sht = el.getAttribute('data-t'); App.ui.sgDrop = (App.ui.sgDrop === sht) ? null : sht; App.ui.sgSel = null; sfx('tap'); render(); return; }
  if (actName === 'sgResign') { act({ type: 'resign' }); return; }

  /* ---- 31. 스컬 ---- */
  if (actName === 'skPlace') { act({ type: 'place', tile: el.getAttribute('data-t') }); return; }
  if (actName === 'skBid') { act({ type: 'bid', amount: +el.getAttribute('data-v') }); return; }
  if (actName === 'skPass') { act({ type: 'pass' }); return; }
  if (actName === 'skFlip') { act({ type: 'flip', target: +el.getAttribute('data-t') }); return; }

  /* ---- 32. 노 땡스! ---- */
  if (actName === 'ntTake') { act({ type: 'take' }); return; }
  if (actName === 'ntPay') { act({ type: 'pay' }); return; }

  /* ---- 33. 텍사스 홀덤 ---- */
  if (actName === 'hmFold') { act({ type: 'fold' }); return; }
  if (actName === 'hmCheck') { act({ type: 'check' }); return; }
  if (actName === 'hmCall') { act({ type: 'call' }); return; }
  if (actName === 'hmAllin') { act({ type: 'allin' }); return; }
  if (actName === 'hmNext') { act({ type: 'next' }); return; }
  if (actName === 'hmRaise') {
    var hmInp = document.getElementById('hmRaiseTo');
    var hmTo = parseInt(hmInp ? hmInp.value : (App.ui.hmRaise || ''), 10);
    if (!isFinite(hmTo)) { toast('레이즈 금액을 입력해 주세요.'); return; }
    act({ type: 'raise', to: hmTo }); return;
  }
  if (actName === 'hmRaiseMin' || actName === 'hmRaiseMax') { act({ type: 'raise', to: +el.getAttribute('data-v') }); return; }

  /* ---- 34. 아발론 ---- */
  if (actName === 'avPick') {
    var avT = +el.getAttribute('data-t');
    var avPv = BH.projectForPlayer(room.gameKey, room.state, seat);
    var avNeed = (avPv && avPv.questSizes) ? avPv.questSizes[avPv.questNo] : 0;
    var avArr = (App.ui.avTeam || []).slice();
    var avIx = avArr.indexOf(avT);
    if (avIx >= 0) avArr.splice(avIx, 1);
    else if (avArr.length < avNeed) avArr.push(avT);
    App.ui.avTeam = avArr; sfx('tap'); render(); return;
  }
  if (actName === 'avTeamConfirm') {
    var avPv2 = BH.projectForPlayer(room.gameKey, room.state, seat);
    var avNeed2 = (avPv2 && avPv2.questSizes) ? avPv2.questSizes[avPv2.questNo] : 0;
    var avSel = (App.ui.avTeam || []).slice().sort(function (a, b) { return a - b; });
    if (avSel.length !== avNeed2) { toast(avNeed2 + '명을 골라 주세요.'); return; }
    App.ui.avTeam = [];
    act({ type: 'team', team: avSel }); return;
  }
  if (actName === 'avVote') { act({ type: 'vote', approve: el.getAttribute('data-v') === '1' }); return; }
  if (actName === 'avQuest') { act({ type: 'quest', value: el.getAttribute('data-v') }); return; }
  if (actName === 'avNext') { act({ type: 'next' }); return; }
  if (actName === 'avAssassinate') { act({ type: 'assassinate', target: +el.getAttribute('data-t') }); return; }

  /* ---- 35. 마피아 ---- */
  if (actName === 'maKill') { act({ type: 'kill', target: +el.getAttribute('data-t') }); return; }
  if (actName === 'maHeal') { act({ type: 'heal', target: +el.getAttribute('data-t') }); return; }
  if (actName === 'maInvestigate') { act({ type: 'investigate', target: +el.getAttribute('data-t') }); return; }
  if (actName === 'maReady') { act({ type: 'ready' }); return; }
  if (actName === 'maEndDiscuss') { act({ type: 'endDiscussion' }); return; }
  if (actName === 'maVote') { act({ type: 'vote', target: +el.getAttribute('data-t') }); return; }
  if (actName === 'maSkip') { act({ type: 'skip' }); return; }
  if (actName === 'maLastwords') {
    var maInp = document.getElementById('maLastwords');
    var maTxt = (maInp ? maInp.value : (App.ui.maLast || '')).trim();
    if (!maTxt) { toast('유언을 입력해 주세요.'); return; }
    App.ui.maLast = '';
    act({ type: 'lastwords', text: maTxt.slice(0, 120) }); return;
  }

  /* ---- 36. 인사이더 게임 ---- */
  if (actName === 'inAsk') {
    var inQ = (App.ui.inQuestion || '').trim();
    if (!inQ) { toast('질문을 입력해 주세요.'); return; }
    App.ui.inQuestion = '';
    act({ type: 'ask', text: inQ.slice(0, 120) }); return;
  }
  if (actName === 'inToAnswer') { act({ type: 'toAnswer' }); return; }
  if (actName === 'inGiveUp') { act({ type: 'giveUp' }); return; }
  if (actName === 'inNext') { act({ type: 'next' }); return; }
  if (actName === 'inAccuse') { act({ type: 'accuse', target: +el.getAttribute('data-t') }); return; }
  if (actName === 'inGuess') {
    var inG = (App.ui.inGuess || '').trim();
    if (!inG) { toast('정답을 입력해 주세요.'); return; }
    App.ui.inGuess = '';
    act({ type: 'guess', word: inG.slice(0, 30) }); return;
  }

  /* ---- 37. 더 마인드 ---- */
  if (actName === 'tmPlay') { act({ type: 'play', card: +el.getAttribute('data-c') }); return; }
  if (actName === 'tmShuriken') { act({ type: 'shuriken', use: el.getAttribute('data-v') === '1' }); return; }
  if (actName === 'tmNext') { act({ type: 'next' }); return; }

  /* ---- 38. 한국어 말놀이 통합팩 ---- */
  if (actName === 'wpHint') { act({ type: 'hint' }); return; }
  if (actName === 'wpPass') { act({ type: 'pass' }); return; }
  if (actName === 'wpNext') { act({ type: 'next' }); return; }
  if (actName === 'wpSubmit') {
    var wpInp = document.getElementById('wpAnswer');
    var wpTxt = (wpInp ? wpInp.value : (App.ui.wpAnswer || '')).trim();
    if (!wpTxt) { toast('정답을 입력해 주세요.'); return; }
    App.ui.wpAnswer = '';
    act({ type: 'answer', text: wpTxt.slice(0, 20) }); return;
  }
}

var composing = false;
function onInput(e) {
  var el = e.target.closest('[data-chg]');
  if (!el) return;
  var chg = el.getAttribute('data-chg');
  if (chg === 'gameSearch') { App.ui.q = el.value.slice(0, 30); if (!composing) render(); return; }
  if (chg === 'homeSearch') { App.ui.homeQ = el.value.slice(0, 30); if (!composing) render(); return; }
  if (chg === 'sfGuess') { App.ui.sfGuess = el.value.slice(0, 20); return; }
  if (chg === 'homeName' || chg === 'joinName') { App.enter.name = el.value.slice(0, 12); LS.set('bgh.online.name', App.enter.name); return; }
  if (chg === 'homeCode') {
    var v = BH_ROOM.normCode(el.value);
    if (el.value !== v) el.value = v;
    App.enter.code = v; return;
  }
  if (chg === 'guess') { App.ui.guess = el.value; return; }
  if (chg === 'hmRaiseTo') { App.ui.hmRaise = el.value.replace(/[^0-9]/g, '').slice(0, 7); return; }
  if (chg === 'wpAnswer') { App.ui.wpAnswer = el.value.slice(0, 20); return; }
  if (chg === 'maLastwords') { App.ui.maLast = el.value.slice(0, 120); return; }
  if (chg === 'inQuestion') { App.ui.inQuestion = el.value.slice(0, 60); return; }
  if (chg === 'inGuess') { App.ui.inGuess = el.value.slice(0, 20); return; }
  if (chg === 'unoDeclare') { App.ui.unoDeclare = !!el.checked; return; }
  if (chg === 'liarFool') {
    var fv = el.checked;
    lobbyMut(function (rm) { return BH_ROOM.updateSetup(rm, App.me.id, { foolMode: fv }); });
    return;
  }
  if (chg === 'cFillBots') {
    var bv = el.checked;
    lobbyMut(function (rm) { return BH_ROOM.updateSetup(rm, App.me.id, { fillBots: bv }); });
    return;
  }
  if (chg === 'cExt') {
    var ev = el.checked;
    lobbyMut(function (rm) { return BH_ROOM.updateSetup(rm, App.me.id, { extension: ev }); });
    return;
  }
}

/* =====================================================================
   BOOT
   ===================================================================== */
function boot() {
  BHTransport.onStatus(function (s) { App.status = s; paintBadge(); });
  document.addEventListener('click', onClick);
  document.addEventListener('input', onInput);
  // 한글 IME 조합 중에는 재렌더링을 미루어 입력이 끊기지 않게
  document.addEventListener('compositionstart', function () { composing = true; });
  document.addEventListener('compositionend', function (e) {
    composing = false;
    var el = e.target && e.target.closest ? e.target.closest('[data-chg]') : null;
    if (!el) return;
    var chg = el.getAttribute('data-chg');
    if (chg === 'gameSearch') { App.ui.q = el.value.slice(0, 30); render(); }
    else if (chg === 'homeSearch') { App.ui.homeQ = el.value.slice(0, 30); render(); }
  });
  document.addEventListener('change', function (e) {
    var el = e.target.closest('input[type="checkbox"][data-chg]');
    if (el && e.target.getAttribute('data-chg') !== 'guess') { /* input event already fired for modern browsers */ }
  });
  setInterval(paintTimers, 250);
  App.enter.name = LS.get('bgh.online.name', '');
  var params = new URLSearchParams(location.search);
  var roomParam = BH_ROOM.normCode(params.get('room') || '');
  App.enter.code = (roomParam && BH_ROOM.validCode(roomParam)) ? roomParam : '';
  BHTransport.init().then(function (info) {
    App.mode = info.mode; App.modeLabel = info.label; App.modeDetail = info.detail;
    App.booted = true;
    paintDynamicCounts();
    if (App.enter.code) {
      enterRoomFlow(App.enter.code);
    } else {
      render();
    }
  });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
