import { useEffect, useRef, type ReactNode } from 'react';
import { FLAG_INFO } from '../domain/catalog';
import type { Decision, Flag, MatchBand, Severity, TicketStatus } from '../domain/types';
import { useStore } from '../app/store';

/** Cedarline's vault seal: a double ring with a keyhole. A simple geometric mark. */
export function Seal({ size = 40 }: { size?: number }) {
  return (
    <svg className="seal" width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <circle cx="20" cy="20" r="18.5" fill="none" stroke="currentColor" strokeWidth="1" />
      <circle
        cx="20"
        cy="20"
        r="15"
        fill="none"
        stroke="currentColor"
        strokeWidth="0.6"
        strokeDasharray="1.2 1.6"
      />
      <circle cx="20" cy="17" r="3.4" fill="currentColor" />
      <path d="M18.4 19.5 L17.4 26.5 H22.6 L21.6 19.5 Z" fill="currentColor" />
    </svg>
  );
}

export function PageHeader({
  kicker,
  title,
  children,
}: {
  kicker?: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <header className="page-head">
      {kicker && <p className="kicker">{kicker}</p>}
      <div className="page-head-row">
        <h1>{title}</h1>
        {children && <div className="page-actions">{children}</div>}
      </div>
      <div className="double-rule" aria-hidden="true" />
    </header>
  );
}

export function SeverityTag({ severity }: { severity: Severity }) {
  return <span className={`sev sev-${severity}`}>{severity}</span>;
}

export function FlagChips({ flags, max = 4 }: { flags: Flag[]; max?: number }) {
  if (!flags.length) return <span className="muted">None</span>;
  const shown = flags.slice(0, max);
  return (
    <ul className="flag-chips" aria-label="Flags">
      {shown.map((f, k) => (
        <li key={`${f.code}-${k}`} className={`chip chip-${f.severity}`} title={f.detail}>
          {FLAG_INFO[f.code].title}
        </li>
      ))}
      {flags.length > max && <li className="chip chip-more">+{flags.length - max}</li>}
    </ul>
  );
}

const STAMP = { certify: 'Certified', revoke: 'Revoked', modify: 'Modified' } as const;

export function DecisionStamp({ decision }: { decision: Decision | null }) {
  if (!decision) return <span className="stamp stamp-pending">Pending</span>;
  return (
    <span className={`stamp stamp-${decision.kind}`}>
      {STAMP[decision.kind]}
      {decision.exception && <span className="stamp-x"> · exception</span>}
    </span>
  );
}

const TICKET_LABEL: Record<TicketStatus, string> = {
  open: 'Open',
  actioned: 'Awaiting import',
  verified: 'Verified',
  failed: 'Failed check',
};
export function TicketTag({ status }: { status: TicketStatus }) {
  return <span className={`ttag ttag-${status}`}>{TICKET_LABEL[status]}</span>;
}

const BAND_LABEL: Record<MatchBand, string> = { high: 'High', medium: 'Medium', low: 'Low', none: 'None' };
export function Confidence({ value, band }: { value: number; band: MatchBand }) {
  const pct = Math.round(value * 100);
  return (
    <span className={`conf conf-${band}`} title={`${BAND_LABEL[band]} confidence`}>
      <span className="conf-num">{band === 'none' ? 'n/a' : `${pct}%`}</span>
      <span className="conf-bar" aria-hidden="true">
        <span className="conf-fill" style={{ width: `${band === 'none' ? 0 : pct}%` }} />
      </span>
    </span>
  );
}

export function Meter({
  pct,
  label,
  tone = 'brass',
}: {
  pct: number;
  label: string;
  tone?: 'brass' | 'ok' | 'warn';
}) {
  return (
    <span
      className="meter"
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      aria-label={label}
    >
      <span className={`meter-fill meter-${tone}`} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </span>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <p className="empty-title">{title}</p>
      {children && <div className="empty-body">{children}</div>}
    </div>
  );
}

export function Dialog({
  open,
  title,
  onClose,
  children,
  wide,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={`dialog${wide ? ' dialog-wide' : ''}`}
      onClose={onClose}
      aria-labelledby="dialog-title"
    >
      {open && (
        <>
          <div className="dialog-head">
            <h2 id="dialog-title">{title}</h2>
            <button type="button" className="btn btn-quiet" onClick={onClose} aria-label="Close dialog">
              Close
            </button>
          </div>
          <div className="dialog-body">{children}</div>
        </>
      )}
    </dialog>
  );
}

export function Notices() {
  const { notices, dismiss } = useStore();
  return (
    <div className="notices" role="status" aria-live="polite">
      {notices.map((n) => (
        <div key={n.id} className={`notice notice-${n.tone}`}>
          <span>{n.text}</span>
          <button type="button" className="btn btn-quiet" onClick={() => dismiss(n.id)}>
            Dismiss
          </button>
        </div>
      ))}
    </div>
  );
}

export function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  if (pages <= 1) return null;
  return (
    <nav className="pager" aria-label="Pages">
      <button type="button" className="btn btn-quiet" disabled={page === 0} onClick={() => onPage(page - 1)}>
        Previous
      </button>
      <span>
        Page {page + 1} of {pages}
      </span>
      <button
        type="button"
        className="btn btn-quiet"
        disabled={page >= pages - 1}
        onClick={() => onPage(page + 1)}
      >
        Next
      </button>
    </nav>
  );
}

export function download(filename: string, content: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Figure({
  value,
  label,
  note,
  tone,
}: {
  value: ReactNode;
  label: string;
  note?: ReactNode;
  tone?: 'crit' | 'ok' | 'warn';
}) {
  return (
    <div className={`figure${tone ? ` figure-${tone}` : ''}`}>
      <div className="figure-value">{value}</div>
      <div className="figure-label">{label}</div>
      {note && <div className="figure-note">{note}</div>}
    </div>
  );
}
