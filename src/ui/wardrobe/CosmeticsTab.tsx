import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Image, Pressable, Text, View } from 'react-native';
import type { AlertButton } from 'react-native';
import type { BodySlot, Cosmetic, CosmeticType, CosmeticVariant } from '@/api/types';
import { alert } from '@/lib/dialog';
import { tapSelect } from '@/lib/haptics';
import { cosmeticPictures, skinId, useCosmeticPictures } from '@/render/cosmetics';
import type { Wardrobe } from '@/state/wardrobe';
import { Card, EmptyState, ripple, Row, SectionHeader } from '@/ui/components';
import { makeStyles, radius, spacing, type, useTheme } from '@/ui/theme';
import { Tag, timeLeft, type Runner } from './common';
import { WardrobePreview, type RenderItem } from './WardrobePreview';

const TYPE_ORDER: CosmeticType[] = [
  'cape',
  'wings',
  'hat',
  'glasses',
  'backpack',
  'shoulder',
  'glove',
  'boots',
  'pet',
  'aura',
  'effect',
  'nameplate',
];

const TYPE_LABEL: Record<CosmeticType, string> = {
  cape: 'Capes',
  wings: 'Wings',
  hat: 'Hats',
  glasses: 'Glasses',
  backpack: 'Backpacks',
  shoulder: 'Shoulder',
  glove: 'Gloves',
  boots: 'Boots',
  pet: 'Pets',
  aura: 'Auras',
  effect: 'Effects',
  nameplate: 'Nameplates',
  emote: 'Emotes',
};

const SLOT_LABEL: Partial<Record<BodySlot, string>> = {
  left_hand: 'left hand',
  right_hand: 'right hand',
  effect_a: 'effect slot 1',
  effect_b: 'effect slot 2',
};
const slotLabel = (slot: BodySlot) => SLOT_LABEL[slot] ?? slot.replace(/_/g, ' ');

