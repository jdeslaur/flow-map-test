/**
 * Layer 3: Playwright E2E tests — log into cribl.cloud, navigate to the
 * installed app, and verify it renders correctly in both themes.
 */
import { test, expect } from '@playwright/test';

const CRIBL_URL = process.env.CRIBL_CLOUD_URL!;
const CRIBL_EMAIL = process.env.CRIBL_EMAIL!;
const CRIBL_PASSWORD = process.env.CRIBL_PASSWORD!;
const APP_ID = 'flow-map-test';

test.describe('Flow Map app — E2E', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${CRIBL_URL}/login`);
    await page.fill('input[name="email"], input[type="email"]', CRIBL_EMAIL);
    await page.fill('input[name="password"], input[type="password"]', CRIBL_PASSWORD);
    await page.click('button[type="submit"]');
    await page.waitForURL('**/home**', { timeout: 30_000 });
  });

  test('app loads and renders Flow Map heading', async ({ page }) => {
    await page.goto(`${CRIBL_URL}/app-ui/${APP_ID}`);
    await page.waitForTimeout(3_000);

    const appFrame = page.frameLocator(`iframe[src*="${APP_ID}"]`);
    await expect(appFrame.locator('text=Flow Map')).toBeVisible({ timeout: 15_000 });
  });

  test('group selector populates with groups', async ({ page }) => {
    await page.goto(`${CRIBL_URL}/app-ui/${APP_ID}`);
    await page.waitForTimeout(3_000);

    const appFrame = page.frameLocator(`iframe[src*="${APP_ID}"]`);
    const selector = appFrame.getByLabel('Config group');
    await expect(selector).toBeVisible({ timeout: 15_000 });
    await selector.click();
    await expect(appFrame.getByRole('option').first()).toBeVisible({ timeout: 10_000 });
  });

  test('selecting a stream group renders the flow map', async ({ page }) => {
    await page.goto(`${CRIBL_URL}/app-ui/${APP_ID}`);
    await page.waitForTimeout(3_000);

    const appFrame = page.frameLocator(`iframe[src*="${APP_ID}"]`);
    const selector = appFrame.getByLabel('Config group');
    await selector.click();
    const firstOption = appFrame.getByRole('option').first();
    await firstOption.click();

    await expect(
      appFrame.locator('.flow-map-container, svg, canvas').first()
    ).toBeVisible({ timeout: 20_000 });
  });

  test('dark mode renders without errors', async ({ page }) => {
    await page.goto(`${CRIBL_URL}/app-ui/${APP_ID}`);
    await page.waitForTimeout(3_000);

    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    const accountMenu = page.locator('[data-testid="account-menu"], [aria-label="Account"]');
    if (await accountMenu.isVisible()) {
      await accountMenu.click();
      const darkToggle = page.locator('text=Dark');
      if (await darkToggle.isVisible()) {
        await darkToggle.click();
        await page.waitForTimeout(2_000);
      }
    }

    const appFrame = page.frameLocator(`iframe[src*="${APP_ID}"]`);
    await expect(appFrame.locator('text=Flow Map')).toBeVisible({ timeout: 15_000 });
    expect(errors.filter((e) => !e.includes('favicon'))).toHaveLength(0);
  });
});
