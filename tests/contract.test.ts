/**
 * Behavioural contract for InventoryApi.
 *
 * These cases describe what any adapter must do. They run against the mock
 * today; the same suite should run against the production HTTP adapter once
 * Keyloop's inventory interface is confirmed (pass a different factory).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { ApiError, type InventoryApi, type InventoryRow, type SaveActionRequest } from '../src/api/contract';
import { buildFixtures, DEMO_TIME_ZONE } from '../src/api/mock/fixtures';
import { memoryStore, MockInventoryApi, type KeyValueStore } from '../src/api/mock/mockInventoryApi';
import { memoryLogger } from '../src/observability/logger';

/** Noon in London on the demo business date. */
const START = new Date('2026-12-03T12:00:00Z');

function setup(opts: { store?: KeyValueStore; now?: Date } = {}) {
  let now = opts.now ?? START;
  const logger = memoryLogger();
  const store = opts.store ?? memoryStore();
  const api = new MockInventoryApi({
    fixtures: buildFixtures(),
    clock: () => now,
    store,
    timeZone: DEMO_TIME_ZONE,
    logger,
  });
  return {
    api,
    store,
    logger,
    advance(ms: number) {
      now = new Date(now.getTime() + ms);
    },
    setNow(d: Date) {
      now = d;
    },
  };
}

