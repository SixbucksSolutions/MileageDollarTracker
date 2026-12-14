<!--
	The root error page, shown for any page whose load fails (card #97).

	RFC 2119 keywords; the capitals are load-bearing.

	- It MUST show the error's message, so that no failure leaves a blank page. The messages come from
	  the loads and from `readJson` in src/lib/api-client.ts, and say what to do next. An error with
	  no message, or with SvelteKit's "Internal Error" for an error it did not expect, gets a message
	  that says what to do.
	- It MUST NOT show personal data. It shows only the status and the message, never the address,
	  which can hold a row's id.
-->
<script lang="ts">
	import { page } from '$app/state';

	// SvelteKit's own message for an error it did not expect, which says nothing a person can act on.
	const UNEXPECTED = 'Internal Error';

	const message = $derived(
		page.error?.message !== undefined &&
			page.error.message !== '' &&
			page.error.message !== UNEXPECTED
			? page.error.message
			: 'Something went wrong. Reload the page and try again.'
	);
</script>

<div class="error">
	<h1>Error {page.status}</h1>
	<p role="alert">{message}</p>
</div>

<!--
	The message is styled through :global inside the wrapper, never by a scoped selector of its own,
	because a scoped selector gives the paragraph a generated class, and src/routes/error-render.spec.ts
	pins its markup exactly. A colour MUST come from a --mdt-* variable. The message is marked by its
	bar and its weight as well as its colour.
-->
<style>
	.error :global(p) {
		max-width: 40rem;
		margin: 0;
		padding: var(--mdt-space-3) var(--mdt-space-4);
		border-inline-start: 4px solid var(--mdt-error);
		background: var(--mdt-surface);
		color: var(--mdt-error);
		font-weight: 600;
	}
</style>
