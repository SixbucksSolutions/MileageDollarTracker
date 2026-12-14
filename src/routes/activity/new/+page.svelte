<script lang="ts">
	// Add a PQP activity row. The form sends it through the API, with a `POST` to the collection.
	import { resolve } from '$app/paths';
	import { activityAdder } from '#lib/activity-client.ts';
	import { APP_NAME } from '#lib/app-name.ts';
	import ActivityForm from '#lib/components/ActivityForm.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// One `Idempotency-Key`, made when the form opens and sent on every attempt from it, so that
	// adding again after a lost answer cannot save the row twice. After an add the page goes on to
	// the list, so a form never needs a second key.
	const save = activityAdder(fetch);
</script>

<svelte:head>
	<title>Add PQP activity – {APP_NAME}</title>
</svelte:head>

<h1>Add PQP activity</h1>

<ActivityForm values={data.values} submitLabel="Add PQP activity" {save} />

<p><a href={resolve('/activity')}>Back to the activity list</a></p>
