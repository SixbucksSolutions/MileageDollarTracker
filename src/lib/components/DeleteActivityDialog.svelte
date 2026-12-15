<script lang="ts">
	// The modal that confirms deleting one PQP activity row, opened from the activity list with
	// `open`. It follows `DeleteFlightDialog.svelte`, and each of its rules holds here.
	//
	// RFC 2119 keywords; the capitals are load-bearing.
	//
	// It is a native `<dialog>` opened with `showModal()`, so the browser traps focus and Escape
	// cancels it. Cancel has focus first and closes the dialog with nothing deleted. The list's Delete
	// buttons open it, and it is the only way to delete a row.
	//
	// Its Delete button sends `DELETE` to the row through the API. While that request is in flight the
	// Delete and Cancel buttons are disabled, a second click sends no second request and Escape is
	// cancelled. A browser does not always let a page cancel a second Escape, so the dialog MUST be
	// shown again if it is closed before the request has ended, and `open` MUST do nothing until then.
	// A 204 refreshes the list, closes the dialog and calls `ondeleted`. Any other answer shows a
	// message in the dialog, puts focus back on Delete and leaves the dialog open.
	import { flushSync, tick } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import {
		createActivityDeleteSubmitter,
		deleteActivity,
		handleActivityDeleteClick
	} from '#lib/activity-client.ts';
	import { formatActivityPqf, formatPqp } from '#lib/activity-display.ts';
	import DeleteButton from '#lib/components/DeleteButton.svelte';
	import type { PqpActivity } from '#lib/server/pqp-activity.ts';

	// `open` sets the row the dialog shows. `initial` is for a test that renders a dialog naming a
	// given row, and `open` overrides it. `ondeleted` is called after a delete has gone through and the
	// dialog has closed, so that the page can put focus somewhere, because the row that opened the
	// dialog is gone.
	let {
		activity: initial = null,
		ondeleted
	}: { activity?: PqpActivity | null; ondeleted?: () => void } = $props();

	let opened: PqpActivity | null = $state(null);
	const activity = $derived(opened ?? initial);

	// The ids MUST be unique per instance, so that a page with two dialogs keeps them apart.
	const id = $props.id();
	const titleId = `${id}-title`;
	const warningId = `${id}-warning`;
	const detailsId = `${id}-details`;

	let dialog: HTMLDialogElement | undefined = $state();
	let cancelButton: HTMLButtonElement | undefined = $state();
	let opener: HTMLElement | null = null;

	let busy = $state(false);
	let message = $state('');
	// True once a delete has gone through, which is the one close that happens during a request.
	let deleted = false;

	const submitter = createActivityDeleteSubmitter({
		remove: (activityId) => deleteActivity(fetch, activityId),
		// The list is read again first, so that the dialog closes on a list without the row, and a list
		// that fails to refresh leaves the dialog open with its message.
		onDeleted: async () => {
			await invalidateAll();
			deleted = true;
			dialog?.close();
			ondeleted?.();
		},
		onBusyChange: (value) => (busy = value)
	});

	async function remove() {
		const outcome = await handleActivityDeleteClick({
			activityId: activity?.id,
			submitter,
			setMessage: (next) => (message = next)
		});
		if (outcome.status === 'message') {
			// The Delete button was disabled during the request, so focus fell away from it.
			await tick();
			dialog?.querySelector<HTMLElement>('button.delete')?.focus();
		}
	}

	/**
	 * Shows the dialog for `next`, or changes nothing when the dialog is not ready, the browser has
	 * no `showModal` or a delete is in flight. `from` is the element that gets focus back when the
	 * dialog closes.
	 */
	export function open(next: PqpActivity, from: HTMLElement | null): void {
		if (dialog === undefined || typeof dialog.showModal !== 'function' || busy) return;
		deleted = false;
		opened = next;
		message = '';
		// The dialog's contents MUST exist before it is shown, so that Cancel can take focus.
		flushSync();
		opener = from;
		dialog.showModal();
		cancelButton?.focus();
	}

	function closed() {
		if (busy && !deleted) {
			// A close during the request is undone, so that the request's answer is shown.
			if (dialog !== undefined && !dialog.open) dialog.showModal();
			return;
		}
		// The row that opened the dialog is gone after a delete, and `ondeleted` places focus then.
		if (opener?.isConnected) opener.focus();
		opener = null;
	}
</script>

<!-- Focus starts on Cancel, so the description MUST carry the warning and the row's details. -->
<dialog
	bind:this={dialog}
	aria-labelledby={titleId}
	aria-describedby="{warningId} {detailsId}"
	onclose={closed}
	oncancel={(event) => {
		if (busy) event.preventDefault();
	}}
>
	{#if activity}
		<h2 id={titleId}>Delete this PQP activity?</h2>
		<p id={warningId}>This cannot be undone.</p>

		<dl id={detailsId}>
			<dt>Date</dt>
			<dd>{activity.activityDate}</dd>
			<dt>Description</dt>
			<dd>{activity.description}</dd>
			<dt>PQP</dt>
			<dd>{formatPqp(activity.pqpTenths)}</dd>
			<dt>PQF</dt>
			<dd>{formatActivityPqf(activity.pqf)}</dd>
		</dl>

		{#if message}
			<p class="error" role="alert">{message}</p>
		{/if}

		<p class="buttons">
			<!-- svelte-ignore a11y_autofocus -->
			<button
				type="button"
				autofocus
				bind:this={cancelButton}
				disabled={busy}
				onclick={() => dialog?.close()}
			>
				Cancel
			</button>
			<DeleteButton onclick={remove} disabled={busy}>{busy ? 'Deleting…' : 'Delete'}</DeleteButton>
		</p>
	{/if}
</dialog>

<style>
	dialog {
		padding: var(--mdt-space-4) var(--mdt-space-5);
		border: 2px solid var(--mdt-ink);
		max-width: min(30rem, calc(100vw - 2rem));
	}

	/* A rule under the dialog's heading, in the rule colour. Signal yellow is for the header rule, the
	   logo and the Fly more badge only. */
	h2 {
		margin-block-start: 0;
		padding-block-end: var(--mdt-space-2);
		border-block-end: 3px solid var(--mdt-rule);
	}

	dl {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: var(--mdt-space-1) var(--mdt-space-4);
	}

	dt {
		font-weight: 600;
	}

	dd {
		margin: 0;
		overflow-wrap: anywhere;
	}

	.buttons {
		display: flex;
		gap: var(--mdt-space-3);
	}

	.error {
		color: var(--mdt-error);
	}
</style>
