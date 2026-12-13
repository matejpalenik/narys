import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';

// Runtime data supplied by the consuming screen. Components and their props
// must come from the real packages, never from declarations in this check.
const bindings = `
  declare const actionLabel: string, fieldId: string, fieldLabel: string;
  declare const errorId: string, errorMessage: string, skeletonClassName: string;
  declare const avatarUrl: string, avatarAlt: string, rootHref: string, parentHref: string;
  declare const triggerLabel: string, actionValue: string, itemHref: string, itemLabel: string;
  declare function onAction(value: string): void;
  declare function navigationHref(destination: string): string;
  declare function navigationLabel(destination: string): string;
`;

class Preview {
  static render(files, options) {
    const result = execFileSync(
      'figma',
      [
        'connect',
        'preview',
        '--output',
        'json',
        '--exit-on-unreadable-files',
        '--skip-update-check',
        ...files.map((file) => `figma/${file}`),
        ...options,
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
    );
    return JSON.parse(result);
  }
}

const templates = readdirSync('figma').filter((file) => file.endsWith('.figma.ts'));
// Test child variants separately. Expanding every nested axis together exceeds
// the server's 500-case limit for Sheet and silently omits later combinations.
const parents = ['DropdownMenu.figma.ts', 'Sheet.figma.ts', 'Sidebar.figma.ts'];
const previews = [
  ...Preview.render(['Lucide.figma.batch.json'], []),
  ...Preview.render(
    templates.filter((file) => !parents.includes(file)),
    ['--all'],
  ),
  ...Preview.render(parents, ['--all', 'Side', 'Show close button', 'Variant', 'Collapsed']),
];
const examples = new Map();
const files = new Set();
const icons = new Set();
for (const [index, preview] of previews.entries()) {
  const { component, nodeId, snippet, imports, filePath, propertyCombinationLabel } = preview;
  const context = `${component} (${nodeId}) ${propertyCombinationLabel ?? ''}`;
  assert.equal(preview.success, true, `${context} ${preview.error ?? 'failed'}`);
  assert.doesNotMatch(snippet, /no Code Connect template found|\[object Object\]/i, context);
  if (preview.source === 'lucide-react') {
    icons.add(component);
  } else {
    files.add(filePath);
    assert.ok(
      imports.some((line) => line.includes('@narys/ui/components/')),
      context,
    );
  }
  if (component === 'Button' && /Size=icon/.test(propertyCombinationLabel)) {
    assert.match(snippet, /aria-label=/, context);
    assert.ok(
      imports.some((line) => line.includes('lucide-react')),
      context,
    );
  }
  if (component === 'Input' && propertyCombinationLabel?.includes('State=Invalid')) {
    assert.match(snippet, /aria-invalid="true" aria-describedby=\{errorId\}/, context);
    assert.match(snippet, /id=\{errorId\}/, context);
  }
  if (component === 'Button' || component === 'Input' || component === 'DropdownMenuItem') {
    assert.equal(
      /\sdisabled[\s>]/.test(snippet),
      propertyCombinationLabel.includes('State=Disabled'),
      context,
    );
  }
  if (component === 'Sidebar') {
    assert.match(snippet, /<SidebarMenuButton\b/, context);
    assert.ok(
      snippet.includes(`defaultOpen={${!propertyCombinationLabel.includes('Collapsed=True')}}`),
      context,
    );
  }
  const name = resolve('figma', `${component}-${index}.preview.tsx`);
  examples.set(name, `${imports.join('\n')}\n${bindings}\nexport const example = (${snippet});`);
}

const batch = JSON.parse(readFileSync('figma/Lucide.figma.batch.json', 'utf8'));
assert.deepEqual(icons, new Set(batch.components.map((icon) => icon.component)));
assert.deepEqual(files, new Set(templates.map((file) => `figma/${file}`)));

// Type-check each preview in its own module. Never execute Figma-provided JSX.
const config = ts.readConfigFile('tsconfig.json', ts.sys.readFile);
if (config.error) throw new Error(config.error.messageText);
const { options, errors } = ts.parseJsonConfigFileContent(config.config, ts.sys, process.cwd());
const host = ts.createCompilerHost(options);
const read = host.readFile;
host.readFile = (path) => examples.get(path) ?? read(path);
const program = ts.createProgram([...examples.keys()], options, host);
const diagnostics = [...errors, ...ts.getPreEmitDiagnostics(program)];
if (diagnostics.length) {
  throw new Error(ts.formatDiagnosticsWithColorAndContext(diagnostics.slice(0, 10), host));
}
console.log(
  `Checked ${examples.size} previews across ${files.size} UI mappings and ${icons.size} icons.`,
);
