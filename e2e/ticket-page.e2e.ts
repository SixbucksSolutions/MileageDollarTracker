// Checks the ticket pages in WebKit, on a computer's width (card #184, epic v1.07).
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - It runs with the phone guard under `npm run e2e`, against `npm run dev`, and reads no secret. It
//   needs no ticket in the database: it answers the pages' reads of the flights and of the ticket with
//   made-up rows (`mockReads`), and answers every write itself, so that nothing is saved and the seed
//   stays as the other checks read it. The seeded flight list MUST stay without a ticket, because the
//   list's width tests open it at 1280 pixels, so the ticket of `e2e/seed-tickets.sql` is applied only
//   after this step. The test requires the request each write sent.
// - The flights it picks are the two latest with no ticket, `TOP`: the page lists the flights newest
//   departure first, as the flight list does. No test MAY depend on today's date.
// - The share beside a ticked flight MUST be the split by PQP, with the leftover cents on the last flight
//   by date, and the total row's share MUST be the airfare exactly. Unticking a flight MUST re-split.
// - A blank, zero or negative airfare and a ticket with no flight MUST be refused in the browser, with
//   no request. A save MUST send `{ airfareCents, flightIds }` with the ids sorted, and an add MUST send
//   the same `Idempotency-Key` on every attempt from the page.
// - A refused save, a 409 that names flights, MUST show the message and the flights, keep what was typed
//   and ticked, and leave the page open to save again.
// - The PQP and the Share columns MUST be right-aligned in tabular figures, and the date, route and
//   cabin columns MUST NOT be.
// - A delete MUST ask first, Cancel MUST send nothing, and a confirmed delete MUST send a `DELETE` to the
//   ticket and go on to the flight list. A failed delete MUST show its message in the dialog.
import { expect, test, type Page, type Request, type Route } from '@playwright/test';
import { TICKET_ID } from '../scripts/page-paths.js';
import { ticketPath, ticketsPath } from '../src/lib/api.ts';

/** How long a page's first visit can take while `npm run dev` builds its modules, in milliseconds. */
const FIRST_VISIT_MS = 60_000;

test.describe.configure({ timeout: 3 * FIRST_VISIT_MS });
test.use({ viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false });

const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** The two latest flights with no ticket, by departure, as the page lists them first. */
const TOP = [
	{ pqp: 40, share: '$53.34' },
	{ pqp: 35, share: '$46.66' }
];

/** The ticket that `mockReads` serves: its airfare, and the shares of its two flights, by PQP 60 and 40. */
const SEEDED_TICKET = { airfare: '876.54', total: '$876.54', shares: ['$525.93', '$350.61'] };

/** One fictional flight as the API sends it, on made-up routes on dates far in the future. */
function flight(
	n: number,
	departureDate: string,
	pqp: number,
	ticketId: string | null = null,
	shareCents: number | null = null
) {
	return {
		id: `00000000-0000-4000-8000-0000000096${String(n).padStart(2, '0')}`,
		departureDate,
		origin: n % 2 === 0 ? 'ZZA' : 'ZZB',
		destination: n % 2 === 0 ? 'ZZB' : 'ZZA',
		airline: 'UA',
		flightNumber: 9990 + n,
		cabin: 'business',
		fareClass: 'J',
		// A flight on a ticket has its share as its price.
		priceCents: shareCents,
		currency: 'USD',
		pqp,
		pqf: true,
		flownMiles: null,
		estimatedPriceCents: null,
		ticketId
	};
}

/** The flights as the list sends them, newest first: two on the ticket, then three with none. */
const TICKETED = [
	flight(0, '2199-12-24', 60, TICKET_ID, 52593),
	flight(1, '2199-12-10', 40, TICKET_ID, 35061)
];
const FLIGHTS = [
	...TICKETED,
	flight(2, '2199-09-01', 40),
	flight(3, '2199-06-01', 35),
	flight(4, '2199-01-01', 20)
];

