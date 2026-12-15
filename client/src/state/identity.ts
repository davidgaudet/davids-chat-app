import { useSyncExternalStore } from "react";

/**
 * Who this browser has joined as, kept in localStorage.
 *
 * localStorage rather than sessionStorage, on purpose: it survives a refresh
 * (spec scenario 2), and every tab in the browser shares it, so a second tab
 * opens already joined as the same user (scenario 1). When one tab joins or
 * leaves, the browser fires a `storage` event in the other tabs, and they
 * follow along.
 */
export type Identity = { userId: number; name: string };

const STORAGE_KEY = "chat.identity";
const listeners = new Set<() => void>();

// useSyncExternalStore needs the same object back while the data is unchanged,
// so the parsed value is cached against the raw string.
let cachedRaw: string | null | undefined;
let cachedIdentity: Identity | null = null;

function getSnapshot(): Identity | null {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedIdentity = parse(raw);
  }
  return cachedIdentity;
}

function subscribe(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) onChange();
  };
  window.addEventListener("storage", onStorage); // changes made by other tabs
  listeners.add(onChange); // changes made by this tab
  return () => {
    window.removeEventListener("storage", onStorage);
    listeners.delete(onChange);
  };
}

function saveIdentity(identity: Identity | null): void {
  if (identity) localStorage.setItem(STORAGE_KEY, JSON.stringify(identity));
  else localStorage.removeItem(STORAGE_KEY);
  for (const listener of listeners) listener();
}

function parse(raw: string | null): Identity | null {
  try {
    const value: unknown = raw === null ? null : JSON.parse(raw);
    if (
      typeof value === "object" &&
      value !== null &&
      "userId" in value &&
      "name" in value &&
      typeof value.userId === "number" &&
      typeof value.name === "string"
    ) {
      return { userId: value.userId, name: value.name };
    }
  } catch {
    // Corrupt value: treat it as not joined.
  }
  return null;
}

export function useIdentity(): [Identity | null, (identity: Identity | null) => void] {
  return [useSyncExternalStore(subscribe, getSnapshot), saveIdentity];
}
