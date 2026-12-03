import type { ActionRecord, StockStatus } from '../api/contract';

export function hasActivePlan(action: ActionRecord | null): boolean {
  return action !== null && action.state === 'active';
}

/**
 * Whether a vehicle should be flagged as needing a manager's plan.
 * A reserved vehicle has a customer deal in progress, so it is not flagged
 * even when aging; it still counts as aging.
 */
/**
 * Whether a manager may record a new plan. Reserved vehicles cannot take a
 * new plan: if the deal falls through the vehicle returns to stock and is
 * flagged again. An existing plan can always be edited or cleared.
 */
export function canRecordPlan(row: { isAging: boolean; status: StockStatus }): boolean {
  return row.isAging && row.status !== 'RESERVED';
}

export function needsPlan(row: { isAging: boolean; status: StockStatus; action: ActionRecord | null }): boolean {
  return canRecordPlan(row) && !hasActivePlan(row.action);
}
