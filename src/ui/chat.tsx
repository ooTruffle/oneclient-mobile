import { Ionicons } from '@expo/vector-icons';
import * as Linking from 'expo-linking';
import { useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactElement, type ReactNode, type Ref } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  Text,
  ScrollView,
  TextInput,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
// React Native's own KeyboardAvoidingView doesn't move content on Android with
// edge-to-edge (Expo's default), which left the message box under the keyboard.
import { KeyboardAvoidingView, useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import { MAX_MESSAGE_LENGTH } from '@/config';
import { isJumboEmoji, renderEmoji, searchEmoji, shortcodeAtCursor } from '@/lib/emoji';
import { clockTime, dayKey, dayLabel } from '@/lib/format';
import { tapSend } from '@/lib/haptics';
import { hasRichText, parseRichText } from '@/lib/richText';
import { Avatar, ripple } from './components';
import { makeStyles, radius, readableOn, spacing, type, useTheme, withAlpha } from './theme';

export interface ChatMessage {
  id: number;
  sender: string;
  content: string;
  sent_at: string;
  edited_at?: string | null;
  inviteStatus?: string | null;
  /** Only on our own messages that the server hasn't confirmed yet. */
  status?: 'sending' | 'failed';
}

/** Scrolled further than this from the newest message shows the "jump to latest" button. */
const AWAY_OFFSET = 600;

export interface MessageListHandle {
  /** Scrolls to a loaded message and briefly highlights it. */
  jumpTo: (id: number) => void;
  scrollToLatest: () => void;
}

/** Newest-first list rendered inverted, so it sticks to the bottom like a chat. */
export function MessageList({
  ref,
  messages,
  me,
  name,
  showSenders,
  onPress,
  onLongPress,
  onPressAvatar,
  onLoadOlder,
  loadingOlder,
  empty,
}: {
  ref?: Ref<MessageListHandle>;
  messages: ChatMessage[];
  me: string;
  name: (id: string) => string;
  showSenders: boolean;
  onPress?: (message: ChatMessage) => void;
  onLongPress?: (message: ChatMessage) => void;
  onPressAvatar?: (player: string) => void;
  onLoadOlder?: () => void;
  loadingOlder?: boolean;
  empty?: ReactElement;
}) {
  const c = useTheme();
  const styles = useStyles();
  const list = useRef<FlatList<ChatMessage>>(null);
  const [highlight, setHighlight] = useState<number | null>(null);
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(highlightTimer.current), []);

  // "Jump to latest": shown once scrolled up, with a count of what arrived since.
  const [away, setAway] = useState(false);
  const [newestSeen, setNewestSeen] = useState<number | null>(null);
  const newestId = messages.find((m) => !m.status)?.id ?? 0;
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const nowAway = e.nativeEvent.contentOffset.y > AWAY_OFFSET;
    if (nowAway === away) return;
    setAway(nowAway);
    setNewestSeen(nowAway ? newestId : null);
  };
  const unseen =
    away && newestSeen !== null
      ? messages.filter((m) => !m.status && m.id > newestSeen && m.sender.toLowerCase() !== me.toLowerCase()).length
      : 0;

  const scrollToLatest = () => list.current?.scrollToOffset({ offset: 0, animated: true });

  useImperativeHandle(
    ref,
    () => ({
      jumpTo: (id) => {
        const index = messages.findIndex((m) => m.id === id);
        if (index < 0) return;
        list.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true });
        setHighlight(id);
        clearTimeout(highlightTimer.current);
        highlightTimer.current = setTimeout(() => setHighlight(null), 2000);
      },
      scrollToLatest,
    }),
    [messages],
  );

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        ref={list}
        inverted
        data={messages}
        keyExtractor={(m) => String(m.id)}
        contentContainerStyle={{ paddingHorizontal: spacing.md, paddingVertical: spacing.sm }}
        onEndReached={onLoadOlder}
        onEndReachedThreshold={0.3}
        onScroll={onScroll}
        scrollEventThrottle={100}
        // Rows have different heights, so a far jump needs a rough scroll first, then a precise one.
        onScrollToIndexFailed={(info) => {
          list.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: false });
          setTimeout(() => list.current?.scrollToIndex({ index: info.index, viewPosition: 0.5, animated: true }), 100);
        }}
        ListFooterComponent={loadingOlder ? <ActivityIndicator style={{ margin: spacing.md }} color={c.primary} /> : null}
        // The list applies its own inversion transform to the empty view (scale -1 on
        // Android, scaleY -1 elsewhere), so it must not be counter-flipped here.
        ListEmptyComponent={empty ?? null}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        renderItem={({ item, index }) => {
          const mine = item.sender.toLowerCase() === me.toLowerCase();
          // In an inverted list the "previous" (older) message is index + 1.
          const older = messages[index + 1];
          const newDay = !older || dayKey(older.sent_at) !== dayKey(item.sent_at);
          const firstOfRun = newDay || older.sender !== item.sender;
          return (
            <View>
              {newDay && <DayDivider iso={item.sent_at} />}
              <MessageBubble
                message={item}
                mine={mine}
                senderName={showSenders && !mine && firstOfRun ? name(item.sender) : undefined}
                showAvatar={!mine && firstOfRun}
                highlighted={highlight === item.id}
                onPress={onPress ? () => onPress(item) : undefined}
                onLongPress={onLongPress ? () => onLongPress(item) : undefined}
                onPressAvatar={onPressAvatar ? () => onPressAvatar(item.sender) : undefined}
              />
            </View>
          );
        }}
      />
      {away && (
        <Pressable
          onPress={scrollToLatest}
          accessibilityRole="button"
          accessibilityLabel={unseen ? `Jump to latest, ${unseen} new` : 'Jump to latest'}
          android_ripple={ripple(c.onSecondaryContainer)}
          style={styles.jump}
        >
          {unseen > 0 && <Text style={styles.jumpText}>{unseen > 99 ? '99+' : unseen} new</Text>}
          <Ionicons name="arrow-down" size={20} color={c.onSecondaryContainer} />
        </Pressable>
      )}
    </View>
  );
}

