/* =====================================================================
   MODES — ⚡ 스피드전(speed) vs 👑 클래식(classic) for all 27 games.
   Single source of truth for:
     - the two mode buttons (label, emoji, tagline)
     - each game's DEFAULT mode (so old rooms / tests / URLs without a
       gameMode keep their long-standing behaviour)
     - a one-line summary of what changes for every (game, mode) pair.
   Works in the browser (window.BH_MODES) and in Node (module.exports).
   ===================================================================== */
(function (root) {
  'use strict';

  var MODES = [
    { id: 'speed', name: '스피드전', emoji: '⚡', tagline: '빠른 한 판' },
    { id: 'classic', name: '클래식', emoji: '👑', tagline: '원작·정통 규칙' }
  ];

  /* default mode per game — 'speed' keeps the old quick behaviour,
     'classic' means the existing behaviour already WAS the original rule set
     (so the brand-new faster rule lives under 'speed'). */
  var DEFAULTS = {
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

  /* one-line core difference shown under the ⚡/👑 toggle (instant swap) */
  var INFO = {
    gomoku: {
      speed: '15×15 바둑판 · 5목 승리 · 무르기 1회',
      classic: '정통 19×19 바둑판 · 무르기 없음 · 6목 이상(장목)도 승리'
    },
    othello: {
      speed: '8×8 · 합법수 힌트 ON · 남은 빈칸 비례 점수',
      classic: '정통 8×8 · 남은 빈칸은 승자 귀속 · 합법수 힌트 OFF'
    },
    yacht: {
      speed: '기본 점수표 — 풀하우스=합계 · S스트레이트 15 · L스트레이트 30',
      classic: '정통 야추 점수표 — 풀하우스 25 · S 30 · L 40 · 추가 야추마다 +100'
    },
    gems: {
      speed: '목표 15점 · 귀족 인원+1장 · 토큰 10개 상한',
      classic: '정통 확장전 — 목표 18점 · 귀족 5장 공개 · 토큰 10개 상한'
    },
    liar: {
      speed: '라운드 반복 점수전 — 매 라운드 승패 기록 · 토론 3분',
      classic: '3판 2선승 매치 — 먼저 2승이 우승 · 토론 5분'
    },
    werewolf: {
      speed: '간소 역할 구성 — 늑대·예언자·도둑·말썽쟁이 기본 추천',
      classic: '정통 풀 구성 — 모든 밤 행동 역할 + 사냥꾼·무두장이·하수인 · 5분 토론'
    },
    citadel: {
      speed: '목표 7채 · 기본 8역할 드래프트 · 31종 구역',
      classic: '정통 목표 8채 · 확장 역할(연금술사·귀족) 포함 · 31종 구역'
    },
    spyfall: {
      speed: '질문 토론 3분 · 스파이 1명 · 장소 24곳',
      classic: '정통 8분 토론 · 7인↑ 스파이 2명 · 장소 24곳'
    },
    liarbar: {
      speed: '빠른 룰렛 — 탄창 4칸 · 손패 4장 · 최대 2장 제출',
      classic: '정통 라이어스 바 — 탄창 6칸 · 손패 5장 · 최대 3장 제출 · 기준 카드 A/K/Q + 조커'
    },
    court: {
      speed: '코인 4개로 시작 · 쿠(쿠데타) 5코인 — 빠른 결전',
      classic: '정통 쿠 — 코인 2개 시작 · 쿠 7코인 · 15장 덱 · 영향력 2장'
    },
    letter: {
      speed: '2승 선취 — 짧고 빠른 라운드',
      classic: '정통 3승 선취 — 1~8번 16장 덱(5~6인 21장 확장)'
    },
    sixline: {
      speed: '5라운드 · 손패 6장 · 최저 벌점 우승',
      classic: '정통 10라운드 · 손패 10장 · 1~104 카드 4줄'
    },
    muffin: {
      speed: '스피드 목표 7장 — 정확히 7장을 선언하고 한 바퀴 버티면 우승',
      classic: '정통 목표 10장 — 정확히 10장 선언 후 한 바퀴 버티면 우승'
    },
    roach: {
      speed: '벌레 6종 48장 · 같은 벌레 3장을 모으면 패배',
      classic: '정통 벌레 8종 64장 · 같은 벌레 4장을 모으면 패배'
    },
    uno: {
      speed: '+2/+4 누적 스택 ON — 한 번에 몰아치는 기본 모드',
      classic: '공식 룰 — +2/+4 누적 금지(즉시 적용) · 4색 0~9 108장'
    },
    casino: {
      speed: '2라운드 · 주사위 6개 · 카지노 6곳',
      classic: '정통 4라운드 · 주사위 8개 · 카지노 6곳 · 동률 상쇄 후 독식'
    },
    code: {
      speed: '타일 2~3장씩 — 빠른 탈락 (2~3인 3장 · 4인 2장)',
      classic: '정통 다빈치 코드 — 타일 4장(4인 3장) · 조커 옵션'
    },
    chess: {
      speed: '스피드 체스 — 상대 기물 5개를 먼저 잡으면 승리 (체크메이트도 승리)',
      classic: '정통 체스 — 체크메이트·스테일메이트·캐슬링·앙파상·승격·50수·3회 동형'
    },
    worldtrip: {
      speed: '28칸 트랙 · 도시 18곳 · 15라운드 · 올림픽·랜드마크·인수',
      classic: '정통 40칸 부루마불 — 도시 26곳 8색 그룹 · 황금열쇠 22종 · 별장→호텔 · 최후 1인 승리(캡 120R)'
    },
    tilemeld: {
      speed: '최초 등록 15점↑ — 빠르게 테이블을 여는 스피드 룰',
      classic: '정통 루미큐브 — 106타일 · 손패 14장 · 최초 등록 30점↑ · 테이블 재배치'
    },
    sheriff: {
      speed: '스피드 결전 — HP 보안관 4 · 나머지 3',
      classic: '정통 뱅! — HP 보안관 5 · 나머지 4 · 역할 배분 · 장비·사거리'
    },
    topten: {
      speed: '⚡ 3라운드 · 실패 3회면 조기 종료 · 일상+드립 테마 · 성공 모두 +1',
      classic: '👑 5라운드 · 전체 테마(일상+드립+상상) · 완벽 정렬 모두 +2 + 캡틴 🦄 +1 · 실패 시 캡틴은 맞힌 자리 수만큼'
    },
    adultpack: {
      speed: '⚡ 10라운드 · 고른 미니게임 한 가지(또는 v2 카테고리) · 이 중에 누가는 공개 지목',
      classic: '👑 20라운드 · 4종 미니게임 셔플(또는 v2 카테고리 8종 선택) · 비밀 지목 · 점수/벌칙 누적'
    },
    dictator: {
      speed: '⚡ 빠른 템포 — 개혁 4장 / 수구 5장 통과 시 승리 · 거부권은 수구 3장부터',
      classic: '👑 정통 — 개혁 5장 / 수구 6장 · 수구 3장 이후 비밀 수장 총리 당선 시 즉시 승리 · 거부권은 수구 5장부터'
    },
    sheriffbag: {
      speed: '⚡ 인당 1회 보안관 교대(빠른 1바퀴) · 킹/퀸 보너스 없음',
      classic: '👑 인당 2회 보안관 교대(정통 풀 게임) · 매 라운드 각 품목 킹/퀸 보너스 +5닢'
    },
    boomcat: {
      speed: '⚡ 소형 덱 — 폭탄 1장 · 간식 1장 · 특수 압축 · 손패 2장',
      classic: '👑 정통 풀 덱 — 폭탄 (인원-1)장 · 간식 (인원+1)장 · 손패 5장+간식 1장 · 전체 콤보/아니야!'
    },
    robo77: {
      speed: '⚡ 서든데스 — 목숨 1개 · 손패 5장 · 첫 77 초과에 바로 탈락',
      classic: '👑 정통 — 목숨 3개 · 손패 5장 · ⭐ 11·22·33·44·55·66 안착 보너스'
    },
    janggi: {
      speed: '⚡ 30수 제한 · 기물 점수 15점 이상 우세 시 조기 판정 (외통수 승리도 인정)',
      classic: '👑 정통 대국 — 외통·빅장 금지·항복 · 300수 안전 캡'
    },
    baduk: {
      speed: '⚡ 9×9 빠른 대국 · 활로/따내기 · 패스 2회 면적 계산 · 덤 6.5집',
      classic: '👑 13×13 정통(대기실 19×19 옵션) · 면적 계산 · 덤 6.5집'
    },
    shogi: {
      speed: '⚡ 5×5 미니 쇼기 · 승격·손패 드롭·2보 금지',
      classic: '👑 9×9 정통 쇼기 · 상대 진영 3줄 승격(성말)·손패 드롭·2보 금지'
    },
    skull: {
      speed: '⚡ 1승 선취 — 꽃 3·해골 1 · 깔기→입찰/패스→뒤집기',
      classic: '👑 2승 선취 — 정통 스컬 · 실패 시 1장 무작위 폐기'
    },
    nothanks: {
      speed: '⚡ 카드 18장(15장 제외) · 시작 칩 8개 · 최저점 승리',
      classic: '👑 카드 24장(9장 제외) · 시작 칩 11개 · 최저점 승리'
    },
    holdem: {
      speed: '⚡ 칩 500 · 블라인드 4핸드마다 2배 · 최대 30핸드',
      classic: '👑 칩 1,500 · 블라인드 8핸드마다 2배 · 최대 60핸드'
    },
    avalon: {
      speed: '⚡ 기본 레지스탕스 룰 — 특수 역할·암살 없이 퀘스트 3승',
      classic: '👑 멀린·퍼시벌·모르가나·암살자 특수 역할 풀 + 암살 페이즈'
    },
    mafia: {
      speed: '⚡ 30초 토론 · 간편 밤(마피아 공격 + 경찰 조사) · 유언 없음',
      classic: '👑 특수직 풀(의사·경찰) · 마피아→의사→경찰 밤 행동 · 처형 후 유언 · 60초 토론'
    },
    insider: {
      speed: '⚡ 1라운드 · 질문 2분 · 정답 맞히고 인사이더 지목',
      classic: '👑 3라운드 점수제 · 질문 3분'
    },
    themind: {
      speed: '⚡ 목표 레벨 5 · 목숨 = 인원수 · 수리검 1',
      classic: '👑 목표 레벨 10 · 목숨 = 인원수 · 수리검 1'
    },
    wordpack: {
      speed: '⚡ 5라운드 · 힌트/패스 없이 빠른 승부',
      classic: '👑 10라운드 점수전 · 힌트(힌트당 −25점)/패스 사용 가능'
    }
  };

  /* 독립 플러그인(BH_PLUGINS) 기본 모드·모드 설명을 동적으로 합친다 */
  if (root.BH_PLUGIN_ADAPTER) {
    var _pd = root.BH_PLUGIN_ADAPTER.modeDefaults();
    for (var _pk in _pd) { if (Object.prototype.hasOwnProperty.call(_pd, _pk) && !DEFAULTS[_pk]) DEFAULTS[_pk] = _pd[_pk]; }
    var _pks = root.BH_PLUGIN_ADAPTER.keys();
    for (var _pi = 0; _pi < _pks.length; _pi++) {
      if (!INFO[_pks[_pi]]) { var _mi = root.BH_PLUGIN_ADAPTER.modeInfo(_pks[_pi]); if (_mi) INFO[_pks[_pi]] = _mi; }
    }
  }

  function isMode(m) { return m === 'speed' || m === 'classic'; }
  function norm(gameKey, mode) {
    if (isMode(mode)) return mode;
    return DEFAULTS[gameKey] || 'speed';
  }
  function defaultMode(gameKey) { return DEFAULTS[gameKey] || 'speed'; }
  function meta(mode) {
    for (var i = 0; i < MODES.length; i++) if (MODES[i].id === mode) return MODES[i];
    return MODES[0];
  }
  function label(mode) { var m = meta(mode); return m.emoji + ' ' + m.name; }
  function info(gameKey, mode) {
    var m = norm(gameKey, mode);
    return (INFO[gameKey] && INFO[gameKey][m]) || '';
  }

  var API = {
    MODES: MODES, DEFAULTS: DEFAULTS, INFO: INFO,
    isMode: isMode, norm: norm, defaultMode: defaultMode, meta: meta, label: label, info: info
  };
  root.BH_MODES = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
