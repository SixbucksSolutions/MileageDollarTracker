// Checks in WebKit the PQP activity form's Annual recurring checkbox, from the list to the request a
// save sends (card #153).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - It runs under the phone guard's configuration, `playwright.config.ts`, against `npm run dev`, and
//   reads no secret. Every request to the PQP activity resources is answered by the test, from one
//   fictional row far in the future, so nothing is read from the database or saved.
// - An edit that changes only the box MUST send the mark and leave every other field as it was.
// - The box is found by its label, so a checkbox with another name, or none, fails the test.
// - A press target MUST be as tall as a text field of the form, and a press anywhere on the label's
//   text MUST change the box.
import { expect, test, type Page } from '@playwright/test';
import { pqpActivityItemPath, pqpActivityPath } from '../src/lib/api.ts';

// The pages are for a computer, and show a phone only a line that says so (card #190), so the tests
// run at a computer's width.
test.use({ viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false });

/** How long a page's first visit may take while `npm run dev` builds it, in milliseconds. */
const FIRST_VISIT_MS = 60_000;

test.describe.configure({ timeout: 2 * FIRST_VISIT_MS });

const ID = '00000000-0000-4000-8000-000000009401';

/** The row's fields but the mark: a description with odd characters, and a PQP with a tenth. */
const FIELDS = {
	activityDate: '2199-03-04',
	description: `Fictional "starter" <b>&amp;</b> 'PQP'  – ½ é 漢字 % + ; #1`,
	pqp: -1234.5,
	pqf: 1
};

const HELP =
	'Comes once a year, such as starter PQP. It counts in full, and is left out of the monthly rate.';

interface Sent {
	method: string;
	path: string;
	body: unknown;
}

/**
 * Answers the PQP activity resources from one row, marked or not, which a save changes as the API
 * would. With `refusal`, each save is answered with a 400 that names the mark. Gives what was sent.
 */
async function answer(page: Page, annualRecurring: boolean, refusal?: string): Promise<Sent[]> {
	let row: object = { id: ID, ...FIELDS, annualRecurring };
	const sent: Sent[] = [];
	await page.route(
		({ pathname }) => pathname === pqpActivityPath() || pathname === pqpActivityItemPath(ID),
		async (route) => {
			const request = route.request();
			const path = new URL(request.url()).pathname;
			if (request.method() === 'GET') {
				return route.fulfill({ json: path === pqpActivityPath() ? [row] : row });
			}
			const body = request.postDataJSON() as object;
			sent.push({ method: request.method(), path, body });
			if (refusal !== undefined) {
				return route.fulfill({
					status: 400,
					contentType: 'application/problem+json',
					body: JSON.stringify({
						type: 'about:blank',
						title: 'Bad Request',
						status: 400,
						detail: 'A fictional refusal.',
						errors: { annualRecurring: refusal }
					})
				});
			}
			row = { id: ID, ...body };
			return route.fulfill({ status: request.method() === 'POST' ? 201 : 200, json: row });
		}
	);
	return sent;
}

const box = (page: Page) => page.getByRole('checkbox', { name: 'Annual recurring', exact: true });

async function ready(page: Page, submit: string): Promise<void> {
	await expect(page.getByRole('button', { name: submit })).toBeEnabled({ timeout: FIRST_VISIT_MS });
}

for (const marked of [false, true]) {
	test(`an edit that only ${marked ? 'clears' : 'ticks'} the mark saves it and keeps every other field`, async ({
		page
	}) => {
		const sent = await answer(page, marked);
		await page.setViewportSize({ width: 1280, height: 900 });
		await page.goto('/activity');
		const annual = page.locator('tbody td.annual');
		await expect(annual).toHaveText(marked ? 'Yes' : 'No', { timeout: FIRST_VISIT_MS });
		// The steps are the edit link, the box and the save, and the list comes back with the mark.
		await page.getByRole('link', { name: /^Edit PQP activity/ }).click();
		await ready(page, 'Save changes');
		await expect(box(page)).toBeChecked({ checked: marked });
		await box(page).click();
		await page.getByRole('button', { name: 'Save changes' }).click();
		await expect(page).toHaveURL(/\/activity$/);
		await expect(annual).toHaveText(marked ? 'No' : 'Yes');
		expect(sent).toEqual([
			{
				method: 'PUT',
				path: pqpActivityItemPath(ID),
				body: { ...FIELDS, annualRecurring: !marked }
			}
		]);
	});
}

