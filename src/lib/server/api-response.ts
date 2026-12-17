// What every endpoint under `/api/` has in common: problem JSON for every failure, the check that a
// body is JSON, and the answer to a method an endpoint does not have.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// - Every error answer from the API MUST be `application/problem+json` (RFC 9457), with `type`,
//   `title`, `status` and `detail`, and for a 400 an `errors` object keyed by field name.
// - An endpoint MUST wrap each handler in `api`, so that an `error()` thrown below it, such as the
//   404 from `parseFlightId`, is answered as problem JSON on the API while the pages keep SvelteKit's
//   own HTML 404. Anything else that is thrown MUST be answered with a 500 whose body has no stack,
//   no message and no database detail.
// - The API MUST NOT send CORS headers. A response built here has none, and nothing here answers a
//   preflight `OPTIONS` request with any. Without them a browser refuses a cross-site page's
//   attempt to read an answer, and the check for JSON below stops that page from writing, because
//   a cross-site form can only send form-encoded or plain text.
// - Every answer MUST say `no-store`, because it holds personal data.
// - A body MUST NOT be read past its endpoint's limit: `MAX_BODY_BYTES` for one flight, and a larger
//   one that the bulk import sets for itself. A request that declares more in `Content-Length` is
//   answered with 413 before its body is read, and one that has no `Content-Length`, or whose
//   `Content-Length` is wrong, is answered with 413 as soon as the bytes read pass the limit.
import { isHttpError, isRedirect, type RequestEvent } from '@sveltejs/kit';

/**
 * The most bytes of a request body the API reads. A flight's JSON is under a kilobyte, so this
 * leaves room for whitespace and says nothing to a client that sends a flight.
 */
export const MAX_BODY_BYTES = 64 * 1024;

/** The media type of an RFC 9457 error answer. */
export const PROBLEM_CONTENT_TYPE = 'application/problem+json';

/** The title of each status the API answers with, which is the status's reason phrase. */
const TITLES: Record<number, string> = {
	400: 'Bad Request',
	404: 'Not Found',
	405: 'Method Not Allowed',
	409: 'Conflict',
	413: 'Content Too Large',
	415: 'Unsupported Media Type',
	422: 'Unprocessable Content',
	500: 'Internal Server Error'
};

