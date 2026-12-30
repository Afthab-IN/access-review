import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useFocusCampaign } from '../app/hooks';
import { usePack } from '../app/pack';
import { useStore } from '../app/store';
import { APP_BY_ID } from '../domain/catalog';
import { longDate, longStamp } from '../domain/dates';
import { evidenceCsv, evidenceDigest } from '../domain/evidence';
import { download, Empty, PageHeader, Seal } from '../ui/kit';

const MAPPING = [
  [
    'HIPAA 164.308(a)(3)(ii)(C)',
    'Termination procedures',
    'Leavers still active are flagged critical and revoked with a 1-day SLA; removal verified by import.',
  ],
  [
    'HIPAA 164.308(a)(4)(ii)(B), (C)',
    'Access authorization, establishment and modification',
    'Every account certified, modified or revoked by an accountable reviewer each quarter.',
  ],
  [
    'SOC 2 CC6.2',
    'Registration and deprovisioning',
    'Orphaned, shared, outside-domain and dormant accounts identified and resolved.',
  ],
  [
    'SOC 2 CC6.3',
    'Role-based access and least privilege',
    'Privileged access reviewed by app owners with written reasons; SoD conflicts detected.',
  ],
  [
    'ISO/IEC 27001:2022 A.5.18',
    'Access rights review',
    'Documented periodic review with exceptions and sign-off.',
  ],
];

