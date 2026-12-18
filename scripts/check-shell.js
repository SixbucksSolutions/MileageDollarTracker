// Fails when a page's raw HTML carries data, or is not the app's page (card #105).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Usage: node scripts/check-shell.js
//
// It starts Vite's dev server on a free port, which needs no Access token, fetches each page's HTML
// with no JavaScript, and judges it with scripts/shell-verdict.js: 200, both page marks, and none
// of the values only `e2e/seed.sql` produces. With server-side rendering off, the HTML is the shell
// alone, so such a value in it is data in the shell. It MUST run with the local database migrated
// and seeded (`npm run db:migrate:local`, then `npm run e2e:seed` and `npm run e2e:seed-tickets`), because a check run against an
// empty database finds nothing, and so proves nothing. It fails when it cannot find a seeded flight,
// activity row and ticket through the API, which proves that the seed is in the database the app reads.
//
// The pages and the edit pages' ids, which are the seed's own, come from scripts/page-paths.js. It
// prints each page's path, status and verdict, and a reason names no value from a page.
import { createServer } from 'vite';
import { API_VERSION } from '../src/lib/api.ts';
import { judgeShell } from './shell-verdict.js';
import { ACTIVITY_ID, FLIGHT_ID, PATHS, TICKET_ID, seededAddress } from './page-paths.js';

const API = `/api/${API_VERSION}`;

const server = await createServer({ server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
let failed = false;
try {
	await server.listen();
	const address = server.httpServer?.address();
	if (address === null || address === undefined || typeof address === 'string') {
		throw new Error('The dev server did not report a port.');
	}
	const origin = `http://127.0.0.1:${address.port}`;

	// The seed MUST be in the database the app reads, or the pages would pass for want of data.
	for (const path of [
		`${API}/flights/${FLIGHT_ID}`,
		`${API}/pqp-activity/${ACTIVITY_ID}`,
		`${API}/tickets/${TICKET_ID}`
	]) {
		const response = await fetch(`${origin}${path}`, { headers: { accept: 'application/json' } });
		await response.arrayBuffer();
		if (response.status !== 200) {
			failed = true;
			console.error(
				`The API answered ${response.status} for a seeded row, so the seed is not in the database that the app reads: run npm run db:migrate:local, npm run e2e:seed and npm run e2e:seed-tickets.`
			);
		}
	}

	// `/years` is fetched at the seeded year, as the other checks open it (scripts/page-paths.js).
	for (const path of PATHS.map((each) => seededAddress(each))) {
		const response = await fetch(`${origin}${path}`, {
			headers: { accept: 'text/html' },
			redirect: 'manual'
		});
		const body = await response.text();
		const { ok, reasons } = judgeShell({ path, status: response.status, body });
		if (!ok) failed = true;
		for (const reason of reasons) console.error(reason);
	}
} catch (error) {
	failed = true;
	console.error('The shell check could not run:', error);
} finally {
	await server.close();
}

if (failed) process.exit(1);
console.log(`Checked ${PATHS.length} pages; each is the shell alone, with no seeded value.`);
