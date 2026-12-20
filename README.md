# MySocial — SNS 동시통역 어시스턴트

SNS 앱이 아니라, **모든 SNS를 더 잘 쓰도록 도와주는 앱**이야.

- **실시간 동시통역**: 카카오톡·라인·디스코드 등에서 받은 메시지를 자동으로 번역해 플로팅 창으로 보여주고, 음성 통화(스피커폰) 중에는 상대 음성을 인식해 번역해 준다. (Android 온디바이스 ML Kit 번역, 모델 다운로드 후 오프라인 동작)
- **실시간 관계 온도·톤 경고 (Android)**: 접근성 서비스가 다른 SNS의 메시지를 감지할 때마다 관계 온도를 다시 계산해 플로팅 배지·카드에 바로 표시하고, 입력창에 문장을 쓰는 동안에도 톤 위험을 실시간으로 경고한다. 앱 안의 '실시간 관계 온도' 카드는 모든 플랫폼(Android·iOS·PC)에서 동작한다.
- **보내기 전 톤 경고**: 상대에게 까칠하게 들릴 수 있는 문장을 미리 감지하고 순화 표현을 제안한다.
- **관계 온도계**: 대화의 말투·빈도·관심 표현·답장 흐름을 분석해 관계 온도를 예측한다.
- **공유 연동**: 다른 앱에서 문장을 공유하면 톤 검사 화면이 바로 열린다.

Android·iOS 앱의 분석은 기기에서만 처리되고, 서버에는 어떤 대화 내용도 저장되지 않는다. PC 선택 번역은 기기 내 번역을 우선 사용하고, 준비되지 않았을 때만 선택한 문장을 Google 번역으로 전송한다(MySocial 서버 저장 없음).

## 구조

- `server.js` — 의존성 없는 Node 정적 서버. 웹은 다운로드 껍데기(`public/`)만 제공하고 `/api/health`, `/api/app-version`을 응답한다.
- `app/` — Capacitor 앱 UI + 핵심 엔진(`app/core/*.js`: 언어 감지, 톤 분석, 관계 온도계, 웹 내장 번역). 브라우저에서는 `http://localhost:3000/app/`로 미리 볼 수 있고, PC PWA로 설치할 수도 있다.
- `android/` — Capacitor Android 프로젝트. 접근성 서비스(채팅 감지·번역), 플로팅 오버레이, 음성 통역 서비스, ML Kit 번역 플러그인 포함.
- `ios/` — Capacitor iOS 프로젝트. `SnsAssistant` 플러그인(ML Kit Translate, SFSpeechRecognizer+AVSpeechSynthesizer 음성 통역), 공유 시트 확장(`ios/App/ShareExtension`, `mysocial://share` URL 스킴).
- `public/` — 랜딩/다운로드 페이지와 `downloads/mysocial.apk`, 버전 메타.
- `desktop/` — Windows 선택 번역 Electron 앱(전역 단축키 + 항상 위 오버레이).
- `tests/` — Node 내장 테스트.

## iOS 앱

iOS는 다른 앱 화면을 읽거나 전역 오버레이를 띄울 수 없어서 지원 범위가 다르다.

- 앱 안에서: 문장 통역(온디바이스 ML Kit), 음성 통역(마이크·음성 인식·TTS, 통화 시 스피커폰), 톤 경고, 관계 온도계. 음성 통역으로 인식된 문장은 기록에 쌓여 관계 온도계에 쓰인다.
- 공유 시트: 다른 앱에서 문장을 공유 → `MySocial` 선택 → `mysocial://share?text=...`로 앱을 열어 톤 검사를 바로 실행.
- 배포: Apple Developer 계정(유료) 없이 쓰도록 GitHub Actions(macOS)에서 **unsigned IPA**를 빌드해 GitHub Release `ios-latest`에 올린다. 사용자는 Sideloadly/AltStore 등에 무료 Apple ID로 사이드로드해 설치한다. (IPA 파일은 iOS에서 문서로 표시되며, 설치 앱이 필요하다.)
- 설치 없이 바로 쓰려면 `/app/`을 Safari에서 열고 **공유 → 홈 화면에 추가**(PWA)하면 앱처럼 사용할 수 있다(톤·온도계·기록은 동작, 온디바이스 번역은 네이티브 앱에서만).
- 로컬 빌드는 macOS + Xcode + CocoaPods 필요: `npx cap sync ios && cd ios/App && pod install && open App.xcworkspace`.

