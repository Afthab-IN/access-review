import type { AppDef, AppId, Department, FlagCode, Severity, SodRule } from './types';

export const ORG_DOMAIN = 'cedarlinehealth.example';

/** Fixed people the catalog refers to (app owners, department heads, escalation). */
export const CAST = {
  ceo: 'E1001',
  cmo: 'E1002',
  coo: 'E1003',
  cfo: 'E1004',
  compliance: 'E1005',
  itDirector: 'E1010',
  sysadmin: 'E1011',
  itSupport: 'E1012',
  hrDirector: 'E1020',
  revenueManager: 'E1040',
  careManager: 'E1050',
  frontDeskManager: 'E1060',
} as const;

export const APPS: AppDef[] = [
  {
    id: 'ehr',
    name: 'ChartWell EHR',
    category: 'Electronic health record',
    ownerId: CAST.coo,
    roles: [
      'Physician',
      'Nurse',
      'Medical Assistant',
      'Scheduler',
      'Billing Coder',
      'Care Coordinator',
      'Read Only',
      'Audit Reviewer',
      'EHR Administrator',
      'Interface',
    ],
    privilegedRoles: ['EHR Administrator', 'Audit Reviewer', 'Interface'],
    provisioning: 'manual',
    identifiesBy: 'username',
    usernamePrefix: '',
    ephi: true,
  },
  {
    id: 'm365',
    name: 'Microsoft 365',
    category: 'Email and productivity',
    ownerId: CAST.itDirector,
    roles: ['User', 'Shared Mailbox', 'Exchange Administrator', 'Global Administrator'],
    privilegedRoles: ['Exchange Administrator', 'Global Administrator'],
    provisioning: 'scim',
    identifiesBy: 'email',
    usernamePrefix: '',
    ephi: true,
  },
  {
    id: 'mdm',
    name: 'Fleetline MDM',
    category: 'Device management',
    ownerId: CAST.sysadmin,
    roles: ['Help Desk', 'Device Admin', 'Super Admin'],
    privilegedRoles: ['Device Admin', 'Super Admin'],
    provisioning: 'scim',
    identifiesBy: 'email',
    usernamePrefix: '',
    ephi: false,
  },
  {
    id: 'vpn',
    name: 'Meshgate VPN',
    category: 'Remote access mesh',
    ownerId: CAST.sysadmin,
    roles: ['Member', 'Network Admin'],
    privilegedRoles: ['Network Admin'],
    provisioning: 'scim',
    identifiesBy: 'email',
    usernamePrefix: '',
    ephi: false,
  },
  {
    id: 'pwm',
    name: 'Keyward Vault',
    category: 'Password manager',
    ownerId: CAST.itDirector,
    roles: ['Member', 'Vault Admin'],
    privilegedRoles: ['Vault Admin'],
    provisioning: 'scim',
    identifiesBy: 'email',
    usernamePrefix: '',
    ephi: false,
  },
  {
    id: 'voip',
    name: 'Ringcrest Voice',
    category: 'Phone system',
    ownerId: CAST.itSupport,
    roles: ['Extension', 'Supervisor', 'Phone Admin'],
    privilegedRoles: ['Phone Admin'],
    provisioning: 'manual',
    identifiesBy: 'display-name',
    usernamePrefix: 'x',
    ephi: false,
  },
  {
    id: 'crm',
    name: 'Harborline CRM',
    category: 'Patient outreach CRM',
    ownerId: CAST.careManager,
    roles: ['Agent', 'Coordinator', 'Manager', 'CRM Admin'],
    privilegedRoles: ['CRM Admin'],
    provisioning: 'scim',
    identifiesBy: 'email',
    usernamePrefix: '',
    ephi: true,
  },
  {
    id: 'claims',
    name: 'Northgate Claims Exchange',
    category: 'Billing clearinghouse',
    ownerId: CAST.revenueManager,
    roles: ['Claims Specialist', 'Write-off Approver', 'Clearinghouse Admin'],
    privilegedRoles: ['Clearinghouse Admin'],
    provisioning: 'manual',
    identifiesBy: 'username',
    usernamePrefix: 'nce_',
    ephi: true,
  },
  {
    id: 'payroll',
    name: 'Ledgerly Payroll',
    category: 'Payroll',
    ownerId: CAST.hrDirector,
    roles: ['Payroll Clerk', 'Payroll Approver', 'Payroll Admin'],
    privilegedRoles: ['Payroll Admin'],
    provisioning: 'manual',
    identifiesBy: 'email',
    usernamePrefix: '',
    ephi: false,
  },
  {
    id: 'ap',
    name: 'Brightwater AP',
    category: 'Accounts payable',
    ownerId: CAST.cfo,
    roles: ['AP Clerk', 'Vendor Maintainer', 'Payment Approver', 'AP Admin'],
    privilegedRoles: ['AP Admin'],
    provisioning: 'manual',
    identifiesBy: 'email',
    usernamePrefix: '',
    ephi: false,
  },
  {
    id: 'files',
    name: 'Cedarvault Files',
    category: 'File storage',
    ownerId: CAST.itDirector,
    roles: ['Member', 'Site Owner', 'Files Admin'],
    privilegedRoles: ['Files Admin'],
    provisioning: 'scim',
    identifiesBy: 'email',
    usernamePrefix: '',
    ephi: true,
  },
  {
    id: 'sso',
    name: 'Signet SSO Console',
    category: 'Identity provider admin',
    ownerId: CAST.itDirector,
    roles: ['Help Desk', 'Super Admin'],
    privilegedRoles: ['Help Desk', 'Super Admin'],
    provisioning: 'manual',
    identifiesBy: 'email',
    usernamePrefix: '',
    ephi: false,
  },
];

