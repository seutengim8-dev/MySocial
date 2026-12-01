# MySocial 설치 기능 (PWA) 적용 가이드

이 폴더의 `public/` 안 파일들을 **MySocial 프로젝트의 정적 파일 폴더(보통 `public/`)** 에 그대로 복사하면 돼.
(`sw.js`는 반드시 사이트 맨 루트(`/sw.js`)로 접근돼야 함 → 정적 폴더 바로 아래에 둬)

## 1) 파일 복사
```
public/manifest.webmanifest
public/sw.js
public/install.js
public/install.css
public/icons/icon-192.png
public/icons/icon-512.png
public/icons/maskable-512.png
public/icons/apple-touch-icon.png
```

## 2) 홈페이지 HTML (index.html 등) 수정

### `<head>` 안에 추가
```html
<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="#6c5ce7">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="MySocial">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<link rel="stylesheet" href="/install.css">
```

### 다운로드 버튼을 넣고 싶은 곳에 추가
```html
<button id="installBtn" type="button">⬇️ 앱 다운로드</button>
```

### `</body>` 바로 위에 추가
```html
<script src="/install.js"></script>
```

## 3) 서버 (Express) 확인
이미 `express.static('public')` 를 쓰고 있으면 추가 작업 없음.
혹시 `/sw.js` 가 안 열리거나 manifest 타입 오류가 나면 서버 파일에 아래를 **express.static 위에** 추가:

```js
app.get('/sw.js', (req, res) => {
  res.set('Content-Type', 'application/javascript');
  res.set('Service-Worker-Allowed', '/');
  res.set('Cache-Control', 'no-cache');
  res.sendFile(path.join(__dirname, 'public', 'sw.js'));
});
app.get('/manifest.webmanifest', (req, res) => {
  res.set('Content-Type', 'application/manifest+json');
  res.sendFile(path.join(__dirname, 'public', 'manifest.webmanifest'));
});
```
(`path`가 없으면 맨 위에 `const path = require('path');`)

## 4) 배포 후 테스트
Render에 푸시하면 자동 배포돼 (HTTPS 라서 설치 조건 OK).

| 기기 | 동작 |
|---|---|
| 컴퓨터 (크롬/엣지) | 버튼 누르면 설치창 → 설치하면 바탕화면/시작메뉴에 MySocial 아이콘 생김 |
| 안드로이드 (크롬) | 버튼 누르면 설치창 → 홈 화면에 앱으로 추가 |
| 아이폰 | 자동 설치창이 **없음(애플 정책)**. 버튼 누르면 Safari 설치 안내가 뜸 → 공유 → 홈 화면에 추가 |

## 주의
- 설치된 앱은 Render 서버 주소를 그대로 여는 거라, 코드 업데이트하면 앱도 자동으로 최신이 돼.
- 코드 크게 바꿨는데 옛날 화면이 보이면 `public/sw.js` 맨 위 `CACHE = 'mysocial-shell-v1'` 을 `v2`로 올려.
- `/api`, `/socket.io`, `/uploads` 는 캐시 안 하게 해놨어. 만약 API 주소가 다르면 `sw.js` fetch 부분 경로를 맞춰줘.
