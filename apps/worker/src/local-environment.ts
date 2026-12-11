import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export class LocalWorkerEnvironment {
  private constructor() {}

  public static load(): void {
    const app = new URL('../../narys/', import.meta.url);
    const envFile = fileURLToPath(new URL('.env.local', app));
    if (existsSync(envFile)) process.loadEnvFile(envFile);
    process.chdir(fileURLToPath(app));
  }
}
