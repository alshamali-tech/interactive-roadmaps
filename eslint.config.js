import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  // `_removed/` is quarantine: retired one-shot scripts and pre-edit bundle
  // backups. Nothing imports it and it must never contribute lint findings.
  globalIgnores(['dist', '_removed']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
    rules: {
      // Code execution *is* the product here — Sandbox runs a learner's snippet
      // and Mutator runs broken code against test cases — so this is not a ban.
      // Turning it on makes every `new Function` a site that has to state why it
      // is safe, and stops a fourth one appearing by accident. It is not part of
      // eslint:recommended in this ESLint version, hence the explicit entry.
      'no-new-func': 'error',
      // shadcn/ui primitives export their cva variant helpers alongside the
      // component (badgeVariants / buttonVariants). That is the library's intended
      // API, not a Fast-Refresh hazard worth splitting every import site for, so
      // allow those two named exports explicitly.
      'react-refresh/only-export-components': [
        'error',
        { allowConstantExport: true, allowExportNames: ['badgeVariants', 'buttonVariants'] },
      ],
      // The codebase discards unwanted props/params with a leading underscore
      // (e.g. `node: _node` in the react-markdown component overrides, where the
      // node must be removed before spreading onto a DOM element). Without these
      // patterns that deliberate convention is flagged as an unused variable.
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          args: 'after-used',
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
          destructuredArrayIgnorePattern: '^_',
          ignoreRestSiblings: true,
        },
      ],
    },
  },
])
