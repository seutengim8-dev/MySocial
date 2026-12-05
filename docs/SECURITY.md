# MySocial 보안 가이드

## 이미 적용된 것
- `helmet` 기본 헤더
- 로그인/가입/OTP/업로드 rate limit
- 비밀번호 bcrypt 해시
- 이메일 OTP (2단계 로그인)
- 세션 쿠키 `httpOnly`, production 에서 `secure`
- 로그인 사용자 API 응답은 브라우저/서비스 워커 캐시에 저장하지 않음
- PostgreSQL TLS는 Render 외 환경에서 기본 인증서 검증함; 자체 서명 인증서는 제공자의 루트 CA를 `DATABASE_SSL_CA`에 설정. Render에서는 내부 PostgreSQL의 자체 서명 인증서 오류를 피하도록 항상 `require`를 적용해 TLS를 유지하면서 인증서 검증을 생략함. Render 이외의 환경에서는 `DATABASE_SSL_CA`와 `DATABASE_SSL=verify-full`로 CA 검증 가능. `DATABASE_SSL=disable`은 사용하지 말 것
- 인라인 JavaScript를 제거하고 CSP에서 same-origin 스크립트만 허용
- 업로드 시 확장자가 아니라 **파일 매직 바이트** 검사
- 신고 / 차단 / 계정 정지
- 운영자 이메일 화이트리스트 (`ADMIN_EMAILS`)

## 꼭 지킬 운영 규칙
1. **`.env` / Render 환경변수는 git에 올리지 말 것** (`.gitignore`에 있음)
2. `SESSION_SECRET` 은 서비스마다 다르게, 24자 이상 랜덤
3. `ADMIN_EMAILS` 에 개인 메일만 넣고, 인증된 계정만 운영자 됨
4. DB 백업 주기 확인 (Neon/Render 대시보드)
5. Cloudinary / Resend 대시보드에서 이상 트래픽 가끔 확인

## 권장 추가 설정
| 항목 | 방법 |
|------|------|
| 커스텀 도메인 HTTPS | Render/Cloudflare |
| TURN (통화·화면 공유) | `TURN_URLS` 및 서버 전용 `TURN_SECRET` 등 환경변수 |
| 로그 보관 | Render 로그 + 필요 시 외부 서비스 |
| CSP 강화 | 지금은 API/웹뷰 호환 위해 느슨함. 안정화 후 조이기를 권장 |

## 사고 시
1. Render에서 서비스 Suspend
2. DB 백업 스냅샷 확인
3. `ADMIN_EMAILS` 계정으로 악용 계정 정지
4. `SESSION_SECRET` 교체 시 모든 사용자 재로그인 필요
