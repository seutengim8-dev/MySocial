# server.js save() await 적용 가이드

`db.js`의 `save()`는 이제 실패 시 reject 된다.
아래 패턴으로 **중요한 API**만 고치면 된다. (전부 한 번에 안 해도 됨)

## 공통 패턴

### Before (위험)
```js
app.post("/api/something", (q,s)=>auth(q,s,()=>{
  // ... 데이터 수정 ...
  save("messages");
  s.json({ ok: true });
}));
```

### After (안전)
```js
app.post("/api/something", (q,s)=>auth(q,s,async()=>{
  try {
    // ... 데이터 수정 ...
    await save("messages");
    s.json({ ok: true });
  } catch (err) {
    console.error(err);
    s.status(500).json({ error: "저장에 실패했어. 다시 시도해 줘." });
  }
}));
```

## 우선순위별 수정 대상

### P0 — 꼭 고치기 (유저 데이터 손실 가능)
1. `POST /api/messages` — 메시지 전송
2. `PATCH /api/messages/:mid` — 메시지 수정
3. `DELETE /api/messages/:mid` — 메시지 삭제
4. `POST /api/friends/...` — 친구 요청
5. `PATCH` 친구 수락/거절
6. `POST /api/groups` — 그룹 생성
7. `POST /api/groups/:gid/messages` — 그룹 메시지
8. `POST /api/register` 완료 경로 / `login/verify` (이미 await 있는 부분 확인)
9. `PATCH /api/profile`
10. `POST /api/reels`, 릴스 좋아요/삭제
11. `POST /api/reports`
12. 차단/차단해제

### P1 — 있으면 좋음
- 푸시 구독/해제
- 알람 생성/삭제
- deviceTokens (일부는 이미 await)

### P2 — 안 해도 됨
- `save("calls")` → db.js에서 **VOLATILE**이라 실제로 저장 안 함
- `auth()` 안의 role 동기화 `save("users")` → 백그라운드로 둬도 큰 문제 없음
- setInterval 정리 작업

## 빠른 적용 팁
1. VS Code에서 `save("` 검색
2. `await` 없는 것 중 위 P0만 골라서
   - 핸들러를 `async ()=>{` 로 바꾸고
   - `await save(...)`
   - try/catch 추가
3. 한 기능씩 고치고 테스트

`snippets.md` 파일에 주요 라우트 Before/After 예시 넣어뒀다.
