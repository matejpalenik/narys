'use client';

import { ChevronDown, TriangleAlert } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { Button } from '../../../ui/primitives/button';
import { Badge } from '../../../ui/primitives/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../ui/primitives/card';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../ui/primitives/collapsible';
import type { RepositoryAnalysisView } from '../view-contract';

/** Discloses the failure or gap beside the pinned revision without changing the map viewport. */
export function AnalysisCoverage({ analysis }: { readonly analysis: RepositoryAnalysisView }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const heading = useId();
  const map = analysis.firstMap;
  if (!map || (map.status !== 'partial' && map.status !== 'unavailable')) return null;
  const unavailable = map.status === 'unavailable';
  const details = unavailable
    ? map.scopes
    : map.scopes.filter((scope) => scope.status !== 'checked');
  return (
    <Collapsible
      className="repository-first-map-coverage"
      open={open}
      onOpenChange={setOpen}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        event.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      }}
    >
      <CollapsibleTrigger asChild>
        <Button ref={trigger} type="button" variant="outline" size="sm">
          <TriangleAlert aria-hidden="true" data-icon="inline-start" />
          {unavailable ? 'View failure details' : 'Partial coverage'}
          <ChevronDown aria-hidden="true" data-icon="inline-end" />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="repository-first-map-coverage-panel">
        <Card role="region" aria-labelledby={heading}>
          <CardHeader>
            <CardTitle>
              <h2 id={heading}>{unavailable ? 'Analysis details' : 'Coverage details'}</h2>
            </CardTitle>
            <CardDescription>
              Revision <code>{analysis.commit.slice(0, 7)}</code>
            </CardDescription>
          </CardHeader>
          <CardContent>
            {details.length === 0 ? (
              <p>No architecture findings passed verification.</p>
            ) : (
              <dl>
                {details.map((scope) => (
                  <div key={scope.id}>
                    <dt>{scope.label === '.' ? 'Repository root' : scope.label}</dt>
                    <dd>
                      <Badge variant="outline">
                        {scope.reason === 'excluded-by-narysignore'
                          ? 'Excluded by .narysignore'
                          : scope.status === 'checked'
                            ? 'No findings verified'
                            : scope.status === 'unsupported'
                              ? 'Unsupported language'
                              : scope.status === 'failed'
                                ? 'Failed'
                                : scope.status === 'unresolved'
                                  ? 'Unresolved evidence'
                                  : 'Unexamined'}
                      </Badge>
                      <p>
                        {scope.reason === 'excluded-by-narysignore'
                          ? 'Source is available in Files.'
                          : scope.status === 'checked'
                            ? 'The checked source did not support an architecture finding.'
                            : scope.status === 'unsupported'
                              ? 'Source is available in Files. This language is outside semantic coverage.'
                              : scope.reason === 'source-bundle-limit'
                                ? 'Only part of this source scope fit the current analysis budget.'
                                : scope.reason === 'missing-build-context'
                                  ? 'Some links could not be resolved from the indexed project.'
                                  : scope.reason === 'scope-deadline'
                                    ? 'Architecture analysis did not finish in time.'
                                    : scope.status === 'failed'
                                      ? `The ${scope.phase} phase did not complete successfully.`
                                      : scope.status === 'unresolved'
                                        ? 'Some proposed findings could not be established from the pinned source.'
                                        : 'Source is available in Files. This scope could not be examined.'}
                      </p>
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </CardContent>
        </Card>
      </CollapsibleContent>
    </Collapsible>
  );
}