/** The ticket of `TICKETED`: 87654 cents split by PQP 60 and 40, the leftover cent on the later flight. */
const TICKET = {
	id: TICKET_ID,
	airfareCents: 87654,
	flights: [
		{ id: TICKETED[0].id, shareCents: 52593 },
		{ id: TICKETED[1].id, shareCents: 35061 }
	]
};

/**
 * Answers the reads of the flight list and of the ticket with the made-up rows above, and hands every
 * other request on, so that `answerWrites` still sees a write.
 */
async function mockReads(page: Page) {
	await page.route('**/api/*/flights', (route) =>
		route.request().method() === 'GET' ? route.fulfill({ json: FLIGHTS }) : route.fallback()
	);
	await page.route(`**/api/*/tickets/${TICKET_ID}`, (route) =>
		route.request().method() === 'GET' ? route.fulfill({ json: TICKET }) : route.fallback()
	);
}

interface Write {
	method: string;
	url: string;
	body: unknown;
	key: string | undefined;
}

/**
 * Answers every write with `answer`, notes it, and lets every read through. The answers come one by
 * one: the last one repeats.
 */
async function answerWrites(page: Page, ...answers: Array<(route: Route) => Promise<void>>) {
	const writes: Write[] = [];
	await page.route('**/api/**', async (route) => {
		const request: Request = route.request();
		if (!WRITES.has(request.method())) return route.continue();
		const text = request.postData();
		writes.push({
			method: request.method(),
			url: new URL(request.url()).pathname,
			body: text === null ? undefined : JSON.parse(text),
			key: request.headers()['idempotency-key']
		});
		const answer = answers[Math.min(writes.length, answers.length) - 1];
		return answer(route);
	});
	return writes;
}

const json = (status: number, body: unknown) => (route: Route) =>
	route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const problem =
	(status: number, extra: Record<string, unknown> = {}) =>
	(route: Route) =>
		route.fulfill({
			status,
			contentType: 'application/problem+json',
			body: JSON.stringify({
				type: 'about:blank',
				title: 'Error',
				status,
				detail: 'Detail.',
				...extra
			})
		});

const noContent = (route: Route) => route.fulfill({ status: 204 });

const airfare = (page: Page) => page.getByLabel('Base airfare, without taxes or fees');
const boxes = (page: Page) => page.getByRole('checkbox');
const save = (page: Page) => page.getByRole('button', { name: /^Save/ });

/** The text of each row of the table's body, cell by cell. */
async function rows(page: Page): Promise<string[][]> {
	return page
		.locator('tbody tr')
		.evaluateAll((trs) =>
			trs.map((tr) =>
				[...tr.querySelectorAll('td, th')].map((cell) =>
					(cell.textContent ?? '').replace(/\s+/g, ' ').trim()
				)
			)
		);
}

/** The total row's cells. */
async function total(page: Page): Promise<string[]> {
	return page
		.locator('tfoot tr')
		.evaluate((tr) =>
			[...tr.querySelectorAll('td, th')].map((cell) =>
				(cell.textContent ?? '').replace(/\s+/g, ' ').trim()
			)
		);
}

async function open(page: Page, path: string) {
	await mockReads(page);
	await page.goto(path);
	await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: FIRST_VISIT_MS });
	await expect(save(page)).toBeEnabled();
}

// `npm run dev` builds a page's modules on its first visit, so each page is visited once first.
test.beforeAll(async ({ browser }) => {
	const page = await browser.newPage();
	await mockReads(page);
	for (const path of ['/tickets/new', `/tickets/${TICKET_ID}`, '/flights']) {
		await page.goto(path);
		await page.getByRole('heading', { level: 1 }).waitFor({ timeout: FIRST_VISIT_MS });
	}
	await page.close();
});

