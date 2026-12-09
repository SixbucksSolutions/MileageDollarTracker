// Judges one answer from the deployed Worker's workers.dev URL to a request with no Access login.
// scripts/check-deploy-access.js uses it; scripts/deploy-access-verdict.spec.js tests it.

/**
 * Text that every page SvelteKit renders carries, from src/app.html and its hydration script, and
 * that an Access page does not. The app's name is not used, because the Access application has
 * the same name and its pages show it.
 */
export const PAGE_MARKS = ['data-sveltekit-preload-data', '__sveltekit_'];

/** Answers that a new Worker's route can give for a minute or so before it goes live. */
const RETRY_STATUSES = new Set([404, 500, 502, 503, 504, 520, 521, 522, 523, 524, 530]);

/**
 * Returns { verdict, reason }, where verdict is "pass", "warn", "fail" or "retry".
 * "warn" is a pass in which the request was refused without a redirect to Access.
 *
 * @param {{ status: number, location: string | null, body: string, error?: string }} result
 *   The answer; status 0 means the request itself failed.
 * @param {{ origin: string, teamDomain: string }} expected
 * @returns {{ verdict: 'pass' | 'warn' | 'fail' | 'retry', reason: string }}
 */
export function judge(result, { origin, teamDomain }) {
	if (PAGE_MARKS.some((mark) => result.body.includes(mark))) {
		return { verdict: 'fail', reason: `status ${result.status} with the app's page in the body` };
	}
	if (result.status >= 200 && result.status < 300) {
		return { verdict: 'fail', reason: `status ${result.status}` };
	}
	if (result.status >= 300 && result.status < 400) {
		let url = null;
		try {
			url = new URL(result.location ?? '', origin);
		} catch {
			// An unreadable Location fails below.
		}
		if (url && url.protocol === 'https:' && url.host === teamDomain.toLowerCase()) {
			return {
				verdict: 'pass',
				reason: `status ${result.status}, a redirect to the Access team domain ${url.host}`
			};
		}
		return {
			verdict: 'fail',
			reason: `status ${result.status}, a redirect to ${url ? url.origin : 'an unreadable location'}, not to the Access team domain`
		};
	}
	if (result.status === 401 || result.status === 403) {
		return {
			verdict: 'warn',
			reason: `status ${result.status}, a refusal with no redirect to Access, so Access may not cover this hostname`
		};
	}
	if (result.status === 0) {
		return { verdict: 'retry', reason: `no answer (${result.error ?? 'unknown error'})` };
	}
	if (RETRY_STATUSES.has(result.status)) {
		return { verdict: 'retry', reason: `status ${result.status}` };
	}
	return { verdict: 'fail', reason: `status ${result.status}` };
}
