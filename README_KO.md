# MySocial 4.6 업그레이드 키트

이 패치는 GitHub 저장소 `seutengim8-dev/MySocial`의 루트 프로젝트(MySocial 4.5.x)를 대상으로 작성했어.

## 적용 대상
- `server.js`
- `public/app.js`
- `public/index.html`
- `package.json`

## 적용 방법 (Windows)
1. GitHub에서 현재 저장소를 ZIP으로 다운로드하고 압축을 풀어.
2. 이 업그레이드 키트의 `apply-upgrade.js`를 저장소 최상위 폴더에 복사해.
3. 터미널에서 그 폴더를 연 뒤 아래 명령 실행:

```bash
node apply-upgrade.js
npm install
npm run check:syntax
npm start
```

4. 오류가 없으면 웹사이트에서 새 계정을 만들어 이메일 OTP 인증이 되는지 확인해.
5. 기존 계정 로그인, 이미지 업로드, 릴스 업로드, DM 페이지 이전 불러오기, 친구 요청/수락, 푸시 알림도 각각 테스트해.
6. 문제가 없으면 GitHub에 수정된 파일을 업로드해.

## 반영하려는 변경
1. 회원가입도 이메일 OTP를 완료한 뒤 계정 생성 및 로그인 세션 발급.
2. 로그인/회원가입 인증 후 세션 ID 재생성.
3. 업로드는 JPG/PNG/GIF/WEBP 및 MP4/WEBM만 허용하고 파일 시그니처를 검사. SVG/HTML 등은 차단.
4. PostgreSQL은 컬렉션 전체를 한 JSONB 행에 저장하지 않고 레코드별 행으로 이전. 기존 `mysocial_data` 데이터는 자동 읽어 새 테이블로 마이그레이션.
5. DM API는 50개 단위 커서 페이지네이션을 지원하고 프론트엔드에 이전 메시지 버튼 추가.
6. 친구 요청 중복/상호 요청/재요청 상태를 정리.
7. Web Push 구독 데이터 검증 및 테스트 푸시 API 연결.

## 중요: 배포 환경변수
기존 Render 환경변수는 그대로 유지해. 특히 다음 값들이 필요해:
- `SESSION_SECRET`
- `DATABASE_URL`
- `RESEND_API_KEY`
- `MAIL_FROM`
- `VAPID_PUBLIC_KEY`
- `VAPID_PRIVATE_KEY`
- `VAPID_SUBJECT`
- `CLOUDINARY_CLOUD_NAME`
- `CLOUDINARY_API_KEY`
- `CLOUDINARY_API_SECRET`

메일은 Resend가 우선이고, `BREVO_API_KEY`를 넣으면 Resend 장애/한도 초과 시 Brevo로 자동 폴백해.
`MAIL_SIGNUP_DAILY_LIMIT`, `MAIL_LOGIN_DAILY_LIMIT`, `MAIL_DAILY_LIMIT`로 하루 발송 예산을 조절할 수 있어(기본 30/60/90).
`TURNSTILE_SITE_KEY`와 `TURNSTILE_SECRET_KEY`를 함께 넣으면 가입에 Cloudflare Turnstile 캡차가 적용돼. 키가 없으면 브라우저 연산 챌린지(PoW)가 자동으로 대신 동작해(외부 계정 불필요).
`UPLOAD_CONCURRENCY`(기본 2)는 동시에 처리할 업로드 수야. Render 512MB에서는 2를 권장해.
새로 올리는 이미지/영상은 Cloudinary `authenticated` 자산으로 저장하고, API 응답에서만 서명 URL을 붙여 내려줘. (DB에는 서명 없는 URL 저장) 예전에 올린 public 자산은 링크를 아는 사람이 열 수 있으니, 필요하면 Cloudinary 콘솔에서 직접 정리해 줘.

푸시를 쓰려면 VAPID 키가 실제로 설정되어 있어야 해. 키가 없다면 `npx web-push generate-vapid-keys`로 생성하고 Render 환경변수에 등록해.

## 데이터 안전
- 이 패처는 변경 전에 `server.js`, `public/app.js`, `public/index.html`, `package.json`의 백업을 자동 생성해.
- 기존 `mysocial_data` 테이블을 삭제하지 않아.
- `mysocial_records` 테이블을 새로 만들고, 기존 컬렉션을 레코드별 행으로 복사해.
- 배포 전 Neon/PostgreSQL 백업 또는 스냅샷을 별도로 만들어 두는 걸 권장해.

## 꼭 알아둘 점
- 이 키트는 정적 패치 자동화 도구야. 실제 Render/Neon/Resend/Cloudinary 계정 설정은 대신 바꾸지 않아.
- Web Push는 브라우저/OS 권한, HTTPS, VAPID 설정이 맞아야 동작해.
- 푸시 전송은 플랫폼 사업자와 OS의 전달 정책에 따라 지연/실패할 수 있어.
- PostgreSQL 저장은 레코드 단위로 바뀌지만 애플리케이션은 현재 메모리에 데이터를 올려서 처리해. 완전한 대규모 서비스용 쿼리 최적화/다중 서버 동시성까지 끝난 구조는 아니야.
- 업로드 검증은 일반적인 파일 위장 방어를 강화하지만, 바이러스 검사나 악성 파일 분석을 대신하지 않아.
- 이 패치는 4.5.x의 정확한 파일 구조를 전제로 해. 패처가 예상한 코드를 못 찾으면 일부 파일만 수정하지 않고 오류로 중단할 수 있어. 이때 자동 백업은 이미 생성되어 있으므로 백업본으로 복구할 수 있어.
