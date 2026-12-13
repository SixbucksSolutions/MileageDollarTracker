// The hostnames the app is served on, for the scripts that send requests to it.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// The custom domain is set only in custom-domain.json, at the root of the repository, which
// .github/workflows/provision.yml reads with jq and the scripts read through this module. It is not
// a secret. It MUST NOT be written anywhere else in code or configuration, so that a change of
// domain is a change of that one file. The workers.dev hostname is not set anywhere: it is built
// from the Worker's name and the account's workers.dev subdomain, which the API gives.
//
// A script that sends the export's service token MUST send it only to a hostname that isAppHost
// accepts, so that the token never leaves the app's own hostnames.
import file from '../custom-domain.json' with { type: 'json' };

/** A DNS hostname in lower case, with at least two labels and no trailing dot. */
const HOSTNAME_PATTERN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** A Worker's workers.dev hostname, `<worker name>.<subdomain>.workers.dev`. */
export const WORKERS_DEV_PATTERN = /^[a-z0-9][a-z0-9-]*\.[a-z0-9][a-z0-9-]*\.workers\.dev$/;

/**
 * Checks the parsed contents of custom-domain.json and returns its hostname, or throws.
 *
 * @param {unknown} parsed
 * @returns {string}
 */
export function customDomainOf(parsed) {
	const hostname =
		parsed !== null && typeof parsed === 'object' && 'hostname' in parsed
			? parsed.hostname
			: undefined;
	if (typeof hostname !== 'string' || !HOSTNAME_PATTERN.test(hostname)) {
		throw new Error('custom-domain.json has no "hostname" that is a lower-case DNS hostname.');
	}
	if (hostname === 'workers.dev' || hostname.endsWith('.workers.dev')) {
		throw new Error(
			'custom-domain.json names a workers.dev hostname, which is not a custom domain.'
		);
	}
	return hostname;
}

/** The app's custom domain, from custom-domain.json. */
export const CUSTOM_DOMAIN = customDomainOf(file);

/**
 * Whether the hostname is one the app is served on: the custom domain, or a workers.dev hostname.
 *
 * @param {string} host
 */
export function isAppHost(host) {
	return host === CUSTOM_DOMAIN || WORKERS_DEV_PATTERN.test(host);
}
