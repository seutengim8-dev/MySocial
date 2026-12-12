# MySocial

Express + PostgreSQL 기반 SNS. 서버 진입점은 `server.js` 하나야.

## 요구 사항

- Node.js 24.12 이상 (`package.json` engines, `.node-version`으로 고정)
- PostgreSQL (로컬 개발은 없으면 `data/` JSON으로 동작)
- 선택: Cloudinary(미디어), Resend/Brevo(이메일 OTP), Firebase(FCM), APNs(iOS)

## 실행

```bash
npm ci
cp .env.example .env   # 필요한 값 채우기
npm start
```

- `NODE_ENV=production`이면 `SESSION_SECRET`과 `DATABASE_URL`이 필수야. (`scripts/preflight.js`)
- 개발 기본 주소: `http://localhost:3000`

## 테스트

```bash
npm test          # node --test tests
npm run check:syntax
```

push/PR마다 `.github/workflows/ci.yml`이 같은 검사를 돌려.

## 배포

- Render Free 한 대, `render.yaml` 기준 자동 배포 (`main`)
- 빌드: `npm ci --omit=dev` (Capacitor 등 개발 도구는 설치하지 않음)
- 상태 확인: `GET /api/health`
- 15분 유휴 종료를 막는 `.github/workflows/keepalive.yml` (5분마다 `/api/health`)

## 구조

- `server.js` — Express 서버 전체 (라우트, 세션, 푸시, 업로드)
- `db.js` — PostgreSQL 컬렉션(`ms_*`) 로드/저장, 쓰기 잠금 보조
- `lib/` — 메일러, 푸시(APNs), OTP 시도 저장소, 미디어 서명, PoW 등
- `public/` — 웹 클라이언트 (서버가 이 폴더만 정적 제공)
- `android/`, `ios/` — Capacitor 앱 프로젝트
- `tests/` — Node 내장 테스트

자료 만들기 화면에서는 직접 입력한 제목과 내용을 PPTX, DOCX 또는 XLSX로 내려받을 수 있어.
간단 요약은 기기에서 입력한 문장을 추려 주며, 파일 생성 요청 시 내용이 MySocial 서버로
전송돼. AI 자동 작성은 아직 지원하지 않아. 릴스 기능은 종료했지만 기존 데이터는 보존돼.

## 보안/운영 메모

- Cloudinary 자산은 `authenticated`로 업로드하고 응답 시 서명 URL로 바꿔 내보내.
- 로그인 OTP 입력 횟수는 세션이 아니라 `mysocial_otp_attempts` 테이블에서 원자적으로 세.
- 비밀번호는 글자 수가 아니라 UTF-8 72바이트(bcrypt 한계)로 제한해.
- iOS 푸시는 `apn` 패키지 없이 Node 내장 `http2`/`crypto`로 APNs에 직접 보내.
- 비밀값은 `.env`/Render 환경변수에만 두고 커밋하지 마.
