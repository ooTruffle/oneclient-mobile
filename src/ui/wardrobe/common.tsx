// Bits shared by the Wardrobe tabs.

import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, Text, View } from 'react-native';
import { alert } from '@/lib/dialog';
import { AbortError, errorMessage } from '@/lib/http';
import { MojangPartError } from '@/state/wardrobe';
import { Button, Field } from '@/ui/components';
import { makeStyles, radius, spacing, type, useTheme } from '@/ui/theme';

/**
 * Runs one action at a time, showing failures in a dialog. `busy` names the
 * running one. The screen owns it, so switching tabs can't start a second.
 */
export function useRunner() {
  const [busy, setBusy] = useState<string | null>(null);
  const running = useRef(false); // seen by a second tap before `busy` re-renders
  const run = async (name: string, action: () => Promise<unknown>, failTitle = "Couldn't do that") => {
    if (running.current) return;
    running.current = true;
    setBusy(name);
    try {
      await action();
    } catch (err) {
      if (err instanceof MojangPartError) alert('Partly done', err.message);
      else if (!(err instanceof AbortError)) alert(failTitle, errorMessage(err));
    } finally {
      running.current = false;
      setBusy(null);
    }
  };
  return { busy, run };
}

export type Runner = ReturnType<typeof useRunner>;

/** A skin texture rendered by mc-heads.net: the head, or the whole body. */
export function SkinRender({ hash, kind, height }: { hash: string | null; kind: 'head' | 'body'; height: number }) {
  const c = useTheme();
  const width = kind === 'body' ? height / 2 : height;
  const [state, setState] = useState<'loading' | 'ok' | 'failed'>('loading');
  useEffect(() => setState('loading'), [hash]);
  // A default skin (no texture) renders as Steve.
  const uri = `https://mc-heads.net/${kind === 'body' ? 'body' : 'avatar'}/${hash ?? 'MHF_Steve'}/${kind === 'body' ? 256 : 128}`;
  return (
    <View
      style={{
        width,
        height,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: kind === 'head' ? height * 0.25 : 0,
        backgroundColor: kind === 'head' ? c.surfaceContainerHighest : undefined,
        overflow: 'hidden',
      }}
    >
      <Image
        key={uri}
        source={{ uri }}
        onLoad={() => setState('ok')}
        onError={() => setState('failed')}
        resizeMode="contain"
        accessibilityLabel="Skin"
        style={{ position: 'absolute', width, height }}
      />
      {state === 'loading' && <ActivityIndicator color={c.primary} />}
      {state === 'failed' && <Ionicons name="shirt-outline" size={height * 0.3} color={c.onSurfaceVariant} />}
    </View>
  );
}

/** M3 dialog with one text field, for renaming. */
export function RenameDialog({
  title,
  initial,
  maxLength = 32,
  onSubmit,
  onClose,
}: {
  title: string;
  initial: string;
  maxLength?: number;
  onSubmit: (name: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const styles = useStyles();
  const [name, setName] = useState(initial);
  const [saving, setSaving] = useState(false);
  const trimmed = name.trim();
  const save = async () => {
    if (!trimmed || trimmed === initial) return onClose();
    setSaving(true);
    try {
      await onSubmit(trimmed);
      onClose();
    } catch (err) {
      setSaving(false);
      alert("Couldn't rename", errorMessage(err));
    }
  };
  return (
    <Modal transparent visible animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close dialog">
        <Pressable style={styles.dialog} onPress={() => {}} accessibilityViewIsModal>
          <Text style={styles.title}>{title}</Text>
          <Field
            value={name}
            onChangeText={setName}
            autoFocus
            maxLength={maxLength}
            returnKeyType="done"
            onSubmitEditing={save}
            selectTextOnFocus
          />
          <View style={styles.actions}>
            <Button title="Cancel" variant="ghost" compact onPress={onClose} />
            <Button title="Save" variant="ghost" compact onPress={save} loading={saving} disabled={!trimmed} />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** Small "Active" / "Rental" style label. */
export function Tag({ label, tone = 'primary' }: { label: string; tone?: 'primary' | 'muted' }) {
  const c = useTheme();
  const styles = useStyles();
  return (
    <View style={[styles.tag, { backgroundColor: tone === 'primary' ? c.primaryContainer : c.surfaceContainerHighest }]}>
      <Text style={[styles.tagText, { color: tone === 'primary' ? c.onPrimaryContainer : c.onSurfaceVariant }]}>
        {label}
      </Text>
    </View>
  );
}

/** "in 3 days" / "in 5 hours" for a time in the future. */
export function timeLeft(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (!Number.isFinite(ms)) return '';
  if (ms <= 0) return 'expired';
  const hours = Math.round(ms / 3_600_000);
  if (hours < 1) return 'in under an hour';
  if (hours < 48) return `in ${hours} hour${hours === 1 ? '' : 's'}`;
  const days = Math.round(hours / 24);
  return `in ${days} days`;
}

const useStyles = makeStyles((c) => ({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  dialog: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: c.surfaceContainerHigh,
    borderRadius: radius.xl,
    padding: spacing.xl,
    gap: spacing.lg,
  },
  title: { color: c.onSurface, ...type.headlineSmall },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
  tag: { paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radius.sm },
  tagText: { ...type.labelSmall },
}));
