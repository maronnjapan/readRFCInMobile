import catalog from '../.wrangler/glossary-catalog.json' with { type: 'json' };

// 用語集は採点に関わらない補助資料なので、問題の固定版とは別に、デプロイ時点のものを使う。
export const glossaryFor = (specId) => (specId && Object.hasOwn(catalog, specId) ? catalog[specId] : null);
