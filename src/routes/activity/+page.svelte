<script lang="ts">
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { describeActivity, formatActivityPqf, formatPqp } from '#lib/activity-display.ts';
	import { APP_NAME } from '#lib/app-name.ts';
	import DeleteActivityDialog from '#lib/components/DeleteActivityDialog.svelte';
	import type { PqpActivity } from '#lib/server/pqp-activity.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// The dialog's `open`, typed here because ESLint cannot see the types a `.svelte` file exports.
	let dialog: { open(activity: PqpActivity, from: HTMLElement | null): void } | undefined =
		$state();

	let heading: HTMLHeadingElement | undefined = $state();
	let announcement = $state('');

	// A click on a Delete button opens the dialog, which is the only way to delete a row. It does
	// nothing when the dialog is not ready.
	function openDialog(event: MouseEvent & { currentTarget: HTMLButtonElement }, row: PqpActivity) {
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

<p><a href={resolve('/activity/new')}>Add PQP activity</a></p>

{#if data.activity.length === 0}
	<p>No PQP activity yet. <a href={resolve('/activity/new')}>Add the first one</a>.</p>
{:else}
	<!-- A scrolling region takes focus, so that a keyboard can scroll it. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div class="scroller" role="region" aria-labelledby="activity-caption" tabindex="0">
		<table>
			<caption id="activity-caption">Every PQP activity row, newest date first</caption>
			<thead>
				<tr>
					<th scope="col">Date</th>
					<th scope="col">Description</th>
					<th scope="col">PQP</th>
					<th scope="col">PQF</th>
					<th scope="col">Actions</th>
				</tr>
			</thead>
			<tbody>
				{#each data.activity as row (row.id)}
					<tr>
						<th scope="row">{row.activityDate}</th>
						<td>{row.description}</td>
						<td>{formatPqp(row.pqpTenths)}</td>
						<td>{formatActivityPqf(row.pqf)}</td>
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
		</table>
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

	table {
		border-collapse: collapse;
	}

	caption {
		text-align: start;
		margin-block-end: 0.5rem;
	}

	.action {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 2.5rem;
		min-height: 2.5rem;
		color: inherit;
		border-radius: 0.25rem;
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
		background: #eee;
	}

	.action:focus-visible {
		outline: 3px solid #1a56db;
		outline-offset: 1px;
	}

	/* The table scrolls sideways inside this box, so that the page never does. The box takes focus,
	   so that a keyboard can scroll it. */
	.scroller {
		max-width: 100%;
		overflow-x: auto;
	}

	.scroller:focus-visible {
		outline: 3px solid #3b8ff0;
		outline-offset: 2px;
	}

	/* No heading or cell wraps. */
	th,
	td {
		white-space: nowrap;
		padding: 0.25rem 0.75rem;
		text-align: start;
		border-block-end: 1px solid #ccc;
	}
</style>
