import { useMemo } from 'react';
import { campaignProgress } from '../domain/progress';
import type { Campaign } from '../domain/types';
import { useStore } from './store';

/** The campaign the app focuses on: the newest active one, else the newest. */
export function useFocusCampaign(id?: string): Campaign | undefined {
  const { data } = useStore();
  if (id) return data.campaigns.find((c) => c.id === id);
  return data.campaigns.find((c) => c.status === 'active') ?? data.campaigns[0];
}

export function useProgress(campaign: Campaign | undefined) {
  const { data, today } = useStore();
  return useMemo(() => {
    if (!campaign) return null;
    return campaignProgress(
      campaign,
      data.items.filter((i) => i.campaignId === campaign.id),
      today,
    );
  }, [campaign, data.items, today]);
}

export const STATE_LABEL = {
  'not-started': 'Not started',
  'on-track': 'On track',
  'at-risk': 'Behind pace',
  overdue: 'Overdue',
  complete: 'All decided',
} as const;
