/** ISO calendar date, YYYY-MM-DD. */
export type ISODate = string;
/** ISO timestamp, YYYY-MM-DDTHH:MM. */
export type ISOStamp = string;

export const DEPARTMENTS = [
  'Clinical',
  'Front Desk',
  'Billing & Revenue Cycle',
  'Care Coordination',
  'HR',
  'Finance',
  'IT',
  'Leadership',
] as const;
export type Department = (typeof DEPARTMENTS)[number];

/** One person from the HR roster (the source of truth for who works here). */
export interface Identity {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  /** Former or secondary addresses (a name change, a vendor address for a contractor). */
  aliases: string[];
  title: string;
  department: Department;
  location: string;
  managerId: string | null;
  type: 'employee' | 'contractor';
  status: 'active' | 'terminated';
  startDate: ISODate;
  /** Termination date for leavers, contract end date for contractors. */
  endDate: ISODate | null;
  transfer: { fromDepartment: Department; fromTitle: string; date: ISODate } | null;
}

export type AppId =
  'ehr' | 'm365' | 'mdm' | 'vpn' | 'pwm' | 'voip' | 'crm' | 'claims' | 'payroll' | 'ap' | 'files' | 'sso';

export interface AppDef {
  id: AppId;
  name: string;
  category: string;
  ownerId: string;
  roles: string[];
  privilegedRoles: string[];
  /** SCIM apps deprovision automatically from the directory; manual apps rely on a person. */
  provisioning: 'scim' | 'manual';
  /** How the app's account export identifies people. Drives how hard correlation is. */
  identifiesBy: 'email' | 'username' | 'display-name';
  usernamePrefix: string;
  ephi: boolean;
}

/** One login in one application, as exported from that application. */
export interface Account {
  id: string;
  appId: AppId;
  username: string;
  email: string | null;
  displayName: string | null;
  roles: string[];
  status: 'active' | 'disabled';
  /** What the source system itself says this account is, when it says anything. */
  sourceType: 'user' | 'shared' | 'service' | null;
  createdAt: ISODate;
  lastLogin: ISODate | null;
}

export type MatchMethod = 'email' | 'alias-email' | 'handle' | 'name' | 'manual' | 'none';
export type MatchBand = 'high' | 'medium' | 'low' | 'none';
export type AccountClass = 'human' | 'shared' | 'service' | 'external' | 'orphan';

export interface Candidate {
  identityId: string;
  score: number;
  signals: string[];
}

export interface Correlation {
  accountId: string;
  identityId: string | null;
  confidence: number;
  band: MatchBand;
  method: MatchMethod;
  accountClass: AccountClass;
  candidates: Candidate[];
  ambiguous: boolean;
  reasons: string[];
}

export type Severity = 'critical' | 'high' | 'medium' | 'low';

export type FlagCode =
  | 'terminated-active'
  | 'post-termination-login'
  | 'contract-ended'
  | 'orphaned'
  | 'external'
  | 'unowned'
  | 'sod-conflict'
  | 'transfer-creep'
  | 'out-of-role'
  | 'dormant'
  | 'privileged'
  | 'shared'
  | 'service'
  | 'weak-match';

export interface Flag {
  code: FlagCode;
  severity: Severity;
  detail: string;
}

export interface Entitlement {
  appId: AppId;
  role: string;
}

export interface SodRule {
  id: string;
  title: string;
  risk: string;
  left: Entitlement[];
  right: Entitlement[];
  severity: Severity;
}

export interface HeldEntitlement extends Entitlement {
  accountId: string;
}

export interface SodConflict {
  ruleId: string;
  identityId: string;
  left: HeldEntitlement[];
  right: HeldEntitlement[];
}

export type DecisionKind = 'certify' | 'revoke' | 'modify';

export interface Decision {
  kind: DecisionKind;
  /** For modify: the roles that are removed. Always a strict, non-empty subset of the item's roles. */
  removeRoles: string[];
  reason: string;
  decidedBy: string;
  decidedAt: ISOStamp;
  /** Certified despite a high-risk flag: listed as an exception in the evidence pack. */
  exception: boolean;
}

export type AssignmentRule = 'manager' | 'department-head' | 'app-owner' | 'escalation';

export interface ReviewItem {
  id: string;
  campaignId: string;
  accountId: string;
  appId: AppId;
  identityId: string | null;
  subject: string;
  accountClass: AccountClass;
  roles: string[];
  flags: Flag[];
  privileged: boolean;
  lastLogin: ISODate | null;
  reviewerId: string;
  assignment: AssignmentRule;
  delegatedFromId: string | null;
  decision: Decision | null;
}

export interface ReminderRecord {
  reviewerId: string;
  /** Days before the due date (0 = due today, -1 = overdue escalation). */
  offset: number;
  sentAt: ISOStamp;
  pending: number;
}

export interface Campaign {
  id: string;
  name: string;
  scopeAppIds: AppId[];
  scope: 'all' | 'privileged-and-flagged';
  ownerId: string;
  startDate: ISODate;
  dueDate: ISODate;
  reminderOffsets: number[];
  reminders: ReminderRecord[];
  status: 'active' | 'closed';
  launchedAt: ISOStamp;
  closedAt: ISOStamp | null;
  signoff: { by: string; at: ISOStamp; digest: string; statement: string } | null;
}

export type TicketStatus = 'open' | 'actioned' | 'verified' | 'failed';

export interface Ticket {
  id: string;
  seq: number;
  campaignId: string;
  itemId: string;
  accountId: string;
  appId: AppId;
  action: 'disable' | 'remove-roles';
  rolesToRemove: string[];
  status: TicketStatus;
  assigneeId: string;
  createdAt: ISOStamp;
  dueDate: ISODate;
  attempts: number;
  actionedAt: ISOStamp | null;
  actionedBy: string | null;
  verifiedAt: ISOStamp | null;
  importId: string | null;
  note: string | null;
}

export interface ImportRun {
  id: string;
  at: ISOStamp;
  checked: number;
  verified: number;
  failed: number;
  changedAccounts: number;
}

export interface ActivityEvent {
  seq: number;
  at: ISOStamp;
  actorId: string;
  campaignId: string | null;
  kind:
    | 'launch'
    | 'decision'
    | 'undo'
    | 'delegate'
    | 'reminder'
    | 'ticket'
    | 'actioned'
    | 'import'
    | 'verified'
    | 'failed'
    | 'link'
    | 'owner'
    | 'close';
  text: string;
}
