import { expect, test, type Page } from '@playwright/test';

async function ready(page: Page, path = '/') {
  await page.goto(path);
  await expect(page.locator('main h1').first()).toBeVisible();
}

const num = async (page: Page, testId: string) =>
  Number((await page.getByTestId(testId).innerText()).replace(/\D/g, ''));

test('the ledger explains the tool and shows the live campaign and exposures', async ({ page }) => {
  await ready(page);
  await expect(page.getByRole('heading', { name: 'Start here' })).toBeVisible();
  await expect(page.getByTestId('ledger-pct')).toHaveText(/^\d+%$/);
  expect(await num(page, 'exposure-terminated-active')).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Hide this panel' }).click();
  await expect(page.getByRole('heading', { name: 'Start here' })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Start here' })).toHaveCount(0);
});

test('confirming a medium-confidence match clears the "needs confirming" finding', async ({ page }) => {
  await ready(page);
  const before = await num(page, 'exposure-weak-match');
  await page.goto('/identities');
  await page.getByLabel('Confidence').selectOption('medium');
  await expect(page.getByTestId('account-count')).toHaveText(`${before} accounts`);
  const row = page.getByRole('row').filter({ hasText: 'Raman, Priya' });
  await row.getByRole('button', { name: /^Inspect/ }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByText('name similarity', { exact: false }).first()).toBeVisible();
  await dlg.getByRole('button', { name: 'Confirm match' }).click();
  await expect(dlg.getByText('Linked by a reviewer')).toBeVisible();
  await dlg.getByRole('button', { name: 'Close dialog' }).click();
  await page.goto('/');
  const after = before - 1;
  if (after === 0) await expect(page.getByTestId('exposure-weak-match')).toHaveCount(0);
  else await expect(page.getByTestId('exposure-weak-match')).toHaveText(String(after));
});

test('an ambiguous phone extension shows both candidates and can be linked by hand', async ({ page }) => {
  await ready(page, '/identities');
  await page.getByLabel('Search').fill('Patel, S.');
  await page
    .getByRole('row')
    .filter({ hasText: 'Patel, S.' })
    .getByRole('button', { name: /^Inspect/ })
    .click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByText('Two or more people match almost equally well')).toBeVisible();
  await expect(dlg.getByRole('row').filter({ hasText: 'Sam Patel' })).toBeVisible();
  await expect(dlg.getByRole('row').filter({ hasText: 'Sanjay Patel' })).toBeVisible();
  await dlg
    .getByRole('row')
    .filter({ hasText: 'Sam Patel' })
    .getByRole('button', { name: 'Link to this person' })
    .click();
  await expect(dlg.getByText('Linked by a reviewer')).toBeVisible();
});

