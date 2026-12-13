// Tests scripts/app-hosts.js, the one reader of custom-domain.json for the scripts, and that the
// custom domain is set nowhere else in code or configuration.
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import file from '../custom-domain.json' with { type: 'json' };
import {
	CUSTOM_DOMAIN,
	CUSTOM_DOMAIN_ATTACHED,
	WORKER_NAME,
	customDomainOf,
	isAppHost,
	workersDevHost
} from './app-hosts.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SUBDOMAIN = 'example-subdomain';

describe('customDomainOf', () => {
	it('returns a lower-case hostname, not attached unless it says so', () => {
		expect(customDomainOf({ hostname: 'app.example.com' })).toEqual({
			hostname: 'app.example.com',
			attached: false
		});
		expect(customDomainOf({ hostname: 'app.example.com', attached: true })).toEqual({
			hostname: 'app.example.com',
			attached: true
		});
	});

	it.each([
		['no object', null],
		['a list', ['app.example.com']],
		['no hostname', {}],
		['a number', { hostname: 7 }],
		['an empty string', { hostname: '' }],
		['capitals', { hostname: 'App.example.com' }],
		['one label', { hostname: 'localhost' }],
		['a trailing dot', { hostname: 'app.example.com.' }],
		['a scheme', { hostname: 'https://app.example.com' }],
		['a path', { hostname: 'app.example.com/api' }],
		['a port', { hostname: 'app.example.com:443' }],
		['a wildcard', { hostname: '*.example.com' }],
		['a space', { hostname: 'app.example.com ' }],
		['an attached that is a string', { hostname: 'app.example.com', attached: 'true' }],
		['another key', { hostname: 'app.example.com', other: 1 }]
	])('refuses %s', (_label, parsed) => {
		expect(() => customDomainOf(parsed)).toThrow(/custom-domain\.json/);
	});

	it('refuses a workers.dev hostname, which is not a custom domain', () => {
		expect(() => customDomainOf({ hostname: 'worker.example-subdomain.workers.dev' })).toThrow(
			/workers\.dev/
		);
	});
});

describe('custom-domain.json', () => {
	it('gives the hostname and whether it is attached', () => {
		expect(CUSTOM_DOMAIN).toBe(file.hostname);
		expect(CUSTOM_DOMAIN_ATTACHED).toBe(file.attached);
		expect(CUSTOM_DOMAIN.endsWith('.workers.dev')).toBe(false);
	});

	it('matches what cloudflare.config.ts attaches', async () => {
		const { default: config } = await import('../cloudflare.config.ts');
		expect(config.worker.domains).toEqual(CUSTOM_DOMAIN_ATTACHED ? [CUSTOM_DOMAIN] : []);
		expect(config.worker.workersDev).toBe(true);
	});
});

describe('WORKER_NAME', () => {
	it('is the name in cloudflare.config.ts and in provision.yml', async () => {
		const { default: config } = await import('../cloudflare.config.ts');
		expect(config.worker.name).toBe(WORKER_NAME);
		const provision = readFileSync(path.join(ROOT, '.github/workflows/provision.yml'), 'utf8');
		expect([...provision.matchAll(/^\s+WORKER_NAME: (\S+)$/gm)].map((m) => m[1])).toEqual([
			WORKER_NAME
		]);
	});
});

describe('isAppHost', () => {
	it("accepts the custom domain and this Worker's workers.dev hostname on the account", () => {
		expect(isAppHost(CUSTOM_DOMAIN, SUBDOMAIN)).toBe(true);
		expect(isAppHost(`${WORKER_NAME}.${SUBDOMAIN}.workers.dev`, SUBDOMAIN)).toBe(true);
		expect(workersDevHost(SUBDOMAIN)).toBe(`${WORKER_NAME}.${SUBDOMAIN}.workers.dev`);
	});

	it.each([
		["another account with this Worker's name", `${WORKER_NAME}.another-account.workers.dev`],
		['another Worker on this account', `another-worker.${SUBDOMAIN}.workers.dev`],
		["a name that only starts with the Worker's", `${WORKER_NAME}-x.${SUBDOMAIN}.workers.dev`],
		["the account's subdomain alone", `${SUBDOMAIN}.workers.dev`],
		['an extra label', `x.${WORKER_NAME}.${SUBDOMAIN}.workers.dev`],
		['another domain', 'example.com'],
		['a subdomain of the custom domain', `evil.${CUSTOM_DOMAIN}`],
		["a domain under the custom domain's name", `${CUSTOM_DOMAIN}.example.com`],
		['the custom domain in capitals', CUSTOM_DOMAIN.toUpperCase()],
		['workers.dev', 'workers.dev'],
		['nothing', '']
	])('refuses %s', (_label, host) => {
		expect(isAppHost(host, SUBDOMAIN)).toBe(false);
	});

	it.each(['', 'Example', 'a.b', 'a/b'])(
		'refuses every workers.dev hostname when the subdomain is %j',
		(subdomain) => {
			expect(workersDevHost(subdomain)).toBe(null);
			expect(isAppHost(`${WORKER_NAME}.${subdomain}.workers.dev`, subdomain)).toBe(false);
			expect(isAppHost(CUSTOM_DOMAIN, subdomain)).toBe(true);
		}
	);
});

