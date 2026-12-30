import { Link } from 'react-router-dom';
import { STATE_LABEL } from '../app/hooks';
import { useStore } from '../app/store';
import { longDate } from '../domain/dates';
import { campaignProgress } from '../domain/progress';
import { Empty, Meter, PageHeader } from '../ui/kit';

export default function Campaigns() {
  const { data, today, name } = useStore();
  return (
    <div className="page">
      <PageHeader kicker="Quarterly user access reviews" title="Campaigns">
        <Link className="btn btn-primary" to="/campaigns/new">
          New campaign
        </Link>
      </PageHeader>
      {data.campaigns.length === 0 ? (
        <Empty title="No campaigns yet">
          <Link to="/campaigns/new">Launch the first review</Link>
        </Empty>
      ) : (
        <div className="table-wrap">
          <table className="ledger" data-testid="campaign-table">
            <thead>
              <tr>
                <th scope="col">Campaign</th>
                <th scope="col">Window</th>
                <th scope="col">Scope</th>
                <th scope="col">Progress</th>
                <th scope="col">Standing</th>
              </tr>
            </thead>
            <tbody>
              {data.campaigns.map((c) => {
                const p = campaignProgress(
                  c,
                  data.items.filter((i) => i.campaignId === c.id),
                  today,
                );
                return (
                  <tr key={c.id}>
                    <td>
                      <Link to={`/campaigns/${c.id}`}>{c.name}</Link>
                      <div className="sub">
                        {c.id}, owned by {name(c.ownerId)}
                      </div>
                    </td>
                    <td>
                      {longDate(c.startDate)} to {longDate(c.dueDate)}
                    </td>
                    <td>
                      {c.scopeAppIds.length} apps,{' '}
                      {c.scope === 'all' ? 'every account' : 'privileged and flagged only'}
                    </td>
                    <td className="cell-meter">
                      <Meter pct={p.pct} label={`${c.name} progress`} />
                      <span className="sub">
                        {p.decided} of {p.total} ({p.pct}%)
                      </span>
                    </td>
                    <td>
                      {c.status === 'closed' ? (
                        <span className="state state-complete">Closed {longDate(c.closedAt)}</span>
                      ) : (
                        <span className={`state state-${p.state}`}>{STATE_LABEL[p.state]}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
