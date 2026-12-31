/* =====================================================================
   GAMES 10-TRUMP-KR — 🇰🇷 한국 카드·추리 6종 통합팩 (trumpkr)

   독립 플러그인 모듈 (병렬 안전 — engine.js · protocol.js · app.js · catalog.js ·
   modes.js · index.html · transport.js · firebase-config.js 를 전혀 건드리지 않는다)

     hula      🎴  훌라           (2~4인)  멜드·붙이기·스톱/훌라 · 벌점 최소 승리
     oldmaid   🃏  도둑잡기       (2~6인)  짝 버리기 + 뒷면 랜덤 뽑기 · 조커 보유자 패배
     jokerfind 🔍  조커 찾기      (2~6인)  기억·블러프 카드 확인/맞교환 · 지목 · 조커 보유자 패배
     doubt     🤨  다우트         (2~6인)  1→2→…→K 순서 뒷면 선언 + "다우트!" 공개 판정
     crazy8    ♣️  크레이지 에이트 (2~6인)  무늬/숫자 내기 · 8 = 무늬 변경 와일드 · 특수 카드
     dalmuti   👑  대통령 게임(달무티) (3~8인)  계급 1~12 · 같은 장수 낮은 숫자 덮기 · 대혁명 · 세금

   전 게임 ⚡ speed / 👑 classic 2모드 · 봇 AI · 상대 손패 비밀 마스킹 ·
   RTDB(null·빈배열·희소배열) normalize 복구 · JSON 안전 상태 (가상 점수만 사용)

   Standalone module:
     window.BH_G10  /  Node module.exports
   BH_PLUGINS.register(plugin) 계약 (meta · modes · 7개 필수 메서드) 그대로 등록 가능.
   ===================================================================== */
