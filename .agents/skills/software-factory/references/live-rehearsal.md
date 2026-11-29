# Live rehearsal preflight

Use for approved verification that depends on a real external service, live permissions, or a deployed environment. Start planning during factory preflight. Check readiness again before requesting a manual test action.

## Plan the rehearsal

Record the acceptance case, tested revision, fixture and actors, expected observable result, owner of each manual step, authorized cost limit when relevant, and cleanup. Identify the trigger and its timing. Prefer an approved fixture event that can exercise the candidate before integration. When a check genuinely needs an integrated revision, record that dependency and the required authorization for the trigger. Keep unavailable required evidence visible in review.

## Prove readiness

- Identify the exact checkout, runtime configuration, database, and running web and worker processes. Use an isolated workspace when the test changes data or permissions. Verify settings without printing credentials and confirm the intended services respond.
- Exercise the integration needed for the case. For webhooks, check installation scope, the subscribed event types, and receiver and worker readiness before the trigger. A signed ping establishes receiver reachability. Record a qualifying signed delivery and its durable processing as the test result. For model-dependent checks, verify the configured provider route and the expected result with permitted input and within the approved budget.
- Verify the user's starting state through the intended sign-in and access path. For permission revocation, use a disposable private fixture and a non-owner account. Confirm that account's active session, local role, GitHub access, and ability to read the protected map and pinned excerpt before removal. A fixed proposal can prepare the starting state for an access test. Record that substitution and keep live model behaviour as its own check.

## Hand off and capture

Give the human the ready tab or command, account and target, one specific manual action, and the expected outcome. Ask for credentials or authorization through the approved path during setup. If the starting state is incomplete, report the specific blocker and continue independent checks where authorized.

For timed checks, capture the trigger time, the last successful access check where applicable, and the first observed denial. Recheck the same protected page and evidence request with the session and local role still active. Record observations and timing limits. Check the applicable deadline using measured evidence.
