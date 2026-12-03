# MySocial Database Migration Plan

Status: 설계 + 실행 가이드 (아직 프로덕션에 적용하지 말 것)

## 현재 문제
- `mysocial_data` 테이블에 컬렉션별로 **JSONB 배열 하나**를 통째로 저장
- 서버가 전체를 메모리에 올리고, 수정 후 다시 통째로 씀
- 동시 요청 / 여러 인스턴스에서 **lost update** 발생 가능

## 목표
1. 기존 데이터 손실 없이 정규화된 테이블로 이전
2. 롤백 가능하게 단계적으로 진행
3. 애플리케이션이 row-level 트랜잭션을 쓰도록 변경

## 단계별 실행 계획

### Phase A. 인벤토리 + 백업 (필수)
1. 현재 프로덕션 DB 정확한 정보 확인
2. `pg_dump` 또는 제공자 백업으로 백업
3. **복원 테스트**까지 완료
4. `data/*.json` + Cloudinary 미디어도 별도 백업

### Phase B. 스키마 추가 (expand)
- 기존 `mysocial_data`는 건드리지 않음
- 새 테이블들만 CREATE

### Phase C. 백필 (backfill)
- 컬렉션별로 배치로 읽어서 새 테이블에 INSERT
- 원래 id 유지

### Phase D. 검증
- 카운트 일치
- ID 중복/orphans 체크
- 스테이징에서 실제 기능 테스트

### Phase E. 애플리케이션 전환
- repository 레이어 도입
- 컬렉션 하나씩 새 테이블로 읽기/쓰기 전환

### Phase F. 정리 (contract)
- 롤백 기간 후 구 JSONB 구조 제거

## 다음 액션
1. 레포 정리 (`CLEANUP_TODO.md` 참고)
2. QueuedWriter 적용해서 현재 쓰기라도 안전하게
3. 그 다음에 이 마이그레이션 시작
