import { expect, type Page } from '@playwright/test';
import { browserWorkspace } from './workspace-data';

export class WorkspaceBrowser {
  private constructor() {}
  static async setup(
    page: Page,
    mode: 'configured' | 'picker' | 'legacy' = 'configured',
  ): Promise<void> {
    await page.goto('/');
    if (mode !== 'legacy') {
      await expect(page.getByRole('button', { name: 'Sign out' })).toBeEnabled();
      const build = page.getByRole('button', { name: 'Build architecture map' });
      if (mode === 'picker') {
        await expect(build).toBeDisabled();
        const repo = page.getByRole('combobox', { name: 'Repository' });
        await repo.fill(browserWorkspace.repository);
        await page.getByRole('option', { name: browserWorkspace.repository }).click();
        const branch = page.getByRole('combobox', { name: 'Branch' });
        await expect(branch).toHaveText('stable');
        await branch.click();
        await page.getByRole('option', { name: 'main' }).click();
      }
      const result = page.waitForResponse(
        (r) => r.url().endsWith('/setup') && r.request().method() === 'POST',
      );
      await build.press('Enter');
      const response = await result;
      expect(response.status()).toBe(200);
      expect(response.headers()['cache-control']).toBe('private, no-store');
      expect(await response.json()).toMatchObject({
        kind: 'queued',
        revision: browserWorkspace.initialRevision,
      });
      await expect(page.getByRole('heading', { name: 'Analysis pending' })).toBeVisible();
      await expect(
        page.getByText('Commit ' + browserWorkspace.initialRevision.slice(0, 8)),
      ).toBeVisible();
      return;
    }
    await expect(page.getByRole('heading', { name: 'Architecture workspace' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeEnabled();
    await expect(page.getByText(browserWorkspace.repository)).toHaveCount(0);
    const response = await page.request.post('/api/workspaces/' + browserWorkspace.id + '/setup', {
      headers: { Origin: new URL(page.url()).origin },
      data: { branch: 'main' },
    });
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toBe('private, no-store');
    expect(await response.json()).toMatchObject({ kind: 'queued' });
  }
}
