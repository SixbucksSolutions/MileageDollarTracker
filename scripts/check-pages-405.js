// Fails unless every page answers a POST with 405, which proves the pages have no form actions.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// The pages write through the JSON API, so a page MUST NOT export `actions`. SvelteKit answers a
// POST to a page that has none with 405, and this script checks that on the running app: it starts
// Vite's dev server on a free port, POSTs to each page with a matching `Origin`, and requires 405
// from every one. A unit test can only check that a module exports no `actions`, and this checks
// what SvelteKit does with the module.
//
// It also fetches the two icons browsers request by themselves, /favicon.ico and
// /apple-touch-icon.png, and requires 200, an image content type and the file's own first four
// bytes (an ICO header, a PNG signature), so that a 404 or an HTML page in their place fails.
//
// It needs no Access token, because the dev server skips the token check, and SvelteKit decides a
// 405 before it runs a page's `load`. No page has a server load, and the root layout's universal
// `load` reads the status read in the browser, so the server reads no database for a POST and the
// local database need not be migrated. The paths below use made-up flight, PQP activity and ticket ids.
import { createServer } from 'vite';

const FLIGHT_ID = '3f2b8c1e-9d4a-4e7b-8a6c-0b1d2e3f4a5b';
const ACTIVITY_ID = '7c0d1e2f-3a4b-4c5d-9e6f-1a2b3c4d5e6f';
const TICKET_ID = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

// Every address a form action once answered, the two named actions that were removed, the import
// page, the PQP activity pages, which never had an action, the ticket pages, which never had one
// either, the read-only years and pace pages, and the export page, which only links to the export's
// files.
const PATHS = [
	'/flights',
	'/flights/new',
	'/flights/import',
	`/flights/${FLIGHT_ID}`,
	'/flights?/update',
	'/flights/new?/update',
	`/flights/${FLIGHT_ID}?/update`,
	`/flights/${FLIGHT_ID}?/delete`,
	'/flights?/delete',
	'/flights/new?/delete',
	'/activity',
	'/activity/new',
	`/activity/${ACTIVITY_ID}`,
	'/activity?/update',
	'/activity/new?/update',
	`/activity/${ACTIVITY_ID}?/update`,
	`/activity/${ACTIVITY_ID}?/delete`,
	'/activity?/delete',
	'/activity/new?/delete',
	'/tickets/new',
	`/tickets/${TICKET_ID}`,
	'/tickets/new?/update',
	`/tickets/${TICKET_ID}?/update`,
	`/tickets/${TICKET_ID}?/delete`,
	'/years',
	'/years?/update',
	'/years/2099',
	'/years/2099?/update',
	'/pace',
	'/pace?/update',
	'/export',
	'/export?/update'
];

// The icons that browsers fetch from these paths on their own, with their content types.
/** @type {[string, string, number[]][]} */
const ICONS = [
	['/favicon.ico', 'image/', [0x00, 0x00, 0x01, 0x00]],
	['/apple-touch-icon.png', 'image/png', [0x89, 0x50, 0x4e, 0x47]]
];

const server = await createServer({ server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
let failed = false;
try {
	await server.listen();
	const address = server.httpServer?.address();
	if (address === null || address === undefined || typeof address === 'string') {
		throw new Error('The dev server did not report a port.');
	}
	const origin = `http://127.0.0.1:${address.port}`;
	for (const path of PATHS) {
		const response = await fetch(`${origin}${path}`, {
			method: 'POST',
			headers: {
				accept: 'text/html',
				origin,
				'content-type': 'application/x-www-form-urlencoded'
			},
			body: 'confirm=yes',
			redirect: 'manual'
		});
		await response.arrayBuffer();
		if (response.status !== 405) {
			failed = true;
			console.error(`POST ${path} answered ${response.status}, not 405.`);
		}
	}
	// The icons browsers fetch by themselves MUST answer 200, not 404. They are static files with
	// no personal data, served before the Worker's Access check.
	for (const [path, type, magic] of ICONS) {
		const response = await fetch(`${origin}${path}`);
		const body = new Uint8Array(await response.arrayBuffer());
		const contentType = response.headers.get('content-type') ?? '';
		if (
			response.status !== 200 ||
			!contentType.startsWith(type) ||
			!magic.every((byte, i) => body[i] === byte)
		) {
			failed = true;
			console.error(
				`GET ${path} answered ${response.status}, ${contentType}, ${body.length} bytes; 200 and ${type} with the right first bytes wanted.`
			);
		}
	}
} catch (error) {
	failed = true;
	console.error('The 405 check could not run:', error);
} finally {
	await server.close();
}

if (failed) process.exit(1);
console.log(
	`Checked ${PATHS.length} POSTs to the pages; every one answered 405, and ${ICONS.length} icons answered 200.`
);
