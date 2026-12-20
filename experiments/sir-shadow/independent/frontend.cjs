'use strict';
// A bundling seam only. Use the actual Next workspace client, application
// API client, UI SDK components, React Flow and stylesheet without patches.
const path = require('node:path');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const { pathToFileURL } = require('node:url');
async function build(dir) {
  const story = createRequire(path.resolve('apps/storybook/package.json'));
  const pkg = (file) => import(pathToFileURL(story.resolve(file)));
  const { build } = await pkg('vite');
  const tailwind = (await pkg('@tailwindcss/vite')).default;
  const root = fs.mkdtempSync(path.join(dir, 'web-'));
  fs.symlinkSync(path.resolve('apps/narys/node_modules'), path.join(root, 'node_modules'), 'dir');
  fs.writeFileSync(
    path.join(root, 'index.html'),
    '<!doctype html><html lang="en"><meta charset="utf-8"><title>Narys</title><div id="root"></div><script type="module" src="/mount.tsx"></script></html>',
  );
  fs.writeFileSync(
    path.join(root, 'mount.tsx'),
    [
      "import { createRoot } from 'react-dom/client';",
      "import '@narys/ui/globals.css';",
      "import { Workspace } from '@/app/workspace';",
      'const workspaceId=location.pathname.slice(1);',
      "const colorScheme=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';",
      "document.documentElement.classList.toggle('dark',colorScheme==='dark');",
      "createRoot(document.querySelector('#root')).render(<Workspace entry={{workspaceId,target:{kind:'saved'}}} session={{signedIn:true,onSessionAction(){}}} colorScheme={colorScheme} />);",
    ].join('\n'),
  );
  await build({
    root,
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: 'error',
    plugins: [tailwind()],
    resolve: {
      alias: { '@': path.resolve('apps/narys/src') },
      dedupe: ['react', 'react-dom', '@xyflow/react', '@ui-sdk/react'],
    },
    build: { sourcemap: false, minify: false },
  });
  fs.writeFileSync(path.join(dir, 'webroot'), path.join(root, 'dist'));
}
if (require.main === module)
  build(process.argv[2]).catch((e) => {
    console.error(e.message.slice(0, 600));
    process.exitCode = 1;
  });
