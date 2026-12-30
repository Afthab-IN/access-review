import { analyze } from '../domain/analysis';
import { buildItems, delegateItems } from '../domain/campaign';
import { APP_BY_ID, CAST } from '../domain/catalog';
import { addDays, dateOf } from '../domain/dates';
import { makeDecision } from '../domain/decisions';
import { hasHighRisk } from '../domain/flags';
import { intBetween, mulberry32 } from '../domain/prng';
import { createTicket, markActioned, simulateImport, verifyTicket } from '../domain/revocation';
import type {
  Account,
  ActivityEvent,
  AppId,
  Campaign,
  Department,
  Identity,
  ImportRun,
  ISODate,
  ReviewItem,
  Ticket,
} from '../domain/types';
import { CLINICS, FIRST_NAMES, LAST_NAMES } from './pools';

/** The demo is pinned to this date so the seeded story and the tests are stable. */
export const DEMO_TODAY = '2026-12-15';
export const CAMPAIGN_ID = 'UAR-2026Q4';
const DOMAIN = 'cedarlinehealth.example';

export interface SeedData {
  identities: Identity[];
  accounts: Account[];
  links: Record<string, string | null>;
  owners: Record<string, string>;
  campaigns: Campaign[];
  items: ReviewItem[];
  tickets: Ticket[];
  imports: ImportRun[];
  events: ActivityEvent[];
}

type Grant = { appId: AppId; roles: string[] };

interface PersonSpec {
  id: string;
  first: string;
  last: string;
  title: string;
  department: Department;
  location?: string;
  managerId: string | null;
  type?: Identity['type'];
  status?: Identity['status'];
  startDate?: ISODate;
  endDate?: ISODate | null;
  email?: string;
  aliases?: string[];
  transfer?: Identity['transfer'];
  grants?: Grant[];
}

function ascii(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z-]/g, '');
}

function emailFor(first: string, last: string): string {
  return `${ascii(first).replace(/-/g, '')}.${ascii(last)}@${DOMAIN}`;
}

const HQ = 'Asheville NC';
const REMOTE = 'Remote';

