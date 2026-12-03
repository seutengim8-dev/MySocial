MySocial - main에 머지 안 된 PR 코드 모음 (open 상태: #4 #5 #6 #7 #8)

폴더 설명
A_PR4-7_safe_to_upload
  PR #4~#7(서로 꼬리물린 스택)에서 새로 생긴 파일들 + package.json(test 스크립트 추가).
  폴더 구조 = 레포 경로 그대로라서 그대로 올리면 됨. main이 안 건드린 파일들이라 덮어써도 안전.
  (docs/*.md, lib/queued-writer.js, test/queued-writer.test.js, package.json)

B_PR5_server-js_REVIEW_FIRST
  PR #5의 server.js 변경분을 .patch로만 줌. 지금 main의 server.js/db.js가 그 사이에 바뀌어서
  (db.js 새로 생김) 그냥 덮어쓰면 main 최신 변경이 날아가고, 자동 merge는 충돌남. 그래서 통파일 안 만들었음.
  덮어쓰지 말고 검토해서 필요한 부분만 반영해.

C_PR8_public-sync-login-crash-polling
  PR #8의 변경 파일 11개 전체 (app.js, server.js, public/*). PR #8 base가 현재 main이라 그대로 올려도 안전.
  단, B의 PR5 server.js를 반영할 거면 server.js가 겹치니까 주의.