describe('the scripts that send requests to the app', () => {
	/**
	 * Runs a script with fictional credentials and returns what it did.
	 *
	 * @param {string} script
	 * @param {string[]} args
	 */
	const run = (script, args) =>
		spawnSync(process.execPath, [path.join(ROOT, 'scripts', script), ...args], {
			encoding: 'utf8',
			timeout: 30_000,
			env: {
				...process.env,
				ACCESS_EXPORT_CLIENT_ID: 'fictional-id.access',
				ACCESS_EXPORT_CLIENT_SECRET: 'fictional-secret'
			}
		});
	const AUDS = ['example-team.cloudflareaccess.com', 'a'.repeat(64), 'b'.repeat(64)];
	const OWN = `${WORKER_NAME}.${SUBDOMAIN}.workers.dev`;
	const OTHER_ACCOUNT = `${WORKER_NAME}.another-account.workers.dev`;
	const OTHER_WORKER = `another-worker.${SUBDOMAIN}.workers.dev`;

	it.each([
		['check-export-access.js', ['example.com', SUBDOMAIN, ...AUDS]],
		['check-export-access.js', [`evil.${CUSTOM_DOMAIN}`, SUBDOMAIN, ...AUDS]],
		['check-export-access.js', [OTHER_ACCOUNT, SUBDOMAIN, ...AUDS]],
		['check-export-access.js', [OTHER_WORKER, SUBDOMAIN, ...AUDS]],
		['check-export-access.js', [OWN, ...AUDS]],
		['check-deploy-access.js', ['example.com', SUBDOMAIN]],
		['check-deploy-access.js', [OTHER_ACCOUNT, SUBDOMAIN]],
		['check-deploy-access.js', [OTHER_WORKER, SUBDOMAIN]],
		['check-deploy-access.js', [OWN]],
		['check-deploy-access.js', [SUBDOMAIN]],
		['check-export.js', ['example.com']],
		['check-export.js', [OWN]],
		['check-export.js', [OTHER_ACCOUNT]],
		['check-export.js', [SUBDOMAIN]]
	])('%s refuses %j before it sends anything', (script, args) => {
		const result = run(script, args);
		expect(result.status).toBe(1);
		expect(result.stderr).toMatch(/^Usage: /m);
		expect(result.stdout).toBe('');
		expect(result.stdout + result.stderr).not.toContain('fictional-secret');
	});
});

/**
 * Every file under the directory, skipping generated and installed ones.
 *
 * @param {string} dir
 * @returns {string[]}
 */
function filesUnder(dir) {
	return readdirSync(dir).flatMap((name) => {
		const full = path.join(dir, name);
		return statSync(full).isDirectory() ? filesUnder(full) : [full];
	});
}

describe('the custom domain', () => {
	it('is set only in custom-domain.json among code and configuration', () => {
		const roots = ['.github', 'scripts', 'src', 'e2e', 'migrations', 'static'].map((dir) =>
			path.join(ROOT, dir)
		);
		const rootFiles = readdirSync(ROOT)
			.filter((name) => /\.(c|m)?(js|ts|json)$/.test(name))
			.filter((name) => name !== 'custom-domain.json' && name !== 'package-lock.json')
			.map((name) => path.join(ROOT, name));
		const files = [...roots.flatMap(filesUnder), ...rootFiles].filter(
			(file) => !file.endsWith('.md')
		);
		/** @param {string[]} list */
		const naming = (list) =>
			list
				.filter((file) => readFileSync(file, 'utf8').includes(CUSTOM_DOMAIN))
				.map((file) => path.relative(ROOT, file));
		// The check is only worth something if it reads the files that would name the domain, and
		// if the same filter finds the domain in the one file that sets it.
		expect(files).toContain(path.join(ROOT, '.github/workflows/provision.yml'));
		expect(files).toContain(path.join(ROOT, 'cloudflare.config.ts'));
		expect(naming([...files, path.join(ROOT, 'custom-domain.json')])).toEqual([
			'custom-domain.json'
		]);
		expect(naming(files)).toEqual([]);
	});
});
