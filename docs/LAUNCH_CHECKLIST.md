# 공개 전 체크리스트

## 환경변수
- [ ] `NODE_ENV=production`
- [ ] `SESSION_SECRET` (긴 랜덤, 예시 값 아님)
- [ ] `DATABASE_URL`
- [ ] `RESEND_API_KEY` / `MAIL_FROM`
- [ ] `CONTACT_EMAIL`
- [ ] `ADMIN_EMAILS`
- [ ] Cloudinary 3종 (이미지/릴스 쓸 경우)

## 기능 스모크 테스트
- [ ] 회원가입 → 인증메일 → 로그인
- [ ] 프로필 수정
- [ ] 친구 요청 / 수락
- [ ] 1:1 메시지 + 이미지 미리보기
- [ ] 나와의 채팅 이미지 첨부
- [ ] 그룹 메시지
- [ ] 릴스 업로드 (설정 시)
- [ ] 신고 → 운영자 처리
- [ ] 차단
- [ ] 회원 탈퇴

## 보안/운영
- [ ] 약관·개인정보 페이지 문구/연락처 확인
- [ ] `/api/health` 응답 OK
- [ ] 로컬이 아닌 production URL 로 테스트
- [ ] DB 백업 켜짐
- [ ] 모르는 사람 소수 초대로 1~2일 관찰 후 확대

## 배포 후
```bash
npm run preflight   # 환경변수 검사
npm start
```
