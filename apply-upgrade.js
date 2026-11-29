/**
 * MySocial 4.5 -> 4.6 upgrade patcher
 * Run from the repository root: node apply-upgrade.js
 * Creates timestamped backups before changing files.
 */
const fs = require("fs");
const path = require("path");

const root = process.cwd();
const serverPath = path.join(root, "server.js");
const appPath = path.join(root, "public", "app.js");
const htmlPath = path.join(root, "public", "index.html");
const packagePath = path.join(root, "package.json");

for (const p of [serverPath, appPath, htmlPath, packagePath]) {
  if (!fs.existsSync(p)) throw new Error(`필수 파일이 없어: ${path.relative(root,p)}`);
}
let server = fs.readFileSync(serverPath, "utf8");
let app = fs.readFileSync(appPath, "utf8");
let html = fs.readFileSync(htmlPath, "utf8");
let pkg = JSON.parse(fs.readFileSync(packagePath, "utf8"));

if (!/^4\.5\./.test(pkg.version || "")) {
  throw new Error(`이 패치는 MySocial 4.5.x용이야. 현재 package.json 버전: ${pkg.version}`);
}
if (server.includes("MYSOCIAL_46_UPGRADE")) {
  throw new Error("이미 4.6 업그레이드가 적용된 것 같아. 중복 적용을 중단했어.");
}
const backupDir = path.join(root, `.mysocial-backup-${new Date().toISOString().replace(/[:.]/g,"-")}`);
fs.mkdirSync(backupDir, { recursive: true });
for (const p of [serverPath, appPath, htmlPath, packagePath]) {
  fs.copyFileSync(p, path.join(backupDir, path.basename(p)));
}
function between(src, start, end, replacement, label) {
  const a = src.indexOf(start);
  const b = src.indexOf(end, a + start.length);
  if (a < 0 || b < 0 || b <= a) throw new Error(`패치 위치를 찾지 못했어: ${label}`);
  return src.slice(0, a) + replacement + src.slice(b);
}
function once(src, oldText, newText, label) {
  const first = src.indexOf(oldText);
  if (first < 0 || src.indexOf(oldText, first + oldText.length) >= 0) {
    throw new Error(`정확히 한 곳에서 수정할 코드가 없어: ${label}`);
  }
  return src.slice(0, first) + newText + src.slice(first + oldText.length);
}

/* 1) Per-record PostgreSQL storage with automatic legacy JSONB migration.
   This avoids storing an entire collection in one JSONB row. */
const storage = String.raw`// MYSOCIAL_46_UPGRADE: normalized per-record persistence
const saveQueues={};
const recordKey=(k,x)=>String(x.id||(k==="presence"?x.user:k==="blocks"?String(x.owner)+":"+String(x.target):k+":"+JSON.stringify(x)));
const save=k=>{
  if(!keys.includes(k))return Promise.reject(new Error("Unknown storage collection"));
  if(!pool){fs.writeFileSync(path.join(DATA,k+".json"),JSON.stringify(db[k],null,2));return Promise.resolve();}
  saveQueues[k]=(saveQueues[k]||Promise.resolve()).then(async()=>{
    const client=await pool.connect();
    try{
      await client.query("BEGIN");
      const rows=db[k].map(x=>({id:recordKey(k,x),payload:x}));
      const ids=rows.map(x=>x.id);
      if(ids.length)await client.query("DELETE FROM mysocial_records WHERE collection=$1 AND NOT (record_id = ANY($2::text[]))",[k,ids]);
      else await client.query("DELETE FROM mysocial_records WHERE collection=$1",[k]);
      for(const row of rows){
        await client.query("INSERT INTO mysocial_records(collection,record_id,payload,updated_at) VALUES($1,$2,$3::jsonb,NOW()) ON CONFLICT(collection,record_id) DO UPDATE SET payload=EXCLUDED.payload,updated_at=NOW()",[k,row.id,JSON.stringify(row.payload)]);
      }
      await client.query("COMMIT");
    }catch(err){await client.query("ROLLBACK");console.error("DB 저장 실패:",k,err.message);throw err;}
    finally{client.release();}
  });
  return saveQueues[k];
};
async function initStorage(){
  if(!pool)return;
  await pool.query("CREATE TABLE IF NOT EXISTS mysocial_data (collection TEXT PRIMARY KEY,payload JSONB NOT NULL DEFAULT '[]'::jsonb,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
  await pool.query("CREATE TABLE IF NOT EXISTS mysocial_records (collection TEXT NOT NULL,record_id TEXT NOT NULL,payload JSONB NOT NULL,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(collection,record_id))");
  await pool.query("CREATE INDEX IF NOT EXISTS mysocial_records_created_idx ON mysocial_records(collection,(payload->>'created_at'))");
  await pool.query("CREATE INDEX IF NOT EXISTS mysocial_records_dm_from_idx ON mysocial_records((payload->>'from'),(payload->>'to'),(payload->>'created_at')) WHERE collection='messages'");
  for(const k of keys){
    const rows=await pool.query("SELECT payload FROM mysocial_records WHERE collection=$1 ORDER BY payload->>'created_at'",[k]);
    if(rows.rowCount){db[k]=rows.rows.map(r=>r.payload);continue;}
    const legacy=await pool.query("SELECT payload FROM mysocial_data WHERE collection=$1",[k]);
    if(legacy.rowCount&&Array.isArray(legacy.rows[0].payload))db[k]=legacy.rows[0].payload;
    const client=await pool.connect();
    try{
      await client.query("BEGIN");
      for(const item of db[k]){
        await client.query("INSERT INTO mysocial_records(collection,record_id,payload) VALUES($1,$2,$3::jsonb) ON CONFLICT(collection,record_id) DO NOTHING",[k,recordKey(k,item),JSON.stringify(item)]);
      }
      await client.query("COMMIT");
    }catch(e){await client.query("ROLLBACK");throw e;}finally{client.release();}
  }
}`;