/** Leadership, department heads, IT, and every planted case. */
const CAST_SPECS: PersonSpec[] = [
  {
    id: CAST.ceo,
    first: 'Evelyn',
    last: 'Castellano',
    title: 'Chief Executive Officer',
    department: 'Leadership',
    managerId: null,
    startDate: '2019-04-01',
  },
  {
    id: CAST.cmo,
    first: 'Raymond',
    last: 'Achebe',
    title: 'Chief Medical Officer',
    department: 'Leadership',
    managerId: CAST.ceo,
    startDate: '2019-06-17',
  },
  {
    id: CAST.coo,
    first: 'Lillian',
    last: 'Brandt',
    title: 'Chief Operating Officer',
    department: 'Leadership',
    managerId: CAST.ceo,
    startDate: '2020-01-06',
  },
  {
    id: CAST.cfo,
    first: 'Victor',
    last: 'Nakamura',
    title: 'Chief Financial Officer',
    department: 'Leadership',
    managerId: CAST.ceo,
    startDate: '2020-03-02',
  },
  {
    id: CAST.compliance,
    first: 'Simone',
    last: 'Duvall',
    title: 'Compliance and Privacy Officer',
    department: 'Leadership',
    managerId: CAST.ceo,
    startDate: '2021-02-15',
  },
  {
    id: 'E1006',
    first: 'Oluwaseun',
    last: 'Adeyemi',
    title: 'Director of Clinical Operations',
    department: 'Leadership',
    managerId: CAST.cmo,
    startDate: '2021-08-09',
  },
  {
    id: CAST.itDirector,
    first: 'Rosa',
    last: 'Delgado',
    title: 'IT Director',
    department: 'IT',
    managerId: CAST.coo,
    startDate: '2020-05-11',
  },
  {
    id: CAST.sysadmin,
    first: 'Ethan',
    last: 'Mwangi',
    title: 'Systems Administrator',
    department: 'IT',
    managerId: CAST.itDirector,
    startDate: '2021-09-20',
  },
  {
    id: CAST.itSupport,
    first: 'Lucia',
    last: 'Ferraro',
    title: 'IT Support Specialist',
    department: 'IT',
    managerId: CAST.itDirector,
    startDate: '2023-01-09',
  },
  {
    id: CAST.hrDirector,
    first: 'Ingrid',
    last: 'Solberg',
    title: 'HR Director',
    department: 'HR',
    managerId: CAST.ceo,
    startDate: '2020-02-03',
  },
  {
    id: 'E1021',
    first: 'Bernadette',
    last: 'Kowal',
    title: 'Payroll and Benefits Specialist',
    department: 'HR',
    managerId: CAST.hrDirector,
    startDate: '2022-04-18',
  },
  {
    id: 'E1030',
    first: 'Graham',
    last: 'Whitfield',
    title: 'Accounts Payable Supervisor',
    department: 'Finance',
    managerId: CAST.cfo,
    startDate: '2021-05-24',
  },
  {
    id: CAST.revenueManager,
    first: 'Marisol',
    last: 'Ortega',
    title: 'Revenue Cycle Manager',
    department: 'Billing & Revenue Cycle',
    location: REMOTE,
    managerId: CAST.cfo,
    startDate: '2020-08-10',
  },
  {
    id: CAST.careManager,
    first: 'Deshawn',
    last: 'Pruitt',
    title: 'Care Coordination Manager',
    department: 'Care Coordination',
    managerId: CAST.coo,
    startDate: '2021-03-01',
  },
  {
    id: CAST.frontDeskManager,
    first: 'Gloria',
    last: 'Benítez',
    title: 'Front Desk Manager',
    department: 'Front Desk',
    managerId: CAST.coo,
    startDate: '2020-10-12',
  },
  // Planted cases.
  {
    id: 'E1070',
    first: 'Marcus',
    last: 'Bell',
    title: 'Front Desk Representative',
    department: 'Front Desk',
    location: 'Charlotte NC',
    managerId: CAST.frontDeskManager,
    status: 'terminated',
    startDate: '2022-07-11',
    endDate: '2026-10-31',
  },
  {
    id: 'E1071',
    first: 'Tamika',
    last: 'Rhodes',
    title: 'Care Coordinator',
    department: 'Care Coordination',
    managerId: CAST.careManager,
    startDate: '2021-11-01',
    transfer: {
      fromDepartment: 'Billing & Revenue Cycle',
      fromTitle: 'Billing Specialist',
      date: '2026-08-17',
    },
  },
  {
    id: 'E1072',
    first: 'Felix',
    last: 'Osterberg',
    title: 'Locum Physician',
    department: 'Clinical',
    location: 'Knoxville TN',
    managerId: CAST.cmo,
    type: 'contractor',
    startDate: '2026-06-01',
    endDate: '2026-11-30',
  },
  {
    id: 'E1073',
    first: 'Ana',
    last: 'Lima',
    title: 'Contract Biller (Northgate Billing Services)',
    department: 'Billing & Revenue Cycle',
    location: REMOTE,
    managerId: CAST.revenueManager,
    type: 'contractor',
    startDate: '2025-09-02',
    endDate: '2027-06-30',
    aliases: ['ana.lima@northgatebilling.example'],
  },
  {
    id: 'E1074',
    first: 'Robert',
    last: 'Okafor',
    title: 'Front Desk Representative',
    department: 'Front Desk',
    location: 'Durham NC',
    managerId: CAST.frontDeskManager,
    startDate: '2023-02-27',
  },
  {
    id: 'E1075',
    first: 'Priya',
    last: 'Raman-Cole',
    title: 'Care Coordinator',
    department: 'Care Coordination',
    managerId: CAST.careManager,
    startDate: '2022-01-10',
    aliases: [`priya.raman@${DOMAIN}`],
  },
  {
    id: 'E1076',
    first: 'José',
    last: 'Hernández',
    title: 'Billing Specialist',
    department: 'Billing & Revenue Cycle',
    location: REMOTE,
    managerId: CAST.revenueManager,
    startDate: '2022-06-06',
  },
  {
    id: 'E1077',
    first: 'Kathryn',
    last: 'Novak',
    title: 'Front Desk Representative',
    department: 'Front Desk',
    location: 'Roanoke VA',
    managerId: CAST.frontDeskManager,
    startDate: '2024-03-18',
  },
  {
    id: 'E1078',
    first: 'Sam',
    last: 'Patel',
    title: 'Front Desk Representative',
    department: 'Front Desk',
    location: 'Durham NC',
    managerId: CAST.frontDeskManager,
    startDate: '2023-08-14',
  },
  {
    id: 'E1079',
    first: 'Sanjay',
    last: 'Patel',
    title: 'Front Desk Representative',
    department: 'Front Desk',
    location: 'Greenville SC',
    managerId: CAST.frontDeskManager,
    startDate: '2024-10-07',
  },
  {
    id: 'E1080',
    first: 'Daniel',
    last: 'Whitacre',
    title: 'Billing Specialist',
    department: 'Billing & Revenue Cycle',
    location: REMOTE,
    managerId: CAST.revenueManager,
    startDate: '2023-05-01',
  },
  {
    id: 'E1081',
    first: 'Janelle',
    last: 'Price',
    title: 'Billing Specialist',
    department: 'Billing & Revenue Cycle',
    location: REMOTE,
    managerId: CAST.revenueManager,
    status: 'terminated',
    startDate: '2021-10-04',
    endDate: '2026-09-12',
  },
  {
    id: 'E1082',
    first: 'Zoë',
    last: 'Lindqvist',
    title: 'Registered Nurse',
    department: 'Clinical',
    location: 'Boone NC',
    managerId: 'E1100',
    startDate: '2022-09-12',
  },
];

const NURSE_MANAGERS = ['E1100', 'E1101', 'E1102'];

