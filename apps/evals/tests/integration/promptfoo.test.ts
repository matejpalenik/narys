import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import {
  PromptfooEngine,
  PromptfooLocal,
} from '../../src/feature/evaluation/infrastructure/promptfoo-engine';

it('runs a real programmatic evaluation with local results and named scores', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'narys-promptfoo-'));
  PromptfooLocal.configure(directory);
  try {
    const path = join(directory, 'result.json');
    const receipt = await new PromptfooEngine().evaluate({
      label: 'Narys offline infrastructure',
      concurrency: 1,
      outputPath: path,
      signal: AbortSignal.timeout(10_000),
      rows: [
        {
          identity: {
            id: 'a'.repeat(64),
            caseId: 'offline',
            variantId: 'baseline',
            repetition: 1,
            mode: 'example',
          },
          provide: () => Promise.resolve({ output: 'deterministic result' }),
          assert: () =>
            Promise.resolve({
              pass: true,
              reason: 'Known infrastructure output',
              namedScores: { example: 0.75 },
            }),
        },
      ],
    });
    expect(receipt.results).toBe(1);
    const result = await readFile(path, 'utf8');
    expect(result).toContain('Known infrastructure output');
    expect(result).toMatch(/"example":\s*0\.75/u);
    expect((await readFile(join(directory, 'promptfoo.db'))).subarray(0, 15).toString()).toBe(
      'SQLite format 3',
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 20_000);
