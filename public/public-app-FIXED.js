const $=id=>document.getElementById(id);let me=null,users=[],searchResults=[],searchSeq=0,active=null,groups=[],groupInvites=[],friendUsers=[],friendIds=new Set(),activeGroup=null,poll,rtc=null,callId=null,callRole=null,remoteIceSeen=0,muted=false,seenIncoming=null;
let pollBusy=false,lastPaintKey=null,lastPaintSignatures=new Map(),conversationSnapshot=[];
async function api(url,opt={}){let r=await fetch(url,{...opt,headers:{"Content-Type":"application/json",...(opt.headers||{})}}),d=await r.json().catch(()=>({}));if(r.status===401&&me&&!window.__msAuthExpired){window.__msAuthExpired=true;setTimeout(()=>location.reload(),0)}if(!r.ok)throw Error(d.error||"요청 실패");return d}
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function toast(t){$("toasts").textContent=t;$("toasts").className="toast";setTimeout(()=>$("toasts").className="",2500)}
async function syncExistingPush(){try{if(!me||!('serviceWorker'in navigator)||!('PushManager'in window)||!('Notification'in window)||Notification.permission!=="granted")return;const k=await api("/api/push/public-key");if(!k.enabled)return;const reg=await navigator.serviceWorker.ready;const sub=await reg.pushManager.getSubscription();if(sub)await api("/api/push/subscribe",{method:"POST",body:JSON.stringify({subscription:sub})});}catch(e){console.warn("푸시 구독 동기화 실패:",e.message)}}
let nativePushListenersReady=false;
// APK에 google-services.json(Firebase 설정)이 포함된 빌드에서만 네이티브 푸시를 켠다.
// 설정 없이 register()를 호출하면 Firebase 미초기화 예외로 앱 프로세스가 즉시 종료된다.
const NATIVE_PUSH_ENABLED=true;
async function registerNativePush(){
 try{
  const cap=window.Capacitor,plugin=cap?.Plugins?.PushNotifications;
  if(!NATIVE_PUSH_ENABLED||!cap||!plugin||!['android','ios'].includes(cap.getPlatform?.()))return;
  if(!nativePushListenersReady){
   nativePushListenersReady=true;
   await plugin.addListener('registration',async token=>{
    try{await api('/api/native/register',{method:'POST',body:JSON.stringify({platform:cap.getPlatform(),token:token.value})})}
    catch(e){console.warn('Native push token 저장 실패:',e.message)}
   });
   await plugin.addListener('registrationError',e=>console.warn('Native push 등록 실패:',e));
   await plugin.addListener('pushNotificationActionPerformed',event=>{
    const data=event.notification?.data||{};
    const appPath=(path)=>['android','ios'].includes(cap.getPlatform?.())?path.replace(/^\/app(?=[?#]|$)/,'/'):path;
    if(data.callId)location.href=appPath('/app')+'?incomingCall='+encodeURIComponent(data.callId);
    else if(data.url)location.href=appPath(data.url);
   });
  }
  let permission=await plugin.checkPermissions();
  if(permission.receive!=='granted')permission=await plugin.requestPermissions();
  if(permission.receive==='granted')await plugin.register();
 }catch(e){console.warn('Native push 초기화 실패:',e.message)}
}
function enter(){ if("serviceWorker"in navigator){navigator.serviceWorker.register("/sw.js").then(()=>syncExistingPush()).catch(()=>{});} registerNativePush(); $("authView").classList.add("hidden");$("appView").classList.remove("hidden");$("topName").textContent=me.display_name;$("meName").textContent=me.display_name;$("adminBtn").classList.toggle("hidden",me.role!=="admin");syncApp();clearInterval(poll);poll=setInterval(syncApp,2500)}
// 2.5초마다 모든 것을 다시 받아오면 무료 인스턴스(0.1 CPU)가 금방 막힌다.
// 대화/수신 전화는 2.5초, 목록은 10초, 접속 신호는 15초로 나눈다.
let pollTick=0;
async function syncApp(){
 if(!me)return;
 if(document.visibilityState==="hidden"){
  if(callId&&!pollBusy){pollBusy=true;try{await Promise.all([syncCall().catch(()=>{}),heartbeat()])}finally{pollBusy=false}}
  return;
 }
 if(pollBusy)return;
 pollBusy=true;
 pollTick++;
 const slow=pollTick%4===1,beat=pollTick%6===1;
 const runTask=async(label,task)=>{try{await task()}catch(e){console.warn(label,e.message)}};
 const loadActiveChat=()=>active?loadDM(true):activeGroup?loadGroupMessages(true):$("chatTitle").textContent==="나와의 채팅"?loadSelfNotes(true):Promise.resolve();
 try{
  const tasks=[
   runTask("대화 갱신 실패:",loadActiveChat),
   runTask("통화 알림 갱신 실패:",checkCallInbox),
   runTask("통화 상태 갱신 실패:",syncCall)
  ];
  if(slow)tasks.push(runTask("목록 갱신 실패:",refresh));
  if(beat)tasks.push(runTask("상태 갱신 실패:",heartbeat));
  await Promise.all(tasks);
 }finally{pollBusy=false}
}
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"&&me){pollTick=0;syncApp()}});
async function refresh(){try{let g=await api("/api/groups");groups=g.groups;groupInvites=g.invites||[];renderUsers();renderGroups();renderGroupInvites();await renderRecent()}catch{}}
function trustedToken(){try{return localStorage.getItem("msTrustedToken")||""}catch{return""}}
function saveTrustedToken(t){if(!t)return;try{localStorage.setItem("msTrustedToken",t)}catch{}}
async function login(){$("signupExtra").classList.add("hidden");try{const d=await api("/api/login",{method:"POST",body:JSON.stringify({email:$("email").value,password:$("password").value,deviceToken:trustedToken()||undefined})});saveTrustedToken(d.deviceToken);if(d.user){me=d.user;enter();return}if(d.requiresEmailVerification){$("otpBox").classList.remove("hidden");$("authMsg").textContent=d.message||"인증번호를 보냈어.";$("otpCode").value="";$("otpCode").focus()}}catch(e){$("authMsg").textContent=e.message}}
$("signIn").onclick=login;
let tsWidgetId=null,tsToken="",tsEnabled=false;
function resetTurnstile(){tsToken="";if(window.turnstile&&tsWidgetId!==null){try{window.turnstile.reset(tsWidgetId)}catch{}}}
async function setupTurnstile(){
 if(tsWidgetId!==null||tsEnabled)return;
 try{
  const c=await api("/api/auth/config");
  const key=c.turnstileSiteKey;if(!key)return;
  tsEnabled=true;$("turnstileBox").classList.remove("hidden");
  const render=()=>{if(window.turnstile&&tsWidgetId===null)tsWidgetId=window.turnstile.render("#turnstileBox",{sitekey:key,callback:t=>{tsToken=t},expired:()=>{tsToken=""}})};
  if(window.turnstile)return render();
  const s=document.createElement("script");s.src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";s.async=true;s.onload=render;document.head.appendChild(s);
 }catch(e){console.warn("보안 확인 설정 실패:",e.message)}
}
$("signUp").onclick=async()=>{
 if($("signupExtra").classList.contains("hidden")){$("otpBox").classList.add("hidden");$("signupExtra").classList.remove("hidden");$("authMsg").textContent="표시 이름을 정하고 동의 항목을 확인한 뒤 다시 눌러줘.";setupTurnstile();return}
 if(!$("birthDate").value||!$("agreeTerms").checked){$("authMsg").textContent="생년월일과 필수 동의 항목을 확인해 줘.";return}
 if(tsEnabled&&!tsToken){$("authMsg").textContent="보안 확인을 마친 뒤 다시 눌러 줘.";return}
 try{
  const body={email:$("email").value,password:$("password").value,displayName:$("displayName").value,birthDate:$("birthDate").value,agreeTerms:true,turnstileToken:tsToken||undefined};
  if(!tsEnabled){
   // 캡차 키가 없을 때는 브라우저 연산 챌린지로 가입 요청 비용을 올린다. (외부 계정 불필요)
   if(!window.MySocialPow)throw Error("보안 확인 모듈을 불러오지 못했어. 새로고침 후 다시 시도해 줘.");
   $("authMsg").textContent="보안 확인 중이야...";
   const c=await api("/api/auth/challenge"),nonce=await window.MySocialPow.solve(c.token,c.difficulty);
   if(nonce===null)throw Error("보안 확인에 실패했어. 다시 시도해 줘.");
   body.powToken=c.token;body.powNonce=nonce;
  }
  const d=await api("/api/register",{method:"POST",body:JSON.stringify(body)});
  if(d.user){me=d.user;enter();return}
  $("signupExtra").classList.add("hidden");$("otpBox").classList.remove("hidden");
  $("authMsg").textContent=d.message||"입력한 이메일로 안내 메일을 보냈어. 메일 내용을 확인해 줘.";
  $("otpCode").value="";$("otpCode").focus();
 }catch(e){$("authMsg").textContent=e.message;resetTurnstile()}
};
{const latestBirth=new Date();latestBirth.setUTCFullYear(latestBirth.getUTCFullYear()-14);$("birthDate").max=latestBirth.toISOString().slice(0,10)}
$("otpVerify").onclick=async()=>{try{const d=await api("/api/login/verify",{method:"POST",body:JSON.stringify({code:$("otpCode").value.trim()})});saveTrustedToken(d.deviceToken);me=d.user;enter()}catch(e){$("authMsg").textContent=e.message}};
$("otpResend").onclick=async()=>{try{const d=await api("/api/login/resend",{method:"POST"});$("authMsg").textContent=d.message||"다시 보냈어."}catch(e){$("authMsg").textContent=e.message}};
$("logoutBtn").onclick=async()=>{await api("/api/logout",{method:"POST"});location.reload()};
function renderOperators(){const ops=searchResults.filter(u=>u.role==="admin");$("operatorSection").classList.toggle("hidden",!ops.length);$("operatorList").innerHTML=ops.map(u=>`<div class="userrow" data-op="${u.id}"><div class="avatar">🛡️</div><div class="meta"><strong>${esc(u.display_name)}</strong></div></div>`).join("");document.querySelectorAll("[data-op]").forEach(x=>x.onclick=()=>choose(searchResults.find(u=>u.id===x.dataset.op)))}
function renderUsers(){
 renderOperators();const term=$("userSearch").value.trim();
 if(!term){$("userList").innerHTML='<p class="sub">사용자 이름을 검색하면 결과가 표시돼.</p>';return;}
 $("userList").innerHTML=searchResults.map(u=>'<div class="userrow" data-u="'+u.id+'"><div class="avatar">'+esc(u.profile?.avatar_emoji||u.display_name[0])+'</div><div class="meta"><strong>'+esc(u.display_name)+'</strong><small class="preview">'+(onlineIds?.has(u.id)?"🟢 온라인":"⚪ 오프라인")+' · '+esc(u.profile?.bio||"대화 시작하기")+'</small></div></div>').join("")||'<p class="sub">검색 결과가 없어.</p>';
 document.querySelectorAll("[data-u]").forEach(x=>x.onclick=()=>choose(searchResults.find(u=>u.id===x.dataset.u)));
}
$("userSearch").oninput=async()=>{
 const term=$("userSearch").value.trim(),seq=++searchSeq;
 if(!term){searchResults=[];renderUsers();return;}
 $("userList").innerHTML='<p class="sub">검색 중...</p>';
 try{const d=await api("/api/users?search="+encodeURIComponent(term));if(seq!==searchSeq)return;searchResults=d.users;users=[...new Map([...users,...searchResults].map(u=>[u.id,u])).values()];renderUsers()}
 catch(e){if(seq===searchSeq)$("userList").innerHTML='<p class="sub">검색을 불러오지 못했어.</p>'}
};
// 모바일: 목록 화면 ↔ 채팅 화면 전환 (데스크톱에서는 CSS가 두 패널을 같이 보여줌)
function openChat(){$("appView").classList.add("chat-open")}
$("backBtn").onclick=()=>{active=null;activeGroup=null;$("chatTitle").textContent="대화를 선택해 줘";$("chatSub").textContent="대화 상대를 선택해";["friendBtn","unfriendBtn","blockBtn","reportBtn","callBtn"].forEach(x=>$(x).classList.add("hidden"));$("messageInput").disabled=$("sendBtn").disabled=$("attachBtn").disabled=true;$("messages").innerHTML='<div class="empty">대화 상대를 선택하면 대화를 시작할 수 있어.</div>';$("appView").classList.remove("chat-open")};
function renderGroups(){$("groupList").innerHTML=groups.map(g=>`<div class="userrow" data-g="${g.id}">👥 ${esc(g.name)}</div>`).join("")||'<p class="sub">그룹이 없어.</p>';document.querySelectorAll("[data-g]").forEach(x=>x.onclick=()=>chooseGroup(groups.find(g=>g.id===x.dataset.g)))}
function renderGroupInvites(){
 $("groupInvites").innerHTML=groupInvites.map(i=>`<div class="userrow"><div class="meta"><strong>👥 ${esc(i.name)}</strong><small class="preview">${esc(i.invitedByName||i.ownerName||"친구")} 님의 초대</small></div><button class="mini" data-gi-accept="${i.id}">수락</button><button class="ghost mini" data-gi-decline="${i.id}">거절</button></div>`).join("");
 document.querySelectorAll("[data-gi-accept]").forEach(b=>b.onclick=async()=>{try{const d=await api(`/api/groups/${b.dataset.giAccept}/invite/accept`,{method:"POST"});await refresh();chooseGroup(d.group);toast("그룹에 참여했어!")}catch(e){toast(e.message)}});
 document.querySelectorAll("[data-gi-decline]").forEach(b=>b.onclick=async()=>{try{await api(`/api/groups/${b.dataset.giDecline}/invite/decline`,{method:"POST"});await refresh()}catch(e){toast(e.message)}});
}
async function renderRecent(){
 let out=[];
 try{const d=await api("/api/conversations");conversationSnapshot=d.conversations;out=conversationSnapshot.filter(c=>c.person&&c.last).map(c=>({u:c.person,m:c.last}));users=[...new Map([...users,...out.map(x=>x.u)].map(u=>[u.id,u])).values()]}catch{}
 $("conversationList").innerHTML=out.sort((a,b)=>b.m.created_at.localeCompare(a.m.created_at)).map(x=>'<div class="userrow" data-r="'+x.u.id+'"><div class="avatar">'+esc(x.u.display_name[0])+'</div><div class="meta"><strong>'+esc(x.u.display_name)+'</strong><small class="preview">'+esc(x.m.content)+'</small></div></div>').join("")||"대화가 아직 없어.";
 document.querySelectorAll("[data-r]").forEach(x=>x.onclick=()=>choose(out.find(v=>v.u.id===x.dataset.r)?.u));
}
async function choose(u){if(!u)return;openChat();active=u;activeGroup=null;const canDM=u.friend===true||friendIds.has(u.id);$("chatTitle").textContent=u.display_name;$("chatSub").textContent=canDM?(u.role==="admin"?"운영자":"메시지"):"친구가 된 후에만 메시지·통화";["blockBtn","reportBtn"].forEach(x=>$(x).classList.remove("hidden"));$("friendBtn").classList.toggle("hidden",canDM);$("unfriendBtn").classList.toggle("hidden",!canDM);$("callBtn").classList.toggle("hidden",!canDM);$("messageInput").disabled=$("sendBtn").disabled=$("attachBtn").disabled=!canDM;if(!canDM){$("messages").innerHTML='<div class="empty">친구가 된 후에만 메시지와 통화를 할 수 있어. 먼저 친구 요청을 보내 봐.</div>';return}await loadDM()}
async function chooseGroup(g){if(!g)return;openChat();activeGroup=g;active=null;$("chatTitle").textContent="👥 "+g.name;$("chatSub").textContent=g.members.length+"명";["friendBtn","unfriendBtn","blockBtn","reportBtn","callBtn"].forEach(x=>$(x).classList.add("hidden"));$("attachBtn").disabled=true;$("messageInput").disabled=$("sendBtn").disabled=false;await loadGroupMessages()}
async function loadGroupMessages(preserveScroll=false){const group=activeGroup;if(!group)return;const d=await api(`/api/groups/${group.id}/messages`);if(activeGroup?.id!==group.id)return;paint(d.messages,true,preserveScroll)}
async function loadDM(preserveScroll=false){const user=active;if(!user)return;const read=document.visibilityState==="visible"?"?read=1":"";const d=await api("/api/messages/"+user.id+read);if(active?.id!==user.id)return;paint(d.messages,false,preserveScroll)}
function mediaHtml(file){if(!file||!file.url)return "";const u=esc(file.url),n=esc(file.name||"파일"),raw=file.url;const isImg=/\.(jpg|jpeg|png|gif|webp|heic|avif)(\?|$)/i.test(raw)||/\.(jpg|jpeg|png|gif|webp|heic|avif)$/i.test(file.name||"")||/^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/(?:upload|authenticated|private)\//i.test(raw);return isImg?`<br><a class="image-preview-frame" data-image-preview="${u}" data-image-name="${n}" href="${u}" target="_blank" rel="noopener"><img src="${u}" alt="${n}" loading="lazy" decoding="async"></a>`:`<br><a href="${u}" target="_blank" rel="noopener">📎 ${n}</a>`;}
function paint(rows,group=false,preserveScroll=false){
 const messageList=$("messages"),key=group?"group:"+activeGroup?.id:"user:"+active?.id;
 const paintSignature=JSON.stringify(rows);
 // 화면에 다른 대화가 떠 있으면 캐시가 같아도 다시 그린다.
 if(lastPaintKey===key&&lastPaintSignatures.get(key)===paintSignature)return;
 const sameContext=key===lastPaintKey,wasAtBottom=messageList.scrollHeight-messageList.scrollTop-messageList.clientHeight<=48,oldScrollTop=messageList.scrollTop;
 messageList.innerHTML=rows.map(m=>`<div class="bubble ${(group?m.sender:m.from)===me.id?"mine":""}" data-mid="${m.id}">${m.deleted_at?"삭제된 메시지입니다":esc(m.content)}${m.file?mediaHtml(m.file):""}<time>${new Date(m.created_at).toLocaleTimeString("ko-KR",{hour:"2-digit",minute:"2-digit"})}</time><div>${(m.reactions||[]).map(r=>`<button class="ghost mini" data-react="${m.id}" data-e="${r.emoji}">${r.emoji}</button>`).join("")}<button class="ghost mini" data-add="${m.id}">＋</button>${m.from===me.id?`<button class="ghost mini" data-edit="${m.id}">수정</button><button class="ghost mini" data-del="${m.id}">🗑️</button>`:""}</div></div>`).join("")||'<div class="empty">아직 메시지가 없어. 첫 메시지를 보내 봐!</div>';
 if(!preserveScroll||!sameContext||wasAtBottom)messageList.scrollTop=messageList.scrollHeight;else messageList.scrollTop=oldScrollTop;
 lastPaintKey=key;
 lastPaintSignatures.set(key,paintSignature);
 window.MySocialMediaPreview?.setup(messageList);
 document.querySelectorAll("[data-add]").forEach(b=>b.onclick=()=>{let e=prompt("반응 이모지","❤️");if(e)api(`/api/messages/${b.dataset.add}/react`,{method:"POST",body:JSON.stringify({emoji:e})}).then(loadDM)});
 document.querySelectorAll("[data-react]").forEach(b=>b.onclick=()=>api(`/api/messages/${b.dataset.react}/react`,{method:"POST",body:JSON.stringify({emoji:b.dataset.e})}).then(loadDM));
 document.querySelectorAll("[data-del]").forEach(b=>b.onclick=()=>confirm("삭제할까?")&&api("/api/messages/"+b.dataset.del,{method:"DELETE"}).then(loadDM));
 document.querySelectorAll("[data-edit]").forEach(b=>b.onclick=async()=>{let current=rows.find(m=>m.id===b.dataset.edit),content=prompt("메시지 수정",current?.content||"");if(content===null||!content.trim())return;try{await api("/api/messages/"+b.dataset.edit,{method:"PATCH",body:JSON.stringify({content})});loadDM()}catch(e){toast(e.message)}});
}
$("composer").onsubmit=async e=>{e.preventDefault();let content=$("messageInput").value.trim();if(!content)return;try{if(activeGroup)await api(`/api/groups/${activeGroup.id}/messages`,{method:"POST",body:JSON.stringify({content})});else if(active)await api("/api/messages",{method:"POST",body:JSON.stringify({to:active.id,content})});else return;$("messageInput").value="";activeGroup?chooseGroup(activeGroup):loadDM()}catch(err){toast(err.message)}};
$("friendBtn").onclick=async()=>{if(!active)return;try{const d=await api("/api/friends/"+active.id,{method:"POST"});if(d.friendship?.status==="accepted"){await loadFriends();toast("친구가 되었어!");choose(active)}else toast("친구 요청을 보냈어. 상대가 수락하면 대화할 수 있어.")}catch(e){toast(e.message)}};
$("unfriendBtn").onclick=async()=>{if(!active||!friendIds.has(active.id))return;if(!confirm(active.display_name+" 님과 친구를 끊을까? 1:1 메시지와 통화도 끊겨."))return;try{const d=await api("/api/friends"),f=(d.friendships||[]).find(x=>x.status==="accepted"&&((x.from===me.id&&x.to===active.id)||(x.to===me.id&&x.from===active.id)));if(!f)return toast("친구 관계를 찾을 수 없어.");await api("/api/friends/"+f.id,{method:"DELETE"});await loadFriends();active.friend=false;toast("친구를 끊었어.");choose(active)}catch(e){toast(e.message)}};
$("blockBtn").onclick=async()=>{if(active&&confirm("차단할까? 서로 메시지와 통화를 주고받을 수 없게 되고, 친구 관계도 끊겨. 차단 해제는 프로필 화면에서 할 수 있어.")){try{await api("/api/blocks/"+active.id,{method:"POST"});$("backBtn").click();refresh()}catch(e){toast(e.message)}}};
$("reportBtn").onclick=async()=>{if(!active)return;let reason=prompt("신고 사유를 적어줘");if(!reason||!reason.trim())return;try{await api("/api/reports",{method:"POST",body:JSON.stringify({userId:active.id,reason})});toast("신고 접수 완료")}catch(e){toast(e.message)}};
$("newGroupBtn").onclick=async()=>{await loadFriends();$("gmList").innerHTML=friendUsers.map(u=>`<label class="userrow"><input type="checkbox" value="${u.id}" style="width:auto">${esc(u.display_name)}</label>`).join("")||'<p class="sub">초대할 친구가 없어. 먼저 친구를 맺어 줘.</p>';$("groupModal").classList.remove("hidden")};$("gmCancel").onclick=()=>$("groupModal").classList.add("hidden");$("gmOk").onclick=async()=>{try{let members=[...$("gmList").querySelectorAll("input:checked")].map(x=>x.value),g=(await api("/api/groups",{method:"POST",body:JSON.stringify({name:$("gmName").value,members})})).group;$("groupModal").classList.add("hidden");refresh();chooseGroup(g);toast(members.length?"초대를 보냈어. 수락한 친구만 참여해.":"그룹을 만들었어.")}catch(e){$("gmMsg").textContent=e.message}};
$("editProfile").onclick=$("railProfile").onclick=()=>{$("pfName").value=me.display_name;$("pfBio").value=me.profile?.bio||"";$("pfEmoji").value=me.profile?.avatar_emoji||"";$("delPw").value="";$("profileModal").classList.remove("hidden");loadBlockList()};$("pfCancel").onclick=()=>$("profileModal").classList.add("hidden");$("pfSave").onclick=async()=>{try{me=(await api("/api/profile",{method:"PATCH",body:JSON.stringify({display_name:$("pfName").value,profile:{bio:$("pfBio").value,avatar_emoji:$("pfEmoji").value}})})).user;$("profileModal").classList.add("hidden");$("meName").textContent=me.display_name;$("topName").textContent=me.display_name;toast("프로필 저장 완료")}catch(e){$("pfMsg").textContent=e.message}};
$("railChat").onclick=()=>{$("sidePanel").classList.remove("hidden");$("chatPanel").classList.remove("hidden");$("reelsView").classList.add("hidden")};
$("railReels").onclick=async()=>{$("sidePanel").classList.add("hidden");$("chatPanel").classList.add("hidden");$("reelsView").classList.remove("hidden");let d=await api("/api/reels");$("reelFeed").innerHTML=d.reels.map(r=>`<article class="reel"><video src="${esc(r.url)}" controls preload="metadata"></video><p>${esc(r.caption)}</p><div class="actions"><button class="ghost mini" data-like="${r.id}">❤️ ${r.likes.length}</button>${r.user===me.id?"":`<button class="ghost mini" data-rreport="${r.id}" data-ruser="${r.user}">신고</button>`}${r.user===me.id||me.role==="admin"?`<button class="ghost mini" data-rdel="${r.id}">삭제</button>`:""}</div></article>`).join("")||'<div class="empty">아직 릴스가 없어.</div>';document.querySelectorAll("[data-like]").forEach(b=>b.onclick=()=>api("/api/reels/"+b.dataset.like+"/like",{method:"POST"}).then(()=> $("railReels").click()));document.querySelectorAll("[data-rreport]").forEach(b=>b.onclick=async()=>{const reason=prompt("신고 사유를 적어줘");if(!reason||!reason.trim())return;try{await api("/api/reports",{method:"POST",body:JSON.stringify({userId:b.dataset.ruser,reelId:b.dataset.rreport,reason})});toast("신고 접수 완료")}catch(e){toast(e.message)}});document.querySelectorAll("[data-rdel]").forEach(b=>b.onclick=async()=>{if(!confirm("이 릴스를 삭제할까?"))return;try{await api("/api/reels/"+b.dataset.rdel,{method:"DELETE"});$("railReels").click()}catch(e){toast(e.message)}})};
$("railFriends").onclick=async()=>{let f=(await api("/api/friends")).friendships;toast(f.length?`친구 요청/친구 ${f.length}건`:"아직 친구가 없어.")};
$("notifyBtn").onclick=$("railNotify").onclick=()=>toast("알림은 메시지 확인 주기(2.5초)로 갱신돼.");
$("attachBtn").onclick=()=>$("fileInput").click();$("fileInput").onchange=async()=>{let f=$("fileInput").files[0];if(!f)return;const selfMode=$("chatTitle").textContent==="나와의 채팅";if(!selfMode&&!active)return;let fd=new FormData();fd.append("file",f);let r=await fetch("/api/upload",{method:"POST",body:fd}),d=await r.json();if(!r.ok)return toast(d.error);if(selfMode){await api("/api/self-messages",{method:"POST",body:JSON.stringify({content:"",file:{url:d.url,name:f.name}})});await loadSelfNotes()}else{await api("/api/messages",{method:"POST",body:JSON.stringify({to:active.id,content:"📎 "+f.name,file:{url:d.url,name:f.name}})});loadDM()}};
$("reelUpload").onclick=()=>$("reelModal").classList.remove("hidden");$("reelCancel").onclick=()=>$("reelModal").classList.add("hidden");$("reelOk").onclick=async()=>{let f=$("reelFile").files[0];if(!f)return toast("영상을 선택해 줘.");let fd=new FormData();fd.append("video",f);fd.append("caption",$("reelCaption").value);let r=await fetch("/api/reels",{method:"POST",body:fd}),d=await r.json();if(!r.ok)return toast(d.error);$("reelModal").classList.add("hidden");$("railReels").click()};

// Peer-to-peer browser voice calls (microphone permission required)
async function heartbeat(){try{await api("/api/presence",{method:"POST"})}catch{}}
let pendingLocalIce=[],pendingRemoteIce=[];
async function flushRemoteIce(){if(!rtc?.remoteDescription)return;const queued=pendingRemoteIce.splice(0);for(const candidate of queued){try{await rtc.addIceCandidate(new RTCIceCandidate(candidate))}catch(e){console.warn("ICE 후보 적용 실패:",e.message)}}}
async function makePeer(){
 let rtcConfig={iceServers:[{urls:"stun:stun.l.google.com:19302"},{urls:"stun:stun1.l.google.com:19302"}],iceCandidatePoolSize:4};try{rtcConfig={...rtcConfig,...await api("/api/rtc/config")}}catch{}
 rtc=new RTCPeerConnection(rtcConfig);
 const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
 stream.getTracks().forEach(t=>rtc.addTrack(t,stream));
 rtc.ontrack=async e=>{const a=$("remoteAudio");const stream=e.streams?.[0]||new MediaStream([e.track]);if(a.srcObject!==stream)a.srcObject=stream;a.autoplay=true;a.playsInline=true;a.muted=false;a.volume=1;try{await a.play();$("audioEnableBtn").classList.add("hidden")}catch{$("audioEnableBtn").classList.remove("hidden")}};
 rtc.onicecandidate=e=>{if(e.candidate){if(callId)api(`/api/calls/${callId}/ice`,{method:"POST",body:JSON.stringify({candidate:e.candidate})}).catch(()=>{});else pendingLocalIce.push(e.candidate.toJSON())}};
 rtc.onconnectionstatechange=()=>{if($("callStatus"))$("callStatus").textContent=rtc?.connectionState==="connected"?"통화 연결됨 🎙️":`연결 상태: ${rtc?.connectionState||"대기"}`};
 rtc.oniceconnectionstatechange=()=>{if(rtc?.iceConnectionState==="failed")toast("통화 네트워크 연결에 실패했어. TURN 서버 설정이 필요할 수 있어.")};
}
async function flushLocalIce(){if(!callId||!pendingLocalIce.length)return;const list=pendingLocalIce.splice(0);for(const candidate of list)api(`/api/calls/${callId}/ice`,{method:"POST",body:JSON.stringify({candidate})}).catch(()=>{})}

$("callBtn").onclick=async()=>{
 if(!active)return;
 try{
  if(!navigator.mediaDevices?.getUserMedia)throw Error("마이크는 localhost 또는 HTTPS에서 사용할 수 있어.");
  await makePeer();let offer=await rtc.createOffer();await rtc.setLocalDescription(offer);
  let d=await api("/api/calls",{method:"POST",body:JSON.stringify({to:active.id,offer:rtc.localDescription})});
  callId=d.call.id;callRole="caller";remoteIceSeen=0;await flushLocalIce();
  $("callTitle").textContent=active.display_name+"에게 전화 중";$("callStatus").textContent="상대방 응답을 기다리는 중...";$("callModal").classList.remove("hidden");
 }catch(e){toast(e.name==="NotAllowedError"?"마이크 권한을 허용해 줘.":e.name==="NotFoundError"?"마이크를 찾지 못했어.":e.message);if(rtc){rtc.getSenders().forEach(x=>x.track?.stop());rtc.close();rtc=null}}
};
async function checkCallInbox(){
 if(callId)return;
 try{
  let c=(await api("/api/calls/inbox")).call;if(!c||c.id===seenIncoming)return;seenIncoming=c.id;
  let caller=users.find(u=>u.id===c.from);
  startRing();
  if(!confirm((caller?.display_name||"사용자")+" 님의 음성 통화야. 받을까?")){stopTone();await api(`/api/calls/${c.id}`,{method:"PATCH",body:JSON.stringify({status:"rejected"})});return}
  if(!navigator.mediaDevices?.getUserMedia)throw Error("마이크는 localhost 또는 HTTPS에서 사용할 수 있어.");
  stopTone();callId=c.id;callRole="callee";remoteIceSeen=0;await makePeer();
  await rtc.setRemoteDescription(new RTCSessionDescription(c.offer));await flushRemoteIce();
  let answer=await rtc.createAnswer();await rtc.setLocalDescription(answer);
  await api(`/api/calls/${callId}`,{method:"PATCH",body:JSON.stringify({status:"accepted",answer:rtc.localDescription})});
  $("callTitle").textContent=(caller?.display_name||"사용자")+" 님과 통화 중";$("callStatus").textContent="연결 중...";$("callModal").classList.remove("hidden");
 }catch(e){stopTone();toast(e.name==="NotAllowedError"||/permission/i.test(e.message||"")?"마이크 권한을 허용해 줘. (설정 > 앱 > 권한 > 마이크)":e.name==="NotFoundError"?"마이크를 찾지 못했어.":e.message);if(callId)hangup()}
}
async function syncCall(){
 if(!callId||!rtc)return;
 try{
  let c=(await api(`/api/calls/${callId}`)).call;
  if(["rejected","ended"].includes(c.status)){toast(c.status==="rejected"?"상대방이 전화를 거절했어.":"통화가 종료됐어.");hangup(false);return}
  if(callRole==="caller"&&c.answer&&!rtc.currentRemoteDescription){await rtc.setRemoteDescription(new RTCSessionDescription(c.answer));await flushRemoteIce()}
  let ice=callRole==="caller"?c.toIce:c.fromIce;
  while(remoteIceSeen<ice.length){const candidate=ice[remoteIceSeen++];if(!rtc.remoteDescription)pendingRemoteIce.push(candidate);else{try{await rtc.addIceCandidate(new RTCIceCandidate(candidate))}catch(e){console.warn("ICE 후보 적용 실패:",e.message)}}}
  $("callStatus").textContent=rtc.connectionState==="connected"?"통화 연결됨 🎙️":"상대방과 연결 중...";
 }catch{}
}
async function hangup(notify=true){
 let old=callId;if(notify&&old)try{await api(`/api/calls/${old}`,{method:"PATCH",body:JSON.stringify({status:"ended"})})}catch{}
 if(rtc){rtc.getSenders().forEach(x=>x.track?.stop());rtc.close();rtc=null}
 callId=null;callRole=null;pendingRemoteIce=[];$("remoteAudio").srcObject=null;$("audioEnableBtn").classList.add("hidden");$("callModal").classList.add("hidden");muted=false;pendingLocalIce=[];stopTone();
}
$("hangupBtn").onclick=()=>hangup();
$("muteBtn").onclick=()=>{if(!rtc)return;muted=!muted;rtc.getSenders().forEach(x=>{if(x.track?.kind==="audio")x.track.enabled=!muted});$("muteBtn").textContent=muted?"마이크 켜기":"마이크 음소거"};


$("audioEnableBtn").onclick=async()=>{try{await $("remoteAudio").play();$("audioEnableBtn").classList.add("hidden")}catch{toast("오디오 재생을 허용해 줘.")}};
// Lightweight Web Audio tones; sound starts after a user gesture or incoming-call event.
let toneContext=null,toneTimer=null,toneOsc=[];
function stopTone(){if(toneTimer)clearInterval(toneTimer);toneTimer=null;toneOsc.forEach(o=>{try{o.stop()}catch{}});toneOsc=[]}
function playTone(freq=660,duration=.18){try{toneContext=toneContext||new (window.AudioContext||window.webkitAudioContext)();if(toneContext.state==="suspended")toneContext.resume();const o=toneContext.createOscillator(),g=toneContext.createGain();o.frequency.value=freq;o.type="sine";g.gain.setValueAtTime(.0001,toneContext.currentTime);g.gain.exponentialRampToValueAtTime(.12,toneContext.currentTime+.02);g.gain.exponentialRampToValueAtTime(.0001,toneContext.currentTime+duration);o.connect(g);g.connect(toneContext.destination);o.start();o.stop(toneContext.currentTime+duration+.03)}catch{}}
function startRing(){stopTone();playTone(740,.25);toneTimer=setInterval(()=>{playTone(740,.25);setTimeout(()=>playTone(880,.25),330)},1500)}
// Server-synchronised alarms plus Web Push for supported mobile/desktop browsers.
let serverAlarms=[];
async function loadAlarms(){try{serverAlarms=(await api("/api/alarms")).alarms;renderAlarms()}catch(e){toast(e.message)}}
function renderAlarms(){const el=$("alarmList");if(!el)return;el.innerHTML=serverAlarms.map(a=>`<div class="userrow"><span style="flex:1">⏰ <b>${new Date(a.fireAt).toLocaleString("ko-KR",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"})}</b> ${esc(a.label)} ${a.repeat?"(매일)":""}</span><button class="ghost mini" data-alarm-del="${a.id}">삭제</button></div>`).join("")||'<p class="sub">등록된 알람이 없어.</p>';el.querySelectorAll("[data-alarm-del]").forEach(b=>b.onclick=async()=>{try{await api("/api/alarms/"+b.dataset.alarmDel,{method:"DELETE"});await loadAlarms()}catch(e){toast(e.message)}})}
async function enablePush(){try{if(!("serviceWorker"in navigator)||!("PushManager"in window))throw Error("이 브라우저는 푸시 알림을 지원하지 않아.");const k=await api("/api/push/public-key");if(!k.enabled)throw Error("서버의 VAPID 푸시 설정이 아직 필요해.");const permission=await Notification.requestPermission();if(permission!=="granted")throw Error("알림 권한을 허용해 줘.");const reg=await navigator.serviceWorker.register("/sw.js");let sub=await reg.pushManager.getSubscription();if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:Uint8Array.from(atob(k.publicKey.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-k.publicKey.length%4)%4)),c=>c.charCodeAt(0))});await api("/api/push/subscribe",{method:"POST",body:JSON.stringify({subscription:sub})});toast("이 기기에서 푸시 알림을 받을 수 있어!")}catch(e){toast(e.message)}}
$("alarmBtn").onclick=async()=>{$("alarmModal").classList.remove("hidden");await loadAlarms()};$("alarmClose").onclick=()=>$ ("alarmModal").classList.add("hidden");
$("alarmSave").onclick=async()=>{const time=$("alarmTime").value;if(!time)return toast("알람 시간을 선택해 줘.");const [hh,mm]=time.split(":").map(Number),fireAt=new Date();fireAt.setHours(hh,mm,0,0);if(fireAt.getTime()<=Date.now())fireAt.setDate(fireAt.getDate()+1);try{await api("/api/alarms",{method:"POST",body:JSON.stringify({fireAt:fireAt.toISOString(),label:$("alarmLabel").value.trim(),repeat:$("alarmRepeat").checked})});$("alarmLabel").value="";await loadAlarms();toast("서버에 알람을 저장했어.")}catch(e){toast(e.message)}};
$("alarmStop").onclick=()=>{$("alarmRinging").classList.add("hidden");stopTone()};
$("notifyBtn").onclick=$ ("railNotify").onclick=enablePush;
// MySocial 4.0: online list, friend inbox, browser notifications, and saved self-chat
let onlineIds=new Set(),knownUnread=new Set();
async function refreshPresence(){try{let d=await api("/api/presence");onlineIds=new Set(d.online);renderUsers()}catch{}}
async function loadFriends(){
 try{
  let d=await api("/api/friends");users=[...new Map([...users,...(d.users||[])].map(u=>[u.id,u])).values()];let pending=d.friendships.filter(f=>f.to===me.id&&f.status==="pending");
  $("friendRequests").innerHTML=pending.map(f=>{let u=users.find(x=>x.id===f.from);return `<div class="userrow"><span>${esc(u?.display_name||"사용자")}</span><button class="mini" data-accept="${f.id}">수락</button><button class="ghost mini" data-reject="${f.id}">거절</button></div>`}).join("")||"새 친구 요청이 없어.";
  let accepted=d.friendships.filter(f=>f.status==="accepted").map(f=>users.find(u=>u.id===(f.from===me.id?f.to:f.from))).filter(Boolean);friendUsers=accepted;friendIds=new Set(accepted.map(u=>u.id));
  $("friendsList").innerHTML=accepted.map(u=>`<div class="userrow" data-friend="${u.id}">👤 ${esc(u.display_name)}</div>`).join("")||'<span class="sub">아직 친구가 없어.</span>';
  document.querySelectorAll("[data-accept]").forEach(b=>b.onclick=async()=>{const f=pending.find(x=>x.id===b.dataset.accept);await api("/api/friends/"+b.dataset.accept,{method:"PATCH",body:JSON.stringify({status:"accepted"})});await loadFriends();toast("친구가 되었어!");if(active&&f&&f.from===active.id)choose(active)});
  document.querySelectorAll("[data-reject]").forEach(b=>b.onclick=async()=>{await api("/api/friends/"+b.dataset.reject,{method:"PATCH",body:JSON.stringify({status:"rejected"})});loadFriends()});
  document.querySelectorAll("[data-friend]").forEach(b=>b.onclick=()=>choose(users.find(u=>u.id===b.dataset.friend)));
 }catch(e){console.warn(e)}
}
$("friendRequestsBtn").onclick=loadFriends;
$("selfChatEntry").onclick=async()=>{
 openChat();active=null;activeGroup=null;$("chatTitle").textContent="나와의 채팅";$("chatSub").textContent="나만 볼 수 있는 개인 메모";["friendBtn","blockBtn","reportBtn","callBtn"].forEach(x=>$(x).classList.add("hidden"));
 $("messageInput").disabled=$("sendBtn").disabled=$("attachBtn").disabled=false;
 await loadSelfNotes();
};
async function loadSelfNotes(preserveScroll=false){
 let d=await api("/api/self-messages");
 if($("chatTitle").textContent!=="나와의 채팅")return;
 const messageList=$("messages"),sameContext=lastPaintKey==="self",wasAtBottom=messageList.scrollHeight-messageList.scrollTop-messageList.clientHeight<=48,oldScrollTop=messageList.scrollTop;
 messageList.innerHTML=d.messages.map(m=>`<div class="bubble mine">${esc(m.content||"")}${m.file?mediaHtml(m.file):""}<time>${new Date(m.created_at).toLocaleString("ko-KR")}</time></div>`).join("")||'<div class="empty">나만 볼 수 있는 메모장이야. 생각을 기록해 봐!</div>';
 if(!preserveScroll||!sameContext||wasAtBottom)messageList.scrollTop=messageList.scrollHeight;else messageList.scrollTop=oldScrollTop;
 lastPaintKey="self";
}
const originalSubmit=$("composer").onsubmit;
$("composer").onsubmit=async e=>{
 if($("chatTitle").textContent==="나와의 채팅"){e.preventDefault();let content=$("messageInput").value.trim();if(!content)return;try{await api("/api/self-messages",{method:"POST",body:JSON.stringify({content})});$("messageInput").value="";await loadSelfNotes()}catch(err){toast(err.message)}return}
 return originalSubmit(e)
};
// The notification controls must enable a real PushManager subscription, not permission alone.
$("notifyBtn").onclick=$("railNotify").onclick=enablePush;
async function checkMessageNotifications(){
 if(!me||!("Notification" in window)||Notification.permission!=="granted")return;
 for(const conversation of conversationSnapshot){
  const u=conversation.person,latest=conversation.lastIncoming;
  if(!u||!latest||latest.read_at||Date.now()-new Date(latest.created_at).getTime()>=20000||knownUnread.has(latest.id))continue;
  knownUnread.add(latest.id);
  if(!active||active.id!==u.id){playTone(520,.12);new Notification(u.display_name+"님의 새 메시지",{body:latest.content||"첨부 파일"})}
 }
}
const priorRefresh=refresh;
refresh=async(...args)=>{await priorRefresh(...args);await refreshPresence();await loadFriends();await checkMessageNotifications()};