server = between(server, "const saveQueues={};", "const cloudinaryEnabled=", storage + "\n", "PostgreSQL 저장소")

/* 2) Image/video uploads: allow-list, magic-byte checks, random server filenames. */
const uploadBlock = String.raw`// MYSOCIAL_46_UPGRADE: safer memory-first upload handling
const allowedUploadTypes=new Set(["image/jpeg","image/png","image/gif","image/webp","video/mp4","video/webm"]);
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:50*1024*1024,files:1},fileFilter:(req,file,cb)=>cb(null,allowedUploadTypes.has(file.mimetype))});
function detectUploadType(buffer){
  if(!Buffer.isBuffer(buffer))return null;
  if(buffer.length>=3&&buffer[0]===0xff&&buffer[1]===0xd8&&buffer[2]===0xff)return {mime:"image/jpeg",ext:".jpg",kind:"image"};
  if(buffer.length>=8&&buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return {mime:"image/png",ext:".png",kind:"image"};
  if(buffer.length>=6&&["GIF87a","GIF89a"].includes(buffer.subarray(0,6).toString()))return {mime:"image/gif",ext:".gif",kind:"image"};
  if(buffer.length>=12&&buffer.subarray(0,4).toString()==="RIFF"&&buffer.subarray(8,12).toString()==="WEBP")return {mime:"image/webp",ext:".webp",kind:"image"};
  if(buffer.length>=12&&buffer.subarray(4,8).toString()==="ftyp")return {mime:"video/mp4",ext:".mp4",kind:"video"};
  if(buffer.length>=4&&buffer.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3])))return {mime:"video/webm",ext:".webm",kind:"video"};
  return null;
}
async function storeUpload(file,expectedKind){
  const detected=detectUploadType(file.buffer);
  if(!detected||!allowedUploadTypes.has(detected.mime)||detected.kind!==expectedKind)throw new Error("허용되지 않는 파일 형식이야. 이미지(JPG/PNG/GIF/WEBP) 또는 영상(MP4/WEBM)만 올릴 수 있어.");
  if(cloudinaryEnabled){
    return new Promise((resolve,reject)=>{
      const stream=cloudinary.uploader.upload_stream({resource_type:detected.kind,folder:"mysocial",allowed_formats:[detected.ext.slice(1)]},(err,result)=>err?reject(err):resolve({url:result.secure_url,name:path.basename(file.originalname||"upload")+detected.ext}));
      stream.end(file.buffer);
    });
  }
  const filename=crypto.randomUUID()+detected.ext;
  fs.writeFileSync(path.join(PUB,"uploads",filename),file.buffer,{flag:"wx"});
  return {url:"/uploads/"+filename,name:path.basename(file.originalname||"upload")+detected.ext};
}
`;
server = between(server, "const upload=multer(", "const authLimiter=", uploadBlock, "업로드 보안")

