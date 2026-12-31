/* =====================================================================
   GAMES 3 — 5 additional pure, DOM-free game engines for the hub (3차 A):
     14. 벌레 포커 (Roach)     1~6인   바퀴벌레 포커 방식 · 8종 벌레 × 8장 · 블러핑
     15. 컬러 원카드 (Uno)      1~10인  우노 방식 · 4색 0~9·스킵·리버스·+2·와일드·+4 · 스택
     16. 카지노 다이스 (Casino) 1~6인   라스베가스 방식 · 주사위 8개 · 6곳 카지노 · 동률 상쇄
     17. 비밀 코드 (Code)       1~4인   다빈치 코드 방식 · 흑/백 0~11 · 숫자 추리
     18. 체스 (Chess)           1~2인   정통 체스 · 캐슬링·앙파상·프로모션·체크메이트
   Same contract as engine.js / games2.js:
     createState(cfg, rnd) · dispatch(state, act, rnd) · botAction(state[, seat])
     + BH.projectForPlayer(gameKey, state, seat) projections (secret separation).
   Loaded right AFTER games2.js (index.html) and works in the browser + Node.
   All names/themes/artwork are original — no trademarked illustrations.
   ===================================================================== */
(function (root) {
  'use strict';
  var BH = root.BH;
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function shuffle(a, rnd) { return BH.shuffle(a, rnd); }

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
     14. 벌레 포커 (Roach) — 1~6인 (1인 → AI 봇 3명) · 바퀴벌레 포커 방식
     - 8종 벌레 × 8장 = 64장 (2인은 6종 × 8장 = 48장)
     - 자기 턴: 손패 1장을 상대에게 뒷면으로 넘기며 "이건 OOO이야" 주장
     - 받은 사람: ① 진짜/거짓 판정 ② 몰래 보고 다른 사람에게 재주장(아직 안 본 사람이 있을 때만)
     - 같은 벌레 4장을 앞에 모으거나, 손패가 없는데 내야 하면 패배 → 나머지 승리
     ===================================================================== */
  var Roach = (function () {
    var BUGS = [
      { id: 0, name: '바퀴벌레', emoji: '🪳' },
      { id: 1, name: '쥐', emoji: '🐭' },
      { id: 2, name: '파리', emoji: '🪰' },
      { id: 3, name: '거미', emoji: '🕷️' },
      { id: 4, name: '개구리', emoji: '🐸' },
      { id: 5, name: '전갈', emoji: '🦂' },
      { id: 6, name: '박쥐', emoji: '🦇' },
      { id: 7, name: '노린재', emoji: '🪲' }
    ];
    function unseenTargets(s, pd) {
      var out = [];
      for (var i = 0; i < s.n; i++) if (i !== pd.to && pd.path.indexOf(i) < 0) out.push(i);
      return out;
    }
    function createState(cfg, rnd) {
      cfg = cfg || {};
      var r = rnd || Math.random;
      var plan = seatPlan(cfg, 6, 4);
      var n = plan.n;
      var rMode = cfg.gameMode === 'speed' ? 'speed' : 'classic';
      var typeCount = rMode === 'speed' ? (n <= 2 ? 5 : 6) : (n <= 2 ? 6 : 8);
      var loseCount = rMode === 'speed' ? 3 : 4;
      var deck = [];
      for (var t = 0; t < typeCount; t++) for (var k = 0; k < 8; k++) deck.push(t);
      deck = shuffle(deck, r);
      var hands = [];
      for (var i = 0; i < n; i++) hands.push([]);
      for (var d = 0; d < deck.length; d++) hands[d % n].push(deck[d]);
      hands.forEach(function (h) { h.sort(function (a, b) { return a - b; }); });
      var st = {
        n: n, humanCount: plan.humanCount, names: plan.names, bots: plan.bots, gameMode: rMode, typeCount: typeCount, loseCount: loseCount,
        hands: hands, table: hands.map(function () { return []; }),
        turn: Math.floor(r() * n) % n, phase: 'pass', pending: null, lastReveal: null,
        log: [], notice: '', result: null, over: false
      };
      st.log.push('🪳 벌레 포커 시작 — 같은 벌레 ' + loseCount + '장을 앞에 모으면 패배!');
      return st;
    }
    function finish(s, loser, reason) {
      var winners = [];
      for (var i = 0; i < s.n; i++) if (i !== loser) winners.push(i);
      s.over = true; s.phase = 'result';
      s.result = { loser: loser, winners: winners, reason: reason };
      s.log.push('💀 ' + reason);
    }
    function dispatch(st, act, rnd) {
      var s = clone(st);
      if (s.log && s.log.length > 80) s.log = s.log.slice(-80);
      if (s.over || s.phase === 'result') return s;
      s.notice = '';
      if (act.type === 'pass') {
        if (s.phase !== 'pass' || act.seat !== s.turn) return s;
        var seat = act.seat, card = act.card, to = act.to, claim = act.claim;
        if (!(card >= 0 && card < s.typeCount) || !(claim >= 0 && claim < s.typeCount)) return s;
        if (!(to >= 0 && to < s.n) || to === seat) return s;
        var hi = s.hands[seat].indexOf(card);
        if (hi < 0) return s;
        s.hands[seat].splice(hi, 1);
        s.pending = { card: card, claim: claim, from: seat, to: to, path: [seat, to], peeked: -1, hop: 1 };
        s.phase = 'pending';
        s.lastReveal = null;
        s.log.push('🂠 ' + s.names[seat] + ' 님이 ' + s.names[to] + ' 님에게 "이건 ' + BUGS[claim].name + '"이라고 넘겼어요.');
        return s;
      }
      if (act.type === 'peek') {
        if (s.phase !== 'pending' || !s.pending) return s;
        var pd = s.pending;
        if (act.seat !== pd.to || pd.peeked === act.seat) return s;
        if (!unseenTargets(s, pd).length) return s;
        pd.peeked = act.seat;
        s.log.push('👀 ' + s.names[act.seat] + ' 님이 몰래 봤어요.');
        return s;
      }
      if (act.type === 'passOn') {
        if (s.phase !== 'pending' || !s.pending) return s;
        var p2 = s.pending;
        if (act.seat !== p2.to || p2.peeked !== act.seat) return s;
        var to2 = act.to, claim2 = act.claim;
        if (!(claim2 >= 0 && claim2 < s.typeCount)) return s;
        if (!(to2 >= 0 && to2 < s.n) || to2 === act.seat) return s;
        if (p2.path.indexOf(to2) >= 0) return s;
        p2.from = act.seat; p2.to = to2; p2.claim = claim2; p2.peeked = -1; p2.hop = (p2.hop || 1) + 1;
        p2.path.push(to2);
        s.log.push('🔁 ' + s.names[act.seat] + ' 님이 "' + BUGS[claim2].name + '"이라고 ' + s.names[to2] + ' 님에게 넘겼어요.');
        return s;
      }
      if (act.type === 'judge') {
        if (s.phase !== 'pending' || !s.pending) return s;
        var p3 = s.pending;
        if (act.seat !== p3.to) return s;
        var call = act.call === true || act.call === 'true' || act.call === 'real';
        var truthful = p3.card === p3.claim;
        var correct = (call === truthful);
        var loser = correct ? p3.from : act.seat;
        s.table[loser].push(p3.card);
        s.table[loser].sort(function (a, b) { return a - b; });
        s.lastReveal = {
          card: p3.card, claim: p3.claim, truthful: truthful, call: call ? 'true' : 'false', correct: correct,
          judge: act.seat, sender: p3.from, loser: loser, path: p3.path.slice(), hops: p3.hop || 1
        };
        s.log.push('⚖️ ' + s.names[act.seat] + ' 님 판정: "' + BUGS[p3.claim].name + '" → 실제 ' + BUGS[p3.card].emoji + ' ' + BUGS[p3.card].name +
          ' · ' + (correct ? '정답!' : '오답!') + ' → ' + s.names[loser] + ' 님 앞에 놓임');
        s.pending = null;
        var cnt = {};
        var lc2 = s.loseCount || 4;
        for (var i = 0; i < s.table[loser].length; i++) {
          var tt = s.table[loser][i];
          cnt[tt] = (cnt[tt] || 0) + 1;
          if (cnt[tt] >= lc2) { finish(s, loser, s.names[loser] + ' 님이 ' + BUGS[tt].emoji + ' ' + BUGS[tt].name + ' ' + lc2 + '장을 모아 패배했어요!'); return s; }
        }
        s.turn = loser;
        s.phase = 'pass';
        if (!s.hands[s.turn].length) { finish(s, s.turn, s.names[s.turn] + ' 님이 손패가 다 떨어져 낼 카드가 없어 패배했어요!'); return s; }
        return s;
      }
      return s;
    }
    function botAction(st, seat) {
      var s = st;
      if (s.over || s.phase === 'result') return null;
      if (s.phase === 'pending' && s.pending) {
        var pd = s.pending;
        if (seat == null) seat = pd.to;
        if (seat !== pd.to) return null;
        var tg = unseenTargets(s, pd);
        if (pd.peeked === seat) {
          if (!tg.length) return null;
          var to = tg[Math.floor(Math.random() * tg.length)];
          var claim = Math.random() < 0.55 ? pd.card : ((pd.card + 1 + Math.floor(Math.random() * (s.typeCount - 1))) % s.typeCount);
          return { type: 'passOn', seat: seat, to: to, claim: claim };
        }
        if (tg.length && Math.random() < 0.3) return { type: 'peek', seat: seat };
        return { type: 'judge', seat: seat, call: Math.random() < 0.5 ? 'true' : 'false' };
      }
      if (s.phase === 'pass') {
        if (seat == null) seat = s.turn;
        if (seat !== s.turn) return null;
        var hand = s.hands[seat];
        if (!hand.length) return null;
        var card = hand[Math.floor(Math.random() * hand.length)];
        var others = [];
        for (var i = 0; i < s.n; i++) if (i !== seat) others.push(i);
        var to2 = others[Math.floor(Math.random() * others.length)];
        var claim2 = Math.random() < 0.55 ? card : ((card + 1 + Math.floor(Math.random() * (s.typeCount - 1))) % s.typeCount);
        return { type: 'pass', seat: seat, card: card, to: to2, claim: claim2 };
      }
      return null;
    }
    function projectRoach(s, state, seat) {
      s.handCounts = state.hands.map(function (h) { return h.length; });
      s.hands = state.hands.map(function (h, i) { return i === seat ? h.slice() : []; });
      if (state.pending) {
        var pd = clone(state.pending);
        if (pd.peeked !== seat) pd.card = null;   // only the receiver who peeked may see the actual bug
        s.pending = pd;
      }
      return s;
    }
    return {
      BUGS: BUGS, unseenTargets: unseenTargets, createState: createState, dispatch: dispatch,
      botAction: botAction, projectForPlayer: projectRoach
    };
  })();

  /* =====================================================================
     15. 컬러 원카드 (Uno) — 1~10인 (1인 → AI 봇 3명) · 우노 방식
     - 4색(빨강·노랑·초록·파랑) 0~9 + 스킵 + 리버스 + +2 + 와일드 + +4 와일드 (108장, 5인↑ 2벌)
     - 같은 색/숫자/기호 내기 · 없으면 1장 뽑기(낼 수 있으면 바로 내기) · +2/+4 누적 스택(기본 ON)
     - 1장 남을 때 "원카드!" 선언 — 안 외치면 다음 턴 전 상대가 "잡았다!" → 벌칙 2장
     ===================================================================== */
  var Uno = (function () {
    var COLORS = ['red', 'yellow', 'green', 'blue'];
    var COLOR_KR = ['빨강', '노랑', '초록', '파랑'];
    var BASE_DECK = [];
    (function () {
      for (var c = 0; c < 4; c++) {
        BASE_DECK.push({ c: c, v: '0' });
        for (var v = 1; v <= 9; v++) { BASE_DECK.push({ c: c, v: String(v) }); BASE_DECK.push({ c: c, v: String(v) }); }
        ['skip', 'rev', 'd2'].forEach(function (r) { BASE_DECK.push({ c: c, v: r }); BASE_DECK.push({ c: c, v: r }); });
      }
      for (var w = 0; w < 4; w++) { BASE_DECK.push({ c: 4, v: 'wild' }); BASE_DECK.push({ c: 4, v: 'wild4' }); }
    })();
    function cardOf(id) { return BASE_DECK[((id % 108) + 108) % 108]; }
    function topCard(s) { return s.discard[s.discard.length - 1]; }
    function topDef(s) { return cardOf(topCard(s)); }
    function playable(s, id) {
      if (!(id >= 0)) return false;
      var def = cardOf(id), top = topDef(s);
      if (s.drawStack > 0) {
        if (!s.stacking) return false;
        if (top.v === 'd2') return def.v === 'd2' || def.v === 'wild4';
        if (top.v === 'wild4') return def.v === 'wild4';
        return false;
      }
      if (def.c === 4) return true;
      if (def.c === s.color) return true;
      if (top.c !== 4 && def.v === top.v) return true;
      return false;
    }
    function nextSeat(s, from, steps) {
      var t = from;
      for (var k = 0; k < steps; k++) t = ((t + s.dir) % s.n + s.n) % s.n;
      return t;
    }
    function reshuffle(s) {
      if (s.discard.length <= 1) return;
      var top = s.discard.pop();
      s.deck = shuffle(s.discard.slice(), Math.random);
      s.discard = [top];
    }
    function drawCards(s, n) {
      var out = [];
      for (var i = 0; i < n; i++) {
        if (!s.deck.length) reshuffle(s);
        if (!s.deck.length) break;
        out.push(s.deck.pop());
      }
      return out;
    }
    function createState(cfg, rnd) {
      cfg = cfg || {};
      var r = rnd || Math.random;
      var plan = seatPlan(cfg, 10, 4);
      var n = plan.n;
      var decks = n >= 5 ? 2 : 1;
      var all = [];
      for (var i = 0; i < 108 * decks; i++) all.push(i);
      var deck = shuffle(all, r);
      var hands = [];
      for (var p = 0; p < n; p++) hands.push([]);
      for (var d = 0; d < 7; d++) for (var q = 0; q < n; q++) hands[q].push(deck.pop());
      var top = null;
      for (var guard = 0; guard < 300 && deck.length; guard++) {
        var cid = deck.pop();
        var dd = cardOf(cid);
        if (dd.v !== 'wild' && dd.v !== 'wild4') { top = cid; break; }
        deck.unshift(cid);
      }
      if (top == null) top = deck.pop();
      var td = cardOf(top);
      var uMode = cfg.gameMode === 'classic' ? 'classic' : 'speed';
      var st = {
        n: n, humanCount: plan.humanCount, names: plan.names, bots: plan.bots, decks: decks, gameMode: uMode,
        stacking: uMode === 'classic' ? false : cfg.stacking !== false,
        deck: deck, discard: [top], hands: hands, turn: Math.floor(r() * n) % n, dir: 1,
        color: td.c === 4 ? 0 : td.c, drawStack: 0, hasDrawn: false, drawnCard: null,
        unoPending: -1, unoDeclared: hands.map(function () { return false; }),
        phase: 'play', over: false, winner: null, result: null, lastAction: null,
        log: [], notice: ''
      };
      st.log.push('🌈 컬러 원카드 시작 — ' + n + '명 · ' + (decks > 1 ? '2벌 덱 216장' : '1벌 덱 108장') + ' · +2/+4 스택 ' + (st.stacking ? 'ON' : 'OFF'));
      return st;
    }
    function dispatch(st, act, rnd) {
      var s = clone(st);
      if (s.log && s.log.length > 80) s.log = s.log.slice(-80);
      if (s.over || s.phase === 'result') return s;
      s.notice = '';
      /* 원카드 선언/잡기 이외의 행동이 들어오면(다른 사람) 1장 선언 유예 창은 닫힌다 */
      if (act.type !== 'declareUno' && act.type !== 'catchUno' && s.unoPending >= 0 && act.seat !== s.unoPending) {
        s.unoPending = -1;
      }
      if (act.type === 'declareUno') {
        if (s.unoPending === act.seat && !s.unoDeclared[act.seat]) {
          s.unoDeclared[act.seat] = true; s.unoPending = -1;
          s.log.push('📣 ' + s.names[act.seat] + ' 님이 "원카드!"를 외쳤어요!');
        }
        return s;
      }
      if (act.type === 'catchUno') {
        if (s.unoPending >= 0 && s.unoPending !== act.seat && !s.unoDeclared[s.unoPending]) {
          var tgt = s.unoPending;
          var pen = drawCards(s, 2);
          s.hands[tgt] = s.hands[tgt].concat(pen);
          s.unoDeclared[tgt] = false; s.unoPending = -1;
          s.log.push('✋ ' + s.names[act.seat] + ' 님이 ' + s.names[tgt] + ' 님을 "잡았다!" → 벌칙 ' + pen.length + '장!');
        }
        return s;
      }
      if (act.type === 'play') {
        if (s.phase !== 'play' || act.seat !== s.turn) return s;
        var seat = act.seat, cid = act.card;
        var hi = s.hands[seat].indexOf(cid);
        if (hi < 0) return s;
        if (s.hasDrawn && cid !== s.drawnCard) return s;
        if (!playable(s, cid)) return s;
        var def = cardOf(cid);
        var col;
        if (def.c === 4) {
          col = Number(act.color);
          if (!(col >= 0 && col <= 3)) return s;
        } else col = def.c;
        s.hands[seat].splice(hi, 1);
        s.discard.push(cid);
        s.color = col;
        s.hasDrawn = false; s.drawnCard = null;
        s.lastAction = { seat: seat, card: cid, color: col, declared: false };
        s.log.push('🎴 ' + s.names[seat] + ' 님이 ' + cardText(def) + (def.c === 4 ? ' → ' + COLOR_KR[col] + ' 지정' : '') + ' 냈어요.');
        if (s.hands[seat].length === 0) {
          s.over = true; s.phase = 'result'; s.winner = seat;
          s.result = { winner: seat, winners: [seat], reason: s.names[seat] + ' 님이 손패를 다 털어 우승!' };
          s.unoPending = -1;
          s.log.push('🏆 ' + s.names[seat] + ' 우승!');
          return s;
        }
        if (s.hands[seat].length === 1) {
          if (act.declare) { s.unoDeclared[seat] = true; s.lastAction.declared = true; s.log.push('📣 ' + s.names[seat] + ' 님이 "원카드!"를 외쳤어요!'); }
          else { s.unoDeclared[seat] = false; s.unoPending = seat; }
        } else s.unoDeclared[seat] = false;
        var steps = 1;
        if (def.v === 'skip') steps = 2;
        else if (def.v === 'rev') { if (s.n === 2) steps = 2; else { s.dir = -s.dir; steps = 1; } }
        else if (def.v === 'd2') { s.drawStack += 2; }
        else if (def.v === 'wild4') { s.drawStack += 4; }
        s.turn = nextSeat(s, seat, steps);
        s.phase = 'play';
        return s;
      }
      if (act.type === 'draw') {
        if (s.phase !== 'play' || act.seat !== s.turn) return s;
        var seat2 = act.seat;
        if (s.hasDrawn) return s;
        if (s.drawStack > 0) {
          var got = drawCards(s, s.drawStack);
          s.hands[seat2] = s.hands[seat2].concat(got);
          s.log.push('🃏 ' + s.names[seat2] + ' 님이 +' + s.drawStack + ' 벌칙으로 ' + got.length + '장을 받고 턴을 넘겼어요.');
          s.drawStack = 0;
          s.turn = nextSeat(s, seat2, 1);
          return s;
        }
        var got1 = drawCards(s, 1);
        if (!got1.length) { s.log.push('🃏 덱이 비어 ' + s.names[seat2] + ' 님은 그냥 턴을 넘겼어요.'); s.turn = nextSeat(s, seat2, 1); return s; }
        s.hands[seat2].push(got1[0]);
        if (playable(s, got1[0])) {
          s.hasDrawn = true; s.drawnCard = got1[0];
          s.log.push('🃏 ' + s.names[seat2] + ' 님이 1장 뽑았어요 — 낼 수 있어요!');
        } else {
          s.log.push('🃏 ' + s.names[seat2] + ' 님이 1장 뽑았지만 낼 수 없어 턴을 넘겼어요.');
          s.turn = nextSeat(s, seat2, 1);
        }
        return s;
      }
      if (act.type === 'pass') {
        if (s.phase !== 'play' || act.seat !== s.turn || !s.hasDrawn) return s;
        s.hasDrawn = false; s.drawnCard = null;
        s.log.push('⏭ ' + s.names[act.seat] + ' 님이 턴을 넘겼어요.');
        s.turn = nextSeat(s, act.seat, 1);
        return s;
      }
      return s;
    }
    function cardText(def) {
      if (def.v === 'skip') return '⛔ 스킵';
      if (def.v === 'rev') return '🔄 리버스';
      if (def.v === 'd2') return '+2';
      if (def.v === 'wild') return '🌈 와일드';
      if (def.v === 'wild4') return '+4 와일드';
      return COLOR_KR[def.c] + ' ' + def.v;
    }
    function bestColor(s, seat) {
      var cnt = [0, 0, 0, 0];
      s.hands[seat].forEach(function (id) { var d = cardOf(id); if (d.c < 4) cnt[d.c]++; });
      var best = Math.floor(Math.random() * 4);
      var mx = -1;
      for (var i = 0; i < 4; i++) if (cnt[i] > mx) { mx = cnt[i]; best = i; }
      return best;
    }
    function botAction(st, seat) {
      var s = st;
      if (s.over || s.phase === 'result') return null;
      if (seat == null) seat = s.turn;
      if (s.unoPending === seat && !s.unoDeclared[seat]) return { type: 'declareUno', seat: seat };
      if (s.turn !== seat) {
        if (s.unoPending >= 0 && s.unoPending !== seat && !s.unoDeclared[s.unoPending]) return { type: 'catchUno', seat: seat };
        return null;
      }
      var hand = s.hands[seat];
      if (s.drawStack > 0) {
        var stackable = hand.filter(function (id) { return playable(s, id); });
        if (s.stacking && stackable.length) {
          var pickS = stackable.filter(function (v) { return cardOf(v).v === 'd2'; })[0];
          if (pickS == null) pickS = stackable[0];
          return { type: 'play', seat: seat, card: pickS, color: cardOf(pickS).c === 4 ? bestColor(s, seat) : undefined, declare: hand.length === 2 ? Math.random() < 0.85 : false };
        }
        return { type: 'draw', seat: seat };
      }
      if (s.hasDrawn) {
        if (s.drawnCard != null && playable(s, s.drawnCard)) {
          var dd = cardOf(s.drawnCard);
          return { type: 'play', seat: seat, card: s.drawnCard, color: dd.c === 4 ? bestColor(s, seat) : undefined, declare: hand.length === 2 ? Math.random() < 0.85 : false };
        }
        return { type: 'pass', seat: seat };
      }
      var opts = hand.filter(function (id) { return playable(s, id); });
      if (!opts.length) return { type: 'draw', seat: seat };
      var pick = opts[0], bs = -1e9;
      for (var k = 0; k < opts.length; k++) {
        var id = opts[k], d = cardOf(id);
        var sc = 1 + Math.random() * 0.5;
        if (d.c === 4) sc = d.v === 'wild4' ? 0.4 : 1.2;
        else {
          if (d.c === s.color) sc += 2;
          if (d.v === 'd2') sc += 1.5;
          if (d.v === 'skip' || d.v === 'rev') sc += 1;
          var same = 0;
          for (var q = 0; q < hand.length; q++) if (cardOf(hand[q]).c === d.c) same++;
          sc += same * 0.4;
        }
        if (sc > bs) { bs = sc; pick = id; }
      }
      var pd = cardOf(pick);
      return { type: 'play', seat: seat, card: pick, color: pd.c === 4 ? bestColor(s, seat) : undefined, declare: hand.length === 2 ? Math.random() < 0.85 : false };
    }
    function projectUno(s, state, seat) {
      s.handCounts = state.hands.map(function (h) { return h.length; });
      s.hands = state.hands.map(function (h, i) { return i === seat ? h.slice() : []; });
      s.deck = []; s.deckCount = state.deck.length;
      s.discard = state.discard.slice(-1);
      s.drawnCard = (state.turn === seat) ? state.drawnCard : null;
      return s;
    }
    return {
      COLORS: COLORS, COLOR_KR: COLOR_KR, BASE_DECK: BASE_DECK, cardOf: cardOf, cardText: cardText,
      canPlay: playable, createState: createState, dispatch: dispatch, botAction: botAction, projectForPlayer: projectUno
    };
  })();

  /* =====================================================================
     16. 카지노 다이스 (Casino) — 1~6인 (1인 → AI 봇 3명) · 라스베가스 방식
     - 1~6번 카지노 6곳에 매 라운드 최소 5만원 이상 지폐 배분 (총 4라운드)
     - 각자 주사위 8개 · 자기 턴에 남은 주사위 전부 굴리기 → 눈 하나 골라 같은 눈 전부 해당 카지노에 배치
     - 라운드 끝: 같은 개수인 플레이어들은 모두 탈락(동률 상쇄), 남은 최다 주사위 플레이어가 지폐 독식
     - 4라운드 후 총 상금 최다 1위 우승
     ===================================================================== */
  var Casino = (function () {
    var MAX_ROUNDS = 4, DICE = 8, MIN_BILL = 5; // 만원 단위
    var BILL_POOL = [10, 9, 9, 8, 8, 7, 7, 6, 6, 5, 5, 4, 4, 3, 3, 2, 2, 1, 1];
    function buildCasinos(r) {
      var pool = shuffle(BILL_POOL.slice(), r);
      var casinos = [], nextId = 1;
      for (var c = 0; c < 6; c++) {
        var bills = [], sum = 0;
        while (sum < MIN_BILL) {
          var v = pool.length ? pool.pop() : 5;
          bills.push({ id: nextId++, v: v });
          sum += v;
        }
        bills.sort(function (a, b) { return b.v - a.v; });
        casinos.push({ num: c + 1, bills: bills, total: sum, counts: [] });
      }
      return casinos;
    }
    function setupRound(st, r) {
      st.casinos = buildCasinos(r);
      for (var c = 0; c < 6; c++) st.casinos[c].counts = new Array(st.n).fill(0);
      st.diceLeft = new Array(st.n).fill(st.diceCount || DICE);
      st.rolled = [];
      st.turn = st.starter;
      st.phase = 'roll';
      st.roundGain = new Array(st.n).fill(0);
      st.log.push('🎰 라운드 ' + st.round + '/' + st.maxRounds + ' 시작 — 카지노 6곳에 지폐 배분 완료!');
    }
    function createState(cfg, rnd) {
      cfg = cfg || {};
      var r = rnd || Math.random;
      var plan = seatPlan(cfg, 6, 4);
      var n = plan.n;
      var cMode = cfg.gameMode === 'speed' ? 'speed' : 'classic';
      var diceN = cMode === 'speed' ? 6 : DICE;
      var st = {
        n: n, humanCount: plan.humanCount, names: plan.names, bots: plan.bots, gameMode: cMode, diceCount: diceN,
        round: 1, maxRounds: cMode === 'speed' ? 2 : MAX_ROUNDS, starter: Math.floor(r() * n) % n, turn: 0,
        diceLeft: new Array(n).fill(diceN), rolled: [], phase: 'roll',
        casinos: [], money: new Array(n).fill(0), roundGain: new Array(n).fill(0),
        lastRound: null, log: [], notice: '', result: null, over: false
      };
      setupRound(st, r);
      return st;
    }
    function scoreRound(s) {
      var per = [], gains = new Array(s.n).fill(0);
      for (var c = 0; c < 6; c++) {
        var cs = s.casinos[c];
        var counts = cs.counts;
        var pool = [];
        for (var i = 0; i < s.n; i++) if (counts[i] > 0) pool.push(i);
        var winner = -1, tiedOut = [];
        while (pool.length) {
          var mx = 0;
          pool.forEach(function (i2) { if (counts[i2] > mx) mx = counts[i2]; });
          var top = pool.filter(function (i3) { return counts[i3] === mx; });
          if (top.length === 1) { winner = top[0]; break; }
          tiedOut = tiedOut.concat(top);
          pool = pool.filter(function (i4) { return top.indexOf(i4) < 0; });
        }
        var amount = 0;
        if (winner >= 0) {
          for (var b = 0; b < cs.bills.length; b++) amount += cs.bills[b].v;
          gains[winner] += amount;
        }
        per.push({
          num: cs.num, counts: counts.slice(), winner: winner, tiedOut: tiedOut.slice(),
          amount: amount, bills: cs.bills.map(function (x) { return x.v; })
        });
      }
      for (var k = 0; k < s.n; k++) { s.money[k] += gains[k]; s.roundGain[k] = gains[k]; }
      s.lastRound = { round: s.round, per: per, gains: gains };
      s.log.push('💰 라운드 ' + s.round + ' 정산 — ' + s.names.map(function (nm, i5) { return nm + ' +' + gains[i5] + '만'; }).join(', '));
      if (s.round >= s.maxRounds) {
        var mxM = Math.max.apply(null, s.money);
        var winners = [];
        for (k = 0; k < s.n; k++) if (s.money[k] === mxM) winners.push(k);
        s.phase = 'result'; s.over = true;
        s.result = { winners: winners, money: s.money.slice(), max: mxM, reason: '최종 상금 ' + mxM + '만원!' };
      } else {
        s.phase = 'roundEnd';
      }
    }
    function dispatch(st, act, rnd) {
      var s = clone(st);
      if (s.log && s.log.length > 100) s.log = s.log.slice(-100);
      if (s.over || s.phase === 'result') return s;
      s.notice = '';
      if (act.type === 'roll') {
        if (s.phase !== 'roll' || act.seat !== s.turn) return s;
        if (s.diceLeft[act.seat] <= 0) return s;
        var r = rnd || Math.random;
        s.rolled = [];
        for (var i = 0; i < s.diceLeft[act.seat]; i++) s.rolled.push(1 + Math.floor(r() * 6));
        s.phase = 'place';
        s.log.push('🎲 ' + s.names[act.seat] + ' 님이 주사위 ' + s.diceLeft[act.seat] + '개를 굴렸어요: ' + s.rolled.join(', '));
        return s;
      }
      if (act.type === 'place') {
        if (s.phase !== 'place' || act.seat !== s.turn) return s;
        var face = act.face;
        if (!(face >= 1 && face <= 6)) return s;
        var cnt = 0;
        for (var j = 0; j < s.rolled.length; j++) if (s.rolled[j] === face) cnt++;
        if (!cnt) return s;
        var seat = act.seat;
        s.casinos[face - 1].counts[seat] += cnt;
        s.diceLeft[seat] -= cnt;
        s.log.push('📍 ' + s.names[seat] + ' 님이 ' + face + '번 카지노에 ' + face + '눈 ' + cnt + '개를 배치!');
        s.rolled = [];
        // next player with remaining dice
        var next = -1;
        for (var k = 1; k <= s.n; k++) { var t = (seat + k) % s.n; if (s.diceLeft[t] > 0) { next = t; break; } }
        if (next < 0) { scoreRound(s); return s; }
        s.turn = next;
        s.phase = 'roll';
        return s;
      }
      if (act.type === 'nextRound') {
        if (s.phase !== 'roundEnd') return s;
        s.round++;
        s.starter = (s.starter + 1) % s.n;
        s.lastRound = null;
        setupRound(s, rnd || Math.random);
        return s;
      }
      return s;
    }
    function botAction(st, seat) {
      var s = st;
      if (s.over || s.phase === 'result' || s.phase === 'roundEnd') return null;
      if (seat == null) seat = s.turn;
      if (seat !== s.turn) return null;
      if (s.phase === 'roll') return { type: 'roll', seat: seat };
      if (s.phase === 'place') {
        var faces = {};
        s.rolled.forEach(function (f) { faces[f] = (faces[f] || 0) + 1; });
        var best = -1, bs = -1e9;
        for (var f in faces) {
          var fv = Number(f);
          var pot = 0;
          s.casinos[fv - 1].bills.forEach(function (b) { pot += b.v; });
          // 이미 내가 앞서 있는 카지노는 가산, 상대가 많은 카지노는 견제
          var mine = s.casinos[fv - 1].counts[seat];
          var oppMax = 0;
          for (var q = 0; q < s.n; q++) if (q !== seat) oppMax = Math.max(oppMax, s.casinos[fv - 1].counts[q]);
          var sc = faces[f] * (pot + 4) + (mine > oppMax ? 8 : 0) - (oppMax >= mine + faces[f] ? 3 : 0) + Math.random() * 2;
          if (sc > bs) { bs = sc; best = fv; }
        }
        return { type: 'place', seat: seat, face: best };
      }
      return null;
    }
    function projectCasino(s, state, seat) { return s; } // all information is public
    return {
      BILL_POOL: BILL_POOL, DICE: DICE, MAX_ROUNDS: MAX_ROUNDS,
      createState: createState, dispatch: dispatch, botAction: botAction, projectForPlayer: projectCasino
    };
  })();

  /* =====================================================================
     17. 비밀 코드 (Code) — 1~4인 (1인 → AI 봇 3명) · 다빈치 코드 방식
     - 흑/백 타일 0~11 (조커 옵션 기본 OFF) = 24장 · 각자 4장(4인은 3장) 비공개 · 자동 오름차순(흑 < 백)
     - 자기 턴: 흑/백 더미에서 1장 뽑기 → 상대의 덮인 타일 1개 지목 + 숫자 추측
       · 맞히면 공개 & 계속 추리하거나 멈추기 (뽑은 타일은 내 손패에 비공개 정렬 삽입)
       · 틀리면 방금 뽑은 타일을 공개
     - 타인의 덮인 타일이 모두 공개되면 탈락, 최후 생존 1인 우승
     ===================================================================== */
  var Code = (function () {
    function tileOf(id) {
      if (id < 12) return { id: id, c: 'b', v: id, joker: false, label: String(id) };
      if (id < 24) return { id: id, c: 'w', v: id - 12, joker: false, label: String(id - 12) };
      return { id: id, c: id === 24 ? 'b' : 'w', v: null, joker: true, label: '—' };
    }
    function orderKey(id) {
      var t = tileOf(id);
      if (t.joker) return 100;
      return t.c === 'b' ? t.v : 12 + t.v;   // 흑 0~11 < 백 0~11
    }
    function insertTile(rack, id) {
      rack.push({ id: id, rev: false });
      rack.sort(function (a, b) { return orderKey(a.id) - orderKey(b.id); });
    }
    function tileName(id) {
      var t = tileOf(id);
      if (t.joker) return '조커 —';
      return (t.c === 'b' ? '흑 ' : '백 ') + t.v;
    }
    function createState(cfg, rnd) {
      cfg = cfg || {};
      var r = rnd || Math.random;
      var plan = seatPlan(cfg, 4, 4);
      var n = plan.n;
      var cdMode = cfg.gameMode === 'speed' ? 'speed' : 'classic';
      var rackSize = cdMode === 'speed' ? (n >= 4 ? 2 : 3) : (n >= 4 ? 3 : 4);
      var joker = !!cfg.joker;
      var black = [], white = [];
      for (var i = 0; i < 12; i++) { black.push(i); white.push(12 + i); }
      if (joker) { black.push(24); white.push(25); }
      var all = shuffle(black.concat(white), r);
      var racks = [];
      for (var p = 0; p < n; p++) racks.push([]);
      for (var k = 0; k < n * rackSize; k++) insertTile(racks[k % n], all.pop());
      var bp = [], wp = [];
      all.forEach(function (id) { var t = tileOf(id); if (t.c === 'b') bp.push(id); else wp.push(id); });
      bp = shuffle(bp, r); wp = shuffle(wp, r);
      var st = {
        n: n, humanCount: plan.humanCount, names: plan.names, bots: plan.bots, gameMode: cdMode, joker: joker, rackSize: rackSize,
        blackPile: bp, whitePile: wp, racks: racks, out: racks.map(function () { return false; }),
        turn: Math.floor(r() * n) % n, phase: 'draw', drawn: null, guessedRight: false,
        lastReveal: null, log: [], notice: '', result: null, over: false
      };
      st.log.push('🔐 비밀 코드 시작 — ' + n + '명 · 타일 ' + rackSize + '장씩 비공개 · 흑 < 백 순서');
      return st;
    }
    function aliveCount(s) { var c = 0; for (var i = 0; i < s.n; i++) if (!s.out[i]) c++; return c; }
    function nextAlive(s, from) {
      for (var k = 1; k <= s.n; k++) { var t = (from + k) % s.n; if (!s.out[t]) return t; }
      return from;
    }
    function finish(s, winner, reason) {
      s.over = true; s.phase = 'result';
      s.result = { winner: winner, winners: [winner], reason: reason };
      s.log.push('🏆 ' + reason);
    }
    function endTurn(s) {
      if (s.over) return;
      s.turn = nextAlive(s, s.turn);
      s.drawn = null; s.guessedRight = false;
      s.phase = (s.blackPile.length || s.whitePile.length) ? 'draw' : 'guess';
    }
    function isAllRevealed(rack) { for (var i = 0; i < rack.length; i++) if (!rack[i].rev) return false; return true; }
    function dispatch(st, act, rnd) {
      var s = clone(st);
      if (s.log && s.log.length > 80) s.log = s.log.slice(-80);
      if (s.over || s.phase === 'result') return s;
      s.notice = '';
      if (act.type === 'draw') {
        if (s.phase !== 'draw' || act.seat !== s.turn) return s;
        var pile = act.pile === 'w' ? s.whitePile : s.blackPile;
        var other = act.pile === 'w' ? s.blackPile : s.whitePile;
        if (!pile.length) { if (other.length) { var tmp = pile; pile = other; other = tmp; } else return s; }
        var id = pile.pop();
        insertTile(s.racks[act.seat], id);
        s.drawn = id; s.guessedRight = false; s.phase = 'guess'; s.lastReveal = null;
        s.log.push('🎴 ' + s.names[act.seat] + ' 님이 ' + (act.pile === 'w' ? '백' : '흑') + ' 더미에서 타일 1장을 뽑았어요 (비공개)');
        return s;
      }
      if (act.type === 'guess') {
        if (s.phase !== 'guess' || act.seat !== s.turn) return s;
        var seat = act.seat, target = act.target, idx = act.idx, value = act.value;
        if (!(target >= 0 && target < s.n) || target === seat || s.out[target]) return s;
        var rack = s.racks[target];
        if (!(idx >= 0 && idx < rack.length) || rack[idx].rev) return s;
        if (!(value >= 0 && value <= 11) || Math.floor(value) !== value) return s;
        var tt = tileOf(rack[idx].id);
        var correct = !tt.joker && tt.v === value;
        if (correct) {
          rack[idx].rev = true;
          s.lastReveal = { by: seat, target: target, idx: idx, value: value, correct: true, tile: tileName(rack[idx].id) };
          s.guessedRight = true;
          s.log.push('🎯 ' + s.names[seat] + ' 님 적중! ' + s.names[target] + ' 님의 [' + tileName(rack[idx].id) + '] 타일 공개!');
          if (isAllRevealed(rack)) {
            s.out[target] = true;
            s.log.push('💀 ' + s.names[target] + ' 님의 타일이 모두 공개되어 탈락!');
            if (aliveCount(s) <= 1) {
              var w = nextAlive(s, target);
              finish(s, w, s.names[w] + ' 님이 최후까지 살아남아 우승!');
              return s;
            }
          }
          return s;
        }
        s.lastReveal = { by: seat, target: target, idx: idx, value: value, correct: false, tile: s.drawn != null ? tileName(s.drawn) : null };
        if (s.drawn != null) {
          var myRack = s.racks[seat];
          for (var i = 0; i < myRack.length; i++) if (myRack[i].id === s.drawn && !myRack[i].rev) { myRack[i].rev = true; break; }
        }
        s.log.push('❌ ' + s.names[seat] + ' 님 추측 실패 — 뽑은 타일 [' + (s.drawn != null ? tileName(s.drawn) : '없음') + '] 공개!');
        if (isAllRevealed(s.racks[seat])) {
          s.out[seat] = true;
          s.log.push('💀 ' + s.names[seat] + ' 님의 타일이 모두 공개되어 탈락!');
          if (aliveCount(s) <= 1) {
            var w2 = nextAlive(s, seat);
            finish(s, w2, s.names[w2] + ' 님이 최후까지 살아남아 우승!');
            return s;
          }
        }
        endTurn(s);
        return s;
      }
      if (act.type === 'stop') {
        if (s.phase !== 'guess' || act.seat !== s.turn || !s.guessedRight) return s;
        s.log.push('✋ ' + s.names[act.seat] + ' 님이 추리를 멈추고 턴을 마쳤어요.');
        endTurn(s);
        return s;
      }
      return s;
    }
    function candidatesFor(s, target, idx) {
      var t = tileOf(s.racks[target][idx].id);
      if (t.joker) return [];
      var lo = -1, hi = 100;
      var rack = s.racks[target];
      for (var i = 0; i < idx; i++) {
        var e = rack[i];
        if (!e.rev) continue;
        var et = tileOf(e.id);
        if (et.joker) continue;
        var k = orderKey(e.id);
        if (k > lo) lo = k;
      }
      for (var j = idx + 1; j < rack.length; j++) {
        var e2 = rack[j];
        if (!e2.rev) continue;
        var et2 = tileOf(e2.id);
        if (et2.joker) continue;
        var k2 = orderKey(e2.id);
        if (k2 < hi) hi = k2;
      }
      var out = [];
      for (var v = 0; v <= 11; v++) {
        var key = t.c === 'b' ? v : 12 + v;
        if (key > lo && key < hi) out.push(v);
      }
      return out;
    }
    function botAction(st, seat) {
      var s = st;
      if (s.over || s.phase === 'result') return null;
      if (seat == null) seat = s.turn;
      if (seat !== s.turn) return null;
      if (s.phase === 'draw') {
        var b = s.blackPile.length, w = s.whitePile.length;
        if (!b && !w) return null;
        var pile = b >= w ? 'b' : 'w';
        return { type: 'draw', seat: seat, pile: pile };
      }
      if (s.phase === 'guess') {
        var cands = [];
        for (var t = 0; t < s.n; t++) {
          if (t === seat || s.out[t]) continue;
          var rack = s.racks[t];
          for (var i = 0; i < rack.length; i++) {
            if (rack[i].rev) continue;
            var cd = candidatesFor(s, t, i);
            if (!cd.length) continue;
            cands.push({ target: t, idx: i, cands: cd });
          }
        }
        if (!cands.length) return s.guessedRight ? { type: 'stop', seat: seat } : null;
        if (s.guessedRight && Math.random() < 0.04) return { type: 'stop', seat: seat };
        cands.sort(function (a, b2) { return a.cands.length - b2.cands.length; });
        var minLen = cands[0].cands.length;
        var pool = cands.filter(function (c) { return c.cands.length <= minLen + (Math.random() < 0.25 ? 1 : 0); });
        var pick = pool[Math.floor(Math.random() * pool.length)];
        var val = pick.cands[Math.floor(Math.random() * pick.cands.length)];
        return { type: 'guess', seat: seat, target: pick.target, idx: pick.idx, value: val };
      }
      return null;
    }
    function projectCode(s, state, seat) {
      var revealAll = !!state.over;
      s.blackPile = []; s.whitePile = [];
      s.blackCount = state.blackPile.length; s.whiteCount = state.whitePile.length;
      s.racks = state.racks.map(function (rack, i) {
        var mine = (i === seat) || revealAll;
        return rack.map(function (e) {
          var t = tileOf(e.id);
          if (mine) return { c: t.c, v: t.v, joker: t.joker, label: t.label, rev: !!e.rev };
          return { c: t.c, v: e.rev ? t.v : null, joker: e.rev ? t.joker : false, label: e.rev ? t.label : null, rev: !!e.rev };
        });
      });
      s.drawn = (state.turn === seat) ? state.drawn : null;
      return s;
    }
    return {
      tileOf: tileOf, orderKey: orderKey, tileName: tileName, candidatesFor: candidatesFor,
      createState: createState, dispatch: dispatch, botAction: botAction, projectForPlayer: projectCode
    };
  })();

  /* =====================================================================
     18. 체스 (Chess) — 1~2인 (1인 → AI 봇) · 정통 체스 전체 규칙
     - 8×8 · 모든 기물 합법수 · 체크/체크메이트/스테일메이트
     - 캐슬링(킹·룩 이동 이력 · 경유칸 공격 금지) · 앙파상 · 폰 프로모션(퀸/룩/비숍/나이트)
     - 3회 동형 / 50수 무승부 · 기보(SAN) · 최근 이동 하이라이트
     - AI 봇: 기물 가치·중앙·체크 평가 기반 미니맥스 2수 (알파-베타)
     ===================================================================== */
  var Chess = (function () {
    var START = [
      'bR', 'bN', 'bB', 'bQ', 'bK', 'bB', 'bN', 'bR',
      'bP', 'bP', 'bP', 'bP', 'bP', 'bP', 'bP', 'bP',
      null, null, null, null, null, null, null, null,
      null, null, null, null, null, null, null, null,
      null, null, null, null, null, null, null, null,
      null, null, null, null, null, null, null, null,
      'wP', 'wP', 'wP', 'wP', 'wP', 'wP', 'wP', 'wP',
      'wR', 'wN', 'wB', 'wQ', 'wK', 'wB', 'wN', 'wR'
    ];
    var KNIGHT = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
    var KDIR = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
    var DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
    var ORTH = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    var ALLDIR = DIAG.concat(ORTH);
    var VAL = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 0 };
    function inb(r, c) { return r >= 0 && r < 8 && c >= 0 && c < 8; }
    function sqName(i) { return 'abcdefgh'[i % 8] + (8 - Math.floor(i / 8)); }
    function findKing(board, color) {
      for (var i = 0; i < 64; i++) if (board[i] === color + 'K') return i;
      return -1;
    }
    function attacked(board, sq, byColor) {
      if (sq < 0) return false;
      var r = Math.floor(sq / 8), c = sq % 8;
      var pr = byColor === 'w' ? r + 1 : r - 1;
      for (var dc = -1; dc <= 1; dc += 2) {
        if (inb(pr, c + dc) && board[pr * 8 + c + dc] === byColor + 'P') return true;
      }
      for (var k = 0; k < KNIGHT.length; k++) {
        var nr = r + KNIGHT[k][0], nc = c + KNIGHT[k][1];
        if (inb(nr, nc) && board[nr * 8 + nc] === byColor + 'N') return true;
      }
      for (var kd = 0; kd < KDIR.length; kd++) {
        var kr = r + KDIR[kd][0], kc = c + KDIR[kd][1];
        if (inb(kr, kc) && board[kr * 8 + kc] === byColor + 'K') return true;
      }
      for (var d = 0; d < DIAG.length; d++) {
        var rr = r + DIAG[d][0], cc = c + DIAG[d][1];
        while (inb(rr, cc)) {
          var p = board[rr * 8 + cc];
          if (p) { if (p[0] === byColor && (p[1] === 'B' || p[1] === 'Q')) return true; break; }
          rr += DIAG[d][0]; cc += DIAG[d][1];
        }
      }
      for (var o = 0; o < ORTH.length; o++) {
        var r3 = r + ORTH[o][0], c3 = c + ORTH[o][1];
        while (inb(r3, c3)) {
          var p3 = board[r3 * 8 + c3];
          if (p3) { if (p3[0] === byColor && (p3[1] === 'R' || p3[1] === 'Q')) return true; break; }
          r3 += ORTH[o][0]; c3 += ORTH[o][1];
        }
      }
      return false;
    }
    function kingInCheck(board, color) {
      var k = findKing(board, color);
      if (k < 0) return false;
      return attacked(board, k, color === 'w' ? 'b' : 'w');
    }
    function pushPawn(out, from, to, promo, pc) {
      if (promo) {
        ['q', 'r', 'b', 'n'].forEach(function (pr) { out.push({ from: from, to: to, piece: pc, promo: pr }); });
      } else out.push({ from: from, to: to, piece: pc });
    }
    function pseudoMoves(st, color) {
      var b = st.board, out = [];
      var opp = color === 'w' ? 'b' : 'w';
      for (var i = 0; i < 64; i++) {
        var pc = b[i];
        if (!pc || pc[0] !== color) continue;
        var t = pc[1], r = Math.floor(i / 8), c = i % 8;
        if (t === 'P') {
          var dir = color === 'w' ? -1 : 1;
          var startRow = color === 'w' ? 6 : 1;
          var promoRow = color === 'w' ? 0 : 7;
          var r1 = r + dir;
          if (inb(r1, c) && !b[r1 * 8 + c]) {
            pushPawn(out, i, r1 * 8 + c, r1 === promoRow, pc);
            if (r === startRow && !b[(r + 2 * dir) * 8 + c]) out.push({ from: i, to: (r + 2 * dir) * 8 + c, piece: pc, dbl: true });
          }
          for (var dc = -1; dc <= 1; dc += 2) {
            var cc = c + dc;
            if (!inb(r1, cc)) continue;
            var tgt = b[r1 * 8 + cc];
            if (tgt && tgt[0] !== color) pushPawn(out, i, r1 * 8 + cc, r1 === promoRow, pc);
            else if (!tgt && st.ep === r1 * 8 + cc) out.push({ from: i, to: r1 * 8 + cc, piece: pc, ep: true, capture: opp + 'P' });
          }
        } else if (t === 'N') {
          for (var n = 0; n < KNIGHT.length; n++) {
            var nr = r + KNIGHT[n][0], nc = c + KNIGHT[n][1];
            if (!inb(nr, nc)) continue;
            var q = b[nr * 8 + nc];
            if (!q || q[0] !== color) out.push({ from: i, to: nr * 8 + nc, piece: pc });
          }
        } else if (t === 'K') {
          for (var kd = 0; kd < KDIR.length; kd++) {
            var kr = r + KDIR[kd][0], kc = c + KDIR[kd][1];
            if (!inb(kr, kc)) continue;
            var q2 = b[kr * 8 + kc];
            if (!q2 || q2[0] !== color) out.push({ from: i, to: kr * 8 + kc, piece: pc });
          }
          if (color === 'w' && i === 60) {
            if (st.castling.wK && b[63] === 'wR' && !b[61] && !b[62] && !attacked(b, 60, opp) && !attacked(b, 61, opp) && !attacked(b, 62, opp)) out.push({ from: 60, to: 62, piece: pc, castle: 'K' });
            if (st.castling.wQ && b[56] === 'wR' && !b[59] && !b[58] && !b[57] && !attacked(b, 60, opp) && !attacked(b, 59, opp) && !attacked(b, 58, opp)) out.push({ from: 60, to: 58, piece: pc, castle: 'Q' });
          } else if (color === 'b' && i === 4) {
            if (st.castling.bK && b[7] === 'bR' && !b[5] && !b[6] && !attacked(b, 4, opp) && !attacked(b, 5, opp) && !attacked(b, 6, opp)) out.push({ from: 4, to: 6, piece: pc, castle: 'K' });
            if (st.castling.bQ && b[0] === 'bR' && !b[3] && !b[2] && !b[1] && !attacked(b, 4, opp) && !attacked(b, 3, opp) && !attacked(b, 2, opp)) out.push({ from: 4, to: 2, piece: pc, castle: 'Q' });
          }
        } else {
          var dirs = t === 'B' ? DIAG : t === 'R' ? ORTH : ALLDIR;
          for (var d = 0; d < dirs.length; d++) {
            var rr = r + dirs[d][0], cc2 = c + dirs[d][1];
            while (inb(rr, cc2)) {
              var q3 = b[rr * 8 + cc2];
              if (!q3) out.push({ from: i, to: rr * 8 + cc2, piece: pc });
              else { if (q3[0] !== color) out.push({ from: i, to: rr * 8 + cc2, piece: pc }); break; }
              rr += dirs[d][0]; cc2 += dirs[d][1];
            }
          }
        }
      }
      return out;
    }
    function applyBoard(board, mv) {
      var b = board.slice();
      var pc = b[mv.from];
      var color = pc[0];
      b[mv.from] = null;
      if (mv.ep) b[mv.to + (color === 'w' ? 8 : -8)] = null;
      if (mv.castle === 'K') { if (color === 'w') { b[63] = null; b[61] = 'wR'; } else { b[7] = null; b[5] = 'bR'; } }
      if (mv.castle === 'Q') { if (color === 'w') { b[56] = null; b[59] = 'wR'; } else { b[0] = null; b[3] = 'bR'; } }
      b[mv.to] = mv.promo ? (color + mv.promo.toUpperCase()) : pc;
      return b;
    }
    function legalMoves(st, color) {
      var pseudo = pseudoMoves(st, color), out = [];
      for (var i = 0; i < pseudo.length; i++) {
        var mv = pseudo[i];
        var nb = applyBoard(st.board, mv);
        if (!kingInCheck(nb, color)) out.push(mv);
      }
      return out;
    }
    function updateCastling(c, color, mv) {
      if (mv.piece[1] === 'K') {
        if (color === 'w') { c.wK = false; c.wQ = false; } else { c.bK = false; c.bQ = false; }
      }
      if (mv.piece[1] === 'R') {
        if (mv.from === 63) c.wK = false;
        if (mv.from === 56) c.wQ = false;
        if (mv.from === 7) c.bK = false;
        if (mv.from === 0) c.bQ = false;
      }
      if (mv.to === 63) c.wK = false;
      if (mv.to === 56) c.wQ = false;
      if (mv.to === 7) c.bK = false;
      if (mv.to === 0) c.bQ = false;
    }
    function posKey(st) {
      return st.board.map(function (p) { return p || '.'; }).join('') + '|' + st.turn + '|' +
        (st.castling.wK ? 'K' : '') + (st.castling.wQ ? 'Q' : '') + (st.castling.bK ? 'k' : '') + (st.castling.bQ ? 'q' : '') + '|' + st.ep;
    }
    function insufficient(board) {
      var minor = 0, other = 0;
      for (var i = 0; i < 64; i++) {
        var p = board[i];
        if (!p || p[1] === 'K') continue;
        if (p[1] === 'B' || p[1] === 'N') minor++; else other++;
      }
      if (other > 0) return false;
      return minor <= 1; // K vs K · K+minor vs K
    }
    function createState(cfg, rnd) {
      cfg = cfg || {};
      var plan = seatPlan(cfg, 2, 2);
      var n = plan.n;
      var chMode = cfg.gameMode === 'speed' ? 'speed' : 'classic';
      var st = {
        n: n, humanCount: plan.humanCount, names: plan.names, bots: plan.bots, gameMode: chMode,
        captures: { w: 0, b: 0 }, captureTarget: 5,
        board: START.slice(), turn: 'w',
        castling: { wK: true, wQ: true, bK: true, bQ: true }, ep: -1,
        halfmove: 0, fullmove: 1, check: false, over: false, phase: 'play',
        history: [], posCounts: {}, lastMove: null, status: 'playing',
        result: null, log: [], notice: ''
      };
      st.posCounts = {};
      st.posCounts[posKey(st)] = 1;
      st.log.push('♞ 체스 시작 — 백(' + st.names[0] + ') vs 흑(' + st.names[1] + ')');
      return st;
    }
    function dispatch(st, act, rnd) {
      var s = clone(st);
      if (s.log && s.log.length > 120) s.log = s.log.slice(-120);
      if (s.over || act.type !== 'move') return s;
      s.notice = '';
      var color = s.turn;
      var legal = legalMoves(s, color);
      var chosen = null;
      var wantPromo = act.promo ? String(act.promo).toLowerCase() : null;
      for (var i = 0; i < legal.length; i++) {
        var m = legal[i];
        if (m.from !== act.from || m.to !== act.to) continue;
        if (m.promo) { if (wantPromo && m.promo !== wantPromo) continue; if (!wantPromo) continue; }
        chosen = m; break;
      }
      if (!chosen) return s;
      var mv = chosen;
      var moving = s.board[mv.from];
      var captured = s.board[mv.to] || (mv.ep ? (color === 'w' ? 'bP' : 'wP') : null);
      var sr = Math.floor(mv.from / 8), sc = mv.from % 8;
      var san;
      if (mv.castle) san = mv.castle === 'K' ? 'O-O' : 'O-O-O';
      else {
        var pt = mv.piece[1];
        var letter = pt === 'P' ? '' : pt;
        var cap = captured ? 'x' : '';
        if (pt === 'P') {
          san = (cap ? 'abcdefgh'[sc] + 'x' : '') + sqName(mv.to);
        } else {
          var others = legal.filter(function (m2) { return m2.to === mv.to && m2.from !== mv.from && m2.piece[1] === pt; });
          var dis = '';
          if (others.length) {
            var sameFile = others.some(function (m2) { return m2.from % 8 === sc; });
            var sameRank = others.some(function (m2) { return Math.floor(m2.from / 8) === sr; });
            if (!sameFile) dis = 'abcdefgh'[sc];
            else if (!sameRank) dis = String(8 - sr);
            else dis = sqName(mv.from);
          }
          san = letter + dis + cap + sqName(mv.to);
        }
        if (mv.promo) san += '=' + mv.promo.toUpperCase();
      }
      s.board = applyBoard(s.board, mv);
      updateCastling(s.castling, color, mv);
      s.ep = mv.dbl ? (mv.from + mv.to) / 2 : -1;
      if (mv.piece[1] === 'P' || captured) s.halfmove = 0; else s.halfmove = (s.halfmove || 0) + 1;
      if (color === 'b') s.fullmove = (s.fullmove || 1) + 1;
      s.turn = color === 'w' ? 'b' : 'w';
      s.lastMove = { from: mv.from, to: mv.to };
      var opp = s.turn;
      var oppInCheck = kingInCheck(s.board, opp);
      var oppMoves = legalMoves(s, opp);
      s.check = oppInCheck;
      var moverSeat = color === 'w' ? 0 : 1;
      if (!oppMoves.length) {
        if (oppInCheck) {
          s.over = true; s.status = 'checkmate'; san += '#';
          s.result = { winner: color, winnerSeat: moverSeat, winners: [moverSeat], reason: '체크메이트! ' + (s.names[moverSeat] || '') + ' (' + (color === 'w' ? '백' : '흑') + ') 승리' };
        } else {
          s.over = true; s.status = 'stalemate';
          s.result = { winner: null, winnerSeat: null, winners: [], reason: '스테일메이트 — 무승부' };
        }
      } else if (oppInCheck) san += '+';
      /* 포획 수 기록 + ⚡ 스피드 체스: 상대 기물 5개를 먼저 잡으면 즉시 승리 (체크메이트도 승리) */
      if (captured) {
        s.captures = s.captures || { w: 0, b: 0 };
        s.captures[color] = (s.captures[color] || 0) + 1;
      }
      if (!s.over && s.gameMode === 'speed' && (s.captures[color] || 0) >= (s.captureTarget || 5)) {
        s.over = true; s.status = 'hunt';
        s.result = { winner: color, winnerSeat: moverSeat, winners: [moverSeat], reason: '🎯 스피드 체스 — ' + (s.names[moverSeat] || '') + ' (' + (color === 'w' ? '백' : '흑') + ') 님이 기물 ' + (s.captureTarget || 5) + '개를 먼저 잡았어요!' };
      }
      if (!s.over) {
        var key = posKey(s);
        s.posCounts = s.posCounts || {};
        s.posCounts[key] = (s.posCounts[key] || 0) + 1;
        if (s.posCounts[key] >= 3) {
          s.over = true; s.status = 'draw';
          s.result = { winner: null, winnerSeat: null, winners: [], reason: '3회 동형 반복 — 무승부' };
        } else if (s.halfmove >= 100) {
          s.over = true; s.status = 'draw';
          s.result = { winner: null, winnerSeat: null, winners: [], reason: '50수 규칙 — 무승부' };
        } else if (insufficient(s.board)) {
          s.over = true; s.status = 'draw';
          s.result = { winner: null, winnerSeat: null, winners: [], reason: '기물 부족 — 무승부' };
        }
      }
      s.history.push({ from: mv.from, to: mv.to, piece: mv.piece, captured: captured, promo: mv.promo || null, castle: mv.castle || null, san: san });
      s.log.push('♞ ' + s.history.length + '. ' + (color === 'w' ? '백' : '흑') + ' ' + san);
      if (s.over) s.phase = 'result';
      return s;
    }
    /* ---------- AI bot: alpha-beta minimax (depth 2), white-positive evaluation ---------- */
    function evaluate(st) {
      var score = 0, board = st.board;
      for (var i = 0; i < 64; i++) {
        var pc = board[i];
        if (!pc) continue;
        var v = VAL[pc[1]];
        var r = Math.floor(i / 8), c = i % 8;
        var center = (3.5 - Math.abs(r - 3.5)) + (3.5 - Math.abs(c - 3.5));
        var bonus = pc[1] === 'K' ? 0 : (pc[1] === 'P' ? center * 2 : center * 3);
        score += (pc[0] === 'w' ? 1 : -1) * (v + bonus);
      }
      return score;
    }
    function applyFast(st, mv) {
      var color = st.turn;
      var ns = {
        board: applyBoard(st.board, mv), turn: color === 'w' ? 'b' : 'w',
        castling: { wK: st.castling.wK, wQ: st.castling.wQ, bK: st.castling.bK, bQ: st.castling.bQ },
        ep: mv.dbl ? (mv.from + mv.to) / 2 : -1, halfmove: 0
      };
      updateCastling(ns.castling, color, mv);
      return ns;
    }
    function mvScore(board, m) {
      var s = 0;
      var cap = board[m.to];
      if (cap) s += 10 * VAL[cap[1]] - VAL[m.piece[1]];
      if (m.promo) s += 800;
      if (m.castle) s += 50;
      return s;
    }
    var MATE = 100000;
    function search(st, depth, alpha, beta) {
      if (depth <= 0) return evaluate(st);
      var color = st.turn;
      var moves = legalMoves(st, color);
      if (!moves.length) {
        if (kingInCheck(st.board, color)) return color === 'w' ? (-MATE + (4 - depth)) : (MATE - (4 - depth));
        return 0;
      }
      moves.sort(function (a, b) { return mvScore(st.board, b) - mvScore(st.board, a); });
      if (color === 'w') {
        var best = -Infinity;
        for (var i = 0; i < moves.length; i++) {
          var sc = search(applyFast(st, moves[i]), depth - 1, alpha, beta);
          if (sc > best) best = sc;
          if (best > alpha) alpha = best;
          if (alpha >= beta) break;
        }
        return best;
      }
      var best2 = Infinity;
      for (var j = 0; j < moves.length; j++) {
        var sc2 = search(applyFast(st, moves[j]), depth - 1, alpha, beta);
        if (sc2 < best2) best2 = sc2;
        if (best2 < beta) beta = best2;
        if (alpha >= beta) break;
      }
      return best2;
    }
    function botAction(st, seat) {
      var s = st;
      if (s.over) return null;
      var color = s.turn;
      if (seat != null && ((seat === 0 ? 'w' : 'b') !== color)) return null;
      var moves = legalMoves(s, color);
      if (!moves.length) return null;
      moves.sort(function (a, b) { return mvScore(s.board, b) - mvScore(s.board, a); });
      var best = moves[0], bestSc = color === 'w' ? -Infinity : Infinity;
      var alpha = -Infinity, beta = Infinity;
      for (var i = 0; i < moves.length; i++) {
        var ns = applyFast(s, moves[i]);
        var sc = search(ns, 1, alpha, beta);
        sc += Math.random() * 3 - 1.5;
        if (color === 'w' ? sc > bestSc : sc < bestSc) { bestSc = sc; best = moves[i]; }
        if (color === 'w' && bestSc > alpha) alpha = bestSc;
        if (color === 'b' && bestSc < beta) beta = bestSc;
      }
      return { type: 'move', from: best.from, to: best.to, promo: best.promo || undefined };
    }
    function projectChess(s, state, seat) { return s; } // fully public board
    return {
      START: START, VAL: VAL, sqName: sqName, kingInCheck: kingInCheck, attacked: attacked,
      legalMoves: legalMoves, pseudoMoves: pseudoMoves, posKey: posKey,
      createState: createState, dispatch: dispatch, botAction: botAction, projectForPlayer: projectChess
    };
  })();

  /* ---- export + projection dispatch ---- */
  BH.Roach = Roach;
  BH.Uno = Uno;
  BH.Casino = Casino;
  BH.Code = Code;
  BH.Chess = Chess;

  var baseProject = BH.projectForPlayer;
  BH.projectForPlayer = function (gameKey, state, seat) {
    if (!state) return null;
    if (typeof seat !== 'number' || isNaN(seat)) seat = -1;
    if (gameKey === 'roach') return Roach.projectForPlayer(clone(state), state, seat);
    if (gameKey === 'uno') return Uno.projectForPlayer(clone(state), state, seat);
    if (gameKey === 'casino') return Casino.projectForPlayer(clone(state), state, seat);
    if (gameKey === 'code') return Code.projectForPlayer(clone(state), state, seat);
    if (gameKey === 'chess') return Chess.projectForPlayer(clone(state), state, seat);
    return baseProject(gameKey, state, seat);
  };
  root.BH_GAMES3 = { Roach: Roach, Uno: Uno, Casino: Casino, Code: Code, Chess: Chess };
})(typeof window !== 'undefined' ? window : globalThis);
