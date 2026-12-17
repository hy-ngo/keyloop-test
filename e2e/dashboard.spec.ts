import { expect, test, type Page } from '@playwright/test';

// Day-91 Ford Puma (aging) and day-90 Kia Sportage (not aging) from the fixtures.
const DAY_91 = 'ep-017';
const DAY_90 = 'ep-016';

async function open(page: Page, params = 'latency=0') {
  await page.goto(`/?${params}`);
  await expect(page.locator('table')).toBeVisible();
}

async function filterTo(page: Page, make: string, model: string) {
  await page.getByLabel('Make').selectOption(make);
  await page.getByLabel('Model').selectOption(model);
}

test.beforeEach(async ({ page }) => {
  // Each test starts with no saved plans.
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('e2e.initialised')) {
      localStorage.clear();
      sessionStorage.setItem('e2e.initialised', '1');
    }
  });
});

test('shows aging stock prominently, oldest first, and excludes day 90', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('button', { name: /Aging stock/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('result-count')).toContainText('of 15');
  const firstDays = page.locator('tbody tr').first().locator('.days');
  await expect(firstDays).toHaveText('245');

  await filterTo(page, 'Ford', 'Puma');
  await expect(page.getByTestId(`row-${DAY_91}`)).toContainText('91');
  await expect(page.getByTestId(`row-${DAY_91}`)).toContainText('Aging');

  await page.getByLabel('Make').selectOption('Kia');
  await page.getByLabel('Model').selectOption('Sportage');
  await expect(page.getByTestId(`row-${DAY_90}`)).toHaveCount(0);
  await page.getByRole('button', { name: /All stock/ }).click();
  await expect(page.getByTestId(`row-${DAY_90}`)).toBeVisible();
  await expect(page.getByTestId(`row-${DAY_90}`).getByText('Aging', { exact: true })).toHaveCount(0);
});

test('filters by make, model, branch and age', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: /All stock/ }).click();
  await page.getByLabel('Branch').selectOption({ label: 'Leeds' });
  await page.getByLabel('Age', { exact: true }).selectOption('181+');
  const rows = page.locator('tbody tr');
  await expect(rows).toHaveCount(2);
  for (const row of await rows.all()) await expect(row).toContainText('Leeds');

  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.getByLabel('Age', { exact: true }).selectOption('unknown');
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText('Age unknown');
});

test('pages through results with a stable order', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: /All stock/ }).click();
  await expect(page.getByTestId('result-count')).toHaveText('Showing 1 to 10 of 36 · Page 1 of 4');
  await expect(page.getByRole('button', { name: /Previous/ })).toBeDisabled();
  await page.getByRole('button', { name: /Next/ }).click();
  await expect(page.getByTestId('result-count')).toHaveText('Showing 11 to 20 of 36 · Page 2 of 4');
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: /Next/ }).click();
  await expect(page.getByTestId('result-count')).toHaveText('Showing 31 to 36 of 36 · Page 4 of 4');
  await expect(page.getByRole('button', { name: /Next/ })).toBeDisabled();
  await page.getByRole('button', { name: /Previous/ }).click();
  await expect(page.getByTestId('result-count')).toHaveText('Showing 21 to 30 of 36 · Page 3 of 4');
});

test('rows per page shows all aging vehicles on one page', async ({ page }) => {
  await open(page);
  await expect(page.getByTestId('result-count')).toHaveText('Showing 1 to 10 of 15 · Page 1 of 2');
  await page.getByLabel('Rows per page').selectOption('25');
  await expect(page.getByTestId('result-count')).toHaveText('Showing 1 to 15 of 15 · Page 1 of 1');
  await expect(page.locator('tbody tr')).toHaveCount(15);
  await expect(page.getByRole('button', { name: /Next/ })).toBeDisabled();
});

