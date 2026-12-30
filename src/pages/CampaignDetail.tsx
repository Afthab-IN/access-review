import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { STATE_LABEL, useProgress } from '../app/hooks';
import { usePack } from '../app/pack';
import { useStore } from '../app/store';
import { APP_BY_ID, CAST } from '../domain/catalog';
import { longDate, longStamp } from '../domain/dates';
import { closeBlockers, evidenceDigest } from '../domain/evidence';
import { reminderLabel, remindersDue } from '../domain/progress';
import * as repo from '../data/repo';
import { Empty, Figure, Meter, PageHeader } from '../ui/kit';

export default function CampaignDetail() {
  const { id } = useParams();
  const { data, today, name, run, now } = useStore();
  const campaign = data.campaigns.find((c) => c.id === id);
  const progress = useProgress(campaign);
  const pack = usePack(campaign);
  const [statement, setStatement] = useState(
    'I attest that every account in scope was reviewed by an appropriate reviewer, that revocations were raised as tickets, and that the exceptions listed were accepted with a documented reason.',
  );
  const [showAll, setShowAll] = useState(false);
  if (!campaign || !progress) {
    return (
      <div className="page">
        <PageHeader title="Campaign not found" />
        <Empty title="No campaign with that ID">
          <Link to="/campaigns">All campaigns</Link>
        </Empty>
      </div>
    );
  }
  const items = data.items.filter((i) => i.campaignId === campaign.id);
  const due = remindersDue(campaign, items, today);
  const blockers = closeBlockers(items);
  const events = data.events.filter((e) => e.campaignId === campaign.id).reverse();
  const lastReminder = (rid: string) => [...campaign.reminders].reverse().find((r) => r.reviewerId === rid);

  return (
    <div className="page">
      <PageHeader
        kicker={`${campaign.id} · ${longDate(campaign.startDate)} to ${longDate(campaign.dueDate)}`}
        title={campaign.name}
      >
        <Link className="btn btn-ghost" to={`/evidence/${campaign.id}`}>
          Evidence pack
        </Link>
      </PageHeader>
      <div className="figures">
        <Figure
          value={`${progress.pct}%`}
          label="Reviewed"
          note={`${progress.decided} of ${progress.total}`}
        />
        <Figure value={progress.certified} label="Certified" note={`${progress.exceptions} as exceptions`} />
        <Figure value={progress.revoked} label="Revoked" />
        <Figure value={progress.modified} label="Modified" />
        <Figure
          value={campaign.status === 'closed' ? 'Closed' : STATE_LABEL[progress.state]}
          label="Standing"
          note={
            campaign.status === 'closed'
              ? longStamp(campaign.closedAt)
              : progress.daysLeft >= 0
                ? `${progress.daysLeft} days left`
                : `${-progress.daysLeft} days overdue`
          }
          tone={progress.state === 'overdue' ? 'crit' : progress.state === 'at-risk' ? 'warn' : undefined}
        />
      </div>

      <div className="split">
        <section aria-labelledby="rev-title">
          <h2 id="rev-title" className="h2">
            Reviewers, slowest first
          </h2>
          <div className="table-wrap">
            <table className="ledger" data-testid="reviewer-table">
              <thead>
                <tr>
                  <th scope="col">Reviewer</th>
                  <th scope="col" className="num">
                    Items
                  </th>
                  <th scope="col">Done</th>
                  <th scope="col">Last reminder</th>
                </tr>
              </thead>
              <tbody>
                {progress.byReviewer.map((r) => {
                  const lr = lastReminder(r.reviewerId);
                  return (
                    <tr key={r.reviewerId}>
                      <td>
                        <Link to={`/inbox?as=${r.reviewerId}`}>{name(r.reviewerId)}</Link>
                        {r.delegatedIn > 0 && <div className="sub">{r.delegatedIn} delegated in</div>}
                      </td>
                      <td className="num">{r.total}</td>
                      <td className="cell-meter">
                        <Meter
                          pct={r.pct}
                          label={`${name(r.reviewerId)} progress`}
                          tone={r.pct === 100 ? 'ok' : 'brass'}
                        />
                        <span className="sub">
                          {r.pct}%, {r.pending} pending
                        </span>
                      </td>
                      <td>
                        {lr ? (
                          `${reminderLabel(lr.offset)}, ${longDate(lr.sentAt)}`
                        ) : (
                          <span className="muted">None</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
        <div className="stack">
          <section aria-labelledby="rem-title" className="panel">
            <h2 id="rem-title" className="h3">
              Reminders
            </h2>
            <p className="fine">
              Schedule: {campaign.reminderOffsets.map(reminderLabel).join(', ')}, then an overdue escalation.
            </p>
            {campaign.status === 'closed' ? (
              <p className="muted">Campaign closed.</p>
            ) : due.length === 0 ? (
              <p data-testid="reminders-due">No reminders due on {longDate(today)}.</p>
            ) : (
              <>
                <p data-testid="reminders-due">
                  {due.length} reviewer{due.length === 1 ? '' : 's'} due a reminder today (
                  {reminderLabel(due[0]!.offset).toLowerCase()}).
                </p>
                <ul className="plain">
                  {due.slice(0, 6).map((d) => (
                    <li key={d.reviewerId}>
                      {name(d.reviewerId)}: {d.pending} pending
                    </li>
                  ))}
                  {due.length > 6 && <li className="muted">and {due.length - 6} more</li>}
                </ul>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() =>
                    run(
                      (db) => repo.sendReminders(db, campaign.id, CAST.itDirector, now(), today),
                      (n) => `Sent ${n} reminder${n === 1 ? '' : 's'}.`,
                    )
                  }
                >
                  Send reminders
                </button>
              </>
            )}
          </section>
          <section aria-labelledby="app-title" className="panel">
            <h2 id="app-title" className="h3">
              By application
            </h2>
            <ul className="app-progress">
              {progress.byApp.map((a) => (
                <li key={a.appId}>
                  <span>{APP_BY_ID[a.appId].name}</span>
                  <Meter
                    pct={a.pct}
                    label={`${APP_BY_ID[a.appId].name} progress`}
                    tone={a.pct === 100 ? 'ok' : 'brass'}
                  />
                  <span className="num">
                    {a.decided}/{a.total}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>

      <section className="panel signoff" aria-labelledby="close-title">
        <h2 id="close-title" className="h3">
          Close and sign
        </h2>
        {campaign.signoff ? (
          <div data-testid="signed">
            <p>
              Signed by {name(campaign.signoff.by)} on {longStamp(campaign.signoff.at)}.
            </p>
            <p className="digest">SHA-256 {campaign.signoff.digest}</p>
            <blockquote>{campaign.signoff.statement}</blockquote>
          </div>
        ) : blockers.length ? (
          <p data-testid="close-blocked">
            {blockers.join(' ')} Closing locks the decisions and signs the evidence pack, so every item must
            be decided first.
          </p>
        ) : (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!pack) return;
              const digest = await evidenceDigest(pack);
              await run(
                (db) => repo.closeCampaign(db, campaign.id, campaign.ownerId, now(), digest, statement),
                'Campaign closed and signed.',
              );
            }}
          >
            <label className="field">
              Attestation by {name(campaign.ownerId)}
              <textarea rows={3} value={statement} onChange={(e) => setStatement(e.target.value)} />
            </label>
            <p className="fine">
              Signing records a SHA-256 digest of the evidence CSV. Any later change to a decision would
              produce a different digest.
            </p>
            <button type="submit" className="btn btn-primary">
              Close campaign and sign
            </button>
          </form>
        )}
      </section>

      <section aria-labelledby="trail-title">
        <h2 id="trail-title" className="h2">
          Activity trail
        </h2>
        <ol className="journal">
          {(showAll ? events : events.slice(0, 15)).map((e) => (
            <li key={e.seq}>
              <time>{longStamp(e.at)}</time>
              <span>{e.text}</span>
              <span className="muted">{name(e.actorId)}</span>
            </li>
          ))}
        </ol>
        {events.length > 15 && (
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => setShowAll((s) => !s)}>
            {showAll ? 'Show fewer' : `Show all ${events.length} entries`}
          </button>
        )}
      </section>
    </div>
  );
}
