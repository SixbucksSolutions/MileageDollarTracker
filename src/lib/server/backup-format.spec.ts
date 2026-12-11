import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
	BACKUP_FORMAT,
	BACKUPS_KEPT,
	backupDate,
	backupKey,
	canonicalJson,
	cellFrom,
	contentChecksum,
	isBackedUpTable,
	isBackupKey,
	keysToDelete,
	latestBackupKey,
	parseBackup,
	restoreStatements,
	serializeBackup,
	sqlLiteral,
	takenAtFor,
	type BackupContent
} from './backup-format.ts';

// Fictional content: a flight from SFO to ORD on 2099-01-01 and one activity row.
const content: BackupContent = {
	schemaVersion: 6,
	tables: [
		{
			name: 'flights',
			sql: 'CREATE TABLE flights (uuid TEXT NOT NULL PRIMARY KEY, origin TEXT, price_cents INTEGER)',
			columns: ['uuid', 'origin', 'price_cents'],
			rows: [['00000000-0000-4000-8000-000000000001', 'SFO', null]]
		},
		{
			name: 'pqp_activity',
			sql: 'CREATE TABLE pqp_activity (uuid TEXT, description TEXT, pqp_tenths INTEGER)',
			columns: ['uuid', 'description', 'pqp_tenths'],
			rows: [['00000000-0000-4000-8000-000000000002', "Fictional seat purchase's fee", -125]]
		}
	]
};
const time = new Date('2099-01-01T09:17:00.000Z');

describe('backup names', () => {
	it('names a backup by its UTC time to the second, with hyphens for colons', () => {
		expect(backupKey(new Date('2099-01-01T09:17:05.987Z'))).toBe(
			'backups/2099-01-01T09-17-05Z.json'
		);
		expect(takenAtFor(new Date('2099-01-01T09:17:05.987Z'))).toBe('2099-01-01T09:17:05Z');
	});

	it('recognises only names it makes, and reads their date', () => {
		expect(isBackupKey('backups/2099-01-01T09-17-00Z.json')).toBe(true);
		expect(backupDate('backups/2099-01-01T09-17-00Z.json')).toBe('2099-01-01');
		for (const key of [
			'backups/2099-01-01T09:17:00Z.json',
			'backups/2099-01-01.json',
			'other/2099-01-01T09-17-00Z.json',
			'backups/2099-01-01T09-17-00Z.json.tmp'
		]) {
			expect(isBackupKey(key)).toBe(false);
			expect(backupDate(key)).toBeNull();
		}
	});

	it('sorts names in time order, so the newest is the greatest', () => {
		const keys = [
			'backups/2099-01-02T00-00-00Z.json',
			'backups/2098-12-31T23-59-59Z.json',
			'backups/2099-01-01T09-17-00Z.json',
			'backups/not-a-backup.json'
		];
		expect(latestBackupKey(keys)).toBe('backups/2099-01-02T00-00-00Z.json');
		expect(latestBackupKey([])).toBeNull();
		expect(latestBackupKey(['backups/not-a-backup.json'])).toBeNull();
	});

	it('deletes all but the newest 90, and never a name that is not a backup', () => {
		const start = Date.parse('2099-01-01T09:17:00Z');
		const keys = Array.from({ length: 95 }, (_, day) =>
			backupKey(new Date(start + day * 86_400_000))
		);
		const doomed = keysToDelete([...keys, 'backups/notes.txt'].reverse());
		expect(BACKUPS_KEPT).toBe(90);
		expect(doomed).toEqual(keys.slice(0, 5));
		expect(keysToDelete(keys.slice(0, 90))).toEqual([]);
		expect(keysToDelete(keys, 0)).toEqual(keys);
	});
});

describe('which tables are backed up', () => {
	it('skips SQLite, D1 and migration-tool tables, and keeps every other', () => {
		for (const name of [
			'sqlite_sequence',
			'sqlite_stat1',
			'_cf_KV',
			'_cf_METADATA',
			'd1_migrations'
		]) {
			expect(isBackedUpTable(name)).toBe(false);
		}
		for (const name of ['flights', 'pqp_activity', 'schema_version', 'a_later_table', 'cfx']) {
			expect(isBackedUpTable(name)).toBe(true);
		}
	});
});

