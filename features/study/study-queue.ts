import type { StudyEvent } from "@/domain/study";

const DB_NAME = "cospace-study-log-v1";
const STORE_NAME = "pending-events";
const memoryFallback = new Map<string, StudyEvent>();

function database(): Promise<IDBDatabase | undefined> {
  if (typeof indexedDB === "undefined") return Promise.resolve(undefined);
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME, { keyPath: "eventId" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function enqueueStudyEvent(event: StudyEvent) {
  const db = await database();
  if (!db) {
    memoryFallback.set(event.eventId, event);
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put(event);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
  db.close();
}

export async function listQueuedStudyEvents(sessionId: string) {
  const db = await database();
  if (!db) return [...memoryFallback.values()].filter((event) => event.sessionId === sessionId);
  const events = await new Promise<StudyEvent[]>((resolve, reject) => {
    const request = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).getAll();
    request.onsuccess = () => resolve((request.result as StudyEvent[]).filter((event) => event.sessionId === sessionId));
    request.onerror = () => reject(request.error);
  });
  db.close();
  return events.sort((left, right) => left.clientRunOrdinal - right.clientRunOrdinal || left.clientSequence - right.clientSequence || left.eventId.localeCompare(right.eventId));
}

export async function removeQueuedStudyEvents(eventIds: string[]) {
  const db = await database();
  if (!db) {
    eventIds.forEach((id) => memoryFallback.delete(id));
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    eventIds.forEach((id) => store.delete(id));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
  db.close();
}
