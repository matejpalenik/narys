import { appAuth } from '@/feature/architecture/infrastructure/runtime/app-auth';
import { toNextJsHandler } from 'better-auth/next-js';

export const runtime = 'nodejs';

export const { GET, POST } = toNextJsHandler((request: Request) => appAuth().handler(request));
