/* =====================================================================
   PROTOCOL — online room vocabulary built on top of engine.js (BH).
   Pure functions (no DOM, no storage): create/join/leave/ready/bots/
   game select/start + applyAction(room, actorId, action) with turn &
   role authorization, and nextBotStep(room) for the host bot driver.
   Works in the browser (window.BH_ROOM) and in Node (module.exports).
   ===================================================================== */
(function (root) {
  'use strict';

  var MAX_PLAYERS = 10;
  var CODE_ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
  var GAMES = {
    gomoku:   { name: '오목',        min: 2, max: 2,  bots: true,  botTarget: 2 },
    othello:  { name: '오셀로',      min: 2, max: 2,  bots: true,  botTarget: 2 },
    yacht:    { name: '야추 주사위', min: 1, max: 10, bots: true,  botTarget: 2 },
    gems:     { name: '보석 상인',   min: 2, max: 4,  bots: true,  botTarget: 4 },
    liar:     { name: '라이어 게임', min: 3, max: 10, bots: false, botTarget: 0 },
    werewolf: { name: '한밤의 늑대', min: 3, max: 10, bots: false, botTarget: 0 },
    citadel:  { name: '성채의 도시', min: 1, max: 10, bots: true,  botTarget: 4 },
    spyfall:  { name: '스파이폴',    min: 3, max: 10, bots: false, botTarget: 0 },
    liarbar:  { name: '거짓말 주점', min: 1, max: 10, bots: true,  botTarget: 4 },
    court:    { name: '궁정 음모',   min: 1, max: 6,  bots: true,  botTarget: 4 },
    letter:   { name: '비밀 편지',   min: 1, max: 6,  bots: true,  botTarget: 4 },
    sixline:  { name: '숫자 6줄',    min: 1, max: 10, bots: true,  botTarget: 4 },
    muffin:   { name: '컵케이크 타임!', min: 1, max: 10, bots: true, botTarget: 4 },
    roach:    { name: '벌레 포커',   min: 1, max: 6,  bots: true,  botTarget: 4 },
    uno:      { name: '컬러 원카드', min: 1, max: 10, bots: true,  botTarget: 4 },
    casino:   { name: '카지노 다이스', min: 1, max: 6, bots: true, botTarget: 4 },
    code:     { name: '비밀 코드',   min: 1, max: 4,  bots: true,  botTarget: 4 },
    chess:    { name: '체스',        min: 1, max: 2,  bots: true,  botTarget: 2 },
    worldtrip: { name: '세계일주 보드', min: 1, max: 4, bots: true, botTarget: 4 },
    tilemeld: { name: '타일 멜드',   min: 1, max: 4,  bots: true,  botTarget: 4 },
    sheriff:  { name: '황야의 보안관', min: 1, max: 7, bots: true,  botTarget: 5 },
    topten:   { name: '탑텐 TV', min: 2, max: 10, bots: false, botTarget: 0 },
    adultpack:{ name: '어른들의 진실 질문', min: 2, max: 10, bots: false, botTarget: 0 },
    dictator: { name: '비밀 의회', min: 5, max: 10, bots: true,  botTarget: 5 },
    sheriffbag:{ name: '국경 검문소', min: 3, max: 6, bots: true,  botTarget: 4 },
    boomcat:  { name: '폭탄냥이', min: 2, max: 6, bots: true,  botTarget: 4 },
    robo77:   { name: '숫자 77', min: 1, max: 8, bots: true,  botTarget: 4 },
    janggi:   { name: '장기', min: 2, max: 2, bots: true,  botTarget: 2 },
    baduk:    { name: '바둑', min: 2, max: 2, bots: true,  botTarget: 2 },
    shogi:    { name: '쇼기', min: 2, max: 2, bots: true,  botTarget: 2 },
    skull:    { name: '스컬', min: 3, max: 6, bots: true,  botTarget: 4 },
    nothanks: { name: '노 땡스!', min: 3, max: 7, bots: true, botTarget: 4 },
    holdem:   { name: '텍사스 홀덤', min: 2, max: 8, bots: true, botTarget: 4 },
    avalon:   { name: '아발론', min: 5, max: 10, bots: true, botTarget: 5 },
    mafia:    { name: '마피아', min: 4, max: 10, bots: true, botTarget: 5 },
    insider:  { name: '인사이더 게임', min: 4, max: 8, bots: false, botTarget: 0 },
    themind:  { name: '더 마인드', min: 2, max: 4, bots: false, botTarget: 0 },
    wordpack: { name: '한국어 말놀이 통합팩', min: 1, max: 10, bots: true, botTarget: 4 }
  };
  /* 독립 플러그인(BH_PLUGINS) 게임을 GAMES 레지스트리에 동적으로 합친다 (games9~25 + 향후 추가분 자동) */
  if (root.BH_PLUGIN_ADAPTER && typeof root.BH_PLUGIN_ADAPTER.extendProtocolGames === 'function') {
    root.BH_PLUGIN_ADAPTER.extendProtocolGames(GAMES);
  }
  var GAME_KEYS = Object.keys(GAMES);

  function E() { return root.BH; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function fail(error) { return { ok: false, error: error }; }
  function ok(extra) { var o = { ok: true }; if (extra) for (var k in extra) o[k] = extra[k]; return o; }
  function nowMs(opts) { return (opts && opts.now) || Date.now(); }

  /* ---------------- ids & codes ---------------- */
  function rndStr(n, alphabet, rnd) {
    var r = rnd || Math.random, out = '';
    for (var i = 0; i < n; i++) out += alphabet.charAt(Math.floor(r() * alphabet.length));
    return out;
  }
  function genCode(rnd, len) {
    return rndStr(len || 4, CODE_ALPHA, rnd);
  }
  function normCode(code) {
    return String(code == null ? '' : code).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  }
  function validCode(code) {
    if (!/^[A-Z2-9]{4,6}$/.test(code)) return false;
    for (var i = 0; i < code.length; i++) if (CODE_ALPHA.indexOf(code.charAt(i)) < 0) return false;
    return true;
  }
  function newId(prefix, rnd) {
    return (prefix || 'p') + '_' + Date.now().toString(36) + rndStr(5, 'abcdefghijklmnopqrstuvwxyz0123456789', rnd);
  }
  function newToken(rnd) {
    return 'tk_' + rndStr(22, 'abcdefghijklmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789', rnd);
  }
  function cleanName(name) {
    return String(name == null ? '' : name).replace(/\s+/g, ' ').trim().slice(0, 12);
  }

  /* ---------------- lookup ---------------- */
  function idxOf(room, playerId) {
    for (var i = 0; i < room.players.length; i++) if (room.players[i].id === playerId) return i;
    return -1;
  }
  function playerOf(room, playerId) {
    var i = idxOf(room, playerId);
    return i >= 0 ? room.players[i] : null;
  }
  function findByToken(room, token) {
    if (!room || !token) return null;
    for (var i = 0; i < room.players.length; i++) {
      var p = room.players[i];
      if (!p.bot && p.token && p.token === token) return p;
    }
    return null;
  }
  function isHost(room, playerId) { return !!room && room.hostId === playerId; }

  /* ---------------- defaults ---------------- */
  /* 게임별 기본 모드 — BH_MODES(modes.js)가 있으면 그 값을, 없으면 동일 표를 사용 */
  var MODE_DEFAULTS = {
    gomoku: 'speed', othello: 'speed', yacht: 'speed', gems: 'speed',
    liar: 'speed', werewolf: 'speed', citadel: 'speed', spyfall: 'speed',
    uno: 'speed', worldtrip: 'speed',
    liarbar: 'classic', court: 'classic', letter: 'classic', sixline: 'classic',
    muffin: 'classic', roach: 'classic', casino: 'classic', code: 'classic',
    chess: 'classic', tilemeld: 'classic', sheriff: 'classic',
    topten: 'speed', adultpack: 'speed', dictator: 'speed',
    sheriffbag: 'speed', boomcat: 'speed', robo77: 'speed',
    janggi: 'speed', baduk: 'speed', shogi: 'speed', skull: 'speed', nothanks: 'speed',
    holdem: 'speed', avalon: 'speed', mafia: 'speed', insider: 'speed', themind: 'speed', wordpack: 'speed'
  };
  if (root.BH_PLUGIN_ADAPTER) {
    var _PM = root.BH_PLUGIN_ADAPTER.modeDefaults();
    for (var _pmk in _PM) { if (Object.prototype.hasOwnProperty.call(_PM, _pmk) && !MODE_DEFAULTS[_pmk]) MODE_DEFAULTS[_pmk] = _PM[_pmk]; }
  }
  function defaultModeFor(gameKey) {
    if (root.BH_MODES && root.BH_MODES.defaultMode) return root.BH_MODES.defaultMode(gameKey);
    return MODE_DEFAULTS[gameKey] || 'speed';
  }
  function defaultSetup(gameKey, n) {
    var B = E();
    var gm = defaultModeFor(gameKey);
    if (gameKey === 'liar') {
      return { liarCount: B.Liar.liarCountFor(Math.max(3, n)), foolMode: false, topic: 'random', timerSec: 180, gameMode: gm };
    }
    if (gameKey === 'werewolf') {
      return { counts: B.Werewolf.recommendRoles(Math.max(3, Math.min(10, n))), timerSec: 300, gameMode: gm };
    }
    if (gameKey === 'citadel') {
      var fill = n < 4;
      return { fillBots: fill, extension: false, target: B.Citadel.defaultTarget(n, { fillBots: fill }), gameMode: gm };
    }
    if (gameKey === 'spyfall') {
      return { spyCount: 1, timerSec: 300, gameMode: gm };
    }
    if (gameKey === 'letter') {
      return { goal: 3, gameMode: gm };
    }
    if (gameKey === 'uno') {
      return { stacking: true, gameMode: gm };
    }
    if (gameKey === 'code') {
      return { joker: false, gameMode: gm };
    }
    if (gameKey === 'worldtrip') {
      return { maxRounds: 15, gameMode: gm };
    }
    if (gameKey === 'adultpack') {
      return { spice: 'mild', mini: 'balance', cat: '', gameMode: gm };
    }
    if (gameKey === 'baduk') {
      return { boardSize: 13, gameMode: gm };
    }
    if (gameKey === 'wordpack') {
      return { subMode: 'random', gameMode: gm };
    }
    return { gameMode: gm };
  }
  // keep auto-sized setup fields in step with the roster while in the lobby
  function syncSetup(room) {
    var n = room.players.length;
    if (!room.gameKey) return;
    if (room.gameKey === 'liar') {
      room.setup.liarCount = E().Liar.liarCountFor(Math.max(3, n));
      if (n < 7) room.setup.liarCount = 1;
    } else if (room.gameKey === 'werewolf') {
      room.setup.counts = E().Werewolf.recommendRoles(Math.max(3, Math.min(10, Math.max(3, n))));
    } else if (room.gameKey === 'spyfall') {
      if (n < 7) room.setup.spyCount = 1;
      if (room.setup.spyCount !== 1 && room.setup.spyCount !== 2) room.setup.spyCount = 1;
    }
  }
  function touch(room, now) {
    room.rev = (room.rev || 0) + 1;
    room.updatedAt = now || Date.now();
    return room;
  }

  /* ---------------- room creation / membership ---------------- */
  function createRoom(opts) {
    opts = opts || {};
    var now = nowMs(opts);
    var code = normCode(opts.code);
    var name = cleanName(opts.name) || '방장';
    return {
      v: 1, code: code, createdAt: now, updatedAt: now, rev: 0,
      hostId: opts.id, status: 'lobby', gameKey: null, setup: {},
      players: [{ id: opts.id, name: name, token: opts.token, bot: false, ready: false, joinedAt: now }],
      state: null, seatNames: null, seatBots: null, seatCount: 0, lastEvent: null
    };
  }

  function joinRoom(room, opts) {
    opts = opts || {};
    var now = nowMs(opts);
    if (!room) return fail('방을 찾을 수 없어요. 방 코드를 확인해 주세요.');
    // rejoin by device token (works anytime, even mid-game)
    var existing = findByToken(room, opts.token);
    if (existing) {
      var out0 = clone(room);
      var p0 = playerOf(out0, existing.id);
      p0.left = false; p0.lastSeen = now;
      var nm = cleanName(opts.name);
      if (nm) p0.name = nm;
      touch(out0, now);
      return ok({ room: out0, player: { id: p0.id, token: p0.token }, rejoined: true });
    }
    if (room.status !== 'lobby') return fail('이미 게임이 시작된 방이에요. 방장이 새 게임을 열면 들어올 수 있어요.');
    if (room.players.length >= MAX_PLAYERS) return fail('방이 가득 찼어요 (최대 ' + MAX_PLAYERS + '명).');
    var name = cleanName(opts.name);
    if (!name) return fail('닉네임을 입력해 주세요.');
    var out = clone(room);
    out.players.push({ id: opts.id, name: name, token: opts.token, bot: false, ready: false, joinedAt: now });
    if (out.gameKey && GAMES[out.gameKey]) {
      // keep the roster inside the chosen game's cap by trimming trailing bots
      var g = GAMES[out.gameKey];
      while (out.players.length > g.max) {
        var bi = -1;
        for (var i = out.players.length - 1; i >= 1; i--) if (out.players[i].bot) { bi = i; break; }
        if (bi < 0) break;
        out.players.splice(bi, 1);
      }
    }
    syncSetup(out);
    touch(out, now);
    return ok({ room: out, player: { id: opts.id, token: opts.token }, rejoined: false });
  }

  function leaveRoom(room, playerId, opts) {
    var i = idxOf(room, playerId);
    if (i < 0) return ok({ room: room });
    var now = nowMs(opts);
    var out = clone(room);
    if (out.status === 'lobby') {
      out.players.splice(i, 1);
      var humans = out.players.filter(function (p) { return !p.bot; });
      if (!humans.length) return ok({ remove: true });
      if (out.hostId === playerId) out.hostId = humans[0].id;
      syncSetup(out);
    } else {
      out.players[i].left = true; out.players[i].ready = false;
      var active = out.players.filter(function (p) { return !p.bot && !p.left; });
      if (!active.length) return ok({ remove: true });
      if (out.hostId === playerId) out.hostId = active[0].id;
    }
    touch(out, now);
    return ok({ room: out });
  }

  function setReady(room, playerId, ready, opts) {
    if (room.status !== 'lobby') return fail('대기실에서만 준비를 바꿀 수 있어요.');
    var p = playerOf(room, playerId);
    if (!p) return fail('플레이어를 찾을 수 없어요.');
    if (p.bot) return fail('봇은 자동으로 준비돼요.');
    var out = clone(room);
    playerOf(out, playerId).ready = !!ready;
    touch(out, nowMs(opts));
    return ok({ room: out });
  }

  /* ---------------- lobby: bots & game selection ---------------- */
  function addOneBot(out, now) {
    var count = out.players.filter(function (p) { return p.bot; }).length + 1;
    out.players.push({ id: newId('bot'), name: '🤖 봇 ' + count, token: null, bot: true, ready: true, joinedAt: now });
  }
  function addBot(room, playerId, opts) {
    if (room.status !== 'lobby') return fail('대기실에서만 봇을 넣을 수 있어요.');
    if (!isHost(room, playerId)) return fail('방장만 봇을 넣을 수 있어요.');
    if (room.players.length >= MAX_PLAYERS) return fail('이미 정원(10명)이에요.');
    if (room.gameKey) {
      var g = GAMES[room.gameKey];
      if (!g.bots) return fail(g.name + '은(는) AI 봇과 할 수 없어요.');
      if (room.players.length >= g.max) return fail(g.name + '은(는) 최대 ' + g.max + '명까지예요.');
    }
    var out = clone(room);
    addOneBot(out, nowMs(opts));
    syncSetup(out);
    touch(out, nowMs(opts));
    return ok({ room: out });
  }
  function fillBots(room, playerId, opts) {
    if (room.status !== 'lobby') return fail('대기실에서만 봇을 채울 수 있어요.');
    if (!isHost(room, playerId)) return fail('방장만 봇을 채울 수 있어요.');
    if (!room.gameKey) return fail('게임을 먼저 골라 주세요.');
    var g = GAMES[room.gameKey];
    if (!g.bots) return fail(g.name + '은(는) AI 봇이 없어요.');
    var target = Math.min(g.max, g.botTarget);
    var add = room.players.length < target ? target - room.players.length : (room.players.length < g.max ? 1 : 0);
    if (add <= 0) return fail('이미 정원이에요.');
    var out = clone(room), now = nowMs(opts);
    for (var i = 0; i < add && out.players.length < g.max; i++) addOneBot(out, now);
    syncSetup(out);
    touch(out, now);
    return ok({ room: out, added: add });
  }
  function removeBot(room, playerId, botId, opts) {
    if (room.status !== 'lobby') return fail('대기실에서만 봇을 뺄 수 있어요.');
    if (!isHost(room, playerId)) return fail('방장만 봇을 뺄 수 있어요.');
    var i = idxOf(room, botId);
    if (i < 0 || !room.players[i].bot) return fail('봇을 찾을 수 없어요.');
    var out = clone(room);
    out.players.splice(i, 1);
    syncSetup(out);
    touch(out, nowMs(opts));
    return ok({ room: out });
  }
  function setGame(room, playerId, gameKey, opts) {
    if (room.status !== 'lobby') return fail('대기실에서만 게임을 바꿀 수 있어요.');
    if (!isHost(room, playerId)) return fail('방장만 게임을 고를 수 있어요.');
    if (!GAMES[gameKey]) return fail('없는 게임이에요.');
    var g = GAMES[gameKey];
    var out = clone(room);
    while (out.players.length > g.max) {
      var bi = -1;
      for (var i = out.players.length - 1; i >= 1; i--) if (out.players[i].bot) { bi = i; break; }
      if (bi < 0) break;
      out.players.splice(bi, 1);
    }
    if (out.players.length > g.max) return fail(g.name + '은(는) 최대 ' + g.max + '명까지예요. 인원을 줄여 주세요.');
    out.gameKey = gameKey;
    out.setup = defaultSetup(gameKey, out.players.length);
    syncSetup(out);
    touch(out, nowMs(opts));
    return ok({ room: out });
  }
  function updateSetup(room, playerId, patch, opts) {
    if (room.status !== 'lobby') return fail('대기실에서만 세팅을 바꿀 수 있어요.');
    if (!isHost(room, playerId)) return fail('방장만 세팅을 바꿀 수 있어요.');
    if (!room.gameKey) return fail('게임을 먼저 골라 주세요.');
    var B = E(), out = clone(room), st = out.setup || {}, key = out.gameKey;
    patch = patch || {};
    /* ⚡ 스피드전 / 👑 클래식 모드 전환 (+ 모드에 맞는 세팅 기본값 동기화) */
    if (patch.gameMode != null) {
      if (patch.gameMode !== 'speed' && patch.gameMode !== 'classic') return fail('모드는 speed 또는 classic 이에요.');
      st.gameMode = patch.gameMode;
      var gm = st.gameMode, pn = out.players.length;
      if (key === 'werewolf') {
        if (patch.counts == null) {
          st.counts = gm === 'classic' && B.Werewolf.classicRoles
            ? B.Werewolf.classicRoles(Math.max(3, Math.min(10, pn)))
            : B.Werewolf.recommendRoles(Math.max(3, Math.min(10, pn)));
        }
      } else if (key === 'spyfall') {
        if (patch.timerSec == null) st.timerSec = gm === 'classic' ? 480 : 300;
        if (patch.spyCount == null) st.spyCount = (gm === 'classic' && pn >= 7) ? 2 : 1;
      } else if (key === 'citadel') {
        if (patch.target == null) st.target = gm === 'classic' ? 8 : B.Citadel.defaultTarget(pn, { fillBots: st.fillBots });
        if (patch.extension == null) st.extension = gm === 'classic';
      } else if (key === 'liar') {
        if (patch.timerSec == null) st.timerSec = gm === 'classic' ? 300 : 180;
      } else if (key === 'letter') {
        if (patch.goal == null) st.goal = gm === 'classic' ? 3 : 2;
      } else if (key === 'uno') {
        if (patch.stacking == null) st.stacking = gm !== 'classic';
      }
    }
    if (key === 'liar') {
      if (patch.liarCount != null) {
        var lc = Number(patch.liarCount);
        if (lc !== 1 && lc !== 2) return fail('라이어는 1명 또는 2명이에요.');
        if (lc === 2 && out.players.length < 7) return fail('라이어 2명은 7인 이상부터 가능해요.');
        st.liarCount = lc;
      }
      if (patch.foolMode != null) st.foolMode = !!patch.foolMode;
      if (patch.topic != null) {
        var good = patch.topic === 'random' || B.Liar.PACKS.some(function (p) { return p.id === patch.topic; });
        if (!good) return fail('없는 주제팩이에요.');
        st.topic = patch.topic;
      }
      if (patch.timerSec != null) {
        var ts = Number(patch.timerSec);
        if ([120, 180, 300].indexOf(ts) < 0) return fail('타이머는 2·3·5분 중에 고를 수 있어요.');
        st.timerSec = ts;
      }
    } else if (key === 'werewolf') {
      if (patch.counts != null) {
        if (typeof patch.counts !== 'object') return fail('역할 구성이 잘못됐어요.');
        var counts = {};
        var total = 0;
        for (var k in B.Werewolf.ROLES) {
          var v = Math.max(0, Math.min(12, parseInt(patch.counts[k], 10) || 0));
          counts[k] = v; total += v;
        }
        if (total > 20) return fail('카드가 너무 많아요.');
        st.counts = counts;
      }
      if (patch.timerSec != null) {
        var ts2 = Number(patch.timerSec);
        if ([180, 300].indexOf(ts2) < 0) return fail('타이머는 3·5분 중에 고를 수 있어요.');
        st.timerSec = ts2;
      }
    } else if (key === 'citadel') {
      if (patch.target != null) {
        var t = Number(patch.target);
        if ([6, 7, 8].indexOf(t) < 0) return fail('목표 구역은 6·7·8채 중에 고를 수 있어요.');
        st.target = t;
      }
      if (patch.extension != null) st.extension = !!patch.extension;
      if (patch.fillBots != null) {
        st.fillBots = !!patch.fillBots;
        if (patch.target == null) st.target = B.Citadel.defaultTarget(out.players.length, { fillBots: st.fillBots });
      }
    } else if (key === 'spyfall') {
      if (patch.spyCount != null) {
        var sc = Number(patch.spyCount);
        if (sc !== 1 && sc !== 2) return fail('스파이는 1명 또는 2명이에요.');
        if (sc === 2 && out.players.length < 7) return fail('스파이 2명은 7인 이상부터 가능해요.');
        st.spyCount = sc;
      }
      if (patch.timerSec != null) {
        var ts3 = Number(patch.timerSec);
        if ([180, 300, 480].indexOf(ts3) < 0) return fail('타이머는 3·5·8분 중에 고를 수 있어요.');
        st.timerSec = ts3;
      }
    } else if (key === 'letter') {
      if (patch.goal != null) {
        var gl = Number(patch.goal);
        if ([2, 3, 5].indexOf(gl) < 0) return fail('목표 승수는 2·3·5승 중에 고를 수 있어요.');
        st.goal = gl;
      }
    } else if (key === 'uno') {
      if (patch.stacking != null) st.stacking = !!patch.stacking;
    } else if (key === 'code') {
      if (patch.joker != null) st.joker = !!patch.joker;
    } else if (key === 'worldtrip') {
      if (patch.maxRounds != null) {
        var wr = Number(patch.maxRounds);
        if ([12, 15, 20].indexOf(wr) < 0) return fail('라운드는 12·15·20라운드 중에 고를 수 있어요.');
        st.maxRounds = wr;
      }
    } else if (key === 'adultpack') {
      if (patch.spice != null) {
        if (patch.spice !== 'mild' && patch.spice !== 'spicy') return fail('수위는 순한맛/매운맛 중에 골라 주세요.');
        st.spice = patch.spice;
      }
      if (patch.mini != null) {
        if (['balance', 'finger', 'who', 'truth'].indexOf(patch.mini) < 0) return fail('없는 미니게임이에요.');
        st.mini = patch.mini;
      }
      if (patch.cat != null) {
        var vc = String(patch.cat);
        if (vc === 'none') vc = '';
        var okCat = vc === '' || (B.AdultPack.CATS && B.AdultPack.CATS.some(function (c) { return c.id === vc; }));
        if (!okCat) return fail('없는 카테고리예요.');
        st.cat = vc;
      }
    } else if (key === 'baduk') {
      if (patch.boardSize != null) {
        var bs = Number(patch.boardSize);
        if (bs !== 13 && bs !== 19) return fail('클래식 판은 13×13 또는 19×19만 고를 수 있어요.');
        st.boardSize = bs;
      }
    } else if (key === 'wordpack') {
      if (patch.subMode != null) {
        var sm = String(patch.subMode);
        var validSm = sm === 'random' || (root.BH_GAMES8_WORD && root.BH_GAMES8_WORD.SUBIDS && root.BH_GAMES8_WORD.SUBIDS.indexOf(sm) >= 0);
        if (!validSm) return fail('없는 말놀이 모드예요.');
        st.subMode = sm;
      }
    }
    out.setup = st;
    touch(out, nowMs(opts));
    return ok({ room: out });
  }

  /* ---------------- start game ---------------- */
  function startGame(room, actorId, rng) {
    var B = E();
    if (room.status !== 'lobby') return fail('이미 게임이 진행 중이에요.');
    if (!isHost(room, actorId)) return fail('방장만 게임을 시작할 수 있어요.');
    var key = room.gameKey;
    if (!key || !GAMES[key]) return fail('방장이 게임을 먼저 골라 주세요.');
    var g = GAMES[key], ps = room.players;
    if (ps.length < g.min) return fail(g.name + '은(는) 최소 ' + g.min + '명이 필요해요. AI 봇을 채워 보세요.');
    if (ps.length > g.max) return fail(g.name + '은(는) 최대 ' + g.max + '명까지예요. (현재 ' + ps.length + '명)');
    if (ps.some(function (p) { return !p.bot && p.id !== room.hostId && !p.ready; })) return fail('아직 준비 완료하지 않은 참가자가 있어요.');
    var names = ps.map(function (p, i) { return cleanName(p.name) || ('플레이어' + (i + 1)); });
    var bots = ps.map(function (p) { return !!p.bot; });
    var st = null, r = rng || Math.random, setup = room.setup || {};
    var gameMode = (setup.gameMode === 'speed' || setup.gameMode === 'classic') ? setup.gameMode : defaultModeFor(key);
    try {
      if (key === 'gomoku') st = B.Gomoku.createState({ players: ps.length, gameMode: gameMode });
      else if (key === 'othello') st = B.Othello.createState({ players: ps.length, gameMode: gameMode });
      else if (key === 'yacht') st = B.Yacht.createState({ players: ps.length, names: names, gameMode: gameMode });
      else if (key === 'gems') st = B.Gems.createState({ players: ps.length, names: names, bots: bots.slice(), rng: r, gameMode: gameMode });
      else if (key === 'liar') {
        st = B.Liar.createState({
          players: ps.length, names: names, liarCount: setup.liarCount,
          foolMode: !!setup.foolMode, topic: setup.topic || 'random',
          timerSec: setup.timerSec || (gameMode === 'classic' ? 300 : 180), gameMode: gameMode
        }, r);
      } else if (key === 'werewolf') {
        var counts = setup.counts ? clone(setup.counts) : (gameMode === 'classic' && B.Werewolf.classicRoles ? B.Werewolf.classicRoles(ps.length) : B.Werewolf.recommendRoles(ps.length));
        var verr = B.Werewolf.validateCounts(ps.length, counts);
        if (verr) return fail('역할 구성이 인원과 맞지 않아요 — ' + verr);
        st = B.Werewolf.createState({ players: ps.length, names: names, counts: counts, timerSec: setup.timerSec || 300, gameMode: gameMode }, r);
      } else if (key === 'citadel') {
        st = B.Citadel.createState({
          players: ps.length, names: names, fillBots: setup.fillBots !== false,
          extension: gameMode === 'classic' ? true : !!setup.extension, target: setup.target || (gameMode === 'classic' ? 8 : 7), gameMode: gameMode
        }, r);
      } else if (key === 'spyfall') {
        st = B.Spyfall.createState({ players: ps.length, names: names, spyCount: setup.spyCount || 1, timerSec: setup.timerSec || (gameMode === 'classic' ? 480 : 300), gameMode: gameMode }, r);
      } else if (key === 'liarbar') {
        st = B.LiarBar.createState({ players: ps.length, names: names, gameMode: gameMode }, r);
      } else if (key === 'court') {
        st = B.Court.createState({ players: ps.length, names: names, gameMode: gameMode }, r);
      } else if (key === 'letter') {
        st = B.Letter.createState({ players: ps.length, names: names, goal: setup.goal || (gameMode === 'classic' ? 3 : 2), gameMode: gameMode }, r);
      } else if (key === 'sixline') {
        st = B.Sixline.createState({ players: ps.length, names: names, gameMode: gameMode }, r);
      } else if (key === 'muffin') {
        st = B.Muffin.createState({ players: ps.length, names: names, gameMode: gameMode }, r);
      } else if (key === 'roach') {
        st = B.Roach.createState({ players: ps.length, names: names, gameMode: gameMode }, r);
      } else if (key === 'uno') {
        st = B.Uno.createState({ players: ps.length, names: names, stacking: gameMode === 'classic' ? false : setup.stacking !== false, gameMode: gameMode }, r);
      } else if (key === 'casino') {
        st = B.Casino.createState({ players: ps.length, names: names, gameMode: gameMode }, r);
      } else if (key === 'code') {
        st = B.Code.createState({ players: ps.length, names: names, joker: !!setup.joker, gameMode: gameMode }, r);
      } else if (key === 'chess') {
        st = B.Chess.createState({ players: ps.length, names: names, gameMode: gameMode }, r);
      } else if (key === 'worldtrip') {
        st = B.WorldTrip.createState({ players: ps.length, names: names, maxRounds: setup.maxRounds || 15, gameMode: gameMode }, r);
      } else if (key === 'tilemeld') {
        st = B.TileMeld.createState({ players: ps.length, names: names, gameMode: gameMode }, r);
      } else if (key === 'sheriff') {
        st = B.Sheriff.createState({ players: ps.length, names: names, gameMode: gameMode }, r);
      } else if (key === 'topten') {
        st = B.TopTen.createState({ players: ps.length, names: names, bots: bots.slice(), gameMode: gameMode }, r);
      } else if (key === 'adultpack') {
        st = B.AdultPack.createState({ players: ps.length, names: names, bots: bots.slice(), spice: setup.spice || 'mild', mini: setup.mini || 'balance', cat: setup.cat || '', gameMode: gameMode }, r);
      } else if (key === 'dictator') {
        st = B.Dictator.createState({ players: ps.length, names: names, bots: bots.slice(), gameMode: gameMode }, r);
      } else if (key === 'sheriffbag') {
        st = B.SheriffBag.createState({ players: ps.length, names: names, bots: bots.slice(), gameMode: gameMode }, r);
      } else if (key === 'boomcat') {
        st = B.BoomCat.createState({ players: ps.length, names: names, bots: bots.slice(), gameMode: gameMode }, r);
      } else if (key === 'robo77') {
        st = B.Robo77.createState({ players: ps.length, names: names, bots: bots.slice(), gameMode: gameMode }, r);
      } else if (key === 'janggi') {
        st = B.Janggi.createState({ players: ps.length, names: names, bots: bots.slice(), gameMode: gameMode }, r);
      } else if (key === 'baduk') {
        st = B.Baduk.createState({ players: ps.length, names: names, bots: bots.slice(), gameMode: gameMode, boardSize: setup.boardSize || 13 }, r);
      } else if (key === 'shogi') {
        st = B.Shogi.createState({ players: ps.length, names: names, bots: bots.slice(), gameMode: gameMode }, r);
      } else if (key === 'skull') {
        st = B.Skull.createState({ players: ps.length, names: names, bots: bots.slice(), gameMode: gameMode }, r);
      } else if (key === 'nothanks') {
        st = B.NoThanks.createState({ players: ps.length, names: names, bots: bots.slice(), gameMode: gameMode }, r);
      } else if (root.BH_PLUGIN_ADAPTER && root.BH_PLUGIN_ADAPTER.has(key)) {
        /* 독립 플러그인(BH_PLUGINS) — games9~25 + 향후 추가분 자동 */
        st = root.BH_PLUGIN_ADAPTER.createState(key, {
          names: names, bots: bots.slice(), gameMode: gameMode
        }, r);
      } else if (root.BH_G78 && root.BH_G78.isKey(key)) {
        /* 38종 신작 6종 — games78 어댑터(holdem·avalon·mafia·insider·themind·wordpack) */
        st = root.BH_G78.createState(key, {
          names: names, bots: bots.slice(), gameMode: gameMode,
          subMode: setup.subMode || 'random', rng: r
        });
      }
    } catch (e) {
      return fail('게임 세팅 중 오류: ' + e.message);
    }
    if (!st) return fail('게임을 시작하지 못했어요.');
    var info78 = (root.BH_G78 && root.BH_G78.isKey(key)) ? root.BH_G78.stateInfo(key, st) : null;
    var pinfo = (!info78 && root.BH_PLUGIN_ADAPTER && root.BH_PLUGIN_ADAPTER.has(key)) ? root.BH_PLUGIN_ADAPTER.stateInfo(key, st) : null;
    var seatN = info78 ? info78.n : (pinfo ? pinfo.n : st.n);
    var out = clone(room);
    out.status = 'playing';
    out.state = st;
    if (B.shapeOfState) out.stateShape = B.shapeOfState(st);
    out.seatCount = seatN;
    out.seatNames = info78 ? info78.names.slice() : (pinfo ? pinfo.names.slice() : (st.names ? st.names.slice() : names.slice()));
    var sBots = new Array(seatN).fill(false);
    for (var i = 0; i < seatN; i++) {
      var roomBot = ps[i] ? !!ps[i].bot : false;
      var engBot = info78 ? !!info78.bots[i] : (pinfo ? !!pinfo.bots[i] : ((st.bots && st.bots.length > i) ? !!st.bots[i] : false));
      sBots[i] = roomBot || engBot;
    }
    if (key === 'gems') for (i = 0; i < st.n; i++) sBots[i] = !!st.players[i].bot;
    out.seatBots = sBots;
    out.lastEvent = { t: 'start', by: actorId, at: Date.now() };
    touch(out, Date.now());
    return ok({ room: out });
  }

  /* ---------------- authorization helpers ---------------- */
  function actorSeat(room, state, actorId) {
    if (typeof actorId === 'string' && actorId.indexOf('botseat:') === 0) {
      var s = parseInt(actorId.slice(8), 10);
      return (state && s >= 0 && s < state.n) ? s : -1;
    }
    return idxOf(room, actorId);
  }

  /* ---------------- applyAction ---------------- */
  function applyAction(room, actorId, act, rng) {
    var B = E();
    if (!room) return fail('방이 없어요.');
    if (!act || typeof act.type !== 'string') return fail('잘못된 요청이에요.');
    if (act.type === '__restart') return restartToLobby(room, actorId);
    if (act.type === '__again') return again(room, actorId, rng);
    if (room.status !== 'playing' || !room.state) return fail('게임이 진행 중이 아니에요.');
    var state = room.state, key = room.gameKey;
    if (B.healRoomState) state = B.healRoomState(key, state, room.stateShape);
    else if (B.normalizeGameState && (B.NORMALIZE_KEYS || ['worldtrip', 'tilemeld', 'sheriff']).indexOf(key) >= 0) state = B.normalizeGameState(key, state);
    var seat = actorSeat(room, state, actorId);
    if (seat < 0) return fail('플레이어를 찾을 수 없어요.');
    var synth = typeof actorId === 'string' && actorId.indexOf('botseat:') === 0;
    var seatBot = !!(room.seatBots && room.seatBots[seat]);
    if (synth && !seatBot) return fail('봇 좌석이 아니에요.');
    var ns = null, msg = null, host = isHost(room, actorId);
    var numInt = function (v) { var n = Number(v); return (typeof v !== 'boolean' && v !== null && v !== '' && Number.isInteger(n)) ? n : NaN; };

    /* ---------- 오목 ---------- */
    if (key === 'gomoku') {
      var G = B.Gomoku;
      if (act.type === 'place') {
        if (state.over) return fail('이미 끝난 판이에요.');
        if (state.turn - 1 !== seat) return fail('내 차례가 아니에요.');
        var r = numInt(act.r), c = numInt(act.c);
        var gSize = state.size || G.SIZE;
        if (!(r >= 0 && r < gSize && c >= 0 && c < gSize)) return fail('판 밖이에요.');
        ns = G.dispatch(state, { type: 'place', r: r, c: c });
        if (ns.moves.length === state.moves.length) return fail('이미 돌이 있거나 둘 수 없는 자리예요.');
      } else if (act.type === 'undo') {
        if (state.over) return fail('이미 끝난 판이에요.');
        if (state.undoLeft <= 0 || !state.moves.length) return fail('무르기를 이미 다 썼어요.');
        if (state.moves[state.moves.length - 1].p !== seat + 1) return fail('내가 마지막으로 둔 돌만 무를 수 있어요.');
        ns = G.dispatch(state, { type: 'undo' });
        if (ns.undoLeft === state.undoLeft) return fail('무를 수 없어요.');
      } else return fail('알 수 없는 동작이에요.');
    }

    /* ---------- 오셀로 ---------- */
    else if (key === 'othello') {
      var O = B.Othello;
      if (act.type === 'place') {
        if (state.over) return fail('이미 끝난 판이에요.');
        if (state.turn - 1 !== seat) return fail('내 차례가 아니에요.');
        var r2 = numInt(act.r), c2 = numInt(act.c);
        if (!(r2 >= 0 && r2 < 8 && c2 >= 0 && c2 < 8)) return fail('판 밖이에요.');
        ns = O.dispatch(state, { type: 'place', r: r2, c: c2 });
        if (ns.moveNo === state.moveNo) return fail('뒤집을 수 있는 자리가 아니에요.');
      } else return fail('알 수 없는 동작이에요.');
    }

    /* ---------- 야추 주사위 ---------- */
    else if (key === 'yacht') {
      var Y = B.Yacht;
      if (state.over) return fail('이미 끝난 게임이에요.');
      if (state.turn !== seat) return fail('내 차례가 아니에요.');
      if (act.type === 'roll') {
        if (state.rollsUsed >= 3) return fail('이미 3번 굴렸어요. 점수 칸을 골라 주세요.');
        ns = Y.dispatch(state, { type: 'roll' }); // dice are always rolled by the acting client/host
      } else if (act.type === 'hold') {
        var hi = numInt(act.i);
        if (!(hi >= 0 && hi < 5)) return fail('잘못된 주사위예요.');
        ns = Y.dispatch(state, { type: 'hold', i: hi });
        if (ns.holds[hi] === state.holds[hi]) return fail('지금은 주사위를 고정할 수 없어요.');
      } else if (act.type === 'setHolds') {
        if (!act.holds || act.holds.length !== 5) return fail('잘못된 주사위 선택이에요.');
        ns = Y.dispatch(state, { type: 'setHolds', holds: [0, 1, 2, 3, 4].map(function (i) { return !!act.holds[i]; }) });
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('지금은 주사위를 고정할 수 없어요.');
      } else if (act.type === 'score') {
        var validCat = Y.CATS.some(function (c) { return c.id === act.cat; });
        if (!validCat) return fail('없는 칸이에요.');
        ns = Y.dispatch(state, { type: 'score', cat: act.cat });
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('이미 채운 칸이거나 아직 굴리지 않았어요.');
      } else return fail('알 수 없는 동작이에요.');
    }

    /* ---------- 보석 상인 ---------- */
    else if (key === 'gems') {
      var GM = B.Gems;
      if (state.over) return fail('이미 끝난 게임이에요.');
      if (state.turn !== seat) return fail('내 차례가 아니에요.');
      if (['take3', 'take2', 'reserve', 'buy', 'pass'].indexOf(act.type) < 0) return fail('알 수 없는 동작이에요.');
      var clean = { type: act.type };
      if (act.type === 'take3') clean.colors = Array.isArray(act.colors) ? act.colors.slice(0, 3).map(Number) : [];
      if (act.type === 'take2') clean.color = Number(act.color);
      if (act.type === 'reserve' || act.type === 'buy') {
        var src = act.source || {};
        if (src.type === 'face') clean.source = { type: 'face', level: Number(src.level), cardId: Number(src.cardId) };
        else if (src.type === 'deck') clean.source = { type: 'deck', level: Number(src.level) };
        else if (src.type === 'reserved') clean.source = { type: 'reserved', cardId: Number(src.cardId) };
        else return fail('잘못된 카드 선택이에요.');
      }
      ns = GM.dispatch(state, clean);
      if (JSON.stringify(ns) === JSON.stringify(state)) return fail('지금은 할 수 없는 행동이에요.');
    }

    /* ---------- 라이어 게임 ---------- */
    else if (key === 'liar') {
      var L = B.Liar;
      if (act.type === 'revealNext') {
        if (state.phase !== 'reveal') return fail('지금은 제시어 확인 단계가 아니에요.');
        if (state.revealIdx !== seat) return fail('지금은 ' + state.names[state.revealIdx] + ' 님 차례예요.');
        ns = L.dispatch(state, { type: 'revealNext' });
        if (ns.revealIdx === state.revealIdx && ns.phase === state.phase) return fail('잠시 후 다시 시도해 주세요.');
      } else if (act.type === 'toVote') {
        if (state.phase !== 'discuss') return fail('지금은 토론 단계가 아니에요.');
        if (!host) return fail('방장만 투표를 시작할 수 있어요.');
        ns = L.dispatch(state, { type: 'toVote' });
      } else if (act.type === 'vote') {
        if (state.phase !== 'vote') return fail('지금은 투표 단계가 아니에요.');
        if (state.voteIdx !== seat) return fail('지금은 ' + state.names[state.voteIdx] + ' 님 차례예요.');
        var t = numInt(act.target);
        if (!(t >= 0 && t < state.n) || t === seat) return fail('본인은 지목할 수 없어요.');
        if (state.voteRound > 0 && state.tied.indexOf(t) < 0) return fail('동점 후보 중에서만 고를 수 있어요.');
        ns = L.dispatch(state, { type: 'vote', target: t });
        if (ns.voteIdx === state.voteIdx && ns.phase === state.phase && ns.voteRound === state.voteRound) return fail('투표하지 못했어요.');
      } else if (act.type === 'guess') {
        if (state.phase !== 'guess') return fail('지금은 추측 단계가 아니에요.');
        if (state.guessIdx !== seat) return fail('라이어로 지목된 사람만 추측할 수 있어요.');
        var txt = String(act.text == null ? '' : act.text).trim().slice(0, 20);
        if (!txt) return fail('제시어를 입력해 주세요.');
        ns = L.dispatch(state, { type: 'guess', text: txt });
      } else if (act.type === 'nextRound') {
        if (state.phase !== 'result') return fail('아직 결과 화면이 아니에요.');
        if (!host) return fail('방장만 다음 라운드를 시작할 수 있어요.');
        ns = L.dispatch(state, { type: 'nextRound' }, rng || Math.random);
        if (ns.round === state.round) return fail('다음 라운드를 시작할 수 없어요.');
      } else return fail('알 수 없는 동작이에요.');
    }

    /* ---------- 한밤의 늑대 ---------- */
    else if (key === 'werewolf') {
      var W = B.Werewolf;
      var step = state.phase === 'night' ? state.steps[state.stepIdx] : null;
      var needStep = function (role) {
        if (state.phase !== 'night') return '지금은 밤 단계가 아니에요.';
        if (step !== role) return '지금은 ' + (W.ROLES[step] ? W.ROLES[step].name : step) + ' 차례예요.';
        if (W.holderOf(state, role) !== seat) return '해당 역할만 행동할 수 있어요.';
        return null;
      };
      if (act.type === 'dealNext') {
        if (state.phase !== 'deal') return fail('지금은 카드 확인 단계가 아니에요.');
        if (state.dealIdx !== seat) return fail('지금은 ' + state.names[state.dealIdx] + ' 님 차례예요.');
        ns = W.dispatch(state, { type: 'dealNext' });
        if (ns.dealIdx === state.dealIdx && ns.phase === state.phase) return fail('잠시 후 다시 시도해 주세요.');
      } else if (act.type === 'clearPeek') {
        if (!state.lastPeek) return fail('확인할 내용이 없어요.');
        if (!(state._peekFor === seat || host)) return fail('직접 확인한 사람만 닫을 수 있어요.');
        ns = W.dispatch(state, { type: 'clearPeek' });
      } else if (act.type === 'nightLook') {
        if (state.phase !== 'night' || (step !== 'wolf' && step !== 'minion')) return fail('지금은 동료 확인 단계가 아니에요.');
        if (state.hands[seat] !== step) return fail('해당 역할만 확인할 수 있어요.');
        ns = W.dispatch(state, { type: 'nightLook' });
        if (!ns.lastPeek) return fail('확인할 내용이 없어요.');
      } else if (act.type === 'seerPlayer' || act.type === 'seerCenter') {
        var e1 = needStep('seer'); if (e1) return fail(e1);
        if (act.type === 'seerPlayer') {
          var st1 = numInt(act.target);
          if (!(st1 >= 0 && st1 < state.n)) return fail('엿볼 대상을 골라 주세요.');
          ns = W.dispatch(state, { type: 'seerPlayer', target: st1 });
        } else ns = W.dispatch(state, { type: 'seerCenter' });
        if (ns.stepIdx === state.stepIdx) return fail('엿보지 못했어요.');
      } else if (act.type === 'robberSwap') {
        var e2 = needStep('robber'); if (e2) return fail(e2);
        var rt = numInt(act.target);
        if (!(rt >= 0 && rt < state.n) || rt === seat) return fail('본인과는 맞바꿀 수 없어요.');
        ns = W.dispatch(state, { type: 'robberSwap', target: rt });
        if (ns.stepIdx === state.stepIdx) return fail('맞바꾸지 못했어요.');
      } else if (act.type === 'troubleSwap') {
        var e3 = needStep('troublemaker'); if (e3) return fail(e3);
        var ta = numInt(act.a), tb = numInt(act.b);
        if (!(ta >= 0 && ta < state.n && tb >= 0 && tb < state.n) || ta === tb || ta === seat || tb === seat) return fail('서로 다른 두 명을 골라 주세요 (본인 제외).');
        ns = W.dispatch(state, { type: 'troubleSwap', a: ta, b: tb });
        if (ns.stepIdx === state.stepIdx) return fail('맞바꾸지 못했어요.');
      } else if (act.type === 'insomniacLook') {
        var e4 = needStep('insomniac'); if (e4) return fail(e4);
        ns = W.dispatch(state, { type: 'insomniacLook' });
        if (ns.stepIdx === state.stepIdx) return fail('확인하지 못했어요.');
      } else if (act.type === 'nightNext') {
        if (state.phase !== 'night') return fail('지금은 밤 단계가 아니에요.');
        var holder = W.holderOf(state, step);
        var isHolder = (step === 'wolf' || step === 'minion') ? state.hands[seat] === step : holder === seat;
        if (!(host || (holder >= 0 && isHolder))) return fail('지금은 차례인 역할만 넘길 수 있어요.');
        ns = W.dispatch(state, { type: 'nightNext' });
        if (ns.stepIdx === state.stepIdx && ns.phase === state.phase) return fail('넘길 수 없어요.');
      } else if (act.type === 'toVote') {
        if (state.phase !== 'day') return fail('지금은 낮 토론 단계가 아니에요.');
        if (!host) return fail('방장만 투표를 시작할 수 있어요.');
        ns = W.dispatch(state, { type: 'toVote' });
      } else if (act.type === 'vote') {
        if (state.phase !== 'vote') return fail('지금은 투표 단계가 아니에요.');
        if (state.voteIdx !== seat) return fail('지금은 ' + state.names[state.voteIdx] + ' 님 차례예요.');
        var vt = numInt(act.target);
        if (!(vt >= 0 && vt < state.n) || vt === seat) return fail('본인은 투표할 수 없어요.');
        ns = W.dispatch(state, { type: 'vote', target: vt });
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('투표하지 못했어요.');
      } else return fail('알 수 없는 동작이에요.');
      if (ns) {
        // remember who is allowed to read this peek result (private!)
        ns._peekFor = ns.lastPeek ? (act.type === 'nightNext' ? (state._peekFor == null ? -1 : state._peekFor) : seat) : -1;
      }
    }

    /* ---------- 성채의 도시 ---------- */
    else if (key === 'citadel') {
      var C = B.Citadel;
      if (act.type === 'draftPick') {
        if (state.phase !== 'draft' || !state.draft) return fail('지금은 드래프트 단계가 아니에요.');
        var d = state.draft, picker = d.order[d.pickIdx];
        if (picker !== seat) return fail('지금은 ' + state.names[picker] + ' 님의 드래프트 차례예요.');
        var role = numInt(act.role);
        if (d.pool.indexOf(role) < 0) return fail('남아 있지 않은 역할이에요.');
        ns = C.dispatch(state, { type: 'draftPick', role: role });
        if (ns.draft && ns.draft.pickIdx === d.pickIdx && ns.phase === state.phase) return fail('고르지 못했어요.');
      } else if (act.type === 'claim') {
        if (state.phase !== 'call') return fail('지금은 역할 차례가 아니에요.');
        if (state.callRole === state.killedRole) return fail('이번 라운드에는 응답이 없어요.');
        if (state.roles[state.callRole] !== seat) return fail('이 역할을 가진 사람만 차례를 시작할 수 있어요.');
        ns = C.dispatch(state, { type: 'claim' });
        if (ns.phase !== 'act') return fail('차례를 시작할 수 없어요.');
      } else if (act.type === 'noClaim') {
        if (state.phase !== 'call') return fail('지금은 역할 차례가 아니에요.');
        var cr = state.callRole, ch = state.roles[cr];
        if (!(cr === state.killedRole || ch < 0 || host)) return fail('역할을 가진 사람이 차례를 시작하거나 방장이 넘겨야 해요.');
        ns = C.dispatch(state, { type: 'noClaim' });
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('넘길 수 없어요.');
      } else {
        if (state.phase !== 'act') return fail('지금은 행동할 시간이 아니에요.');
        if (state.actor !== seat) return fail('내 차례가 아니에요.');
        var ACTS = { chooseCard: 1, takeGold: 1, takeCards: 1, alchemist: 1, assassinKill: 1, thiefSteal: 1, magicianSwap: 1, nobleCollect: 1, build: 1, destroy: 1, endTurn: 1 };
        if (!ACTS[act.type]) return fail('알 수 없는 동작이에요.');
        var a2 = { type: act.type };
        if (act.type === 'chooseCard' || act.type === 'build') a2.cardId = numInt(act.cardId);
        if (act.type === 'assassinKill' || act.type === 'thiefSteal') a2.role = numInt(act.role);
        if (act.type === 'magicianSwap' || act.type === 'nobleCollect') a2.target = numInt(act.target);
        if (act.type === 'destroy') { a2.target = numInt(act.target); a2.cardId = numInt(act.cardId); }
        ns = C.dispatch(state, a2);
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail(ns.notice || '지금은 할 수 없는 행동이에요.');
      }
    }

    /* ---------- 스파이폴 ---------- */
    else if (key === 'spyfall') {
      var SF = B.Spyfall;
      if (act.type === 'revealNext') {
        if (state.phase !== 'reveal') return fail('지금은 역할 확인 단계가 아니에요.');
        if (state.revealIdx !== seat) return fail('지금은 ' + state.names[state.revealIdx] + ' 님 차례예요.');
        ns = SF.dispatch(state, { type: 'revealNext' });
        if (ns.revealIdx === state.revealIdx && ns.phase === state.phase) return fail('잠시 후 다시 시도해 주세요.');
      } else if (act.type === 'readyVote') {
        if (state.phase !== 'discuss') return fail('지금은 토론 단계가 아니에요.');
        ns = SF.dispatch(state, { type: 'readyVote', seat: seat });
      } else if (act.type === 'toVote') {
        if (state.phase !== 'discuss') return fail('지금은 토론 단계가 아니에요.');
        if (!host) return fail('방장만 투표를 바로 시작할 수 있어요.');
        ns = SF.dispatch(state, { type: 'toVote' });
        if (ns.phase === state.phase) return fail('투표를 시작할 수 없어요.');
      } else if (act.type === 'vote') {
        if (state.phase !== 'vote') return fail('지금은 투표 단계가 아니에요.');
        if (state.voteIdx !== seat) return fail('지금은 ' + state.names[state.voteIdx] + ' 님 차례예요.');
        var sft = numInt(act.target);
        if (!(sft >= 0 && sft < state.n) || sft === seat) return fail('본인은 지목할 수 없어요.');
        if (state.voteRound > 0 && state.tied.indexOf(sft) < 0) return fail('동점 후보 중에서만 고를 수 있어요.');
        ns = SF.dispatch(state, { type: 'vote', target: sft });
        if (ns.voteIdx === state.voteIdx && ns.phase === state.phase && ns.voteRound === state.voteRound) return fail('투표하지 못했어요.');
      } else if (act.type === 'spyGuess') {
        if (state.spies.indexOf(seat) < 0) return fail('스파이만 장소를 추측할 수 있어요.');
        if (state.phase === 'spyGuess' && state.guessIdx !== seat) return fail('지목된 스파이만 추측할 수 있어요.');
        if (['discuss', 'vote', 'spyGuess'].indexOf(state.phase) < 0) return fail('지금은 장소를 추측할 수 없어요.');
        var sfg = String(act.text == null ? '' : act.text).trim().slice(0, 20);
        if (!sfg) return fail('장소를 입력해 주세요.');
        ns = SF.dispatch(state, { type: 'spyGuess', seat: seat, text: sfg });
      } else if (act.type === 'nextRound') {
        if (state.phase !== 'result') return fail('아직 결과 화면이 아니에요.');
        if (!host) return fail('방장만 다음 라운드를 시작할 수 있어요.');
        ns = SF.dispatch(state, { type: 'nextRound' }, rng || Math.random);
        if (ns.round === state.round) return fail('다음 라운드를 시작할 수 없어요.');
      } else return fail('알 수 없는 동작이에요.');
    }

    /* ---------- 거짓말 주점 ---------- */
    else if (key === 'liarbar') {
      var LB = B.LiarBar;
      if (state.over) return fail('이미 끝난 게임이에요.');
      if (state.turn !== seat) return fail('내 차례가 아니에요.');
      if (act.type === 'submit') {
        if (!Array.isArray(act.cards) || act.cards.length < 1 || act.cards.length > 3) return fail('카드 1~3장을 골라 주세요.');
        var lbc = act.cards.map(Number);
        for (var lbi = 0; lbi < lbc.length; lbi++) if (!(lbc[lbi] >= 0)) return fail('잘못된 카드예요.');
        ns = LB.dispatch(state, { type: 'submit', seat: seat, cards: lbc });
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('손에 있는 카드 1~3장을 골라 주세요.');
      } else if (act.type === 'challenge') {
        if (!state.lastSubmit) return fail('의심할 제출이 없어요.');
        if (state.lastSubmit.seat === seat) return fail('본인 제출은 의심할 수 없어요.');
        ns = LB.dispatch(state, { type: 'challenge', seat: seat });
      } else if (act.type === 'pass') {
        if (!state.lastSubmit || state.hands[state.lastSubmit.seat].length !== 0) return fail('지금은 통과할 수 없어요.');
        ns = LB.dispatch(state, { type: 'pass', seat: seat }, rng || Math.random);
      } else return fail('알 수 없는 동작이에요.');
    }

    /* ---------- 궁정 음모 ---------- */
    else if (key === 'court') {
      var CT = B.Court;
      if (state.over) return fail('이미 끝난 게임이에요.');
      if (['income', 'foreignAid', 'coup', 'tax', 'assassinate', 'steal', 'exchange'].indexOf(act.type) >= 0) {
        if (state.phase !== 'act') return fail('지금은 행동할 수 없어요.');
        if (state.turn !== seat) return fail('내 차례가 아니에요.');
        var cta = { type: 'act', move: act.type, seat: seat };
        if (act.type === 'coup' || act.type === 'assassinate' || act.type === 'steal') {
          cta.target = numInt(act.target);
          if (!(cta.target >= 0 && cta.target < state.n)) return fail('대상을 골라 주세요.');
        }
        if (act.type === 'assassinate' && state.players[seat].coins < 3) return fail('암살에는 코인 3이 필요해요.');
        if (act.type === 'coup' && state.players[seat].coins < (state.coupCost || 7)) return fail('쿠에는 코인 ' + (state.coupCost || 7) + '이 필요해요.');
        ns = CT.dispatch(state, cta, rng || Math.random);
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('지금은 할 수 없는 행동이에요.');
      } else if (act.type === 'passResponse') {
        if (state.phase !== 'response' || !state.pending) return fail('지금은 응답 단계가 아니에요.');
        if (state.pending.respList[state.pending.respIdx] !== seat) return fail('지금은 내 응답 차례가 아니에요.');
        ns = CT.dispatch(state, { type: 'passResponse', seat: seat }, rng || Math.random);
      } else if (act.type === 'challenge') {
        if (state.phase !== 'response' || !state.pending) return fail('지금은 응답 단계가 아니에요.');
        if (state.pending.respList[state.pending.respIdx] !== seat) return fail('지금은 내 응답 차례가 아니에요.');
        if (state.pending.step === 'block') return fail('지금은 막기만 할 수 있어요.');
        ns = CT.dispatch(state, { type: 'challenge', seat: seat }, rng || Math.random);
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('도전할 수 없어요.');
      } else if (act.type === 'block') {
        if (state.phase !== 'response' || !state.pending || state.pending.step !== 'block') return fail('지금은 막을 수 없어요.');
        if (state.pending.respList[state.pending.respIdx] !== seat) return fail('지금은 내 응답 차례가 아니에요.');
        ns = CT.dispatch(state, { type: 'block', seat: seat, role: numInt(act.role) }, rng || Math.random);
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('그 역할로는 막을 수 없어요.');
      } else if (act.type === 'loseCard') {
        if (state.phase !== 'lose' || !state.lose) return fail('지금은 카드를 공개할 단계가 아니에요.');
        if (state.lose.seat !== seat) return fail('영향력을 잃는 본인만 고를 수 있어요.');
        ns = CT.dispatch(state, { type: 'loseCard', seat: seat, role: numInt(act.role) }, rng || Math.random);
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('손에 있는 영향력 카드를 골라 주세요.');
      } else if (act.type === 'exchangePick') {
        if (state.phase !== 'exchange' || !state.exchange) return fail('지금은 교체할 카드를 고를 단계가 아니에요.');
        if (state.exchange.seat !== seat) return fail('사절 본인만 고를 수 있어요.');
        if (!Array.isArray(act.keep)) return fail('남길 카드를 골라 주세요.');
        ns = CT.dispatch(state, { type: 'exchangePick', seat: seat, keep: act.keep.map(Number) }, rng || Math.random);
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('남길 카드를 손패 수만큼 골라 주세요.');
      } else return fail('알 수 없는 동작이에요.');
    }

    /* ---------- 비밀 편지 ---------- */
    else if (key === 'letter') {
      var LT = B.Letter;
      if (state.over) return fail('이미 끝난 게임이에요.');
      if (act.type === 'play') {
        if (state.phase !== 'play') return fail('지금은 카드를 낼 수 없어요.');
        if (state.turn !== seat) return fail('내 차례가 아니에요.');
        var ltCard = numInt(act.card);
        var ltTgt = (act.target == null || act.target === '') ? -1 : numInt(act.target);
        var ltGuess = (act.guess == null || act.guess === '') ? -1 : numInt(act.guess);
        var ltErr = LT.validatePlay(state, seat, ltCard, ltTgt, ltGuess);
        if (ltErr) return fail(ltErr);
        ns = LT.dispatch(state, { type: 'play', seat: seat, card: ltCard, target: ltTgt, guess: ltGuess }, rng || Math.random);
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('지금은 그 카드를 낼 수 없어요.');
      } else if (act.type === 'clearPeek') {
        if (!state.lastPeek || state.lastPeek.forSeat !== seat) return fail('확인할 내용이 없어요.');
        ns = LT.dispatch(state, { type: 'clearPeek', seat: seat });
      } else if (act.type === 'nextRound') {
        if (state.phase !== 'roundEnd') return fail('아직 라운드가 끝나지 않았어요.');
        if (!host) return fail('방장만 다음 라운드를 시작할 수 있어요.');
        ns = LT.dispatch(state, { type: 'nextRound', seat: seat }, rng || Math.random);
        if (ns.round === state.round) return fail('다음 라운드를 시작할 수 없어요.');
      } else return fail('알 수 없는 동작이에요.');
    }

    /* ---------- 숫자 6줄 ---------- */
    else if (key === 'sixline') {
      var SX = B.Sixline;
      if (state.over) return fail('이미 끝난 게임이에요.');
      if (act.type === 'choose') {
        if (state.phase !== 'choose') return fail('지금은 카드를 고를 수 없어요.');
        if (state.picked[seat] != null) return fail('이미 카드를 냈어요.');
        var sxv = numInt(act.card);
        if (state.hands[seat].indexOf(sxv) < 0) return fail('손에 없는 카드예요.');
        ns = SX.dispatch(state, { type: 'choose', seat: seat, card: sxv });
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('지금은 카드를 고를 수 없어요.');
      } else if (act.type === 'pickRow') {
        if (state.phase !== 'pickRow' || !state.pickRow) return fail('지금은 줄을 고를 수 없어요.');
        if (state.pickRow.seat !== seat) return fail('줄을 고르는 본인만 선택할 수 있어요.');
        var sxr = numInt(act.row);
        if (!(sxr >= 0 && sxr < 4)) return fail('줄을 골라 주세요.');
        ns = SX.dispatch(state, { type: 'pickRow', seat: seat, row: sxr });
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('줄을 고를 수 없어요.');
      } else if (act.type === 'nextRound') {
        if (state.phase !== 'roundEnd') return fail('아직 라운드가 끝나지 않았어요.');
        if (!host) return fail('방장만 다음 라운드를 시작할 수 있어요.');
        ns = SX.dispatch(state, { type: 'nextRound', seat: seat }, rng || Math.random);
        if (ns.round === state.round) return fail('다음 라운드를 시작할 수 없어요.');
      } else return fail('알 수 없는 동작이에요.');
    }

    /* ---------- 컵케이크 타임! ---------- */
    else if (key === 'muffin') {
      var MF = B.Muffin;
      if (state.over) return fail('이미 끝난 게임이에요.');
      if (act.type === 'respond') {
        if (state.phase !== 'response' || !state.response) return fail('지금은 반격할 수 없어요.');
        if (state.response.target !== seat) return fail('이 효과를 받는 사람만 반격할 수 있어요.');
        var mfc = numInt(act.card);
        if (state.hands[seat].indexOf(mfc) < 0) return fail('손에 없는 카드예요.');
        ns = MF.dispatch(state, { type: 'respond', seat: seat, card: mfc });
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('반격 카드만 쓸 수 있어요.');
      } else if (act.type === 'passResponse') {
        if (state.phase !== 'response' || !state.response) return fail('지금은 반격할 수 없어요.');
        if (state.response.target !== seat) return fail('이 효과를 받는 사람만 응답할 수 있어요.');
        ns = MF.dispatch(state, { type: 'passResponse', seat: seat });
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('응답하지 못했어요.');
      } else if (act.type === 'placeTrap') {
        if (state.phase !== 'play') return fail('지금은 함정을 설치할 수 없어요.');
        if (state.turn !== seat) return fail('내 차례가 아니에요.');
        if (state.trapPlaced) return fail('이번 턴에는 이미 함정을 설치했어요.');
        if (state.traps[seat].length >= 3) return fail('함정은 최대 3장까지 설치할 수 있어요.');
        var mft = numInt(act.card);
        if (state.hands[seat].indexOf(mft) < 0) return fail('손에 없는 카드예요.');
        ns = MF.dispatch(state, { type: 'placeTrap', seat: seat, card: mft });
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('함정 카드만 설치할 수 있어요.');
      } else if (act.type === 'draw' || act.type === 'pass') {
        if (state.phase !== 'play') return fail('지금은 행동할 수 없어요.');
        if (state.turn !== seat) return fail('내 차례가 아니에요.');
        if (state.actionDone) return fail('이번 턴 행동은 이미 끝났어요.');
        ns = MF.dispatch(state, { type: act.type, seat: seat });
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('지금은 할 수 없어요.');
      } else if (act.type === 'shed') {
        if (state.phase !== 'play') return fail('지금은 행동할 수 없어요.');
        if (state.turn !== seat) return fail('내 차례가 아니에요.');
        if (state.actionDone) return fail('이번 턴 행동은 이미 끝났어요.');
        var mfs = numInt(act.card);
        if (state.hands[seat].indexOf(mfs) < 0) return fail('손에 없는 카드예요.');
        ns = MF.dispatch(state, { type: 'shed', seat: seat, card: mfs });
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('버리지 못했어요.');
      } else if (act.type === 'playAction') {
        if (state.phase !== 'play') return fail('지금은 행동 카드를 쓸 수 없어요.');
        if (state.turn !== seat) return fail('내 차례가 아니에요.');
        if (state.actionDone) return fail('이번 턴 행동은 이미 끝났어요.');
        var mfa = numInt(act.card);
        var mftg = (act.target == null || act.target === '') ? -1 : numInt(act.target);
        var mfErr = MF.validatePlayAction(state, seat, mfa, mftg);
        if (mfErr) return fail(mfErr);
        ns = MF.dispatch(state, { type: 'playAction', seat: seat, card: mfa, target: mftg });
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('지금은 낼 수 없는 카드예요.');
      } else return fail('알 수 없는 동작이에요.');
    }

    /* ---------- 벌레 포커 ---------- */
    else if (key === 'roach') {
      var RC = B.Roach;
      if (state.over) return fail('이미 끝난 게임이에요.');
      if (act.type === 'pass') {
        if (state.phase !== 'pass') return fail('지금은 카드를 넘길 수 없어요.');
        if (state.turn !== seat) return fail('내 차례가 아니에요.');
        var rcCard = numInt(act.card), rcTo = numInt(act.to), rcClaim = numInt(act.claim);
        if (state.hands[seat].indexOf(rcCard) < 0) return fail('손에 없는 벌레예요.');
        if (!(rcTo >= 0 && rcTo < state.n) || rcTo === seat) return fail('다른 사람을 골라 주세요.');
        if (!(rcClaim >= 0 && rcClaim < state.typeCount)) return fail('주장할 벌레를 골라 주세요.');
        ns = RC.dispatch(state, { type: 'pass', seat: seat, card: rcCard, to: rcTo, claim: rcClaim });
      } else if (act.type === 'peek') {
        if (state.phase !== 'pending' || !state.pending) return fail('지금은 몰래 볼 수 없어요.');
        if (state.pending.to !== seat) return fail('받은 사람만 몰래 볼 수 있어요.');
        ns = RC.dispatch(state, { type: 'peek', seat: seat });
      } else if (act.type === 'passOn') {
        if (state.phase !== 'pending' || !state.pending) return fail('지금은 넘길 수 없어요.');
        if (state.pending.to !== seat) return fail('받은 사람만 넘길 수 있어요.');
        ns = RC.dispatch(state, { type: 'passOn', seat: seat, to: numInt(act.to), claim: numInt(act.claim) });
      } else if (act.type === 'judge') {
        if (state.phase !== 'pending' || !state.pending) return fail('지금은 판정할 수 없어요.');
        if (state.pending.to !== seat) return fail('받은 사람만 판정할 수 있어요.');
        ns = RC.dispatch(state, { type: 'judge', seat: seat, call: act.call });
      } else return fail('알 수 없는 동작이에요.');
    }

    /* ---------- 컬러 원카드 ---------- */
    else if (key === 'uno') {
      var UN = B.Uno;
      if (state.over) return fail('이미 끝난 게임이에요.');
      if (act.type === 'play') {
        if (state.turn !== seat) return fail('내 차례가 아니에요.');
        var unc = numInt(act.card);
        if (state.hands[seat].indexOf(unc) < 0) return fail('손에 없는 카드예요.');
        var uncol = (act.color == null || act.color === '') ? -1 : numInt(act.color);
        ns = UN.dispatch(state, { type: 'play', seat: seat, card: unc, color: uncol, declare: !!act.declare });
      } else if (act.type === 'draw') {
        if (state.turn !== seat) return fail('내 차례가 아니에요.');
        ns = UN.dispatch(state, { type: 'draw', seat: seat });
      } else if (act.type === 'pass') {
        if (state.turn !== seat) return fail('내 차례가 아니에요.');
        ns = UN.dispatch(state, { type: 'pass', seat: seat });
      } else if (act.type === 'declareUno') {
        ns = UN.dispatch(state, { type: 'declareUno', seat: seat });
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('지금은 원카드를 외칠 수 없어요.');
      } else if (act.type === 'catchUno') {
        ns = UN.dispatch(state, { type: 'catchUno', seat: seat });
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('잡을 사람이 없어요.');
      } else return fail('알 수 없는 동작이에요.');
    }

    /* ---------- 카지노 다이스 ---------- */
    else if (key === 'casino') {
      var CA = B.Casino;
      if (state.over) return fail('이미 끝난 게임이에요.');
      if (act.type === 'roll') {
        if (state.phase !== 'roll') return fail('지금은 굴릴 수 없어요.');
        if (state.turn !== seat) return fail('내 차례가 아니에요.');
        ns = CA.dispatch(state, { type: 'roll', seat: seat }, rng || Math.random);
      } else if (act.type === 'place') {
        if (state.phase !== 'place') return fail('지금은 주사위를 놓을 수 없어요.');
        if (state.turn !== seat) return fail('내 차례가 아니에요.');
        var caf = numInt(act.face);
        if (!(caf >= 1 && caf <= 6)) return fail('1~6 눈을 골라 주세요.');
        ns = CA.dispatch(state, { type: 'place', seat: seat, face: caf });
      } else if (act.type === 'nextRound') {
        if (state.phase !== 'roundEnd') return fail('아직 라운드가 끝나지 않았어요.');
        if (!host) return fail('방장만 다음 라운드를 시작할 수 있어요.');
        ns = CA.dispatch(state, { type: 'nextRound', seat: seat }, rng || Math.random);
      } else return fail('알 수 없는 동작이에요.');
    }

    /* ---------- 비밀 코드 ---------- */
    else if (key === 'code') {
      var CD = B.Code;
      if (state.over) return fail('이미 끝난 게임이에요.');
      if (act.type === 'draw') {
        if (state.phase !== 'draw') return fail('지금은 타일을 뽑을 수 없어요.');
        if (state.turn !== seat) return fail('내 차례가 아니에요.');
        ns = CD.dispatch(state, { type: 'draw', seat: seat, pile: act.pile === 'w' ? 'w' : 'b' });
      } else if (act.type === 'guess') {
        if (state.phase !== 'guess') return fail('지금은 추리할 수 없어요.');
        if (state.turn !== seat) return fail('내 차례가 아니에요.');
        ns = CD.dispatch(state, { type: 'guess', seat: seat, target: numInt(act.target), idx: numInt(act.idx), value: numInt(act.value) });
      } else if (act.type === 'stop') {
        if (state.phase !== 'guess') return fail('지금은 멈출 수 없어요.');
        if (state.turn !== seat) return fail('내 차례가 아니에요.');
        ns = CD.dispatch(state, { type: 'stop', seat: seat });
      } else return fail('알 수 없는 동작이에요.');
    }

    /* ---------- 체스 ---------- */
    else if (key === 'chess') {
      var CH = B.Chess;
      if (state.over) return fail('이미 끝난 게임이에요.');
      if (act.type === 'move') {
        var myColor = seat === 0 ? 'w' : 'b';
        if (state.turn !== myColor) return fail('내 차례가 아니에요.');
        ns = CH.dispatch(state, { type: 'move', from: numInt(act.from), to: numInt(act.to), promo: act.promo });
      } else return fail('알 수 없는 동작이에요.');
    }

    /* ---------- 세계일주 보드 ---------- */
    else if (key === 'worldtrip') {
      var WT = B.WorldTrip;
      if (state.over) return fail('이미 끝난 게임이에요.');
      if (act.type === 'roll') {
        if (state.phase !== 'roll') return fail('지금은 주사위를 굴릴 수 없어요.');
        if (state.turn !== seat) return fail('내 차례가 아니에요.');
        ns = WT.dispatch(state, { type: 'roll', seat: seat }, rng || Math.random);
      } else if (act.type === 'jailBail' || act.type === 'jailCard' || act.type === 'jailRoll') {
        if (state.phase !== 'jail') return fail('지금은 무인도 선택을 할 수 없어요.');
        if (state.turn !== seat) return fail('내 차례가 아니에요.');
        ns = WT.dispatch(state, { type: act.type, seat: seat }, rng || Math.random);
      } else if (act.type === 'travel') {
        if (state.phase !== 'travel') return fail('지금은 우주여행 이동을 할 수 없어요.');
        if (state.turn !== seat) return fail('내 차례가 아니에요.');
        ns = WT.dispatch(state, { type: 'travel', seat: seat, idx: numInt(act.idx) }, rng || Math.random);
      } else if (act.type === 'buy' || act.type === 'build' || act.type === 'landmark' || act.type === 'buyout' || act.type === 'sell') {
        if (state.turn !== seat) return fail('내 차례가 아니에요.');
        if (act.type !== 'sell' && state.phase !== 'act') return fail('지금은 그 행동을 할 수 없어요.');
        ns = WT.dispatch(state, { type: act.type, seat: seat, idx: numInt(act.idx) });
      } else if (act.type === 'endTurn') {
        if (state.phase !== 'act') return fail('지금은 턴을 넘길 수 없어요.');
        if (state.turn !== seat) return fail('내 차례가 아니에요.');
        ns = WT.dispatch(state, { type: 'endTurn', seat: seat });
      } else return fail('알 수 없는 동작이에요.');
    }

    /* ---------- 타일 멜드 ---------- */
    else if (key === 'tilemeld') {
      var TM = B.TileMeld;
      if (state.over) return fail('이미 끝난 게임이에요.');
      if (act.type === 'draw') {
        if (state.turn !== seat) return fail('내 차례가 아니에요.');
        ns = TM.dispatch(state, { type: 'draw', seat: seat });
      } else if (act.type === 'confirm') {
        if (state.turn !== seat) return fail('내 차례가 아니에요.');
        var tmv = TM.validatePlay(state, seat, act.table, act.hand);
        if (!tmv.ok) return fail(tmv.error);
        ns = TM.dispatch(state, { type: 'confirm', seat: seat, table: act.table, hand: act.hand });
      } else return fail('알 수 없는 동작이에요.');
    }

    /* ---------- 황야의 보안관 ---------- */
    else if (key === 'sheriff') {
      var SH = B.Sheriff;
      if (state.over) return fail('이미 끝난 게임이에요.');
      if (act.type === 'missed' || act.type === 'pass') {
        if (state.phase !== 'respond' || !state.pending) return fail('지금은 대응할 수 없어요.');
        if (state.pending.to !== seat) return fail('공격받은 사람만 대응할 수 있어요.');
        ns = SH.dispatch(state, { type: act.type, seat: seat, card: act.card != null ? numInt(act.card) : -1 }, rng || Math.random);
      } else if (act.type === 'discard') {
        if (state.phase !== 'discard') return fail('지금은 카드를 버릴 때가 아니에요.');
        if (state.turn !== seat) return fail('내 차례가 아니에요.');
        ns = SH.dispatch(state, { type: 'discard', seat: seat, cards: Array.isArray(act.cards) ? act.cards.map(function (v) { return numInt(v); }) : [] }, rng || Math.random);
      } else if (act.type === 'bang' || act.type === 'beer' || act.type === 'saloon' || act.type === 'stagecoach' || act.type === 'wellsfargo' || act.type === 'panic' || act.type === 'catbalou' || act.type === 'duel' || act.type === 'indians' || act.type === 'gatling' || act.type === 'generalstore' || act.type === 'dynamite' || act.type === 'jail' || act.type === 'equip' || act.type === 'endTurn') {
        if (state.phase !== 'play') return fail('지금은 카드를 쓸 수 없어요.');
        if (state.turn !== seat) return fail('내 차례가 아니에요.');
        var shAct = { type: act.type, seat: seat };
        if (act.card != null && act.card !== '') shAct.card = numInt(act.card);
        if (act.target != null && act.target !== '') shAct.target = numInt(act.target);
        if (act.type === 'catbalou' && act.pick) shAct.pick = { kind: act.pick.kind === 'equip' ? 'equip' : 'hand', slot: act.pick.slot };
        ns = SH.dispatch(state, shAct, rng || Math.random);
      } else return fail('알 수 없는 동작이에요.');
    }

    /* ---------- 22. 탑텐 TV ---------- */
    else if (key === 'topten') {
      var TT = B.TopTen;
      if (state.over) return fail('이미 끝난 게임이에요.');
      if (act.type === 'ready') {
        if (state.phase !== 'hint') return fail('지금은 힌트 단계가 아니에요.');
        if (seat === state.captain) return fail('캡틴은 힌트를 말하지 않아요.');
        ns = TT.dispatch(state, { type: 'ready', seat: seat });
        if (ns.phase === state.phase && ns.ready[seat] === state.ready[seat]) return fail('이미 힌트를 외쳤어요.');
      } else if (act.type === 'move') {
        if (state.phase !== 'order') return fail('지금은 정렬 단계가 아니에요.');
        if (seat !== state.captain) return fail('캡틴만 순서를 바꿀 수 있어요.');
        ns = TT.dispatch(state, { type: 'move', seat: seat, idx: numInt(act.idx), dir: numInt(act.dir) });
      } else if (act.type === 'submit') {
        if (state.phase !== 'order') return fail('지금은 정렬 단계가 아니에요.');
        if (seat !== state.captain) return fail('캡틴만 정렬을 제출할 수 있어요.');
        ns = TT.dispatch(state, { type: 'submit', seat: seat });
      } else if (act.type === 'next') {
        if (state.phase !== 'reveal') return fail('지금은 결과 확인 단계가 아니에요.');
        if (!host) return fail('방장만 다음으로 넘길 수 있어요.');
        ns = TT.dispatch(state, { type: 'next', seat: seat }, rng || Math.random);
      } else return fail('알 수 없는 동작이에요.');
    }

    /* ---------- 23. 어른들의 진실 질문 ---------- */
    else if (key === 'adultpack') {
      var AP = B.AdultPack;
      if (state.over) return fail('이미 끝난 게임이에요.');
      if (act.type === 'choose') {
        if (state.phase !== 'play') return fail('지금은 선택 단계가 아니에요.');
        if (state.choices[seat] != null) return fail('이미 선택했어요.');
        ns = AP.dispatch(state, { type: 'choose', seat: seat, value: act.value });
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('이 선택은 지금 고를 수 없어요.');
      } else if (act.type === 'next') {
        if (state.phase !== 'reveal') return fail('지금은 결과 확인 단계가 아니에요.');
        if (!host) return fail('방장만 다음으로 넘길 수 있어요.');
        ns = AP.dispatch(state, { type: 'next', seat: seat }, rng || Math.random);
      } else if (act.type === 'cat') {
        if (!host) return fail('방장만 카테고리를 바꿀 수 있어요.');
        if (!AP.CATS || !AP.CATS.some(function (c) { return c.id === act.cat; })) return fail('없는 카테고리예요.');
        ns = AP.dispatch(state, { type: 'cat', cat: String(act.cat) }, rng || Math.random);
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('지금은 카테고리를 바꿀 수 없어요.');
      } else return fail('알 수 없는 동작이에요.');
    }

    /* ---------- 28. 장기 ---------- */
    else if (key === 'janggi') {
      var JG = B.Janggi;
      if (state.over) return fail('이미 끝난 게임이에요.');
      if (act.type === 'move') {
        if (state.turn !== seat) return fail('내 차례가 아니에요.');
        var jf = numInt(act.from), jt = numInt(act.to);
        if (!(jf >= 0 && jf < 90 && jt >= 0 && jt < 90)) return fail('판 밖이에요.');
        ns = JG.dispatch(state, { type: 'move', from: jf, to: jt });
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('그 기물을 그 자리로 움직일 수 없어요.');
      } else if (act.type === 'resign') {
        ns = JG.dispatch(state, { type: 'resign', seat: seat });
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('지금은 기권할 수 없어요.');
      } else return fail('알 수 없는 동작이에요.');
    }

    /* ---------- 29. 바둑 ---------- */
    else if (key === 'baduk') {
      var BD = B.Baduk;
      if (state.over) return fail('이미 끝난 게임이에요.');
      if (act.type === 'place') {
        if (state.turn - 1 !== seat) return fail('내 차례가 아니에요.');
        var bi2 = numInt(act.idx);
        if (!(bi2 >= 0 && bi2 < state.size * state.size)) return fail('판 밖이에요.');
        ns = BD.dispatch(state, { type: 'place', idx: bi2 });
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('거기엔 둘 수 없어요 (이미 돌 있음 · 자충수 · 단패).');
      } else if (act.type === 'pass') {
        if (state.turn - 1 !== seat) return fail('내 차례가 아니에요.');
        ns = BD.dispatch(state, { type: 'pass' });
      } else if (act.type === 'resign') {
        ns = BD.dispatch(state, { type: 'resign', seat: seat });
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('지금은 기권할 수 없어요.');
      } else return fail('알 수 없는 동작이에요.');
    }

    /* ---------- 30. 쇼기 ---------- */
    else if (key === 'shogi') {
      var SGH = B.Shogi;
      if (state.over) return fail('이미 끝난 게임이에요.');
      if (act.type === 'move') {
        if (state.turn !== seat) return fail('내 차례가 아니에요.');
        var sf = numInt(act.from), st2 = numInt(act.to);
        ns = SGH.dispatch(state, { type: 'move', from: sf, to: st2 });
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('그 수는 둘 수 없어요.');
      } else if (act.type === 'drop') {
        if (state.turn !== seat) return fail('내 차례가 아니에요.');
        var dt = String(act.t || '');
        if (!/^[RBGSNLP]$/.test(dt)) return fail('잘못된 기물이에요.');
        ns = SGH.dispatch(state, { type: 'drop', t: dt, to: numInt(act.to) });
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('거기에 그 기물을 드롭할 수 없어요 (2보·끝줄 금지 등).');
      } else if (act.type === 'resign') {
        ns = SGH.dispatch(state, { type: 'resign', seat: seat });
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('지금은 기권할 수 없어요.');
      } else return fail('알 수 없는 동작이에요.');
    }

    /* ---------- 31. 스컬 ---------- */
    else if (key === 'skull') {
      var SKL = B.Skull;
      if (state.over) return fail('이미 끝난 게임이에요.');
      var ska = { type: act.type, seat: seat };
      if (act.type === 'place') ska.tile = act.tile === 's' ? 's' : 'f';
      else if (act.type === 'bid') ska.amount = numInt(act.amount);
      else if (act.type === 'flip') ska.target = numInt(act.target);
      else if (act.type !== 'pass') return fail('알 수 없는 동작이에요.');
      ns = SKL.dispatch(state, ska, rng || Math.random);
      if (JSON.stringify(ns) === JSON.stringify(state)) return fail('지금은 그 동작을 할 수 없어요.');
    }

    /* ---------- 32. 노 땡스! ---------- */
    else if (key === 'nothanks') {
      var NTK = B.NoThanks;
      if (state.over) return fail('이미 끝난 게임이에요.');
      if (act.type !== 'take' && act.type !== 'pay') return fail('알 수 없는 동작이에요.');
      if (state.turn !== seat) return fail('내 차례가 아니에요.');
      ns = NTK.dispatch(state, { type: act.type, seat: seat });
      if (JSON.stringify(ns) === JSON.stringify(state)) return fail(act.type === 'pay' ? '칩이 없어요 — 카드를 받아야 해요.' : '지금은 받을 수 없어요.');
    }

    /* ---------- 24. 비밀 의회 ---------- */
    else if (key === 'dictator') {
      var DC = B.Dictator;
      if (state.over) return fail('이미 끝난 게임이에요.');
      var dact = null;
      if (act.type === 'nominate') {
        if (state.phase !== 'nominate') return fail('지금은 지명 단계가 아니에요.');
        if (seat !== state.president) return fail('의장만 총리 후보를 지명할 수 있어요.');
        dact = { type: 'nominate', seat: seat, target: numInt(act.target) };
      } else if (act.type === 'vote') {
        if (state.phase !== 'vote') return fail('지금은 투표 단계가 아니에요.');
        if (!state.alive[seat]) return fail('탈락한 의원은 투표할 수 없어요.');
        if (state.votes[seat] != null) return fail('이미 투표했어요.');
        if (act.value !== 'ja' && act.value !== 'nein') return fail('찬성/반대만 고를 수 있어요.');
        dact = { type: 'vote', seat: seat, value: act.value };
      } else if (act.type === 'presDiscard') {
        if (state.phase !== 'presDiscard') return fail('지금은 의장 폐기 단계가 아니에요.');
        if (seat !== state.president) return fail('의장만 정책을 폐기할 수 있어요.');
        dact = { type: 'presDiscard', seat: seat, idx: numInt(act.idx) };
      } else if (act.type === 'enact' || act.type === 'vetoAsk') {
        if (state.phase !== 'chanEnact') return fail('지금은 총리 입법 단계가 아니에요.');
        if (seat !== state.chancellor) return fail('총리만 정책을 통과시킬 수 있어요.');
        if (act.type === 'enact') dact = { type: 'enact', seat: seat, idx: numInt(act.idx) };
        else dact = { type: 'vetoAsk', seat: seat };
      } else if (act.type === 'vetoAccept' || act.type === 'vetoReject') {
        if (state.phase !== 'chanEnact' || !state.vetoRequest) return fail('지금은 거부권을 결정할 때가 아니에요.');
        if (seat !== state.president) return fail('의장만 거부권을 결정할 수 있어요.');
        dact = { type: act.type, seat: seat };
      } else if (act.type === 'investigate' || act.type === 'execute' || act.type === 'special') {
        if (state.phase !== 'power') return fail('지금은 특별 권한 단계가 아니에요.');
        if (seat !== state.president) return fail('의장만 특별 권한을 쓸 수 있어요.');
        dact = { type: act.type, seat: seat, target: numInt(act.target) };
      } else if (act.type === 'powerDone') {
        if (state.phase !== 'power') return fail('지금은 특별 권한 단계가 아니에요.');
        if (seat !== state.president) return fail('의장만 확인할 수 있어요.');
        dact = { type: 'powerDone', seat: seat };
      } else return fail('알 수 없는 동작이에요.');
      ns = DC.dispatch(state, dact, rng || Math.random);
    }

    /* ---------- 25. 국경 검문소 ---------- */
    else if (key === 'sheriffbag') {
      var SB = B.SheriffBag;
      if (state.over) return fail('이미 끝난 게임이에요.');
      if (act.type === 'pack') {
        if (state.phase !== 'pack') return fail('지금은 가방 싸는 단계가 아니에요.');
        var curP = state.turnOrder[state.packIdx];
        if (seat !== curP) return fail('지금은 ' + state.names[curP] + ' 님 순서예요.');
        ns = SB.dispatch(state, { type: 'pack', seat: seat, cards: Array.isArray(act.cards) ? act.cards.map(function (v) { return numInt(v); }) : [], kind: act.kind, bribe: numInt(act.bribe) || 0 }, rng || Math.random);
        if (JSON.stringify(ns) === JSON.stringify(state)) return fail('손에 있는 카드 1~5장을 고르고 합법 물품 종류를 선택해 주세요.');
      } else if (act.type === 'pass' || act.type === 'inspect') {
        if (state.phase !== 'inspect') return fail('지금은 검문 단계가 아니에요.');
        if (seat !== state.sheriff) return fail('보안관만 검문할 수 있어요.');
        ns = SB.dispatch(state, { type: act.type, seat: seat, target: numInt(act.target) }, rng || Math.random);
      } else if (act.type === 'next') {
        if (state.phase !== 'roundEnd') return fail('지금은 라운드 정산 단계가 아니에요.');
        if (!host) return fail('방장만 다음 라운드로 넘길 수 있어요.');
        ns = SB.dispatch(state, { type: 'next' }, rng || Math.random);
      } else return fail('알 수 없는 동작이에요.');
    }

    /* ---------- 26. 폭탄냥이 ---------- */
    else if (key === 'boomcat') {
      var BC = B.BoomCat;
      if (state.over) return fail('이미 끝난 게임이에요.');
      if (act.type === 'play') {
        if (state.phase !== 'play') return fail('지금은 카드를 낼 수 없어요.');
        if (seat !== state.turn) return fail('내 차례가 아니에요.');
        var bca = { type: 'play', seat: seat, card: numInt(act.card) };
        if (act.card2 != null) bca.card2 = numInt(act.card2);
        if (act.target != null) bca.target = numInt(act.target);
        ns = BC.dispatch(state, bca, rng || Math.random);
      } else if (act.type === 'draw') {
        if (state.phase !== 'play') return fail('지금은 카드를 뽑을 수 없어요.');
        if (seat !== state.turn) return fail('내 차례가 아니에요.');
        ns = BC.dispatch(state, { type: 'draw', seat: seat }, rng || Math.random);
      } else if (act.type === 'defuse') {
        if (state.phase !== 'defuse' || !state.pending || state.pending.seat !== seat) return fail('지금은 해체할 수 없어요.');
        ns = BC.dispatch(state, { type: 'defuse', seat: seat }, rng || Math.random);
      } else if (act.type === 'nope' || act.type === 'give' || act.type === 'accept') {
        if (state.phase !== 'response' || !state.pending || state.pending.to !== seat) return fail('지금은 응답할 수 없어요.');
        var bcAct = { type: act.type, seat: seat };
        if (act.type === 'nope' || act.type === 'give') bcAct.card = numInt(act.card);
        ns = BC.dispatch(state, bcAct, rng || Math.random);
      } else return fail('알 수 없는 동작이에요.');
    }

    /* ---------- 27. 숫자 77 ---------- */
    else if (key === 'robo77') {
      var RB = B.Robo77;
      if (state.over) return fail('이미 끝난 게임이에요.');
      if (act.type === 'play') {
        if (seat !== state.turn) return fail('내 차례가 아니에요.');
        if (state.out[seat]) return fail('탈락한 플레이어예요.');
        ns = RB.dispatch(state, { type: 'play', seat: seat, card: numInt(act.card) }, rng || Math.random);
      } else return fail('알 수 없는 동작이에요.');
    }

    /* ---------- 독립 플러그인 (BH_PLUGINS: games9~25 + 향후 추가분 자동) ---------- */
    else if (root.BH_PLUGIN_ADAPTER && root.BH_PLUGIN_ADAPTER.has(key)) {
      var rp = root.BH_PLUGIN_ADAPTER.applyAction(key, state, seat, act, rng || Math.random);
      if (!rp || !rp.ok) return fail((rp && rp.error) || '할 수 없는 동작이에요.');
      ns = rp.state;
    }

    /* ---------- 38종 신작 6종 (games78 어댑터: holdem·avalon·mafia·insider·themind·wordpack) ---------- */
    else if (root.BH_G78 && root.BH_G78.isKey(key)) {
      if (state.over) return fail('이미 끝난 게임이에요.');
      var r78 = root.BH_G78.applyAction(key, state, seat, act, rng || Math.random);
      if (!r78 || !r78.ok) return fail((r78 && r78.error) || '할 수 없는 동작이에요.');
      ns = r78.state;
    }

    else return fail('알 수 없는 게임이에요.');

    if (!ns) return fail(msg || '할 수 없는 동작이에요.');
    if (JSON.stringify(ns) === JSON.stringify(state)) return fail(msg || '상태가 바뀌지 않았어요.');
    var out = clone(room);
    out.state = ns;
    if (B.shapeOfState) out.stateShape = B.shapeOfState(ns);
    out.lastEvent = { t: 'act', by: seat, type: act.type, at: Date.now() };
    touch(out, Date.now());
    return ok({ room: out });
  }

  /* ---------------- room-level host actions ---------------- */
  function restartToLobby(room, actorId) {
    if (!isHost(room, actorId)) return fail('방장만 새 게임을 준비할 수 있어요.');
    var out = clone(room);
    out.status = 'lobby'; out.state = null; out.stateShape = null; out.seatNames = null; out.seatBots = null; out.seatCount = 0;
    out.players.forEach(function (p) { if (!p.bot) p.ready = false; });
    out.lastEvent = { t: 'restart', by: actorId, at: Date.now() };
    touch(out, Date.now());
    return ok({ room: out });
  }
  function again(room, actorId, rng) {
    if (!isHost(room, actorId)) return fail('방장만 다시 시작할 수 있어요.');
    if (room.status !== 'playing') return fail('진행 중인 게임이 없어요.');
    var tmp = clone(room);
    tmp.status = 'lobby'; tmp.state = null;
    return startGame(tmp, actorId, rng);
  }

  /* ---------------- bot driver (host tab) ---------------- */
  function nextBotStep(room) {
    if (!room || room.status !== 'playing' || !room.state) return null;
    var B = E(), s = room.state, key = room.gameKey, bots = room.seatBots || [];
    if (B.healRoomState) s = B.healRoomState(key, s, room.stateShape);
    else if (B.normalizeGameState && (B.NORMALIZE_KEYS || ['worldtrip', 'tilemeld', 'sheriff']).indexOf(key) >= 0) s = B.normalizeGameState(key, s);
    var seatBot = function (i) { return !!bots[i]; };
    var actorFor = function (seat) {
      var p = room.players[seat];
      if (p && p.bot) return p.id;
      return 'botseat:' + seat;
    };
    if (key === 'gomoku') {
      if (s.over) return null;
      var gs = s.turn - 1; if (!seatBot(gs)) return null;
      var mv = B.Gomoku.aiChoose(s); if (!mv) return null;
      return { actorId: actorFor(gs), action: { type: 'place', r: mv.r, c: mv.c } };
    }
    if (key === 'othello') {
      if (s.over) return null;
      var os = s.turn - 1; if (!seatBot(os)) return null;
      var mv2 = B.Othello.aiChoose(s); if (!mv2) return null;
      return { actorId: actorFor(os), action: { type: 'place', r: mv2.r, c: mv2.c } };
    }
    if (key === 'yacht') {
      if (s.over) return null;
      var ys = s.turn; if (!seatBot(ys)) return null;
      if (s.rollsUsed === 0) return { actorId: actorFor(ys), action: { type: 'roll' } };
      if (s.rollsUsed < 3) {
        var holds = B.Yacht.botChooseHolds(s);
        var same = holds.every(function (v, i) { return !!v === !!s.holds[i]; });
        if (!same) return { actorId: actorFor(ys), action: { type: 'setHolds', holds: holds } };
        return { actorId: actorFor(ys), action: { type: 'roll' } };
      }
      var cat = B.Yacht.botChooseCat(s);
      if (!cat) return null;
      return { actorId: actorFor(ys), action: { type: 'score', cat: cat } };
    }
    if (key === 'gems') {
      if (s.over) return null;
      var ms = s.turn; if (!seatBot(ms)) return null;
      return { actorId: actorFor(ms), action: B.Gems.botAction(s) };
    }
    if (key === 'citadel') {
      if (s.phase === 'result' || s.over) return null;
      if (s.phase === 'draft' && s.draft && !s.draft.done) {
        var pk = s.draft.order[s.draft.pickIdx];
        if (seatBot(pk)) return { actorId: actorFor(pk), action: { type: 'draftPick', role: B.Citadel.botDraftPick(s) } };
        return null;
      }
      if (s.phase === 'call') {
        var cr = s.callRole, holder = s.roles[cr];
        if (cr === s.killedRole || holder < 0) return { actorId: room.hostId, action: { type: 'noClaim' } };
        if (seatBot(holder)) return { actorId: actorFor(holder), action: { type: 'claim' } };
        return null;
      }
      if (s.phase === 'act') {
        if (!seatBot(s.actor)) return null;
        var plan = B.Citadel.botPlan(s);
        if (!plan || !plan.length) return { actorId: actorFor(s.actor), action: { type: 'endTurn' } };
        return { actorId: actorFor(s.actor), action: plan[0], fallbackEnd: true };
      }
      return null;
    }
    if (key === 'werewolf') {
      if (s.phase !== 'night') return null;
      var step = s.steps[s.stepIdx];
      var h = B.Werewolf.holderOf(s, step);
      if (h < 0) return { actorId: room.hostId, action: { type: 'nightNext' } };
      return null;
    }
    if (key === 'liarbar') {
      if (s.over || s.phase === 'result') return null;
      if (!seatBot(s.turn)) return null;
      var lba = B.LiarBar.botAction(s, s.turn);
      if (!lba) return null;
      return { actorId: actorFor(s.turn), action: lba };
    }
    if (key === 'court') {
      if (s.over || s.phase === 'result') return null;
      var ctSeat = -1;
      if (s.phase === 'act') ctSeat = s.turn;
      else if (s.phase === 'response' && s.pending) ctSeat = s.pending.respList[s.pending.respIdx];
      else if (s.phase === 'lose' && s.lose) ctSeat = s.lose.seat;
      else if (s.phase === 'exchange' && s.exchange) ctSeat = s.exchange.seat;
      if (ctSeat == null || ctSeat < 0 || !seatBot(ctSeat)) return null;
      var cta2 = B.Court.botAction(s, ctSeat);
      if (!cta2) return null;
      var ctAct = cta2;
      if (cta2.type === 'act') {
        ctAct = { type: cta2.move };
        if (cta2.target != null && cta2.target >= 0) ctAct.target = cta2.target;
      }
      return { actorId: actorFor(ctSeat), action: ctAct };
    }
    if (key === 'letter') {
      if (s.over || s.phase === 'result' || s.phase === 'roundEnd') return null;
      if (s.phase !== 'play' || !seatBot(s.turn)) return null;
      var lta = B.Letter.botAction(s, s.turn);
      if (!lta) return null;
      return { actorId: actorFor(s.turn), action: lta };
    }
    if (key === 'sixline') {
      if (s.over || s.phase === 'result' || s.phase === 'roundEnd') return null;
      if (s.phase === 'choose') {
        for (var sq = 0; sq < s.n; sq++) {
          if (seatBot(sq) && s.picked[sq] == null) {
            var sxa = B.Sixline.botAction(s, sq);
            if (!sxa) return null;
            return { actorId: actorFor(sq), action: sxa };
          }
        }
        return null;
      }
      if (s.phase === 'pickRow' && s.pickRow && seatBot(s.pickRow.seat)) {
        var sxp = B.Sixline.botAction(s, s.pickRow.seat);
        if (!sxp) return null;
        return { actorId: actorFor(s.pickRow.seat), action: sxp };
      }
      return null;
    }
    if (key === 'muffin') {
      if (s.over || s.phase === 'result') return null;
      if (s.phase === 'response' && s.response) {
        if (!seatBot(s.response.target)) return null;
        var mfr = B.Muffin.botAction(s, s.response.target);
        if (!mfr) return null;
        return { actorId: actorFor(s.response.target), action: mfr };
      }
      if (s.phase === 'play') {
        if (!seatBot(s.turn)) return null;
        if (s.actionDone) return null;
        var mfa2 = B.Muffin.botAction(s, s.turn);
        if (!mfa2) return null;
        return { actorId: actorFor(s.turn), action: mfa2 };
      }
      return null;
    }
    if (key === 'roach') {
      if (s.over || s.phase === 'result') return null;
      if (s.phase === 'pass' && seatBot(s.turn)) {
        var ra = B.Roach.botAction(s, s.turn);
        return ra ? { actorId: actorFor(s.turn), action: ra } : null;
      }
      if (s.phase === 'pending' && s.pending && seatBot(s.pending.to)) {
        var ra2 = B.Roach.botAction(s, s.pending.to);
        return ra2 ? { actorId: actorFor(s.pending.to), action: ra2 } : null;
      }
      return null;
    }
    if (key === 'uno') {
      if (s.over || s.phase === 'result') return null;
      if (s.unoPending >= 0 && !s.unoDeclared[s.unoPending]) {
        for (var uj = 0; uj < s.n; uj++) {
          if (uj !== s.unoPending && seatBot(uj)) {
            var ua = B.Uno.botAction(s, uj);
            if (ua) return { actorId: actorFor(uj), action: ua };
          }
        }
        return null;
      }
      if (!seatBot(s.turn)) return null;
      var una = B.Uno.botAction(s, s.turn);
      return una ? { actorId: actorFor(s.turn), action: una } : null;
    }
    if (key === 'casino') {
      if (s.over || s.phase === 'roundEnd' || s.phase === 'result') return null;
      if (!seatBot(s.turn)) return null;
      var caa = B.Casino.botAction(s, s.turn);
      return caa ? { actorId: actorFor(s.turn), action: caa } : null;
    }
    if (key === 'code') {
      if (s.over || s.phase === 'result') return null;
      if (!seatBot(s.turn)) return null;
      var cda = B.Code.botAction(s, s.turn);
      return cda ? { actorId: actorFor(s.turn), action: cda } : null;
    }
    if (key === 'chess') {
      if (s.over) return null;
      var chSeat = s.turn === 'w' ? 0 : 1;
      if (!seatBot(chSeat)) return null;
      var cha = B.Chess.botAction(s, chSeat);
      return cha ? { actorId: actorFor(chSeat), action: cha } : null;
    }
    if (key === 'worldtrip') {
      if (s.over || s.phase === 'result') return null;
      if (!seatBot(s.turn)) return null;
      var wta = B.WorldTrip.botAction(s, s.turn);
      return wta ? { actorId: actorFor(s.turn), action: wta } : null;
    }
    if (key === 'tilemeld') {
      if (s.over || s.phase === 'over') return null;
      if (!seatBot(s.turn)) return null;
      var tma = B.TileMeld.botAction(s, s.turn);
      return tma ? { actorId: actorFor(s.turn), action: tma } : null;
    }
    if (key === 'sheriff') {
      if (s.over || s.phase === 'over') return null;
      if (s.phase === 'respond' && s.pending) {
        if (!seatBot(s.pending.to)) return null;
        var sha1 = B.Sheriff.botAction(s, s.pending.to);
        return sha1 ? { actorId: actorFor(s.pending.to), action: sha1 } : null;
      }
      if (!seatBot(s.turn)) return null;
      var sha2 = B.Sheriff.botAction(s, s.turn);
      return sha2 ? { actorId: actorFor(s.turn), action: sha2 } : null;
    }
    if (key === 'topten' || key === 'adultpack') return null;
    if (key === 'dictator') {
      if (s.over || s.phase === 'result') return null;
      if (s.phase === 'vote') {
        for (var dv = 0; dv < s.n; dv++) {
          if (s.alive[dv] && seatBot(dv) && s.votes[dv] == null) {
            var dva = B.Dictator.botAction(s, dv);
            return dva ? { actorId: actorFor(dv), action: dva } : null;
          }
        }
        return null;
      }
      var dActor = (s.phase === 'chanEnact') ? s.chancellor : s.president;
      if (dActor != null && dActor >= 0 && seatBot(dActor)) {
        var dba = B.Dictator.botAction(s, dActor);
        return dba ? { actorId: actorFor(dActor), action: dba } : null;
      }
      return null;
    }
    if (key === 'sheriffbag') {
      if (s.over || s.phase === 'result' || s.phase === 'roundEnd') return null;
      if (s.phase === 'pack') {
        var sp = s.turnOrder[s.packIdx];
        if (!seatBot(sp)) return null;
        var sba = B.SheriffBag.botAction(s, sp);
        return sba ? { actorId: actorFor(sp), action: sba } : null;
      }
      if (s.phase === 'inspect') {
        if (!seatBot(s.sheriff)) return null;
        var sbi = B.SheriffBag.botAction(s, s.sheriff);
        return sbi ? { actorId: actorFor(s.sheriff), action: sbi } : null;
      }
      return null;
    }
    if (key === 'boomcat') {
      if (s.over || s.phase === 'result') return null;
      if (s.phase === 'defuse' && s.pending) {
        if (!seatBot(s.pending.seat)) return null;
        var bd = B.BoomCat.botAction(s, s.pending.seat);
        return bd ? { actorId: actorFor(s.pending.seat), action: bd } : null;
      }
      if (s.phase === 'response' && s.pending) {
        if (!seatBot(s.pending.to)) return null;
        var br = B.BoomCat.botAction(s, s.pending.to);
        return br ? { actorId: actorFor(s.pending.to), action: br } : null;
      }
      if (s.phase === 'play') {
        if (!seatBot(s.turn)) return null;
        var bp = B.BoomCat.botAction(s, s.turn);
        return bp ? { actorId: actorFor(s.turn), action: bp } : null;
      }
      return null;
    }
    if (key === 'robo77') {
      if (s.over || s.phase === 'result') return null;
      if (!seatBot(s.turn)) return null;
      var rb = B.Robo77.botAction(s, s.turn);
      return rb ? { actorId: actorFor(s.turn), action: rb } : null;
    }
    if (key === 'janggi') {
      if (s.over) return null;
      if (!seatBot(s.turn)) return null;
      var jga = B.Janggi.botAction(s, s.turn);
      return jga ? { actorId: actorFor(s.turn), action: jga } : null;
    }
    if (key === 'baduk') {
      if (s.over) return null;
      if (!seatBot(s.turn - 1)) return null;
      var bda = B.Baduk.botAction(s, s.turn - 1);
      return bda ? { actorId: actorFor(s.turn - 1), action: bda } : null;
    }
    if (key === 'shogi') {
      if (s.over) return null;
      if (!seatBot(s.turn)) return null;
      var sga = B.Shogi.botAction(s, s.turn);
      return sga ? { actorId: actorFor(s.turn), action: sga } : null;
    }
    if (key === 'skull') {
      if (s.over || s.phase === 'over') return null;
      if (!seatBot(s.turn)) return null;
      var ska2 = B.Skull.botAction(s, s.turn);
      return ska2 ? { actorId: actorFor(s.turn), action: ska2 } : null;
    }
    if (key === 'nothanks') {
      if (s.over) return null;
      if (!seatBot(s.turn)) return null;
      var nta = B.NoThanks.botAction(s, s.turn);
      return nta ? { actorId: actorFor(s.turn), action: nta } : null;
    }
    if (root.BH_PLUGIN_ADAPTER && root.BH_PLUGIN_ADAPTER.has(key)) {
      var pstep = root.BH_PLUGIN_ADAPTER.nextBotStep(key, s, seatBot);
      if (!pstep) return null;
      return { actorId: actorFor(pstep.seat), action: pstep.action };
    }
    if (root.BH_G78 && root.BH_G78.isKey(key)) {
      var st78 = root.BH_G78.nextBotStep(key, s, seatBot);
      if (!st78) return null;
      return { actorId: actorFor(st78.seat), action: st78.action };
    }
    return null;
  }

  /* ---------------- seat helpers for UI ---------------- */
  function seatOfPlayer(room, playerId) {
    var i = idxOf(room, playerId);
    if (i >= 0) return i;
    return -1;
  }
  function canStart(room) {
    if (!room || room.status !== 'lobby') return { ok: false, error: '대기실이 아니에요.' };
    var key = room.gameKey; if (!key) return { ok: false, error: '게임을 먼저 골라 주세요.' };
    var g = GAMES[key], ps = room.players;
    if (ps.length < g.min) return { ok: false, error: '최소 ' + g.min + '명이 필요해요 — AI 봇을 채워 보세요.' };
    if (ps.length > g.max) return { ok: false, error: '최대 ' + g.max + '명까지예요 (' + ps.length + '명 있음 — 인원을 줄여 주세요).' };
    if (ps.some(function (p) { return !p.bot && p.id !== room.hostId && !p.ready; })) return { ok: false, error: '준비 완료를 기다리는 중이에요.' };
    if (key === 'werewolf') {
      var verr = E().Werewolf.validateCounts(ps.length, room.setup.counts);
      if (verr) return { ok: false, error: verr };
    }
    if (key === 'spyfall' && room.setup && room.setup.spyCount === 2 && ps.length < 7) {
      return { ok: false, error: '스파이 2명은 7인 이상부터 가능해요.' };
    }
    return { ok: true };
  }

  var API = {
    MAX_PLAYERS: MAX_PLAYERS, CODE_ALPHA: CODE_ALPHA, GAMES: GAMES, GAME_KEYS: GAME_KEYS,
    genCode: genCode, normCode: normCode, validCode: validCode, newId: newId, newToken: newToken, cleanName: cleanName,
    idxOf: idxOf, playerOf: playerOf, findByToken: findByToken, isHost: isHost, seatOfPlayer: seatOfPlayer,
    defaultSetup: defaultSetup, createRoom: createRoom, joinRoom: joinRoom, leaveRoom: leaveRoom, setReady: setReady,
    addBot: addBot, fillBots: fillBots, removeBot: removeBot, setGame: setGame, updateSetup: updateSetup,
    startGame: startGame, applyAction: applyAction, restartToLobby: restartToLobby, again: again,
    nextBotStep: nextBotStep, canStart: canStart
  };
  root.BH_ROOM = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
