import type { OnboardingHandoff } from './onboarding-evidence';

/** Maps the supported source proofs to the existing approved ontology predicates. */
export const onboardingClaimRules = {
  'browser-api': {
    module: 'frontend_backend_bridge',
    predicate: 'urn:uuid:4ae4197e-1f57-47fd-a16b-2acdbd2edad5',
    from: ['frontend_backend_bridge', 'urn:uuid:996b4660-60d7-49b6-b35f-ce30bcadc1a6', 'request'],
    to: ['backend', 'urn:uuid:b01c6130-7f50-4012-b216-e81f8fb96b74', 'operation'],
    view: 'Can reach',
    description:
      'The rendered client can send this request to the registered operation in the same application.',
  },
  'api-sqlite': {
    module: 'backend_sql_bridge',
    predicate: 'urn:uuid:5cb948dd-d0aa-48a1-958d-ccea6e05a11e',
    from: ['backend_sql_bridge', 'urn:uuid:82261fbb-4580-423b-a4d2-f9111b0f271a', 'operation'],
    to: ['sql_database', 'urn:uuid:bcc06fbe-eb77-450d-b318-d354e989505d', 'write-effect'],
    view: 'Queues in',
    description:
      'The configured branch path can insert queued work after its guards pass and the SQLite transaction commits.',
  },
  'sqlite-worker': {
    module: 'background_work_and_events',
    predicate: 'urn:uuid:a060f6fe-8364-4c98-a1a5-44151b025cea',
    from: [
      'background_work_and_events',
      'urn:uuid:0f1ab048-5dec-4f20-9803-8b8bd4207fda',
      'claim-update',
    ],
    to: [
      'background_work_and_events',
      'urn:uuid:b66a5ef5-bd04-4fa3-99c1-b897ff2d2181',
      'queued-write',
    ],
    view: 'Claimed by',
    description:
      'With the same configured database path, the worker can acquire this stored work when the workspace, revision and lease conditions match.',
  },
  'worker-github': {
    module: 'auth',
    predicate: 'urn:uuid:1b6694cf-7877-4d5e-bb38-37022151f553',
    from: ['auth', 'urn:uuid:1b394c25-dd22-4708-8c9f-4534c048761b', 'credential-use'],
    to: ['auth', 'urn:uuid:1b61ca07-23ab-4a25-90fb-06ee33ec4ab5', 'credential-request'],
    view: 'Authenticates with',
    description:
      'The worker can request a GitHub App installation token and pass it to the pinned Git fetch.',
  },
} as const satisfies Record<
  OnboardingHandoff['kind'],
  {
    readonly module: string;
    readonly predicate: string;
    readonly from: readonly [string, string, string];
    readonly to: readonly [string, string, string];
    readonly view: string;
    readonly description: string;
  }
>;
