import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { EvaluationEnvironment } from './config/evaluation-environment';
import { Arguments, help, type EvaluationArguments } from './feature/evaluation/api/arguments';
import { EvaluationCommands } from './feature/evaluation/api/evaluation-commands';
import { RunComparison } from './feature/evaluation/domain/run-summary';
import { DatasetRegistry } from './feature/evaluation/infrastructure/dataset-registry';
import { FileRunStore } from './feature/evaluation/infrastructure/file-run-store';
import {
  PromptfooEngine,
  PromptfooLocal,
} from './feature/evaluation/infrastructure/promptfoo-engine';
import { Provenance } from './feature/evaluation/infrastructure/provenance';
import { Secrets } from './feature/evaluation/infrastructure/secrets';
import {
  ExtractionFeature,
  ExtractionVariants,
} from './feature/extraction/infrastructure/extraction-feature';
import { ExtractionProvider } from './feature/extraction/infrastructure/extraction-provider';

const appRoot = resolve(import.meta.dirname, '..');
const root = resolve(appRoot, '../..');
const artifacts = join(appRoot, '.artifacts');
const secrets = new Secrets(process.env);
const store = new FileRunStore(artifacts, secrets);
const log = (message: string) => {
  process.stdout.write(secrets.text(message) + '\n');
};

async function main(args: EvaluationArguments, signal: AbortSignal): Promise<number> {
  if (args.help) {
    log(help);
    return 0;
  }
  PromptfooLocal.configure(join(artifacts, 'promptfoo'));
  switch (args.command) {
    case 'view':
      return PromptfooLocal.view(
        [
          ...(args.port === undefined ? [] : ['--port', String(args.port)]),
          ...(args.noOpen ? ['--no'] : []),
        ],
        appRoot,
      );
    case 'self-test': {
      const unit = await test('test', signal);
      return unit === 0 ? test('test:integration', signal) : unit;
    }
    case 'compare': {
      if (args.baseline === undefined || args.candidate === undefined)
        throw new Error('Compare requires --baseline RUN_ID and --candidate RUN_ID.');
      const [baseline, candidate] = await Promise.all([
        store.load(args.baseline),
        store.load(args.candidate),
      ]);
      log(
        JSON.stringify(
          RunComparison.compare(baseline, candidate, args.baselineVariant, args.candidateVariant),
          null,
          2,
        ),
      );
      return 0;
    }
    case 'list':
    case 'run':
    case 'validate':
    case 'replay':
      return (
        registeredFeatures().get(args.feature)?.(args, signal) ??
        Promise.reject(new Error(`Unknown feature ${args.feature}.`))
      );
  }
}

function registeredFeatures() {
  const environment = EvaluationEnvironment.read(process.env);
  const extraction = new ExtractionFeature(
    new ExtractionProvider(root, environment.live, secrets),
    secrets,
  );
  const commands = new EvaluationCommands({
    appRoot,
    artifacts,
    store,
    log,
    engine: new PromptfooEngine(),
    registry: new DatasetRegistry(join(appRoot, 'datasets', extraction.id), extraction),
    feature: extraction,
    variants: new ExtractionVariants(appRoot, root, environment.defaults, secrets),
    provenance: new Provenance(root, ['apps/evals/src/feature/extraction/domain']),
    allowLive: environment.allowLive,
    beforeLive: (variants) => {
      if (environment.live.apiKey === undefined)
        throw new Error('Live extraction requires OPENAI_API_KEY.');
      if (variants.some(({ mode }) => mode === 'production') && environment.live.jena === undefined)
        throw new Error('Production mode requires NARYS_JENA_BIN.');
    },
  });
  return new Map([[extraction.id, commands.execute.bind(commands)]]);
}

async function test(script: string, signal: AbortSignal): Promise<number> {
  return new Promise((complete, fail) => {
    const child = spawn('pnpm', ['run', script], { cwd: appRoot, signal, stdio: 'inherit' });
    child.once('error', fail);
    child.once('exit', (code) => complete(code === 0 ? 0 : 2));
  });
}

const controller = new AbortController();
const interrupt = () => {
  controller.abort(new Error('Evaluation cancelled.'));
};
process.once('SIGINT', interrupt);
process.once('SIGTERM', interrupt);
try {
  process.exitCode = await main(Arguments.read(process.argv.slice(2)), controller.signal);
} catch (error) {
  process.stderr.write(
    secrets.text(error instanceof Error ? error.message : 'Evaluation failed.') + '\n',
  );
  process.exitCode = controller.signal.aborted ? 130 : 2;
} finally {
  process.removeListener('SIGINT', interrupt);
  process.removeListener('SIGTERM', interrupt);
}
