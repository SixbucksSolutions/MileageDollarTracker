<script lang="ts">
	// Edit one PQP activity row. The form sends it through the API, with a `PUT` to the row. This page
	// offers no delete: a row is deleted only from the activity list, as a flight is deleted only from
	// the flight list.
	import { resolve } from '$app/paths';
	import { updateActivity } from '#lib/activity-client.ts';
	import type { ActivityFormValue } from '#lib/activity-form.ts';
	import { APP_NAME } from '#lib/app-name.ts';
	import ActivityForm from '#lib/components/ActivityForm.svelte';
	import type { PageProps } from './$types';

	let { data, params }: PageProps = $props();
</script>

<svelte:head>
	<title>Edit PQP activity – {APP_NAME}</title>
</svelte:head>

<p><a href={resolve('/activity')}>Back to PQP activity</a></p>

<h1>Edit PQP activity</h1>

<ActivityForm
	values={data.values}
	submitLabel="Save changes"
	save={(value: ActivityFormValue) => updateActivity(fetch, params.id, value)}
/>
