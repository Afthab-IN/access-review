import type { Account, AppId, Identity, ReviewItem } from './types';

export function person(id: string, first: string, last: string, p: Partial<Identity> = {}): Identity {
  return {
    id,
    firstName: first,
    lastName: last,
    email: `${first.toLowerCase()}.${last.toLowerCase()}@cedarlinehealth.example`,
    aliases: [],
    title: 'Front Desk Representative',
    department: 'Front Desk',
    location: 'Asheville NC',
    managerId: null,
    type: 'employee',
    status: 'active',
    startDate: '2023-01-01',
    endDate: null,
    transfer: null,
    ...p,
  };
}

export function account(appId: AppId, username: string, p: Partial<Account> = {}): Account {
  return {
    id: `${appId}:${username}`,
    appId,
    username,
    email: null,
    displayName: null,
    roles: ['User'],
    status: 'active',
    sourceType: null,
    createdAt: '2024-01-01',
    lastLogin: '2026-12-10',
    ...p,
  };
}

export function item(id: string, p: Partial<ReviewItem> = {}): ReviewItem {
  return {
    id,
    campaignId: 'C1',
    accountId: `m365:${id}`,
    appId: 'm365',
    identityId: `P-${id}`,
    subject: `Subject ${id}`,
    accountClass: 'human',
    roles: ['User'],
    flags: [],
    privileged: false,
    lastLogin: '2026-12-10',
    reviewerId: 'R1',
    assignment: 'manager',
    delegatedFromId: null,
    decision: null,
    ...p,
  };
}
