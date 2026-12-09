<script lang="ts">
	// Edit and delete one flight. Both forms post without JavaScript: the edit form to `?/update`
	// and the delete form, which needs a ticked confirmation box, to `?/delete`.
	import { resolve } from '$app/paths';
	import { APP_NAME } from '#lib/app-name.ts';
	import DeleteButton from '#lib/components/DeleteButton.svelte';
	import FlightForm from '#lib/components/FlightForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const id = $props.id();
	const deleteErrorId = `${id}-delete-error`;
</script>

<svelte:head>
	<title>Edit flight – {APP_NAME}</title>
</svelte:head>

<p><a href={resolve('/flights')}>Back to flights</a></p>

<h1>Edit flight</h1>

<!-- After a failed update the form shows what was submitted, not what is saved. -->
{#if form?.errors && form.values}
	<FlightForm
		values={form.values}
		errors={form.errors}
		submitLabel="Save changes"
		action="?/update"
	/>
{:else}
	<FlightForm values={data.values} submitLabel="Save changes" action="?/update" />
{/if}

<h2>Delete flight</h2>

<form method="POST" action="?/delete">
	{#if form?.deleteError}
		<p id={deleteErrorId} class="error" role="alert">{form.deleteError}</p>
	{/if}
	<p>
		<label>
			<input
				type="checkbox"
				name="confirm"
				value="yes"
				required
				aria-invalid={form?.deleteError ? 'true' : undefined}
				aria-describedby={form?.deleteError ? deleteErrorId : undefined}
			/>
			Yes, delete this flight. This cannot be undone.
		</label>
	</p>
	<DeleteButton>Delete flight</DeleteButton>
</form>

<style>
	.error {
		color: #b00020;
	}

	[aria-invalid='true'] {
		outline: 2px solid #b00020;
	}
</style>
