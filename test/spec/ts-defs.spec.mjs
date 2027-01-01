/* eslint-env mocha, node */
/* global maybeDescribe maybeIt polytypeMode */

import assert                                               from 'node:assert/strict';
import { readFile }                                         from 'node:fs/promises';
import { createRequire }                                    from 'node:module';
import { dirname, join }                                    from 'node:path';
import { fileURLToPath }                                    from 'node:url';
import { getImportStatement, getTestCase, processTestCase } from '#eslint-plugin-tstest';
import { glob }                                             from 'glob';
import ts                                                   from 'typescript';

// TypeScript < 7
function collectMessages(ts, sourceTexts)
{
    function doCreateProgram()
    {
        const cwd = process.cwd();
        process.chdir(projectDir);
        try
        {
            const program = createProgram(fileNames, options, host);
            return program;
        }
        finally
        {
            process.chdir(cwd);
        }
    }

    const
    {
        convertCompilerOptionsFromJson,
        createCompilerHost,
        createProgram,
        createSourceFile,
        flattenDiagnosticMessageText,
        getPreEmitDiagnostics,
    } =
    ts;
    const { options } = convertCompilerOptionsFromJson(compilerOptions);
    const fileNames = sourceTexts.map((_, index) => `:${index}`);
    const sourceFiles = [];
    const host = createCompilerHost({ });
    {
        const { getSourceFile } = host;
        host.getSourceFile =
        (fileName, languageVersion, onError) =>
        {
            let sourceFile;
            const match = /^:(?<index>\d+)\.ts$/.exec(fileName);
            if (match)
            {
                const { index } = match.groups;
                sourceFile = createSourceFile(fileName, sourceTexts[index]);
                sourceFiles[index] = sourceFile;
            }
            else
                sourceFile = getSourceFile(fileName, languageVersion, onError);
            return sourceFile;
        };
    }
    const program = doCreateProgram();
    const messageLists =
    sourceFiles.map
    (
        sourceFile =>
        getPreEmitDiagnostics(program, sourceFile)
        .map(({ messageText }) => flattenDiagnosticMessageText(messageText, '\n')),
    );
    return messageLists;
}

// TypeScript >= 7.1
async function collectMessagesNative(typescriptPkgName, sourceTexts)
{
    const { API, flattenDiagnosticMessage, sortAndDeduplicateDiagnostics } =
    await import(`${typescriptPkgName}/sync`);
    const { createFileSystemLayer } = await import(`${typescriptPkgName}/fs`);
    const fileNames = sourceTexts.map((_, index) => join(projectDir, `:${index}.ts`));
    const api = new API({ cwd: projectDir });
    try
    {
        const { options } =
        api.parseJsonConfigFileContent
        ({ compilerOptions, files: fileNames }, { configDirectory: projectDir });
        const fileSystem =
        createFileSystemLayer(fileNames.map((fileName, index) => [fileName, sourceTexts[index]]));
        const snapshot =
        api.createSnapshot
        ({ createPrograms: [{ compilerOptions: options, rootFiles: fileNames }], fileSystem });
        const [program] = snapshot.operation.createdPrograms;
        // Same diagnostics as returned by `getPreEmitDiagnostics` in TypeScript < 7.
        const commonDiagnostics =
        [
            ...program.getConfigFileParsingDiagnostics(),
            ...program.getProgramDiagnostics(),
            ...program.getGlobalDiagnostics(),
        ];
        const messageLists =
        fileNames.map
        (
            fileName =>
            {
                const diagnostics =
                sortAndDeduplicateDiagnostics
                (
                    [
                        ...commonDiagnostics,
                        ...program.getSyntacticDiagnostics(fileName),
                        ...program.getSemanticDiagnostics(fileName),
                    ],
                );
                const messages =
                diagnostics.map(diagnostic => flattenDiagnosticMessage(diagnostic, '\n'));
                return messages;
            },
        );
        return messageLists;
    }
    finally
    {
        api.close();
    }
}

// The module resolution "node" ignores the "exports" field in package.json and does not support
// self-referencing.
function defineNodeModuleResolutionTest(typescriptPkgName, supported)
{
    maybeIt
    (
        supported,
        'Module resolution "node"',
        async () =>
        {
            const { default: ts } = await import(typescriptPkgName);
            const { convertCompilerOptionsFromJson, resolveModuleName, sys } = ts;
            const packagePrefix = '/node_modules/polytype/';
            const toProjectPath = path => join(projectDir, path.slice(packagePrefix.length));
            const host =
            {
                fileExists:
                path => path.startsWith(packagePrefix) && sys.fileExists(toProjectPath(path)),
                readFile:
                path =>
                path.startsWith(packagePrefix) ? sys.readFile(toProjectPath(path)) : undefined,
            };
            const { options } = convertCompilerOptionsFromJson({ moduleResolution: 'node' });
            const moduleName = polytypeMode === 'global' ? 'polytype/global' : 'polytype';
            const { resolvedModule } = resolveModuleName(moduleName, '/index.ts', options, host);
            assert.equal
            (
                resolvedModule?.resolvedFileName,
                `${packagePrefix}lib/polytype-${polytypeMode}.d.ts`,
            );
        },
    );
}

