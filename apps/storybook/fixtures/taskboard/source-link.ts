import type { EvidenceLocation } from '@narys/projection/inspector-model';
import { sources } from './source.generated';

// The generator checks this file and span against the fixture in the design reference.
// The Git commit identifies the containing repository, distinct from the fixture revision.
export const reference =
  'https://github.com/matejpalenik/narys/blob/0c0394960b039089643e4dc776e85ad394acab16/apps/storybook/taskboard/src/tasks.ts#L88';

export function fixtureLink(location: EvidenceLocation) {
  return location === sources.invocation.location ? reference : undefined;
}
