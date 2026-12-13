// Runs scripts/access-settings-diff.jq, the compare that provision.yml uses before it PUTs an
// Access application or policy, against fictional objects shaped like Cloudflare's GET answers.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const program = fileURLToPath(new URL('./access-settings-diff.jq', import.meta.url));
const EMAIL = 'someone@example.com';
const HOST = 'fictional.example.com';
const SECOND_HOST = 'second.example.com';
const IDP = '11111111-1111-4111-8111-111111111111';
const POLICY = '22222222-2222-4222-8222-222222222222';
const TOKEN_POLICY = '33333333-3333-4333-8333-333333333333';

/**
 * Runs the compare as provision.yml does.
 * @param {unknown} stored What Cloudflare returns.
 * @param {unknown} want The body the workflow would PUT.
 */
function diff(stored, want) {
	const run = spawnSync('jq', ['-r', '--argjson', 'want', JSON.stringify(want), '-f', program], {
		input: JSON.stringify(stored),
		encoding: 'utf8'
	});
	if (run.status !== 0) throw new Error(`jq failed with status ${run.status}`);
	return { out: run.stdout.trim(), all: run.stdout + run.stderr };
}

/** @param {string[]} hosts */
const appBody = (hosts) => ({
	type: 'self_hosted',
	name: 'Fictional app',
	domain: hosts[0],
	destinations: hosts.map((uri) => ({ type: 'public', uri })),
	allowed_idps: [IDP],
	auto_redirect_to_identity: true,
	app_launcher_visible: false,
	session_duration: '24h',
	policies: [{ id: POLICY, precedence: 1 }]
});

/**
 * What Cloudflare returns for an application with the body's settings, with the ids, timestamps,
 * defaults and extra fields that it adds.
 * @param {ReturnType<typeof appBody>} body
 */
const storedApp = (body) => ({
	id: '44444444-4444-4444-8444-444444444444',
	aud: 'a'.repeat(64),
	created_at: '2099-01-01T00:00:00Z',
	updated_at: '2099-01-01T00:00:00Z',
	...body,
	destinations: [...body.destinations].reverse(),
	policies: body.policies.map((p) => ({
		...p,
		name: 'Fictional policy',
		decision: 'allow',
		include: [{ email: { email: EMAIL } }]
	})),
	enable_binding_cookie: false,
	http_only_cookie_attribute: true,
	tags: []
});

const policyBody = {
	name: 'Fictional owner',
	decision: 'allow',
	include: [{ email: { email: EMAIL } }],
	exclude: [],
	require: [],
	session_duration: '24h'
};

const storedPolicy = {
	id: POLICY,
	created_at: '2099-01-01T00:00:00Z',
	updated_at: '2099-01-01T00:00:00Z',
	reusable: true,
	app_count: 2,
	approval_required: false,
	isolation_required: false,
	purpose_justification_required: false,
	...policyBody,
	include: [{ email: { email: EMAIL.toUpperCase() } }]
};