function defineTests(typescriptPkgName)
{
    const actualize =
    async () =>
    {
        const importStatement = getImportStatement(polytypeMode);
        const sourceTexts = testCases.map(testCase => processTestCase(testCase, importStatement));
        const { default: ts } = await import(typescriptPkgName);
        const messageLists =
        ts.createProgram ?
        collectMessages(ts, sourceTexts) :
        await collectMessagesNative(typescriptPkgName, sourceTexts);
        testCases.forEach
        (
            (testCase, index) =>
            {
                testCase.actualMessages = messageLists[index];
            },
        );
    };

    before
    (
        async function ()
        {
            this.timeout(10000);
            await actualize();
        },
    );

    testCases.forEach
    (
        testCase =>
        {
            const { expectedMessage, polytypeMode: currentPolytypeMode } = testCase;

            maybeIt
            (
                currentPolytypeMode === undefined || currentPolytypeMode === polytypeMode,
                testCase.title,
                () =>
                {
                    const { actualMessages } = testCase;
                    const actualErrorCount = actualMessages.length;
                    const actualMessagesString =
                    actualMessages.map(message => `\n${message}`).join('');
                    if (expectedMessage === undefined)
                    {
                        assert.equal
                        (
                            actualErrorCount,
                            0,
                            `expected no compiler errors, but got ${actualErrorCount}:` +
                            `${actualMessagesString}`,
                        );
                    }
                    else if (Array.isArray(expectedMessage))
                    {
                        assert.equal
                        (
                            actualErrorCount,
                            1,
                            `expected exactly 1 compiler error, but got ${actualErrorCount}:` +
                            `${actualMessagesString}`,
                        );
                        const [actualMessage] = actualMessages;
                        assert
                        (
                            expectedMessage.includes(actualMessage),
                            `Actual message:\n${actualMessage}`,
                        );
                    }
                    else
                    {
                        assert.equal
                        (
                            actualErrorCount,
                            1,
                            `expected exactly 1 compiler error, but got ${actualErrorCount}:` +
                            `${actualMessagesString}`,
                        );
                        const [actualMessage] = actualMessages;
                        assert.equal(actualMessage, expectedMessage);
                    }
                },
            );
        },
    );
}

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectDir = dirname(dirname(__dirname));

const testCases =
await
(async () =>
{
    async function loadTestCase(path)
    {
        const code = await readFile(path, 'utf-8');
        const testCase = getTestCase(code);
        return testCase;
    }

    const pattern = join(__dirname, 'ts-defs', '*.tstest');
    const paths = await glob(pattern);
    const promises = paths.map(loadTestCase);
    const testCases = await Promise.all(promises);
    return testCases;
}
)();

const compilerOptions =
(() =>
{
    const { config: { compilerOptions } } =
    ts.readConfigFile(join(projectDir, 'tsconfig.json'), ts.sys.readFile);
    return compilerOptions;
}
)();

describe
(
    'TypeScript definitions',
    () =>
    {
        const typescriptPkgNames =
        (() =>
        {
            const require = createRequire(import.meta.url);
            const { devDependencies } = require('../../package.json');
            const typescriptPkgNames =
            Object
            .keys(devDependencies)
            .filter(devDependency => /^typescript_\d+\.\d+$/.test(devDependency));
            return typescriptPkgNames;
        }
        )();
        // The API of TypeScript >= 7 requires `process.getBuiltinModule`, which is only available
        // in Node.js ^20.16 || >=22.3, even if the "engines" field in package.json is less strict.
        const nativeAPISupported = typeof process.getBuiltinModule === 'function';
        for (const typescriptPkgName of typescriptPkgNames)
        {
            const version = typescriptPkgName.replace(/^typescript_/, '');
            const isNative = parseInt(version, 10) >= 7;
            const supported = nativeAPISupported || !isNative;
            const title = `TypeScript ${version}`;
            maybeDescribe
            (
                supported,
                title,
                () =>
                {
                    defineTests(typescriptPkgName);
                    // TypeScript 7 removed the module resolution "node".
                    defineNodeModuleResolutionTest(typescriptPkgName, !isNative);
                },
            );
        }
    },
);
