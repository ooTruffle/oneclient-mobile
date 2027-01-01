// Cosmetic files for the render page, and the pictures it makes of them.
//
// Pictures are kept per skin (texture + arm width) for the rest of the app
// run, so the Cosmetics tab only renders each one once.

import { useSyncExternalStore } from 'react';
import { cosmeticFetchUrl } from '@/config';
import { fetchWithTimeout } from '@/lib/http';

/** The page's name for a skin: texture hash and arm width. */
export const skinId = (hash: string, slim: boolean) => `${hash}|${slim ? 1 : 0}`;

// ── files ──────────────────────────────────────────────────────────────────

export interface CosmeticFile {
  b64: string;
  zip: boolean;
}

const files = new Map<string, Promise<CosmeticFile>>();

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** Downloads a cosmetic's file (a model zip, or a cape PNG) once per app run. */
export function loadCosmeticFile(url: string): Promise<CosmeticFile> {
  let file = files.get(url);
  if (!file) {
    file = fetchWithTimeout(cosmeticFetchUrl(url))
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return { b64: toBase64(new Uint8Array(await res.arrayBuffer())), zip: /\.zip(\?|$)/i.test(url) };
      })
      .catch((err) => {
        files.delete(url); // try again next time
        throw err;
      });
    files.set(url, file);
  }
  return file;
}

// ── pictures ───────────────────────────────────────────────────────────────

const pictures = new Map<string, string>();
const failures = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;
const emit = () => {
  version++;
  listeners.forEach((l) => l());
};
const pictureKey = (skin: string, key: string) => `${skin}#${key}`;

export const cosmeticPictures = {
  get: (skin: string, key: string) => pictures.get(pictureKey(skin, key)),
  has: (skin: string, key: string) => pictures.has(pictureKey(skin, key)) || failures.has(key),
  set(skin: string, key: string, url: string) {
    pictures.set(pictureKey(skin, key), url);
    emit();
  },
  /** This cosmetic can't be drawn (unknown format): keep using its cover picture. */
  fail(key: string) {
    failures.add(key);
    emit();
  },
};

/** Re-renders when any picture arrives. */
export function useCosmeticPictures() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
    () => version,
  );
}
