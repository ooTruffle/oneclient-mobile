// Wardrobe data and actions for the Wardrobe screen: the skin library and
// outfits (plus-backend), what's worn on Mojang's side, and owned cosmetics.
//
// Polyfrost stores skins and outfits but never touches Mojang: like the game
// client, the app puts the skin and cape on itself (api/mojang.ts) after the
// backend has swapped the cosmetics.

import { useCallback, useEffect, useRef, useState } from 'react';
import { currentLook, mojang, textureHash, type CurrentLook, type MojangProfile } from '@/api/mojang';
import { plus } from '@/api/plus';
import type {
  BodySlot,
  CosmeticVariant,
  DiscoveredBonus,
  LibrarySkin,
  Outfit,
  OutfitList,
  PlayerCosmetics,
  SkinLibrary,
  SkinModel,
} from '@/api/types';
import { AbortError, errorMessage } from '@/lib/http';
import { useAccount } from '@/state/auth';
import { setSkinTexture } from '@/state/skins';

export interface WardrobeData {
  library: SkinLibrary | null;
  outfits: OutfitList | null;
  profile: MojangProfile | null;
  cosmetics: PlayerCosmetics | null;
  bonuses: DiscoveredBonus[] | null;
}

const EMPTY: WardrobeData = { library: null, outfits: null, profile: null, cosmetics: null, bonuses: null };

/** Thrown when the backend part of a change worked but Mojang refused the skin or cape. */
export class MojangPartError extends Error {
  constructor(what: string, cause: unknown) {
    super(`${what}, but Minecraft didn't accept the skin or cape change: ${errorMessage(cause)}`);
    this.name = 'MojangPartError';
  }
}