async function listAll(api: InventoryApi, query: Parameters<InventoryApi['listInventory']>[0]): Promise<InventoryRow[]> {
  const rows: InventoryRow[] = [];
  let cursor: string | undefined;
  do {
    const page = await api.listInventory({ ...query, ...(cursor ? { cursor } : {}) });
    rows.push(...page.rows);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return rows;
}

/** A valid save request: a plan due a week after the demo business date, or a clear when code is null. */
function save(over: Partial<SaveActionRequest> & Pick<SaveActionRequest, 'episodeId'>): SaveActionRequest {
  const clearing = over.code === null;
  return {
    code: 'PRICE_REDUCTION_PLANNED',
    note: null,
    dueDate: clearing ? null : '2026-12-10',
    targetPriceAmount: null,
    expectedVersion: 0,
    idempotencyKey: crypto.randomUUID(),
    actor: 'Alex Morgan',
    ...over,
  };
}

const DAY_90 = 'ep-016';
const DAY_91 = 'ep-017';

describe('listing and filtering', () => {
  it('flags day 91 as aging and leaves day 90 out of the aging view', async () => {
    const { api } = setup();
    const aging = await listAll(api, { view: 'aging', pageSize: 50 });
    const ids = aging.map((r) => r.episodeId);
    expect(ids).toContain(DAY_91);
    expect(ids).not.toContain(DAY_90);
    expect(aging.every((r) => r.daysInStock !== null && r.daysInStock > 90)).toBe(true);
  });

  it('orders oldest first with unknown ages last', async () => {
    const { api } = setup();
    const rows = await listAll(api, { view: 'all', pageSize: 7 });
    const known = rows.filter((r) => r.daysInStock !== null).map((r) => r.daysInStock as number);
    expect(known).toEqual([...known].sort((a, b) => b - a));
    const firstUnknown = rows.findIndex((r) => r.daysInStock === null);
    expect(rows.slice(firstUnknown).every((r) => r.daysInStock === null)).toBe(true);
  });

  it('applies filters before pagination so pages and counts agree', async () => {
    const { api } = setup();
    const first = await api.listInventory({ view: 'all', make: 'Ford', pageSize: 2 });
    const all = await listAll(api, { view: 'all', make: 'Ford', pageSize: 2 });
    expect(first.rows).toHaveLength(2);
    expect(all).toHaveLength(first.totalCount);
    expect(all.every((r) => r.make === 'Ford')).toBe(true);
    expect(new Set(all.map((r) => r.episodeId)).size).toBe(all.length);
  });

  it('combines make, model, branch and age filters', async () => {
    const { api } = setup();
    // Ford Puma exists at 3, 6 and 91 days; only the 91-day one is in this band.
    const rows = await listAll(api, { view: 'all', make: 'Ford', model: 'Puma', ageBand: '91-120', pageSize: 10 });
    expect(rows.map((r) => r.episodeId)).toEqual([DAY_91]);
    const branchRows = await listAll(api, { view: 'all', branchId: 'br-lds', ageBand: '181+', pageSize: 10 });
    expect(branchRows.map((r) => r.daysInStock)).toEqual([245, 188]);
    expect(branchRows.every((r) => r.branchId === 'br-lds')).toBe(true);
  });

  it('shows missing, malformed and future entry dates as age unknown and excludes them from aging', async () => {
    const { api } = setup();
    const unknown = await listAll(api, { view: 'all', ageBand: 'unknown', pageSize: 10 });
    expect(unknown).toHaveLength(3);
    expect(unknown.every((r) => r.daysInStock === null && !r.isAging)).toBe(true);
    const page = await api.listInventory({ view: 'all', pageSize: 1 });
    expect(page.summary.ageUnknown).toBe(3);
  });

  it('freezes the business date in the cursor so a page turn across midnight stays consistent', async () => {
    const t = setup({ now: new Date('2026-12-03T23:58:00Z') }); // 23:58 in London
    const first = await t.api.listInventory({ view: 'aging', pageSize: 5 });
    t.advance(5 * 60_000); // now past local midnight: the day-90 vehicle would turn 91
    const rest = await listAll(t.api, { view: 'aging', pageSize: 5, ...(first.nextCursor ? { cursor: first.nextCursor } : {}) });
    const ids = [...first.rows, ...rest].map((r) => r.episodeId);
    expect(ids).not.toContain(DAY_90);
    expect(new Set(ids).size).toBe(ids.length);
    // A fresh query uses the new business date.
    const fresh = await listAll(t.api, { view: 'aging', pageSize: 50 });
    expect(fresh.map((r) => r.episodeId)).toContain(DAY_90);
  });

  it('rejects a cursor used with different filters', async () => {
    const { api } = setup();
    const page = await api.listInventory({ view: 'all', pageSize: 3 });
    await expect(api.listInventory({ view: 'aging', pageSize: 3, cursor: page.nextCursor ?? '' })).rejects.toMatchObject({
      code: 'invalid-cursor',
    });
  });

  it('keeps the stock episode and its age when a vehicle transfers branch', async () => {
    const { api } = setup();
    await api.saveAction(save({ episodeId: DAY_91 }));
    api.transfer(DAY_91, 'br-lds', 'Leeds');
    const rows = await listAll(api, { view: 'aging', branchId: 'br-lds', pageSize: 50 });
    const moved = rows.find((r) => r.episodeId === DAY_91);
    expect(moved?.daysInStock).toBe(91);
    expect(moved?.action?.code).toBe('PRICE_REDUCTION_PLANNED');
  });
});

describe('aging severity summary', () => {
  it('breaks aging stock down by tier, adding up to the aging total', async () => {
    const { api } = setup();
    const { summary } = await api.listInventory({ view: 'all', pageSize: 1 });
    expect(summary.agingBySeverity).toEqual({ aging: 8, overaged: 4, critical: 3 });
    const { aging, overaged, critical } = summary.agingBySeverity;
    expect(aging + overaged + critical).toBe(summary.aging);
  });
});

describe('needs a plan', () => {
  it('lists aging vehicles without an active plan, including cleared plans', async () => {
    const { api } = setup();
    const before = await api.listInventory({ view: 'needs-plan', pageSize: 50 });
    const saved = await api.saveAction(save({ episodeId: DAY_91 }));
    expect(saved.kind).toBe('saved');
    const after = await api.listInventory({ view: 'needs-plan', pageSize: 50 });
    expect(after.totalCount).toBe(before.totalCount - 1);
    expect(after.rows.map((r) => r.episodeId)).not.toContain(DAY_91);

    await api.saveAction(save({ episodeId: DAY_91, code: null, expectedVersion: 1 }));
    const cleared = await api.listInventory({ view: 'needs-plan', pageSize: 50 });
    expect(cleared.rows.map((r) => r.episodeId)).toContain(DAY_91);
    expect(cleared.summary.agingWithoutPlan).toBe(before.summary.agingWithoutPlan);
  });
});

describe('reserved vehicles', () => {
  const RESERVED_AGING = 'ep-021'; // 2021 Toyota Yaris, 110 days, reserved

  it('still count as aging but are not flagged as needing a plan', async () => {
    const { api } = setup();
    const aging = await listAll(api, { view: 'aging', pageSize: 50 });
    expect(aging.find((r) => r.episodeId === RESERVED_AGING)).toMatchObject({ isAging: true, status: 'RESERVED' });

    const needs = await api.listInventory({ view: 'needs-plan', pageSize: 50 });
    expect(needs.rows.map((r) => r.episodeId)).not.toContain(RESERVED_AGING);
    expect(needs.totalCount).toBe(needs.summary.aging - 1);
    expect(needs.summary.agingWithoutPlan).toBe(needs.totalCount);
  });

  it('cannot be given a new plan', async () => {
    const { api } = setup();
    expect(await api.saveAction(save({ episodeId: RESERVED_AGING }))).toEqual({ kind: 'not-eligible', reason: 'reserved' });
  });

  it('keeps a plan recorded before the reservation, which can still be cleared', async () => {
    const { api } = setup();
    await api.saveAction(save({ episodeId: DAY_91 }));
    api.setStatus(DAY_91, 'RESERVED');
    const rows = await listAll(api, { view: 'aging', pageSize: 50 });
    expect(rows.find((r) => r.episodeId === DAY_91)?.action?.code).toBe('PRICE_REDUCTION_PLANNED');
    expect((await api.saveAction(save({ episodeId: DAY_91, code: 'SEND_TO_AUCTION', expectedVersion: 1 }))).kind).toBe('not-eligible');
    expect((await api.saveAction(save({ episodeId: DAY_91, code: null, expectedVersion: 1 }))).kind).toBe('saved');
  });

  it('is flagged again when the reservation is cancelled', async () => {
    const { api } = setup();
    api.setStatus(RESERVED_AGING, 'IN_STOCK');
    const needs = await listAll(api, { view: 'needs-plan', pageSize: 50 });
    expect(needs.map((r) => r.episodeId)).toContain(RESERVED_AGING);
  });
});

describe('saving a proposed action', () => {
  it('persists the action with actor, time and version, and survives a new adapter instance (reload)', async () => {
    const t = setup();
    const outcome = await t.api.saveAction(save({ episodeId: DAY_91, note: '  Drop £500 this weekend  ' }));
    expect(outcome).toMatchObject({ kind: 'saved', action: { version: 1, state: 'active', note: 'Drop £500 this weekend', updatedBy: 'Alex Morgan' } });

    const reloaded = setup({ store: t.store });
    const rows = await listAll(reloaded.api, { view: 'aging', pageSize: 50 });
    expect(rows.find((r) => r.episodeId === DAY_91)?.action).toMatchObject({ code: 'PRICE_REDUCTION_PLANNED', version: 1 });
  });

  it('records an audit history entry for each accepted change, newest first', async () => {
    const { api } = setup();
    await api.saveAction(save({ episodeId: DAY_91 }));
    await api.saveAction(save({ episodeId: DAY_91, code: 'SEND_TO_AUCTION', expectedVersion: 1, actor: 'Sam Patel' }));
    await api.saveAction(save({ episodeId: DAY_91, code: null, expectedVersion: 2 }));
    const history = await api.getActionHistory(DAY_91);
    expect(history.map((h) => [h.version, h.next.code, h.actor])).toEqual([
      [3, null, 'Alex Morgan'],
      [2, 'SEND_TO_AUCTION', 'Sam Patel'],
      [1, 'PRICE_REDUCTION_PLANNED', 'Alex Morgan'],
    ]);
    expect(history[1]?.previous?.code).toBe('PRICE_REDUCTION_PLANNED');
  });

  it('rejects a stale version and returns the current saved action (two managers)', async () => {
    const t = setup();
    const tabB = setup({ store: t.store }); // same storage, like a second browser tab
    await t.api.saveAction(save({ episodeId: DAY_91, actor: 'Alex Morgan' }));
    const outcome = await tabB.api.saveAction(save({ episodeId: DAY_91, code: 'SEND_TO_AUCTION', expectedVersion: 0, actor: 'Sam Patel' }));
    expect(outcome).toMatchObject({ kind: 'conflict', current: { version: 1, code: 'PRICE_REDUCTION_PLANNED', updatedBy: 'Alex Morgan' } });
    const rows = await listAll(t.api, { view: 'aging', pageSize: 50 });
    expect(rows.find((r) => r.episodeId === DAY_91)?.action?.code).toBe('PRICE_REDUCTION_PLANNED');
  });

  it('returns the original result when the same request is retried with the same idempotency key', async () => {
    const { api } = setup();
    const request = save({ episodeId: DAY_91 });
    const first = await api.saveAction(request);
    const retry = await api.saveAction(request);
    expect(retry).toEqual(first);
    expect(await api.getActionHistory(DAY_91)).toHaveLength(1);
  });

  it('rejects an idempotency key reused for a different payload', async () => {
    const { api } = setup();
    const request = save({ episodeId: DAY_91 });
    await api.saveAction(request);
    const reused = await api.saveAction({ ...request, code: 'SEND_TO_AUCTION' });
    expect(reused.kind).toBe('invalid');
  });

  it('only allows a new plan for an aging vehicle', async () => {
    const { api } = setup();
    expect(await api.saveAction(save({ episodeId: DAY_90 }))).toEqual({ kind: 'not-eligible', reason: 'not-aging' });
    expect(await api.saveAction(save({ episodeId: 'ep-031' }))).toEqual({ kind: 'not-eligible', reason: 'not-aging' }); // age unknown
  });

  it('rejects a save for a vehicle sold while the manager was editing', async () => {
    const { api } = setup();
    api.markSold(DAY_91);
    expect(await api.saveAction(save({ episodeId: DAY_91 }))).toEqual({ kind: 'not-eligible', reason: 'not-found' });
  });

  it('validates the action code and note length', async () => {
    const { api } = setup();
    expect((await api.saveAction(save({ episodeId: DAY_91, code: 'BOGUS' as never }))).kind).toBe('invalid');
    expect((await api.saveAction(save({ episodeId: DAY_91, note: 'x'.repeat(501) }))).kind).toBe('invalid');
  });
});

describe('cross-tab write lock', () => {
  it('runs every save inside the lock, keyed by the tenant storage key', async () => {
    const names: string[] = [];
    const lock = {
      async request<T>(name: string, cb: () => T | Promise<T>): Promise<T> {
        names.push(name);
        return cb();
      },
    };
    const api = new MockInventoryApi({
      fixtures: buildFixtures(),
      clock: () => START,
      store: memoryStore(),
      timeZone: DEMO_TIME_ZONE,
      logger: memoryLogger(),
      lock,
    });
    const first = save({ episodeId: DAY_91 });
    const second = save({ episodeId: DAY_91, code: 'SEND_TO_AUCTION' });
    const [a, b] = await Promise.all([api.saveAction(first), api.saveAction(second)]);
    expect(names).toEqual(['vehicle-hub.aging-actions.v1:demo-group', 'vehicle-hub.aging-actions.v1:demo-group']);
    // Both were based on version 0: exactly one wins, the other gets a conflict.
    expect([a.kind, b.kind].sort()).toEqual(['conflict', 'saved']);
  });
});

describe('due date and target price', () => {
  it('stores the due date and target price with the plan and in the history', async () => {
    const { api } = setup();
    // Day-91 Ford Puma is priced at £17,995.
    const outcome = await api.saveAction(save({ episodeId: DAY_91, dueDate: '2026-12-12', targetPriceAmount: 16995 }));
    expect(outcome).toMatchObject({ kind: 'saved', action: { dueDate: '2026-12-12', targetPrice: { amount: 16995, currency: 'GBP' } } });
    const [entry] = await api.getActionHistory(DAY_91);
    expect(entry?.next).toMatchObject({ dueDate: '2026-12-12', targetPrice: { amount: 16995 } });
  });

  it('requires a due date between today and 90 days ahead', async () => {
    const { api } = setup();
    expect((await api.saveAction(save({ episodeId: DAY_91, dueDate: null }))).kind).toBe('invalid');
    expect((await api.saveAction(save({ episodeId: DAY_91, dueDate: '2026-12-02' }))).kind).toBe('invalid');
    expect((await api.saveAction(save({ episodeId: DAY_91, dueDate: '2027-03-04' }))).kind).toBe('invalid'); // 91 days
    expect((await api.saveAction(save({ episodeId: DAY_91, dueDate: '2026-12-03' }))).kind).toBe('saved'); // today is allowed
  });

  it('only accepts a target price for a price reduction, above zero and below the current price', async () => {
    const { api } = setup();
    expect((await api.saveAction(save({ episodeId: DAY_91, code: 'SEND_TO_AUCTION', targetPriceAmount: 15000 }))).kind).toBe('invalid');
    expect((await api.saveAction(save({ episodeId: DAY_91, targetPriceAmount: 0 }))).kind).toBe('invalid');
    expect((await api.saveAction(save({ episodeId: DAY_91, targetPriceAmount: 17995 }))).kind).toBe('invalid');
    expect((await api.saveAction(save({ episodeId: DAY_91, targetPriceAmount: 17994 }))).kind).toBe('saved');
  });

  it('clearing a plan removes its due date and target price', async () => {
    const { api } = setup();
    await api.saveAction(save({ episodeId: DAY_91, targetPriceAmount: 16995 }));
    const cleared = await api.saveAction(save({ episodeId: DAY_91, code: null, expectedVersion: 1 }));
    expect(cleared).toMatchObject({ kind: 'saved', action: { state: 'cleared', dueDate: null, targetPrice: null } });
  });

  it('treats a plan as overdue only after its due date has passed', async () => {
    const t = setup();
    await t.api.saveAction(save({ episodeId: DAY_91, dueDate: '2026-12-05' }));
    t.setNow(new Date('2026-12-05T12:00:00Z'));
    expect((await t.api.listInventory({ view: 'plan-overdue', pageSize: 50 })).totalCount).toBe(0);
    t.setNow(new Date('2026-12-06T12:00:00Z'));
    const overdue = await t.api.listInventory({ view: 'plan-overdue', pageSize: 50 });
    expect(overdue.rows.map((r) => r.episodeId)).toEqual([DAY_91]);
    expect(overdue.summary.plansOverdue).toBe(1);
  });

  it('reads plans saved before due dates existed', async () => {
    const t = setup();
    t.store.setItem(
      'vehicle-hub.aging-actions.v1:demo-group',
      JSON.stringify({
        actions: { [DAY_91]: { version: 1, state: 'active', code: 'UNDER_REVIEW', note: null, updatedBy: 'Alex Morgan', updatedAt: '2026-12-01T09:00:00Z' } },
        history: {},
        idempotency: {},
      }),
    );
    const rows = await listAll(t.api, { view: 'aging', pageSize: 50 });
    expect(rows.find((r) => r.episodeId === DAY_91)?.action).toMatchObject({ code: 'UNDER_REVIEW', dueDate: null, targetPrice: null });
  });
});

describe('inventory freshness', () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => {
    t = setup();
  });

  it('keeps stock readable but blocks saves while source verification has stopped, then recovers', async () => {
    t.api.pauseFeed();
    t.advance(121_000);
    const page = await t.api.listInventory({ view: 'aging', pageSize: 5 });
    expect(page.rows.length).toBeGreaterThan(0);
    expect(page.freshness.stale).toBe(true);
    expect((await t.api.saveAction(save({ episodeId: DAY_91 }))).kind).toBe('stale-inventory');

    t.api.resumeFeed();
    const recovered = await t.api.listInventory({ view: 'aging', pageSize: 5 });
    expect(recovered.freshness.stale).toBe(false);
    expect((await t.api.saveAction(save({ episodeId: DAY_91 }))).kind).toBe('saved');
  });

  it('is not stale before 120 seconds without verification', async () => {
    t.api.pauseFeed();
    t.advance(119_000);
    expect((await t.api.listInventory({ view: 'all', pageSize: 1 })).freshness.stale).toBe(false);
  });
});

describe('observability', () => {
  it('logs operation, request ID, duration and outcome without notes', async () => {
    const t = setup();
    await t.api.saveAction(save({ episodeId: DAY_91, note: 'confidential pricing note' }));
    const event = t.logger.events.find((e) => e.op === 'saveAction');
    expect(event).toMatchObject({ level: 'info', outcome: 'saved' });
    expect(event?.requestId).toBeTruthy();
    expect(typeof event?.durationMs).toBe('number');
    expect(JSON.stringify(t.logger.events)).not.toContain('confidential');
  });

  it('surfaces transport failures as ApiError and logs them as errors', async () => {
    const t = setup();
    t.api.failNext('listInventory');
    await expect(t.api.listInventory({ view: 'all', pageSize: 5 })).rejects.toBeInstanceOf(ApiError);
    expect(t.logger.events.at(-1)).toMatchObject({ level: 'error', op: 'listInventory', outcome: 'unavailable' });
  });
});
