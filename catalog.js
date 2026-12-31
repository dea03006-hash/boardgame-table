/* =====================================================================
   CATALOG — single source of truth for the game catalog (21 games) and
   the pure search / genre / player-count filter used by BOTH the home
   screen and the lobby game-select screen.
   Works in the browser (window.BH_CATALOG) and in Node (module.exports).
   ===================================================================== */
(function (root) {
  'use strict';

  var GENRES = [
    { id: 'all', name: '전체' },
    { id: 'bluff', name: '블러핑·심리' },
    { id: 'deduce', name: '추리·파티' },
    { id: 'strategy', name: '전략·카드' },
    { id: 'board', name: '보드·주사위' }
  ];

  var GAMES = [
    {
      key: 'gomoku', name: '오목', emoji: '⚫', min: 2, max: 2, bots: true, minutes: 10,
      genre: 'board', genreName: '보드·주사위', isNew: false,
      intro: '15×15 판에서 먼저 5목을 잇는 두뇌 대결',
      desc: '15×15 · 5목 승부 · 무르기 1회',
      tags: ['오목', '5목', '보드', '돌', '흑백', '2인', '전략']
    },
    {
      key: 'othello', name: '오셀로', emoji: '⚪', min: 2, max: 2, bots: true, minutes: 10,
      genre: 'board', genreName: '보드·주사위', isNew: false,
      intro: '8×8 판에서 돌을 뒤집어 많이 남기는 클래식',
      desc: '8×8 · 돌 뒤집기 · 합법수 힌트',
      tags: ['오셀로', '리버시', '뒤집기', '보드', '돌', '2인', '전략']
    },
    {
      key: 'yacht', name: '야추 주사위', emoji: '🎲', min: 1, max: 10, bots: true, minutes: 20,
      genre: 'board', genreName: '보드·주사위', isNew: false,
      intro: '주사위 5개를 세 번 굴려 12칸 점수표를 채우는 주사위 게임',
      desc: '5주사위 × 3굴림 · 12칸 점수표',
      tags: ['야추', '주사위', '다이스', '점수표', '보드', '1~10인', '굴리기']
    },
    {
      key: 'gems', name: '보석 상인', emoji: '💎', min: 2, max: 4, bots: true, minutes: 25,
      genre: 'strategy', genreName: '전략·카드', isNew: false,
      intro: '보석을 모아 카드를 사고 귀족을 불러 15점에 먼저 도달',
      desc: '보석 모으기 · 카드 구매 할인 · 15점',
      tags: ['보석', '보석 상인', '스플렌더', '카드', '구매', '전략', '귀족']
    },
    {
      key: 'liar', name: '라이어 게임', emoji: '🕵️', min: 3, max: 10, bots: false, minutes: 15,
      genre: 'bluff', genreName: '블러핑·심리', isNew: false,
      intro: '한 명만 다른 제시어를 받고, 표정으로 숨기는 눈치·심리 게임',
      desc: '제시어 추리 · 비밀 투표 · 역전 추측',
      tags: ['라이어', '라이어 게임', '제시어', '추리', '투표', '블러핑', '심리', '카드', '파티']
    },
    {
      key: 'werewolf', name: '한밤의 늑대', emoji: '🐺', min: 3, max: 10, bots: false, minutes: 20,
      genre: 'deduce', genreName: '추리·파티', isNew: false,
      intro: '밤마다 역할이 바뀌고, 낮에 토론으로 늑대를 찾아내는 역할 추리극',
      desc: '역할 배분 · 밤 행동 · 낮 토론 · 최후 투표',
      tags: ['늑대', '늑대인간', '한밤의 늑대', '역할', '추리', '투표', '파티', '심리']
    },
    {
      key: 'citadel', name: '성채의 도시', emoji: '🏰', min: 1, max: 10, bots: true, minutes: 45,
      genre: 'strategy', genreName: '전략·카드', isNew: false,
      intro: '역할을 드래프트하며 31종 구역을 지어 도시를 완성하는 전략 게임',
      desc: '역할 드래프트 · 31종 구역 · 최후의 도시',
      tags: ['성채', '성채의 도시', '시타델', 'citadel', '구역', '드래프트', '건설', '전략', '카드']
    },
    {
      key: 'spyfall', name: '스파이폴', emoji: '🕵️‍♂️', min: 3, max: 10, bots: false, minutes: 15,
      genre: 'deduce', genreName: '추리·파티', isNew: true,
      intro: '모두 같은 장소에 있지만 한 명(또는 두 명)만 장소를 모른다! 질문 공방으로 스파이를 찾거나, 스파이가 장소를 역추리!',
      desc: '비밀 장소 24곳 · 질문 토론 · 지목 투표 vs 장소 역전 추측',
      tags: ['스파이', '스파이폴', 'spyfall', '장소', '추리', '질문', '파티', '블러핑', '심리']
    },
    {
      key: 'liarbar', name: '거짓말 주점', emoji: '🍻', min: 2, max: 10, bots: true, minutes: 15,
      genre: 'bluff', genreName: '블러핑·심리', isNew: true,
      intro: '기준 카드라고 속이고 1~3장을 내려놓는 장난감 룰렛 블러핑! 들킨 사람이 방아쇠를 당긴다.',
      desc: '라이어스 바(Liar\'s Deck) 방식 · 기준 카드 에이스/킹/퀸 · 장난감 룰렛 1/6',
      tags: ['거짓말', '거짓말 주점', '라이어스 바', '라이어', '카드', '블러핑', '심리', '룰렛']
    },
    {
      key: 'court', name: '궁정 음모', emoji: '👑', min: 1, max: 6, bots: true, minutes: 20,
      genre: 'bluff', genreName: '블러핑·심리', isNew: true,
      intro: '5종 역할의 능력을 주장하며 코인을 모으고, 상대의 거짓 주장을 도전·막기로 뒤엎는 궁정 심리전',
      desc: '쿠(Coup) 방식 · 공작·암살자·사절·선장·백작부인 · 15장 덱 · 도전/막기',
      tags: ['궁정', '궁정 음모', '쿠', 'coup', '블러핑', '심리', '역할', '카드', '도전']
    },
    {
      key: 'letter', name: '비밀 편지', emoji: '💌', min: 1, max: 6, bots: true, minutes: 10,
      genre: 'deduce', genreName: '추리·파티', isNew: true,
      intro: '1~8번 비밀 편지를 한 장씩 들고, 뽑은 두 장 중 한 장을 내며 공주를 지켜내는 짧은 추리 카드 게임',
      desc: '러브레터 방식 · 경비병·사제·남작·시녀·왕자·왕·공주 · 3승 목표',
      tags: ['비밀 편지', '러브레터', '러브 레터', '편지', '추리', '카드', '공주', '파티', '블러핑']
    },
    {
      key: 'sixline', name: '숫자 6줄', emoji: '🔢', min: 1, max: 10, bots: true, minutes: 20,
      genre: 'strategy', genreName: '전략·카드', isNew: true,
      intro: '1~104 숫자 카드를 동시에 내고 오름차순으로 4줄에 쌓는 10인 동시 플레이! 6번째 칸에 놓으면 벌점을 먹는다.',
      desc: '6 Nimmt! 방식 · 1~104 카드 · 4줄 · 10라운드 · 최저 벌점 우승',
      tags: ['숫자', '6줄', '숫자 6줄', '식스님트', '6nimmt', '카드', '전략', '숫자 카드', '동시']
    },
    {
      key: 'muffin', name: '컵케이크 타임!', emoji: '🧁', min: 1, max: 10, bots: true, minutes: 20,
      genre: 'deduce', genreName: '추리·파티', isNew: true,
      intro: '카드를 뽑고 뺏고 버리며 손패를 정확히 10장으로 맞추는 코믹 카드 배틀! 함정과 반격이 날아다닌다.',
      desc: '머핀 타임(Muffin Time) 방식 · 행동·함정·반격 38종 카드 · 10장 선언 → 한 바퀴 버티면 우승!',
      tags: ['머핀', '머핀타임', '머핀 타임', '컵케이크', '컵케이크 타임', '파티', '카드', '함정', '반격', '병맛']
    },
    {
      key: 'roach', name: '벌레 포커', emoji: '🪳', min: 1, max: 6, bots: true, minutes: 15,
      genre: 'bluff', genreName: '블러핑·심리', isNew: true,
      intro: '손에 든 벌레를 "이건 OOO이야"라고 속여 넘기고, 받은 사람은 진짜/거짓을 판정하거나 몰래 보고 다시 넘긴다!',
      desc: '바퀴벌레 포커 방식 · 8종 벌레 × 8장 = 64장 · 같은 벌레 4장을 모으면 패배',
      tags: ['바퀴벌레', '바퀴벌레 포커', '벌레', '벌레 포커', '왈도쿤', '포커', '블러핑', '심리', '카드', '파티']
    },
    {
      key: 'uno', name: '컬러 원카드', emoji: '🌈', min: 1, max: 10, bots: true, minutes: 15,
      genre: 'strategy', genreName: '전략·카드', isNew: true,
      intro: '같은 색·숫자·기호로 이어 내며 손패를 먼저 털어내는 4색 카드 배틀! +2/+4 스택과 원카드 외치기까지',
      desc: '우노(Uno) 방식 · 4색 0~9·스킵·리버스·+2·와일드·+4 · 원카드 선언 · +2/+4 누적 스택',
      tags: ['우노', 'uno', '원카드', '컬러', '카드', '왈도쿤', '파티', '전략']
    },
    {
      key: 'casino', name: '카지노 다이스', emoji: '🎰', min: 1, max: 6, bots: true, minutes: 20,
      genre: 'board', genreName: '보드·주사위', isNew: true,
      intro: '주사위 8개를 굴려 1~6번 카지노에 배치하고, 동률은 상쇄! 가장 많은 지폐를 모아라',
      desc: '라스베가스(Las Vegas) 방식 · 주사위 8개 · 6곳 카지노 지폐 · 4라운드 · 동률 상쇄 후 독식',
      tags: ['라스베가스', '카지노', '주사위', '다이스', '왈도쿤', '보드', '전략']
    },
    {
      key: 'code', name: '비밀 코드', emoji: '🔐', min: 1, max: 4, bots: true, minutes: 15,
      genre: 'deduce', genreName: '추리·파티', isNew: true,
      intro: '흑·백 0~11 타일을 정렬해 숨기고, 상대의 덮인 타일 숫자를 맞혀 모두 공개시키는 숫자 추리',
      desc: '다빈치 코드 방식 · 흑/백 0~11 24장 · 자동 오름차순 정렬 · 맞히면 공개+계속, 틀리면 뽑은 타일 공개',
      tags: ['다빈치 코드', '다빈치', '코드', '숫자', '추리', '파티', '전략']
    },
    {
      key: 'chess', name: '체스', emoji: '♞', min: 1, max: 2, bots: true, minutes: 20,
      genre: 'board', genreName: '보드·주사위', isNew: true,
      intro: '8×8 판에서 모든 기물의 합법수를 겨루는 정통 체스 — 캐슬링·앙파상·프로모션 완비',
      desc: '체스(Chess) 방식 · 체크/체크메이트/스테일메이트 · 캐슬링·앙파상·승격 · 3회 동형/50수 무승부',
      tags: ['체스', 'chess', '2인', '보드', '전략', '킹', '퀸']
    },
    {
      key: 'worldtrip', name: '세계일주 보드', emoji: '🌍', min: 1, max: 4, bots: true, minutes: 25,
      genre: 'board', genreName: '보드·주사위', isNew: true,
      intro: '주사위 두 개로 세계 도시를 돌며 땅을 사들이고, 별장→빌딩→호텔로 키워 통행료를 걷는 28칸 보드 게임',
      desc: '부루마불 방식 · 28칸 트랙 · 도시 18곳 6색 그룹 · 무인도·황금열쇠 14종·우주여행·올림픽 · 출발 자금 100만원 · 15라운드',
      tags: ['부루마불', '브루마블', '세계일주', '세계일주 보드', '보드', '주사위', '건물', '모노폴리', '통행료', '도시']
    },
    {
      key: 'tilemeld', name: '타일 멜드', emoji: '🧩', min: 1, max: 4, bots: true, minutes: 25,
      genre: 'board', genreName: '보드·주사위', isNew: true,
      intro: '4색 숫자 타일과 조커를 그룹·런으로 맞추어 내려놓고, 테이블을 재배치하며 손패를 먼저 비우는 타일 전략',
      desc: '루미큐브 방식 · 4색 1~13 × 2 + 조커 2 = 106타일 · 그룹/런 · 최초 30점 · 테이블 재배치',
      tags: ['루미큐브', '루미', '타일', '숫자', '조커', '타일 멜드', '보드', '전략']
    },
    {
      key: 'sheriff', name: '황야의 보안관', emoji: '🤠', min: 1, max: 7, bots: true, minutes: 30,
      genre: 'bluff', genreName: '블러핑·심리', isNew: true,
      intro: '숨은 역할(보안관·부관·무법자·배신자)로 서부를 누비며 거리·사거리 안에서 카드 총격전을 벌이는 역할 심리 게임',
      desc: '뱅! 방식 · 역할 배분 · 원형 거리 + 무기 사거리(1~5)·조준경·야생마 · 빵!/빗나감!/맥주/통/다이너마이트/감옥 등 22종 카드',
      tags: ['뱅', '뱅!', 'bang', '서부', '보안관', '무법자', '배신자', '총격전', '역할', '카드', '황야의 보안관']
    }
  ];

  function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, ''); }

  function haystack(g) {
    return norm([g.name, g.intro, g.desc, g.genreName].concat(g.tags || []).join(' '));
  }

  /* Pure filter. opts: { query, genre, players (0=any), onlyAvail (bool) } */
  function filterGames(opts, list) {
    opts = opts || {};
    var src = list || GAMES;
    var q = norm(opts.query);
    var genre = opts.genre || 'all';
    var players = Number(opts.players) || 0;
    var onlyAvail = !!opts.onlyAvail && players > 0;
    return src.filter(function (g) {
      if (genre !== 'all' && g.genre !== genre) return false;
      if (onlyAvail && (players < g.min || players > g.max)) return false;
      if (q) {
        // every space-separated term must match (AND), so "스파이 추리" works too
        var terms = String(opts.query || '').toLowerCase().split(/\s+/).filter(Boolean);
        var hay = haystack(g);
        for (var i = 0; i < terms.length; i++) if (hay.indexOf(terms[i]) < 0) return false;
      }
      return true;
    });
  }

  function byKey(key) {
    for (var i = 0; i < GAMES.length; i++) if (GAMES[i].key === key) return GAMES[i];
    return null;
  }

  function genreName(id) {
    for (var i = 0; i < GENRES.length; i++) if (GENRES[i].id === id) return GENRES[i].name;
    return '';
  }

  var API = { GENRES: GENRES, GAMES: GAMES, filterGames: filterGames, byKey: byKey, genreName: genreName };
  root.BH_CATALOG = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
