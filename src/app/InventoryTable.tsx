import type { InventoryRow } from '../api/contract';
import { ACTION_LABELS } from '../domain/actions';
import { canRecordPlan, isPlanOverdue, needsPlan } from '../domain/plans';
import { agingSeverity, SEVERITY_LABELS } from '../domain/aging';
import { formatDate, formatDateTime, formatMoney } from './format';

interface Props {
  rows: InventoryRow[];
  timeZone: string;
  businessDate: string;
  onPlan: (row: InventoryRow) => void;
}

const STATUS_LABEL = { IN_STOCK: 'In stock', RESERVED: 'Reserved' } as const;

export function InventoryTable({ rows, timeZone, businessDate, onPlan }: Props) {
  if (rows.length === 0) {
    return <p className="empty">No vehicles match these filters.</p>;
  }
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th scope="col">Vehicle</th>
            <th scope="col">Branch</th>
            <th scope="col">Days in stock</th>
            <th scope="col">Price</th>
            <th scope="col">Status</th>
            <th scope="col">Proposed action</th>
            <th scope="col">
              <span className="visually-hidden">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const plan = row.action?.state === 'active' ? row.action : null;
            const severity = agingSeverity(row.daysInStock);
            return (
              <tr key={row.episodeId} className={severity ? `aging tier-${severity}` : undefined} data-testid={`row-${row.episodeId}`}>
                <td>
                  <div className="vehicle">
                    {row.year} {row.make} {row.model}
                  </div>
                  <div className="muted small">{row.stockNumber}</div>
                </td>
                <td>{row.branchName}</td>
                <td>
                  {row.daysInStock === null ? (
                    <span className="badge unknown" title="The stock-entry date is missing or invalid">
                      Age unknown
                    </span>
                  ) : (
                    <>
                      <span className="days">{row.daysInStock}</span>
                      {severity && <span className={`badge severity-${severity}`}>{SEVERITY_LABELS[severity]}</span>}
                      {row.stockEntryDate && <div className="muted small">since {formatDate(row.stockEntryDate)}</div>}
                    </>
                  )}
                </td>
                <td>{formatMoney(row.price)}</td>
                <td>{STATUS_LABEL[row.status]}</td>
                <td>
                  {plan?.code ? (
                    <>
                      <span className="plan">
                        {ACTION_LABELS[plan.code]}
                        {plan.targetPrice && <span className="target"> to {formatMoney(plan.targetPrice)}</span>}
                      </span>
                      {plan.dueDate &&
                        (isPlanOverdue(plan, businessDate) ? (
                          <div className="overdue small">Overdue since {formatDate(plan.dueDate)}</div>
                        ) : (
                          <div className="small">Due {formatDate(plan.dueDate)}</div>
                        ))}
                      <div className="muted small">
                        {plan.updatedBy}, {formatDateTime(plan.updatedAt, timeZone)}
                      </div>
                    </>
                  ) : needsPlan(row) ? (
                    <span className="needs-plan">Needs a plan</span>
                  ) : row.isAging ? (
                    <span className="muted" title="A plan is not needed while a customer deal is in progress">
                      Reserved: deal in progress
                    </span>
                  ) : (
                    <span className="muted">Not required</span>
                  )}
                </td>
                <td className="actions-cell">
                  {(plan || canRecordPlan(row)) && (
                    <button className="secondary" onClick={() => onPlan(row)} aria-label={`${plan ? 'Edit' : 'Add'} plan for ${row.stockNumber}`}>
                      {plan ? 'Edit plan' : 'Add plan'}
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
