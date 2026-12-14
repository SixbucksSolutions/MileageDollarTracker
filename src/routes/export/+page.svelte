<script lang="ts">
	import { resolve } from '$app/paths';
	import { APP_NAME } from '#lib/app-name.ts';
	import { exportPath, flightsCsvExportPath, pqpActivityCsvExportPath } from '#lib/api.ts';

	/*
		The export page (cards #77 and #131). RFC 2119 keywords; the capitals are load-bearing.

		- The three exports keep their order and words, and each MUST download the same file from the
		  same path as its link did before card #131.
		- The export MUST be fetched by the browser as a file: a temporary link with `download` is
		  clicked, so that the page never reads an export, keeps one in a variable, logs one or puts
		  one in the address, and never leaves. SvelteKit's router leaves a same-origin `download`
		  link to the browser.
		- After the download starts, the choice MUST go back to blank, which disables the button. A
		  download that cannot start MUST say so and MUST leave the choice as it was.
	*/
	const EXPORTS = [
		{ path: resolve(exportPath()), label: 'Flights and PQP activity as JSON' },
		{ path: resolve(flightsCsvExportPath()), label: 'Flights as CSV' },
		{ path: resolve(pqpActivityCsvExportPath()), label: 'PQP activity as CSV' }
	] as const;

	/** The chosen export's path, or '' while the blank option is chosen. */
	let chosen = $state('');
	let failure = $state('');

	function createExport() {
		const path = chosen;
		failure = '';
		if (!EXPORTS.some((option) => option.path === path)) return;
		// A browser that knows it is offline cannot start the download, and would say so only in its
		// own list of downloads.
		if (navigator.onLine === false) {
			failure =
				'The export could not start, because this device is offline. Try again when it is online.';
			return;
		}
		try {
			const link = document.createElement('a');
			link.href = path;
			link.download = '';
			link.hidden = true;
			document.body.appendChild(link);
			try {
				link.click();
			} finally {
				link.remove();
			}
		} catch {
			failure = 'The export could not start. Reload the page and try again.';
			return;
		}
		chosen = '';
	}
</script>

<svelte:head>
	<title>Export – {APP_NAME}</title>
</svelte:head>

<h1>Export</h1>

<p>
	Choose a type, then Create Export downloads a file of every saved flight or PQP activity row, as
	of now.
</p>

<div class="controls">
	<div class="field">
		<label for="export-type">Export type</label>
		<div class="select">
			<select id="export-type" bind:value={chosen}>
				<option value=""></option>
				{#each EXPORTS as option (option.path)}
					<option value={option.path}>{option.label}</option>
				{/each}
			</select>
			<!-- The arrow is drawn here, not as a background, so that no image sits under the text. -->
			<svg class="chevron" viewBox="0 0 12 8" aria-hidden="true" focusable="false">
				<path d="M1 1.5 6 6.5 11 1.5" />
			</svg>
		</div>
	</div>
	<button
		type="button"
		class="primary"
		disabled={chosen === ''}
		aria-describedby="export-hint"
		onclick={createExport}
	>
		Create Export
	</button>
</div>
<p id="export-hint" class="hint">Choose an export type first.</p>

{#if failure}
	<p class="error" role="alert">{failure}</p>
{/if}

<style>
	/*
		The select and the button are drawn as the forms' are, from the variables of global.css: side
		by side on a wide window, and the button under the select where they do not fit. Each is at
		least 44px high.
	*/
	.controls {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: var(--mdt-space-3);
		margin-block-end: var(--mdt-space-2);
	}

	.field {
		display: flex;
		flex: 0 1 22rem;
		flex-direction: column;
		gap: var(--mdt-space-1);
		min-width: 0;
	}

	label {
		font-weight: 600;
	}

	/*
		The select is drawn from the variables, with no native appearance, so that the contrast check
		judges what is painted. Its arrow is an SVG beside the text, in the padding that the select
		keeps for it, so that no image sits under the text.
	*/
	.select {
		position: relative;
		max-width: 100%;
	}

	select {
		width: 100%;
		appearance: none;
		padding-inline-end: 2.5rem;
	}

	option {
		background: var(--mdt-field);
		color: var(--mdt-ink);
	}

	.chevron {
		position: absolute;
		inset-inline-end: var(--mdt-space-3);
		top: 50%;
		width: 0.75rem;
		height: 0.5rem;
		margin-block-start: -0.25rem;
		fill: none;
		stroke: var(--mdt-ink);
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
		pointer-events: none;
	}

	button {
		appearance: none;
		min-height: 2.75rem;
	}

	.hint {
		color: var(--mdt-muted);
	}

	/*
		An error is marked by more than its colour: a bar beside it, a warning sign before it and
		bold text. The sign is generated with an empty alternative text.
	*/
	.error {
		padding-inline-start: var(--mdt-space-2);
		border-inline-start: 4px solid var(--mdt-error);
		color: var(--mdt-error);
		font-weight: 600;
	}

	.error::before {
		content: '\26A0\FE0E\00A0';
		content: '\26A0\FE0E\00A0' / '';
	}
</style>
