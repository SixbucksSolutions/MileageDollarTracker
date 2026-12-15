<script lang="ts">
	// Import flights and PQP activity from United's activity CSV. The file is read in the browser
	// with `parseActivityCsv` and never leaves it. The preview, from `buildImportPreview`, groups the
	// rows before anything is saved, and Save sends only the new flights, the corrections of saved
	// flights whose PQP or PQF changed and the new PQP activity rows, in one `POST` to the bulk
	// import, then goes on to the flight list with fresh data.
	// JavaScript is required.
	import { onMount, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { formatPqpCell } from '#lib/activity-display.ts';
	import { APP_NAME } from '#lib/app-name.ts';
	import ListTable from '#lib/components/ListTable.svelte';
	import { AIRLINE } from '#lib/deployment.ts';
	import { parseActivityCsv } from '#lib/activity-csv.ts';
	import { formatCount, formatFlightNumber } from '#lib/flight-display.ts';
	import { MAX_IMPORT_ITEMS } from '#lib/flight-import.ts';
	import {
		buildImportPreview,
		fileSizeMessage,
		partnerFlightCount,
		previewSummary,
		type ChangedFlight,
		type DuplicateActivity,
		type DuplicateFlight,
		type ImportPreview,
		type PreviewActivity,
		type PreviewFlight
	} from '#lib/import-preview.ts';
	import { createImportSubmitter, saveImport } from '#lib/import-client.ts';
	import { holdIfLeaving } from '#lib/new-version.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// The file input and Save stay disabled until the page's JavaScript runs.
	let ready = $state(false);
	onMount(() => {
		ready = true;
	});

	let busy = $state(false);
	// The preview is only ever replaced, never changed in place, so it need not be deeply reactive.
	let preview = $state.raw<ImportPreview | null>(null);
	/** The groups' counts, read out by the status line when a preview appears. */
	let summary = $state('');
	/** True once a Save has gone through, so that Save is not offered again. */
	let saved = $state(false);
	/** Why the chosen file was refused as a whole, or empty. */
	let fileMessage = $state('');
	/** Why Save did not go through, or empty. */
	let message = $state('');
	let saveButton: HTMLButtonElement | undefined = $state();

	// Each choice of file gets a number, so that a slow read of an earlier file cannot replace the
	// preview of a later one.
	let reading = 0;

	async function choose(event: Event & { currentTarget: HTMLInputElement }) {
		const file = event.currentTarget.files?.[0];
		const mine = ++reading;
		preview = null;
		summary = '';
		fileMessage = '';
		if (!saved) message = '';
		if (file === undefined) return;
		// A wrong file can be very large, and reading it would freeze the tab.
		const tooLarge = fileSizeMessage(file.size);
		if (tooLarge !== null) {
			fileMessage = tooLarge;
			return;
		}
		let text: string;
		try {
			text = await file.text();
		} catch {
			if (mine === reading) fileMessage = 'The file could not be read. Choose it again.';
			return;
		}
		if (mine !== reading) return;
		const parsed = parseActivityCsv(text);
		if (!parsed.ok) {
			fileMessage = parsed.message;
			return;
		}
		preview = buildImportPreview(parsed.rows, data.saved, data.savedActivity);
		summary = previewSummary(preview);
	}

	const submitter = createImportSubmitter({
		save: (items) => saveImport(fetch, items),
		// The list is read again, so that it shows the flights that were just saved.
		onSaved: async () => {
			await goto(resolve('/flights'), { invalidateAll: true });
			// After a deploy the layout starts a full load and cancels this navigation, so the guard
			// MUST stay busy until the new page arrives. See src/lib/new-version.ts.
			await holdIfLeaving();
		},
		onBusyChange: (value) => (busy = value)
	});

	async function save() {
		if (preview === null || preview.tooMany) return;
		if (!submitter.busy) message = '';
		const outcome = await submitter.submit({
			flights: preview.newFlights,
			updates: preview.changedFlights,
			activity: preview.newActivity
		});
		if (outcome.status === 'saved') {
			saved = true;
			message = outcome.message;
		} else if (outcome.status === 'message') {
			message = outcome.message;
			// The button was disabled during the request, so focus fell away from it.
			await tick();
			saveButton?.focus();
		}
	}

	function flightName(entry: PreviewFlight): string {
		return `${AIRLINE} ${formatFlightNumber(entry.flight.flightNumber)}`;
	}

	function carrierNote(entry: PreviewFlight): string {
		return entry.express === null
			? entry.carrier
			: `${entry.carrier}, United Express (${entry.express.name}), read as ${AIRLINE}`;
	}

	/** What a duplicate matches: a saved flight, or an earlier line of the file. */
	function matchOf(
		entry: PreviewFlight | DuplicateFlight
	): { savedId: string } | { line: number } | null {
		if (!('savedId' in entry)) return null;
		if (entry.savedId !== null) return { savedId: entry.savedId };
		return { line: entry.duplicateOfLine };
	}

	/** What a duplicate activity row matches: a saved row. Rows of the file never match each other. */
	function activityMatch(entry: PreviewActivity | DuplicateActivity): string {
		return 'savedId' in entry ? 'A saved PQP activity row' : '—';
	}

	/** How an activity row was read: a partner flight, or non-flight activity. */
	function readAs(entry: PreviewActivity): string {
		return entry.partnerCarrier === null
			? 'Non-flight activity'
			: `Partner flight of ${entry.partnerCarrier}, not a flight operated by ${AIRLINE} or United Express`;
	}

	function plural(count: number, one: string, many: string): string {
		return `${formatCount(count)} ${count === 1 ? one : many}`;
	}

	/** The words of the Save button, naming what it sends. */
	function saveLabel(flights: number, changed: number, activity: number): string {
		const parts = [];
		if (flights > 0) parts.push(plural(flights, 'new flight', 'new flights'));
		if (changed > 0)
			parts.push(plural(changed, 'correction of PQP or PQF', 'corrections of PQP or PQF'));
		if (activity > 0) parts.push(plural(activity, 'new PQP activity row', 'new PQP activity rows'));
		const last = parts.pop();
		return parts.length === 0 ? `Save ${last}` : `Save ${parts.join(', ')} and ${last}`;
	}

	// The word between a route's two codes, with its spaces, which Svelte would trim from a literal.
	const TO = ' to ';

	let expressCount = $derived(
		preview === null
			? 0
			: [...preview.newFlights, ...preview.changedFlights, ...preview.duplicates].filter(
					(entry) => entry.express !== null
				).length
	);

	let newPartnerCount = $derived(preview === null ? 0 : partnerFlightCount(preview.newActivity));
	let duplicatePartnerCount = $derived(
		preview === null ? 0 : partnerFlightCount(preview.duplicateActivity)
	);

	let newCount = $derived(
		preview === null
			? 0
			: preview.newFlights.length + preview.changedFlights.length + preview.newActivity.length
	);
</script>

<svelte:head>
	<title>Import flights – {APP_NAME}</title>
</svelte:head>

<h1>Import flights</h1>

<p>
	Choose the activity CSV from your MileagePlus account. The file is read in this browser and is not
	uploaded. A preview shows what it holds, and only the new flights, the corrections of saved
	flights whose PQP or PQF changed and the new PQP activity are sent when you save.
</p>

<div class="field">
	<label for="import-file">Activity CSV</label>
	<input
		id="import-file"
		type="file"
		accept=".csv,text/csv"
		disabled={busy || !ready}
		onchange={choose}
	/>
</div>

<p class="visually-hidden" role="status">{summary}</p>

{#if fileMessage !== ''}
	<p class="error" role="alert">{fileMessage}</p>
{/if}

{#if preview !== null}
	<section aria-labelledby="new-heading">
		<h2 id="new-heading">New flights ({formatCount(preview.newFlights.length)})</h2>
		{#if preview.newFlights.length === 0}
			<p>The file has no new flights.</p>
		{:else}
			<p>Save sends these flights. Cabin, fare class, price and miles flown are left blank.</p>
			{@render flights(preview.newFlights, 'new-caption', 'The flights Save sends', false)}
		{/if}
		{#if expressCount > 0}
			<p>
				{plural(expressCount, 'flight was', 'flights were')} read as {AIRLINE} from a United Express operating
				carrier, as the Carrier in file column shows.
			</p>
		{/if}
	</section>

	<section aria-labelledby="changed-heading">
		<h2 id="changed-heading">
			Flights whose PQP or PQF changed ({formatCount(preview.changedFlights.length)})
		</h2>
		{#if preview.changedFlights.length === 0}
			<p>None.</p>
		{:else}
			<p>
				These match a saved flight on date, flight number and route, and the file posts a different
				PQP or PQF. Save replaces the saved PQP and PQF with the file's, and changes nothing else.
			</p>
			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
			<div class="scroller" role="region" aria-labelledby="changed-caption" tabindex="0">
				<ListTable fit>
					<caption id="changed-caption">The saved flights Save corrects</caption>
					<thead>
						<tr>
							<th scope="col" class="num">Line</th>
							<th scope="col" class="mid">Date</th>
							<th scope="col" class="end">Flight</th>
							<th scope="col" class="mid">Route</th>
							<th scope="col" class="num">Saved PQP</th>
							<th scope="col" class="num">Posted PQP</th>
							<th scope="col" class="mid">Saved PQF</th>
							<th scope="col" class="mid">Posted PQF</th>
							<th scope="col" class="mid">Carrier in file</th>
							<th scope="col">Saved flight</th>
						</tr>
					</thead>
					<tbody>
						{#each preview.changedFlights as entry (entry.line)}
							{@render changedRow(entry)}
						{/each}
					</tbody>
				</ListTable>
			</div>
		{/if}
	</section>

	<section aria-labelledby="duplicates-heading">
		<h2 id="duplicates-heading">Duplicate flights ({formatCount(preview.duplicates.length)})</h2>
		{#if preview.duplicates.length === 0}
			<p>None.</p>
		{:else}
			<p>
				These match a saved flight with the same PQP and PQF, or an earlier row of this file, on
				date, flight number and route. They are not saved.
			</p>
			{@render flights(
				preview.duplicates,
				'duplicates-caption',
				'Flights that are not saved again',
				true
			)}
		{/if}
	</section>

	<section aria-labelledby="new-activity-heading">
		<h2 id="new-activity-heading">New PQP activity ({formatCount(preview.newActivity.length)})</h2>
		{#if preview.newActivity.length === 0}
			<p>The file has no new PQP activity.</p>
		{:else}
			<p>
				Save sends these rows as PQP activity, which counts toward a year's PQP. They are not
				flights.
			</p>
			{@render activityRows(
				preview.newActivity,
				'new-activity-caption',
				'The PQP activity Save sends',
				false
			)}
		{/if}
		{@render partnerNote(newPartnerCount, 'is')}
	</section>

	<section aria-labelledby="duplicate-activity-heading">
		<h2 id="duplicate-activity-heading">
			Duplicate PQP activity ({formatCount(preview.duplicateActivity.length)})
		</h2>
		{#if preview.duplicateActivity.length === 0}
			<p>None.</p>
		{:else}
			<p>
				These match a saved PQP activity row on date, description and PQP. They are not saved. A row
				the file holds more than once is saved once for each copy, so a copy is a duplicate only
				when as many rows like it are already saved.
			</p>
			{@render activityRows(
				preview.duplicateActivity,
				'duplicate-activity-caption',
				'PQP activity that is not saved again',
				true
			)}
			{@render partnerNote(duplicatePartnerCount, 'was')}
		{/if}
	</section>

	<section aria-labelledby="bad-heading">
		<h2 id="bad-heading">Bad rows ({formatCount(preview.bad.length)})</h2>
		{#if preview.bad.length === 0}
			<p>None.</p>
		{:else}
			<p>These rows are not imported.</p>
			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
			<div class="scroller" role="region" aria-labelledby="bad-caption" tabindex="0">
				<table class="bad">
					<caption id="bad-caption">Rows that are not imported, and why</caption>
					<thead>
						<tr>
							<th scope="col" class="num">Line</th>
							<th scope="col">Reason</th>
						</tr>
					</thead>
					<tbody>
						{#each preview.bad as row (row.line)}
							<tr>
								<th scope="row" class="mark num">{row.line}</th>
								{@render prose(row.reason)}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</section>

	{#if preview.otherCount > 0}
		<p>
			{plural(preview.otherCount, 'row', 'rows')} of other activity, which earns no PQP, not shown and
			not saved.
		</p>
	{/if}

	{#if saved}
		<p>The rows were saved. Open the flight list to see the flights.</p>
	{:else if preview.tooMany}
		<p class="error" role="alert">
			The file has more than {formatCount(MAX_IMPORT_ITEMS)} new flights, corrections and PQP activity
			rows, which is more than one import holds, so it cannot be saved.
		</p>
	{:else if newCount > 0}
		<p>
			<button
				type="button"
				bind:this={saveButton}
				disabled={busy || !ready}
				onclick={save}
				class="primary"
			>
				{saveLabel(
					preview.newFlights.length,
					preview.changedFlights.length,
					preview.newActivity.length
				)}
			</button>
		</p>
	{:else}
		<p>There is nothing to save.</p>
	{/if}

	{#if message !== ''}
		<p class="error" role="alert">{message}</p>
	{/if}
{/if}

<p><a href={resolve('/flights')}>Back to the flight list</a></p>

{#snippet flights(
	entries: (PreviewFlight | DuplicateFlight)[],
	captionId: string,
	caption: string,
	duplicate: boolean
)}
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div class="scroller" role="region" aria-labelledby={captionId} tabindex="0">
		<ListTable fit>
			<caption id={captionId}>{caption}</caption>
			<thead>
				<tr>
					<th scope="col" class="num">Line</th>
					<th scope="col" class="mid">Date</th>
					<th scope="col" class="end">Flight</th>
					<th scope="col" class="mid">Route</th>
					<th scope="col" class="num">PQP</th>
					<th scope="col" class="mid">PQF</th>
					<th scope="col" class="mid">Carrier in file</th>
					{#if duplicate}
						<th scope="col">Matches</th>
					{/if}
				</tr>
			</thead>
			<tbody>
				{#each entries as entry (entry.line)}
					<tr>
						<th scope="row" class="num">{entry.line}</th>
						<td class="mid">{entry.flight.departureDate}</td>
						<td class="end">{flightName(entry)}</td>
						{@render route(entry)}
						<td class="num">{formatCount(entry.flight.pqp)}</td>
						<td class="mid">{entry.flight.pqf ? 'Yes' : 'No'}</td>
						<td class="mid">{carrierNote(entry)}</td>
						{#if duplicate}
							{@const matched = matchOf(entry)}
							<td>
								{#if matched === null}
									—
								{:else if 'savedId' in matched}
									<a href={resolve('/flights/[id]', { id: matched.savedId })}>A saved flight</a>
								{:else}
									Line {matched.line} of this file
								{/if}
							</td>
						{/if}
					</tr>
				{/each}
			</tbody>
		</ListTable>
	</div>
{/snippet}

{#snippet prose(text: string)}
	<td class="prose" data-text={text}>{text}</td>
{/snippet}

{#snippet route(entry: PreviewFlight)}
	<!-- One line with no space between the boxes, so that the cell reads "AAA to BBB". -->
	<!-- prettier-ignore -->
	<td class="mid route"><span class="from">{entry.flight.origin}</span><span>{TO}</span><span class="dest">{entry.flight.destination}</span></td>
{/snippet}

{#snippet changedRow(entry: ChangedFlight)}
	<tr>
		<th scope="row" class="num">{entry.line}</th>
		<td class="mid">{entry.flight.departureDate}</td>
		<td class="end">{flightName(entry)}</td>
		{@render route(entry)}
		<td class="num">{formatCount(entry.savedPqp)}</td>
		<td class="num">{formatCount(entry.flight.pqp)}</td>
		<td class="mid">{entry.savedPqf ? 'Yes' : 'No'}</td>
		<td class="mid">{entry.flight.pqf ? 'Yes' : 'No'}</td>
		<td class="mid">{carrierNote(entry)}</td>
		<td><a href={resolve('/flights/[id]', { id: entry.savedId })}>The saved flight</a></td>
	</tr>
{/snippet}

{#snippet partnerNote(count: number, verb: 'is' | 'was')}
	{#if count > 0}
		<p>
			{plural(count, 'row was', 'rows were')} read as a partner flight, a flight of a carrier that is
			neither {AIRLINE} nor United Express, as the Read as column shows. A partner flight {verb} saved
			as PQP activity with its PQP and PQF, and does not count toward the flights operated by
			{AIRLINE}
			or United Express.
		</p>
	{/if}
{/snippet}

{#snippet activityRows(
	entries: (PreviewActivity | DuplicateActivity)[],
	captionId: string,
	caption: string,
	duplicate: boolean
)}
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div class="scroller" role="region" aria-labelledby={captionId} tabindex="0">
		<ListTable fit>
			<caption id={captionId}>{caption}</caption>
			<thead>
				<tr>
					<th scope="col" class="num">Line</th>
					<th scope="col" class="mid">Date</th>
					<th scope="col">Description</th>
					<th scope="col" class="num">PQP</th>
					<th scope="col" class="mid">PQF</th>
					<th scope="col">Read as</th>
					{#if duplicate}
						<th scope="col">Matches</th>
					{/if}
				</tr>
			</thead>
			<tbody>
				{#each entries as entry (entry.line)}
					<tr>
						<th scope="row" class="num">{entry.line}</th>
						<td class="mid">{entry.activity.activityDate}</td>
						{@render prose(entry.activity.description)}
						<td class="num">{formatPqpCell(entry.activity.pqpTenths)}</td>
						<td class="mid">{entry.activity.pqf ? 'Yes' : 'No'}</td>
						{@render prose(readAs(entry))}
						{#if duplicate}
							<td>{activityMatch(entry)}</td>
						{/if}
					</tr>
				{/each}
			</tbody>
		</ListTable>
	</div>
{/snippet}

<style>
	/* The page is drawn from the variables of global.css (AGENTS.md, Look and feel), and its tables
	   take that file's navy header and striped rows. */
	.field {
		display: flex;
		flex-direction: column;
		gap: var(--mdt-space-1);
		margin-block-end: var(--mdt-space-4);
	}

	/* An error is marked by more than its colour: a bar beside it, a warning sign before it and bold
	   text. The sign is generated with an empty alternative text. */
	.error {
		padding-inline-start: var(--mdt-space-2);
		border-inline-start: 4px solid var(--mdt-error);
		color: var(--mdt-error);
		font-weight: 600;
	}

	.error::before {
		content: '\26A0\FE0E\00A0';
		content: '\26A0\FE0E\00A0' / '';
	}

	/* The status line is read out by a screen reader; the headings show the same counts. */
	.visually-hidden {
		position: absolute;
		width: 1px;
		height: 1px;
		margin: -1px;
		padding: 0;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
		border: 0;
	}

	/* Each group of the preview is under a heading on a navy tab, with its count, as a year is on
	   the pace page. */
	section {
		margin-block-end: var(--mdt-space-5);
	}

	section > h2 {
		display: inline-block;
		margin-block-end: var(--mdt-space-3);
		padding: var(--mdt-space-1) var(--mdt-space-3);
		background: var(--mdt-tab);
		color: var(--mdt-on-tab);
		font-size: var(--mdt-text-lg);
	}

	/* A table scrolls sideways inside this box, so that the page never does on a phone. The box
	   takes focus, so that a keyboard can scroll it, and the focus ring comes from global.css. */
	.scroller {
		max-width: 100%;
		margin-block-end: var(--mdt-space-3);
		overflow-x: auto;
	}

	/* The tables are ListTable's, with `fit`, so that each column is aligned by its class (mid, end or
	   num), as the same column is on the flight and activity lists, and the gaps between columns are
	   equal (card #130). The table of bad rows is the page's own, below. */

	/* A sentence, a description, a reason or a Read as, wraps when its table is wider than the window,
	   and keeps a line of 11rem, so that the row stays readable on a phone. A text shorter than that
	   MUST NOT be given the 11rem, because the part it leaves empty would widen the gap after its column
	   (card #130). No CSS length says "11rem, or the text's own width if that is less" for a cell that
	   can also grow, so the generated copy of the text does: it is as wide as the text on one line, up
	   to 11rem, and a column is never narrower than the widest thing in it. The copy takes no height, is
	   not drawn, selected or copied, and has an empty alternative text. */
	td.prose,
	table.bad td.prose {
		white-space: normal;
	}

	td.prose::after {
		content: attr(data-text);
		content: attr(data-text) / '';
		display: block;
		width: max-content;
		max-width: 11rem;
		height: 0;
		overflow: hidden;
		visibility: hidden;
	}

	/*
		A bad row is marked by more than colour: its table has a header in the danger colour, and
		each row's line number has a bar beside it and a cross before it. The cross is generated with
		an empty alternative text.
	*/
	table.bad thead th {
		background: var(--mdt-danger);
		color: var(--mdt-on-danger);
		font-size: var(--mdt-text-xs);
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}

	/* This table is the page's own element, because a scoped rule, such as the bar's, reaches only a
	   table that the page draws. So its type, padding and number column repeat ListTable's rules, and
	   list-colours.spec.ts requires the two to be the same (card #130). */
	table.bad {
		width: auto;
		font-size: var(--mdt-text-sm);
	}

	table.bad caption {
		font-size: var(--mdt-text-xs);
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	table.bad :is(th, td) {
		white-space: nowrap;
		padding: var(--mdt-space-1) var(--mdt-space-2);
		text-align: start;
	}

	table.bad tbody th {
		font-weight: 400;
	}

	/* RFC 2119 keywords; the capitals are load-bearing. Tabular figures MUST be set only on the line
	   numbers and their header, which carry the class num, so that their digits line up. A table MUST
	   NOT have them, because Inter's tabular hyphen would widen a date (card #122). */
	table.bad :is(th, td).num {
		text-align: end;
		font-variant-numeric: tabular-nums;
	}

	table.bad th.mark {
		border-inline-start: 4px solid var(--mdt-error);
	}

	table.bad th.mark::before {
		content: '\2715\FE0E\00A0';
		content: '\2715\FE0E\00A0' / '';
	}

	button {
		appearance: none;
	}
</style>
