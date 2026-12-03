/**
 * QueuedWriter - 컬렉션별 쓰기 직렬화 + 에러 전파
 *
 * 목적:
 * - 같은 컬렉션에 대한 동시 쓰기를 큐로 직렬화해서 lost update 위험 감소
 * - 쓰기 실패 시 Promise reject로 호출자에게 에러 전파
 * - save() 호출 시점의 데이터를 캡처해서, 큐 대기 중에 원본이 바뀌어도 안전
 *
 * 주의:
 * - 이건 "같은 프로세스 안"에서의 직렬화만 해결함
 * - 여러 서버 인스턴스 / 동시성 문제는 결국 row-level 트랜잭션으로 가야 함
 */

class QueuedWriter {
  constructor() {
    /** @type {Map<string, Promise<any>>} */
    this.queues = new Map();
  }

  /**
   * @param {string} key - 컬렉션 이름 (예: 'users', 'messages')
   * @param {() => Promise<any>} writeFn - 실제 쓰기 함수 (async)
   * @returns {Promise<any>}
   */
  async enqueue(key, writeFn) {
    const prev = this.queues.get(key) || Promise.resolve();

    // 이전 작업이 실패해도 다음 작업은 실행되도록
    const next = prev
      .catch(() => {}) // 이전 에러는 여기서 흡수 (이미 호출자에게 전달됨)
      .then(() => writeFn());

    // 현재 큐를 업데이트
    this.queues.set(key, next);

    // 이 호출자에게는 next의 결과/에러를 그대로 전달
    return next;
  }

  /**
   * 특정 키의 큐가 끝날 때까지 대기 (테스트/종료 시 유용)
   */
  async drain(key) {
    const current = this.queues.get(key);
    if (current) {
      await current.catch(() => {});
    }
  }

  /**
   * 모든 큐가 끝날 때까지 대기
   */
  async drainAll() {
    const pending = [...this.queues.values()];
    await Promise.allSettled(pending);
  }
}

module.exports = { QueuedWriter };
