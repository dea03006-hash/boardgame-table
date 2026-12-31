# 🎲 보드게임 테이블 · 실시간 온라인 (디코 공유용 · 1~10인)

친구와 디코·카톡에 **초대 링크(`?room=ABCD`) 하나만 붙여넣고**, 각자 폰으로 바로 입장해
같이 하는 실시간 멀티플레이 보드게임 테이블이에요.
오프라인 모임용 **한 폰 돌려쓰기 모드(`solo.html`)** 도 그대로 들어 있어요.

| 게임 | 인원 | AI 봇 | 비밀 정보(내 폰에만 보임) |
|---|---|---|---|
| ⚫ 오목 | 2인 | ✔ | — |
| ⚪ 오셀로 | 2인 | ✔ | — |
| 🎲 야추 주사위 | 1~10인 | ✔ | — |
| 💎 보석 상인 | 2~4인 | ✔ | 내 예약 카드·덱 |
| 🕵️ 라이어 게임 | 3~10인 | — | 내 제시어·라이어 여부·내 투표 |
| 🐺 한밤의 늑대 | 3~10인 | — | 내 역할·엿보기 결과·늑대 동료·내 투표 |
| 🏰 성채의 도시 | 1~10인 | ✔ | 내 역할·내 손패·뽑은 카드·드래프트 풀 |

## 동작 방식

```
public/
  index.html          입장 화면 + 대기실 + 게임 화면 (SPA)
  styles.css          기존 보드게임 카페 펠트 디자인 + 온라인 UI 스타일
  engine.js           게임 로직 7종 (원본 그대로) + BH.projectForPlayer 뷰 프로젝션
  protocol.js         방·참가자·준비·봇·게임 시작·액션 권한 검증·봇 자동 진행
  transport.js        실시간 동기화 어댑터: firebase 모드 / local 모드
  firebase-config.js  Firebase 설정 템플릿 (비우면 → local 데모 모드)
  app.js              온라인 UI (대기실·게임 7종 렌더링·이벤트)
  solo.html           한 폰 돌려쓰기(오프라인) 모드 — 기존 미니앱 통째로 포함
```

### 2가지 연결 모드
1. **`firebase` 모드 (실제 운영)**: `firebase-config.js`에 `databaseURL`만 채우면 켜져요.
   SDK 없이 Realtime Database **REST + EventSource** 로 동작 (CDN·빌드 단계 0).
2. **`local` 모드 (기본값 · 데모)**: `BroadcastChannel` + `localStorage`.
   같은 브라우저의 탭 여러 개가 서로 다른 폰처럼 실시간 동기화돼요.
   설정이 없거나 Firebase에 연결하지 못하면 **자동으로 local로 폴백**하고 상단 배지로 안내해요.

### 비밀 정보 분리
- 모든 게임 화면은 `BH.projectForPlayer(gameKey, state, seat)` 결과만 렌더링해요.
  - 라이어: 다른 사람 제시어·라이어 목록·정답·남의 투표 → `null`/마스킹
  - 한밤의 늑대: 다른 사람 역할·중앙 카드·밤 기록·엿보기 결과(본인만)·남의 투표 → 숨김
  - 성채의 도시: 남의 손패·역할 배정·덱·뽑은 카드·드래프트 풀(차례인 사람만) → 숨김
  - 보석 상인: 남의 예약 카드·덱 내용 → 숨김
- `protocol.js`의 `applyAction(room, actorId, action)`이 **차례/역할/본인 여부**를 검사해
  엉뚱한 사람의 액션·구간을 거부해요 (예: 내 차례가 아니면 거부, 라이어만 추측 가능 등).

### 방 흐름
방 만들기(닉네임) → 4자리 코드 + **초대 링크 복사** → 친구가 링크 클릭(`?room=코드`) → 대기실
(참가자 1~10명 · 준비 완료 · 🤖 AI 봇 채우기 · 방장 게임 선택/세팅 · 게임 시작) →
게임 진행(호스트 탭이 봇 차례를 자동 진행) → 결과 → 방장 "새 게임"(대기실로) / "같은 세팅으로 한 판 더".

### 재접속 자동 복구
- 탭마다 `sessionStorage`에 `playerToken`, 기기에는 `localStorage`에 같은 토큰을 기억해요.
- **새로고침** → 같은 자리로 즉시 복귀. **탭을 닫았다가 같은 기기에서 링크를 다시 열면** → 기존 자리로 복귀.
- 같은 기기에서 탭을 여러 개 열어 각자 다른 사람으로 입장하는 테스트도 탭별 토큰으로 구분돼요.

## 로컬 실행 & 테스트

```bash
cd work/boardgame-hub-web/public && python3 -m http.server 8000   # http://localhost:8000/
```

```bash
node tests/test-engine.js             # 게임 엔진 회귀 362 PASS
node tests/test-online.js             # 뷰 프로젝션 + 방/권한/봇/재접속 (전 항목 PASS)
node tests/test-transport-firebase.js # Firebase REST 어댑터 (모의 fetch, CAS 412 재시도) 13 PASS
python3 tests/test-e2e.py             # Chromium 멀티탭 E2E 87 PASS (스크린샷 → screenshots/)
python3 tests/test-e2e-games.py       # 나머지 게임 UI 스모크 45 PASS
```

## 배포 & Firebase 연결
루트의 `DEPLOY.md`, `database.rules.json` 참고.