test('a reviewer revokes a leaver, and bulk certify refuses high-risk items', async ({ page }) => {
  await ready(page, '/inbox?as=E1060');
  await expect(page.getByTestId('reviewer-select')).toHaveValue('E1060');
  const row = page.getByTestId('item-ehr:mbell');
  await row.getByRole('button', { name: 'Revoke Marcus Bell in ChartWell EHR' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Record revoke' }).click();
  await expect(page.getByRole('status')).toContainText(/RV-\d{4} opened for ChartWell EHR/);
  await expect(page.getByTestId('item-ehr:mbell')).toHaveCount(0);

  await page.getByLabel('Select all pending items shown').check();
  await page.getByRole('button', { name: 'Certify selected' }).click();
  const result = page.getByTestId('bulk-result');
  await expect(result).toContainText('Marcus Bell: High-risk flag: decide individually');
  await expect(page.getByRole('dialog').getByRole('heading')).toHaveText(/^Certified (\d+) items$/);
  const certified = Number(
    /(\d+)/.exec(await page.getByRole('dialog').getByRole('heading').innerText())?.[1],
  );
  expect(certified).toBeLessThanOrEqual(50);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('tab', { name: /Decided/ }).click();
  await expect(page.getByTestId('item-ehr:mbell').getByText('Revoked')).toBeVisible();
});

test('privileged access cannot be certified without a reason', async ({ page }) => {
  await ready(page, '/inbox?as=E1010');
  const row = page.getByTestId('item-sso:d.kowalczyk@ridgeway-it.example');
  await row.getByRole('button', { name: /^Certify/ }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByText('Reason (required)')).toBeVisible();
  await dlg.getByRole('button', { name: 'Record certify' }).click();
  await expect(dlg.getByRole('alert')).toContainText('Write a reason of at least 12 characters.');
  await dlg.getByLabel(/Reason/).fill('Ridgeway MSP on-call admin under the signed BAA, reviewed monthly.');
  await dlg.getByRole('button', { name: 'Record certify' }).click();
  await page.getByRole('tab', { name: /Decided/ }).click();
  await expect(page.getByTestId('item-sso:d.kowalczyk@ridgeway-it.example')).toContainText('exception');
});

test('closed loop: marking a ticket done and running the import verifies it', async ({ page }) => {
  await ready(page, '/revocations');
  const verifiedBefore = await page
    .locator('.figure')
    .filter({ hasText: 'Verified' })
    .locator('.figure-value')
    .innerText();
  await page
    .getByRole('button', { name: /^Mark RV-\d{4} done$/ })
    .first()
    .click();
  await expect(page.getByRole('status')).toContainText('Run the next import');
  await page.getByRole('button', { name: 'Run next import' }).click();
  const result = page.getByTestId('import-result');
  await expect(result).toContainText(/\d+ verified, \d+ failed/);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  const verifiedAfter = await page
    .locator('.figure')
    .filter({ hasText: 'Verified' })
    .locator('.figure-value')
    .innerText();
  expect(Number(verifiedAfter)).toBeGreaterThan(Number(verifiedBefore));
  await expect(
    page
      .getByRole('listitem')
      .filter({ hasText: /^.*IMP-002/ })
      .first(),
  ).toBeVisible();
});

test('launch a focused campaign, decide every item, close it and get a signed evidence pack', async ({
  page,
}) => {
  await ready(page, '/campaigns/new');
  await page.getByLabel('Campaign name').fill('MDM admin review');
  await page.getByRole('button', { name: 'Select all' }).click();
  for (const name of [
    'ChartWell EHR',
    'Microsoft 365',
    'Meshgate VPN',
    'Keyward Vault',
    'Ringcrest Voice',
    'Harborline CRM',
    'Northgate Claims Exchange',
    'Ledgerly Payroll',
    'Brightwater AP',
    'Cedarvault Files',
    'Signet SSO Console',
  ]) {
    await page.getByRole('checkbox', { name: new RegExp(`^${name}`) }).uncheck();
  }
  await expect(page.getByTestId('preview-items')).toHaveText('4');
  await page.getByRole('button', { name: 'Launch campaign' }).click();
  await expect(page.getByRole('heading', { name: 'MDM admin review' })).toBeVisible();
  const campaignUrl = page.url();
  await expect(page.getByTestId('close-blocked')).toContainText('4 items still need a decision');

  const reviewers = await page.getByTestId('reviewer-table').locator('tbody tr a').allInnerTexts();
  for (const r of reviewers) {
    await page.getByTestId('reviewer-table').getByRole('link', { name: r }).click();
    await expect(page.getByRole('heading', { name: 'Reviewer inbox' })).toBeVisible();
    for (;;) {
      const rows = page
        .getByTestId('inbox-table')
        .locator('tbody tr')
        .filter({ hasText: 'Fleetline MDM' })
        .filter({ has: page.getByRole('button', { name: /^Revoke/ }) });
      if ((await rows.count()) === 0) break;
      await rows
        .first()
        .getByRole('button', { name: /^Revoke/ })
        .click();
      const dlg = page.getByRole('dialog');
      await dlg.getByLabel(/Reason/).fill('Admin rights to be re-requested through the access process.');
      await dlg.getByRole('button', { name: 'Record revoke' }).click();
      await expect(dlg).toHaveCount(0);
    }
    await page.goto(campaignUrl);
  }
  await page.getByRole('button', { name: 'Close campaign and sign' }).click();
  await expect(page.getByTestId('signed')).toContainText(/SHA-256 [0-9a-f]{64}/);
  await page.getByRole('main').getByRole('link', { name: 'Evidence pack' }).click();
  await expect(page.getByTestId('statement-status')).toHaveText('Signed');
  await expect(page.getByTestId('evidence-apps')).toContainText('Fleetline MDM');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download CSV' }).click();
  expect((await download).suggestedFilename()).toMatch(/^cedarline-uar-\d{4}-\d{2}-evidence\.csv$/);
});

test('the demo clock drives reminders', async ({ page }) => {
  await ready(page, '/campaigns/UAR-2026Q4');
  await expect(page.getByTestId('reminders-due')).toContainText('due a reminder today (7 days left)');
  await page.getByRole('button', { name: 'Send reminders' }).click();
  await expect(page.getByTestId('reminders-due')).toContainText('No reminders due');
  await page.getByRole('button', { name: 'Next day' }).click();
  await expect(page.getByTestId('demo-date')).toHaveText('16 Dec 2026');
  for (let k = 0; k < 3; k++) await page.getByRole('button', { name: 'Next day' }).click();
  await expect(page.getByTestId('demo-date')).toHaveText('19 Dec 2026');
  await expect(page.getByTestId('reminders-due')).toContainText('(3 days left)');
});

test('mobile layout opens navigation from the menu button without horizontal scroll', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const page = await ctx.newPage();
  await ready(page);
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('link', { name: 'Reviewer inbox', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Reviewer inbox' })).toBeVisible();
  for (const path of ['/inbox', '/identities', '/findings', '/revocations', '/evidence']) {
    await page.goto(path);
    await expect(page.locator('main h1').first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), path).toBe(
      false,
    );
  }
  await ctx.close();
});

test('runs under the production Content-Security-Policy without violations or console errors', async ({
  page,
}) => {
  const problems: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text());
  });
  page.on('pageerror', (e) => problems.push(e.message));
  const res = await page.goto('/');
  const csp = res?.headers()['content-security-policy'] ?? '';
  expect(csp).toContain("script-src 'self'");
  expect(csp).toContain("style-src 'self'");
  expect(csp).not.toContain('unsafe-inline');
  expect(res?.headers()['x-frame-options']).toBe('DENY');
  await expect(page.getByTestId('ledger-pct')).toBeVisible();
  for (const path of [
    '/identities',
    '/identities?tab=people',
    '/people/E1071',
    '/findings',
    '/findings?flag=sod-conflict',
    '/campaigns',
    '/campaigns/new',
    '/campaigns/UAR-2026Q4',
    '/inbox',
    '/revocations',
    '/evidence',
    '/no-such-page',
  ]) {
    await page.goto(path);
    await expect(page.locator('main h1').first()).toBeVisible();
  }
  await page.goto('/identities');
  await page
    .getByRole('button', { name: /^Inspect/ })
    .first()
    .click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(problems).toEqual([]);
});
