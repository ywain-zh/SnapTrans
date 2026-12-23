// Generate the non-secret Rust defaults from the frontend contract.
const fs = require('node:fs');
const ts = require('typescript');
const root = require('node:path').resolve(__dirname, '..');
require.extensions['.ts'] = (module, filename) => {
  const source = fs.readFileSync(filename, 'utf8');
  module._compile(ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, filename);
};
const defaults = structuredClone(require('../web/src/shared/types.ts').DEFAULT_CONFIG);
defaults.preferredOcrProvider = 'windows';
fs.writeFileSync(require('node:path').join(root, 'crates/snaptrans-core/src/model/defaults.json'), JSON.stringify(defaults, null, 2) + '\n');
