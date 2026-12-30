import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { longDate } from '../domain/dates';
import * as repo from '../data/repo';
import { Dialog, Notices, Seal } from '../ui/kit';
import { useStore } from './store';

const NAV = [
  { to: '/', label: 'Ledger', n: 'I', end: true },
  { to: '/identities', label: 'Identities', n: 'II' },
  { to: '/findings', label: 'Findings', n: 'III' },
  { to: '/campaigns', label: 'Campaigns', n: 'IV' },
  { to: '/inbox', label: 'Reviewer inbox', n: 'V' },
  { to: '/revocations', label: 'Revocations', n: 'VI' },
  { to: '/evidence', label: 'Evidence pack', n: 'VII' },
];

export function Shell({ children }: { children: ReactNode }) {
  const { today, data, run } = useStore();
  const [menu, setMenu] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const loc = useLocation();
  useEffect(() => setMenu(false), [loc.pathname]);
  const offset = data.meta.clockOffset;

  return (
    <div className="shell">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <aside className={`rail${menu ? ' rail-open' : ''}`}>
        <div className="rail-top">
          <NavLink to="/" className="brand" aria-label="Access Review home">
            <Seal size={38} />
            <span className="brand-text">
              <span className="brand-org">Cedarline Health</span>
              <span className="brand-name">Access Review</span>
            </span>
          </NavLink>
          <button
            type="button"
            className="btn btn-quiet menu-btn"
            aria-expanded={menu}
            aria-controls="rail-nav"
            onClick={() => setMenu((m) => !m)}
          >
            Menu
          </button>
        </div>
        <div className="rail-body" id="rail-nav">
          <nav aria-label="Main">
            <ol className="nav">
              {NAV.map((n) => (
                <li key={n.to}>
                  <NavLink
                    to={n.to}
                    end={n.end}
                    className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
                  >
                    <span className="nav-n" aria-hidden="true">
                      {n.n}
                    </span>
                    {n.label}
                  </NavLink>
                </li>
              ))}
            </ol>
          </nav>
          <section className="clock" aria-label="Demo clock">
            <p className="clock-label">Demo date</p>
            <p className="clock-date" data-testid="demo-date">
              {longDate(today)}
            </p>
            <div className="clock-actions">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() =>
                  run(
                    (db) => repo.setMeta(db, 'clockOffset', String(offset + 1)),
                    'Clock moved forward one day.',
                  )
                }
              >
                Next day
              </button>
              {offset !== 0 && (
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  onClick={() =>
                    run((db) => repo.setMeta(db, 'clockOffset', '0'), 'Clock reset to 15 Dec 2026.')
                  }
                >
                  Reset clock
                </button>
              )}
            </div>
          </section>
          <div className="rail-foot">
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => setConfirmReset(true)}>
              Reset demo data
            </button>
            <p className="rail-credit">
              Built by <a href="https://afthab-in.github.io/">Syed Afthab</a>. Fictional company, synthetic
              data, stored only in this browser.
            </p>
          </div>
        </div>
      </aside>
      <main id="main" tabIndex={-1}>
        {children}
      </main>
      <Notices />
      <Dialog open={confirmReset} title="Reset demo data?" onClose={() => setConfirmReset(false)}>
        <p>
          This puts every decision, ticket, import and link back to the seeded state of 15 December 2026.
          Anything you changed in this browser is discarded.
        </p>
        <div className="row-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={async () => {
              setConfirmReset(false);
              await run((db) => repo.reseed(db), 'Demo data reset.');
            }}
          >
            Reset everything
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => setConfirmReset(false)}>
            Keep my changes
          </button>
        </div>
      </Dialog>
    </div>
  );
}
