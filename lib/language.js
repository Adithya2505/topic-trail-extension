// A small language preference filter, not a claim about verified speech.
export function titleLanguage(title) {
  const text = String(title || '').toLowerCase();
  if ((text.match(/\p{Script=Devanagari}/gu) || []).length >= 3) return 'hi';
  if ((text.match(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu) || []).length >= 2) return 'ja';
  if (/[\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Hangul}]/u.test(text)) return 'other';
  const hints = {
    hi: /\b(kya|kaise|samjhe|samjho|samajh|bahut|kyun|hai|hain|hota|hoti|kare|karen|seekhe|sikhe|aap|nahi)\b/g,
    es: /\b(qué|que|cómo|como|aprender|para|los|las|una|explicado|principiantes)\b/g,
    fr: /\b(comprendre|pour|les|des|une|avec|est|apprendre|débutants|expliqué)\b/g,
    de: /\b(verstehen|lernen|und|ist|für|die|der|das|erklärt|anfänger)\b/g,
    en: /\b(what|how|the|are|explained|understanding|introduction|beginners|learn|with)\b/g,
  };
  const scores = Object.entries(hints).map(([language, regex]) => ({ language, count: new Set(text.match(regex) || []).size })).sort((a, b) => b.count - a.count);
  return scores[0].count >= 2 && scores[0].count > scores[1].count ? scores[0].language : null;
}

export function matchesLanguage(video, preferred) {
  const declared = String(video.audioLanguage || '').toLowerCase().split('-')[0];
  if (declared) return declared === preferred;
  const hint = titleLanguage(video.title);
  return !hint || hint === preferred; // Unknown titles retain YouTube's language preference.
}
