# MySocial 당장 손봐야 할 우선순위 Top 5

## 1. 레포 정리 (가장 시급)
- `CLEANUP_TODO.md` 참고

## 2. 쓰기 경로 안전하게 만들기
- `lib/queued-writer.js` 사용
- 모든 `save()` 호출을 await 하고 실패 시 에러 반환

## 3. 기본 인증/권한 점검
- 모든 API에 로그인 여부 확인
- ownership 체크
- rate-limit 적용

## 4. 환경변수 & 보안 기본기
- `.env.example` 정리
- SESSION_SECRET 충분히 긴 값 사용

## 5. 최소한의 테스트
- `npm test` / `npm run check:syntax` 사용
