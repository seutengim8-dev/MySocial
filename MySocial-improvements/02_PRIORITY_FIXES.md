# MySocial 당장 손봐야 할 우선순위 Top 5

## 1. 레포 정리 (가장 시급)
- 이유: 현재 코드가 뭔지 한눈에 안 보임. 협업/유지보수 불가능 수준.
- 할 일: `01_REPO_CLEANUP_GUIDE.md` 참고해서 archive로 이동 + 루트 정리
- 예상 시간: 1~2시간

## 2. 쓰기 경로 안전하게 만들기 (데이터 날아가는 거 방지)
- 현재 문제: 컬렉션 전체를 JSONB로 통째로 덮어쓰는 방식 + 일부 fire-and-forget 쓰기
- 할 일:
  1. `lib/queued-writer.js` 사용해서 같은 컬렉션 쓰기는 직렬화
  2. 모든 `save()` 호출을 await 하고 실패 시 에러 반환
  3. 라우트에서 저장 실패하면 클라이언트에 에러 응답
- 참고 파일: `lib/queued-writer.js` (이 폴더에 포함)

## 3. 기본 인증/권한 점검
- 체크리스트:
  - [ ] 모든 API에 로그인 여부 확인
  - [ ] 메시지/그룹/친구 관련 API에 ownership 체크
  - [ ] 관리자 API에 role 체크
  - [ ] rate-limit 적용 (특히 로그인, 메시지, 업로드, 신고)
  - [ ] CSRF 대응 (Origin/Host 검증 또는 CSRF 토큰)

## 4. 환경변수 & 보안 기본기
- `.env.example`에 필요한 변수 전부 명시
- `SESSION_SECRET` 충분히 긴 랜덤 값 사용
- 프로덕션에서 `NODE_ENV=production` + secure cookie 설정
- 로그에 비밀번호, OTP, 세션ID, 메시지 내용 안 찍히게

## 5. 최소한의 테스트 + 실행 확인
- `npm test` 가능하게 만들기 (Node 내장 test runner 사용)
- `npm run check:syntax` 같은 간단한 syntax 체크
- `/api/health` 엔드포인트에서 storage/media 상태 확인

---

### 추천 진행 순서
1. 레포 정리 → 커밋
2. queued-writer 적용 + 쓰기 await 처리 → 커밋
3. 인증/권한 점검 → 커밋
4. 테스트 추가 → 커밋
5. 그 다음에 데이터 마이그레이션 시작
