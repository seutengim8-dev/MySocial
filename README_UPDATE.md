# MySocial 업데이트 (설치 기능 + 관리자 수정)

이 폴더는 **저장소와 같은 경로**로 되어 있어. 같은 위치에 올려서 덮어쓰면 돼.

## 1) 올릴 파일 (덮어쓰기)
| 올릴 위치 | 내용 |
|---|---|
| `server.js` (루트) | 관리자 페이지 `/admin` 연결 + 운영자 지정은 최고 관리자만 + 앱에서 릴스 삭제 시 활동 기록 |
| `public/index.html` | 화면 **맨 아래**에 **⬇️ MySocial 앱 설치** 버튼 추가 (로그인 화면/앱 화면 모두) |
| `public/sw.js` | 기존 푸시/전화 알림 코드 **그대로 유지** + 설치용 캐시 추가 |
| `public/manifest.webmanifest` | id/scope/설명 추가 (아이콘 경로는 기존 그대로) |
| `public/install.js` | 새 파일 (설치 버튼 동작) |
| `public/install.css` | 새 파일 (설치 안내창 디자인) |
| `public/download.html` | 설치 버튼 + 기기별 안내. APK 파일이 실제로 있을 때만 APK 버튼 표시 |

## 2) 저장소에서 지울 파일 (전에 잘못 올라간 것들)
서버는 `public/` 폴더만 서빙해서 아래 파일들은 쓰이지 않고, 특히 루트 `sw.js`를 `public/`에 복사하면 **푸시 알림이 죽어**.
- `mysocial-install/` 폴더 전체
- 루트의 `sw.js`, `manifest.webmanifest`, `install.js`, `install.css`
- 루트의 `icon-192.png`, `icon-512.png`, `maskable-512.png`, `apple-touch-icon.png`
- 루트의 `README_INSTALL.md`

## 3) Render 환경변수 확인 (이게 제일 중요)
Render 대시보드 → mysocial → Environment 에서 확인:
- `ADMIN_EMAILS` = 네 이메일 (소문자, 여러 명이면 쉼표로). **없으면 관리자가 한 명도 없어.**
- `RESEND_API_KEY`, `MAIL_FROM` = 로그인 인증번호 메일용
- 관리자 계정은 **이메일 인증(로그인 시 인증번호)을 한 번 통과**해야 관리자로 인정돼. 로그아웃했다가 다시 로그인해서 인증번호까지 입력해 봐.

## 4) 배포 후 테스트
1. `https://mysocial-ixb3.onrender.com/admin` 열기 → "관리자 권한 확인 완료"가 뜨면 성공.
2. 화면 맨 아래 **⬇️ MySocial 앱 설치** 버튼: 컴퓨터는 설치창, 안드로이드는 홈 화면 추가, 아이폰은 안내창.
3. 푸시 알림(🔔)이 여전히 오는지 확인.
4. 설치 후 옛날 화면이 보이면 새로고침 한 번 (서비스워커가 갱신됨).
