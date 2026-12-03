/**
 * Synthetic stock for the prototype. All data is invented.
 *
 * Entry dates are fixed absolute dates (derived once from DEMO_BUSINESS_DATE),
 * so a vehicle's age only changes when the clock crosses local midnight and
 * never resets on reload. The set deliberately includes the day-90/day-91
 * boundary, missing and invalid dates, a future date and a vehicle with no price.
 */
import { addDays } from '../../domain/aging';
import type { StockEpisode, StockStatus } from '../contract';

export const DEMO_BUSINESS_DATE = '2026-12-03';
export const DEMO_TIME_ZONE = 'Europe/London';

export const BRANCHES = [
  { id: 'br-man', name: 'Manchester' },
  { id: 'br-lds', name: 'Leeds' },
  { id: 'br-bhm', name: 'Birmingham' },
] as const;

type BranchId = (typeof BRANCHES)[number]['id'];

/** age: days before DEMO_BUSINESS_DATE; null = missing date; 'invalid' = malformed; negative = future. */
type Seed = [make: string, model: string, year: number, branch: BranchId, age: number | null | 'invalid', price: number | null, status?: StockStatus];

const SEEDS: Seed[] = [
  ['Ford', 'Puma', 2024, 'br-man', 3, 21495],
  ['Volkswagen', 'Golf', 2023, 'br-lds', 9, 19750],
  ['Toyota', 'Yaris', 2024, 'br-bhm', 14, 17995, 'RESERVED'],
  ['Kia', 'Sportage', 2023, 'br-man', 22, 24250],
  ['Nissan', 'Qashqai', 2022, 'br-lds', 27, 18450],
  ['BMW', '1 Series', 2022, 'br-bhm', 33, 20995],
  ['Ford', 'Kuga', 2023, 'br-man', 41, 23900],
  ['Volkswagen', 'Polo', 2022, 'br-bhm', 47, 13995],
  ['Toyota', 'Corolla', 2023, 'br-lds', 55, 21250],
  ['Kia', 'Niro', 2022, 'br-bhm', 60, 19495],
  ['Nissan', 'Juke', 2023, 'br-man', 61, 17250],
  ['BMW', 'X1', 2021, 'br-lds', 68, 24995],
  ['Ford', 'Focus', 2021, 'br-bhm', 75, 14750],
  ['Volkswagen', 'Tiguan', 2022, 'br-man', 83, 25995],
  ['Toyota', 'RAV4', 2021, 'br-lds', 89, 27450],
  // Boundary pair: day 90 is not aging, day 91 is.
  ['Kia', 'Sportage', 2021, 'br-bhm', 90, 18995],
  ['Ford', 'Puma', 2022, 'br-man', 91, 17995],
  ['Nissan', 'Qashqai', 2021, 'br-bhm', 92, 16450],
  ['BMW', '1 Series', 2020, 'br-man', 97, 16995],
  ['Volkswagen', 'Golf', 2021, 'br-bhm', 104, 15750],
  ['Toyota', 'Yaris', 2021, 'br-man', 110, 13250, 'RESERVED'],
  ['Kia', 'Niro', 2021, 'br-lds', 118, 17495],
  ['Ford', 'Kuga', 2021, 'br-lds', 120, 18995],
  ['Nissan', 'Juke', 2021, 'br-lds', 121, 13995],
  ['BMW', 'X1', 2020, 'br-bhm', 134, 21450],
  ['Volkswagen', 'Polo', 2020, 'br-man', 149, 10995],
  ['Toyota', 'Corolla', 2020, 'br-bhm', 163, 15995],
  ['Ford', 'Focus', 2019, 'br-lds', 188, 9995],
  ['Kia', 'Sportage', 2020, 'br-man', 210, null],
  ['Volkswagen', 'Tiguan', 2020, 'br-lds', 245, 19995],
  // Data quality cases: shown as "Age unknown" and excluded from aging counts.
  ['Nissan', 'Qashqai', 2023, 'br-man', null, 19250],
  ['Toyota', 'RAV4', 2022, 'br-bhm', 'invalid', 25995],
  ['BMW', '1 Series', 2024, 'br-lds', -4, 26995],
  ['Ford', 'Puma', 2023, 'br-bhm', 6, 20450],
  ['Kia', 'Niro', 2024, 'br-man', 18, 25250],
  ['Volkswagen', 'Golf', 2022, 'br-man', 99, 16995],
];

function branchName(id: BranchId): string {
  const branch = BRANCHES.find((b) => b.id === id);
  if (!branch) throw new Error(`Unknown branch ${id}`);
  return branch.name;
}

export function buildFixtures(): StockEpisode[] {
  return SEEDS.map(([make, model, year, branch, age, price, status], i) => {
    const n = String(i + 1).padStart(3, '0');
    let stockEntryDate: string | null;
    if (age === null) stockEntryDate = null;
    else if (age === 'invalid') stockEntryDate = '2026-13-40';
    else stockEntryDate = addDays(DEMO_BUSINESS_DATE, -age);
    return {
      episodeId: `ep-${n}`,
      vehicleId: `veh-${n}`,
      stockNumber: `STK-${10400 + i + 1}`,
      make,
      model,
      year,
      branchId: branch,
      branchName: branchName(branch),
      stockEntryDate,
      status: status ?? 'IN_STOCK',
      price: price === null ? null : { amount: price, currency: 'GBP' },
    };
  });
}
