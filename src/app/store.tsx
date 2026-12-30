import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { analyze, type Analysis } from '../domain/analysis';
import { addDays } from '../domain/dates';
import type { Identity } from '../domain/types';
import { AccessReviewDB } from '../data/db';
import * as repo from '../data/repo';
import { DEMO_TODAY } from '../data/seed';

export interface Notice {
  id: number;
  text: string;
  tone: 'ok' | 'warn' | 'error';
}

interface StoreValue {
  data: repo.Snapshot;
  analysis: Analysis;
  today: string;
  people: Map<string, Identity>;
  name: (id: string | null | undefined) => string;
  /** Timestamp on the demo clock: demo date plus the real time of day. */
  now: () => string;
  /** Runs a write, reloads, and reports errors as a notice. Returns the action's result. */
  run: <T>(
    fn: (db: AccessReviewDB) => Promise<T>,
    success?: string | ((r: T) => string),
  ) => Promise<T | undefined>;
  notices: Notice[];
  notify: (text: string, tone?: Notice['tone']) => void;
  dismiss: (id: number) => void;
  db: AccessReviewDB;
}

const Ctx = createContext<StoreValue | null>(null);
const db = new AccessReviewDB();

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<repo.Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notices, setNotices] = useState<Notice[]>([]);
  const seq = useRef(0);

  const reload = useCallback(async () => setData(await repo.loadSnapshot(db)), []);

  useEffect(() => {
    repo
      .ensureSeeded(db)
      .then(reload)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [reload]);

  const notify = useCallback((text: string, tone: Notice['tone'] = 'ok') => {
    const id = ++seq.current;
    setNotices((n) => [...n.slice(-2), { id, text, tone }]);
    window.setTimeout(() => setNotices((n) => n.filter((x) => x.id !== id)), tone === 'error' ? 9000 : 5000);
  }, []);
  const dismiss = useCallback((id: number) => setNotices((n) => n.filter((x) => x.id !== id)), []);

  const today = addDays(DEMO_TODAY, data?.meta.clockOffset ?? 0);

  const analysis = useMemo(
    () =>
      data
        ? analyze({
            identities: data.identities,
            accounts: data.accounts,
            links: data.links,
            owners: data.owners,
            asOf: today,
          })
        : null,
    [data, today],
  );
  const people = useMemo(() => new Map((data?.identities ?? []).map((p) => [p.id, p])), [data]);

  const value = useMemo<StoreValue | null>(() => {
    if (!data || !analysis) return null;
    const now = () => {
      const d = new Date();
      return `${today}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    };
    return {
      data,
      analysis,
      today,
      people,
      name: (id) => {
        if (!id) return '';
        const p = people.get(id);
        return p ? `${p.firstName} ${p.lastName}` : id;
      },
      now,
      run: async (fn, success) => {
        try {
          const r = await fn(db);
          await reload();
          if (success) notify(typeof success === 'function' ? success(r) : success);
          return r;
        } catch (e) {
          notify(e instanceof Error ? e.message : String(e), 'error');
          await reload();
          return undefined;
        }
      },
      notices,
      notify,
      dismiss,
      db,
    };
  }, [data, analysis, today, people, notices, notify, dismiss, reload]);

  if (error) {
    return (
      <div className="boot boot-error" role="alert">
        <h1>The demo could not start</h1>
        <p>
          This browser blocked local storage (IndexedDB), which the demo needs to keep its data. Private
          windows in some browsers do this.
        </p>
        <p className="mono">{error}</p>
      </div>
    );
  }
  if (!value) {
    return (
      <div className="boot" aria-busy="true">
        <p>Opening the ledger…</p>
      </div>
    );
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): StoreValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStore outside provider');
  return v;
}
