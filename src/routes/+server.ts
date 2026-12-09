import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import type { RequestHandler } from './$types';

// The root address answers a temporary redirect (RFC 2119 keywords; the capitals are load-bearing).
// It MUST stay 307: a browser caches a 301 or 308 for good, and a later page MAY become the
// landing page. The Access hook runs before this handler, so a request without a token gets 403.
export const GET: RequestHandler = () => {
	redirect(307, resolve('/flights'));
};