document.addEventListener("pointerdown",()=>{if(toneContext?.state==="suspended")toneContext.resume().catch(()=>{})},{once:true});

// 차단 목록(프로필 화면) + 회원 탈퇴
async function loadBlockList(){try{const d=await api("/api/blocks");$("blockList").innerHTML=d.blocks.map(u=>`<div class="row"><span style="flex:1">${esc(u.display_name)}</span><button class="ghost mini" data-unblock="${u.id}">차단 해제</button></div>`).join("")||'<span class="sub">차단한 사용자가 없어.</span>';$("blockList").querySelectorAll("[data-unblock]").forEach(b=>b.onclick=async()=>{try{await api("/api/blocks/"+b.dataset.unblock,{method:"DELETE"});await loadBlockList();refresh()}catch(e){toast(e.message)}})}catch{}}
$("deleteAccountBtn").onclick=async()=>{if(!$("delPw").value)return toast("비밀번호를 입력해 줘.");if(!confirm("정말 탈퇴할까? 모든 데이터가 삭제되고 복구할 수 없어."))return;try{await api("/api/account",{method:"DELETE",body:JSON.stringify({password:$("delPw").value})});toast("탈퇴가 완료됐어.");setTimeout(()=>location.reload(),800)}catch(e){toast(e.message)}};
// 운영자: 신고 관리
const reportStatusLabel={open:"접수",resolved:"처리 완료",dismissed:"기각"};
async function loadAdminReports(){try{const d=await api("/api/admin/reports");$("adminReports").innerHTML=d.reports.map(r=>`<div class="report-row"><p><span class="badge">${esc(reportStatusLabel[r.status]||r.status)}</span> <b>${esc(r.reporter)}</b> → <b>${esc(r.reported)}</b>${r.suspended?" 🚫정지됨":""}</p><p>${esc(r.reason)}</p>${r.reel?`<p><a href="${esc(r.reel.url)}" target="_blank" rel="noopener">🎬 신고된 릴스 보기</a> ${esc(r.reel.caption||"")}</p>`:""}<p class="sub">${new Date(r.created_at).toLocaleString("ko-KR")}</p><div class="actions">${r.status==="open"?`<button class="mini" data-ar="${r.id}" data-st="resolved">처리 완료</button><button class="ghost mini" data-ar="${r.id}" data-st="dismissed">기각</button>`:`<button class="ghost mini" data-ar="${r.id}" data-st="open">다시 열기</button>`}<button class="ghost mini" data-susp="${r.reportedId}" data-on="${r.suspended?0:1}">${r.suspended?"정지 해제":"계정 정지"}</button>${r.reel?`<button class="ghost mini" data-arreel="${r.reel.id}">릴스 삭제</button>`:""}</div></div>`).join("")||'<p class="sub">신고가 없어.</p>'}catch(e){toast(e.message)}}
$("adminReports").onclick=async e=>{const b=e.target.closest("button");if(!b)return;try{if(b.dataset.ar)await api("/api/admin/reports/"+b.dataset.ar,{method:"PATCH",body:JSON.stringify({status:b.dataset.st})});else if(b.dataset.susp){if(b.dataset.on==="1"&&!confirm("이 계정을 정지할까?"))return;await api("/api/admin/users/"+b.dataset.susp+"/suspend",{method:"POST",body:JSON.stringify({suspended:b.dataset.on==="1"})})}else if(b.dataset.arreel){if(!confirm("릴스를 삭제할까?"))return;await api("/api/reels/"+b.dataset.arreel,{method:"DELETE"})}else return;await loadAdminReports()}catch(err){toast(err.message)}};
$("adminBtn").onclick=async()=>{$("adminModal").classList.remove("hidden");await loadAdminReports()};$("adminClose").onclick=()=>$("adminModal").classList.add("hidden");

// Restore an existing server session when a user opens MySocial from a push notification.
(async()=>{try{const d=await api("/api/me");if(d.user){me=d.user;enter();}}catch{}})();
