import { join }                             from 'node:path';
import { processor as tsTestProcessor }     from '#eslint-plugin-tstest';
import { createConfig, noParserConfig }     from '@origin-1/eslint-config';
import eslintPluginOrigin1                  from '@origin-1/eslint-plugin';
import { EslintEnvProcessor }               from 'eslint-plugin-eslint-env';
import { globalIgnores, includeIgnoreFile } from 'eslint/config';
import globals                              from 'globals';

const JS_EXAMPLE_RULES =
{
    '@stylistic/comma-dangle':
    [
        'error',
        {
            'arrays':       'always-multiline',
            'objects':      'always-multiline',
            'imports':      'always-multiline',
            'exports':      'always-multiline',
            'functions':    'only-multiline',
        },
    ],
    '@stylistic/quotes': ['error', 'double'],
};
const TS_EXAMPLE_RULES = { ...JS_EXAMPLE_RULES };
JS_EXAMPLE_RULES['no-unused-vars'] =
TS_EXAMPLE_RULES['@typescript-eslint/no-unused-vars'] =
[
    'error',
    {
        args:               'none',
        caughtErrors:       'all',
        ignoreRestSiblings: true,
        vars:               'local',
        varsIgnorePattern:  '^(?:Green|WhiteUnit)Circle$',
    },
];
const gitignoreFile = join(import.meta.dirname, '.gitignore');
const config =
await createConfig
(
    includeIgnoreFile(gitignoreFile, { gitignoreResolution: true }),
    // The lib folder is ignored by git, but the generated type declaration files are linted.
    globalIgnores(['!lib', 'lib/*', '!lib/*.d.ts']),
    noParserConfig,
    { processor: new EslintEnvProcessor() },
    {
        files:              ['**/*.js'],
        ignores:            ['src/**/*.js'],
        jsVersion:          2022,
        languageOptions:    { sourceType: 'commonjs' },
    },
    {
        files:              ['src/**/*.js'],
        jsVersion:          2020,
    },
    {
        files:              ['**/*.mjs'],
        jsVersion:          2022,
    },
    {
        files:              ['**/*.ts', '**/*.tstest'],
        tsVersion:          '4.7.0',
    },
    {
        files:              ['example/**/*.js'],
        languageOptions:    { globals: { ...globals.node } },
        rules:              JS_EXAMPLE_RULES,
    },
    {
        files:              ['example/**/*.ts'],
        languageOptions:    { globals: { ...globals.node } },
        rules:              TS_EXAMPLE_RULES,
    },
    {
        files:              ['lib/**/*.d.ts'],
        rules:              { '@stylistic/max-len': 'off' },
    },
    {
        files:              ['**/*.tstest'],
        languageOptions:    { parserOptions: { extraFileExtensions: ['.tstest'] } },
        processor:          tsTestProcessor,
        rules:
        {
            '@typescript-eslint/no-extraneous-class':       'off',
            '@typescript-eslint/no-misused-new':            'off',
            '@typescript-eslint/no-unused-vars':            'off',
            '@typescript-eslint/no-useless-constructor':    'off',
            'no-duplicate-imports':                         'off',
        },
    },
    {
        files:              ['**/*.json'],
        jsonVersion:        'standard',
    },
    {
        files:              ['tsconfig.json'],
        jsonVersion:        'standard',
        language:           'json/jsonc',
        languageOptions:    { allowTrailingCommas: true },
    },
    {
        files:              ['**/package.json'],
        plugins:            { '@origin-1': eslintPluginOrigin1 },
        rules:              { '@origin-1/package-json-fields': 'error' },
    },
);

export default config;