/** Generated staff per department and title, to reach 162 active people in total. */
const GENERATED: {
  department: Department;
  title: string;
  count: number;
  manager: (i: number) => string;
  remote?: boolean;
}[] = [
  { department: 'Clinical', title: 'Nurse Manager', count: 3, manager: () => CAST.cmo },
  { department: 'Clinical', title: 'Physician', count: 17, manager: () => CAST.cmo },
  {
    department: 'Clinical',
    title: 'Registered Nurse',
    count: 30,
    manager: (i) => NURSE_MANAGERS[i % 3] ?? CAST.cmo,
  },
  {
    department: 'Clinical',
    title: 'Medical Assistant',
    count: 32,
    manager: (i) => NURSE_MANAGERS[(i + 1) % 3] ?? CAST.cmo,
  },
  {
    department: 'Front Desk',
    title: 'Front Desk Representative',
    count: 19,
    manager: () => CAST.frontDeskManager,
  },
  {
    department: 'Billing & Revenue Cycle',
    title: 'Billing Specialist',
    count: 15,
    manager: () => CAST.revenueManager,
    remote: true,
  },
  {
    department: 'Billing & Revenue Cycle',
    title: 'Billing Supervisor',
    count: 1,
    manager: () => CAST.revenueManager,
    remote: true,
  },
  { department: 'Care Coordination', title: 'Care Coordinator', count: 11, manager: () => CAST.careManager },
  { department: 'HR', title: 'HR Generalist', count: 3, manager: () => CAST.hrDirector },
  { department: 'Finance', title: 'Staff Accountant', count: 5, manager: () => CAST.cfo },
];

/** Default entitlements by department and title. Planted cases override these below. */
function defaultGrants(p: Identity, rand: () => number): Grant[] {
  const g: Grant[] = [{ appId: 'm365', roles: ['User'] }];
  const add = (appId: AppId, ...roles: string[]) => g.push({ appId, roles });
  switch (p.department) {
    case 'Clinical':
      if (p.title.includes('Physician')) {
        add('ehr', 'Physician');
        if (rand() < 0.7) add('vpn', 'Member');
      } else if (p.title.includes('Medical Assistant')) add('ehr', 'Medical Assistant');
      else add('ehr', 'Nurse');
      break;
    case 'Front Desk':
      add('ehr', 'Scheduler');
      add('voip', p.title.includes('Manager') ? 'Supervisor' : 'Extension');
      add('crm', 'Agent');
      add('pwm', 'Member');
      if (rand() < 0.5 || p.title.includes('Manager')) add('files', 'Member');
      break;
    case 'Billing & Revenue Cycle':
      add('ehr', 'Billing Coder');
      add('vpn', 'Member');
      add('pwm', 'Member');
      add('voip', 'Extension');
      if (p.title.includes('Supervisor')) add('claims', 'Claims Specialist', 'Write-off Approver');
      else if (p.title.includes('Manager')) add('claims', 'Write-off Approver');
      else add('claims', 'Claims Specialist');
      add('files', p.title.includes('Manager') ? 'Site Owner' : 'Member');
      break;
    case 'Care Coordination':
      add('ehr', 'Care Coordinator');
      add('vpn', 'Member');
      add('pwm', 'Member');
      add('voip', 'Extension');
      add('crm', p.title.includes('Manager') ? 'Manager' : 'Coordinator');
      add('files', p.title.includes('Manager') ? 'Site Owner' : 'Member');
      break;
    case 'HR':
      add('vpn', 'Member');
      add('pwm', 'Member');
      add('voip', 'Extension');
      add('files', p.title.includes('Director') ? 'Site Owner' : 'Member');
      if (p.title.includes('Generalist') && rand() < 0.5) add('payroll', 'Payroll Clerk');
      break;
    case 'Finance':
      add('vpn', 'Member');
      add('pwm', 'Member');
      add('voip', 'Extension');
      add('files', 'Member');
      add('ap', 'AP Clerk');
      break;
    case 'Leadership':
      add('vpn', 'Member');
      add('pwm', 'Member');
      add('voip', 'Extension');
      add('files', 'Site Owner');
      break;
    case 'IT':
      break;
  }
  return g;
}

/** Explicit entitlements for cast members and planted cases (replace the defaults). */
const GRANTS: Record<string, Grant[]> = {
  [CAST.ceo]: [{ appId: 'ap', roles: ['Payment Approver'] }],
  [CAST.cmo]: [{ appId: 'ehr', roles: ['Physician'] }],
  [CAST.coo]: [{ appId: 'ehr', roles: ['Read Only'] }],
  [CAST.cfo]: [
    { appId: 'ap', roles: ['Payment Approver'] },
    { appId: 'payroll', roles: ['Payroll Approver'] },
  ],
  [CAST.compliance]: [{ appId: 'ehr', roles: ['Audit Reviewer', 'Read Only'] }],
  E1006: [
    { appId: 'ehr', roles: ['Read Only'] },
    { appId: 'crm', roles: ['Manager'] },
  ],
  [CAST.itDirector]: [
    { appId: 'm365', roles: ['Global Administrator'] },
    { appId: 'mdm', roles: ['Super Admin'] },
    { appId: 'vpn', roles: ['Network Admin'] },
    { appId: 'pwm', roles: ['Vault Admin'] },
    { appId: 'sso', roles: ['Super Admin'] },
    { appId: 'files', roles: ['Files Admin'] },
    { appId: 'voip', roles: ['Extension'] },
  ],
  [CAST.sysadmin]: [
    { appId: 'm365', roles: ['Exchange Administrator'] },
    { appId: 'ehr', roles: ['EHR Administrator', 'Audit Reviewer'] },
    { appId: 'mdm', roles: ['Super Admin'] },
    { appId: 'vpn', roles: ['Network Admin'] },
    { appId: 'sso', roles: ['Super Admin'] },
    { appId: 'crm', roles: ['CRM Admin'] },
    { appId: 'pwm', roles: ['Member'] },
    { appId: 'files', roles: ['Member'] },
  ],
  [CAST.itSupport]: [
    { appId: 'm365', roles: ['User'] },
    { appId: 'mdm', roles: ['Help Desk'] },
    { appId: 'sso', roles: ['Help Desk'] },
    { appId: 'voip', roles: ['Phone Admin'] },
    { appId: 'ehr', roles: ['Read Only'] },
    { appId: 'pwm', roles: ['Member'] },
    { appId: 'files', roles: ['Member'] },
  ],
  [CAST.hrDirector]: [{ appId: 'payroll', roles: ['Payroll Admin'] }],
  E1021: [{ appId: 'payroll', roles: ['Payroll Clerk', 'Payroll Approver'] }],
  E1030: [{ appId: 'ap', roles: ['Vendor Maintainer', 'Payment Approver'] }],
  E1071: [
    { appId: 'ehr', roles: ['Care Coordinator', 'Billing Coder'] },
    { appId: 'claims', roles: ['Claims Specialist'] },
  ],
};

