import { Link } from 'react-router-dom';
import { STATE_LABEL, useFocusCampaign, useProgress } from '../app/hooks';
import { useStore } from '../app/store';
import { FLAG_INFO, SEVERITY_RANK } from '../domain/catalog';
import { longDate, longStamp } from '../domain/dates';
import { loopStats } from '../domain/revocation';
import type { FlagCode } from '../domain/types';
import * as repo from '../data/repo';
import { Figure, Meter, PageHeader, SeverityTag } from '../ui/kit';

export default function Ledger() {
  const { data, analysis, today, run, name } = useStore();
  const campaign = useFocusCampaign();
  const progress = useProgress(campaign);
  const loop = loopStats(data.tickets, today);
  const exposures = (Object.keys(analysis.flagCounts) as FlagCode[])
    .filter((c) => (analysis.flagCounts[c] ?? 0) > 0)
    .sort(
      (a, b) =>
        SEVERITY_RANK[FLAG_INFO[b].severity] - SEVERITY_RANK[FLAG_INFO[a].severity] ||
        (analysis.flagCounts[b] ?? 0) - (analysis.flagCounts[a] ?? 0),
    );
  const active = analysis.findings.filter((f) => f.account.status === 'active');
  const cls = (c: string) => active.filter((f) => f.correlation.accountClass === c).length;
  const humans = active.filter((f) => f.correlation.accountClass === 'human');
  const autoHigh = humans.filter(
    (f) => f.correlation.band === 'high' && f.correlation.method !== 'manual',
  ).length;

  return (
    <div className="page">
      <PageHeader kicker={`Statement of access as of ${longDate(today)}`} title="The ledger" />

      {!data.meta.startDismissed && (
        <section className="start" aria-labelledby="start-title">
          <div className="start-intro">
            <h2 id="start-title">Start here</h2>
            <p>
              Every quarter a healthcare organisation has to prove that everyone who can reach patient or
              financial data still should. HIPAA and SOC 2 auditors ask for that proof. This tool runs the
              whole review for Cedarline Health, a fictional group of nine clinics and 162 staff.
            </p>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => run((db) => repo.setMeta(db, 'startDismissed', '1'))}
            >
              Hide this panel
            </button>
          </div>
          <ol className="start-steps">
            <li>
              <Link to="/identities">Match</Link>
              <p>
                {data.accounts.length} accounts from 12 applications are matched to the HR roster by email,
                username and fuzzy name, each with a confidence score.
              </p>
            </li>
            <li>
              <Link to="/findings">Flag</Link>
              <p>
                Leavers still active, orphaned and shared logins, dormant access, access kept after a
                transfer, and toxic combinations.
              </p>
            </li>
            <li>
              <Link to="/inbox">Review</Link>
              <p>
                Managers and app owners certify, modify or revoke each account. Risky and privileged items
                need a written reason.
              </p>
            </li>
            <li>
              <Link to="/revocations">Close the loop</Link>
              <p>
                Every revoke becomes a ticket. The next import from the app proves the access is really gone,
                or reopens it.
              </p>
            </li>
            <li>
              <Link to="/evidence">Prove it</Link>
              <p>
                A signed evidence pack for the auditor: decisions per app, who reviewed, exceptions, as a
                printable statement and CSV.
              </p>
            </li>
          </ol>
        </section>
      )}

      {campaign && progress && (
        <section className="standing" aria-labelledby="standing-title">
          <div className="section-head">
            <h2 id="standing-title">{campaign.name}</h2>
            <span className={`state state-${progress.state}`} data-testid="campaign-state">
              {STATE_LABEL[progress.state]}
            </span>
          </div>
          <div className="figures">
            <Figure
              value={<span data-testid="ledger-pct">{progress.pct}%</span>}
              label="Reviewed"
              note={`${progress.decided} of ${progress.total} items`}
            />
            <Figure
              value={progress.pending}
              label="Awaiting a decision"
              note={
                progress.pending ? `${progress.requiredPerDay} a day to finish on time` : 'Ready to close'
              }
            />
            <Figure
              value={progress.daysLeft < 0 ? `${-progress.daysLeft}` : progress.daysLeft}
              label={progress.daysLeft < 0 ? 'Days overdue' : 'Days left'}
              note={`Due ${longDate(campaign.dueDate)}`}
              tone={progress.daysLeft < 0 ? 'crit' : undefined}
            />
            <Figure
              value={progress.revoked + progress.modified}
              label="Access removed or cut back"
              note={`${progress.exceptions} kept as exceptions`}
            />
          </div>
          <div className="standing-bar">
            <Meter pct={progress.pct} label="Share of items reviewed" />
            <span
              className="meter-marker"
              style={{ left: `${Math.round(progress.timeElapsed * 100)}%` }}
              aria-hidden="true"
            />
            <p className="fine">
              Bar: items decided. Tick: share of the review window already used (
              {Math.round(progress.timeElapsed * 100)}%). Owner {name(campaign.ownerId)}.
            </p>
          </div>
          <div className="row-actions">
            <Link className="btn btn-primary" to="/inbox">
              Open reviewer inbox
            </Link>
            <Link className="btn btn-ghost" to={`/campaigns/${campaign.id}`}>
              Campaign detail
            </Link>
          </div>
        </section>
      )}

      <div className="split">
        <section aria-labelledby="exposure-title">
          <h2 id="exposure-title" className="h2">
            Exposures today
          </h2>
          <div className="table-wrap">
            <table className="ledger">
              <thead>
                <tr>
                  <th scope="col">Finding</th>
                  <th scope="col">Severity</th>
                  <th scope="col" className="num">
                    Accounts
                  </th>
                </tr>
              </thead>
              <tbody>
                {exposures.map((c) => (
                  <tr key={c}>
                    <td>
                      <Link to={`/findings?flag=${c}`}>{FLAG_INFO[c].title}</Link>
                      <div className="sub">{FLAG_INFO[c].why}</div>
                    </td>
                    <td>
                      <SeverityTag severity={FLAG_INFO[c].severity} />
                    </td>
                    <td className="num" data-testid={`exposure-${c}`}>
                      {analysis.flagCounts[c]}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="stack">
          <section aria-labelledby="loop-title">
            <h2 id="loop-title" className="h2">
              Revocation loop
            </h2>
            <dl className="ledger-list">
              <div>
                <dt>Open with the app owner</dt>
                <dd>{loop.open}</dd>
              </div>
              <div>
                <dt>Marked done, awaiting import</dt>
                <dd>{loop.actioned}</dd>
              </div>
              <div>
                <dt>Failed the import check</dt>
                <dd className={loop.failed ? 'crit' : ''}>{loop.failed}</dd>
              </div>
              <div>
                <dt>Verified removed</dt>
                <dd className="ok">{loop.verified}</dd>
              </div>
              <div>
                <dt>Past their SLA</dt>
                <dd className={loop.overdue ? 'crit' : ''}>{loop.overdue}</dd>
              </div>
            </dl>
            <Link to="/revocations" className="more">
              Work the revocation queue
            </Link>
          </section>
          <section aria-labelledby="cover-title">
            <h2 id="cover-title" className="h2">
              Correlation coverage
            </h2>
            <dl className="ledger-list">
              <div>
                <dt>Active accounts</dt>
                <dd>{active.length}</dd>
              </div>
              <div>
                <dt>Matched automatically, high confidence</dt>
                <dd>{autoHigh}</dd>
              </div>
              <div>
                <dt>Matched, needs confirming</dt>
                <dd>{humans.filter((f) => f.correlation.band === 'medium').length}</dd>
              </div>
              <div>
                <dt>Shared and service logins</dt>
                <dd>{cls('shared') + cls('service')}</dd>
              </div>
              <div>
                <dt>Orphaned or outside domain</dt>
                <dd className="crit">{cls('orphan') + cls('external')}</dd>
              </div>
            </dl>
            <Link to="/identities" className="more">
              Inspect correlation
            </Link>
          </section>
        </div>
      </div>

      <section aria-labelledby="recent-title">
        <h2 id="recent-title" className="h2">
          Recent entries
        </h2>
        <ol className="journal">
          {data.events
            .slice(-8)
            .reverse()
            .map((e) => (
              <li key={e.seq}>
                <time>{longStamp(e.at)}</time>
                <span>{e.text}</span>
                <span className="muted">{name(e.actorId)}</span>
              </li>
            ))}
        </ol>
      </section>
    </div>
  );
}