describe('access-settings-diff.jq', () => {
	it('finds an application unchanged when only ids, timestamps, order and extra fields differ', () => {
		expect(diff(storedApp(appBody([HOST])), appBody([HOST])).out).toBe('');
	});

	it('finds an application unchanged when its destinations are the same set in another order', () => {
		const want = appBody([HOST, SECOND_HOST]);
		expect(diff(storedApp(want), want).out).toBe('');
	});

	it('names destinations when a hostname is added, so a second hostname needs no new compare', () => {
		expect(diff(storedApp(appBody([HOST])), appBody([HOST, SECOND_HOST])).out).toBe('destinations');
	});

	it('names the domain and destinations when the first of two hostnames is removed', () => {
		// As card #94 removed the workers.dev hostname, which was first and so each domain.
		expect(diff(storedApp(appBody([HOST, SECOND_HOST])), appBody([SECOND_HOST])).out).toBe(
			'domain, destinations'
		);
	});

	it('names every application setting that differs, and only those', () => {
		const stored = {
			...storedApp(appBody([HOST])),
			auto_redirect_to_identity: false,
			allowed_idps: [IDP, '55555555-5555-4555-8555-555555555555'],
			policies: [{ id: TOKEN_POLICY, precedence: 1 }]
		};
		expect(diff(stored, appBody([HOST])).out).toBe(
			'allowed_idps, auto_redirect_to_identity, policies'
		);
	});

	it('takes an absent auto_redirect_to_identity as false and app_launcher_visible as true', () => {
		const stored = storedApp(appBody([HOST]));
		delete (/** @type {Partial<typeof stored>} */ (stored).auto_redirect_to_identity);
		delete (/** @type {Partial<typeof stored>} */ (stored).app_launcher_visible);
		expect(diff(stored, appBody([HOST])).out).toBe(
			'auto_redirect_to_identity, app_launcher_visible'
		);
	});

	it('compares policies by precedence, not by the order Cloudflare lists them in', () => {
		const want = {
			...appBody([HOST]),
			policies: [
				{ id: TOKEN_POLICY, precedence: 1 },
				{ id: POLICY, precedence: 2 }
			]
		};
		const stored = { ...storedApp(want), policies: [...want.policies].reverse() };
		expect(diff(stored, want).out).toBe('');
		const swapped = {
			...stored,
			policies: [
				{ id: TOKEN_POLICY, precedence: 2 },
				{ id: POLICY, precedence: 1 }
			]
		};
		expect(diff(swapped, want).out).toBe('policies');
	});

	it('finds a policy unchanged when only extra fields and the case of the email differ', () => {
		expect(diff(storedPolicy, policyBody).out).toBe('');
	});

	it('takes a missing exclude or require list as empty', () => {
		const stored = { ...storedPolicy };
		delete (/** @type {Partial<typeof stored>} */ (stored).exclude);
		delete (/** @type {Partial<typeof stored>} */ (stored).require);
		expect(diff(stored, policyBody).out).toBe('');
	});

	it('names the policy settings that differ and never prints the email', () => {
		const stored = {
			...storedPolicy,
			include: [{ email: { email: 'someone-else@example.com' } }],
			exclude: [{ email: { email: EMAIL } }],
			session_duration: '1h'
		};
		const { out, all } = diff(stored, policyBody);
		expect(out).toBe('include, exclude, session_duration');
		expect(all.toLowerCase()).not.toContain('example.com');
	});

	it('ignores a setting the workflow does not set, such as a Service Auth policy session', () => {
		const want = {
			name: 'Fictional service token',
			decision: 'non_identity',
			include: [{ service_token: { token_id: '66666666-6666-4666-8666-666666666666' } }],
			exclude: [],
			require: []
		};
		const stored = { ...want, id: TOKEN_POLICY, session_duration: '24h', reusable: true };
		expect(diff(stored, want).out).toBe('');
		expect(diff({ ...stored, decision: 'allow' }, want).out).toBe('decision');
	});

	it('names destinations when a stored destination of the main application has an override', () => {
		const want = appBody([HOST]);
		const stored = {
			...storedApp(want),
			destinations: [
				{ type: 'public', uri: HOST, overrides: [{ behavior: 'public', path_pattern: '/_app/*' }] }
			]
		};
		expect(diff(stored, want).out).toBe('destinations');
	});

	it('names destinations when a stored destination of the export application has an override', () => {
		const path = `${HOST}/api/*/export`;
		const want = {
			...appBody([path]),
			destinations: [
				{ type: 'public', uri: path },
				{ type: 'public', uri: `${path}/*` }
			]
		};
		const stored = {
			...storedApp(want),
			destinations: [
				{ type: 'public', uri: path },
				{ type: 'public', uri: `${path}/*`, overrides: [{ behavior: 'public', path_pattern: '*' }] }
			]
		};
		expect(diff(stored, want).out).toBe('destinations');
	});

	it('takes a missing or empty overrides list as no override', () => {
		const want = appBody([HOST]);
		const stored = {
			...storedApp(want),
			destinations: [{ type: 'public', uri: HOST, overrides: [] }]
		};
		expect(diff(stored, want).out).toBe('');
	});
});
