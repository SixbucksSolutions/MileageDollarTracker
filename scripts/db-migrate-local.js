// Applies the migrations in migrations/ to the local D1 database.
// The database id comes from cloudflare.config.ts, the only place it is set.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const { default: config } = await import('../cloudflare.config.ts');
const id = config.worker.env.DB.id;
if (!id) {
	console.error('The DB binding in cloudflare.config.ts has no id.');
	process.exit(1);
}

const cf = fileURLToPath(new URL('../node_modules/cf/bin/cf', import.meta.url));
const result = spawnSync(
	process.execPath,
	[cf, 'd1', 'migrations', 'apply', id, '--local', ...process.argv.slice(2)],
	{ stdio: 'inherit' }
);
process.exit(result.status ?? 1);
