# 레포 정리 해야 할 것들 (아직 남은 작업)

이 파일은 정리 체크리스트야. 아래 항목들 처리하면 지워도 됨.

## 이동 추천 (archive/ 폴더로)

### 구버전 폴더
- [ ] `A_PR4-7_safe_to_upload/`
- [ ] `B_PR5_server-js_REVIEW_FIRST/`
- [ ] `C_PR8_public-sync-login-crash-polling/`
- [ ] `MySocial_4.4/`
- [ ] `MySocial-feature-expanded-admin-console/`

### 패치 / zip
- [ ] `*.patch` 파일들
- [ ] `*.zip` 파일들
- [ ] `MySocial-feature-expanded-admin-console (1).zip`
- [ ] `MySocial_4.4_Stabilization.zip`

### 중복/임시 파일
- [ ] `app.js.js`
- [ ] `server.js.js`
- [ ] `README_UPDATE.md`
- [ ] 중복 README들 정리 (하나만 남기기)

## 이미 된 것
- [x] `lib/queued-writer.js` 추가
- [x] `.gitignore` 개선
- [x] `package.json`에 test / check:syntax 스크립트 추가
- [x] `docs/` 폴더 및 마이그레이션 계획 추가

## 정리 방법 예시
```bash
mkdir -p archive/old-versions archive/patches archive/zips

# 구버전 이동
mv A_PR4-7_safe_to_upload B_PR5_server-js_REVIEW_FIRST C_PR8_public-sync-login-crash-polling MySocial_4.4 MySocial-feature-expanded-admin-console archive/old-versions/

# 패치/zip 이동
mv *.patch archive/patches/
mv *.zip archive/zips/

# 중복 파일 삭제 (확인 후)
rm app.js.js server.js.js README_UPDATE.md
```
