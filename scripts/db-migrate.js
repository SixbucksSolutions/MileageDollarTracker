// Applies the migrations in migrations/ to the local or the remote D1 database.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// Usage: node scripts/db-migrate.js <local|remote>
//
// The database id comes from cloudflare.config.ts, the only place it is set. "remote" needs a
// Cloudflare API token, which lives only in GitHub Actions, so it MUST be run only by
// .github/workflows/deploy.yml.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [target, ...rest] = process.argv.slice(2);
if (target !== 'local' && target !== 'remote') {
	console.error('Usage: node scripts/db-migrate.js <local|remote>');
	process.exit(1);
}

const { default: config } = await import('../cloudflare.config.ts');
const id = config.worker.env.DB.id;
if (!id) {
	console.error('The DB binding in cloudflare.config.ts has no id.');
	process.exit(1);
}

const cf = fileURLToPath(new URL('../node_modules/cf/bin/cf', import.meta.url));
const args = [
	cf,
	'd1',
	'migrations',
	'apply',
	id,
	...(target === 'local' ? ['--local'] : []),
	...rest
];
const result = spawnSync(process.execPath, args, { stdio: 'inherit' });
process.exit(result.status ?? 1);
