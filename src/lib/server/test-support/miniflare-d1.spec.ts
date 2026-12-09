import { describe, expect, it } from 'vitest';
import { statements } from './miniflare-d1.ts';

describe('statements', () => {
	it('splits a file on semicolons and drops comments and blanks', () => {
		const sql =
			'-- A comment; with a semicolon.\nCREATE TABLE a (x);\n\n  INSERT INTO a VALUES (1);\n';
		expect(statements(sql)).toEqual(['CREATE TABLE a (x)', 'INSERT INTO a VALUES (1)']);
	});

	it('keeps a trigger and its body together, between the statements around it', () => {
		const sql = [
			'CREATE TABLE a (x);',
			'CREATE TRIGGER a_t AFTER INSERT ON a',
			'WHEN NEW.x IS NULL',
			'BEGIN',
			'\tUPDATE a SET x = 1;',
			'\tUPDATE a SET x = 2; -- A comment; inside the body.',
			'END;',
			'INSERT INTO a VALUES (1);'
		].join('\n');
		const result = statements(sql);
		expect(result).toHaveLength(3);
		expect(result[0]).toBe('CREATE TABLE a (x)');
		expect(result[1]).toMatch(/^CREATE TRIGGER a_t AFTER INSERT ON a/);
		expect(result[1]).toContain('UPDATE a SET x = 1;');
		expect(result[1]).toContain('UPDATE a SET x = 2;');
		expect(result[1]).toMatch(/END$/);
		expect(result[2]).toBe('INSERT INTO a VALUES (1)');
	});

	it('recognises a TEMP trigger and a lower-case end', () => {
		for (const head of ['create temp trigger t', 'CREATE TEMPORARY TRIGGER t']) {
			const result = statements(`${head} AFTER INSERT ON a BEGIN SELECT 1; end; SELECT 2;`);
			expect(result).toHaveLength(2);
			expect(result[1]).toBe('SELECT 2');
		}
	});

	it('does not treat a table whose name starts with trigger as a trigger', () => {
		expect(statements('CREATE TABLE trigger_log (x); SELECT 1;')).toEqual([
			'CREATE TABLE trigger_log (x)',
			'SELECT 1'
		]);
	});

	it('refuses a trigger with no closing END', () => {
		expect(() => statements('CREATE TRIGGER t AFTER INSERT ON a BEGIN SELECT 1;')).toThrow(
			/no closing END/
		);
	});
});
