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
var GAME_ORDER = ['gomoku', 'othello', 'yacht', 'gems', 'liar', 'werewolf', 'citadel'];
var GAME_INFO = {
  gomoku:   { name: '오목',        emoji: '⚫', tag: '2인',    desc: '15×15 · 5목 승부 · 무르기 1회' },
  othello:  { name: '오셀로',      emoji: '⚪', tag: '2인',    desc: '8×8 · 돌 뒤집기 · 합법수 힌트' },
  yacht:    { name: '야추 주사위', emoji: '🎲', tag: '1~10인', desc: '5주사위 × 3굴림 · 12칸 점수표' },
  gems:     { name: '보석 상인',   emoji: '💎', tag: '2~4인',  desc: '보석 모으기 · 카드 구매 할인 · 15점' },
  liar:     { name: '라이어 게임', emoji: '🕵️', tag: '3~10인', desc: '제시어 추리 · 비밀 투표 · 역전 추측' },
  werewolf: { name: '한밤의 늑대', emoji: '🐺', tag: '3~10인', desc: '역할 배분 · 밤 행동 · 낮 토론 · 최후 투표' },
  citadel:  { name: '성채의 도시', emoji: '🏰', tag: '1~10인', desc: '역할 드래프트 · 31종 구역 · 최후의 도시' }
};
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
  return { selTokens: [], selCard: null, guess: '', twSel: [], confirmRestart: false, othHint: LS.get('bgh.online.othHint', '1') === '1' };
}
var App = {
  booted: false, mode: 'local', modeLabel: '', modeDetail: '', status: 'online',
  code: null, room: null, me: null, joined: false,
  enter: { name: '', code: '' },
  ui: freshUi(),
  unsub: null, botTimer: null, botFailRev: -1, timers: {}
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
function lobbyMut(fn) {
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
    if (err) { toast(err); sfx('err'); }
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
  App.botFailRev = -1; App.timers = {}; App.ui = freshUi();
  App.unsub = BHTransport.subscribe(code, onRoom);
  render();
}
function onRoom(room) {
  if (!room) {
    var wasJoined = App.joined;
    App.room = null; App.joined = false;
    if (wasJoined) toast('방이 닫혔어요.');
    render();
    return;
  }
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
}
function onRoomChanged(prev, room) {
  App.ui.confirmRestart = false;
  if (prev.gameKey !== room.gameKey || prev.status !== room.status) { App.ui = freshUi(); return; }
  if (turnSig(prev) !== turnSig(room)) {
    App.ui.selTokens = []; App.ui.selCard = null; App.ui.twSel = [];
    var s = room.state;
    if (!s || s.phase !== 'guess') App.ui.guess = '';
  }
}
function turnSig(room) {
  var s = room.state; if (!s) return '';
  return [room.gameKey, s.turn, s.phase, s.actor, s.voteIdx, s.revealIdx, s.dealIdx, s.stepIdx, s.guessIdx,
    s.draft && s.draft.pickIdx, s.over, s.round, s.rollsUsed, s.buildsThisTurn, s.actionDone].join('|');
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
  App.code = null; App.room = null; App.me = null; App.joined = false; App.timers = {}; App.ui = freshUi();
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
  if (!App.booted) html = '<div class="wait-note">연결 중…</div>';
  else if (!App.code) html = viewHome();
  else if (!App.room) html = viewNoRoom();
  else if (!App.joined) html = viewJoin();
  else if (App.room.status === 'lobby') html = viewLobby();
  else html = viewGame();
  scr.innerHTML = html;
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
      (!p.bot ? (p.ready ? '<span class="pbadge ready">✓ 준비 완료</span>' : '<span class="pbadge">… 준비 중</span>') : '') +
      (host && p.bot ? '<span class="pact"><button class="btn sm" data-act="removeBot" data-id="' + esc(p.id) + '">빼기</button></span>' : '') +
      '</div>';
  });
  h += '</div><div class="row mt10">';
  if (me && !me.bot) h += '<button class="btn ' + (me.ready ? '' : 'amber') + '" data-act="toggleReady">' + (me.ready ? '준비 취소' : '✓ 준비 완료') + '</button>';
  h += '<button class="btn" data-act="leaveRoom">🚪 나가기</button>';
  h += '</div>';
  if (host) {
    h += '<div class="row mt10"><button class="btn" data-act="addBot">🤖 AI 봇 하나 넣기</button>' +
      '<button class="btn" data-act="fillBots">🤖 AI 봇 채우기</button></div>' +
      '<p class="small-note mt6">AI 봇은 오목·오셀로·야추·보석 상인·성채의 도시에서만 쓸 수 있어요.</p>';
  } else {
    h += '<p class="small-note mt6">방장이 게임을 고르고 시작하면 알려드릴게요. 준비 완료를 눌러 주세요!</p>';
  }
  h += '</section>';

  // game selection
  h += '<section class="panel"><div class="panel-head"><h3>게임 선택</h3><span class="sub">' + (host ? '방장이 고르면 모두에게 적용' : (room.gameKey ? BH_ROOM.GAMES[room.gameKey].name : '방장이 고르는 중…')) + '</span></div><div class="game-grid">';
  GAME_ORDER.forEach(function (key) {
    var info = GAME_INFO[key], gg = BH_ROOM.GAMES[key];
    var sel = room.gameKey === key;
    var sup = n >= gg.min && n <= gg.max;
    h += '<div class="gcard' + (sel ? ' sel' : '') + (sup ? '' : ' dim') + '">' +
      '<button class="gcard-main" data-act="pickGame" data-key="' + key + '"' + (host ? '' : ' disabled style="opacity:1"') + '>' +
      (sel ? '<span class="gcard-badge">✅</span>' : '') +
      '<div class="gcard-top"><span class="gcard-emoji">' + info.emoji + '</span><span class="gcard-name">' + info.name + '</span></div>' +
      '<span class="gcard-tag">' + info.tag + '</span><span class="gcard-desc">' + info.desc + '</span>' +
      '<span class="gcard-setup">' + (sup ? '지금 ' + n + '명 OK' : (n < gg.min ? '최소 ' + gg.min + '명 — 봇/친구 필요' : '최대 ' + gg.max + '명 — 인원 줄이기')) + '</span></button></div>';
  });
  h += '</div></section>';

  // setup
  if (room.gameKey) h += lobbySetupHtml(room, host);

  // start
  var cs = BH_ROOM.canStart(room);
  h += '<section class="panel">';
  if (host) {
    h += '<button class="btn amber big block" data-act="startGame"' + (cs.ok ? '' : ' disabled') + '>🚀 게임 시작' +
      (room.gameKey ? ' · ' + BH_ROOM.GAMES[room.gameKey].name : '') + ' (' + n + '명)</button>';
    if (!cs.ok) h += '<p class="small-note center mt6">⚠️ ' + esc(cs.error) + '</p>';
  } else {
    h += '<p class="wait-note">' + (room.gameKey ? '방장이 게임을 시작하길 기다리는 중…' : '방장이 게임을 고르길 기다리는 중…') + '</p>';
  }
  h += '</section>';
  return h;
}

