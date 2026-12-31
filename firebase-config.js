/* =====================================================================
   Firebase 설정 — 비어 있으면 자동으로 '데모 모드(같은 브라우저 탭끼리)'로 열립니다.
   진짜 온라인(다른 기기·다른 사람과 방 코드로 연결)을 쓰려면:

   1) https://console.firebase.google.com → 프로젝트 만들기 (무료 Spark 플랜)
   2) 왼쪽 메뉴 '빌드 → Realtime Database' → 데이터베이스 만들기
      · 위치: asia-southeast1 (서울) 추천 · 보안 규칙: '잠금 모드'로 시작해도 됨
   3) 프로젝트 설정(⚙️) → 내 앱 → 웹 앱(</>) 추가 → 아래 값 복사
      · databaseURL 은 Realtime Database 화면 맨 위에 있는 주소예요
        예) https://boardgame-hub-xxxx-default-rtdb.asia-southeast1.firebasedatabase.app
   4) 저장소 루트의 database.rules.json 내용을 Realtime Database → 규칙 탭에 붙여넣고 '게시'
   5) 이 파일에 아래 값을 붙여넣고 저장 → 끝! (apiKey 등 나머지 값은 지금 단계에선 비워도 동작)

   ※ 주소 뒤에 ?mode=local 을 붙이면 Firebase 설정이 있어도 데모 모드로 강제 실행돼요.
   ===================================================================== */
window.BH_FIREBASE_CONFIG = {
  apiKey: '',
  authDomain: '',
  databaseURL: 'https://boardgame-table-default-rtdb.asia-southeast1.firebasedatabase.app',   // ← 이 값이 채워지면 자동으로 Firebase 온라인 모드로 켜져요
  projectId: 'boardgame-table',
  appId: ''
};

/* 'auto' = databaseURL이 있으면 firebase, 없으면 local / 'local' 로 강제할 수도 있어요 */
window.BH_ONLINE_MODE = 'auto';