export const APP_BY_ID: Record<AppId, AppDef> = Object.fromEntries(APPS.map((a) => [a.id, a])) as Record<
  AppId,
  AppDef
>;

export const DEPARTMENT_HEADS: Record<Department, string> = {
  Clinical: CAST.cmo,
  'Front Desk': CAST.frontDeskManager,
  'Billing & Revenue Cycle': CAST.revenueManager,
  'Care Coordination': CAST.careManager,
  HR: CAST.hrDirector,
  Finance: CAST.cfo,
  IT: CAST.itDirector,
  Leadership: CAST.ceo,
};

/** Who reviews when the app owner is the subject of the item, in order. */
export const ESCALATION_CHAIN = [CAST.compliance, CAST.ceo];

const ALL_ROLES = Object.fromEntries(APPS.map((a) => [a.id, a.roles])) as Record<AppId, string[]>;

/**
 * Role baseline: the entitlements each department is expected to hold. Anything outside it is
 * "out of role". The baseline is deliberately permissive inside a department; segregation of
 * duties rules catch toxic combinations that a baseline allows.
 */
export const BASELINE: Record<Department, Partial<Record<AppId, string[]>>> = {
  Clinical: {
    ehr: ['Physician', 'Nurse', 'Medical Assistant', 'Read Only'],
    m365: ['User'],
    vpn: ['Member'],
  },
  'Front Desk': {
    ehr: ['Scheduler'],
    m365: ['User'],
    voip: ['Extension', 'Supervisor'],
    crm: ['Agent'],
    pwm: ['Member'],
    files: ['Member'],
  },
  'Billing & Revenue Cycle': {
    ehr: ['Billing Coder', 'Read Only'],
    m365: ['User'],
    vpn: ['Member'],
    pwm: ['Member'],
    voip: ['Extension', 'Supervisor'],
    claims: ['Claims Specialist', 'Write-off Approver'],
    files: ['Member', 'Site Owner'],
  },
  'Care Coordination': {
    ehr: ['Care Coordinator', 'Read Only'],
    m365: ['User'],
    vpn: ['Member'],
    pwm: ['Member'],
    voip: ['Extension', 'Supervisor'],
    crm: ['Coordinator', 'Manager'],
    files: ['Member', 'Site Owner'],
  },
  HR: {
    m365: ['User'],
    vpn: ['Member'],
    pwm: ['Member'],
    voip: ['Extension'],
    payroll: ['Payroll Clerk', 'Payroll Approver', 'Payroll Admin'],
    files: ['Member', 'Site Owner'],
  },
  Finance: {
    m365: ['User'],
    vpn: ['Member'],
    pwm: ['Member'],
    voip: ['Extension'],
    ap: ['AP Clerk', 'Vendor Maintainer', 'Payment Approver', 'AP Admin'],
    payroll: ['Payroll Approver'],
    files: ['Member', 'Site Owner'],
  },
  IT: { ...ALL_ROLES },
  Leadership: {
    ehr: ['Physician', 'Read Only', 'Audit Reviewer'],
    m365: ['User'],
    vpn: ['Member'],
    pwm: ['Member'],
    voip: ['Extension'],
    crm: ['Manager'],
    ap: ['Payment Approver'],
    payroll: ['Payroll Approver'],
    files: ['Member', 'Site Owner'],
  },
};