function DayDivider({ iso }: { iso: string }) {
  const styles = useStyles();
  const label = dayLabel(iso);
  if (!label) return null;
  return (
    <View style={styles.day} accessibilityRole="header">
      <View style={styles.dayLine} />
      <Text style={styles.dayText}>{label}</Text>
      <View style={styles.dayLine} />
    </View>
  );
}

/** Message text with links, § colours and simple markdown. */
function MessageText({
  text,
  style,
  mine,
  failed,
  onLongPress,
}: {
  text: string;
  style: StyleProp<TextStyle>;
  mine: boolean;
  failed: boolean;
  onLongPress?: () => void;
}) {
  const c = useTheme();
  const spans = useMemo(() => (hasRichText(text) ? parseRichText(text) : null), [text]);
  if (!spans) return <Text style={style}>{text}</Text>;
  // § colours are made for the game's background; keep them readable on the bubble.
  const [bubble, ink] = failed
    ? [c.errorContainer, c.onErrorContainer]
    : mine
      ? [c.primary, c.onPrimary]
      : [c.surfaceContainerHigh, c.onSurface];
  return (
    <Text style={style}>
      {spans.map((s, i) => (
        <Text
          key={i}
          onPress={s.url ? () => void Linking.openURL(s.url!).catch(() => undefined) : undefined}
          onLongPress={s.url ? onLongPress : undefined}
          accessibilityRole={s.url ? 'link' : undefined}
          style={[
            s.bold && { fontWeight: '700' },
            s.italic && { fontStyle: 'italic' },
            (s.underline || s.url) && s.strike
              ? { textDecorationLine: 'underline line-through' }
              : s.underline || s.url
                ? { textDecorationLine: 'underline' }
                : s.strike
                  ? { textDecorationLine: 'line-through' }
                  : null,
            s.code && {
              fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }),
              backgroundColor: withAlpha(mine ? c.onPrimary : c.onSurface, 0.12),
            },
            s.color ? { color: readableOn(s.color, bubble, ink) } : null,
            s.url && !s.color ? { color: mine ? c.onPrimary : c.primary } : null,
          ]}
        >
          {s.text}
        </Text>
      ))}
    </Text>
  );
}

