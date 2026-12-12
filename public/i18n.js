/* MySocial i18n — Korean UI source -> EN / ZH / JA, applied at the DOM layer.
 * The app renders Korean strings dynamically (innerHTML/textContent/toasts),
 * so instead of rewriting every call site we translate text nodes and
 * translatable attributes as they appear. Exact-match dictionary first,
 * then pattern rules for strings with numbers/names. Korean is the source
 * language and is always restorable. */
(function () {
  "use strict";

  var HANGUL = /[\uac00-\ud7af]/;
  var LANGS = ["ko", "en", "zh", "ja"];
  var LANG_LABEL = { ko: "한국어", en: "English", zh: "中文", ja: "日本語" };
  var LANG_SHORT = { ko: "KO", en: "EN", zh: "中", ja: "日" };
  var STORAGE_KEY = "msLang";

  // Korean source -> [en, zh, ja]
  var D = {
    "자료 만들기": ["Create materials", "制作资料", "資料を作成"],
    "간단 요약은 입력한 문장을 추려 줘. AI 자동 작성은 아직 준비 중이야.": [
      "Simple summarization selects sentences from your input. AI writing is not available yet.",
      "简单摘要会从输入中选取句子。AI 自动撰写功能尚未推出。",
      "簡単な要約は入力した文章から文を選びます。AI自動作成は準備中です。",
    ],
    "간단 요약은 이 기기에서 처리돼. 파일을 만들 때 작성 내용이 MySocial 서버로 전송돼.": [
      "Simple summarization runs on this device. Your content is sent to the MySocial server to create the file.",
      "简单摘要在本设备上处理。创建文件时，内容会发送到 MySocial 服务器。",
      "簡単な要約はこの端末で処理されます。ファイル作成時に内容がMySocialサーバーに送信されます。",
    ],
    "간단 요약": ["Simple summary", "简单摘要", "簡単な要約"],
    "요약 결과": ["Summary", "摘要结果", "要約結果"],
    "요약 결과 적용": ["Use summary", "使用摘要", "要約を使用"],
    "요약할 내용을 입력해 줘.": ["Enter content to summarize.", "请输入要摘要的内容。", "要約する内容を入力してください。"],
    "간단 요약을 불러오지 못했어.": ["Could not load simple summarization.", "无法加载简单摘要。", "簡単な要約を読み込めませんでした。"],
    "자료 제목": ["Title", "资料标题", "資料のタイトル"],
    "항목 제목": ["Section heading", "章节标题", "項目の見出し"],
    "자료 내용": ["Content", "资料内容", "資料の内容"],
    "줄마다 한 문단으로 만들어져.": ["Each line becomes a paragraph.", "每行会成为一个段落。", "各行が1つの段落になります。"],
    "파일 형식": ["File format", "文件格式", "ファイル形式"],
    "파일 만들기": ["Create file", "创建文件", "ファイルを作成"],
    "내용은 30문단 이하로, 한 문단은 4,000자 이하로 적어 줘.": [
      "Use at most 30 paragraphs, each no longer than 4,000 characters.",
      "最多输入30个段落，每段不超过4,000个字符。",
      "30段落以内、各段落は4,000文字以内で入力してください。",
    ],
    "파일을 만드는 중이야...": ["Creating file...", "正在创建文件...", "ファイルを作成中..."],
    "파일 다운로드를 시작했어.": ["Your download has started.", "已开始下载文件。", "ファイルのダウンロードを開始しました。"],
    "파일을 만들지 못했어.": ["Could not create the file.", "无法创建文件。", "ファイルを作成できませんでした。"],
    "(필수)": ["(required)", "（必填）", "（必須）"],
    "(필수) 생년월일 — 만 14세 이상만 가입할 수 있어": [
      "(required) Date of birth — you must be 14 or older to sign up",
      "（必填）出生日期 — 仅限满14周岁方可注册",
      "（必須）生年月日 — 14歳以上のみ登録できます",
    ],
    "과": [" and ", "和", "と"],
    "(매일)": ["(daily)", "（每天）", "（毎日）"],
    "+ 친구": ["+ Friend", "+ 好友", "+ フレンド"],
    "1:1 대화 내용은 여기에 표시되지 않아.": [
      "1:1 chat content is not shown here.",
      "这里不显示1:1聊天内容。",
      "1:1のチャット内容はここには表示されません。",
    ],
    "MySocial에 오신 걸 환영해 👋": ["Welcome to MySocial 👋", "欢迎来到 MySocial 👋", "MySocial へようこそ 👋"],
    "⏰ MySocial 알람": ["⏰ MySocial Alarms", "⏰ MySocial 闹钟", "⏰ MySocial アラーム"],
    "⏰ 알람": ["⏰ Alarms", "⏰ 闹钟", "⏰ アラーム"],
    "⏰ 알람!": ["⏰ Alarm!", "⏰ 闹钟！", "⏰ アラーム！"],
    "개인정보 처리방침": ["Privacy Policy", "隐私政策", "プライバシーポリシー"],
    "그룹 이름": ["Group name", "群组名称", "グループ名"],
    "그룹 채팅": ["Group chat", "群聊", "グループチャット"],
    "꾸미기": ["Customize", "装扮", "カスタマイズ"],
    "끄기": ["Turn off", "关闭", "止める"],
    "나와의 채팅": ["Chat with myself", "我的专属聊天", "自分とのチャット"],
    "내 프로필": ["My profile", "我的资料", "マイプロフィール"],
    "다시 보내기": ["Resend", "重新发送", "再送信"],
    "닫기": ["Close", "关闭", "閉じる"],
    "대화 상대를 선택하면 대화를 시작할 수 있어.": [
      "Select someone to start chatting.",
      "选择联系人即可开始聊天。",
      "相手を選ぶとチャットを始められます。",
    ],
    "대화 상대를 선택해": ["Select a person to chat with", "选择聊天对象", "チャット相手を選択"],
    "대화가 아직 없어.": ["No conversations yet.", "还没有对话。", "まだ会話がありません。"],
    "대화를 선택해 줘": ["Pick a conversation", "选择一个对话", "会話を選択してください"],
    "로그아웃": ["Log out", "退出登录", "ログアウト"],
    "로그인": ["Log in", "登录", "ログイン"],
    "릴스 올리기": ["Post a Reel", "发布 Reels", "リールを投稿"],
    "릴스 올리기 🎬": ["Post a Reel 🎬", "发布 Reels 🎬", "リールを投稿 🎬"],
    "릴스 🎬": ["Reels 🎬", "Reels 🎬", "リール 🎬"],
    "마이크 음소거": ["Mute mic", "麦克风静音", "マイクをミュート"],
    "만들기": ["Create", "创建", "作成"],
    "매일 반복": ["Repeat daily", "每天重复", "毎日繰り返す"],
    "메시지를 입력하세요...": ["Type a message...", "输入消息...", "メッセージを入力..."],
    "비밀번호 (8자 이상)": ["Password (8+ characters)", "密码（8位以上）", "パスワード（8文字以上）"],
    "비밀번호 확인": ["Confirm password", "确认密码", "パスワード（確認）"],
    "사용자": ["User", "用户", "ユーザー"],
    "사용자 검색": ["Search users", "搜索用户", "ユーザー検索"],
    "사용자 이름을 검색하면 결과가 표시돼.": [
      "Search a username to see results.",
      "搜索用户名即可查看结果。",
      "ユーザー名を検索すると結果が表示されます。",
    ],
    "사진": ["Photo", "照片", "写真"],
    "사진 미리보기": ["Photo preview", "照片预览", "写真プレビュー"],
    "상대방 응답을 기다리는 중...": ["Waiting for answer...", "等待对方接听...", "相手の応答を待っています..."],
    "상대방 응답 대기 중...": ["Waiting for them to answer...", "等待对方响应...", "相手の応答を待機中..."],
    "새 그룹 만들기 👥": ["New group 👥", "新建群组 👥", "新しいグループ 👥"],
    "선택한 친구에게 초대가 가고, 수락한 친구만 참여해.": [
      "Invites go to the selected friends; only those who accept join.",
      "邀请将发送给所选好友，仅接受邀请的好友才会加入。",
      "選択したフレンドに招待が届き、承認したフレンドだけが参加します。",
    ],
    "설명": ["Description", "说明", "説明"],
    "신고": ["Report", "举报", "通報"],
    "신고 사유를 적어줘": ["Write the reason for the report", "请填写举报原因", "通報理由を入力してください"],
    "신고 접수 완료": ["Report submitted", "举报已提交", "通報を受け付けました"],
    "아바타 이모지": ["Avatar emoji", "头像表情", "アバター絵文字"],
    "알람 시간": ["Alarm time", "闹钟时间", "アラーム時刻"],
    "알람 시간을 선택해 줘": ["Select an alarm time", "请选择闹钟时间", "アラーム時刻を選択してください"],
    "알람 이름 (예: 기상)": ["Alarm name (e.g. Wake up)", "闹钟名称（例：起床）", "アラーム名（例：起床）"],
    "알람 추가": ["Add alarm", "添加闹钟", "アラームを追加"],
    "알람은 계정에 저장돼. 각 기기에서 🔔 버튼을 눌러 푸시 알림을 허용해야 해. iPhone/iPad는 홈 화면에 추가한 웹 앱에서 푸시를 지원해.":
      [
        "Alarms are saved to your account. On each device, tap 🔔 to allow push notifications. On iPhone/iPad, push works in the web app added to the Home Screen.",
        "闹钟保存在账户中。请在每台设备上点击 🔔 允许推送通知。iPhone/iPad 需将网页添加到主屏幕后才能接收推送。",
        "アラームはアカウントに保存されます。各端末で 🔔 ボタンを押してプッシュ通知を許可してください。iPhone/iPad はホーム画面に追加したウェブアプリでプッシュに対応します。",
      ],
    "서버에 알람을 저장했어.": ["Alarm saved to the server.", "闹钟已保存到服务器。", "アラームをサーバーに保存しました。"],
    "등록된 알람이 없어.": ["No alarms set.", "没有已设置的闹钟。", "登録されたアラームはありません。"],
    "에 동의해": [" — I agree", " — 我同意", " に同意します"],
    "올리기": ["Post", "发布", "投稿"],
    "요청 없음": ["No requests", "无请求", "リクエストなし"],
    "운영자": ["Admin", "管理员", "管理者"],
    "이메일": ["Email", "邮箱", "メールアドレス"],
    "이메일로 받은 인증번호 6자리": ["6-digit code sent to your email", "邮箱收到的6位验证码", "メールで届いた6桁の認証コード"],
    "이용약관": ["Terms of Service", "服务条款", "利用規約"],
    "인증 확인": ["Verify", "验证", "認証確認"],
    "저장": ["Save", "保存", "保存"],
    "전송": ["Send", "发送", "送信"],
    "차단": ["Block", "屏蔽", "ブロック"],
    "차단한 사용자": ["Blocked users", "已屏蔽用户", "ブロックしたユーザー"],
    "차단할까? 서로 메시지와 통화를 주고받을 수 없게 되고, 친구 관계도 끊겨. 차단 해제는 프로필 화면에서 할 수 있어.": [
      "Block this user? You won't be able to message or call each other, and the friendship will end. You can unblock from their profile.",
      "要屏蔽该用户吗？双方将无法发送消息或通话，好友关系也会解除。可在其资料页面解除屏蔽。",
      "ブロックしますか？お互いにメッセージや通話ができなくなり、フレンド関係も解除されます。ブロック解除はプロフィール画面からできます。",
    ],
    "최근 대화": ["Recent chats", "最近对话", "最近のチャット"],
    "취소": ["Cancel", "取消", "キャンセル"],
    "친구": ["Friend", "好友", "フレンド"],
    "친구 관계를 찾을 수 없어.": ["Friendship not found.", "找不到好友关系。", "フレンド関係が見つかりません。"],
    "친구 끊기": ["Unfriend", "删除好友", "フレンド解除"],
    "친구 요청": ["Friend requests", "好友请求", "フレンド申請"],
    "친구 요청을 보냈어. 상대가 수락하면 대화할 수 있어.": [
      "Friend request sent. You can chat once they accept.",
      "好友请求已发送，对方接受后即可聊天。",
      "フレンド申請を送りました。相手が承認するとチャットできます。",
    ],
    "친구가 되었어!": ["You're now friends!", "已成为好友！", "フレンドになりました！"],
    "친구를 끊었어.": ["Unfriended.", "已删除好友。", "フレンドを解除しました。"],
    "친구 불러오는 중...": ["Loading friends...", "正在加载好友...", "フレンドを読み込み中..."],
    "친구와 가볍게, 대화는 실시간으로": [
      "Light chats with friends, in real time",
      "与好友轻松畅聊，实时在线",
      "友達と気軽に、リアルタイムな会話を",
    ],
    "친구와 안전하게 대화하는 공간이야. 가입 후 친구를 맺으면 메시지와 통화를 할 수 있어.": [
      "A safe place to chat with friends. After signing up and adding friends, you can message and call them.",
      "这是一个与好友安全交流的空间。注册并添加好友后即可聊天和通话。",
      "友達と安全に会話できる場所です。登録してフレンドになると、メッセージと通話ができます。",
    ],
    "아직 친구가 없어. 사용자 검색해서 친구부터 추가해줘!": [
      "No friends yet. Search for users and add some friends first!",
      "还没有好友。请搜索用户并先添加好友！",
      "まだフレンドがいません。ユーザーを検索してフレンドを追加しましょう！",
    ],
    "아직 친구가 없어.": ["No friends yet.", "还没有好友。", "まだフレンドがいません。"],
    "탈퇴하면 계정과 메시지, 릴스 등 모든 데이터가 삭제되고 복구할 수 없어.": [
      "If you leave, your account, messages, Reels and all other data will be deleted permanently.",
      "注销后账户、消息、Reels 等所有数据都会被删除且无法恢复。",
      "退会するとアカウント、メッセージ、リールなどのすべてのデータが削除され、復元できません。",
    ],
    "탈퇴가 완료됐어.": ["Account deleted.", "注销完成。", "退会が完了しました。"],
    "정말 탈퇴할까? 모든 데이터가 삭제되고 복구할 수 없어.": [
      "Really leave? All data will be deleted and cannot be recovered.",
      "确定要注销吗？所有数据将被删除且无法恢复。",
      "本当に退会しますか？すべてのデータが削除され、復元できません。",
    ],
    "통화 연결 중": ["Connecting call", "正在接通通话", "通話接続中"],
    "통화 종료": ["End call", "结束通话", "通話を終了"],
    "통화가 종료됐어.": ["Call ended.", "通话已结束。", "通話が終了しました。"],
    "표시 이름": ["Display name", "显示名称", "表示名"],
    "프로필": ["Profile", "资料", "プロフィール"],
    "프로필 꾸미기 ✨": ["Customize profile ✨", "装扮资料 ✨", "プロフィールをカスタマイズ ✨"],
    "프로필 저장 완료": ["Profile saved", "资料已保存", "プロフィールを保存しました"],
    "한 줄 소개": ["Bio (one line)", "一句话简介", "ひとこと紹介"],
    "확인": ["OK", "确定", "OK"],
    "회원 탈퇴": ["Delete account", "注销账户", "退会"],
    "회원가입": ["Sign up", "注册", "登録"],
    "이미 가입된 계정": ["Already registered", "已注册账户", "登録済みアカウント"],
    "📝 나와의 채팅": ["📝 Chat with myself", "📝 我的专属聊天", "📝 自分とのチャット"],
    "📞 음성 통화": ["📞 Voice call", "📞 语音通话", "📞 音声通話"],
    "🔊 오디오 재생": ["🔊 Play audio", "🔊 播放音频", "🔊 音声再生"],
    "🛡️ 신고 관리": ["🛡️ Report management", "🛡️ 举报管理", "🛡️ 通報管理"],
    "⬇ 앱 다운로드": ["⬇ Download app", "⬇ 下载应用", "⬇ アプリをダウンロード"],
    "다운로드 열기": ["Open download", "打开下载", "ダウンロードを開く"],
    "원본 열기": ["Open original", "打开原图", "オリジナルを開く"],
    "와이파이 연결 후 다시 시도해 줘.": ["Connect to Wi-Fi and try again.", "请连接 Wi-Fi 后重试。", "Wi-Fi に接続して再度お試しください。"],

    // ---- calls: 1:1 voice ----
    "대기": ["Idle", "空闲", "待機"],
    "음성 통화": ["Voice call", "语音通话", "音声通話"],
    "음성 통화야. 받을까?": ["Voice call. Answer?", "语音通话，接听吗？", "音声通話です。受信しますか？"],
    "받기 / 거절": ["Accept / Decline", "接听 / 拒绝", "応答 / 拒否"],
    "받기": ["Accept", "接听", "応答"],
    "거절": ["Decline", "拒绝", "拒否"],
    "수락": ["Accept", "接受", "承認"],
    "이미 통화 중이야.": ["You're already on a call.", "已在通话中。", "すでに通話中です。"],
    "이미 통화 중이거나 이전 통화가 아직 정리되는 중이야. 1분쯤 뒤에 다시 해봐.": [
      "You're already on a call, or the previous one is still closing. Try again in about a minute.",
      "正在通话中，或上一通电话还在结束中。请约1分钟后再试。",
      "通話中か、前の通話の終了処理中です。1分ほどしてから再度お試しください。",
    ],
    "상대가 거절했어.": ["They declined.", "对方已拒绝。", "相手が拒否しました。"],
    "상대가 응답이 없어. 나중에 다시 해봐.": ["No answer. Try again later.", "对方没有应答，请稍后再试。", "応答がありません。後でもう一度お試しください。"],
    "서로 화면 공유 중": ["Both sharing screens", "双方都在共享屏幕", "お互いに画面共有中"],
    "연결이 끊겼어.": ["Connection lost.", "连接已断开。", "接続が切断されました。"],
    "서버에 연결하지 못했어. 인터넷을 확인해 줘.": [
      "Couldn't connect to the server. Check your internet.",
      "无法连接服务器，请检查网络。",
      "サーバーに接続できません。インターネット接続を確認してください。",
    ],
    "통화 네트워크 연결에 실패했어. TURN 서버 설정이 필요할 수 있어.": [
      "The call couldn't connect. A TURN server may be required.",
      "通话网络连接失败，可能需要配置 TURN 服务器。",
      "通話のネットワーク接続に失敗しました。TURN サーバーの設定が必要かもしれません。",
    ],
    "통화 연결 중": ["Connecting call", "正在接通通话", "通話接続中"],
    "연결 중...": ["Connecting...", "正在连接...", "接続中..."],
    "연결 준비": ["Ready to connect", "准备连接", "接続の準備"],
    "연결 준비 중...": ["Getting ready...", "正在准备连接...", "接続を準備中..."],
    "연결 상태: ": ["Status: ", "连接状态：", "接続状態: "],
    "연결 정보 설정": ["Connection settings", "连接设置", "接続設定"],
    "연결된 멤버가 없어.": ["No members connected.", "没有已连接的成员。", "接続中のメンバーがいません。"],
    "소리 재생을 허용해 줘.": ["Allow audio playback.", "请允许播放声音。", "音声の再生を許可してください。"],
    "오디오 재생을 허용해 줘.": ["Allow audio playback.", "请允许播放声音。", "音声の再生を許可してください。"],
    "응답 전송": ["Send response", "发送响应", "応答を送信"],

    // ---- screen sharing ----
    "화면 공유": ["Screen share", "屏幕共享", "画面共有"],
    "화면 방송": ["Screen broadcast", "屏幕直播", "画面配信"],
    "그룹 화면 방송": ["Group screen broadcast", "群组屏幕直播", "グループ画面配信"],
    "· 화면 공유": ["· Screen share", "· 屏幕共享", "· 画面共有"],
    "· 화면 보기": ["· Screen view", "· 观看屏幕", "· 画面を見る"],
    "화면 공유 시작": ["Start screen sharing", "开始屏幕共享", "画面共有を開始"],
    "화면 공유 중": ["Sharing screen", "屏幕共享中", "画面共有中"],
    "화면 공유 중 · 연결됨": ["Sharing screen · Connected", "屏幕共享中 · 已连接", "画面共有中 · 接続済み"],
    "상대 화면 보는 중": ["Viewing their screen", "正在观看对方屏幕", "相手の画面を視聴中"],
    "내 화면 공유 중": ["Sharing my screen", "我的屏幕共享中", "自分の画面を共有中"],
    "내 화면도 공유 중 · 상대 화면 보는 중": [
      "Sharing mine too · Viewing theirs",
      "也在共享我的屏幕 · 正在观看对方屏幕",
      "こちらも共有中 · 相手の画面を視聴中",
    ],
    "내 화면 연결 중...": ["Connecting my screen...", "正在连接我的屏幕...", "自分の画面を接続中..."],
    "내 화면 공유 허용": ["Allow my screen sharing", "允许共享我的屏幕", "自分の画面共有を許可"],
    "내 화면 공유가 꺼져 있어.": ["My screen sharing is off.", "我的屏幕共享已关闭。", "自分の画面共有がオフです。"],
    "내 화면 공유가 꺼져 있어. 프로필 설정에서 허용해줘.": [
      "My screen sharing is off. Allow it in profile settings.",
      "我的屏幕共享已关闭，请在资料设置中允许。",
      "自分の画面共有がオフです。プロフィール設定で許可してください。",
    ],
    "프로필 설정에서 내 화면 공유를 허용해줘.": [
      "Allow my screen sharing in profile settings.",
      "请在资料设置中允许共享我的屏幕。",
      "プロフィール設定で自分の画面共有を許可してください。",
    ],
    "내 화면 공유를 껐어.": ["Turned off my screen sharing.", "已关闭我的屏幕共享。", "自分の画面共有をオフにしました。"],
    "내 화면 공유를 멈췄어.": ["Stopped sharing my screen.", "已停止共享我的屏幕。", "自分の画面共有を停止しました。"],
    "화면을 실시간으로 공유해": ["Share your screen in real time", "实时共享屏幕", "画面をリアルタイムで共有"],
    "화면 선택": ["Choose screen", "选择屏幕", "画面を選択"],
    "화면 선택...": ["Choosing screen...", "正在选择屏幕...", "画面を選択中..."],
    "화면을 불러오는 중...": ["Loading screen...", "正在加载屏幕...", "画面を読み込み中..."],
    "공유할 화면을 찾지 못했어.": ["Couldn't find a screen to share.", "找不到可共享的屏幕。", "共有できる画面が見つかりません。"],
    "화면 공유 영상을 초기화하지 못했어.": ["Couldn't initialize screen share video.", "无法初始化屏幕共享视频。", "画面共有の映像を初期化できません。"],
    "화면을 공유할 수 없어. 다른 화면 공유를 종료하고 다시 시도해줘.": [
      "Can't share the screen. Stop other screen sharing and try again.",
      "无法共享屏幕，请先结束其他屏幕共享再重试。",
      "画面を共有できません。他の画面共有を終了してから再試行してください。",
    ],
    "화면 공유 권한이 필요해. 시스템 화면 공유 창에서 허용해줘.": [
      "Screen sharing permission is needed. Allow it in the system screen share dialog.",
      "需要屏幕共享权限，请在系统共享窗口中允许。",
      "画面共有の権限が必要です。システムの画面共有ダイアログで許可してください。",
    ],
    "화면 공유 승인이 시간 초과됐어. 다시 시도해줘.": [
      "Screen share approval timed out. Try again.",
      "屏幕共享确认超时，请重试。",
      "画面共有の承認がタイムアウトしました。再試行してください。",
    ],
    "화면 공유가 시작되기 전에 종료됐어.": [
      "Screen sharing ended before it started.",
      "屏幕共享在开始前就结束了。",
      "画面共有が開始前に終了しました。",
    ],
    "화면 공유가 종료됐어.": ["Screen sharing ended.", "屏幕共享已结束。", "画面共有が終了しました。"],
    "화면 공유가 취소됐어.": ["Screen sharing canceled.", "屏幕共享已取消。", "画面共有がキャンセルされました。"],
    "화면 방송이 취소됐어.": ["Screen broadcast canceled.", "屏幕直播已取消。", "画面配信がキャンセルされました。"],
    "방송이 종료됐어.": ["Broadcast ended.", "直播已结束。", "配信が終了しました。"],
    "방송할 다른 멤버가 없어.": ["No other members to broadcast to.", "没有其他可直播的成员。", "配信できる他のメンバーがいません。"],
    "그룹 채팅에서만 단체 방송이 가능해.": [
      "Group broadcast works only in group chats.",
      "仅群聊支持多人直播。",
      "グループ配信はグループチャットでのみ利用できます。",
    ],
    "연결된 멤버가 없어.": ["No members connected.", "没有已连接的成员。", "接続中のメンバーがいません。"],
    "상대가 화면 공유를 중지했어": ["They stopped sharing their screen", "对方已停止共享屏幕", "相手が画面共有を停止しました"],
    "상대가 화면 공유를 중지했어.": ["They stopped sharing their screen.", "对方已停止共享屏幕。", "相手が画面共有を停止しました。"],
    "상대가 화면 공유를 취소했어.": ["They canceled screen sharing.", "对方已取消屏幕共享。", "相手が画面共有をキャンセルしました。"],
    "이미 화면 공유 중이야.": ["You're already sharing your screen.", "已在屏幕共享中。", "すでに画面共有中です。"],
    "음성 통화 중에는 화면 공유를 시작할 수 없어. 통화를 먼저 끊어줘.": [
      "You can't start screen sharing during a voice call. End the call first.",
      "语音通话中无法开始屏幕共享，请先结束通话。",
      "音声通話中は画面共有を開始できません。先に通話を終了してください。",
    ],
    "음성 통화 중에는 방송을 시작할 수 없어. 통화를 먼저 끊어줘.": [
      "You can't start a broadcast during a voice call. End the call first.",
      "语音通话中无法开始直播，请先结束通话。",
      "音声通話中は配信を開始できません。先に通話を終了してください。",
    ],
    "끄면 다른 사람 화면은 계속 볼 수 있지만, 내 화면은 공유되지 않아. 이 기기에만 저장돼.": [
      "If off, you can still watch others but your screen won't be shared. Saved only on this device.",
      "关闭后仍可继续观看他人屏幕，但不会共享你的屏幕。仅保存在本设备。",
      "オフにしても他の人の画面は見られますが、自分の画面は共有されません。この端末にのみ保存されます。",
    ],
    "현재 브라우저는 화면 공유를 지원하지 않아. Chrome이나 Edge에서 다시 시도해줘.": [
      "This browser doesn't support screen sharing. Try again in Chrome or Edge.",
      "当前浏览器不支持屏幕共享，请使用 Chrome 或 Edge 重试。",
      "このブラウザは画面共有に対応していません。Chrome または Edge で再試行してください。",
    ],
    "휴대폰 브라우저/PWA에서는 화면 공유를 지원하지 않아. 화면 공유 기능이 포함된 MySocial APK 앱을 열어줘.": [
      "Phone browsers/PWAs don't support screen sharing. Open the MySocial APK app, which includes screen sharing.",
      "手机浏览器/PWA 不支持屏幕共享，请打开包含屏幕共享功能的 MySocial APK 应用。",
      "スマホのブラウザ/PWA は画面共有に対応していません。画面共有機能を含む MySocial APK アプリを開いてください。",
    ],
    "이 앱에 네이티브 화면 공유 기능이 없어. 화면 공유를 지원하는 MySocial 앱을 설치해줘.": [
      "This app lacks native screen sharing. Install the MySocial app that supports screen sharing.",
      "此应用没有原生屏幕共享功能，请安装支持屏幕共享的 MySocial 应用。",
      "このアプリにはネイティブ画面共有機能がありません。画面共有に対応した MySocial アプリをインストールしてください。",
    ],
    "이 네이티브 앱의 브라우저 엔진은 화면 공유 영상을 만들 수 없어.": [
      "This native app's browser engine can't create screen share video.",
      "此原生应用的浏览器引擎无法生成屏幕共享视频。",
      "このネイティブアプリのブラウザエンジンでは画面共有映像を作成できません。",
    ],
    "네이티브 화면 공유 모듈을 찾지 못했어. MySocial 앱을 업데이트해줘.": [
      "Native screen share module not found. Update the MySocial app.",
      "找不到原生屏幕共享模块，请更新 MySocial 应用。",
      "ネイティブ画面共有モジュールが見つかりません。MySocial アプリを更新してください。",
    ],
    "네이티브 화면 공유를 시작하지 못했어.": [
      "Couldn't start native screen sharing.",
      "无法启动原生屏幕共享。",
      "ネイティブ画面共有を開始できませんでした。",
    ],
    "네이티브 화면 프레임을 읽지 못했어.": [
      "Couldn't read native screen frames.",
      "无法读取原生屏幕画面。",
      "ネイティブ画面のフレームを読み取れませんでした。",
    ],
    "눌러서 컴퓨터 소리와 마이크를 전환": ["Tap to switch between computer audio and mic", "点击在电脑声音和麦克风之间切换", "タップでPC音声とマイクを切り替え"],
    "🎙️ 마이크": ["🎙️ Mic", "🎙️ 麦克风", "🎙️ マイク"],
    "📡 그룹 방송": ["📡 Group broadcast", "📡 群组直播", "📡 グループ配信"],
    "🔇 소리 꺼짐": ["🔇 Audio off", "🔇 声音关闭", "🔇 音声オフ"],
    "🔊 컴퓨터 소리": ["🔊 Computer audio", "🔊 电脑声音", "🔊 PC音声"],
    "🔴 화면 공유 중 · 연결됨": ["🔴 Sharing screen · Connected", "🔴 屏幕共享中 · 已连接", "🔴 画面共有中 · 接続済み"],
    "🖥️ 내 화면도 공유": ["🖥️ Share my screen too", "🖥️ 也共享我的屏幕", "🖥️ 自分の画面も共有"],
    "🖥️ 화면 시청 중": ["🖥️ Watching screen", "🖥️ 正在观看屏幕", "🖥️ 画面を視聴中"],
    "🖥️ 화면공유": ["🖥️ Screen share", "🖥️ 屏幕共享", "🖥️ 画面共有"],
    "🖥️": ["🖥️", "🖥️", "🖥️"],
    "🛑 내 화면 공유 중지": ["🛑 Stop sharing my screen", "🛑 停止共享我的屏幕", "🛑 自分の画面共有を停止"],
    "상대에게 요청": ["Request to them", "向对方请求", "相手にリクエスト"],
    "요청 실패": ["Request failed", "请求失败", "リクエスト失敗"],
    "권한 요청 중...": ["Requesting permission...", "正在请求权限...", "権限を要求中..."],
    "권한이 막혀 있어 🔒": ["Permission blocked 🔒", "权限被阻止 🔒", "権限がブロックされています 🔒"],
    "권한이 막혀 있어. 아래 방법대로 핸드폰 설정에서 허용해줘.": [
      "Permission is blocked. Allow it in your phone settings as described below.",
      "权限被阻止，请按下面的方法在手机设置中允许。",
      "権限がブロックされています。下の方法でスマホの設定から許可してください。",
    ],
    "카메라 권한이 필요해": ["Camera permission needed", "需要相机权限", "カメラの権限が必要です"],
    "카메라 권한이 필요해. 허용 후 다시 시도해줘.": [
      "Camera permission is needed. Allow it and try again.",
      "需要相机权限，允许后请重试。",
      "カメラの権限が必要です。許可してから再試行してください。",
    ],
    "카메라 권한이 필요해.": ["Camera permission is needed.", "需要相机权限。", "カメラの権限が必要です。"],
    "카메라 허용하고 시작": ["Allow camera and start", "允许相机并开始", "カメラを許可して開始"],
    "카메라 허용됐어! 바로 시작할게.": ["Camera allowed! Starting now.", "相机已允许！马上开始。", "カメラを許可しました！すぐに開始します。"],
    "이 기기에서 지원하지 않는 카메라 설정이야. 다시 시도해줘.": [
      "This camera setting isn't supported on this device. Try again.",
      "此设备不支持该相机设置，请重试。",
      "この端末では対応していないカメラ設定です。再試行してください。",
    ],
    "아래 버튼 누르면 허용 창이 뜰 거야. 허용만 눌러줘!": [
      "Tap the button below, then press Allow in the popup!",
      "点击下方按钮，在弹出的窗口中点击允许！",
      "下のボタンを押すと許可画面が出ます。許可を押してください！",
    ],
    "핸드폰 설정에서 직접 허용해야 해.": [
      "You'll need to allow it directly in phone settings.",
      "需要直接在手机设置中允许。",
      "スマホの設定から直接許可する必要があります。",
    ],
    "앱에서 다시 못 켜.": ["the app can't ask again.", "应用无法再次请求权限。", "アプリからは再び有効にできません。"],
    "예전에 카메라를 거부해서": ["Camera was denied earlier, so", "之前拒绝过相机权限，所以", "以前カメラを拒否したため、"],
    "설정을 이 기기에 저장하지 못했어. 현재 탭에서만 적용돼.": [
      "Couldn't save settings on this device. Applies to this tab only.",
      "无法在本设备保存设置，仅对当前标签页生效。",
      "設定をこの端末に保存できませんでした。現在のタブにのみ適用されます。",
    ],
    "설치할 때 '유해한 파일' 경고가 뜨면 '무시하고 다운로드'를 눌러줘. 데이터는 그대로 유지돼.": [
      "If a 'harmful file' warning appears when installing, tap 'Download anyway'. Your data stays intact.",
      "安装时若出现“有害文件”警告，请点击“仍要下载”。数据不会丢失。",
      "インストール時に「有害なファイル」の警告が出たら「無視してダウンロード」を押してください。データはそのまま残ります。",
    ],
    "화면을 공유할 수 없어. 다른 화면 공유를 종료하고 다시 시도해줘.": [
      "Can't share the screen. Stop other screen sharing and try again.",
      "无法共享屏幕，请结束其他屏幕共享后重试。",
      "画面を共有できません。他の画面共有を終了して再試行してください。",
    ],
    "화면 공유 중에는 카메라를 켤 수 없어.": [
      "You can't turn on the camera while screen sharing.",
      "屏幕共享中无法开启相机。",
      "画面共有中はカメラをオンにできません。",
    ],
    "공유할 화면을 선택하지 않았어.": ["No screen selected for sharing.", "未选择要共享的屏幕。", "共有する画面が選択されていません。"],
    "다른 사람이 보고 있는 화면은 공유할 수 없어.": [
      "You can't share a screen someone else is viewing.",
      "无法共享他人正在观看的屏幕。",
      "他の人が視聴中の画面は共有できません。",
    ],
    "알겠어": ["Got it", "知道了", "了解"],
    "나중에": ["Later", "以后再说", "あとで"],
    "종료": ["End", "结束", "終了"],
    "⛶ 전체화면": ["⛶ Fullscreen", "⛶ 全屏", "⛶ 全画面"],
    "🔊 소리 켜기": ["🔊 Turn on audio", "🔊 开启声音", "🔊 音声をオン"],
    "↔ 비율": ["↔ Ratio", "↔ 比例", "↔ 比率"],
    "채팅 영역 넓히기/줄이기": ["Widen / narrow the chat area", "加宽/缩窄聊天区域", "チャット領域を広げる/狭める"],
    "화면을 공유하려고 해.": ["They want to share their screen.", "对方想共享屏幕。", "画面を共有しようとしています。"],
    "🖥️ 누구한테 화면 보여줄래?": ["🖥️ Who do you want to show your screen to?", "🖥️ 想把屏幕展示给谁？", "🖥️ 誰に画面を見せますか？"],
    "홈 화면에 MySocial 추가": ["Add MySocial to Home Screen", "将 MySocial 添加到主屏幕", "MySocial をホーム画面に追加"],
    "Safari 아래의 공유 버튼을 누른 뒤 “홈 화면에 추가”를 선택해줘.": [
      "Tap the Share button at the bottom of Safari, then choose “Add to Home Screen”.",
      "点击 Safari 底部的分享按钮，然后选择“添加到主屏幕”。",
      "Safari 下部の共有ボタンを押し、「ホーム画面に追加」を選択してください。",
    ],
    "친구를 누르면 바로 화면 공유가 시작돼.": [
      "Tap a friend to start screen sharing right away.",
      "点击好友即可立即开始屏幕共享。",
      "フレンドを押すとすぐに画面共有が始まります。",
    ],
    "5. 화면공유 다시 누르기": ["5. Tap screen share again", "5. 再次点击屏幕共享", "5. 画面共有をもう一度押す"],
    "1. 핸드폰 ": ["1. Phone", "1. 手机", "1. スマホ"],
    "1. 홈 화면 ": ["1. From the Home screen, open the", "1. 在主屏幕上打开", "1. ホーム画面から"],
    " 앱 열기": ["app", "应用", "アプリを開く"],
    "2. 아래로 내려서 ": ["2. Scroll down and find", "2. 向下滑动，找到", "2. 下にスクロールして"],
    " 찾기": ["", "", "を探す"],
    " (또는 Chrome) 찾기": ["(or Chrome) app", "（或 Chrome）应用", "（または Chrome）アプリ"],
    "권한": ["Permissions", "权限", "権限"],
    "카메라": ["Camera", "相机", "カメラ"],
    "허용": ["Allow", "允许", "許可"],
    "설정": ["Settings", "设置", "設定"],
    "앱": ["app", "应用", "アプリ"],
    "4. MySocial 앱 ": ["4.", "4.", "4."],
    "완전히 종료": ["Force-close", "彻底关闭", "完全終了"],
    " 후 다시 켜기": ["the MySocial app, then reopen it", "MySocial 应用后重新打开", "MySocial アプリを再起動する"],
    "4. 앱 완전히 종료 후 다시 켜기": ["4. Force-close the app, then reopen it", "4. 彻底关闭应用后重新打开", "4. アプリを完全終了して再起動"],
    "핸드폰 설정": ["phone Settings", "手机设置", "スマホの設定"],
    "에서 직접 허용해야 해.": [" directly.", "中直接允许。", "から直接許可してください。"],
    "권한이 막혀 있어. 기기 설정에서 카메라를 허용한 뒤": [
      "Permission is blocked. Allow the camera in device settings, then",
      "权限被阻止。请在设备设置中允许相机，然后",
      "権限がブロックされています。端末設定でカメラを許可してから",
    ],
    "앱을 다시 실행해줘.": ["restart the app.", "重新启动应用。", "アプリを再起動してください。"],
    "아이폰 웹앱에서 권한 켜는 법:": [
      "How to enable permissions in the iPhone web app:",
      "在 iPhone 网页应用中开启权限的方法：",
      "iPhone ウェブアプリで権限を有効にする方法:",
    ],
    "안드로이드 웹앱에서 권한 켜는 법:": [
      "How to enable permissions in the Android web app:",
      "在 Android 网页应用中开启权限的方法：",
      "Android ウェブアプリで権限を有効にする方法:",
    ],
    "업데이트 정보를 준비하고 있어.": [
      "Preparing update information...",
      "正在准备更新信息...",
      "アップデート情報を準備しています。",
    ],
    "2단계 이메일 인증이 아직 설정되지 않았어. 운영자가 RESEND_API_KEY(또는 BREVO_API_KEY)와 MAIL_FROM을 등록해야 로그인할 수 있어.": [
      "Two-step email verification isn't configured yet. The operator must set RESEND_API_KEY (or BREVO_API_KEY) and MAIL_FROM before you can log in.",
      "两步邮箱验证尚未配置。管理员需要设置 RESEND_API_KEY（或 BREVO_API_KEY）和 MAIL_FROM 后才能登录。",
      "2段階メール認証がまだ設定されていません。管理者が RESEND_API_KEY（または BREVO_API_KEY）と MAIL_FROM を登録するまでログインできません。",
    ],
    "이메일 인증 발송 설정이 필요해. RESEND_API_KEY 또는 BREVO_API_KEY와 MAIL_FROM을 서버 환경변수에 등록해 줘.": [
      "Email verification sending must be configured. Set RESEND_API_KEY (or BREVO_API_KEY) and MAIL_FROM in the server environment.",
      "需要配置邮箱验证发送。请在服务器环境变量中设置 RESEND_API_KEY（或 BREVO_API_KEY）和 MAIL_FROM。",
      "メール認証の送信設定が必要です。サーバーの環境変数に RESEND_API_KEY（または BREVO_API_KEY）と MAIL_FROM を登録してください。",
    ],
    "HEIC 사진은 현재 서버 설정에서 미리보기 변환이 필요해.": [
      "HEIC photos need preview conversion with the current server settings.",
      "当前服务器设置下，HEIC 照片需要转换才能预览。",
      "現在のサーバー設定では、HEIC 写真はプレビュー用の変換が必要です。",
    ],
    "API 오류:": ["API error:", "API 错误：", "API エラー:"],

    // ---- remaining app strings ----
    "표시 이름을 정하고 동의 항목을 확인한 뒤 다시 눌러줘": [
      "Set a display name, check the agreements, then tap Sign up again.",
      "设置显示名称并勾选同意项后，请再次点击注册。",
      "表示名を設定して同意項目を確認し、もう一度登録を押してください。",
    ],
    "생년월일과 필수 동의 항목을 확인해 줘": [
      "Check your date of birth and the required agreements",
      "请确认出生日期和必填同意项",
      "生年月日と必須の同意項目を確認してください",
    ],
    "보안 확인 중이야...": ["Verifying security...", "正在进行安全验证...", "セキュリティ確認中..."],
    "보안 확인에 실패했어. 다시 시도해 줘": [
      "Security check failed. Try again",
      "安全验证失败，请重试",
      "セキュリティ確認に失敗しました。再度お試しください",
    ],
    "보안 확인을 마친 뒤 다시 눌러 줘": [
      "Finish the security check, then tap again",
      "完成安全验证后请再次点击",
      "セキュリティ確認を終えてからもう一度押してください",
    ],
    "보안 확인 모듈을 불러오지 못했어. 새로고침 후 다시 시도해 줘": [
      "Couldn't load the security check module. Refresh and try again",
      "无法加载安全验证模块，请刷新后重试",
      "セキュリティ確認モジュールを読み込めませんでした。更新して再試行してください",
    ],
    "보안 확인 설정 실패:": ["Security check setup failed:", "安全验证设置失败：", "セキュリティ確認の設定失敗:"],
    "마이크 권한을 허용해 줘": ["Allow microphone access", "请允许麦克风权限", "マイクの権限を許可してください"],
    "마이크 권한을 허용해 줘. (설정 > 앱 > 권한 > 마이크)": [
      "Allow microphone access. (Settings > Apps > Permissions > Microphone)",
      "请允许麦克风权限。（设置 > 应用 > 权限 > 麦克风）",
      "マイクの権限を許可してください。（設定 > アプリ > 権限 > マイク）",
    ],
    "마이크 켜기": ["Turn on mic", "开启麦克风", "マイクをオン"],
    "마이크는 localhost 또는 HTTPS에서 사용할 수 있어": [
      "The microphone works only on localhost or HTTPS",
      "麦克风仅可在 localhost 或 HTTPS 下使用",
      "マイクは localhost または HTTPS でのみ利用できます",
    ],
    "마이크를 찾지 못했어": ["Couldn't find a microphone", "找不到麦克风", "マイクが見つかりません"],
    "상대방과 연결 중...": ["Connecting to them...", "正在与对方连接...", "相手と接続中..."],
    "상대방이 전화를 거절했어": ["They declined the call", "对方拒绝了通话", "相手が通話を拒否しました"],
    "통화 연결됨 🎙️": ["Call connected 🎙️", "通话已连接 🎙️", "通話接続済み 🎙️"],
    "대화 시작하기": ["Start chatting", "开始聊天", "チャットを始める"],
    "나만 볼 수 있는 개인 메모": ["Private notes only you can see", "仅自己可见的私人备忘", "自分だけが見られる個人メモ"],
    "메시지": ["Message", "消息", "メッセージ"],
    "파일": ["File", "文件", "ファイル"],
    "첨부 파일": ["Attachment", "附件", "添付ファイル"],
    "🟢 온라인": ["🟢 Online", "🟢 在线", "🟢 オンライン"],
    "⚪ 오프라인": ["⚪ Offline", "⚪ 离线", "⚪ オフライン"],
    "그룹을 만들었어": ["Group created", "已创建群组", "グループを作成しました"],
    "초대를 보냈어. 수락한 친구만 참여해": [
      "Invites sent. Only friends who accept will join",
      "邀请已发送，仅接受的好友才会加入",
      "招待を送りました。承認したフレンドのみ参加します",
    ],
    "다시 보냈어": ["Resent", "已重新发送", "再送信しました"],
    "새 친구 요청이 없어": ["No new friend requests", "没有新的好友请求", "新しいフレンド申請はありません"],
    "알림 권한을 허용해 줘": ["Allow notification permission", "请允许通知权限", "通知の権限を許可してください"],
    "이 브라우저는 푸시 알림을 지원하지 않아": [
      "This browser doesn't support push notifications",
      "此浏览器不支持推送通知",
      "このブラウザはプッシュ通知に対応していません",
    ],
    "서버의 VAPID 푸시 설정이 아직 필요해": [
      "The server still needs VAPID push configuration",
      "服务器还需要配置 VAPID 推送",
      "サーバーに VAPID プッシュ設定がまだ必要です",
    ],
    "입력한 이메일로 안내 메일을 보냈어. 메일 내용을 확인해 줘": [
      "We sent an email to the address you entered. Check it",
      "已向您输入的邮箱发送了说明邮件，请查看",
      "入力されたメールに案内メールを送りました。内容を確認してください",
    ],
    "친구가 된 후에만 메시지·통화": [
      "Message · call after becoming friends",
      "成为好友后才能消息 · 通话",
      "フレンドになってからメッセージ · 通話",
    ],

    // ---- list / chat chrome ----
    "검색 결과가 없어.": ["No results.", "没有搜索结果。", "検索結果がありません。"],
    "검색 중...": ["Searching...", "正在搜索...", "検索中..."],
    "검색을 불러오지 못했어.": ["Couldn't load search.", "无法加载搜索结果。", "検索を読み込めませんでした。"],
    "그룹이 없어.": ["No groups.", "没有群组。", "グループがありません。"],
    "나만 볼 수 있는 메모장이야. 생각을 기록해 봐!": [
      "A notes space only you can see. Jot down your thoughts!",
      "只有你能看到的备忘录，记录你的想法吧！",
      "自分だけが見られるメモ帳です。考えを書き留めてみましょう！",
    ],
    "다시 열기": ["Reopen", "重新打开", "再開"],
    "기각": ["Dismiss", "驳回", "却下"],
    "릴스 삭제": ["Delete Reel", "删除 Reels", "リールを削除"],
    "삭제": ["Delete", "删除", "削除"],
    "삭제할까?": ["Delete?", "要删除吗？", "削除しますか？"],
    "메시지 수정": ["Edit message", "编辑消息", "メッセージを編集"],
    "이 릴스를 삭제할까?": ["Delete this Reel?", "要删除这个 Reels 吗？", "このリールを削除しますか？"],
    "릴스를 삭제할까?": ["Delete the Reel?", "要删除 Reels 吗？", "リールを削除しますか？"],
    "이 계정을 정지할까?": ["Suspend this account?", "要停用此账户吗？", "このアカウントを停止しますか？"],
    "삭제된 메시지입니다": ["This message was deleted", "该消息已删除", "削除されたメッセージです"],
    "수정": ["Edit", "编辑", "編集"],
    "등록된 알람이 없어.": ["No alarms set.", "没有已设置的闹钟。", "登録されたアラームはありません。"],
    "아직 릴스가 없어.": ["No Reels yet.", "还没有 Reels。", "まだリールがありません。"],
    "아직 메시지가 없어. 첫 메시지를 보내 봐!": [
      "No messages yet. Send the first one!",
      "还没有消息，发送第一条吧！",
      "まだメッセージがありません。最初のメッセージを送ってみましょう！",
    ],
    "차단한 사용자가 없어.": ["No blocked users.", "没有被屏蔽的用户。", "ブロックしたユーザーはいません。"],
    "처리 완료": ["Done", "处理完成", "処理完了"],
    "접수": ["Received", "已受理", "受付済み"],
    "정지 해제": ["Unsuspend", "解除停用", "停止を解除"],
    "계정 정지": ["Suspend account", "停用账户", "アカウント停止"],
    "🚫정지됨": ["🚫Suspended", "🚫已停用", "🚫停止中"],
    "초대할 친구가 없어. 먼저 친구를 맺어 줘.": [
      "No friends to invite. Add friends first.",
      "没有可邀请的好友，请先添加好友。",
      "招待できるフレンドがいません。先にフレンドを追加してください。",
    ],
    "친구가 된 후에만 메시지와 통화를 할 수 있어. 먼저 친구 요청을 보내 봐.": [
      "You can message and call only after becoming friends. Send a friend request first.",
      "成为好友后才能聊天和通话，请先发送好友请求。",
      "フレンドになってからメッセージと通話ができます。先にフレンド申請を送りましょう。",
    ],
    "🎬 신고된 릴스 보기": ["🎬 View reported Reel", "🎬 查看被举报的 Reels", "🎬 通報されたリールを見る"],
    "영상을 선택해 줘.": ["Select a video.", "请选择视频。", "動画を選択してください。"],
    "알림은 메시지 확인 주기(2.5초)로 갱신돼.": [
      "Notifications update with the 2.5s message check cycle.",
      "通知会按2.5秒的消息检查周期更新。",
      "通知は2.5秒ごとのメッセージ確認サイクルで更新されます。",
    ],
    "이 기기에서 푸시 알림을 받을 수 있어!": ["Push notifications are available on this device!", "此设备可以接收推送通知！", "この端末でプッシュ通知を受け取れます！"],
    "그룹에 참여했어!": ["Joined the group!", "已加入群组！", "グループに参加しました！"],
    "비밀번호를 입력해 줘.": ["Enter your password.", "请输入密码。", "パスワードを入力してください。"],
    "반응 이모지": ["Reaction emoji", "表情回应", "リアクション絵文字"],
    "메시지를 입력하세요...": ["Type a message...", "输入消息...", "メッセージを入力..."],
    "이용약관·개인정보 처리방침에 동의해야 가입할 수 있어.": [
      "You must agree to the Terms of Service and Privacy Policy to sign up.",
      "必须同意服务条款和隐私政策才能注册。",
      "利用規約とプライバシーポリシーに同意しないと登録できません。",
    ],
    "만 14세 이상만 가입할 수 있어.": ["Only users aged 14 or older can sign up.", "仅限满14周岁者注册。", "14歳以上のみ登録できます。"],
    "생년월일을 정확히 입력해 줘.": ["Enter your date of birth correctly.", "请正确输入出生日期。", "生年月日を正しく入力してください。"],

    // ---- server-originated messages shown in the UI ----
    "가입 시도가 너무 많아. 잠시 후 다시 시도해 줘.": ["Too many sign-up attempts. Try again shortly.", "注册尝试过多，请稍后再试。", "登録の試行が多すぎます。しばらくしてから再度お試しください。"],
    "계정을 찾을 수 없어.": ["Account not found.", "找不到账户。", "アカウントが見つかりません。"],
    "계정을 확인할 수 없어. 다시 로그인해 줘.": ["Couldn't verify your account. Please log in again.", "无法验证账户，请重新登录。", "アカウントを確認できません。再度ログインしてください。"],
    "로그인이 필요해.": ["Login required.", "需要登录。", "ログインが必要です。"],
    "그룹을 너무 많이 만들었어. 잠시 후 다시 해줘.": ["You've created too many groups. Try again shortly.", "创建的群组过多，请稍后再试。", "グループを作りすぎました。しばらくしてから再度お試しください。"],
    "기기 플랫폼 또는 푸시 토큰이 올바르지 않아.": ["Invalid device platform or push token.", "设备平台或推送令牌无效。", "端末プラットフォームまたはプッシュトークンが正しくありません。"],
    "릴스를 너무 많이 올렸어. 잠시 후 다시 시도해 줘.": ["You've posted too many Reels. Try again shortly.", "发布的 Reels 过多，请稍后再试。", "リールを投稿しすぎました。しばらくしてから再度お試しください。"],
    "메시지를 너무 빨리 보내고 있어. 잠깐 쉬었다가 해줘.": ["You're sending messages too fast. Wait a moment.", "消息发送太快，请稍等片刻。", "メッセージの送信ペースが速すぎます。少し待ってください。"],
    "미디어 요청이 너무 많아. 잠시 후 다시 시도해 줘.": ["Too many media requests. Try again shortly.", "媒体请求过多，请稍后再试。", "メディアリクエストが多すぎます。しばらくしてから再度お試しください。"],
    "보안 확인에 실패했어. 새로고침 후 다시 시도해 줘.": ["Security check failed. Refresh and try again.", "安全验证失败，请刷新后重试。", "セキュリティ確認に失敗しました。更新して再試行してください。"],
    "비밀번호는 8자 이상, 72바이트 이하여야 해. (한글은 약 24자까지)": [
      "Password must be 8+ characters and at most 72 bytes. (About 24 Korean characters)",
      "密码至少8位且不超过72字节。（韩文约24字）",
      "パスワードは8文字以上72バイト以下でなければなりません。（韓国語は約24文字まで）",
    ],
    "새 인증번호를 이메일로 보냈어.": ["A new verification code was sent to your email.", "新的验证码已发送到邮箱。", "新しい認証コードをメールで送信しました。"],
    "인증번호를 가입된 이메일로 보냈어. 5분 안에 입력해 줘.": [
      "A verification code was sent to your email. Enter it within 5 minutes.",
      "验证码已发送到注册邮箱，请在5分钟内输入。",
      "認証コードを登録メールに送信しました。5分以内に入力してください。",
    ],
    "입력한 이메일로 안내 메일을 보냈어. 메일 내용을 확인하고 5분 안에 인증번호를 입력해 줘.": [
      "We sent an email to the address you entered. Check it and enter the code within 5 minutes.",
      "已向您输入的邮箱发送了说明邮件，请查看并在5分钟内输入验证码。",
      "入力されたメールに案内メールを送りました。内容を確認して5分以内に認証コードを入力してください。",
    ],
    "인증번호가 올바르지 않아.": ["The verification code is incorrect.", "验证码不正确。", "認証コードが正しくありません。"],
    "인증번호가 만료됐어. 다시 시작해 줘.": ["The code expired. Start again.", "验证码已过期，请重新开始。", "認証コードの有効期限が切れました。最初からやり直してください。"],
    "인증번호는 1분 후에 다시 보낼 수 있어.": ["You can resend the code in 1 minute.", "1分钟后才能重新发送验证码。", "認証コードは1分後に再送信できます。"],
    "인증번호는 1분에 한 번만 보낼 수 있어.": ["The code can be sent once per minute.", "验证码每分钟只能发送一次。", "認証コードは1分に1回のみ送信できます。"],
    "인증번호 입력 횟수를 초과했어. 다시 시작해 줘.": ["Too many code attempts. Start again.", "验证码输入次数超限，请重新开始。", "認証コードの入力回数を超えました。最初からやり直してください。"],
    "인증 요청이 너무 많아. 잠시 후 다시 시도해 줘.": ["Too many verification requests. Try again shortly.", "验证请求过多，请稍后再试。", "認証リクエストが多すぎます。しばらくしてから再度お試しください。"],
    "인증을 완료할 수 없어. 로그인 화면에서 다시 시도해 줘.": [
      "Couldn't complete verification. Try again from the login screen.",
      "无法完成验证，请从登录页面重试。",
      "認証を完了できません。ログイン画面から再試行してください。",
    ],
    "진행 중인 인증이 없어. 다시 시작해 줘.": ["No verification in progress. Start again.", "没有进行中的验证，请重新开始。", "進行中の認証がありません。最初からやり直してください。"],
    "이메일 또는 비밀번호가 맞지 않아.": ["Email or password is incorrect.", "邮箱或密码不正确。", "メールアドレスまたはパスワードが正しくありません。"],
    "이메일을 확인해 줘.": ["Check your email.", "请查看邮箱。", "メールを確認してください。"],
    "이용이 정지된 계정이야.": ["This account is suspended.", "该账户已被停用。", "このアカウントは利用停止中です。"],
    "요청 형식이 올바르지 않아.": ["Invalid request format.", "请求格式不正确。", "リクエスト形式が正しくありません。"],
    "요청을 처리하지 못했어.": ["Couldn't process the request.", "无法处理请求。", "リクエストを処理できませんでした。"],
    "요청이 너무 많아. 잠시 후 다시 시도해 줘.": ["Too many requests. Try again shortly.", "请求过多，请稍后再试。", "リクエストが多すぎます。しばらくしてから再度お試しください。"],
    "요청이 너무 많아. 잠시 후 다시 해줘.": ["Too many requests. Try again shortly.", "请求过多，请稍后再试。", "リクエストが多すぎます。しばらくしてから再度お試しください。"],
    "잠시 후 다시 시도해 줘.": ["Please try again shortly.", "请稍后再试。", "しばらくしてから再度お試しください。"],
    "전화를 너무 자주 걸고 있어. 잠시 후 다시 해줘.": ["Calling too often. Try again shortly.", "拨打电话过于频繁，请稍后再试。", "発信が多すぎます。しばらくしてから再度お試しください。"],
    "친구 요청을 너무 많이 보냈어. 잠시 후 다시 해줘.": ["Too many friend requests. Try again shortly.", "好友请求发送过多，请稍后再试。", "フレンド申請を送りすぎました。しばらくしてから再度お試しください。"],
    "신고를 너무 많이 보냈어. 잠시 후 다시 시도해 줘.": ["Too many reports. Try again shortly.", "举报次数过多，请稍后再试。", "通報が多すぎます。しばらくしてから再度お試しください。"],
    "업로드 요청이 너무 많아. 잠시 후 다시 시도해 줘.": ["Too many upload requests. Try again shortly.", "上传请求过多，请稍后再试。", "アップロードリクエストが多すぎます。しばらくしてから再度お試しください。"],
    "업로드가 몰리고 있어. 잠시 후 다시 시도해 줘.": ["Uploads are busy. Try again shortly.", "上传量激增，请稍后再试。", "アップロードが集中しています。しばらくしてから再度お試しください。"],
    "업로드를 너무 많이 했어. 잠시 후 다시 시도해 줘.": ["You've uploaded too much. Try again shortly.", "上传次数过多，请稍后再试。", "アップロードが多すぎます。しばらくしてから再度お試しください。"],
    "서버 푸시 설정이 아직 완료되지 않았어.": ["Server push isn't configured yet.", "服务器推送尚未配置完成。", "サーバープッシュがまだ設定されていません。"],
    "서버가 새 인스턴스로 전환 중이야. 잠시 후 다시 시도해 줘.": [
      "The server is switching to a new instance. Try again shortly.",
      "服务器正在切换到新实例，请稍后再试。",
      "サーバーが新しいインスタンスへ切り替え中です。しばらくしてから再度お試しください。",
    ],
    "API를 찾을 수 없어.": ["API not found.", "找不到 API。", "API が見つかりません。"],
    "운영자만 쓸 수 있어.": ["Admins only.", "仅管理员可用。", "管理者のみ利用できます。"],
    "푸시 구독 정보가 올바르지 않아.": ["Invalid push subscription.", "推送订阅信息无效。", "プッシュ購読情報が正しくありません。"],
    "푸시를 등록한 기기가 너무 많아.": ["Too many devices registered for push.", "注册推送的设备过多。", "プッシュ登録端末が多すぎます。"],
    "파일을 읽지 못했어.": ["Couldn't read the file.", "无法读取文件。", "ファイルを読み取れませんでした。"],
    "이미지는 10MB까지 올릴 수 있어.": ["Images can be up to 10MB.", "图片最大可上传10MB。", "画像は10MBまでアップロードできます。"],
    "JPG, PNG, GIF, WEBP 이미지만 올릴 수 있어.": [
      "Only JPG, PNG, GIF, WEBP images can be uploaded.",
      "只能上传 JPG、PNG、GIF、WEBP 图片。",
      "JPG、PNG、GIF、WEBP 画像のみアップロードできます。",
    ],
    "MP4 또는 WEBM 영상만 올릴 수 있어.": ["Only MP4 or WEBM videos can be uploaded.", "只能上传 MP4 或 WEBM 视频。", "MP4 または WEBM 動画のみアップロードできます。"],
    "허용되지 않은 요청 출처야.": ["Request origin not allowed.", "请求来源不被允许。", "許可されていないリクエスト元です。"],
    "요청 처리 실패:": ["Request failed:", "请求处理失败：", "リクエスト処理失敗:"],

    // ---- TURN / ICE diagnostics surfaced to users ----
    "Metered TURN에는 TURN_USERNAME과 TURN_CREDENTIAL이 필요해. TURN_SECRET만으로는 인증할 수 없어.": [
      "Metered TURN requires TURN_USERNAME and TURN_CREDENTIAL. TURN_SECRET alone can't authenticate.",
      "Metered TURN 需要 TURN_USERNAME 和 TURN_CREDENTIAL，仅靠 TURN_SECRET 无法认证。",
      "Metered TURN には TURN_USERNAME と TURN_CREDENTIAL が必要です。TURN_SECRET だけでは認証できません。",
    ],
    "TURN 서버에 연결하지 못했어 (ICE 701). TURN 주소·포트와 UDP/TCP/TLS 방화벽 설정을 확인해줘.": [
      "Couldn't connect to the TURN server (ICE 701). Check the TURN address/port and UDP/TCP/TLS firewall rules.",
      "无法连接 TURN 服务器（ICE 701）。请检查 TURN 地址/端口及 UDP/TCP/TLS 防火墙设置。",
      "TURN サーバーに接続できません (ICE 701)。TURN のアドレス・ポートと UDP/TCP/TLS ファイアウォール設定を確認してください。",
    ],
    "TURN 포트가 1로 설정돼 있어. Metered 주소의 포트 80/443으로 바꿔줘.": [
      "TURN port is set to 1. Change it to port 80/443 of the Metered address.",
      "TURN 端口被设置为1，请改为 Metered 地址的 80/443 端口。",
      "TURN ポートが 1 に設定されています。Metered アドレスの 80/443 ポートに変更してください。",
    ],
    "화면 연결 실패. TURN 주소와 인증정보를 확인해줘.": [
      "Screen connection failed. Check the TURN address and credentials.",
      "屏幕连接失败，请检查 TURN 地址和认证信息。",
      "画面接続に失敗しました。TURN のアドレスと認証情報を確認してください。",
    ],
    "화면 연결 실패. 다른 네트워크에서는 TURN 설정이 필요해.": [
      "Screen connection failed. Different networks require TURN settings.",
      "屏幕连接失败，跨网络连接需要配置 TURN。",
      "画面接続に失敗しました。異なるネットワーク間では TURN の設定が必要です。",
    ],
    "📡 근거리 통신": ["📡 Nearby", "📡 附近通信", "📡 近距離通信"],
    "근거리 통신 (인터넷 없이)": [
      "Nearby chat (no internet)",
      "附近通信（无需网络）",
      "近距離通信（インターネット不要）",
    ],
    "인터넷 없이 가까운 기기끼리 메시지를 주고받아. (약 10~30m, 양쪽 모두 MySocial 앱 필요)": [
      "Message nearby devices without internet. (About 10–30 m; both devices need the MySocial app)",
      "无需网络即可与附近设备互发消息。（约10~30米，双方都需要 MySocial 应用）",
      "インターネットなしで近くの端末とメッセージできる。（約10〜30m、両方とも MySocial アプリが必要）",
    ],
    "켜는 중...": ["Starting...", "正在开启...", "起動中..."],
    "검색 중": ["Searching", "搜索中", "検索中"],
    "꺼짐": ["Off", "已关闭", "オフ"],
    "오류": ["Error", "错误", "エラー"],
    "켜기": ["Turn on", "开启", "オンにする"],
    "내 표시 이름": ["My display name", "我的昵称", "表示名"],
    "가까운 기기": ["Nearby devices", "附近设备", "近くの端末"],
    "근거리 모드를 켜면 주변 기기를 찾아.": [
      "Turn on nearby mode to find devices around you.",
      "开启附近模式即可搜索周围设备。",
      "近距離モードをオンにすると周囲の端末を探します。",
    ],
    "주변 기기를 찾는 중... 상대도 근거리 모드를 켜야 보여.": [
      "Searching for nearby devices... the other person must turn on nearby mode too.",
      "正在搜索附近设备……对方也需要开启附近模式。",
      "近くの端末を検索中…相手も近距離モードをオンにする必要があります。",
    ],
    "메시지를 입력...": ["Type a message...", "输入消息...", "メッセージを入力..."],
    "화면을 닫으면 근거리 모드가 꺼져.": [
      "Closing this screen turns off nearby mode.",
      "关闭此界面后附近模式也会关闭。",
      "画面を閉じると近距離モードがオフになります。",
    ],
    "내 표시 이름을 먼저 적어 줘.": [
      "Enter your display name first.",
      "请先输入你的昵称。",
      "先に表示名を入力してください。",
    ],
    "연결됨 · 눌러서 대화": [
      "Connected · tap to chat",
      "已连接 · 点按聊天",
      "接続済み · タップでチャット",
    ],
    "눌러서 연결": ["Tap to connect", "点按连接", "タップして接続"],
    "첫 메시지를 보내 봐. 인터넷 없이도 전달돼.": [
      "Send the first message. It works without internet.",
      "发送第一条消息吧，无需网络也能送达。",
      "最初のメッセージを送ってみて。インターネットなしでも届きます。",
    ],
    "먼저 상대와 연결해 줘.": [
      "Connect to the other person first.",
      "请先与对方建立连接。",
      "先に相手と接続してください。",
    ],
    "근거리 모드를 켜지 못했어.": [
      "Couldn't turn on nearby mode.",
      "无法开启附近模式。",
      "近距離モードをオンにできませんでした。",
    ],
    "전송하지 못했어.": ["Couldn't send the message.", "消息发送失败。", "送信できませんでした。"],
    "연결하지 못했어.": ["Couldn't connect.", "无法连接。", "接続できませんでした。"],
    "연결하지 못했어. 상대가 근거리 모드를 켰는지 확인해 줘.": [
      "Couldn't connect. Check that the other person has nearby mode on.",
      "无法连接。请确认对方已开启附近模式。",
      "接続できません。相手が近距離モードをオンにしているか確認してください。",
    ],
    "MySocial 사용자": ["MySocial user", "MySocial 用户", "MySocial ユーザー"],
    "상대": ["The other person", "对方", "相手"],
    "근거리 모드를 먼저 켜 줘.": [
      "Turn on nearby mode first.",
      "请先开启附近模式。",
      "先に近距離モードをオンにしてください。",
    ],
    "오늘 메일 발송 한도를 넘었어. 잠시 후 다시 시도해 줘.": [
      "Today's email limit was reached. Try again later.",
      "今日的邮件发送已达上限，请稍后再试。",
      "本日のメール送信上限に達しました。しばらくしてから再試行してください。",
    ],
    "지금은 로그인 인증 메일만 보낼 수 있어. 잠시 후 다시 시도해 줘.": [
      "Only login verification emails can be sent right now. Try again later.",
      "现在只能发送登录验证邮件，请稍后再试。",
      "現在はログイン認証メールのみ送信できます。しばらくしてから再試行してください。",
    ],
    "오늘 인증 메일 발송 한도를 넘었어. 잠시 후 다시 시도해 줘.": [
      "Today's verification email limit was reached. Try again later.",
      "今日的验证邮件发送已达上限，请稍后再试。",
      "本日の認証メール送信上限に達しました。しばらくしてから再試行してください。",
    ],
    "이 이메일로 인증 메일을 너무 많이 보냈어. 잠시 후 다시 시도해 줘.": [
      "Too many verification emails were sent to this address. Try again later.",
      "该邮箱收到的验证邮件过多，请稍后再试。",
      "このメールアドレスへの認証メール送信が多すぎます。しばらくしてから再試行してください。",
    ],
    "인증 메일을 보내지 못했어. 잠시 후 다시 시도해 줘.": [
      "Couldn't send the verification email. Try again later.",
      "无法发送验证邮件，请稍后再试。",
      "認証メールを送信できませんでした。しばらくしてから再試行してください。",
    ],
  };

  // Dynamic strings: numbers, names, dates, status values.
  // Each rule returns a translated string or null.
  var RULES = [
    { re: /^연결 상태: (.*)$/, f: function (m, l, t) { return t("연결 상태: ") + m[1]; } },
    { re: /^(\d+)명$/, f: function (m, l) { return l === "en" ? m[1] + " members" : m[1] + "人"; } },
    { re: /^지금은 최대 (\d+)명까지 동시 방송 가능해\. 앞 (\d+)명에게만 연결해\.$/, f: function (m, l) {
      if (l === "en") return "You can broadcast to up to " + m[1] + " people at once. Connecting to the first " + m[2] + ".";
      if (l === "zh") return "最多可同时向 " + m[1] + " 人直播，只连接前 " + m[2] + " 人。";
      return "同時に最大" + m[1] + "人まで配信できます。最初の" + m[2] + "人にのみ接続します。";
    } },
    { re: /^(\d+)명에게 연결 중\.\.\.$/, f: function (m, l) {
      if (l === "en") return "Connecting to " + m[1] + " people...";
      if (l === "zh") return "正在连接 " + m[1] + " 人...";
      return m[1] + "人に接続中...";
    } },
    { re: /^📡 (\d+)명에게 화면 방송 중(?: · (\d+)명은 연결하지 못했어 \(지금은 한 번에 1통화만 가능\))?$/, f: function (m, l) {
      var head = l === "en" ? "📡 Broadcasting to " + m[1] + " people"
        : l === "zh" ? "📡 正在向 " + m[1] + " 人直播屏幕"
        : "📡 " + m[1] + "人に画面配信中";
      if (!m[2]) return head;
      return l === "en" ? head + " · " + m[2] + " couldn't connect (only 1 call at a time)"
        : l === "zh" ? head + " · " + m[2] + " 人未能连接（当前一次仅支持1通话）"
        : head + " · " + m[2] + "人は接続できませんでした（現在、同時に1通話のみ）";
    } },
    { re: /^(.*) 실패: (.*)$/, f: function (m, l, t) {
      var stage = t(m[1]);
      var err = t(m[2]);
      if (l === "en") return stage + " failed: " + err;
      if (l === "zh") return stage + "失败：" + err;
      return stage + " 失敗: " + err;
    } },
    { re: /^사진을 불러오지 못했어\. (.*)$/, f: function (m, l, t) {
      var err = t(m[1]);
      if (l === "en") return "Couldn't load the photo. " + err;
      if (l === "zh") return "无法加载照片。" + err;
      return "写真を読み込めませんでした。" + err;
    } },
    { re: /^(.*) · 화면 공유$/, f: function (m, l, t) { return t(m[1]) + " " + t("· 화면 공유"); } },
    { re: /^(.*) · 화면 보기$/, f: function (m, l, t) { return t(m[1]) + " " + t("· 화면 보기"); } },
    { re: /^(.*) 님의 초대$/, f: function (m, l, t) {
      var name = m[1];
      if (l === "en") return name + "'s invite";
      if (l === "zh") return name + " 的邀请";
      return name + "さんの招待";
    } },
    { re: /^🖥️ (.*) 님$/, f: function (m, l) {
      if (l === "ja") return "🖥️ " + m[1] + "さん";
      return "🖥️ " + m[1];
    } },
    { re: /^(.*) 님$/, f: function (m, l) {
      if (l === "ja") return m[1] + "さん";
      return m[1];
    } },
    { re: /^(.*)에게 전화 중$/, f: function (m, l) {
      if (l === "en") return "Calling " + m[1] + "...";
      if (l === "zh") return "正在呼叫 " + m[1] + "...";
      return m[1] + "に発信中...";
    } },
    { re: /^(.*) \(오프라인\)$/, f: function (m, l) {
      if (l === "en") return m[1] + " (offline)";
      if (l === "zh") return m[1] + "（离线）";
      return m[1] + "（オフライン）";
    } },
    { re: /^그룹 멤버에게 화면 방송 \(최대 (\d+)명\)$/, f: function (m, l) {
      if (l === "en") return "Broadcast screen to group members (up to " + m[1] + ")";
      if (l === "zh") return "向群组成员直播屏幕（最多 " + m[1] + " 人）";
      return "グループメンバーに画面配信（最大" + m[1] + "人）";
    } },
    { re: /^친구 요청\/친구 (\d+)건$/, f: function (m, l) {
      if (l === "en") return "Friend requests/friends: " + m[1];
      if (l === "zh") return "好友请求/好友 " + m[1] + " 条";
      return "フレンド申請/フレンド " + m[1] + " 件";
    } },
    { re: /^새 버전 (.*)이 나왔어$/, f: function (m, l) {
      if (l === "en") return "New version " + m[1] + " is available";
      if (l === "zh") return "新版本 " + m[1] + " 已发布";
      return "新しいバージョン " + m[1] + " が公開されました";
    } },
    { re: /^오전 (\d{1,2}):(\d{2})$/, f: function (m, l) {
      if (l === "en") return m[1] + ":" + m[2] + " AM";
      if (l === "zh") return "上午" + m[1] + ":" + m[2];
      return "午前" + m[1] + ":" + m[2];
    } },
    { re: /^오후 (\d{1,2}):(\d{2})$/, f: function (m, l) {
      if (l === "en") return m[1] + ":" + m[2] + " PM";
      if (l === "zh") return "下午" + m[1] + ":" + m[2];
      return "午後" + m[1] + ":" + m[2];
    } },
    { re: /^(\d{1,2})\. (\d{1,2})\. (오전|오후) (\d{1,2}):(\d{2})$/, f: function (m, l) {
      if (l === "en") return m[2] + "/" + m[1] + " " + m[4] + ":" + m[5] + (m[3] === "오전" ? " AM" : " PM");
      if (l === "zh") return m[1] + "月" + m[2] + "日 " + (m[3] === "오전" ? "上午" : "下午") + m[4] + ":" + m[5];
      return m[1] + "月" + m[2] + "日 " + (m[3] === "오전" ? "午前" : "午後") + m[4] + ":" + m[5];
    } },
    { re: /^TURN 서버가 인증 또는 릴레이 요청을 거부했어 \(ICE (.*)\)\. 배포 설정의 TURN 인증 방식과 계정 정보를 확인해줘\.$/, f: function (m, l) {
      if (l === "en") return "The TURN server rejected authentication or relay requests (ICE " + m[1] + "). Check the TURN auth method and credentials in your deployment settings.";
      if (l === "zh") return "TURN 服务器拒绝了认证或中继请求（ICE " + m[1] + "）。请检查部署设置中的 TURN 认证方式和账户信息。";
      return "TURN サーバーが認証またはリレー要求を拒否しました (ICE " + m[1] + ")。デプロイ設定の TURN 認証方式とアカウント情報を確認してください。";
    } },
    { re: /^(.*)님의 새 메시지$/, f: function (m, l) {
      if (l === "en") return "New message from " + m[1];
      if (l === "zh") return m[1] + " 发来新消息";
      return m[1] + "さんから新着メッセージ";
    } },
    { re: /^어제$/, f: function (m, l) { return l === "en" ? "Yesterday" : l === "zh" ? "昨天" : "昨日"; } },
    { re: /^(.*)님과 통화 중$/, f: function (m, l) {
      if (l === "en") return "In a call with " + m[1];
      if (l === "zh") return "正在与 " + m[1] + " 通话";
      return m[1] + "さんと通話中";
    } },
    { re: /^(.*)님의 음성 통화야\. 받을까\?$/, f: function (m, l) {
      if (l === "en") return "Voice call from " + m[1] + ". Answer?";
      if (l === "zh") return m[1] + " 的语音通话，接听吗？";
      return m[1] + "さんからの音声通話です。受信しますか？";
    } },
    { re: /^(.*)님과 친구를 끊을까\? 1:1 메시지와 통화도 끊겨\.$/, f: function (m, l) {
      if (l === "en") return "Unfriend " + m[1] + "? 1:1 messages and calls will stop too.";
      if (l === "zh") return "要与 " + m[1] + " 解除好友吗？1:1消息和通话也会停止。";
      return m[1] + "さんとフレンド解除しますか？1:1のメッセージと通話もできなくなります。";
    } },
    { re: /^(\d+)건$/, f: function (m, l) {
      return l === "en" ? m[1] + " items" : m[1] + "件";
    } },
    { re: /^(\d+)명\)$/, f: function (m, l) {
      return l === "en" ? m[1] + ")" : m[1] + "人）";
    } },
    { re: /^오늘$/, f: function (m, l) { return l === "en" ? "Today" : l === "zh" ? "今天" : "今日"; } },
    { re: /^방금$/, f: function (m, l) { return l === "en" ? "Just now" : l === "zh" ? "刚刚" : "たった今"; } },
    { re: /^(.+)에 연결하는 중\.\.\.$/, f: function (m, l) {
      if (l === "en") return "Connecting to " + m[1] + "...";
      if (l === "zh") return "正在连接 " + m[1] + "...";
      return m[1] + " に接続中...";
    } },
    { re: /^(.+) \(근거리\)$/, f: function (m, l) {
      if (l === "en") return m[1] + " (nearby)";
      if (l === "zh") return m[1] + "（附近）";
      return m[1] + "（近く）";
    } },
    { re: /^(.+)와의 연결이 끊겼어\.$/, f: function (m, l) {
      if (l === "en") return "Connection to " + m[1] + " was lost.";
      if (l === "zh") return "与 " + m[1] + " 的连接已断开。";
      return m[1] + " との接続が切れました。";
    } },
  ];

  var lang = "ko";

  var IDX = {};
  for (var dk in D) IDX[dk.trim()] = D[dk];

  function lookup(str, l) {
    var hit = IDX[str];
    if (!hit) return null;
    return l === "en" ? hit[0] : l === "zh" ? hit[1] : hit[2];
  }

  function translate(str, l) {
    if (!str || l === "ko" || !HANGUL.test(str)) return str;
    var m = /^(\s*)([\s\S]*?)(\s*)$/.exec(str);
    var lead = m[1], core = m[2], trail = m[3];
    if (!core) return str;
    var hit = lookup(core, l);
    if (hit == null && /\.$/.test(core)) {
      var bare = lookup(core.slice(0, -1), l);
      if (bare != null) hit = bare.replace(/[.。]$/, "") + ".";
    }
    if (hit != null) return lead + hit + trail;
    for (var i = 0; i < RULES.length; i++) {
      var r = RULES[i].re.exec(core);
      if (r) {
        var out = RULES[i].f(r, l, function (s) { return translate(s, l); });
        if (out != null) return lead + out + trail;
      }
    }
    return str;
  }

  // ---------- DOM layer ----------
  var textSrc = typeof WeakMap === "function" ? new WeakMap() : null; // Text -> {src, out}
  var attrSrc = typeof WeakMap === "function" ? new WeakMap() : null; // Element -> {attr: {src, out}}
  var ATTRS = ["placeholder", "title", "aria-label", "alt"];
  var SKIP = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEXTAREA: 1, CODE: 1, PRE: 1 };
  var SKIP_SELECTOR = ".bubble, .avatar, [data-no-i18n], #msLang";

  function skipNode(node) {
    var el = node.nodeType === 1 ? node : node.parentElement;
    if (!el) return false;
    if (SKIP[el.tagName]) return true;
    return !!(el.closest && el.closest(SKIP_SELECTOR));
  }

  function applyText(node) {
    var cur = node.nodeValue;
    if (!cur) return;
    var rec = textSrc.get(node);
    var src;
    if (rec && cur === rec.out) src = rec.src;
    else if (HANGUL.test(cur)) src = cur;
    else { if (rec) textSrc.delete(node); return; }
    var out = translate(src, lang);
    if (rec) { rec.src = src; rec.out = out; }
    else textSrc.set(node, { src: src, out: out });
    if (cur !== out) node.nodeValue = out;
  }

  function applyAttrs(el) {
    if (!el || el.nodeType !== 1 || SKIP[el.tagName]) return;
    var map = attrSrc.get(el);
    for (var i = 0; i < ATTRS.length; i++) {
      var a = ATTRS[i];
      var v = el.getAttribute && el.getAttribute(a);
      if (!v) continue;
      var rec = map && map[a];
      var src;
      if (rec && v === rec.out) src = rec.src;
      else if (HANGUL.test(v)) src = v;
      else continue;
      if (!map) { map = {}; attrSrc.set(el, map); }
      var out = translate(src, lang);
      map[a] = { src: src, out: out };
      if (v !== out) el.setAttribute(a, out);
    }
  }

  function translateTree(root) {
    if (!root) return;
    if (root.nodeType === 3) { applyText(root); return; }
    if (root.nodeType === 1) {
      if (skipNode(root)) return;
      applyAttrs(root);
      var attrEls = root.querySelectorAll ? root.querySelectorAll("[placeholder],[title],[aria-label],[alt]") : [];
      for (var i = 0; i < attrEls.length; i++) applyAttrs(attrEls[i]);
    }
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        if (SKIP[n.parentElement && n.parentElement.tagName] || skipNode(n)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    var n;
    while ((n = walker.nextNode())) applyText(n);
  }

  var pending = [];
  var scheduled = false;
  function flush() {
    scheduled = false;
    var batch = pending.splice(0);
    for (var i = 0; i < batch.length; i++) translateTree(batch[i]);
  }
  function schedule(node) {
    pending.push(node);
    if (!scheduled) {
      scheduled = true;
      (window.requestAnimationFrame || window.setTimeout)(flush);
    }
  }

  var observer = null;
  function startObserver() {
    if (observer || !window.MutationObserver || !document.body) return;
    observer = new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var mu = muts[i];
        if (mu.type === "attributes") { schedule(mu.target); continue; }
        if (mu.type === "characterData") {
          // App replaced text content: refresh its source record.
          var rec = textSrc.get(mu.target);
          if (rec && mu.target.nodeValue !== rec.out) {
            textSrc.delete(mu.target);
          }
          schedule(mu.target);
          continue;
        }
        for (var j = 0; j < mu.addedNodes.length; j++) schedule(mu.addedNodes[j]);
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ATTRS,
    });
  }

  function setLang(l) {
    if (LANGS.indexOf(l) < 0) l = "ko";
    lang = l;
    try { localStorage.setItem(STORAGE_KEY, l); } catch (e) {}
    document.documentElement.lang = l;
    var sel = document.getElementById("msLang");
    if (sel && sel.value !== l) sel.value = l;
    translateTree(document.body);
  }

  function initialLang() {
    try {
      var saved = localStorage.getItem(STORAGE_KEY);
      if (saved && LANGS.indexOf(saved) >= 0) return saved;
    } catch (e) {}
    var nav = (navigator.language || "ko").toLowerCase();
    if (nav.indexOf("ko") === 0) return "ko";
    if (nav.indexOf("zh") === 0) return "zh";
    if (nav.indexOf("ja") === 0) return "ja";
    return "en";
  }

  function buildSwitcher() {
    if (document.getElementById("msLang")) return;
    var sel = document.createElement("select");
    sel.id = "msLang";
    sel.setAttribute("aria-label", "Language");
    sel.title = "Language / 언어 / 语言 / 言語";
    for (var i = 0; i < LANGS.length; i++) {
      var o = document.createElement("option");
      o.value = LANGS[i];
      o.textContent = (lang === LANGS[i] ? "🌐 " : "") + LANG_LABEL[LANGS[i]];
      sel.appendChild(o);
    }
    sel.style.cssText = "margin-left:8px;padding:6px 8px;border-radius:10px;border:1px solid #25334f;background:#17223a;color:#edf3ff;font:inherit;font-size:13px;max-width:110px;cursor:pointer";
    sel.value = lang;
    sel.addEventListener("change", function () {
      setLang(sel.value);
      for (var k = 0; k < sel.options.length; k++) {
        sel.options[k].textContent = (sel.value === sel.options[k].value ? "🌐 " : "") + LANG_LABEL[sel.options[k].value];
      }
    });
    var host = document.querySelector(".top .actions") || document.querySelector(".top") || document.body;
    host.insertBefore(sel, host.firstChild);
  }

  // Native dialogs and notifications are not DOM-translated.
  function hookDialogs() {
    var c = window.confirm, p = window.prompt, a = window.alert;
    window.confirm = function (msg) { return c.call(window, translate(String(msg), lang)); };
    window.prompt = function (msg, def) { return p.call(window, translate(String(msg), lang), def); };
    window.alert = function (msg) { return a.call(window, translate(String(msg), lang)); };
    var N = window.Notification;
    if (N) {
      var Patched = function (title, opts) { return new N(translate(String(title), lang), opts); };
      try {
        Object.setPrototypeOf(Patched, N);
        Patched.permission = N.permission;
        Patched.requestPermission = function () { return N.requestPermission(); };
        Patched.prototype = N.prototype;
        window.Notification = Patched;
      } catch (e) {}
    }
  }

  function init() {
    lang = initialLang();
    document.documentElement.lang = lang;
    hookDialogs();
    buildSwitcher();
    translateTree(document.body);
    startObserver();
    // App replaces body content rarely; re-scan after initial script loads.
    window.addEventListener("load", function () { translateTree(document.body); buildSwitcher(); });
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { translate: translate, D: D, RULES: RULES, LANGS: LANGS };
  } else if (typeof window !== "undefined" && typeof document !== "undefined") {
    window.MySocialI18n = { translate: translate, setLang: setLang, getLang: function () { return lang; }, LANGS: LANGS };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init);
    } else {
      init();
    }
  }
})();
