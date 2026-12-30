import Dexie, { type Table } from 'dexie';
import type {
  Account,
  ActivityEvent,
  Campaign,
  Identity,
  ImportRun,
  ReviewItem,
  Ticket,
} from '../domain/types';

export interface MetaRow {
  key: string;
  value: string;
}
export interface LinkRow {
  accountId: string;
  identityId: string | null;
}
export interface OwnerRow {
  accountId: string;
  ownerId: string;
}

/** IndexedDB schema. Everything stays in this browser profile; nothing is sent to a server. */
export class AccessReviewDB extends Dexie {
  meta!: Table<MetaRow, string>;
  identities!: Table<Identity, string>;
  accounts!: Table<Account, string>;
  links!: Table<LinkRow, string>;
  owners!: Table<OwnerRow, string>;
  campaigns!: Table<Campaign, string>;
  items!: Table<ReviewItem, string>;
  tickets!: Table<Ticket, string>;
  imports!: Table<ImportRun, string>;
  events!: Table<ActivityEvent, number>;

  constructor(name = 'access-review') {
    super(name);
    this.version(1).stores({
      meta: 'key',
      identities: 'id',
      accounts: 'id, appId',
      links: 'accountId',
      owners: 'accountId',
      campaigns: 'id',
      items: 'id, campaignId, reviewerId',
      tickets: 'id, campaignId, itemId',
      imports: 'id',
      events: 'seq, campaignId',
    });
  }
}

export const ALL_TABLES = [
  'meta',
  'identities',
  'accounts',
  'links',
  'owners',
  'campaigns',
  'items',
  'tickets',
  'imports',
  'events',
] as const;
