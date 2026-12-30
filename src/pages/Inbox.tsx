import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useStore } from '../app/store';
import { APP_BY_ID, CAST, FLAG_INFO, SEVERITY_RANK } from '../domain/catalog';
import { longDate } from '../domain/dates';
import { BULK_LIMIT, canUndo, MIN_REASON, reasonRequired, validateDecision } from '../domain/decisions';
import { hasHighRisk, worstSeverity } from '../domain/flags';
import type { DecisionKind, ReviewItem } from '../domain/types';
import * as repo from '../data/repo';
import { DecisionStamp, Dialog, Empty, FlagChips, PageHeader } from '../ui/kit';

type View = 'pending' | 'decided' | 'all';
const ASSIGN = {
  manager: 'as manager',
  'department-head': 'as department head',
  'app-owner': 'as app owner',
  escalation: 'by escalation',
} as const;

export default function Inbox() {
  const { data, name, run, now, people } = useStore();
  const [params, setParams] = useSearchParams();
  const active = new Set(data.campaigns.filter((c) => c.status === 'active').map((c) => c.id));
  const live = data.items.filter((i) => active.has(i.campaignId));

  const reviewers = useMemo(() => {
    const m = new Map<string, { total: number; pending: number }>();
    for (const i of live) {
      const r = m.get(i.reviewerId) ?? { total: 0, pending: 0 };
      r.total += 1;
      if (!i.decision) r.pending += 1;
      m.set(i.reviewerId, r);
    }
    return [...m].sort((a, b) => name(a[0]).localeCompare(name(b[0])));
  }, [live, name]);

  const as = params.get('as') ?? data.meta.reviewerAs ?? CAST.frontDeskManager;
  const me = reviewers.some(([id]) => id === as) ? as : (reviewers[0]?.[0] ?? as);
  const [view, setView] = useState<View>('pending');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deciding, setDeciding] = useState<{ item: ReviewItem; kind: DecisionKind } | null>(null);
  const [bulkRevoke, setBulkRevoke] = useState(false);
  const [delegating, setDelegating] = useState(false);
  const [result, setResult] = useState<{ title: string; lines: string[] } | null>(null);

  const mine = live.filter((i) => i.reviewerId === me);
  const shown = mine
    .filter((i) => (view === 'pending' ? !i.decision : view === 'decided' ? !!i.decision : true))
    .sort((a, b) => {
      const sa = worstSeverity(a.flags);
      const sb = worstSeverity(b.flags);
      return (
        (sb ? SEVERITY_RANK[sb] : 0) - (sa ? SEVERITY_RANK[sa] : 0) ||
        Number(b.privileged) - Number(a.privileged) ||
        a.subject.localeCompare(b.subject)
      );
    });
  const pendingCount = mine.filter((i) => !i.decision).length;
  const me_ = people.get(me);

  const switchTo = (id: string) => {
    setSelected(new Set());
    setParams({ as: id });
    void run((db) => repo.setMeta(db, 'reviewerAs', id));
  };
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const pendingShown = shown.filter((i) => !i.decision);
  const allSelected = pendingShown.length > 0 && pendingShown.every((i) => selected.has(i.id));

  const quickCertify = (item: ReviewItem) => {
    if (reasonRequired(item, 'certify')) setDeciding({ item, kind: 'certify' });
    else
      void run(
        (db) => repo.decide(db, item.id, { kind: 'certify', reason: '' }, me, now()),
        `Certified ${item.subject}.`,
      );
  };

  const bulkCertify = async () => {
    const r = await run((db) => repo.bulkDecide(db, [...selected], 'certify', '', me, now()));
    if (!r) return;
    setSelected(new Set());
    setResult({
      title: `Certified ${r.applied} item${r.applied === 1 ? '' : 's'}`,
      lines: r.skipped.length ? r.skipped.map((s) => `${s.subject}: ${s.reason}`) : ['Nothing was skipped.'],
    });
  };

  return (
    <div className="page">
      <PageHeader kicker={me_ ? `${me_.title}, ${me_.department}` : 'Reviewer'} title="Reviewer inbox" />
      <div className="persona">
        <label>
          Reviewing as
          <select value={me} onChange={(e) => switchTo(e.target.value)} data-testid="reviewer-select">
            {reviewers.map(([id, r]) => (
              <option key={id} value={id}>
                {name(id)} ({r.pending} pending)
              </option>
            ))}
          </select>
        </label>
        <p className="fine">
          This demo lets you act as any reviewer. In production each reviewer signs in and sees only their own
          items. Nobody is ever assigned their own access.
        </p>
      </div>

      <div className="inbox-bar">
        <div className="tabs" role="tablist" aria-label="Filter items">
          {(['pending', 'decided', 'all'] as View[]).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              className="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
            >
              {v === 'pending'
                ? `Pending (${pendingCount})`
                : v === 'decided'
                  ? `Decided (${mine.length - pendingCount})`
                  : `All (${mine.length})`}
            </button>
          ))}
        </div>
        <div className="bulk" aria-label="Bulk actions">
          <span className="fine" data-testid="selected-count">
            {selected.size} selected
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={!selected.size}
            onClick={bulkCertify}
          >
            Certify selected
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={!selected.size}
            onClick={() => setBulkRevoke(true)}
          >
            Revoke selected
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={!pendingCount}
            onClick={() => setDelegating(true)}
          >
            Delegate
          </button>
        </div>
      </div>
      <p className="fine">
        Bulk certify skips privileged and high-risk items, and takes at most {BULK_LIMIT} at a time. Riskiest
        items are listed first.
      </p>

      {mine.length === 0 ? (
        <Empty title="No review items for this person">Choose another reviewer above.</Empty>
      ) : shown.length === 0 ? (
        <Empty title={view === 'pending' ? 'All caught up' : 'Nothing decided yet'}>
          {view === 'pending'
            ? 'Every item assigned to this reviewer has a decision.'
            : 'Decisions appear here once made.'}
        </Empty>
      ) : (
        <div className="table-wrap">
          <table className="ledger inbox" data-testid="inbox-table">
            <thead>
              <tr>
                <th scope="col" className="cell-check">
                  <input
                    type="checkbox"
                    aria-label="Select all pending items shown"
                    checked={allSelected}
                    onChange={() =>
                      setSelected(allSelected ? new Set() : new Set(pendingShown.map((i) => i.id)))
                    }
                  />
                </th>
                <th scope="col">Who</th>
                <th scope="col">Access</th>
                <th scope="col">Flags</th>
                <th scope="col">Last sign-in</th>
                <th scope="col">Decision</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((i) => {
                const subj = i.identityId ? people.get(i.identityId) : undefined;
                const ticket = data.tickets.find((t) => t.itemId === i.id);
                return (
                  <tr
                    key={i.id}
                    className={hasHighRisk(i.flags) && !i.decision ? 'risk' : ''}
                    data-testid={`item-${i.accountId}`}
                  >
                    <td className="cell-check">
                      {!i.decision && (
                        <input
                          type="checkbox"
                          aria-label={`Select ${i.subject} in ${APP_BY_ID[i.appId].name}`}
                          checked={selected.has(i.id)}
                          onChange={() => toggle(i.id)}
                        />
                      )}
                    </td>
                    <td>
                      {subj ? <Link to={`/people/${subj.id}`}>{i.subject}</Link> : <span>{i.subject}</span>}
                      <div className="sub">
                        {subj
                          ? `${subj.title}${subj.status === 'terminated' ? ', left' : ''}`
                          : `${i.accountClass} account`}
                        {i.delegatedFromId && `; delegated by ${name(i.delegatedFromId)}`}
                      </div>
                    </td>
                    <td>
                      {APP_BY_ID[i.appId].name}
                      <div className="sub">
                        {i.roles.join(', ')} ({ASSIGN[i.assignment]})
                      </div>
                    </td>
                    <td>
                      <FlagChips flags={i.flags} max={3} />
                    </td>
                    <td>{longDate(i.lastLogin)}</td>
                    <td className="cell-actions">
                      {i.decision ? (
                        <>
                          <DecisionStamp decision={i.decision} />
                          {canUndo(i, ticket, false) && i.decision.decidedBy === me && (
                            <button
                              type="button"
                              className="btn btn-quiet btn-sm"
                              onClick={() =>
                                run((db) => repo.undoDecision(db, i.id, me, now()), 'Decision withdrawn.')
                              }
                            >
                              Undo
                            </button>
                          )}
                        </>
                      ) : (
                        <span className="decide">
                          <button
                            type="button"
                            className="btn btn-sm btn-certify"
                            onClick={() => quickCertify(i)}
                            aria-label={`Certify ${i.subject} in ${APP_BY_ID[i.appId].name}`}
                          >
                            Certify
                          </button>
                          {i.roles.length > 1 && (
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              onClick={() => setDeciding({ item: i, kind: 'modify' })}
                              aria-label={`Modify ${i.subject} in ${APP_BY_ID[i.appId].name}`}
                            >
                              Modify
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-sm btn-revoke"
                            onClick={() => setDeciding({ item: i, kind: 'revoke' })}
                            aria-label={`Revoke ${i.subject} in ${APP_BY_ID[i.appId].name}`}
                          >
                            Revoke
                          </button>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {deciding && (
        <DecisionDialog
          item={deciding.item}
          kind={deciding.kind}
          actorId={me}
          onClose={() => setDeciding(null)}
        />
      )}
      {bulkRevoke && (
        <BulkRevokeDialog
          count={selected.size}
          onClose={() => setBulkRevoke(false)}
          onSubmit={async (reason) => {
            const r = await run((db) => repo.bulkDecide(db, [...selected], 'revoke', reason, me, now()));
            setBulkRevoke(false);
            if (!r) return;
            setSelected(new Set());
            setResult({
              title: `Revoked ${r.applied} item${r.applied === 1 ? '' : 's'}`,
              lines: r.skipped.length
                ? r.skipped.map((s) => `${s.subject}: ${s.reason}`)
                : ['Tickets were opened for every revoke.'],
            });
          }}
        />
      )}
      {delegating && (
        <DelegateDialog
          fromId={me}
          selectedIds={[...selected]}
          pendingIds={mine.filter((i) => !i.decision).map((i) => i.id)}
          onClose={() => setDelegating(false)}
          onDone={(lines, title) => {
            setDelegating(false);
            setSelected(new Set());
            setResult({ title, lines });
          }}
        />
      )}
      <Dialog open={!!result} title={result?.title ?? ''} onClose={() => setResult(null)}>
        <ul className="plain" data-testid="bulk-result">
          {result?.lines.map((l, k) => (
            <li key={k}>{l}</li>
          ))}
        </ul>
        <button type="button" className="btn btn-primary" onClick={() => setResult(null)}>
          Done
        </button>
      </Dialog>
    </div>
  );
}

function DecisionDialog({
  item,
  kind,
  actorId,
  onClose,
}: {
  item: ReviewItem;
  kind: DecisionKind;
  actorId: string;
  onClose: () => void;
}) {
  const { run, now } = useStore();
  const [reason, setReason] = useState('');
  const [remove, setRemove] = useState<string[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const need = reasonRequired(item, kind);
  const verb = { certify: 'Certify', revoke: 'Revoke', modify: 'Modify' }[kind];
  const app = APP_BY_ID[item.appId];

  return (
    <Dialog open title={`${verb}: ${item.subject} in ${app.name}`} onClose={onClose}>
      <form
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          const input = { kind, reason, removeRoles: remove };
          const errs = validateDecision(item, input, actorId);
          setErrors(errs);
          if (errs.length) return;
          const t = await run(
            (db) => repo.decide(db, item.id, input, actorId, now()),
            (tk) => (tk ? `${verb} recorded. ${tk.id} opened for ${app.name}.` : `${verb} recorded.`),
          );
          if (t !== undefined) onClose();
        }}
      >
        <p>
          Current roles: <strong>{item.roles.join(', ')}</strong>
        </p>
        {item.flags.length > 0 && (
          <ul className="flag-list">
            {item.flags.map((f, k) => (
              <li key={k}>
                <strong>{FLAG_INFO[f.code].title}:</strong> {f.detail}
              </li>
            ))}
          </ul>
        )}
        {kind === 'modify' && (
          <fieldset className="field">
            <legend>Roles to remove</legend>
            {item.roles.map((r) => (
              <label key={r} className="check">
                <input
                  type="checkbox"
                  checked={remove.includes(r)}
                  onChange={() => setRemove((l) => (l.includes(r) ? l.filter((x) => x !== r) : [...l, r]))}
                />
                {r}
              </label>
            ))}
          </fieldset>
        )}
        {kind === 'revoke' && (
          <p className="fine">
            Revoking disables the account. A ticket goes to the app owner and the next import must show it
            gone.
          </p>
        )}
        <label className="field">
          Reason {need ? '(required)' : '(optional)'}
          <textarea
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-describedby="reason-help"
          />
        </label>
        <p id="reason-help" className="fine">
          {need ?? 'A short note helps the auditor.'} {need && `At least ${MIN_REASON} characters.`}
        </p>
        {errors.length > 0 && (
          <ul className="errors" role="alert">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}
        <div className="row-actions">
          <button type="submit" className={`btn ${kind === 'revoke' ? 'btn-revoke' : 'btn-primary'}`}>
            Record {verb.toLowerCase()}
          </button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function BulkRevokeDialog({
  count,
  onClose,
  onSubmit,
}: {
  count: number;
  onClose: () => void;
  onSubmit: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  const short = reason.trim().length < MIN_REASON;
  return (
    <Dialog open title={`Revoke ${count} selected item${count === 1 ? '' : 's'}`} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!short) onSubmit(reason);
        }}
      >
        <label className="field">
          One reason for all of them (required)
          <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        <p className="fine">At least {MIN_REASON} characters. Each revoke opens its own ticket.</p>
        <div className="row-actions">
          <button type="submit" className="btn btn-revoke" disabled={short}>
            Revoke selected
          </button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function DelegateDialog({
  fromId,
  selectedIds,
  pendingIds,
  onClose,
  onDone,
}: {
  fromId: string;
  selectedIds: string[];
  pendingIds: string[];
  onClose: () => void;
  onDone: (lines: string[], title: string) => void;
}) {
  const { data, run, now, name } = useStore();
  const [to, setTo] = useState('');
  const [which, setWhich] = useState<'selected' | 'all'>(selectedIds.length ? 'selected' : 'all');
  const staff = data.identities
    .filter((p) => p.status === 'active' && p.id !== fromId)
    .sort((a, b) => a.lastName.localeCompare(b.lastName));
  const ids = which === 'selected' ? selectedIds : pendingIds;
  return (
    <Dialog open title="Delegate review items" onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!to) return;
          const r = await run((db) => repo.delegate(db, ids, fromId, to, now()));
          if (!r) return;
          onDone(
            [
              `${r.delegated.length} item${r.delegated.length === 1 ? '' : 's'} now with ${name(to)}.`,
              ...r.skipped.map(
                (s) => `Kept ${s.item.subject} (${APP_BY_ID[s.item.appId].name}): ${s.reason}`,
              ),
            ],
            'Delegation recorded',
          );
        }}
      >
        <fieldset className="field">
          <legend>Items</legend>
          <label className="radio">
            <input
              type="radio"
              name="which"
              checked={which === 'selected'}
              disabled={!selectedIds.length}
              onChange={() => setWhich('selected')}
            />
            The {selectedIds.length} selected
          </label>
          <label className="radio">
            <input type="radio" name="which" checked={which === 'all'} onChange={() => setWhich('all')} />
            All {pendingIds.length} pending
          </label>
        </fieldset>
        <label className="field">
          Delegate to
          <select value={to} onChange={(e) => setTo(e.target.value)} required>
            <option value="">Choose a person</option>
            {staff.map((p) => (
              <option key={p.id} value={p.id}>
                {p.lastName}, {p.firstName} ({p.title})
              </option>
            ))}
          </select>
        </label>
        <p className="fine">
          Items about the delegate’s own access stay with you. The trail records who delegated what.
        </p>
        <div className="row-actions">
          <button type="submit" className="btn btn-primary" disabled={!to || !ids.length}>
            Delegate
          </button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}
