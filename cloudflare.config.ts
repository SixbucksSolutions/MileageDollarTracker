import { bindings, defineConfig } from 'cf/config';

export default defineConfig({
	worker: {
		name: 'mileage-dollar-tracker',
		compatibilityDate: '2026-12-09',
		workersDev: true,
		previewUrls: false,
		env: {
			// The all-zero id is a placeholder for local development. Story E0.01-T02-S08 replaces it with the
			// real id, and this is the only place to change: scripts/db-migrate-local.js reads it from here.
			DB: bindings.d1({
				name: 'mileage-dollar-tracker',
				id: '00000000-0000-4000-8000-000000000000'
			})
		}
	}
});
