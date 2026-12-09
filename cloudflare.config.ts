import { defineConfig } from 'cf/config';

export default defineConfig({
	worker: {
		name: 'mileage-dollar-tracker',
		compatibilityDate: '2026-12-09',
		workersDev: true,
		previewUrls: false
	}
});
