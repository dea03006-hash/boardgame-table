/* =====================================================================
   CATALOG — single source of truth for the game catalog (27 games) and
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
    },
    {
      key: 'topten', name: '탑텐 TV', emoji: '📺', min: 2, max: 10, bots: false, minutes: 15,
      genre: 'deduce', genreName: '추리·파티', isNew: true,
      intro: '테마 질문에 각자 비밀 숫자(1~10)만큼의 힌트를 외치고, 캡틴이 오름차순으로 줄 세우는 디코 음성 파티 게임!',
      desc: '탑텐(Top Ten) 방식 · 테마 질문 49종 · 비밀 숫자 1~10 · 캡틴 정렬 · 🦄 유니콘/💩 똥칩 · 3↔5라운드',
      tags: ['탑텐', '탑텐TV', '탑텐 TV', 'topten', '비밀숫자', '비밀 숫자', '디코', '파티', '정렬', '질문', '음성']
    },
    {
      key: 'adultpack', name: '어른들의 진실 질문', emoji: '🔥', min: 2, max: 10, bots: false, minutes: 20,
      genre: 'bluff', genreName: '블러핑·심리', isNew: true,
      intro: '밸런스 게임·손가락 접기·이 중에 누가?·진실 혹은 도전 + v2 카테고리 8종 — 순한맛/매운맛 19+ 술자리 파티팩',
      desc: '4종 미니게임 + v2 카테고리 8종(금지어·취향 폭로·흑역사/연애·레드 플래그·19+ 초성 퀴즈·수위 랜덤 룰렛·비밀 고백·아찔한 선택) · 총 220문항 · 10↔20라운드',
      tags: ['어른들의 진실 질문', '19금', '성인', '매운맛', '순한맛', '진실게임', '진실 혹은 도전', '밸런스', '밸런스 게임', '손가락접기', '손가락 접기', '이중에누가', '이 중에 누가', '질문', '술자리', '파티', '금지어', '취향 폭로', '흑역사', '레드 플래그', '초성 퀴즈', '초성퀴즈', '수위 랜덤 룰렛', '비밀 고백', '아찔한 선택', 'v2']
    },
    {
      key: 'dictator', name: '비밀 의회', emoji: '🎩', min: 5, max: 10, bots: true, minutes: 30,
      genre: 'deduce', genreName: '추리·파티', isNew: true,
      intro: '개혁파·수구파·비밀 수장이 숨어 있는 의회에서 의장을 뽑고 입법 카드를 통과시키며 정체를 추리하는 비밀 투표 추리극',
      desc: '시크릿 히틀러 방식 · 지명→찬반 투표→입법 3장 중 2장 · 조사·처형·특별 지명·정책 엿보기·거부권 · 개혁 5/수구 6(⚡ 4/5)',
      tags: ['시크릿 히틀러', '히틀러', '비밀 의회', '비밀의회', '정치', '추리', '마피아', '투표', '파티', '입법', '의회']
    },
    {
      key: 'sheriffbag', name: '국경 검문소', emoji: '💼', min: 3, max: 6, bots: true, minutes: 25,
      genre: 'bluff', genreName: '블러핑·심리', isNew: true,
      intro: '상인은 가방에 밀수품을 숨겨 "합법 물품"이라 속이고, 보안관은 뇌물을 받고 통과시키거나 검문하는 밀수 심리전',
      desc: '노팅엄의 지방관 방식 · 합법 4종(사과·치즈·빵·닭) + 밀수품 4종(석궁·후추·비단·금화) · 선언·뇌물·검문 · 킹/퀸 보너스',
      tags: ['노팅엄', '노팅엄의 지방관', '국경 검문소', '국경검문소', '검문', '밀수', '밀수품', '블러핑', '심리']
    },
    {
      key: 'boomcat', name: '폭탄냥이', emoji: '💣', min: 2, max: 6, bots: true, minutes: 15,
      genre: 'strategy', genreName: '전략·카드', isNew: true,
      intro: '폭탄냥이를 뽑으면 간식(해체)이 없을 때 폭발! 공격·건너뛰기·미래보기·부탁·아니야!·고양이 콤보로 버티는 카드 생존전',
      desc: '익스플로딩 키튼 방식 · 폭탄냥이/간식(해체) · 할퀴기·건너뛰기·미래보기·셔플·부탁·아니야!·고양이 콤보 2장',
      tags: ['폭탄고양이', '폭탄냥이', '익스플로딩 키튼', '익스플로딩키튼', '카드', '생존', '파티', '폭탄', '고양이']
    },
    {
      key: 'robo77', name: '숫자 77', emoji: '🔢', min: 1, max: 8, bots: true, minutes: 15,
      genre: 'strategy', genreName: '전략·카드', isNew: true,
      intro: '중앙 합계에 카드를 더해 가며 77을 넘기면 목숨(칩) -1! ×2·−10·0·방향 전환·한 번에 2장을 꺼내는 숫자 계산 카드 배틀',
      desc: '로보77 방식 · +2~+10·0·−10·×2·방향 전환·한 번에 2장 · 77 초과 시 목숨 1개 차감 · ⭐ 11·22·33·44·55·66 보너스',
      tags: ['로보77', '숫자 77', '숫자77', '계산', '카드', '스피드', '파티', '합계', '목숨']
    },
    {
      key: 'janggi', name: '장기', emoji: '🀄', min: 2, max: 2, bots: true, minutes: 20,
      genre: 'board', genreName: '보드·주사위', isNew: true,
      intro: '9×10 판에서 차·마·상·포를 몰아 상대 궁을 외통수로 잡는 한국 전통 장기',
      desc: '9×10 한·초 포진 · 포 뛰어넘기 · 궁성·빅장 금지 · 외통/기물 점수 판정',
      tags: ['장기', '한국 장기', '장기판', '보드', '전략', '차', '마', '상', '포', '궁', '2인']
    },
    {
      key: 'baduk', name: '바둑', emoji: '🪨', min: 2, max: 2, bots: true, minutes: 30,
      genre: 'board', genreName: '보드·주사위', isNew: true,
      intro: '교차점에 돌을 놓고 활로를 지키며 상대 돌을 따내는 바둑 — 9×9와 13×13',
      desc: '9×9(스피드)·13×13(클래식)·19×19 옵션 · 따내기·자충수·단패 금지 · 패스 2회 면적 점수',
      tags: ['바둑', '바둑판', '돌', '집', '따내기', '패', '자충수', '9x9', '13x13', '2인', '전략', '보드']
    },
    {
      key: 'shogi', name: '쇼기', emoji: '🎴', min: 2, max: 2, bots: true, minutes: 25,
      genre: 'board', genreName: '보드·주사위', isNew: true,
      intro: '9×9 판에서 잡은 말을 손패로 다시 드롭하며 승격(성말)을 노리는 일본 장기',
      desc: '9×9(클래식)·5×5 미니(스피드) · 승격·손패 드롭·2보 금지 · 체크메이트',
      tags: ['쇼기', '일본 장기', '쇼기판', '승격', '성말', '드롭', '타기', '2보', '2인', '전략', '보드']
    },
    {
      key: 'skull', name: '스컬', emoji: '💀', min: 3, max: 6, bots: true, minutes: 15,
      genre: 'bluff', genreName: '블러핑·심리', isNew: true,
      intro: '꽃 3장과 해골 1장을 뒤집어 깔고 숫자를 불러 상대 해골을 피하는 블러핑 심리전',
      desc: '3~6인 · 꽃3+해골1 · 깔기→입찰/패스→뒤집기 · 실패 시 1장 폐기 · 1승(스피드)·2승(클래식)',
      tags: ['스컬', '스컬킹', '블러핑', '심리', '해골', '꽃', '입찰', '경매', '파티', '3~6인', '연맹']
    },
    {
      key: 'nothanks', name: '노 땡스!', emoji: '🎫', min: 3, max: 7, bots: true, minutes: 15,
      genre: 'strategy', genreName: '전략·카드', isNew: true,
      intro: '카드가 아까우면 칩 1개를 올려 거절, 받으면 칩과 카드를 챙기는 최저점 카드 게임',
      desc: '3~7인 · 3~35 중 18/24장 · 시작 칩 8/11 · 연속 숫자 최소만 점수 · 최저점 승리',
      tags: ['노 땡스', '노땡스', 'nothanks', 'no thanks', '카드', '칩', '경매', '거절', '최저점', '전략', '3~7인']
    },
    {
      key: 'holdem', name: '텍사스 홀덤', emoji: '🃏', min: 2, max: 8, bots: true, minutes: 20,
      genre: 'strategy', genreName: '전략·카드', isNew: true,
      intro: '가상 칩으로 즐기는 텍사스 홀덤! 두 장의 손패와 다섯 장의 커뮤니티 카드로 최고의 족보를 만들어 팟을 가져가세요.',
      desc: '2~8인 · 가상 칩 전용 · 블라인드/프리플랍·플랍·턴·리버 · 폴드·체크·콜·레이즈·올인 · 사이드 팟 정산',
      tags: ['홀덤', '텍사스 홀덤', '포커', 'holdem', 'poker', '카드', '블라인드', '올인', '족보', '베팅', '2~8인']
    },
    {
      key: 'avalon', name: '아발론', emoji: '🏰', min: 5, max: 10, bots: true, minutes: 25,
      genre: 'bluff', genreName: '블러핑·심리', isNew: true,
      intro: '아서 왕의 충신과 모드레드의 수하로 나뉘어 퀘스트 3승을 노리는 정체 은닉 추리 게임! 멀린은 어둠을 알지만 정체를 들키면 암살당합니다.',
      desc: '5~10인 · 팀 지명 → 찬반 투표 → 퀘스트 성패(3승) · 멀린·퍼시벌·모르가나·암살자',
      tags: ['아발론', 'avalon', '레지스탕스', '멀린', '퍼시벌', '모르가나', '암살자', '퀘스트', '추리', '투표', '블러핑', '5~10인']
    },
    {
      key: 'mafia', name: '마피아', emoji: '🕶️', min: 4, max: 10, bots: true, minutes: 20,
      genre: 'deduce', genreName: '추리·파티', isNew: true,
      intro: '밤마다 마피아의 습격을 피하고, 낮에는 토론과 투표로 마피아를 찾아내는 클래식 심리 추리 게임!',
      desc: '4~10인 · 밤(공격·치료·조사) → 낮(토론·투표 처형) → 승패 · 시민·마피아·의사·경찰',
      tags: ['마피아', 'mafia', '밤', '낮', '투표', '처형', '의사', '경찰', '시민', '추리', '파티', '4~10인']
    },
    {
      key: 'insider', name: '인사이더 게임', emoji: '🤫', min: 4, max: 8, bots: false, minutes: 15,
      genre: 'deduce', genreName: '추리·파티', isNew: true,
      intro: '마스터와 인사이더만 제시어를 압니다. 질문으로 정답을 이끌어낸 뒤, 인사이더가 누구인지 지목하세요!',
      desc: '4~8인 · 사람 전용 · 마스터/인사이더/시민 · 비밀 제시어 → 질문·예/아니오 → 정답 맞히기 → 인사이더 지목',
      tags: ['인사이더', 'insider', '제시어', '마스터', '추리', '투표', '질문', '파티', '4~8인']
    },
    {
      key: 'themind', name: '더 마인드', emoji: '🧠', min: 2, max: 4, bots: false, minutes: 15,
      genre: 'strategy', genreName: '전략·카드', isNew: true,
      intro: '말없이 호흡을 맞춰 1~100 숫자 카드를 낮은 순서대로 내는 협동 카드 게임. 실수하면 목숨이 줄어듭니다!',
      desc: '2~4인 협동 · 1~100 숫자 카드 오름차순 무언 제출 · 실수 시 목숨 −1 · 수리검 투표 · 레벨 클리어',
      tags: ['더 마인드', 'The Mind', 'themind', '협동', '숫자', '카드', '무언', '수리검', '2~4인']
    },
    {
      key: 'wordpack', name: '한국어 말놀이 통합팩', emoji: '🔤', min: 1, max: 10, bots: true, minutes: 15,
      genre: 'deduce', genreName: '추리·파티', isNew: true,
      intro: '20가지 한국어 말놀이·퀴즈를 골라 즐기는 통합팩! 라운드마다 문제가 하나씩 나오고, 먼저 정답을 맞힌 사람이 그 라운드 점수를 가져갑니다.',
      desc: '초성·끝말잇기·사자성어·속담·반대말까지 20가지 한국어 말놀이를 한 팩에',
      tags: ['말놀이', '퀴즈', '초성', '끝말잇기', '사자성어', '속담', '반대말', '유의어', '순우리말', '한국어', '파티', '1~10인', 'wordpack']
    }
  ];

  /* 독립 플러그인(BH_PLUGINS) 메타를 실행 시점에 동적으로 덧붙인다 (games9~·향후 추가분 자동) */
  if (root.BH_PLUGIN_ADAPTER && typeof root.BH_PLUGIN_ADAPTER.extendCatalog === 'function') {
    root.BH_PLUGIN_ADAPTER.extendCatalog(GAMES);
  }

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
