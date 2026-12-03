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
  updatedBy: string;
  updatedAt: string;
}

export interface ActionHistoryEntry {
  version: number;
  previous: { code: ActionCode | null; note: string | null } | null;
  next: { code: ActionCode | null; note: string | null };
  actor: string;
  at: string;
  requestId: string;
}

export interface InventoryRow extends StockEpisode {
  daysInStock: number | null;
  isAging: boolean;
  action: ActionRecord | null;
}

export type InventoryView = 'all' | 'aging' | 'needs-plan';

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

/**
 * Optional hooks the prototype uses to demonstrate behaviour a real backend
 * would show on its own: a stalled inventory feed, a reset, and changes made
 * in another tab. The dashboard works without them.
 */
export interface DemoControls {
  isFeedPaused(): boolean;
  pauseFeed(backdateMs?: number): void;
  resumeFeed(): void;
  resetData(): void;
  /** Calls back when plans change in another tab; returns an unsubscribe function. */
  onExternalChange(callback: () => void): () => void;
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
