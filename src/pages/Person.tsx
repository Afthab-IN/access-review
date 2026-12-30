import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useStore } from '../app/store';
import { APP_BY_ID, SOD_RULES } from '../domain/catalog';
import { longDate } from '../domain/dates';
import { Confidence, DecisionStamp, Empty, FlagChips, PageHeader } from '../ui/kit';
import { AccountDialog } from './Identities';

export default function Person() {
  const { id } = useParams();
  const { people, analysis, data, name } = useStore();
  const [open, setOpen] = useState<string | null>(null);
  const p = id ? people.get(id) : undefined;
  if (!p) {
    return (
      <div className="page">
        <PageHeader title="Person not found" />
        <Empty title="There is no one with that employee ID">
          <Link to="/identities?tab=people">Back to people</Link>
        </Empty>
      </div>
    );
  }
  const findings = (analysis.byIdentity.get(p.id) ?? []).sort((a, b) =>
    a.account.appId.localeCompare(b.account.appId),
  );
  const conflicts = analysis.conflicts.filter((c) => c.identityId === p.id);
  const reviews = data.items.filter((i) => i.identityId === p.id);
  const reports = data.identities.filter((x) => x.managerId === p.id && x.status === 'active');

  return (
    <div className="page">
      <PageHeader kicker={`${p.id} · ${p.department}`} title={`${p.firstName} ${p.lastName}`} />
      <dl className="kv kv-wide">
        <dt>Title</dt>
        <dd>{p.title}</dd>
        <dt>Location</dt>
        <dd>{p.location}</dd>
        <dt>Manager</dt>
        <dd>{p.managerId ? <Link to={`/people/${p.managerId}`}>{name(p.managerId)}</Link> : 'None'}</dd>
        <dt>HR status</dt>
        <dd className={p.status === 'terminated' ? 'crit' : ''}>
          {p.status === 'terminated'
            ? `Left on ${longDate(p.endDate)}`
            : p.type === 'contractor'
              ? `Contractor, engagement ends ${longDate(p.endDate)}`
              : 'Active employee'}
        </dd>
        <dt>Started</dt>
        <dd>{longDate(p.startDate)}</dd>
        <dt>Email</dt>
        <dd>
          {p.email}
          {p.aliases.length > 0 && <div className="sub">Also known as {p.aliases.join(', ')}</div>}
        </dd>
        {p.transfer && (
          <>
            <dt>Transfer</dt>
            <dd>
              From {p.transfer.fromTitle}, {p.transfer.fromDepartment}, on {longDate(p.transfer.date)}
            </dd>
          </>
        )}
        {reports.length > 0 && (
          <>
            <dt>Direct reports</dt>
            <dd>{reports.length}</dd>
          </>
        )}
      </dl>

      <h2 className="h2">Entitlements across applications</h2>
      {findings.length === 0 ? (
        <Empty title="No accounts linked to this person" />
      ) : (
        <div className="table-wrap">
          <table className="ledger">
            <thead>
              <tr>
                <th scope="col">Application</th>
                <th scope="col">Account</th>
                <th scope="col">Roles</th>
                <th scope="col">Last sign-in</th>
                <th scope="col">Match</th>
                <th scope="col">Flags</th>
              </tr>
            </thead>
            <tbody>
              {findings.map((f) => (
                <tr key={f.account.id} className={f.account.status === 'disabled' ? 'dim' : ''}>
                  <td>{APP_BY_ID[f.account.appId].name}</td>
                  <td>
                    <button type="button" className="linkish" onClick={() => setOpen(f.account.id)}>
                      {f.account.username}
                    </button>
                    {f.account.status === 'disabled' && <div className="sub">Disabled</div>}
                  </td>
                  <td>{f.account.roles.join(', ')}</td>
                  <td>{longDate(f.account.lastLogin)}</td>
                  <td>
                    <Confidence value={f.correlation.confidence} band={f.correlation.band} />
                  </td>
                  <td>
                    <FlagChips flags={f.flags.filter((x) => x.code !== 'privileged')} max={3} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {conflicts.length > 0 && (
        <>
          <h2 className="h2">Segregation of duties</h2>
          <ul className="conflicts">
            {conflicts.map((c) => {
              const rule = SOD_RULES.find((r) => r.id === c.ruleId)!;
              return (
                <li key={c.ruleId}>
                  <strong>
                    {rule.id}: {rule.title}
                  </strong>
                  <p>{rule.risk}</p>
                  <p className="sub">
                    Holds {c.left.map((e) => `${e.role} (${APP_BY_ID[e.appId].name})`).join(', ')} and{' '}
                    {c.right.map((e) => `${e.role} (${APP_BY_ID[e.appId].name})`).join(', ')}.
                  </p>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <h2 className="h2">Review history</h2>
      {reviews.length === 0 ? (
        <p className="muted">Not part of any campaign yet.</p>
      ) : (
        <div className="table-wrap">
          <table className="ledger">
            <thead>
              <tr>
                <th scope="col">Campaign</th>
                <th scope="col">Application</th>
                <th scope="col">Reviewer</th>
                <th scope="col">Decision</th>
                <th scope="col">Reason</th>
              </tr>
            </thead>
            <tbody>
              {reviews.map((i) => (
                <tr key={i.id}>
                  <td>{data.campaigns.find((c) => c.id === i.campaignId)?.name}</td>
                  <td>{APP_BY_ID[i.appId].name}</td>
                  <td>{name(i.reviewerId)}</td>
                  <td>
                    <DecisionStamp decision={i.decision} />
                  </td>
                  <td>{i.decision?.reason || <span className="muted">None given</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <AccountDialog finding={analysis.byAccount.get(open)} onClose={() => setOpen(null)} />}
    </div>
  );
}
