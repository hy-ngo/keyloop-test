/**
 * The dashboard UI must depend only on the InventoryApi contract, so the mock
 * can be replaced by an HTTP adapter without touching the views. Only the
 * demo wiring file may import the mock.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const APP_DIR = join(__dirname, '..', 'src', 'app');
const WIRING_FILE = 'demoApi.ts';

describe('architecture', () => {
  it('UI files other than the demo wiring do not import the mock adapter', () => {
    const offenders = readdirSync(APP_DIR)
      .filter((f) => /\.tsx?$/.test(f) && f !== WIRING_FILE)
      .filter((f) => /from '\.\.\/api\/mock\//.test(readFileSync(join(APP_DIR, f), 'utf8')));
    expect(offenders).toEqual([]);
  });
});
