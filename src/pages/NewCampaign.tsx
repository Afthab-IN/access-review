import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useStore } from '../app/store';
import { previewScope, type ScopePreview } from '../domain/campaign';
import { APP_BY_ID, APPS, CAST } from '../domain/catalog';
import { addDays } from '../domain/dates';
import type { AppId, Campaign } from '../domain/types';
import * as repo from '../data/repo';
import { PageHeader } from '../ui/kit';

const OFFSETS = [14, 7, 3, 1, 0];
const RULE_LABEL = {
  manager: 'Line managers',
  'department-head': 'Department heads',
  'app-owner': 'Application owners',
  escalation: 'Compliance escalation',
} as const;

export default function NewCampaign() {
  const { today, run, now, db, name } = useStore();
  const nav = useNavigate();
  const [nameText, setName] = useState('Q1 2027 privileged access review');
  const [apps, setApps] = useState<AppId[]>(APPS.map((a) => a.id));
  const [scope, setScope] = useState<Campaign['scope']>('privileged-and-flagged');
  const [start, setStart] = useState(today);
  const [due, setDue] = useState(addDays(today, 21));
  const [offsets, setOffsets] = useState<number[]>([7, 3, 1, 0]);
  const [preview, setPreview] = useState<ScopePreview | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const input: repo.LaunchInput = {
    name: nameText,
    scopeAppIds: apps,
    scope,
    startDate: start,
    dueDate: due,
    reminderOffsets: offsets,
  };

  useEffect(() => {
    let live = true;
    if (!apps.length) {
      setPreview(null);
      return;
    }
    void repo
      .previewCampaign(db, {
        name: nameText,
        scopeAppIds: apps,
        scope,
        startDate: start,
        dueDate: due,
        reminderOffsets: offsets,
      })
      .then((items) => {
        if (live) setPreview(previewScope(items));
      });
    return () => {
      live = false;
    };
    // Recompute only when scope changes; name and dates do not affect the item set.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, apps, scope]);

  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  return (
    <div className="page">
      <PageHeader kicker="Campaigns" title="New campaign" />
      <form
        className="campaign-form"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          const errs = repo.validateLaunch(input);
          setErrors(errs);
          if (errs.length) return;
          const id = await run(
            (d) => repo.launchCampaign(d, input, CAST.itDirector, now()),
            'Campaign launched. Reviewers can start now.',
          );
          if (id) nav(`/campaigns/${id}`);
        }}
      >
        <div className="form-main">
          <label className="field">
            Campaign name
            <input value={nameText} onChange={(e) => setName(e.target.value)} required minLength={4} />
          </label>
          <fieldset className="field">
            <legend>Accounts to review</legend>
            <label className="radio">
              <input type="radio" name="scope" checked={scope === 'all'} onChange={() => setScope('all')} />
              Every active account (full quarterly review)
            </label>
            <label className="radio">
              <input
                type="radio"
                name="scope"
                checked={scope === 'privileged-and-flagged'}
                onChange={() => setScope('privileged-and-flagged')}
              />
              Only privileged, high-risk, shared and service accounts (focused review)
            </label>
          </fieldset>
          <fieldset className="field">
            <legend>Applications in scope</legend>
            <div className="check-grid">
              {APPS.map((a) => (
                <label key={a.id} className="check">
                  <input
                    type="checkbox"
                    checked={apps.includes(a.id)}
                    onChange={() => setApps((l) => toggle(l, a.id))}
                  />
                  <span>
                    {a.name}
                    <span className="sub">
                      {a.category}
                      {a.ephi ? ', holds ePHI' : ''}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            <div className="row-actions">
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                onClick={() => setApps(APPS.map((a) => a.id))}
              >
                Select all
              </button>
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                onClick={() => setApps(APPS.filter((a) => a.ephi).map((a) => a.id))}
              >
                Only apps with ePHI
              </button>
            </div>
          </fieldset>
          <div className="field-row">
            <label className="field">
              Starts
              <input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
            </label>
            <label className="field">
              Due
              <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            </label>
          </div>
          <fieldset className="field">
            <legend>Reminders to reviewers with pending items</legend>
            <div className="check-row">
              {OFFSETS.map((o) => (
                <label key={o} className="check">
                  <input
                    type="checkbox"
                    checked={offsets.includes(o)}
                    onChange={() => setOffsets((l) => toggle(l, o))}
                  />
                  {o === 0 ? 'On the due date' : `${o} days before`}
                </label>
              ))}
            </div>
            <p className="fine">
              An escalation to the campaign owner goes out once if anything is still pending after the due
              date.
            </p>
          </fieldset>
          {errors.length > 0 && (
            <ul className="errors" role="alert">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
          <div className="row-actions">
            <button type="submit" className="btn btn-primary" disabled={!preview?.items}>
              Launch campaign
            </button>
            <Link to="/campaigns" className="btn btn-ghost">
              Cancel
            </Link>
          </div>
        </div>
        <aside className="form-side" aria-live="polite" aria-label="Scope preview">
          <h2 className="h3">What this will create</h2>
          {!preview ? (
            <p className="muted">Choose at least one application.</p>
          ) : (
            <>
              <p className="big-figure" data-testid="preview-items">
                {preview.items}
              </p>
              <p className="figure-label">review items for {preview.reviewers} reviewers</p>
              <dl className="ledger-list">
                <div>
                  <dt>Privileged</dt>
                  <dd>{preview.privileged}</dd>
                </div>
                <div>
                  <dt>With a high-risk flag</dt>
                  <dd>{preview.flagged}</dd>
                </div>
                {(Object.keys(RULE_LABEL) as (keyof typeof RULE_LABEL)[]).map((r) => (
                  <div key={r}>
                    <dt>Routed to {RULE_LABEL[r].toLowerCase()}</dt>
                    <dd>{preview.byRule[r]}</dd>
                  </div>
                ))}
              </dl>
              <h3 className="h3">By application</h3>
              <ul className="plain">
                {Object.entries(preview.byApp).map(([id, n]) => (
                  <li key={id}>
                    {APP_BY_ID[id as AppId].name}: {n}
                  </li>
                ))}
              </ul>
              <p className="fine">
                Owner: {name(CAST.itDirector)}. Reviewers never receive their own access; those items go to
                the next person in the chain.
              </p>
            </>
          )}
        </aside>
      </form>
    </div>
  );
}
