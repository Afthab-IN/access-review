import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useStore } from '../app/store';
import { APP_BY_ID, FLAG_INFO, SEVERITY_RANK, SOD_RULES } from '../domain/catalog';
import { toCsv } from '../domain/csv';
import { longDate } from '../domain/dates';
import type { FlagCode } from '../domain/types';
import { download, Empty, PageHeader, SeverityTag } from '../ui/kit';
import { AccountDialog } from './Identities';

const ORDER = (Object.keys(FLAG_INFO) as FlagCode[]).sort(
  (a, b) => SEVERITY_RANK[FLAG_INFO[b].severity] - SEVERITY_RANK[FLAG_INFO[a].severity],
);

export default function Findings() {
  const { analysis, name } = useStore();
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState<string | null>(null);
  const selected = (params.get('flag') as FlagCode | null) ?? null;
  const code = selected && selected in FLAG_INFO ? selected : null;

  const rows = useMemo(() => {
    const list = analysis.findings
      .filter((f) => f.account.status === 'active')
      .flatMap((f) => f.flags.map((flag) => ({ f, flag })))
      .filter(({ flag }) => (code ? flag.code === code : SEVERITY_RANK[flag.severity] >= SEVERITY_RANK.high));
    return list.sort(
      (a, b) =>
        SEVERITY_RANK[b.flag.severity] - SEVERITY_RANK[a.flag.severity] ||
        a.f.account.id.localeCompare(b.f.account.id),
    );
  }, [analysis, code]);

  const exportCsv = () => {
    const out = [['flag', 'severity', 'application', 'account', 'person', 'detail', 'controls']];
    for (const { f, flag } of rows) {
      out.push([
        flag.code,
        flag.severity,
        APP_BY_ID[f.account.appId].name,
        f.account.username,
        f.identity ? name(f.identity.id) : '',
        flag.detail,
        FLAG_INFO[flag.code].controls,
      ]);
    }
    download(`cedarline-findings-${code ?? 'high-risk'}-${analysis.asOf}.csv`, toCsv(out), 'text/csv');
  };

  return (
    <div className="page">
      <PageHeader
        kicker={`Computed from current imports as of ${longDate(analysis.asOf)}`}
        title="Findings"
      />
      <div className="flag-index" role="group" aria-label="Filter by finding">
        <button
          type="button"
          className={`flag-tile${code === null ? ' on' : ''}`}
          aria-pressed={code === null}
          onClick={() => setParams({})}
        >
          <span className="flag-tile-n">
            {
              analysis.findings
                .filter((f) => f.account.status === 'active')
                .flatMap((f) => f.flags)
                .filter((x) => SEVERITY_RANK[x.severity] >= SEVERITY_RANK.high).length
            }
          </span>
          <span className="flag-tile-t">All high risk</span>
        </button>
        {ORDER.map((c) => (
          <button
            key={c}
            type="button"
            className={`flag-tile${code === c ? ' on' : ''}`}
            aria-pressed={code === c}
            disabled={!analysis.flagCounts[c]}
            onClick={() => setParams({ flag: c })}
          >
            <span className="flag-tile-n">{analysis.flagCounts[c] ?? 0}</span>
            <span className="flag-tile-t">{FLAG_INFO[c].title}</span>
            <SeverityTag severity={FLAG_INFO[c].severity} />
          </button>
        ))}
      </div>

      {code && (
        <aside className="explain">
          <p>
            <strong>{FLAG_INFO[code].title}.</strong> {FLAG_INFO[code].why}
          </p>
          <p className="sub">Evidences: {FLAG_INFO[code].controls}</p>
        </aside>
      )}

      <div className="section-head">
        <h2 className="h2" data-testid="findings-heading">
          {code ? FLAG_INFO[code].title : 'All high-risk findings'} ({rows.length})
        </h2>
        <button type="button" className="btn btn-ghost btn-sm" onClick={exportCsv} disabled={!rows.length}>
          Export CSV
        </button>
      </div>
      {rows.length === 0 ? (
        <Empty title="Nothing to report">No active account carries this finding today.</Empty>
      ) : (
        <div className="table-wrap">
          <table className="ledger" data-testid="findings-table">
            <thead>
              <tr>
                <th scope="col">Severity</th>
                <th scope="col">Finding</th>
                <th scope="col">Application</th>
                <th scope="col">Account</th>
                <th scope="col">Person</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ f, flag }, k) => (
                <tr key={`${f.account.id}-${flag.code}-${k}`}>
                  <td>
                    <SeverityTag severity={flag.severity} />
                  </td>
                  <td>
                    {FLAG_INFO[flag.code].title}
                    <div className="sub">{flag.detail}</div>
                  </td>
                  <td>{APP_BY_ID[f.account.appId].name}</td>
                  <td>
                    <button type="button" className="linkish" onClick={() => setOpen(f.account.id)}>
                      {f.account.username}
                    </button>
                  </td>
                  <td>
                    {f.identity ? (
                      <Link to={`/people/${f.identity.id}`}>{name(f.identity.id)}</Link>
                    ) : (
                      <span className="muted">No HR identity</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2 className="h2" id="sod">
        Segregation of duties rules
      </h2>
      <div className="table-wrap">
        <table className="ledger" data-testid="sod-table">
          <thead>
            <tr>
              <th scope="col">Rule</th>
              <th scope="col">Cannot hold together</th>
              <th scope="col">Severity</th>
              <th scope="col">People in conflict</th>
            </tr>
          </thead>
          <tbody>
            {SOD_RULES.map((r) => {
              const hits = analysis.conflicts.filter((c) => c.ruleId === r.id);
              return (
                <tr key={r.id}>
                  <td>
                    <strong>{r.id}</strong> {r.title}
                    <div className="sub">{r.risk}</div>
                  </td>
                  <td>
                    {r.left.map((e) => `${APP_BY_ID[e.appId].name}: ${e.role}`).join(' or ')}
                    <div className="sub">
                      with {r.right.map((e) => `${APP_BY_ID[e.appId].name}: ${e.role}`).join(' or ')}
                    </div>
                  </td>
                  <td>
                    <SeverityTag severity={r.severity} />
                  </td>
                  <td>
                    {hits.length === 0 ? (
                      <span className="ok">None</span>
                    ) : (
                      hits.map((h) => (
                        <div key={h.identityId}>
                          <Link to={`/people/${h.identityId}`}>{name(h.identityId)}</Link>
                        </div>
                      ))
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {open && <AccountDialog finding={analysis.byAccount.get(open)} onClose={() => setOpen(null)} />}
    </div>
  );
}
