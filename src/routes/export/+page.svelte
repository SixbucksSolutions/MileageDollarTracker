<script lang="ts">
	import { resolve } from '$app/paths';
	import { APP_NAME } from '#lib/app-name.ts';
	import { exportPath, flightsCsvExportPath, pqpActivityCsvExportPath } from '#lib/api.ts';
</script>

<svelte:head>
	<title>Export – {APP_NAME}</title>
</svelte:head>

<h1>Export</h1>

<p>Each link downloads a file of every saved flight or PQP activity row, as of now.</p>

<ul>
	<li><a href={resolve(exportPath())} download>Flights and PQP activity as JSON</a></li>
	<li><a href={resolve(flightsCsvExportPath())} download>Flights as CSV</a></li>
	<li><a href={resolve(pqpActivityCsvExportPath())} download>PQP activity as CSV</a></li>
</ul>
