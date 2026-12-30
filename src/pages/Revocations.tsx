import { useState } from 'react';
import { useStore } from '../app/store';
import { APP_BY_ID, CAST } from '../domain/catalog';
import { longDate, longStamp } from '../domain/dates';
import { isOverdue, loopStats } from '../domain/revocation';
import type { TicketStatus } from '../domain/types';
import * as repo from '../data/repo';
import { Dialog, Empty, Figure, PageHeader, TicketTag } from '../ui/kit';

type Filter = 'working' | TicketStatus | 'all';

export default function Revocations() {
  const { data, today, name, run, now } = useStore();
  const [filter, setFilter] = useState<Filter>('working');
  const [last, setLast] = useState<Awaited<ReturnType<typeof repo.runImport>> | null>(null);
  const stats = loopStats(data.tickets, today);
  const accounts = new Map(data.accounts.map((a) => [a.id, a]));
  const items = new Map(data.items.map((i) => [i.id, i]));
  const rows = data.tickets
    .filter((t) =>
      filter === 'all' ? true : filter === 'working' ? t.status !== 'verified' : t.status === filter,
    )
    .sort((a, b) => b.seq - a.seq);

  return (
    <div className="page">
      <PageHeader kicker="Closed loop: decision, ticket, change, verified by import" title="Revocations">
        <button
          type="button"
          className="btn btn-primary"
          onClick={async () => {
            const r = await run((db) => repo.runImport(db, CAST.itDirector, now()));
            if (r) setLast(r);
          }}
        >
          Run next import
        </button>
      </PageHeader>
      <p className="lede">
        A revoke is not done when someone says it is done. Each night the apps export their accounts; this
        page checks every ticket against that export. A ticket only closes when the account is really gone or
        the role really removed.
      </p>
      <div className="figures">
        <Figure value={stats.open} label="Open" note="with the app owner" />
        <Figure value={stats.actioned} label="Awaiting import" note="marked done, unproven" />
        <Figure
          value={stats.failed}
          label="Failed check"
          note="still present after import"
          tone={stats.failed ? 'crit' : undefined}
        />
        <Figure
          value={stats.verified}
          label="Verified"
          note={`${stats.closedPct}% of all tickets`}
          tone="ok"
        />
        <Figure value={stats.overdue} label="Past SLA" tone={stats.overdue ? 'warn' : undefined} />
      </div>

      <div className="tabs" role="tablist" aria-label="Filter tickets">
        {(
          [
            ['working', 'Not yet verified'],
            ['open', 'Open'],
            ['actioned', 'Awaiting import'],
            ['failed', 'Failed check'],
            ['verified', 'Verified'],
            ['all', 'All'],
          ] as [Filter, string][]
        ).map(([v, l]) => (
          <button
            key={v}
            type="button"
            role="tab"
            className="tab"
            aria-selected={filter === v}
            onClick={() => setFilter(v)}
          >
            {l}
          </button>
        ))}
      </div>

      {rows.length === 0 ? (
        <Empty title={filter === 'working' ? 'Every ticket is verified' : 'No tickets here'}>
          {filter === 'working'
            ? 'The loop is closed: every revocation has been proven by an import.'
            : 'Revoke or modify decisions in the reviewer inbox create tickets.'}
        </Empty>
      ) : (
        <div className="table-wrap">
          <table className="ledger" data-testid="ticket-table">
            <thead>
              <tr>
                <th scope="col">Ticket</th>
                <th scope="col">Change</th>
                <th scope="col">Assignee</th>
                <th scope="col">Due</th>
                <th scope="col">Status</th>
                <th scope="col">
                  <span className="sr-only">Action</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => {
                const acct = accounts.get(t.accountId);
                const item = items.get(t.itemId);
                const late = isOverdue(t, today);
                return (
                  <tr key={t.id} data-testid={`ticket-${t.id}`}>
                    <td>
                      <span className="acct">{t.id}</span>
                      <div className="sub">opened {longDate(t.createdAt)}</div>
                    </td>
                    <td>
                      {t.action === 'disable' ? 'Disable' : `Remove ${t.rolesToRemove.join(', ')} from`}{' '}
                      <span className="acct">{acct?.username ?? t.accountId}</span> in{' '}
                      {APP_BY_ID[t.appId].name}
                      <div className="sub">
                        {item?.subject}.{' '}
                        {APP_BY_ID[t.appId].provisioning === 'scim'
                          ? 'Directory-provisioned (SCIM)'
                          : 'Manual app'}
                        {t.note && <span className="crit"> {t.note}</span>}
                      </div>
                    </td>
                    <td>{name(t.assigneeId)}</td>
                    <td className={late ? 'crit' : ''}>
                      {longDate(t.dueDate)}
                      {late && <div className="sub crit">Past SLA</div>}
                    </td>
                    <td>
                      <TicketTag status={t.status} />
                      {t.status === 'verified' && <div className="sub">{longStamp(t.verifiedAt)}</div>}
                      {t.attempts > 1 && <div className="sub">attempt {t.attempts}</div>}
                    </td>
                    <td>
                      {(t.status === 'open' || t.status === 'failed') && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() =>
                            run(
                              (db) => repo.markTicketDone(db, t.id, t.assigneeId, now()),
                              `${t.id} marked done. Run the next import to verify it.`,
                            )
                          }
                          aria-label={`Mark ${t.id} done`}
                        >
                          {t.status === 'failed' ? 'Redo and mark done' : 'Mark done'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <h2 className="h2">Import history</h2>
      <ol className="journal">
        {[...data.imports].reverse().map((r) => (
          <li key={r.id}>
            <time>{longStamp(r.at)}</time>
            <span>
              {r.id}: checked {r.checked} tickets, {r.verified} verified, {r.failed} failed,{' '}
              {r.changedAccounts} accounts changed.
            </span>
          </li>
        ))}
      </ol>

      <Dialog open={!!last} title={last ? `Import ${last.id} complete` : ''} onClose={() => setLast(null)}>
        {last && (
          <div data-testid="import-result">
            <p>
              Checked {last.checked} unverified ticket{last.checked === 1 ? '' : 's'} against the fresh
              export. {last.verified} verified, {last.failed} failed.
            </p>
            {last.failed > 0 && (
              <p className="crit">
                {last.failedIds.join(', ')} still show{last.failed === 1 ? 's' : ''} access. The app owner
                marked it done, but the change did not stick. It is back in the queue.
              </p>
            )}
            <button type="button" className="btn btn-primary" onClick={() => setLast(null)}>
              Done
            </button>
          </div>
        )}
      </Dialog>
    </div>
  );
}
