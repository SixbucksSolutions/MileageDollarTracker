<script lang="ts">
	// Make a ticket: one base airfare, split across the flights picked from those that have no ticket yet
	// (card #184, epic v1.07). The form sends it through the API, with a `POST` to the ticket collection.
	import { resolve } from '$app/paths';
	import { APP_NAME } from '#lib/app-name.ts';
	import TicketForm from '#lib/components/TicketForm.svelte';
	import { ticketAdder } from '#lib/ticket-client.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// One `Idempotency-Key`, made when the page opens and sent on every attempt from it, so that saving
	// again after a lost answer cannot make the ticket twice. After a save the page goes on to the
	// flight list, so a page never needs a second key.
	const save = ticketAdder(fetch);
</script>

<svelte:head>
	<title>New ticket – {APP_NAME}</title>
</svelte:head>

<p><a href={resolve('/flights')}>Back to flights</a></p>

<h1>New ticket</h1>

<TicketForm
	flights={data.flights}
	airfare=""
	picked={[]}
	submitLabel="Save ticket"
	source="from flights with no ticket yet"
	{save}
/>
