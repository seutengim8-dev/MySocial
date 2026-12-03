/**
 * 사용 예시: 기존 db.js 또는 storage 레이어에 QueuedWriter 적용하는 방법
 *
 * 이 파일은 참고용이다. 실제 db.js에 맞춰서 수정해서 사용해라.
 */

const { QueuedWriter } = require('./queued-writer');

const writer = new QueuedWriter();

// 예시: 컬렉션을 저장하는 함수
async function saveCollection(name, data, persistFn) {
  // persistFn은 실제로 DB나 파일에 쓰는 함수 (async)
  return writer.enqueue(name, async () => {
    // 여기서 data를 복사해서 쓰면 큐 대기 중 원본 변경에 안전
    const snapshot = JSON.parse(JSON.stringify(data));
    await persistFn(name, snapshot);
    return true;
  });
}

// 사용 예시 (기존 코드 스타일에 맞춰 변형)
async function saveUsers(users) {
  return saveCollection('users', users, async (name, data) => {
    // 여기에 실제 PostgreSQL 또는 파일 쓰기 로직
    // 예: await db.query('UPDATE mysocial_data SET payload = $1 WHERE name = $2', [JSON.stringify(data), name]);
    console.log(`[save] ${name} ${data.length} records`);
  });
}

// 라우트에서 사용할 때
async function handleUpdateProfile(req, res) {
  try {
    // ... 유저 데이터 수정 ...
    await saveUsers(users);   // 반드시 await
    res.json({ ok: true });
  } catch (err) {
    console.error('save failed', err);
    res.status(500).json({ error: '저장에 실패했습니다. 다시 시도해주세요.' });
  }
}

module.exports = {
  saveCollection,
  writer,
};