function MessageBubble({
  message,
  mine,
  senderName,
  showAvatar,
  highlighted,
  onPress,
  onLongPress,
  onPressAvatar,
}: {
  message: ChatMessage;
  mine: boolean;
  senderName?: string;
  showAvatar: boolean;
  highlighted?: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
  onPressAvatar?: () => void;
}) {
  const c = useTheme();
  const styles = useStyles();
  const isInvite = message.inviteStatus != null;
  const failed = message.status === 'failed';
  const shown = renderEmoji(message.content);
  return (
    <View style={[styles.line, mine ? styles.lineMine : styles.lineTheirs, showAvatar && { marginTop: spacing.sm }]}>
      {!mine && (
        <View style={{ width: 28 }}>
          {showAvatar && (
            <Pressable
              onPress={onPressAvatar}
              disabled={!onPressAvatar}
              accessibilityRole="button"
              accessibilityLabel={senderName ? `${senderName}'s profile` : 'Profile'}
              hitSlop={6}
            >
              <Avatar uuid={message.sender} size={28} />
            </Pressable>
          )}
        </View>
      )}
      <Pressable
        onPress={onPress}
        onLongPress={onLongPress}
        style={[
          styles.bubble,
          mine ? styles.bubbleMine : styles.bubbleTheirs,
          message.status === 'sending' && { opacity: 0.6 },
          failed && styles.bubbleFailed,
          highlighted && styles.bubbleHighlighted,
        ]}
      >
        {senderName && <Text style={styles.sender}>{senderName}</Text>}
        {isInvite ? (
          <View style={styles.invite}>
            <Ionicons name="game-controller" size={16} color={mine ? c.onPrimary : c.primary} />
            <Text style={[styles.text, mine && styles.textMine]}>
              World invite · {message.inviteStatus}
              {'\n'}
              <Text style={styles.inviteHint}>Join from OneClient on your computer.</Text>
            </Text>
          </View>
        ) : (
          <MessageText
            text={shown}
            mine={mine}
            failed={failed}
            onLongPress={onLongPress}
            style={[
              styles.text,
              mine && styles.textMine,
              failed && { color: c.onErrorContainer },
              isJumboEmoji(shown) && styles.jumbo,
            ]}
          />
        )}
        {failed ? (
          <View style={styles.metaRow}>
            <Ionicons name="alert-circle" size={13} color={c.onErrorContainer} />
            <Text style={[styles.meta, styles.metaFailed]}>Not sent · tap to retry</Text>
          </View>
        ) : message.status === 'sending' ? (
          <View style={styles.metaRow}>
            <Ionicons name="time-outline" size={12} color={withAlpha(c.onPrimary, 0.7)} />
            <Text style={[styles.meta, styles.metaMine, { marginTop: 0 }]}>Sending</Text>
          </View>
        ) : (
          <Text style={[styles.meta, mine && styles.metaMine]}>
            {clockTime(message.sent_at)}
            {message.edited_at ? ' · edited' : ''}
          </Text>
        )}
      </Pressable>
    </View>
  );
}

/**
 * A small system line inside the conversation, e.g. "No messages yet". Used as the
 * list's empty view, so it disappears by itself once the first message lands.
 */
export function ChatNotice({ text, style }: { text: string; style?: StyleProp<ViewStyle> }) {
  const styles = useStyles();
  return (
    <View style={[styles.notice, style]}>
      <Text style={styles.noticeText}>{text}</Text>
    </View>
  );
}

