import { Link } from 'react-router-dom';
import { Empty, PageHeader } from '../ui/kit';

export default function NotFound() {
  return (
    <div className="page">
      <PageHeader title="No such page" />
      <Empty title="This page is not in the ledger">
        <Link to="/">Return to the ledger</Link>
      </Empty>
    </div>
  );
}
