#!/usr/bin/env node
import { readFileSync, statSync } from 'node:fs';
import { basename } from 'node:path';
import { addText, reindexTexts, storeTexts } from './lib/text-store.mjs';
import { IMPORTED_TEXT_MAX_BYTES, normalizeImportedUrl } from '../src/imported-document.js';

const args = process.argv.slice(2);
if (args.length === 1 && args[0] === '--reindex') {
  const entries = reindexTexts({ log: console.log });
  console.log(`index.json: ${entries.length} 件`);
} else if (args.length && args.every((arg) => !arg.startsWith('--'))) {
  let failed = false;
  for (const target of args) {
    if (normalizeImportedUrl(target)) {
      const result = await storeTexts([target], { log: console.log });
      failed ||= result.failed.length > 0;
      if (result.skipped.length) console.log(`${target} は保存済みです。`);
      continue;
    }
    try {
      const file = statSync(target);
      if (!file.isFile()) throw new Error('ファイルを指定してください。');
      if (file.size > IMPORTED_TEXT_MAX_BYTES) throw new Error('文書のサイズが上限 10 MiB を超えています。');
      const result = addText(readFileSync(target), { name: basename(target), log: console.log });
      if (result.status === 'skipped') console.log(`${target} は保存済みです。`);
    } catch (error) {
      failed = true;
      console.error(`${target}: ${error.message}`);
    }
  }
  process.exitCode = failed ? 1 : 0;
} else {
  console.error('使い方: node scripts/fetch-text.mjs <URL|ファイル...> | --reindex');
  process.exitCode = 1;
}
