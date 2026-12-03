import { useEffect, useId, useRef, useState } from 'react';
import type { ActionHistoryEntry, ActionRecord, InventoryApi, InventoryRow } from '../api/contract';
import { ACTION_CODES, ACTION_LABELS, NOTE_MAX_LENGTH, type ActionCode } from '../domain/actions';
import { newRequestId } from '../observability/logger';
import { formatDateTime } from './format';

interface Props {
  api: InventoryApi;
  row: InventoryRow;
  actor: string;
  timeZone: string;
  inventoryStale: boolean;
  onSaved: (episodeId: string, action: ActionRecord) => void;
  onClose: () => void;
}

type Banner =
  | { kind: 'conflict'; current: ActionRecord | null }
  | { kind: 'error'; message: string }
  | null;

/**
 * Editor for one vehicle's proposed action.
 *
 * Reliability rules:
 *  - The draft is never discarded by a failed or conflicting save.
 *  - A retry of the same draft reuses its idempotency key; any edit to the
 *    draft, or a decision to overwrite after a conflict, gets a new key.
 *  - On conflict the latest saved plan is shown next to the draft and the
 *    manager decides whether to keep theirs or take the saved one.
 */
export function ActionEditor({ api, row, actor, timeZone, inventoryStale, onSaved, onClose }: Props) {
  const active = row.action?.state === 'active' ? row.action : null;
  const [code, setCode] = useState<ActionCode | ''>(active?.code ?? '');
  const [note, setNote] = useState(active?.note ?? '');
  const [expectedVersion, setExpectedVersion] = useState(row.action?.version ?? 0);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<Banner>(null);
  const [history, setHistory] = useState<ActionHistoryEntry[] | null>(null);
  // Bumped after a conflict so the history shows the other manager's change.
  const [historyVersion, setHistoryVersion] = useState(0);
  const idempotencyKey = useRef(newRequestId());
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  // The button that opened the editor gets focus back when it closes.
  const [opener] = useState(() => document.activeElement);

  const renewKey = () => {
    idempotencyKey.current = newRequestId();
  };

  useEffect(() => {
    let cancelled = false;
    api
      .getActionHistory(row.episodeId)
      .then((h) => !cancelled && setHistory(h))
      .catch(() => !cancelled && setHistory([]));
    return () => {
      cancelled = true;
    };
  }, [api, row.episodeId, historyVersion]);

  useEffect(() => {
    // Native modal dialog: focus is trapped inside and the page behind is inert.
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    dialog?.querySelector<HTMLElement>('select')?.focus();
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [opener]);

  async function submit(nextCode: ActionCode | null) {
    setSaving(true);
    setBanner(null);
    try {
      const outcome = await api.saveAction({
        episodeId: row.episodeId,
        code: nextCode,
        note: nextCode === null ? null : note,
        expectedVersion,
        idempotencyKey: idempotencyKey.current,
        actor,
      });
      switch (outcome.kind) {
        case 'saved':
          onSaved(row.episodeId, outcome.action);
          return;
        case 'conflict':
          setBanner({ kind: 'conflict', current: outcome.current });
          setHistoryVersion((v) => v + 1);
          return;
        case 'stale-inventory':
          setBanner({ kind: 'error', message: 'Inventory could not be verified, so the plan was not saved. Your draft is kept. Try again when the feed recovers.' });
          return;
        case 'not-eligible':
          setBanner({
            kind: 'error',
            message:
              outcome.reason === 'not-found'
                ? 'This vehicle is no longer in stock, so a plan cannot be saved.'
                : outcome.reason === 'reserved'
                  ? 'This vehicle has been reserved by a customer, so a new plan is not needed.'
                  : 'Plans can only be recorded for aging stock (more than 90 days).',
          });
          return;
        case 'invalid':
          setBanner({ kind: 'error', message: outcome.message });
          return;
      }
    } catch {
      // Transport failure: keep the draft and the idempotency key so a retry is safe.
      setBanner({ kind: 'error', message: "Couldn't reach the server. Your draft is kept. Select Save again to retry." });
    } finally {
      setSaving(false);
    }
  }

  function keepMyDraft(current: ActionRecord | null) {
    setExpectedVersion(current?.version ?? 0);
    renewKey();
    setBanner(null);
  }

  function useSavedPlan(current: ActionRecord | null) {
    const saved = current?.state === 'active' ? current : null;
    setCode(saved?.code ?? '');
    setNote(saved?.note ?? '');
    setExpectedVersion(current?.version ?? 0);
    renewKey();
    setBanner(null);
  }

  const inConflict = banner?.kind === 'conflict';
  const canSave = code !== '' && !saving && !inventoryStale && !inConflict;
  const vehicle = `${row.year} ${row.make} ${row.model}`;

  return (
    <dialog
      ref={dialogRef}
      className="dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        // Escape closes the editor unless a save is in flight.
        e.preventDefault();
        if (!saving) onClose();
      }}
      onClick={(e) => {
        // A click on the backdrop lands on the <dialog> element itself.
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="dialog-body">
        <header className="dialog-header">
          <div>
            <h2 id={titleId}>Plan for {vehicle}</h2>
            <p className="muted">
              {row.stockNumber} · {row.branchName} · {row.daysInStock} days in stock
            </p>
          </div>
          <button className="icon-button" aria-label="Close" onClick={onClose} disabled={saving}>
            ×
          </button>
        </header>

        {inventoryStale && (
          <p className="notice warning" role="status">
            Inventory is not verified right now. You can prepare a plan, but saving is paused until the feed recovers.
          </p>
        )}

        {banner?.kind === 'error' && (
          <p className="notice error" role="alert">
            {banner.message}
          </p>
        )}

        {banner?.kind === 'conflict' && (
          <div className="notice conflict" role="alert">
            <p>
              <strong>This plan was changed by someone else while you were editing.</strong>
            </p>
            <p>
              Latest saved:{' '}
              {banner.current?.state === 'active' && banner.current.code ? (
                <>
                  <strong>{ACTION_LABELS[banner.current.code]}</strong>
                  {banner.current.note ? ` (“${banner.current.note}”)` : ''}
                </>
              ) : (
                <strong>No plan</strong>
              )}
              {banner.current && (
                <span className="muted">
                  {' '}
                  by {banner.current.updatedBy}, {formatDateTime(banner.current.updatedAt, timeZone)}
                </span>
              )}
            </p>
            <p className="muted">Your draft is below and has not been saved.</p>
            <div className="button-row">
              <button onClick={() => keepMyDraft(banner.current)}>Keep my draft</button>
              <button className="secondary" onClick={() => useSavedPlan(banner.current)}>
                Use the saved plan
              </button>
            </div>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (code !== '' && canSave) void submit(code);
          }}
        >
          <div className="field">
            <label htmlFor="plan-action">Proposed action</label>
            <select
              id="plan-action"
              value={code}
              onChange={(e) => {
                setCode(e.target.value as ActionCode | '');
                renewKey();
              }}
              disabled={saving}
            >
              <option value="">Choose an action</option>
              {ACTION_CODES.map((c) => (
                <option key={c} value={c}>
                  {ACTION_LABELS[c]}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="plan-note">Note (optional)</label>
            <textarea
              id="plan-note"
              value={note}
              maxLength={NOTE_MAX_LENGTH}
              rows={3}
              onChange={(e) => {
                setNote(e.target.value);
                renewKey();
              }}
              disabled={saving}
              placeholder="For example: reduce by £750 before the weekend"
            />
            <span className="muted small">
              {note.length}/{NOTE_MAX_LENGTH}
            </span>
          </div>

          <p className="muted small">Saving records the plan only. Price changes still go through the pricing workflow.</p>

          <div className="button-row">
            <button type="submit" disabled={!canSave}>
              {saving ? 'Saving…' : 'Save plan'}
            </button>
            {active && (
              <button
                type="button"
                className="secondary danger"
                disabled={saving || inventoryStale || inConflict}
                onClick={() => {
                  renewKey();
                  void submit(null);
                }}
              >
                Clear plan
              </button>
            )}
            <button type="button" className="secondary" onClick={onClose} disabled={saving}>
              Cancel
            </button>
          </div>
        </form>

        <section className="history" aria-label="Change history">
          <h3>Change history</h3>
          {history === null && <p className="muted small">Loading…</p>}
          {history?.length === 0 && <p className="muted small">No changes recorded yet.</p>}
          {history && history.length > 0 && (
            <ol>
              {history.map((h) => (
                <li key={h.version}>
                  <strong>{h.next.code ? ACTION_LABELS[h.next.code] : 'Plan cleared'}</strong>
                  {h.next.note ? ` (“${h.next.note}”)` : ''}
                  <span className="muted small">
                    {' '}
                    {h.actor}, {formatDateTime(h.at, timeZone)}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </dialog>
  );
}
