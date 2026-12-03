/** Proposed actions a manager can record for an aging vehicle. */
export const ACTION_CODES = [
  'PRICE_REDUCTION_PLANNED',
  'MARKETING_PUSH',
  'TRANSFER_TO_BRANCH',
  'SEND_TO_AUCTION',
  'RETURN_TO_SUPPLIER',
  'UNDER_REVIEW',
] as const;

export type ActionCode = (typeof ACTION_CODES)[number];

export const ACTION_LABELS: Readonly<Record<ActionCode, string>> = {
  PRICE_REDUCTION_PLANNED: 'Price Reduction Planned',
  MARKETING_PUSH: 'Marketing Push',
  TRANSFER_TO_BRANCH: 'Transfer to Another Branch',
  SEND_TO_AUCTION: 'Send to Auction',
  RETURN_TO_SUPPLIER: 'Return to Supplier',
  UNDER_REVIEW: 'Under Review',
};

export const NOTE_MAX_LENGTH = 500;

export function isActionCode(value: unknown): value is ActionCode {
  return typeof value === 'string' && (ACTION_CODES as readonly string[]).includes(value);
}

/** Trims a note and rejects one that is too long. Returns null for an empty note. */
export function normaliseNote(note: string | null | undefined): { ok: true; value: string | null } | { ok: false; message: string } {
  const trimmed = (note ?? '').trim();
  if (trimmed.length > NOTE_MAX_LENGTH) {
    return { ok: false, message: `Note must be ${NOTE_MAX_LENGTH} characters or fewer.` };
  }
  return { ok: true, value: trimmed === '' ? null : trimmed };
}
