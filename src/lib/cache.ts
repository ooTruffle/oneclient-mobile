// On-device cache of what the app last showed (chat list, friends, recent
// messages), so it opens with content instead of spinners. Files live in the
// OS cache folder, which the system may clear at any time: everything here is
// a copy of server data and is replaced as soon as the server answers.
//
// Not for secrets or settings (those use expo-secure-store, see auth/storage).

import { Platform } from 'react-native';

type Backend = {
  read(name: string): Promise<string | null>;
  write(name: string, text: string): Promise<void>;
  removeWithPrefix(prefix: string): Promise<void>;
};

const WEB_PREFIX = 'cache.';

/** The web build is only for desktop testing; localStorage is enough there. */
const webBackend: Backend = {
  read: async (name) => globalThis.localStorage?.getItem(WEB_PREFIX + name) ?? null,
  write: async (name, text) => {
    try {
      globalThis.localStorage?.setItem(WEB_PREFIX + name, text);
    } catch {
      // Quota full: the cache is optional.
    }
  },
  removeWithPrefix: async (prefix) => {
    const storage = globalThis.localStorage;
    if (!storage) return;
    for (let i = storage.length - 1; i >= 0; i--) {
      const key = storage.key(i);
      if (key?.startsWith(WEB_PREFIX + prefix)) storage.removeItem(key);
    }
  },
};

function nativeBackend(): Backend {
  // Loaded lazily so the web bundle never touches the native module.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Directory, File, Paths } = require('expo-file-system') as typeof import('expo-file-system');
  const dir = new Directory(Paths.cache, 'oneclient');
  const ensureDir = () => {
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  };
  return {
    read: async (name) => {
      const file = new File(dir, `${name}.json`);
      return file.exists ? await file.text() : null;
    },
    write: async (name, text) => {
      ensureDir();
      const file = new File(dir, `${name}.json`);
      file.write(text);
    },
    removeWithPrefix: async (prefix) => {
      if (!dir.exists) return;
      for (const entry of dir.list()) {
        if (entry instanceof File && entry.name.startsWith(prefix)) entry.delete();
      }
    },
  };
}

let backend: Backend | null = null;
const getBackend = () => (backend ??= Platform.OS === 'web' ? webBackend : nativeBackend());

/** File names may only use [a-z0-9._-]. */
const slot = (account: string) => account.replace(/-/g, '').toLowerCase();
const fileName = (account: string, key: string) => `${slot(account)}.${key.replace(/[^a-z0-9._-]/gi, '_')}`;

export async function readCache<T>(account: string, key: string): Promise<T | null> {
  try {
    const raw = await getBackend().read(fileName(account, key));
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function writeCache(account: string, key: string, value: unknown): Promise<void> {
  try {
    await getBackend().write(fileName(account, key), JSON.stringify(value));
  } catch {
    // Optional: a failed write only means a slower next launch.
  }
}

/** Deletes everything cached for an account (on sign-out). */
export async function clearCache(account: string): Promise<void> {
  cancelCacheWrites(account);
  try {
    await getBackend().removeWithPrefix(`${slot(account)}.`);
  } catch {
    // Nothing more to do; the OS clears its cache folder eventually.
  }
}

/**
 * Drops saves that haven't been written yet, for one key or the whole account.
 * Call when what they'd read stops belonging to that account.
 */
export function cancelCacheWrites(account: string, key?: string) {
  const prefix = key === undefined ? `${slot(account)}.` : null;
  for (const [id, timer] of timers) {
    if (prefix !== null ? !id.startsWith(prefix) : id !== fileName(account, key!)) continue;
    clearTimeout(timer);
    timers.delete(id);
  }
}

/**
 * Coalesces frequent saves (every new message, every presence change) into one
 * write a moment later. Each key keeps only its newest value.
 */
const timers = new Map<string, ReturnType<typeof setTimeout>>();
export function writeCacheSoon(account: string, key: string, value: () => unknown, delayMs = 1500) {
  const id = fileName(account, key);
  const existing = timers.get(id);
  if (existing) clearTimeout(existing);
  timers.set(
    id,
    setTimeout(() => {
      timers.delete(id);
      void writeCache(account, key, value());
    }, delayMs),
  );
}