## PC(Windows · macOS · Linux) 앱

- Chrome·Edge로 `/app/`을 열고 **PC/Mac에 앱으로 설치**(앱 설정의 설치 버튼 또는 주소창 설치 아이콘)를 누르면 작업표시줄·Dock 아이콘과 독립 창으로 실행되는 PWA로 설치된다.
- PC 앱에서 바로 되는 것: 문장 통역(Chrome 내장 Translator API, 모델 다운로드 후 오프라인), 음성 통역(Web Speech API + TTS), 톤 검사, 관계 온도계, 최근 기록(localStorage). 서비스 워커가 셸을 캐시해 오프라인에서도 톤·온도계·기록이 동작한다.
- 다른 앱 메시지 자동 감지·플로팅 창·실시간 톤 경고는 OS 샌드박스 제약으로 Android 앱에서만 지원한다. iPhone과 PC 브라우저는 다른 앱 화면을 읽을 수 없어, 앱 안에서 번역·음성 통역·붙여넣기 분석으로 동작한다. (앱 안의 실시간 관계 온도 카드는 기록이 쌓일 때마다 자동 갱신된다.)
- macOS Safari는 **파일 → Dock에 추가**로 설치할 수 있다.

### Windows 선택 번역 앱 (`desktop/`)

- 카카오톡 PC·디스코드·브라우저 등 아무 앱에서 문장을 선택하고 **Ctrl+Alt+T**를 누르면, 선택한 문장을 읽어 항상 위 작은 창에 번역을 보여준다. 화면 자동 캡처·OCR·다른 앱 자동 읽기는 하지 않는다.
- Electron 앱은 메인 창에서 `/app/`을 열고 트레이에 상주한다. 전역 단축키가 동작하도록 창을 닫아도 트레이에서 계속 실행되며, 트레이 메뉴의 **종료**로 끝낸다.
- 번역은 메인 창의 Chrome 내장 Translator API(온디바이스)를 우선 사용하고, 모델이 준비되지 않았거나 내장 번역을 쓸 수 없을 때만 `/desktop/lib/translate.js`의 Google 번역으로 넘어간다. 이때도 선택·복사된 문장만 전송하며 MySocial 서버에는 저장하지 않는다. 오버레이에 현재 처리 방식(기기 내 번역/Google 번역)을 표시한다.
- 로컬 실행: `cd desktop && npm ci && npm start`. Windows 패키징: `npm run dist:win` → `desktop/dist/MySocial-PC.exe`. macOS 패키징은 macOS에서 `npm run dist:mac`.
- CI: `.github/workflows/build-desktop.yml`이 Windows 러너에서 portable EXE와 SHA-256을 빌드해 GitHub Release `pc-latest`에 올린다. 서명되지 않은 선택 실행 파일이라 SmartScreen 경고가 표시될 수 있으므로, 공식 릴리스의 SHA-256과 일치할 때만 실행하도록 안내한다.
- macOS는 별도 네이티브 빌드 대신 기존 PWA 설치를 사용한다. macOS에서 Electron 빌드를 하려면 `npm run dist:mac`으로 DMG를 만들 수 있다(서명 없음). macOS에서 선택 문장 복사(⌘+C 시뮬레이션)를 쓰려면 시스템 설정 → 개인정보 보호 및 보안 → 손쉬운 사용에서 MySocial을 허용해야 한다.

