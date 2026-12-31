/* =====================================================================
   PLUGIN VIEW — BH_PLUGIN_VIEW
   독립 플러그인(BH_PLUGINS: games9~games25 + 향후 추가분) 58종 모두를 앱에서
   실제로 클릭·플레이·봇 대전·종료·재시작할 수 있게 하는 범용 게임 화면 렌더러.

   · 플러그인 계약의 renderView(state, seat) 결과를 읽어 상태 요약·보드·손패·
     플레이어·결과를 그린다.
   · 원클릭 액션 버튼:
       - legalActions(state, seat) 를 제공하는 플러그인(games9)은 그 템플릿 전체
       - 그 외 플러그인은 nextBotAction(state, seat, rng) 을 여러 시드로 호출해
         onAction 으로 검증된 "합법 액션"들을 모아 버튼으로 제시 (완전 동적)
   · 텔레스트레이션 전용 <canvas> 스트로크 드로잉/추측/공개 투표 UI 포함.
   · 종료 시 승자/점수 표시 + 방장용 [한 판 더]/[대기실로] 버튼.
   · 375×812 모바일 · 1280×720 와이드에서 가로 오버플로 0 을 목표로 반응형.
   브라우저(window.BH_PLUGIN_VIEW) 전용. DOM 이벤트는 app.js onClick/render 뒤에 붙는다.
   ===================================================================== */
