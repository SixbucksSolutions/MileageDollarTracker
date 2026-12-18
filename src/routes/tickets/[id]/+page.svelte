<script lang="ts">
	// Change or delete one ticket (card #184, epic v1.07). The form sends the change through the API, with
	// a `PUT` to the ticket, and its Delete button opens a dialog that sends a `DELETE` and goes back to
	// the flight list. A ticket loses all its flights only by being deleted: a change MUST list at least one.
	import { resolve } from '$app/paths';
	import { APP_NAME } from '#lib/app-name.ts';
	import DeleteTicketDialog from '#lib/components/DeleteTicketDialog.svelte';
	import TicketForm from '#lib/components/TicketForm.svelte';
	import { updateTicket } from '#lib/ticket-client.ts';
	import { airfareText } from '#lib/ticket-form.ts';
	import type { TicketInput } from '#lib/ticket-json.ts';
	import type { PageProps } from './$types';

	let { data, params }: PageProps = $props();

	// The dialog's `open`, typed here because ESLint cannot see the types a `.svelte` file exports.
	let dialog: { open(from: HTMLElement | null): void } | undefined = $state();

	// A ticket's flights that the page offers, ticked to start with.
	let picked = $derived(
		data.ticket.flights
			.map((flight) => flight.id)
			.filter((id) => data.flights.some((flight) => flight.id === id))
	);
</script>

<svelte:head>
	<title>Ticket – {APP_NAME}</title>
</svelte:head>

<p><a href={resolve('/flights')}>Back to flights</a></p>

<h1>Edit ticket</h1>

{#key data.ticket.id}
	<TicketForm
		flights={data.flights}
		airfare={airfareText(data.ticket.airfareCents)}
		{picked}
		submitLabel="Save changes"
		source="its own and those with no ticket yet"
		save={(value: TicketInput) => updateTicket(fetch, params.id, value)}
	>
		{#snippet actions()}
			<button type="button" onclick={(event) => dialog?.open(event.currentTarget)}>
				Delete ticket
			</button>
		{/snippet}
	</TicketForm>

	<DeleteTicketDialog
		bind:this={dialog}
		ticket={{
			id: data.ticket.id,
			airfareCents: data.ticket.airfareCents,
			flights: data.ticket.flights.length
		}}
	/>
{/key}
