// Checks in WebKit that Cancel on the flight and activity forms leaves without writing (card #132).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - It runs under the phone guard's configuration, `playwright.config.ts`, against `npm run dev`,
//   with the local database migrated and seeded, and reads no secret. It uses the add and edit
//   pages of both forms, and the seed's own ids for the edit pages.
// - A click on Cancel on an edited form MUST send no `POST`, `PUT`, `PATCH` or `DELETE` to `/api/`,
//   and MUST land on the form's list.
// - Cancel MUST stay usable while a save is in flight. The save is held back and answered by the
//   test, so no write reaches the database. Leaving does not cancel a request already sent, so the
//   test requires that the request was sent before the click, and then requires that the list
//   shows no error when the abandoned save fails, that a save that succeeds later does not take the
//   person away from the page they have gone on to, that it does not reset what the person has
//   typed on that page, that the list shows the save once it lands, and that no second write
//   follows.
// - Every edit MUST be one that would save: a valid change on an edit page and a complete valid
//   form on an add page, so that a Cancel that submitted would send a write, and the no-write
//   tests would see it.
import { EDITABLE_FIELDS } from '../src/lib/flight-format.ts';
import { PQP_ACTIVITY_EDITABLE_FIELDS } from '../src/lib/pqp-activity-json.ts';
import { flightPath, pqpActivityItemPath } from '../src/lib/api.ts';
import { expect, test, type Page, type Request } from '@playwright/test';

// The pages are for a computer, and show a phone only a line that says so (card #190), so the tests
// run at a computer's width.
test.use({ viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false });

const FLIGHT_ID = '00000000-0000-4000-8000-000000009990';
const ACTIVITY_ID = '00000000-0000-4000-8000-000000009890';

interface Form {
	name: string;
	path: string;
	list: string;
	/** The page's own link to its add page, which the person goes on to. */
	addLink: RegExp;
	/** Makes an edit that the form accepts, and returns the text that the list then shows. */
	edit: (page: Page, token: string) => Promise<string>;
	/** What the person types on the add page, as label and value, with fictional values. */
	typed: Array<[string, string]>;
	isEdit: boolean;
}

/** A complete valid flight, far in the future, between two airports. */
async function fillFlight(page: Page): Promise<void> {
	await page.getByLabel('Departure date', { exact: true }).fill('2099-01-02');
	await page.getByLabel('Origin airport', { exact: true }).fill('SYD');
	await page.getByLabel('Destination airport', { exact: true }).fill('MEL');
	await page.getByLabel('Flight number', { exact: true }).fill('4321');
	await page.getByLabel('PQP earned', { exact: true }).fill('10');
}

async function fillActivity(page: Page): Promise<void> {
	await page.getByLabel('Activity date', { exact: true }).fill('2099-01-02');
	await page.getByLabel('Description', { exact: true }).fill('Fictional note');
	await page.getByLabel('PQP', { exact: true }).fill('25');
}

const FLIGHT_TYPED: Array<[string, string]> = [
	['Origin airport', 'SYD'],
	['Flight number', '4321']
];
const ACTIVITY_TYPED: Array<[string, string]> = [['Description', 'Fictional typed note']];

