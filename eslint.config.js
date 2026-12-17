// ESLint runs the Svelte rules of eslint-plugin-svelte here, on .svelte files and on .ts and .js
// files. It also runs three of ESLint's own rules on .svelte files, getter-return,
// no-unassigned-vars and no-unused-labels, because Oxlint skips them in a .svelte file's <script>.
// Oxlint (.oxlintrc.json) runs every other rule, with type information.
//
// RFC 2119 keywords; the capitals are load-bearing.
//
// This replaces the ESLint set-up of typescript-eslint's recommendedTypeChecked, because
// typescript-eslint does not run on TypeScript 7 (card #169). Its parser needs the compiler API of
// TypeScript 6, which TypeScript 7 does not have, so Babel's parser reads TypeScript here instead.
// Babel's parser gives no type information. A rule added here MUST NOT need it, and the one in the
// recommended set that does, svelte/no-unused-props, stays configured but does nothing. ESLint's
// own no-unused-vars is not run on .svelte files, because without types it takes a name used only
// as a type for unused. Card #170 brings typescript-eslint back once it accepts TypeScript 7.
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
	},
	{
		// The options @eslint/js's recommended set gave these three before card #169.
		files: ['**/*.svelte'],
		rules: {
			'getter-return': ['error', { allowImplicit: false }],
			'no-unassigned-vars': 'error',
			'no-unused-labels': 'error'
		}
	}
);
