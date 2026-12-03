# MySocial Database Migration Status

## 현재 상태 (2026-12 기준)

**이미 적용된 것**
- 컬렉션별 정규화 테이블 (`ms_users`, `ms_messages`, ...)
- 바뀐 행만 INSERT/UPDATE/DELETE 하는 diff 저장
- 컬렉션별 쓰기 큐 (직렬화)
- 예전 `mysocial_data` JSONB → 새 테이블 자동 이전 (`legacy_import_v1`)
- 이메일 중복 계정 처리
- `save()` 실패 시 호출자에게 에러 전파 (최근 수정)

**아직 남은 것**
- 서버 코드(`server.js`)에서 중요한 `save()` 호출을 모두 `await` 하고 실패 시 적절한 HTTP 에러 반환
- 메모리 배열(`db.users` 등)을 직접 수정하는 구조를 repository 패턴으로 점진 분리 (장기)
- 다중 인스턴스 환경에서의 동시성 (지금은 단일 인스턴스 전제)

## save() 사용 규칙

```js
// 좋은 예
try {
  // ... db.messages.push(...) 등 수정 ...
  await save("messages");
  res.json({ ok: true });
} catch (err) {
  console.error(err);
  res.status(500).json({ error: "저장에 실패했어. 다시 시도해 줘." });
}

// 나쁜 예 (에러를 무시함)
save("messages");  // await 없음
res.json({ ok: true });
```

## 다음 권장 작업
1. `server.js`에서 `save(` 호출하는 곳을 찾아서, 중요한 경로(가입/로그인/메시지/친구/업로드 등)는 `await` + try/catch 처리
2. 백업/복원 절차 문서화 및 한 번 연습
3. 유저가 늘어나기 전에 부하 테스트
