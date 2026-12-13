// Tests scripts/app-hosts.js, the one reader of custom-domain.json for the scripts, and that the
// custom domain is set nowhere else in code or configuration.
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import file from '../custom-domain.json' with { type: 'json' };
import { CUSTOM_DOMAIN, WORKERS_DEV_PATTERN, customDomainOf, isAppHost } from './app-hosts.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

describe('customDomainOf', () => {
	it('returns a lower-case hostname', () => {
		expect(customDomainOf({ hostname: 'app.example.com' })).toBe('app.example.com');
	});

	it.each([
		['no object', null],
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
		['a space', { hostname: 'app.example.com ' }]
	])('refuses %s', (_label, parsed) => {
		expect(() => customDomainOf(parsed)).toThrow(/custom-domain\.json/);
	});

	it('refuses a workers.dev hostname, which is not a custom domain', () => {
		expect(() => customDomainOf({ hostname: 'worker.example-subdomain.workers.dev' })).toThrow(
			/workers\.dev/
		);
	});
});

describe('CUSTOM_DOMAIN', () => {
	it('is the hostname in custom-domain.json', () => {
		expect(CUSTOM_DOMAIN).toBe(file.hostname);
		expect(Object.keys(file)).toEqual(['hostname']);
	});

	it('is not a workers.dev hostname', () => {
		expect(WORKERS_DEV_PATTERN.test(CUSTOM_DOMAIN)).toBe(false);
	});
});

describe('isAppHost', () => {
	it('accepts the custom domain and a workers.dev hostname', () => {
		expect(isAppHost(CUSTOM_DOMAIN)).toBe(true);
		expect(isAppHost('worker.example-subdomain.workers.dev')).toBe(true);
	});

	it.each([
		'example.com',
		`evil.${CUSTOM_DOMAIN}`,
		`${CUSTOM_DOMAIN}.example.com`,
		CUSTOM_DOMAIN.toUpperCase(),
		'workers.dev',
		'example-subdomain.workers.dev',
		'a.b.example-subdomain.workers.dev',
		''
	])('refuses %s', (host) => {
		expect(isAppHost(host)).toBe(false);
	});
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

	it.each([
		['check-export-access.js', ['example.com', ...AUDS]],
		['check-export-access.js', [`evil.${CUSTOM_DOMAIN}`, ...AUDS]],
		['check-deploy-access.js', ['example.com']],
		['check-deploy-access.js', ['another-worker.example-subdomain.workers.dev']],
		['check-deploy-access.js', ['example-subdomain']],
		['check-export.js', ['example.com']],
		['check-export.js', ['another-worker.example-subdomain.workers.dev']],
		['check-export.js', ['example-subdomain']]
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
		// The check is only worth something if it reads the files that would name the domain, and
		// if its test finds the domain where it is set.
		expect(readFileSync(path.join(ROOT, 'custom-domain.json'), 'utf8')).toContain(CUSTOM_DOMAIN);
		expect(files).toContain(path.join(ROOT, '.github/workflows/provision.yml'));
		expect(files).toContain(path.join(ROOT, 'cloudflare.config.ts'));
		const naming = files.filter((file) => readFileSync(file, 'utf8').includes(CUSTOM_DOMAIN));
		expect(naming.map((file) => path.relative(ROOT, file))).toEqual([]);
	});
});