test('manager records, edits and clears a plan; it persists across reload with history', async ({ page }) => {
  await open(page);
  await filterTo(page, 'Ford', 'Puma');
  await page.getByRole('button', { name: 'Add plan for STK-10417' }).click();
  await page.getByLabel('Proposed action').selectOption('PRICE_REDUCTION_PLANNED');
  await page.getByLabel('Note (optional)').fill('Reduce by £750 before the weekend');
  await page.getByRole('button', { name: 'Save plan' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Plan saved: Price Reduction Planned' })).toBeVisible();

  const row = page.getByTestId(`row-${DAY_91}`);
  await expect(row).toContainText('Price Reduction Planned');
  await expect(row).toContainText('Alex Morgan');

  await page.reload();
  await filterTo(page, 'Ford', 'Puma');
  await expect(row).toContainText('Price Reduction Planned');

  await page.getByRole('button', { name: 'Edit plan for STK-10417' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Note (optional)')).toHaveValue('Reduce by £750 before the weekend');
  await expect(dialog.getByLabel('Change history')).toContainText('Price Reduction Planned');
  await dialog.getByRole('button', { name: 'Clear plan' }).click();
  await expect(row).toContainText('Needs a plan');
});

test('"Needs a plan" drops a vehicle once it has a plan', async ({ page }) => {
  await open(page);
  await page.getByRole('navigation', { name: 'Inventory views' }).getByRole('button', { name: /Needs a plan/ }).click();
  // 15 aging vehicles, one of which is reserved and needs no plan.
  await expect(page.getByTestId('result-count')).toContainText('of 14');
  await page.getByRole('button', { name: 'Add plan for STK-10430' }).click();
  await page.getByLabel('Proposed action').selectOption('SEND_TO_AUCTION');
  await page.getByRole('button', { name: 'Save plan' }).click();
  await expect(page.getByTestId('result-count')).toContainText('of 13');
  await expect(page.getByTestId('row-ep-030')).toHaveCount(0);
});

test('two managers editing the same vehicle: the second sees a conflict and keeps their draft', async ({ context }) => {
  const alex = await context.newPage();
  const sam = await context.newPage();
  for (const p of [alex, sam]) {
    await open(p);
    await filterTo(p, 'Ford', 'Puma');
  }
  await sam.getByLabel('Signed in as').selectOption('Sam Patel');

  await alex.getByRole('button', { name: 'Add plan for STK-10417' }).click();
  await sam.getByRole('button', { name: 'Add plan for STK-10417' }).click();

  await alex.getByLabel('Proposed action').selectOption('PRICE_REDUCTION_PLANNED');
  await alex.getByRole('button', { name: 'Save plan' }).click();
  await expect(alex.getByRole('status').filter({ hasText: 'Plan saved' })).toBeVisible();

  await sam.getByLabel('Proposed action').selectOption('SEND_TO_AUCTION');
  await sam.getByLabel('Note (optional)').fill('Auction on Friday');
  await sam.getByRole('button', { name: 'Save plan' }).click();

  const conflict = sam.getByRole('alert').filter({ hasText: 'changed by someone else' });
  await expect(conflict).toContainText('Price Reduction Planned');
  await expect(conflict).toContainText('Alex Morgan');
  await expect(sam.getByLabel('Proposed action')).toHaveValue('SEND_TO_AUCTION');
  await expect(sam.getByLabel('Note (optional)')).toHaveValue('Auction on Friday');
  await expect(sam.getByRole('button', { name: 'Save plan' })).toBeDisabled();
  await expect(sam.getByLabel('Change history')).toContainText('Alex Morgan');

  await conflict.getByRole('button', { name: 'Keep my draft' }).click();
  await sam.getByRole('button', { name: 'Save plan' }).click();
  await expect(sam.getByTestId(`row-${DAY_91}`)).toContainText('Send to Auction');
  await expect(sam.getByTestId(`row-${DAY_91}`)).toContainText('Sam Patel');
});

test('feed outage keeps stock visible, blocks saves without losing the draft, and recovers', async ({ page }) => {
  await open(page);
  await filterTo(page, 'Ford', 'Puma');
  await page.getByRole('button', { name: 'Simulate feed outage' }).click();
  await expect(page.getByTestId('stale-banner')).toBeVisible();
  await expect(page.getByTestId(`row-${DAY_91}`)).toBeVisible();

  await page.getByRole('button', { name: 'Add plan for STK-10417' }).click();
  await page.getByLabel('Proposed action').selectOption('MARKETING_PUSH');
  await page.getByLabel('Note (optional)').fill('Feature on homepage');
  await expect(page.getByRole('button', { name: 'Save plan' })).toBeDisabled();
  await page.getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('button', { name: 'Restore inventory feed' }).click();
  await expect(page.getByTestId('stale-banner')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add plan for STK-10417' }).click();
  await page.getByLabel('Proposed action').selectOption('MARKETING_PUSH');
  await page.getByRole('button', { name: 'Save plan' }).click();
  await expect(page.getByTestId(`row-${DAY_91}`)).toContainText('Marketing Push');
});

test('aging is stable across reload and moves on with the business date', async ({ page }) => {
  await open(page);
  await page.reload();
  await filterTo(page, 'Ford', 'Puma');
  await expect(page.getByTestId(`row-${DAY_91}`).locator('.days')).toHaveText('91');

  // One business day later the day-90 vehicle becomes aging.
  await open(page, 'latency=0&today=2026-12-18');
  await expect(page.getByTestId('result-count')).toContainText('of 16');
  await filterTo(page, 'Kia', 'Sportage');
  await expect(page.getByTestId(`row-${DAY_90}`)).toContainText('91');
});

test('API calls emit structured logs without manager notes', async ({ page }) => {
  const logs: string[] = [];
  page.on('console', (m) => logs.push(m.text()));
  await open(page);
  await filterTo(page, 'Ford', 'Puma');
  await page.getByRole('button', { name: 'Add plan for STK-10417' }).click();
  await page.getByLabel('Proposed action').selectOption('UNDER_REVIEW');
  await page.getByLabel('Note (optional)').fill('secret-note-text');
  await page.getByRole('button', { name: 'Save plan' }).click();
  await expect(page.getByTestId(`row-${DAY_91}`)).toContainText('Under Review');

  const events = logs.flatMap((l) => {
    try {
      return [JSON.parse(l) as Record<string, unknown>];
    } catch {
      return [];
    }
  });
  const save = events.find((e) => e.op === 'saveAction');
  expect(save).toMatchObject({ outcome: 'saved', service: 'aging-dashboard' });
  expect(save?.requestId).toBeTruthy();
  expect(logs.join('\n')).not.toContain('secret-note-text');
});

test('a plan saved in one tab appears in another tab without a reload', async ({ context }) => {
  const alex = await context.newPage();
  const sam = await context.newPage();
  for (const p of [alex, sam]) {
    await open(p);
    await filterTo(p, 'Ford', 'Puma');
  }
  await expect(sam.getByTestId(`row-${DAY_91}`)).toContainText('Needs a plan');

  await alex.getByRole('button', { name: 'Add plan for STK-10417' }).click();
  await alex.getByLabel('Proposed action').selectOption('TRANSFER_TO_BRANCH');
  await alex.getByRole('button', { name: 'Save plan' }).click();

  // Well inside the 30 s poll interval, so this proves the storage-event refresh.
  await expect(sam.getByTestId(`row-${DAY_91}`)).toContainText('Transfer to Another Branch', { timeout: 3000 });
});

test('the editor is a modal dialog: Escape closes it and focus returns to the opener', async ({ page }) => {
  await open(page);
  await filterTo(page, 'Ford', 'Puma');
  const opener = page.getByRole('button', { name: 'Add plan for STK-10417' });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: /Plan for 2022 Ford Puma/ });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Proposed action')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test('a reserved aging vehicle is shown as aging but not flagged as needing a plan', async ({ page }) => {
  await open(page);
  await filterTo(page, 'Toyota', 'Yaris');
  const reserved = page.getByTestId('row-ep-021');
  await expect(reserved).toContainText('Aging');
  await expect(reserved).toContainText('Reserved: deal in progress');
  await expect(reserved.getByText('Needs a plan')).toHaveCount(0);
  await expect(reserved.getByRole('button')).toHaveCount(0);
  await page.getByRole('navigation', { name: 'Inventory views' }).getByRole('button', { name: /Needs a plan/ }).click();
  await expect(reserved).toHaveCount(0);
});

test('aging stock is tiered so the oldest vehicles stand out', async ({ page }) => {
  await open(page);
  await expect(page.getByTestId('severity-breakdown')).toHaveText('3 critical · 4 overaged · 8 aging');
  const rows = page.locator('tbody tr');
  await expect(rows.first().locator('.badge')).toHaveText('Critical'); // 245 days
  await expect(page.getByTestId('row-ep-025').locator('.badge')).toHaveText('Overaged'); // 134 days
  await filterTo(page, 'Ford', 'Puma');
  await expect(page.getByTestId(`row-${DAY_91}`).locator('.badge')).toHaveText('Aging');
});

test('summary cards open the list they count', async ({ page }) => {
  await open(page);
  const summary = page.getByRole('region', { name: 'Stock summary' });
  const count = page.getByTestId('result-count');

  await summary.getByRole('button', { name: /Vehicles in stock/ }).click();
  await expect(page.getByRole('button', { name: /All stock/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(count).toContainText('of 36');

  await summary.getByRole('button', { name: /Needs a plan/ }).click();
  await expect(page.getByRole('navigation', { name: 'Inventory views' }).getByRole('button', { name: /Needs a plan/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(count).toContainText('of 14');

  await summary.getByRole('button', { name: /Age unknown/ }).click();
  await expect(page.getByLabel('Age', { exact: true })).toHaveValue('unknown');
  await expect(count).toContainText('of 3');

  await summary.getByRole('button', { name: '3 critical' }).click();
  await expect(page.getByLabel('Age', { exact: true })).toHaveValue('181+');
  await expect(count).toContainText('of 3');
  await expect(summary.getByRole('button', { name: '3 critical' })).toHaveAttribute('aria-pressed', 'true');

  // Other filters are cleared so the list matches the card's figure.
  await page.getByLabel('Branch').selectOption({ label: 'Leeds' });
  await summary.getByRole('button', { name: /Aging \(over 90 days\)/ }).click();
  await expect(page.getByLabel('Branch')).toHaveValue('');
  await expect(count).toContainText('of 15');
});

test.describe('end-user security checks', () => {
  test('markup typed into a note is shown as text and never runs', async ({ page }) => {
    const dialogs: string[] = [];
    page.on('dialog', (d) => {
      dialogs.push(d.message());
      void d.dismiss();
    });
    const payload = '<img src=x onerror="window.__xss=1"><script>window.__xss=1</script>';
    await open(page);
    await filterTo(page, 'Ford', 'Puma');
    await page.getByRole('button', { name: 'Add plan for STK-10417' }).click();
    await page.getByLabel('Proposed action').selectOption('UNDER_REVIEW');
    await page.getByLabel('Note (optional)').fill(payload);
    await page.getByRole('button', { name: 'Save plan' }).click();
    await expect(page.getByTestId(`row-${DAY_91}`)).toContainText('Under Review');

    await page.reload();
    await filterTo(page, 'Ford', 'Puma');
    await page.getByRole('button', { name: 'Edit plan for STK-10417' }).click();
    await expect(page.getByLabel('Change history')).toContainText('<img src=x onerror=');
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
    expect(dialogs).toEqual([]);
  });

  test('the built page ships a Content Security Policy and the app runs without violations', async ({ page }) => {
    const violations: string[] = [];
    page.on('console', (m) => {
      if (/Content Security Policy/i.test(m.text())) violations.push(m.text());
    });
    await open(page);
    const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("object-src 'none'");
    // Exercise the main workflow under the policy.
    await filterTo(page, 'Ford', 'Puma');
    await page.getByRole('button', { name: 'Add plan for STK-10417' }).click();
    await page.getByLabel('Proposed action').selectOption('MARKETING_PUSH');
    await page.getByRole('button', { name: 'Save plan' }).click();
    await expect(page.getByTestId(`row-${DAY_91}`)).toContainText('Marketing Push');
    expect(violations).toEqual([]);
  });

  test('tampered browser storage and crafted URL parameters do not break the page', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('vehicle-hub.aging-actions.v1:demo-group', '{"actions":{"ep-017":{"code":"<b>x</b>"}}');
    });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await open(page, 'latency=abc&today=%3Cscript%3Ealert(1)%3C%2Fscript%3E');
    await expect(page.getByTestId('business-date')).toContainText('17 Dec 2026');
    await filterTo(page, 'Ford', 'Puma');
    await expect(page.getByTestId(`row-${DAY_91}`)).toContainText('Needs a plan');
    expect(errors).toEqual([]);
  });
});
