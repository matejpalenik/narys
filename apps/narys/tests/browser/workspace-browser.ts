import { expect, type Page } from '@playwright/test';
import { browserWorkspace } from './workspace-data';

export class WorkspaceBrowser {
  private constructor() {}
  static async setup(page: Page): Promise<void> {
    await page.goto('/');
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
