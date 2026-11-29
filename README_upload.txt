MySocial 보안 수정본 (main f52952c 기준)

올릴 파일 2개
  server.js         -> 레포 맨 위(루트)에 덮어쓰기
  public/app.js     -> 레포의 public 폴더 안에 덮어쓰기  (루트에 올리면 안 돼!)

GitHub 웹에서 올리는 순서
  1) 레포 첫 화면 > Add file > Upload files > server.js 드래그 > Commit changes
  2) public 폴더로 들어가기 (주소가 .../tree/main/public 인지 확인)
     > Add file > Upload files > app.js 드래그 > Commit changes
  3) Render 자동 배포가 끝나면 아래 "배포 직후 할 일" 진행

배포 직후 할 일
  - 가입도 이제 이메일 인증이 필수라서 RESEND_API_KEY / MAIL_FROM 이 꼭 있어야 해.
  - 운영자 계정은 한 번 로그아웃 -> 다시 로그인(이메일 인증번호)해야 운영자 권한이 돌아와.
  - ADMIN_EMAILS 에 있는 이메일이 "내가 만든 계정"이 맞는지 확인해. 남이 먼저 가입해 놨으면 그 계정은 지워야 해.
  - TURN_USERNAME / TURN_CREDENTIAL 을 쓰고 있었다면 이미 노출됐을 수 있으니 비밀번호를 바꿔.
    (직접 coturn을 운영하면 TURN_SECRET 환경변수를 설정해서 1시간짜리 임시 계정 방식으로 쓸 수 있어)