function lobbySetupHtml(room, host) {
  var st = room.setup || {}, key = room.gameKey, n = room.players.length;
  var dis = host ? '' : ' disabled';
  var h = '<section class="panel"><div class="panel-head"><h3>세팅' + (host ? '' : ' (방장 전용)') + '</h3><span class="sub">' + GAME_INFO[key].name + '</span></div>';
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
    h += '<p class="small-note">세팅 요약: ' + n + '명 · 라이어 ' + st.liarCount + '명 · 주제 ' + tname + ' · ' + (st.timerSec / 60) + '분' + (st.foolMode ? ' · 바보 모드' : '') + '</p>';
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
    var plan = BH.Citadel.makePlan(n, { fillBots: st.fillBots, extension: st.extension });
    h += '<div class="setup-row"><span class="small-note">목표 구역</span>' +
      [6, 7, 8].map(function (t) { return '<button class="chip' + (st.target === t ? ' on' : '') + '" data-act="cTarget" data-v="' + t + '"' + dis + '>' + t + '채' + (t === 6 ? ' (빠른)' : t === 8 ? ' (여유)' : ' (기본)') + '</button>'; }).join('') + '</div>';
    if (n < 4) h += '<label class="switch" style="margin-bottom:8px"><input type="checkbox" data-chg="cFillBots" ' + (st.fillBots ? 'checked' : '') + dis + '> 🤖 AI 봇 자동 합류 → 4인전 정식 세팅 (앞면 2/뒷면 1 제외)</label>';
    if (n === 8) h += '<label class="switch" style="margin-bottom:8px"><input type="checkbox" data-chg="cExt" ' + (st.extension ? 'checked' : '') + dis + '> ✨ 확장 역할(9 연금술사 · 10 귀족) 포함</label>';
    h += '<p class="small-note">세팅 요약: ' + plan.n + '인전' + (plan.botsAdded ? ' (' + n + '인 + 🤖 봇 ' + plan.botsAdded + '명)' : '') + ' · ' + (plan.mode === 'draft' ? (plan.useExt ? '확장 10역할' : '기본 8역할') + ' 드래프트(앞면 ' + plan.faceUp + '/뒷면 ' + plan.faceDown + ' 제외)' : '간소 규칙 — 역할 1장씩 무작위 배정') + ' · 목표 ' + st.target + '채</p>';
  } else if (key === 'yacht') {
    h += '<p class="small-note">세팅 요약: ' + n + '명 순차 진행 · 5주사위 × 최대 3굴림 · 12라운드 · 상단 63점↑ 보너스 +35</p>';
  } else if (key === 'gems') {
    var tk = BH.Gems.tokenCountFor(n);
    h += '<p class="small-note">세팅 요약: ' + n + '인 · 보석 색당 ' + tk + '개 · 황금 5 · 귀족 ' + (n + 1) + '장 · 15점 도달 라운드 종료</p>';
  } else if (key === 'gomoku' || key === 'othello') {
    h += '<p class="small-note">세팅 요약: ' + n + '인 대전 (흑 ' + esc(room.players[0] ? room.players[0].name : 'P1') + ' vs 백 ' + esc(room.players[1] ? room.players[1].name : 'P2') + ') · ' + (key === 'gomoku' ? '15×15 · 5목 · 무르기 1회' : '8×8 · 합법수 힌트') + '</p>';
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
  var h = '<div class="gv-head"><div class="gv-title">' + info.emoji + ' ' + info.name + ' <span class="room-mini">방 ' + esc(room.code) + '</span></div>' +
    (host ? '<button class="btn ghost sm" data-act="restartAsk">새 게임</button>' : '') + '</div>';
  if (App.ui.confirmRestart && host) {
    h += '<div class="confirm-bar"><span>지금 판을 끝내고 모두 대기실로 돌아갈까요?</span><span class="row"><button class="btn sm amber" data-act="restartYes">대기실로</button><button class="btn sm" data-act="restartNo">취소</button></span></div>';
  }
  var views = { gomoku: viewGomoku, othello: viewOthello, yacht: viewYacht, gems: viewGems, liar: viewLiar, werewolf: viewWerewolf, citadel: viewCitadel };
  h += views[gk](room, ps, seat);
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
  h += '<div class="turn-bar"><span class="stone-dot"></span><span class="grow">' + status + '</span><span class="sub">무르기 ' + s.undoLeft + '회</span></div>';

  var svg = '<svg viewBox="-0.7 -0.7 16.4 16.4" role="img" aria-label="오목 판">';
  svg += '<defs><radialGradient id="gb" cx="35%" cy="30%" r="75%"><stop offset="0%" stop-color="#6d6d6d"/><stop offset="100%" stop-color="#050505"/></radialGradient>' +
    '<radialGradient id="gw" cx="35%" cy="30%" r="75%"><stop offset="0%" stop-color="#ffffff"/><stop offset="100%" stop-color="#c9c1ae"/></radialGradient></defs>';
  for (var i = 0; i < 15; i++) {
    svg += '<line x1="0" y1="' + i + '" x2="14" y2="' + i + '" stroke="#5a3a1a" stroke-width="0.045"/>';
    svg += '<line x1="' + i + '" y1="0" x2="' + i + '" y2="14" stroke="#5a3a1a" stroke-width="0.045"/>';
  }
  [[3, 3], [3, 11], [11, 3], [11, 11], [7, 7]].forEach(function (p) { svg += '<circle cx="' + p[1] + '" cy="' + p[0] + '" r="0.13" fill="#5a3a1a"/>'; });
  var winSet = {};
  (s.winLine || []).forEach(function (rc) { winSet[rc[0] * 15 + rc[1]] = 1; });
  var last = s.last;
  for (var r = 0; r < 15; r++) {
    for (var c = 0; c < 15; c++) {
      var v = s.board[r * 15 + c];
      if (v) {
        svg += '<circle cx="' + c + '" cy="' + r + '" r="0.42" fill="url(#' + (v === 1 ? 'gb' : 'gw') + ')"' + (winSet[r * 15 + c] ? ' stroke="#F2B544" stroke-width="0.09"' : '') + '/>';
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
  var hint = App.ui.othHint;
  var flipSet = {};
  (s.lastFlips || []).forEach(function (i) { flipSet[i] = 1; });
  var h = pillsHtml(room, s.over ? -1 : s.turn - 1);
  var status;
  if (s.over) status = s.winner ? '🏆 ' + esc(nm(s.winner)) + ' 승리! (' + ct[1] + ' : ' + ct[2] + ')' : '무승부! (' + ct[1] + ' : ' + ct[2] + ')';
  else if (myTurn) status = '👉 내 차례 (' + esc(nm(mySide)) + ')';
  else status = '차례: ' + esc(nm(s.turn)) + (room.seatBots[s.turn - 1] ? ' 🤖 생각 중…' : '');
  h += '<div class="turn-bar"><span class="oth-count"><span class="mini-stone b"></span>' + ct[1] + '</span>' +
    '<span class="oth-count"><span class="mini-stone w"></span>' + ct[2] + '</span>' +
    '<span class="grow">' + status + '</span>' +
    '<button class="chip' + (hint ? ' on' : '') + '" data-act="othHint">힌트 ' + (hint ? 'ON' : 'OFF') + '</button></div>';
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
  var tot = s.scores.map(function (sc) { return BH.Yacht.totals(sc); });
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
  var t = BH.Yacht.totals(sc);
  h += '<div class="panel"><div class="panel-head"><h3>' + (s.over ? '최종 점수' : esc(names[cur]) + ' 점수표') + '</h3><span class="sub">상단 ' + t.upper + ' · 하단 ' + t.lower + ' · 합계 ' + t.total + '</span></div><div class="yacht-table">';
  for (var i = 0; i < 12; i++) {
    if (i === 6) h += '<div class="ybonus"><span>상단 보너스 (63점↑)</span><span class="' + (t.bonus ? 'on' : '') + '">' + (t.bonus ? '+35 달성! 🎉' : ((63 - t.upper) > 0 ? (63 - t.upper) + '점 남음' : '0점')) + '</span></div>';
    var cat = BH.Yacht.CATS[i], filled = sc[i] !== null;
    var preview = (!filled && s.rollsUsed > 0) ? BH.Yacht.scoreCat(s.dice, cat.id) : null;
    var canPick = myTurn && !filled && s.rollsUsed > 0;
    h += '<button class="ycell ' + (filled ? 'filled' : 'open') + '" data-act="yScore" data-cat="' + cat.id + '"' + (canPick ? '' : ' disabled') + '>' +
      '<span class="yl"><span class="yname">' + cat.name + '</span><span class="yval' + (preview != null ? ' pre' : '') + '">' + (filled ? sc[i] : (preview != null ? '→ ' + preview : '–')) + '</span></span>' +
      '<span class="yhint">' + cat.hint + '</span></button>';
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

/* =====================================================================
   EVENTS
   ===================================================================== */
function onClick(e) {
  var el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  var actName = el.getAttribute('data-act');
  var room = App.room, me = App.me;
  var seat = App.mySeat();
  var host = room && me && BH_ROOM.isHost(room, me.id);

  /* ---- home / join ---- */
  if (actName === 'home') { goHome(); return; }
  if (actName === 'createRoom') { createFlow(); return; }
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
  if (!room || !me || !App.joined) return;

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
    if (k === 'liarCount') patch.liarCount = +v;
    else if (k === 'timerSec') patch.timerSec = +v;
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
    lobbyMut(function (rm) { return BH_ROOM.startGame(rm, me.id); });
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
}

function onInput(e) {
  var el = e.target.closest('[data-chg]');
  if (!el) return;
  var chg = el.getAttribute('data-chg');
  if (chg === 'homeName' || chg === 'joinName') { App.enter.name = el.value.slice(0, 12); LS.set('bgh.online.name', App.enter.name); return; }
  if (chg === 'homeCode') {
    var v = BH_ROOM.normCode(el.value);
    if (el.value !== v) el.value = v;
    App.enter.code = v; return;
  }
  if (chg === 'guess') { App.ui.guess = el.value; return; }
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
    if (App.enter.code) {
      enterRoomFlow(App.enter.code);
    } else {
      render();
    }
  });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
