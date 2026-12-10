import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

// The root address answers a temporary redirect (RFC 2119 keywords; the capitals are load-bearing).
// It MUST stay 307: a browser caches a 301 or 308 for good, and a later page may become the
// landing page. The Access hook runs before this handler, so a request without a token gets 403.
// The landing page is the pace page, which Terry reads at a glance on his phone (2026-12-10).
export const GET: RequestHandler = () => {
	redirect(307, '/pace');
};
