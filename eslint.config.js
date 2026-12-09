import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'playwright-report/**',
      'test-results/**',
      'coverage/**',
      'work/**',
      '.tools/**',
      '.cache/**',
      'unity/**',
      'builds/**',
      'videos/**',
      'scripts/*',
      '!scripts/fetch-data.ts',
      '!scripts/import-data.ts',
      '!scripts/factory-proposal.ts',
      '!scripts/industrialplanner.ts',
      'simulation/**',
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ['src/**/*.tsx'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    files: [
      'src/{domain,data,editor,sim}/**/*.{ts,tsx,js,jsx,mts,cts,mjs,cjs}',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'react',
                'react/**',
                'react-dom',
                'react-dom/**',
                'pixi.js',
                'pixi.js/**',
                '@pixi/*',
              ],
              message: 'Keep React and PixiJS in the UI and rendering layers.',
            },
          ],
        },
      ],
    },
  },
);