/** Planted last-login dates, keyed by `${personId}:${appId}`. */
const LAST_LOGIN: Record<string, ISODate | null> = {
  'E1070:ehr': '2026-11-04',
  'E1070:m365': '2026-10-30',
  'E1070:voip': '2026-10-31',
  'E1081:vpn': '2026-09-10',
  'E1081:claims': '2026-09-11',
  'E1071:claims': '2026-08-14',
  'E1072:ehr': '2026-12-02',
  'E1020:payroll': '2026-08-03',
  'E1003:mdm': '2026-05-11',
};

/** Accounts that remain active even though the person left (everything else of a leaver is disabled). */
const LEFT_ACTIVE = new Set(['E1070:ehr', 'E1070:m365', 'E1070:voip', 'E1081:vpn', 'E1081:claims']);

export function buildSeed(): SeedData {
  const rand = mulberry32(20261215);
  const identities: Identity[] = [];

  for (const s of CAST_SPECS) {
    identities.push({
      id: s.id,
      firstName: s.first,
      lastName: s.last,
      email: s.email ?? emailFor(s.first, s.last),
      aliases: s.aliases ?? [],
      title: s.title,
      department: s.department,
      location: s.location ?? (['Front Desk', 'Clinical'].includes(s.department) ? CLINICS[0]! : HQ),
      managerId: s.managerId,
      type: s.type ?? 'employee',
      status: s.status ?? 'active',
      startDate: s.startDate ?? '2022-01-03',
      endDate: s.endDate ?? null,
      transfer: s.transfer ?? null,
    });
  }

  // Generated staff: unique first.last combinations from the pools.
  const used = new Set(identities.map((p) => p.email));
  let nextId = 1100;
  const pickName = (): [string, string] => {
    for (;;) {
      const f = FIRST_NAMES[Math.floor(rand() * FIRST_NAMES.length)]!;
      const l = LAST_NAMES[Math.floor(rand() * LAST_NAMES.length)]!;
      const e = emailFor(f, l);
      if (!used.has(e)) {
        used.add(e);
        return [f, l];
      }
    }
  };
  let joinerSlots = 4;
  let contractorSlots = 3;
  for (const g of GENERATED) {
    for (let i = 0; i < g.count; i++) {
      const [first, last] = pickName();
      const id = `E${nextId++}`;
      const joiner = joinerSlots > 0 && g.department !== 'Clinical' && i === g.count - 1;
      if (joiner) joinerSlots -= 1;
      const contractor = contractorSlots > 0 && g.title === 'Registered Nurse' && i % 10 === 9;
      if (contractor) contractorSlots -= 1;
      const startDate = joiner
        ? addDays('2026-11-09', joinerSlots * 6)
        : `20${intBetween(rand, 19, 25)}-${String(intBetween(rand, 1, 12)).padStart(2, '0')}-${String(intBetween(rand, 1, 28)).padStart(2, '0')}`;
      identities.push({
        id,
        firstName: first,
        lastName: last,
        email: emailFor(first, last),
        aliases: [],
        title: contractor ? 'Travel Nurse' : g.title,
        department: g.department,
        location: g.remote
          ? REMOTE
          : ['Clinical', 'Front Desk'].includes(g.department)
            ? CLINICS[(i + nextId) % CLINICS.length]!
            : HQ,
        managerId: g.manager(i),
        type: contractor ? 'contractor' : 'employee',
        status: 'active',
        startDate,
        endDate: contractor ? '2027-03-31' : null,
        transfer: null,
      });
    }
  }

  // Clean leavers: everything already disabled. Shows the joiner-mover-leaver process mostly works.
  const leaverPlan: [Department, string, string][] = [
    ['Clinical', 'Registered Nurse', '2026-06-19'],
    ['Clinical', 'Medical Assistant', '2026-07-31'],
    ['Front Desk', 'Front Desk Representative', '2026-08-14'],
    ['Billing & Revenue Cycle', 'Billing Specialist', '2026-09-30'],
    ['Care Coordination', 'Care Coordinator', '2026-10-09'],
    ['Clinical', 'Physician', '2026-11-06'],
    ['Finance', 'Staff Accountant', '2026-11-20'],
  ];
  for (const [department, title, endDate] of leaverPlan) {
    const [first, last] = pickName();
    identities.push({
      id: `E${nextId++}`,
      firstName: first,
      lastName: last,
      email: emailFor(first, last),
      aliases: [],
      title,
      department,
      location: department === 'Billing & Revenue Cycle' ? REMOTE : HQ,
      managerId: department === 'Clinical' ? CAST.cmo : null,
      type: 'employee',
      status: 'terminated',
      startDate: '2021-03-15',
      endDate,
      transfer: null,
    });
  }

  // ---- Accounts -------------------------------------------------------------------------------
  const accounts: Account[] = [];
  const ehrNames = new Set<string>();
  const claimNames = new Set<string>();
  let ext = 2001;
  const today = DEMO_TODAY;
  const created = (p: Identity) => (p.startDate > '2022-06-01' ? p.startDate : '2022-06-01');
  const recent = (span: number) => addDays(today, -intBetween(rand, 1, span));
  const uniq = (set: Set<string>, base: string) => {
    let n = base;
    let k = 2;
    while (set.has(n)) n = `${base}${k++}`;
    set.add(n);
    return n;
  };

  const dormantPicks = new Set<number>();
  while (dormantPicks.size < 16) dormantPicks.add(intBetween(rand, 0, 400));
  let accountNo = 0;

  for (const p of identities) {
    const grants = GRANTS[p.id] ?? defaultGrants(p, rand);
    // Cast with explicit grants still get the everyday apps.
    if (GRANTS[p.id]) {
      for (const d of defaultGrants(p, () => 0.1)) {
        if (!grants.some((g) => g.appId === d.appId)) grants.push(d);
      }
    }
    for (const g of grants) {
      const app = APP_BY_ID[g.appId];
      const key = `${p.id}:${g.appId}`;
      const fl = ascii(p.firstName)[0] ?? 'x';
      const handle = `${fl}${ascii(p.lastName).replace(/-/g, '')}`;
      let username: string;
      let email: string | null = null;
      let displayName: string | null = `${p.firstName} ${p.lastName}`;
      if (app.identifiesBy === 'email') {
        email = p.email;
        username = p.email;
      } else if (g.appId === 'ehr') {
        username = uniq(ehrNames, handle);
      } else if (g.appId === 'claims') {
        username = uniq(claimNames, `nce_${handle}`);
      } else {
        username = `x${ext++}`;
        displayName = `${p.lastName}, ${p.firstName}`;
      }
      const span = ['vpn', 'files', 'pwm', 'payroll', 'ap', 'mdm', 'sso'].includes(g.appId) ? 40 : 14;
      let lastLogin: ISODate | null = key in LAST_LOGIN ? (LAST_LOGIN[key] ?? null) : recent(span);
      if (p.startDate > addDays(today, -14) && rand() < 0.5) lastLogin = null;
      if (
        !(key in LAST_LOGIN) &&
        dormantPicks.has(accountNo) &&
        p.status === 'active' &&
        g.appId !== 'm365' &&
        g.appId !== 'ehr'
      ) {
        lastLogin = addDays(today, -intBetween(rand, 100, 260));
      }
      if (p.status === 'terminated' && !(key in LAST_LOGIN) && p.endDate)
        lastLogin = addDays(p.endDate, -intBetween(rand, 0, 3));
      accountNo += 1;
      accounts.push({
        id: `${g.appId}:${username}`,
        appId: g.appId,
        username,
        email,
        displayName,
        roles: g.roles,
        status: p.status === 'terminated' && !LEFT_ACTIVE.has(key) ? 'disabled' : 'active',
        sourceType: 'user',
        createdAt: created(p),
        lastLogin,
      });
    }
  }

  // Name variants as the apps actually show them.
  const rename = (id: string, patch: Partial<Account>) => {
    const a = accounts.find((x) => x.id === id);
    if (!a) throw new Error(`seed: missing ${id}`);
    Object.assign(a, patch);
  };
  rename('ehr:rokafor', { displayName: 'Bob Okafor' });
  rename('ehr:jhernandez', { displayName: 'Jose Hernandez' });
  rename('ehr:zlindqvist', { displayName: 'Zoe Lindqvist' });
  const voipOf = (personId: string) =>
    accounts.find(
      (a) =>
        a.appId === 'voip' && a.displayName?.includes(identities.find((p) => p.id === personId)!.lastName),
    );
  Object.assign(voipOf('E1074')!, { displayName: 'Okafor, Bob' });
  Object.assign(voipOf('E1077')!, { displayName: 'Novak, Katherine' });
  Object.assign(voipOf('E1075')!, { displayName: 'Raman, Priya' });
  Object.assign(voipOf('E1080')!, { displayName: 'Whitaker, Dan' });
  // A contractor whose clearinghouse login uses the vendor's address.
  const ana = accounts.find((a) => a.id === 'claims:nce_alima')!;
  Object.assign(ana, {
    email: 'ana.lima@northgatebilling.example',
    username: 'ana.lima@northgatebilling.example',
    id: 'claims:ana.lima@northgatebilling.example',
  });
  // A file-storage account still on the pre-marriage address.
  const priyaFiles = accounts.find((a) => a.id === `files:priya.raman-cole@${DOMAIN}`);
  if (priyaFiles)
    Object.assign(priyaFiles, {
      email: `priya.raman@${DOMAIN}`,
      username: `priya.raman@${DOMAIN}`,
      id: `files:priya.raman@${DOMAIN}`,
    });
  // Out-of-role access: the COO still holds an MDM admin role from the 2025 rollout.
  accounts.push(
    acct('mdm', `lillian.brandt@${DOMAIN}`, {
      email: `lillian.brandt@${DOMAIN}`,
      displayName: 'Lillian Brandt',
      roles: ['Device Admin'],
      lastLogin: LAST_LOGIN['E1003:mdm'] ?? null,
      createdAt: '2025-02-10',
    }),
  );
  // A nurse manager with CRM manager rights from a pilot.
  const nm = identities.find((p) => p.id === 'E1100')!;
  accounts.push(
    acct('crm', nm.email, {
      email: nm.email,
      displayName: `${nm.firstName} ${nm.lastName}`,
      roles: ['Manager'],
      createdAt: '2025-04-01',
      lastLogin: addDays(today, -6),
    }),
  );
  // Staff accountant with vendor maintenance (no conflict on its own).
  const acc = identities.find((p) => p.title === 'Staff Accountant' && p.status === 'active')!;
  const accAp = accounts.find((a) => a.appId === 'ap' && a.email === acc.email)!;
  accAp.roles = ['AP Clerk', 'Vendor Maintainer'];

  // Non-person and orphan accounts.
  const extra: Account[] = [
    acct('ehr', 'frontdesk2', {
      displayName: 'Front Desk 2 (Charlotte)',
      roles: ['Scheduler'],
      lastLogin: addDays(today, -1),
    }),
    acct('ehr', 'svc_hl7_interface', {
      displayName: 'HL7 Interface Engine',
      roles: ['Interface'],
      sourceType: 'service',
      lastLogin: today,
    }),
    acct('ehr', 'tgallagher', {
      displayName: 'Theresa Gallagher',
      roles: ['Nurse'],
      lastLogin: '2026-07-22',
      createdAt: '2022-06-01',
    }),
    acct('m365', `frontdesk@${DOMAIN}`, {
      email: `frontdesk@${DOMAIN}`,
      displayName: 'Front Desk',
      roles: ['Shared Mailbox'],
      sourceType: 'shared',
      lastLogin: today,
    }),
    acct('m365', `billing@${DOMAIN}`, {
      email: `billing@${DOMAIN}`,
      displayName: 'Billing Office',
      roles: ['Shared Mailbox'],
      sourceType: 'shared',
      lastLogin: addDays(today, -1),
    }),
    acct('m365', `referrals@${DOMAIN}`, {
      email: `referrals@${DOMAIN}`,
      displayName: 'Referrals',
      roles: ['Shared Mailbox'],
      sourceType: 'shared',
      lastLogin: addDays(today, -3),
    }),
    acct('m365', `svc-scanner@${DOMAIN}`, {
      email: `svc-scanner@${DOMAIN}`,
      displayName: 'Scan to Email',
      roles: ['User'],
      sourceType: 'service',
      lastLogin: today,
    }),
    acct('voip', 'x2100', { displayName: 'Charlotte Front Desk', roles: ['Extension'], lastLogin: today }),
    acct('voip', 'x3117', { displayName: 'Patel, S.', roles: ['Extension'], lastLogin: addDays(today, -2) }),
    acct('pwm', `it-shared@${DOMAIN}`, {
      email: `it-shared@${DOMAIN}`,
      displayName: 'IT Shared Vault',
      roles: ['Vault Admin'],
      sourceType: 'shared',
      lastLogin: addDays(today, -9),
    }),
    acct('crm', `training@${DOMAIN}`, {
      email: `training@${DOMAIN}`,
      displayName: 'CRM Training Login',
      roles: ['Agent'],
      lastLogin: '2026-04-02',
    }),
    acct('claims', 'nce_api_batch', {
      displayName: 'Batch Claims Submitter',
      roles: ['Claims Specialist'],
      sourceType: 'service',
      lastLogin: today,
    }),
    acct('claims', 'nce_kmarsh', {
      displayName: 'Kevin Marsh',
      roles: ['Write-off Approver'],
      lastLogin: '2026-06-20',
      createdAt: '2022-06-01',
    }),
    acct('files', `svc-backup@${DOMAIN}`, {
      email: `svc-backup@${DOMAIN}`,
      displayName: 'Nightly Backup',
      roles: ['Files Admin'],
      sourceType: 'service',
      lastLogin: today,
    }),
    acct('sso', `svc-scim-sync@${DOMAIN}`, {
      email: `svc-scim-sync@${DOMAIN}`,
      displayName: 'SCIM Provisioning',
      roles: ['Super Admin'],
      sourceType: 'service',
      lastLogin: today,
    }),
    acct('sso', 'd.kowalczyk@ridgeway-it.example', {
      email: 'd.kowalczyk@ridgeway-it.example',
      displayName: 'Dariusz Kowalczyk',
      roles: ['Super Admin'],
      lastLogin: addDays(today, -4),
      createdAt: '2024-11-12',
    }),
    acct('mdm', 'd.kowalczyk@ridgeway-it.example', {
      email: 'd.kowalczyk@ridgeway-it.example',
      displayName: 'Dariusz Kowalczyk',
      roles: ['Super Admin'],
      lastLogin: addDays(today, -4),
      createdAt: '2024-11-12',
    }),
  ];
  accounts.push(...extra);
  // Ana's VPN login is also on the vendor address.
  const anaVpn = accounts.find((a) => a.id === `vpn:ana.lima@${DOMAIN}`);
  if (anaVpn)
    Object.assign(anaVpn, {
      id: 'vpn:ana.lima@northgatebilling.example',
      username: 'ana.lima@northgatebilling.example',
      email: 'ana.lima@northgatebilling.example',
    });

  const owners: Record<string, string> = {
    'ehr:svc_hl7_interface': CAST.sysadmin,
    'ehr:frontdesk2': CAST.frontDeskManager,
    [`m365:frontdesk@${DOMAIN}`]: CAST.frontDeskManager,
    [`m365:billing@${DOMAIN}`]: CAST.revenueManager,
    [`m365:svc-scanner@${DOMAIN}`]: CAST.itSupport,
    'voip:x2100': CAST.frontDeskManager,
    [`pwm:it-shared@${DOMAIN}`]: CAST.itDirector,
    'claims:nce_api_batch': CAST.revenueManager,
    [`sso:svc-scim-sync@${DOMAIN}`]: CAST.itDirector,
  };

  accounts.sort((a, b) => a.id.localeCompare(b.id));

  // ---- The Q4 campaign, launched on 1 December -------------------------------------------------
  const launch = '2026-12-01';
  const atLaunch = analyze({ identities, accounts, links: {}, owners, asOf: launch });
  const people = new Map(identities.map((p) => [p.id, p]));
  const campaign: Campaign = {
    id: CAMPAIGN_ID,
    name: 'Q4 2026 user access review',
    scopeAppIds: Object.keys(APP_BY_ID) as AppId[],
    scope: 'all',
    ownerId: CAST.itDirector,
    startDate: launch,
    dueDate: '2026-12-22',
    reminderOffsets: [7, 3, 1, 0],
    reminders: [],
    status: 'active',
    launchedAt: `${launch}T09:00`,
    closedAt: null,
    signoff: null,
  };
  let items = buildItems(campaign, atLaunch.findings, { identities: people, owners });

  const events: ActivityEvent[] = [];
  const log = (at: string, actorId: string, kind: ActivityEvent['kind'], text: string) =>
    events.push({ seq: events.length + 1, at, actorId, campaignId: CAMPAIGN_ID, kind, text });
  log(
    campaign.launchedAt,
    CAST.itDirector,
    'launch',
    `Launched ${campaign.name}: ${items.length} items across 12 applications.`,
  );

  // Delegation on 8 December: the CMO hands pending items to the Director of Clinical Operations.
  // (Recorded after decisions are simulated so only still-pending items move.)

  // Items left pending on purpose, so the demo has the interesting decisions still to make.
  const pinned = (i: ReviewItem) =>
    ['E1070', 'E1071', 'E1072', 'E1030', 'E1021', CAST.sysadmin, 'E1075'].includes(i.identityId ?? '') ||
    i.accountId.includes('kowalczyk') ||
    i.accountId === 'voip:x3117' ||
    i.accountId === `mdm:lillian.brandt@${DOMAIN}` ||
    i.accountId === 'ehr:frontdesk2' ||
    i.accountId === `files:svc-backup@${DOMAIN}` ||
    i.accountId === `m365:referrals@${DOMAIN}` ||
    i.flags.some((f) => f.code === 'sod-conflict');

  // How far along each reviewer is (deterministic).
  const completion: Record<string, number> = {
    [CAST.frontDeskManager]: 0.35,
    [CAST.cmo]: 0.4,
    E1100: 1,
    E1101: 0.55,
    E1102: 0.1,
    [CAST.revenueManager]: 0.8,
    [CAST.careManager]: 1,
    [CAST.hrDirector]: 0.6,
    [CAST.cfo]: 1,
    [CAST.itDirector]: 0.5,
    [CAST.coo]: 0.3,
    [CAST.sysadmin]: 0.7,
    [CAST.itSupport]: 1,
    [CAST.compliance]: 0.5,
    [CAST.ceo]: 1,
  };
  const reasonFor = (i: ReviewItem): { kind: 'certify' | 'revoke'; reason: string } => {
    const codes = new Set(i.flags.map((f) => f.code));
    if (i.identityId === 'E1073') {
      return {
        kind: 'certify',
        reason: 'Contracted biller under the Northgate BAA; the vendor address is required by contract.',
      };
    }
    if (codes.has('terminated-active'))
      return { kind: 'revoke', reason: 'Person has left Cedarline. Disable immediately.' };
    if (codes.has('orphaned')) return { kind: 'revoke', reason: 'Nobody in HR owns this login; disable.' };
    if (codes.has('dormant'))
      return { kind: 'revoke', reason: 'No sign-in for over 90 days; no longer needed.' };
    if (codes.has('out-of-role'))
      return { kind: 'revoke', reason: 'Not needed for the current role; remove.' };
    if (codes.has('unowned') || codes.has('external') || codes.has('contract-ended')) {
      return { kind: 'revoke', reason: 'No business owner confirmed; disable pending review.' };
    }
    if (i.accountId === 'ehr:frontdesk2')
      return { kind: 'revoke', reason: 'Shared EHR login breaks attribution; staff use their own logins.' };
    if (i.privileged) return { kind: 'certify', reason: 'Required for current administrative duties.' };
    return { kind: 'certify', reason: '' };
  };

  const byReviewer = new Map<string, ReviewItem[]>();
  for (const i of items) byReviewer.set(i.reviewerId, [...(byReviewer.get(i.reviewerId) ?? []), i]);
  const decided = new Map<string, ReviewItem>();
  for (const [reviewerId, list] of byReviewer) {
    const share = completion[reviewerId] ?? 0.5;
    const open = list.filter((i) => !pinned(i));
    const n = Math.floor(open.length * share);
    // Risky items first: reviewers tend to start with what the tool highlights.
    const ordered = [...open].sort(
      (a, b) => Number(hasHighRisk(b.flags)) - Number(hasHighRisk(a.flags)) || a.id.localeCompare(b.id),
    );
    for (let k = 0; k < n; k++) {
      const item = ordered[k]!;
      const day = addDays(launch, intBetween(rand, 1, 13));
      const at = `${day}T${String(intBetween(rand, 8, 17)).padStart(2, '0')}:${String(intBetween(rand, 0, 59)).padStart(2, '0')}`;
      const { kind, reason } = reasonFor(item);
      const decision = makeDecision(item, { kind, reason }, reviewerId, at);
      decided.set(item.id, { ...item, decision });
    }
  }
  items = items.map((i) => decided.get(i.id) ?? i);
  const decisionLog = items
    .filter((i) => i.decision)
    .sort((a, b) => a.decision!.decidedAt.localeCompare(b.decision!.decidedAt));

  // Delegation at 8 December, 10:15.
  const cmoPending = items.filter((i) => i.reviewerId === CAST.cmo && !i.decision);
  const del = delegateItems(cmoPending, CAST.cmo, 'E1006', people);
  const delegated = new Map(del.delegated.map((i) => [i.id, i]));
  items = items.map((i) => delegated.get(i.id) ?? i);

  // Tickets from revoke and modify decisions, in decision order.
  let tickets: Ticket[] = [];
  let seq = 0;
  for (const i of decisionLog) {
    log(
      i.decision!.decidedAt,
      i.decision!.decidedBy,
      'decision',
      `${i.decision!.kind === 'certify' ? 'Certified' : 'Revoked'} ${i.subject} in ${APP_BY_ID[i.appId].name}.`,
    );
    const t = createTicket(i, ++seq, i.decision!.decidedAt);
    if (t) {
      tickets.push(t);
      log(
        i.decision!.decidedAt,
        i.decision!.decidedBy,
        'ticket',
        `${t.id} opened for ${APP_BY_ID[i.appId].name}.`,
      );
    } else seq -= 1;
  }
  log(
    '2026-12-08T10:15',
    CAST.cmo,
    'delegate',
    `Delegated ${del.delegated.length} pending items to Oluwaseun Adeyemi.`,
  );

  // IT works the tickets created by 10 December, then the 12 December import verifies them.
  tickets = tickets.map((t) => {
    if (dateOf(t.createdAt) <= '2026-12-10') {
      const at = `${addDays(dateOf(t.createdAt), 1)}T1${intBetween(rand, 0, 6)}:${String(intBetween(rand, 10, 59))}`;
      log(at, t.assigneeId, 'actioned', `${t.id} marked done in ${APP_BY_ID[t.appId].name}.`);
      return markActioned(t, t.assigneeId, at);
    }
    return t;
  });
  const importAt = '2026-12-12T02:00';
  // One manual-app change was marked done but never saved: the import must catch it.
  const slipped = tickets.find(
    (t) => t.status === 'actioned' && APP_BY_ID[t.appId].provisioning === 'manual',
  );
  const sim = simulateImport(
    accounts,
    tickets.filter((t) => t !== slipped),
  );
  const after = new Map(sim.accounts.map((a) => [a.id, a]));
  const checked = tickets.filter((t) => t.status === 'actioned').length;
  tickets = tickets.map((t) => verifyTicket(t, after.get(t.accountId), 'IMP-001', importAt));
  const verified = tickets.filter((t) => t.status === 'verified').length;
  const failed = tickets.filter((t) => t.status === 'failed').length;
  const imports: ImportRun[] = [
    { id: 'IMP-001', at: importAt, checked, verified, failed, changedAccounts: sim.changed },
  ];
  log(
    importAt,
    CAST.itDirector,
    'import',
    `Import IMP-001: ${verified} verified, ${failed} still showing access.`,
  );
  for (const t of tickets) {
    if (t.status === 'failed')
      log(importAt, CAST.itDirector, 'failed', `${t.id} failed verification. ${t.note ?? ''}`);
  }
  // Later tickets: some actioned on 14 December and waiting for the next import, the rest open.
  tickets = tickets.map((t) => {
    if (t.status === 'open' && dateOf(t.createdAt) >= '2026-12-11' && t.seq % 2 === 1) {
      const at = '2026-12-14T15:20';
      log(at, t.assigneeId, 'actioned', `${t.id} marked done in ${APP_BY_ID[t.appId].name}.`);
      return markActioned(t, t.assigneeId, at);
    }
    return t;
  });

  events.sort((a, b) => a.at.localeCompare(b.at) || a.seq - b.seq);
  events.forEach((e, k) => (e.seq = k + 1));

  return {
    identities,
    accounts: sim.accounts,
    links: {},
    owners,
    campaigns: [campaign],
    items,
    tickets,
    imports,
    events,
  };
}

function acct(appId: AppId, username: string, p: Partial<Account>): Account {
  return {
    id: `${appId}:${username}`,
    appId,
    username,
    email: null,
    displayName: null,
    roles: [],
    status: 'active',
    sourceType: null,
    createdAt: '2023-01-09',
    lastLogin: null,
    ...p,
  };
}
