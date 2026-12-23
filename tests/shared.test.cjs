const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true}, fileName: filename,
  }).outputText, filename);
};
const {DEFAULT_CONFIG} = require('../web/src/shared/types.ts');
const {normalizeTranslationServices, translationServiceCatalog} = require('../web/src/shared/translationServices.ts');
const {normalizeLanguageCode} = require('../web/src/shared/languages.ts');
delete require.extensions['.ts'];

test('service list wins over legacy fields and retains independent custom instances', () => {
  const config = structuredClone(DEFAULT_CONFIG);
  config.ai.apiKey = 'legacy-fixture';
  const preset = config.translationServices.find(s => s.id === 'ai');
  preset.config.apiKey = 'service-fixture';
  config.translationServices.push({...preset, id:'custom-first', builtIn:false, config:{...preset.config, apiKey:'first-fixture', model:'first'}});
  config.translationServices.push({...preset, id:'custom-second', builtIn:false, config:{...preset.config, apiKey:'second-fixture', model:'second'}});
  const normalized = normalizeTranslationServices(config);
  assert.equal(normalized.ai.apiKey, 'service-fixture');
  assert.equal(normalized.translationServices.find(s => s.id === 'custom-first').config.model, 'first');
  assert.equal(normalized.translationServices.find(s => s.id === 'custom-second').config.apiKey, 'second-fixture');
  assert.deepEqual(normalizeTranslationServices(normalized), normalized);
});

test('disabled default is repaired and duplicate IDs are rejected', () => {
  const config = structuredClone(DEFAULT_CONFIG);
  config.translationServices.find(s => s.id === config.defaultEngine).enabled = false;
  assert.equal(normalizeTranslationServices(config).defaultEngine, 'builtin-google-2');
  config.translationServices.push(config.translationServices[0]);
  assert.throws(() => normalizeTranslationServices(config), /重复/);
});

test('catalog exposes no credentials and language aliases remain compatible', () => {
  const config = structuredClone(DEFAULT_CONFIG);
  config.translationServices.find(s => s.id === 'ai').config.apiKey = 'private-fixture';
  const catalog = JSON.stringify(translationServiceCatalog(config));
  assert.equal(catalog.includes('apiKey'), false);
  assert.equal(catalog.includes('private-fixture'), false);
  assert.equal(normalizeLanguageCode('English'), 'EN');
  assert.equal(normalizeLanguageCode('中文'), 'ZH');
  assert.equal(normalizeLanguageCode('auto'), 'auto');
});

test('retired presets (gpt-chat, google, deeplx) are removed from saved configs and defaults are repaired', () => {
  const config=structuredClone(DEFAULT_CONFIG);
  for (const retiredId of ['gpt-chat', 'google', 'deeplx']) {
    assert.equal(config.translationServices.some(s=>s.id===retiredId),false);
  }
  const ai=config.translationServices.find(s=>s.id==='ai');
  const custom={...ai,id:'custom-kept',builtIn:false,config:{...ai.config,apiKey:'kept-fixture'}};
  config.translationServices.push(
    {...ai,id:'gpt-chat',name:'GptWeb翻译'},
    {...ai,id:'google',name:'Google 翻译代理',protocol:'google-proxy'},
    {...ai,id:'deeplx',name:'DeepLX',protocol:'deeplx'},
    custom
  );
  config.defaultEngine='gpt-chat';
  const normalized=normalizeTranslationServices(config);
  assert.equal(normalized.defaultEngine,'ai');
  for (const retiredId of ['gpt-chat', 'google', 'deeplx']) {
    assert.equal(normalized.translationServices.some(s=>s.id===retiredId),false);
  }
  assert.equal(normalized.translationServices.find(s=>s.id==='custom-kept').config.apiKey,'kept-fixture');
  assert.deepEqual(normalizeTranslationServices(normalized),normalized);
  config.translationServices.forEach(s=>s.enabled=s.id==='gpt-chat');
  assert.equal(normalizeTranslationServices(config).defaultEngine,'ai');
});
