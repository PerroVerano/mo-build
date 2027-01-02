import js from '@eslint/js';
import globals from 'globals';

export default [
  js.configs.recommended,
  {
    files: ['src/core/**/*.js', 'src/renderer/**/*.js', 'src/home/**/*.js'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: [
      'src/main/**/*.cjs',
      'src/cli/**/*.js',
      'src/items/**/*.js',
      'scripts/**/*.js',
      'tests/**/*.{js,cjs}',
    ],
    languageOptions: { globals: globals.node },
  },
];