describe('cells', () => {
	it('keeps each storage class, and every digit of a large integer', () => {
		expect(cellFrom('null', null)).toBeNull();
		expect(cellFrom('text', '2099-01-01 00:00:00')).toBe('2099-01-01 00:00:00');
		expect(cellFrom('integer', '-125')).toBe(-125);
		expect(cellFrom('integer', '9007199254740993')).toEqual({ integer: '9007199254740993' });
		expect(cellFrom('real', 12.5)).toEqual({ real: '12.5' });
		expect(cellFrom('real', 3)).toEqual({ real: '3' });
		expect(cellFrom('blob', '00FF')).toEqual({ blob: '00FF' });
	});

	it('refuses a value read in the wrong form', () => {
		expect(() => cellFrom('integer', 5)).toThrow();
		expect(() => cellFrom('text', 5)).toThrow();
		expect(() => cellFrom('real', '1.5')).toThrow();
		expect(() => cellFrom('blob', 'zz')).toThrow();
		expect(() => cellFrom('numeric', '1')).toThrow();
	});

	it('writes literals that store the same class back', () => {
		expect(sqlLiteral(null)).toBe('NULL');
		expect(sqlLiteral("Fictional seat purchase's fee")).toBe("'Fictional seat purchase''s fee'");
		expect(sqlLiteral('a\0b')).toBe("CAST(X'610062' AS TEXT)");
		expect(sqlLiteral(-125)).toBe('-125');
		expect(sqlLiteral({ integer: '9007199254740993' })).toBe('9007199254740993');
		expect(sqlLiteral({ real: '3' })).toBe('3.0');
		expect(sqlLiteral({ real: '12.5' })).toBe('12.5');
		expect(sqlLiteral({ real: '1e+300' })).toBe('1e+300');
		expect(sqlLiteral({ real: 'Infinity' })).toBe('9e999');
		expect(sqlLiteral({ blob: '00FF' })).toBe("X'00FF'");
		expect(() => sqlLiteral({ integer: '1; DROP TABLE flights' })).toThrow();
		expect(() => sqlLiteral({ blob: "'); --" })).toThrow();
		expect(() => sqlLiteral(1.5)).toThrow();
	});
});

describe('the canonical form', () => {
	it('sorts keys by UTF-16 code unit and writes no whitespace', () => {
		expect(canonicalJson({ b: 1, a: [true, null, 'x'], A: { d: 'é', c: ' ' } })).toBe(
			'{"A":{"c":" ","d":"é"},"a":[true,null,"x"],"b":1}'
		);
	});

	it('refuses a number that is not a safe integer', () => {
		expect(() => canonicalJson({ a: 1.5 })).toThrow();
		expect(() => canonicalJson([2 ** 53])).toThrow();
		expect(() => canonicalJson({ a: Number.NaN })).toThrow();
	});

	it('gives the same text whatever order the keys were made in', () => {
		expect(canonicalJson({ y: 1, x: { q: 2, p: 3 } })).toBe(
			canonicalJson({ x: { p: 3, q: 2 }, y: 1 })
		);
	});
});

describe('the backup file', () => {
	it('is the canonical form, with SHA-256 of the canonical content as its checksum', async () => {
		const text = await serializeBackup(content, time);
		const expected = createHash('sha256').update(canonicalJson(content), 'utf8').digest('hex');
		expect(await contentChecksum(content)).toBe(expected);
		expect(text).toBe(
			canonicalJson({
				content,
				format: BACKUP_FORMAT,
				formatVersion: 1,
				sha256: expected,
				takenAt: '2099-01-01T09:17:00Z'
			})
		);
		expect(text.startsWith('{"content":{"schemaVersion":6,"tables":[{"columns":["uuid"')).toBe(
			true
		);
	});

	it('has the same checksum for the same content at another time', async () => {
		const a = await parseBackup(await serializeBackup(content, time));
		const b = await parseBackup(await serializeBackup(content, new Date('2099-06-01T09:17:00Z')));
		expect(a.sha256).toBe(b.sha256);
		expect(a.takenAt).not.toBe(b.takenAt);
	});

	it('parses back to the same content', async () => {
		const file = await parseBackup(await serializeBackup(content, time));
		expect(file.content).toEqual(content);
		expect(file.formatVersion).toBe(1);
	});

	it('refuses a file whose content was changed', async () => {
		const text = await serializeBackup(content, time);
		await expect(parseBackup(text.replace('"SFO"', '"ORD"'))).rejects.toThrow(/checksum/);
	});

	it('refuses a file that is not in canonical form', async () => {
		const text = await serializeBackup(content, time);
		const spaced = JSON.stringify(JSON.parse(text), null, 1);
		await expect(parseBackup(spaced)).rejects.toThrow(/canonical/);
	});

	it('refuses another format, version or shape', async () => {
		const file = JSON.parse(await serializeBackup(content, time)) as Record<string, unknown>;
		const variants = [
			{ ...file, format: 'other' },
			{ ...file, formatVersion: 2 },
			{ ...file, sha256: 'x' },
			{ ...file, takenAt: '2099-01-01' },
			{ ...file, content: { ...content, schemaVersion: '6' } },
			{
				...file,
				content: { ...content, tables: [{ ...content.tables[0], rows: [['only one cell']] }] }
			}
		];
		for (const variant of variants) {
			await expect(parseBackup(canonicalJson(variant))).rejects.toThrow();
		}
		await expect(parseBackup('not json')).rejects.toThrow(/JSON/);
	});
});

describe('the restore statements', () => {
	it('empties each table, then inserts its rows in order with literal values', () => {
		expect(restoreStatements(content)).toEqual([
			'DELETE FROM "flights"',
			`INSERT INTO "flights" ("uuid", "origin", "price_cents") VALUES ('00000000-0000-4000-8000-000000000001', 'SFO', NULL)`,
			'DELETE FROM "pqp_activity"',
			`INSERT INTO "pqp_activity" ("uuid", "description", "pqp_tenths") VALUES ('00000000-0000-4000-8000-000000000002', 'Fictional seat purchase''s fee', -125)`
		]);
	});
});
