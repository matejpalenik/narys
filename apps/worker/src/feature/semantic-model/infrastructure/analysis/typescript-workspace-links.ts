import { posix } from 'node:path';
import { z } from 'zod';

const dependencies = z.record(z.string(), z.string()).optional();
const manifest = z.object({
  name: z.string().regex(/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/u),
  dependencies,
  devDependencies: dependencies,
  optionalDependencies: dependencies,
  exports: z
    .union([z.string().min(3).startsWith('./'), z.record(z.string(), z.unknown())])
    .optional(),
});

/** Supplies compiler-only package links from explicit dependencies in the configured source scope. */
export class TypeScriptWorkspaceLinks {
  public readonly directories: Set<string> = new Set<string>();
  readonly #links: Map<string, string> = new Map<string, string>();

  public constructor(
    files: ReadonlyMap<string, string>,
    roots: readonly string[],
    virtualRoot: string,
  ) {
    const packages = new Map<string, z.infer<typeof manifest>>();
    const owners = new Map<string, string[]>();
    for (const root of new Set(roots)) {
      if (
        !/^[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)*$/u.test(root) ||
        posix.normalize(root) !== root ||
        root.split('/').includes('..')
      )
        continue;
      const source = files.get(posix.join(root, 'package.json'));
      if (source === undefined) continue;
      const parsed = this.#readManifest(source);
      if (parsed === undefined) continue;
      packages.set(root, parsed);
      const known = owners.get(parsed.name) ?? [];
      known.push(root);
      owners.set(parsed.name, known);
    }
    for (const [root, config] of packages) {
      const declarations = [
        config.dependencies,
        config.devDependencies,
        config.optionalDependencies,
      ];
      const direct = new Set(declarations.flatMap((entries) => Object.keys(entries ?? {})));
      for (const dependency of direct) {
        const target = owners.get(dependency);
        if (
          target?.length !== 1 ||
          target[0] === undefined ||
          target[0] === root ||
          packages.get(target[0])?.exports === undefined
        )
          continue;
        const specs = declarations.flatMap((entries) => entries?.[dependency] ?? []);
        if (!specs.every((specifier) => specifier === 'workspace:*')) continue;
        const nodeModules = posix.join(virtualRoot, root, 'node_modules');
        const link = posix.join(nodeModules, dependency);
        this.directories.add(nodeModules);
        this.directories.add(posix.dirname(link));
        this.#links.set(link, posix.join(virtualRoot, target[0]));
      }
    }
  }

  /** Resolves a virtual link without consulting installed dependencies or the host filesystem. */
  public resolve(path: string): string {
    const marker = '/node_modules/';
    const offset = path.lastIndexOf(marker);
    if (offset < 0) return path;
    const [scope, name] = path.slice(offset + marker.length).split('/');
    if (scope === undefined) return path;
    const dependency = scope.startsWith('@') && name !== undefined ? `${scope}/${name}` : scope;
    const key = path.slice(0, offset + marker.length) + dependency;
    const target = this.#links.get(key);
    return target === undefined ? path : target + path.slice(key.length);
  }

  #readManifest(source: string) {
    try {
      const parsed = manifest.safeParse(JSON.parse(source));
      return parsed.success ? parsed.data : undefined;
    } catch (error) {
      if (error instanceof SyntaxError) return undefined;
      throw error;
    }
  }
}
