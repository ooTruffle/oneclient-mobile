// A 3D preview of the signed-in player's own skin wearing their cosmetics,
// which also renders the Cosmetics tab's pictures on that skin.

import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { cosmeticPictures, loadCosmeticFile, skinId } from '@/render/cosmetics';
import { RenderHost, type RenderHostHandle } from '@/render/RenderHost';
import { makeStyles, radius, spacing, type } from '@/ui/theme';

/** One cosmetic variant for the renderer. `key` is its variant id. */
export interface RenderItem {
  key: string;
  kind: string;
  url: string;
}

export function WardrobePreview({
  skinHash,
  slim,
  equipped,
  pictures,
}: {
  skinHash: string;
  slim: boolean;
  /** Drawn on the player in the live preview. */
  equipped: RenderItem[];
  /** Rendered one by one into cosmeticPictures. */
  pictures: RenderItem[];
}) {
  const styles = useStyles();
  const host = useRef<RenderHostHandle>(null);
  const [ready, setReady] = useState(false);
  // A download failed: offer a retry, which sends whatever is missing again.
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // What this page has been sent; a new page (remount) starts empty.
  const sent = useRef(new Set<string>());
  const asked = useRef(new Set<string>());
  const skin = skinId(skinHash, slim);

  const onMessage = (m: { type: string; [key: string]: unknown }) => {
    if (m.type === 'ready') {
      sent.current.clear();
      asked.current.clear();
      setReady(true);
    } else if (m.type === 'thumb' && typeof m.key === 'string' && typeof m.url === 'string' && typeof m.skin === 'string') {
      cosmeticPictures.set(m.skin, m.key, m.url);
    } else if (m.type === 'failed' && m.key === 'skin') {
      setFailed(true);
    } else if (m.type === 'failed' && typeof m.key === 'string') {
      console.warn(`[wardrobe] couldn't draw cosmetic ${m.key}: ${String(m.error)}`);
      cosmeticPictures.fail(m.key);
    }
  };

  useEffect(() => {
    if (!ready) return;
    host.current?.post({ type: 'skin', hash: skinHash, slim });
    asked.current.clear();
  }, [ready, skinHash, slim, attempt]);

  const send = (item: RenderItem) => {
    if (sent.current.has(item.key)) return;
    sent.current.add(item.key);
    loadCosmeticFile(item.url).then(
      (file) => host.current?.post({ type: 'item', key: item.key, kind: item.kind, ...file }),
      (err) => {
        sent.current.delete(item.key);
        setFailed(true);
        console.warn(`[wardrobe] couldn't download cosmetic ${item.key}`, err);
      },
    );
  };

  const equippedKeys = equipped.map((i) => i.key).join(',');
  useEffect(() => {
    if (!ready) return;
    equipped.forEach(send);
    host.current?.post({ type: 'show', keys: equipped.map((i) => i.key) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, equippedKeys, attempt]);

  const pictureKeys = pictures.map((i) => i.key).join(',');
  useEffect(() => {
    if (!ready) return;
    for (const item of pictures) {
      if (cosmeticPictures.has(skin, item.key) || asked.current.has(item.key)) continue;
      asked.current.add(item.key);
      send(item);
      host.current?.post({ type: 'thumb', key: item.key });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, pictureKeys, skin, attempt]);

  return (
    <View style={styles.box}>
      <RenderHost ref={host} onMessage={onMessage} style={styles.canvas} />
      {failed ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setFailed(false);
            setAttempt((a) => a + 1);
          }}
          style={styles.retry}
        >
          <Text style={styles.retryText}>Couldn't load everything. Tap to retry.</Text>
        </Pressable>
      ) : (
        <Text style={styles.hint} pointerEvents="none">
          Drag to turn
        </Text>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  box: {
    height: 300,
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    borderRadius: radius.xl,
    backgroundColor: c.surfaceContainer,
    overflow: 'hidden',
  },
  canvas: { flex: 1 },
  retry: { position: 'absolute', bottom: 0, left: 0, right: 0, padding: spacing.md, backgroundColor: c.errorContainer },
  retryText: { color: c.onErrorContainer, ...type.labelLarge, textAlign: 'center' },
  hint: { position: 'absolute', bottom: spacing.sm, alignSelf: 'center', color: c.onSurfaceVariant, ...type.labelSmall },
}));
