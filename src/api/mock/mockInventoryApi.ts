/**
 * Mock implementation of InventoryApi.
 *
 * It behaves like the proposed backend so the UI can be built and tested
 * against realistic semantics:
 *  - filtering, ordering and keyset pagination happen "server-side";
 *  - cursors freeze the business date and are bound to the filters;
 *  - writes use optimistic concurrency (expectedVersion) and idempotency keys;
 *  - each accepted change appends an audit entry in the same write;
 *  - saves are blocked when inventory freshness cannot be verified.
 *
 * Proposals persist in a key-value store (localStorage in the browser), read
 * fresh on every call so two tabs see each other's writes and conflicts.
 */
import { isActionCode, normaliseNote } from '../../domain/actions';
import { agingSeverity, businessDateFor, daysInStock, isAging, matchesAgeBand } from '../../domain/aging';
import { isPlanOverdue, needsPlan, validatePlanDetails } from '../../domain/plans';
import { newRequestId, type Logger } from '../../observability/logger';
import {
  ApiError,
  type ActionHistoryEntry,
  type ActionRecord,
  type FilterOptions,
  type InventoryApi,
  type InventoryRow,
  type ListQuery,
  type ListResult,
  type PlanSnapshot,
  type SaveActionRequest,
  type SaveOutcome,
  type StockEpisode,
} from '../contract';

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function memoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

/** Subset of the Web Locks API (navigator.locks) used to serialise writes across tabs. */
export interface WriteLock {
  request<T>(name: string, callback: () => T | Promise<T>): Promise<T>;
}

export interface MockApiOptions {
  fixtures: StockEpisode[];
  clock: () => Date;
  store: KeyValueStore;
  timeZone: string;
  logger: Logger;
  tenantId?: string;
  latencyMs?: number;
  /** Inventory older than this without verification is stale. */
  staleAfterMs?: number;
  idempotencyTtlMs?: number;
  /** When given, every save's read-check-write runs under this lock, so two tabs cannot interleave. */
  lock?: WriteLock;
}

interface IdempotencyRecord {
  fingerprint: string;
  outcome: SaveOutcome;
  expiresAt: number;
}

interface ActionDocument {
  actions: Record<string, ActionRecord>;
  history: Record<string, ActionHistoryEntry[]>;
  idempotency: Record<string, IdempotencyRecord>;
}

interface CursorPayload {
  k: [string, string];
  b: string;
  f: string;
}

const MAX_PAGE_SIZE = 100;
/** Sort key for unknown dates: they go after every known date (oldest first). */
const UNKNOWN_DATE_SORT = '9999-12-31';

export class MockInventoryApi implements InventoryApi {
  private readonly stock: StockEpisode[];
  private readonly storageKey: string;
  private readonly staleAfterMs: number;
  private readonly idempotencyTtlMs: number;
  private feedPaused = false;
  private verifiedAtMs: number;
  private failNextCall: string | null = null;

  constructor(private readonly options: MockApiOptions) {
    this.stock = options.fixtures.map((e) => ({ ...e }));
    this.storageKey = `vehicle-hub.aging-actions.v1:${options.tenantId ?? 'demo-group'}`;
    this.staleAfterMs = options.staleAfterMs ?? 120_000;
    this.idempotencyTtlMs = options.idempotencyTtlMs ?? 24 * 60 * 60 * 1000;
    this.verifiedAtMs = options.clock().getTime();
  }

  // ---------------------------------------------------------------- reads

  async getFilterOptions(): Promise<FilterOptions> {
    return this.run('getFilterOptions', async () => {
      const modelsByMake: Record<string, string[]> = {};
      for (const e of this.stock) {
        const models = (modelsByMake[e.make] ??= []);
        if (!models.includes(e.model)) models.push(e.model);
      }
      for (const models of Object.values(modelsByMake)) models.sort();
      const branches = [...new Map(this.stock.map((e) => [e.branchId, e.branchName])).entries()]
        .map(([id, name]) => ({ id, name }))
        .sort((a, b) => a.name.localeCompare(b.name));
      const result: FilterOptions = { makes: Object.keys(modelsByMake).sort(), modelsByMake, branches };
      return { result, outcome: 'ok' };
    });
  }