export default function Evidence() {
  const { id } = useParams();
  const nav = useNavigate();
  const { data, name, people } = useStore();
  const campaign = useFocusCampaign(id);
  const pack = usePack(campaign);
  const [digest, setDigest] = useState('');

  useEffect(() => {
    let live = true;
    if (pack) void evidenceDigest(pack).then((d) => live && setDigest(d));
    return () => {
      live = false;
    };
  }, [pack]);

  if (!campaign || !pack) {
    return (
      <div className="page">
        <PageHeader title="Evidence pack" />
        <Empty title="No campaign to report on">
          <Link to="/campaigns/new">Launch a campaign</Link>
        </Empty>
      </div>
    );
  }
  const signed = campaign.signoff;
  const tampered = signed && digest && digest !== signed.digest;
  const slug = campaign.id.toLowerCase();

  return (
    <div className="page">
      <div className="no-print">
        <PageHeader kicker="For the auditor" title="Evidence pack">
          <button type="button" className="btn btn-primary" onClick={() => window.print()}>
            Print or save as PDF
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => download(`cedarline-${slug}-evidence.csv`, evidenceCsv(pack), 'text/csv')}
          >
            Download CSV
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() =>
              download(
                `cedarline-${slug}-evidence.json`,
                JSON.stringify(
                  {
                    campaign: pack.campaign,
                    generatedAt: pack.generatedAt,
                    digest,
                    totals: pack.totals,
                    applications: pack.apps,
                    exceptions: pack.exceptions,
                    reviewers: pack.reviewers,
                    tickets: data.tickets.filter((t) => t.campaignId === campaign.id),
                    trail: data.events.filter((e) => e.campaignId === campaign.id),
                  },
                  null,
                  2,
                ),
                'application/json',
              )
            }
          >
            Download JSON
          </button>
        </PageHeader>
        {data.campaigns.length > 1 && (
          <label className="inline-select">
            Campaign
            <select value={campaign.id} onChange={(e) => nav(`/evidence/${e.target.value}`)}>
              {data.campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <article className="statement" data-testid="statement">
        <header className="statement-head">
          <Seal size={54} />
          <div>
            <p className="statement-org">Cedarline Health</p>
            <h2 className="statement-title">Statement of user access review</h2>
            <p className="statement-sub">
              {campaign.name}, {longDate(campaign.startDate)} to {longDate(campaign.dueDate)}
            </p>
          </div>
          <div className={`statement-status${signed ? ' is-signed' : ''}`} data-testid="statement-status">
            {signed ? 'Signed' : 'Draft'}
          </div>
        </header>

        <dl className="statement-meta">
          <div>
            <dt>Reference</dt>
            <dd>{campaign.id}</dd>
          </div>
          <div>
            <dt>Prepared</dt>
            <dd>{longStamp(pack.generatedAt)}</dd>
          </div>
          <div>
            <dt>Campaign owner</dt>
            <dd>{name(campaign.ownerId)}</dd>
          </div>
          <div>
            <dt>Scope</dt>
            <dd>
              {campaign.scopeAppIds.length} applications,{' '}
              {campaign.scope === 'all'
                ? 'all active accounts'
                : 'privileged, flagged and non-person accounts'}
            </dd>
          </div>
        </dl>

        <section>
          <h3>Summary</h3>
          <table className="ledger statement-totals">
            <tbody>
              <tr>
                <th scope="row">Accounts in scope</th>
                <td className="num">{pack.totals.items}</td>
              </tr>
              <tr>
                <th scope="row">Certified (kept)</th>
                <td className="num">{pack.totals.certified}</td>
              </tr>
              <tr>
                <th scope="row">Modified (roles removed)</th>
                <td className="num">{pack.totals.modified}</td>
              </tr>
              <tr>
                <th scope="row">Revoked</th>
                <td className="num">{pack.totals.revoked}</td>
              </tr>
              <tr>
                <th scope="row">Not yet reviewed</th>
                <td className="num">{pack.totals.pending}</td>
              </tr>
              <tr className="total">
                <th scope="row">Revocations verified by import</th>
                <td className="num">
                  {pack.tickets.verified} of {pack.tickets.total}
                </td>
              </tr>
            </tbody>
          </table>
        </section>

        <section>
          <h3>Decisions by application</h3>
          <div className="table-wrap">
            <table className="ledger" data-testid="evidence-apps">
              <thead>
                <tr>
                  <th scope="col">Application</th>
                  <th scope="col" className="num">
                    Items
                  </th>
                  <th scope="col" className="num">
                    Kept
                  </th>
                  <th scope="col" className="num">
                    Modified
                  </th>
                  <th scope="col" className="num">
                    Revoked
                  </th>
                  <th scope="col" className="num">
                    Pending
                  </th>
                  <th scope="col" className="num">
                    Exceptions
                  </th>
                  <th scope="col">Reviewed by</th>
                </tr>
              </thead>
              <tbody>
                {pack.apps.map((a) => (
                  <tr key={a.appId}>
                    <td>
                      {a.name}
                      {APP_BY_ID[a.appId].ephi && <div className="sub">holds ePHI</div>}
                    </td>
                    <td className="num">{a.total}</td>
                    <td className="num">{a.certified}</td>
                    <td className="num">{a.modified}</td>
                    <td className="num">{a.revoked}</td>
                    <td className="num">{a.pending}</td>
                    <td className="num">{a.exceptions}</td>
                    <td>{a.reviewers.join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section>
          <h3>Exceptions ({pack.exceptions.length})</h3>
          {pack.exceptions.length === 0 ? (
            <p>
              None. Every item was decided, no high-risk access was kept, and every revocation was verified.
            </p>
          ) : (
            <div className="table-wrap">
              <table className="ledger" data-testid="evidence-exceptions">
                <thead>
                  <tr>
                    <th scope="col">Item</th>
                    <th scope="col">Type</th>
                    <th scope="col">Detail</th>
                  </tr>
                </thead>
                <tbody>
                  {pack.exceptions.slice(0, 60).map((e) => (
                    <tr key={`${e.itemId}-${e.kind}`}>
                      <td>
                        {e.subject}
                        <div className="sub">
                          {APP_BY_ID[e.appId].name}, {e.itemId}
                        </div>
                      </td>
                      <td>
                        {e.kind === 'certified-high-risk'
                          ? 'Kept despite risk'
                          : e.kind === 'not-reviewed'
                            ? 'Not reviewed'
                            : 'Revocation unverified'}
                      </td>
                      <td>{e.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {pack.exceptions.length > 60 && (
                <p className="fine">The remaining {pack.exceptions.length - 60} exceptions are in the CSV.</p>
              )}
            </div>
          )}
        </section>

        <section>
          <h3>Reviewers</h3>
          <div className="table-wrap">
            <table className="ledger">
              <thead>
                <tr>
                  <th scope="col">Reviewer</th>
                  <th scope="col">Role</th>
                  <th scope="col" className="num">
                    Decided
                  </th>
                  <th scope="col">Last decision</th>
                </tr>
              </thead>
              <tbody>
                {pack.reviewers.map((r) => (
                  <tr key={r.id}>
                    <td>{r.name}</td>
                    <td>{people.get(r.id)?.title}</td>
                    <td className="num">
                      {r.decided} of {r.total}
                    </td>
                    <td>{r.lastDecision ? longStamp(r.lastDecision) : 'None'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section>
          <h3>Controls this evidences</h3>
          <table className="ledger">
            <tbody>
              {MAPPING.map(([ref, title, how]) => (
                <tr key={ref}>
                  <th scope="row">
                    {ref}
                    <div className="sub">{title}</div>
                  </th>
                  <td>{how}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="statement-sign">
          <h3>Attestation</h3>
          {signed ? (
            <>
              <blockquote>{signed.statement}</blockquote>
              <p className="signature">{name(signed.by)}</p>
              <p className="fine">
                {people.get(signed.by)?.title}, signed {longStamp(signed.at)}
              </p>
              <p className="digest">Signed digest SHA-256 {signed.digest}</p>
              {tampered && (
                <p className="crit">
                  The data no longer matches the signed digest. Something changed after signing.
                </p>
              )}
            </>
          ) : (
            <>
              <p>
                Unsigned draft. The campaign owner signs when the campaign is closed, after every item has a
                decision.
              </p>
              <p className="digest" data-testid="draft-digest">
                Current digest SHA-256 {digest || 'computing'}
              </p>
            </>
          )}
        </section>
      </article>
    </div>
  );
}
