<script lang="ts">
	import { replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { APP_NAME } from '#lib/app-name.ts';
	import FlightChecks from '#lib/components/FlightChecks.svelte';
	import TierStatus from '#lib/components/TierStatus.svelte';
	import { reportFlightRows, reportTierStatus } from '#lib/pace-display.ts';
	import {
		asOfText,
		flownSection,
		shownYear,
		tierHeadline,
		tierLines,
		totalRows,
		yearHeading,
		yearOptions
	} from '#lib/years-display.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// The address the page is at. After a choice of year it is the target of the shallow
	// `replaceState`, and after the back button returns to such an entry SvelteKit gives it there
	// too, while `page.url` keeps the address the page was loaded at.
	let address = $derived(page.shallow?.url ?? page.url);

	let report = $derived(shownYear(data.years, address.searchParams.get('year')));
	let options = $derived(yearOptions(data.years));

	// What the polite live region says: nothing when the page is first shown, and the new year's
	// heading after each choice, so that a screen reader hears which year is now shown.
	let announcement = $state('');

	// A choice of year shows that year at once, from the reports already loaded, and keeps it in the
	// address as `?year=` (card #128), so that a reload, a link and a return by the back button keep
	// it. SvelteKit's shallow `replaceState` writes the address: it runs no load, so the API is not
	// read again; it runs no navigation hook, so the layout's new-version hook cannot turn a choice
	// into a full page load; it leaves the focus on the select and the scroll where they are; and it
	// adds no history entry, so the back button leaves the page rather than step back through years.
	function choose(event: Event & { currentTarget: HTMLSelectElement }) {
		const year = Number(event.currentTarget.value);
		const chosen = data.years.find((each) => each.year === year);
		if (!chosen) return;
		void replaceState(resolve(`/years?year=${year}`), page.state);
		announcement = yearHeading(chosen);
	}
</script>

<svelte:head>
	<title>Years – {APP_NAME}</title>
</svelte:head>

<h1>Years</h1>

{#if report === null}
	<p>No flights, PQP activity or thresholds yet.</p>
{:else}
	{@const flown = flownSection(report)}
	{@const flights = reportFlightRows(report)}
	{@const asOf = asOfText(report.asOf)}
	<!-- One line with no space between its parts, so that it reads as a sentence without the middle. -->
	<!-- prettier-ignore -->
	<p>{asOf.text}<span class="computer-only">{asOf.computerOnly}</span>{asOf.end}</p>

	<div class="choice">
		<label for="year-choice">Year</label>
		<div class="select">
			<select id="year-choice" onchange={choose}>
				{#each options as option (option.year)}
					<option value={String(option.year)} selected={option.year === report.year}>
						{option.label}
					</option>
				{/each}
			</select>
			<!-- The arrow is drawn here, not as a background, so that no image sits under the text. -->
			<svg
				class="chevron"
				width="12"
				height="8"
				viewBox="0 0 12 8"
				aria-hidden="true"
				focusable="false"
			>
				<path
					d="M1 1.5 6 6.5 11 1.5"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
				/>
			</svg>
		</div>
	</div>

	<p class="visually-hidden" role="status">{announcement}</p>

	<section aria-labelledby={`year-${report.year}`}>
		<h2 id={`year-${report.year}`}>{yearHeading(report)}</h2>

		<dl>
			{#each totalRows(report) as row (row.label)}
				<dt class={{ 'computer-only': row.computerOnly }}>{row.label}</dt>
				<dd class={{ 'computer-only': row.computerOnly }}>{row.value}</dd>
			{/each}
		</dl>

		{#if report.thresholds === null}
			<p>This year has no thresholds in the thresholds file, so it has no standing.</p>
		{:else}
			{#each report.tiers as tier (tier.tier)}
				{@const status = reportTierStatus(report, tier.tier)}
				<h3>{tierHeadline(tier)}</h3>
				{#if status !== null}
					<div class="status"><TierStatus {status} /></div>
				{/if}
				<ul>
					{#each tierLines(tier) as line (line)}
						<li>{line}</li>
					{/each}
				</ul>
			{/each}
			{#if flights.length > 0}
				<div class="flights computer-only">
					{#each flights as row, index (index)}
						<FlightChecks {row} />
					{/each}
				</div>
			{/if}
			{#if flown !== null}
				<div class="computer-only">
					<h3>{flown.heading}</h3>
					<ul>
						{#each flown.lines as line (line)}
							<li>{line}</li>
						{/each}
					</ul>
				</div>
			{/if}
		{/if}
	</section>
{/if}

<style>
	/*
		Direction A, Signage (AGENTS.md, Look and feel), as /pace draws it: each year hangs from a rule
		in the tab colour down its left, under its heading on a tab, upper case by CSS so that its words
		do not change. Every colour comes from a --mdt-* variable, and every text sits on a solid fill.

		RFC 2119 keywords; the capitals are load-bearing. Nothing here MAY give the page a fixed width
		or stop a line from wrapping, so that it never scrolls sideways on a phone (card #74). The one
		exception is the live region's `.visually-hidden` rule, which takes its line out of the flow
		and clips it to one pixel, so that it cannot widen the page.
	*/

	/* The line that says what day the page is as of. */
	h1 + p {
		color: var(--mdt-muted);
		font-size: var(--mdt-text-sm);
	}

	section {
		margin-block-end: var(--mdt-space-5);
		padding-inline-start: var(--mdt-space-4);
		border-inline-start: 4px solid var(--mdt-tab);
	}

	h2 {
		display: inline-block;
		margin-block: 0 var(--mdt-space-3);
		margin-inline-start: calc(-1 * var(--mdt-space-4));
		padding: 0.35rem 0.6rem;
		background: var(--mdt-tab);
		color: var(--mdt-on-tab);
		font-size: var(--mdt-text-sm);
		font-weight: 600;
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	/*
		The Year select, drawn as the flight form's select is (src/lib/components/FlightForm.svelte):
		global.css gives it its field colours, its 2px border in --mdt-field-border, 44px of height and
		the focus ring, and here it loses its native look, so that the contrast check judges what is
		painted, and keeps room for its arrow, an SVG beside the text, so that no image sits under it.
		It is no wider than its longest heading, and never wider than the page.
	*/
	.choice {
		margin-block: 0 var(--mdt-space-4);
	}

	label {
		display: block;
		margin-block-end: var(--mdt-space-1);
		font-weight: 600;
	}

	.select {
		position: relative;
		display: inline-block;
		max-inline-size: 100%;
	}

	select {
		appearance: none;
		padding-inline-end: 2.5rem;
	}

	option {
		background: var(--mdt-field);
		color: var(--mdt-ink);
	}

	.chevron {
		position: absolute;
		inset-inline-end: var(--mdt-space-3);
		top: 50%;
		margin-block-start: -0.25rem;
		fill: none;
		stroke: var(--mdt-ink);
		pointer-events: none;
	}

	/* Hidden from the eye but read by a screen reader, which display: none would stop. */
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

	/* The label and its value sit side by side, and wrap inside their own columns, so that the
	   page never scrolls sideways on a phone. The values are prose with numbers in it, not a table's
	   number column, so they MUST NOT be in tabular figures (card #122). */
	dl {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: var(--mdt-space-1) var(--mdt-space-4);
		margin: 0 0 var(--mdt-space-3);
	}

	dt {
		font-weight: 600;
	}

	dd {
		margin: 0;
		overflow-wrap: anywhere;
	}

	p {
		overflow-wrap: anywhere;
	}

	/* Each tier's verdict, over its margins. */
	h3 {
		margin-block: var(--mdt-space-4) var(--mdt-space-1);
		padding-block-start: var(--mdt-space-2);
		border-block-start: 1px solid var(--mdt-rule);
		font-size: var(--mdt-text-base);
		font-weight: 700;
	}

	/* A tier's badge and its line, between its heading and its detail lines. */
	.status {
		margin-block: var(--mdt-space-2);
	}

	/* The United-operated flights' checks, once for the year, under a rule as a tier is. */
	.flights {
		margin-block-start: var(--mdt-space-4);
		padding-block-start: var(--mdt-space-1);
		border-block-start: 1px solid var(--mdt-rule);
	}

	ul {
		margin-block: 0;
		padding-inline-start: 1.25rem;
	}

	li {
		margin-block: var(--mdt-space-1);
		overflow-wrap: anywhere;
	}

	/*
		Detail for planning, which shows only on a computer (AGENTS.md, Look and feel; card #141): the
		United-operated flights' row of the totals and their checks, the standing without the booked
		flights, and the words of the first line that name that standing. This is the one rule that
		hides them, at the breakpoint where /pace puts its years side by side, and each MUST carry the
		class. `display: none` hides them from a screen reader too, and takes their rules and their
		space with them.
	*/
	@media (width < 64rem) {
		.computer-only {
			display: none;
		}
	}
</style>
