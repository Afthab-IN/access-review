import { expect, test } from '@playwright/test';

const OUT = 'docs/screenshots';

test('capture README screenshots', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('ledger-pct')).toBeVisible();
  await page.screenshot({ path: `${OUT}/ledger.png` });

  await page.goto('/inbox?as=E1060');
  await expect(page.getByTestId('inbox-table')).toBeVisible();
  await page.screenshot({ path: `${OUT}/reviewer-inbox.png` });

  await page.goto('/identities');
  await page.getByLabel('Search').fill('Patel, S.');
  await page
    .getByRole('row')
    .filter({ hasText: 'Patel, S.' })
    .getByRole('button', { name: /^Inspect/ })
    .click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${OUT}/identity-correlation.png` });

  await page.goto('/revocations');
  await page.getByRole('button', { name: 'Run next import' }).click();
  await expect(page.getByTestId('import-result')).toBeVisible();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('tab', { name: 'All' }).click();
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${OUT}/revocations.png` });
});
