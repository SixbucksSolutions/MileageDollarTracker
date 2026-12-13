// The hostname the app is served on, for the scripts that send requests to it.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// The custom domain is set only in custom-domain.json, at the root of the repository, which
// .github/workflows/provision.yml and deploy.yml read with jq, and cloudflare.config.ts and the
// scripts read as JSON. It is not a secret. It MUST NOT be written anywhere else in code or
// configuration, so that a change of domain is a change of that one file. The file's "attached"
// says whether cloudflare.config.ts attaches the custom domain to the Worker.
//
// The custom domain is the app's only hostname: the Worker's workers.dev route is off (card #94).
// A script that sends a request to the app MUST send it only to a hostname that isAppHost accepts,
// so that the export's service token never leaves the app's own hostname. The one exception is
// scripts/check-workers-dev-off.js, which sends requests to the Worker's former workers.dev
// hostname to show that they no longer reach the Worker, and checks that hostname itself.
//
// WORKER_NAME is the Worker's name. scripts/app-hosts.spec.js requires it to match
// cloudflare.config.ts and provision.yml. This module does not read cloudflare.config.ts, because
// Provision runs the scripts without installing the packages that file imports.
import file from '../custom-domain.json' with { type: 'json' };

/** The Worker's name, as cloudflare.config.ts sets it. */
export const WORKER_NAME = 'mileage-dollar-tracker';

/** A DNS hostname in lower case, with at least two labels and no trailing dot. */
const HOSTNAME_PATTERN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/**
 * Checks the parsed contents of custom-domain.json and returns its hostname and whether
 * cloudflare.config.ts attaches it, or throws.
 *
 * @param {unknown} parsed
 * @returns {{ hostname: string, attached: boolean }}
 */
export function customDomainOf(parsed) {
	if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
		throw new Error('custom-domain.json is not a JSON object.');
	}
	const hostname = 'hostname' in parsed ? parsed.hostname : undefined;
	if (typeof hostname !== 'string' || !HOSTNAME_PATTERN.test(hostname)) {
		throw new Error('custom-domain.json has no "hostname" that is a lower-case DNS hostname.');
	}
	if (hostname === 'workers.dev' || hostname.endsWith('.workers.dev')) {
		throw new Error(
			'custom-domain.json names a workers.dev hostname, which is not a custom domain.'
		);
	}
	const attached = 'attached' in parsed ? parsed.attached : false;
	if (typeof attached !== 'boolean') {
		throw new Error('custom-domain.json has an "attached" that is not true or false.');
	}
	const extra = Object.keys(parsed).filter((key) => key !== 'hostname' && key !== 'attached');
	if (extra.length > 0) {
		throw new Error('custom-domain.json has a key other than "hostname" and "attached".');
	}
	return { hostname, attached };
}

const parsed = customDomainOf(file);

/** The app's custom domain, from custom-domain.json. */
export const CUSTOM_DOMAIN = parsed.hostname;

/** Whether cloudflare.config.ts attaches the custom domain to the Worker. */
export const CUSTOM_DOMAIN_ATTACHED = parsed.attached;

/**
 * Whether the hostname is the one the app is served on, the custom domain.
 *
 * @param {string} host
 */
export function isAppHost(host) {
	return host === CUSTOM_DOMAIN;
}
