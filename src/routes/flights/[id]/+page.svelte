<script lang="ts">
	// Edit and delete one flight. Both forms post without JavaScript: the edit form to `?/update`
	// and the delete form, which needs a ticked confirmation box, to `?/delete`.
	import { APP_NAME } from '#lib/app-name.ts';
	import FlightForm from '#lib/components/FlightForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>Edit flight | {APP_NAME}</title>
</svelte:head>

<!--
	The list page belongs to another story, so `resolve()` cannot type its route yet. The app has no
	base path, which makes a plain link correct. Switch to `resolve('/flights')` once the page exists.
-->
<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
<p><a href="/flights">Back to flights</a></p>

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
		<p class="error" role="alert">{form.deleteError}</p>
	{/if}
	<p>
		<label>
			<input type="checkbox" name="confirm" value="yes" required />
			Yes, delete this flight. This cannot be undone.
		</label>
	</p>
	<button type="submit">Delete flight</button>
</form>