test.describe('the new ticket page', () => {
	test('shows each ticked flight’s share before saving, and a total row that is the airfare', async ({
		page
	}) => {
		await open(page, '/tickets/new');
		expect(await total(page)).toEqual(['', '0 flights', '0', '']);
		await airfare(page).fill('100');
		await boxes(page).nth(0).check();
		await boxes(page).nth(1).check();
		const picked = (await rows(page)).slice(0, 2);
		expect(picked.map((row) => row[4])).toEqual(TOP.map((flight) => String(flight.pqp)));
		expect(picked.map((row) => row[5])).toEqual(TOP.map((flight) => flight.share));
		// No flight that is not ticked has a share.
		expect((await rows(page)).slice(2).every((row) => row[5] === '')).toBe(true);
		expect(await total(page)).toEqual(['', '2 flights', '75', '$100.00']);
		await expect(page.getByRole('status').filter({ hasText: 'picked' })).toHaveText(
			'2 flights picked, airfare $100.00.'
		);
	});

	test('splits again when a flight is unticked or the airfare changes', async ({ page }) => {
		await open(page, '/tickets/new');
		await airfare(page).fill('100');
		await boxes(page).nth(0).check();
		await boxes(page).nth(1).check();
		await boxes(page).nth(1).uncheck();
		expect((await rows(page))[0][5]).toBe('$100.00');
		expect(await total(page)).toEqual(['', '1 flight', '40', '$100.00']);
		await boxes(page).nth(1).check();
		await airfare(page).fill('200.01');
		const shares = (await rows(page)).slice(0, 2).map((row) => row[5]);
		// 40 and 35 PQP: each share is rounded down, and the leftover cent goes on the later flight.
		expect(shares).toEqual(['$106.68', '$93.33']);
		expect(await total(page)).toEqual(['', '2 flights', '75', '$200.01']);
		// A figure that is not an amount takes the shares away, and keeps the count.
		await airfare(page).fill('0');
		expect((await rows(page)).slice(0, 2).map((row) => row[5])).toEqual(['', '']);
		expect(await total(page)).toEqual(['', '2 flights', '75', '']);
	});

	test('keeps the airfare field to digits and one point with two decimals', async ({ page }) => {
		await open(page, '/tickets/new');
		await airfare(page).pressSequentially('$1,2a3.456.7');
		await expect(airfare(page)).toHaveValue('123.45');
	});

	test('refuses a blank, zero or negative airfare and a ticket with no flight, in the browser, with no request', async ({
		page
	}) => {
		const writes = await answerWrites(page, json(201, {}));
		await open(page, '/tickets/new');
		// Nothing is typed or ticked: both fields are refused at once.
		await save(page).click();
		await expect(page.getByRole('alert').first()).toHaveText(
			'Fix the fields marked below, then save again.'
		);
		await expect(
			page.getByText('Enter the base airfare in dollars and cents, such as 1,284.50.')
		).toBeVisible();
		await expect(page.getByText('Pick at least one flight.')).toBeVisible();
		await expect(airfare(page)).toHaveAttribute('aria-invalid', 'true');
		// Focus goes to the first field marked.
		await expect(airfare(page)).toBeFocused();

		await airfare(page).fill('0');
		await boxes(page).nth(0).check();
		await save(page).click();
		await expect(page.getByText('Enter an airfare above zero.')).toBeVisible();
		await expect(page.getByText('Pick at least one flight.')).toBeHidden();

		// A minus sign cannot be typed, and one pasted in is dropped, so that what is left is a plain amount.
		await airfare(page).fill('');
		await airfare(page).pressSequentially('-5');
		await expect(airfare(page)).toHaveValue('5');

		await airfare(page).fill('12');
		await boxes(page).nth(0).uncheck();
		await save(page).click();
		await expect(page.getByText('Pick at least one flight.')).toBeVisible();
		await expect(boxes(page).first()).toBeFocused();
		await page.waitForTimeout(500);
		expect(writes).toEqual([]);
	});

	test('saves with the airfare in cents and the ids sorted, one key on every attempt, and goes on to the flight list', async ({
		page
	}) => {
		const writes = await answerWrites(page, problem(500), json(201, {}));
		await open(page, '/tickets/new');
		await airfare(page).fill('1284.50');
		await boxes(page).nth(1).check();
		await boxes(page).nth(0).check();
		await save(page).click();
		// The first attempt fails, and the page stays, with its message and what was typed.
		await expect(page.getByRole('alert')).toHaveText(
			'The server had a problem. Try again in a moment.'
		);
		await expect(airfare(page)).toHaveValue('1284.50');
		await expect(boxes(page).nth(0)).toBeChecked();
		await expect(save(page)).toBeEnabled();
		await expect(save(page)).toBeFocused();
		await save(page).click();
		await expect(page).toHaveURL(/\/flights$/);
		expect(writes).toHaveLength(2);
		const [first, second] = writes;
		expect(first.method).toBe('POST');
		expect(first.url).toBe(ticketsPath());
		const body = first.body as { airfareCents: number; flightIds: string[] };
		expect(body.airfareCents).toBe(128450);
		expect(body.flightIds).toHaveLength(2);
		expect([...body.flightIds].sort()).toEqual(body.flightIds);
		expect(Object.keys(body).sort()).toEqual(['airfareCents', 'flightIds']);
		expect(first.key).toMatch(/^"[0-9a-f-]{36}"$/);
		expect(second.key).toBe(first.key);
		expect(second.body).toEqual(first.body);
	});

	test('shows the flights a 409 names, keeps what was typed and ticked, and can save again', async ({
		page
	}) => {
		const taken = '00000000-0000-4000-8000-0000000000ff';
		let named = '';
		const writes = await answerWrites(
			page,
			async (route) => {
				const ids = (JSON.parse(route.request().postData() ?? '{}') as { flightIds: string[] })
					.flightIds;
				named = ids[0];
				return problem(409, {
					flightConflicts: [
						{ id: ids[0], reason: 'on-another-ticket' },
						{ id: taken, reason: 'not-found' }
					]
				})(route);
			},
			json(201, {})
		);
		await open(page, '/tickets/new');
		await airfare(page).fill('50');
		await boxes(page).nth(0).check();
		await boxes(page).nth(1).check();
		await save(page).click();
		await expect(page.getByRole('alert')).toContainText('nothing was saved');
		const items = page.locator('ul.conflicts li');
		await expect(items).toHaveCount(2);
		await expect(items.first()).toContainText('is on another ticket now.');
		await expect(items.nth(1)).toHaveText('A flight is no longer saved.');
		expect(named).not.toBe('');
		await expect(page.locator('input[aria-invalid="true"]')).toHaveCount(1);
		await expect(airfare(page)).toHaveValue('50');
		await expect(boxes(page).nth(0)).toBeChecked();
		await expect(boxes(page).nth(1)).toBeChecked();
		// The conflicts are cleared as the next attempt starts.
		await save(page).click();
		await expect(page).toHaveURL(/\/flights$/);
		expect(writes).toHaveLength(2);
	});

	test('shows the server’s own refusal of the airfare and the flights beside them', async ({
		page
	}) => {
		await answerWrites(
			page,
			problem(400, {
				errors: {
					airfareCents: 'The airfare is too large.',
					flightIds: 'A ticket needs at least one flight.'
				}
			})
		);
		await open(page, '/tickets/new');
		await airfare(page).fill('12');
		await boxes(page).nth(0).check();
		await save(page).click();
		await expect(page.getByText('The airfare is too large.')).toBeVisible();
		await expect(page.getByText('A ticket needs at least one flight.')).toBeVisible();
		await expect(airfare(page)).toHaveAttribute('aria-invalid', 'true');
		await expect(airfare(page)).toHaveValue('12');
	});

	test('Cancel goes back to the flight list with nothing sent', async ({ page }) => {
		const writes = await answerWrites(page, json(201, {}));
		await open(page, '/tickets/new');
		await airfare(page).fill('12');
		await boxes(page).nth(0).check();
		await page.getByRole('link', { name: 'Cancel', exact: true }).click();
		await expect(page).toHaveURL(/\/flights$/);
		await page.waitForTimeout(500);
		expect(writes).toEqual([]);
	});

	test('draws its numbers right-aligned in tabular figures, and its date, route and cabin not', async ({
		page
	}) => {
		await open(page, '/tickets/new');
		await airfare(page).fill('100');
		await boxes(page).nth(0).check();
		const styles = await page
			.locator('tbody tr')
			.first()
			.evaluate((tr) => {
				const cells = [...tr.querySelectorAll('td, th')];
				return cells.map((cell) => {
					const style = getComputedStyle(cell);
					return { align: style.textAlign, figures: style.fontVariantNumeric };
				});
			});
		// Checkbox, date, route, cabin, PQP, share.
		expect(styles.map((style) => style.align)).toEqual([
			'start',
			'start',
			'center',
			'start',
			'end',
			'end'
		]);
		expect(styles.map((style) => style.figures.includes('tabular-nums'))).toEqual([
			false,
			false,
			false,
			false,
			true,
			true
		]);
		const head = await page
			.locator('thead th')
			.evaluateAll((ths) =>
				ths.map((th) => [(th.textContent ?? '').trim(), getComputedStyle(th).textAlign])
			);
		expect(head.slice(4)).toEqual([
			['PQP', 'end'],
			['Share', 'end']
		]);
	});
});

