// 用語集（仕様ごと）の用語が、文章のどこに出てくるかを探す。
// 長い用語を先に当て、英数字だけの用語は単語の途中では一致させない。
export function glossaryMatches(text, terms = []) {
  const taken = new Array(text.length).fill(-1);
  const words = terms.flatMap((entry, index) => [entry.term, ...(entry.aliases || [])].map((word) => ({ word, index })))
    .sort((a, b) => b.word.length - a.word.length);
  for (const { word, index } of words) {
    const ascii = /^[\x20-\x7e]+$/.test(word);
    for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + word.length)) {
      const end = at + word.length;
      if (ascii && (/[A-Za-z0-9_-]/.test(text[at - 1] || '') || /[A-Za-z0-9_]/.test(text[end] || ''))) continue;
      if (taken.slice(at, end).some((value) => value >= 0)) continue;
      taken.fill(index, at, end);
    }
  }
  const segments = [];
  for (let i = 0; i < text.length; i++) {
    const last = segments.at(-1);
    if (last && last.index === taken[i]) last.text += text[i];
    else segments.push({ text: text[i], index: taken[i] });
  }
  return { segments, entries: [...new Set(taken.filter((index) => index >= 0))].map((index) => terms[index]) };
}

// 複数の文章（解説・問題文・選択肢）に出てくる用語を、最初に出てきた順に重複なく返す。
export function glossaryEntries(texts, terms = []) {
  return [...new Set(texts.filter(Boolean).flatMap((text) => glossaryMatches(text, terms).entries))];
}
