import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// A web-only install must not silently depend on the native app's packages.
// Restrict resolution instead of moving or uninstalling another client's deps.
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.dirname(webRoot);
const normalize = value => path.resolve(value).replaceAll('\\', '/').toLowerCase();
const excluded = [path.join(repoRoot, 'node_modules'), path.join(repoRoot, 'frontend/node_modules')].map(normalize);
const blocked = value => excluded.some(root => normalize(value) === root || normalize(value).startsWith(root + '/'));
const config = ts.readConfigFile(path.join(webRoot, 'tsconfig.json'), ts.sys.readFile);
if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, '\n'));
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, webRoot);
const host = ts.createCompilerHost(parsed.options);
const originalRead = host.readFile.bind(host);
const originalExists = host.fileExists.bind(host);
const originalDirectoryExists = host.directoryExists?.bind(host);
host.readFile = file => blocked(file) ? undefined : originalRead(file);
host.fileExists = file => !blocked(file) && originalExists(file);
host.directoryExists = directory => !blocked(directory) && (originalDirectoryExists?.(directory) ?? ts.sys.directoryExists(directory));
const program = ts.createProgram(parsed.fileNames, { ...parsed.options, noEmit: true, incremental: false }, host);
const diagnostics = [...parsed.errors, ...ts.getPreEmitDiagnostics(program)];
if (diagnostics.length) {
  console.error(ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCanonicalFileName: file => file,
    getCurrentDirectory: () => webRoot,
    getNewLine: () => '\n',
  }));
  process.exitCode = 1;
} else {
  console.log('Standalone web types pass without root/native node_modules.');
}
