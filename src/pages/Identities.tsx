import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useStore } from '../app/store';
import type { AccountFinding } from '../domain/analysis';
import { APP_BY_ID, APPS, CAST, SEVERITY_RANK } from '../domain/catalog';
import { DEPARTMENTS } from '../domain/types';
import { toCsv } from '../domain/csv';
import { longDate } from '../domain/dates';
import { worstSeverity } from '../domain/flags';
import type { AccountClass, AppId, MatchBand } from '../domain/types';
import * as repo from '../data/repo';
import { Confidence, Dialog, download, Empty, FlagChips, PageHeader, Pager, SeverityTag } from '../ui/kit';

const PAGE = 40;
const METHOD: Record<string, string> = {
  email: 'Email',
  'alias-email': 'Former email',
  handle: 'Username + name',
  name: 'Name only',
  manual: 'Manual',
  none: 'None',
};
const CLASS: Record<AccountClass, string> = {
  human: 'Person',
  shared: 'Shared',
  service: 'Service',
  external: 'Outside',
  orphan: 'Orphaned',
};

export default function Identities() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'people' ? 'people' : 'accounts';
  return (
    <div className="page">
      <PageHeader kicker="Correlation of every account to the HR roster" title="Identities" />
      <div className="tabs" role="tablist" aria-label="View">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'accounts'}
          className="tab"
          onClick={() => setParams({})}
        >
          Accounts
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'people'}
          className="tab"
          onClick={() => setParams({ tab: 'people' })}
        >
          People
        </button>
      </div>
      {tab === 'accounts' ? <Accounts /> : <People />}
    </div>
  );
}

