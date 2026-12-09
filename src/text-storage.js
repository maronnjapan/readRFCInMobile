// 貼り付けて保存した文章は、閲覧キャッシュとは別に保管する。
const DB_NAME = 'rfcreader-text';
const STORE = 'documents';

function openDb() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error('IndexedDB を使えません'));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function runRequest(mode, makeRequest) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = makeRequest(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(request.error || transaction.error || new Error('保存処理が中断されました'));
    });
  } finally {
    db.close();
  }
}

export async function saveTextDocument({ title, text, format }) {
  const record = { id: crypto.randomUUID(), title, text, format, savedAt: Date.now() };
  await runRequest('readwrite', (store) => store.add(record));
  return record;
}

export function getTextDocument(id) {
  return runRequest('readonly', (store) => store.get(id));
}

export async function listTextDocuments() {
  const records = await runRequest('readonly', (store) => store.getAll());
  return records
    .sort((a, b) => b.savedAt - a.savedAt)
    .map(({ id, title, format, savedAt }) => ({ id, title, format, savedAt }));
}

export async function deleteTextDocument(id) {
  await runRequest('readwrite', (store) => store.delete(id));
}