test('an edit that does not touch the mark keeps it', async ({ page }) => {
	const sent = await answer(page, true);
	await page.goto(`/activity/${ID}`);
	await ready(page, 'Save changes');
	await page.getByLabel('Description', { exact: true }).fill('Fictional new words');
	await page.getByRole('button', { name: 'Save changes' }).click();
	await expect(page).toHaveURL(/\/activity$/);
	expect(sent.map(({ body }) => body)).toEqual([
		{ ...FIELDS, description: 'Fictional new words', annualRecurring: true }
	]);
});

test('a new row is not marked until the box is ticked', async ({ page }) => {
	const sent = await answer(page, false);
	for (const annualRecurring of [false, true]) {
		await page.goto('/activity/new');
		await ready(page, 'Add PQP activity');
		await expect(box(page)).not.toBeChecked();
		await page.getByLabel('Activity date', { exact: true }).fill('2199-05-06');
		await page.getByLabel('Description', { exact: true }).fill('Fictional starter PQP');
		await page.getByLabel('PQP', { exact: true }).fill('12.5');
		if (annualRecurring) await box(page).click();
		await page.getByRole('button', { name: 'Add PQP activity' }).click();
		await expect(page).toHaveURL(/\/activity$/);
	}
	const added = {
		activityDate: '2199-05-06',
		description: 'Fictional starter PQP',
		pqp: 12.5,
		pqf: 0
	};
	expect(sent.map(({ method, body }) => ({ method, body }))).toEqual([
		{ method: 'POST', body: { ...added, annualRecurring: false } },
		{ method: 'POST', body: { ...added, annualRecurring: true } }
	]);
});

test('a refusal of the mark shows at its box, which takes focus and keeps its tick', async ({
	page
}) => {
	const refusal = 'A fictional refusal of the mark.';
	await answer(page, false, refusal);
	await page.goto(`/activity/${ID}`);
	await ready(page, 'Save changes');
	await expect(box(page)).toHaveAccessibleDescription(HELP);
	await box(page).click();
	await page.getByRole('button', { name: 'Save changes' }).click();
	await expect(page.getByText(refusal)).toBeVisible();
	await expect(box(page)).toHaveAccessibleDescription(`${HELP} ${refusal}`);
	await expect(box(page)).toHaveAttribute('aria-invalid', 'true');
	await expect(box(page)).toBeFocused();
	await expect(box(page)).toBeChecked();
});

test('each checkbox’s press target is as tall as a text field, from the box to the text’s end', async ({
	page
}) => {
	await answer(page, false);
	for (const width of [1024, 1280]) {
		await page.setViewportSize({ width, height: 900 });
		await page.goto('/activity/new');
		await ready(page, 'Add PQP activity');
		const field = (await page.getByLabel('Description', { exact: true }).boundingBox())!;
		for (const name of ['Annual recurring', 'Counted as a Premier qualifying flight (PQF)']) {
			const checkbox = page.getByRole('checkbox', { name, exact: true });
			const label = page.locator('label', { hasText: name });
			const target = (await label.boundingBox())!;
			expect(target.height, `${name} at ${width} pixels`).toBeGreaterThanOrEqual(field.height);
			// The top left corner, the bottom right one and the middle each change the box.
			let checked = false;
			for (const position of [
				{ x: 2, y: 2 },
				{ x: target.width - 2, y: target.height - 2 },
				{ x: target.width / 2, y: target.height / 2 }
			]) {
				await label.click({ position });
				checked = !checked;
				await expect(checkbox).toBeChecked({ checked });
			}
		}
		const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
		expect(pageWidth, `The form at ${width} pixels scrolls sideways`).toBeLessThanOrEqual(width);
	}
});