  async listInventory(query: ListQuery): Promise<ListResult> {
    return this.run('listInventory', async (requestId) => {
      const pageSize = Math.min(Math.max(1, Math.floor(query.pageSize)), MAX_PAGE_SIZE);
      const filterKey = JSON.stringify([query.view, query.make ?? '', query.model ?? '', query.branchId ?? '', query.ageBand ?? 'any']);

      let businessDate = this.businessDate();
      let after: [string, string] | null = null;
      if (query.cursor) {
        const cursor = decodeCursor(query.cursor);
        if (!cursor || cursor.f !== filterKey) {
          throw new ApiError('Cursor does not match the current filters', 'invalid-cursor', requestId);
        }
        // Freeze the business date for the whole paging session.
        businessDate = cursor.b;
        after = cursor.k;
      }

      this.verifyFeed();
      const actions = this.readDocument().actions;
      const rows = this.stock.map((e) => toRow(e, businessDate, normaliseAction(actions[e.episodeId])));

      const matching = rows
        .filter((r) => (query.make ? r.make === query.make : true))
        .filter((r) => (query.model ? r.model === query.model : true))
        .filter((r) => (query.branchId ? r.branchId === query.branchId : true))
        .filter((r) => matchesAgeBand(r.daysInStock, query.ageBand ?? 'any'))
        .filter((r) => {
          if (query.view === 'aging') return r.isAging;
          // "Needs a plan" is applied before pagination so pages and counts stay accurate.
          if (query.view === 'needs-plan') return needsPlan(r);
          if (query.view === 'plan-overdue') return isPlanOverdue(r.action, businessDate);
          return true;
        })
        .sort(compareRows);

      const startIndex = after ? matching.findIndex((r) => compareKey(sortKey(r), after) > 0) : 0;
      const start = startIndex === -1 ? matching.length : startIndex;
      const page = matching.slice(start, start + pageSize);
      const last = page.at(-1);
      const hasMore = start + pageSize < matching.length;

      const result: ListResult = {
        rows: page,
        nextCursor: hasMore && last ? encodeCursor({ k: sortKey(last), b: businessDate, f: filterKey }) : null,
        totalCount: matching.length,
        summary: {
          inStock: rows.length,
          aging: rows.filter((r) => r.isAging).length,
          agingBySeverity: {
            aging: rows.filter((r) => agingSeverity(r.daysInStock) === 'aging').length,
            overaged: rows.filter((r) => agingSeverity(r.daysInStock) === 'overaged').length,
            critical: rows.filter((r) => agingSeverity(r.daysInStock) === 'critical').length,
          },
          agingWithoutPlan: rows.filter(needsPlan).length,
          plansOverdue: rows.filter((r) => isPlanOverdue(r.action, businessDate)).length,
          ageUnknown: rows.filter((r) => r.daysInStock === null).length,
        },
        businessDate,
        freshness: this.freshness(),
      };
      return { result, outcome: 'ok', attrs: { rows: page.length, total: matching.length, view: query.view } };
    });
  }

  async getActionHistory(episodeId: string): Promise<ActionHistoryEntry[]> {
    return this.run('getActionHistory', async () => {
      const history = this.readDocument().history[episodeId] ?? [];
      return { result: [...history].reverse(), outcome: 'ok', attrs: { entries: history.length } };
    });
  }

  // ---------------------------------------------------------------- writes

  async saveAction(request: SaveActionRequest): Promise<SaveOutcome> {
    return this.run('saveAction', async (requestId) => {
      const { lock } = this.options;
      const result = lock
        ? await lock.request(this.storageKey, () => this.applySave(request, requestId))
        : this.applySave(request, requestId);
      return { result, outcome: result.kind, attrs: { code: request.code, expectedVersion: request.expectedVersion } };
    });
  }

