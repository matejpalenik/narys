import { ArrowUpRight } from "lucide-react";
import type { SourceExcerpt } from "../presentation";
import { Button } from "./ui/button";
import { CodeBlock, CodeBlockActions, CodeBlockContent, CodeBlockCopyButton, CodeBlockHeader, CodeBlockTitle } from "./ui/code-block";

export function SourceExcerpts({ excerpts }: { readonly excerpts: readonly SourceExcerpt[] }) {
  return (
    <div className="grid gap-3 pt-2">
      {excerpts.map(({ code, path, range, label, href }) => (
        <CodeBlock key={href ?? path}>
          <CodeBlockHeader>
            <div className="min-w-0">
              <CodeBlockTitle title={path}>{path.split("/").at(-1)}{range && ` · ${range}`}</CodeBlockTitle>
              {label && <p className="truncate text-xs text-muted-foreground" title={label}>{label}</p>}
            </div>
            <CodeBlockActions>
              {href && <Button variant="ghost" size="icon-sm" aria-label={`View ${path}${range ? ` ${range}` : ""} on GitHub`}
                render={<a href={href} target="_blank" rel="noreferrer" />}><ArrowUpRight /></Button>}
              <CodeBlockCopyButton value={code} />
            </CodeBlockActions>
          </CodeBlockHeader>
          <CodeBlockContent className="max-h-60" aria-label={`Source excerpt from ${path}`}>{code}</CodeBlockContent>
        </CodeBlock>
      ))}
    </div>
  );
}
