// UUID -> username cache, batched through POST /players/resolve, plus the
// private nicknames you give players (kept on this phone, per account).

import { useEffect, useSyncExternalStore } from 'react';
import { plus } from '@/api/plus';
import { loadPref, savePref } from '@/auth/storage';

const names = new Map<string, string>();
const pending = new Set<string>();
const failed = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

function notify() {
  version++;
  for (const listener of listeners) listener();
}

function flush() {
  timer = null;
  const ids = [...pending];
  pending.clear();
  if (ids.length === 0) return;
  plus
    .resolvePlayers(ids)
    .then((players) => {
      for (const p of players) names.set(p.id.toLowerCase(), p.username);
      for (const id of ids) if (!names.has(id)) failed.add(id);
      notify();
    })
    .catch(() => {
      for (const id of ids) failed.add(id);
    });
}

export function rememberName(id: string, username: string) {
  names.set(id.toLowerCase(), username);
  notify();
}

export function requestNames(ids: Iterable<string>) {
  for (const raw of ids) {
    const id = raw.toLowerCase();
    if (names.has(id) || failed.has(id)) continue;
    pending.add(id);
  }
  if (pending.size > 0 && !timer) timer = setTimeout(flush, 30);
}

export function playerName(id: string): string | undefined {
  return names.get(id.toLowerCase());
}

/** Every username known so far (for the launch cache). */
export function allNames(): Record<string, string> {
  return Object.fromEntries(names);
}

/** Fills in names saved last time, without overwriting fresher ones. */
export function seedNames(saved: Record<string, string>) {
  let added = false;
  for (const [id, username] of Object.entries(saved)) {
    if (!names.has(id)) {
      names.set(id, username);
      added = true;
    }
  }
  if (added) notify();
}

export function clearNames() {
  names.clear();
  failed.clear();
  pending.clear();
  notify();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const getVersion = () => version;

// ---- Nicknames ----

let nickOwner: string | null = null;
let nicknames = new Map<string, string>();
const nickKey = (account: string) => `nicks.${account.replace(/-/g, '').toLowerCase()}`;

/** Loads the nicknames of the signed-in account (null when signed out). */
export async function loadNicknames(account: string | null) {
  if (nickOwner === account) return;
  nickOwner = account;
  nicknames = new Map();
  notify();
  if (!account) return;
  const saved = await loadPref<Record<string, string>>(nickKey(account));
  if (nickOwner !== account || !saved) return; // switched accounts meanwhile
  nicknames = new Map(Object.entries(saved));
  notify();
}

/** Sets (or, with an empty string, clears) your private nickname for a player. */
export function setNickname(id: string, nickname: string) {
  if (!nickOwner) return;
  const next = new Map(nicknames);
  const trimmed = nickname.trim();
  if (trimmed) next.set(id.toLowerCase(), trimmed);
  else next.delete(id.toLowerCase());
  nicknames = next;
  notify();
  void savePref(nickKey(nickOwner), Object.fromEntries(next)).catch(() => undefined);
}

export function nicknameOf(id: string): string | undefined {
  return nicknames.get(id.toLowerCase());
}

const realLookup = (id: string) => names.get(id.toLowerCase()) ?? `${id.slice(0, 8)}…`;

function useNames(ids: string[]) {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  const key = ids.join(',');
  useEffect(() => {
    if (ids.length) requestNames(ids);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

/**
 * Re-renders when any name resolves; returns a lookup with a short-uuid
 * fallback. Shows your nickname for a player when you've set one.
 */
export function usePlayerNames(ids: string[] = []): (id: string) => string {
  useNames(ids);
  return (id: string) => nicknames.get(id.toLowerCase()) ?? realLookup(id);
}

/** Like usePlayerNames, but always the Minecraft username, ignoring nicknames. */
export function useRealNames(ids: string[] = []): (id: string) => string {
  useNames(ids);
  return realLookup;
}