(function (root) {
  'use strict';

  var PC = ['#E07A5F', '#3D82C4', '#4CAF7A', '#E2B33C', '#9B6BD3', '#E0609A', '#3FB5B0', '#E08A3C', '#9AA85B', '#B06A4A'];
  var DRAFTS = {};                 /* 입력창 임시값 (리렌더에도 유지) */
  var TEL = { strokes: [], color: 0, width: 3, drawing: false, cur: null, bound: false };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function A() { return root.BH_PLUGIN_ADAPTER || null; }
  function has(key) { var a = A(); return !!(a && a.has(key)); }
  function isOver(st, v) { return !!(v && v.over) || !!(st && (st.over || st.phase === 'over')) || !!(v && v.phase === 'over'); }
  function numOrNull(x) { return (typeof x === 'number' && isFinite(x)) ? x : null; }
  function pdot(i) { return '<span class="dot" style="background:' + PC[((i % 10) + 10) % 10] + '"></span>'; }
  function botMark(name, isBot) { return (isBot && String(name || '').indexOf('🤖') < 0) ? ' 🤖' : ''; }
  function textCardsHtml(text) {
    var toks = String(text || '').trim().split(/\s+/).filter(Boolean);
    if (!toks.length) return '';
    return toks.map(function (t) { return '<span class="pv-card' + (/[♥♦]/.test(t) ? ' red' : '') + (t === '??' ? ' back' : '') + '">' + esc(t) + '</span>'; }).join('');
  }
  function stableKey(o) {
    try {
      if (Array.isArray(o)) return '[' + o.map(stableKey).join(',') + ']';
      if (o && typeof o === 'object') {
        var ks = Object.keys(o).sort();
        return '{' + ks.map(function (k) { return JSON.stringify(k) + ':' + stableKey(o[k]); }).join(',') + '}';
      }
      return JSON.stringify(o);
    } catch (e) { return String(o); }
  }

  /* ---------------- 카드/토큰 표기 ---------------- */
  var SUIT_CH = { S: '♠', H: '♥', D: '♦', C: '♣' };
  var RANK_CH = { '1': 'A', '11': 'J', '12': 'Q', '13': 'K' };
  var G11_RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
  var G11_SUITS = ['♠', '♥', '♦', '♣'];
  var CARD_INT_GAMES = { hearts: 1, spades: 1, ginrummy: 1, rummy: 1, canasta: 1 };

  function fmtToken(gk, t) {
    if (t == null) return '?';
    if (typeof t === 'number') {
      if (CARD_INT_GAMES[gk] && t >= 0 && t < 52) return G11_RANKS[t >> 2] + G11_SUITS[t & 3];
      return String(t);
    }
    var s = String(t);
    if (s === '??') return '🂠';
    if (/^[SHDC](?:[1-9]|1[0-3])$/.test(s)) {
      var ch = s.charAt(0), rk = s.slice(1);
      return (SUIT_CH[ch] || '?') + (RANK_CH[rk] || rk);
    }
    return s;
  }
  function isRedToken(gk, t) {
    var s = (typeof t === 'number') ? fmtToken(gk, t) : String(t);
    if (/^[HD]/.test(s)) return true;
    return /[♥♦]/.test(s);
  }
  function cardsHtml(gk, list, maxShow) {
    if (!Array.isArray(list) || !list.length) return '<span class="pv-none">없음</span>';
    maxShow = maxShow || 30;
    var shown = list.slice(0, maxShow);
    return shown.map(function (t) {
      return '<span class="pv-card' + (isRedToken(gk, t) ? ' red' : '') + '">' + esc(fmtToken(gk, t)) + '</span>';
    }).join('') + (list.length > maxShow ? '<span class="pv-none"> +' + (list.length - maxShow) + '</span>' : '');
  }

  /* ---------------- 상태 읽기 도우미 ---------------- */
  function vvOf(v, ps) { return (v && v.view) || ps || {}; }
  function activeSeatOf(st, v) {
    var vv = vvOf(v, null);
    var cands = [st && st.turn, st && st.turnSeat, st && st.actor, st && st.currentGuesser, st && st.bidSeat, v && v.turn, v && v.turnSeat, vv.turn, vv.turnSeat, vv.bidSeat];
    for (var i = 0; i < cands.length; i++) if (typeof cands[i] === 'number' && cands[i] >= 0) return cands[i];
    return -1;
  }
  function phaseLabel(p) {
    var M = {
      bet: '베팅', draw: '드로우', play: '플레이', hint: '힌트', clue: '힌트', vote: '투표', reveal: '공개', dome: '…',
      roundEnd: '라운드 종료', handEnd: '핸드 종료', over: '게임 종료', auction: '경매', turn: '턴', night: '밤',
      day: '낮', draft: '드래프트', pick: '선택', place: '배치', action: '행동', choose: '선택', roll: '굴림',
      bid: '비드', pass: '패스', init: '초기화', setupSettle: '초기 정착지', build: '건설', plant1: '첫 콩 심기',
      plant2: '두 번째 콩', give: '선물/거래', trading: '거래', discard: '버리기', steal: '도둑', rob: '도둑',
      robbers: '도둑', setup: '세팅', play1: '플레이', guess: '추측', drawing: '그리기', answer: '정답'
    };
    return M[p] || String(p || '');
  }
  function playerStatsHtml(p) {
    if (!p || typeof p !== 'object') return '';
    var LABEL = {
      score: '점수', scores: '점수', chips: '칩', coins: '코인', hp: 'HP', maxHp: '최대HP', total: '총점',
      penalty: '벌점', penalties: '벌점', tr: 'TR', mc: 'MC', cash: '현금', points: '포인트', vp: 'VP',
      tricks: '트릭', bids: '비드', votes: '득표', hit: '적중', health: '체력', mindbugs: '마인드버그',
      fieldCount: '밭', handCount: '손패', tilesCount: '타일', trains: '기차', ticketCount: '티켓', offerCount: '제안',
      roundWins: '라운드승', placed: '배치', meeples: '미플', spent: '지출', score: '점수', staked: '베팅액',
      deckCount: '덱', placed: '놓음', power: '전력', tokens: '토큰', roadsLeft: '도로', settlesLeft: '정착지', citiesLeft: '도시'
    };
    var out = [], n = 0;
    for (var k in p) {
      if (!Object.prototype.hasOwnProperty.call(p, k) || n >= 6) continue;
      if (k === 'score' || k === 'coins' || k === 'chips' || k === 'hp' || k === 'health' || k === 'points' || k === 'vp' || k === 'trace' || k === 'tr' && typeof p[k] === 'number') { /* keep */ }
      var val = p[k];
      if (typeof val !== 'number' && typeof val !== 'string' && typeof val !== 'boolean') continue;
      if (typeof val === 'string' && val.length > 18) continue;
      if (k === 'name' || k === 'bot' || k === 'isBot' || k === 'isMe' || k === 'seat' || k === 'status' || k === 'color' || k === 'role' || k === 'uid') continue;
      if (LABEL[k] || k === 'coins' || k === 'gold') {
        out.push('<span class="pv-stat">' + esc(LABEL[k] || k) + ' <b>' + esc(val) + '</b></span>');
        n++;
      }
    }
    return out.join('');
  }
  function playersHtml(room, v, vv, st, overridePlayers) {
    var list = overridePlayers || (Array.isArray(vv.players) ? vv.players : (Array.isArray(v.seats) ? v.seats : null));
    if (Array.isArray(list) && list.length) {
      var active = activeSeatOf(st, v);
      return '<div class="pv-players">' + list.map(function (p, i) {
        if (!p || typeof p !== 'object') return '';
        var bot = !!(p.bot || p.isBot || (room.seatBots && room.seatBots[i]));
        var me = (root.App && App.me && room.players && room.players[i] && room.players[i].id === App.me.id) || p.isMe;
        return '<div class="pv-player' + (me ? ' me' : '') + (i === active ? ' turn' : '') + '">' +
          '<div class="pv-pname">' + pdot(i) + esc(p.name || (room.seatNames && room.seatNames[i]) || ('P' + (i + 1))) + botMark(p.name, bot) + (me ? ' <b>(나)</b>' : '') + '</div>' +
          '<div class="pv-pstats">' + playerStatsHtml(p) + '</div></div>';
      }).join('') + '</div>';
    }
    /* v.names + v.scores 형태(games11 등) */
    if (Array.isArray(v.names)) {
      var names = v.names, active2 = activeSeatOf(st, v);
      var stats = [];
      if (Array.isArray(v.scores)) stats.push({ k: '점수', a: v.scores });
      if (Array.isArray(v.tricks)) stats.push({ k: '트릭', a: v.tricks });
      if (Array.isArray(v.bids)) stats.push({ k: '비드', a: v.bids });
      return '<div class="pv-players">' + names.map(function (nm, i) {
        var bot2 = !!(v.isBot && v.isBot[i]);
        var me2 = (i === (v.viewer != null ? v.viewer : -1));
        return '<div class="pv-player' + (me2 ? ' me' : '') + (i === active2 ? ' turn' : '') + '">' +
          '<div class="pv-pname">' + pdot(i) + esc(nm) + botMark(nm, bot2) + (me2 ? ' <b>(나)</b>' : '') + '</div>' +
          '<div class="pv-pstats">' + stats.map(function (s) {
            return (s.a[i] != null && s.a[i] !== -1) ? '<span class="pv-stat">' + s.k + ' <b>' + esc(s.a[i]) + '</b></span>' : '';
          }).join('') + '</div></div>';
      }).join('') + '</div>';
    }
    /* room.seatNames 폴백 */
    if (room.seatNames && room.seatNames.length) {
      return '<div class="pv-players">' + room.seatNames.map(function (nm, i) {
        return '<div class="pv-player' + (i === activeSeatOf(st, v) ? ' turn' : '') + '"><div class="pv-pname">' + pdot(i) + esc(nm) + (room.seatBots && room.seatBots[i] ? ' 🤖' : '') + '</div></div>';
      }).join('') + '</div>';
    }
    return '';
  }

  /* ---------------- 결과 표시 ---------------- */
  function nameAt(room, st, i) {
    if (room && room.seatNames && room.seatNames[i]) return room.seatNames[i];
    if (st && Array.isArray(st.names) && st.names[i]) return st.names[i];
    if (st && Array.isArray(st.players) && st.players[i] && st.players[i].name) return st.players[i].name;
    return '플레이어' + (i + 1);
  }
  function resultHtml(room, st, v, vv) {
    var text = '';
    var w = null;
    if (st) {
      if (typeof st.winner === 'number' && st.winner >= 0) w = st.winner;
      else if (typeof st.winnerSeat === 'number' && st.winnerSeat >= 0) w = st.winnerSeat;
    }
    var tied = (st && Array.isArray(st.tied)) ? st.tied : [];
    var wt = (st && typeof st.winnerTeam === 'string' && st.winnerTeam) || (v && v.winnerTeam) || '';
    if (w != null) {
      text = '🏆 ' + esc(nameAt(room, st, w)) + ' 승리!';
    } else if (tied.length > 1) {
      text = '🤝 공동 우승: ' + tied.map(function (i) { return esc(nameAt(room, st, i)); }).join(', ');
    } else if (wt) {
      var TEAM_KO = { red: '빨강 팀', blue: '파랑 팀', good: '선(善) 팀', evil: '악(惡) 팀', village: '마을 팀', spy: '스파이', agents: '요원 팀', traitor: '배신자' };
      text = '🏆 ' + esc(TEAM_KO[wt] || wt) + ' 승리!';
    } else if (v && v.overMsg) {
      text = esc(v.overMsg);
    } else {
      text = '🏁 게임 종료!';
    }
    var scores = (st && (st.finalScores || st.scores)) || (vv && (vv.finalScores || vv.scores));
    if (Array.isArray(scores) && scores.length && scores.every(function (x) { return typeof x === 'number'; })) {
      text += ' <span class="pv-res-scores">' + scores.map(function (sc, i) { return esc(nameAt(room, st, i)) + ' ' + esc(sc); }).join(' · ') + '</span>';
    }
    return '<div class="pv-result"><div class="pv-res-main">' + text + '</div></div>';
  }

  /* ---------------- 특수: 포커 · 바둑이 ---------------- */
  function pvPoker(room, st, v, seat, over) {
    var gk = st && st.game || v.key;
    var h = '';
    h += '<div class="pv-meta-row">' +
      '<span class="pv-chip">핸드 ' + esc(v.handNo) + '/' + esc(v.maxHands) + '</span>' +
      '<span class="pv-chip">스트리트 ' + esc(v.street) + '/' + esc(v.totalStreets) + '</span>' +
      '<span class="pv-chip">💰 팟 <b>' + esc(v.pot != null ? v.pot : '-') + '</b></span>' +
      (v.currentBet != null ? '<span class="pv-chip">현재 베팅 ' + esc(v.currentBet) + '</span>' : '') +
      (v.toCall ? '<span class="pv-chip">콜 필요 ' + esc(v.toCall) + '</span>' : '') +
      (v.raises != null ? '<span class="pv-chip">레이즈 ' + esc(v.raises) + '/' + esc(v.maxRaises) + '</span>' : '') +
      '</div>';
    if (v.dealer != null && v.dealer >= 0) h += '<p class="small-note">딜러: ' + esc(nameAt(room, st, v.dealer)) + '</p>';
    h += '<div class="pv-seats">' + (v.seats || []).map(function (s) {
      var isTurn = v.turn === s.seat;
      var cards = s.cardsText ? esc(s.cardsText) : '';
      var backs = s.hiddenCount ? ('<span class="pv-card back">🂠</span>').repeat(Math.min(5, Math.max(0, Number(s.hiddenCount) || 0))) + (s.hiddenCount > 5 ? ' ×' + esc(s.hiddenCount) : '') : '';
      return '<div class="pv-seat' + (s.isMe ? ' me' : '') + (isTurn ? ' turn' : '') + (s.folded ? ' dim' : '') + '">' +
        '<div class="pv-seat-head">' + pdot(s.seat) + esc(s.name) + botMark(s.name, s.isBot) + '<span class="pv-seat-status">' + esc(s.status || '') + '</span></div>' +
        '<div class="pv-seat-cards">' + (s.isMe ? (textCardsHtml(s.cardsText) || cardsHtml(gk, s.cards)) : (cards ? textCardsHtml(cards) : '') + backs) + '</div>' +
        '<div class="pv-pstats"><span class="pv-stat">칩 <b>' + esc(s.chips) + '</b></span><span class="pv-stat">베팅 <b>' + esc(s.bet) + '</b></span></div>' +
        '</div>';
    }).join('') + '</div>';
    if (v.my) {
      h += '<div class="pv-panel"><div class="pv-ph">🖐 내 패</div><div class="pv-hand">' + (textCardsHtml(v.my.cardsText) || cardsHtml(gk, v.my.cards)) + '</div>' +
        (v.my.eval ? '<p class="small-note">족보: <b>' + esc(v.my.eval.name) + '</b></p>' : '') + '</div>';
    }
    if (v.lastResult) {
      h += '<p class="small-note">지난 핸드 결과: ' + esc(typeof v.lastResult === 'string' ? v.lastResult : (v.lastResult.msg || JSON.stringify(v.lastResult).slice(0, 120))) + '</p>';
    }
    if (Array.isArray(v.log) && v.log.length) h += '<div class="pv-log">' + v.log.slice(-5).map(function (l) { return '<div>' + esc(l) + '</div>'; }).join('') + '</div>';
    return h;
  }

  /* ---------------- 특수: 블랙잭 ---------------- */
  function pvBlackjack(room, st, v, seat) {
    var h = '<div class="pv-meta-row">' +
      '<span class="pv-chip">라운드 ' + esc(v.roundNo) + '/' + esc(v.maxRounds) + '</span>' +
      '<span class="pv-chip">베팅 ' + esc(v.minBet) + '~' + esc(v.maxBet) + '</span>' +
      '<span class="pv-chip">🃏 슈 ' + esc(v.shoeLeft != null ? v.shoeLeft : '-') + '</span></div>';
    var d = v.dealer || {};
    h += '<div class="pv-panel"><div class="pv-ph">🎩 딜러</div><div class="pv-hand">' +
      (d.cardsText ? '<span class="pv-card">' + esc(d.cardsText) + '</span>' : '') +
      (d.hiddenCount ? '<span class="pv-card back">🂠</span>'.repeat(Math.min(8, Math.max(0, Number(d.hiddenCount) || 0))) : '') +
      (d.total >= 0 ? '<span class="pv-chip">합계 ' + esc(d.total) + '</span>' : (d.upText ? '<span class="pv-chip">오픈 ' + esc(d.upText) + '</span>' : '')) +
      '</div></div>';
    h += '<div class="pv-seats">' + (v.seats || []).map(function (s) {
      var hands = (s.hands || []).map(function (hd) {
        return '<div class="pv-hand">' + cardsHtml('blackjack', (hd.cardsText || '').split(' ').filter(Boolean)) +
          '<span class="pv-chip">' + esc(hd.total) + (hd.bust ? ' 💥' : (hd.natural ? ' 🎉' : '')) + '</span></div>';
      }).join('');
      return '<div class="pv-seat' + (s.isMe ? ' me' : '') + (v.turn === s.seat ? ' turn' : '') + '">' +
        '<div class="pv-seat-head">' + pdot(s.seat) + esc(s.name) + botMark(s.name, s.isBot) + '<span class="pv-seat-status">' + esc(s.status || '') + '</span></div>' +
        (hands || '<div class="pv-pstats"><span class="pv-stat">칩 <b>' + esc(s.chips) + '</b></span></div>') +
        '<div class="pv-pstats"><span class="pv-stat">칩 <b>' + esc(s.chips) + '</b></span></div></div>';
    }).join('') + '</div>';
    if (v.roundResult) h += '<p class="small-note">라운드 결과: ' + esc(typeof v.roundResult === 'string' ? v.roundResult : (v.roundResult.msg || JSON.stringify(v.roundResult).slice(0, 140))) + '</p>';
    if (Array.isArray(v.log) && v.log.length) h += '<div class="pv-log">' + v.log.slice(-5).map(function (l) { return '<div>' + esc(l) + '</div>'; }).join('') + '</div>';
    return h;
  }

  /* ---------------- 특수: 바카라 ---------------- */
  function pvBaccarat(room, st, v, seat) {
    var h = '<div class="pv-meta-row">' +
      '<span class="pv-chip">라운드 ' + esc(v.roundNo) + '/' + esc(v.maxRounds) + '</span>' +
      '<span class="pv-chip">최소 베팅 ' + esc(v.minBet) + '</span>' +
      '<span class="pv-chip">🃏 슈 ' + esc(v.shoeLeft != null ? v.shoeLeft : '-') + '</span></div>';
    if (v.table) {
      h += '<div class="pv-panel"><div class="pv-ph">🎴 결과 테이블</div><div class="pv-hand">' +
        (v.table.player ? '<span class="pv-chip">플레이어 ' + esc(v.table.player.total) + '</span>' : '') +
        (v.table.banker ? '<span class="pv-chip">뱅커 ' + esc(v.table.banker.total) + '</span>' : '') +
        (v.table.result ? '<span class="pv-chip">결과 ' + esc(v.table.result) + '</span>' : '') +
        '</div></div>';
    }
    h += '<div class="pv-seats">' + (v.seats || []).map(function (s) {
      var b = s.bets || {};
      var bs = 'P ' + (b.p || 0) + ' · B ' + (b.b || 0) + ' · T ' + (b.t || 0);
      return '<div class="pv-seat' + (s.isMe ? ' me' : '') + (v.turn === s.seat ? ' turn' : '') + '">' +
        '<div class="pv-seat-head">' + pdot(s.seat) + esc(s.name) + botMark(s.name, s.isBot) + '<span class="pv-seat-status">' + esc(s.status || '') + '</span></div>' +
        '<div class="pv-pstats"><span class="pv-stat">칩 <b>' + esc(s.chips) + '</b></span><span class="pv-stat">베팅 <b>' + esc(bs) + '</b></span></div>' +
        (s.payout != null ? '<div class="pv-pstats"><span class="pv-stat">배당 <b>' + esc(s.payout) + '</b></span></div>' : '') +
        '</div>';
    }).join('') + '</div>';
    if (v.roundResult) h += '<p class="small-note">라운드 결과: ' + esc(typeof v.roundResult === 'string' ? v.roundResult : (v.roundResult.msg || JSON.stringify(v.roundResult).slice(0, 140))) + '</p>';
    return h;
  }

  /* ---------------- 특수: 텔레스트레이션 (<canvas>) ---------------- */
  function telStrokesHtml(strokes) {
    if (!Array.isArray(strokes) || !strokes.length) return '<span class="pv-none">그림 없음</span>';
    return '<canvas class="pv-canvas pv-telprev" width="400" height="400" data-pv-telprev="1" data-strokes="' + esc(JSON.stringify(strokes)) + '"></canvas>';
  }
  function pvTelestrations(room, st, v, ps, seat, over) {
    var vv = vvOf(v, ps);
    var n = vv.n || (room.seatNames && room.seatNames.length) || 3;
    var h = '';
    h += '<div class="pv-meta-row"><span class="pv-chip">라운드 ' + esc(vv.round) + '/' + esc(vv.chainLen || 3) + '</span>' +
      '<span class="pv-chip">차례: ' + esc(nameAt(room, st, vv.turn)) + '</span></div>';
    h += playersHtml(room, v, vv, st, vv.players);

    if (over || vv.phase === 'over') return h;

    if (vv.phase === 'play') {
      var round = vv.round || 1;
      var b = (((seat - round) % n) + n) % n;
      var bk = vv.books && vv.books[b];
      var pages = (bk && bk.pages) || [];
      var front = pages[pages.length - 1] || {};
      var frontHtml = '';
      if (front.t === 0) frontHtml = '<div class="pv-tel-front">📝 제시어: <b>' + esc(front.w) + '</b></div>';
      else if (front.t === 2) frontHtml = '<div class="pv-tel-front">🗣 앞사람 추측: <b>' + esc(front.w) + '</b></div>';
      else if (front.t === 1) frontHtml = '<div class="pv-tel-front">🖼 앞사람 그림:</div>' + telStrokesHtml(front.st);
      else frontHtml = '<div class="pv-tel-front">스케치북 ' + (b + 1) + '번</div>';
      h += '<div class="pv-panel"><div class="pv-ph">📓 내가 이어받은 스케치북 #' + (b + 1) + '</div>' + frontHtml;
      if (vv.turn === seat) {
        if (round % 2 === 1) {
          /* 홀수 라운드: 그림 그리기 */
          h += '<div class="pv-tel-draw"><div class="pv-tel-tools">' +
            '<span class="small-note">아래 캔버스에 손가락/마우스로 그리세요</span>' +
            '<button type="button" class="btn sm" data-act="pv" data-pv-kind="tel-clear">🧹 지우기</button>' +
            '<button type="button" class="btn amber sm" data-act="pv" data-pv-kind="tel-draw">🎨 그림 제출</button></div>' +
            '<canvas class="pv-canvas pv-teldraw" width="400" height="400" data-pv-canvas="tel"></canvas></div>';
        } else {
          /* 짝수 라운드: 그림 보고 추측 */
          var dval = DRAFTS.pvTelGuess != null ? DRAFTS.pvTelGuess : '';
          h += '<div class="pv-tel-guess"><input class="input" id="pvTelGuess" data-pv-draft="pvTelGuess" maxlength="20" placeholder="그림을 보고 단어를 적어 주세요" value="' + esc(dval) + '" autocomplete="off">' +
            '<button type="button" class="btn amber" data-act="pv" data-pv-kind="tel-guess">✏️ 단어 제출</button></div>';
        }
      } else {
        h += '<p class="small-note">⏳ ' + esc(nameAt(room, st, vv.turn)) + ' 님 차례를 기다리는 중…</p>';
      }
      h += '</div>';
      return h;
    }

    if (vv.phase === 'reveal') {
      h += '<div class="pv-panel"><div class="pv-ph">📚 공개된 스케치북</div><div class="pv-books">';
      for (var i = 0; i < n; i++) {
        var bk2 = (vv.books && vv.books[i]) || { pages: [] };
        var pg = bk2.pages || [];
        var orig = '', lastW = '';
        for (var j = 0; j < pg.length; j++) { if (pg[j].t === 0) orig = pg[j].w || ''; if (pg[j].t === 2) lastW = pg[j].w || ''; }
        h += '<div class="pv-book"><div class="pv-pname">' + pdot(i) + esc(nameAt(room, st, i)) + '의 책 #' + (i + 1) + '</div>' +
          '<div class="pv-book-chain">' + esc(orig || '?') + ' → <b>' + esc(lastW || '?') + '</b>' + (orig && lastW && orig.replace(/\s+/g, '').toLowerCase() === lastW.replace(/\s+/g, '').toLowerCase() ? ' 🎯' : '') + '</div></div>';
      }
      h += '</div>';
      if (vv.turn === seat) {
        h += '<p class="small-note">가장 웃긴 변질(😂) 또는 제시어 적중(🎯)에 투표하세요.</p><div class="pv-act-row wrap">';
        for (var b2 = 0; b2 < n; b2++) {
          if (b2 === seat || !vv.books || !vv.books[b2]) continue;
          var pages2 = (vv.books[b2].pages || []);
          var orig2 = '', last2 = '';
          for (var q = 0; q < pages2.length; q++) { if (pages2[q].t === 0) orig2 = pages2[q].w || ''; if (pages2[q].t === 2) last2 = pages2[q].w || ''; }
          var isHit = !!(orig2 && last2 && orig2.replace(/\s+/g, '').toLowerCase() === last2.replace(/\s+/g, '').toLowerCase());
          h += '<button type="button" class="btn sm" data-act="pv" data-pv-kind="tel-vote" data-pv-book="' + b2 + '" data-pv-vote="funny">😂 책#' + (b2 + 1) + ' 웃김</button>';
          if (isHit) h += '<button type="button" class="btn sm" data-act="pv" data-pv-kind="tel-vote" data-pv-book="' + b2 + '" data-pv-vote="hit">🎯 책#' + (b2 + 1) + ' 적중</button>';
        }
        h += '</div>';
      } else {
        h += '<p class="small-note">⏳ ' + esc(nameAt(room, st, vv.turn)) + ' 님 투표를 기다리는 중…</p>';
      }
      h += '</div>';
      return h;
    }
    return h;
  }

  /* ---------------- 범용 스마트 뷰 ---------------- */
  var SKIP_KV = { v: 1, key: 1, game: 1, gameMode: 1, seq: 1, lastEvent: 1, viewer: 1, phase: 1, over: 1, winner: 1, tied: 1, names: 1, isBot: 1, players: 1, log: 1, hands: 1, hand: 1, deck: 1, deckCount: 1, words: 1, colors: 1, revealed: 1, teams: 1, grid: 1, board: 1, n: 1, topicIdx: 1, secretIdx: 1, chameleon: 1, startSeat: 1, maxTurns: 1, secretCard: 1, nextUid: 1, _: 1, viewed: 1, warned: 1, botSkill: 1 };
  var KV_LABEL = {
    round: '라운드', maxRounds: '최대 라운드', handNo: '핸드', trickNo: '트릭', turn: '차례', turnSeat: '차례', roundNo: '라운드',
    target: '목표점', targetScore: '목표점', gen: '세대', oxygen: '산소', tempC: '온도', oceans: '해양', robber: '도둑',
    remaining: '남은 카드', turnCount: '턴 수', maxTurns: '턴 제한', cubesLeft: '큐브', passed: '패스', endTrigger: '종료 트리거',
    drew: '뽑은 카드', countdown: '카운트다운', level: '레벨', lives: '목숨', shuriken: '수리검', actionDone: '행동 완료'
  };
  function kvSummaryHtml(gk, vv) {
    if (!vv || typeof vv !== 'object') return '';
    var out = [], n = 0;
    for (var k in vv) {
      if (!Object.prototype.hasOwnProperty.call(vv, k) || SKIP_KV[k] || n >= 10) continue;
      var val = vv[k];
      if (val == null) continue;
      if (typeof val === 'object') continue;
      if (typeof val === 'string' && (val.length > 24 || val === '' )) continue;
      if (typeof val === 'number' || typeof val === 'boolean' || typeof val === 'string') {
        if (typeof val === 'boolean' && !val) continue;
        out.push('<span class="pv-chip">' + esc(KV_LABEL[k] || k) + ' <b>' + esc(typeof val === 'boolean' ? '✓' : val) + '</b></span>');
        n++;
      }
    }
    return out.length ? '<div class="pv-meta-row">' + out.join('') + '</div>' : '';
  }
  function findHand(v, vv, seat) {
    if (Array.isArray(v.hand) && v.hand.length) return { cards: v.hand, from: 'top.hand' };
    if (Array.isArray(vv.myHand) && vv.myHand.length) return { cards: vv.myHand, from: 'myHand' };
    if (Array.isArray(vv.hand) && vv.hand.length) return { cards: vv.hand, from: 'hand' };
    if (Array.isArray(vv.hands)) {
      var hs = vv.hands[seat];
      if (Array.isArray(hs) && hs.length) return { cards: hs, from: 'hands[seat]' };
    }
    if (Array.isArray(vv.players) && vv.players[seat] && Array.isArray(vv.players[seat].hand) && vv.players[seat].hand.length) return { cards: vv.players[seat].hand, from: 'players[seat].hand' };
    if (Array.isArray(vv.words)) return null;
    return null;
  }
  function boardHtml(gk, vv) {
    if (!vv) return '';
    var h = '';
    /* 2D 정사각/직사각 숫자 보드 (예: blokus size+board) */
    if (Array.isArray(vv.board) && typeof vv.size === 'number' && vv.board.length === vv.size * vv.size && vv.size <= 20) {
      var sz = vv.size, cells = '';
      for (var i = 0; i < vv.board.length; i++) {
        var v = vv.board[i];
        var cls = (v == null || v === 0 || v === -1 || v === false) ? 'e' : ('p' + (Math.abs(Number(v)) % 10));
        cells += '<span class="pv-cell ' + cls + '">' + (v ? '' : '') + '</span>';
      }
      h += '<div class="pv-grid" style="grid-template-columns:repeat(' + esc(sz) + ',minmax(0,1fr))">' + cells + '</div>';
      return h;
    }
    /* 코드네임 단어판 */
    if (Array.isArray(vv.words) && vv.words.length && (typeof vv.grid === 'number' || Array.isArray(vv.colors))) {
      var cols = typeof vv.grid === 'number' ? vv.grid : Math.ceil(Math.sqrt(vv.words.length));
      var wc = '';
      for (var w = 0; w < vv.words.length; w++) {
        var color = (Array.isArray(vv.colors) && vv.colors[w]) || 'neutral';
        var rev = !!(Array.isArray(vv.revealed) && vv.revealed[w]);
        wc += '<span class="pv-word c-' + esc(color) + (rev ? ' rev' : '') + '">' + esc(vv.words[w]) + '</span>';
      }
      h += '<div class="pv-grid pv-wordgrid" style="grid-template-columns:repeat(' + esc(cols) + ',minmax(0,1fr))">' + wc + '</div>';
    }
    /* 카멜레온 주제 표 */
    if (Array.isArray(vv.grid) && vv.grid.length && typeof vv.grid[0] === 'string') {
      var gc = '';
      for (var g = 0; g < vv.grid.length; g++) {
        gc += '<span class="pv-word' + (vv.secretIdx === g ? ' c-red' : '') + '">' + esc(vv.grid[g]) + '</span>';
      }
      h += '<div class="pv-panel"><div class="pv-ph">🗺 주제: ' + esc(vv.topicTitle || '') + (vv.secretWord ? ' · 제시어 <b>' + esc(vv.secretWord) + '</b>' : '') + '</div>' +
        '<div class="pv-grid pv-wordgrid" style="grid-template-columns:repeat(4,minmax(0,1fr))">' + gc + '</div></div>';
    }
    /* 아줄 공장 */
    if (Array.isArray(vv.factories) && vv.factories.length && Array.isArray(vv.factories[0])) {
      var COLORS = ['#3D82C4', '#E2B33C', '#E07A5F', '#333', '#f5f5f5'];
      var fc = '<div class="pv-factories">';
      for (var f = 0; f < vv.factories.length; f++) {
        fc += '<div class="pv-factory">';
        for (var c = 0; c < vv.factories[f].length; c++) {
          var cnt = vv.factories[f][c] || 0;
          for (var z = 0; z < Math.min(4, cnt); z++) fc += '<span class="pv-tile" style="background:' + COLORS[c % 5] + '"></span>';
          if (cnt > 4) fc += '<span class="pv-none">+' + (cnt - 4) + '</span>';
        }
        fc += '</div>';
      }
      fc += '</div>';
      if (Array.isArray(vv.center) && vv.center.length) fc += '<p class="small-note">중앙: ' + vv.center.map(function (x, ix) { return esc(x == null ? '' : x); }).join(' ') + '</p>';
      h += '<div class="pv-panel"><div class="pv-ph">🏭 공장 디스크</div>' + fc + '</div>';
    }
    /* 카탄 지형 */
    if (vv.board && Array.isArray(vv.board.terrain) && Array.isArray(vv.board.numbers)) {
      var T = ['🌲', '🌾', '🐑', '🧱', '⛰️', '🏜️'];
      var tc = '<div class="pv-hexes">';
      for (var t = 0; t < vv.board.terrain.length; t++) {
        var tv = vv.board.terrain[t];
        tc += '<span class="pv-hex">' + ((typeof tv === 'number' && T[tv]) || '?') + ' <b>' + esc(vv.board.numbers[t] || '') + '</b></span>';
      }
      tc += '</div>';
      h += '<div class="pv-panel"><div class="pv-ph">🏝 섬 지형</div>' + tc + '</div>';
    }
    /* 현재 트릭(카드 놀이) */
    if (Array.isArray(vv.trick) && vv.trick.length) {
      h += '<div class="pv-panel"><div class="pv-ph">🎯 이번 트릭</div><div class="pv-hand">' + vv.trick.map(function (c) {
        if (c && typeof c === 'object') return '<span class="pv-card">' + esc(fmtToken(gk, c.card != null ? c.card : c.c)) + '</span>';
        return '<span class="pv-card">' + esc(fmtToken(gk, c)) + '</span>';
      }).join('') + '</div></div>';
    }
    if (Array.isArray(vv.discard) && vv.discard.length) {
      var top = vv.discard[vv.discard.length - 1];
      h += '<p class="small-note">🃏 버림 더미 맨 위: <b>' + esc(fmtToken(gk, (top && typeof top === 'object') ? (top.card != null ? top.card : top.c) : top)) + '</b> (' + vv.discard.length + '장)</p>';
    }
    if (Array.isArray(vv.faceUp) && vv.faceUp.length && gk === 'tickettoride') {
      h += '<p class="small-note">🚂 공개 카드: ' + vv.faceUp.map(function (c, i) { return '<span class="pv-card">' + esc(c) + '</span>'; }).join('') + '</p>';
    }
    if (Array.isArray(vv.myMelds) && vv.myMelds.length) {
      h += '<p class="small-note">내 멜드: ' + vv.myMelds.map(function (m) { return '<span class="pv-meld">' + cardsHtml(gk, m) + '</span>'; }).join(' ') + '</p>';
    }
    if (Array.isArray(vv.melds) && vv.melds.length) {
      h += '<div class="pv-panel"><div class="pv-ph">테이블 멜드</div><div class="pv-hand">' + vv.melds.slice(0, 8).map(function (m) {
        var cs = Array.isArray(m) ? m : (m && (m.cards || m.c)) || [];
        return '<span class="pv-meld">' + cardsHtml(gk, cs, 8) + '</span>';
      }).join('') + '</div></div>';
    }
    return h;
  }

  function pvGeneric(room, st, v, ps, seat, over) {
    var vv = vvOf(v, ps);
    var gk = v.key || room.gameKey;
    var h = '';
    if (v.message) h += '<div class="pv-msg">' + esc(v.message) + '</div>';
    if (v.viewText) h += '<div class="pv-msg">' + esc(v.viewText) + '</div>';
    if (v.status && typeof v.status === 'string' && v.status !== v.message) h += '<div class="pv-msg">' + esc(v.status) + '</div>';
    if (Array.isArray(v.lines) && v.lines.length) {
      h += '<div class="pv-lines">' + v.lines.slice(0, 8).map(function (l) { return '<div>' + esc(l) + '</div>'; }).join('') + '</div>';
    }
    h += kvSummaryHtml(gk, vv);
    h += playersHtml(room, v, vv, st);
    var hand = findHand(v, vv, seat);
    if (hand) {
      h += '<div class="pv-panel"><div class="pv-ph">🖐 내 손패 (' + hand.cards.length + '장)</div><div class="pv-hand">' + cardsHtml(gk, hand.cards) + '</div></div>';
    }
    h += boardHtml(gk, vv);
    /* 공통 로그 */
    var log = (Array.isArray(vv.log) && vv.log.length) ? vv.log : (Array.isArray(v.log) ? v.log : null);
    if (log && log.length) {
      h += '<div class="pv-log">' + log.slice(-5).map(function (l) { return '<div>' + esc(typeof l === 'string' ? l : JSON.stringify(l).slice(0, 120)) + '</div>'; }).join('') + '</div>';
    }
    return h;
  }

  /* ---------------- 액션 버튼 ---------------- */
  var TYPE_LABEL = {
    draw: '카드 뽑기', play: '내기', discard: '버리기', pass: '패스', bid: '비드', choose: '선택', pick: '고르기',
    endTurn: '턴 넘기기', stop: '멈추기',
    place: '놓기', move: '이동', roll: '주사위 굴리기', take: '가져오기', activate: '활성화', push: '밀기', deal: '나누기',
    plantFirst: '첫 콩 심기', plant2: '콩 심기', harvest: '수확', endAction: '행동 종료', cut: '전선 자르기', summon: '소환',
    attack: '공격', hint: '힌트 내기', clue: '힌트', clues: '암호 제시', next: '다음', nextRound: '다음 라운드', vote: '투표',
    ask: '탐색 질문', setupSettle: '초기 정착지', setupRoad: '초기 도로', keep: '티켓 고르기', draft: '카드 고르기',
    skip: '건너뛰기', swap: '바꾸기', peek: '보기', bet: '베팅', fold: '폴드', check: '체크', call: '콜', raise: '레이즈',
    allin: '올인', hit: '히트', stand: '스탠드', double: '더블다운', split: '스플릿', insurance: '보험', guess: '추측 제출',
    answer: '정답 제출', nominate: '지명', vote: '투표', accuse: '지목', night: '밤 행동', day: '낮 행동', build: '건설',
    trade: '교환', offer: '제안', accept: '수락', reject: '거절', gift: '선물', buy: '구매', sell: '판매', actions: '행동',
    select: '선택', target: '대상 선택', use: '사용', cut: '전선 자르기', give: '주기', assign: '배정', execute: '실행'
  };
  function actionLabel(gk, a) {
    if (!a || typeof a !== 'object') return String(a);
    var t = a.type || a.act || '행동';
    var parts = [];
    if (a.card != null) parts.push(fmtToken(gk, a.card));
    if (Array.isArray(a.cards) && a.cards.length) parts.push(a.cards.map(function (c) { return fmtToken(gk, c); }).join(' '));
    if (Array.isArray(a.cells)) parts.push(a.cells.length + '칸');
    if (a.to != null && typeof a.to !== 'object') parts.push('→ ' + a.to);
    if (a.target != null) parts.push('대상 ' + a.target);
    if (a.book != null) parts.push('책#' + (a.book + 1));
    if (a.idx != null) parts.push('#' + a.idx);
    if (a.handIdx != null) parts.push('패#' + a.handIdx);
    if (a.cardIdx != null) parts.push('카드#' + a.cardIdx);
    if (a.amount != null) parts.push(a.amount);
    if (a.bid != null) parts.push('비드 ' + a.bid);
    if (a.hi != null) parts.push('위치 ' + a.hi);
    if (a.gap != null) parts.push('간격 ' + a.gap);
    if (a.text) parts.push('“' + String(a.text).slice(0, 16) + '”');
    if (a.word) parts.push('“' + String(a.word).slice(0, 16) + '”');
    if (a.clue) parts.push('“' + String(a.clue).slice(0, 16) + '”');
    if (Array.isArray(a.clues)) parts.push(a.clues.join(', ').slice(0, 24));
    if (a.main) parts.push(a.main);
    if (a.picks) parts.push(a.picks.join(','));
    if (a.dir) parts.push(a.dir);
    if (a.habit) parts.push(a.habit);
    if (a.piece != null) parts.push('조각 ' + a.piece);
    if (a.tileId != null) parts.push('타일 ' + a.tileId);
    if (a.tile != null) parts.push('타일 ' + a.tile);
    if (a.rot != null) parts.push('회전 ' + a.rot);
    if (a.r != null && a.c != null) parts.push('(' + a.r + ',' + a.c + ')');
    if (a.c != null && a.r == null) parts.push('c' + a.c);
    if (a.role != null) parts.push('역할 ' + a.role);
    var head = TYPE_LABEL[t] || t;
    return head + (parts.length ? ' · ' + parts.join(' ') : '');
  }
  function editableTextKeys(a) {
    var keys = [];
    if (!a || typeof a !== 'object') return keys;
    ['text', 'word', 'clue', 'guess', 'answer'].forEach(function (k) {
      if (typeof a[k] === 'string') keys.push({ k: k, kind: 'text' });
    });
    if (Array.isArray(a.clues)) keys.push({ k: 'clues', kind: 'list' });
    return keys;
  }
  function draftIdFor(field, idx) { return 'pvD_' + field + '_' + idx; }

  function legalActionsHtml(gk, templates, seat) {
    var h = '<div class="pv-act-row wrap">';
    templates.forEach(function (t, i) {
      if (!t || !t.type) return;
      var label = t.label || (TYPE_LABEL[t.type] || t.type);
      if (t.type === 'raise' && t.minTo != null) {
        var did = 'pvLegalNum_' + i;
        var dv = DRAFTS[did] != null ? DRAFTS[did] : t.minTo;
        h += '<span class="pv-act-group"><input class="input pv-num" type="number" id="' + did + '" data-pv-draft="' + did + '" min="' + esc(t.minTo) + '" max="' + esc(t.maxTo || t.minTo) + '" value="' + esc(dv) + '">' +
          '<button type="button" class="btn sm" data-act="pv" data-pv-kind="legal-raise" data-pv-field="' + did + '" data-pv-min="' + esc(t.minTo) + '" data-pv-max="' + esc(t.maxTo || t.minTo) + '">' + esc(label) + '</button></span>';
      } else if (t.type === 'bet' && t.min != null && t.max != null && t.main == null) {
        var bid = 'pvLegalNum_' + i;
        var bv = DRAFTS[bid] != null ? DRAFTS[bid] : t.min;
        h += '<span class="pv-act-group"><input class="input pv-num" type="number" id="' + bid + '" data-pv-draft="' + bid + '" min="' + esc(t.min) + '" max="' + esc(t.max) + '" step="10" value="' + esc(bv) + '">' +
          '<button type="button" class="btn sm amber" data-act="pv" data-pv-kind="legal-bet" data-pv-field="' + bid + '" data-pv-min="' + esc(t.min) + '" data-pv-max="' + esc(t.max) + '">' + esc(TYPE_LABEL.bet) + '</button></span>';
      } else {
        var act = {};
        for (var k in t) {
          if (!Object.prototype.hasOwnProperty.call(t, k)) continue;
          if (k === 'label' || k === 'min' || k === 'max' || k === 'minTo' || k === 'maxTo') continue;
          act[k] = t[k];
        }
        h += '<button type="button" class="btn sm" data-act="pv" data-pv-kind="submit" data-pv-action="' + esc(JSON.stringify(act)) + '">' + esc(label) + '</button>';
      }
    });
    return h + '</div>';
  }

  function suggestionHtml(gk, suggestions, seat) {
    var h = '';
    suggestions.forEach(function (a, i) {
      if (a && Array.isArray(a.strokes)) return; /* 그림 액션은 텔레스트레이션 전용 캔버스 UI 로 */
      var label = actionLabel(gk, a);
      var tkeys = editableTextKeys(a);
      if (tkeys.length) {
        var inputs = '';
        tkeys.forEach(function (tk) {
          var did = draftIdFor(tk.k, i);
          var raw = tk.kind === 'list' ? (a[tk.k] || []).join(', ') : String(a[tk.k] || '');
          var dv = DRAFTS[did] != null ? DRAFTS[did] : raw;
          inputs += '<input class="input pv-text" id="' + did + '" data-pv-draft="' + did + '" maxlength="40" placeholder="' + esc(tk.k === 'clues' ? '쉼표로 구분해 입력' : '내용 입력') + '" value="' + esc(dv) + '" autocomplete="off">';
        });
        h += '<div class="pv-act-group pv-act-form">' + inputs +
          '<button type="button" class="btn sm amber" data-act="pv" data-pv-kind="form-submit" data-pv-tpl="' + esc(JSON.stringify(a)) + '" data-pv-idx="' + i + '">' + esc(label) + ' 실행</button></div>';
        h += '<div class="pv-act-row wrap"><button type="button" class="btn sm ghost" data-act="pv" data-pv-kind="submit" data-pv-action="' + esc(JSON.stringify(a)) + '">🤖 추천 그대로: ' + esc(label) + '</button></div>';
      } else {
        h += '<div class="pv-act-row wrap"><button type="button" class="btn sm amber" data-act="pv" data-pv-kind="submit" data-pv-action="' + esc(JSON.stringify(a)) + '">▶ ' + esc(label) + '</button></div>';
      }
    });
    return h;
  }

  function pvActions(room, st, v, vv, seat, over) {
    var gk = room.gameKey;
    var host = !!(root.BH_ROOM && root.App && App.me && BH_ROOM.isHost(room, App.me.id));
    if (over) {
      var hh = '<div class="pv-panel pv-actions"><div class="pv-ph">🏁 게임 종료</div>';
      hh += host ? '<div class="pv-act-row wrap"><button type="button" class="btn amber" data-act="again">🔄 같은 세팅으로 한 판 더</button><button type="button" class="btn" data-act="restartAsk">대기실로</button></div>'
        : '<p class="small-note">방장이 다음 판을 시작하길 기다리는 중…</p>';
      return hh + '</div>';
    }
    if (gk === 'telestrations') return ''; /* 전용 UI 에서 처리 */
    var a = A(); if (!a) return '';
    /* 브리지 더미 대행처럼 '내 좌석이 아닌 손패'를 조작해야 하는 차례(plugin.actionSeat)면 안내를 띄운다 */
    var actSeat = (typeof a.actionSeat === 'function') ? a.actionSeat(gk, st, seat) : seat;
    var proxyNote = (actSeat !== seat) ? '<p class="small-note">🤝 더미(파트너) 손패를 대신 내는 차례예요 — 낼 카드를 고르세요.</p>' : '';
    var templates = a.legalTemplates(gk, st, seat);
    var inner = '';
    if (templates && templates.length) {
      inner = proxyNote + legalActionsHtml(gk, templates, seat);
    } else {
      var sug = a.suggestActions(gk, st, seat, 8);
      if (sug && sug.length) inner = suggestionHtml(gk, sug, seat);
    }
    if (!inner) {
      return '<div class="pv-panel pv-actions"><div class="pv-ph">🎮 내 액션</div><p class="small-note">⏳ 지금은 내가 할 액션이 없어요 — 다른 플레이어(봇) 차례를 기다리는 중…</p></div>';
    }
    return '<div class="pv-panel pv-actions"><div class="pv-ph">🎮 내 액션 <span class="small-note">— 버튼을 누르면 바로 실행!</span></div>' + inner + '</div>';
  }

  /* ---------------- 공개: render ----------------
     room.state 에는 가능한 한 projectForPlayer 마스킹 사본이 들어오고(app.js),
     액션 검증·종료 판정에 쓰는 전체 상태(fullState)는 4번째 인자로 따로 받는다.
     4번째 인자가 없으면 예전처럼 room.state 를 그대로 쓴다(하위 호환). */
  function render(room, ps, seat, fullState) {
    var gk = room.gameKey;
    var a = A(); var plug = a && a.get(gk);
    if (!plug) return '<div class="screen-note">이 게임의 화면을 준비 중이에요.</div>';
    var shown = (room && room.state && typeof room.state === 'object') ? room.state : {};   /* 화면용 = 마스킹 사본 */
    var raw = (fullState && typeof fullState === 'object') ? fullState : shown;            /* 액션용 = 전체 상태(렌더에 직접 넣지 않음) */
    var st = raw;
    var v = null;
    try { v = plug.renderView(raw, seat); } catch (e) { v = null; }
    if (!v) v = { key: gk, name: gk, phase: raw && raw.phase, over: isOver(raw, null), viewer: seat, message: '', view: ps };
    var vv = vvOf(v, ps);
    var over = isOver(raw, v) || isOver(shown, v);
    var active = activeSeatOf(raw, v);
    if (active < 0) active = activeSeatOf(shown, v);
    var h = '';
    h += '<div class="pv-wrap">';
    /* 상태 배지 */
    var badgeBits = [];
    if (v.phase && !over) badgeBits.push('<span class="pv-badge">' + esc(phaseLabel(v.phase)) + '</span>');
    if (active >= 0 && !over) badgeBits.push('<span class="pv-badge turn">' + esc(nameAt(room, raw, active)) + ' 차례</span>');
    if (over) badgeBits.push('<span class="pv-badge over">🏁 게임 종료</span>');
    if (badgeBits.length) h += '<div class="pv-badges">' + badgeBits.join('') + '</div>';
    /* 플레이어 표는 각 뷰(범용/특수) 안에서 한 번만 그린다 */
    if (over) h += resultHtml(room, raw, v, vv);
    if (gk === 'sevenpoker' || gk === 'badugi') h += pvPoker(room, raw, v, seat, over);
    else if (gk === 'blackjack') h += pvBlackjack(room, raw, v, seat);
    else if (gk === 'baccarat') h += pvBaccarat(room, raw, v, seat);
    else if (gk === 'telestrations') h += pvTelestrations(room, raw, v, ps, seat, over);
    else h += pvGeneric(room, shown, v, ps, seat, over);
    h += pvActions(room, raw, v, vv, seat, over);
    h += '</div>';
    return h;
  }

  /* ---------------- 입력 임시값 (리렌더 유지) ---------------- */
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('input', function (e) {
      var el = e.target;
      if (!el || !el.getAttribute) return;
      var id = el.getAttribute('data-pv-draft');
      if (id) DRAFTS[id] = el.value;
    });
  }

  /* ---------------- 클릭 처리 ---------------- */
  function readVal(id) {
    var el = document.getElementById(id);
    return el ? el.value : (DRAFTS[id] || '');
  }
  function clearDraftsPref(prefix) {
    for (var k in DRAFTS) if (Object.prototype.hasOwnProperty.call(DRAFTS, k) && k.indexOf(prefix) === 0) delete DRAFTS[k];
  }
  function run(action) {
    if (typeof root.act === 'function') root.act(action);
  }
  function onClick(el) {
    var kind = el.getAttribute('data-pv-kind');
    var room = root.App && App.room;
    if (!room || !App.me) return;
    if (kind === 'submit') {
      var raw = el.getAttribute('data-pv-action');
      var act = null; try { act = JSON.parse(raw); } catch (e) { act = null; }
      if (act) run(act);
      return;
    }
    if (kind === 'legal-raise') {
      var fld = el.getAttribute('data-pv-field');
      var lo = Number(el.getAttribute('data-pv-min')), hi = Number(el.getAttribute('data-pv-max'));
      var val = Math.round(Number(readVal(fld)));
      if (!isFinite(val)) val = lo;
      if (val < lo) val = lo; if (val > hi) val = hi;
      delete DRAFTS[fld];
      run({ type: 'raise', to: val });
      return;
    }
    if (kind === 'legal-bet') {
      var fld2 = el.getAttribute('data-pv-field');
      var lo2 = Number(el.getAttribute('data-pv-min')), hi2 = Number(el.getAttribute('data-pv-max'));
      var val2 = Math.round(Number(readVal(fld2)));
      if (!isFinite(val2)) val2 = lo2;
      if (val2 < lo2) val2 = lo2; if (val2 > hi2) val2 = hi2;
      delete DRAFTS[fld2];
      run({ type: 'bet', amount: val2 });
      return;
    }
    if (kind === 'form-submit') {
      var tpl = null; try { tpl = JSON.parse(el.getAttribute('data-pv-tpl')); } catch (e) { tpl = null; }
      if (!tpl) return;
      var idx = el.getAttribute('data-pv-idx') || '0';
      var tks = editableTextKeys(tpl);
      for (var i = 0; i < tks.length; i++) {
        var did = draftIdFor(tks[i].k, idx);
        var v = readVal(did);
        if (tks[i].kind === 'list') {
          tpl[tks[i].k] = String(v).split(',').map(function (x) { return x.trim(); }).filter(Boolean);
        } else {
          tpl[tks[i].k] = String(v).trim();
        }
        delete DRAFTS[did];
      }
      run(tpl);
      return;
    }
    if (kind === 'tel-clear') {
      TEL.strokes = []; TEL.cur = null;
      var cv = document.querySelector('[data-pv-canvas="tel"]');
      if (cv) redrawDrawCanvas(cv);
      return;
    }
    if (kind === 'tel-draw') {
      var strokes = TEL.strokes.filter(function (s) { return s && s.p && s.p.length >= 4; });
      if (!strokes.length) { if (typeof root.toast === 'function') root.toast('먼저 그림을 그려 주세요!'); return; }
      var payload = strokes.map(function (s) { return { c: s.c, w: s.w, p: s.p.slice() }; });
      TEL.strokes = []; TEL.cur = null;
      run({ type: 'draw', strokes: payload });
      return;
    }
    if (kind === 'tel-guess') {
      var w = String(readVal('pvTelGuess')).trim();
      if (!w) { if (typeof root.toast === 'function') root.toast('그림을 보고 단어를 적어 주세요.'); return; }
      delete DRAFTS.pvTelGuess;
      run({ type: 'guess', word: w.slice(0, 20) });
      return;
    }
    if (kind === 'tel-vote') {
      var bk = Number(el.getAttribute('data-pv-book'));
      var vk = el.getAttribute('data-pv-vote') === 'hit' ? 'hit' : 'funny';
      run({ type: 'vote', book: bk, kind: vk });
      return;
    }
  }

  /* ---------------- 텔레스트레이션 캔버스 ---------------- */
  var TEL_COLORS = ['#222222', '#D32F2F', '#1976D2', '#388E3C', '#F9A825', '#8E24AA', '#00838F', '#6D4C41'];
  function drawStrokesOn(ctx, strokes, w, h) {
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (var i = 0; i < strokes.length; i++) {
      var s = strokes[i]; if (!s || !s.p || s.p.length < 4) continue;
      ctx.strokeStyle = TEL_COLORS[(s.c || 0) % TEL_COLORS.length];
      ctx.lineWidth = Math.max(1, (s.w || 3) * (w / 1000) * 2.2);
      ctx.beginPath();
      var p = s.p;
      ctx.moveTo(p[0] / 1000 * w, p[1] / 1000 * h);
      for (var j = 2; j + 1 < p.length; j += 2) ctx.lineTo(p[j] / 1000 * w, p[j + 1] / 1000 * h);
      ctx.stroke();
    }
    ctx.restore();
  }
  function redrawDrawCanvas(cv) {
    if (!cv || !cv.getContext) return;
    var ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = '#fffdf7'; ctx.fillRect(0, 0, cv.width, cv.height);
    drawStrokesOn(ctx, TEL.strokes, cv.width, cv.height);
    if (TEL.cur && TEL.cur.p.length >= 4) drawStrokesOn(ctx, [TEL.cur], cv.width, cv.height);
  }
  function bindTelCanvas() {
    var cv = document.querySelector('[data-pv-canvas="tel"]');
    if (!cv) return;
    redrawDrawCanvas(cv);
    if (cv.__pvBound) return;
    cv.__pvBound = true;
    function pos(e) {
      var r = cv.getBoundingClientRect();
      var cx = (e.touches && e.touches[0]) ? e.touches[0].clientX : e.clientX;
      var cy = (e.touches && e.touches[0]) ? e.touches[0].clientY : e.clientY;
      var x = Math.round((cx - r.left) / Math.max(1, r.width) * 1000);
      var y = Math.round((cy - r.top) / Math.max(1, r.height) * 1000);
      return [Math.max(0, Math.min(1000, x)), Math.max(0, Math.min(1000, y))];
    }
    function down(e) {
      e.preventDefault();
      if (TEL.strokes.length >= 40) return;
      var p = pos(e);
      TEL.cur = { c: TEL.color, w: TEL.width, p: [p[0], p[1], p[0], p[1]] };
      TEL.drawing = true;
    }
    function move(e) {
      if (!TEL.drawing || !TEL.cur) return;
      e.preventDefault();
      var p = pos(e), arr = TEL.cur.p;
      var lx = arr[arr.length - 2], ly = arr[arr.length - 1];
      if (Math.abs(p[0] - lx) + Math.abs(p[1] - ly) < 3) return;
      arr.push(p[0], p[1]);
      if (arr.length > 300) { /* 스트로크 상한 */ }
      redrawDrawCanvas(cv);
    }
    function up(e) {
      if (!TEL.drawing) return;
      TEL.drawing = false;
      if (TEL.cur && TEL.cur.p.length >= 4) TEL.strokes.push(TEL.cur);
      if (TEL.strokes.length > 40) TEL.strokes = TEL.strokes.slice(0, 40);
      TEL.cur = null;
      redrawDrawCanvas(cv);
    }
    cv.addEventListener('mousedown', down);
    cv.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    cv.addEventListener('touchstart', down, { passive: false });
    cv.addEventListener('touchmove', move, { passive: false });
    cv.addEventListener('touchend', up);
    cv.addEventListener('touchcancel', up);
  }
  function bindPrevCanvases() {
    var list = document.querySelectorAll('[data-pv-telprev]');
    for (var i = 0; i < list.length; i++) {
      var cv = list[i];
      if (cv.__pvPrev) continue;
      cv.__pvPrev = true;
      try {
        var strokes = JSON.parse(cv.getAttribute('data-strokes') || '[]');
        var ctx = cv.getContext('2d');
        ctx.fillStyle = '#fffdf7'; ctx.fillRect(0, 0, cv.width, cv.height);
        drawStrokesOn(ctx, strokes, cv.width, cv.height);
      } catch (e) {}
    }
  }
  function afterRender() {
    TEL.drawing = false; TEL.cur = null;
    bindTelCanvas();
    bindPrevCanvases();
  }

  var API = { has: has, render: render, onClick: onClick, afterRender: afterRender, _drafts: DRAFTS, _tel: TEL };
  root.BH_PLUGIN_VIEW = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
