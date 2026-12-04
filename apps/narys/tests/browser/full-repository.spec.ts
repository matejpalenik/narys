import { expect, test, type Page } from '@playwright/test';
import { fullRepositoryFixture as fixture } from '../../../../docs/design/prototypes/canvas-storybook/src/full-repository-publication-fixture';

const origin = 'http://127.0.0.1:4322';
const control = 'http://127.0.0.1:4323';

async function canvasAppearance(page: Page) {
  return page.getByRole('region', { name: 'Algorithm control flow' }).evaluate((graph) => {
    const root = graph.closest('main');
    const map = root?.querySelector('.expandable-code-map');
    return {
      sidebarWidth: map?.getBoundingClientRect().width,
      sidebarBackground: map && getComputedStyle(map).backgroundColor,
      sidebarComponents: [...(map?.querySelectorAll('.code-map-label') ?? [])].map(
        (item) => item.textContent,
      ),
      graphFont: getComputedStyle(graph).fontFamily,
      cards: [...graph.querySelectorAll<HTMLElement>('.posthog-flow-state')].map((card) => ({
        title: card.querySelector('strong')?.textContent,
        position: card.closest<HTMLElement>('.react-flow__node')?.style.transform,
        color: getComputedStyle(card.querySelector('.posthog-flow-focus') ?? card).color,
      })),
      labels: [...graph.querySelectorAll('.posthog-flow-handoff')].map((label) => ({
        text: label.textContent,
        border: getComputedStyle(label).borderStyle,
      })),
    };
  });
}

test('renders and explores the Full Repository Storybook fixture through the app', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const signIn = await page.request.post(control + '/sign-in/maintainer', {
    maxRedirects: 0,
    headers: { Origin: control },
  });
  expect(signIn.status()).toBe(303);
  await page.route('**/api/workspaces/*/view?*', (route) =>
    route.fulfill({
      json: { kind: 'workspace', ...fixture.read(new URL(route.request().url()).searchParams) },
    }),
  );
  await page.goto(origin);

  const graph = page.getByRole('region', { name: 'Algorithm control flow' });
  const codeMap = page.getByRole('navigation', { name: 'Code map' });
  const worker = graph.getByRole('button', { name: /^Focus .*Analysis worker on canvas$/ });
  await expect(worker).toBeVisible();
  for (const name of [
    'Workspace in the browser',
    'Narys web server',
    'Workspace SQLite',
    'GitHub',
  ]) {
    await expect(
      graph.getByRole('button', { name: new RegExp('^Focus .*' + name + ' on canvas$') }),
    ).toBeVisible();
  }
  await page.screenshot({ path: testInfo.outputPath('full-repository.png') });
  const storybook = process.env.NARYS_STORYBOOK_ORIGIN;
  if (storybook) {
    const story = await page.context().newPage();
    try {
      await story.setViewportSize({ width: 1440, height: 900 });
      await story.goto(
        new URL(
          '/iframe.html?id=narys-architecture-canvas-ontology-guided-extraction-narys--full-repository&viewMode=story',
          storybook,
        ).href,
      );
      await expect(
        story
          .getByRole('region', { name: 'Algorithm control flow' })
          .getByRole('button', { name: /^Focus .*Analysis worker on canvas$/ }),
      ).toBeVisible();
      await expect.poll(() => canvasAppearance(story)).toEqual(await canvasAppearance(page));
      await story.screenshot({ path: testInfo.outputPath('full-repository-storybook.png') });
    } finally {
      await story.close();
    }
  }
  await graph.getByRole('button', { name: 'Zoom in' }).click();
  const viewport = graph.locator('.react-flow__viewport');
  const zoomed = await viewport.getAttribute('style');
  const toggle = graph.getByRole('button', { name: 'Expand Narys web server' });
  await toggle.click();
  await expect(graph.getByRole('button', { name: 'Inspect Render workspace entry' })).toBeVisible();
  await expect(viewport).toHaveAttribute('style', zoomed ?? '');

  await worker.click();
  await expect(
    codeMap.getByRole('button', { name: 'Focus Analysis worker on canvas' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await graph.getByRole('button', { name: 'Clear focus' }).click();
  await expect(worker).toHaveAttribute('aria-pressed', 'false');
  await expect(viewport).toHaveAttribute('style', zoomed ?? '');

  const inspect = graph.getByRole('button', { name: 'Inspect Narys web server' });
  await inspect.click();
  const inspector = page.getByRole('complementary', { name: 'Narys web server' });
  await expect(inspector.getByRole('heading', { name: 'Narys web server' })).toBeFocused();
  const serverPath =
    'apps/narys/src/feature/architecture/infrastructure/runtime/workspace-runtime.ts';
  const pinned = 'https://github.com/' + fixture.repository + '/blob/' + fixture.analysis.commit;
  await expect(
    inspector.getByRole('link', { name: /workspace-runtime.ts/ }).first(),
  ).toHaveAttribute('href', pinned + '/' + serverPath + '#L76-L94');
  await inspector.getByRole('heading', { name: 'Narys web server' }).press('Escape');
  await expect(inspect).toBeFocused();

  await codeMap
    .getByRole('searchbox', { name: 'Find a node on this canvas' })
    .fill('Dispatch due work');
  await codeMap.getByRole('button', { name: 'Dispatch due work', exact: true }).click();
  await expect(
    graph.getByRole('button', { name: /^Focus .*Dispatch due work on canvas$/ }),
  ).toHaveAttribute('aria-pressed', 'true');
  await codeMap.getByRole('radio', { name: 'Files', exact: true }).click();
  await codeMap.getByRole('searchbox').fill('workspace-runtime.ts');
  await expect(codeMap.getByRole('link', { name: serverPath, exact: true })).toHaveAttribute(
    'href',
    pinned + '/' + serverPath,
  );
});