  private applySave(request: SaveActionRequest, requestId: string): SaveOutcome {
    const doc = this.readDocument();
    const now = this.options.clock().getTime();
    this.purgeExpiredKeys(doc, now);

    // Idempotency keys are scoped to the caller and the operation.
    const scopedKey = `${request.actor}:saveAction:${request.idempotencyKey}`;
    const fingerprint = JSON.stringify([
      request.episodeId,
      request.code,
      request.note,
      request.dueDate,
      request.targetPriceAmount,
      request.expectedVersion,
    ]);
    const replay = doc.idempotency[scopedKey];
    if (replay) {
      if (replay.fingerprint !== fingerprint) {
        return { kind: 'invalid', message: 'Idempotency key was reused with a different request.' };
      }
      return replay.outcome;
    }

    if (!request.actor.trim()) return { kind: 'invalid', message: 'Actor is required.' };
    if (request.code !== null && !isActionCode(request.code)) {
      return { kind: 'invalid', message: 'Unknown action code.' };
    }
    const note = normaliseNote(request.note);
    if (!note.ok) return { kind: 'invalid', message: note.message };
    if (request.code === null && (note.value !== null || request.dueDate !== null || request.targetPriceAmount !== null)) {
      return { kind: 'invalid', message: 'A cleared plan cannot carry a note, due date or target price.' };
    }

    // A new write needs a fresh verification that the episode is current and eligible.
    this.verifyFeed();
    const freshness = this.freshness();
    if (freshness.stale) return { kind: 'stale-inventory', verifiedAt: freshness.verifiedAt };

    const episode = this.stock.find((e) => e.episodeId === request.episodeId);
    if (!episode) return { kind: 'not-eligible', reason: 'not-found' };

    const current = normaliseAction(doc.actions[request.episodeId]);
    const currentVersion = current?.version ?? 0;
    if (request.expectedVersion !== currentVersion) return { kind: 'conflict', current };

    const days = daysInStock(episode.stockEntryDate, this.businessDate());
    // Clearing is always allowed; recording a plan requires an aging vehicle that is not reserved.
    if (request.code !== null && !isAging(days)) return { kind: 'not-eligible', reason: 'not-aging' };
    if (request.code !== null && episode.status === 'RESERVED') return { kind: 'not-eligible', reason: 'reserved' };
    if (request.code !== null) {
      const details = validatePlanDetails({
        code: request.code,
        dueDate: request.dueDate,
        targetPriceAmount: request.targetPriceAmount,
        currentPrice: episode.price,
        businessDate: this.businessDate(),
      });
      if (!details.ok) return { kind: 'invalid', message: details.message };
    }

    const at = new Date(now).toISOString();
    const action: ActionRecord = {
      version: currentVersion + 1,
      state: request.code === null ? 'cleared' : 'active',
      code: request.code,
      note: note.value,
      dueDate: request.code === null ? null : request.dueDate,
      targetPrice:
        request.code === null || request.targetPriceAmount === null
          ? null
          : { amount: Math.round(request.targetPriceAmount), currency: episode.price?.currency ?? 'GBP' },
      updatedBy: request.actor,
      updatedAt: at,
    };
    const entry: ActionHistoryEntry = {
      version: action.version,
      previous: current ? snapshot(current) : null,
      next: snapshot(action),
      actor: request.actor,
      at,
      requestId,
    };
    const outcome: SaveOutcome = { kind: 'saved', action };

    // Action, audit entry and idempotency result are written together.
    doc.actions[request.episodeId] = action;
    (doc.history[request.episodeId] ??= []).push(entry);
    doc.idempotency[scopedKey] = { fingerprint, outcome, expiresAt: now + this.idempotencyTtlMs };
    this.writeDocument(doc);
    return outcome;
  }

  // ---------------------------------------------------------------- demo and test controls

  /** Stops inventory verification. backdateMs simulates an outage that started earlier. */
  pauseFeed(backdateMs = 0): void {
    this.feedPaused = true;
    this.verifiedAtMs = this.options.clock().getTime() - backdateMs;
  }

  resumeFeed(): void {
    this.feedPaused = false;
    this.verifyFeed();
  }

  isFeedPaused(): boolean {
    return this.feedPaused;
  }

  /** Simulates an upstream sale: the episode leaves current stock. */
  markSold(episodeId: string): void {
    const index = this.stock.findIndex((e) => e.episodeId === episodeId);
    if (index >= 0) this.stock.splice(index, 1);
  }

  /** Simulates a customer reservation or its cancellation. */
  setStatus(episodeId: string, status: StockEpisode['status']): void {
    const episode = this.stock.find((e) => e.episodeId === episodeId);
    if (episode) episode.status = status;
  }

  /** Simulates a branch transfer: same episode, same entry date, new branch. */
  transfer(episodeId: string, branchId: string, branchName: string): void {
    const episode = this.stock.find((e) => e.episodeId === episodeId);
    if (episode) Object.assign(episode, { branchId, branchName });
  }

  /** Makes the next call to the named operation fail with a transport error. */
  failNext(op: 'listInventory' | 'saveAction' | 'getFilterOptions' | 'getActionHistory'): void {
    this.failNextCall = op;
  }

  /**
   * Calls back when another tab changes saved plans (browser storage event).
   * Returns an unsubscribe function. Production would rely on refresh or a push channel.
   */
  onExternalChange(callback: () => void): () => void {
    if (typeof window === 'undefined') return () => {};
    const handler = (e: StorageEvent) => {
      if (e.key === null || e.key === this.storageKey) callback();
    };
    window.addEventListener('storage', handler);
    return () => window.removeEventListener('storage', handler);
  }