/* 3) Registration requires email OTP before a user record/session is created. */
const registerBlock = String.raw`app.post("/api/register",authLimiter,async(q,s)=>{
  const email=clean(q.body.email,120).toLowerCase(),pw=q.body.password||"";
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return s.status(400).json({error:"이메일을 확인해 줘."});
  if(pw.length<8||pw.length>72)return s.status(400).json({error:"비밀번호는 8~72자여야 해."});
  if(q.body.over14!==true||q.body.agreeTerms!==true)return s.status(400).json({error:"필수 가입 동의가 필요해."});
  if(!emailOtpReady)return s.status(503).json({error:"회원가입 이메일 인증 설정이 필요해. RESEND_API_KEY와 MAIL_FROM을 확인해 줘."});
  if(db.users.some(u=>u.email===email))return s.status(409).json({error:"이미 가입된 이메일이야."});
  const passwordHash=await bcrypt.hash(pw,12),code=String(crypto.randomInt(0,1000000)).padStart(6,"0");
  try{await sendLoginCode(email,code);}catch(e){return s.status(503).json({error:e.message});}
  await new Promise((resolve,reject)=>q.session.regenerate(err=>err?reject(err):resolve()));
  q.session.loginChallenge={kind:"register",email,passwordHash,display_name:clean(q.body.displayName,30)||email.split("@")[0],terms_version:TERMS_VERSION,terms_agreed_at:now(),codeHash:crypto.createHash("sha256").update(code).digest("hex"),expiresAt:Date.now()+5*60*1000,attempts:0,lastSentAt:Date.now()};
  await new Promise((resolve,reject)=>q.session.save(err=>err?reject(err):resolve()));
  s.status(202).json({ok:true,requiresEmailVerification:true,message:"가입 인증번호를 이메일로 보냈어. 5분 안에 입력해 줘."});
});
app.post("/api/login",authLimiter,async(q,s)=>{
  const u=db.users.find(x=>x.email===clean(q.body.email,120).toLowerCase());
  if(!u||!await bcrypt.compare(q.body.password||"",u.passwordHash))return s.status(401).json({error:"이메일 또는 비밀번호가 맞지 않아."});
  if(u.suspended)return s.status(403).json({error:"이용이 정지된 계정이야."});
  if(!emailOtpReady)return s.status(503).json({error:"2단계 이메일 인증 설정이 필요해."});
  const code=String(crypto.randomInt(0,1000000)).padStart(6,"0");
  try{await sendLoginCode(u.email,code);}catch(e){return s.status(503).json({error:e.message});}
  await new Promise((resolve,reject)=>q.session.regenerate(err=>err?reject(err):resolve()));
  q.session.loginChallenge={kind:"login",userId:u.id,codeHash:crypto.createHash("sha256").update(code).digest("hex"),expiresAt:Date.now()+5*60*1000,attempts:0,lastSentAt:Date.now()};
  await new Promise((resolve,reject)=>q.session.save(err=>err?reject(err):resolve()));
  s.json({ok:true,requiresEmailVerification:true,message:"인증번호를 가입된 이메일로 보냈어. 5분 안에 입력해 줘."});
});
`;
server = between(server, 'app.post("/api/register"', 'app.post("/api/login/verify"', registerBlock, "회원가입/로그인 OTP")