export function CosmeticsTab({ w, runner }: { w: Wardrobe; runner: Runner }) {
  const c = useTheme();
  const styles = useStyles();
  const { busy, run } = runner;
  useCosmeticPictures();

  const owned = w.cosmetics;
  if (!owned) {
    return <ActivityIndicator color={c.primary} style={{ padding: spacing.xl * 2 }} />;
  }

  const equipped = owned.equipped;
  const slotOf = (variantId: number) =>
    (Object.entries(equipped) as [BodySlot, number][]).find(([, id]) => id === variantId)?.[0] ?? null;
  const expiresAt = (cos: Cosmetic) =>
    // A grouped cosmetic's own id is a group id, which can match an unrelated cosmetic's.
    (cos.grouped ? undefined : owned.expiring[String(cos.id)]) ??
    cos.variants.map((v) => owned.expiring[String(v.id)]).find(Boolean);

  // Variants made for one arm width: offer the ones that match the skin being worn.
  const skinModel = w.look?.model === 'slim' ? 'slim' : 'wide';
  const fitting = (cos: Cosmetic) => {
    const matching = cos.variants.filter((v) => !v.model || v.model === skinModel);
    return matching.length ? matching : cos.variants;
  };

  const wear = (slot: BodySlot, variant: CosmeticVariant | null) => {
    tapSelect();
    void run(`equip:${slot}`, () => w.equip(slot, variant), "Couldn't change that");
  };

  const choose = (cos: Cosmetic) => {
    const variants = fitting(cos);
    const worn = cos.variants.filter((v) => slotOf(v.id));
    const options: AlertButton[] = [];
    for (const v of variants) {
      for (const slot of v.allowed_slots) {
        if (equipped[slot] === v.id) continue;
        // A style made for one slot (e.g. a "Left" gauntlet) already says where it goes.
        const where = v.allowed_slots.length > 1 ? slotLabel(slot) : null;
        const text =
          variants.length > 1
            ? where
              ? `${v.name} on ${where}`
              : v.name
            : where
              ? `Wear on ${where}`
              : 'Wear';
        options.push({ text, onPress: () => wear(slot, v) });
      }
    }
    for (const v of worn) {
      const slot = slotOf(v.id)!;
      options.push({
        text: worn.length > 1 ? `Take off (${slotLabel(slot)})` : 'Take off',
        style: 'destructive',
        onPress: () => wear(slot, null),
      });
    }
    // One obvious action: just do it.
    if (options.length === 1) return options[0].onPress?.();
    alert(cos.name, undefined, [...options, { text: 'Cancel', style: 'cancel' }]);
  };

  const groups = TYPE_ORDER.map((t) => ({ type: t, items: owned.cosmetics.filter((x) => x.type === t) })).filter(
    (g) => g.items.length > 0,
  );
  // Anything of a type this app doesn't know yet still shows, at the end.
  const unknown = owned.cosmetics.filter((x) => !TYPE_ORDER.includes(x.type));
  if (unknown.length) groups.push({ type: 'effect', items: unknown });

  const variantName = (id: number) => {
    for (const cos of owned.cosmetics) {
      const v = cos.variants.find((x) => x.id === id);
      if (v) return cos.variants.length > 1 ? `${cos.name} (${v.name})` : cos.name;
    }
    return null;
  };

  // Pictures and the 3D preview use the player's own skin. These keep the shop
  // picture: pets are their own creature, auras only show when animated in
  // game, and emotes have nothing to wear.
  const skin = w.look?.skinHash ? skinId(w.look.skinHash, w.look.model === 'slim') : null;
  const drawable = (cos: Cosmetic) => cos.type !== 'pet' && cos.type !== 'aura' && cos.type !== 'emote';
  const renderItem = (cos: Cosmetic, v: CosmeticVariant): RenderItem | null =>
    v.url && drawable(cos) ? { key: String(v.id), kind: cos.type, url: v.url } : null;
  const shownVariant = (cos: Cosmetic) => cos.variants.find((v) => slotOf(v.id)) ?? fitting(cos)[0] ?? cos.variants[0];
  const wornItems = owned.cosmetics.flatMap((cos) =>
    cos.variants.filter((v) => slotOf(v.id)).map((v) => renderItem(cos, v)).filter((i): i is RenderItem => !!i),
  );
  const pictureItems = groups
    .flatMap((g) => g.items.map((cos) => renderItem(cos, shownVariant(cos))))
    .filter((i): i is RenderItem => !!i);

  if (owned.cosmetics.length === 0 && owned.emotes.length === 0) {
    return (
      <EmptyState
        icon="sparkles-outline"
        title="No cosmetics yet"
        detail="Cosmetics you buy or unlock in OneClient show up here, ready to wear."
      />
    );
  }

  return (
    <View>
      {w.look?.skinHash && (
        <WardrobePreview
          skinHash={w.look.skinHash}
          slim={w.look.model === 'slim'}
          equipped={wornItems}
          pictures={pictureItems}
        />
      )}
      <Text style={styles.intro}>Tap a cosmetic to put it on or take it off. Others see it in OneClient.</Text>

      {groups.map((g, gi) => (
        <View key={`${g.type}:${gi}`}>
          <SectionHeader title={TYPE_LABEL[g.type] ?? g.type} />
          <View style={styles.grid}>
            {g.items.map((cos) => {
              const wornVariant = cos.variants.find((v) => slotOf(v.id));
              const shown = shownVariant(cos);
              const picture = (skin && shown && cosmeticPictures.get(skin, String(shown.id))) || shown?.cover_url;
              const expires = expiresAt(cos);
              const working = !!busy && cos.allowed_slots.some((s) => busy === `equip:${s}`);
              return (
                <Pressable
                  key={`${cos.grouped ? 'g' : 'c'}${cos.id}`}
                  onPress={() => choose(cos)}
                  android_ripple={ripple(c.onSurface)}
                  accessibilityRole="button"
                  accessibilityLabel={`${cos.name}${wornVariant ? ', wearing' : ''}`}
                  style={[styles.tile, wornVariant && styles.tileActive]}
                >
                  <View style={styles.cover}>
                    {picture ? (
                      <Image source={{ uri: picture }} resizeMode="contain" style={styles.coverImage} />
                    ) : (
                      <Ionicons name="sparkles-outline" size={32} color={c.onSurfaceVariant} />
                    )}
                    {wornVariant && (
                      <View style={styles.check}>
                        <Ionicons name="checkmark" size={14} color={c.onPrimary} />
                      </View>
                    )}
                    {working && <ActivityIndicator color={c.primary} style={styles.spinner} />}
                  </View>
                  <Text numberOfLines={1} style={styles.tileName}>
                    {cos.name}
                  </Text>
                  <Text numberOfLines={1} style={styles.tileSub}>
                    {expires
                      ? `Ends ${timeLeft(expires)}`
                      : cos.variants.length > 1
                        ? wornVariant
                          ? wornVariant.name
                          : `${cos.variants.length} styles`
                        : ' '}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}

      {owned.emotes.length > 0 && (
        <>
          <SectionHeader title="Emotes" />
          <View style={styles.chips}>
            {owned.emotes.map((e) => {
              const expires = owned.expiring[String(e.id)];
              return (
                <View key={e.id} style={styles.chip}>
                  <Text style={styles.chipText}>{e.name}</Text>
                  {expires && <Tag label={timeLeft(expires)} tone="muted" />}
                </View>
              );
            })}
          </View>
          <Text style={[styles.note, { paddingHorizontal: spacing.lg, paddingTop: spacing.sm }]}>
            Emotes are played from the emote wheel in game.
          </Text>
        </>
      )}

      <SectionHeader title={w.bonuses ? `Bonuses found (${w.bonuses.length})` : 'Bonuses found'} />
      <Card>
        {!w.bonuses ? (
          <ActivityIndicator color={c.primary} style={{ padding: spacing.xl }} />
        ) : w.bonuses.length === 0 ? (
          <Row
            left={<Ionicons name="help-circle-outline" size={28} color={c.onSurfaceVariant} />}
            title="None yet"
            subtitle="Some cosmetics unlock a hidden bonus when worn together."
          />
        ) : (
          w.bonuses.map((b) => {
            const worn = b.cosmetic_ids.map(variantName).filter(Boolean).join(', ');
            return (
              <Row
                key={b.bonus_id}
                left={<Ionicons name="sparkles" size={24} color={c.tertiary} />}
                title={b.name}
                subtitle={[worn, `found ${new Date(b.discovered_at).toLocaleDateString()}`].filter(Boolean).join(' · ')}
                onPress={() =>
                  alert(
                    b.name,
                    worn
                      ? `You found this wearing ${worn}.`
                      : 'You found this with cosmetics you no longer have.',
                  )
                }
              />
            );
          })
        )}
      </Card>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  intro: { color: c.onSurfaceVariant, ...type.bodyMedium, paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  note: { color: c.onSurfaceVariant, ...type.bodySmall },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.lg },
  tile: {
    width: '31.5%',
    padding: spacing.sm,
    gap: 2,
    borderRadius: radius.lg,
    backgroundColor: c.surfaceContainer,
    borderWidth: 2,
    borderColor: 'transparent',
    overflow: 'hidden',
  },
  tileActive: { borderColor: c.primary, backgroundColor: c.surfaceContainerHigh },
  cover: {
    aspectRatio: 1,
    borderRadius: radius.md,
    backgroundColor: c.surfaceContainerHighest,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    marginBottom: spacing.xs,
  },
  coverImage: { width: '100%', height: '100%' },
  check: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: c.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  spinner: { position: 'absolute' },
  tileName: { color: c.onSurface, ...type.labelLarge },
  tileSub: { color: c.onSurfaceVariant, ...type.labelSmall },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.lg },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: c.outlineVariant,
  },
  chipText: { color: c.onSurface, ...type.labelLarge },
}));
