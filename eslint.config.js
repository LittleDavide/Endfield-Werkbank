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
      '!scripts/factory-proposal.ts',
      'simulation/**',
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ['apps/web/**/*.tsx'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    files: [
      'apps/web/{storage,editor,workers}/**/*.{ts,tsx,js,jsx,mts,cts,mjs,cjs}',
      'apps/api/**/*.ts',
      'packages/engine/**/*.{ts,tsx,js,jsx,mts,cts,mjs,cjs}',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '**/apps/**',
                '**/web/**',
                '**/api/**',
                // The package names without a subpath.
                '@endfield/web',
                '@endfield/api',
              ],
              message:
                'Keep the engine independent and use the shared contracts across apps.',
            },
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
