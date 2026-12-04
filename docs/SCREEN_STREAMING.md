# 화면 공유 / 단체 스트리밍

## 지금 되는 것 (MVP)
- **1:1 화면 공유**: 친구 선택 → `🖥️ 화면공유` → 상대가 수락하면 실시간 화면+소리
- **그룹 방송 (소규모)**: 그룹 채팅 → `📡 그룹 방송` → 멤버 최대 **4명**에게 메시(WebRTC P2P)로 전송

기술: 기존 `/api/calls` 시그널링 + `getDisplayMedia` + (선택) 마이크

## 안 되는 것 / 한계
| 항목 | 이유 |
|------|------|
| 디스코드급 대규모 방송 | SFU 서버(LiveKit/mediasoup) 필요 |
| 모든 브라우저 완벽 지원 | Safari/일부 모바일 제한 |
| 고품질 게임 스트리밍 | TURN/대역폭/하드웨어 의존 |

## 필수 운영 설정
모바일·다른 네트워크 간 연결이 실패하면 **TURN** 필요:

```env
TURN_URLS=turn:your-host:3478,turns:your-host:5349
TURN_USERNAME=...
TURN_CREDENTIAL=...
```

## 클라이언트
- `public/screen-call.js`
- `public/app.js` 로더에서 함께 로드
