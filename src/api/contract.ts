/**
 * The contract between the dashboard UI and the inventory backend.
 *
 * The UI depends only on this interface. The prototype ships a mock adapter
 * (src/api/mock); a production HTTP adapter would implement the same
 * interface against `GET /inventory` and `PUT /inventory/{episodeId}/aging-action`
 * (see docs/openapi.yaml). Both adapters must pass tests/contract.test.ts.
 */
import type { ActionCode } from '../domain/actions';
import type { AgeBand, AgingSeverity } from '../domain/aging';

export type StockStatus = 'IN_STOCK' | 'RESERVED';

export interface Money {
  amount: number;
  currency: string;
}

/**
 * One period during which a vehicle is held in stock. A branch transfer keeps
 * the episode; a genuine sale and later reacquisition starts a new one.
 * Proposals attach to the episode, never to the VIN.
 */
export interface StockEpisode {
  episodeId: string;
  vehicleId: string;
  stockNumber: string;
  make: string;
  model: string;
  year: number;
  branchId: string;
  branchName: string;
  /** Group-local date the vehicle entered stock, YYYY-MM-DD, or null if unknown. */
  stockEntryDate: string | null;
  status: StockStatus;
  price: Money | null;
}

export interface ActionRecord {
  /** Monotonic version; 0 means no action has ever been recorded. */
  version: number;
  state: 'active' | 'cleared';
  code: ActionCode | null;
  note: string | null;
  /** Group-local date (YYYY-MM-DD) by which the plan should be carried out. Null when cleared. */
  dueDate: string | null;
  /** Planned new advertised price, only for Price Reduction Planned. */
  targetPrice: Money | null;
  updatedBy: string;
  updatedAt: string;
}

export interface PlanSnapshot {
  code: ActionCode | null;
  note: string | null;
  dueDate: string | null;
  targetPrice: Money | null;
}

export interface ActionHistoryEntry {
  version: number;
  previous: PlanSnapshot | null;
  next: PlanSnapshot;
  actor: string;
  at: string;
  requestId: string;
}

export interface InventoryRow extends StockEpisode {
  daysInStock: number | null;
  isAging: boolean;
  action: ActionRecord | null;
}

/** 'plan-overdue' lists vehicles whose active plan is past its due date. */
export type InventoryView = 'all' | 'aging' | 'needs-plan' | 'plan-overdue';

export interface ListQuery {
  view: InventoryView;
  make?: string;
  model?: string;
  branchId?: string;
  ageBand?: AgeBand;
  pageSize: number;
  cursor?: string;
}

export interface Freshness {
  /** Last time the inventory source was verified, ISO instant. */
  verifiedAt: string;
  stale: boolean;
}

export interface ListResult {
  rows: InventoryRow[];
  nextCursor: string | null;
  /** Rows matching the filters across all pages. */
  totalCount: number;
  /** Summary counts for the caller's scope, independent of the selected view. */
  summary: {
    inStock: number;
    aging: number;
    agingBySeverity: Record<AgingSeverity, number>;
    agingWithoutPlan: number;
    plansOverdue: number;
    ageUnknown: number;
  };
  businessDate: string;
  freshness: Freshness;
}

export interface FilterOptions {
  makes: string[];
  modelsByMake: Record<string, string[]>;
  branches: Array<{ id: string; name: string }>;
}

export interface SaveActionRequest {
  episodeId: string;
  /** null clears the current proposal. */
  code: ActionCode | null;
  note: string | null;
  /** Required when recording a plan; null when clearing. */
  dueDate: string | null;
  /** Optional, Price Reduction Planned only; in the vehicle's currency. */
  targetPriceAmount: number | null;
  expectedVersion: number;
  idempotencyKey: string;
  actor: string;
}

export type SaveOutcome =
  | { kind: 'saved'; action: ActionRecord }
  | { kind: 'conflict'; current: ActionRecord | null }
  | { kind: 'stale-inventory'; verifiedAt: string }
  | { kind: 'not-eligible'; reason: 'not-found' | 'not-in-stock' | 'not-aging' | 'reserved' }
  | { kind: 'invalid'; message: string };

export interface InventoryApi {
  getFilterOptions(): Promise<FilterOptions>;
  listInventory(query: ListQuery): Promise<ListResult>;
  saveAction(request: SaveActionRequest): Promise<SaveOutcome>;
  getActionHistory(episodeId: string): Promise<ActionHistoryEntry[]>;
}

/** Thrown for transport-level failures (timeouts, network, 5xx). Business outcomes are returned, not thrown. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: 'unavailable' | 'invalid-cursor' | 'unexpected',
    readonly requestId: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}
