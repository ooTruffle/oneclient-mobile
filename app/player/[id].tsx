import * as Clipboard from 'expo-clipboard';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, Text, View } from 'react-native';
import { plus } from '@/api/plus';
import { bodyUrls } from '@/config';
import { alert } from '@/lib/dialog';
import { describeLocation, relativeTime } from '@/lib/format';
import { errorMessage } from '@/lib/http';
import { useAccount } from '@/state/auth';
import { nicknameOf, setNickname, usePlayerNames, useRealNames } from '@/state/players';
import { useSkinTexture } from '@/state/skins';
import { useSocial } from '@/state/social';
import { Button, Card, ErrorBanner, Field } from '@/ui/components';
import { makeStyles, radius, spacing, type, useTheme } from '@/ui/theme';

/** Full-body skin render, trying each image source in turn. */
function SkinBody({ uuid, height }: { uuid: string; height: number }) {
  const c = useTheme();
  const texture = useSkinTexture(uuid);
  const sources = texture === undefined ? [] : bodyUrls(uuid, 256, texture);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    setAttempt(0);
    setLoaded(false);
  }, [texture]);
  const uri = sources[attempt];
  return (
    <View style={{ height, width: height / 2, alignItems: 'center', justifyContent: 'center' }}>
      {uri && (
        <Image
          key={uri}
          source={{ uri }}
          onLoad={() => setLoaded(true)}
          onError={() => setAttempt((a) => (a + 1 < sources.length ? a + 1 : a))}
          resizeMode="contain"
          accessibilityLabel="Skin"
          style={{ position: 'absolute', width: height / 2, height }}
        />
      )}
      {!loaded && <ActivityIndicator color={c.primary} />}
    </View>
  );
}

