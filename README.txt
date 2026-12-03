MySocial db.js 수정 - "ms_users_email_uniq 중복 키" 서버 시작 실패 해결

원인
  예전 mysocial_data 의 users 에 같은 이메일(대소문자만 달라도 같은 이메일) 계정이 2개 이상 있음.
  새 DB 구조(db.js 4.6)는 lower(email) 유니크 인덱스가 있어서, 예전 데이터를 옮기다가 충돌 -> 서버 종료(exit 1).
  이전 작업은 롤백돼서 데이터는 안 날아갔고, 예전 mysocial_data 도 그대로 있음.

수정
  db.js 한 파일만 레포 루트에 덮어써서 올리면 됨.
  예전 데이터를 옮길 때 같은 이메일 계정이 여러 개면 한 개만 그대로 두고(인증된 것 > 이미 소문자인 것 > 먼저 만든 것),
  나머지는 이메일을 dup-<id>@duplicate.invalid 로 바꾸고 정지 상태로 옮김. 원래 이메일은 extra.original_email 에 남음.
  배포 로그에 "[경고] 예전 데이터에 같은 이메일 계정이 여러 개라 ..." 가 나오면 그게 정상 동작.

확인용 SQL (읽기 전용)
  -- 예전 데이터에서 중복 이메일 찾기
  SELECT lower(u->>'email') AS email, count(*) AS n, array_agg(u->>'id') AS ids
  FROM mysocial_data, jsonb_array_elements(payload) u
  WHERE collection='users' GROUP BY 1 HAVING count(*) > 1;

  -- 수정 후 정지 처리된 중복 계정 보기
  SELECT id, display_name, extra->>'original_email' AS original_email, extra->>'duplicate_of' AS kept_id
  FROM ms_users WHERE extra ? 'duplicate_of';

테스트: 진짜 Postgres 로 재현 -> 기존 db.js 는 같은 에러로 실패, 수정본은 통과.
  (대소문자만 다른 경우 / 완전히 같은 이메일 경우 둘 다 확인, 메시지 등 다른 데이터는 그대로 옮겨짐)
