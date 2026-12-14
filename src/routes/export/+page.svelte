<script lang="ts">
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { APP_NAME } from '#lib/app-name.ts';
	import {
		exportPath,
		flightsCsvExportPath,
		pqpActivityCsvExportPath,
		statusPath
	} from '#lib/api.ts';
	import { REDIRECT, sendRequest } from '#lib/api-client.ts';

	/*
		The export page (cards #77 and #131). RFC 2119 keywords; the capitals are load-bearing.

		- The three exports keep their order and words, and each MUST download the same file from the
		  same path as its link did before card #131.
		- The export MUST be fetched by the browser as a file: a temporary link with `download` is
		  clicked, so that the page never reads an export, keeps one in a variable, logs one or puts
		  one in the address, and never leaves. SvelteKit's router leaves a same-origin `download`
		  link to the browser.
		- A link's download cannot be watched from the page, so before the click the page MUST make
		  the footer's status read, through the same path and client helper, with `redirect: 'manual'`
		  and `cache: 'no-store'`, and MUST go on to the download only on a 200 (architect's ruling on
		  #131). It reads only the answer's status and type and MUST NOT keep its body. An opaque
		  redirect, which is an expired Access session, any other status and a network failure,
		  offline included, MUST each say so on the page and MUST leave the choice as it was.
		- After the download starts, the choice MUST go back to blank, which disables the button, and
		  the focus goes to the select. A click while the status read runs is ignored, so that a
		  double click gives one download; the button is not disabled for it, which would drop the
		  focus. The select is disabled while the read runs, so that the choice that downloads is
		  the one shown when the button was clicked.
		- A repeated failure MUST be said again: its alert is a new element each time.
	*/
	const EXPORTS = [
		{ path: resolve(exportPath()), label: 'Flights and PQP activity as JSON' },
		{ path: resolve(flightsCsvExportPath()), label: 'Flights as CSV' },
		{ path: resolve(pqpActivityCsvExportPath()), label: 'PQP activity as CSV' }
	] as const;

	const MESSAGES = {
		signedOut:
			'The export could not start, because the sign-in has expired. Reload the page to sign in again.',
		network:
			'The export could not start, because the server could not be reached. Check the connection and try again.',
		status: (status: number) =>
			`The export could not start, because the server answered with status ${status}. Try again in a moment, or reload the page.`,
		click: 'The export could not start. Reload the page and try again.'
	} as const;

	/** The chosen export's path, or '' while the blank option is chosen. */
	let chosen = $state('');
	let checking = $state(false);
	let failure = $state('');
	let select = $state<HTMLSelectElement>();

	/**
	 * Asks the API's status read whether a request would reach the Worker now, and returns the
	 * message for the answer, or null on a 200. Only the status and type are read.
	 */
	async function cannotStart(): Promise<string | null> {
		const response = await sendRequest(fetch, resolve(statusPath()), {
			method: 'GET',
			headers: { accept: 'application/json' },
			redirect: REDIRECT,
			cache: 'no-store'
		});
		if (response === null) return MESSAGES.network;
		const { status, type } = response;
		try {
			await response.body?.cancel();
		} catch {
			// The body is not wanted, so a failure to discard it changes nothing.
		}
		if (type === 'opaqueredirect') return MESSAGES.signedOut;
		return status === 200 ? null : MESSAGES.status(status);
	}

	/**
	 * Shows a failure. The message is taken off and put back after a tick, so that the alert is a
	 * new element and a screen reader says a repeated failure again.
	 */
	async function fail(message: string) {
		failure = '';
		await tick();
		failure = message;
	}

	async function createExport() {
		const path = chosen;
		// A click while the status read runs is ignored, so that a double click gives one download.
		if (checking || !EXPORTS.some((option) => option.path === path)) return;
		checking = true;
		try {
			const message = await cannotStart();
			if (message !== null) {
				await fail(message);
				return;
			}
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
			await fail(MESSAGES.click);
			return;
		} finally {
			checking = false;
		}
		failure = '';
		chosen = '';
		// The reset disables the button, which would drop the focus to the page, so it goes to the
		// select, where the next choice is made, once the select is enabled again.
		await tick();
		select?.focus();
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
			<select id="export-type" bind:value={chosen} bind:this={select} disabled={checking}>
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
<p id="export-hint" class="hint">Create Export works once an export type is chosen.</p>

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
