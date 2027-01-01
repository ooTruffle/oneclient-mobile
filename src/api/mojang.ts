// Minecraft services profile API: the skin and cape the game shows. Changes
// here are what other players see, with or without OneClient. Calls use the
// active account's Minecraft access token, refreshed when it has expired.

import { Platform } from 'react-native';
import { session } from '@/auth/session';
import { MC_SERVICES_URL, TEXTURES_URL } from '@/config';
import { AccountChangedError, fetchWithTimeout, readJson } from '@/lib/http';
import type { SkinModel } from './types';

export interface MojangSkin {
  id: string;
  state: 'ACTIVE' | 'INACTIVE' | string;
  url: string;
  variant: 'CLASSIC' | 'SLIM' | string;
}

export interface MojangCape {
  id: string;
  state: 'ACTIVE' | 'INACTIVE' | string;
  url: string;
  alias: string;
}

export interface MojangProfile {
  id: string;
  name: string;
  skins: MojangSkin[];
  capes: MojangCape[];
}

/** What the player is wearing on Mojang's side right now. */
export interface CurrentLook {
  /** Texture hash of the active skin, or null for a default skin. */
  skinHash: string | null;
  skinUrl: string | null;
  model: SkinModel;
  capeId: string | null;
}

/** The texture hash at the end of a textures.minecraft.net URL. */
export const textureHash = (url: string) => url.split('/').pop() ?? url;

export function currentLook(profile: MojangProfile): CurrentLook {
  const skin = profile.skins.find((s) => s.state === 'ACTIVE');
  const cape = profile.capes.find((c) => c.state === 'ACTIVE');
  return {
    skinHash: skin ? textureHash(skin.url) : null,
    skinUrl: skin?.url ?? null,
    model: skin?.variant?.toUpperCase() === 'SLIM' ? 'slim' : 'classic',
    capeId: cape?.id ?? null,
  };
}

/** `owner` is the account the change is for: it must never go out as another one. */
async function request<T>(owner: string, method: string, path: string, body?: unknown): Promise<T> {
  // FormData goes as is: fetch sets the multipart boundary itself.
  const form = typeof FormData !== 'undefined' && body instanceof FormData;
  for (let attempt = 0; ; attempt++) {
    const token = await session.minecraftToken(attempt > 0);
    if (session.current?.id !== owner) throw new AccountChangedError();
    const res = await fetchWithTimeout(`${MC_SERVICES_URL}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        ...(body !== undefined && !form ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body === undefined ? undefined : form ? (body as FormData) : JSON.stringify(body),
    });
    // The token was revoked before it expired: refresh it once and retry.
    if (res.status === 401 && attempt === 0) continue;
    return readJson<T>(res);
  }
}

export const mojang = {
  profile: (owner: string) => request<MojangProfile>(owner, 'GET', '/minecraft/profile'),
  /**
   * Wears a skin that's already on textures.minecraft.net. Mojang's firewall
   * blocks the "set skin by URL" form of this call, so the texture is
   * downloaded and uploaded as a file, the way minecraft.net does it.
   */
  async setSkin(owner: string, url: string, model: SkinModel): Promise<MojangProfile> {
    const form = new FormData();
    form.append('variant', model);
    await appendTexture(form, textureHash(url));
    return request<MojangProfile>(owner, 'POST', '/minecraft/profile/skins', form);
  },
  /** Shows one of the account's Mojang capes, or hides the cape with null. */
  setCape: (owner: string, capeId: string | null) =>
    capeId
      ? request<MojangProfile>(owner, 'PUT', '/minecraft/profile/capes/active', { capeId })
      : request<MojangProfile>(owner, 'DELETE', '/minecraft/profile/capes/active'),
};

/** Adds a texture PNG to an upload form as `file`. */
async function appendTexture(form: FormData, hash: string): Promise<void> {
  const url = `${TEXTURES_URL}/texture/${encodeURIComponent(hash)}`;
  if (Platform.OS === 'web') {
    const res = await fetchWithTimeout(url);
    if (!res.ok) throw new Error(`Couldn't download the skin (HTTP ${res.status}).`);
    form.append('file', await res.blob(), 'skin.png');
    return;
  }
  // React Native uploads files by URI, so save it to the cache first.
  // Loaded lazily so the web bundle never touches the native module.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Directory, File, Paths } = require('expo-file-system') as typeof import('expo-file-system');
  const dir = new Directory(Paths.cache, 'skins');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const file = await File.downloadFileAsync(url, new File(dir, `${hash}.png`), { idempotent: true });
  form.append('file', { uri: file.uri, name: 'skin.png', type: 'image/png' } as unknown as Blob);
}
