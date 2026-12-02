import { createSign } from 'node:crypto';
import { z } from 'zod';

const installationTokenSchema = z.object({
  token: z.string().min(1),
  expires_at: z.iso.datetime(),
});

/** Mints and briefly caches a repository-scoped GitHub App installation token. */
export class GitHubAppInstallationToken {
  #token: string | undefined;
  #expiresAt = 0;

  constructor(
    private readonly options: {
      readonly appId: string;
      readonly installationId: string;
      readonly repositoryId: string;
      readonly privateKey: string;
      readonly fetcher?: typeof fetch;
      readonly now?: () => number;
    },
  ) {}

  async get(signal: AbortSignal): Promise<string> {
    const now = (this.options.now ?? Date.now)();
    if (this.#token !== undefined && this.#expiresAt > now + 60_000) return this.#token;
    return this.refresh(signal);
  }

  /** Rechecks access with GitHub instead of using an already-issued installation token. */
  async refresh(signal: AbortSignal): Promise<string> {
    const now = (this.options.now ?? Date.now)();
    const issuedAt = Math.floor(now / 1000) - 60;
    const header = encodeJson({ alg: 'RS256', typ: 'JWT' });
    const payload = encodeJson({ iat: issuedAt, exp: issuedAt + 540, iss: this.options.appId });
    const unsigned = `${header}.${payload}`;
    const signer = createSign('RSA-SHA256');
    signer.update(unsigned);
    signer.end();
    const jwt = `${unsigned}.${signer.sign(normalizePrivateKey(this.options.privateKey)).toString('base64url')}`;
    const response = await (this.options.fetcher ?? fetch)(
      `https://api.github.com/app/installations/${encodeURIComponent(this.options.installationId)}/access_tokens`,
      {
        method: 'POST',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${jwt}`,
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'Narys',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ repositories: [this.options.repositoryId.split('/')[1] ?? ''] }),
        signal,
      },
    );
    if (!response.ok) throw new Error(`GitHub App token request returned ${response.status}.`);
    const token = installationTokenSchema.parse(await response.json());
    this.#token = token.token;
    this.#expiresAt = Date.parse(token.expires_at);
    return token.token;
  }
}

function encodeJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function normalizePrivateKey(value: string): string {
  return value.replace(/\\n/g, '\n');
}
