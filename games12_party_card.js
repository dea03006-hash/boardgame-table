/* =====================================================================
   GAMES 12 — 🎉 파티·카드·추리 7종 독립 플러그인 모듈 (6차D)
     1. mao            🤫 시크릿 룰 카드 (2~6인)  — 숨겨진 규칙 + 벌점 카드
     2. ten            🔟 텐 (2~5인)              — 합 10 이하 푸시 유어 럭 + 연속 세트 + 경매 와일드
     3. sleepingqueens 👸 잠든 여왕 깨우기 (2~5인) — 합 10 버리기 · 왕/기사/드래곤/수면약/마법봉/어릿광대
     4. passbomb       💣 폭탄 돌리기 (2~6인)     — 초성/음절/주제 제시어 + 숨겨진 시한 카운트다운
     5. chameleon      🦎 카멜레온 (3~8인)        — 4×4 주제 표 + 한 단어 힌트 + 투표 + 역추리
     6. timebomb       🧨 타임밤 (4~8인)          — 해체팀 vs 폭탄팀 · 남의 전선 자르기
     7. mindbug        🧠 마인드버그 (2인)         — 몬스터 덱 결투 + 마인드버그(상대 카드 빼앗기)

   전 게임 ⚡ speed / 👑 classic 2모드 · 봇 AI · 비밀 마스킹(projectForPlayer) · RTDB normalize · JSON 안전 저장 지원.

   Standalone module (parallel-safe — does NOT touch engine.js / protocol.js / app.js / index.html):
     window.BH_G12   /   Node module.exports
   Plugin contract (BH_PLUGINS 호환, 7개 필수 메서드):
     meta, modes, createState(players, setup, rng), applyAction(state, seat, action, rng),
     projectForPlayer(state, seat), normalize(state), nextBotAction(state, seat, rng),
     renderView(state, seat), onAction(state, seat, action)
   Root 가 BH_PLUGINS 를 갖고 있으면 로드 시 7종을 자동 등록한다(이미 있으면 건너뜀).

   모든 테마·문구·몬스터·여왕·주제 표·단어 사전은 오리지널 창작물이며 원작의 고유 일러스트/문구를 베끼지 않았다.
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
  function clampSkill(v, d) { return (typeof v === 'number' && isFinite(v)) ? Math.max(0, Math.min(1, v)) : d; }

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
     1) MAO — 🤫 시크릿 룰 카드  (2~6인)
        기본 카드 룰: 윗장의 문양 또는 숫자가 같으면 내고, 못 내면 한 장 뽑는다.
        숨겨진 비밀 규칙 1~3개(라운드 승자가 새 규칙을 골라 누적) — 위반 시 벌점 카드 1장.
        ⚡ speed: 3장 손패 · 단판 · 규칙 1개  /  👑 classic: 5장 손패 · 3라운드 · 규칙 1→2→3개 누적
     ===================================================================== */
  var MAO_SUITS = ['해', '달', '별', '잎'];
  var MAO_RULES = [
    { id: 'seven', name: '칠 외치기', desc: '숫자 7 카드를 낼 때는 "칠!" 하고 외쳐야 해요' },
    { id: 'moonsilent', name: '달빛 침묵', desc: '달 문양 카드는 조용히(외치지 않고) 내야 해요' },
    { id: 'repeatsilent', name: '같은 숫자 침묵', desc: '앞 카드와 같은 숫자를 낼 때는 조용히 내야 해요' },
    { id: 'starshout', name: '별님 인사', desc: '별 문양 카드를 낼 때는 "안녕!" 하고 인사해야 해요' }
  ];
  function maoRuleById(id) {
    for (var i = 0; i < MAO_RULES.length; i++) if (MAO_RULES[i].id === id) return MAO_RULES[i];
    return null;
  }
  function maoCardSuit(c) { return String(c).charAt(0); }
  function maoCardNum(c) { return Number(String(c).slice(1)) || 0; }
  function maoBuildDeck(r) {
    var d = [];
    for (var s = 0; s < MAO_SUITS.length; s++) for (var n = 1; n <= 9; n++) d.push(MAO_SUITS[s] + n);
    return shuffleArr(d, r);
  }
  function maoViolates(ruleId, card, prevNum, shout) {
    var suit = maoCardSuit(card), n = maoCardNum(card);
    if (ruleId === 'seven') return n === 7 && !shout;
    if (ruleId === 'moonsilent') return suit === '달' && shout;
    if (ruleId === 'repeatsilent') return prevNum > 0 && prevNum === n && shout;
    if (ruleId === 'starshout') return suit === '별' && !shout;
    return false;
  }
  function maoDeal(s, r) {
    var n = s.n;
    var handSize = s.gameMode === 'classic' ? 5 : 3;
    var deck = maoBuildDeck(r);
    var hands = [];
    for (var i = 0; i < n; i++) hands.push([]);
    for (i = 0; i < n; i++) for (var j = 0; j < handSize; j++) hands[i].push(deck.pop());
    var top = deck.pop();
    s.hands = hands;
    s.deck = deck;
    s.pile = [top];
    s.topSuit = maoCardSuit(top);
    s.topNum = maoCardNum(top);
    s.roundPenalties = fill(n, 0);
    s.turnCount = 0;
    s.maxTurns = s.gameMode === 'classic' ? 35 : 25;
    s.phase = 'play';
    s.roundWinner = -1;
    s.turnSeat = s.keeper;
    s.lastEvent = {
      type: 'start', seat: s.keeper, rule: '', card: top,
      msg: '라운드 ' + s.round + ' 시작! 비밀 규칙 ' + s.rules.length + '개 · 첫 카드는 ' + top + ' 카드'
    };
  }
  function maoEndRound(s, winner, r) {
    s.roundWinner = winner;
    s.players[winner].roundWins = num(s.players[winner].roundWins, 0) + 1;
    for (var i = 0; i < s.n; i++) s.players[i].penalty += s.roundPenalties[i];
    s.history.push({ round: s.round, winner: winner, penalty: s.roundPenalties[winner] || 0 });
    if (s.round >= s.totalRounds) {
      var best = -1, bestPen = Infinity;
      for (i = 0; i < s.n; i++) if (s.players[i].penalty < bestPen) { bestPen = s.players[i].penalty; best = i; }
      /* 동률이면 라운드 승수(roundWins)가 많은 좌석이 우승 */
      var bestWins = -1;
      for (i = 0; i < s.n; i++) if (s.players[i].penalty === bestPen && num(s.players[i].roundWins, 0) > bestWins) bestWins = num(s.players[i].roundWins, 0);
      var winners = [];
      for (i = 0; i < s.n; i++) if (s.players[i].penalty === bestPen && num(s.players[i].roundWins, 0) === bestWins) winners.push(i);
      s.phase = 'over';
      s.winner = winners.length === 1 ? winners[0] : -1;
      s.tied = winners.length > 1 ? winners : [];
      s.lastEvent = {
        type: 'end', seat: winners.length === 1 ? winners[0] : -1, rule: '', card: '',
        msg: '게임 종료! 최저 벌점 ' + bestPen + '장 — ' + (winners.length === 1 ? s.players[winners[0]].name + ' 님 승리!' : '공동 우승!')
      };
    } else {
      s.phase = 'roundEnd';
      s.lastEvent = {
        type: 'roundEnd', seat: winner, rule: '', card: '',
        msg: s.players[winner].name + ' 님이 라운드 승리! 다음 라운드에 추가할 새 비밀 규칙을 골라 주세요'
      };
    }
  }
  function maoCreate(players, setup, rng) {
    var r = rng || Math.random;
    setup = setup || {};
    var ro = roster(players, setup, 2, 6);
    var gameMode = modeOf(setup);
    var n = ro.n;
    var playersArr = [];
    for (var i = 0; i < n; i++) playersArr.push({ name: ro.names[i], bot: !!ro.bots[i], penalty: 0, roundWins: 0 });
    var first = MAO_RULES[pickIdx(r, MAO_RULES.length)];
    var s = {
      v: VERSION, key: 'mao', gameMode: gameMode, n: n,
      players: playersArr,
      hands: [], deck: [], pile: [],
      topSuit: '', topNum: 0,
      turnSeat: 0,
      rules: [first.id], revealed: [], keeper: 0,
      phase: 'play', round: 1, totalRounds: gameMode === 'classic' ? 3 : 1,
      roundWinner: -1,
      penalties: fill(n, 0), roundPenalties: fill(n, 0),
      history: [],
      turnCount: 0, maxTurns: gameMode === 'classic' ? 35 : 25,
      seq: 0, winner: -1, tied: [],
      lastEvent: { type: '', seat: -1, rule: '', card: '', msg: '' },
      botSkill: clampSkill(setup.botSkill, 0.7)
    };
    maoDeal(s, r);
    return s;
  }
  function maoApply(state, seat, action, rng) {
    var r = rng || Math.random;
    if (!state || typeof state !== 'object') return { ok: false, error: 'bad_state' };
    if (!action || typeof action !== 'object') return badAction(state);
    if (state.phase === 'over') return { ok: false, error: 'game_over', state: state };
    var s = clone(state);
    seat = Number(seat);
    if (!(seat >= 0 && seat < s.n)) return { ok: false, error: 'bad_seat', state: state };
    var type = action.type || action.act || '';

    if (s.phase === 'roundEnd') {
      if (type !== 'nextRound' && type !== 'next') return { ok: false, error: 'bad_phase', state: state };
      if (s.round >= s.totalRounds) return { ok: false, error: 'bad_phase', state: state };
      if (seat !== s.roundWinner) return { ok: false, error: 'not_round_winner', state: state };
      var rid = String(action.ruleId != null ? action.ruleId : (action.rule != null ? action.rule : ''));
      if (!maoRuleById(rid) || s.rules.indexOf(rid) >= 0) return { ok: false, error: 'bad_rule', state: state };
      s.rules.push(rid);
      s.round += 1;
      s.keeper = s.roundWinner;
      s.roundWinner = -1;
      maoDeal(s, r);
      bumpSeq(s);
      return okState(s);
    }
    if (s.phase !== 'play') return { ok: false, error: 'bad_phase', state: state };
    if (seat !== s.turnSeat) return { ok: false, error: 'not_your_turn', state: state };

    if (type === 'play') {
      var card = String(action.card == null ? '' : action.card);
      var hi = s.hands[seat].indexOf(card);
      if (hi < 0) return { ok: false, error: 'card_not_in_hand', state: state };
      var suit = maoCardSuit(card), cnum = maoCardNum(card);
      if (!(suit === s.topSuit || cnum === s.topNum)) return { ok: false, error: 'illegal_play', state: state };
      var shout = !!action.shout;
      var prevNum = s.topNum;
      s.hands[seat].splice(hi, 1);
      s.pile.push(card);
      s.topSuit = suit; s.topNum = cnum;
      var violated = [];
      for (var k = 0; k < s.rules.length; k++) {
        var ruleId = s.rules[k];
        if (maoViolates(ruleId, card, prevNum, shout)) {
          violated.push(ruleId);
          s.penalties[seat] += 1;
          s.roundPenalties[seat] += 1;
          if (s.hands[seat].length === 0 && violated.length === 1 && s.deck.length === 0) {
            /* 덱이 비었으면 벌점 카드는 벌점 기록만 */
          }
          if (s.deck.length) s.hands[seat].push(s.deck.pop());
          if (s.revealed.indexOf(ruleId) < 0) s.revealed.push(ruleId);
        }
      }
      s.turnCount += 1;
      var ev = { type: 'play', seat: seat, rule: violated.length ? violated[0] : '', card: card, msg: '' };
      if (violated.length) {
        var rl = maoRuleById(violated[0]);
        ev.msg = s.players[seat].name + ' 님이 「' + (rl ? rl.name : violated[0]) + '」 규칙을 어겨 벌점 카드 ' + violated.length + '장!';
      } else {
        ev.msg = s.players[seat].name + ' 님이 ' + card + ' 카드를 냈어요' + (shout ? ' (' + (cnum === 7 ? '"칠!"' : suit === '별' ? '"안녕!"' : '외침!') + ')' : ' (조용히)');
      }
      s.lastEvent = ev;
      if (s.hands[seat].length === 0) {
        maoEndRound(s, seat, r);
        bumpSeq(s);
        return okState(s);
      }
      if (s.turnCount >= s.maxTurns) {
        var best = 0;
        for (var i2 = 0; i2 < s.n; i2++) if (s.hands[i2].length < s.hands[best].length) best = i2;
        s.lastEvent.msg += ' (턴 제한 — 남은 카드가 가장 적은 ' + s.players[best].name + ' 님이 라운드 승리)';
        maoEndRound(s, best, r);
        bumpSeq(s);
        return okState(s);
      }
      s.turnSeat = (seat + 1) % s.n;
      bumpSeq(s);
      return okState(s);
    }

    if (type === 'draw') {
      if (s.deck.length) s.hands[seat].push(s.deck.pop());
      s.turnCount += 1;
      s.lastEvent = { type: 'draw', seat: seat, rule: '', card: '', msg: s.players[seat].name + ' 님이 카드를 한 장 뽑았어요' };
      if (s.turnCount >= s.maxTurns) {
        var best2 = 0;
        for (var i3 = 0; i3 < s.n; i3++) if (s.hands[i3].length < s.hands[best2].length) best2 = i3;
        maoEndRound(s, best2, r);
        bumpSeq(s);
        return okState(s);
      }
      s.turnSeat = (seat + 1) % s.n;
      bumpSeq(s);
      return okState(s);
    }
    return badAction(state);
  }
  function maoProject(state, seat) {
    if (!state || typeof state !== 'object') return null;
    var p = clone(state);
    var n = p.n;
    var sv = (typeof seat === 'number' && seat >= 0 && seat < n) ? seat : -1;
    var showRules = sv === state.keeper || state.phase === 'roundEnd' || state.phase === 'over';
    for (var i = 0; i < n; i++) if (i !== sv) p.hands[i] = [];
    p.deck = [];
    p.deckCount = state.deck.length;
    p.handCounts = state.hands.map(function (h) { return h.length; });
    p.rulePool = MAO_RULES.map(function (rl) { return { id: rl.id, name: rl.name, desc: rl.desc }; });
    p.rules = state.rules.map(function (id) {
      var known = showRules || state.revealed.indexOf(id) >= 0;
      if (known) {
        var rl = maoRuleById(id);
        return { id: id, name: rl ? rl.name : id, desc: rl ? rl.desc : '' };
      }
      return { id: '', name: '비밀 규칙', desc: '아직 밝혀지지 않았어요' };
    });
    p.viewer = sv;
    p.isKeeper = sv >= 0 && sv === state.keeper;
    p.hand = sv >= 0 ? state.hands[sv].slice() : [];
    p.myTurn = p.phase === 'play' && sv >= 0 && state.turnSeat === sv;
    p.playable = [];
    if (sv >= 0) {
      for (var j = 0; j < state.hands[sv].length; j++) {
        var c = state.hands[sv][j];
        if (maoCardSuit(c) === state.topSuit || maoCardNum(c) === state.topNum) p.playable.push(c);
      }
    }
    p.canPickRule = p.phase === 'roundEnd' && sv === state.roundWinner;
    p.nextRuleChoices = p.canPickRule ? MAO_RULES.filter(function (rl) { return state.rules.indexOf(rl.id) < 0; }).map(function (rl) { return rl.id; }) : [];
    return p;
  }
  function maoNormalize(st) {
    if (!st || typeof st !== 'object') return null;
    var s = clone(st);
    s.v = VERSION; s.key = 'mao';
    s.gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
    s.totalRounds = s.gameMode === 'classic' ? 3 : 1;
    s.round = clampInt(s.round, 1, s.totalRounds, 1);
    s.phase = ['play', 'roundEnd', 'over'].indexOf(s.phase) >= 0 ? s.phase : 'play';
    s.players = toArr(s.players).map(function (p) {
      p = (p && typeof p === 'object') ? p : {};
      return { name: String(p.name == null ? '플레이어' : p.name), bot: !!p.bot, penalty: num(p.penalty, 0), roundWins: num(p.roundWins, 0) };
    });
    if (!s.players.length) s.players = [{ name: '플레이어1', bot: false, penalty: 0, roundWins: 0 }, { name: '플레이어2', bot: false, penalty: 0, roundWins: 0 }];
    s.n = s.players.length;
    var n = s.n;
    s.hands = seatArr(s.hands, n, function (i, h) { return toArr(h).map(function (c) { return String(c == null ? '' : c); }); });
    s.deck = toArr(s.deck).map(function (c) { return String(c == null ? '' : c); });
    s.pile = toArr(s.pile).map(function (c) { return String(c == null ? '' : c); });
    s.topSuit = String(s.topSuit == null ? '' : s.topSuit);
    s.topNum = num(s.topNum, 0);
    s.turnSeat = clampInt(s.turnSeat, 0, n - 1, 0);
    s.rules = toArr(s.rules).map(function (x) { return String(x == null ? '' : x); });
    s.revealed = toArr(s.revealed).map(function (x) { return String(x == null ? '' : x); });
    s.keeper = clampInt(s.keeper, 0, n - 1, 0);
    s.roundWinner = num(s.roundWinner, -1);
    s.penalties = seatArr(s.penalties, n, function (i, v) { return num(v, 0); });
    s.roundPenalties = seatArr(s.roundPenalties, n, function (i, v) { return num(v, 0); });
    s.history = toArr(s.history).map(function (h) {
      h = (h && typeof h === 'object') ? h : {};
      return { round: num(h.round, 0), winner: num(h.winner, -1), penalty: num(h.penalty, 0) };
    });
    s.turnCount = num(s.turnCount, 0);
    s.maxTurns = num(s.maxTurns, s.gameMode === 'classic' ? 35 : 25);
    s.seq = num(s.seq, 0);
    s.winner = num(s.winner, -1);
    s.tied = toArr(s.tied).map(function (x) { return num(x, 0); });
    var le = (s.lastEvent && typeof s.lastEvent === 'object') ? s.lastEvent : {};
    s.lastEvent = { type: String(le.type == null ? '' : le.type), seat: num(le.seat, -1), rule: String(le.rule == null ? '' : le.rule), card: String(le.card == null ? '' : le.card), msg: String(le.msg == null ? '' : le.msg) };
    s.botSkill = clampSkill(s.botSkill, 0.7);
    return s;
  }
  function maoBot(state, seat, rng) {
    var r = rng || Math.random;
    if (!state || state.phase === 'over') return null;
    seat = Number(seat);
    if (state.phase === 'roundEnd') {
      if (seat !== state.roundWinner) return null;
      var avail = MAO_RULES.filter(function (rl) { return state.rules.indexOf(rl.id) < 0; });
      if (!avail.length) return null;
      return { type: 'nextRound', ruleId: avail[pickIdx(r, avail.length)].id };
    }
    if (state.phase !== 'play' || seat !== state.turnSeat) return null;
    var hand = state.hands[seat] || [];
    var playable = hand.filter(function (c) { return maoCardSuit(c) === state.topSuit || maoCardNum(c) === state.topNum; });
    if (!playable.length) return { type: 'draw' };
    var keeper = seat === state.keeper;
    var revealed = state.revealed || [];
    function known(rid) { return keeper || revealed.indexOf(rid) >= 0; }
    var skill = typeof state.botSkill === 'number' ? state.botSkill : 0.7;
    var safeOpts = [], riskyOpts = [];
    for (var i = 0; i < playable.length; i++) {
      var card = playable[i];
      var n = maoCardNum(card), suit = maoCardSuit(card), prev = state.topNum;
      var mustShout = false, mustSilent = false;
      for (var k = 0; k < state.rules.length; k++) {
        var rid = state.rules[k];
        if (!known(rid)) continue;
        if ((rid === 'seven' && n === 7) || (rid === 'starshout' && suit === '별')) mustShout = true;
        if ((rid === 'moonsilent' && suit === '달') || (rid === 'repeatsilent' && prev === n)) mustSilent = true;
      }
      if (mustShout && mustSilent) { riskyOpts.push({ card: card, shout: true }); continue; }
      var shout;
      if (mustShout) shout = true;
      else if (mustSilent) shout = false;
      else shout = r() < (0.35 + 0.2 * (1 - skill)) * 0.6; /* 알 수 없는 규칙에 대한 눈치 */
      safeOpts.push({ card: card, shout: shout });
    }
    var pick = safeOpts.length ? safeOpts[pickIdx(r, safeOpts.length)] : riskyOpts[pickIdx(r, riskyOpts.length)];
    return { type: 'play', card: pick.card, shout: !!pick.shout };
  }
  var META_MAO = {
    key: 'mao', name: '시크릿 룰 카드', emoji: '🤫',
    genre: 'party', genreName: '파티·블러프',
    min: 2, max: 6, minP: 2, maxP: 6, bots: true, botTarget: 4, minutes: 10, isNew: true,
    desc: '숨겨진 비밀 규칙을 눈치로 익혀 가며 내는 카드 파티 게임',
    intro: '윗장과 같은 문양이나 숫자의 카드를 냅니다. 하지만 이 게임엔 아무도 모르는 비밀 규칙이 숨어 있어요. 7을 낼 땐 "칠!", 달 카드는 조용히, 같은 숫자는 침묵… 규칙을 어기면 벌점 카드가 따라옵니다. 라운드 승자가 다음 비밀 규칙을 고릅니다.',
    tags: ['마오', '비밀규칙', '카드', '파티', '블러프', '눈치', '2~6인', 'mao'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '3장 손패 · 단판 · 비밀 규칙 1개' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '5장 손패 · 3라운드 · 규칙 1→2→3개 누적' }
    }
  };
  var PLUGIN_MAO = buildPlugin(META_MAO, {
    createState: maoCreate, applyAction: maoApply, projectForPlayer: maoProject,
    normalize: maoNormalize, nextBotAction: maoBot
  });

  /* =====================================================================
     2) TEN — 🔟 텐 (숫자 푸시 유어 럭)  (2~5인)
        색·숫자(1~9) 카드를 뽑아 합이 10 이하일 때 멈춰 수집, 넘으면 버스트(공개 시장행).
        같은 색 1~9 연속 세트 점수(3연속+), 경매로 와일드카드(+3점, 낙찰가만큼 점수 차감).
        ⚡ speed: 2색 18장 + 와일드 1 · 1턴씩  /  👑 classic: 3색 27장 + 와일드 2 · 2턴씩
     ===================================================================== */
  var TEN_COLORS = ['해', '달', '별'];
  var TEN_MAX_BID = 5;
  function tenCardNum(c) { return c === '무지개' ? 0 : (Number(String(c).slice(1)) || 0); }
  function tenBuildDeck(gameMode, r) {
    var colors = gameMode === 'classic' ? TEN_COLORS : ['해', '달'];
    var deck = [];
    for (var ci = 0; ci < colors.length; ci++) for (var n = 1; n <= 9; n++) deck.push(colors[ci] + n);
    return shuffleArr(deck, r);
  }
  function tenScore(cards) {
    var wild = 0, byColor = {};
    for (var i = 0; i < cards.length; i++) {
      var c = cards[i];
      if (c === '무지개') { wild++; continue; }
      var color = c.charAt(0), n = Number(c.slice(1));
      if (!byColor[color]) byColor[color] = {};
      byColor[color][n] = true;
    }
    var pts = 0;
    for (var col in byColor) {
      if (!Object.prototype.hasOwnProperty.call(byColor, col)) continue;
      var nums = Object.keys(byColor[col]).map(Number).sort(function (a, b) { return a - b; });
      var best = 0, run = 0, prev = -99;
      for (var j = 0; j < nums.length; j++) {
        if (nums[j] === prev + 1) run += 1; else run = 1;
        if (run > best) best = run;
        prev = nums[j];
      }
      if (best >= 3) pts += best + (best === 9 ? 3 : 0);
    }
    pts += wild * 3;
    return pts;
  }
  function tenStartAuction(s) {
    var start = s.auctionRound % s.n;
    s.order = [];
    for (var k = 0; k < s.n; k++) s.order.push((start + k) % s.n);
    s.bidTurnIdx = 0;
    s.bids = fill(s.n, -1);
    s.phase = 'auction';
  }
  function tenCreate(players, setup, rng) {
    var r = rng || Math.random;
    setup = setup || {};
    var ro = roster(players, setup, 2, 5);
    var gameMode = modeOf(setup);
    var n = ro.n;
    var playersArr = [];
    for (var i = 0; i < n; i++) playersArr.push({ name: ro.names[i], bot: !!ro.bots[i], collection: [], spent: 0 });
    var s = {
      v: VERSION, key: 'ten', gameMode: gameMode, n: n,
      players: playersArr,
      deck: tenBuildDeck(gameMode, r), market: [],
      wildTotal: gameMode === 'classic' ? 2 : 1,
      auctionRound: 0, order: [], bidTurnIdx: 0, bids: fill(n, -1),
      turnSeat: 0,
      turnsLeft: fill(n, gameMode === 'classic' ? 2 : 1),
      run: [], runSum: 0,
      phase: 'auction',
      scores: fill(n, 0),
      seq: 0, winner: -1, tied: [],
      lastEvent: { type: '', seat: -1, msg: '' }
    };
    tenStartAuction(s);
    return s;
  }
  function tenFinalize(s) {
    var best = -1, winners = [];
    for (var i = 0; i < s.n; i++) {
      var sc = tenScore(s.players[i].collection) - s.players[i].spent;
      s.scores[i] = sc;
      if (sc > best) { best = sc; winners = [i]; }
      else if (sc === best) winners.push(i);
    }
    s.phase = 'over';
    s.winner = winners.length === 1 ? winners[0] : -1;
    s.tied = winners.length > 1 ? winners : [];
    s.lastEvent = { type: 'end', seat: s.winner, msg: '게임 종료! 최고 점수 ' + best + '점' };
  }
  function tenEndTurn(s, r) {
    var seat = s.turnSeat;
    s.turnsLeft[seat] -= 1;
    var next = -1;
    for (var k = 1; k <= s.n; k++) {
      var cand = (seat + k) % s.n;
      if (s.turnsLeft[cand] > 0) { next = cand; break; }
    }
    if (next < 0) { tenFinalize(s); return; }
    s.turnSeat = next;
    s.run = [];
    s.runSum = 0;
  }
  function tenApply(state, seat, action, rng) {
    var r = rng || Math.random;
    if (!state || typeof state !== 'object') return { ok: false, error: 'bad_state' };
    if (!action || typeof action !== 'object') return badAction(state);
    if (state.phase === 'over') return { ok: false, error: 'game_over', state: state };
    var s = clone(state);
    seat = Number(seat);
    if (!(seat >= 0 && seat < s.n)) return { ok: false, error: 'bad_seat', state: state };
    var type = action.type || action.act || '';

    if (s.phase === 'auction') {
      if (type !== 'bid') return { ok: false, error: 'bad_phase', state: state };
      var bidSeat = s.order[s.bidTurnIdx];
      if (seat !== bidSeat) return { ok: false, error: 'not_your_turn', state: state };
      var amt = num(action.amount != null ? action.amount : action.bid, -1);
      if (!(amt >= 0 && amt <= TEN_MAX_BID)) return { ok: false, error: 'bad_bid', state: state };
      s.bids[seat] = amt;
      s.bidTurnIdx += 1;
      if (s.bidTurnIdx < s.n) { bumpSeq(s); return okState(s); }
      var bestSeat = s.order[0], best = -1;
      for (var k = 0; k < s.n; k++) {
        var st = s.order[k];
        if (s.bids[st] > best) { best = s.bids[st]; bestSeat = st; }
      }
      s.players[bestSeat].collection.push('무지개');
      s.players[bestSeat].spent += best;
      s.lastEvent = { type: 'auction', seat: bestSeat, msg: '와일드카드 「무지개」 경매 — ' + s.players[bestSeat].name + ' 님이 ' + best + '점에 낙찰!' };
      s.auctionRound += 1;
      if (s.auctionRound < s.wildTotal) {
        tenStartAuction(s);
      } else {
        s.phase = 'turn';
        s.turnSeat = 0;
        s.run = [];
        s.runSum = 0;
      }
      bumpSeq(s);
      return okState(s);
    }
    if (s.phase !== 'turn') return { ok: false, error: 'bad_phase', state: state };
    if (seat !== s.turnSeat) return { ok: false, error: 'not_your_turn', state: state };

    if (type === 'draw') {
      if (!s.deck.length && s.market.length) {
        s.deck = shuffleArr(s.market.slice(), r);
        s.market = [];
      }
      if (!s.deck.length) {
        s.lastEvent = { type: 'stop', seat: seat, msg: '남은 카드가 없어 턴이 끝났어요' };
        tenEndTurn(s, r);
        bumpSeq(s);
        return okState(s);
      }
      var card = s.deck.pop();
      s.run.push(card);
      s.runSum += tenCardNum(card);
      var ev = { type: 'draw', seat: seat, msg: '' };
      if (s.runSum === 10) {
        for (var i = 0; i < s.run.length; i++) s.players[seat].collection.push(s.run[i]);
        ev.msg = '정확히 10! 자동 수집 — ' + s.run.join(', ');
        s.run = []; s.runSum = 0;
        s.lastEvent = ev;
        tenEndTurn(s, r);
      } else if (s.runSum > 10) {
        var busted = s.run.slice();
        for (var j = 0; j < busted.length; j++) s.market.push(busted[j]);
        ev.type = 'bust';
        ev.msg = '합 ' + s.runSum + ' 초과! 버스트 — ' + busted.join(', ') + ' 가 공개 시장으로';
        s.run = []; s.runSum = 0;
        s.lastEvent = ev;
        tenEndTurn(s, r);
      } else {
        ev.msg = card + ' 뽑음 (현재 합 ' + s.runSum + ')';
        s.lastEvent = ev;
      }
      bumpSeq(s);
      return okState(s);
    }
    if (type === 'stop' || type === 'bank') {
      var banked = s.run.slice();
      for (var b = 0; b < banked.length; b++) s.players[seat].collection.push(banked[b]);
      s.lastEvent = { type: 'stop', seat: seat, msg: banked.length ? '멈춰서 수집! 합 ' + s.runSum + ' — ' + banked.join(', ') : '빈손으로 턴 종료' };
      s.run = []; s.runSum = 0;
      tenEndTurn(s, r);
      bumpSeq(s);
      return okState(s);
    }
    return badAction(state);
  }
  function tenProject(state, seat) {
    if (!state || typeof state !== 'object') return null;
    var p = clone(state);
    var sv = (typeof seat === 'number' && seat >= 0 && seat < p.n) ? seat : -1;
    p.deck = [];
    p.deckCount = state.deck.length;
    p.viewer = sv;
    var bidSeat = p.phase === 'auction' ? state.order[state.bidTurnIdx] : -1;
    p.bidSeat = bidSeat;
    p.canBid = p.phase === 'auction' && sv >= 0 && sv === bidSeat;
    p.myTurn = p.phase === 'turn' && sv >= 0 && state.turnSeat === sv;
    p.canDraw = p.myTurn;
    p.canStop = p.myTurn;
    p.wildLeft = state.wildTotal - state.auctionRound;
    return p;
  }
  function tenNormalize(st) {
    if (!st || typeof st !== 'object') return null;
    var s = clone(st);
    s.v = VERSION; s.key = 'ten';
    s.gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
    s.phase = ['auction', 'turn', 'over'].indexOf(s.phase) >= 0 ? s.phase : 'auction';
    s.players = toArr(s.players).map(function (p) {
      p = (p && typeof p === 'object') ? p : {};
      return {
        name: String(p.name == null ? '플레이어' : p.name), bot: !!p.bot,
        collection: toArr(p.collection).map(function (c) { return String(c == null ? '' : c); }),
        spent: num(p.spent, 0)
      };
    });
    if (!s.players.length) s.players = [{ name: '플레이어1', bot: false, collection: [], spent: 0 }, { name: '플레이어2', bot: false, collection: [], spent: 0 }];
    s.n = s.players.length;
    var n = s.n;
    s.deck = toArr(s.deck).map(function (c) { return String(c == null ? '' : c); });
    s.market = toArr(s.market).map(function (c) { return String(c == null ? '' : c); });
    s.wildTotal = Math.max(1, num(s.wildTotal, s.gameMode === 'classic' ? 2 : 1));
    s.auctionRound = clampInt(s.auctionRound, 0, s.wildTotal, 0);
    s.order = seatArr(s.order, n, function (i, v) { return clampInt(v, 0, n - 1, i); });
    s.bidTurnIdx = clampInt(s.bidTurnIdx, 0, n, 0);
    s.bids = seatArr(s.bids, n, function (i, v) { return num(v, -1); });
    s.turnSeat = clampInt(s.turnSeat, 0, n - 1, 0);
    s.turnsLeft = seatArr(s.turnsLeft, n, function (i, v) { return num(v, 0); });
    s.run = toArr(s.run).map(function (c) { return String(c == null ? '' : c); });
    s.runSum = num(s.runSum, 0);
    s.scores = seatArr(s.scores, n, function (i, v) { return num(v, 0); });
    s.seq = num(s.seq, 0);
    s.winner = num(s.winner, -1);
    s.tied = toArr(s.tied).map(function (x) { return num(x, 0); });
    var le = (s.lastEvent && typeof s.lastEvent === 'object') ? s.lastEvent : {};
    s.lastEvent = { type: String(le.type == null ? '' : le.type), seat: num(le.seat, -1), msg: String(le.msg == null ? '' : le.msg) };
    return s;
  }
  function tenBot(state, seat, rng) {
    var r = rng || Math.random;
    if (!state || state.phase === 'over') return null;
    seat = Number(seat);
    if (state.phase === 'auction') {
      var bidSeat = state.order[state.bidTurnIdx];
      if (seat !== bidSeat) return null;
      var amount = r() < 0.4 ? (1 + pickIdx(r, 2)) : 0;
      return { type: 'bid', amount: amount };
    }
    if (state.phase === 'turn') {
      if (seat !== state.turnSeat) return null;
      if (state.runSum === 0) return { type: 'draw' };
      if (state.runSum >= 6) return { type: 'stop' };
      if (!state.deck.length && !state.market.length) return { type: 'stop' };
      return { type: 'draw' };
    }
    return null;
  }
  var META_TEN = {
    key: 'ten', name: '텐', emoji: '🔟',
    genre: 'push', genreName: '푸시 유어 럭',
    min: 2, max: 5, minP: 2, maxP: 5, bots: true, botTarget: 4, minutes: 10, isNew: true,
    desc: '합이 10을 넘지 않게 카드를 뽑아 멈추는 푸시 유어 럭 수집 게임',
    intro: '색·숫자 카드를 한 장씩 뽑아 합이 10 이하일 때 멈추면 그 카드들을 수집! 10을 넘기면 버스트로 전부 공개 시장에 넘어갑니다. 모은 카드로 같은 색 1~9 연속 세트를 만들면 점수, 경매로 얻는 와일드카드는 +3점입니다.',
    tags: ['텐', '숫자', '푸시유어럭', '세트', '경매', '와일드', '카드', '2~5인', 'ten'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '소형 덱(2색 18장 + 와일드 1) · 플레이어당 1턴' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '풀 덱(3색 27장 + 와일드 2) · 플레이어당 2턴' }
    }
  };
  var PLUGIN_TEN = buildPlugin(META_TEN, {
    createState: tenCreate, applyAction: tenApply, projectForPlayer: tenProject,
    normalize: tenNormalize, nextBotAction: tenBot
  });

  /* =====================================================================
     3) SLEEPING QUEENS — 👸 잠든 여왕 깨우기  (2~5인)
        중앙의 여왕 12장(5~20점). 숫자 카드 덧셈 10 버리기로 여왕 교체.
        왕(깨우기)·기사(훔치기)·드래곤(기사 방어)·수면약(재우기)·마법봉(수면약 방어)·어릿광대(운빨).
        ⚡ speed: 여왕 3장 또는 30점  /  👑 classic: 여왕 5장 또는 50점
     ===================================================================== */
  var SQ_QUEEN_PTS = [5, 5, 10, 10, 10, 15, 15, 15, 20, 20, 20, 20];
  var SQ_SPECIAL_COUNTS = { king: 4, knight: 4, dragon: 3, potion: 4, wand: 4, jester: 3 };
  var SQ_SPECIAL_NAMES = { king: '왕', knight: '기사', dragon: '드래곤', potion: '수면약', wand: '마법봉', jester: '어릿광대' };
  function sqIsNum(c) { return /^[1-9]$/.test(String(c)); }
  function sqCardName(c) { return sqIsNum(c) ? (c + ' 카드') : (SQ_SPECIAL_NAMES[c] || String(c)); }
  function sqBuildDeck(r) {
    var d = [];
    for (var n = 1; n <= 9; n++) for (var k = 0; k < 4; k++) d.push(String(n));
    for (var key in SQ_SPECIAL_COUNTS) {
      if (!Object.prototype.hasOwnProperty.call(SQ_SPECIAL_COUNTS, key)) continue;
      for (var j = 0; j < SQ_SPECIAL_COUNTS[key]; j++) d.push(key);
    }
    return shuffleArr(d, r);
  }
  function sqMakeQueens() {
    var out = [];
    for (var i = 0; i < SQ_QUEEN_PTS.length; i++) out.push({ id: 'q' + i, pts: SQ_QUEEN_PTS[i] });
    return out;
  }
  function sqPoints(queens) { var t = 0; for (var i = 0; i < queens.length; i++) t += num(queens[i].pts, 0); return t; }
  function sqBeginTurn(s, r, seat) {
    s.turnSeat = seat;
    if (!s.deck.length && s.discardPile.length) {
      s.deck = shuffleArr(s.discardPile.slice(), r);
      s.discardPile = [];
    }
    if (s.deck.length) s.hands[seat].push(s.deck.pop());
    s.phase = 'turn';
  }
  function sqFinish(s, winner) {
    s.phase = 'over';
    s.winner = winner;
    s.tied = [];
  }
  function sqFinishByBest(s) {
    var best = -1, bestKey = -1, winners = [];
    for (var i = 0; i < s.n; i++) {
      var pts = sqPoints(s.players[i].queens);
      var key = pts * 100 + s.players[i].queens.length;
      if (key > bestKey) { bestKey = key; best = i; winners = [i]; }
      else if (key === bestKey) winners.push(i);
    }
    s.phase = 'over';
    s.winner = winners.length === 1 ? winners[0] : -1;
    s.tied = winners.length > 1 ? winners : [];
    s.lastEvent = { type: 'end', seat: s.winner, msg: '턴 제한 종료! 가장 많은 점수 ' + sqPoints(s.players[best].queens) + '점' };
  }
  function sqCreate(players, setup, rng) {
    var r = rng || Math.random;
    setup = setup || {};
    var ro = roster(players, setup, 2, 5);
    var gameMode = modeOf(setup);
    var n = ro.n;
    var handSize = gameMode === 'classic' ? 5 : 4;
    var deck = sqBuildDeck(r);
    var playersArr = [], hands = [];
    for (var i = 0; i < n; i++) { playersArr.push({ name: ro.names[i], bot: !!ro.bots[i], queens: [] }); hands.push([]); }
    /* 1번 좌석은 첫 턴 자동 드로우가 있으므로 1장 적게 나눠 준다 → 시작 턴 손패가 모두 같아짐 */
    for (i = 0; i < n; i++) {
      var dealCount = (i === 0) ? Math.max(0, handSize - 1) : handSize;
      for (var j = 0; j < dealCount; j++) hands[i].push(deck.pop());
    }
    var s = {
      v: VERSION, key: 'sleepingqueens', gameMode: gameMode, n: n,
      players: playersArr,
      hands: hands, deck: deck, discardPile: [],
      queenRow: shuffleArr(sqMakeQueens(), r),
      targetQueens: gameMode === 'classic' ? 5 : 3,
      targetPoints: gameMode === 'classic' ? 50 : 30,
      knightGuard: fill(n, 0), potionGuard: fill(n, 0),
      turnSeat: 0, phase: 'turn', turnCount: 0, maxTurns: gameMode === 'classic' ? 70 : 40,
      seq: 0, winner: -1, tied: [],
      lastEvent: { type: '', seat: -1, msg: '' }
    };
    sqBeginTurn(s, r, 0);
    s.lastEvent = { type: 'start', seat: 0, msg: '잠든 여왕을 깨워 모으세요! 여왕 ' + s.targetQueens + '장 또는 ' + s.targetPoints + '점' };
    return s;
  }
  function sqRowIndex(s, queenId) {
    for (var i = 0; i < s.queenRow.length; i++) if (s.queenRow[i].id === queenId) return i;
    return -1;
  }
  function sqPlayerQueenIndex(pl, queenId) {
    for (var i = 0; i < pl.queens.length; i++) if (pl.queens[i].id === queenId) return i;
    return -1;
  }
  function sqApply(state, seat, action, rng) {
    var r = rng || Math.random;
    if (!state || typeof state !== 'object') return { ok: false, error: 'bad_state' };
    if (!action || typeof action !== 'object') return badAction(state);
    if (state.phase === 'over') return { ok: false, error: 'game_over', state: state };
    if (state.phase !== 'turn') return { ok: false, error: 'bad_phase', state: state };
    var s = clone(state);
    seat = Number(seat);
    if (!(seat >= 0 && seat < s.n)) return { ok: false, error: 'bad_seat', state: state };
    if (seat !== s.turnSeat) return { ok: false, error: 'not_your_turn', state: state };
    var type = action.type || action.act || '';
    var hand = s.hands[seat];
    var myName = s.players[seat].name;

    if (type === 'pass') {
      s.lastEvent = { type: 'pass', seat: seat, msg: myName + ' 님이 턴을 넘겼어요' };
    } else if (type === 'discard') {
      var rawIdxs = toArr(action.cards);
      var idxs = [], seen = {};
      for (var a = 0; a < rawIdxs.length; a++) {
        var ix = num(rawIdxs[a], -1);
        if (!(ix >= 0 && ix < hand.length) || seen[ix]) return { ok: false, error: 'bad_cards', state: state };
        seen[ix] = true; idxs.push(ix);
      }
      if (idxs.length < 2) return { ok: false, error: 'need_more_cards', state: state };
      var sum = 0;
      for (var b = 0; b < idxs.length; b++) {
        if (!sqIsNum(hand[idxs[b]])) return { ok: false, error: 'not_number', state: state };
        sum += Number(hand[idxs[b]]);
      }
      if (sum !== 10) return { ok: false, error: 'sum_not_ten', state: state };
      var queenId = String(action.queenId == null ? '' : action.queenId);
      var tgt = action.target != null ? num(action.target, -1) : -1;
      var useRow = idxs.length === 2 || tgt < 0;
      var peak = -1;
      if (useRow) {
        peak = sqRowIndex(s, queenId);
        if (peak < 0) return { ok: false, error: 'bad_queen', state: state };
      } else {
        if (!(tgt >= 0 && tgt < s.n) || tgt === seat) return { ok: false, error: 'bad_target', state: state };
        peak = sqPlayerQueenIndex(s.players[tgt], queenId);
        if (peak < 0) return { ok: false, error: 'bad_queen', state: state };
      }
      idxs.sort(function (x, y) { return y - x; });
      for (var c = 0; c < idxs.length; c++) {
        var card = hand.splice(idxs[c], 1)[0];
        s.discardPile.push(card);
      }
      if (useRow) {
        var q = s.queenRow.splice(peak, 1)[0];
        s.players[seat].queens.push(q);
        s.lastEvent = { type: 'discard', seat: seat, msg: myName + ' 님이 합 10 버리기! ' + q.pts + '점 여왕을 깨웠어요' };
      } else {
        var tname = s.players[tgt].name;
        if (s.knightGuard[tgt] > 0) {
          s.knightGuard[tgt] -= 1;
          s.lastEvent = { type: 'blocked', seat: seat, msg: tname + ' 님의 드래곤이 기사를 막았어요!' };
        } else {
          var q2 = s.players[tgt].queens.splice(peak, 1)[0];
          s.players[seat].queens.push(q2);
          s.lastEvent = { type: 'discard', seat: seat, msg: myName + ' 님이 합 10 버리기로 ' + tname + ' 님의 ' + q2.pts + '점 여왕을 빼앗았어요!' };
        }
      }
    } else if (type === 'special') {
      var cardIdx = num(action.cardIdx != null ? action.cardIdx : action.idx, -1);
      if (!(cardIdx >= 0 && cardIdx < hand.length)) return { ok: false, error: 'bad_card', state: state };
      var scard = hand[cardIdx];
      if (sqIsNum(scard)) return { ok: false, error: 'not_special', state: state };
      var queenId2 = String(action.queenId == null ? '' : action.queenId);
      var tgt2 = action.target != null ? num(action.target, -1) : -1;
      var rowAt = -1, stealAt = -1;
      if (scard === 'king') {
        rowAt = sqRowIndex(s, queenId2);
        if (rowAt < 0) return { ok: false, error: 'bad_queen', state: state };
      } else if (scard === 'knight' || scard === 'potion') {
        if (!(tgt2 >= 0 && tgt2 < s.n) || tgt2 === seat) return { ok: false, error: 'bad_target', state: state };
        stealAt = sqPlayerQueenIndex(s.players[tgt2], queenId2);
        if (stealAt < 0) return { ok: false, error: 'bad_queen', state: state };
      } else if (scard === 'jester') {
        if (!s.queenRow.length) return { ok: false, error: 'no_queen', state: state };
      }
      hand.splice(cardIdx, 1);
      s.discardPile.push(scard);
      if (scard === 'king') {
        var qk = s.queenRow.splice(rowAt, 1)[0];
        s.players[seat].queens.push(qk);
        s.lastEvent = { type: 'special', seat: seat, msg: myName + ' 님이 왕을 내어 ' + qk.pts + '점 여왕을 깨웠어요' };
      } else if (scard === 'knight') {
        var tn = s.players[tgt2].name;
        if (s.knightGuard[tgt2] > 0) {
          s.knightGuard[tgt2] -= 1;
          s.lastEvent = { type: 'blocked', seat: seat, msg: tn + ' 님의 드래곤이 기사를 막았어요!' };
        } else {
          var qn = s.players[tgt2].queens.splice(stealAt, 1)[0];
          s.players[seat].queens.push(qn);
          s.lastEvent = { type: 'special', seat: seat, msg: myName + ' 님이 기사로 ' + tn + ' 님의 ' + qn.pts + '점 여왕을 빼앗았어요!' };
        }
      } else if (scard === 'jester') {
        var ji = pickIdx(r, s.queenRow.length);
        var qj = s.queenRow.splice(ji, 1)[0];
        s.players[seat].queens.push(qj);
        s.lastEvent = { type: 'special', seat: seat, msg: myName + ' 님이 어릿광대의 운으로 ' + qj.pts + '점 여왕을 얻었어요!' };
      } else if (scard === 'dragon') {
        s.knightGuard[seat] += 1;
        s.lastEvent = { type: 'special', seat: seat, msg: myName + ' 님이 드래곤을 불러 기사 공격을 대비했어요' };
      } else if (scard === 'wand') {
        s.potionGuard[seat] += 1;
        s.lastEvent = { type: 'special', seat: seat, msg: myName + ' 님이 마법봉으로 수면약을 대비했어요' };
      } else if (scard === 'potion') {
        var tn2 = s.players[tgt2].name;
        if (s.potionGuard[tgt2] > 0) {
          s.potionGuard[tgt2] -= 1;
          s.lastEvent = { type: 'blocked', seat: seat, msg: tn2 + ' 님의 마법봉이 수면약을 막았어요!' };
        } else {
          var qp = s.players[tgt2].queens.splice(stealAt, 1)[0];
          s.queenRow.push(qp);
          s.lastEvent = { type: 'special', seat: seat, msg: myName + ' 님이 수면약으로 ' + tn2 + ' 님의 ' + qp.pts + '점 여왕을 다시 재웠어요!' };
        }
      }
    } else {
      return badAction(state);
    }

    /* 승리 판정 */
    var me = s.players[seat];
    if (me.queens.length >= s.targetQueens || sqPoints(me.queens) >= s.targetPoints) {
      sqFinish(s, seat);
      s.lastEvent.msg = myName + ' 님이 여왕 ' + me.queens.length + '장 · ' + sqPoints(me.queens) + '점으로 승리!';
      bumpSeq(s);
      return okState(s);
    }
    s.turnCount += 1;
    if (s.turnCount >= s.maxTurns) {
      sqFinishByBest(s);
      bumpSeq(s);
      return okState(s);
    }
    sqBeginTurn(s, r, (seat + 1) % s.n);
    bumpSeq(s);
    return okState(s);
  }
  function sqProject(state, seat) {
    if (!state || typeof state !== 'object') return null;
    var p = clone(state);
    var n = p.n;
    var sv = (typeof seat === 'number' && seat >= 0 && seat < n) ? seat : -1;
    for (var i = 0; i < n; i++) if (i !== sv) p.hands[i] = [];
    p.deck = [];
    p.deckCount = state.deck.length;
    p.handCounts = state.hands.map(function (h) { return h.length; });
    p.viewer = sv;
    p.myHand = sv >= 0 ? state.hands[sv].slice() : [];
    p.myTurn = p.phase === 'turn' && sv >= 0 && state.turnSeat === sv;
    p.myPoints = sv >= 0 ? sqPoints(state.players[sv].queens) : 0;
    p.myQueenCount = sv >= 0 ? state.players[sv].queens.length : 0;
    return p;
  }
  function sqNormalize(st) {
    if (!st || typeof st !== 'object') return null;
    var s = clone(st);
    s.v = VERSION; s.key = 'sleepingqueens';
    s.gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
    s.phase = ['turn', 'over'].indexOf(s.phase) >= 0 ? s.phase : 'turn';
    s.players = toArr(s.players).map(function (p) {
      p = (p && typeof p === 'object') ? p : {};
      return {
        name: String(p.name == null ? '플레이어' : p.name), bot: !!p.bot,
        queens: toArr(p.queens).map(function (q) { q = (q && typeof q === 'object') ? q : {}; return { id: String(q.id == null ? '' : q.id), pts: num(q.pts, 0) }; })
      };
    });
    if (!s.players.length) s.players = [{ name: '플레이어1', bot: false, queens: [] }, { name: '플레이어2', bot: false, queens: [] }];
    s.n = s.players.length;
    var n = s.n;
    s.hands = seatArr(s.hands, n, function (i, h) { return toArr(h).map(function (c) { return String(c == null ? '' : c); }); });
    s.deck = toArr(s.deck).map(function (c) { return String(c == null ? '' : c); });
    s.discardPile = toArr(s.discardPile).map(function (c) { return String(c == null ? '' : c); });
    s.queenRow = toArr(s.queenRow).map(function (q) { q = (q && typeof q === 'object') ? q : {}; return { id: String(q.id == null ? '' : q.id), pts: num(q.pts, 0) }; });
    s.targetQueens = Math.max(1, num(s.targetQueens, s.gameMode === 'classic' ? 5 : 3));
    s.targetPoints = Math.max(10, num(s.targetPoints, s.gameMode === 'classic' ? 50 : 30));
    s.knightGuard = seatArr(s.knightGuard, n, function (i, v) { return num(v, 0); });
    s.potionGuard = seatArr(s.potionGuard, n, function (i, v) { return num(v, 0); });
    s.turnSeat = clampInt(s.turnSeat, 0, n - 1, 0);
    s.turnCount = num(s.turnCount, 0);
    s.maxTurns = num(s.maxTurns, s.gameMode === 'classic' ? 70 : 40);
    s.seq = num(s.seq, 0);
    s.winner = num(s.winner, -1);
    s.tied = toArr(s.tied).map(function (x) { return num(x, 0); });
    var le = (s.lastEvent && typeof s.lastEvent === 'object') ? s.lastEvent : {};
    s.lastEvent = { type: String(le.type == null ? '' : le.type), seat: num(le.seat, -1), msg: String(le.msg == null ? '' : le.msg) };
    return s;
  }
  function sqBot(state, seat, rng) {
    var r = rng || Math.random;
    if (!state || state.phase !== 'turn') return null;
    seat = Number(seat);
    if (seat !== state.turnSeat) return null;
    var hand = state.hands[seat] || [];
    var row = state.queenRow || [];
    var n = state.n;
    var i, j, k;
    function idxOf(card) { return hand.indexOf(card); }
    function bestRowQueen() {
      var bi = -1, bp = -1;
      for (i = 0; i < row.length; i++) if (row[i].pts > bp) { bp = row[i].pts; bi = i; }
      return bi >= 0 ? row[bi].id : '';
    }
    function bestSteal(guardKey, avoidGuard) {
      var bestT = -1, bestQ = '', bestP = -1;
      for (var t = 0; t < n; t++) {
        if (t === seat) continue;
        var qs = state.players[t].queens || [];
        var guard = state[guardKey][t] || 0;
        for (var q = 0; q < qs.length; q++) {
          var score = qs[q].pts - (avoidGuard && guard > 0 ? 100 : 0);
          if (score > bestP) { bestP = score; bestT = t; bestQ = qs[q].id; }
        }
      }
      return bestT >= 0 ? { target: bestT, queenId: bestQ } : null;
    }
    /* 1. 왕 + 중앙 여왕 */
    if (idxOf('king') >= 0 && row.length) return { type: 'special', cardIdx: idxOf('king'), queenId: bestRowQueen() };
    /* 2. 어릿광대 + 중앙 여왕 */
    if (idxOf('jester') >= 0 && row.length) return { type: 'special', cardIdx: idxOf('jester') };
    /* 3. 기사 */
    if (idxOf('knight') >= 0) {
      var ks = bestSteal('knightGuard', true);
      if (ks) return { type: 'special', cardIdx: idxOf('knight'), target: ks.target, queenId: ks.queenId };
    }
    /* 4. 수면약 */
    if (idxOf('potion') >= 0) {
      var ps = bestSteal('potionGuard', true);
      if (ps) return { type: 'special', cardIdx: idxOf('potion'), target: ps.target, queenId: ps.queenId };
    }
    /* 5. 합 10 두 장 버리기 (중앙 여왕) */
    var numIdx = [];
    for (i = 0; i < hand.length; i++) if (sqIsNum(hand[i])) numIdx.push(i);
    if (row.length) {
      for (i = 0; i < numIdx.length; i++) for (j = i + 1; j < numIdx.length; j++) {
        if (Number(hand[numIdx[i]]) + Number(hand[numIdx[j]]) === 10) {
          return { type: 'discard', cards: [numIdx[i], numIdx[j]], queenId: bestRowQueen() };
        }
      }
    }
    /* 6. 합 10 세 장 이상 버리기 (상대 여왕 빼앗기) */
    var st = bestSteal('knightGuard', true);
    if (st) {
      for (i = 0; i < numIdx.length && i < 12; i++) for (j = i + 1; j < numIdx.length && j < 12; j++) for (k = j + 1; k < numIdx.length && k < 12; k++) {
        if (Number(hand[numIdx[i]]) + Number(hand[numIdx[j]]) + Number(hand[numIdx[k]]) === 10) {
          return { type: 'discard', cards: [numIdx[i], numIdx[j], numIdx[k]], target: st.target, queenId: st.queenId };
        }
      }
    }
    /* 7. 방어 카드 */
    if (idxOf('dragon') >= 0 && (state.knightGuard[seat] || 0) < 1 && (state.knightGuard[seat] || 0) + 1 <= 1) return { type: 'special', cardIdx: idxOf('dragon') };
    if (idxOf('wand') >= 0 && (state.potionGuard[seat] || 0) < 1) return { type: 'special', cardIdx: idxOf('wand') };
    return { type: 'pass' };
  }
  var META_SQ = {
    key: 'sleepingqueens', name: '잠든 여왕 깨우기', emoji: '👸',
    genre: 'card', genreName: '카드·세트',
    min: 2, max: 5, minP: 2, maxP: 5, bots: true, botTarget: 4, minutes: 12, isNew: true,
    desc: '숫자 카드 합 10 버리기로 잠든 여왕을 깨워 모으는 카드 게임',
    intro: '중앙에 잠든 여왕 12장(5~20점)이 놓여 있어요. 합이 10이 되는 숫자 카드를 버리면 여왕 한 장을 깨워 가질 수 있고, 세 장 이상을 버리면 상대 여왕을 뺏어요. 왕·기사·드래곤·수면약·마법봉·어릿광대가 판을 흔듭니다!',
    tags: ['여왕', '카드', '합10', '세트', '왕', '기사', '드래곤', '2~5인', 'sleepingqueens'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '여왕 3장 또는 30점 · 빠른 승부' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '여왕 5장 또는 50점 · 정통 승부' }
    }
  };
  var PLUGIN_SQ = buildPlugin(META_SQ, {
    createState: sqCreate, applyAction: sqApply, projectForPlayer: sqProject,
    normalize: sqNormalize, nextBotAction: sqBot
  });

  /* =====================================================================
     4) PASSBOMB — 💣 폭탄 돌리기  (2~6인)
        한국어 초성/음절/주제 제시어를 보고 중복 없는 단어 제출 성공 → 다음 사람에게 패스.
        숨겨진 시한(턴 수)이 0이 된 뒤 폭탄을 넘겨받은 사람, 또는 상태 초과/중복/오답 시 폭발(목숨 −1).
        ⚡ speed: 목숨 1개 · 짧은 시한(3~5턴)  /  👑 classic: 목숨 3개 · 시한(4~7턴)
     ===================================================================== */
  var PB_CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  function hangulChosung(word) {
    var out = '';
    for (var i = 0; i < word.length; i++) {
      var c = word.charCodeAt(i);
      if (c >= 0xAC00 && c <= 0xD7A3) out += PB_CHO.charAt(Math.floor((c - 0xAC00) / 588));
    }
    return out;
  }
  var PB_RAW = [
    ['동물', '고양이 강아지 호랑이 사자 코끼리 기린 펭귄 토끼 여우 늑대 곰 다람쥐 두더지 고릴라 악어 하마 얼룩말 캥거루 판다 수달 독수리 참새 비둘기 까치 부엉이 올빼미 거북이 개구리 물고기 상어 고래 문어 오징어 새우 나비 개미 무당벌레 잠자리 메뚜기 사슴 낙타 침팬지 코뿔소 표범 치타 고슴도치 너구리 두루미 앵무새 공작 타조 물개 돌고래 불가사리 해파리 병아리 송아지 망아지 다슬기 잉어'],
    ['음식', '김치 비빔밥 떡볶이 김밥 라면 불고기 삼계탕 냉면 만두 피자 치킨 햄버거 샌드위치 스파게티 카레 짜장면 짬뽕 순두부 된장찌개 김치찌개 부침개 빈대떡 호떡 붕어빵 계란말이 두부 달걀 국수 수제비 칼국수 우동 초밥 돈가스 튀김 떡국 팥죽 식혜 갈비탕 설렁탕 곰탕 육개장 감자탕 닭갈비 보쌈 족발 순대 콩나물 시금치 상추 배추 오이 당근 감자 고구마 양파 마늘 버섯 보리 계란 소금 우유 주스 수프'],
    ['과일', '사과 포도 복숭아 딸기 수박 참외 멜론 바나나 오렌지 귤 키위 망고 파인애플 체리 자두 살구 앵두 석류 무화과 아보카도 블루베리 라즈베리 코코넛'],
    ['탈것', '자전거 자동차 기차 비행기 버스 지하철 트럭 오토바이 택시 기관차 소방차 구급차 경찰차 트랙터 굴착기 포클레인 헬리콥터 로켓 우주선 잠수함 요트 카약 썰매 마차 인력거 리어카 손수레 전동차 고속열차 모노레일 케이블카 곤돌라 열기구 행글라이더 스쿠터 세그웨이 탱크'],
    ['물건', '가위 연필 지우개 볼펜 공책 책상 의자 침대 소파 냉장고 세탁기 청소기 선풍기 에어컨 텔레비전 컴퓨터 키보드 마우스 휴대폰 전화기 시계 거울 칫솔 치약 수건 우산 지갑 가방 열쇠 자물쇠 망치 드라이버 삽 도끼 사다리 밧줄 상자 바구니 컵 접시 숟가락 젓가락 냄비 프라이팬 주전자 항아리 촛불 랜턴 손전등 배터리 스피커 헤드폰 카메라 액자 달력 주걱 지게 조각 교재 수첩 그릇'],
    ['자연', '하늘 구름 바다 호수 들판 숲 나무 꽃잎 풀잎 돌멩이 모래 흙먼지 폭포 계곡 동굴 사막 초원 늪지대 빙하 화산 일출 일몰 노을 은하수 혜성 행성 태양 지구 달빛 별빛 봄바람 여름밤 가을비 겨울눈 햇살 무지개 번개 천둥 안개 이슬 서리 정글'],
    ['장소', '학교 병원 도서관 시장 공원 운동장 놀이터 백화점 식당 카페 서점 영화관 미술관 박물관 극장 방송국 소방서 경찰서 우체국 은행 약국 미용실 세탁소 목욕탕 수영장 체육관 동물원 식물원 수족관 유원지 공항 항구 기차역 터미널 지하철역 광장 다리 터널 골목 교차로 해변 등산로 사찰 교회 경주 회사 입구 시청 거리 현관'],
    ['직업', '선생님 의사 간호사 경찰관 소방관 요리사 제빵사 농부 어부 목수 화가 가수 배우 감독 작가 기자 변호사 판사 회계사 번역가 통역사 사진작가 디자이너 프로그래머 과학자 연구원 우주비행사 조종사 승무원 기관사 운전사 집배원 미용사 이발사 정원사 사서 교수 학자 발명가 탐험가 운동선수 코치 심판 지휘자 음악가 무용가 조각가 건축가'],
    ['운동', '축구 야구 농구 배구 테니스 탁구 배드민턴 수영 달리기 줄넘기 등산 낚시 스키 스케이트 골프 볼링 양궁 펜싱 유도 태권도 씨름 권투 복싱 레슬링 체조 마라톤 사이클 스노보드 서핑 카누 승마 핸드볼 피구 족구 사격'],
    ['악기', '피아노 기타 바이올린 첼로 비올라 플루트 클라리넷 색소폰 트럼펫 트롬본 튜바 드럼 장구 꽹과리 가야금 거문고 해금 대금 피리 아코디언 하모니카 실로폰 마림바 팀파니 심벌즈 탬버린 오르간 하프 만돌린 밴조 우쿨렐레 악기'],
    ['옷', '셔츠 바지 치마 원피스 재킷 코트 조끼 스웨터 가디건 넥타이 스카프 장갑 양말 신발 운동화 구두 부츠 샌들 슬리퍼 모자 안경 선글라스 우비 잠옷 수영복 유니폼 앞치마 벨트 단추 지퍼 주머니'],
    ['사람', '가족 친구 부모 형제 자매 삼촌 이모 고모 조카 사촌 할머니 할아버지 아버지 어머니 동생 언니 오빠 누나 신랑 신부 아기 어른 아이 청소년 손님 친척 이웃 선배 후배 주인 유아 학생']
  ];
  var PB_DICT = [];
  (function () {
    for (var i = 0; i < PB_RAW.length; i++) {
      var cat = PB_RAW[i][0];
      var words = PB_RAW[i][1].split(/\s+/);
      for (var j = 0; j < words.length; j++) if (words[j] && words[j].length >= 2) PB_DICT.push([words[j], cat]);
    }
  })();
  var PB_SET = {}, PB_CAT = {}, PB_BY_CHO = {}, PB_BY_SYL = {}, PB_WORD_LIST = [];
  (function () {
    for (var i = 0; i < PB_DICT.length; i++) {
      var w = PB_DICT[i][0], cat = PB_DICT[i][1];
      if (PB_SET[w]) continue;
      PB_SET[w] = cat;
      PB_WORD_LIST.push(w);
      if (!PB_CAT[cat]) PB_CAT[cat] = [];
      PB_CAT[cat].push(w);
      var cho = hangulChosung(w);
      if (!PB_BY_CHO[cho]) PB_BY_CHO[cho] = [];
      PB_BY_CHO[cho].push(w);
      var seenSyl = {};
      for (var k = 0; k < w.length; k++) {
        var ch = w.charAt(k);
        if (seenSyl[ch]) continue;
        seenSyl[ch] = true;
        if (!PB_BY_SYL[ch]) PB_BY_SYL[ch] = [];
        PB_BY_SYL[ch].push(w);
      }
    }
  })();
  var PB_PROMPTS = [];
  (function () {
    var cho;
    for (cho in PB_BY_CHO) {
      if (!Object.prototype.hasOwnProperty.call(PB_BY_CHO, cho)) continue;
      if (PB_BY_CHO[cho].length >= 8 && cho.length >= 2) {
        PB_PROMPTS.push({ id: 'chosung:' + cho, type: 'chosung', key: cho, label: '초성 「' + cho + '」 (' + cho.length + '글자) 낱말' });
      }
    }
    var syl;
    for (syl in PB_BY_SYL) {
      if (!Object.prototype.hasOwnProperty.call(PB_BY_SYL, syl)) continue;
      if (PB_BY_SYL[syl].length >= 10) {
        PB_PROMPTS.push({ id: 'contains:' + syl, type: 'contains', key: syl, label: '「' + syl + '」가 들어가는 낱말' });
      }
    }
    var cat;
    for (cat in PB_CAT) {
      if (!Object.prototype.hasOwnProperty.call(PB_CAT, cat)) continue;
      if (PB_CAT[cat].length >= 10) {
        PB_PROMPTS.push({ id: 'category:' + cat, type: 'category', key: cat, label: '주제 「' + cat + '」 낱말' });
      }
    }
  })();
  function pbPromptMatches(prompt, word) {
    if (!prompt || !word) return false;
    if (prompt.type === 'chosung') return hangulChosung(word) === prompt.key;
    if (prompt.type === 'contains') return word.indexOf(prompt.key) >= 0;
    if (prompt.type === 'category') return PB_SET[word] === prompt.key;
    return false;
  }
  function pbPromptCandidates(prompt) {
    var out = [];
    if (!prompt) return out;
    for (var i = 0; i < PB_WORD_LIST.length; i++) if (pbPromptMatches(prompt, PB_WORD_LIST[i])) out.push(PB_WORD_LIST[i]);
    return out;
  }
  function pbNextAliveSeat(s, fromSeat) {
    for (var k = 1; k <= s.n; k++) {
      var seat = (fromSeat + k) % s.n;
      if (s.alive[seat]) return seat;
    }
    return fromSeat;
  }
  function pbStartRound(s, r) {
    var pool = [];
    for (var i = 0; i < PB_PROMPTS.length; i++) if (s.usedPrompts.indexOf(PB_PROMPTS[i].id) < 0) pool.push(PB_PROMPTS[i]);
    if (!pool.length) { s.usedPrompts = []; pool = PB_PROMPTS.slice(); }
    var prompt = pool[pickIdx(r, pool.length)];
    s.usedPrompts.push(prompt.id);
    s.prompt = { type: prompt.type, key: prompt.key, label: prompt.label };
    s.promptId = prompt.id;
    s.usedWords = [];
    s.fuse = s.fuseMin + pickIdx(r, s.fuseMax - s.fuseMin + 1);
    s.turnSeat = s.roundStartSeat;
    s.phase = 'play';
    s.lastEvent = { type: 'start', seat: s.turnSeat, victim: -1, word: '', msg: '제시어 — ' + prompt.label + ' · 폭탄을 넘겨라!' };
  }
  function pbFinalize(s) {
    var aliveSeats = [], best = -1, winners = [];
    for (var i = 0; i < s.n; i++) if (s.alive[i]) aliveSeats.push(i);
    s.phase = 'over';
    if (aliveSeats.length === 1) {
      s.winner = aliveSeats[0];
      s.tied = [];
      s.lastEvent.msg = '게임 종료! 마지막까지 살아남은 ' + s.players[aliveSeats[0]].name + ' 님 승리!';
      return;
    }
    if (aliveSeats.length > 1) {
      for (var a = 0; a < aliveSeats.length; a++) {
        var si = aliveSeats[a];
        if (s.lives[si] > best) { best = s.lives[si]; winners = [si]; }
        else if (s.lives[si] === best) winners.push(si);
      }
      s.winner = winners.length === 1 ? winners[0] : -1;
      s.tied = winners.length > 1 ? winners : [];
      s.lastEvent.msg = '게임 종료! 최다 목숨 ' + best + '개 — ' + (winners.length === 1 ? s.players[winners[0]].name + ' 님 승리!' : '공동 우승!');
      return;
    }
    s.winner = -1; s.tied = [];
  }
  function pbBoom(s, victim, ev, r) {
    s.lives[victim] = Math.max(0, s.lives[victim] - 1);
    if (s.lives[victim] <= 0) s.alive[victim] = false;
    s.lastEvent = ev;
    var aliveCount = 0;
    for (var i = 0; i < s.n; i++) if (s.alive[i]) aliveCount += 1;
    if (aliveCount <= 1) { pbFinalize(s); return; }
    if (s.round >= s.maxRounds) {
      var aliveSeats = [], best = -1, winners = [];
      for (i = 0; i < s.n; i++) if (s.alive[i]) aliveSeats.push(i);
      for (var a = 0; a < aliveSeats.length; a++) {
        var si = aliveSeats[a];
        if (s.lives[si] > best) { best = s.lives[si]; winners = [si]; }
        else if (s.lives[si] === best) winners.push(si);
      }
      s.phase = 'over';
      s.winner = winners.length === 1 ? winners[0] : -1;
      s.tied = winners.length > 1 ? winners : [];
      return;
    }
    s.phase = 'roundEnd';
  }
  function pbCreate(players, setup, rng) {
    var r = rng || Math.random;
    setup = setup || {};
    var ro = roster(players, setup, 2, 6);
    var gameMode = modeOf(setup);
    var n = ro.n;
    var playersArr = [];
    for (var i = 0; i < n; i++) playersArr.push({ name: ro.names[i], bot: !!ro.bots[i] });
    var s = {
      v: VERSION, key: 'passbomb', gameMode: gameMode, n: n,
      players: playersArr,
      lives: fill(n, gameMode === 'classic' ? 3 : 1),
      alive: fill(n, true),
      phase: 'play', round: 1, maxRounds: gameMode === 'classic' ? 20 : 10,
      roundStartSeat: 0, turnSeat: 0,
      prompt: { type: '', key: '', label: '' }, promptId: '',
      usedWords: [], usedPrompts: [],
      fuse: 0, fuseMin: gameMode === 'classic' ? 4 : 3, fuseMax: gameMode === 'classic' ? 7 : 5,
      seq: 0, winner: -1, tied: [],
      lastEvent: { type: '', seat: -1, victim: -1, word: '', msg: '' }
    };
    pbStartRound(s, r);
    return s;
  }
  function pbApply(state, seat, action, rng) {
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
      s.round += 1;
      var nxt = pbNextAliveSeat(s, s.roundStartSeat);
      if (nxt < 0) nxt = 0;
      s.roundStartSeat = nxt;
      pbStartRound(s, r);
      bumpSeq(s);
      return okState(s);
    }
    if (s.phase !== 'play') return { ok: false, error: 'bad_phase', state: state };
    if (seat !== s.turnSeat) return { ok: false, error: 'not_your_turn', state: state };

    if (type === 'word' || type === 'submit' || type === 'answer') {
      var raw = action.text != null ? action.text : (action.word != null ? action.word : '');
      var text = String(raw).replace(/\s+/g, '');
      var reason = '';
      if (!text) reason = 'empty';
      else if (!PB_SET[text]) reason = 'not_in_dict';
      else if (!pbPromptMatches(s.prompt, text)) reason = 'not_match';
      else if (s.usedWords.indexOf(text) >= 0) reason = 'duplicate';
      if (reason) {
        var why = reason === 'duplicate' ? '중복된 단어' : (reason === 'not_match' ? '제시어와 안 맞는 단어' : (reason === 'not_in_dict' ? '사전에 없는 단어' : '빈 답'));
        var ev = { type: 'boom', seat: seat, victim: seat, word: text, msg: why + '! ' + s.players[seat].name + ' 님 손에서 폭탄이 터졌어요!' };
        pbBoom(s, seat, ev, r);
        bumpSeq(s);
        return { ok: true, state: s, boom: true, reason: reason };
      }
      s.usedWords.push(text);
      s.fuse -= 1;
      if (s.fuse <= 0) {
        var victim = pbNextAliveSeat(s, seat);
        var ev2 = { type: 'boom', seat: seat, victim: victim, word: text, msg: '「' + text + '」 성공! 하지만 시한이 다 되어 폭탄이 ' + s.players[victim].name + ' 님 손에서 터졌어요!' };
        pbBoom(s, victim, ev2, r);
      } else {
        s.turnSeat = pbNextAliveSeat(s, seat);
        s.lastEvent = { type: 'pass', seat: seat, victim: -1, word: text, msg: s.players[seat].name + ' 님이 「' + text + '」 성공! 다음 사람에게 폭탄을 넘겼어요' };
      }
      bumpSeq(s);
      return okState(s);
    }
    if (type === 'timeout' || type === 'giveup') {
      var ev3 = { type: 'boom', seat: seat, victim: seat, word: '', msg: '시간 초과! ' + s.players[seat].name + ' 님 손에서 폭탄이 터졌어요!' };
      pbBoom(s, seat, ev3, r);
      bumpSeq(s);
      return { ok: true, state: s, boom: true, reason: 'timeout' };
    }
    return badAction(state);
  }
  function pbProject(state, seat) {
    if (!state || typeof state !== 'object') return null;
    var p = clone(state);
    var sv = (typeof seat === 'number' && seat >= 0 && seat < p.n) ? seat : -1;
    p.fuse = -1;
    p.fuseHidden = true;
    p.fuseRange = { min: state.fuseMin, max: state.fuseMax };
    p.viewer = sv;
    p.myTurn = p.phase === 'play' && sv >= 0 && state.turnSeat === sv;
    p.canSubmit = p.myTurn;
    p.myLives = sv >= 0 ? state.lives[sv] : 0;
    var ac = 0;
    for (var i = 0; i < state.alive.length; i++) if (state.alive[i]) ac += 1;
    p.aliveCount = ac;
    return p;
  }
  function pbNormalize(st) {
    if (!st || typeof st !== 'object') return null;
    var s = clone(st);
    s.v = VERSION; s.key = 'passbomb';
    s.gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
    s.phase = ['play', 'roundEnd', 'over'].indexOf(s.phase) >= 0 ? s.phase : 'play';
    s.players = toArr(s.players).map(function (p) {
      p = (p && typeof p === 'object') ? p : {};
      return { name: String(p.name == null ? '플레이어' : p.name), bot: !!p.bot };
    });
    if (!s.players.length) s.players = [{ name: '플레이어1', bot: false }, { name: '플레이어2', bot: false }];
    s.n = s.players.length;
    var n = s.n;
    s.lives = seatArr(s.lives, n, function (i, v) { return Math.max(0, num(v, 0)); });
    s.alive = seatArr(s.alive, n, function (i, v) { return typeof v === 'boolean' ? v : (num(v, 0) !== 0); });
    s.round = Math.max(1, num(s.round, 1));
    s.maxRounds = Math.max(1, num(s.maxRounds, s.gameMode === 'classic' ? 20 : 10));
    s.roundStartSeat = clampInt(s.roundStartSeat, 0, n - 1, 0);
    s.turnSeat = clampInt(s.turnSeat, 0, n - 1, 0);
    var pr = (s.prompt && typeof s.prompt === 'object') ? s.prompt : {};
    s.prompt = { type: String(pr.type == null ? '' : pr.type), key: String(pr.key == null ? '' : pr.key), label: String(pr.label == null ? '' : pr.label) };
    s.promptId = String(s.promptId == null ? '' : s.promptId);
    s.usedWords = toArr(s.usedWords).map(function (x) { return String(x == null ? '' : x); });
    s.usedPrompts = toArr(s.usedPrompts).map(function (x) { return String(x == null ? '' : x); });
    s.fuse = num(s.fuse, 0);
    s.fuseMin = Math.max(1, num(s.fuseMin, s.gameMode === 'classic' ? 4 : 3));
    s.fuseMax = Math.max(s.fuseMin, num(s.fuseMax, s.gameMode === 'classic' ? 7 : 5));
    s.seq = num(s.seq, 0);
    s.winner = num(s.winner, -1);
    s.tied = toArr(s.tied).map(function (x) { return num(x, 0); });
    var le = (s.lastEvent && typeof s.lastEvent === 'object') ? s.lastEvent : {};
    s.lastEvent = { type: String(le.type == null ? '' : le.type), seat: num(le.seat, -1), victim: num(le.victim, -1), word: String(le.word == null ? '' : le.word), msg: String(le.msg == null ? '' : le.msg) };
    return s;
  }
  function pbBot(state, seat, rng) {
    var r = rng || Math.random;
    if (!state || state.phase === 'over') return null;
    seat = Number(seat);
    if (state.phase === 'roundEnd') return seat === 0 ? { type: 'next' } : null;
    if (state.phase !== 'play' || seat !== state.turnSeat) return null;
    var cands = pbPromptCandidates(state.prompt);
    var avail = [];
    for (var i = 0; i < cands.length; i++) if ((state.usedWords || []).indexOf(cands[i]) < 0) avail.push(cands[i]);
    if (!avail.length) return { type: 'timeout' };
    return { type: 'word', text: avail[pickIdx(r, avail.length)] };
  }
  var META_PB = {
    key: 'passbomb', name: '폭탄 돌리기', emoji: '💣',
    genre: 'word', genreName: '말놀이·파티',
    min: 2, max: 6, minP: 2, maxP: 6, bots: true, botTarget: 4, minutes: 10, isNew: true,
    desc: '초성·음절·주제 제시어에 단어를 대고 폭탄을 넘기는 말놀이 파티 게임',
    intro: '제시어(초성·글자·주제)에 맞는 한국어 단어를 중복 없이 외치며 폭탄을 다음 사람에게 넘기세요. 폭탄의 시한은 아무도 모릅니다. 대답이 늦거나 틀리면 그 자리에서 펑! 목숨을 잃습니다.',
    tags: ['폭탄', '단어', '초성', '음절', '주제', '한국어', '말놀이', '파티', '2~6인', 'passbomb'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '목숨 1개 · 짧은 시한(3~5턴)' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '목숨 3개 · 시한(4~7턴)' }
    }
  };
  var PLUGIN_PB = buildPlugin(META_PB, {
    createState: pbCreate, applyAction: pbApply, projectForPlayer: pbProject,
    normalize: pbNormalize, nextBotAction: pbBot
  });

  /* =====================================================================
     5) CHAMELEON — 🦎 카멜레온 (제시어 눈치 게임)  (3~8인)
        4×4 주제 표(오리지널 한국어 주제 12개 · 192단어)에서 카멜레온 1명만 비밀 단어를 모른다.
        한 단어 힌트 → 투표 → 잡힌 카멜레온이 단어를 역추리하면 역전!
        ⚡ speed: 1라운드  /  👑 classic: 3라운드 누적 5점
     ===================================================================== */
  var CH_TOPICS = [
    { title: '과일 시장', words: ['사과', '포도', '복숭아', '딸기', '수박', '참외', '바나나', '오렌지', '귤', '키위', '망고', '체리', '자두', '멜론', '파인애플', '배'] },
    { title: '동물원', words: ['사자', '호랑이', '코끼리', '기린', '원숭이', '얼룩말', '펭귄', '하마', '악어', '캥거루', '판다', '낙타', '타조', '코뿔소', '다람쥐', '고릴라'] },
    { title: '교실', words: ['칠판', '분필', '책상', '의자', '교과서', '공책', '지우개', '연필', '가방', '도시락', '시간표', '게시판', '사물함', '출석부', '종', '창문'] },
    { title: '주방', words: ['냄비', '프라이팬', '칼', '도마', '접시', '컵', '숟가락', '젓가락', '냉장고', '전자레인지', '오븐', '싱크대', '행주', '수세미', '밥솥', '주전자'] },
    { title: '운동장', words: ['축구공', '농구공', '야구방망이', '줄넘기', '트랙', '골대', '미끄럼틀', '그네', '시소', '철봉', '모래밭', '배드민턴', '테니스', '휘슬', '계단', '벤치'] },
    { title: '여행지', words: ['공항', '기차역', '호텔', '지도', '여권', '캐리어', '배낭', '기념품', '사진', '일정표', '버스', '택시', '터미널', '관광지', '안내소', '표'] },
    { title: '영화관', words: ['스크린', '좌석', '팝콘', '음료', '예고편', '영화표', '감독', '배우', '조명', '카메라', '자막', '엔딩', '포스터', '매표소', '상영관', '사운드'] },
    { title: '병원', words: ['의사', '간호사', '진료실', '대기실', '약국', '주사', '처방전', '청진기', '붕대', '체온계', '엑스레이', '수술실', '응급실', '휠체어', '침대', '소독약'] },
    { title: '놀이공원', words: ['회전목마', '관람차', '롤러코스터', '범퍼카', '매표소', '풍선', '솜사탕', '사탕', '공연', '퍼레이드', '불꽃놀이', '미로', '귀신의집', '회전컵', '팝콘', '안내도'] },
    { title: '겨울 나라', words: ['눈사람', '눈싸움', '썰매', '스케이트', '장갑', '목도리', '코트', '부츠', '눈꽃', '얼음', '크리스마스', '산타', '촛불', '난로', '핫초코', '털모자'] },
    { title: '우주 정거장', words: ['우주복', '헬멧', '로켓', '인공위성', '망원경', '별자리', '은하수', '행성', '달', '태양', '산소통', '무중력', '우주인', '지구', '혜성', '관제센터'] },
    { title: '먹자 골목', words: ['떡볶이', '어묵', '김밥', '순대', '붕어빵', '호떡', '군밤', '닭꼬치', '만두', '컵라면', '아이스크림', '와플', '도넛', '츄러스', '인절미', '식혜'] }
  ];
  var CH_GRID = 16;
  function chStartRound(s, r) {
    var avail = [];
    for (var i = 0; i < CH_TOPICS.length; i++) if (s.usedTopics.indexOf(i) < 0) avail.push(i);
    if (!avail.length) { s.usedTopics = []; for (i = 0; i < CH_TOPICS.length; i++) avail.push(i); }
    var ti = avail[pickIdx(r, avail.length)];
    s.usedTopics.push(ti);
    s.topicIdx = ti;
    s.topicTitle = CH_TOPICS[ti].title;
    s.grid = CH_TOPICS[ti].words.slice();
    s.secretIdx = pickIdx(r, CH_GRID);
    s.secretWord = s.grid[s.secretIdx];
    s.chameleon = pickIdx(r, s.n);
    s.roles = [];
    for (i = 0; i < s.n; i++) s.roles.push(i === s.chameleon ? '카멜레온' : '시민');
    s.clues = fill(s.n, '');
    s.votes = fill(s.n, -1);
    s.clueCount = 0;
    s.voteCount = 0;
    s.accused = -1;
    s.startSeat = (s.round - 1) % s.n;
    s.phase = 'clue';
    s.turnSeat = s.startSeat;
    s.lastResult = { accused: -1, caught: false, guessedRight: false, chameleon: -1, word: '', msg: '' };
    s.lastEvent = { type: 'start', seat: s.startSeat, msg: '라운드 ' + s.round + ' · 주제 「' + s.topicTitle + '」 — 한 단어씩 힌트를 주세요!' };
  }
  function chCreate(players, setup, rng) {
    var r = rng || Math.random;
    setup = setup || {};
    var ro = roster(players, setup, 3, 8);
    var gameMode = modeOf(setup);
    var n = ro.n;
    var playersArr = [];
    for (var i = 0; i < n; i++) playersArr.push({ name: ro.names[i], bot: !!ro.bots[i], score: 0 });
    var s = {
      v: VERSION, key: 'chameleon', gameMode: gameMode, n: n,
      players: playersArr,
      roles: [], topicIdx: 0, topicTitle: '', grid: [],
      secretIdx: 0, secretWord: '', chameleon: 0,
      round: 1, totalRounds: gameMode === 'classic' ? 3 : 1, targetScore: 5,
      startSeat: 0, clues: [], clueCount: 0, votes: [], voteCount: 0,
      accused: -1, phase: 'clue', turnSeat: 0,
      usedTopics: [],
      lastResult: { accused: -1, caught: false, guessedRight: false, chameleon: -1, word: '', msg: '' },
      seq: 0, winner: -1, tied: [],
      lastEvent: { type: '', seat: -1, msg: '' }
    };
    chStartRound(s, r);
    return s;
  }
  function chFinalize(s) {
    var best = -1, winners = [];
    for (var i = 0; i < s.n; i++) {
      var sc = s.players[i].score || 0;
      if (sc > best) { best = sc; winners = [i]; }
      else if (sc === best) winners.push(i);
    }
    s.phase = 'over';
    s.winner = winners.length === 1 ? winners[0] : -1;
    s.tied = winners.length > 1 ? winners : [];
    s.lastEvent = { type: 'end', seat: s.winner, msg: '게임 종료! 최고 점수 ' + best + '점 — ' + (winners.length === 1 ? s.players[winners[0]].name + ' 님 승리!' : '공동 우승!') };
  }
  function chResolve(s, caught, guessedRight, r) {
    var ch = s.chameleon, i;
    if (!caught) {
      s.players[ch].score += 3;
      s.lastResult = { accused: s.accused, caught: false, guessedRight: false, chameleon: ch, word: s.secretWord, msg: '카멜레온이 잡히지 않았어요! 카멜레온 +3점' };
    } else if (guessedRight) {
      s.players[ch].score += 3;
      s.lastResult = { accused: s.accused, caught: true, guessedRight: true, chameleon: ch, word: s.secretWord, msg: '잡혔지만 단어 「' + s.secretWord + '」 역추리 성공! 카멜레온 +3점 역전!' };
    } else {
      for (i = 0; i < s.n; i++) if (i !== ch) s.players[i].score += 2;
      s.lastResult = { accused: s.accused, caught: true, guessedRight: false, chameleon: ch, word: s.secretWord, msg: '카멜레온을 잡았어요! 시민들 각 +2점 (정답: ' + s.secretWord + ')' };
    }
    var reached = -1;
    for (i = 0; i < s.n; i++) if (s.players[i].score >= s.targetScore) { reached = i; break; }
    if (reached >= 0 || s.round >= s.totalRounds) {
      s.lastEvent = { type: 'roundEnd', seat: ch, msg: s.lastResult.msg };
      chFinalize(s);
    } else {
      s.phase = 'roundEnd';
      s.lastEvent = { type: 'roundEnd', seat: ch, msg: s.lastResult.msg + ' — 다음 라운드로!' };
    }
  }
  function chApply(state, seat, action, rng) {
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
      if (s.round >= s.totalRounds) return { ok: false, error: 'bad_phase', state: state };
      s.round += 1;
      chStartRound(s, r);
      bumpSeq(s);
      return okState(s);
    }
    if (seat !== s.turnSeat) return { ok: false, error: 'not_your_turn', state: state };

    if (s.phase === 'clue') {
      if (type !== 'clue' && type !== 'hint') return { ok: false, error: 'bad_phase', state: state };
      var txt = String(action.text != null ? action.text : (action.clue != null ? action.clue : '')).trim().slice(0, 20);
      if (!txt) return { ok: false, error: 'empty_clue', state: state };
      s.clues[seat] = txt;
      s.clueCount += 1;
      if (s.clueCount >= s.n) {
        s.phase = 'vote';
        s.voteCount = 0;
        s.turnSeat = s.startSeat;
        s.lastEvent = { type: 'vote', seat: s.startSeat, msg: '힌트 완료! 이제 카멜레온이라고 생각하는 사람에게 투표하세요' };
      } else {
        s.turnSeat = (s.startSeat + s.clueCount) % s.n;
        s.lastEvent = { type: 'clue', seat: seat, msg: s.players[seat].name + ' 님의 힌트: 「' + txt + '」' };
      }
      bumpSeq(s);
      return okState(s);
    }
    if (s.phase === 'vote') {
      if (type !== 'vote' && type !== 'accuse') return { ok: false, error: 'bad_phase', state: state };
      var target = num(action.target != null ? action.target : action.vote, -1);
      if (!(target >= 0 && target < s.n) || target === seat) return { ok: false, error: 'bad_target', state: state };
      s.votes[seat] = target;
      s.voteCount += 1;
      if (s.voteCount >= s.n) {
        var tally = fill(s.n, 0);
        for (var i = 0; i < s.n; i++) if (s.votes[i] >= 0) tally[s.votes[i]] += 1;
        var max = -1;
        for (i = 0; i < s.n; i++) if (tally[i] > max) max = tally[i];
        var tied = [];
        for (i = 0; i < s.n; i++) if (tally[i] === max) tied.push(i);
        var acc = tied[pickIdx(r, tied.length)];
        s.accused = acc;
        if (acc === s.chameleon) {
          s.phase = 'guess';
          s.turnSeat = s.chameleon;
          s.lastEvent = { type: 'accused', seat: acc, msg: s.players[acc].name + ' 님이 카멜레온으로 지목! 단어를 역추리하면 역전!' };
        } else {
          chResolve(s, false, false, r);
        }
      } else {
        s.turnSeat = (s.startSeat + s.voteCount) % s.n;
        s.lastEvent = { type: 'vote', seat: seat, msg: s.players[seat].name + ' 님이 ' + s.players[target].name + ' 님에게 투표했어요' };
      }
      bumpSeq(s);
      return okState(s);
    }
    if (s.phase === 'guess') {
      if (type !== 'guess') return { ok: false, error: 'bad_phase', state: state };
      if (seat !== s.chameleon) return { ok: false, error: 'not_chameleon', state: state };
      var gi = num(action.idx != null ? action.idx : action.index, -1);
      if (!(gi >= 0 && gi < CH_GRID)) return { ok: false, error: 'bad_idx', state: state };
      chResolve(s, true, gi === s.secretIdx, r);
      bumpSeq(s);
      return okState(s);
    }
    return { ok: false, error: 'bad_phase', state: state };
  }
  function chProject(state, seat) {
    if (!state || typeof state !== 'object') return null;
    var p = clone(state);
    var n = p.n;
    var sv = (typeof seat === 'number' && seat >= 0 && seat < n) ? seat : -1;
    var revealed = p.phase === 'roundEnd' || p.phase === 'over';
    p.roles = state.roles.map(function (role, i) { return (sv >= 0 && i === sv) ? role : '?'; });
    if ((sv === state.chameleon || sv < 0) && !revealed) {
      p.secretWord = '';
      p.secretIdx = -1;
    }
    p.chameleon = revealed ? state.chameleon : -1;
    p.viewer = sv;
    p.myRole = sv >= 0 ? state.roles[sv] : '?';
    p.isChameleon = sv >= 0 && state.roles[sv] === '카멜레온';
    p.myTurn = sv >= 0 && state.turnSeat === sv && (p.phase === 'clue' || p.phase === 'vote' || p.phase === 'guess');
    p.canClue = p.phase === 'clue' && p.myTurn;
    p.canVote = p.phase === 'vote' && p.myTurn;
    p.canGuess = p.phase === 'guess' && p.myTurn && p.isChameleon;
    p.canNext = p.phase === 'roundEnd';
    p.revealed = revealed;
    return p;
  }
  function chNormalize(st) {
    if (!st || typeof st !== 'object') return null;
    var s = clone(st);
    s.v = VERSION; s.key = 'chameleon';
    s.gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
    s.totalRounds = s.gameMode === 'classic' ? 3 : 1;
    s.targetScore = Math.max(1, num(s.targetScore, 5));
    s.round = clampInt(s.round, 1, s.totalRounds, 1);
    s.phase = ['clue', 'vote', 'guess', 'roundEnd', 'over'].indexOf(s.phase) >= 0 ? s.phase : 'clue';
    s.players = toArr(s.players).map(function (p) {
      p = (p && typeof p === 'object') ? p : {};
      return { name: String(p.name == null ? '플레이어' : p.name), bot: !!p.bot, score: num(p.score, 0) };
    });
    if (!s.players.length) s.players = [{ name: '플레이어1', bot: false, score: 0 }, { name: '플레이어2', bot: false, score: 0 }, { name: '플레이어3', bot: false, score: 0 }];
    s.n = s.players.length;
    var n = s.n;
    s.roles = seatArr(s.roles, n, function (i, v) { return String(v == null ? '시민' : v); });
    s.topicIdx = clampInt(s.topicIdx, 0, CH_TOPICS.length - 1, 0);
    s.topicTitle = String(s.topicTitle == null ? CH_TOPICS[s.topicIdx].title : s.topicTitle);
    s.grid = toArr(s.grid).map(function (w) { return String(w == null ? '' : w); });
    while (s.grid.length < CH_GRID) s.grid.push('');
    if (s.grid.length > CH_GRID) s.grid = s.grid.slice(0, CH_GRID);
    s.secretIdx = clampInt(s.secretIdx, -1, CH_GRID - 1, 0);
    s.secretWord = String(s.secretWord == null ? '' : s.secretWord);
    s.chameleon = clampInt(s.chameleon, 0, n - 1, 0);
    s.startSeat = clampInt(s.startSeat, 0, n - 1, 0);
    s.clues = seatArr(s.clues, n, function (i, v) { return String(v == null ? '' : v); });
    s.clueCount = clampInt(s.clueCount, 0, n, 0);
    s.votes = seatArr(s.votes, n, function (i, v) { return num(v, -1); });
    s.voteCount = clampInt(s.voteCount, 0, n, 0);
    s.accused = num(s.accused, -1);
    s.turnSeat = clampInt(s.turnSeat, 0, n - 1, 0);
    s.usedTopics = toArr(s.usedTopics).map(function (x) { return clampInt(x, 0, CH_TOPICS.length - 1, 0); });
    var lr = (s.lastResult && typeof s.lastResult === 'object') ? s.lastResult : {};
    s.lastResult = {
      accused: num(lr.accused, -1), caught: !!lr.caught, guessedRight: !!lr.guessedRight,
      chameleon: num(lr.chameleon, -1), word: String(lr.word == null ? '' : lr.word), msg: String(lr.msg == null ? '' : lr.msg)
    };
    s.seq = num(s.seq, 0);
    s.winner = num(s.winner, -1);
    s.tied = toArr(s.tied).map(function (x) { return num(x, 0); });
    var le = (s.lastEvent && typeof s.lastEvent === 'object') ? s.lastEvent : {};
    s.lastEvent = { type: String(le.type == null ? '' : le.type), seat: num(le.seat, -1), msg: String(le.msg == null ? '' : le.msg) };
    return s;
  }
  function chBot(state, seat, rng) {
    var r = rng || Math.random;
    if (!state || state.phase === 'over') return null;
    seat = Number(seat);
    if (state.phase === 'roundEnd') return seat === 0 ? { type: 'next' } : null;
    if (state.turnSeat !== seat) return null;
    if (state.phase === 'clue') {
      var gi = pickIdx(r, CH_GRID);
      if (seat !== state.chameleon) {
        for (var t = 0; t < 4 && gi === state.secretIdx; t++) gi = pickIdx(r, CH_GRID);
      }
      return { type: 'clue', text: state.grid[gi] };
    }
    if (state.phase === 'vote') {
      var others = [];
      for (var i = 0; i < state.n; i++) if (i !== seat) others.push(i);
      return { type: 'vote', target: others[pickIdx(r, others.length)] };
    }
    if (state.phase === 'guess') {
      if (seat !== state.chameleon) return null;
      return { type: 'guess', idx: pickIdx(r, CH_GRID) };
    }
    return null;
  }
  var META_CH = {
    key: 'chameleon', name: '카멜레온', emoji: '🦎',
    genre: 'deduce', genreName: '추리·파티',
    min: 3, max: 8, minP: 3, maxP: 8, bots: true, botTarget: 4, minutes: 12, isNew: true,
    desc: '4×4 주제 표에서 카멜레온만 모르는 비밀 단어를 눈치껏 찾는 추리 게임',
    intro: '모두가 4×4 주제 표와 비밀 단어 하나를 봅니다. 단 한 명, 카멜레온만 단어를 모르죠. 각자 한 단어씩 힌트를 주고 투표로 카멜레온을 찾아내세요. 잡힌 카멜레온이 단어를 역추리하면 점수를 가로채 역전합니다!',
    tags: ['카멜레온', '제시어', '추리', '투표', '눈치', '파티', '3~8인', 'chameleon'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '1라운드 단판 승부' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '3라운드 · 누적 5점 선착승' }
    }
  };
  var PLUGIN_CH = buildPlugin(META_CH, {
    createState: chCreate, applyAction: chApply, projectForPlayer: chProject,
    normalize: chNormalize, nextBotAction: chBot
  });

  /* =====================================================================
     6) TIMEBOMB — 🧨 타임밤 (전선 해체 추리)  (4~8인)
        해체팀 vs 폭탄팀 비밀 역할. 비공개 전선 5장씩(성공·빈칸·폭탄) 셔플·분배.
        자기 손패는 장수/유형 힌트만 공개, 남의 전선을 자른다(남의 손패 완전 마스킹).
        폭탄을 자르면 폭탄팀 승, 성공 전선을 모두 자르면 해체팀 승.
        ⚡ speed: 3라운드  /  👑 classic: 4라운드 정통
     ===================================================================== */
  var TB_SUCCESS = '성', TB_BLANK = '빈', TB_BOMB = '폭';
  var TB_ROLE_BOMB = '폭탄', TB_ROLE_DEF = '해체';
  function tbNextSeatWithTarget(s, fromSeat) {
    for (var k = 1; k <= s.n; k++) {
      var seat = (fromSeat + k) % s.n;
      for (var t = 0; t < s.n; t++) {
        if (t !== seat && s.hands[t] && s.hands[t].length > 0) return seat;
      }
    }
    return -1;
  }
  function tbDealRound(s, r) {
    var n = s.n;
    var bombCount = n <= 5 ? 1 : 2;
    var blankCount = n;
    var successCount = 5 * n - bombCount - blankCount;
    var wires = [];
    for (var i = 0; i < successCount; i++) wires.push(TB_SUCCESS);
    for (i = 0; i < blankCount; i++) wires.push(TB_BLANK);
    for (i = 0; i < bombCount; i++) wires.push(TB_BOMB);
    shuffleArr(wires, r);
    s.hands = [];
    for (i = 0; i < n; i++) s.hands.push(wires.slice(i * 5, i * 5 + 5));
    s.revealed = [];
    s.successTotal = successCount;
    s.turnCount = 0;
    s.maxCuts = 5 * n + 4;
    s.winnerTeam = '';
    var start = (s.round - 1) % n;
    var actor = start;
    for (var k = 0; k < n; k++) {
      var cand = (start + k) % n;
      var hasTarget = false;
      for (var t = 0; t < n; t++) if (t !== cand && s.hands[t].length > 0) { hasTarget = true; break; }
      if (hasTarget) { actor = cand; break; }
    }
    s.turnSeat = actor;
    s.phase = 'act';
    s.lastCut = { seat: -1, target: -1, wire: '', msg: '라운드 ' + s.round + ' — 전선 5장씩 분배 완료. 남의 전선을 자르세요!' };
  }
  function tbCreate(players, setup, rng) {
    var r = rng || Math.random;
    setup = setup || {};
    var ro = roster(players, setup, 4, 8);
    var gameMode = modeOf(setup);
    var n = ro.n;
    var playersArr = [];
    for (var i = 0; i < n; i++) playersArr.push({ name: ro.names[i], bot: !!ro.bots[i], score: 0 });
    var bombCount = n <= 5 ? 1 : 2;
    var seats = [];
    for (i = 0; i < n; i++) seats.push(i);
    shuffleArr(seats, r);
    var bombSet = {};
    for (i = 0; i < bombCount; i++) bombSet[seats[i]] = true;
    var roles = [];
    for (i = 0; i < n; i++) roles.push(bombSet[i] ? TB_ROLE_BOMB : TB_ROLE_DEF);
    var s = {
      v: VERSION, key: 'timebomb', gameMode: gameMode, n: n,
      players: playersArr,
      roles: roles,
      round: 1, totalRounds: gameMode === 'classic' ? 4 : 3,
      hands: [], successTotal: 0,
      revealed: [], history: [],
      turnSeat: 0, turnCount: 0, maxCuts: 5 * n + 4,
      phase: 'act', winnerTeam: '',
      lastCut: { seat: -1, target: -1, wire: '', msg: '' },
      seq: 0, winner: -1, tied: []
    };
    tbDealRound(s, r);
    return s;
  }
  function tbFinalize(s) {
    var best = -1, winners = [];
    for (var i = 0; i < s.n; i++) {
      var sc = s.players[i].score || 0;
      if (sc > best) { best = sc; winners = [i]; }
      else if (sc === best) winners.push(i);
    }
    s.phase = 'over';
    s.winner = winners.length === 1 ? winners[0] : -1;
    s.tied = winners.length > 1 ? winners : [];
  }
  function tbEndRound(s, team, r) {
    s.winnerTeam = team;
    for (var i = 0; i < s.n; i++) if (s.roles[i] === team) s.players[i].score += 1;
    s.history.push({ round: s.round, team: team, cuts: s.turnCount });
    s.lastCut.msg = team === TB_ROLE_BOMB
      ? '폭발! 폭탄팀이 라운드를 가져갑니다'
      : '모든 성공 전선 해체 완료! 해체팀이 라운드를 가져갑니다';
    if (s.round >= s.totalRounds) tbFinalize(s);
    else s.phase = 'roundEnd';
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

    if (s.phase === 'roundEnd') {
      if (type !== 'next') return { ok: false, error: 'bad_phase', state: state };
      if (s.round >= s.totalRounds) return { ok: false, error: 'bad_phase', state: state };
      s.round += 1;
      tbDealRound(s, r);
      bumpSeq(s);
      return okState(s);
    }
    if (s.phase !== 'act') return { ok: false, error: 'bad_phase', state: state };
    if (seat !== s.turnSeat) return { ok: false, error: 'not_your_turn', state: state };

    if (type === 'cut' || type === 'cutWire') {
      var target = num(action.target, -1);
      var idx = num(action.idx != null ? action.idx : action.index, -1);
      if (!(target >= 0 && target < s.n) || target === seat) return { ok: false, error: 'bad_target', state: state };
      var th = s.hands[target];
      if (!(idx >= 0 && idx < th.length)) return { ok: false, error: 'bad_idx', state: state };
      var wire = th.splice(idx, 1)[0];
      s.revealed.push({ seat: target, wire: wire });
      s.turnCount += 1;
      var wireName = wire === TB_BOMB ? '폭탄' : (wire === TB_SUCCESS ? '성공 전선' : '빈 전선');
      s.lastCut = {
        seat: seat, target: target, wire: wire,
        msg: s.players[seat].name + ' 님이 ' + s.players[target].name + ' 님의 ' + wireName + '을(를) 잘랐어요'
      };
      if (wire === TB_BOMB) {
        s.lastCut.msg += ' — 펑!';
        tbEndRound(s, TB_ROLE_BOMB, r);
        bumpSeq(s);
        return okState(s);
      }
      var successCut = 0;
      for (var i = 0; i < s.revealed.length; i++) if (s.revealed[i].wire === TB_SUCCESS) successCut += 1;
      if (successCut >= s.successTotal) {
        tbEndRound(s, TB_ROLE_DEF, r);
        bumpSeq(s);
        return okState(s);
      }
      if (s.turnCount >= s.maxCuts) {
        s.lastCut.msg += ' (전선이 모두 소진되어 해체 성공 처리)';
        tbEndRound(s, TB_ROLE_DEF, r);
        bumpSeq(s);
        return okState(s);
      }
      var nxt = tbNextSeatWithTarget(s, seat);
      if (nxt < 0) {
        tbEndRound(s, TB_ROLE_DEF, r);
        bumpSeq(s);
        return okState(s);
      }
      s.turnSeat = nxt;
      bumpSeq(s);
      return okState(s);
    }
    if (type === 'pass') {
      s.turnCount += 1;
      s.lastCut = { seat: seat, target: -1, wire: '', msg: s.players[seat].name + ' 님이 차례를 넘겼어요' };
      if (s.turnCount >= s.maxCuts) { tbEndRound(s, TB_ROLE_DEF, r); bumpSeq(s); return okState(s); }
      var nx = tbNextSeatWithTarget(s, seat);
      if (nx < 0) { tbEndRound(s, TB_ROLE_DEF, r); bumpSeq(s); return okState(s); }
      s.turnSeat = nx;
      bumpSeq(s);
      return okState(s);
    }
    return badAction(state);
  }
  function tbProject(state, seat) {
    if (!state || typeof state !== 'object') return null;
    var p = clone(state);
    var n = p.n;
    var sv = (typeof seat === 'number' && seat >= 0 && seat < n) ? seat : -1;
    p.hands = state.hands.map(function (h, i) { return i === sv ? h.slice() : []; });
    p.handCounts = state.hands.map(function (h) { return h.length; });
    p.roles = state.roles.map(function (role, i) { return i === sv ? role : '?'; });
    p.viewer = sv;
    p.myRole = sv >= 0 ? state.roles[sv] : '?';
    p.isBombTeam = sv >= 0 && state.roles[sv] === TB_ROLE_BOMB;
    p.myTurn = p.phase === 'act' && sv >= 0 && state.turnSeat === sv;
    p.canCut = p.myTurn;
    var cutSeats = [];
    if (sv >= 0) for (var i = 0; i < n; i++) if (i !== sv && state.hands[i].length > 0) cutSeats.push(i);
    p.cuttableSeats = cutSeats;
    return p;
  }
  function tbNormalize(st) {
    if (!st || typeof st !== 'object') return null;
    var s = clone(st);
    s.v = VERSION; s.key = 'timebomb';
    s.gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
    s.totalRounds = s.gameMode === 'classic' ? 4 : 3;
    s.round = clampInt(s.round, 1, s.totalRounds, 1);
    s.phase = ['act', 'roundEnd', 'over'].indexOf(s.phase) >= 0 ? s.phase : 'act';
    s.players = toArr(s.players).map(function (p) {
      p = (p && typeof p === 'object') ? p : {};
      return { name: String(p.name == null ? '플레이어' : p.name), bot: !!p.bot, score: num(p.score, 0) };
    });
    if (!s.players.length) {
      s.players = [];
      for (var z = 0; z < 4; z++) s.players.push({ name: '플레이어' + (z + 1), bot: false, score: 0 });
    }
    s.n = s.players.length;
    var n = s.n;
    s.roles = seatArr(s.roles, n, function (i, v) { return v === TB_ROLE_BOMB ? TB_ROLE_BOMB : TB_ROLE_DEF; });
    s.hands = seatArr(s.hands, n, function (i, h) { return toArr(h).map(function (w) { return String(w == null ? TB_BLANK : w); }); });
    s.successTotal = Math.max(0, num(s.successTotal, 0));
    s.revealed = toArr(s.revealed).map(function (rv) {
      rv = (rv && typeof rv === 'object') ? rv : {};
      return { seat: num(rv.seat, -1), wire: String(rv.wire == null ? '' : rv.wire) };
    });
    s.history = toArr(s.history).map(function (h) {
      h = (h && typeof h === 'object') ? h : {};
      return { round: num(h.round, 0), team: String(h.team == null ? '' : h.team), cuts: num(h.cuts, 0) };
    });
    s.turnSeat = clampInt(s.turnSeat, 0, n - 1, 0);
    s.turnCount = num(s.turnCount, 0);
    s.maxCuts = Math.max(1, num(s.maxCuts, 5 * n + 4));
    s.winnerTeam = String(s.winnerTeam == null ? '' : s.winnerTeam);
    var lc = (s.lastCut && typeof s.lastCut === 'object') ? s.lastCut : {};
    s.lastCut = { seat: num(lc.seat, -1), target: num(lc.target, -1), wire: String(lc.wire == null ? '' : lc.wire), msg: String(lc.msg == null ? '' : lc.msg) };
    s.seq = num(s.seq, 0);
    s.winner = num(s.winner, -1);
    s.tied = toArr(s.tied).map(function (x) { return num(x, 0); });
    return s;
  }
  function tbBot(state, seat, rng) {
    var r = rng || Math.random;
    if (!state || state.phase === 'over') return null;
    seat = Number(seat);
    if (state.phase === 'roundEnd') return seat === 0 ? { type: 'next' } : null;
    if (state.phase !== 'act' || seat !== state.turnSeat) return null;
    var targets = [];
    for (var t = 0; t < state.n; t++) if (t !== seat && state.hands[t] && state.hands[t].length > 0) targets.push(t);
    if (!targets.length) return { type: 'pass' };
    var target = targets[pickIdx(r, targets.length)];
    var idx = pickIdx(r, state.hands[target].length);
    return { type: 'cut', target: target, idx: idx };
  }
  var META_TB = {
    key: 'timebomb', name: '타임밤', emoji: '🧨',
    genre: 'deduce', genreName: '추리·팀전',
    min: 4, max: 8, minP: 4, maxP: 8, bots: true, botTarget: 4, minutes: 12, isNew: true,
    desc: '해체팀과 폭탄팀이 숨어서 남의 전선을 자르는 팀 추리 게임',
    intro: '비밀 역할이 해체팀과 폭탄팀으로 나뉩니다. 각자 5장씩 받은 전선(성공·빈칸·폭탄)은 자기만 볼 수 있어요. 차례마다 남의 전선 한 장을 자르는데, 폭탄을 자르면 폭탄팀 승리, 성공 전선을 모두 자르면 해체팀 승리! 자기 손패는 장수와 유형 힌트로만 드러납니다.',
    tags: ['타임밤', '전선', '팀전', '추리', '해체', '폭탄', '블러프', '4~8인', 'timebomb'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '3라운드 팀전' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '4라운드 정통 팀전' }
    }
  };
  var PLUGIN_TB = buildPlugin(META_TB, {
    createState: tbCreate, applyAction: tbApply, projectForPlayer: tbProject,
    normalize: tbNormalize, nextBotAction: tbBot
  });

  /* =====================================================================
     7) MINDBUG — 🧠 마인드버그 (2인 덱 결투)
        각 10장 오리지널 몬스터 카드 + 핵심 "마인드버그"(상대가 낸 카드를 즉시 빼앗아 내 필드에 소환!)
        체력 3 · 효과(독/사냥꾼/은신/질주/부활/광폭화)
        ⚡ speed: 체력 2 · 마인드버그 1  /  👑 classic: 체력 3 · 마인드버그 2
     ===================================================================== */
  var MB_MONSTERS = [
    { id: 'm1', name: '불꽃 송곳니', pow: 3, fx: 'haste', text: '질주 — 소환하자마자 공격해요' },
    { id: 'm2', name: '그림자 도마뱀', pow: 1, fx: 'stealth', text: '은신 — 마인드버그로 빼앗을 수 없어요' },
    { id: 'm3', name: '독니 두꺼비', pow: 2, fx: 'poison', text: '독 — 공격이 2 피해' },
    { id: 'm4', name: '밤빛 사냥꾼', pow: 2, fx: 'hunter', text: '사냥꾼 — 소환 시 상대의 가장 강한 몬스터 1장 제거' },
    { id: 'm5', name: '되살아난 뼈사슴', pow: 2, fx: 'revive', text: '부활 — 무덤으로 가면 1회 패로 돌아와요' },
    { id: 'm6', name: '광기의 멧돼지', pow: 3, fx: 'berserk', text: '광폭화 — 공격 시 다른 몬스터 1장을 제물로 보내 +1 피해' },
    { id: 'm7', name: '구름날개', pow: 1, fx: 'haste', text: '질주 — 소환하자마자 공격해요' },
    { id: 'm8', name: '덫거미', pow: 2, fx: 'hunter', text: '사냥꾼 — 소환 시 상대의 가장 강한 몬스터 1장 제거' },
    { id: 'm9', name: '무지개 살무사', pow: 1, fx: 'poison', text: '독 — 공격이 2 피해' },
    { id: 'm10', name: '잿빛 도깨비', pow: 3, fx: 'stealth', text: '은신 — 마인드버그로 빼앗을 수 없어요' }
  ];
  var MB_IDS = MB_MONSTERS.map(function (m) { return m.id; });
  function mbMonster(id) {
    for (var i = 0; i < MB_MONSTERS.length; i++) if (MB_MONSTERS[i].id === id) return MB_MONSTERS[i];
    return null;
  }
  function mbBeginTurn(s, r) {
    var pl = s.players[s.turnSeat];
    if (pl.deck && pl.deck.length) pl.hand.push(pl.deck.pop());
    for (var i = 0; i < pl.field.length; i++) pl.field[i].ready = true;
    s.phase = 'play';
  }
  function mbDamage(s, seat, dmg) {
    s.players[seat].health = Math.max(0, s.players[seat].health - dmg);
  }
  function mbDestroyCreature(s, ownerSeat, idx) {
    var pl = s.players[ownerSeat];
    var cr = pl.field[idx];
    if (!cr) return;
    var m = mbMonster(cr.id);
    pl.field.splice(idx, 1);
    if (m && m.fx === 'revive' && pl.revivedIds.indexOf(cr.id) < 0) {
      pl.revivedIds.push(cr.id);
      pl.hand.push(cr.id);
      s.lastEvent = { type: 'revive', seat: ownerSeat, msg: m.name + ' 부활! ' + pl.name + ' 님의 손으로 돌아왔어요', dmg: 0 };
    } else {
      pl.grave.push(cr.id);
    }
  }
  function mbFinish(s, winnerSeat) {
    s.phase = 'over';
    s.winner = winnerSeat;
    s.tied = [];
    s.pending = { seat: -1, uid: -1, id: '' };
  }
  function mbFinishByHealth(s) {
    var h0 = s.players[0].health, h1 = s.players[1].health;
    s.phase = 'over';
    s.pending = { seat: -1, uid: -1, id: '' };
    if (h0 === h1) { s.winner = -1; s.tied = [0, 1]; }
    else { s.winner = h0 > h1 ? 0 : 1; s.tied = []; }
    s.lastEvent = { type: 'end', seat: s.winner, msg: '턴 제한 종료! 남은 체력 ' + h0 + ' 대 ' + h1, dmg: 0 };
  }
  function mbEndTurn(s, r) {
    s.pending = { seat: -1, uid: -1, id: '' };
    s.turnCount += 1;
    if (s.turnCount >= s.maxTurns) { mbFinishByHealth(s); return; }
    s.turnSeat = 1 - s.turnSeat;
    mbBeginTurn(s, r);
  }
  function mbCreate(players, setup, rng) {
    var r = rng || Math.random;
    setup = setup || {};
    var ro = roster(players, setup, 2, 2);
    var gameMode = modeOf(setup);
    var health = gameMode === 'classic' ? 3 : 2;
    var mindbugs = gameMode === 'classic' ? 2 : 1;
    var pls = [];
    for (var i = 0; i < 2; i++) {
      var deck = shuffleArr(MB_IDS.slice(), r);
      var hand = [];
      for (var h = 0; h < 4; h++) hand.push(deck.pop());
      pls.push({
        name: ro.names[i], bot: !!ro.bots[i], health: health, mindbugs: mindbugs,
        hand: hand, field: [], deck: deck, revivedIds: [], grave: []
      });
    }
    var s = {
      v: VERSION, key: 'mindbug', gameMode: gameMode, n: 2,
      players: pls,
      turnSeat: pickIdx(r, 2), phase: 'play',
      pending: { seat: -1, uid: -1, id: '' },
      nextUid: 1, turnCount: 0, maxTurns: gameMode === 'classic' ? 60 : 50,
      seq: 0, winner: -1, tied: [],
      lastEvent: { type: 'start', seat: 0, msg: '', dmg: 0 }
    };
    mbBeginTurn(s, r);
    s.lastEvent = { type: 'start', seat: s.turnSeat, msg: '마인드버그 결투 시작! 체력 ' + health + ' · 마인드버그 ' + mindbugs + '장', dmg: 0 };
    return s;
  }
  function mbApply(state, seat, action, rng) {
    var r = rng || Math.random;
    if (!state || typeof state !== 'object') return { ok: false, error: 'bad_state' };
    if (!action || typeof action !== 'object') return badAction(state);
    if (state.phase === 'over') return { ok: false, error: 'game_over', state: state };
    var s = clone(state);
    seat = Number(seat);
    if (!(seat >= 0 && seat < 2)) return { ok: false, error: 'bad_seat', state: state };
    var type = action.type || action.act || '';
    var me = s.players[seat], oppSeat = 1 - seat, opp = s.players[oppSeat];

    if (s.phase === 'bug') {
      if (seat !== 1 - s.turnSeat) return { ok: false, error: 'not_bug_player', state: state };
      if (type === 'decline' || type === 'pass') {
        s.lastEvent = { type: 'decline', seat: seat, msg: me.name + ' 님이 마인드버그를 쓰지 않았어요', dmg: 0 };
        mbEndTurn(s, r);
        bumpSeq(s);
        return okState(s);
      }
      if (type === 'mindbug') {
        if (me.mindbugs <= 0) return { ok: false, error: 'no_mindbug', state: state };
        var pd = s.pending || {};
        if (!pd.id || pd.seat < 0) return { ok: false, error: 'no_pending', state: state };
        var m = mbMonster(pd.id);
        if (m && m.fx === 'stealth') return { ok: false, error: 'stealth', state: state };
        var sumField = s.players[pd.seat].field;
        var fi = -1;
        for (var i = 0; i < sumField.length; i++) if (sumField[i].uid === pd.uid) { fi = i; break; }
        if (fi < 0) return { ok: false, error: 'no_target', state: state };
        var cr = sumField.splice(fi, 1)[0];
        cr.ready = false;
        me.field.push(cr);
        me.mindbugs -= 1;
        var sd = s.players[pd.seat].deck;
        if (sd && sd.length) s.players[pd.seat].hand.push(sd.pop());
        s.lastEvent = { type: 'mindbug', seat: seat, msg: me.name + ' 님이 마인드버그! ' + (m ? m.name : pd.id) + ' 를 빼앗았어요 (+상대 보상 드로우)', dmg: 0 };
        mbEndTurn(s, r);
        bumpSeq(s);
        return okState(s);
      }
      return badAction(state);
    }
    if (s.phase !== 'play') return { ok: false, error: 'bad_phase', state: state };
    if (seat !== s.turnSeat) return { ok: false, error: 'not_your_turn', state: state };

    if (type === 'summon') {
      var hi = num(action.handIdx != null ? action.handIdx : action.idx, -1);
      if (!(hi >= 0 && hi < me.hand.length)) return { ok: false, error: 'bad_card', state: state };
      var id = me.hand[hi];
      var m2 = mbMonster(id);
      if (!m2) return { ok: false, error: 'bad_card', state: state };
      me.hand.splice(hi, 1);
      var uid = s.nextUid;
      s.nextUid += 1;
      me.field.push({ uid: uid, id: id, ready: false });
      s.lastEvent = { type: 'summon', seat: seat, msg: me.name + ' 님이 ' + m2.name + ' 소환', dmg: 0 };
      if (m2.fx === 'hunter') {
        var best = -1, bestPow = -1;
        for (var j = 0; j < opp.field.length; j++) {
          var om = mbMonster(opp.field[j].id);
          var pw = om ? om.pow : 0;
          if (pw > bestPow) { bestPow = pw; best = j; }
        }
        if (best >= 0) {
          var hunted = mbMonster(opp.field[best].id);
          s.lastEvent = { type: 'hunter', seat: seat, msg: me.name + ' 님의 사냥꾼이 ' + (hunted ? hunted.name : '몬스터') + ' 를 사냥했어요', dmg: 0 };
          mbDestroyCreature(s, oppSeat, best);
        }
      }
      if (m2.fx === 'haste') {
        mbDamage(s, oppSeat, 1);
        s.lastEvent = { type: 'haste', seat: seat, msg: m2.name + ' 질주 공격! 1 피해', dmg: 1 };
        if (opp.health <= 0) { mbFinish(s, seat); bumpSeq(s); return okState(s); }
      }
      if (opp.mindbugs > 0 && m2.fx !== 'stealth') {
        s.phase = 'bug';
        s.pending = { seat: seat, uid: uid, id: id };
      } else {
        mbEndTurn(s, r);
      }
      bumpSeq(s);
      return okState(s);
    }
    if (type === 'attack') {
      var ai = num(action.fieldIdx != null ? action.fieldIdx : action.idx, -1);
      if (!(ai >= 0 && ai < me.field.length)) return { ok: false, error: 'bad_field', state: state };
      var cr2 = me.field[ai];
      var m3 = mbMonster(cr2.id);
      if (!cr2.ready) return { ok: false, error: 'not_ready', state: state };
      var dmg = 1;
      if (m3 && m3.fx === 'poison') dmg = 2;
      if (m3 && m3.fx === 'berserk') {
        var sac = -1;
        for (var k = 0; k < me.field.length; k++) if (k !== ai) { sac = k; break; }
        if (sac >= 0) {
          dmg += 1;
          mbDestroyCreature(s, seat, sac);
        }
      }
      cr2.ready = false;
      mbDamage(s, oppSeat, dmg);
      s.lastEvent = { type: 'attack', seat: seat, msg: (m3 ? m3.name : '몬스터') + ' 공격! ' + dmg + ' 피해', dmg: dmg };
      if (opp.health <= 0) { mbFinish(s, seat); bumpSeq(s); return okState(s); }
      mbEndTurn(s, r);
      bumpSeq(s);
      return okState(s);
    }
    if (type === 'pass') {
      s.lastEvent = { type: 'pass', seat: seat, msg: me.name + ' 님이 턴을 넘겼어요', dmg: 0 };
      mbEndTurn(s, r);
      bumpSeq(s);
      return okState(s);
    }
    return badAction(state);
  }
  function mbProject(state, seat) {
    if (!state || typeof state !== 'object') return null;
    var p = clone(state);
    var sv = (typeof seat === 'number' && seat >= 0 && seat < 2) ? seat : -1;
    p.players = state.players.map(function (pl, i) {
      var q = clone(pl);
      if (i !== sv) q.hand = [];
      q.deck = [];
      q.handCount = pl.hand.length;
      q.deckCount = pl.deck.length;
      return q;
    });
    p.viewer = sv;
    p.myTurn = p.phase === 'play' && sv >= 0 && state.turnSeat === sv;
    p.canSummon = p.myTurn;
    p.canAttack = p.myTurn;
    p.canPass = p.myTurn;
    p.bugSeat = state.phase === 'bug' ? (1 - state.turnSeat) : -1;
    p.canMindbug = p.phase === 'bug' && sv >= 0 && sv === (1 - state.turnSeat) && state.players[sv].mindbugs > 0 && !!state.pending.id && (function () {
      var mm = mbMonster(state.pending.id);
      return !(mm && mm.fx === 'stealth');
    })();
    return p;
  }
  function mbNormalize(st) {
    if (!st || typeof st !== 'object') return null;
    var s = clone(st);
    s.v = VERSION; s.key = 'mindbug';
    s.gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
    s.phase = ['play', 'bug', 'over'].indexOf(s.phase) >= 0 ? s.phase : 'play';
    var pls = toArr(s.players).map(function (p) {
      p = (p && typeof p === 'object') ? p : {};
      return {
        name: String(p.name == null ? '플레이어' : p.name), bot: !!p.bot,
        health: num(p.health, 0), mindbugs: num(p.mindbugs, 0),
        hand: toArr(p.hand).map(function (x) { return String(x == null ? '' : x); }),
        field: toArr(p.field).map(function (c) { c = (c && typeof c === 'object') ? c : {}; return { uid: num(c.uid, 0), id: String(c.id == null ? '' : c.id), ready: !!c.ready }; }),
        deck: toArr(p.deck).map(function (x) { return String(x == null ? '' : x); }),
        revivedIds: toArr(p.revivedIds).map(function (x) { return String(x == null ? '' : x); }),
        grave: toArr(p.grave).map(function (x) { return String(x == null ? '' : x); })
      };
    });
    while (pls.length < 2) pls.push({ name: '플레이어' + (pls.length + 1), bot: false, health: 0, mindbugs: 0, hand: [], field: [], deck: [], revivedIds: [], grave: [] });
    if (pls.length > 2) pls = pls.slice(0, 2);
    s.players = pls;
    s.n = 2;
    s.turnSeat = clampInt(s.turnSeat, 0, 1, 0);
    var pd = (s.pending && typeof s.pending === 'object') ? s.pending : {};
    s.pending = { seat: num(pd.seat, -1), uid: num(pd.uid, -1), id: String(pd.id == null ? '' : pd.id) };
    s.nextUid = Math.max(1, num(s.nextUid, 1));
    s.turnCount = num(s.turnCount, 0);
    s.maxTurns = Math.max(1, num(s.maxTurns, s.gameMode === 'classic' ? 60 : 50));
    s.seq = num(s.seq, 0);
    s.winner = num(s.winner, -1);
    s.tied = toArr(s.tied).map(function (x) { return num(x, 0); });
    var le = (s.lastEvent && typeof s.lastEvent === 'object') ? s.lastEvent : {};
    s.lastEvent = { type: String(le.type == null ? '' : le.type), seat: num(le.seat, -1), msg: String(le.msg == null ? '' : le.msg), dmg: num(le.dmg, 0) };
    return s;
  }
  function mbBot(state, seat, rng) {
    var r = rng || Math.random;
    if (!state || state.phase === 'over') return null;
    seat = Number(seat);
    if (state.phase === 'bug') {
      if (seat !== 1 - state.turnSeat) return null;
      var pd = state.pending || {};
      var pm = mbMonster(pd.id);
      if (!pm || pm.fx === 'stealth' || state.players[seat].mindbugs <= 0) return { type: 'decline' };
      return r() < 0.55 ? { type: 'mindbug' } : { type: 'decline' };
    }
    if (state.phase !== 'play' || seat !== state.turnSeat) return null;
    var me = state.players[seat];
    var readyIdx = -1, bestDmg = 0;
    for (var i = 0; i < me.field.length; i++) {
      if (!me.field[i].ready) continue;
      var m = mbMonster(me.field[i].id);
      var d = 1 + ((m && m.fx === 'poison') ? 1 : 0);
      if (m && m.fx === 'berserk' && me.field.length > 1) d += 1;
      if (d > bestDmg) { bestDmg = d; readyIdx = i; }
    }
    if (readyIdx >= 0) return { type: 'attack', fieldIdx: readyIdx };
    if (me.hand.length > 0) {
      var best = 0, bestPow = -1;
      for (var h = 0; h < me.hand.length; h++) {
        var mm = mbMonster(me.hand[h]);
        var pw = (mm ? mm.pow : 1) + ((mm && mm.fx === 'hunter') ? 0.5 : 0);
        if (pw > bestPow) { bestPow = pw; best = h; }
      }
      return { type: 'summon', handIdx: best };
    }
    return { type: 'pass' };
  }
  var META_MB = {
    key: 'mindbug', name: '마인드버그', emoji: '🧠',
    genre: 'duel', genreName: '2인 덱 결투',
    min: 2, max: 2, minP: 2, maxP: 2, bots: true, botTarget: 2, minutes: 8, isNew: true,
    desc: '몬스터를 소환해 싸우고, 상대가 낸 카드를 마인드버그로 빼앗는 2인 덱 결투',
    intro: '각자 10장의 몬스터 덱으로 체력을 먼저 0으로 만드는 2인 결투! 상대가 몬스터를 소환하면 마인드버그로 그 카드를 즉시 빼앗아 내 필드에 소환할 수 있어요. 독·사냥꾼·은신·질주·부활·광폭화 효과를 활용하세요.',
    tags: ['마인드버그', '2인', '결투', '몬스터', '덱', '블러프', 'mindbug'],
    modes: {
      speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '체력 2 · 마인드버그 1장' },
      classic: { name: '👑 클래식', emoji: '👑', desc: '체력 3 · 마인드버그 2장' }
    }
  };
  var PLUGIN_MB = buildPlugin(META_MB, {
    createState: mbCreate, applyAction: mbApply, projectForPlayer: mbProject,
    normalize: mbNormalize, nextBotAction: mbBot
  });

  /* =====================================================================
     Exports
     ===================================================================== */
  var GAMES = {
    mao: PLUGIN_MAO,
    ten: PLUGIN_TEN,
    sleepingqueens: PLUGIN_SQ,
    passbomb: PLUGIN_PB,
    chameleon: PLUGIN_CH,
    timebomb: PLUGIN_TB,
    mindbug: PLUGIN_MB
  };
  var KEYS = ['mao', 'ten', 'sleepingqueens', 'passbomb', 'chameleon', 'timebomb', 'mindbug'];

  var PACK = {
    VERSION: VERSION,
    keys: KEYS,
    games: GAMES,
    mao: PLUGIN_MAO,
    ten: PLUGIN_TEN,
    sleepingqueens: PLUGIN_SQ,
    passbomb: PLUGIN_PB,
    chameleon: PLUGIN_CH,
    timebomb: PLUGIN_TB,
    mindbug: PLUGIN_MB,
    data: {
      maoRules: MAO_RULES,
      tenColors: TEN_COLORS,
      sqQueenPts: SQ_QUEEN_PTS,
      chTopics: CH_TOPICS,
      mbMonsters: MB_MONSTERS,
      pbDict: PB_DICT,
      pbPrompts: PB_PROMPTS
    },
    helpers: {
      clone: clone,
      toArr: toArr,
      shuffleArr: shuffleArr,
      hangulChosung: hangulChosung,
      pbPromptMatches: pbPromptMatches,
      pbPromptCandidates: pbPromptCandidates,
      tenScore: tenScore,
      tenCardNum: tenCardNum,
      sqPoints: sqPoints,
      maoCardSuit: maoCardSuit,
      maoCardNum: maoCardNum,
      maoViolates: maoViolates,
      mbMonster: mbMonster,
      mbIds: MB_IDS
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = PACK;
  root.BH_G12 = PACK;

  /* BH_PLUGINS 가 이미 로드돼 있으면 자동 등록 (이미 등록된 key 는 건너뜀) */
  try {
    if (root.BH_PLUGINS && typeof root.BH_PLUGINS.register === 'function') {
      for (var i = 0; i < KEYS.length; i++) {
        var k = KEYS[i];
        if (!root.BH_PLUGINS.has(k)) root.BH_PLUGINS.register(GAMES[k]);
      }
    }
  } catch (e) { /* 레지스트리 등록 실패는 모듈 사용을 막지 않는다 */ }
})(typeof window !== 'undefined' ? window : globalThis);
