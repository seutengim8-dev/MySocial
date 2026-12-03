# MySocial 개선 패키지

이 폴더에 있는 파일들을 다운로드해서 네 GitHub 레포에 업로드하면 된다.

## 포함된 파일

```
MySocial-improvements/
├── README.md                          ← 지금 보고 있는 파일
├── 01_REPO_CLEANUP_GUIDE.md           ← 레포 정리 방법
├── 02_PRIORITY_FIXES.md               ← 당장 손볼 우선순위 Top 5
├── lib/
│   ├── queued-writer.js               ← 쓰기 직렬화 유틸 (바로 사용 가능)
│   └── storage-example.js             ← 적용 예시 코드
├── tests/
│   └── queued-writer.test.js          ← 테스트
└── docs/
    └── DATABASE_MIGRATION_PLAN.md     ← 데이터 마이그레이션 현실적 로드맵
```

## 추천 적용 순서

1. **레포 정리**  
   `01_REPO_CLEANUP_GUIDE.md` 보고 구버전/패치/zip을 `archive/`로 옮겨라.

2. **QueuedWriter 적용**  
   - `lib/queued-writer.js`를 네 프로젝트 `lib/` 폴더에 복사
   - 기존 저장 로직에 `enqueue` 적용
   - 모든 저장 호출을 `await` 하고 실패 시 에러 응답

3. **테스트 돌려보기**  
   ```bash
   node --test tests/queued-writer.test.js
   ```

4. **마이그레이션은 그 다음에**  
   데이터 구조 바꾸기 전에 현재 쓰기라도 안전하게 만드는 게 우선이다.

## 주의
- 이 코드들은 **참고 + 시작점**이다. 네 현재 `server.js` / `db.js` 구조에 맞춰서 수정해야 한다.
- 프로덕션 DB에 바로 적용하지 말고, 로컬/스테이징에서 먼저 테스트해라.
- 백업 없이 마이그레이션 절대 하지 마라.

질문 있으면 말해. 같이 맞춰가자.