function Accounts() {
  const { analysis, name } = useStore();
  const [q, setQ] = useState('');
  const [app, setApp] = useState<'all' | AppId>('all');
  const [cls, setCls] = useState<'all' | AccountClass>('all');
  const [band, setBand] = useState<'all' | MatchBand>('all');
  const [status, setStatus] = useState<'active' | 'all'>('active');
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<string | null>(null);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return analysis.findings.filter((f) => {
      if (status === 'active' && f.account.status !== 'active') return false;
      if (app !== 'all' && f.account.appId !== app) return false;
      if (cls !== 'all' && f.correlation.accountClass !== cls) return false;
      if (band !== 'all' && f.correlation.band !== band) return false;
      if (!needle) return true;
      const hay =
        `${f.account.username} ${f.account.displayName ?? ''} ${f.account.email ?? ''} ${f.identity ? `${f.identity.firstName} ${f.identity.lastName}` : ''}`.toLowerCase();
      return hay.includes(needle);
    });
  }, [analysis, q, app, cls, band, status]);
  const pages = Math.ceil(rows.length / PAGE);
  const shown = rows.slice(page * PAGE, page * PAGE + PAGE);
  const reset = () => setPage(0);

  const exportCsv = () => {
    const out = [
      [
        'application',
        'account',
        'display_name',
        'email',
        'status',
        'roles',
        'matched_to',
        'employee_id',
        'method',
        'confidence',
        'class',
        'flags',
        'last_login',
      ],
    ];
    for (const f of rows) {
      out.push([
        APP_BY_ID[f.account.appId].name,
        f.account.username,
        f.account.displayName ?? '',
        f.account.email ?? '',
        f.account.status,
        f.account.roles.join('; '),
        f.identity ? name(f.identity.id) : '',
        f.identity?.id ?? '',
        f.correlation.method,
        f.correlation.confidence.toFixed(3),
        f.correlation.accountClass,
        f.flags.map((x) => x.code).join('; '),
        f.account.lastLogin ?? '',
      ]);
    }
    download(`cedarline-account-correlation-${analysis.asOf}.csv`, toCsv(out), 'text/csv');
  };

  return (
    <section aria-label="Accounts">
      <div className="filters">
        <label>
          Search
          <input
            type="search"
            value={q}
            onChange={(e) => (setQ(e.target.value), reset())}
            placeholder="Name, username or email"
          />
        </label>
        <label>
          Application
          <select value={app} onChange={(e) => (setApp(e.target.value as AppId | 'all'), reset())}>
            <option value="all">All twelve</option>
            {APPS.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Class
          <select value={cls} onChange={(e) => (setCls(e.target.value as AccountClass | 'all'), reset())}>
            <option value="all">Any</option>
            {(Object.keys(CLASS) as AccountClass[]).map((c) => (
              <option key={c} value={c}>
                {CLASS[c]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Confidence
          <select value={band} onChange={(e) => (setBand(e.target.value as MatchBand | 'all'), reset())}>
            <option value="all">Any</option>
            <option value="high">High (90% and up)</option>
            <option value="medium">Medium (75 to 89%)</option>
            <option value="low">Low (below 75%)</option>
            <option value="none">No candidate</option>
          </select>
        </label>
        <label>
          Status
          <select value={status} onChange={(e) => (setStatus(e.target.value as 'active' | 'all'), reset())}>
            <option value="active">Active only</option>
            <option value="all">Include disabled</option>
          </select>
        </label>
        <button type="button" className="btn btn-ghost" onClick={exportCsv} disabled={!rows.length}>
          Export CSV
        </button>
      </div>
      <p className="fine" data-testid="account-count">
        {rows.length} account{rows.length === 1 ? '' : 's'}
      </p>
      {rows.length === 0 ? (
        <Empty title="No accounts match these filters">Clear the search or widen the filters.</Empty>
      ) : (
        <div className="table-wrap">
          <table className="ledger" data-testid="accounts-table">
            <thead>
              <tr>
                <th scope="col">Application</th>
                <th scope="col">Account</th>
                <th scope="col">Matched to</th>
                <th scope="col">Method</th>
                <th scope="col">Confidence</th>
                <th scope="col">Flags</th>
                <th scope="col">
                  <span className="sr-only">Inspect</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((f) => (
                <tr key={f.account.id} className={f.account.status === 'disabled' ? 'dim' : ''}>
                  <td>{APP_BY_ID[f.account.appId].name}</td>
                  <td>
                    <span className="acct">{f.account.username}</span>
                    {f.account.displayName && <div className="sub">{f.account.displayName}</div>}
                  </td>
                  <td>
                    {f.identity ? (
                      <Link to={`/people/${f.identity.id}`}>{name(f.identity.id)}</Link>
                    ) : (
                      <span className={`cls cls-${f.correlation.accountClass}`}>
                        {CLASS[f.correlation.accountClass]}
                      </span>
                    )}
                  </td>
                  <td>{METHOD[f.correlation.method]}</td>
                  <td>
                    <Confidence value={f.correlation.confidence} band={f.correlation.band} />
                  </td>
                  <td>
                    <FlagChips flags={f.flags} max={2} />
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-quiet btn-sm"
                      onClick={() => setOpen(f.account.id)}
                      aria-label={`Inspect ${f.account.username}`}
                    >
                      Inspect
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager page={page} pages={pages} onPage={setPage} />
      {open && <AccountDialog finding={analysis.byAccount.get(open)} onClose={() => setOpen(null)} />}
    </section>
  );
}

export function AccountDialog({
  finding,
  onClose,
}: {
  finding: AccountFinding | undefined;
  onClose: () => void;
}) {
  const { data, name, run, now, people } = useStore();
  const [owner, setOwner] = useState('');
  if (!finding) return null;
  const { account, correlation, identity, flags } = finding;
  const app = APP_BY_ID[account.appId];
  const linked = account.id in data.links;
  const nonPerson = correlation.accountClass === 'shared' || correlation.accountClass === 'service';
  const actor = CAST.itDirector;
  const activeStaff = data.identities
    .filter((p) => p.status === 'active')
    .sort((a, b) => a.lastName.localeCompare(b.lastName));

  return (
    <Dialog open title={`${account.username} in ${app.name}`} onClose={onClose} wide>
      <div className="detail-grid">
        <dl className="kv">
          <dt>Display name</dt>
          <dd>{account.displayName ?? 'Not provided by the app'}</dd>
          <dt>Email</dt>
          <dd>{account.email ?? 'Not provided by the app'}</dd>
          <dt>Roles</dt>
          <dd>{account.roles.join(', ')}</dd>
          <dt>Status</dt>
          <dd>{account.status === 'active' ? 'Active' : 'Disabled'}</dd>
          <dt>Last sign-in</dt>
          <dd>{longDate(account.lastLogin)}</dd>
          <dt>Created</dt>
          <dd>{longDate(account.createdAt)}</dd>
          {nonPerson && (
            <>
              <dt>Named owner</dt>
              <dd>
                {data.owners[account.id] ? name(data.owners[account.id]) : <span className="crit">None</span>}
              </dd>
            </>
          )}
        </dl>
        <div>
          <h3 className="h3">Match result</h3>
          <p>
            {identity ? (
              <>
                Matched to <Link to={`/people/${identity.id}`}>{name(identity.id)}</Link> ({identity.title},{' '}
                {identity.department})
              </>
            ) : (
              <>Not linked to anyone in HR. Classified as {CLASS[correlation.accountClass].toLowerCase()}.</>
            )}
          </p>
          <Confidence value={correlation.confidence} band={correlation.band} />
          <ul className="reasons">
            {correlation.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          {correlation.candidates.length > 0 && (
            <>
              <h3 className="h3">Candidates</h3>
              <table className="ledger compact">
                <thead>
                  <tr>
                    <th scope="col">Person</th>
                    <th scope="col" className="num">
                      Score
                    </th>
                    <th scope="col">
                      <span className="sr-only">Action</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {correlation.candidates.map((c) => (
                    <tr key={c.identityId}>
                      <td>
                        {name(c.identityId)}
                        <div className="sub">
                          {people.get(c.identityId)?.title}, {people.get(c.identityId)?.location}
                        </div>
                      </td>
                      <td className="num">{Math.round(c.score * 100)}%</td>
                      <td>
                        {correlation.identityId === c.identityId && correlation.method !== 'manual' ? (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() =>
                              run(
                                (db) => repo.linkAccount(db, account.id, c.identityId, actor, now()),
                                'Match confirmed.',
                              )
                            }
                          >
                            Confirm match
                          </button>
                        ) : correlation.identityId !== c.identityId ? (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() =>
                              run(
                                (db) => repo.linkAccount(db, account.id, c.identityId, actor, now()),
                                `Linked to ${name(c.identityId)}.`,
                              )
                            }
                          >
                            Link to this person
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          <div className="row-actions">
            {!linked && correlation.accountClass !== 'orphan' && !nonPerson && (
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                onClick={() =>
                  run(
                    (db) => repo.linkAccount(db, account.id, null, actor, now()),
                    'Marked as having no owner in HR.',
                  )
                }
              >
                Not a person in HR
              </button>
            )}
            {linked && (
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                onClick={() =>
                  run((db) => repo.clearLink(db, account.id, actor, now()), 'Back to automatic matching.')
                }
              >
                Return to automatic matching
              </button>
            )}
          </div>
          {nonPerson && (
            <form
              className="inline-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (owner)
                  void run((db) => repo.setOwner(db, account.id, owner, actor, now()), 'Owner recorded.');
              }}
            >
              <label>
                Accountable owner
                <select value={owner} onChange={(e) => setOwner(e.target.value)}>
                  <option value="">Choose a person</option>
                  {activeStaff.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.lastName}, {p.firstName} ({p.department})
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" className="btn btn-ghost btn-sm" disabled={!owner}>
                Name owner
              </button>
            </form>
          )}
        </div>
      </div>
      <h3 className="h3">Flags</h3>
      {flags.length === 0 ? (
        <p className="muted">No findings on this account.</p>
      ) : (
        <ul className="flag-list">
          {flags.map((f, k) => (
            <li key={k}>
              <SeverityTag severity={f.severity} />{' '}
              <strong>{f.code === 'privileged' ? 'Privileged' : f.detail}</strong>
              {f.code === 'privileged' && <span className="muted"> {f.detail}</span>}
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

function People() {
  const { data, analysis } = useStore();
  const [q, setQ] = useState('');
  const [dept, setDept] = useState('all');
  const [status, setStatus] = useState<'active' | 'terminated' | 'all'>('all');
  const [page, setPage] = useState(0);
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return data.identities
      .filter((p) => (dept === 'all' || p.department === dept) && (status === 'all' || p.status === status))
      .filter(
        (p) => !needle || `${p.firstName} ${p.lastName} ${p.title} ${p.email}`.toLowerCase().includes(needle),
      )
      .map((p) => {
        const fs = (analysis.byIdentity.get(p.id) ?? []).filter((f) => f.account.status === 'active');
        const flags = fs.flatMap((f) => f.flags).filter((f) => f.code !== 'privileged');
        return { p, accounts: fs.length, flags, worst: worstSeverity(flags) };
      })
      .sort(
        (a, b) =>
          (b.worst ? SEVERITY_RANK[b.worst] : 0) - (a.worst ? SEVERITY_RANK[a.worst] : 0) ||
          a.p.lastName.localeCompare(b.p.lastName),
      );
  }, [data.identities, analysis, q, dept, status]);
  const pages = Math.ceil(rows.length / PAGE);

  return (
    <section aria-label="People">
      <div className="filters">
        <label>
          Search
          <input
            type="search"
            value={q}
            onChange={(e) => (setQ(e.target.value), setPage(0))}
            placeholder="Name, title or email"
          />
        </label>
        <label>
          Department
          <select value={dept} onChange={(e) => (setDept(e.target.value), setPage(0))}>
            <option value="all">All</option>
            {DEPARTMENTS.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </label>
        <label>
          HR status
          <select value={status} onChange={(e) => (setStatus(e.target.value as 'all'), setPage(0))}>
            <option value="all">Everyone</option>
            <option value="active">Active</option>
            <option value="terminated">Left</option>
          </select>
        </label>
      </div>
      <p className="fine">{rows.length} people, worst findings first</p>
      {rows.length === 0 ? (
        <Empty title="Nobody matches">Try a different name or department.</Empty>
      ) : (
        <div className="table-wrap">
          <table className="ledger">
            <thead>
              <tr>
                <th scope="col">Person</th>
                <th scope="col">Department</th>
                <th scope="col">HR status</th>
                <th scope="col" className="num">
                  Active accounts
                </th>
                <th scope="col">Findings</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(page * PAGE, page * PAGE + PAGE).map(({ p, accounts, flags }) => (
                <tr key={p.id}>
                  <td>
                    <Link to={`/people/${p.id}`}>
                      {p.firstName} {p.lastName}
                    </Link>
                    <div className="sub">
                      {p.title}, {p.location}
                    </div>
                  </td>
                  <td>{p.department}</td>
                  <td>
                    {p.status === 'terminated'
                      ? `Left ${longDate(p.endDate)}`
                      : p.type === 'contractor'
                        ? `Contractor to ${longDate(p.endDate)}`
                        : 'Active'}
                  </td>
                  <td className="num">{accounts}</td>
                  <td>
                    <FlagChips flags={flags} max={3} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager page={page} pages={pages} onPage={setPage} />
    </section>
  );
}