  resetData(): void {
    this.options.store.removeItem(this.storageKey);
  }

  // ---------------------------------------------------------------- internals

  private businessDate(): string {
    return businessDateFor(this.options.clock(), this.options.timeZone);
  }

  private verifyFeed(): void {
    if (!this.feedPaused) this.verifiedAtMs = this.options.clock().getTime();
  }

  private freshness() {
    const now = this.options.clock().getTime();
    return {
      verifiedAt: new Date(this.verifiedAtMs).toISOString(),
      stale: now - this.verifiedAtMs > this.staleAfterMs,
    };
  }

  private readDocument(): ActionDocument {
    const raw = this.options.store.getItem(this.storageKey);
    if (!raw) return { actions: {}, history: {}, idempotency: {} };
    try {
      const parsed = JSON.parse(raw) as Partial<ActionDocument>;
      return { actions: parsed.actions ?? {}, history: parsed.history ?? {}, idempotency: parsed.idempotency ?? {} };
    } catch {
      // Corrupt local data should not break the dashboard; start clean.
      return { actions: {}, history: {}, idempotency: {} };
    }
  }

  private writeDocument(doc: ActionDocument): void {
    this.options.store.setItem(this.storageKey, JSON.stringify(doc));
  }

  private purgeExpiredKeys(doc: ActionDocument, now: number): void {
    for (const [key, record] of Object.entries(doc.idempotency)) {
      if (record.expiresAt <= now) delete doc.idempotency[key];
    }
  }

  private async run<T>(
    op: string,
    fn: (requestId: string) => Promise<{ result: T; outcome: string; attrs?: Record<string, string | number | boolean | null> }>,
  ): Promise<T> {
    const requestId = newRequestId();
    const started = performance.now();
    try {
      if (this.options.latencyMs) await delay(this.options.latencyMs);
      if (this.failNextCall === op) {
        this.failNextCall = null;
        throw new ApiError('Simulated transport failure', 'unavailable', requestId);
      }
      const { result, outcome, attrs } = await fn(requestId);
      this.options.logger.log({
        level: outcome === 'ok' || outcome === 'saved' ? 'info' : 'warn',
        op,
        requestId,
        outcome,
        durationMs: Math.round(performance.now() - started),
        ...(attrs ? { attrs } : {}),
      });
      return result;
    } catch (error) {
      const code = error instanceof ApiError ? error.code : 'unexpected';
      this.options.logger.log({ level: 'error', op, requestId, outcome: code, durationMs: Math.round(performance.now() - started) });
      if (error instanceof ApiError) throw error;
      throw new ApiError('Unexpected error', 'unexpected', requestId);
    }
  }
}

// ------------------------------------------------------------------ helpers

/** Plans saved before due dates and target prices existed are read with those fields empty. */
function normaliseAction(action: ActionRecord | undefined): ActionRecord | null {
  if (!action) return null;
  return { ...action, dueDate: action.dueDate ?? null, targetPrice: action.targetPrice ?? null };
}

function snapshot(a: ActionRecord): PlanSnapshot {
  return { code: a.code, note: a.note, dueDate: a.dueDate, targetPrice: a.targetPrice };
}

function toRow(e: StockEpisode, businessDate: string, action: ActionRecord | null): InventoryRow {
  const days = daysInStock(e.stockEntryDate, businessDate);
  return { ...e, daysInStock: days, isAging: isAging(days), action };
}

function sortKey(r: InventoryRow): [string, string] {
  const date = r.daysInStock === null ? UNKNOWN_DATE_SORT : (r.stockEntryDate ?? UNKNOWN_DATE_SORT);
  return [date, r.episodeId];
}

function compareKey(a: [string, string], b: [string, string]): number {
  return a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]);
}

/** Oldest first; ties broken by episode ID for a stable order. */
function compareRows(a: InventoryRow, b: InventoryRow): number {
  return compareKey(sortKey(a), sortKey(b));
}

function encodeCursor(c: CursorPayload): string {
  return btoa(JSON.stringify(c));
}

function decodeCursor(cursor: string): CursorPayload | null {
  try {
    const value = JSON.parse(atob(cursor)) as CursorPayload;
    if (!Array.isArray(value.k) || typeof value.b !== 'string' || typeof value.f !== 'string') return null;
    return value;
  } catch {
    return null;
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
