import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ActionRecord, FilterOptions, InventoryRow, InventoryView, ListQuery } from '../api/contract';
import type { MockInventoryApi } from '../api/mock/mockInventoryApi';
import { ACTION_LABELS } from '../domain/actions';
import { AGE_BANDS, type AgeBand } from '../domain/aging';
import { ActionEditor } from './ActionEditor';
import { formatDate, formatTime } from './format';
import { InventoryTable } from './InventoryTable';
import { useInventory } from './useInventory';

export const PAGE_SIZES = [10, 25, 50] as const;
type PageSize = (typeof PAGE_SIZES)[number];
const MANAGERS = ['Alex Morgan', 'Sam Patel'] as const;

interface Props {
  api: MockInventoryApi;
  timeZone: string;
}

interface Filters {
  make: string;
  model: string;
  branchId: string;
  ageBand: AgeBand;
}

const NO_FILTERS: Filters = { make: '', model: '', branchId: '', ageBand: 'any' };

export function App({ api, timeZone }: Props) {
  const [view, setView] = useState<InventoryView>('aging');
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  // Cursor stack: index 0 is the first page.
  const [cursors, setCursors] = useState<Array<string | undefined>>([undefined]);
  const [pageSize, setPageSize] = useState<PageSize>(PAGE_SIZES[0]);
  const [options, setOptions] = useState<FilterOptions | null>(null);
  const [editing, setEditing] = useState<InventoryRow | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [feedPaused, setFeedPaused] = useState(api.isFeedPaused());
  // The signed-in manager would come from Keyloop identity; the demo lets a reviewer switch per tab.
  const [actor, setActor] = useState<string>(() => sessionStorage.getItem('demo.actor') ?? MANAGERS[0]);

  const cursor = cursors.at(-1);
  const query: ListQuery = useMemo(
    () => ({
      view,
      pageSize,
      ...(filters.make ? { make: filters.make } : {}),
      ...(filters.model ? { model: filters.model } : {}),
      ...(filters.branchId ? { branchId: filters.branchId } : {}),
      ...(filters.ageBand !== 'any' ? { ageBand: filters.ageBand } : {}),
      ...(cursor ? { cursor } : {}),
    }),
    [view, filters, cursor, pageSize],
  );
  const { data, loading, error, refresh } = useInventory(api, query);

  useEffect(() => {
    api.getFilterOptions().then(setOptions).catch(() => setOptions({ makes: [], modelsByMake: {}, branches: [] }));
  }, [api]);

  useEffect(() => {
    sessionStorage.setItem('demo.actor', actor);
  }, [actor]);

  // Another tab saved or cleared a plan: refresh now instead of waiting for the next poll.
  useEffect(() => api.onExternalChange(refresh), [api, refresh]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const resetPaging = () => setCursors([undefined]);
  const updateFilters = (patch: Partial<Filters>) => {
    setFilters((f) => ({ ...f, ...patch }));
    resetPaging();
  };

  const onSaved = useCallback(
    (_episodeId: string, action: ActionRecord) => {
      setEditing(null);
      setToast(action.state === 'active' && action.code ? `Plan saved: ${ACTION_LABELS[action.code]}` : 'Plan cleared');
      refresh();
    },
    [refresh],
  );

  const pageIndex = cursors.length - 1;
  const firstRow = pageIndex * pageSize + 1;
  const totalPages = data ? Math.max(1, Math.ceil(data.totalCount / pageSize)) : 1;
  const rangeText = data
    ? data.totalCount === 0
      ? 'No vehicles'
      : `Showing ${firstRow} to ${firstRow + data.rows.length - 1} of ${data.totalCount}`
    : 'Loading…';
  const stale = data?.freshness.stale ?? false;
  const models = filters.make ? (options?.modelsByMake[filters.make] ?? []) : [];

  return (
    <div className="app">
      <header className="topbar">
        <div>
          <p className="eyebrow">Vehicle Hub · Supply</p>
          <h1>Aging Stock</h1>
        </div>
        <div className="topbar-meta">
          <div className="inline-field">
            <label htmlFor="actor">Signed in as</label>
            <select id="actor" value={actor} onChange={(e) => setActor(e.target.value)}>
              {MANAGERS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </div>
          {data && (
            <p className="muted small" data-testid="business-date">
              Business date {formatDate(data.businessDate)} (demo clock, {timeZone})
            </p>
          )}
        </div>
      </header>

      <div aria-live="polite">
        {stale && data && (
          <p className="notice warning" data-testid="stale-banner">
            Inventory hasn't been verified since {formatTime(data.freshness.verifiedAt, timeZone)}. Stock shown may be out of date and saving plans is
            paused until the feed recovers.
          </p>
        )}
        {error && <p className="notice error">{error}</p>}
        {toast && (
          <p className="notice success" role="status">
            {toast}
          </p>
        )}
      </div>

      {data && (
        <section className="summary" aria-label="Stock summary">
          <SummaryCard label="Vehicles in stock" value={data.summary.inStock} />
          <SummaryCard
            label="Aging (over 90 days)"
            value={data.summary.aging}
            tone="alert"
            detail={`${data.summary.agingBySeverity.critical} critical · ${data.summary.agingBySeverity.overaged} overaged · ${data.summary.agingBySeverity.aging} aging`}
          />
          <SummaryCard label="Needs a plan" value={data.summary.agingWithoutPlan} tone={data.summary.agingWithoutPlan ? 'alert' : 'ok'} />
          <SummaryCard label="Age unknown" value={data.summary.ageUnknown} tone="muted" />
        </section>
      )}

      <nav className="tabs" aria-label="Inventory views">
        {(
          [
            ['aging', 'Aging stock', data?.summary.aging],
            ['needs-plan', 'Needs a plan', data?.summary.agingWithoutPlan],
            ['all', 'All stock', data?.summary.inStock],
          ] as const
        ).map(([value, label, count]) => (
          <button
            key={value}
            className={view === value ? 'tab active' : 'tab'}
            aria-pressed={view === value}
            onClick={() => {
              setView(value);
              resetPaging();
            }}
          >
            {label}
            {count !== undefined && <span className="count">{count}</span>}
          </button>
        ))}
      </nav>

      <section className="filters" aria-label="Filters">
        <div className="field">
          <label htmlFor="filter-make">Make</label>
          <select id="filter-make" value={filters.make} onChange={(e) => updateFilters({ make: e.target.value, model: '' })}>
            <option value="">All makes</option>
            {options?.makes.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="filter-model">Model</label>
          <select id="filter-model" value={filters.model} onChange={(e) => updateFilters({ model: e.target.value })} disabled={!filters.make}>
            <option value="">{filters.make ? 'All models' : 'Choose a make first'}</option>
            {models.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="filter-branch">Branch</label>
          <select id="filter-branch" value={filters.branchId} onChange={(e) => updateFilters({ branchId: e.target.value })}>
            <option value="">All branches</option>
            {options?.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="filter-age">Age</label>
          <select id="filter-age" value={filters.ageBand} onChange={(e) => updateFilters({ ageBand: e.target.value as AgeBand })}>
            {AGE_BANDS.map((b) => (
              <option key={b.value} value={b.value}>
                {b.label}
              </option>
            ))}
          </select>
        </div>
        <button className="secondary" onClick={() => updateFilters(NO_FILTERS)} disabled={JSON.stringify(filters) === JSON.stringify(NO_FILTERS)}>
          Clear filters
        </button>
      </section>

      <section className="results" aria-busy={loading}>
        <div className="results-header">
          <p className="muted small">
            {rangeText} · oldest first
          </p>
          {data && (
            <p className="muted small">
              Inventory verified {formatTime(data.freshness.verifiedAt, timeZone)} {loading && '· refreshing…'}
            </p>
          )}
        </div>

        {data && <InventoryTable rows={data.rows} timeZone={timeZone} onPlan={setEditing} />}

        <nav className="pager" aria-label="Pagination">
          <div className="inline-field">
            <label htmlFor="page-size">Rows per page</label>
            <select
              id="page-size"
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value) as PageSize);
                resetPaging();
              }}
            >
              {PAGE_SIZES.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          <span className="pager-status" data-testid="result-count" aria-live="polite">
            {rangeText}
            {data && data.totalCount > 0 && ` · Page ${pageIndex + 1} of ${totalPages}`}
          </span>
          <div className="button-row">
            <button className="secondary" disabled={pageIndex === 0 || loading} onClick={() => setCursors((c) => c.slice(0, -1))}>
              ‹ Previous
            </button>
            <button
              className="secondary"
              disabled={!data?.nextCursor || loading}
              onClick={() => data?.nextCursor && setCursors((c) => [...c, data.nextCursor ?? undefined])}
            >
              Next ›
            </button>
          </div>
        </nav>
      </section>

      <footer className="demo-controls" aria-label="Demo controls">
        <strong>Demo controls</strong>
        <span className="muted small">Synthetic data. Plans are stored in this browser only.</span>
        {feedPaused ? (
          <button
            className="secondary"
            onClick={() => {
              api.resumeFeed();
              setFeedPaused(false);
              refresh();
            }}
          >
            Restore inventory feed
          </button>
        ) : (
          <button
            className="secondary"
            onClick={() => {
              // Simulate an outage that began three minutes ago: the API stays up, verification stops.
              api.pauseFeed(180_000);
              setFeedPaused(true);
              refresh();
            }}
          >
            Simulate feed outage
          </button>
        )}
        <button
          className="secondary"
          onClick={() => {
            api.resetData();
            resetPaging();
            refresh();
            setToast('Demo plans reset');
          }}
        >
          Reset demo plans
        </button>
      </footer>

      {editing && (
        <ActionEditor
          api={api}
          row={editing}
          actor={actor}
          timeZone={timeZone}
          inventoryStale={stale}
          onSaved={onSaved}
          onClose={() => {
            setEditing(null);
            // Pick up changes another manager may have made while the editor was open.
            refresh();
          }}
        />
      )}
    </div>
  );
}

function SummaryCard({ label, value, tone, detail }: { label: string; value: number; tone?: 'alert' | 'ok' | 'muted'; detail?: string }) {
  return (
    <div className={`card ${tone ?? ''}`}>
      <span className="card-value">{value}</span>
      <span className="card-label">{label}</span>
      {detail && (
        <span className="card-detail" data-testid="severity-breakdown">
          {detail}
        </span>
      )}
    </div>
  );
}
