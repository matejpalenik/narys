import type { ReactNode } from 'react';

interface Occurrence {
  readonly path: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly code: string;
  readonly highlights: readonly {
    readonly start: number;
    readonly end: number;
    readonly tone: string;
  }[];
}

export function SourceOccurrence({ occurrence }: { readonly occurrence: Occurrence }) {
  const { path, startLine, endLine, code, highlights } = occurrence;
  const location = startLine === endLine ? `line ${startLine}` : `lines ${startLine}–${endLine}`;
  const content: ReactNode[] = [];
  let previous = 0;
  for (const { start, end, tone } of highlights) {
    content.push(code.slice(previous, start));
    content.push(
      <span key={start} data-syntax={tone}>
        {code.slice(start, end)}
      </span>,
    );
    previous = end;
  }
  content.push(code.slice(previous));
  return (
    <figure className="projection-source-occurrence">
      <figcaption>
        <code>{path}</code>
        <span>{location}</span>
      </figcaption>
      <pre
        tabIndex={0}
        aria-label={`Source excerpt, ${path}, ${location}`}
        dir="ltr"
        translate="no"
      >
        <code>{content}</code>
      </pre>
    </figure>
  );
}
