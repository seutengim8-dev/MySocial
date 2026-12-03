# 주요 라우트 수정 스니펫 (복사해서 교체)

아래는 **Before → After** 형식이야.
server.js에서 해당 부분 찾아서 After로 바꿔 넣으면 된다.

---

## 1. 메시지 전송 POST /api/messages

**Before** (일부):
```js
db.messages.push(m);save("messages");sendPush(...)
```

**After 패턴** — 핸들러를 async로 바꾸고:
```js
app.post("/api/messages",(q,s)=>auth(q,s,async()=>{
  try{
    let to=clean(q.body.to,100),content=clean(q.body.content);
    if(!db.users.some(u=>u.id===to))return s.status(404).json({error:"사용자를 찾을 수 없어."});
    if(blockedEither(q.user.id,to))return s.status(403).json({error:"메시지를 보낼 수 없어."});
    if(!content&&!q.body.file)return s.status(400).json({error:"메시지를 입력해 줘."});
    let file=q.body.file&&typeof q.body.file==="object"&&typeof q.body.file.url==="string"&&isOwnMediaUrl(q.body.file.url)?{url:q.body.file.url.slice(0,300),name:clean(q.body.file.name,180)}:null;
    let m={id:id(),from:q.user.id,to,content,file,reactions:[],created_at:now(),read_at:null};
    db.messages.push(m);
    await save("messages");
    sendPush(to,{kind:"message",title:(q.user.display_name||"새 메시지"),body:clean(content,180)||"사진 또는 파일이 도착했어.",url:"/",tag:"message-"+m.id});
    s.status(201).json({message:publicMessage(m)});
  }catch(err){
    console.error(err);
    s.status(500).json({error:"메시지 저장에 실패했어. 다시 시도해 줘."});
  }
}));
```
(기존 sendPush 인자/응답 형식이 다르면 네 코드에 맞게 유지하고 `await save` + try/catch만 추가해도 됨)

---

## 2. 메시지 수정

**Before:**
```js
app.patch("/api/messages/:mid",(q,s)=>auth(q,s,()=>{...;m.content=content;m.edited_at=now();save("messages");s.json({message:m})}));
```

**After:**
```js
app.patch("/api/messages/:mid",(q,s)=>auth(q,s,async()=>{
  try{
    let m=db.messages.find(x=>x.id===q.params.mid&&x.from===q.user.id);
    if(!m)return s.status(404).json({error:"메시지를 찾을 수 없어."});
    if(m.deleted_at)return s.status(400).json({error:"삭제된 메시지는 수정할 수 없어."});
    let content=clean(q.body.content);
    if(!content)return s.status(400).json({error:"메시지를 입력해 줘."});
    if(Date.now()-new Date(m.created_at).getTime()>15*60*1000)return s.status(403).json({error:"메시지는 전송 후 15분까지만 수정할 수 있어."});
    m.content=content;m.edited_at=now();
    await save("messages");
    s.json({message:m});
  }catch(err){console.error(err);s.status(500).json({error:"저장에 실패했어. 다시 시도해 줘."});}
}));
```

---

## 3. 메시지 삭제

**After 패턴:**
```js
app.delete("/api/messages/:mid",(q,s)=>auth(q,s,async()=>{
  try{
    let m=db.messages.find(x=>x.id===q.params.mid&&x.from===q.user.id);
    if(!m)return s.status(404).json({error:"메시지가 없어."});
    if(m.deleted_at)return s.json({ok:true});
    const fileUrl=m.file&&m.file.url;
    m.file=null;m.reactions=[];m.deleted_at=now();m.content="삭제된 메시지입니다";
    await save("messages");
    if(fileUrl&&!mediaInUse(fileUrl,m))destroyMedia(fileUrl);
    s.json({ok:true});
  }catch(err){console.error(err);s.status(500).json({error:"저장에 실패했어. 다시 시도해 줘."});}
}));
```

---

## 4. 친구 요청

핸들러를 `async()=>{` 로 바꾸고:
```js
// ... 친구 로직 후
await save("friends");
s.json({friendship:f});
```
실패 시 try/catch로 500.

---

## 5. 그룹 생성 / 그룹 메시지

동일:
```js
await save("groups");
// 또는
await save("groupMessages");
```

---

## 6. 릴스 업로드 (이미 try/catch 있음)

```js
db.reels.push(r);
await save("reels");  // save → await save 만 추가
s.status(201).json({reel:r});
```

---

## 7. 신고

```js
db.reports.push({...});
await save("reports");
s.status(201).json({ok:true});
```
핸들러 async + try/catch.

---

## 참고: 고치지 않아도 되는 것
- `save("calls")` — db.js에서 volatile이라 실제 저장 안 함
- `auth()` 안의 `save("users")` — role 동기화, 백그라운드 OK
- 이미 `await save` 있는 곳 (login/verify, profile 일부, deviceTokens 등)
