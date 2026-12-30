import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { Shell } from './app/Shell';
import { StoreProvider } from './app/store';
import Ledger from './pages/Ledger';

const Identities = lazy(() => import('./pages/Identities'));
const Person = lazy(() => import('./pages/Person'));
const Findings = lazy(() => import('./pages/Findings'));
const Campaigns = lazy(() => import('./pages/Campaigns'));
const NewCampaign = lazy(() => import('./pages/NewCampaign'));
const CampaignDetail = lazy(() => import('./pages/CampaignDetail'));
const Inbox = lazy(() => import('./pages/Inbox'));
const Revocations = lazy(() => import('./pages/Revocations'));
const Evidence = lazy(() => import('./pages/Evidence'));
const NotFound = lazy(() => import('./pages/NotFound'));

function Loading() {
  return (
    <div className="page-loading" aria-busy="true">
      <div className="sk sk-title" />
      <div className="sk sk-line" />
      <div className="sk sk-block" />
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <StoreProvider>
        <Shell>
          <Suspense fallback={<Loading />}>
            <Routes>
              <Route path="/" element={<Ledger />} />
              <Route path="/identities" element={<Identities />} />
              <Route path="/people/:id" element={<Person />} />
              <Route path="/findings" element={<Findings />} />
              <Route path="/campaigns" element={<Campaigns />} />
              <Route path="/campaigns/new" element={<NewCampaign />} />
              <Route path="/campaigns/:id" element={<CampaignDetail />} />
              <Route path="/inbox" element={<Inbox />} />
              <Route path="/revocations" element={<Revocations />} />
              <Route path="/evidence" element={<Evidence />} />
              <Route path="/evidence/:id" element={<Evidence />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </Shell>
      </StoreProvider>
    </BrowserRouter>
  );
}
