// Runs scripts/ensure-backup-bucket.sh against a fake `npx --no cf`, which keeps a fictional
// bucket's state in files, so that every branch is tried without a Cloudflare account.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const script = fileURLToPath(new URL('./ensure-backup-bucket.sh', import.meta.url));
const bucket = 'fictional-backups';

// The fake answers each command the script uses from files in $STATE, logs every call to
// $STATE/calls, and fails a command that starts with a line of $STATE/fail. Any other command
// fails, so the script can only use the calls listed here.
const fakeNpx = `#!/usr/bin/env bash
set -euo pipefail
[ "$1" = "--no" ] && [ "$2" = "cf" ] || { echo "Not npx --no cf" >&2; exit 2; }
shift 2
echo "$*" >> "$STATE/calls"
while IFS= read -r prefix; do
	if [ -n "$prefix" ] && [[ "$*" == "$prefix"* ]]; then echo "Fictional API error for: $*" >&2; exit 1; fi
done < "$STATE/fail"
case "$*" in
"r2 buckets list --name-contains $BUCKET --per-page 1000")
	if [ -f "$STATE/exists" ]; then echo '{"buckets":[{"name":"'"$BUCKET"'-old"},{"name":"'"$BUCKET"'"}]}'; else echo '{"buckets":[]}'; fi ;;
"r2 buckets create --name $BUCKET") touch "$STATE/exists"; echo '{"name":"'"$BUCKET"'"}' ;;
"r2 buckets domains managed get $BUCKET") cat "$STATE/managed" ;;
"r2 buckets domains managed replace $BUCKET --enabled false --force")
	[ -f "$STATE/sticky" ] || echo '{"enabled":false}' > "$STATE/managed"; cat "$STATE/managed" ;;
"r2 buckets domains custom list --bucket-name $BUCKET") cat "$STATE/custom" ;;
"r2 buckets domains custom delete "*" --bucket-name $BUCKET --force")
	if [ ! -f "$STATE/stickyDomains" ]; then
		jq --arg d "$6" '{domains: [.domains[] | select(.domain != $d)]}' "$STATE/custom" > "$STATE/custom.new"
		mv "$STATE/custom.new" "$STATE/custom"
	fi ;;
*) echo "Unexpected command: $*" >&2; exit 2 ;;
esac
`;

const dirs: string[] = [];

interface State {
	exists?: boolean;
	managed?: string;
	custom?: string;
	fail?: string[];
	sticky?: boolean;
	/** A delete of a custom domain succeeds but leaves it attached. */
	stickyDomains?: boolean;
}

function setUp(state: State): string {
	const dir = mkdtempSync(join(tmpdir(), 'ensure-bucket-'));
	dirs.push(dir);
	writeFileSync(join(dir, 'npx'), fakeNpx);
	chmodSync(join(dir, 'npx'), 0o755);
	if (state.exists) writeFileSync(join(dir, 'exists'), '');
	if (state.sticky) writeFileSync(join(dir, 'sticky'), '');
	if (state.stickyDomains) writeFileSync(join(dir, 'stickyDomains'), '');
	writeFileSync(
		join(dir, 'managed'),
		state.managed ?? '{"bucketId":"x","domain":"pub-x.r2.dev","enabled":false}'
	);
	writeFileSync(join(dir, 'custom'), state.custom ?? '{"domains":[]}');
	writeFileSync(join(dir, 'fail'), (state.fail ?? []).join('\n') + '\n');
	return dir;
}

/** Runs the script once against the fake's state in `dir`, and returns what it did. */
function runIn(dir: string) {
	writeFileSync(join(dir, 'calls'), '');
	const result = spawnSync('bash', [script, bucket], {
		env: { PATH: `${dir}:${process.env.PATH ?? ''}`, STATE: dir, BUCKET: bucket },
		encoding: 'utf8'
	});
	const calls = readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n').filter(Boolean);
	return { status: result.status, out: result.stdout + result.stderr, calls };
}

function run(state: State) {
	return runIn(setUp(state));
}

afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const twoDomains =
	'{"domains":[{"domain":"a.example.test","enabled":true},{"domain":"b.example.test"}]}';

