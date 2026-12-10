<script lang="ts">
	// Add a PQP activity row. The form sends it through the API, with a `POST` to the collection.
	import { resolve } from '$app/paths';
	import { createActivity } from '#lib/activity-client.ts';
	import type { ActivityFormValue } from '#lib/activity-form.ts';
	import { APP_NAME } from '#lib/app-name.ts';
	import ActivityForm from '#lib/components/ActivityForm.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>Add PQP activity – {APP_NAME}</title>
</svelte:head>

<h1>Add PQP activity</h1>

<ActivityForm
	values={data.values}
	submitLabel="Add PQP activity"
	save={(value: ActivityFormValue) => createActivity(fetch, value)}
/>

<p><a href={resolve('/activity')}>Back to the activity list</a></p>
