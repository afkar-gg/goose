/**
 * Locale detection and language mismatch guard.
 * Combines language detection, attachment notices, and locale-mismatch retry logic.
 */

const { detectScriptLocale } = require('../utils/i18n');

// --- Language mismatch guard (from languageGuard.js) ---

function isLikelyEnglishText(text) {
  const lower = String(text || '').toLowerCase().trim();
  if (!lower) return false;

  const scriptLocale = detectScriptLocale(lower);
  if (scriptLocale) return false;

  // Simple heuristic: check for common English stopwords
  const englishStopwords = new Set([
    'the', 'and', 'is', 'are', 'you', 'your', 'for', 'that', 'this', 'with',
    'what', 'when', 'where', 'why', 'how', 'please', 'i', 'me', 'my', 'we',
    'can', 'help', 'thanks', 'thank', 'hi', 'hello',
  ]);

  const tokens = lower
    .replace(/[^a-z0-9\s']/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  if (tokens.length === 0) return false;

  let hitCount = 0;
  for (const token of tokens) {
    if (englishStopwords.has(token)) hitCount += 1;
  }

  return hitCount >= 2 || hitCount / Math.max(1, tokens.length) >= 0.25;
}

/**
 * Check if we should retry due to language mismatch.
 * Only retry for non-Latin script languages when AI outputs English.
 * For Latin-script languages (Indonesian, Spanish, etc.), trust the AI's judgment.
 */
function shouldRetryForLocaleMismatch({ expectedLocale = 'en', userText = '', outputText = '' } = {}) {
  return false;
}

// --- Notice i18n (from noticeI18n.js) ---

const SUPPORTED_LOCALES = new Set([
  'en', 'id', 'es', 'pt', 'fr', 'de', 'tr', 'ar', 'fa', 'ur', 'ru', 'uk',
  'ja', 'ko', 'zh', 'hi', 'bn', 'th', 'el', 'he',
]);

const LATIN_LOCALE_RULES = [
  {
    locale: 'id',
    stopwords: new Set([
      'yang', 'dan', 'di', 'ke', 'dari', 'untuk', 'aku', 'kamu', 'dia', 'mereka',
      'saya', 'kami', 'kita', 'ini', 'itu', 'gak', 'ga', 'nggak', 'tidak',
      'udah', 'sudah', 'bisa', 'tolong', 'mohon', 'lagi', 'banget', 'aja', 'dong',
      'nih', 'kok', 'gue', 'lu', 'nya', 'dengan', 'atau',
    ]),
    diacritics: null,
  },
  {
    locale: 'es',
    stopwords: new Set([
      'que', 'de', 'no', 'a', 'la', 'el', 'y', 'en', 'los', 'las', 'por',
      'para', 'con', 'una', 'como', 'pero', 'porque', 'hola', 'gracias', 'favor',
      'porfavor', 'porfa', 'si',
    ]),
    diacritics: /[áéíóúñü]/gi,
  },
  {
    locale: 'pt',
    stopwords: new Set([
      'que', 'de', 'nao', 'não', 'a', 'o', 'os', 'as', 'e', 'em', 'para', 'por',
      'com', 'uma', 'como', 'mas', 'porque', 'ola', 'olá', 'obrigado', 'obrigada',
      'porfavor', 'por favor', 'sim',
    ]),
    diacritics: /[áéíóúâêôãõç]/gi,
  },
  {
    locale: 'fr',
    stopwords: new Set([
      'le', 'la', 'les', 'de', 'des', 'et', 'en', 'un', 'une', 'pour', 'avec',
      'pas', 'que', 'bonjour', 'merci', 'je', 'tu', 'vous', 'nous', 'mais',
      'il', 'est', 'sur',
    ]),
    diacritics: /[àâçéèêëîïôûùüÿœ]/gi,
  },
  {
    locale: 'de',
    stopwords: new Set([
      'der', 'die', 'das', 'und', 'ist', 'nicht', 'ein', 'eine', 'zu', 'mit',
      'auf', 'für', 'danke', 'bitte', 'ich', 'du', 'sie', 'wir', 'ihr', 'aber',
      'wie', 'was', 'wo',
    ]),
    diacritics: /[äöüß]/gi,
  },
  {
    locale: 'tr',
    stopwords: new Set([
      've', 'bir', 'bu', 'icin', 'için', 'degil', 'değil', 'ben', 'sen', 'o',
      'biz', 'siz', 'ama', 'neden', 'merhaba', 'tesekkur', 'teşekkür', 'lutfen',
      'lütfen', 'mi', 'mı', 'mu', 'mü',
    ]),
    diacritics: /[çğıİöşü]/gi,
  },
];

const NOTICE_BY_KIND = {
  attachments_disabled: {
    en: 'i cant check attachments rn, describe it in text',
    id: 'aku belum bisa cek lampiran sekarang, coba jelasin lewat teks',
    es: 'ahora no puedo revisar adjuntos, describelo en texto',
    pt: 'nao consigo verificar anexos agora, descreve em texto',
    fr: 'je peux pas verifier les pieces jointes la, decris en texte',
    de: 'ich kann anhaenge gerade nicht pruefen, beschreib es im text',
    tr: 'su an eklere bakamiyorum, metin olarak acikla',
    ar: 'ما اقدر افحص المرفقات حاليا، اشرحها نصيا',
    ru: 'я не могу проверить вложения сейчас, опиши текстом',
    ja: '今は添付を確認できないから、文章で説明して',
    ko: '지금 첨부파일을 확인할 수 없어서 텍스트로 설명해줘',
    zh: '我现在无法查看附件，先用文字描述一下',
  },
  media_unsupported: {
    en: 'i can read still images, text files, non-gif stickers, and emoji, but gifs and this media type are unsupported rn',
    id: 'aku bisa baca gambar diam, file teks, stiker non-gif, dan emoji, tapi gif dan jenis media ini belum didukung',
    es: 'puedo leer imagenes fijas, archivos de texto, stickers sin gif y emoji, pero los gif y este tipo de archivo aun no son compatibles',
    pt: 'eu leio imagens estaticas, arquivos de texto, stickers sem gif e emoji, mas gifs e esse tipo de midia ainda nao sao suportados',
    fr: 'je peux lire images fixes, fichiers texte, stickers non gif et emoji, mais les gifs et ce type de media ne sont pas encore pris en charge',
    de: 'ich kann standbilder, textdateien, nicht-gif-sticker und emoji lesen, aber gifs und dieser medientyp werden noch nicht unterstuetzt',
    tr: 'sabit gorsel, metin dosyasi, gif olmayan sticker ve emoji okuyabiliyorum ama gifler ve bu medya turu henuz desteklenmiyor',
    ar: 'اقدر اقرأ الصور الثابتة وملفات النص والستيكرات غير gif والايموجي، لكن صور gif وهذا النوع من الوسائط غير مدعوم حاليا',
    ru: 'я могу читать статичные изображения, текстовые файлы, стикеры без gif и эмодзи, но gif и этот тип медиа пока не поддерживаются',
    ja: '静止画像、テキストファイル、gif以外のスタンプ、絵文字は読めるけど、gifとこのメディア形式はまだ未対応',
    ko: '정지 이미지, 텍스트 파일, gif가 아닌 스티커, 이모지는 읽을 수 있지만 gif와 이 미디어 형식은 아직 지원되지 않아',
    zh: '我可以读取静态图片、文本文件、非gif贴纸和表情，但gif和这种媒体类型暂不支持',
  },
};

function normalizeLocale(locale) {
  const raw = String(locale || 'en').trim().toLowerCase();
  if (!raw) return 'en';
  const base = raw.split(/[-_]/)[0];
  if (SUPPORTED_LOCALES.has(base)) return base;
  return 'en';
}

function tokenizeLatinText(text) {
  const raw = String(text || '').toLowerCase().replace(/['`]/g, "'");
  if (!raw) return [];
  try {
    return raw.match(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu) || [];
  } catch {
    return raw.match(/[a-z0-9]+(?:'[a-z0-9]+)*/g) || [];
  }
}

function countStopwords(tokens, stopwords) {
  let count = 0;
  for (const token of tokens) {
    if (stopwords.has(token)) count += 1;
  }
  return count;
}

function detectLatinLocale(text) {
  const tokens = tokenizeLatinText(text);
  if (tokens.length === 0) return '';

  let best = {
    locale: '',
    score: 0,
    hits: 0,
    diacritics: 0,
  };

  for (const rule of LATIN_LOCALE_RULES) {
    const hits = countStopwords(tokens, rule.stopwords);
    let score = hits / Math.max(4, tokens.length);

    let diacritics = 0;
    if (rule.diacritics) {
      const matches = String(text || '').match(rule.diacritics) || [];
      diacritics = matches.length;
      if (diacritics > 0) {
        score += 0.25 + Math.min(0.15, diacritics * 0.05);
      }
    }

    if (score > best.score) {
      best = { locale: rule.locale, score, hits, diacritics };
    }
  }

  if (!best.locale) return '';
  const smallSample = tokens.length <= 4;
  const strongHit = best.hits >= 2 || (best.hits >= 1 && smallSample) || best.diacritics > 0;
  if (!strongHit || best.score < 0.2) return '';
  return best.locale;
}

const INDONESIAN_SLANG_REGEX = /\b(?:wkwk\w*|awok\w*|aowk\w*|woilah|jirla|jir|bg|bang|omj)\b/i;

function detectIndonesianSignal(text) {
  const raw = String(text || '');
  if (!raw) return false;
  const tokens = tokenizeLatinText(raw);
  const idRule = LATIN_LOCALE_RULES.find((rule) => rule.locale === 'id');
  const hitCount = idRule ? countStopwords(tokens, idRule.stopwords) : 0;
  if (hitCount >= 2) return true;
  return INDONESIAN_SLANG_REGEX.test(raw);
}

function detectLocaleFromText(text) {
  const raw = String(text || '').trim();
  if (!raw) return '';

  const scriptLocale = detectScriptLocale(raw);
  if (scriptLocale) return scriptLocale;

  const latinLocale = detectLatinLocale(raw);
  if (latinLocale) return latinLocale;

  return '';
}

/**
 * Detect reply language based on script + Latin heuristics.
 * Returns 'en' when uncertain.
 */
function detectReplyLanguage({ messageText = '', repliedText = '', allowReplyFallback = true } = {}) {
  const direct = detectLocaleFromText(messageText);
  if (direct) return direct;
  if (allowReplyFallback) {
    const replied = detectLocaleFromText(repliedText);
    if (replied) return replied;
  }
  return 'en';
}

function getLocalizedAttachmentNotice(kind, locale = 'en') {
  const normalizedLocale = normalizeLocale(locale);
  const group = NOTICE_BY_KIND[kind] || NOTICE_BY_KIND.media_unsupported;
  return group[normalizedLocale] || group.en || NOTICE_BY_KIND.media_unsupported.en;
}

module.exports = {
  detectReplyLanguage,
  getLocalizedAttachmentNotice,
  normalizeLocale,
  detectScriptLocale,
  isLikelyEnglishText,
  shouldRetryForLocaleMismatch,
};
