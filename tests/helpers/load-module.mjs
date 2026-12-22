import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as domain from '../../packages/domain/src/index.ts';

export async function loadModule(sourceUrl, mocks, globals = {}) {
  const source = await readFile(sourceUrl, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const module = { exports: {} };
  const require = createRequire(sourceUrl);
  runInNewContext(outputText, {
    module,
    exports: module.exports,
    Date,
    setTimeout,
    ...globals,
    require(name) {
      if (name in mocks) return mocks[name];
      if (name === '@project-car-garage/domain') return domain;
      return require(name);
    },
  });
  return module.exports;
}
