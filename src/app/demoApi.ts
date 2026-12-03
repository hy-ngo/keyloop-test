/**
 * Wires the mock adapter for the browser demo.
 *
 * The demo clock starts at noon (London) on DEMO_BUSINESS_DATE and then runs
 * in real time, so ages are deterministic for reviewers while freshness and
 * refresh behave live. Query parameters for testing:
 *   ?today=YYYY-MM-DD   start the demo clock on another business date
 *   ?latency=0          remove the simulated network delay
 */
import { toDayNumber } from '../domain/aging';
import { buildFixtures, DEMO_BUSINESS_DATE, DEMO_TIME_ZONE } from '../api/mock/fixtures';
import { MockInventoryApi } from '../api/mock/mockInventoryApi';
import { consoleLogger } from '../observability/logger';

function readParams() {
  const params = new URLSearchParams(window.location.search);
  const today = params.get('today');
  const latency = Number(params.get('latency'));
  return {
    today: today && toDayNumber(today) !== null ? today : DEMO_BUSINESS_DATE,
    // Clamped so a crafted link cannot make the demo unusably slow.
    latencyMs: Number.isFinite(latency) && params.has('latency') ? Math.min(Math.max(latency, 0), 2000) : 250,
  };
}

export function createDemoApi(): { api: MockInventoryApi; timeZone: string } {
  const { today, latencyMs } = readParams();
  const start = new Date(`${today}T12:00:00Z`).getTime();
  const loadedAt = Date.now();
  const api = new MockInventoryApi({
    fixtures: buildFixtures(),
    clock: () => new Date(start + (Date.now() - loadedAt)),
    store: window.localStorage,
    timeZone: DEMO_TIME_ZONE,
    logger: consoleLogger,
    latencyMs,
    // Web Locks serialise saves across tabs where the browser supports them.
    ...('locks' in navigator ? { lock: navigator.locks } : {}),
  });
  return { api, timeZone: DEMO_TIME_ZONE };
}
