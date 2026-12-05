import type ts from 'typescript';

/** Locates a source excerpt within one pinned file by UTF-8 byte offsets. */
export interface OnboardingLocator {
  readonly path: string;
  readonly startByte: number;
  readonly endByte: number;
}

/** Connects a verified source anchor to its display component. */
export interface OnboardingEndpoint {
  readonly label: string;
  readonly role: 'Browser' | 'Web server' | 'SQLite' | 'Worker' | 'GitHub' | 'Model providers';
  readonly anchor: OnboardingLocator;
}

/** A supported handoff and every source locator needed to establish the relationship. */
export interface OnboardingHandoff {
  readonly kind:
    | 'browser-api'
    | 'api-sqlite'
    | 'sqlite-worker'
    | 'worker-github'
    | 'pinned-inventory'
    | 'sign-in-provider'
    | 'workspace-session'
    | 'protected-workspace-read'
    | 'workspace-configure-guard'
    | 'managed-provider'
    | 'sealed-publication'
    | 'webhook-event'
    | 'webhook-receipt'
    | 'receipt-trigger'
    | 'trigger-eligibility'
    | 'merge-scan-attempt';
  readonly source: OnboardingEndpoint;
  readonly target: OnboardingEndpoint;
  readonly evidence: readonly (OnboardingLocator & { readonly role: string })[];
  readonly sqliteMigration?: {
    readonly directory: string;
    readonly invocation: OnboardingLocator;
    readonly command: OnboardingLocator;
  };
  readonly validation?: {
    readonly guard: OnboardingLocator;
    readonly rejection: OnboardingLocator;
  };
}

/** A route path, HTTP method and registered handler declaration. */
export interface RouteEntry {
  readonly path: string;
  readonly method: string;
  readonly declaration: ts.FunctionDeclaration;
  readonly registration?: ts.CallExpression;
}

/** Identifies app-local Next.js files that can alter the effective destination. */
export function isNextRoutingFile(root: string, path: string): boolean {
  const prefix = root === '.' ? '' : root + '/';
  return (
    path.startsWith(prefix) &&
    /^(?:next\.config\.(?:[cm]?js|ts)|(?:src\/)?(?:middleware|proxy)\.(?:[cm]?js|tsx?))$/.test(
      path.slice(prefix.length),
    )
  );
}
