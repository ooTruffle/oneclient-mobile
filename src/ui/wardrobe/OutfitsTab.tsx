import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import type { Outfit } from '@/api/types';
import { alert } from '@/lib/dialog';
import { tapSelect } from '@/lib/haptics';
import type { Wardrobe } from '@/state/wardrobe';
import { Button, Card, Row, SectionHeader } from '@/ui/components';
import { makeStyles, spacing, type, useTheme } from '@/ui/theme';
import { RenameDialog, SkinRender, Tag, type Runner } from './common';

export function OutfitsTab({ w, runner }: { w: Wardrobe; runner: Runner }) {
  const c = useTheme();
  const styles = useStyles();
  const { busy, run } = runner;
  const [renaming, setRenaming] = useState<Outfit | null>(null);

  const list = w.outfits?.outfits ?? [];
  const activeId = w.outfits?.active_outfit_id ?? null;
  const skinOf = (o: Outfit) => w.library?.skins.find((s) => s.id === o.skin_id) ?? null;
  const capeOf = (o: Outfit) => w.profile?.capes.find((cape) => cape.id === o.mojang_cape_id)?.alias ?? null;
  const atLimit = !!w.outfits && list.length >= w.outfits.limit;

  const describe = (o: Outfit) => {
    if (o.blank) return 'Empty: wear it to save your current look in it';
    const parts: string[] = [];
    const skin = skinOf(o);
    parts.push(skin ? skin.name : 'No skin');
    const cape = capeOf(o);
    if (cape) parts.push(`${cape} cape`);
    const n = Object.keys(o.equipped).length;
    parts.push(`${n} cosmetic${n === 1 ? '' : 's'}`);
    return parts.join(' · ');
  };

  const wear = (o: Outfit) => {
    tapSelect();
    void run(`outfit-wear:${o.id}`, () => w.applyOutfit(o), "Couldn't wear that outfit");
  };

  const menu = (o: Outfit) =>
    alert(o.name, undefined, [
      // The active outfit can be worn again: to undo skin or cape changes made since.
      { text: o.id === activeId ? 'Wear again' : 'Wear', onPress: () => wear(o) },
      // Wearing an empty outfit already saves the look into it, cosmetics included.
      ...(o.blank
        ? []
        : [
            {
              text: 'Save my current look here',
              onPress: () =>
                alert(
                  `Replace ${o.name}?`,
                  "Its skin and cape become the ones you're wearing now.",
                  [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Replace', onPress: () => void run(`outfit-save:${o.id}`, () => w.saveLookTo(o)) },
                  ],
                ),
            },
          ]),
      { text: 'Rename', onPress: () => setRenaming(o) },
      {
        text: o.favorite ? 'Remove from favourites' : 'Add to favourites',
        onPress: () => void run(`outfit-fav:${o.id}`, () => w.updateOutfit(o, { favorite: !o.favorite })),
      },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          alert(`Delete ${o.name}?`, 'The skins it used stay in your library.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Delete', style: 'destructive', onPress: () => void run(`outfit-del:${o.id}`, () => w.deleteOutfit(o)) },
          ]),
      },
      { text: 'Cancel', style: 'cancel' },
    ]);

  // Favourites first, otherwise the server's order (oldest first).
  const sorted = [...list].sort((a, b) => Number(b.favorite) - Number(a.favorite));

  return (
    <View>
      <Text style={styles.intro}>
        An outfit is a skin, a Minecraft cape and your Polyfrost cosmetics together. Tap one to wear it, or hold it for
        more options.
      </Text>

      <SectionHeader title={w.outfits ? `Outfits (${list.length} of ${w.outfits.limit})` : 'Outfits'} />
      <Card>
        {!w.outfits && <ActivityIndicator color={c.primary} style={{ padding: spacing.xl }} />}
        {sorted.map((o) => {
          const active = o.id === activeId;
          const working = busy?.startsWith('outfit-') && busy.endsWith(`:${o.id}`);
          return (
            <Row
              key={o.id}
              left={
                o.blank ? (
                  <View style={styles.blank}>
                    <Ionicons name="add" size={24} color={c.onSurfaceVariant} />
                  </View>
                ) : (
                  <SkinRender hash={skinOf(o)?.hash ?? null} kind="head" height={44} />
                )
              }
              title={o.name}
              subtitle={describe(o)}
              badge={o.favorite ? '★' : undefined}
              bold={active}
              onPress={active ? () => menu(o) : () => wear(o)}
              onLongPress={() => menu(o)}
              right={
                working ? (
                  <ActivityIndicator color={c.primary} />
                ) : active ? (
                  <Tag label="Wearing" />
                ) : (
                  <Ionicons name="ellipsis-vertical" size={20} color={c.onSurfaceVariant} onPress={() => menu(o)} />
                )
              }
            />
          );
        })}
      </Card>

      <View style={{ padding: spacing.lg, gap: spacing.sm }}>
        <Button
          title="New outfit from my current look"
          icon="add"
          variant="secondary"
          disabled={!w.outfits || atLimit}
          loading={busy === 'outfit-new'}
          onPress={() => void run('outfit-new', () => w.newOutfit(), "Couldn't make the outfit")}
        />
        {atLimit && <Text style={styles.note}>You've reached the outfit limit. Delete one to make another.</Text>}
      </View>

      {renaming && (
        <RenameDialog
          title="Rename outfit"
          initial={renaming.name}
          onSubmit={(name) => w.updateOutfit(renaming, { name })}
          onClose={() => setRenaming(null)}
        />
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  intro: { color: c.onSurfaceVariant, ...type.bodyMedium, paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  note: { color: c.onSurfaceVariant, ...type.bodySmall, textAlign: 'center' },
  blank: {
    width: 44,
    height: 44,
    borderRadius: 11,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: c.outline,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
