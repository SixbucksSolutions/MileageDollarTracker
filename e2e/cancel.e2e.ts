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
//   person away from the page they have gone on to, and that no second write follows.
import { expect, test, type Page, type Request } from '@playwright/test';

const FLIGHT_ID = '00000000-0000-4000-8000-000000009990';
const ACTIVITY_ID = '00000000-0000-4000-8000-000000009890';

const FORMS = [
	{ name: 'flight edit', path: `/flights/${FLIGHT_ID}`, list: '/flights' },
	{ name: 'flight add', path: '/flights/new', list: '/flights' },
	{ name: 'activity edit', path: `/activity/${ACTIVITY_ID}`, list: '/activity' },
	{ name: 'activity add', path: '/activity/new', list: '/activity' }
];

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

/** Types into the form's first text field, so that the form is edited. */
async function edit(page: Page): Promise<void> {
	const field = page.locator('form input[type="text"]:not([disabled])').first();
	await field.fill('Z');
}

// `npm run dev` builds a page's modules on its first visit, so each form is visited once first.
test.beforeAll(async ({ browser }) => {
	const page = await browser.newPage();
	for (const form of FORMS) {
		await page.goto(form.path);
		await page.locator('form').waitFor({ timeout: 60_000 });
	}
	await page.close();
});

for (const form of FORMS) {
	test(`Cancel on the ${form.name} form leaves an edited form with no write`, async ({ page }) => {
		const writes = watchWrites(page);
		await page.goto(form.path);
		await expect(page.getByRole('button', { name: /Add|Save/ })).toBeEnabled();
		await edit(page);
		const cancel = page.getByRole('link', { name: 'Cancel', exact: true });
		await expect(cancel).toHaveAttribute('href', form.list);
		await cancel.click();
		await expect(page).toHaveURL(new RegExp(`${form.list}$`));
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
		// A write that was going to follow the click would have been sent by now.
		await page.waitForTimeout(1000);
		expect(writes.map((request) => `${request.method()} ${request.url()}`)).toEqual([]);
	});
}

for (const form of FORMS.filter((entry) => entry.name.endsWith('edit'))) {
	test(`Cancel stays usable while the ${form.name} save is in flight, and leaving shows no error`, async ({
		page
	}) => {
		const sent: string[] = [];
		const release: Array<() => void> = [];
		await page.route('**/api/**', async (route) => {
			if (!WRITES.has(route.request().method())) return route.continue();
			sent.push(route.request().method());
			// Held until the test lets it go, and then it fails, so that nothing is written.
			await new Promise<void>((resolve) => release.push(resolve));
			await route.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
		});
		await page.goto(form.path);
		await expect(page.getByRole('button', { name: 'Save changes' })).toBeEnabled();
		await page.getByRole('button', { name: 'Save changes' }).click();
		await expect(page.getByRole('button', { name: 'Saving…' })).toBeDisabled();
		expect(sent).toHaveLength(1);
		const cancel = page.getByRole('link', { name: 'Cancel', exact: true });
		await expect(cancel).toBeVisible();
		await cancel.click();
		await expect(page).toHaveURL(new RegExp(`${form.list}$`));
		release.forEach((go) => go());
		await page.waitForTimeout(1000);
		await expect(page.getByRole('alert')).toHaveCount(0);
		expect(sent).toHaveLength(1);
	});

	test(`A ${form.name} save that succeeds after Cancel does not pull the person back to the list`, async ({
		page
	}) => {
		const release: Array<() => void> = [];
		await page.route('**/api/**', async (route) => {
			if (!WRITES.has(route.request().method())) return route.continue();
			await new Promise<void>((resolve) => release.push(resolve));
			// An answer that says the write was made, without making it.
			await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
		});
		await page.goto(form.path);
		await expect(page.getByRole('button', { name: 'Save changes' })).toBeEnabled();
		await page.getByRole('button', { name: 'Save changes' }).click();
		await expect(page.getByRole('button', { name: 'Saving…' })).toBeDisabled();
		await page.getByRole('link', { name: 'Cancel', exact: true }).click();
		await expect(page).toHaveURL(new RegExp(`${form.list}$`));
		// The person goes on to another page before the save is answered.
		// It goes by the page's own link, so that the app stays loaded and the abandoned save can
		// still answer.
		await page.getByRole('link', { name: /^Add (a flight|PQP activity)$/ }).click();
		await expect(page).toHaveURL(new RegExp(`${form.list}/new$`));
		release.forEach((go) => go());
		await page.waitForTimeout(1000);
		await expect(page).toHaveURL(new RegExp(`${form.list}/new$`));
	});
}