export function Composer({
  onSend,
  placeholder = 'Message',
  editing,
  onCancelEdit,
  initialText = '',
}: {
  onSend: (text: string) => Promise<void>;
  placeholder?: string;
  editing?: boolean;
  onCancelEdit?: () => void;
  initialText?: string;
}) {
  const insets = useSafeAreaInsets();
  const c = useTheme();
  const styles = useStyles();
  const [text, setText] = useState(initialText);
  const [sending, setSending] = useState(false);
  const trimmed = text.trim();
  // Cursor position, for shortcode autocomplete.
  const [cursor, setCursor] = useState(initialText.length);
  const input = useRef<TextInput>(null);
  // Set once after picking a suggestion, to put the cursor after the emoji.
  const [forcedSelection, setForcedSelection] = useState<{ start: number; end: number } | undefined>();
  const typing = shortcodeAtCursor(text, cursor);
  const suggestions = useMemo(() => (typing ? searchEmoji(typing.query) : []), [typing?.query]);

  const pick = (emoji: string) => {
    if (!typing) return;
    const before = text.slice(0, typing.start);
    const after = text.slice(cursor);
    const insert = after.startsWith(' ') ? emoji : `${emoji} `;
    const next = before + insert + after;
    const at = before.length + insert.length;
    setText(next);
    setCursor(at);
    setForcedSelection({ start: at, end: at });
    input.current?.focus(); // keep typing straight away
  };

  const send = async () => {
    if (!trimmed || sending) return;
    setSending(true);
    try {
      await onSend(trimmed);
      tapSend();
      setText('');
      setCursor(0);
    } catch {
      // The screen surfaces the error; keep the draft so it can be retried.
    } finally {
      setSending(false);
    }
  };

  return (
    <View style={[styles.composerWrap, { paddingBottom: Math.max(insets.bottom, spacing.sm) }]}>
      {editing && (
        <View style={styles.editing}>
          <Ionicons name="create-outline" size={18} color={c.primary} />
          <Text style={styles.editingText}>Editing message</Text>
          <Pressable onPress={onCancelEdit} hitSlop={8} accessibilityLabel="Cancel edit">
            <Ionicons name="close" size={20} color={c.onSurfaceVariant} />
          </Pressable>
        </View>
      )}
      {suggestions.length > 0 && (
        <ScrollView
          horizontal
          keyboardShouldPersistTaps="always"
          showsHorizontalScrollIndicator={false}
          style={styles.suggestions}
          contentContainerStyle={styles.suggestionsContent}
          accessibilityLabel="Emoji suggestions"
        >
          {suggestions.map((s) => (
            <Pressable
              key={s.name}
              onPress={() => pick(s.emoji)}
              accessibilityRole="button"
              accessibilityLabel={`Insert ${s.name.replace(/_/g, ' ')}`}
              android_ripple={ripple(c.onSurface)}
              style={({ pressed }) => [
                styles.suggestion,
                pressed && Platform.OS !== 'android' && { backgroundColor: withAlpha(c.onSurface, 0.08) },
              ]}
            >
              <Text style={styles.suggestionEmoji}>{s.emoji}</Text>
              <Text style={styles.suggestionName} numberOfLines={1}>
                :{s.name}:
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
      <View style={styles.composer}>
        <TextInput
          ref={input}
          value={text}
          onChangeText={(next) => {
            // Typing at the end keeps the cursor at the end. Some platforms (web)
            // don't report selection changes while typing; elsewhere the
            // selection event right after corrects this for edits mid-text.
            setCursor((at) => (at >= text.length ? next.length : at));
            setText(next);
          }}
          onSelectionChange={(e) => {
            setCursor(e.nativeEvent.selection.end);
            if (forcedSelection) setForcedSelection(undefined);
          }}
          selection={forcedSelection}
          placeholder={placeholder}
          placeholderTextColor={c.onSurfaceVariant}
          selectionColor={c.primary}
          cursorColor={c.primary}
          multiline
          maxLength={MAX_MESSAGE_LENGTH}
          style={styles.input}
        />
        <Pressable
          accessibilityLabel={editing ? 'Save edit' : 'Send'}
          onPress={send}
          disabled={!trimmed || sending}
          style={[
            styles.send,
            !trimmed && !sending && { backgroundColor: withAlpha(c.onSurface, 0.12) },
          ]}
        >
          {sending ? (
            <ActivityIndicator color={c.onPrimary} size="small" />
          ) : (
            <Ionicons
              name={editing ? 'checkmark' : 'send'}
              size={20}
              color={trimmed ? c.onPrimary : withAlpha(c.onSurface, 0.38)}
            />
          )}
        </Pressable>
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  line: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm, marginTop: 2 },
  lineMine: { justifyContent: 'flex-end' },
  lineTheirs: { justifyContent: 'flex-start' },
  bubble: { maxWidth: '78%', paddingHorizontal: spacing.md + 2, paddingVertical: spacing.sm, borderRadius: 20 },
  bubbleMine: { backgroundColor: c.primary, borderBottomRightRadius: radius.xs },
  bubbleTheirs: { backgroundColor: c.surfaceContainerHigh, borderBottomLeftRadius: radius.xs },
  bubbleFailed: { backgroundColor: c.errorContainer },
  bubbleHighlighted: { borderWidth: 2, borderColor: c.tertiary },
  day: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginVertical: spacing.md },
  dayLine: { flex: 1, height: 1, backgroundColor: c.outlineVariant },
  dayText: { color: c.onSurfaceVariant, ...type.labelMedium },
  jump: {
    position: 'absolute',
    right: spacing.lg,
    bottom: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 44,
    height: 44,
    paddingHorizontal: spacing.md,
    borderRadius: 22,
    justifyContent: 'center',
    backgroundColor: c.secondaryContainer,
    overflow: 'hidden',
    elevation: 3,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
  jumpText: { color: c.onSecondaryContainer, ...type.labelLarge },
  sender: { ...type.labelMedium, color: c.primary, marginBottom: 2 },
  text: { color: c.onSurface, ...type.bodyLarge, letterSpacing: 0.15, lineHeight: 22 },
  textMine: { color: c.onPrimary },
  jumbo: { fontSize: 36, lineHeight: 44 },
  meta: { color: c.onSurfaceVariant, ...type.labelSmall, fontWeight: '400', marginTop: 2, alignSelf: 'flex-end' },
  metaMine: { color: withAlpha(c.onPrimary, 0.7) },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-end', marginTop: 2 },
  metaFailed: { color: c.onErrorContainer, fontWeight: '500', marginTop: 0 },
  notice: {
    alignSelf: 'center',
    backgroundColor: c.surfaceContainerHigh,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    marginVertical: spacing.md,
  },
  noticeText: { color: c.onSurfaceVariant, ...type.bodySmall, textAlign: 'center' },
  invite: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  inviteHint: { ...type.bodySmall, opacity: 0.8 },
  composerWrap: {
    backgroundColor: c.surfaceContainer,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  editing: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingBottom: spacing.sm, paddingHorizontal: spacing.xs },
  editingText: { color: c.onSurfaceVariant, ...type.labelLarge, flex: 1 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  // Shortcode autocomplete: a row of M3 suggestion chips above the input.
  suggestions: { marginHorizontal: -spacing.md, marginBottom: spacing.sm, flexGrow: 0 },
  suggestionsContent: { paddingHorizontal: spacing.md, gap: spacing.sm },
  suggestion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: c.outlineVariant,
    backgroundColor: c.surfaceContainerLow,
    overflow: 'hidden',
    maxWidth: 220,
  },
  suggestionEmoji: { fontSize: 20, lineHeight: 24 },
  suggestionName: { color: c.onSurfaceVariant, ...type.labelLarge, flexShrink: 1 },
  input: {
    flex: 1,
    maxHeight: 120,
    minHeight: 48,
    backgroundColor: c.surfaceContainerHighest,
    borderRadius: 24,
    paddingHorizontal: spacing.lg + 4,
    paddingTop: 13,
    paddingBottom: 13,
    color: c.onSurface,
    ...type.bodyLarge,
    lineHeight: undefined,
  },
  send: {
    width: 48,
    height: 48,
    borderRadius: radius.lg,
    backgroundColor: c.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));

/**
 * Keeps the message box just above the keyboard.
 *
 * Android: the chat screen always reaches the bottom of the screen (no tab
 * bar), so the space to leave is simply the keyboard's height. The library's
 * KeyboardAvoidingView works it out from the screen's measured position plus
 * the header offset instead, which comes out far too big with edge-to-edge
 * and left a big gap above the keyboard. iOS keeps the KeyboardAvoidingView.
 */
export function ChatKeyboardView({
  style,
  headerHeight,
  children,
}: {
  style: StyleProp<ViewStyle>;
  headerHeight: number;
  children: ReactNode;
}) {
  if (Platform.OS === 'android') return <AndroidKeyboardView style={style}>{children}</AndroidKeyboardView>;
  return (
    <KeyboardAvoidingView style={style} behavior="padding" keyboardVerticalOffset={headerHeight}>
      {children}
    </KeyboardAvoidingView>
  );
}

function AndroidKeyboardView({ style, children }: { style: StyleProp<ViewStyle>; children: ReactNode }) {
  const keyboard = useReanimatedKeyboardAnimation();
  const insets = useSafeAreaInsets();
  const bottom = insets.bottom;
  // `height` runs from 0 to minus the keyboard's height. The keyboard also
  // covers the navigation bar, which the composer already pads for, so swap
  // that padding for a small gap while it's open.
  const lift = useAnimatedStyle(
    () => ({
      paddingBottom: Math.max(0, -keyboard.height.value + keyboard.progress.value * (spacing.sm - bottom)),
    }),
    [bottom],
  );
  return <Animated.View style={[style, lift]}>{children}</Animated.View>;
}
