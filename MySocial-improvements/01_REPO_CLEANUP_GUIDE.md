# MySocial 레포 정리 가이드

목표: "클론하면 바로 현재 버전 돌아간다" 상태로 만들기

## 1. 지금 당장 할 일 (추천 순서)

### Step 1. archive 폴더 만들기
```bash
mkdir -p archive/old-versions
mkdir -p archive/patches
mkdir -p archive/zips
```

### Step 2. 이동할 것들

**archive/old-versions 로 이동:**
- MySocial_4.4/
- MySocial-feature-expanded-admin-console/
- A_PR4-7_safe_to_upload/
- B_PR5_server-js_REVIEW_FIRST/
- C_PR8_public-sync-login-crash-polling/

**archive/patches 로 이동:**
- *.patch 파일들 전부
- age-gate.patch
- db.js.patch
- mysocial-*.patch

**archive/zips 로 이동:**
- *.zip 파일들 전부

### Step 3. 루트에 남겨야 할 핵심 파일들
- server.js
- db.js (또는 현재 사용 중인 DB 레이어)
- package.json
- package-lock.json (없으면 npm install 후 생성)
- .env.example
- .gitignore
- public/ 폴더 전체
- README.md (최신 버전으로 하나 정리)
- docs/ 폴더 (새로 만들 예정)

### Step 4. 삭제 후보 (확인 후)
- app.js.js (중복)
- README_UPDATE.md 같은 임시 파일
- 이미 적용된 패치 파일들
- 중복된 icon, manifest 파일들

## 2. 추천 최종 구조

```
MySocial/
├── server.js
├── db.js
├── package.json
├── package-lock.json
├── .env.example
├── .gitignore
├── README.md
├── public/
│   ├── index.html
│   ├── app.js
│   ├── sw.js
│   ├── manifest.webmanifest
│   └── ...
├── lib/
│   ├── queued-writer.js
│   └── repository.js          # (나중에)
├── docs/
│   ├── PRODUCTION_READINESS.md
│   ├── DATABASE_MIGRATION_PLAN.md
│   └── REPO_CLEANUP_GUIDE.md
├── scripts/
│   └── ...
├── tests/
│   └── ...
└── archive/                   # 구버전/패치 보관
    ├── old-versions/
    ├── patches/
    └── zips/
```

## 3. .gitignore 추천 내용

```gitignore
node_modules/
.env
.env.local
data/
public/uploads/
*.log
.DS_Store
.vscode/
.idea/
```

## 4. 정리 후 해야 할 것

1. `npm install` 해서 package-lock.json 생성
2. `npm start` 로 정상 동작 확인
3. 커밋 메시지 예시:
   ```
   chore: clean up repository structure

   - Move old versions and patches to archive/
   - Remove duplicate and temporary files
   - Keep only current runnable code at root
   ```

## 주의사항
- 실제 배포 중인 코드가 어떤 버전인지 확인하고 이동할 것
- 중요한 패치나 문서는 archive로 옮기기 전에 내용 백업
- 한 번에 다 지우지 말고, 먼저 이동 → 테스트 → 나중에 삭제
