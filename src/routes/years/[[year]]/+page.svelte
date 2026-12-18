<script lang="ts">
	import { afterNavigate, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { APP_NAME } from '#lib/app-name.ts';
	import FlightChecks from '#lib/components/FlightChecks.svelte';
	import PaceBar from '#lib/components/PaceBar.svelte';
	import TierStatus from '#lib/components/TierStatus.svelte';
	import {
		reportFlightRows,
		reportTierBar,
		reportTierChance,
		reportTierStatus,
		reportTierToBook,
		reportTierWhatIfs
	} from '#lib/pace-display.ts';
	import {
		asOfText,
		countRows,
		flightCostsTable,
		flownSection,
		pqpProjection,
		pqpSum,
		shownYear,
		tierHeadline,
		tierLists,
		toBookList,
		yearHeading,
		yearOptions,
		type NumberList,
		type NumberRow
	} from '#lib/years-display.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// Where the page is. After a shallow `replaceState` it is that call's target, and after the back
	// button returns to such an entry SvelteKit gives it there too, while `page.url` and `page.params`
	// keep the address the page was loaded at. So the year MUST be read from here, not from them.
	let place = $derived(page.shallow ?? page);

	let report = $derived(shownYear(data.years, place.params?.year ?? null));
	let options = $derived(yearOptions(data.years));

	// What the polite live region says: nothing when the page is first shown, and the new year's
	// heading after each choice, so that a screen reader hears which year is now shown.
	let announcement = $state('');

	// A year's address is `/years/<yyyy>` (card #160). SvelteKit's shallow `replaceState` writes it: it
	// runs no load, so the API is not read again; it runs no navigation hook, so the layout's
	// new-version hook cannot turn it into a full page load; it leaves the focus and the scroll where
	// they are; and it adds no history entry, so the back button leaves the page rather than step back
	// through years, or from `/years/<yyyy>` to a `/years` that would send it forward again.
	function putAddress(year: number) {
		void replaceState(resolve('/years/[[year]]', { year: String(year) }), page.state);
	}

	// `/years`, and an address whose year the page does not have, go to the address of the year they
	// show. It runs after a navigation, because SvelteKit takes no `replaceState` before its first.
	afterNavigate(() => {
		announcement = '';
		if (report !== null && place.params?.year !== String(report.year)) putAddress(report.year);
	});

	// A choice of year shows that year at once, from the reports already loaded, and puts it in the
	// address (card #128), so that a reload, a link and a return by the back button keep it.
	function choose(event: Event & { currentTarget: HTMLSelectElement }) {
		const year = Number(event.currentTarget.value);
		const chosen = data.years.find((each) => each.year === year);
		if (!chosen) return;
		putAddress(year);
		announcement = yearHeading(chosen);
	}
</script>

<svelte:head>
	<title>Years – {APP_NAME}</title>
</svelte:head>

<!--
	A number and the words after it, which only a computer shows. Words with a figure in them have each
	part in a column of its own, so that the figure lines up with the figures of the rows around it
	(card #176), and a space between the parts, so that a screen reader reads them as one line.
-->
{#snippet number({ value, note }: NumberRow)}
	<span class="number">{value}</span>
	{#if typeof note === 'string'}
		<span class="computer-only">{note}</span>
	{:else if note !== null}
		<span class="computer-only figured">
			<span>{note.before}</span> <span class="figure">{note.figure}</span>
			<span>{note.after}</span>
			{#if note.cost !== undefined}
				<span class="about">{note.cost.words}</span> <span class="figure">{note.cost.figure}</span>
			{/if}
		</span>
	{/if}
{/snippet}

<!--
	Rows under a heading, as one term of a definition list: the heading, and under it a list of its own
	with a row for each number, so that a screen reader is told that the rows belong to the heading.
	The year's PQP, its projected PQP and its likely range, what is to book for a tier, the what-ifs and
	each tier's detail MUST all be drawn by it.
-->
{#snippet numberList({ heading, aligned, ruled, rows, tail }: NumberList)}
	<div>
		<dt>{heading}</dt>
		<dd>
			<dl
				class={[
					'numbers',
					{
						words: !aligned,
						ruled,
						figures: rows.some(({ note }) => note !== null && typeof note !== 'string'),
						costed: rows.some(
							({ note }) => note !== null && typeof note !== 'string' && note.cost !== undefined
						)
					}
				]}
			>
				{#each rows as row, index (row.label)}
					{@const total = ruled === true && index === rows.length - 1}
					<dt class={{ total }}>{row.label}:</dt>
					<dd class={{ total }}>{@render number(row)}</dd>
				{/each}
				{#if tail !== undefined}
					<dt class="tail">{tail.label}:</dt>
					<dd class="tail"><span class="number">{tail.value}</span></dd>
				{/if}
			</dl>
		</dd>
	</div>
{/snippet}

<h1>Years</h1>

{#if report === null}
	<p>No flights, PQP activity or thresholds yet.</p>
{:else}
	{@const flown = flownSection(report)}
	{@const flights = reportFlightRows(report)}
	{@const projection = pqpProjection(report)}
	{@const costs = flightCostsTable(report)}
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
		<!-- For a screen reader alone, because the select above already says the year to the eye. -->
		<h2 id={`year-${report.year}`} class="visually-hidden">{yearHeading(report)}</h2>

		<dl>
			{@render numberList(pqpSum(report))}
			{#each countRows(report, flights) as row (row.label)}
				<div class={['count', { 'computer-only': row.computerOnly }]}>
					<dt>{row.label}:</dt>
					<dd>{@render number(row)}</dd>
				</div>
			{/each}
		</dl>
		<!-- After the list and not in it, because a definition list takes only terms and definitions. -->
		{#each flights as row (row.label)}
			<div class="flights computer-only">
				<FlightChecks {row} />
			</div>
		{/each}
		<!-- After everything that is flown or booked, and next to the tiers, whose badges it explains. -->
		{#if projection !== null}
			<dl class="projection computer-only">
				{@render numberList(projection)}
			</dl>
		{/if}

		{#if report.thresholds === null}
			<p>This year has no thresholds in the thresholds file, so it has no standing.</p>
		{:else}
			{#each report.tiers as tier (tier.tier)}
				{@const status = reportTierStatus(report, tier.tier)}
				{@const bar = reportTierBar(report, tier.tier)}
				{@const toBook = reportTierToBook(report, tier.tier)}
				{@const chance = reportTierChance(report, tier.tier)}
				{@const whatIfs = reportTierWhatIfs(report, tier.tier)}
				<div class="part">
					{#if status === null}
						<h3>{tierHeadline(report, tier)}</h3>
					{:else}
						<TierStatus {status} {chance} heading />
					{/if}
					{#if bar !== null}
						<div class="bar"><PaceBar {...bar} /></div>
					{/if}
					{#if toBook !== null}
						<dl class="to-book computer-only">
							{@render numberList(toBookList(toBook))}
						</dl>
					{/if}
					{#if whatIfs !== null}
						<dl class="what-ifs computer-only">
							{@render numberList(whatIfs)}
						</dl>
					{/if}
					<dl class="detail computer-only">
						{#each tierLists(report, tier) as list (list.heading)}
							{@render numberList(list)}
						{/each}
					</dl>
				</div>
			{/each}
			{#if flown !== null}
				<div class="part computer-only">
					<h3>{flown.heading}</h3>
					<ul>
						{#each flown.lines as line (line)}
							<li>{line}</li>
						{/each}
					</ul>
				</div>
			{/if}
		{/if}
		<!-- Last, under everything that is there today, and only on a computer. -->
		{#if costs !== null}
			<div class="part computer-only costs">
				<h3 id={`costs-${report.year}`}>{costs.heading}</h3>
				<table aria-labelledby={`costs-${report.year}`}>
					<thead>
						<tr>
							<th scope="col"><span class="visually-hidden">Which flights</span></th>
							{#each costs.columns as column (column)}
								<th scope="col" class="end">{column}</th>
							{/each}
						</tr>
					</thead>
					<tbody>
						{#each costs.rows as row (row.label)}
							<tr>
								<th scope="row">{row.label}</th>
								<td class="num">{row.pqpPerDollar ?? ''}</td>
								<td class="num">{row.dollarsPerMile ?? ''}</td>
								<td class="num">{row.pqpPerFlight ?? ''}</td>
								<td class="end">{row.flights ?? ''}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</section>
{/if}

<style>
	/*
		Direction A, Signage (AGENTS.md, Look and feel). The page shows one year at a time, and the
		select says which, so the year has no tab and no rule down its left, as it has on /pace, and its
		text starts at the select's left edge (card #145). Every colour comes from a --mdt-* variable,
		and every text sits on a solid fill.

		RFC 2119 keywords; the capitals are load-bearing. Nothing here MAY give the page a fixed width
		or stop a line from wrapping, so that it never scrolls sideways on a phone (card #74). The one
		exception is the `.visually-hidden` rule, which takes the live region and the year's heading
		out of the flow and clips each to one pixel, so that neither can widen the page.
	*/

	/* The line that says what day the page is as of. */
	h1 + p {
		color: var(--mdt-muted);
		font-size: var(--mdt-text-sm);
	}

	section {
		margin-block-end: var(--mdt-space-5);
	}

	/*
		The Year select, drawn as the flight form's select is (src/lib/components/FlightForm.svelte):
		global.css gives it its field colours, its 2px border in --mdt-field-border, 44px of height and
		the focus ring, and here it loses its native look, so that the contrast check judges what is
		painted, and keeps room for its arrow, an SVG beside the text, so that no image sits under it.
		It is no wider than its longest heading, and never wider than the page.

		Where enlarged text leaves its label no room on one line, the label MUST wrap, at any size up to
		200% at 320 pixels, because the select clips what does not fit (card #151). Its
		lines are balanced, so that two lines break between the years and not inside the second. The
		arrow does not grow with the text, so its room stops growing at 48px, and the label gets the
		rest.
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
		padding-inline-end: min(2.5rem, 48px);
		white-space: normal;
		text-wrap: balance;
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

	/* The year's totals, and a tier's PQP. Space between parts is above a part only. */
	dl {
		margin: 0;
	}

	/* The heading of a number list, a little heavier than the labels under it. */
	dt {
		font-weight: 700;
	}

	.numbers dt,
	.count dt {
		font-weight: 600;
	}

	dd {
		margin: 0;
		overflow-wrap: anywhere;
	}

	/*
		Numbers that a reader compares (AGENTS.md, Look and feel; card #143): indented under their
		heading, each label beside its number, and the numbers' right edges level. A value takes the
		second and the third columns as a subgrid, its number in the second and the words after it in
		the third, so that the words never move a number. Where a window has no room the labels and
		the numbers wrap inside their columns rather than scroll the page sideways.
	*/
	.numbers {
		display: grid;
		grid-template-columns: auto auto minmax(0, 1fr);
		gap: var(--mdt-space-1) var(--mdt-space-4);
		margin-block-start: var(--mdt-space-1);
		padding-inline-start: var(--mdt-space-5);
	}

	.numbers dt {
		overflow-wrap: anywhere;
	}

	.numbers dd {
		display: grid;
		grid-column: 2 / -1;
		grid-template-columns: subgrid;
	}

	.numbers .number {
		text-align: end;
	}

	/*
		Such a number is in tabular figures, so that its digits line up with those above it (card #146).
		Only the number itself MAY have them: a label, the words after a number, a list whose rows are
		words, a count and a date MUST NOT (card #122).
	*/
	.numbers:not(.words) .number {
		font-variant-numeric: tabular-nums;
	}

	/*
		No words after a number show at these widths, so there is no third column, whose gap would take
		room that a number needs: with enlarged text the number broke in the middle.
	*/
	@media (width < 64rem) {
		.numbers {
			grid-template-columns: auto auto;
			justify-content: start;
		}
	}

	/*
		A list whose words after a number have a figure in them, such as the typical PQP of what is to
		book (card #176): the words before the figure, the figure and the words after it each take a
		column of their own, inside the value's subgrid, so that the figures' right edges are level and
		the words before them start level. They are a word space apart. Under 1024 pixels the words do
		not show, so nothing here applies.
	*/
	@media (width >= 64rem) {
		.numbers.figures {
			grid-template-columns: auto auto auto auto minmax(0, 1fr);
		}

		.numbers.costed {
			grid-template-columns: auto auto auto auto minmax(0, 1fr) auto auto;
			inline-size: fit-content;
			max-inline-size: 100%;
		}

		.figured {
			display: grid;
			grid-column: 2 / -1;
			grid-template-columns: subgrid;
			column-gap: var(--mdt-space-1);
		}

		/* The figure, a number that a reader compares, in tabular figures as a number is (card #146). */
		.figured .figure {
			text-align: end;
			font-variant-numeric: tabular-nums;
		}

		/*
			What a cabin's trips cost (card #186): `about` in a column of its own, a little apart from the
			words before it, and the amount, a figure as the typical PQP is, in the last. A row with no cost
			leaves both columns empty, and a list with no cost has no such columns, whose gaps would take room. The list is as wide as its content, so that they stand beside the
			words and not at the page's edge, and never wider than the page: the words after the typical
			PQP are the one column that gives way, so that they still wrap where the window has no room.
		*/
		.figured .about {
			margin-inline-start: var(--mdt-space-3);
		}
	}

	/*
		The rule between the rows of a sum and what they add up to, under the labels and under the
		numbers, with the columns' gap between the two. It has the space of a row's gap on each side.
	*/
	.ruled dt.total,
	.ruled dd.total .number {
		padding-block-start: var(--mdt-space-1);
		border-block-start: 1px solid var(--mdt-muted);
	}

	/*
		A row after a list's rows and not part of them, such as the likely range under the projected PQP
		(card #173): its value starts where the numbers' column starts and takes the rest of the row, so
		that it never widens that column. Its figures are tabular, as the numbers above it are, by the
		rule for them below.
	*/
	.numbers .tail .number {
		grid-column: 1 / -1;
		text-align: start;
	}

	/* A list whose rows are words has no numbers to line up, so each takes the whole of its row. */
	.numbers.words .number {
		grid-column: 1 / -1;
		text-align: start;
	}

	/*
		A count, which is not part of the sum above it: its label, its number, and the words after it
		as far from the number as a number list has them.
	*/
	.count,
	.count dd {
		display: flex;
		flex-wrap: wrap;
	}

	.count {
		column-gap: var(--mdt-space-2);
		margin-block-start: var(--mdt-space-1);
	}

	.count dd {
		column-gap: var(--mdt-space-4);
	}

	p {
		overflow-wrap: anywhere;
	}

	/* The line of a year that has no thresholds, under its totals. */
	section > p {
		margin-block: var(--mdt-space-4) 0;
	}

	/*
		A row of the United-operated flights' checks, which closes the year's totals. It is as far under
		the row above it as a count is, less the space that FlightChecks has above itself.
	*/
	.flights {
		margin-block-start: calc(var(--mdt-space-1) - var(--mdt-space-3));
	}

	/* The projected PQP, apart from the totals above it, which are flown or booked. */
	.projection {
		margin-block-start: var(--mdt-space-4);
	}

	/* Each tier and the standing without the booked flights, under a rule. */
	.part {
		margin-block-start: var(--mdt-space-4);
		padding-block-start: var(--mdt-space-4);
		border-block-start: 1px solid var(--mdt-rule);
	}

	/* A tier's verdict in words, and the heading of the standing without the booked flights. */
	h3 {
		margin: 0;
		font-size: var(--mdt-text-base);
		font-weight: 700;
	}

	/*
		A tier's bar, under its badge and line at every width. It takes its width from this box, which
		MUST stay a block as wide as the page: in a box that shrinks to fit, the bar would shrink.
	*/
	.bar {
		margin-block-start: var(--mdt-space-2);
	}

	/*
		What is to book for a tier to reach Safe or stay so, under the bar whose mark it names, and then
		each tier's chance with one more trip in each cabin (card #173), and then what each path of the
		tier needs and has, each path under the one before it.
	*/
	.to-book,
	.what-ifs,
	.detail {
		margin-block-start: var(--mdt-space-2);
	}

	.detail > div + div {
		margin-block-start: var(--mdt-space-1);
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
		A year's flight costs (card #186), a table in direction A under the rest of what a computer shows:
		global.css gives it its navy header row, its stripes and its rules. The columns of numbers are
		right-aligned, so that their order of magnitude shows, and their figures are tabular, which only
		the numbers themselves have (AGENTS.md, Look and feel; card #146). A cell with nothing behind it
		is empty. The table is as wide as its columns, and wraps rather than scroll the page.
	*/
	.costs table {
		margin-block-start: var(--mdt-space-2);
		max-inline-size: 100%;
	}

	.costs tbody th {
		font-weight: 700;
	}

	.costs :is(th, td).end {
		text-align: end;
	}

	.costs td.num {
		text-align: end;
		font-variant-numeric: tabular-nums;
	}

	/*
		Detail for planning, which shows only on a computer (AGENTS.md, Look and feel; cards #141 and
		#143): the United-operated flights, as checks or as a count, the words after a total that say
		how much of it is booked, the projected PQP and its likely range, what is to book for a tier, the
		what-ifs (card #173), each tier's detail, the standing without the booked flights, and the words
		of the first line that name that standing. This is the one rule of this page that hides them, at the breakpoint where /pace puts its years side by side,
		and each MUST carry the class. A tier's chance beside its badge is the one exception, which
		TierStatus.svelte hides at the same breakpoint by a rule of its own. `display: none` hides them from a screen reader too, and takes
		their rules and their space with them.
	*/
	@media (width < 64rem) {
		.computer-only {
			display: none;
		}
	}
</style>