const verifyBlock = String.raw`app.post("/api/login/verify",otpLimiter,async(q,s)=>{
  const c=q.session.loginChallenge;
  if(!c)return s.status(400).json({error:"진행 중인 인증이 없어. 다시 시작해 줘."});
  if(Date.now()>c.expiresAt){delete q.session.loginChallenge;return s.status(400).json({error:"인증번호가 만료됐어. 다시 시작해 줘."});}
  if(++c.attempts>5){delete q.session.loginChallenge;return s.status(429).json({error:"인증번호 입력 횟수를 초과했어."});}
  const code=clean(q.body.code,6),hash=crypto.createHash("sha256").update(code).digest("hex"),a=Buffer.from(hash),b=Buffer.from(c.codeHash);
  if(!/^\d{6}$/.test(code)||a.length!==b.length||!crypto.timingSafeEqual(a,b))return s.status(401).json({error:"인증번호가 올바르지 않아."});
  let u;
  if(c.kind==="register"){
    if(db.users.some(x=>x.email===c.email))return s.status(409).json({error:"이미 가입된 이메일이야. 로그인해 줘."});
    u={id:id(),email:c.email,passwordHash:c.passwordHash,display_name:c.display_name,role:"user",profile:{bio:"",avatar_emoji:"",theme:0},terms_version:c.terms_version,terms_agreed_at:c.terms_agreed_at,created_at:now()};
    db.users.push(u);
    await save("users");
  }else{
    u=db.users.find(x=>x.id===c.userId);
    if(!u||u.suspended)return s.status(401).json({error:"계정을 확인할 수 없어. 다시 로그인해 줘."});
  }
  await new Promise((resolve,reject)=>q.session.regenerate(err=>err?reject(err):resolve()));
  q.session.uid=u.id;
  await new Promise((resolve,reject)=>q.session.save(err=>err?reject(err):resolve()));
  s.json({user:safe(u)});
});
`;
server = between(server, 'app.post("/api/login/verify"', 'app.post("/api/login/resend"', verifyBlock, "OTP 인증 완료")

const resendBlock = String.raw`app.post("/api/login/resend",otpLimiter,async(q,s)=>{
  const c=q.session.loginChallenge;
  if(!c)return s.status(400).json({error:"진행 중인 인증이 없어. 다시 시작해 줘."});
  if(Date.now()-c.lastSentAt<60*1000)return s.status(429).json({error:"인증번호는 1분 후에 다시 보낼 수 있어."});
  const u=c.kind==="register"?null:db.users.find(x=>x.id===c.userId);
  if(c.kind!=="register"&&(!u||u.suspended)){delete q.session.loginChallenge;return s.status(404).json({error:"계정을 찾을 수 없어."});}
  const to=c.kind==="register"?c.email:u.email;
  const code=String(crypto.randomInt(0,1000000)).padStart(6,"0");
  try{await sendLoginCode(to,code);}catch(e){return s.status(503).json({error:e.message});}
  c.codeHash=crypto.createHash("sha256").update(code).digest("hex");c.expiresAt=Date.now()+5*60*1000;c.attempts=0;c.lastSentAt=Date.now();
  s.json({ok:true,message:"새 인증번호를 이메일로 보냈어."});
});
`;
server = between(server, 'app.post("/api/login/resend"', 'app.post("/api/logout"', resendBlock, "OTP 재전송")

/* 4) Strict profile allow-list; message history API returns bounded pages. */
server = once(server,
'app.patch("/api/profile",(q,s)=>auth(q,s,()=>{q.user.display_name=clean(q.body.display_name,30)||q.user.display_name;q.user.profile={...q.user.profile,...q.body.profile};save("users");s.json({user:safe(q.user)});}));',
String.raw`app.patch("/api/profile",(q,s)=>auth(q,s,async()=>{
  q.user.display_name=clean(q.body.display_name,30)||q.user.display_name;
  const p=q.body.profile&&typeof q.body.profile==="object"?q.body.profile:{};
  q.user.profile={...(q.user.profile||{}),bio:clean(p.bio,160),avatar_emoji:clean(p.avatar_emoji,8),theme:Number.isInteger(p.theme)&&p.theme>=0&&p.theme<=5?p.theme:0};
  await save("users");s.json({user:safe(q.user)});
}));`, "프로필 필드 검증");

