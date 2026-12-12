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
import { Secrets } from './infrastructure/secrets';
import {
  ExtractionFeature,
  ExtractionVariants,
} from './feature/extraction/infrastructure/extraction-feature';
import { ExtractionProvider } from './feature/extraction/infrastructure/extraction-provider';

type EvaluationCommand = (args: EvaluationArguments, signal: AbortSignal) => Promise<number>;

class EvaluationCli {
  readonly #appRoot: string;
  readonly #root: string;
  readonly #artifacts: string;
  readonly #environment: NodeJS.ProcessEnv;
  readonly #secrets: Secrets;
  readonly #store: FileRunStore;

  public constructor(appRoot: string, environment: NodeJS.ProcessEnv, secrets: Secrets) {
    this.#appRoot = appRoot;
    this.#root = resolve(appRoot, '../..');
    this.#artifacts = join(appRoot, '.artifacts');
    this.#environment = environment;
    this.#secrets = secrets;
    this.#store = new FileRunStore(this.#artifacts, secrets);
  }

  public async execute(args: EvaluationArguments, signal: AbortSignal): Promise<number> {
    if (args.help) {
      this.#log(help);
      return 0;
    }
    PromptfooLocal.configure(join(this.#artifacts, 'promptfoo'));
    switch (args.command) {
      case 'view':
        return PromptfooLocal.view(
          [
            ...(args.port === undefined ? [] : ['--port', String(args.port)]),
            ...(args.noOpen ? ['--no'] : []),
          ],
          this.#appRoot,
        );
      case 'self-test': {
        const unit = await this.#test('test', signal);
        return unit === 0 ? this.#test('test:integration', signal) : unit;
      }
      case 'compare': {
        if (args.baseline === undefined || args.candidate === undefined)
          throw new Error('Compare requires --baseline RUN_ID and --candidate RUN_ID.');
        const [baseline, candidate] = await Promise.all([
          this.#store.load(args.baseline),
          this.#store.load(args.candidate),
        ]);
        this.#log(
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
      case 'replay': {
        const execute = this.#registeredFeatures().get(args.feature);
        if (execute === undefined) throw new Error(`Unknown feature ${args.feature}.`);
        return execute(args, signal);
      }
    }
  }

  #registeredFeatures(): ReadonlyMap<string, EvaluationCommand> {
    const environment = EvaluationEnvironment.read(this.#environment);
    const extraction = new ExtractionFeature(
      new ExtractionProvider(this.#root, environment.live, this.#secrets),
      this.#secrets,
    );
    const commands = new EvaluationCommands({
      appRoot: this.#appRoot,
      artifacts: this.#artifacts,
      store: this.#store,
      log: (message) => this.#log(message),
      engine: new PromptfooEngine(),
      registry: new DatasetRegistry(join(this.#appRoot, 'datasets', extraction.id), extraction),
      feature: extraction,
      variants: new ExtractionVariants(
        this.#appRoot,
        this.#root,
        environment.defaults,
        this.#secrets,
      ),
      provenance: new Provenance(this.#root, ['apps/evals/src/feature/extraction/domain']),
      allowLive: environment.allowLive,
      beforeLive: (variants) => {
        if (environment.live.apiKey === undefined)
          throw new Error('Live extraction requires OPENAI_API_KEY.');
        if (
          variants.some(({ mode }) => mode === 'production') &&
          environment.live.jena === undefined
        )
          throw new Error('Production mode requires NARYS_JENA_BIN.');
      },
    });
    return new Map([[extraction.id, commands.execute.bind(commands)]]);
  }

  async #test(script: 'test' | 'test:integration', signal: AbortSignal): Promise<number> {
    return new Promise((complete, fail) => {
      const child = spawn('pnpm', ['run', script], {
        cwd: this.#appRoot,
        signal,
        stdio: 'inherit',
      });
      child.once('error', fail);
      child.once('exit', (code) => complete(code === 0 ? 0 : 2));
    });
  }

  #log(message: string): void {
    process.stdout.write(this.#secrets.text(message) + '\n');
  }
}

const appRoot = resolve(import.meta.dirname, '..');
const secrets = new Secrets(process.env);
const cli = new EvaluationCli(appRoot, process.env, secrets);
const controller = new AbortController();
const interrupt = () => {
  controller.abort(new Error('Evaluation cancelled.'));
};
process.once('SIGINT', interrupt);
process.once('SIGTERM', interrupt);
try {
  process.exitCode = await cli.execute(Arguments.read(process.argv.slice(2)), controller.signal);
} catch (error) {
  process.stderr.write(
    secrets.text(error instanceof Error ? error.message : 'Evaluation failed.') + '\n',
  );
  process.exitCode = controller.signal.aborted ? 130 : 2;
} finally {
  process.removeListener('SIGINT', interrupt);
  process.removeListener('SIGTERM', interrupt);
}
