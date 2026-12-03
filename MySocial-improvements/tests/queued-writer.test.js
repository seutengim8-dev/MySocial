/**
 * QueuedWriter 테스트 (Node 내장 test runner 사용)
 * 실행: node --test tests/queued-writer.test.js
 */

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { QueuedWriter } = require('../lib/queued-writer.js');

describe('QueuedWriter', () => {
  it('같은 키에 대한 쓰기는 순서대로 실행된다', async () => {
    const writer = new QueuedWriter();
    const order = [];

    const p1 = writer.enqueue('users', async () => {
      order.push('start-1');
      await new Promise((r) => setTimeout(r, 30));
      order.push('end-1');
      return 1;
    });

    const p2 = writer.enqueue('users', async () => {
      order.push('start-2');
      await new Promise((r) => setTimeout(r, 10));
      order.push('end-2');
      return 2;
    });

    const results = await Promise.all([p1, p2]);
    assert.deepEqual(results, [1, 2]);
    assert.deepEqual(order, ['start-1', 'end-1', 'start-2', 'end-2']);
  });

  it('다른 키는 병렬로 실행된다', async () => {
    const writer = new QueuedWriter();
    const order = [];

    const p1 = writer.enqueue('users', async () => {
      order.push('users-start');
      await new Promise((r) => setTimeout(r, 40));
      order.push('users-end');
    });

    const p2 = writer.enqueue('messages', async () => {
      order.push('messages-start');
      await new Promise((r) => setTimeout(r, 10));
      order.push('messages-end');
    });

    await Promise.all([p1, p2]);
    // messages가 먼저 끝나야 함
    assert.ok(order.indexOf('messages-end') < order.indexOf('users-end'));
  });

  it('이전 쓰기가 실패해도 다음 쓰기는 실행된다', async () => {
    const writer = new QueuedWriter();
    let secondRan = false;

    const p1 = writer.enqueue('users', async () => {
      throw new Error('first failed');
    });

    const p2 = writer.enqueue('users', async () => {
      secondRan = true;
      return 'ok';
    });

    await assert.rejects(p1, /first failed/);
    const result = await p2;
    assert.equal(result, 'ok');
    assert.equal(secondRan, true);
  });

  it('쓰기 실패 시 해당 Promise는 reject 된다', async () => {
    const writer = new QueuedWriter();

    const p = writer.enqueue('users', async () => {
      throw new Error('save failed');
    });

    await assert.rejects(p, /save failed/);
  });
});