export function useWardrobe() {
  const account = useAccount();
  const [data, setData] = useState<WardrobeData>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Answers for an account the user has switched away from are thrown away.
  const owner = useRef(account.id);
  owner.current = account.id;

  const patch = useCallback(
    (forAccount: string, next: Partial<WardrobeData>) => {
      if (owner.current === forAccount) setData((d) => ({ ...d, ...next }));
    },
    [],
  );

  const reload = useCallback(async () => {
    const id = account.id;
    setLoading(true);
    setError(null);
    // Each part loads on its own, so one failing (e.g. Mojang rate limits) doesn't blank the rest.
    const parts = await Promise.allSettled([
      plus.skins().then((library) => patch(id, { library })),
      plus.outfits().then((outfits) => patch(id, { outfits })),
      mojang.profile(id).then((profile) => patch(id, { profile })),
      plus.myCosmetics().then((cosmetics) => patch(id, { cosmetics })),
      plus.discoveredBonuses().then((bonuses) => patch(id, { bonuses })),
    ]);
    if (owner.current !== id) return;
    const failed = parts.find(
      (p): p is PromiseRejectedResult => p.status === 'rejected' && !(p.reason instanceof AbortError),
    );
    setError(failed ? errorMessage(failed.reason) : null);
    setLoading(false);
  }, [account.id, patch]);

  useEffect(() => {
    setData(EMPTY);
    void reload();
  }, [reload]);

  const look: CurrentLook | null = data.profile ? currentLook(data.profile) : null;

  /** Keeps the profile and the app's own head images in step with a Mojang answer. */
  const tookProfile = (id: string, profile: MojangProfile) => {
    patch(id, { profile });
    const skin = profile.skins.find((s) => s.state === 'ACTIVE');
    if (owner.current === id) setSkinTexture(id, skin ? textureHash(skin.url) : null);
  };

  const freshLook = async (id: string): Promise<CurrentLook> => {
    const profile = await mojang.profile(id);
    tookProfile(id, profile);
    return currentLook(profile);
  };

  const upsertSkin = (id: string, skin: LibrarySkin) =>
    setData((d) => {
      if (owner.current !== id || !d.library) return d;
      const others = d.library.skins.filter((s) => s.id !== skin.id);
      const exists = others.length !== d.library.skins.length;
      return {
        ...d,
        library: {
          ...d.library,
          skins: exists ? d.library.skins.map((s) => (s.id === skin.id ? skin : s)) : [skin, ...others],
        },
      };
    });

  const upsertOutfit = (id: string, outfit: Outfit, active?: boolean) =>
    setData((d) => {
      if (owner.current !== id || !d.outfits) return d;
      const exists = d.outfits.outfits.some((o) => o.id === outfit.id);
      return {
        ...d,
        outfits: {
          ...d.outfits,
          outfits: exists ? d.outfits.outfits.map((o) => (o.id === outfit.id ? outfit : o)) : [...d.outfits.outfits, outfit],
          active_outfit_id: active ? outfit.id : d.outfits.active_outfit_id,
        },
      };
    });

  /** The library entry for the skin being worn now, adding it if needed. Null for a default skin. */
  const librarySkinFor = async (current: CurrentLook): Promise<LibrarySkin | null> => {
    if (!current.skinHash) return null;
    const id = account.id;
    let skin = await plus.addSkin(current.skinHash, current.model);
    // A texture already in the library comes back as it was, maybe with the other arm width.
    if (skin.model !== current.model) skin = await plus.updateSkin(skin.id, { model: current.model });
    upsertSkin(id, skin);
    return skin;
  };

  // ── Skins ────────────────────────────────────────────────────────────────

  const wearSkin = async (skin: LibrarySkin) => {
    const id = account.id;
    tookProfile(id, await mojang.setSkin(id, skin.url, skin.model));
  };

  const saveCurrentSkin = async () => {
    const current = await freshLook(account.id);
    if (!current.skinHash) throw new Error("You're wearing a default skin, which can't be saved.");
    return librarySkinFor(current);
  };

  const updateSkin = async (skin: LibrarySkin, changes: { name?: string; favorite?: boolean; model?: SkinModel }) => {
    const id = account.id;
    // New arm width on the skin being worn: Mojang first, so a refusal there
    // doesn't leave the library saying one width while the game shows the other.
    if (changes.model && look?.skinHash === skin.hash) tookProfile(id, await mojang.setSkin(id, skin.url, changes.model));
    upsertSkin(id, await plus.updateSkin(skin.id, changes));
  };

  const deleteSkin = async (skin: LibrarySkin) => {
    const id = account.id;
    await plus.deleteSkin(skin.id);
    setData((d) =>
      owner.current !== id || !d.library
        ? d
        : {
            ...d,
            library: { ...d.library, skins: d.library.skins.filter((s) => s.id !== skin.id) },
            // Outfits using it are left without a skin.
            outfits: d.outfits && {
              ...d.outfits,
              outfits: d.outfits.outfits.map((o) => (o.skin_id === skin.id ? { ...o, skin_id: null } : o)),
            },
          },
    );
  };

  const setCape = async (capeId: string | null) => {
    const id = account.id;
    tookProfile(id, await mojang.setCape(id, capeId));
  };

  // ── Outfits ──────────────────────────────────────────────────────────────

  /** Puts an outfit on. Throws MojangPartError if only the skin or cape part failed. */
  const applyOutfit = async (outfit: Outfit) => {
    const id = account.id;
    const res = await plus.applyOutfit(outfit.id);
    if (res.adopted) {
      // A blank outfit takes on what's worn now: save the current skin and cape into it.
      upsertOutfit(id, res.outfit, true);
      const current = await freshLook(id);
      const skin = await librarySkinFor(current);
      upsertOutfit(
        id,
        await plus.updateOutfit(outfit.id, { skin_id: skin?.id ?? null, mojang_cape_id: current.capeId, blank: false }),
        true,
      );
      return;
    }
    upsertOutfit(id, res.outfit, true);
    void plus.myCosmetics().then((cosmetics) => patch(id, { cosmetics }), () => undefined);
    try {
      // Ask Mojang rather than trust `look`: the skin may have been changed in game since.
      const current = await freshLook(id);
      if (res.skin && (res.skin.hash !== current.skinHash || res.skin.model !== current.model)) {
        tookProfile(id, await mojang.setSkin(id, res.skin.url, res.skin.model));
      }
      const cape = res.outfit.mojang_cape_id ?? null;
      if (cape !== current.capeId) tookProfile(id, await mojang.setCape(id, cape));
    } catch (err) {
      if (err instanceof AbortError) throw err;
      throw new MojangPartError(`${outfit.name} is on`, err);
    }
  };

  /** Saves the equipped cosmetics, skin and cape as a new outfit (which becomes active). */
  const newOutfit = async () => {
    const id = account.id;
    const current = await freshLook(id);
    const skin = await librarySkinFor(current);
    const outfit = await plus.createOutfit({ skin_id: skin?.id ?? null, mojang_cape_id: current.capeId });
    upsertOutfit(id, outfit, true);
    return outfit;
  };

  /** Replaces an outfit's skin and cape with the ones worn now. */
  const saveLookTo = async (outfit: Outfit) => {
    // An empty outfit only takes on the worn cosmetics by being put on.
    if (outfit.blank) return applyOutfit(outfit);
    const id = account.id;
    const current = await freshLook(id);
    const skin = await librarySkinFor(current);
    upsertOutfit(
      id,
      await plus.updateOutfit(outfit.id, { skin_id: skin?.id ?? null, mojang_cape_id: current.capeId, blank: false }),
    );
  };

  const updateOutfit = async (outfit: Outfit, changes: { name?: string; favorite?: boolean }) => {
    upsertOutfit(account.id, await plus.updateOutfit(outfit.id, changes));
  };

  const deleteOutfit = async (outfit: Outfit) => {
    const id = account.id;
    await plus.deleteOutfit(outfit.id);
    setData((d) =>
      owner.current !== id || !d.outfits
        ? d
        : {
            ...d,
            outfits: {
              ...d.outfits,
              outfits: d.outfits.outfits.filter((o) => o.id !== outfit.id),
              active_outfit_id: d.outfits.active_outfit_id === outfit.id ? null : d.outfits.active_outfit_id,
            },
          },
    );
  };

  // ── Cosmetics ────────────────────────────────────────────────────────────

  /** Equips a variant into a slot (or empties the slot with null). Shown at once, undone on failure. */
  const equip = async (slot: BodySlot, variant: CosmeticVariant | null) => {
    const id = account.id;
    const before = data.cosmetics?.equipped ?? {};
    const after = { ...before };
    if (variant) after[slot] = variant.id;
    else delete after[slot];
    setData((d) => (d.cosmetics ? { ...d, cosmetics: { ...d.cosmetics, equipped: after } } : d));
    try {
      await plus.equip({ [slot]: variant?.id ?? null });
    } catch (err) {
      setData((d) =>
        owner.current === id && d.cosmetics ? { ...d, cosmetics: { ...d.cosmetics, equipped: before } } : d,
      );
      throw err;
    }
  };

  return {
    ...data,
    look,
    loading,
    error,
    reload,
    wearSkin,
    saveCurrentSkin,
    updateSkin,
    deleteSkin,
    setCape,
    applyOutfit,
    newOutfit,
    saveLookTo,
    updateOutfit,
    deleteOutfit,
    equip,
  };
}

export type Wardrobe = ReturnType<typeof useWardrobe>;
