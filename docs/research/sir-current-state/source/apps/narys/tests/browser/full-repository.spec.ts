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
        kind: card.dataset.kind,
        position: card.closest<HTMLElement>('.react-flow__node')?.style.transform,
        color: getComputedStyle(card.querySelector('.posthog-flow-focus') ?? card).color,
      })),
      labels: [...graph.querySelectorAll('.posthog-flow-label')].map((label) => ({
        text: label.textContent,
        border: getComputedStyle(label).borderStyle,
        background: getComputedStyle(label).backgroundColor,
        height: getComputedStyle(label).height,
      })),
      edges: [...graph.querySelectorAll('.react-flow__edge[role=img]')].map((edge) => ({
        name: edge.getAttribute('aria-label'),
        route: edge.querySelector('.react-flow__edge-path')?.getAttribute('d'),
      })),
    };
  });
}

async function expandSubsystems(page: Page) {
  const map = page.getByRole('navigation', { name: 'Code map' });
  const graph = page.getByRole('region', { name: 'Algorithm control flow' });
  for (const name of [
    'Narys web server',
    'POST /api/workspaces/{workspaceId}/setup',
    'Authorize and pin the area',
    'Analysis worker',
    'Dispatch due work',
    'Workspace SQLite',
    'Workspaces, jobs and grants',
    'Apply schema migrations',
  ])
    await map.getByRole('button', { name: `Expand ${name}`, exact: true }).click();
  for (const name of [
    'Resolve area at a commit',
    'Run merge analysis',
    'analysis_job',
    'Add workspace storage',
  ])
    await expect(graph.getByRole('button', { name: `Inspect ${name}`, exact: true })).toBeVisible();
}

for (const viewportSize of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`renders and explores the Full Repository Storybook fixture at ${viewportSize.width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(viewportSize);
    const signIn = await page.request.post(control + '/sign-in/maintainer', {
      maxRedirects: 0,
      headers: { Origin: control },
    });
    expect(signIn.status()).toBe(303);
    const seeded = await page.request.post(control + '/extract/full-repository', {
      maxRedirects: 0,
      headers: { Origin: control },
    });
    expect(seeded.status()).toBe(303);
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
        await story.setViewportSize(viewportSize);
        await story.goto(
          new URL(
            '/iframe.html?id=narys-architecture-canvas-ontology-guided-extraction-narys--full-repository&viewMode=story&embed=true',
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
        await Promise.all([expandSubsystems(story), expandSubsystems(page)]);
        await expect.poll(() => canvasAppearance(story)).toEqual(await canvasAppearance(page));
        await page.screenshot({ path: testInfo.outputPath('full-repository-expanded.png') });
        await codeMap.getByRole('button', { name: 'Return to overview' }).click();
      } finally {
        await story.close();
      }
    }
    await graph.getByRole('button', { name: 'Zoom in' }).click();
    const viewport = graph.locator('.react-flow__viewport');
    const zoomed = await viewport.getAttribute('style');
    const toggle = graph.getByRole('button', { name: 'Expand Narys web server' });
    await toggle.click();
    await expect(
      graph.getByRole('button', { name: 'Inspect Render workspace entry' }),
    ).toBeVisible();
    await codeMap.getByRole('button', { name: /^Expand POST .*setup$/ }).click();
    const rejection = graph.locator('.posthog-flow-state').filter({
      has: page.getByRole('button', { name: 'Inspect Return a validation error' }),
    });
    await expect(rejection).toHaveAttribute('data-kind', 'return');
    await expect(
      graph.getByRole('img', { name: /From POST .*setup to Validate the setup request/ }),
    ).toBeAttached();
    await expect(
      graph.getByRole('img', {
        name: /Validate the setup request → Return a validation error: Rejected/,
      }),
    ).toBeAttached();
    await expect(graph.getByRole('button', { name: /^Rejected.*Inspect/ })).toHaveCount(0);
    await expect(
      graph.getByRole('img', { name: /^Authorize and pin the area → GitHub: .*Reads/ }),
    ).toBeAttached();
    await codeMap.getByRole('button', { name: 'Expand Authorize and pin the area' }).click();
    await expect(
      graph.getByRole('img', { name: /^Resolve area at a commit → GitHub: .*Reads/ }),
    ).toBeAttached();
    const inline = graph.getByRole('button', {
      name: 'Reads Resolve and read a source revision',
      exact: true,
    });
    const opener = await inline.getAttribute('data-handoff-control');
    const waiting = Promise.withResolvers<void>();
    const deliver = Promise.withResolvers<void>();
    await page.route(
      (url) =>
        url.pathname.endsWith('/view') &&
        url.searchParams.get('kind') === 'components' &&
        url.searchParams.get('scopeId') === 'github',
      async (route) => {
        waiting.resolve();
        await deliver.promise;
        await route.continue();
      },
    );
    try {
      await inline.focus();
      await inline.press('Enter');
      await waiting.promise;
      await expect(
        graph.getByRole('img', { name: /^Resolve area at a commit → GitHub: .*Reads/ }),
      ).toBeAttached();
    } finally {
      deliver.resolve();
    }
    await expect(
      graph.getByRole('img', {
        name: /^Resolve area at a commit → Resolve and read a source revision: Reads$/,
      }),
    ).toBeAttached();
    await graph
      .getByRole('button', {
        name: /Inspect reads from Resolve area at a commit to Resolve and read a source revision/,
      })
      .press('Enter');
    const edgeDetails = page.getByRole('complementary', {
      name: /Reads Resolve and read a source revision/,
    });
    await expect(edgeDetails.getByRole('link', { name: /workspace-commands.ts/ })).toHaveAttribute(
      'href',
      new RegExp(`/blob/${fixture.analysis.commit}/.+#L66-L79$`),
    );
    await expect(edgeDetails.getByRole('link', { name: /workspace-runtime.ts/ })).toHaveAttribute(
      'href',
      new RegExp(`/blob/${fixture.analysis.commit}/.+#L76-L94$`),
    );
    await edgeDetails.press('Escape');
    await page.getByRole('button', { name: 'Back to Resolve area at a commit' }).click();
    await expect(graph.locator(`[data-handoff-control="${opener}"]`)).toBeFocused();
    const wrongPublication = await page.request.get(
      `${origin}/api/workspaces/${fixture.workspaceId}/view`,
      {
        params: {
          kind: 'components',
          commit: fixture.analysis.commit,
          scopeId: 'github',
          publicationId: 'foreign-publication',
        },
      },
    );
    expect(wrongPublication.status()).toBe(404);
    await codeMap.getByRole('button', { name: /^Collapse POST .*setup$/ }).click();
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
}