export const SOD_RULES: SodRule[] = [
  {
    id: 'SOD-01',
    title: 'Create vendors and approve payments',
    risk: 'One person could add a fictitious vendor and pay it.',
    left: [{ appId: 'ap', role: 'Vendor Maintainer' }],
    right: [
      { appId: 'ap', role: 'Payment Approver' },
      { appId: 'ap', role: 'AP Admin' },
    ],
    severity: 'high',
  },
  {
    id: 'SOD-02',
    title: 'Edit payroll and approve the payroll run',
    risk: 'One person could change pay rates or add a ghost employee and approve the run.',
    left: [{ appId: 'payroll', role: 'Payroll Clerk' }],
    right: [
      { appId: 'payroll', role: 'Payroll Approver' },
      { appId: 'payroll', role: 'Payroll Admin' },
    ],
    severity: 'high',
  },
  {
    id: 'SOD-03',
    title: 'Submit claims and approve write-offs',
    risk: 'One person could write off balances they billed, hiding errors or diversion.',
    left: [{ appId: 'claims', role: 'Claims Specialist' }],
    right: [{ appId: 'claims', role: 'Write-off Approver' }],
    severity: 'medium',
  },
  {
    id: 'SOD-04',
    title: 'Administer the EHR and review its audit log',
    risk: 'An administrator reviewing their own audit trail can hide inappropriate access to ePHI.',
    left: [{ appId: 'ehr', role: 'EHR Administrator' }],
    right: [{ appId: 'ehr', role: 'Audit Reviewer' }],
    severity: 'high',
  },
  {
    id: 'SOD-05',
    title: 'Maintain vendors and run payroll',
    risk: 'Control over both payment channels lets one person route money without a second check.',
    left: [{ appId: 'ap', role: 'Vendor Maintainer' }],
    right: [{ appId: 'payroll', role: 'Payroll Admin' }],
    severity: 'medium',
  },
];

export interface FlagInfo {
  title: string;
  severity: Severity;
  why: string;
  controls: string;
}

export const FLAG_INFO: Record<FlagCode, FlagInfo> = {
  'terminated-active': {
    title: 'Leaver still active',
    severity: 'critical',
    why: 'HR shows this person has left, but the account can still sign in.',
    controls: 'HIPAA 164.308(a)(3)(ii)(C); SOC 2 CC6.2',
  },
  'post-termination-login': {
    title: 'Used after leaving',
    severity: 'critical',
    why: 'The account signed in after the termination date. Treat as a possible incident.',
    controls: 'HIPAA 164.308(a)(6); SOC 2 CC7.3',
  },
  'contract-ended': {
    title: 'Contract ended',
    severity: 'high',
    why: 'The contractor engagement has ended but access was not removed.',
    controls: 'HIPAA 164.308(a)(3)(ii)(C); SOC 2 CC6.2',
  },
  orphaned: {
    title: 'No owner in HR',
    severity: 'high',
    why: 'No HR identity matches this account, so nobody is accountable for it.',
    controls: 'SOC 2 CC6.2; ISO 27001 A.5.16',
  },
  external: {
    title: 'Outside domain',
    severity: 'high',
    why: 'The account uses an address outside cedarlinehealth.example.',
    controls: 'SOC 2 CC6.2; HIPAA 164.308(b)(1)',
  },
  unowned: {
    title: 'Non-person, no owner',
    severity: 'high',
    why: 'A shared or service account without a named owner cannot be reviewed meaningfully.',
    controls: 'SOC 2 CC6.2; ISO 27001 A.5.16',
  },
  'sod-conflict': {
    title: 'Segregation of duties',
    severity: 'high',
    why: 'This person holds both sides of a toxic combination.',
    controls: 'SOC 2 CC6.3; ISO 27001 A.5.3',
  },
  'transfer-creep': {
    title: 'Kept after transfer',
    severity: 'high',
    why: 'Access belongs to the person’s previous department and was not removed when they moved.',
    controls: 'HIPAA 164.308(a)(4)(ii)(C); SOC 2 CC6.3',
  },
  'out-of-role': {
    title: 'Outside role baseline',
    severity: 'medium',
    why: 'The entitlement is not part of the department’s expected access.',
    controls: 'HIPAA 164.308(a)(4)(ii)(B); SOC 2 CC6.3',
  },
  dormant: {
    title: 'Dormant 90+ days',
    severity: 'medium',
    why: 'No sign-in for more than 90 days. Unused access is pure risk.',
    controls: 'SOC 2 CC6.2; HIPAA 164.308(a)(3)(ii)(B)',
  },
  privileged: {
    title: 'Privileged',
    severity: 'medium',
    why: 'Administrative or sensitive rights. Reviewed by the app owner with a written reason.',
    controls: 'SOC 2 CC6.3; HIPAA 164.312(a)(1)',
  },
  shared: {
    title: 'Shared login',
    severity: 'medium',
    why: 'Several people use one login, so actions cannot be traced to a person.',
    controls: 'HIPAA 164.312(a)(2)(i); SOC 2 CC6.1',
  },
  service: {
    title: 'Service account',
    severity: 'low',
    why: 'A non-human account for an integration. Needs a named owner.',
    controls: 'SOC 2 CC6.1',
  },
  'weak-match': {
    title: 'Match needs confirming',
    severity: 'low',
    why: 'The account was matched to a person by name only, with medium confidence.',
    controls: 'SOC 2 CC6.2',
  },
};

export const SEVERITY_RANK: Record<Severity, number> = { critical: 4, high: 3, medium: 2, low: 1 };

export function isHighRisk(severity: Severity): boolean {
  return SEVERITY_RANK[severity] >= SEVERITY_RANK.high;
}
