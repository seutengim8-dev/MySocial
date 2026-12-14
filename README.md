# MySocial — SNS 동시통역 어시스턴트

SNS 앱이 아니라, **모든 SNS를 더 잘 쓰도록 도와주는 앱**이야.

- **실시간 동시통역**: 카카오톡·라인·디스코드 등에서 받은 메시지를 자동으로 번역해 플로팅 창으로 보여주고, 음성 통화(스피커폰) 중에는 상대 음성을 인식해 번역해 준다. (Android 온디바이스 ML Kit 번역, 모델 다운로드 후 오프라인 동작)
- **보내기 전 톤 경고**: 상대에게 까칠하게 들릴 수 있는 문장을 미리 감지하고 순화 표현을 제안한다.
- **관계 온도계**: 대화의 말투·빈도·관심 표현·답장 흐름을 분석해 관계 온도를 예측한다.
- **공유 연동**: 다른 앱에서 문장을 공유하면 톤 검사 화면이 바로 열린다.

모든 분석은 기기에서만 처리되고, 서버에는 어떤 대화 내용도 저장되지 않는다.

## 구조

- `server.js` — 의존성 없는 Node 정적 서버. 웹은 다운로드 껍데기(`public/`)만 제공하고 `/api/health`, `/api/app-version`을 응답한다.
- `app/` — Capacitor 앱 UI + 핵심 엔진(`app/core/*.js`: 언어 감지, 톤 분석, 관계 온도계). 브라우저에서는 `http://localhost:3000/app/`로 미리 볼 수 있다.
- `android/` — Capacitor Android 프로젝트. 접근성 서비스(채팅 감지·번역), 플로팅 오버레이, 음성 통역 서비스, ML Kit 번역 플러그인 포함.
- `public/` — 랜딩/다운로드 페이지와 `downloads/mysocial.apk`, 버전 메타.
- `tests/` — Node 내장 테스트.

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

## 배포

- Render Free 한 대, `main` 푸시 시 자동 배포 (`render.yaml`).
- 상태 확인: `GET /api/health`