test.describe('the ticket page', () => {
	test('shows the ticket’s airfare and flights, ticked, with their shares and the total', async ({
		page
	}) => {
		await open(page, `/tickets/${TICKET_ID}`);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Edit ticket');
		await expect(airfare(page)).toHaveValue(SEEDED_TICKET.airfare);
		const table = await rows(page);
		// The ticket's own two flights are listed with the flights that have no ticket, the ticked ones first
		// here because they are the latest.
		expect(table.slice(0, 2).map((row) => row[5])).toEqual(SEEDED_TICKET.shares);
		await expect(boxes(page).nth(0)).toBeChecked();
		await expect(boxes(page).nth(1)).toBeChecked();
		await expect(boxes(page).nth(2)).not.toBeChecked();
		expect(await total(page)).toEqual(['', '2 flights', '100', SEEDED_TICKET.total]);
		expect(table.length).toBeGreaterThan(2);
	});

	test('saves a change with a PUT to the ticket, with no key, and goes on to the flight list', async ({
		page
	}) => {
		const writes = await answerWrites(page, json(200, {}));
		await open(page, `/tickets/${TICKET_ID}`);
		await airfare(page).fill('900');
		await boxes(page).nth(2).check();
		expect((await total(page))[3]).toBe('$900.00');
		await save(page).click();
		await expect(page).toHaveURL(/\/flights$/);
		expect(writes).toHaveLength(1);
		expect(writes[0].method).toBe('PUT');
		expect(writes[0].url).toBe(ticketPath(TICKET_ID));
		expect(writes[0].key).toBeUndefined();
		const body = writes[0].body as { airfareCents: number; flightIds: string[] };
		expect(body.airfareCents).toBe(90000);
		expect(body.flightIds).toHaveLength(3);
	});

	test('refuses a change that leaves it no flight, because only a delete removes them all', async ({
		page
	}) => {
		const writes = await answerWrites(page, json(200, {}));
		await open(page, `/tickets/${TICKET_ID}`);
		await boxes(page).nth(0).uncheck();
		await boxes(page).nth(1).uncheck();
		await save(page).click();
		await expect(page.getByText('Pick at least one flight.')).toBeVisible();
		await page.waitForTimeout(500);
		expect(writes).toEqual([]);
	});

	test('says so when the ticket has been deleted since the page opened', async ({ page }) => {
		await answerWrites(page, problem(404));
		await open(page, `/tickets/${TICKET_ID}`);
		await save(page).click();
		await expect(page.getByRole('alert')).toHaveText(
			'This ticket no longer exists. Go back to the flight list.'
		);
		await expect(page).toHaveURL(new RegExp(`/tickets/${TICKET_ID}$`));
	});

	test('asks before it deletes, and Cancel sends nothing', async ({ page }) => {
		const writes = await answerWrites(page, noContent);
		await open(page, `/tickets/${TICKET_ID}`);
		const opener = page.getByRole('button', { name: 'Delete ticket' });
		await opener.click();
		const dialog = page.getByRole('dialog', { name: 'Delete this ticket?' });
		await expect(dialog).toBeVisible();
		await expect(dialog).toContainText('This cannot be undone.');
		await expect(dialog).toContainText('$876.54');
		await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
		await dialog.getByRole('button', { name: 'Cancel' }).click();
		await expect(dialog).toBeHidden();
		await expect(opener).toBeFocused();
		await page.keyboard.press('Escape');
		await page.waitForTimeout(300);
		expect(writes).toEqual([]);
		await expect(page).toHaveURL(new RegExp(`/tickets/${TICKET_ID}$`));
	});

	test('deletes with a DELETE to the ticket, once, and returns to the flight list', async ({
		page
	}) => {
		const writes = await answerWrites(page, noContent);
		await open(page, `/tickets/${TICKET_ID}`);
		await page.getByRole('button', { name: 'Delete ticket' }).click();
		const dialog = page.getByRole('dialog', { name: 'Delete this ticket?' });
		await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
		await expect(page).toHaveURL(/\/flights$/);
		expect(writes).toHaveLength(1);
		expect(writes[0]).toMatchObject({
			method: 'DELETE',
			url: ticketPath(TICKET_ID),
			key: undefined
		});
		expect(writes[0].body).toBeUndefined();
	});

	test('shows a failed delete in the dialog, which stays open with focus on Delete', async ({
		page
	}) => {
		const writes = await answerWrites(page, problem(500), noContent);
		await open(page, `/tickets/${TICKET_ID}`);
		await page.getByRole('button', { name: 'Delete ticket' }).click();
		const dialog = page.getByRole('dialog', { name: 'Delete this ticket?' });
		const confirm = dialog.getByRole('button', { name: 'Delete', exact: true });
		await confirm.click();
		await expect(dialog.getByRole('alert')).toHaveText(
			'The server had a problem. Try again in a moment.'
		);
		await expect(dialog).toBeVisible();
		await expect(confirm).toBeFocused();
		expect(writes).toHaveLength(1);
		await confirm.click();
		await expect(page).toHaveURL(/\/flights$/);
		expect(writes).toHaveLength(2);
	});

	test('says a ticket that is already gone is gone, when deleting it', async ({ page }) => {
		await answerWrites(page, problem(404));
		await open(page, `/tickets/${TICKET_ID}`);
		await page.getByRole('button', { name: 'Delete ticket' }).click();
		const dialog = page.getByRole('dialog', { name: 'Delete this ticket?' });
		await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
		await expect(dialog.getByRole('alert')).toContainText('This ticket no longer exists.');
	});
});

test.describe('a ticket that is not there', () => {
	test('shows the error page with "Ticket not found."', async ({ page }) => {
		await page.goto('/tickets/00000000-0000-4000-8000-000000000404');
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Error 404', {
			timeout: FIRST_VISIT_MS
		});
		await expect(page.getByText('Ticket not found.')).toBeVisible();
	});

	test('shows the same for an id that cannot be one', async ({ page }) => {
		await page.goto('/tickets/not-an-id');
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Error 404', {
			timeout: FIRST_VISIT_MS
		});
		await expect(page.getByText('Ticket not found.')).toBeVisible();
	});
});