## Android 실시간 온도·톤

- **내장 MySocial 훅**: `MySocial 훅 켜기`는 앱에 포함된 접근성 서비스를 사용하므로 LSPosed나 루트 권한이 필요 없다. Android 접근성 접근은 사용자 동의가 필요한 보호된 권한이라, 첫 사용 때 시스템 설정에서 직접 서비스를 켜야 한다. 대상 앱이 텍스트 변경을 허용하면 직접 바꾸고, 아니면 접근성 오버레이로 번역을 표시한다.
- **전체 번역**: `translateAll` 설정(기본 ON, 통역 탭 상단·설정 탭에서 ON/OFF)이 켜져 있으면 화면에서 감지한 모든 메시지를 자동으로 양방향 번역한다. 메시지 뷰가 텍스트 변경(`ACTION_SET_TEXT`)을 허용하면 그 앱의 말풍선 글자를 번역문으로 **직접 바꿔** 자연스럽게 보여주고, 허용하지 않는 앱은 원문 위치에 말풍선을 덧그려 표시한다(플로팅 카드 없음). 상대 메시지는 `arrivalLang`(실시간 도착 번역)으로, 내가 보낸 메시지는 `partnerLang`으로 번역하며(이미 대상 언어면 건너뜀), 스크롤 중에는 라벨을 숨겼다가 멈추면 캐시된 번역으로 새 위치에 다시 그린다. OFF면 화면 번역을 멈춘다(톤 경고·실시간 관계 온도만 동작). RecyclerView·ListView·GridView뿐 아니라 스크롤 가능한 컨테이너(Compose/ScrollView 등)의 메시지 텍스트도 감지하고, 설정 변경 시 캐시를 비워 보고 있던 대화를 다시 번역한다.
- 접근성 서비스가 채팅 목록(RecyclerView 등)의 새 메시지를 감지하면 `ChatLog`에 저장하고, 최근 40개 메시지로 관계 온도를 다시 계산해 플로팅 배지(`🌡 64°`)와 카드에 즉시 반영한다. 배지 색상도 온도에 따라 바뀐다(차가움 파랑 → 뜨거움 빨강).
- 입력창(EditText)에 2자 이상 입력할 때마다 톤을 검사해 기준(주의 15점, 경고 45점)을 넘으면 플로팅 카드에 순화 문장과 제안을 띄우고, 안전해지면 자동으로 닫는다.
- 앱을 열면 통역 탭의 '실시간 관계 온도' 카드가 3초마다 기록을 다시 읽어 최신 온도를 보여준다.
- iOS와 PC 브라우저는 다른 앱의 화면을 읽을 수 없으므로(운영체제 샌드박스), 화면 자동 감지·입력 중 톤 경고는 Android 전용이다.

## LSPosed 훅 모듈 (루팅 기기 전용)

