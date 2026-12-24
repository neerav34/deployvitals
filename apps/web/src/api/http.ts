import type { Auth } from '../auth.ts';
import type { Db } from '../db/index.ts';
import { ApiError } from '../sites/service.ts';

export interface Deps {
  db: Db;
  auth: Auth;
}

export function errorResponse(status: number, code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status });
}

/** Runs a handler, turning ApiError into its JSON response and anything else into a logged 500. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ApiError) return errorResponse(err.status, err.code, err.message);
    console.error(JSON.stringify({ msg: 'unhandled_api_error', err: err instanceof Error ? err.stack : String(err) }));
    return errorResponse(500, 'internal', 'something went wrong');
  }
}

export async function sessionUserId(deps: Deps, req: Request): Promise<string | null> {
  const s = await deps.auth.api.getSession({ headers: req.headers });
  return s?.user.id ?? null;
}

export async function requireUser(deps: Deps, req: Request): Promise<string> {
  const id = await sessionUserId(deps, req);
  if (!id) throw new ApiError(401, 'unauthenticated', 'sign in first');
  return id;
}

/**
 * CSRF guard for cookie-authenticated writes: the browser always sends Origin on cross-site POST/PATCH/DELETE,
 * so requiring it to equal our own origin blocks forms or scripts on other sites from acting as the user.
 */
export function requireSameOrigin(req: Request): void {
  if (req.headers.get('origin') !== new URL(req.url).origin) {
    throw new ApiError(403, 'bad_origin', 'cross-site request refused');
  }
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new ApiError(400, 'invalid_input', 'body is not valid JSON');
  }
}
