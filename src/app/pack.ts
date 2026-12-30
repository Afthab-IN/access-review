import { useMemo } from 'react';
import { buildEvidence, type EvidencePack } from '../domain/evidence';
import type { Campaign } from '../domain/types';
import { useStore } from './store';

/** The evidence pack for a campaign. A signed pack is pinned to its signing time so the digest stays reproducible. */
export function usePack(campaign: Campaign | undefined): EvidencePack | null {
  const { data, people, now } = useStore();
  return useMemo(() => {
    if (!campaign) return null;
    const accounts = new Map(data.accounts.map((a) => [a.id, a]));
    return buildEvidence(
      campaign,
      data.items.filter((i) => i.campaignId === campaign.id),
      data.tickets.filter((t) => t.campaignId === campaign.id),
      people,
      (id) => accounts.get(id)?.username ?? id.slice(id.indexOf(':') + 1),
      campaign.signoff?.at ?? now(),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaign, data.items, data.tickets, data.accounts, people]);
}
