import { bindings, defineConfig, triggers } from 'cf/config';
// The app's custom domain is set only in custom-domain.json (card #91), which provision.yml and the
// scripts read too. It is not a secret.
import customDomain from './custom-domain.json' with { type: 'json' };

export default defineConfig({
	worker: {
		name: 'mileage-dollar-tracker',
		compatibilityDate: '2026-12-09',
		// The custom domain, as a Workers Custom Domain rather than a route: cf deploy attaches it to
		// the Worker and Cloudflare makes its DNS record and certificate. custom-domain.json's
		// "attached" decides it, so that Provision knows to require the domain attached. Access MUST
		// cover it before a deploy attaches it, and deploy.yml checks that the main Access
		// application does.
		domains: customDomain.attached === true ? [customDomain.hostname] : [],
		// The workers.dev route is off (card #94): the app is served on the custom domain alone. cf
		// deploy sends both settings to the Worker's subdomain endpoint on every deploy, so a route
		// turned on by hand goes off again, and deploy.yml requires both off afterwards. Preview URLs
		// MUST stay off, because Access does not cover them.
		workersDev: false,
		previewUrls: false,
		// The daily backup (src/lib/server/backup.ts): 9:17am UTC, which is night in every US time zone
		// and off the hour, when cron triggers are busiest.
		triggers: [triggers.scheduled({ schedule: '17 9 * * *' })],
		env: {
			// The remote D1 database that provision.yml created. This is the only place its id is set:
			// scripts/db-migrate.js reads it from here. It is not a secret.
			DB: bindings.d1({
				name: 'mileage-dollar-tracker',
				id: 'c13174e3-c13d-4e6a-9242-618a40421dbb'
			}),
			// The Cloudflare Access team domain whose keys sign the Cf-Access-Jwt-Assertion token.
			ACCESS_TEAM_DOMAIN: bindings.text('snowy-queen-54cf.cloudflareaccess.com'),
			// The Access application's AUD tag, from provision.yml. It is not a secret. The Worker
			// accepts only tokens issued for this application, and refuses every request if it is empty.
			ACCESS_AUD: bindings.text('2c9147151c61070eb75ab9f30f4320a04545830b33fd67b8c98c06ecb2cde36c'),
			// The private R2 bucket the daily backup writes to. deploy.yml creates it when it is
			// missing and fails unless it has no r2.dev URL and no custom domain. It MUST NOT be made
			// public, and no route serves an object from it.
			BACKUPS: bindings.r2({ name: 'mileage-dollar-tracker-backups' }),
			// The export's Access application's AUD tag, from provision.yml. It is not a secret. The
			// Worker accepts a token for this application only on the export's paths, and accepts none
			// if it is empty or malformed, without affecting the application above.
			ACCESS_EXPORT_AUD: bindings.text(
				'535e79157015923240a390ab672b65d1f3dacfcc5865098396232d40ed5f10e0'
			),
			// The Client ID of the export's Access service token. It is a Worker secret, not a value
			// in this file: deploy.yml uploads it from the production environment's secret of the same
			// name. With no value, as in CI and local builds, the Worker admits no service token.
			ACCESS_EXPORT_CLIENT_ID: bindings.secret()
		}
	}
});
