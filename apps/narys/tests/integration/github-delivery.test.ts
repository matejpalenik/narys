import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { GitHubDeliveryReceiver } from '../../src/feature/architecture/api/github-webhook';

const target = { repositoryId: 'example/narys', installationId: '10', workspaceId: 'workspace' };
const secret = 'local-test-webhook-secret';
const before = 'a'.repeat(40);
const after = 'b'.repeat(40);
const id = 'delivery-id';
const push = {
  installation: { id: 10 },
  repository: { full_name: 'Example/Narys', default_branch: 'main' },
  ref: 'refs/heads/main',
  before,
  after,
  forced: false,
  deleted: false,
};
const pullRequest = {
  installation: push.installation,
  repository: push.repository,
  action: 'closed',
  number: 128,
  pull_request: { merged: true, merge_commit_sha: after, base: { ref: 'main' } },
};

class DeliveryFixture {
  private constructor() {}

  public static signed(this: void, event: string, body: unknown, signingSecret = secret): Request {
    const payload = JSON.stringify(body);
    const signature = createHmac('sha256', signingSecret).update(payload).digest('hex');
    return new Request('https://narys.example/api/github/webhook', {
      method: 'POST',
      headers: {
        'x-github-delivery': id,
        'x-github-event': event,
        'x-hub-signature-256': `sha256=${signature}`,
      },
      body: payload,
    });
  }
}

describe('GitHub App webhook receipt', () => {
  it('persists each qualifying event before acknowledging it', async () => {
    const write = vi.fn();
    const receiver = new GitHubDeliveryReceiver(target, secret, write);
    for (const [event, payload] of [
      ['push', push],
      ['pull_request', pullRequest],
    ] as const) {
      expect(await receiver.receive(DeliveryFixture.signed(event, payload))).toBe(202);
    }
    expect(write).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        deliveryId: id,
        branch: 'main',
        kind: 'branch-push',
        revisions: { before, after },
      }),
    );
    expect(write).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        deliveryId: id,
        kind: 'merged-pr',
        number: 128,
        mergeCommit: after,
      }),
    );
  });

  it('refuses invalid signatures and ignores valid events for a different target', async () => {
    const write = vi.fn();
    const receiver = new GitHubDeliveryReceiver(target, secret, write);
    expect(await receiver.receive(DeliveryFixture.signed('push', push, 'other-secret'))).toBe(401);
    expect(
      await receiver.receive(
        DeliveryFixture.signed('push', { ...push, ref: 'refs/heads/feature' }),
      ),
    ).toBe(204);
    expect(
      await receiver.receive(DeliveryFixture.signed('push', { ...push, installation: { id: 11 } })),
    ).toBe(204);
    expect(
      await receiver.receive(
        DeliveryFixture.signed('pull_request', {
          ...pullRequest,
          pull_request: { ...pullRequest.pull_request, merged: false },
        }),
      ),
    ).toBe(204);
    expect(write).not.toHaveBeenCalled();
  });

  it('reports storage failure as a retryable error instead of acknowledging the event', async () => {
    const receiver = new GitHubDeliveryReceiver(target, secret, async () => {
      await Promise.resolve();
      throw new Error('PostgreSQL unavailable');
    });
    expect(await receiver.receive(DeliveryFixture.signed('push', push))).toBe(503);
  });
});