- **기본 실시간 번역은 MySocial APK 하나로 동작한다.** 앱의 접근성 서비스는 대상 앱이 텍스트 변경을 허용할 때 말풍선 글자를 직접 바꾸고, 허용하지 않으면 원문 위치에 번역을 덧그린다. 훅은 이 기본 사용에 필요 없는 고급 선택 기능이다.
- `xposed/`는 루팅 + LSPosed가 이미 구성된 기기에서 다른 앱의 말풍선 텍스트를 더 직접적으로 바꾸기 위한 선택 모듈이다. LSPosed는 루트 권한과 Android 앱 프로세스 주입을 위한 시스템 프레임워크가 필요하므로, 일반 MySocial APK만 설치해서 자동으로 구성하거나 앱 권한으로 대체할 수 없다.
- GitHub Releases의 `hook-latest` 태그는 CI 빌드 확인용이고, 실제 배포는 메인 앱과 같은 릴리스 키로 서명한 `/downloads/mysocial-hook.apk`(+ `/api/hook-version`, `scripts/hook-version.js`)로 한다. 랜딩 페이지의 고급 선택 기능이나 앱 설정 탭의 "훅 모듈 설치·업데이트" 버튼으로 설치하며, LSPosed에서 모듈을 켜고 범위(카카오톡·라인·디스코드·텔레그램·왓츠앱·인스타그램·페이스북·Slack·Teams·밴드)를 선택해 사용한다.
- 앱 자동 업데이트: 훅이 이미 설치된 기기에서 메인 앱을 업데이트하면 훅 APK도 함께 내려받아 두었다가 앱 재시작 직후 설치 화면을 띄워 훅을 같이 업데이트한다. 훅만 새 버전이면 업데이트 카드에 "훅 모듈 새 버전"으로 표시된다. 같은 릴리스 키로 서명하므로 제거·재설치 없이 덮어 업데이트된다.
- 번역과 설정은 MySocial 앱의 온디바이스 번역을 `HookBridgeProvider`(`content://com.seutengim8.mysocial.hook`)로 호출해 그대로 사용한다. 브리지는 호출자의 실제 UID가 지원 SNS 앱(화이트리스트)일 때만 응답하고 그 외 호출은 거부한다. 서버 전송·인터넷 권한 없음.
- 대상 앱 Activity가 `onPause`되면(은행 앱 등 다른 앱으로 전환) 훅이 자동으로 일시정지되고 원문을 복원하며, `onResume` 때 다시 번역한다. 뱅킹·결제 패키지는 모듈 범위에 포함되지 않는다.
- 정책 준수: 모듈 APK에는 인터넷 권한·광고·수집 SDK가 없고, 루팅 감지 우회나 은행 앱 접근을 하지 않는다. 선택 설치 항목이며 개인정보 처리방침에 동일 내용을 고지한다.
- TextView 계열 말풍선만 지원(Compose 기반 화면은 후속 과제). 앱 업데이트로 내부 구조가 바뀌면 훅이 깨질 수 있다.

## 실행

```bash
npm ci
npm start        # http://localhost:3000
npm test
npm run check:syntax
```

## Android APK 빌드

```bash
cd android
JAVA_HOME="C:/Program Files/Eclipse Adoptium/jdk-17..." ANDROID_HOME="C:/Users/YSH/AppData/Local/Android/Sdk" \
  ./gradlew --no-daemon assembleRelease \
  -x lintVitalAnalyzeRelease -x lintVitalReportRelease -x lintVitalRelease
```

서명: `zipalign -p -f 4` → `apksigner sign`(릴리스 키스토어) → `public/downloads/mysocial.apk` 교체 → `node scripts/apk-version.js <versionCode> <versionName> "<메모>"`.

빌드 전에 번들 웹 자산을 최신으로 맞춘다: `app/`의 파일을 `android/app/src/main/assets/public/`로 복사한다(`cordova.js`·`cordova_plugins.js`는 유지). APK는 `server.url` 없이 번들 자산을 로드하므로 이 복사를 빠뜨리면 구 UI가 들어간다.

## 자동 업데이트 (Android)

- 앱을 열거나 다시 포그라운드로 돌아올 때 `GET /api/app-version`을 확인해 `versionCode`가 높으면 상단에 "새 버전" 카드를 띄운다(30초 스로틀, 설정 탭의 "업데이트 확인"으로 수동 확인 가능).
- [지금 업데이트] → 앱 내부에서 `/downloads/mysocial.apk`를 내려받아 **SHA-256 검증** → `PackageInstaller` 세션으로 시스템 설치 화면을 띄운다. 서명이 같은 릴리스 키이므로 제거·재설치 없이 데이터가 유지된 채 덮어쓴다. 안드로이드 정책상 비시스템 앱은 마지막 설치 확인 버튼([업데이트]) 한 번은 사용자가 눌러야 하며, 최초 1회 "출처를 알 수 없는 앱 설치" 허용(`REQUEST_INSTALL_PACKAGES` + `Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES`)이 필요하다.
- Play Protect가 업데이트 설치를 "기기 보호를 위해 앱 차단됨"으로 막으면 보안 설정을 끄거나 우회하지 않고, 설치를 멈춘 뒤 PWA(`/app/`)를 사용하거나 Play 스토어 정식 배포를 기다린다.
- 웹·PC(PWA)는 네트워크 우선 서비스 워커로 열 때 자동 최신화된다. iOS는 사이드로드 서명 제약상 앱 내 자가 설치가 불가능해 Sideloadly/AltStore 재서명이 필요하다.

