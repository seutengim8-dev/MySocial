(async()=>{
  const parts = await Promise.all([0,1].map(i => fetch('/app_part'+i+'.b64').then(r=>r.text())));
  const code = atob(parts.join('').replace(/\s+/g,''));
  (0,eval)(code);
})().catch(e=>{console.error(e);document.body.innerHTML='<p style="padding:2rem">앱 로딩 실패. 새로고침 해줘.</p>'});
