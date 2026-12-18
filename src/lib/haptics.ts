// Small taps of feedback. No-ops on web, and never throws (some Android
// phones have vibration turned off, which is fine).

import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

const enabled = Platform.OS === 'ios' || Platform.OS === 'android';

/** A message went out. */
export function tapSend() {
  if (enabled) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}

/** A long-press opened a menu. */
export function tapLongPress() {
  if (enabled) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
}

/** A toggle or small choice changed (pin, collapse). */
export function tapSelect() {
  if (enabled) void Haptics.selectionAsync().catch(() => undefined);
}