## 설치 차단 대응

- **Android Play Protect "기기 보호를 위해 앱 차단됨"**: 우리 앱은 `BIND_ACCESSIBILITY_SERVICE`를 선언하므로 Google Play Protect가 스토어 밖 설치를 차단할 수 있다. 정책상 Play Protect 검사 끄기·삼성 자동 차단 끄기·보안 우회 방법은 안내하지 않는다. 사용자에게는 (1) 공식 사이트에서 받은 파일인지 SHA-256으로 확인, (2) Android가 [설치]를 허용할 때만 사용자가 직접 선택, (3) 차단이 계속되면 차단·만료가 없는 PWA(`/app/`) 사용, (4) 근본 해결은 Play 스토어 정식 배포 또는 Play Protect 검토 요청임을 안내한다.
- **Android 13+ 접근성 서비스가 안 켜질 때("제한된 설정")**: (1) 설정 → 접근성 → MySocial을 한 번 켜 봐 "제한된 설정" 경고를 띄우고 **확인**, (2) 앱 아이콘 길게 → 앱 정보 → 우측 상단 ⋮ → **제한된 설정 허용** → 지문/PIN 확인, (3) 접근성으로 돌아가 **켜기 → 허용**; 이미 켜져 있었다면 **껐다가 다시 켜기**. 매니페스트의 서비스는 공식 문서대로 `android:exported="true"` + `BIND_ACCESSIBILITY_SERVICE`로 선언하며, 앱은 `onServiceConnected` 바인딩 여부(`accessibilityBound`)를 확인해 "켜짐이지만 차단됨" 상태를 감지하고 앱 정보 버튼으로 안내한다. 장기적으로는 Play 스토어 배포 또는 Play Protect 이의신청(무료, 텍스트 번역 유틸리티는 허용 사례)으로 근본 해결 가능.
- **iOS**: IPA는 Sideloadly/AltStore로 무료 Apple ID 서명 후 설치. 설정 → 일반 → VPN 및 기기 관리 → **개발자 신뢰**, iOS 16+는 설정 → 개인정보 보호 및 보안 → **개발자 모드** 켜기. 무료 서명은 7일 후 다시 서명.
- 앱 자체에서 OS 차단을 없앨 수는 없어서(비공식 배포 특성), 랜딩 `#blocked` 섹션과 앱 설정의 "설치가 차단될 때" 카드에 단계별 안내를 제공하고, 차단·만료가 없는 PWA 설치 경로(`/app/`)를 함께 안내한다.

## 배포

- Render Free 한 대, `main` 푸시 시 자동 배포 (`render.yaml`).
- iOS IPA: `.github/workflows/build-ios.yml`이 macOS 러너에서 빌드 후 Release `ios-latest`에 `mysocial.ipa` 업로드.
- Windows 선택 번역 앱: `.github/workflows/build-desktop.yml`이 `desktop/**` 변경 시 `MySocial-PC.exe`와 SHA-256을 빌드해 Release `pc-latest`에 업로드.
- 상태 확인: `GET /api/health`
- Android 다운로드가 문서로 열리면 Chrome 등 브라우저에서 열기(인앱 브라우저 제한). iPhone에서는 APK 대신 홈 화면 추가 또는 IPA 사이드로드 사용.