const FORMS: Form[] = [
	{
		name: 'flight edit',
		path: `/flights/${FLIGHT_ID}`,
		list: '/flights',
		addLink: /^Add a flight$/,
		isEdit: true,
		typed: FLIGHT_TYPED,
		edit: async (page, token) => {
			// A number of the seed's own range that the seeded row does not have. Another row has it,
			// so the list test reads this flight's own row and not the whole page.
			void token;
			await page.getByLabel('Flight number', { exact: true }).fill('9997');
			return '9997';
		}
	},
	{
		name: 'flight add',
		path: '/flights/new',
		list: '/flights',
		addLink: /^Add a flight$/,
		isEdit: false,
		typed: FLIGHT_TYPED,
		edit: async (page) => {
			await fillFlight(page);
			return '4321';
		}
	},
	{
		name: 'activity edit',
		path: `/activity/${ACTIVITY_ID}`,
		list: '/activity',
		addLink: /^Add PQP activity$/,
		isEdit: true,
		typed: ACTIVITY_TYPED,
		edit: async (page, token) => {
			const text = `Edited ${token}`;
			await page.getByLabel('Description', { exact: true }).fill(text);
			return text;
		}
	},
	{
		name: 'activity add',
		path: '/activity/new',
		list: '/activity',
		addLink: /^Add PQP activity$/,
		isEdit: false,
		typed: ACTIVITY_TYPED,
		edit: async (page) => {
			await fillActivity(page);
			return 'Fictional note';
		}
	}
];
const EDIT_FORMS = FORMS.filter((form) => form.isEdit);

const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Notes every request that writes to the API, from the moment it is called. */
function watchWrites(page: Page): Request[] {
	const writes: Request[] = [];
	page.on('request', (request) => {
		if (WRITES.has(request.method()) && new URL(request.url()).pathname.startsWith('/api/')) {
			writes.push(request);
		}
	});
	return writes;
}

const cancelLink = (page: Page) => page.getByRole('link', { name: 'Cancel', exact: true });
const submitButton = (page: Page) => page.getByRole('button', { name: /^(Add|Save)/ });

/** Holds each write until `release` is called, then answers it as `answer` says. */
async function holdWrites(
	page: Page,
	answer: (route: import('@playwright/test').Route) => Promise<void>
): Promise<{ sent: string[]; release: () => void }> {
	const sent: string[] = [];
	const waiting: Array<() => void> = [];
	await page.route('**/api/**', async (route) => {
		if (!WRITES.has(route.request().method())) return route.continue();
		sent.push(route.request().method());
		await new Promise<void>((resolve) => waiting.push(resolve));
		await answer(route);
	});
	return { sent, release: () => waiting.forEach((go) => go()) };
}

// The two seeded rows that the list tests really write, as they were before any test ran. They are
// put back in `afterAll`, through the same API, so that the seed reads as `e2e/seed.sql` says: the
// flight's number is one of 9990 to 9999 and the activity has its long description.
const SEEDED = [
	{ path: flightPath(FLIGHT_ID), fields: EDITABLE_FIELDS, row: {} },
	{
		path: pqpActivityItemPath(ACTIVITY_ID),
		fields: PQP_ACTIVITY_EDITABLE_FIELDS,
		row: {}
	}
] as Array<{ path: string; fields: readonly string[]; row: Record<string, unknown> }>;

// `npm run dev` builds a page's modules on its first visit, so each form is visited once first.
test.beforeAll(async ({ browser }) => {
	const page = await browser.newPage();
	for (const form of FORMS) {
		await page.goto(form.path);
		await page.locator('form').waitFor({ timeout: 60_000 });
	}
	// The rows are read here, before any test writes, from the page's own origin.
	for (const seeded of SEEDED) {
		const read = await page.evaluate<{ status: number; body: Record<string, unknown> }, string>(
			async (path) => {
				const response = await fetch(path, { headers: { accept: 'application/json' } });
				return { status: response.status, body: await response.json() };
			},
			seeded.path
		);
		expect(read.status).toBe(200);
		seeded.row = Object.fromEntries(seeded.fields.map((field) => [field, read.body[field]]));
	}
	await page.close();
});

// It runs whether the tests passed or not, and a failure to put one row back does not stop the
// other from being put back.
test.afterAll(async ({ browser }) => {
	const page = await browser.newPage();
	await page.goto('/pace');
	const failures: string[] = [];
	for (const seeded of SEEDED) {
		if (Object.keys(seeded.row).length === 0) continue;
		const status = await page.evaluate(
			async ([path, body]) => {
				const response = await fetch(path, {
					method: 'PUT',
					headers: { 'content-type': 'application/json', accept: 'application/json' },
					body
				});
				return response.status;
			},
			[seeded.path, JSON.stringify(seeded.row)]
		);
		if (status !== 200) failures.push(`${seeded.path}: ${status}`);
	}
	await page.close();
	expect(failures, 'The seeded rows were not put back').toEqual([]);
});