server = once(server,
'app.get("/api/messages/:uid",(q,s)=>auth(q,s,()=>{let a=db.messages.filter(m=>(m.from===q.user.id&&m.to===q.params.uid)||(m.from===q.params.uid&&m.to===q.user.id));a.filter(m=>m.to===q.user.id&&!m.read_at).forEach(m=>m.read_at=now());save("messages");s.json({messages:a})}));',
String.raw`app.get("/api/messages/:uid",(q,s)=>auth(q,s,async()=>{
  const peer=q.params.uid;
  if(!db.users.some(u=>u.id===peer))return s.status(404).json({error:"사용자를 찾을 수 없어."});
  if(blockedEither(q.user.id,peer))return s.status(403).json({error:"대화에 접근할 수 없어."});
  const limit=Math.min(100,Math.max(1,Number.parseInt(q.query.limit,10)||50));
  const before=q.query.before?new Date(q.query.before):null;
  if(before&&!Number.isFinite(before.getTime()))return s.status(400).json({error:"페이지 커서가 올바르지 않아."});
  const all=db.messages.filter(m=>(m.from===q.user.id&&m.to===peer)||(m.from===peer&&m.to===q.user.id)).sort((a,b)=>new Date(b.created_at)-new Date(a.created_at));
  const filtered=before?all.filter(m=>new Date(m.created_at)<before):all;
  const page=filtered.slice(0,limit),hasMore=filtered.length>limit;
  page.filter(m=>m.to===q.user.id&&!m.read_at).forEach(m=>m.read_at=now());
  if(page.some(m=>m.to===q.user.id))await save("messages");
  page.reverse();
  s.json({messages:page,hasMore,nextCursor:page[0]?.created_at||null});
}));`, "메시지 페이지네이션")

