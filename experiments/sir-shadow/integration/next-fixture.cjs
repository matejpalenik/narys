'use strict';
const fs = require('node:fs'),
  path = require('node:path');
const root = path.resolve(process.argv[2], 'next');
fs.mkdirSync(root, { mode: 0o700 });
fs.symlinkSync(path.resolve('apps/narys/node_modules'), path.join(root, 'node_modules'), 'dir');
function write(file, contents) {
  const target = path.join(root, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, contents, { flag: 'wx' });
}
function copy(file) {
  write(file, fs.readFileSync(path.join('apps/narys', file)));
}
for (const file of [
  'postcss.config.mjs',
  'src/app/workspace.tsx',
  'src/feature/architecture/browser/workspace-api.ts',
])
  copy(file);
const routes = 'src/app/api/workspaces/[workspaceId]/';
for (const name of ['overview', 'projection', 'inspector']) copy(routes + name + '/route.ts');
write('package.json', JSON.stringify({ name: 'isolated-workspace', private: true }));
const tsconfig = JSON.parse(fs.readFileSync('apps/narys/tsconfig.json', 'utf8'));
tsconfig.compilerOptions.allowJs = true;
write('tsconfig.json', JSON.stringify(tsconfig));
write(
  'next.config.mjs',
  `export default { experimental: {cpus:1}, transpilePackages:['@narys/ui','@narys/projection','@narys/shared','@narys/semantic-model'] };`,
);
// A test-only composition root. The Workspace, browser client and three route
// handlers above are byte copies. The Next server receives no model credentials.
write(
  'src/app/layout.jsx',
  `import '@narys/ui/globals.css'
export default function Layout({children}) {return <html lang="en"><body>{children}</body></html>}`,
);
write(
  'src/app/[workspaceId]/page.jsx',
  `import { Workspace } from '../workspace'
export default async function Page({params}){
 const {workspaceId}=await params
 return <Workspace entry={{workspaceId,target:{kind:'saved'}}} session={{signedIn:true}} colorScheme="light"/>
}`,
);
write(
  routes + 'read-endpoint.js',
  `import process from 'node:process'
const serve=(method)=>(request,space)=>process[Symbol.for('narys.test.workspace')](method,request,space)
export const workspaceReadEndpoint={overview:serve('overview'),initial:serve('initial'),project:serve('project'),inspect:serve('inspect')}`,
);
