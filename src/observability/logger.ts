/**
 * Structured operational logging.
 *
 * Events carry an operation name, request ID, duration and outcome so a
 * support report can be traced. They deliberately exclude manager notes,
 * VINs and raw payloads. In production these events would go to Keyloop's
 * telemetry pipeline (OpenTelemetry); the prototype writes JSON to the console.
 */

export type LogLevel = 'info' | 'warn' | 'error';

export interface LogEvent {
  level: LogLevel;
  op: string;
  requestId: string;
  outcome: string;
  durationMs?: number;
  /** Bounded, non-sensitive attributes only (counts, codes, flags). */
  attrs?: Record<string, string | number | boolean | null>;
}

export interface Logger {
  log(event: LogEvent): void;
}

export const consoleLogger: Logger = {
  log(event) {
    const line = JSON.stringify({ ts: new Date().toISOString(), service: 'aging-dashboard', ...event });
    if (event.level === 'error') console.error(line);
    else if (event.level === 'warn') console.warn(line);
    else console.info(line);
  },
};

/** Collects events in memory; used by tests to assert on telemetry. */
export function memoryLogger(): Logger & { events: LogEvent[] } {
  const events: LogEvent[] = [];
  return { events, log: (e) => events.push(e) };
}

export function newRequestId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
