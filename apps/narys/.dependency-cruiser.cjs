const web = '^src/';
const evaluation = /^\.\.\/evals\/src\//.source;
const worker = '^\\.\\./worker/src/';
const shared = '^\\.\\./\\.\\./packages/shared/src/';
const semanticModel = '^\\.\\./\\.\\./packages/semantic-model/';
const projection = '^\\.\\./\\.\\./packages/projection/';
const architecture = `(?:${web}|${worker}|${shared})feature/architecture/`;
const server = `(?:^src/config/|${worker}|${projection}src/|${architecture}(?:infrastructure|application|domain)/|${shared}feature/workspace-publication/|${semanticModel}src/)`;
const sharedUi = '^\\.\\./\\.\\./packages/ui/src/';
const apps = /^(?:src\/|\.\.\/(?:storybook|worker|evals)\/|\.\.\/\.\.\/apps\/)/.source;

module.exports = {
  forbidden: [
    {
      name: 'production-does-not-depend-on-evaluation',
      severity: 'error',
      from: { path: `(?:${web}|${worker}|${shared}|${semanticModel}|${projection}|${sharedUi})` },
      to: { path: `(?:${evaluation}|/promptfoo(?:/|$))`, reachable: true },
    },
    {
      name: 'evaluation-does-not-depend-on-web',
      severity: 'error',
      from: { path: evaluation },
      to: { path: `(?:${web}|/next(?:/|$))`, reachable: true },
    },
    {
      name: 'evaluation-core-is-feature-agnostic',
      severity: 'error',
      from: { path: `${evaluation}feature/evaluation/` },
      to: { path: `(?:${evaluation}feature/extraction/|${worker})`, reachable: true },
    },
    {
      name: 'evaluation-core-does-not-depend-on-promptfoo',
      severity: 'error',
      from: { path: `${evaluation}feature/(?:evaluation|extraction)/(?:domain|application)/` },
      to: { path: '(?:/promptfoo(?:/|$)|/promptfoo-engine\\.ts$)', reachable: true },
    },
    {
      name: 'evaluation-domain-dependencies-point-inward',
      severity: 'error',
      from: { path: `${evaluation}feature/[^/]+/domain/` },
      to: {
        path: `${evaluation}feature/[^/]+/(?:api|application|infrastructure)/`,
        reachable: true,
      },
    },
    { name: 'no-cycles', severity: 'error', from: {}, to: { circular: true } },
    { name: 'resolve-imports', severity: 'error', from: {}, to: { couldNotResolve: true } },
    {
      name: 'browser-to-server',
      severity: 'error',
      from: {
        path: `(?:^src/app/(?:providers\\.tsx|workspace-screens\\.ts)$|${architecture}browser/|${sharedUi})`,
      },
      to: { path: server, reachable: true },
    },
    {
      name: 'shared-ui-does-not-depend-on-an-app',
      severity: 'error',
      from: { path: sharedUi },
      to: {
        path: apps,
        reachable: true,
      },
    },
    {
      name: 'web-does-not-import-worker-source',
      severity: 'error',
      from: { path: web },
      to: { path: worker, reachable: true },
    },
    {
      name: 'worker-does-not-import-web-source',
      severity: 'error',
      from: { path: worker },
      to: { path: web, reachable: true },
    },
    {
      name: 'worker-architecture-uses-semantic-model-contracts',
      severity: 'error',
      from: {
        path: `${worker}feature/architecture/`,
        pathNot: '(?:analysis-worker-runtime|canonical-extraction-components)\\.ts$',
      },
      to: { path: `${worker}feature/semantic-model/(?!index\\.ts$)` },
    },
    {
      name: 'scoped-transport-uses-injected-workspace-services',
      severity: 'error',
      from: { path: '^src/feature/semantic-model/api/' },
      to: { path: '^src/feature/architecture/infrastructure/' },
    },
    {
      name: 'scoped-application-uses-publication-contracts',
      severity: 'error',
      from: { path: '^src/feature/semantic-model/application/' },
      to: { path: `${shared}feature/workspace-publication/infrastructure/` },
    },
    {
      name: 'shared-does-not-depend-on-an-app',
      severity: 'error',
      from: { path: shared },
      to: { path: apps, reachable: true },
    },
    {
      name: 'semantic-model-does-not-depend-on-consumers',
      severity: 'error',
      from: { path: semanticModel },
      to: { path: `(?:${apps}|${shared}|${projection}|${sharedUi})`, reachable: true },
    },
    {
      name: 'projection-does-not-depend-on-apps-shared-or-ui',
      severity: 'error',
      from: { path: projection },
      to: { path: `(?:${apps}|${shared}|${sharedUi})`, reachable: true },
    },
    {
      name: 'shared-does-not-depend-on-projection',
      severity: 'error',
      from: { path: shared },
      to: { path: projection, reachable: true },
    },
    {
      name: 'domain-dependencies-point-inward',
      severity: 'error',
      from: { path: `${architecture}domain/` },
      to: { pathNot: `${architecture}domain/`, reachable: true },
    },
    {
      name: 'application-ports-own-adapters',
      severity: 'error',
      from: { path: `${architecture}application/` },
      to: {
        path: `(?:^src/app/|^src/config/|${architecture}(?:api|browser|infrastructure)/|${sharedUi})`,
        reachable: true,
      },
    },
  ],
  options: {
    tsConfig: { fileName: 'tsconfig.json' },
    tsPreCompilationDeps: true,
    doNotFollow: { path: 'node_modules' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
    },
  },
};
