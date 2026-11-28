import { readFileSync } from 'node:fs';
import {
  FLASK_JSON_AREA,
  FLASK_JSON_PATH,
  FLASK_JSON_REVISION,
  FLASK_JSON_SOURCE,
} from './flask-json-area';

export const FLASK_JSON_AFTER_REVISION = '67310ab49613be97a121053dfbbced14657b96eb';

const afterSources = [
  { path: FLASK_JSON_PATH, fixture: 'json-after.txt' },
  { path: 'src/flask/app.py', fixture: 'app-after.txt' },
  { path: 'src/flask/globals.py', fixture: 'globals-after.txt' },
  { path: 'src/flask/json/provider.py', fixture: 'provider-after.txt' },
];

/** The before and after inputs for reference checks F01–F03 at Flask PR #4692. */
export function createFlaskJsonComparisonSource() {
  return {
    repository: {
      id: 'pallets/flask',
      owner: 'pallets',
      name: 'flask',
      url: 'https://github.com/pallets/flask',
    },
    workspaceId: 'flask',
    selectedPath: FLASK_JSON_AREA,
    before: {
      revision: FLASK_JSON_REVISION,
      files: [{ path: FLASK_JSON_PATH, content: FLASK_JSON_SOURCE }],
    },
    after: {
      revision: FLASK_JSON_AFTER_REVISION,
      files: afterSources.map(({ path, fixture }) => ({
        path,
        content: readFileSync(new URL(`./flask/${fixture}`, import.meta.url), 'utf8'),
      })),
    },
  };
}
