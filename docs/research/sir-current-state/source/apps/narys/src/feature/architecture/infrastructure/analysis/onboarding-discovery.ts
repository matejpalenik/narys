import { OntologyEvidenceChecker, type ScopedCompilerImport } from './ontology-evidence-checker';
import { isNextRoutingFile, type OnboardingHandoff } from './onboarding-evidence';

/** Plans a bounded set that preserves each checkable handoff's first-party evidence and bindings. */
export class OnboardingDiscovery {
  static preferredPaths(
    root: string,
    source: ReadonlyMap<string, string>,
    imports: readonly ScopedCompilerImport[],
  ): readonly string[] {
    const prefix = root === '.' ? '' : root + '/';
    const packagePath = prefix + 'package.json';
    if (!source.has(packagePath)) return [];
    const key = (item: OnboardingHandoff) =>
      JSON.stringify([item.kind, item.source.anchor, item.target.anchor, item.evidence]);
    const full = new OntologyEvidenceChecker(source, imports).onboardingHandoffs(root, source);
    if (full.length === 0) return [];
    const wanted = new Set(full.map(key));
    const selected = new Map<string, string>();
    let bytes = 0;
    const add = (path: string) => {
      const content = source.get(path);
      if (content === undefined || selected.has(path)) return;
      const size = Buffer.byteLength(content);
      if (selected.size >= 65 || bytes + size > 340_000) return;
      selected.set(path, content);
      bytes += size;
    };
    add(packagePath);
    for (const [path] of source) {
      if (isNextRoutingFile(root, path)) add(path);
    }
    for (const handoff of full)
      for (const locator of [handoff.source.anchor, handoff.target.anchor, ...handoff.evidence])
        add(locator.path);

    const dependencies = Map.groupBy(imports, ({ from }) => from);
    let checked = new Set<string>();
    for (let depth = 0; depth <= 4; depth++) {
      const bounded = imports.filter(({ from, to }) => selected.has(from) && selected.has(to));
      const proof = new OntologyEvidenceChecker(selected, bounded).onboardingHandoffs(
        root,
        selected,
      );
      checked = new Set(proof.map(key));
      if ([...wanted].every((identity) => checked.has(identity))) return [...selected.keys()];
      const previous = selected.size;
      for (const path of [...selected.keys()])
        for (const link of dependencies.get(path) ?? []) add(link.to);
      if (selected.size === previous) break;
    }
    return checked.size > 0 ? [...selected.keys()] : [];
  }
}