describe('the backup bucket check', () => {
	it('passes a private bucket that exists, and changes nothing', () => {
		const { status, out, calls } = run({ exists: true });
		expect(status).toBe(0);
		expect(out).toContain('has its r2.dev URL off and no custom domain');
		expect(calls.some((call) => /create|replace|delete/.test(call))).toBe(false);
	});

	it('creates a missing bucket, then passes it', () => {
		const { status, out, calls } = run({});
		expect(status).toBe(0);
		expect(out).toContain(`Created the R2 bucket ${bucket}.`);
		expect(calls.filter((call) => call.startsWith('r2 buckets create'))).toEqual([
			`r2 buckets create --name ${bucket}`
		]);
	});

	it('turns off an r2.dev URL that is on, then fails the run', () => {
		const { status, out, calls } = run({ exists: true, managed: '{"enabled":true}' });
		expect(status).toBe(1);
		expect(calls).toContain(`r2 buckets domains managed replace ${bucket} --enabled false --force`);
		expect(out).toContain('Found public access');
		expect(out).toContain('closed it');
	});

	it('removes every custom domain, then fails the run without naming them', () => {
		const { status, out, calls } = run({ exists: true, custom: twoDomains });
		expect(status).toBe(1);
		expect(calls).toContain(
			`r2 buckets domains custom delete a.example.test --bucket-name ${bucket} --force`
		);
		expect(calls).toContain(
			`r2 buckets domains custom delete b.example.test --bucket-name ${bucket} --force`
		);
		expect(out).toContain('Removed 2 custom domain(s)');
		expect(out).toContain('Found public access');
		expect(out).not.toContain('example.test');
	});

	it('closes both at once, and passes when run again', () => {
		const dir = setUp({ exists: true, managed: '{"enabled":true}', custom: twoDomains });
		const first = runIn(dir);
		expect(first.status).toBe(1);
		expect(first.out).toContain("Turned off the bucket's r2.dev URL");
		expect(first.out).toContain('Removed 2 custom domain(s)');
		const again = runIn(dir);
		expect(again.status).toBe(0);
		expect(again.calls.some((call) => /create|replace|delete/.test(call))).toBe(false);
	});

	it('fails, saying the bucket is public, when it cannot turn the r2.dev URL off', () => {
		const failed = run({
			exists: true,
			managed: '{"enabled":true}',
			fail: ['r2 buckets domains managed replace']
		});
		expect(failed.status).toBe(1);
		expect(failed.out).toContain('turning it off failed. The bucket is public.');
		const sticky = run({ exists: true, managed: '{"enabled":true}', sticky: true });
		expect(sticky.status).toBe(1);
		expect(sticky.out).toContain('still on. The bucket is public.');
	});

	it('fails, saying the bucket is public, when it cannot remove a custom domain', () => {
		const { status, out } = run({
			exists: true,
			custom: twoDomains,
			fail: ['r2 buckets domains custom delete']
		});
		expect(status).toBe(1);
		expect(out).toContain('removing it failed. The bucket is public.');
		// The fake's error names the domain, as cf's does, and it MUST NOT reach the log.
		expect(out).not.toContain('example.test');
	});

	it('fails, saying the bucket is public, when a custom domain is still there after its delete', () => {
		const { status, out, calls } = run({ exists: true, custom: twoDomains, stickyDomains: true });
		expect(status).toBe(1);
		expect(
			calls.filter((call) => call.startsWith('r2 buckets domains custom delete'))
		).toHaveLength(2);
		expect(out).toContain('still has a custom domain. The bucket is public.');
		expect(out).not.toContain('Found public access');
		expect(out).not.toContain('example.test');
	});

	it('fails closed on any cf error or unexpected answer', () => {
		const cases: State[] = [
			{ fail: ['r2 buckets list --name-contains'] },
			{ fail: ['r2 buckets create --name'] },
			{ exists: true, fail: ['r2 buckets domains managed'] },
			{ exists: true, fail: ['r2 buckets domains custom'] },
			{ exists: true, managed: '{}' },
			{ exists: true, managed: '{"enabled":"false"}' },
			{ exists: true, managed: 'not json' },
			{ exists: true, custom: '{}' },
			{ exists: true, custom: '{"domains":[{"name":"a.example.test"}]}' },
			{ exists: true, custom: '{"domains":[{"domain":"a.example.test; rm"}]}' }
		];
		for (const state of cases) {
			const { status, out } = run(state);
			expect(status, JSON.stringify(state)).toBe(1);
			expect(out, JSON.stringify(state)).not.toContain('has its r2.dev URL off');
		}
	});

	it('refuses a malformed bucket name', () => {
		const result = spawnSync('bash', [script, 'Bad_Name'], { encoding: 'utf8' });
		expect(result.status).toBe(1);
	});
});