/* 5) Friend request state machine; remove duplicate legacy GET/POST handlers later in file. */
server = once(server,
'app.get("/api/friends",(q,s)=>auth(q,s,()=>s.json({friendships:db.friends.filter(f=>f.from===q.user.id||f.to===q.user.id)})));',
String.raw`app.get("/api/friends",(q,s)=>auth(q,s,()=>s.json({friendships:db.friends.filter(f=>(f.from===q.user.id||f.to===q.user.id)&&["pending","accepted"].includes(f.status))})));`, "친구 목록")
server = once(server,
'app.post("/api/friends/:uid",(q,s)=>auth(q,s,()=>{if(q.params.uid===q.user.id||!db.users.some(u=>u.id===q.params.uid)||blockedEither(q.user.id,q.params.uid))return s.status(400).json({error:"친구 요청을 보낼 수 없어."});let f=db.friends.find(x=>(x.from===q.user.id&&x.to===q.params.uid)||(x.to===q.user.id&&x.from===q.params.uid));if(f){if(f.to===q.user.id)f.status="accepted";else return s.status(409).json({error:"이미 친구 요청을 보냈어."})}else{f={id:id(),from:q.user.id,to:q.params.uid,status:"pending"};db.friends.push(f)}save("friends");s.json({friendship:f})}));',
String.raw`app.post("/api/friends/:uid",(q,s)=>auth(q,s,async()=>{
  const target=q.params.uid;
  if(target===q.user.id||!db.users.some(u=>u.id===target&&!u.suspended)||blockedEither(q.user.id,target))return s.status(400).json({error:"친구 요청을 보낼 수 없어."});
  let f=db.friends.find(x=>(x.from===q.user.id&&x.to===target)||(x.from===target&&x.to===q.user.id));
  if(f?.status==="accepted")return s.json({friendship:f,alreadyFriends:true});
  if(f?.status==="pending"){
    if(f.to===q.user.id){f.status="accepted";f.accepted_at=now();await save("friends");return s.json({friendship:f,accepted:true});}
    return s.status(409).json({error:"이미 친구 요청을 보냈어."});
  }
  if(f){f.from=q.user.id;f.to=target;f.status="pending";f.created_at=now();delete f.accepted_at;}
  else{f={id:id(),from:q.user.id,to:target,status:"pending",created_at:now()};db.friends.push(f);}
  await save("friends");s.status(201).json({friendship:f});
}));`, "친구 요청 상태")
/* Remove second duplicate GET and POST route definitions, preserving PATCH handler. */
server = server.replace(/\napp\.get\("\/api\/friends",\(q,s\)=>auth\(q,s,\(\)=>s\.json\(\{friendships:db\.friends\.filter\(f=>f\.from===q\.user\.id\|\|f\.to===q\.user\.id\)\}\)\)\);\napp\.patch\("\/api\/friends\/:fid"/,
'\napp.patch("/api/friends/:fid"');
if (server.includes('app.post("/api/friends/:uid"') && (server.match(/app\.post\("\/api\/friends\/:uid"/g)||[]).length > 1) {
  server = server.replace(/\napp\.post\("\/api\/friends\/:uid"[\s\S]*?\}\)\);\n(?=\s*app\.get\("\/api\/self-messages")/, "\n");
}

/* 6) Validate uploaded bytes, not just the client-supplied MIME type. */
server = once(server,
'const saved=await storeUpload(q.file,"auto");s.json(saved);',
'const saved=await storeUpload(q.file,"image");s.json(saved);', "이미지 업로드 검증")
server = once(server,
'if(!q.file.mimetype.startsWith("video/"))return s.status(400).json({error:"영상만 올릴 수 있어."});',
'if(detectUploadType(q.file.buffer)?.kind!=="video")return s.status(400).json({error:"실제 영상 파일(MP4/WEBM)만 올릴 수 있어."});', "릴스 파일 검증")
server = once(server,
'const saved=await storeUpload(q.file,"video");',
'const saved=await storeUpload(q.file,"video");', "영상 저장 호출") // explicit guard: keeps expected call present

/* 7) Push subscription validation and self-test endpoint. */
server = once(server,
'app.post("/api/push/subscribe",(q,s)=>auth(q,s,()=>{if(!vapidReady)return s.status(503).json({error:"서버 푸시 설정이 아직 완료되지 않았어."});const sub=q.body.subscription;if(!sub||!sub.endpoint||!sub.keys)return s.status(400).json({error:"푸시 구독 정보가 올바르지 않아."});db.pushSubscriptions=db.pushSubscriptions.filter(x=>!(x.user===q.user.id&&x.subscription?.endpoint===sub.endpoint));db.pushSubscriptions.push({id:id(),user:q.user.id,subscription:sub,created_at:now()});save("pushSubscriptions");s.json({ok:true})}));',
String.raw`app.post("/api/push/subscribe",(q,s)=>auth(q,s,async()=>{
  if(!vapidReady)return s.status(503).json({error:"서버 푸시 설정이 아직 완료되지 않았어."});
  const sub=q.body.subscription;
  let endpoint;
  try{endpoint=new URL(sub?.endpoint||"");}catch{return s.status(400).json({error:"푸시 구독 주소가 올바르지 않아."});}
  if(endpoint.protocol!=="https:"||!sub?.keys?.p256dh||!sub?.keys?.auth)return s.status(400).json({error:"푸시 구독 정보가 올바르지 않아."});
  db.pushSubscriptions=db.pushSubscriptions.filter(x=>!(x.user===q.user.id&&x.subscription?.endpoint===sub.endpoint));
  db.pushSubscriptions.push({id:id(),user:q.user.id,subscription:sub,created_at:now()});
  await save("pushSubscriptions");s.json({ok:true});
}));`, "푸시 구독 검증")
const pushDelete = 'app.delete("/api/push/subscribe",(q,s)=>auth(q,s,()=>{const endpoint=q.body.endpoint;db.pushSubscriptions=db.pushSubscriptions.filter(x=>!(x.user===q.user.id&&x.subscription?.endpoint===endpoint));save("pushSubscriptions");s.json({ok:true})}));';
server = once(server, pushDelete, pushDelete + String.raw`
app.post("/api/push/test",(q,s)=>auth(q,s,()=>{
  if(!canPush(q.user.id))return s.status(503).json({error:"이 계정에 등록된 푸시 기기가 없어. 🔔 버튼에서 먼저 알림을 켜 줘."});
  sendPush(q.user.id,{kind:"test",title:"MySocial 알림 테스트",body:"푸시 알림이 정상적으로 연결되어 있어!",url:"/",tag:"mysocial-test-"+Date.now()});
  s.json({ok:true,message:"테스트 알림을 전송했어."});
}));`, "푸시 테스트 API")

/* 8) Client: registration OTP, paginated DM history, friend refresh, push test. */
app = once(app,
'try{me=(await api("/api/register",{method:"POST",body:JSON.stringify({email:$("email").value,password:$("password").value,displayName:$("displayName").value,over14:true,agreeTerms:true})})).user;enter()}catch(e){$("authMsg").textContent=e.message}',
'try{const d=await api("/api/register",{method:"POST",body:JSON.stringify({email:$("email").value,password:$("password").value,displayName:$("displayName").value,over14:$("agreeAge").checked,agreeTerms:$("agreeTerms").checked})});$("otpBox").classList.remove("hidden");$("otpCode").value="";$("otpCode").focus();$("authMsg").textContent=d.message||"가입 인증번호를 보냈어."}catch(e){$("authMsg").textContent=e.message}', "회원가입 프론트엔드")
app = once(app,
'$("otpVerify").onclick=async()=>{try{me=(await api("/api/login/verify",{method:"POST",body:JSON.stringify({code:$("otpCode").value.trim()})})).user;enter()}catch(e){$("authMsg").textContent=e.message}};',
'$("otpVerify").onclick=async()=>{try{me=(await api("/api/login/verify",{method:"POST",body:JSON.stringify({code:$("otpCode").value.trim()})})).user;enter()}catch(e){$("authMsg").textContent=e.message}};', "OTP UI")
/* Add an older-message control immediately before the message list. */
if (!html.includes('id="loadOlderMessages"')) {
  html = once(html, '<div id="messages" class="messages">', '<button id="loadOlderMessages" class="ghost mini hidden" type="button">이전 메시지 불러오기</button><div id="messages" class="messages">', "이전 메시지 버튼");
}
app = once(app,
'async function loadDM(){if(!active)return;paint((await api("/api/messages/"+active.id)).messages)}',
String.raw`let dmRows=[],dmCursor=null,dmHasMore=false,dmLoadingOlder=false;
async function loadDM(){
  if(!active)return;
  const d=await api("/api/messages/"+active.id+"?limit=50");
  dmRows=d.messages;dmCursor=d.nextCursor;dmHasMore=!!d.hasMore;
  $("loadOlderMessages").classList.toggle("hidden",!dmHasMore);
  paint(dmRows);
}
$("loadOlderMessages").onclick=async()=>{
  if(!active||!dmHasMore||!dmCursor||dmLoadingOlder)return;
  dmLoadingOlder=true;const box=$("messages"),oldHeight=box.scrollHeight,oldTop=box.scrollTop;
  try{
    const d=await api("/api/messages/"+active.id+"?limit=50&before="+encodeURIComponent(dmCursor));
    dmRows=[...d.messages,...dmRows];dmCursor=d.nextCursor;dmHasMore=!!d.hasMore;
    $("loadOlderMessages").classList.toggle("hidden",!dmHasMore);
    paint(dmRows);box.scrollTop=box.scrollHeight-oldHeight+oldTop;
  }catch(e){toast(e.message)}finally{dmLoadingOlder=false;}
};`, "DM 페이지네이션 UI")
app = once(app,
'await api("/api/push/subscribe",{method:"POST",body:JSON.stringify({subscription:sub})});toast("이 기기에서 푸시 알림을 받을 수 있어!")',
'await api("/api/push/subscribe",{method:"POST",body:JSON.stringify({subscription:sub})});try{await api("/api/push/test",{method:"POST"})}catch{}toast("푸시 구독을 저장했어. 잠시 후 테스트 알림을 확인해 줘!")', "푸시 테스트 연결")
app = once(app,
'$("railFriends").onclick=async()=>{let f=(await api("/api/friends")).friendships;toast(f.length?`친구 요청/친구 ${f.length}건`:"아직 친구가 없어.")};',
'$("railFriends").onclick=async()=>{await loadFriends();toast("친구 목록과 받은 요청을 새로고침했어.")};', "친구 새로고침")
pkg.version = "4.6.0";
pkg.scripts = pkg.scripts || {};
pkg.scripts["check:syntax"] = "node --check server.js && node --check public/app.js";

fs.writeFileSync(serverPath, server);
fs.writeFileSync(appPath, app);
fs.writeFileSync(htmlPath, html);
fs.writeFileSync(packagePath, JSON.stringify(pkg, null, 2) + "\n");
console.log("MySocial 4.6 업그레이드 적용 완료!");
console.log("백업 폴더:", path.basename(backupDir));
console.log("다음 명령을 실행해 줘: npm run check:syntax");
console.log("그다음 로컬에서 npm start로 로그인/회원가입/업로드/친구/메시지/푸시를 테스트해 줘.");
