import type { ActionRecord, StockStatus } from '../api/contract';

export function hasActivePlan(action: ActionRecord | null): boolean {
  return action !== null && action.state === 'active';
}

/**
 * Whether a vehicle should be flagged as needing a manager's plan.
 *
 * A reserved vehicle already has a customer deal in progress, so it is not
 * flagged even when aging. It still counts as aging and a manager may record
 * a plan for it (for example, if the deal falls through).
 */
export function needsPlan(row: { isAging: boolean; status: StockStatus; action: ActionRecord | null }): boolean {
  return row.isAging && row.status !== 'RESERVED' && !hasActivePlan(row.action);
}
