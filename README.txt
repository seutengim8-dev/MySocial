MySocial - 만 14세 미만 가입 차단 (생년월일 방식)

files/ 안의 4개 파일을 레포에 같은 경로로 올리면 됨.
  server.js, public/app.js, public/index.html, legal/privacy.html
주의: 이 파일들은 PR #8(public 동기화 + 로그인 크래시 수정)이 이미 들어간 상태 위에 만든 거라
  PR #8 폴더(C)의 server.js / public/app.js / public/index.html 대신 이걸 올려야 함. (둘 다 올리면 이쪽이 덮어써야 함)
  PR #5 server.js 패치(B)를 반영할 거면 server.js가 겹치니까 따로 합쳐야 함.
age-gate.patch: 위 변경분만 따로 본 diff (PR #8 기준)

동작
- 가입 화면: "만 14세 이상이야" 체크박스 -> 생년월일 입력칸
- 서버가 한국 시간 기준 만 나이를 계산해서 14세 미만이면 403 + 해당 브라우저 세션 24시간 가입 잠금
- 생년월일은 DB에 저장 안 함(나이 확인에만 사용)
- privacy.html에 "생년월일은 저장하지 않음" 문구 추가
테스트: 만 나이 계산 9케이스 통과(생일 당일/하루 전/미래/없는 날짜/KST 경계),
        로컬 서버 /api/register 6시나리오 확인
