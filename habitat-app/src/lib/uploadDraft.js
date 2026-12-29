// Unsaved upload forms, kept in this browser only (IndexedDB) so a reload,
// closed tab or crash does not lose them. Nothing here is sent to a server.
// See docs/notes/upload-drafts.md.
//
// Two stores: `drafts` has one small record per user and form, `photos` has
// one entry per photo, so typing does not write the photos again.

const DB_NAME = 'vegif-upload-drafts';
export const DRAFT_MAX_AGE_DAYS = 30;

let dbPromise = null;
// Operations run one after another, so a late save cannot undo a delete
let queue = Promise.resolve();
// True while signing out: open forms must not write a new draft
let closed = false;
const photoIds = new WeakMap(); // File -> id
const refusedPhotos = new Set(); // ids that did not fit; not tried again

export const draftKey = (userId, habitatId) => `${userId}|${habitatId || 'new'}`;
export const setDraftsClosed = (value) => { closed = value; };
export const draftsClosed = () => closed;

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('drafts', { keyPath: 'key' });
        request.result.createObjectStore('photos', { keyPath: ['draft', 'id'] });
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); dbPromise = null; };
        db.onclose = () => { dbPromise = null; };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    });
    dbPromise.catch(() => { dbPromise = null; });
  }
  return dbPromise;
}

// Runs work(tx) in one transaction; resolves with the result of the request it returns.
async function transact(mode, work) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['drafts', 'photos'], mode);
    let request;
    tx.oncomplete = () => resolve(request?.result);
    tx.onabort = () => reject(tx.error || new Error('Draft storage failed'));
    tx.onerror = () => {};
    request = work(tx);
  });
}

function enqueue(task) {
  const result = queue.then(task);
  queue = result.catch(() => {});
  return result;
}

const photosOf = (key) => IDBKeyRange.bound([key], [key, []]);

function removeDrafts(keys) {
  return transact('readwrite', (tx) => {
    for (const key of keys) {
      tx.objectStore('drafts').delete(key);
      tx.objectStore('photos').delete(photosOf(key));
    }
  });
}

function photoId(file) {
  if (!photoIds.has(file)) {
    photoIds.set(file, `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  }
  return photoIds.get(file);
}

/**
 * Saves the form. photos: [{ file, url }] (url once uploaded to Cloudinary).
 * Returns { savedAt, photosNotKept }. Throws when even the text cannot be stored.
 */
export function saveDraft(key, userId, fields, photos) {
  return enqueue(async () => {
    if (closed) return null;
    const stored = new Set(
      (await transact('readonly', (tx) => tx.objectStore('photos').getAllKeys(photosOf(key)))).map((k) => k[1])
    );
    let photosNotKept = 0;
    const list = [];
    for (const { file, url } of photos) {
      const id = photoId(file);
      if (!stored.has(id)) {
        try {
          if (refusedPhotos.has(id)) throw new Error('No space');
          await transact('readwrite', (tx) => tx.objectStore('photos').put({ draft: key, id, file }));
        } catch {
          refusedPhotos.add(id);
          photosNotKept += 1;
        }
      }
      list.push({ id, url: url || null });
    }
    const savedAt = Date.now();
    const wanted = new Set(list.map((p) => p.id));
    await transact('readwrite', (tx) => {
      for (const id of stored) if (!wanted.has(id)) tx.objectStore('photos').delete([key, id]);
      tx.objectStore('drafts').put({ key, userId, savedAt, fields, photos: list });
    });
    return { savedAt, photosNotKept };
  });
}

/** The saved draft, or null: { savedAt, fields, photos: [{ file, url }], missingPhotos }. */
export function loadDraft(key) {
  return enqueue(async () => {
    const all = await transact('readonly', (tx) => tx.objectStore('drafts').getAll());
    const oldest = Date.now() - DRAFT_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
    const expired = all.filter((d) => d.savedAt < oldest).map((d) => d.key);
    if (expired.length > 0) await removeDrafts(expired);
    const draft = all.find((d) => d.key === key);
    if (!draft || expired.includes(key)) return null;

    const rows = await transact('readonly', (tx) => tx.objectStore('photos').getAll(photosOf(key)));
    const files = new Map(rows.map((row) => [row.id, row.file]));
    const photos = [];
    for (const { id, url } of draft.photos) {
      const file = files.get(id);
      if (!file) continue;
      photoIds.set(file, id);
      photos.push({ file, url });
    }
    return {
      savedAt: draft.savedAt,
      fields: draft.fields,
      photos,
      missingPhotos: draft.photos.length - photos.length,
    };
  });
}

export const deleteDraft = (key) => enqueue(() => removeDrafts([key]));

const keysOfUser = async (userId) =>
  (await transact('readonly', (tx) => tx.objectStore('drafts').getAll()))
    .filter((d) => d.userId === userId)
    .map((d) => d.key);

export const countUserDrafts = (userId) => enqueue(async () => (await keysOfUser(userId)).length);
export const deleteUserDrafts = (userId) => enqueue(async () => removeDrafts(await keysOfUser(userId)));
