import { useMemo, useState } from "react";
import { Input } from "../../../../../apps/narys/src/ui/primitives/input";
import { Button } from "./components/ui/button";
import type { SourceSearchItem } from "./source-navigation";

const resultLimit = 16;

export function CodeSourceSearch({ entries, onOpen, label = "Find code by symbol or path" }: {
  readonly entries: readonly SourceSearchItem[];
  readonly onOpen: (id: string) => void;
  readonly label?: string;
}) {
  const [query, setQuery] = useState("");
  const results = useMemo(() => {
    const value = query.trim().toLowerCase();
    if (!value) return [];
    const words = value.split(/\s+/);
    return entries.map(entry => {
      const title = entry.title.toLowerCase();
      const label = `${title} ${entry.detail.toLowerCase()}`;
      if (!words.every(word => label.includes(word))) return undefined;
      return { entry, rank: title === value ? 3 : title.startsWith(value) ? 2 : title.includes(value) ? 1 : 0 };
    }).filter(item => item !== undefined)
      .sort((a, b) => b.rank - a.rank || a.entry.title.length - b.entry.title.length)
      .slice(0, resultLimit)
      .map(item => item.entry);
  }, [entries, query]);

  return <section className="code-source-search" aria-label="Find on canvas">
    <Input aria-label={label} type="search" placeholder={label}
      value={query} onChange={event => setQuery(event.target.value)} />
    {query.trim() && (results.length ? <ul className="code-source-results">
      {results.map(entry => <li key={entry.id}><Button variant="ghost" type="button"
        onClick={() => { setQuery(""); onOpen(entry.id); }}>
        <strong>{entry.title}</strong><small>{entry.detail}</small>
      </Button></li>)}
    </ul> : <p role="status">No matches</p>)}
  </section>;
}
