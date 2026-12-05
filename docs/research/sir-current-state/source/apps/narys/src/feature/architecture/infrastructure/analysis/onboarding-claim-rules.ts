import type { OnboardingHandoff } from './onboarding-evidence';

const work = 'background_work_and_events';
const delivery = 'urn:uuid:34570361-4f9e-4a86-b902-cfecdb890f5f';
const receipt = 'urn:uuid:c8167424-cf60-4928-9f0d-286824cff421';
const trigger = 'urn:uuid:a3dabb2d-1beb-48b2-8499-615ddfcaeb16';
const workItem = 'urn:uuid:b66a5ef5-bd04-4fa3-99c1-b897ff2d2181';
const workAttempt = 'urn:uuid:0f1ab048-5dec-4f20-9803-8b8bd4207fda';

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
  'pinned-inventory': {
    module: 'background_work_and_events',
    predicate: 'urn:uuid:13d959c2-c7a2-449b-8907-d6ac7d04a313',
    from: [
      'background_work_and_events',
      'urn:uuid:0f1ab048-5dec-4f20-9803-8b8bd4207fda',
      'inventory-invocation',
    ],
    to: [
      'background_work_and_events',
      'urn:uuid:64c7f9a2-7c64-48dc-89df-53a40ca2246e',
      'tree-read',
    ],
    view: 'Inventories',
    description:
      'The worker can read the complete tree at the accepted revision and carry its path and blob identities into indexing.',
  },
  'sign-in-provider': {
    module: 'auth',
    predicate: 'urn:uuid:a263d85b-1d45-4914-87a8-f970abef24ee',
    from: ['auth', 'urn:uuid:131d6634-3e23-4352-828c-1bd715845439', 'sign-in'],
    to: ['auth', 'urn:uuid:791b8d84-aee2-4278-b69e-348ab42b9a7b', 'provider'],
    view: 'Signs in with',
    description:
      'The mounted sign-in action selects the provider configured by the application auth handler.',
  },
  'workspace-session': {
    module: 'auth',
    predicate: 'urn:uuid:8919f31f-acc7-4cdc-bc54-a298001dea68',
    from: ['auth', 'urn:uuid:29d578dd-8bf6-440f-b73d-f890a839f6a2', 'session-lookup'],
    to: ['auth', 'urn:uuid:40284f7a-9c3a-41bd-af58-8c085a52530f', 'session-storage'],
    view: 'Reads session',
    description:
      'The request reaches a session lookup on the wired auth instance with its SQLite-backed session configuration.',
  },
  'protected-workspace-read': {
    module: 'auth',
    predicate: 'urn:uuid:cb730c4d-a38b-4c64-ae25-ae3c3a76ce71',
    from: ['auth', 'urn:uuid:62d517ba-dfa4-4dc4-8706-d5e821055e11', 'permission-gate'],
    to: ['auth', 'urn:uuid:45209650-ad36-4733-ae59-92d6d8cffb41', 'protected-read'],
    view: 'Guards read',
    description:
      'The configured workspace read is reachable only after the access decision permits it.',
  },
  'workspace-configure-guard': {
    module: 'auth_backend_bridge',
    predicate: 'urn:uuid:507da504-e07f-46d0-be9c-ec4be2f862b1',
    from: ['auth_backend_bridge', 'urn:uuid:d25134cd-cf1f-486b-bb98-6af70e25103e', 'request-entry'],
    to: ['auth', 'urn:uuid:62d517ba-dfa4-4dc4-8706-d5e821055e11', 'configure-gate'],
    view: 'Authorizes setup',
    description:
      'The mounted setup operation passes the request session, workspace and repository to its configure gate and denies setup before a write unless the maintainer check allows it.',
  },
  'managed-provider': {
    module: 'auth',
    predicate: 'urn:uuid:1b6694cf-7877-4d5e-bb38-37022151f553',
    from: ['auth', 'urn:uuid:1b394c25-dd22-4708-8c9f-4534c048761b', 'managed-invocation'],
    to: ['auth', 'urn:uuid:1b61ca07-23ab-4a25-90fb-06ee33ec4ab5', 'provider-credential'],
    view: 'Connects to',
    description:
      'The extraction worker invokes the managed session client configured with its provider credential and model.',
  },
  'sealed-publication': {
    module: 'background_work_and_events',
    predicate: 'urn:uuid:b4e6c377-1410-47c3-8143-c3911531ee9d',
    from: [
      'background_work_and_events',
      'urn:uuid:0f1ab048-5dec-4f20-9803-8b8bd4207fda',
      'admitted-output',
    ],
    to: [
      'background_work_and_events',
      'urn:uuid:3895cbc9-3e10-4031-b57e-caab34c26353',
      'promotion',
    ],
    view: 'Publishes',
    description:
      'The worker can expose the checked projection after sealing it and passing the publication fences.',
  },
  'webhook-event': {
    module: work,
    predicate: 'urn:uuid:12f15d9d-dab5-47a9-9e8c-8e187b34dc01',
    from: [work, delivery, 'decoded-event-type'],
    to: [work, 'urn:uuid:af312ac6-8a57-4f34-a7b8-a9601b3c1133', 'signal-kind'],
    view: 'Carries event',
    description:
      'The mounted receiver accepts this event kind and associates the delivery identity with the decoded signal.',
  },
  'webhook-receipt': {
    module: work,
    predicate: 'urn:uuid:e8e6f60c-f040-4433-8e84-8e0342eadc3c',
    from: [work, receipt, 'durable-write-and-dedupe'],
    to: [work, delivery, 'receiver-acceptance'],
    view: 'Accepts delivery',
    description:
      'The qualifying delivery can write a receipt deduplicated by its configured scope and delivery identity.',
  },
  'receipt-trigger': {
    module: work,
    predicate: 'urn:uuid:ec7f2db5-f620-43c4-a3bd-3398ac38bde3',
    from: [work, receipt, 'durable-receipt'],
    to: [work, trigger, 'pending-watermark-read-and-guards'],
    view: 'Wakes scan',
    description:
      'A receipt above the watermark for the same scope can make the worker scan eligible after its guards pass.',
  },
  'trigger-eligibility': {
    module: work,
    predicate: 'urn:uuid:78a38120-fe51-463d-a1f4-88bafb2ee328',
    from: [work, trigger, 'eligibility-guard'],
    to: [work, workItem, 'scan-work-state'],
    view: 'Makes eligible',
    description:
      'A pending receipt or due time can make this scan eligible under its scope and lease guards.',
  },
  'merge-scan-attempt': {
    module: work,
    predicate: 'urn:uuid:a060f6fe-8364-4c98-a1a5-44151b025cea',
    from: [work, workAttempt, 'scan-lease-claim'],
    to: [work, workItem, 'scan-lease-state'],
    view: 'Claims scan',
    description:
      'The worker can acquire a lease in this scan state and dispatch the claimed scan with that lease.',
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
