import { toNextJsHandler } from 'better-auth/next-js';
import auth from '@/server/auth/auth';

// Better Auth's HTTP endpoints. Server code calls auth.api directly instead
export const { GET, POST } = toNextJsHandler(auth);
