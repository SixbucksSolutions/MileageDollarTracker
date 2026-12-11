// Test support: a real R2 bucket, served by Miniflare's workerd, kept in memory.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// This file MUST NOT be imported by code that ships in the Worker.
import { Miniflare } from 'miniflare';
import { bindings } from 'cf/config';

/** A running Miniflare with one R2 bucket, and the means to empty and stop it. */
export type TestBucket = {
	/** The bucket, as the Worker's `BACKUPS` binding sees it. */
	bucket: R2Bucket;
	/** Deletes every object, so a test starts with an empty bucket. */
	empty: () => Promise<void>;
	/** Stops workerd. A test file MUST call it once, after its last test. */
	dispose: () => Promise<void>;
};

/** Starts Miniflare with an empty R2 bucket bound as `BACKUPS`. */
export async function startTestBucket(): Promise<TestBucket> {
	const miniflare = new Miniflare({
		workers: [
			{
				config: {
					name: 'test-bucket-host',
					compatibilityDate: '2026-12-09',
					env: { BACKUPS: bindings.r2({ name: 'test-backups' }) }
				},
				legacy: {
					serviceWorkerScript:
						'addEventListener("fetch", (event) => event.respondWith(new Response("ok")))'
				}
			}
		]
	});
	try {
		const bucket = (await miniflare.getR2Bucket('BACKUPS')) as unknown as R2Bucket;
		const empty = async () => {
			let cursor: string | undefined;
			do {
				const listed = await bucket.list({ cursor });
				if (listed.objects.length > 0) await bucket.delete(listed.objects.map(({ key }) => key));
				cursor = listed.truncated ? listed.cursor : undefined;
			} while (cursor !== undefined);
		};
		return { bucket, empty, dispose: () => miniflare.dispose() };
	} catch (error) {
		await miniflare.dispose();
		throw error;
	}
}
