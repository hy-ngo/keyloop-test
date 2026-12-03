import type { ActionRecord, Money, StockStatus } from '../api/contract';
import type { ActionCode } from './actions';
import { addDays, toDayNumber } from './aging';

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

export const DEFAULT_DUE_IN_DAYS = 7;
export const MAX_DUE_IN_DAYS = 90;

/** Default due date for a new plan. */
export function defaultDueDate(businessDate: string): string {
  return addDays(businessDate, DEFAULT_DUE_IN_DAYS);
}

/** An active plan is overdue once the business date is after its due date (due today is not overdue). */
export function isPlanOverdue(action: ActionRecord | null, businessDate: string): boolean {
  if (!hasActivePlan(action) || !action?.dueDate) return false;
  const due = toDayNumber(action.dueDate);
  const today = toDayNumber(businessDate);
  return due !== null && today !== null && due < today;
}

export type PlanValidation = { ok: true } | { ok: false; message: string };

/** Rules for the plan details beyond the action code. Shared by the API and the editor. */
export function validatePlanDetails(input: {
  code: ActionCode;
  dueDate: string | null;
  targetPriceAmount: number | null;
  currentPrice: Money | null;
  businessDate: string;
}): PlanValidation {
  const due = input.dueDate === null ? null : toDayNumber(input.dueDate);
  const today = toDayNumber(input.businessDate);
  if (due === null || today === null) return { ok: false, message: 'Choose a due date for the plan.' };
  if (due < today) return { ok: false, message: 'The due date cannot be in the past.' };
  if (due > today + MAX_DUE_IN_DAYS) return { ok: false, message: `The due date must be within ${MAX_DUE_IN_DAYS} days.` };

  if (input.targetPriceAmount !== null) {
    if (input.code !== 'PRICE_REDUCTION_PLANNED') {
      return { ok: false, message: 'A target price only applies to a price reduction.' };
    }
    if (!Number.isFinite(input.targetPriceAmount) || input.targetPriceAmount <= 0) {
      return { ok: false, message: 'The target price must be more than zero.' };
    }
    if (input.currentPrice && input.targetPriceAmount >= input.currentPrice.amount) {
      return { ok: false, message: 'The target price must be below the current price.' };
    }
  }
  return { ok: true };
}
