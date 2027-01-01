import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { ActivityIndicator, Image, Pressable, Text, View } from 'react-native';
import type { LibrarySkin } from '@/api/types';
import { alert } from '@/lib/dialog';
import { tapSelect } from '@/lib/haptics';
import type { Wardrobe } from '@/state/wardrobe';
import { Button, Card, ripple, Row, SectionHeader } from '@/ui/components';
import { makeStyles, radius, spacing, type, useTheme } from '@/ui/theme';
import { RenameDialog, SkinRender, Tag, type Runner } from './common';

/** The front of a Mojang cape: the 10×16 pixel area at (1, 1) of its 64×32 texture. */
function CapeFront({ url, scale }: { url: string; scale: number }) {
  return (
    <View style={{ width: 10 * scale, height: 16 * scale, overflow: 'hidden' }}>
      <Image
        // Android blocks plain-http images by default; the texture server also speaks https.
        source={{ uri: url.replace(/^http:/, 'https:') }}
        style={{ position: 'absolute', left: -scale, top: -scale, width: 64 * scale, height: 32 * scale }}
      />
    </View>
  );
}

export function SkinsTab({ w, runner }: { w: Wardrobe; runner: Runner }) {
  const c = useTheme();
  const styles = useStyles();
  const { busy, run } = runner;
  const [renaming, setRenaming] = useState<LibrarySkin | null>(null);

  const skins = w.library?.skins ?? [];
  const wornHash = w.look?.skinHash ?? null;
  const worn = skins.find((s) => s.hash === wornHash) ?? null;
  const atLimit = !!w.library && skins.length >= w.library.limit;
  const sorted = [...skins].sort((a, b) => Number(b.favorite) - Number(a.favorite));

  const wear = (s: LibrarySkin) => {
    tapSelect();
    void run(`skin-wear:${s.id}`, () => w.wearSkin(s), "Couldn't change your skin");
  };

  const menu = (s: LibrarySkin) =>
    alert(s.name, undefined, [
      ...(s.hash !== wornHash ? [{ text: 'Wear', onPress: () => wear(s) }] : []),
      { text: 'Rename', onPress: () => setRenaming(s) },
      {
        text: s.model === 'slim' ? 'Use wide arms (Steve)' : 'Use slim arms (Alex)',
        onPress: () =>
          void run(`skin-model:${s.id}`, () => w.updateSkin(s, { model: s.model === 'slim' ? 'classic' : 'slim' })),
      },
      {
        text: s.favorite ? 'Remove from favourites' : 'Add to favourites',
        onPress: () => void run(`skin-fav:${s.id}`, () => w.updateSkin(s, { favorite: !s.favorite })),
      },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          alert(`Delete ${s.name}?`, "Outfits that use it will be left without a skin. The skin you're wearing doesn't change.", [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Delete', style: 'destructive', onPress: () => void run(`skin-del:${s.id}`, () => w.deleteSkin(s)) },
          ]),
      },
      { text: 'Cancel', style: 'cancel' },
    ]);

  return (
    <View>
      <SectionHeader title="Wearing now" />
      <Card style={styles.current}>
        {w.profile ? (
          <>
            <SkinRender hash={wornHash} kind="body" height={160} />
            <View style={{ flex: 1, gap: spacing.sm }}>
              <Text style={styles.currentName}>{worn?.name ?? (wornHash ? 'Not in your library' : 'Default skin')}</Text>
              <Text style={styles.note}>{w.look?.model === 'slim' ? 'Slim arms (Alex)' : 'Wide arms (Steve)'}</Text>
              {!worn && wornHash && (
                <Button
                  title="Save to library"
                  icon="bookmark-outline"
                  variant="secondary"
                  compact
                  disabled={atLimit}
                  loading={busy === 'save'}
                  onPress={() => void run('save', () => w.saveCurrentSkin(), "Couldn't save the skin")}
                />
              )}
            </View>
          </>
        ) : (
          <ActivityIndicator color={c.primary} style={{ flex: 1, padding: spacing.xl }} />
        )}
      </Card>

      <SectionHeader title={w.library ? `Library (${skins.length} of ${w.library.limit})` : 'Library'} />
      {!w.library ? (
        <ActivityIndicator color={c.primary} style={{ padding: spacing.xl }} />
      ) : skins.length === 0 ? (
        <Text style={[styles.note, { paddingHorizontal: spacing.lg }]}>
          No saved skins yet. Change your skin in game or on minecraft.net, then save it here to switch back any time.
        </Text>
      ) : (
        <View style={styles.grid}>
          {sorted.map((s) => {
            const active = s.hash === wornHash;
            const working = busy?.startsWith('skin-') && busy.endsWith(`:${s.id}`);
            return (
              <Pressable
                key={s.id}
                onPress={active ? () => menu(s) : () => wear(s)}
                onLongPress={() => menu(s)}
                android_ripple={ripple(c.onSurface)}
                accessibilityRole="button"
                accessibilityLabel={`${s.name}${active ? ', wearing' : ''}`}
                style={[styles.tile, active && styles.tileActive]}
              >
                <SkinRender hash={s.hash} kind="body" height={112} />
                <Text numberOfLines={1} style={styles.tileName}>
                  {s.favorite ? '★ ' : ''}
                  {s.name}
                </Text>
                <View style={styles.tileFoot}>
                  {working ? <ActivityIndicator color={c.primary} size="small" /> : active ? <Tag label="Wearing" /> : (
                    <Tag label={s.model === 'slim' ? 'Slim' : 'Wide'} tone="muted" />
                  )}
                </View>
              </Pressable>
            );
          })}
        </View>
      )}

      <SectionHeader title="Minecraft cape" />
      {!w.profile ? (
        <ActivityIndicator color={c.primary} style={{ padding: spacing.xl }} />
      ) : w.profile.capes.length === 0 ? (
        <Card>
          <Row title="No Minecraft capes" subtitle="Capes from Mojang, like Migrator, show up here." />
        </Card>
      ) : (
        <View style={styles.capes}>
          {[{ id: null as string | null, alias: 'No cape', url: null as string | null }, ...w.profile.capes].map((cape) => {
            const active = (w.look?.capeId ?? null) === cape.id;
            return (
              <Pressable
                key={cape.id ?? 'none'}
                onPress={
                  active
                    ? undefined
                    : () => {
                        tapSelect();
                        void run(`cape:${cape.id}`, () => w.setCape(cape.id), "Couldn't change your cape");
                      }
                }
                android_ripple={ripple(c.onSurface)}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                accessibilityLabel={cape.alias}
                style={[styles.cape, active && styles.tileActive]}
              >
                <View style={styles.capeArt}>
                  {busy === `cape:${cape.id}` ? (
                    <ActivityIndicator color={c.primary} />
                  ) : cape.url ? (
                    <CapeFront url={cape.url} scale={3} />
                  ) : (
                    <Ionicons name="close" size={24} color={c.onSurfaceVariant} />
                  )}
                </View>
                <Text numberOfLines={2} style={styles.capeName}>
                  {cape.alias}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {renaming && (
        <RenameDialog
          title="Rename skin"
          initial={renaming.name}
          onSubmit={(name) => w.updateSkin(renaming, { name })}
          onClose={() => setRenaming(null)}
        />
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  current: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, padding: spacing.lg },
  currentName: { color: c.onSurface, ...type.titleMedium },
  note: { color: c.onSurfaceVariant, ...type.bodySmall },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.lg },
  tile: {
    width: '31.5%',
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.lg,
    backgroundColor: c.surfaceContainer,
    borderWidth: 2,
    borderColor: 'transparent',
    overflow: 'hidden',
  },
  tileActive: { borderColor: c.primary },
  tileName: { color: c.onSurface, ...type.labelLarge, maxWidth: '100%' },
  tileFoot: { height: 20, justifyContent: 'center' },
  capes: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.lg },
  cape: {
    width: 76,
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.md,
    backgroundColor: c.surfaceContainer,
    borderWidth: 2,
    borderColor: 'transparent',
    overflow: 'hidden',
  },
  capeArt: { width: 30, height: 48, alignItems: 'center', justifyContent: 'center' },
  capeName: { color: c.onSurface, ...type.labelSmall, textAlign: 'center' },
}));
