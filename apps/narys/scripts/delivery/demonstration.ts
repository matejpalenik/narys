import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import { z } from 'zod';
import {
  DeliveryEvidence,
  demonstrationReceipt,
  type DemonstrationReceipt,
} from './delivery-evidence';

const projectName = z.enum(['chromium', 'scoped-chromium', 'scope-recovery-chromium']);
const browserSpec = z.string().regex(/^tests\/browser\/[a-z0-9-]+\.spec\.ts$/);
const defaultProject = 'scope-recovery-chromium';
const defaultSpec = 'tests/browser/scope-recovery.spec.ts';

const result = z.object({
  status: z.string(),
  attachments: z.array(z.object({ name: z.string(), path: z.string().optional() })),
});
const specification = z.object({
  title: z.string().min(1),
  tests: z.array(z.object({ projectName, results: z.array(result) })),
});
type Suite = {
  readonly specs: readonly z.infer<typeof specification>[];
  readonly suites: readonly Suite[];
};
const suite: z.ZodType<Suite> = z.object({
  specs: z.array(specification).default([]),
  suites: z.array(z.lazy(() => suite)).default([]),
});
const browserReport = z.object({ suites: z.array(suite) });
type Playback = Pick<DemonstrationReceipt['recordings'][number], 'durationMs' | 'width' | 'height'>;

class RecordDemonstration {
  public static async run(args: readonly string[]): Promise<void> {
    const [base, directory, project = defaultProject, spec = defaultSpec, ...extra] = args;
    if (base === undefined || directory === undefined || extra.length > 0) {
      throw new Error('Usage: pnpm delivery:demo BASE DIRECTORY [PLAYWRIGHT_PROJECT SPEC]');
    }

    const projectId = projectName.parse(project);
    const test = browserSpec.parse(spec);
    const revision = await DeliveryEvidence.bind(base);
    const output = resolve(DeliveryEvidence.repository(), directory);
    const scratch = await mkdtemp(join(tmpdir(), 'narys-demonstration-'));
    try {
      const report = join(scratch, 'report.json');
      this.#run(['build'], process.env);
      this.#run(
        [
          'exec',
          'playwright',
          'test',
          '--project',
          projectId,
          '--retries=0',
          '--output',
          scratch,
          '--reporter',
          'line,json',
          test,
        ],
        {
          ...process.env,
          NARYS_BROWSER_DEMO_PROJECT: projectId,
          PLAYWRIGHT_JSON_OUTPUT_FILE: report,
        },
      );

      const { scenario, paths } = await this.#videos(report, projectId, scratch);
      const recordings = await this.#checkPlayback(paths);
      if (!DeliveryEvidence.matches(revision, await DeliveryEvidence.bind(base))) {
        throw new Error('The checkout changed while recording.');
      }

      await mkdir(output);
      try {
        for (const [index, path] of paths.entries()) {
          await copyFile(path, join(output, this.#fileName(index)));
        }
        const receipt = demonstrationReceipt.parse({
          schemaVersion: 1,
          revision,
          project: projectId,
          scenario,
          environment:
            'Next.js production build, Playwright Chromium, isolated PostgreSQL with pgvector',
          data: 'synthetic',
          externalServices: 'GitHub authorization and repository test fixtures',
          limitations: [
            'This recording exercises the selected browser assertions using fixture data.',
          ],
          recordings,
        });
        await DeliveryEvidence.write(join(output, 'demonstration.json'), receipt);
      } catch (error) {
        await rm(output, { recursive: true, force: true });
        throw error;
      }
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }

  static #run(args: readonly string[], env: NodeJS.ProcessEnv): void {
    const run = spawnSync('pnpm', args, { stdio: 'inherit', env });
    if (run.error !== undefined) throw run.error;
    if (run.status !== 0) throw new Error('The recorded application verification failed.');
  }

  static #specs(suites: readonly Suite[]): readonly z.infer<typeof specification>[] {
    return suites.flatMap(({ specs, suites }) => [...specs, ...this.#specs(suites)]);
  }

  static async #videos(
    report: string,
    project: string,
    scratch: string,
  ): Promise<{ scenario: string; paths: readonly string[] }> {
    const { suites } = browserReport.parse(await DeliveryEvidence.json(report));
    const runs = this.#specs(suites).flatMap(({ title, tests }) =>
      tests
        .filter(({ projectName }) => projectName === project)
        .flatMap(({ results }) =>
          results.map(({ status, attachments }) => ({ title, status, attachments })),
        ),
    );
    const run = runs[0];
    if (runs.length !== 1 || run?.status !== 'passed') {
      throw new Error('Select one browser test that passes without a retry.');
    }

    const root = await realpath(scratch);
    const paths = await Promise.all(
      run.attachments
        .filter(({ name }) => name === 'video')
        .map(async ({ path }) => {
          const file = await realpath(z.string().min(1).parse(path));
          const fromRoot = relative(root, file);
          if (fromRoot.startsWith('..') || isAbsolute(fromRoot) || !file.endsWith('.webm')) {
            throw new Error('The video is outside the browser test output.');
          }
          return file;
        }),
    );
    if (paths.length === 0)
      throw new Error('Playwright produced no recording for the selected test.');
    return { scenario: run.title, paths };
  }

  static async #checkPlayback(
    paths: readonly string[],
  ): Promise<DemonstrationReceipt['recordings']> {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      const recordings: DemonstrationReceipt['recordings'] = [];
      for (const [index, path] of paths.entries()) {
        await page.goto(pathToFileURL(path).href);
        await page.locator('video').evaluate(async (video) => {
          if (!(video instanceof HTMLVideoElement)) throw new Error('Expected a video player.');
          video.muted = true;
          await video.play();
        });
        await page.waitForFunction(
          () => {
            const video = document.querySelector('video');
            return video !== null && video.currentTime > 0 && video.videoWidth > 0;
          },
          undefined,
          { timeout: 10_000 },
        );
        const playback: Playback = await page.locator('video').evaluate((video) => {
          if (
            !(video instanceof HTMLVideoElement) ||
            video.error !== null ||
            !Number.isFinite(video.duration)
          ) {
            throw new Error('Could not measure the playable recording.');
          }
          return {
            durationMs: Math.round(video.duration * 1000),
            width: video.videoWidth,
            height: video.videoHeight,
          };
        });
        recordings.push({
          file: this.#fileName(index),
          ...playback,
          ...(await DeliveryEvidence.file(path)),
        });
      }
      return recordings;
    } finally {
      await browser.close();
    }
  }

  static #fileName(index: number): string {
    return 'journey-' + (index + 1) + '.webm';
  }
}

try {
  await RecordDemonstration.run(process.argv.slice(2));
} catch (error) {
  process.stderr.write(String(error) + '\n');
  process.exitCode = 1;
}