for (const form of FORMS) {
	test(`Cancel on the ${form.name} form leaves an edited form with no write`, async ({ page }) => {
		const writes = watchWrites(page);
		await page.goto(form.path);
		await expect(submitButton(page)).toBeEnabled();
		await form.edit(page, String(Date.now()));
		const cancel = cancelLink(page);
		await expect(cancel).toHaveAttribute('href', form.list);
		await cancel.click();
		await expect(page).toHaveURL(new RegExp(`${form.list}$`));
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
		// A write that was going to follow the click would have been sent by now.
		await page.waitForTimeout(1000);
		expect(writes.map((request) => `${request.method()} ${request.url()}`)).toEqual([]);
	});
}

for (const form of EDIT_FORMS) {
	test(`Cancel stays usable while the ${form.name} save is in flight, and leaving shows no error`, async ({
		page
	}) => {
		const held = await holdWrites(page, (route) =>
			route.fulfill({ status: 500, contentType: 'application/json', body: '{}' })
		);
		await page.goto(form.path);
		await expect(submitButton(page)).toBeEnabled();
		await submitButton(page).click();
		await expect(page.getByRole('button', { name: 'Saving…' })).toBeDisabled();
		expect(held.sent).toHaveLength(1);
		await expect(cancelLink(page)).toBeVisible();
		await cancelLink(page).click();
		await expect(page).toHaveURL(new RegExp(`${form.list}$`));
		held.release();
		await page.waitForTimeout(1000);
		await expect(page.getByRole('alert')).toHaveCount(0);
		expect(held.sent).toHaveLength(1);
	});

	test(`A ${form.name} save that succeeds after Cancel leaves what is typed on the next page`, async ({
		page
	}) => {
		const held = await holdWrites(page, (route) =>
			route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })
		);
		await page.goto(form.path);
		await expect(submitButton(page)).toBeEnabled();
		await submitButton(page).click();
		await expect(page.getByRole('button', { name: 'Saving…' })).toBeDisabled();
		await cancelLink(page).click();
		await expect(page).toHaveURL(new RegExp(`${form.list}$`));
		// It goes by the page's own link, so that the app stays loaded and the abandoned save can
		// still answer.
		await page.getByRole('link', { name: form.addLink }).click();
		await expect(page).toHaveURL(new RegExp(`${form.list}/new$`));
		await expect(submitButton(page)).toBeEnabled();
		for (const [label, value] of form.typed)
			await page.getByLabel(label, { exact: true }).fill(value);
		held.release();
		await page.waitForTimeout(1500);
		await expect(page).toHaveURL(new RegExp(`${form.list}/new$`));
		for (const [label, value] of form.typed)
			await expect(page.getByLabel(label, { exact: true })).toHaveValue(value);
	});

	test(`The list shows the ${form.name} save once it lands after Cancel`, async ({ page }) => {
		const held = await holdWrites(page, (route) => route.continue());
		await page.goto(form.path);
		await expect(submitButton(page)).toBeEnabled();
		const shown = await form.edit(page, String(Date.now()));
		await submitButton(page).click();
		await expect(page.getByRole('button', { name: 'Saving…' })).toBeDisabled();
		await cancelLink(page).click();
		await expect(page).toHaveURL(new RegExp(`${form.list}$`));
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
		held.release();
		// The save is really written here, to the local seed, and the list reads it again.
		// The text is read from this row only, because another row can have the same number.
		const row = page.locator('tr', { has: page.locator(`a[href$="${form.path}"]`) });
		await expect(row).toContainText(shown, { timeout: 10_000 });
	});
}
