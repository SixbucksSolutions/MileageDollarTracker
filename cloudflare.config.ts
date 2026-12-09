import { bindings, defineConfig } from 'cf/config';

export default defineConfig({
	worker: {
		name: 'mileage-dollar-tracker',
		compatibilityDate: '2026-12-09',
		workersDev: true,
		previewUrls: false,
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
			ACCESS_AUD: bindings.text('2c9147151c61070eb75ab9f30f4320a04545830b33fd67b8c98c06ecb2cde36c')
		}
	}
});
