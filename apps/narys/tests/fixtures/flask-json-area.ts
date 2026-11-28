import { readFileSync } from 'node:fs';
import type { CandidateModel } from '../../src/feature/architecture/application/analysis-worker';
import type { RepositoryReader } from '../../src/feature/architecture/application/repository-reader';
import { AstSourceChecker } from '../../src/feature/architecture/infrastructure/analysis/ast-checker';

export const FLASK_JSON_AREA = 'src/flask/json/' as const;
/** The Flask PR #4692 before revision. Its unmodified source and license are in ./flask. */
export const FLASK_JSON_REVISION = 'c356c6da5f25ba70bd53448ff1d1bf6ad6967fd5' as const;
export const FLASK_JSON_PATH = 'src/flask/json/__init__.py';
export const FLASK_JSON_SOURCE = readFileSync(
  new URL('./flask/json-before.txt', import.meta.url),
  'utf8',
);

export function createFlaskJsonAreaFixture(
  options: { readonly failFirstModelCall?: boolean } = {},
) {
  let modelCalls = 0;
  const repository: RepositoryReader = {
    resolveArea(input) {
      if (input.repositoryId !== 'pallets/flask' || input.path !== FLASK_JSON_AREA) {
        return Promise.reject(
          new Error('The controlled fixture only contains the Flask JSON area.'),
        );
      }
      return Promise.resolve({
        repository: {
          id: 'pallets/flask',
          owner: 'pallets',
          name: 'flask',
          url: 'https://github.com/pallets/flask',
        },
        revision: FLASK_JSON_REVISION,
        files: [{ path: FLASK_JSON_PATH, content: FLASK_JSON_SOURCE }],
      });
    },
    readAt(input) {
      if (input.repositoryId !== 'pallets/flask' || input.revision !== FLASK_JSON_REVISION) {
        return Promise.reject(new Error('The controlled fixture has no source at that revision.'));
      }
      return Promise.resolve([{ path: FLASK_JSON_PATH, content: FLASK_JSON_SOURCE }]);
    },
  };
  const model: CandidateModel = {
    propose() {
      modelCalls += 1;
      if (options.failFirstModelCall === true && modelCalls === 1) {
        return Promise.reject(new Error('Synthetic inference interruption.'));
      }
      return Promise.resolve({
        observations: [
          {
            id: 'flask-jsonify-response',
            scopeId: 'root',
            title: 'Flexible response from jsonify',
            description: 'A model claim that the independent source checker must verify.',
            uncertainty: null,
            source: {
              path: FLASK_JSON_PATH,
              startLine: 300,
              endLine: 303,
              expectedCalls: [
                { functionName: 'jsonify', callee: 'current_app.response_class', line: 300 },
                { functionName: 'jsonify', callee: 'dumps', line: 301 },
              ],
            },
          },
          {
            id: 'flask-default-provider',
            scopeId: 'root',
            title: 'Default JSON provider',
            description: 'The repository uses a custom JSON provider by default.',
            uncertainty:
              'Provider selection is outside the selected source area and remains unchecked.',
            source: null,
          },
        ],
      });
    },
  };
  return { repository, model, sourceChecks: new AstSourceChecker() };
}