export default function PlayerScreen() {
  const c = useTheme();
  const styles = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const player = String(id);
  const key = player.toLowerCase();
  const router = useRouter();
  const account = useAccount();
  const social = useSocial();
  const shown = usePlayerNames([player]);
  const real = useRealNames([player]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nick, setNick] = useState(nicknameOf(player) ?? '');
  const savedNick = nicknameOf(player) ?? '';

  const isMe = key === account.id.toLowerCase();
  const friend = social.friends.find((f) => f.player.toLowerCase() === key);
  const incoming = social.incoming.find((r) => r.player.toLowerCase() === key);
  const outgoing = social.outgoing.find((r) => r.player.toLowerCase() === key);
  const blocked = social.blocked.some((b) => b.player.toLowerCase() === key);
  const online = isMe ? social.connected && social.myStatus === 'online' : social.isOnline(player);
  const dm = social.groups.find((g) => g.kind === 'dm' && g.members.some((m) => m.toLowerCase() === key));

  const party = social.party;
  const inMyParty = party?.members.some((m) => m.player.toLowerCase() === key) ?? false;
  const amLeader = party?.leader.toLowerCase() === account.id.toLowerCase();
  const canInvite = !party || amLeader || party.settings?.invite_policy === 'members';
  const invited = social.partyOutgoing.some((i) => i.recipient.toLowerCase() === key);

  const run = async (name: string, action: () => Promise<unknown>, after?: () => Promise<unknown>) => {
    setBusy(name);
    setError(null);
    try {
      await action();
      await after?.();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };
  const roster = () => social.refreshRoster();

  // A ref, not state: two taps in the same frame must both see the first one.
  const opening = useRef(false);
  const message = () => {
    if (social.actAs) social.chatAs(null); // your own DMs, not the account you're chatting as
    if (dm && !social.actAs) {
      router.dismissTo(`/chat/${dm.id}`);
      return;
    }
    if (opening.current) return;
    opening.current = true;
    void run('dm', async () => {
      const group = await plus.openDirectMessage(player);
      social.upsertGroup(group);
      router.dismissTo(`/chat/${group.id}`);
    }).finally(() => {
      opening.current = false;
    });
  };

  const confirm = (title: string, body: string, label: string, action: () => void) =>
    alert(title, body, [
      { text: 'Cancel', style: 'cancel' },
      { text: label, style: 'destructive', onPress: action },
    ]);

  const status = isMe
    ? 'This is you'
    : blocked
      ? 'Blocked'
      : describeLocation(social.stateOf(player), online);
  const relation = friend
    ? `${friend.kind === 'best_friend' ? 'Best friend' : 'Friend'}${friend.since ? ` since ${new Date(friend.since).toLocaleDateString()}` : ''}`
    : incoming
      ? `Sent you a friend request ${relativeTime(incoming.created_at)}`
      : outgoing
        ? 'Friend request sent'
        : null;

  return (
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: shown(player) }} />
      <View style={styles.hero}>
        <SkinBody uuid={player} height={220} />
        <View style={{ alignItems: 'center', gap: 2 }}>
          <Text style={styles.name} selectable>
            {shown(player)}
          </Text>
          {!!savedNick && <Text style={styles.realName}>{real(player)}</Text>}
          <View style={styles.statusRow}>
            {!isMe && !blocked && <View style={[styles.dot, { backgroundColor: online ? c.online : c.offline }]} />}
            <Text style={styles.status}>{status}</Text>
          </View>
          {relation && <Text style={styles.relation}>{relation}</Text>}
        </View>
      </View>

      {error && <ErrorBanner message={error} />}

      {!isMe && (
        <View style={styles.actions}>
          {(friend || dm) && !blocked && (
            <Button title="Message" icon="chatbubble" onPress={message} loading={busy === 'dm'} style={styles.action} />
          )}
          {friend && !inMyParty && canInvite && (
            <Button
              title={invited ? 'Invited to party' : party ? 'Invite to party' : 'Start a party'}
              icon="game-controller"
              variant="secondary"
              disabled={invited}
              loading={busy === 'party'}
              onPress={() => run('party', () => plus.inviteToParty(player), () => social.refreshParty())}
              style={styles.action}
            />
          )}
          {!friend && !blocked && incoming && (
            <View style={styles.pair}>
              <Button
                title="Accept"
                icon="checkmark"
                loading={busy === 'accept'}
                onPress={() => run('accept', () => plus.acceptRequest(incoming.id), roster)}
                style={{ flex: 1 }}
              />
              <Button
                title="Decline"
                variant="secondary"
                loading={busy === 'decline'}
                onPress={() => run('decline', () => plus.declineRequest(incoming.id), roster)}
                style={{ flex: 1 }}
              />
            </View>
          )}
          {!friend && !blocked && !incoming && (
            <Button
              title={outgoing ? 'Cancel friend request' : 'Add friend'}
              icon={outgoing ? 'close' : 'person-add'}
              variant={outgoing ? 'secondary' : 'primary'}
              loading={busy === 'request'}
              onPress={() =>
                run('request', () => (outgoing ? plus.cancelRequest(outgoing.id) : plus.sendFriendRequest(player)), roster)
              }
              style={styles.action}
            />
          )}
        </View>
      )}

      {!isMe && (
        <Card style={styles.card}>
          <Text style={styles.cardTitle}>Nickname</Text>
          <Text style={styles.cardHint}>Only you see this, on this phone. It replaces their name in your chats and friends list.</Text>
          <View style={styles.nickRow}>
            <Field
              value={nick}
              onChangeText={setNick}
              placeholder={real(player)}
              maxLength={32}
              autoCorrect={false}
              returnKeyType="done"
              onSubmitEditing={() => setNickname(player, nick)}
              accessibilityLabel="Nickname"
              style={{ flex: 1 }}
            />
            <Button
              title="Save"
              compact
              disabled={nick.trim() === savedNick}
              onPress={() => setNickname(player, nick)}
            />
          </View>
          {!!savedNick && (
            <Button
              title="Remove nickname"
              variant="ghost"
              compact
              onPress={() => {
                setNick('');
                setNickname(player, '');
              }}
              style={{ alignSelf: 'flex-start' }}
            />
          )}
        </Card>
      )}

      <Card style={styles.card}>
        <Text style={styles.cardTitle}>Minecraft account</Text>
        <Text style={styles.mono} selectable>
          {real(player)}
          {'\n'}
          {player}
        </Text>
        <View style={styles.pair}>
          <Button
            title="Copy name"
            icon="copy-outline"
            variant="ghost"
            compact
            onPress={() => void Clipboard.setStringAsync(real(player))}
          />
          <Button title="Copy UUID" icon="copy-outline" variant="ghost" compact onPress={() => void Clipboard.setStringAsync(player)} />
        </View>
      </Card>

      {!isMe && (
        <View style={styles.danger}>
          {friend && (
            <Button
              title="Remove friend"
              variant="danger"
              loading={busy === 'remove'}
              onPress={() =>
                confirm('Remove friend?', `${shown(player)} will be removed from your friends.`, 'Remove', () =>
                  void run('remove', () => plus.removeFriend(player), roster),
                )
              }
            />
          )}
          {blocked ? (
            <Button
              title="Unblock"
              variant="secondary"
              loading={busy === 'block'}
              onPress={() => run('block', () => plus.unblock(player), roster)}
            />
          ) : (
            <Button
              title="Block"
              variant="danger"
              loading={busy === 'block'}
              onPress={() =>
                confirm('Block player?', `${shown(player)} won't be able to message you or send requests.`, 'Block', () =>
                  void run('block', () => plus.block(player), roster),
                )
              }
            />
          )}
        </View>
      )}
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  page: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xl * 2 },
  hero: { alignItems: 'center', gap: spacing.md },
  name: { color: c.onSurface, ...type.headlineSmall },
  realName: { color: c.onSurfaceVariant, ...type.bodyMedium },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: spacing.xs },
  dot: { width: 10, height: 10, borderRadius: 5 },
  status: { color: c.onSurfaceVariant, ...type.bodyMedium },
  relation: { color: c.primary, ...type.labelLarge, marginTop: spacing.xs },
  actions: { gap: spacing.sm },
  action: { alignSelf: 'stretch' },
  pair: { flexDirection: 'row', gap: spacing.sm },
  // The page already has side padding; line the cards up with the buttons.
  card: { gap: spacing.sm, padding: spacing.lg, borderRadius: radius.lg, marginHorizontal: 0 },
  cardTitle: { color: c.onSurface, ...type.titleSmall },
  cardHint: { color: c.onSurfaceVariant, ...type.bodySmall },
  nickRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  mono: { color: c.onSurfaceVariant, ...type.bodySmall, fontFamily: 'monospace' },
  danger: { gap: spacing.sm },
}));
