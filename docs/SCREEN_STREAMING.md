# 화면 공유 / 단체 스트리밍

## 지금 되는 것 (MVP)
- **1:1 화면 공유**: 친구 선택 → `🖥️ 화면공유` → 상대가 수락하면 실시간 화면+소리
- **그룹 방송 (소규모)**: 그룹 채팅 → `📡 그룹 방송` → 멤버 최대 **4명**에게 메시(WebRTC P2P)로 전송

기술: 기존 `/api/calls` 시그널링 + 브라우저 `getDisplayMedia` 또는 네이티브 화면 캡처 + 오디오 소스 선택

화면 공유 버튼은 브라우저/운영체제의 화면 선택 창을 열며, 사용자가 허용한 화면만 전송합니다. 모바일 브라우저에서는 `getDisplayMedia`를 지원하는 경우 화면을 공유합니다. 설치형 Capacitor 앱은 Android MediaProjection 및 iOS ReplayKit 플러그인으로 OS 동의를 받아 화면을 공유합니다. 지원하지 않는 브라우저에서는 카메라 영상으로 몰래 대체하지 않고 지원 불가 안내를 표시합니다.

Capacitor Android/iOS 프로젝트와 네이티브 플러그인은 저장소의 `android/`와 `ios/`에 연결되어 있습니다. Render 웹사이트/PWA에는 네이티브 플러그인이 포함되지 않으며, 실제 앱 빌드에는 Android SDK 또는 macOS/Xcode, 그리고 iOS App Group 서명 설정이 필요합니다. 빌드·실기기 검증 상태는 `native/README.md`를 참고하세요.

데스크톱 브라우저는 화면 공유 선택에서 오디오를 허용한 경우 컴퓨터 시스템 소리를 우선 송출하고, 컨트롤을 눌러 마이크와 전환하거나 음성을 끌 수 있습니다. 브라우저/운영체제가 화면 오디오 트랙을 주지 않으면 마이크를 사용합니다.

네이티브 Android는 API 29 이상에서 `RECORD_AUDIO` 권한을 받은 뒤 MediaProjection으로 미디어/게임 오디오를 캡처해 WebRTC 오디오 트랙으로 보냅니다. 재생 앱이 Android 오디오 캡처를 허용하지 않거나 보호된 콘텐츠인 경우에는 시스템 소리가 전달되지 않을 수 있습니다. iOS는 ReplayKit broadcast의 앱 오디오를 App Group 큐로 전달해 WebRTC 오디오 트랙에 연결합니다. 두 플랫폼 모두 OS 방송/화면 공유 승인이 필요하며, 웹사이트/PWA에는 이 네이티브 오디오 기능이 없습니다. 네이티브 빌드와 실기기 검증은 각 플랫폼 SDK 환경에서 별도로 해야 합니다.

프로필 설정의 **내 화면 공유 허용**을 끄면 이 기기에서 나가는 1:1 및 그룹 화면 공유를 막습니다. 다른 사람의 화면을 받는 기능은 계속 사용할 수 있습니다. 이 설정은 기기별 브라우저 저장소에 저장됩니다.

## 안 되는 것 / 한계
| 항목 | 이유 |
|------|------|
| 디스코드급 대규모 방송 | SFU 서버(LiveKit/mediasoup) 필요 |
| 모든 모바일 브라우저에서 화면 공유 | 브라우저/PWA의 `getDisplayMedia` 지원 여부가 OS/브라우저 버전에 따라 다름. 네이티브 앱은 지원 대상 |
| Android에서 일부 앱의 시스템 오디오 공유 | API 29 이상 및 앱별 캡처 허용이 필요; 보호된 콘텐츠는 제외 |
| iOS 시스템 오디오 동작 보장 | ReplayKit 및 App Group 경로가 구현됐지만, Xcode 빌드와 iOS 실기기 검증이 필요 |
| 고품질 게임 스트리밍 | TURN/대역폭/하드웨어 의존 |

## 운영 환경의 TURN 설정

화면 공유는 STUN으로 직접 연결을 먼저 시도합니다. 서로 다른 네트워크, 엄격한 NAT 또는 방화벽 환경에서는 중계용 TURN 서버가 필요합니다. 앱은 더 이상 공용 OpenRelay 서버에 의존하지 않으므로, 배포 환경에 사용할 TURN 서버를 설정해야 합니다.

```env
TURN_URLS=turn:your-host:3478,turns:your-host:5349
TURN_SECRET=your-coturn-shared-secret
```

`TURN_SECRET`은 coturn의 `use-auth-secret` 설정과 같은 서버 전용 shared secret이어야 합니다. 앱은 사용자별 임시 자격 증명을 만들어 TURN 서버에 전달하며, shared secret은 클라이언트로 보내지 않습니다. TURN 서버에는 외부에서 접근 가능한 주소와 TURN relay 포트 범위도 설정해야 합니다.

Metered의 `global.relay.metered.ca`를 80/443 포트로 설정하면 앱이 해당 주소의 TCP 대체 경로와 443 TLS 경로도 함께 ICE 설정에 추가합니다. 방화벽이 UDP를 차단하는 네트워크에서도 이 경로를 시도할 수 있습니다.

coturn의 임시 자격 증명을 사용할 수 없는 경우 정적 자격 증명도 지원합니다:

```env
TURN_URLS=turn:your-host:3478,turns:your-host:5349
TURN_USERNAME=your-turn-username
TURN_CREDENTIAL=your-turn-password
```

정적 TURN 자격 증명은 로그인 사용자에게 전달되므로, 장기 공유 비밀번호 대신 제한된 자격 증명을 사용하세요. TURN 환경 변수를 설정하지 않으면 STUN 직접 연결만 사용됩니다. 이때 연결이 실패하면 서버 운영자에게 TURN 설정을 요청해야 합니다. 비밀 값은 저장소에 커밋하지 말고 배포 환경 변수로 등록하세요.

두 방식을 동시에 설정한 경우 `TURN_USERNAME`과 `TURN_CREDENTIAL`이 `TURN_SECRET`보다 우선합니다. Metered 계정은 정적 계정 정보를 사용하고, coturn 공유 비밀 방식에서는 정적 계정 정보를 비워 두세요.

## 클라이언트
- `public/screen-call.js`
- `public/app.js` 로더에서 함께 로드
