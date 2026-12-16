import { useEffect, useRef, useState } from 'react';
import { useCatalogColorScheme } from '../../.storybook/preview-theme';

const surfaces = [
  'background',
  'foreground',
  'card',
  'card-foreground',
  'popover',
  'popover-foreground',
  'primary',
  'primary-foreground',
  'secondary',
  'secondary-foreground',
  'muted',
  'muted-foreground',
  'accent',
  'accent-foreground',
  'destructive',
  'border',
  'input',
  'ring',
  'content-muted',
  'content-danger',
  'control-edge',
  'interaction-accent',
];
const charts = ['chart-1', 'chart-2', 'chart-3', 'chart-4', 'chart-5'];
const sidebar = [
  'sidebar',
  'sidebar-foreground',
  'sidebar-primary',
  'sidebar-primary-foreground',
  'sidebar-accent',
  'sidebar-accent-foreground',
  'sidebar-border',
  'sidebar-ring',
];
const shell = [
  'foreground',
  'sidebar-foreground',
  'sidebar-primary',
  'sidebar-primary-foreground',
  'sidebar-ring',
];

function Roles({
  title,
  tokens,
  inShell = false,
}: {
  readonly title: string;
  readonly tokens: readonly string[];
  readonly inShell?: boolean;
}) {
  const scheme = useCatalogColorScheme();
  const list = useRef<HTMLDListElement>(null);
  const [values, setValues] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!list.current) return;
    const style = getComputedStyle(list.current);
    setValues(
      Object.fromEntries(
        tokens.map((token) => [token, style.getPropertyValue('--' + token).trim()]),
      ),
    );
  }, [scheme, tokens]);

  return (
    <section>
      <h2 className="mb-3 font-heading font-semibold">{title}</h2>
      <dl ref={list} className={inShell ? 'app-shell-theme' : undefined}>
        {tokens.map((token) => (
          <div
            key={token}
            className="grid items-center gap-x-3 gap-y-1 border-t py-2 font-mono text-xs sm:grid-cols-[1fr_auto]"
          >
            <dt className="flex items-center gap-3">
              <span
                aria-hidden="true"
                className="size-5 shrink-0 border"
                style={{ backgroundColor: 'var(--' + token + ')' }}
              />
              --{token}
            </dt>
            <dd className="ps-8 sm:ps-0">{values[token]}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function ColorRoles() {
  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <Roles title="Surfaces, content and controls" tokens={surfaces} />
      <div className="grid content-start gap-6">
        <Roles title="Charts" tokens={charts} />
        <Roles title="Sidebar" tokens={sidebar} />
        <Roles title="Shell overrides" tokens={shell} inShell />
      </div>
    </div>
  );
}
