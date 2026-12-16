<script lang="ts">
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import {
		describeActivity,
		formatActivityPqf,
		formatAnnualRecurring,
		formatPqpCell
	} from '#lib/activity-display.ts';
	import { APP_NAME } from '#lib/app-name.ts';
	import DeleteActivityDialog from '#lib/components/DeleteActivityDialog.svelte';
	import ListTable from '#lib/components/ListTable.svelte';
	import { groupByYear } from '#lib/components/list-table.ts';
	import type { ActivityRow } from '#lib/activity-reads.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// The dialog's `open`, typed here because ESLint cannot see the types a `.svelte` file exports.
	let dialog: { open(activity: ActivityRow, from: HTMLElement | null): void } | undefined =
		$state();

	let heading: HTMLHeadingElement | undefined = $state();

	// The rows in a body per calendar year (card #129).
	let years = $derived(groupByYear(data.activity, (row) => row.activityDate));
	let announcement = $state('');

	// A click on a Delete button opens the dialog, which is the only way to delete a row. It does
	// nothing when the dialog is not ready.
	function openDialog(event: MouseEvent & { currentTarget: HTMLButtonElement }, row: ActivityRow) {
		announcement = '';
		dialog?.open(row, event.currentTarget);
	}

	// A delete removes the row whose button had focus, so focus goes to the heading, which stays, and
	// a polite live region says what happened.
	async function deleted() {
		announcement = 'PQP activity deleted.';
		await tick();
		heading?.focus();
	}
</script>

<svelte:head>
	<title>PQP activity – {APP_NAME}</title>
</svelte:head>

<!-- The heading takes focus after a delete, which removes the button that had it. -->
<h1 tabindex="-1" bind:this={heading}>PQP activity</h1>

<p class="visually-hidden" role="status">{announcement}</p>

<p>PQP that does not come from a United flight, such as a purchase, card spend or starter PQP.</p>

<div class="actions-bar">
	<a class="button primary" href={resolve('/activity/new')}>Add PQP activity</a>
</div>

{#if data.activity.length === 0}
	<p>No PQP activity yet. <a href={resolve('/activity/new')}>Add the first one</a>.</p>
{:else}
	<!-- A scrolling region takes focus, so that a keyboard can scroll it. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div class="scroller" role="region" aria-labelledby="activity-caption" tabindex="0">
		<ListTable>
			<caption id="activity-caption">Every PQP activity row, newest date first</caption>
			<thead>
				<tr>
					<th scope="col" class="mid">Year</th>
					<th scope="col" class="mid">Date</th>
					<!-- Description is prose of any length: it is left-aligned, and takes the rest of the
					     table's width, so that every other column is as wide as its content (card #129). -->
					<th scope="col" class="fill">Description</th>
					<th scope="col" class="num">PQP</th>
					<th scope="col" class="mid">PQF</th>
					<!-- The annual recurring mark (card #153), on a computer's width only. -->
					<th scope="col" class="mid annual">Annual</th>
					<th scope="col">Actions</th>
				</tr>
			</thead>
			{#each years as group, index (index)}
				<tbody>
					{#each group.rows as row, place (row.id)}
						<tr>
							{#if place === 0}
								<th scope="rowgroup" rowspan={group.rows.length} class="mid year">
									{group.year}
								</th>
							{/if}
							<th scope="row" class="mid">{row.activityDate}</th>
							<td>{row.description}</td>
							<td class="num">{formatPqpCell(row.pqpTenths)}</td>
							<td class="mid">{formatActivityPqf(row.pqf)}</td>
							<td class="mid annual">{formatAnnualRecurring(row.annualRecurring)}</td>
							<td>
								<a
									class="action"
									href={resolve('/activity/[id]', { id: row.id })}
									title="Edit"
									aria-label={`Edit ${describeActivity(row)}`}
								>
									<svg
										viewBox="0 0 24 24"
										width="20"
										height="20"
										fill="none"
										stroke="currentColor"
										stroke-width="2"
										stroke-linecap="round"
										stroke-linejoin="round"
										aria-hidden="true"
										focusable="false"
									>
										<path d="M12 20h9" />
										<path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" />
									</svg>
								</a>
								<button
									type="button"
									class="action"
									title="Delete"
									aria-label={`Delete ${describeActivity(row)}`}
									onclick={(event) => openDialog(event, row)}
								>
									<svg
										viewBox="0 0 24 24"
										width="20"
										height="20"
										fill="none"
										stroke="currentColor"
										stroke-width="2"
										stroke-linecap="round"
										stroke-linejoin="round"
										aria-hidden="true"
										focusable="false"
									>
										<path d="M3 6h18" />
										<path d="M8 6V4h8v2" />
										<path d="M19 6l-1 14H6L5 6" />
										<path d="M10 11v6" />
										<path d="M14 11v6" />
									</svg>
								</button>
							</td>
						</tr>
					{/each}
				</tbody>
			{/each}
		</ListTable>
	</div>

	<DeleteActivityDialog bind:this={dialog} ondeleted={deleted} />
{/if}

<style>
	h1:focus {
		outline: none;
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

	/* The page's actions, as buttons: the first is primary (global.css draws both). */
	.actions-bar {
		display: flex;
		flex-wrap: wrap;
		gap: var(--mdt-space-2);
		margin-block-end: var(--mdt-space-4);
	}

	/* A 32px target for the Edit link and the Delete button, drawn in the text colour. */
	.action {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 32px;
		height: 32px;
		color: var(--mdt-ink);
		border-radius: var(--mdt-radius);
	}

	.action + .action {
		margin-inline-start: var(--mdt-space-1);
	}

	/* Each 20px glyph is centred in its 32px target, so the first glyph would start 6px inside the
	   cell's content. This margin moves the first target out by that much, into the cell's padding,
	   so that its glyph starts at the Actions header's text and the gap before the column matches the
	   others (card #129). The target keeps its 32px. The last target ends at the cell's content edge,
	   with no such margin, so that its focus ring stays inside the cell's padding and is not clipped
	   by the scrolling box when Actions is the table's last column. */
	.action:first-child {
		margin-inline-start: calc((20px - 32px) / 2);
	}

	/* A button starts with a border, a background, padding and its own font. Reset them, so that it
	   looks like the Edit link beside it. */
	button.action {
		margin: 0;
		padding: 0;
		border: 0;
		background: none;
		font: inherit;
		cursor: pointer;
	}

	.action:hover {
		background: var(--mdt-hover);
	}

	.action:focus-visible {
		outline: 3px solid var(--mdt-focus);
		outline-offset: 1px;
	}

	/* The table scrolls sideways inside this box, so that the page never does. The box takes focus,
	   so that a keyboard can scroll it. */
	.scroller {
		max-width: 100%;
		overflow-x: auto;
	}

	.scroller:focus-visible {
		outline: 3px solid var(--mdt-focus);
		outline-offset: 2px;
	}

	/* The table's cells, their alignment by the classes mid and num, the year's cell and the spacing
	   between columns are ListTable's (card #129). PQP alone is a number a reader compares, so it
	   alone has the class num. PQF and Annual are Yes or No, so they are centred, as PQF is on the
	   flight list. */

	/* RFC 2119 keywords; the capitals are load-bearing. A phone MUST NOT scroll the list further
	   sideways for the Annual column (card #153), so it is drawn from a computer's width up, the width
	   at which /years and /pace add their detail. The mark is on the row's edit page at every width. */
	@media (width < 64rem) {
		.annual {
			display: none;
		}
	}
</style>
