// ESLint runs only the Svelte rules of eslint-plugin-svelte here, on .svelte files and on .ts and
// .js files. Oxlint (.oxlintrc.json) runs every other rule, with type information.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// This replaces the ESLint set-up of typescript-eslint's recommendedTypeChecked, because
// typescript-eslint does not run on TypeScript 7 (card #169). Its parser needs the compiler API of
// TypeScript 6, which TypeScript 7 does not have, so Babel's parser reads TypeScript here instead.
// Babel's parser gives no type information, so no rule here MAY need it. Card #170 brings
// typescript-eslint back once it accepts TypeScript 7.
import babelParser from '@babel/eslint-parser';
import path from 'node:path';
import svelte from 'eslint-plugin-svelte';
import { defineConfig, includeIgnoreFile } from 'eslint/config';
import globals from 'globals';

const gitignorePath = path.resolve(import.meta.dirname, '.gitignore');

// Babel parses TypeScript syntax alone, with no Babel configuration file and no transform.
const babelOptions = {
	requireConfigFile: false,
	babelOptions: { babelrc: false, configFile: false, parserOpts: { plugins: ['typescript'] } }
};

export default defineConfig(
	includeIgnoreFile(gitignorePath),
	svelte.configs.recommended,
	svelte.configs.prettier,
	{
		languageOptions: {
			globals: { ...globals.browser, ...globals.node }
		}
	},
	{
		files: ['**/*.ts'],
		languageOptions: { parser: babelParser, parserOptions: babelOptions }
	},
	{
		files: ['**/*.svelte', '**/*.svelte.ts', '**/*.svelte.js'],
		languageOptions: {
			parserOptions: { ...babelOptions, parser: { ts: babelParser, typescript: babelParser } }
		}
	}
);
