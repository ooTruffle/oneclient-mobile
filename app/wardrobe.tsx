import { useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { useWardrobe } from '@/state/wardrobe';
import { ErrorBanner, Segmented } from '@/ui/components';
import { spacing, useTheme } from '@/ui/theme';
import { CosmeticsTab } from '@/ui/wardrobe/CosmeticsTab';
import { OutfitsTab } from '@/ui/wardrobe/OutfitsTab';
import { useRunner } from '@/ui/wardrobe/common';
import { SkinsTab } from '@/ui/wardrobe/SkinsTab';

type Tab = 'outfits' | 'skins' | 'cosmetics';

export default function WardrobeScreen() {
  const c = useTheme();
  const w = useWardrobe();
  const runner = useRunner();
  const [tab, setTab] = useState<Tab>('outfits');

  return (
    <ScrollView
      contentContainerStyle={{ paddingBottom: spacing.xl * 2 }}
      refreshControl={
        <RefreshControl refreshing={w.loading} onRefresh={() => void w.reload()} colors={[c.primary]} tintColor={c.primary} />
      }
    >
      <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.sm }}>
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'outfits', label: 'Outfits' },
            { value: 'skins', label: 'Skins' },
            { value: 'cosmetics', label: 'Cosmetics' },
          ]}
        />
      </View>
      {!!w.error && <ErrorBanner message={w.error} onRetry={() => void w.reload()} />}
      {tab === 'outfits' && <OutfitsTab w={w} runner={runner} />}
      {tab === 'skins' && <SkinsTab w={w} runner={runner} />}
      {tab === 'cosmetics' && <CosmeticsTab w={w} runner={runner} />}
    </ScrollView>
  );
}