(function (root) {
  'use strict';

  var VERSION = 1;
  var SUITS = ['S', 'H', 'D', 'C'];
  var SUIT_EMOJI = { S: '♠', H: '♥', D: '♦', C: '♣' };
  var RANK_NAME = [null, 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

  /* =====================================================================
     공통 유틸 (JSON 안전 · RTDB 복구 안전)
     ===================================================================== */
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function int(v, d) { var n = Number(v); return isFinite(n) ? Math.floor(n) : (d || 0); }
  function clampInt(v, lo, hi, d) { var n = int(v, d); if (n < lo) n = lo; if (n > hi) n = hi; return n; }
  function fill(n, v) { var a = []; for (var i = 0; i < n; i++) a.push(v); return a; }
  function emptyLists(n) { var a = []; for (var i = 0; i < n; i++) a.push([]); return a; }
  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }

  /* 배열 또는 RTDB가 희소배열을 바꿔 놓은 숫자키 객체 → 배열 (순서 보존) */
  function toArr(x) {
    if (Array.isArray(x)) return x.slice();
    if (x && typeof x === 'object') {
      var keys = Object.keys(x).filter(function (k) { return /^\d+$/.test(k); });
      keys.sort(function (a, b) { return Number(a) - Number(b); });
      var out = [];
      for (var i = 0; i < keys.length; i++) out.push(x[keys[i]]);
      return out;
    }
    return [];
  }
  /* 인덱스 보존 복구: 희소배열→객체로 망가진 좌석별 배열을 n칸으로 되살린다 */
  function idxArr(x, n, d) {
    var out = [];
    for (var i = 0; i < n; i++) {
      var v;
      if (Array.isArray(x)) v = x[i];
      else if (x && typeof x === 'object') v = x[String(i)];
      if (v === undefined || v === null) v = (typeof d === 'function' ? d(i) : d);
      out.push(v);
    }
    return out;
  }
  function shuffle(arr, r) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(r() * (i + 1));
      if (j > i) j = i;
      if (j < 0) j = 0;
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function randInt(r, n) {
    if (n <= 0) return 0;
    var x = Math.floor(r() * n);
    if (x >= n) x = n - 1;
    if (x < 0) x = 0;
    return x;
  }
  function validSeatIdx(seat, n) {
    var s = Number(seat);
    return (isFinite(s) && Math.floor(s) === s && s >= 0 && s < n) ? s : -1;
  }
  function pushLog(s, msg) {
    if (!Array.isArray(s.log)) s.log = [];
    s.log.push(String(msg).slice(0, 90));
    if (s.log.length > 10) s.log = s.log.slice(-10);
  }
  function modeOf(setup) { return (setup && setup.gameMode === 'classic') ? 'classic' : 'speed'; }

  /* 표준 카드 문자열: 'S1'..'C13' (무늬+숫자), 조커 'JK', 뒷면 '??' */
  function suitOf(c) { return String(c).charAt(0); }
  function rankOf(c) { return int(String(c).slice(1), 0); }
  function isJoker(c) { return c === 'JK'; }
  function isCardStr(c) { return typeof c === 'string' && /^[SHDC](?:[1-9]|1[0-3])$/.test(c); }
  function stdDeck(suits) {
    var d = [], ss = suits || SUITS;
    for (var i = 0; i < ss.length; i++) for (var r = 1; r <= 13; r++) d.push(ss[i] + r);
    return d;
  }
  function cardLabel(c) {
    if (c === 'JK') return '🃏';
    if (c === '??') return '🂠';
    if (!isCardStr(c)) return String(c);
    return (SUIT_EMOJI[suitOf(c)] || '?') + (RANK_NAME[rankOf(c)] || String(rankOf(c)));
  }

  /* players / setup 파싱 → { names[], bots[], n } (좌석 수 min~max 보정) */
  function parsePlayers(players, setup, minP, maxP) {
    setup = setup || {};
    var names = [], bots = [], i;
    if (Array.isArray(players)) {
      for (i = 0; i < players.length; i++) {
        var p = players[i];
        if (typeof p === 'string') { names.push(p); bots.push(false); }
        else if (p && typeof p === 'object') {
          names.push(String(p.name == null ? ('플레이어' + (i + 1)) : p.name));
          bots.push(!!(p.bot != null ? p.bot : p.isBot));
        } else { names.push('플레이어' + (i + 1)); bots.push(false); }
      }
    } else if (typeof players === 'number') {
      var cnt = clampInt(players, 1, 12, minP);
      for (i = 0; i < cnt; i++) { names.push('플레이어' + (i + 1)); bots.push(false); }
    }
    if (!names.length) { for (i = 0; i < minP; i++) { names.push('플레이어' + (i + 1)); bots.push(false); } }
    if (Array.isArray(setup.names)) {
      for (i = 0; i < names.length && i < setup.names.length; i++) if (setup.names[i]) names[i] = String(setup.names[i]);
    }
    if (names.length > maxP) { names = names.slice(0, maxP); bots = bots.slice(0, maxP); }
    while (names.length < minP) { names.push('플레이어' + (names.length + 1)); bots.push(false); }
    if (setup.bots === true) { for (i = 1; i < names.length; i++) bots[i] = true; }
    else if (Array.isArray(setup.bots)) { for (i = 0; i < names.length && i < setup.bots.length; i++) if (setup.bots[i]) bots[i] = true; }
    for (i = 0; i < names.length; i++) names[i] = String(names[i]).slice(0, 12);
    return { names: names, bots: bots, n: names.length };
  }
  function buildPlayers(pp, extra) {
    var arr = [];
    for (var i = 0; i < pp.n; i++) {
      var o = { name: pp.names[i], bot: !!pp.bots[i] };
      if (extra) for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) o[k] = extra[k];
      arr.push(o);
    }
    return arr;
  }

  /* 공용 renderView 뼈대 */
  function makeView(meta, pv) {
    if (!isObj(pv)) return { key: meta.key, title: meta.name, name: meta.name, emoji: meta.emoji, lines: ['상태 없음'], hand: [], log: [] };
    var lines = [];
    lines.push(meta.emoji + ' ' + meta.name + (pv.gameMode === 'classic' ? ' · 👑 클래식' : ' · ⚡ 스피드전'));
    if (pv.round && pv.totalRounds) lines.push('라운드 ' + pv.round + '/' + pv.totalRounds);
    var turnName = (pv.players && pv.players[pv.turn]) ? pv.players[pv.turn].name : ('좌석 ' + pv.turn);
    lines.push(pv.over === true ? '🏁 게임 종료' : ('차례: ' + turnName + (pv.myTurn ? ' (내 차례!)' : '')));
    lines.push('내 손패(' + ((pv.hand || []).length) + '장): ' + ((pv.hand || []).map(cardLabel).join(' ') || '없음'));
    if (Array.isArray(pv.log) && pv.log.length) lines.push('최근: ' + pv.log.slice(-3).join(' / '));
    return {
      key: meta.key, title: meta.name, name: meta.name, emoji: meta.emoji,
      viewer: pv.viewer, phase: pv.phase, over: pv.over === true,
      lines: lines, hand: (pv.hand || []).slice(), log: (pv.log || []).slice(-6), view: pv
    };
  }

  /* =====================================================================
     1. HULA — 🎴 훌라 (2~4인)
        · 7장 시작 · draw(덱 또는 '땡큐'로 버림더미 맨 위 가져오기) → act(멜드/붙이기) → discard/stop
        · 멜드: 같은 숫자 3장+ (set) / 같은 무늬 연속 3장+ (run, A는 낮음만)
        · 붙이기(attach): 테이블 멜드에 같은 숫자(무늬 중복 불가) 또는 연속 끝 숫자
        · 손패가 비면 자동 '훌라'(다른 사람 벌점 2배), 스톱: 버린 뒤 남은 손패 ≤ 한도
          ⚡ speed: 1판 단판 · 스톱 한도 4장   👑 classic: 3라운드 누적 · 스톱 한도 3장
        · 벌점: A=1, 2~10=숫자, J/Q/K=10 · 덱 소진 시 라운드 종료(최소 벌점자 승)
        · 누적 벌점이 가장 적은 사람이 최종 우승 (동점 → 좌석 번호 낮은 순)
     ===================================================================== */
  function makeHula() {
    var KEY = 'hula';
    var meta = {
      key: KEY, name: '훌라', emoji: '🎴', genre: 'strategy', genreName: '전략·카드',
      min: 2, max: 4, minP: 2, maxP: 4, bots: true, botTarget: 4, minutes: 6, isNew: true,
      desc: '같은 숫자 3장·같은 무늬 연속 3장을 모아 내고 남은 카드 벌점을 줄이는 카드 게임 (땡큐·스톱·훌라)',
      intro: '7장으로 시작해 드로우(덱에서 뽑거나, 직전 버림 카드를 땡큐로 가져오기) → 멜드/붙이기 → 버리기 순서로 진행! 스톱·훌라를 선언하거나 덱이 바닥나면 라운드가 끝나고, 남은 카드 벌점이 가장 적은 사람이 이깁니다. ⚡스피드전은 단판·스톱 기준 완화, 👑클래식은 3라운드 누적 점수.',
      tags: ['훌라', '카드', '멜드', '스톱', '땡큐', '벌점', '2~4인', '트릭', 'hula'],
      modes: {
        speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '1판 단판 · 스톱 한도 완화 (버리고 남은 손패 4장까지)' },
        classic: { name: '👑 클래식', emoji: '👑', desc: '3라운드 누적 벌점 · 스톱은 남은 손패 3장까지' }
      }
    };

    function pen(c) { var r = rankOf(c); if (r === 1) return 1; if (r >= 11) return 10; return r; }
    function handPenalty(hand) { var t = 0; for (var i = 0; i < hand.length; i++) t += pen(hand[i]); return t; }

    function analyzeMeld(cards) {
      if (!Array.isArray(cards) || cards.length < 3) return null;
      var seen = {}, i, c;
      for (i = 0; i < cards.length; i++) {
        c = cards[i];
        if (!isCardStr(c) || seen[c]) return null;
        seen[c] = 1;
      }
      var r0 = rankOf(cards[0]), s0 = suitOf(cards[0]), sameRank = true, sameSuit = true;
      for (i = 1; i < cards.length; i++) {
        if (rankOf(cards[i]) !== r0) sameRank = false;
        if (suitOf(cards[i]) !== s0) sameSuit = false;
      }
      if (sameRank) return 'set';
      if (sameSuit) {
        var rs = cards.map(rankOf).sort(function (a, b) { return a - b; });
        for (i = 1; i < rs.length; i++) if (rs[i] !== rs[i - 1] + 1) return null;
        return 'run';
      }
      return null;
    }
    function sortMeldCards(kind, cards) {
      var a = cards.slice();
      if (kind === 'run') a.sort(function (x, y) { return rankOf(x) - rankOf(y); });
      else a.sort(function (x, y) { return SUITS.indexOf(suitOf(x)) - SUITS.indexOf(suitOf(y)); });
      return a;
    }
    function canAttach(m, card) {
      if (!isObj(m) || !Array.isArray(m.cards) || m.cards.length < 3) return false;
      if (!isCardStr(card)) return false;
      if (m.cards.indexOf(card) >= 0) return false;
      if (m.kind === 'set') {
        if (rankOf(card) !== rankOf(m.cards[0])) return false;
        for (var i = 0; i < m.cards.length; i++) if (suitOf(m.cards[i]) === suitOf(card)) return false;
        return m.cards.length < 4;
      }
      if (suitOf(card) !== suitOf(m.cards[0])) return false;
      var lo = 99, hi = -1, seen = {};
      for (var j = 0; j < m.cards.length; j++) {
        var r = rankOf(m.cards[j]);
        if (seen[r]) return false;
        seen[r] = 1;
        if (r < lo) lo = r;
        if (r > hi) hi = r;
      }
      var rc = rankOf(card);
      if (seen[rc]) return false;
      return rc === hi + 1 || rc === lo - 1;
    }

    function dealRound(s, r, next) {
      var d = shuffle(stdDeck(SUITS), r);
      s.hands = emptyLists(s.n);
      for (var i = 0; i < 7; i++) for (var p = 0; p < s.n; p++) s.hands[p].push(d.pop());
      for (var q = 0; q < s.n; q++) s.hands[q].sort(function (a, b) { return rankOf(a) - rankOf(b) || SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)); });
      s.deck = d; s.discard = []; s.melds = [];
      s.phase = 'draw'; s.stopSeat = -1; s.hulaSeat = -1; s.roundTurns = 0;
      s.turn = (s.round - 1) % s.n;
      if (next) pushLog(s, '🔄 ' + s.round + '라운드 시작 — ' + s.players[s.turn].name + '님 선');
    }

    function createState(players, setup, rng) {
      setup = setup || {};
      var r = rng || Math.random;
      var gm = modeOf(setup);
      var pp = parsePlayers(players, setup, 2, 4);
      var s = {
        v: VERSION, key: KEY, gameMode: gm, n: pp.n,
        names: pp.names.slice(), isBot: pp.bots.slice(), players: buildPlayers(pp, { score: 0 }),
        phase: 'draw', over: false, round: 1, totalRounds: gm === 'classic' ? 3 : 1,
        turn: 0, seq: 0, stopLimit: gm === 'classic' ? 3 : 4,
        deck: [], discard: [], hands: emptyLists(pp.n), melds: [],
        stopSeat: -1, hulaSeat: -1, roundTurns: 0, maxRoundTurns: 30,
        lastRound: null, roundHistory: [], winner: -1, log: []
      };
      dealRound(s, r, false);
      return s;
    }

    function finishMatch(s) {
      s.over = true; s.phase = 'over';
      var best = 0;
      for (var i = 1; i < s.n; i++) if (s.players[i].score < s.players[best].score) best = i;
      s.winner = best;
      pushLog(s, '🏆 최종 우승: ' + s.players[best].name + ' (누적 벌점 ' + s.players[best].score + ')');
    }
    function endRound(s, reason, seat, r) {
      var i, n = s.n;
      var pens = [];
      for (i = 0; i < n; i++) pens.push(handPenalty(s.hands[i]));
      var winSeat = -1;
      if (reason === 'hula') winSeat = (typeof seat === 'number' && seat >= 0) ? seat : s.hulaSeat;
      else if (reason === 'stop') winSeat = (typeof seat === 'number' && seat >= 0) ? seat : s.stopSeat;
      else { for (i = 0; i < n; i++) if (winSeat < 0 || pens[i] < pens[winSeat]) winSeat = i; }
      if (!(winSeat >= 0 && winSeat < n)) winSeat = 0;
      var mult = reason === 'hula' ? 2 : 1;
      var added = [];
      for (i = 0; i < n; i++) {
        var add = (i === winSeat) ? 0 : pens[i] * mult;
        added.push(add);
        s.players[i].score += add;
      }
      var lr = { round: s.round, reason: reason, winnerSeat: winSeat, penalties: pens, added: added };
      s.lastRound = lr;
      s.roundHistory.push(clone(lr));
      if (s.roundHistory.length > 12) s.roundHistory = s.roundHistory.slice(-12);
      var label = reason === 'hula' ? '훌라!' : reason === 'stop' ? '스톱!' : '덱 소진';
      pushLog(s, '🏁 ' + s.round + '라운드 ' + label + ' ' + s.players[winSeat].name + ' 승 · 벌점 ' + added.join('/'));
      if (s.round >= s.totalRounds) finishMatch(s);
      else { s.round++; dealRound(s, r, true); }
    }
    function afterTurn(s, r) {
      s.roundTurns = (s.roundTurns || 0) + 1;
      if (s.deck.length === 0 || s.roundTurns >= (s.maxRoundTurns || 30)) {
        endRound(s, 'exhausted', -1, r);
        return;
      }
      s.turn = (s.turn + 1) % s.n;
      s.phase = 'draw';
    }

    function applyAction(state, seat, action, rng) {
      var r = rng || Math.random;
      if (!isObj(state)) return { ok: false, error: 'bad_state', state: state };
      if (state.over === true || state.phase === 'over') return { ok: false, error: 'game_over', state: state };
      var n = state.n;
      seat = validSeatIdx(seat, n);
      if (seat < 0) return { ok: false, error: 'bad_seat', state: state };
      if (state.turn !== seat) return { ok: false, error: 'not_your_turn', state: state };
      var a = isObj(action) ? action : {};
      var type = String(a.type || '');
      var s = clone(state);
      var hand = s.hands[seat];

      if (s.phase === 'draw') {
        if (type !== 'draw' && type !== 'thankyou') return { ok: false, error: 'must_draw', state: state };
        if (s.deck.length === 0) { s.seq++; endRound(s, 'exhausted', -1, r); return { ok: true, state: s }; }
        var from = (type === 'thankyou' || a.from === 'discard') ? 'discard' : 'deck';
        if (from === 'discard') {
          if (!s.discard.length) return { ok: false, error: 'empty_discard', state: state };
          var took = s.discard.pop();
          hand.push(took);
          hand.sort(function (x, y) { return rankOf(x) - rankOf(y) || SUITS.indexOf(suitOf(x)) - SUITS.indexOf(suitOf(y)); });
          pushLog(s, s.players[seat].name + ' 💥 땡큐! 버림더미에서 ' + cardLabel(took) + ' 가져오기');
        } else {
          hand.push(s.deck.pop());
          hand.sort(function (x, y) { return rankOf(x) - rankOf(y) || SUITS.indexOf(suitOf(x)) - SUITS.indexOf(suitOf(y)); });
          pushLog(s, s.players[seat].name + ' 🎴 덱에서 1장 드로우');
        }
        s.phase = 'act'; s.seq++;
        return { ok: true, state: s };
      }

      if (s.phase === 'act') {
        if (type === 'meld') {
          var raw = Array.isArray(a.cards) ? a.cards : [];
          var cards = raw.slice();
          if (cards.length < 3) return { ok: false, error: 'too_few_cards', state: state };
          var seen = {}, i;
          for (i = 0; i < cards.length; i++) {
            if (typeof cards[i] !== 'string' || seen[cards[i]]) return { ok: false, error: 'duplicate_cards', state: state };
            seen[cards[i]] = 1;
            if (hand.indexOf(cards[i]) < 0) return { ok: false, error: 'card_not_in_hand', state: state };
          }
          var kind = analyzeMeld(cards);
          if (!kind) return { ok: false, error: 'invalid_meld', state: state };
          for (i = 0; i < cards.length; i++) hand.splice(hand.indexOf(cards[i]), 1);
          s.melds.push({ owner: seat, kind: kind, cards: sortMeldCards(kind, cards) });
          pushLog(s, s.players[seat].name + ' ✨ ' + (kind === 'set' ? '같은 숫자 ' : '연속 ') + cards.map(cardLabel).join(' ') + ' 멜드');
          s.seq++;
          if (hand.length === 0) { s.hulaSeat = seat; endRound(s, 'hula', seat, r); }
          return { ok: true, state: s };
        }
        if (type === 'attach') {
          var card = a.card;
          var mi = int(a.meld, -1);
          if (typeof card !== 'string' || hand.indexOf(card) < 0) return { ok: false, error: 'card_not_in_hand', state: state };
          if (mi < 0 || mi >= s.melds.length) return { ok: false, error: 'bad_meld', state: state };
          if (!canAttach(s.melds[mi], card)) return { ok: false, error: 'cannot_attach', state: state };
          hand.splice(hand.indexOf(card), 1);
          s.melds[mi].cards.push(card);
          s.melds[mi].cards = sortMeldCards(s.melds[mi].kind, s.melds[mi].cards);
          pushLog(s, s.players[seat].name + ' ➕ ' + cardLabel(card) + ' 붙이기');
          s.seq++;
          if (hand.length === 0) { s.hulaSeat = seat; endRound(s, 'hula', seat, r); }
          return { ok: true, state: s };
        }
        if (type === 'discard') {
          var dc = a.card;
          if (typeof dc !== 'string' || hand.indexOf(dc) < 0) return { ok: false, error: 'card_not_in_hand', state: state };
          hand.splice(hand.indexOf(dc), 1);
          s.discard.push(dc);
          pushLog(s, s.players[seat].name + ' 🗑 ' + cardLabel(dc) + ' 버림');
          s.seq++;
          afterTurn(s, r);
          return { ok: true, state: s };
        }
        if (type === 'stop') {
          var sc = a.card;
          if (typeof sc !== 'string' || hand.indexOf(sc) < 0) return { ok: false, error: 'card_not_in_hand', state: state };
          if (hand.length - 1 > s.stopLimit) return { ok: false, error: 'stop_not_allowed', state: state };
          hand.splice(hand.indexOf(sc), 1);
          s.discard.push(sc);
          s.stopSeat = seat;
          s.seq++;
          pushLog(s, s.players[seat].name + ' 🛑 스톱 선언! (남은 ' + hand.length + '장)');
          endRound(s, 'stop', seat, r);
          return { ok: true, state: s };
        }
        return { ok: false, error: 'bad_action', state: state };
      }
      return { ok: false, error: 'bad_phase', state: state };
    }

    function projectForPlayer(state, seat) {
      if (!isObj(state)) return null;
      var p = clone(state);
      var sv = validSeatIdx(seat, p.n);
      p.hands = p.hands.map(function (h, i) {
        return (i === sv || p.over === true) ? h.slice() : h.map(function () { return '??'; });
      });
      p.deckCount = (state.deck || []).length;
      p.deck = [];
      p.discardCount = (state.discard || []).length;
      p.hand = sv >= 0 ? p.hands[sv].slice() : [];
      p.viewer = sv;
      p.myTurn = p.over !== true && state.turn === sv;
      p.canDraw = p.myTurn && p.phase === 'draw' && (state.deck || []).length > 0;
      p.canThankyou = p.myTurn && p.phase === 'draw' && (state.discard || []).length > 0;
      p.canAct = p.myTurn && p.phase === 'act';
      p.canStop = p.canAct && (p.hand.length - 1 <= state.stopLimit);
      p.topDiscard = (state.discard && state.discard.length) ? state.discard[state.discard.length - 1] : '';
      p.topDiscardLabel = p.topDiscard ? cardLabel(p.topDiscard) : '';
      return p;
    }

    function normalize(st) {
      if (!isObj(st)) return null;
      var s = clone(st);
      s.v = VERSION; s.key = KEY;
      s.gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
      s.totalRounds = s.gameMode === 'classic' ? 3 : 1;
      s.stopLimit = s.gameMode === 'classic' ? 3 : 4;
      s.players = toArr(s.players).filter(isObj).map(function (p) {
        return { name: String(p.name == null ? '플레이어' : p.name), bot: !!p.bot, score: int(p.score, 0) };
      });
      if (!s.players.length) s.players = [{ name: '플레이어1', bot: false, score: 0 }, { name: '플레이어2', bot: false, score: 0 }];
      var n = s.players.length, i;
      s.n = n;
      s.names = s.players.map(function (p) { return p.name; });
      s.isBot = s.players.map(function (p) { return !!p.bot; });
      s.phase = ['draw', 'act', 'over'].indexOf(s.phase) >= 0 ? s.phase : (s.over === true ? 'over' : 'draw');
      s.over = s.over === true || s.phase === 'over';
      s.round = clampInt(s.round, 1, s.totalRounds, 1);
      s.turn = clampInt(s.turn, 0, n - 1, 0);
      s.seq = int(s.seq, 0);
      s.roundTurns = int(s.roundTurns, 0);
      s.maxRoundTurns = int(s.maxRoundTurns, 30);
      var hRaw = idxArr(s.hands, n, []);
      s.hands = [];
      for (i = 0; i < n; i++) s.hands.push(toArr(hRaw[i]).map(String).filter(isCardStr));
      s.deck = toArr(s.deck).map(String).filter(isCardStr);
      s.discard = toArr(s.discard).map(String).filter(isCardStr);
      var mr = toArr(s.melds);
      s.melds = [];
      for (i = 0; i < mr.length; i++) {
        var m = isObj(mr[i]) ? mr[i] : {};
        s.melds.push({
          owner: clampInt(m.owner, 0, n - 1, 0),
          kind: m.kind === 'run' ? 'run' : 'set',
          cards: toArr(m.cards).map(String).filter(isCardStr)
        });
      }
      s.stopSeat = (typeof s.stopSeat === 'number' && s.stopSeat >= 0 && s.stopSeat < n) ? s.stopSeat : -1;
      s.hulaSeat = (typeof s.hulaSeat === 'number' && s.hulaSeat >= 0 && s.hulaSeat < n) ? s.hulaSeat : -1;
      s.lastRound = fixHulaRound(s.lastRound);
      var rh = toArr(s.roundHistory);
      s.roundHistory = [];
      for (i = 0; i < rh.length; i++) s.roundHistory.push(fixHulaRound(rh[i]) || fixHulaRound({}));
      if (s.roundHistory.length > 12) s.roundHistory = s.roundHistory.slice(-12);
      s.winner = (typeof s.winner === 'number' && s.winner >= 0 && s.winner < n) ? s.winner : -1;
      s.log = toArr(s.log).map(String).slice(-10);
      return s;
    }
    function fixHulaRound(lr) {
      if (!isObj(lr)) return null;
      return {
        round: int(lr.round, 0),
        reason: String(lr.reason == null ? '' : lr.reason),
        winnerSeat: int(lr.winnerSeat, -1),
        penalties: toArr(lr.penalties).map(function (x) { return int(x, 0); }),
        added: toArr(lr.added).map(function (x) { return int(x, 0); })
      };
    }

    /* ---------- 봇 ---------- */
    function findAttach(s, seat) {
      var hand = s.hands[seat];
      for (var m = 0; m < s.melds.length; m++) {
        for (var i = 0; i < hand.length; i++) if (canAttach(s.melds[m], hand[i])) return { card: hand[i], meld: m };
      }
      return null;
    }
    function findMeld(hand) {
      var i;
      var byRank = {};
      for (i = 0; i < hand.length; i++) { var r = rankOf(hand[i]); (byRank[r] = byRank[r] || []).push(hand[i]); }
      for (var rk = 1; rk <= 13; rk++) if (byRank[rk] && byRank[rk].length >= 3) return byRank[rk].slice(0, 4);
      var bySuit = {};
      for (i = 0; i < hand.length; i++) { var su = suitOf(hand[i]); (bySuit[su] = bySuit[su] || []).push(hand[i]); }
      for (var k = 0; k < SUITS.length; k++) {
        var list = bySuit[SUITS[k]];
        if (!list || list.length < 3) continue;
        list = list.slice().sort(function (a, b) { return rankOf(a) - rankOf(b); });
        var start = 0;
        for (i = 1; i <= list.length; i++) {
          if (i < list.length && rankOf(list[i]) === rankOf(list[i - 1]) + 1) continue;
          if (i - start >= 3) return list.slice(start, i);
          start = i;
        }
      }
      return null;
    }
    function discardUseful(state, seat, top) {
      var hand = state.hands[seat];
      for (var i = 0; i < state.melds.length; i++) if (canAttach(state.melds[i], top)) return true;
      for (var a = 0; a < hand.length; a++) for (var b = a + 1; b < hand.length; b++) {
        if (analyzeMeld([top, hand[a], hand[b]])) return true;
      }
      return false;
    }
    function chooseDiscard(hand) {
      var best = 0, bestScore = -1e9;
      for (var i = 0; i < hand.length; i++) {
        var c = hand[i], useful = 0;
        for (var j = 0; j < hand.length; j++) {
          if (i === j) continue;
          var o = hand[j];
          if (rankOf(o) === rankOf(c)) useful += 2;
          if (suitOf(o) === suitOf(c) && Math.abs(rankOf(o) - rankOf(c)) <= 2) useful += 1;
        }
        var sc = pen(c) * 10 - useful * 6;
        if (sc > bestScore) { bestScore = sc; best = i; }
      }
      return hand[best];
    }
    function nextBotAction(state, seat, rng) {
      if (!isObj(state) || state.over === true || state.phase === 'over') return null;
      seat = validSeatIdx(seat, state.n);
      if (seat < 0 || state.turn !== seat) return null;
      var hand = state.hands[seat] || [];
      if (state.phase === 'draw') {
        var top = (state.discard && state.discard.length) ? state.discard[state.discard.length - 1] : null;
        if (top && state.deck && state.deck.length > 0 && discardUseful(state, seat, top)) return { type: 'draw', from: 'discard' };
        return { type: 'draw', from: 'deck' };
      }
      if (state.phase === 'act') {
        if (!hand.length) return null;
        var att = findAttach(state, seat);
        if (att) return { type: 'attach', card: att.card, meld: att.meld };
        var meld = findMeld(hand);
        if (meld) return { type: 'meld', cards: meld };
        if (hand.length - 1 <= state.stopLimit) return { type: 'stop', card: chooseDiscard(hand) };
        return { type: 'discard', card: chooseDiscard(hand) };
      }
      return null;
    }

    return {
      meta: meta, modes: meta.modes,
      createState: createState, applyAction: applyAction, projectForPlayer: projectForPlayer,
      normalize: normalize, nextBotAction: nextBotAction,
      renderView: function (state, seat) { return makeView(meta, projectForPlayer(state, seat)); },
      onAction: function (state, seat, action) { return applyAction(state, seat, action, Math.random); },
      /* 테스트·UI 헬퍼 */
      _helpers: { analyzeMeld: analyzeMeld, canAttach: canAttach, pen: pen, handPenalty: handPenalty }
    };
  }

  /* =====================================================================
     2. OLDMAID — 🃏 도둑잡기 (2~6인)
        · ⚡ speed: 스페이드·하트 26장 + 조커 = 27장 / 👑 classic: 52장 + 조커 = 53장
        · 같은 숫자 짝은 자동으로 버림(초기 배분 포함) · 조커는 짝 없음
        · 자기 차례에 다음 사람 손패에서 '뒷면 랜덤' 1장 뽑기(위치 index만 선택, 내용 비공개)
        · 뽑은 카드가 내 손패와 짝이면 즉시 두 장 버림
        · 손패가 비면 탈출 · 마지막까지 조커를 쥔 사람이 패배
        · 뽑힌 사람이 다음 차례(그 사람이 탈출했으면 그 다음 사람)
     ===================================================================== */
  function makeOldMaid() {
    var KEY = 'oldmaid';
    var meta = {
      key: KEY, name: '도둑잡기', emoji: '🃏', genre: 'deduce', genreName: '추리·파티',
      min: 2, max: 6, minP: 2, maxP: 6, bots: true, botTarget: 4, minutes: 5, isNew: true,
      desc: '조커 한 장을 피해 이웃의 뒷면 카드를 뽑아 짝을 맞추는 클래식 카드 게임',
      intro: '같은 숫자 짝은 바로 버리고, 차례마다 다음 사람의 손패에서 뒷면 카드 한 장을 뽑아요. 마지막까지 🃏 조커를 쥔 사람이 패배! ⚡스피드전은 27장(2색+조커) 짧은 판, 👑클래식은 53장 풀덱.',
      tags: ['도둑잡기', 'oldmaid', '조커', '카드', '짝맞추기', '2~6인', '파티'],
      modes: {
        speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '2색(♠♥) 26장 + 조커 = 27장 · 3~5분 짧은 판' },
        classic: { name: '👑 클래식', emoji: '👑', desc: '4색 52장 + 조커 = 53장 정통 풀덱' }
      }
    };

    function deckFor(mode) {
      var d = stdDeck(mode === 'speed' ? ['S', 'H'] : SUITS);
      d.push('JK');
      return d;
    }
    function activeOf(s, i) { return s.out[i] !== true && s.hands[i] && s.hands[i].length > 0; }
    function nextActiveAfter(s, from) {
      for (var k = 1; k <= s.n; k++) { var i = (from + k) % s.n; if (activeOf(s, i)) return i; }
      return -1;
    }
    function firstActive(s) {
      for (var i = 0; i < s.n; i++) if (activeOf(s, i)) return i;
      return -1;
    }
    function stripPairs(hand, discarded) {
      var byRank = {}, out = [], i, rk;
      for (i = 0; i < hand.length; i++) {
        var c = hand[i];
        if (c === 'JK') continue;
        var r = rankOf(c);
        (byRank[r] = byRank[r] || []).push(c);
      }
      for (rk = 1; rk <= 13; rk++) {
        var list = byRank[rk] || [];
        var pairs = Math.floor(list.length / 2);
        for (i = 0; i < pairs * 2; i += 2) { discarded.push(list[i]); discarded.push(list[i + 1]); }
        if (list.length % 2 === 1) out.push(list[list.length - 1]);
      }
      for (i = 0; i < hand.length; i++) if (hand[i] === 'JK') out.push('JK');
      out.sort(function (a, b) { return rankNumOld(a) - rankNumOld(b) || SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)); });
      return out;
    }
    function rankNumOld(c) { return c === 'JK' ? 99 : rankOf(c); }
    function jokerSeat(s) {
      for (var i = 0; i < s.n; i++) if (s.hands[i] && s.hands[i].indexOf('JK') >= 0) return i;
      var a = firstActive(s);
      return a;
    }
    function countReserve(s, card, excludeIdx, hand) {
      for (var i = 0; i < hand.length; i++) {
        if (i === excludeIdx) continue;
        if (hand[i] === card) return true;
      }
      return false;
    }

    function createState(players, setup, rng) {
      setup = setup || {};
      var r = rng || Math.random;
      var gm = modeOf(setup);
      var pp = parsePlayers(players, setup, 2, 6);
      var n = pp.n, i;
      var s = {
        v: VERSION, key: KEY, gameMode: gm, n: n,
        names: pp.names.slice(), isBot: pp.bots.slice(), players: buildPlayers(pp, { score: 0 }),
        phase: 'play', over: false, turn: 0, seq: 0,
        hands: emptyLists(n), out: fill(n, false), discarded: [],
        loser: -1, winner: -1, finishOrder: [], lastPick: null,
        turnCount: 0, maxTurns: 240, log: []
      };
      var deck = shuffle(deckFor(gm), r);
      for (i = 0; i < deck.length; i++) s.hands[i % n].push(deck[i]);
      for (i = 0; i < n; i++) {
        s.hands[i] = stripPairs(s.hands[i], s.discarded);
        if (s.hands[i].length === 0) s.out[i] = true;
      }
      var first = firstActive(s);
      if (first < 0) { s.turn = 0; s.over = true; s.phase = 'over'; s.loser = 0; }
      else {
        s.turn = first;
        var actives = 0;
        for (i = 0; i < n; i++) if (activeOf(s, i)) actives++;
        if (actives <= 1) endRound(s, first, 'deal');
        else pushLog(s, '🃏 도둑잡기 시작 — ' + s.players[s.turn].name + '님부터 · 짝 ' + s.discarded.length + '장 자동 정리');
      }
      return s;
    }

    function endRound(s, loserSeat, reason) {
      s.over = true; s.phase = 'over'; s.loser = (loserSeat >= 0 ? loserSeat : 0);
      for (var i = 0; i < s.n; i++) if (i !== s.loser) s.players[i].score += 1;
      pushLog(s, '🏁 ' + s.players[s.loser].name + ' 🃏 조커 보유 → 패배!');
    }

    function applyAction(state, seat, action, rng) {
      if (!isObj(state)) return { ok: false, error: 'bad_state', state: state };
      if (state.over === true || state.phase === 'over') return { ok: false, error: 'game_over', state: state };
      var n = state.n;
      seat = validSeatIdx(seat, n);
      if (seat < 0) return { ok: false, error: 'bad_seat', state: state };
      if (state.turn !== seat) return { ok: false, error: 'not_your_turn', state: state };
      var a = isObj(action) ? action : {};
      if (String(a.type || '') !== 'pick') return { ok: false, error: 'bad_action', state: state };
      var target = nextActiveAfter(state, seat);
      if (target < 0) return { ok: false, error: 'no_target', state: state };
      var idx = Number(a.index);
      if (!(isFinite(idx) && Math.floor(idx) === idx && idx >= 0 && idx < state.hands[target].length)) return { ok: false, error: 'bad_index', state: state };
      var s = clone(state);
      var card = s.hands[target].splice(idx, 1)[0];
      s.hands[seat].push(card);
      var paired = false;
      if (card !== 'JK') {
        var rk = rankOf(card);
        var hand = s.hands[seat];
        for (var i = 0; i < hand.length - 1; i++) {
          if (hand[i] !== 'JK' && rankOf(hand[i]) === rk) {
            var other = hand.splice(i, 1)[0];
            hand.pop(); /* 방금 push한 카드가 마지막 */
            s.discarded.push(other); s.discarded.push(card);
            paired = true;
            break;
          }
        }
      }
      if (s.hands[target].length === 0) s.out[target] = true;
      if (s.hands[seat].length === 0) s.out[seat] = true;
      s.lastPick = { by: seat, target: target, paired: paired };
      s.turnCount = (s.turnCount || 0) + 1;
      s.seq++;
      pushLog(s, s.players[seat].name + ' → ' + s.players[target].name + '에게서 1장 뽑음' + (paired ? ' · 짝 성공!' : ''));
      var actives = [], j;
      for (j = 0; j < s.n; j++) if (activeOf(s, j)) actives.push(j);
      if (actives.length <= 1) { endRound(s, actives.length === 1 ? actives[0] : jokerSeat(s), 'last'); return { ok: true, state: s }; }
      if (s.turnCount >= (s.maxTurns || 240)) { endRound(s, jokerSeat(s), 'cap'); return { ok: true, state: s }; }
      var nt = activeOf(s, target) ? target : nextActiveAfter(s, target);
      if (nt < 0) { endRound(s, jokerSeat(s), 'last'); return { ok: true, state: s }; }
      s.turn = nt;
      return { ok: true, state: s };
    }

    function projectForPlayer(state, seat) {
      if (!isObj(state)) return null;
      var p = clone(state);
      var sv = validSeatIdx(seat, p.n);
      p.hands = p.hands.map(function (h, i) { return (i === sv || p.over === true) ? h.slice() : h.map(function () { return '??'; }); });
      p.handCounts = state.hands.map(function (h) { return h.length; });
      p.hand = sv >= 0 ? p.hands[sv].slice() : [];
      p.viewer = sv;
      p.myTurn = p.over !== true && state.turn === sv;
      p.pickTarget = p.myTurn ? nextActiveAfter(state, sv) : -1;
      p.pickCount = p.pickTarget >= 0 ? state.hands[p.pickTarget].length : 0;
      p.canPick = p.myTurn && p.pickCount > 0;
      p.hasJoker = p.hand.indexOf('JK') >= 0;
      return p;
    }

    function normalize(st) {
      if (!isObj(st)) return null;
      var s = clone(st);
      s.v = VERSION; s.key = KEY;
      s.gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
      s.players = toArr(s.players).filter(isObj).map(function (p) {
        return { name: String(p.name == null ? '플레이어' : p.name), bot: !!p.bot, score: int(p.score, 0) };
      });
      if (!s.players.length) s.players = [{ name: '플레이어1', bot: false, score: 0 }, { name: '플레이어2', bot: false, score: 0 }];
      var n = s.players.length, i;
      s.n = n;
      s.names = s.players.map(function (p) { return p.name; });
      s.isBot = s.players.map(function (p) { return !!p.bot; });
      s.phase = s.phase === 'over' ? 'over' : 'play';
      s.over = s.over === true || s.phase === 'over';
      s.turn = clampInt(s.turn, 0, n - 1, 0);
      s.seq = int(s.seq, 0);
      s.turnCount = int(s.turnCount, 0);
      s.maxTurns = int(s.maxTurns, 240);
      var hRaw = idxArr(s.hands, n, []);
      s.hands = [];
      for (i = 0; i < n; i++) s.hands.push(toArr(hRaw[i]).map(String).filter(function (c) { return isCardStr(c) || c === 'JK'; }));
      var oRaw = idxArr(s.out, n, false);
      s.out = [];
      for (i = 0; i < n; i++) s.out.push(oRaw[i] === true || s.hands[i].length === 0);
      s.discarded = toArr(s.discarded).map(String).filter(function (c) { return isCardStr(c) || c === 'JK'; });
      s.loser = (typeof s.loser === 'number' && s.loser >= 0 && s.loser < n) ? s.loser : -1;
      s.winner = (typeof s.winner === 'number' && s.winner >= 0 && s.winner < n) ? s.winner : -1;
      s.finishOrder = toArr(s.finishOrder).map(function (x) { return clampInt(x, 0, n - 1, 0); });
      var lp = s.lastPick;
      s.lastPick = isObj(lp) ? { by: clampInt(lp.by, 0, n - 1, 0), target: clampInt(lp.target, 0, n - 1, 0), paired: lp.paired === true } : null;
      s.log = toArr(s.log).map(String).slice(-10);
      return s;
    }

    function nextBotAction(state, seat, rng) {
      var r = rng || Math.random;
      if (!isObj(state) || state.over === true || state.phase === 'over') return null;
      seat = validSeatIdx(seat, state.n);
      if (seat < 0 || state.turn !== seat) return null;
      var target = nextActiveAfter(state, seat);
      if (target < 0) return null;
      var len = state.hands[target].length;
      if (len <= 0) return null;
      return { type: 'pick', index: randInt(r, len) };
    }

    return {
      meta: meta, modes: meta.modes,
      createState: createState, applyAction: applyAction, projectForPlayer: projectForPlayer,
      normalize: normalize, nextBotAction: nextBotAction,
      renderView: function (state, seat) { return makeView(meta, projectForPlayer(state, seat)); },
      onAction: function (state, seat, action) { return applyAction(state, seat, action, Math.random); },
      _helpers: { deckFor: deckFor, stripPairs: stripPairs, nextActiveAfter: nextActiveAfter }
    };
  }

  /* =====================================================================
     3. JOKERFIND — 🔍 조커 찾기 (2~6인)
        · 카드 더미에서 🃏 조커 1장을 섞어 각자 K장 + 중앙 1장을 뒷면 배치
        · ⚡ speed: 3장씩 · 확인 토큰 1개 · 1인 2턴 / 👑 classic: 4장씩 · 확인 토큰 2개 · 1인 3턴
        · 자기 차례에 하나: peek(상대/중앙 1장 몰래 확인) · swap(상대/중앙과 뒷면 맞교환)
          · pass(가만히 있기) · call(이 사람이 조커다! → 맞히면 상대 패배, 틀리면 나 패배)
        · 모든 턴이 끝나면 조커를 가진 사람 패배 (조커가 중앙에 있으면 무승부)
        · 확인 결과는 확인한 사람에게만 보임(lastPeek) · 손패·중앙 카드 전 좌석 비밀 마스킹
     ===================================================================== */
  function makeJokerFind() {
    var KEY = 'jokerfind';
    var meta = {
      key: KEY, name: '조커 찾기', emoji: '🔍', genre: 'deduce', genreName: '추리·파티',
      min: 2, max: 6, minP: 2, maxP: 6, bots: true, botTarget: 4, minutes: 6, isNew: true,
      desc: '뒷면 카드 속 조커를 확인하고 몰래 바꿔치기하며 서로에게 떠넘기는 기억·블러프 게임',
      intro: '각자 손패와 중앙 카드 안에 🃏 조커가 한 장 숨어 있어요. 차례마다 상대나 중앙의 카드를 몰래 확인(peek)하거나 맞바꾸고(swap), 확신이 서면 지목(call)! 조커를 가진 채 턴이 모두 끝나면 패배합니다.',
      tags: ['조커 찾기', 'jokerfind', '조커', '추리', '블러프', '기억', '2~6인', '카드'],
      modes: {
        speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '각자 3장 + 중앙 1장 · 확인 토큰 1개 · 1인 2턴' },
        classic: { name: '👑 클래식', emoji: '👑', desc: '각자 4장 + 중앙 1장 · 확인 토큰 2개 · 1인 3턴' }
      }
    };

    function cfgOf(mode) { return mode === 'classic' ? { K: 4, peeks: 2, turns: 3 } : { K: 3, peeks: 1, turns: 2 }; }
    function jokerSeatOf(s) {
      for (var i = 0; i < s.n; i++) if (s.hands[i] && s.hands[i].indexOf('JK') >= 0) return i;
      return -1;
    }
    function finishMatch(s) {
      s.over = true; s.phase = 'over';
      if (s.loser >= 0 && s.loser < s.n) {
        for (var i = 0; i < s.n; i++) if (i !== s.loser) s.players[i].score += 1;
      }
    }
    function finishTurn(s, seat) {
      s.players[seat].turnsLeft = Math.max(0, (s.players[seat].turnsLeft || 0) - 1);
      s.turnCount = (s.turnCount || 0) + 1;
      var next = -1;
      for (var k = 1; k <= s.n; k++) {
        var i = (seat + k) % s.n;
        if (s.players[i].turnsLeft > 0) { next = i; break; }
      }
      if (next < 0) {
        var js = jokerSeatOf(s);
        if (js >= 0) {
          s.loser = js; s.winner = -1; s.reason = 'timeout';
          pushLog(s, '⏰ 턴 종료! ' + s.players[js].name + '가 🃏 조커 보유 → 패배');
        } else {
          s.loser = -1; s.winner = -1; s.reason = 'timeout_center';
          pushLog(s, '⏰ 턴 종료! 🃏 조커가 중앙에 있어 무승부');
        }
        finishMatch(s);
        return;
      }
      s.turn = next;
    }

    function createState(players, setup, rng) {
      setup = setup || {};
      var r = rng || Math.random;
      var gm = modeOf(setup);
      var pp = parsePlayers(players, setup, 2, 6);
      var n = pp.n;
      var cfg = cfgOf(gm);
      var s = {
        v: VERSION, key: KEY, gameMode: gm, n: n,
        names: pp.names.slice(), isBot: pp.bots.slice(),
        players: buildPlayers(pp, { score: 0, peeksLeft: cfg.peeks, turnsLeft: cfg.turns }),
        phase: 'play', over: false, turn: 0, seq: 0,
        hands: emptyLists(n), center: '', lastPeek: null,
        turnCount: 0, maxTurns: n * cfg.turns,
        loser: -1, winner: -1, reason: '', swaps: [], log: []
      };
      var deck = shuffle(stdDeck(SUITS), r);
      var total = n * cfg.K + 1;
      var pool = deck.slice(0, total - 1);
      pool.splice(randInt(r, total), 0, 'JK');
      var k = 0, i, j;
      for (i = 0; i < n; i++) for (j = 0; j < cfg.K; j++) s.hands[i].push(pool[k++]);
      s.center = pool[k++];
      s.turn = randInt(r, n);
      pushLog(s, '🔍 조커 찾기 시작 — ' + s.players[s.turn].name + '님부터');
      return s;
    }

    function applyAction(state, seat, action, rng) {
      if (!isObj(state)) return { ok: false, error: 'bad_state', state: state };
      if (state.over === true || state.phase === 'over') return { ok: false, error: 'game_over', state: state };
      var n = state.n;
      seat = validSeatIdx(seat, n);
      if (seat < 0) return { ok: false, error: 'bad_seat', state: state };
      if (state.turn !== seat) return { ok: false, error: 'not_your_turn', state: state };
      var a = isObj(action) ? action : {};
      var type = String(a.type || '');
      var s = clone(state);
      var hand = s.hands[seat];

      if (type === 'pass') {
        s.seq++;
        pushLog(s, s.players[seat].name + ' 🤫 가만히 있기');
        finishTurn(s, seat);
        return { ok: true, state: s };
      }
      if (type === 'peek') {
        if (s.players[seat].peeksLeft <= 0) return { ok: false, error: 'no_peeks', state: state };
        var b;
        if (a.seat === -1 || a.seat === 'center') b = -1;
        else { b = validSeatIdx(a.seat, n); if (b < 0) return { ok: false, error: 'bad_target', state: state }; }
        if (b === seat) return { ok: false, error: 'bad_target', state: state };
        var card, ci = 0;
        if (b === -1) { card = s.center; }
        else {
          var rawCi = Number(a.index);
          if (!(isFinite(rawCi) && Math.floor(rawCi) === rawCi && rawCi >= 0 && rawCi < s.hands[b].length)) return { ok: false, error: 'bad_index', state: state };
          ci = rawCi;
          card = s.hands[b][ci];
        }
        s.players[seat].peeksLeft -= 1;
        s.lastPeek = { forSeat: seat, seat: b, index: ci, card: card };
        s.seq++;
        pushLog(s, s.players[seat].name + ' 👀 ' + (b === -1 ? '중앙 카드' : s.players[b].name + '의 ' + (ci + 1) + '번째 카드') + ' 확인');
        finishTurn(s, seat);
        return { ok: true, state: s };
      }
      if (type === 'swap') {
        var mi = Number(a.mine);
        if (!(isFinite(mi) && Math.floor(mi) === mi && mi >= 0 && mi < hand.length)) return { ok: false, error: 'bad_index', state: state };
        var tb;
        if (a.seat === -1 || a.seat === 'center') tb = -1;
        else { tb = validSeatIdx(a.seat, n); if (tb < 0) return { ok: false, error: 'bad_target', state: state }; }
        if (tb === seat) return { ok: false, error: 'bad_target', state: state };
        if (tb === -1) {
          var tmp = hand[mi]; hand[mi] = s.center; s.center = tmp;
          s.swaps.push({ by: seat, mine: mi, seat: -1, index: 0 });
          pushLog(s, s.players[seat].name + ' 🔁 중앙 카드와 ' + (mi + 1) + '번째 카드 교체');
        } else {
          var rawTi = Number(a.index);
          if (!(isFinite(rawTi) && Math.floor(rawTi) === rawTi && rawTi >= 0 && rawTi < s.hands[tb].length)) return { ok: false, error: 'bad_index', state: state };
          var t2 = hand[mi]; hand[mi] = s.hands[tb][rawTi]; s.hands[tb][rawTi] = t2;
          s.swaps.push({ by: seat, mine: mi, seat: tb, index: rawTi });
          pushLog(s, s.players[seat].name + ' ↔ ' + s.players[tb].name + '의 ' + (rawTi + 1) + '번째 카드와 맞교환');
        }
        if (s.swaps.length > 12) s.swaps = s.swaps.slice(-12);
        s.seq++;
        finishTurn(s, seat);
        return { ok: true, state: s };
      }
      if (type === 'call') {
        var target = validSeatIdx(a.seat, n);
        if (target < 0 || target === seat) return { ok: false, error: 'bad_target', state: state };
        var truth = s.hands[target].indexOf('JK') >= 0;
        if (truth) {
          s.loser = target; s.winner = seat; s.reason = 'caught';
          pushLog(s, '🚨 ' + s.players[seat].name + '의 지목 적중! ' + s.players[target].name + '가 🃏 조커 보유 → 패배');
        } else {
          s.loser = seat; s.winner = target; s.reason = 'wrong_call';
          pushLog(s, '❌ ' + s.players[seat].name + '의 지목 실패! ' + s.players[target].name + '는 조커가 없음 → 지목한 사람 패배');
        }
        s.seq++;
        finishMatch(s);
        return { ok: true, state: s };
      }
      return { ok: false, error: 'bad_action', state: state };
    }

    function projectForPlayer(state, seat) {
      if (!isObj(state)) return null;
      var p = clone(state);
      var sv = validSeatIdx(seat, p.n);
      p.hands = p.hands.map(function (h, i) { return (i === sv || p.over === true) ? h.slice() : h.map(function () { return '??'; }); });
      if (p.over === true) {
        p.centerCard = state.center;
      } else {
        p.center = '??';
        p.centerCard = '??';
      }
      if (p.lastPeek && p.lastPeek.forSeat === sv) {
        p.lastPeek = { forSeat: sv, seat: p.lastPeek.seat, index: p.lastPeek.index, card: p.lastPeek.card };
      } else p.lastPeek = null;
      p.hand = sv >= 0 ? p.hands[sv].slice() : [];
      p.viewer = sv;
      p.myTurn = p.over !== true && state.turn === sv;
      p.peeksLeft = sv >= 0 ? p.players[sv].peeksLeft : 0;
      p.turnsLeft = sv >= 0 ? p.players[sv].turnsLeft : 0;
      p.hasJoker = p.hand.indexOf('JK') >= 0;
      p.canPeek = p.myTurn && p.peeksLeft > 0;
      p.canSwap = p.myTurn && p.hand.length > 0;
      p.canCall = p.myTurn;
      return p;
    }

    function normalize(st) {
      if (!isObj(st)) return null;
      var s = clone(st);
      s.v = VERSION; s.key = KEY;
      s.gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
      var cfg = cfgOf(s.gameMode);
      s.players = toArr(s.players).filter(isObj).map(function (p) {
        return {
          name: String(p.name == null ? '플레이어' : p.name), bot: !!p.bot, score: int(p.score, 0),
          peeksLeft: clampInt(p.peeksLeft, 0, 9, cfg.peeks), turnsLeft: clampInt(p.turnsLeft, 0, 9, cfg.turns)
        };
      });
      if (!s.players.length) s.players = [{ name: '플레이어1', bot: false, score: 0, peeksLeft: cfg.peeks, turnsLeft: cfg.turns }, { name: '플레이어2', bot: false, score: 0, peeksLeft: cfg.peeks, turnsLeft: cfg.turns }];
      var n = s.players.length, i;
      s.n = n;
      s.names = s.players.map(function (p) { return p.name; });
      s.isBot = s.players.map(function (p) { return !!p.bot; });
      s.phase = s.phase === 'over' ? 'over' : 'play';
      s.over = s.over === true || s.phase === 'over';
      s.turn = clampInt(s.turn, 0, n - 1, 0);
      s.seq = int(s.seq, 0);
      s.turnCount = int(s.turnCount, 0);
      s.maxTurns = int(s.maxTurns, n * cfg.turns);
      var hRaw = idxArr(s.hands, n, []);
      s.hands = [];
      for (i = 0; i < n; i++) s.hands.push(toArr(hRaw[i]).map(String).filter(function (c) { return isCardStr(c) || c === 'JK' || c === '??'; }));
      s.center = (typeof s.center === 'string' && s.center) ? s.center : 'S1';
      var lp = s.lastPeek;
      if (isObj(lp)) {
        var fs = validSeatIdx(lp.forSeat, n);
        var ls = lp.seat === -1 ? -1 : validSeatIdx(lp.seat, n);
        s.lastPeek = (fs >= 0 && ls >= -1 && typeof lp.card === 'string') ? { forSeat: fs, seat: ls, index: clampInt(lp.index, 0, 9, 0), card: lp.card } : null;
      } else s.lastPeek = null;
      var sw = toArr(s.swaps);
      s.swaps = [];
      for (i = 0; i < sw.length; i++) {
        var w = isObj(sw[i]) ? sw[i] : {};
        s.swaps.push({ by: clampInt(w.by, 0, n - 1, 0), mine: clampInt(w.mine, 0, 9, 0), seat: w.seat === -1 ? -1 : clampInt(w.seat, 0, n - 1, 0), index: clampInt(w.index, 0, 9, 0) });
      }
      if (s.swaps.length > 12) s.swaps = s.swaps.slice(-12);
      s.loser = (typeof s.loser === 'number' && s.loser >= 0 && s.loser < n) ? s.loser : -1;
      s.winner = (typeof s.winner === 'number' && s.winner >= 0 && s.winner < n) ? s.winner : -1;
      s.reason = String(s.reason == null ? '' : s.reason);
      s.log = toArr(s.log).map(String).slice(-10);
      return s;
    }

    function nextBotAction(state, seat, rng) {
      var r = rng || Math.random;
      if (!isObj(state) || state.over === true || state.phase === 'over') return null;
      seat = validSeatIdx(seat, state.n);
      if (seat < 0 || state.turn !== seat) return null;
      var n = state.n, hand = state.hands[seat] || [], i;
      var jIdx = hand.indexOf('JK');
      if (jIdx >= 0) {
        var targets = [];
        for (i = 0; i < n; i++) if (i !== seat && state.hands[i] && state.hands[i].length) targets.push(i);
        if (targets.length) {
          var tb = targets[randInt(r, targets.length)];
          return { type: 'swap', mine: jIdx, seat: tb, index: randInt(r, state.hands[tb].length) };
        }
      }
      var lp = (state.lastPeek && state.lastPeek.forSeat === seat) ? state.lastPeek : null;
      if (lp && lp.card === 'JK' && lp.seat >= 0 && lp.seat < n && state.hands[lp.seat] && state.hands[lp.seat][lp.index] === 'JK') {
        return { type: 'call', seat: lp.seat };
      }
      if (state.players[seat].peeksLeft > 0 && r() < 0.75) {
        var cands = [];
        for (i = 0; i < n; i++) if (i !== seat && state.hands[i] && state.hands[i].length) cands.push(i);
        if (cands.length) {
          var b = cands[randInt(r, cands.length)];
          return { type: 'peek', seat: b, index: randInt(r, state.hands[b].length) };
        }
      }
      if (r() < 0.25 && hand.length > 0) {
        var cs = [];
        for (i = 0; i < n; i++) if (i !== seat && state.hands[i] && state.hands[i].length) cs.push(i);
        if (cs.length) {
          var bb = cs[randInt(r, cs.length)];
          return { type: 'swap', mine: randInt(r, hand.length), seat: bb, index: randInt(r, state.hands[bb].length) };
        }
      }
      return { type: 'pass' };
    }

    return {
      meta: meta, modes: meta.modes,
      createState: createState, applyAction: applyAction, projectForPlayer: projectForPlayer,
      normalize: normalize, nextBotAction: nextBotAction,
      renderView: function (state, seat) { return makeView(meta, projectForPlayer(state, seat)); },
      onAction: function (state, seat, action) { return applyAction(state, seat, action, Math.random); },
      _helpers: { cfgOf: cfgOf, jokerSeatOf: jokerSeatOf }
    };
  }

  /* =====================================================================
     4. DOUBT — 🤨 다우트 (2~6인)
        · 덱 전체를 전원에게 배분 (⚡ speed: A~7 28장 / 👑 classic: A~K 52장)
        · 차례마다 현재 선언 숫자(1→2→…→K→1…)를 향해 1~4장을 뒷면으로 내며 그 숫자라고 선언
        · 다음 사람은 이어서 내거나, "다우트!"를 외쳐 공개 요구
            - 진실(모두 선언한 숫자) → 다우트한 사람이 중앙 더미 전부 회수
            - 거짓 → 낸 사람이 중앙 더미 전부 회수
          다우트 후에는 다우트한 사람의 다음 사람 차례로 넘어감(선언 숫자는 그대로 진행)
        · 손패를 모두 낸 사람이 라운드 승리 · 진행 한도 초과 시 손패가 가장 적은 사람 승리
     ===================================================================== */
  function makeDoubt() {
    var KEY = 'doubt';
    var meta = {
      key: KEY, name: '다우트', emoji: '🤨', genre: 'bluff', genreName: '블러핑·심리',
      min: 2, max: 6, minP: 2, maxP: 6, bots: true, botTarget: 4, minutes: 7, isNew: true,
      desc: '1→2→…→K 순서로 뒷면 카드를 내며 선언하고 의심되면 "다우트!"로 공개 판정하는 블러핑 게임',
      intro: 'A부터 K까지 순서대로 뒷면 카드를 내며 그 숫자라고 선언! 믿기지 않으면 "다우트!"를 외쳐 뒤집어 보세요. 거짓이면 낸 사람이, 진실이면 의심한 사람이 중앙 더미를 전부 떠안습니다. 가장 먼저 손패를 비우면 승리!',
      tags: ['다우트', 'doubt', '블러프', ' псих', '카드', '라이어', '2~6인'],
      modes: {
        speed: { name: '⚡ 스피드전', emoji: '⚡', desc: 'A~7 28장 소형 덱 · 1~4장 선언 · 짧은 한 판' },
        classic: { name: '👑 클래식', emoji: '👑', desc: 'A~K 52장 풀 덱 · 정통 다우트 한 판' }
      }
    };

    function deckFor(mode) {
      var maxRank = mode === 'classic' ? 13 : 7;
      var d = [];
      for (var r = 1; r <= maxRank; r++) for (var k = 0; k < SUITS.length; k++) d.push(SUITS[k] + r);
      return d;
    }
    function sortHand(hand) {
      hand.sort(function (a, b) { return rankOf(a) - rankOf(b) || SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)); });
    }
    function lowestHandSeat(s) {
      var best = 0;
      for (var i = 1; i < s.n; i++) if (s.hands[i].length < s.hands[best].length) best = i;
      return best;
    }
    function finish(s, winnerSeat, reason) {
      s.over = true; s.phase = 'over';
      s.winner = winnerSeat;
      s.roundResult = {
        round: s.round, winnerSeat: winnerSeat, reason: reason,
        hands: s.hands.map(function (h) { return h.length; })
      };
      if (s.players[winnerSeat]) s.players[winnerSeat].score += 1;
      s.roundHistory.push(clone(s.roundResult));
      if (s.roundHistory.length > 12) s.roundHistory = s.roundHistory.slice(-12);
      var why = reason === 'empty' ? '손패 소진' : (reason === 'cap' ? '진행 한도' : reason);
      pushLog(s, '🏁 ' + s.players[winnerSeat].name + ' 라운드 승리 (' + why + ')');
    }

    function createState(players, setup, rng) {
      setup = setup || {};
      var r = rng || Math.random;
      var gm = modeOf(setup);
      var pp = parsePlayers(players, setup, 2, 6);
      var n = pp.n;
      var maxRank = gm === 'classic' ? 13 : 7;
      var s = {
        v: VERSION, key: KEY, gameMode: gm, n: n,
        names: pp.names.slice(), isBot: pp.bots.slice(), players: buildPlayers(pp, { score: 0 }),
        phase: 'play', over: false, round: 1, totalRounds: 1, turn: 0, seq: 0,
        hands: emptyLists(n), pile: [], pileCount: 0,
        lastSeat: -1, lastRank: 0, lastCount: 0, rank: 1,
        maxRank: maxRank, maxPlay: 4, plays: 0, actions: 0,
        maxActions: gm === 'classic' ? 170 : 80,
        winner: -1, roundResult: null, lastDoubt: null, roundHistory: [], log: []
      };
      var deck = shuffle(deckFor(gm), r);
      for (var k = 0; k < deck.length; k++) s.hands[k % n].push(deck[k]);
      for (var i = 0; i < n; i++) sortHand(s.hands[i]);
      s.turn = randInt(r, n);
      pushLog(s, '🤨 다우트 시작 — ' + s.players[s.turn].name + '님부터 · "' + RANK_NAME[1] + '" 선언 차례');
      return s;
    }

    function applyAction(state, seat, action, rng) {
      if (!isObj(state)) return { ok: false, error: 'bad_state', state: state };
      if (state.over === true || state.phase === 'over') return { ok: false, error: 'game_over', state: state };
      var n = state.n;
      seat = validSeatIdx(seat, n);
      if (seat < 0) return { ok: false, error: 'bad_seat', state: state };
      if (state.turn !== seat) return { ok: false, error: 'not_your_turn', state: state };
      var a = isObj(action) ? action : {};
      var type = String(a.type || '');
      var s = clone(state);
      var hand = s.hands[seat];
      var i;

      if (type === 'play') {
        var cards = Array.isArray(a.cards) ? a.cards.slice() : [];
        if (cards.length < 1 || cards.length > s.maxPlay) return { ok: false, error: 'bad_count', state: state };
        var seen = {};
        for (i = 0; i < cards.length; i++) {
          if (typeof cards[i] !== 'string' || seen[cards[i]] || hand.indexOf(cards[i]) < 0) return { ok: false, error: 'card_not_in_hand', state: state };
          seen[cards[i]] = 1;
        }
        var declared = s.rank;
        for (i = 0; i < cards.length; i++) {
          hand.splice(hand.indexOf(cards[i]), 1);
          s.pile.push({ seat: seat, card: cards[i] });
        }
        s.pileCount = s.pile.length;
        s.lastSeat = seat; s.lastRank = declared; s.lastCount = cards.length;
        s.plays++; s.actions++;
        s.rank = (s.rank % s.maxRank) + 1;
        s.seq++;
        pushLog(s, s.players[seat].name + ' 🎴 ' + cards.length + '장 내며 "' + RANK_NAME[declared] + '" 선언 (남은 ' + hand.length + '장)');
        if (hand.length === 0) { finish(s, seat, 'empty'); return { ok: true, state: s }; }
        if (s.actions >= s.maxActions) { finish(s, lowestHandSeat(s), 'cap'); return { ok: true, state: s }; }
        s.turn = (seat + 1) % n;
        return { ok: true, state: s };
      }

      if (type === 'doubt') {
        if (s.lastSeat < 0 || s.lastCount <= 0 || s.pile.length < s.lastCount) return { ok: false, error: 'nothing_to_doubt', state: state };
        if (s.lastSeat === seat) return { ok: false, error: 'cannot_doubt_self', state: state };
        var take = s.pile.slice(s.pile.length - s.lastCount);
        var truth = true, revealed = [], j;
        for (j = 0; j < take.length; j++) {
          revealed.push(take[j].card);
          if (rankOf(take[j].card) !== s.lastRank) truth = false;
        }
        var pileCards = s.pile.map(function (x) { return x.card; });
        var taker = truth ? seat : s.lastSeat;
        for (j = 0; j < pileCards.length; j++) s.hands[taker].push(pileCards[j]);
        sortHand(s.hands[taker]);
        s.lastDoubt = {
          caller: seat, accused: s.lastSeat, declaredRank: s.lastRank, declaredCount: s.lastCount,
          truth: truth, cards: revealed, taker: taker
        };
        pushLog(s, (truth ? '✅ 진실! ' : '🚫 거짓 발각! ') + s.players[seat].name + '의 다우트 → ' + s.players[taker].name + '가 더미 ' + pileCards.length + '장 회수 (' + s.players[s.lastSeat].name + ' "' + RANK_NAME[s.lastRank] + '" ' + s.lastCount + '장)');
        s.pile = []; s.pileCount = 0; s.lastSeat = -1; s.lastRank = 0; s.lastCount = 0;
        s.actions++;
        s.seq++;
        if (s.actions >= s.maxActions) { finish(s, lowestHandSeat(s), 'cap'); return { ok: true, state: s }; }
        s.turn = (seat + 1) % n;
        return { ok: true, state: s };
      }
      return { ok: false, error: 'bad_action', state: state };
    }

    function projectForPlayer(state, seat) {
      if (!isObj(state)) return null;
      var p = clone(state);
      var sv = validSeatIdx(seat, p.n);
      p.hands = p.hands.map(function (h, i) { return (i === sv || p.over === true) ? h.slice() : h.map(function () { return '??'; }); });
      p.pileCount = (state.pile || []).length;
      if (p.over === true) p.pile = state.pile.slice();
      else p.pile = (state.pile || []).map(function () { return { seat: -1, card: '??' }; });
      p.hand = sv >= 0 ? p.hands[sv].slice() : [];
      p.viewer = sv;
      p.myTurn = p.over !== true && state.turn === sv;
      p.canDoubt = p.myTurn && state.lastSeat >= 0 && state.lastCount > 0 && p.pileCount >= state.lastCount && state.lastSeat !== sv;
      p.canPlay = p.myTurn;
      p.declaredName = RANK_NAME[state.rank] || String(state.rank);
      p.lastDeclaredName = state.lastRank ? (RANK_NAME[state.lastRank] || String(state.lastRank)) : '';
      return p;
    }

    function fixDoubt(x) {
      if (!isObj(x)) return null;
      return {
        caller: int(x.caller, -1), accused: int(x.accused, -1), declaredRank: int(x.declaredRank, 0),
        declaredCount: int(x.declaredCount, 0), truth: x.truth === true,
        cards: toArr(x.cards).map(String), taker: int(x.taker, -1)
      };
    }
    function normalize(st) {
      if (!isObj(st)) return null;
      var s = clone(st);
      s.v = VERSION; s.key = KEY;
      s.gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
      s.maxRank = s.gameMode === 'classic' ? 13 : 7;
      s.maxPlay = 4;
      s.players = toArr(s.players).filter(isObj).map(function (p) {
        return { name: String(p.name == null ? '플레이어' : p.name), bot: !!p.bot, score: int(p.score, 0) };
      });
      if (!s.players.length) s.players = [{ name: '플레이어1', bot: false, score: 0 }, { name: '플레이어2', bot: false, score: 0 }];
      var n = s.players.length, i;
      s.n = n;
      s.names = s.players.map(function (p) { return p.name; });
      s.isBot = s.players.map(function (p) { return !!p.bot; });
      s.phase = s.phase === 'over' ? 'over' : 'play';
      s.over = s.over === true || s.phase === 'over';
      s.round = clampInt(s.round, 1, 1, 1);
      s.totalRounds = 1;
      s.turn = clampInt(s.turn, 0, n - 1, 0);
      s.seq = int(s.seq, 0);
      var hRaw = idxArr(s.hands, n, []);
      s.hands = [];
      for (i = 0; i < n; i++) s.hands.push(toArr(hRaw[i]).map(String).filter(isCardStr));
      var pr = toArr(s.pile);
      s.pile = [];
      for (i = 0; i < pr.length; i++) {
        var x = isObj(pr[i]) ? pr[i] : {};
        s.pile.push({ seat: clampInt(x.seat, 0, n - 1, 0), card: isCardStr(x.card) ? x.card : 'S1' });
      }
      s.pileCount = s.pile.length;
      s.lastSeat = (typeof s.lastSeat === 'number' && s.lastSeat >= 0 && s.lastSeat < n) ? s.lastSeat : -1;
      s.lastRank = clampInt(s.lastRank, 0, s.maxRank, 0);
      s.lastCount = clampInt(s.lastCount, 0, 4, 0);
      s.rank = clampInt(s.rank, 1, s.maxRank, 1);
      s.plays = int(s.plays, 0);
      s.actions = int(s.actions, 0);
      s.maxActions = int(s.maxActions, s.gameMode === 'classic' ? 170 : 80);
      s.winner = (typeof s.winner === 'number' && s.winner >= 0 && s.winner < n) ? s.winner : -1;
      s.lastDoubt = fixDoubt(s.lastDoubt);
      var rr = s.roundResult;
      s.roundResult = isObj(rr) ? { round: int(rr.round, 0), winnerSeat: int(rr.winnerSeat, -1), reason: String(rr.reason == null ? '' : rr.reason), hands: toArr(rr.hands).map(function (v) { return int(v, 0); }) } : null;
      var rh = toArr(s.roundHistory);
      s.roundHistory = [];
      for (i = 0; i < rh.length; i++) {
        var e = isObj(rh[i]) ? rh[i] : {};
        s.roundHistory.push({ round: int(e.round, 0), winnerSeat: int(e.winnerSeat, -1), reason: String(e.reason == null ? '' : e.reason), hands: toArr(e.hands).map(function (v) { return int(v, 0); }) });
      }
      if (s.roundHistory.length > 12) s.roundHistory = s.roundHistory.slice(-12);
      s.log = toArr(s.log).map(String).slice(-10);
      return s;
    }

    function nextBotAction(state, seat, rng) {
      var r = rng || Math.random;
      if (!isObj(state) || state.over === true || state.phase === 'over') return null;
      seat = validSeatIdx(seat, state.n);
      if (seat < 0 || state.turn !== seat) return null;
      var hand = state.hands[seat] || [];
      if (!hand.length) return null;
      var i;
      if (state.lastSeat >= 0 && state.lastCount > 0 && state.pileCount >= state.lastCount) {
        var chance = state.lastCount >= 3 ? 0.3 : (state.lastCount === 2 ? 0.16 : 0.06);
        if (r() < chance) return { type: 'doubt' };
      }
      var matches = [];
      for (i = 0; i < hand.length; i++) if (rankOf(hand[i]) === state.rank) matches.push(hand[i]);
      if (matches.length) {
        var k = Math.min(matches.length, state.maxPlay);
        return { type: 'play', cards: matches.slice(0, k) };
      }
      var pick = hand[0];
      for (i = 1; i < hand.length; i++) if (rankOf(hand[i]) > rankOf(pick)) pick = hand[i];
      return { type: 'play', cards: [pick] };
    }

    return {
      meta: meta, modes: meta.modes,
      createState: createState, applyAction: applyAction, projectForPlayer: projectForPlayer,
      normalize: normalize, nextBotAction: nextBotAction,
      renderView: function (state, seat) { return makeView(meta, projectForPlayer(state, seat)); },
      onAction: function (state, seat, action) { return applyAction(state, seat, action, Math.random); },
      _helpers: { deckFor: deckFor, lowestHandSeat: lowestHandSeat }
    };
  }

  /* =====================================================================
     5. CRAZY8 — ♣️ 크레이지 에이트 (2~6인)
        · 같은 무늬 / 같은 숫자 내기 · 8은 무늬 변경 와일드카드(낼 때 무늬 선언)
        · 낼 카드가 없으면 덱에서 1장 드로우 → 낼 수 있으면 내고, 아니면 패스
        · ⚡ speed: 5장 시작 · 특수 카드 효과 없음 · 단판
          👑 classic: 7장 시작 · 특수 카드 풀(2 → 다음 사람 2장 드로우 후 스킵 · J → 스킵 · Q → 방향 반전)
            · 3라운드 누적 벌점 · 손패 벌점: 8=50, J/Q/K=10, A=1, 숫자=숫자값 (낮을수록 좋음)
        · 손패를 먼저 턴 사람이 라운드 승리 · 덱·더미 소진 또는 진행 한도 시 손패가 가장 적은 사람 승리
     ===================================================================== */
  function makeCrazy8() {
    var KEY = 'crazy8';
    var meta = {
      key: KEY, name: '크레이지 에이트', emoji: '♣️', genre: 'strategy', genreName: '전략·카드',
      min: 2, max: 6, minP: 2, maxP: 6, bots: true, botTarget: 4, minutes: 7, isNew: true,
      desc: '무늬·숫자를 맞춰 내고 8로 무늬를 바꾸는 클래식 카드 게임 — 클래식엔 특수 카드까지',
      intro: '손패의 카드를 탑 카드와 같은 무늬·숫자로 내고, 8은 무늬를 바꾸는 와일드카드! 낼 카드가 없으면 덱에서 한 장 뽑아요. 먼저 손패를 비우면 라운드 승리. 👑클래식은 2(드로우)·J(스킵)·Q(리버스) 특수 카드와 3라운드 누적 벌점(낮을수록 좋음).',
      tags: ['크레이지 에이트', 'crazy8', '카드', '와일드', '특수카드', '2~6인', '전략'],
      modes: {
        speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '5장 시작 · 특수 카드 효과 없음 · 단판 승부' },
        classic: { name: '👑 클래식', emoji: '👑', desc: '7장 시작 · 2/J/Q 특수 카드 + 8 와일드 · 3라운드 누적 벌점' }
      }
    };

    function cfgOf(mode) { return mode === 'classic' ? { startHands: 7, totalRounds: 3, specials: true, maxTurns: 64 } : { startHands: 5, totalRounds: 1, specials: false, maxTurns: 80 }; }
    function penaltyOf(c) { var r = rankOf(c); if (r === 8) return 50; if (r >= 11) return 10; if (r === 1) return 1; return r; }
    function handPen(h) { var t = 0; for (var i = 0; i < h.length; i++) t += penaltyOf(h[i]); return t; }
    function playable(st, c) {
      if (!isCardStr(c)) return false;
      return rankOf(c) === rankOf(st.up) || suitOf(c) === st.suit || rankOf(c) === 8;
    }
    function bestSuitOf(hand, excl) {
      var cnt = { S: 0, H: 0, D: 0, C: 0 };
      for (var i = 0; i < hand.length; i++) if (hand[i] !== excl && isCardStr(hand[i])) cnt[suitOf(hand[i])]++;
      var best = SUITS[0];
      for (var k = 1; k < SUITS.length; k++) if (cnt[SUITS[k]] > cnt[best]) best = SUITS[k];
      return best;
    }
    function nextSeat(s, seat, dir) { return (seat + dir + s.n) % s.n; }
    function lowestHandSeat(s) {
      var best = 0;
      for (var i = 1; i < s.n; i++) if (s.hands[i].length < s.hands[best].length) best = i;
      return best;
    }
    function drawOne(s, r) {
      if (!s.deck.length) {
        if (s.discard.length > 1) {
          var top = s.discard.pop();
          s.deck = shuffle(s.discard, r);
          s.discard = [top];
        }
      }
      if (!s.deck.length) return null;
      return s.deck.pop();
    }
    function giveCards(s, seat, k, r) {
      var cnt = 0;
      for (var i = 0; i < k; i++) {
        var c = drawOne(s, r);
        if (c === null) break;
        s.hands[seat].push(c);
        cnt++;
      }
      return cnt;
    }
    function startRound(s, r, next) {
      var cfg = cfgOf(s.gameMode);
      var d = shuffle(stdDeck(SUITS), r);
      s.hands = emptyLists(s.n);
      for (var i = 0; i < cfg.startHands; i++) for (var p = 0; p < s.n; p++) s.hands[p].push(d.pop());
      var top = d.pop(), guard = 0;
      while (rankOf(top) === 8 && d.length && guard < 40) { d.unshift(top); top = d.pop(); guard++; }
      s.deck = d; s.discard = [top]; s.up = top; s.suit = suitOf(top);
      s.dir = 1; s.drawn = false; s.turn = (s.round - 1) % s.n; s.turnCount = 0;
      s.phase = 'play';
      if (next) pushLog(s, '🔄 ' + s.round + '라운드 시작 — ' + s.players[s.turn].name + '님 선 · 오픈 ' + cardLabel(top));
    }
    function finishMatch(s) {
      s.over = true; s.phase = 'over';
      var best = 0;
      for (var i = 1; i < s.n; i++) if (s.players[i].score < s.players[best].score) best = i;
      s.winner = best;
      pushLog(s, '🏆 최종 우승: ' + s.players[best].name + ' (누적 벌점 ' + s.players[best].score + ')');
    }
    function finishRound(s, winnerSeat, reason, r) {
      var i, n = s.n;
      var pens = [];
      for (i = 0; i < n; i++) pens.push(handPen(s.hands[i]));
      var added = [];
      for (i = 0; i < n; i++) {
        var add = (i === winnerSeat) ? 0 : pens[i];
        added.push(add);
        s.players[i].score += add;
      }
      var lr = { round: s.round, winnerSeat: winnerSeat, reason: reason, penalties: pens, added: added };
      s.lastRound = lr;
      s.roundHistory.push(clone(lr));
      if (s.roundHistory.length > 12) s.roundHistory = s.roundHistory.slice(-12);
      var lbl = reason === 'empty' ? '손패 소진' : (reason === 'cap' ? '진행 한도' : '덱 소진');
      pushLog(s, '🏁 ' + s.round + '라운드 ' + s.players[winnerSeat].name + ' 승 (' + lbl + ') · 벌점 ' + added.join('/'));
      if (s.round >= s.totalRounds) { finishMatch(s); return; }
      s.round++;
      startRound(s, r, true);
    }

    function createState(players, setup, rng) {
      setup = setup || {};
      var r = rng || Math.random;
      var gm = modeOf(setup);
      var pp = parsePlayers(players, setup, 2, 6);
      var n = pp.n;
      var cfg = cfgOf(gm);
      var s = {
        v: VERSION, key: KEY, gameMode: gm, n: n,
        names: pp.names.slice(), isBot: pp.bots.slice(), players: buildPlayers(pp, { score: 0 }),
        phase: 'play', over: false, round: 1, totalRounds: cfg.totalRounds, turn: 0, dir: 1, seq: 0,
        deck: [], discard: [], hands: emptyLists(n), up: '', suit: 'S', drawn: false,
        winner: -1, lastRound: null, roundHistory: [], turnCount: 0, maxTurns: cfg.maxTurns,
        specials: cfg.specials, startHands: cfg.startHands, log: []
      };
      startRound(s, r, false);
      return s;
    }

    function applyAction(state, seat, action, rng) {
      var r = rng || Math.random;
      if (!isObj(state)) return { ok: false, error: 'bad_state', state: state };
      if (state.over === true || state.phase === 'over') return { ok: false, error: 'game_over', state: state };
      var n = state.n;
      seat = validSeatIdx(seat, n);
      if (seat < 0) return { ok: false, error: 'bad_seat', state: state };
      if (state.turn !== seat) return { ok: false, error: 'not_your_turn', state: state };
      var a = isObj(action) ? action : {};
      var type = String(a.type || '');
      var s = clone(state);
      var hand = s.hands[seat];

      if (type === 'play') {
        var c = a.card;
        if (typeof c !== 'string' || hand.indexOf(c) < 0) return { ok: false, error: 'card_not_in_hand', state: state };
        if (!playable(s, c)) return { ok: false, error: 'not_playable', state: state };
        var declared;
        if (rankOf(c) === 8) declared = (typeof a.suit === 'string' && SUITS.indexOf(a.suit) >= 0) ? a.suit : bestSuitOf(hand, c);
        else declared = suitOf(c);
        hand.splice(hand.indexOf(c), 1);
        s.discard.push(c); s.up = c; s.suit = declared; s.drawn = false;
        s.turnCount = (s.turnCount || 0) + 1;
        s.seq++;
        pushLog(s, s.players[seat].name + ' ' + cardLabel(c) + (rankOf(c) === 8 ? ' → 무늬 ' + SUIT_EMOJI[declared] : '') + ' (남은 ' + hand.length + '장)');
        if (hand.length === 0) { finishRound(s, seat, 'empty', r); return { ok: true, state: s }; }
        var next = nextSeat(s, seat, s.dir);
        var rk = rankOf(c);
        if (s.specials && rk === 2) {
          var drew = giveCards(s, next, 2, r);
          pushLog(s, '➕ ' + s.players[next].name + ' ' + drew + '장 받고 턴 스킵');
          next = nextSeat(s, next, s.dir);
        } else if (s.specials && rk === 11) {
          pushLog(s, '⏭ ' + s.players[next].name + ' 턴 스킵');
          next = nextSeat(s, next, s.dir);
        } else if (s.specials && rk === 12) {
          s.dir = -s.dir;
          pushLog(s, '🔁 방향 반전 (' + (s.dir > 0 ? '시계' : '반시계') + ')');
          next = nextSeat(s, seat, s.dir);
          if (n === 2) {
            pushLog(s, '⏭ 2인 리버스 = 스킵');
            next = nextSeat(s, next, s.dir);
          }
        }
        if (s.turnCount >= s.maxTurns) { finishRound(s, lowestHandSeat(s), 'cap', r); return { ok: true, state: s }; }
        s.turn = next;
        return { ok: true, state: s };
      }
      if (type === 'draw') {
        if (s.drawn) return { ok: false, error: 'already_drawn', state: state };
        var got = drawOne(s, r);
        if (got === null) { finishRound(s, lowestHandSeat(s), 'deckout', r); return { ok: true, state: s }; }
        s.hands[seat].push(got);
        s.drawn = true; s.seq++;
        pushLog(s, s.players[seat].name + ' 🎴 1장 드로우 (남은 ' + s.hands[seat].length + '장)');
        return { ok: true, state: s };
      }
      if (type === 'pass') {
        if (!s.drawn) return { ok: false, error: 'must_draw_or_play', state: state };
        s.drawn = false;
        s.turnCount = (s.turnCount || 0) + 1;
        s.seq++;
        pushLog(s, s.players[seat].name + ' ⏩ 차례 넘김');
        if (s.turnCount >= s.maxTurns) { finishRound(s, lowestHandSeat(s), 'cap', r); return { ok: true, state: s }; }
        s.turn = nextSeat(s, seat, s.dir);
        return { ok: true, state: s };
      }
      return { ok: false, error: 'bad_action', state: state };
    }

    function projectForPlayer(state, seat) {
      if (!isObj(state)) return null;
      var p = clone(state);
      var sv = validSeatIdx(seat, p.n);
      p.hands = p.hands.map(function (h, i) { return (i === sv || p.over === true) ? h.slice() : h.map(function () { return '??'; }); });
      p.deckCount = (state.deck || []).length;
      p.deck = [];
      p.hand = sv >= 0 ? p.hands[sv].slice() : [];
      p.viewer = sv;
      p.myTurn = p.over !== true && state.turn === sv;
      p.playables = p.myTurn ? p.hand.filter(function (c) { return playable(state, c); }) : [];
      p.canPlay = p.myTurn;
      p.canDraw = p.myTurn && state.drawn !== true && (state.deck || []).length > 0;
      p.canPass = p.myTurn && state.drawn === true;
      p.topLabel = cardLabel(state.up);
      p.suitEmoji = SUIT_EMOJI[state.suit] || '';
      return p;
    }

    function fixCrazyRound(lr) {
      if (!isObj(lr)) return null;
      return {
        round: int(lr.round, 0), winnerSeat: int(lr.winnerSeat, -1), reason: String(lr.reason == null ? '' : lr.reason),
        penalties: toArr(lr.penalties).map(function (x) { return int(x, 0); }),
        added: toArr(lr.added).map(function (x) { return int(x, 0); })
      };
    }
    function normalize(st) {
      if (!isObj(st)) return null;
      var s = clone(st);
      s.v = VERSION; s.key = KEY;
      s.gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
      var cfg = cfgOf(s.gameMode);
      s.totalRounds = cfg.totalRounds;
      s.maxTurns = int(s.maxTurns, cfg.maxTurns);
      s.specials = cfg.specials;
      s.startHands = cfg.startHands;
      s.players = toArr(s.players).filter(isObj).map(function (p) {
        return { name: String(p.name == null ? '플레이어' : p.name), bot: !!p.bot, score: int(p.score, 0) };
      });
      if (!s.players.length) s.players = [{ name: '플레이어1', bot: false, score: 0 }, { name: '플레이어2', bot: false, score: 0 }];
      var n = s.players.length, i;
      s.n = n;
      s.names = s.players.map(function (p) { return p.name; });
      s.isBot = s.players.map(function (p) { return !!p.bot; });
      s.phase = s.phase === 'over' ? 'over' : 'play';
      s.over = s.over === true || s.phase === 'over';
      s.round = clampInt(s.round, 1, s.totalRounds, 1);
      s.turn = clampInt(s.turn, 0, n - 1, 0);
      s.dir = s.dir === -1 ? -1 : 1;
      s.seq = int(s.seq, 0);
      s.turnCount = int(s.turnCount, 0);
      s.deck = toArr(s.deck).map(String).filter(isCardStr);
      s.discard = toArr(s.discard).map(String).filter(isCardStr);
      if (!s.discard.length) s.discard = ['S1'];
      s.up = isCardStr(s.up) ? s.up : s.discard[s.discard.length - 1];
      s.suit = SUITS.indexOf(s.suit) >= 0 ? s.suit : suitOf(s.up);
      s.drawn = s.drawn === true;
      var hRaw = idxArr(s.hands, n, []);
      s.hands = [];
      for (i = 0; i < n; i++) s.hands.push(toArr(hRaw[i]).map(String).filter(isCardStr));
      s.winner = (typeof s.winner === 'number' && s.winner >= 0 && s.winner < n) ? s.winner : -1;
      s.lastRound = fixCrazyRound(s.lastRound);
      var rh = toArr(s.roundHistory);
      s.roundHistory = [];
      for (i = 0; i < rh.length; i++) s.roundHistory.push(fixCrazyRound(rh[i]) || fixCrazyRound({}));
      if (s.roundHistory.length > 12) s.roundHistory = s.roundHistory.slice(-12);
      s.log = toArr(s.log).map(String).slice(-10);
      return s;
    }

    function nextBotAction(state, seat, rng) {
      if (!isObj(state) || state.over === true || state.phase === 'over') return null;
      seat = validSeatIdx(seat, state.n);
      if (seat < 0 || state.turn !== seat) return null;
      var hand = state.hands[seat] || [];
      if (!hand.length) return null;
      var i, plays = [];
      for (i = 0; i < hand.length; i++) if (playable(state, hand[i])) plays.push(hand[i]);
      if (plays.length) {
        var pick = null;
        for (i = 0; i < plays.length; i++) if (rankOf(plays[i]) !== 8) { pick = plays[i]; break; }
        if (!pick) pick = plays[0];
        var act = { type: 'play', card: pick };
        if (rankOf(pick) === 8) act.suit = bestSuitOf(hand, pick);
        return act;
      }
      if (!state.drawn) return { type: 'draw' };
      return { type: 'pass' };
    }

    return {
      meta: meta, modes: meta.modes,
      createState: createState, applyAction: applyAction, projectForPlayer: projectForPlayer,
      normalize: normalize, nextBotAction: nextBotAction,
      renderView: function (state, seat) { return makeView(meta, projectForPlayer(state, seat)); },
      onAction: function (state, seat, action) { return applyAction(state, seat, action, Math.random); },
      _helpers: { playable: playable, penaltyOf: penaltyOf, bestSuitOf: bestSuitOf }
    };
  }

  /* =====================================================================
     6. DALMUTI — 👑 대통령 게임(달무티) (3~8인)
        · 계급 카드: 1 계급 1장(최강) ~ 12 계급 12장(최약) + 🃏 와일드 2장
          ⚡ speed: 1~8 압축덱(36+2=38장) · 2라운드 / 👑 classic: 1~12 풀덱(78+2=80장) · 3라운드
        · 같은 장수를 더 강한(숫자가 낮은) 계급으로 덮기 · 못 이기면 패스
        · 모두 패스하면 마지막으로 낸 사람이 새 트릭 선
        · 와일드: 아무 계급으로나 선언해 조합 가능 (rank 선언 필수)
        · 대혁명: 가장 약한 계급(maxRank) 같은 숫자 2장을 내면 계급 서열 반전(다시 내면 원복)
        · 라운드 = 첫 완주자 발생 시 종료. 남은 카드 수가 적은 순으로 계급 부여:
          대통령(1위) · 부통령(2위, 4인 이상) · 평민 · 노예(최하위)
        · 세금 교환: 다음 라운드 시작 시 노예의 가장 센 카드 1장 → 대통령,
          대통령의 가장 약한 카드 1장 → 노예 (자동) · 새 대통령이 선
        · 라운드 점수 = (n-1-순위) 누적 · 최고 점수 우승
     ===================================================================== */
  function makeDalmuti() {
    var KEY = 'dalmuti';
    var meta = {
      key: KEY, name: '대통령 게임 (달무티)', emoji: '👑', genre: 'strategy', genreName: '전략·카드',
      min: 3, max: 8, minP: 3, maxP: 8, bots: true, botTarget: 4, minutes: 9, isNew: true,
      desc: '1~12 계급 카드로 같은 장수를 더 낮은 숫자로 덮고, 대혁명·계급·세금 교환까지 즐기는 클래식',
      intro: '1이 가장 강하고 12가 가장 약한 계급 카드! 같은 장수를 더 강한 계급으로 덮어가며 손패를 먼저 비우세요. 라운드가 끝나면 대통령·부통령·평민·노예 계급이 정해지고, 노예의 가장 센 카드와 대통령의 가장 약한 카드를 맞바꾸는 세금 교환이 이어집니다. 가장 약한 계급 2장을 내면 대혁명으로 서열이 뒤집혀요!',
      tags: ['달무티', '대통령게임', 'dalmuti', '계급', '대혁명', '세금', '카드', '3~8인', '전략'],
      modes: {
        speed: { name: '⚡ 스피드전', emoji: '⚡', desc: '1~8 압축덱(38장) · 2라운드 · 빠른 한 판' },
        classic: { name: '👑 클래식', emoji: '👑', desc: '1~12 정통 풀덱(80장) + 와일드 2장 · 3라운드 · 대혁명·세금 교환' }
      }
    };

    function cfgOf(mode) { return mode === 'classic' ? { maxRank: 12, totalRounds: 3, maxTurns: 84 } : { maxRank: 8, totalRounds: 2, maxTurns: 72 }; }
    function buildDeck(maxRank) {
      var d = [];
      for (var r = 1; r <= maxRank; r++) for (var k = 0; k < r; k++) d.push(r + '-' + k);
      d.push('W1'); d.push('W2');
      return d;
    }
    function isWild(c) { return c === 'W1' || c === 'W2'; }
    function isDalCard(c) { return typeof c === 'string' && (c === 'W1' || c === 'W2' || /^\d+-\d+$/.test(c)); }
    function rankNum(c) { return isWild(c) ? 0 : int(String(c).split('-')[0], 0); }
    function dLabel(c) { return isWild(c) ? '🃏' : String(rankNum(c)); }
    function sortHandD(hand) {
      hand.sort(function (a, b) { return rankNum(a) - rankNum(b) || String(a).localeCompare(String(b)); });
    }
    function lowestHandSeat(s) {
      var best = 0;
      for (var i = 1; i < s.n; i++) if (s.hands[i].length < s.hands[best].length) best = i;
      return best;
    }
    function finishMatch(s) {
      s.over = true; s.phase = 'over';
      var best = 0;
      for (var i = 1; i < s.n; i++) if (s.players[i].score > s.players[best].score) best = i;
      s.winner = best;
      pushLog(s, '🏆 최종 우승: ' + s.players[best].name + ' (' + s.players[best].score + '점)');
    }
    function takeStrongest(hand) {
      var i, j;
      for (i = 0; i < hand.length; i++) if (isWild(hand[i])) return hand.splice(i, 1)[0];
      var bi = 0;
      for (j = 1; j < hand.length; j++) if (rankNum(hand[j]) < rankNum(hand[bi])) bi = j;
      return hand.splice(bi, 1)[0];
    }
    function takeWeakest(hand) {
      var i, bi = -1;
      for (i = 0; i < hand.length; i++) {
        if (isWild(hand[i])) continue;
        if (bi < 0 || rankNum(hand[i]) > rankNum(hand[bi])) bi = i;
      }
      if (bi < 0) bi = 0;
      return hand.splice(bi, 1)[0];
    }
    function dealRound(s, r) {
      var d = shuffle(buildDeck(s.maxRank), r);
      s.hands = emptyLists(s.n);
      for (var k = 0; k < d.length; k++) s.hands[k % s.n].push(d[k]);
      for (var i = 0; i < s.n; i++) sortHandD(s.hands[i]);
      s.trick = { count: 0, rank: 0, lastSeat: -1, passes: 0 };
      s.revolution = false;
      s.turnCount = 0;
      s.phase = 'play';
      s.leader = 0;
    }
    function fixDalmRound(lr) {
      if (!isObj(lr)) return null;
      var out = {
        round: int(lr.round, 0), reason: String(lr.reason == null ? '' : lr.reason),
        order: toArr(lr.order).map(function (x) { return int(x, 0); }),
        roles: toArr(lr.roles).map(String),
        remaining: toArr(lr.remaining).map(function (x) { return int(x, 0); }),
        tax: null
      };
      if (isObj(lr.tax)) out.tax = { from: int(lr.tax.from, 0), to: int(lr.tax.to, 0), gave: String(lr.tax.gave == null ? '' : lr.tax.gave), got: String(lr.tax.got == null ? '' : lr.tax.got) };
      return out;
    }

    function finishRound(s, finisher, reason, r) {
      var n = s.n, i;
      var order = [];
      if (finisher >= 0 && finisher < n) order.push(finisher);
      var rest = [];
      for (i = 0; i < n; i++) if (i !== finisher) rest.push(i);
      rest.sort(function (a, b) {
        if (s.hands[a].length !== s.hands[b].length) return s.hands[a].length - s.hands[b].length;
        return a - b;
      });
      order = order.concat(rest);
      var roleArr = fill(n, '평민');
      roleArr[order[0]] = '대통령';
      if (n >= 4) roleArr[order[1]] = '부통령';
      roleArr[order[n - 1]] = '노예';
      for (i = 0; i < n; i++) s.roles[i] = roleArr[i];
      for (i = 0; i < n; i++) s.players[i].score += (n - 1) - order.indexOf(i);
      var lr = {
        round: s.round, reason: reason, order: order.slice(), roles: roleArr.slice(),
        remaining: s.hands.map(function (h) { return h.length; }), tax: null
      };
      pushLog(s, '🏁 ' + s.round + '라운드 종료 — ' + s.players[order[0]].name + ' 대통령 👑 / ' + s.players[order[n - 1]].name + ' 노예 ⛓');
      if (s.round >= s.totalRounds) {
        s.lastRound = lr;
        s.roundHistory.push(clone(lr));
        if (s.roundHistory.length > 12) s.roundHistory = s.roundHistory.slice(-12);
        finishMatch(s);
        return;
      }
      var pres = order[0], slave = order[n - 1];
      s.round++;
      dealRound(s, r);
      var gave = takeStrongest(s.hands[slave]);
      if (gave !== undefined) s.hands[pres].push(gave);
      var back = takeWeakest(s.hands[pres]);
      if (back !== undefined) s.hands[slave].push(back);
      sortHandD(s.hands[pres]); sortHandD(s.hands[slave]);
      lr.tax = { from: slave, to: pres, gave: gave === undefined ? '' : gave, got: back === undefined ? '' : back };
      s.lastRound = lr;
      s.roundHistory.push(clone(lr));
      if (s.roundHistory.length > 12) s.roundHistory = s.roundHistory.slice(-12);
      s.turn = pres; s.leader = pres;
      pushLog(s, '💰 세금 교환: ' + s.players[slave].name + ' → ' + s.players[pres].name + ' ' + dLabel(lr.tax.gave || 'W1') + ' / 답례 ' + dLabel(lr.tax.got || 'W1') + ' · ' + s.round + '라운드 시작 (대통령 선)');
    }

    function createState(players, setup, rng) {
      setup = setup || {};
      var r = rng || Math.random;
      var gm = modeOf(setup);
      var pp = parsePlayers(players, setup, 3, 8);
      var cfg = cfgOf(gm);
      var s = {
        v: VERSION, key: KEY, gameMode: gm, n: pp.n,
        names: pp.names.slice(), isBot: pp.bots.slice(),
        players: buildPlayers(pp, { score: 0, role: '평민' }),
        phase: 'play', over: false, round: 1, totalRounds: cfg.totalRounds, turn: 0, seq: 0,
        hands: emptyLists(pp.n), trick: { count: 0, rank: 0, lastSeat: -1, passes: 0 }, revolution: false,
        roles: fill(pp.n, '평민'), leader: 0, maxRank: cfg.maxRank, turnCount: 0, maxTurns: cfg.maxTurns,
        winner: -1, lastRound: null, roundHistory: [], log: []
      };
      dealRound(s, r);
      /* 첫 선: 1 계급 카드('1-0')를 가진 사람 */
      var starter = -1;
      for (var i = 0; i < s.n; i++) if (s.hands[i].indexOf('1-0') >= 0) { starter = i; break; }
      if (starter < 0) starter = randInt(r, s.n);
      s.turn = starter; s.leader = starter;
      pushLog(s, '👑 대통령 게임 시작 — ' + s.players[starter].name + '님(1 계급 보유) 선');
      return s;
    }

    function applyAction(state, seat, action, rng) {
      var r = rng || Math.random;
      if (!isObj(state)) return { ok: false, error: 'bad_state', state: state };
      if (state.over === true || state.phase === 'over') return { ok: false, error: 'game_over', state: state };
      var n = state.n;
      seat = validSeatIdx(seat, n);
      if (seat < 0) return { ok: false, error: 'bad_seat', state: state };
      if (state.turn !== seat) return { ok: false, error: 'not_your_turn', state: state };
      var a = isObj(action) ? action : {};
      var type = String(a.type || '');
      var s = clone(state);
      var hand = s.hands[seat];
      var i;

      if (type === 'play') {
        var cards = Array.isArray(a.cards) ? a.cards.slice() : [];
        var k = cards.length;
        if (k < 1) return { ok: false, error: 'no_cards', state: state };
        var declared = int(a.rank, 0);
        if (declared < 1 || declared > s.maxRank) return { ok: false, error: 'bad_rank', state: state };
        var seen = {}, wilds = 0;
        for (i = 0; i < k; i++) {
          var c = cards[i];
          if (typeof c !== 'string' || seen[c] || hand.indexOf(c) < 0) return { ok: false, error: 'card_not_in_hand', state: state };
          seen[c] = 1;
          if (isWild(c)) wilds++;
          else if (int(String(c).split('-')[0], 0) !== declared) return { ok: false, error: 'rank_mismatch', state: state };
        }
        if (wilds > 2) return { ok: false, error: 'too_many_wilds', state: state };
        var t = s.trick;
        if (t.count > 0) {
          if (k !== t.count) return { ok: false, error: 'must_match_count', state: state };
          var better = s.revolution ? (declared > t.rank) : (declared < t.rank);
          if (!better) return { ok: false, error: 'not_stronger', state: state };
        }
        for (i = 0; i < k; i++) hand.splice(hand.indexOf(cards[i]), 1);
        sortHandD(hand);
        t.count = k; t.rank = declared; t.lastSeat = seat; t.passes = 0;
        var rev = false;
        if (k === 2 && declared === s.maxRank && wilds === 0) { s.revolution = !s.revolution; rev = true; }
        s.turnCount = (s.turnCount || 0) + 1;
        s.seq++;
        pushLog(s, s.players[seat].name + ' ' + cards.map(dLabel).join(' ') + ' → ' + declared + ' 계급 ' + k + '장' + (rev ? ' 🚩 대혁명!' : ''));
        if (hand.length === 0) { finishRound(s, seat, 'empty', r); return { ok: true, state: s }; }
        if (s.turnCount >= s.maxTurns) { finishRound(s, lowestHandSeat(s), 'cap', r); return { ok: true, state: s }; }
        s.turn = (seat + 1) % n;
        return { ok: true, state: s };
      }
      if (type === 'pass') {
        var tt = s.trick;
        if (tt.count <= 0) return { ok: false, error: 'cannot_pass_lead', state: state };
        tt.passes = (tt.passes || 0) + 1;
        s.turnCount = (s.turnCount || 0) + 1;
        s.seq++;
        pushLog(s, s.players[seat].name + ' ⏩ 패스');
        if (tt.passes >= s.n - 1) {
          var leader = tt.lastSeat;
          s.trick = { count: 0, rank: 0, lastSeat: -1, passes: 0 };
          s.leader = leader;
          s.turn = leader;
          pushLog(s, '🧹 트릭 종료 — ' + s.players[leader].name + '님이 새 트릭 선');
        } else {
          s.turn = (seat + 1) % n;
        }
        if (s.turnCount >= s.maxTurns) { finishRound(s, lowestHandSeat(s), 'cap', r); return { ok: true, state: s }; }
        return { ok: true, state: s };
      }
      return { ok: false, error: 'bad_action', state: state };
    }

    function projectForPlayer(state, seat) {
      if (!isObj(state)) return null;
      var p = clone(state);
      var sv = validSeatIdx(seat, p.n);
      p.hands = p.hands.map(function (h, i) { return (i === sv || p.over === true) ? h.slice() : h.map(function () { return '??'; }); });
      p.handCounts = state.hands.map(function (h) { return h.length; });
      p.hand = sv >= 0 ? p.hands[sv].slice() : [];
      p.viewer = sv;
      p.myTurn = p.over !== true && state.turn === sv;
      p.myRole = sv >= 0 ? state.roles[sv] : '';
      p.canPass = p.myTurn && state.trick.count > 0;
      p.mustLead = p.myTurn && state.trick.count === 0;
      p.needCount = state.trick.count;
      p.needRank = state.trick.rank;
      return p;
    }

    function normalize(st) {
      if (!isObj(st)) return null;
      var s = clone(st);
      s.v = VERSION; s.key = KEY;
      s.gameMode = s.gameMode === 'classic' ? 'classic' : 'speed';
      var cfg = cfgOf(s.gameMode);
      s.maxRank = cfg.maxRank;
      s.totalRounds = cfg.totalRounds;
      s.maxTurns = int(s.maxTurns, cfg.maxTurns);
      s.players = toArr(s.players).filter(isObj).map(function (p) {
        return { name: String(p.name == null ? '플레이어' : p.name), bot: !!p.bot, score: int(p.score, 0), role: String(p.role == null ? '평민' : p.role) };
      });
      if (!s.players.length) {
        s.players = [];
        for (var d = 0; d < 3; d++) s.players.push({ name: '플레이어' + (d + 1), bot: false, score: 0, role: '평민' });
      }
      var n = s.players.length, i;
      s.n = n;
      s.names = s.players.map(function (p) { return p.name; });
      s.isBot = s.players.map(function (p) { return !!p.bot; });
      s.phase = s.phase === 'over' ? 'over' : 'play';
      s.over = s.over === true || s.phase === 'over';
      s.round = clampInt(s.round, 1, s.totalRounds, 1);
      s.turn = clampInt(s.turn, 0, n - 1, 0);
      s.seq = int(s.seq, 0);
      s.turnCount = int(s.turnCount, 0);
      s.revolution = s.revolution === true;
      var tr = isObj(s.trick) ? s.trick : {};
      s.trick = {
        count: clampInt(tr.count, 0, 12, 0), rank: clampInt(tr.rank, 0, s.maxRank, 0),
        lastSeat: (typeof tr.lastSeat === 'number' && tr.lastSeat >= 0 && tr.lastSeat < n) ? tr.lastSeat : -1,
        passes: clampInt(tr.passes, 0, n, 0)
      };
      if (s.trick.count === 0) { s.trick.rank = 0; s.trick.lastSeat = -1; s.trick.passes = 0; }
      var hRaw = idxArr(s.hands, n, []);
      s.hands = [];
      for (i = 0; i < n; i++) s.hands.push(toArr(hRaw[i]).map(String).filter(isDalCard));
      var roRaw = idxArr(s.roles, n, '평민');
      s.roles = [];
      for (i = 0; i < n; i++) s.roles.push((typeof roRaw[i] === 'string' && roRaw[i]) ? roRaw[i] : '평민');
      s.leader = clampInt(s.leader, 0, n - 1, 0);
      s.winner = (typeof s.winner === 'number' && s.winner >= 0 && s.winner < n) ? s.winner : -1;
      s.lastRound = fixDalmRound(s.lastRound);
      var rh = toArr(s.roundHistory);
      s.roundHistory = [];
      for (i = 0; i < rh.length; i++) s.roundHistory.push(fixDalmRound(rh[i]) || fixDalmRound({}));
      if (s.roundHistory.length > 12) s.roundHistory = s.roundHistory.slice(-12);
      s.log = toArr(s.log).map(String).slice(-10);
      return s;
    }

    function nextBotAction(state, seat, rng) {
      if (!isObj(state) || state.over === true || state.phase === 'over') return null;
      seat = validSeatIdx(seat, state.n);
      if (seat < 0 || state.turn !== seat) return null;
      var hand = state.hands[seat] || [];
      if (!hand.length) return null;
      var maxRank = state.maxRank, i, rk;
      var byRank = {}, wilds = [];
      for (i = 0; i < hand.length; i++) {
        var c = hand[i];
        if (isWild(c)) wilds.push(c);
        else { rk = rankNum(c); (byRank[rk] = byRank[rk] || []).push(c); }
      }
      var t = state.trick;

      if (t.count <= 0) {
        /* 선(lead) */
        var bestRank = -1, bestCnt = 0;
        for (rk = 1; rk <= maxRank; rk++) {
          var arr = byRank[rk] || [];
          if (arr.length > bestCnt) { bestCnt = arr.length; bestRank = rk; }
        }
        if (bestRank < 0) {
          if (wilds.length) return { type: 'play', cards: [wilds[0]], rank: 1 };
          return { type: 'pass' };
        }
        if (bestRank === maxRank && bestCnt >= 2) {
          return { type: 'play', cards: byRank[bestRank].slice(0, 2), rank: bestRank }; /* 🚩 대혁명 */
        }
        var leadCards = byRank[bestRank].slice(0);
        if (leadCards.length > 8) leadCards = leadCards.slice(0, 8); /* 과도한 장수 방지 */
        return { type: 'play', cards: leadCards, rank: bestRank };
      }

      /* 따라 내기: 같은 장수 + 더 강한 계급 */
      var need = t.count;
      var wantRank = -1;
      if (!state.revolution) {
        for (rk = t.rank - 1; rk >= 1; rk--) if ((byRank[rk] || []).length >= need) { wantRank = rk; break; }
      } else {
        for (rk = t.rank + 1; rk <= maxRank; rk++) if ((byRank[rk] || []).length >= need) { wantRank = rk; break; }
      }
      if (wantRank >= 0) return { type: 'play', cards: byRank[wantRank].slice(0, need), rank: wantRank };
      if (wilds.length >= 1 && need >= 2) {
        var cand = -1;
        if (!state.revolution) {
          for (rk = t.rank - 1; rk >= 1; rk--) if ((byRank[rk] || []).length === need - 1) { cand = rk; break; }
        } else {
          for (rk = t.rank + 1; rk <= maxRank; rk++) if ((byRank[rk] || []).length === need - 1) { cand = rk; break; }
        }
        if (cand >= 0) {
          var cs = byRank[cand].slice(0, need - 1);
          cs.push(wilds[0]);
          return { type: 'play', cards: cs, rank: cand };
        }
      }
      return { type: 'pass' };
    }

    return {
      meta: meta, modes: meta.modes,
      createState: createState, applyAction: applyAction, projectForPlayer: projectForPlayer,
      normalize: normalize, nextBotAction: nextBotAction,
      renderView: function (state, seat) { return makeView(meta, projectForPlayer(state, seat)); },
      onAction: function (state, seat, action) { return applyAction(state, seat, action, Math.random); },
      _helpers: { buildDeck: buildDeck, rankNum: rankNum, isWild: isWild, dLabel: dLabel }
    };
  }

  /* =====================================================================
     PACK 조립 + BH_PLUGINS 등록
     ===================================================================== */
  var PLUGINS = {
    hula: makeHula(),
    oldmaid: makeOldMaid(),
    jokerfind: makeJokerFind(),
    doubt: makeDoubt(),
    crazy8: makeCrazy8(),
    dalmuti: makeDalmuti()
  };
  var KEYS = Object.keys(PLUGINS);
  var META = {};
  for (var _k = 0; _k < KEYS.length; _k++) META[KEYS[_k]] = PLUGINS[KEYS[_k]].meta;

  /* BH_PLUGINS 등록 헬퍼 — 이미 있으면 교체 등록, 없으면 조용히 넘어감 */
  function registerAll(reg) {
    var R = reg || root.BH_PLUGINS;
    if (!R || typeof R.register !== 'function') return 0;
    var cnt = 0;
    for (var i = 0; i < KEYS.length; i++) {
      var p = PLUGINS[KEYS[i]];
      try { R.register(p); cnt++; }
      catch (e) {
        try { R.register(p, { replace: true }); cnt++; } catch (e2) { /* 무시 */ }
      }
    }
    return cnt;
  }
  registerAll(root.BH_PLUGINS);

  var PACK = {
    VERSION: VERSION,
    packKey: 'trumpkr',
    keys: KEYS.slice(),
    meta: META,
    plugins: PLUGINS,
    get: function (key) { return PLUGINS[key] || null; },
    registerAll: function (reg) { return registerAll(reg); },
    helpers: {
      cardLabel: cardLabel, rankOf: rankOf, suitOf: suitOf, isCardStr: isCardStr,
      stdDeck: stdDeck, SUITS: SUITS.slice(), RANK_NAME: RANK_NAME.slice(),
      dalmutiDeck: function (maxRank) { return buildDeck(maxRank); }
    }
  };
  /* dalmuti 빌더 참조 (클로저 밖에서 테스트용) */
  PACK.helpers.dalmutiDeck = function (maxRank) {
    var d = [];
    for (var r = 1; r <= (maxRank || 12); r++) for (var k = 0; k < r; k++) d.push(r + '-' + k);
    d.push('W1'); d.push('W2');
    return d;
  };

  /* 편의 접근 (형제 모듈 games9/11/12와 동일한 관례): BH_G10.hula / BH_G10.doubt ... */
  PACK.list = KEYS.map(function (k) { return PLUGINS[k]; });
  for (var _i = 0; _i < KEYS.length; _i++) PACK[KEYS[_i]] = PLUGINS[KEYS[_i]];

  root.BH_G10 = PACK;
  if (typeof module !== 'undefined' && module.exports) module.exports = PACK;
})(typeof globalThis !== 'undefined' ? globalThis : this);