/** The headers every answer carries. */
function baseHeaders(): Headers {
	return new Headers({ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
}

/** The extra parts of a problem. */
export interface ProblemOptions {
	/** The problem's `type`, a URI that names the kind of problem. Without it, `about:blank`. */
	type?: string;
	/** For a 400, one message per field that failed, keyed by field name. */
	errors?: Record<string, string>;
	/** Headers to add, such as `Allow` on a 405. */
	headers?: Record<string, string>;
	/**
	 * Members to add to the body, as RFC 9457 allows, such as the bulk import's list of the flights
	 * it refused. A name that a problem already has is not replaced.
	 */
	extensions?: Record<string, unknown>;
}

/** Builds an `application/problem+json` answer. */
export function problem(status: number, detail: string, options: ProblemOptions = {}): Response {
	const headers = baseHeaders();
	headers.set('content-type', PROBLEM_CONTENT_TYPE);
	for (const [name, value] of Object.entries(options.headers ?? {})) headers.set(name, value);
	const body: Record<string, unknown> = {
		type: options.type ?? 'about:blank',
		title: TITLES[status] ?? 'Error',
		status,
		detail,
		...(options.errors === undefined ? {} : { errors: options.errors })
	};
	for (const [name, value] of Object.entries(options.extensions ?? {})) {
		if (!Object.hasOwn(body, name)) body[name] = value;
	}
	return new Response(JSON.stringify(body), { status, headers });
}

/** Builds a JSON answer. */
export function json(
	body: unknown,
	init: { status?: number; headers?: Record<string, string> } = {}
) {
	const headers = baseHeaders();
	headers.set('content-type', 'application/json');
	for (const [name, value] of Object.entries(init.headers ?? {})) headers.set(name, value);
	return new Response(JSON.stringify(body), { status: init.status ?? 200, headers });
}

/**
 * Builds a 200 answer that a browser saves as a file named `fileName`, such as an export, with
 * `Content-Disposition: attachment`. The name MUST be plain ASCII with no double quote, backslash or
 * control character, because it is sent as a quoted string as it is.
 */
export function attachment(body: string, contentType: string, fileName: string): Response {
	if (!/^[\x20-\x7e]+$/.test(fileName) || /["\\]/.test(fileName)) {
		throw new Error('The file name is not plain ASCII without quotes or backslashes.');
	}
	const headers = baseHeaders();
	headers.set('content-type', contentType);
	headers.set('content-disposition', `attachment; filename="${fileName}"`);
	return new Response(body, { status: 200, headers });
}

/** Builds a 204 answer, which has no body. */
export function noContent(): Response {
	return new Response(null, { status: 204, headers: baseHeaders() });
}

/**
 * Wraps a handler so that whatever it throws is answered as problem JSON: an `error()` keeps its
 * status and its message, and anything else is a 500 that says nothing about the cause. A redirect
 * is rethrown, because the API has none.
 */
export function api<E extends RequestEvent>(
	handler: (event: E) => Response | Promise<Response>
): (event: E) => Promise<Response> {
	return async (event) => {
		try {
			return await handler(event);
		} catch (thrown) {
			if (isRedirect(thrown)) throw thrown;
			if (isHttpError(thrown) && thrown.status < 500) {
				return problem(thrown.status, thrown.body.message);
			}
			// The log has the cause, for the person who runs the app. The answer has none of it.
			console.error(
				`API: ${event.request.method} ${event.url.pathname} failed with a 500.`,
				thrown
			);
			return problem(500, 'The server could not complete the request.');
		}
	};
}

/**
 * Makes the handler for every method an endpoint does not have: 405 with an `Allow` header that
 * lists exactly `allowed`. SvelteKit answers `HEAD` with the `GET` handler, so an endpoint with
 * `GET` lists `HEAD` too. A test compares the list with the endpoint's exports.
 */
export function methodNotAllowed(allowed: readonly string[]) {
	return api((event: RequestEvent) =>
		problem(405, `The ${event.request.method} method is not allowed here.`, {
			headers: { allow: allowed.join(', ') }
		})
	);
}

/** True when the request's `Content-Type` is `application/json`, with or without parameters. */
export function isJsonRequest(request: Request): boolean {
	const type = request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
	return type === 'application/json';
}

/**
 * Refuses a request whose body is not JSON with 415, before the body is read. It returns null when
 * the request is JSON.
 */
export function refuseNonJson(request: Request): Response | null {
	if (isJsonRequest(request)) return null;
	return problem(415, 'Send the body as application/json.');
}

/**
 * Reads the body as JSON, or returns the answer for a body that cannot be used: 413 when it is
 * larger than `maxBytes`, which is `MAX_BODY_BYTES` unless the endpoint sets its own, and 400 when
 * it is empty or not JSON. The size is checked against `Content-Length` before the body is read,
 * and against the bytes read while it is, so a `Content-Length` that is missing or wrong does not
 * let a large body through.
 */
export async function readJson(
	request: Request,
	maxBytes: number = MAX_BODY_BYTES
): Promise<{ ok: true; body: unknown } | { ok: false; response: Response }> {
	const tooLarge = () => problem(413, `The body is larger than ${maxBytes} bytes.`);

	const declared = request.headers.get('content-length');
	if (declared !== null && Number(declared) > maxBytes) {
		return { ok: false, response: tooLarge() };
	}

	const chunks: Uint8Array[] = [];
	let total = 0;
	try {
		const reader = request.body?.getReader();
		for (;;) {
			const chunk = await reader?.read();
			if (chunk === undefined || chunk.done) break;
			// The Worker's types give the body's chunks no type, so each one is checked to be bytes.
			if (!(chunk.value instanceof Uint8Array)) throw new TypeError('A chunk is not bytes.');
			total += chunk.value.byteLength;
			if (total > maxBytes) {
				await reader?.cancel();
				return { ok: false, response: tooLarge() };
			}
			chunks.push(chunk.value);
		}
	} catch {
		return { ok: false, response: problem(400, 'The body could not be read.') };
	}

	const bytes = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	try {
		return { ok: true, body: JSON.parse(new TextDecoder().decode(bytes)) as unknown };
	} catch {
		return { ok: false, response: problem(400, 'The body is not valid JSON.') };
	}
}
