const DEFAULT_MAX_ATTACHMENTS = 3;
const DEFAULT_TEXT_MAX_BYTES = 40000;
const DEFAULT_TEXT_MAX_CHARS = 8000;

const TEXT_EXTENSIONS = new Set([
  '.txt', '.log', '.md', '.json', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx',
  '.css', '.scss', '.html', '.htm', '.xml', '.yaml', '.yml', '.toml', '.ini',
  '.cfg', '.conf', '.csv', '.tsv', '.env', '.sh', '.bash', '.zsh', '.ps1',
  '.sql', '.py', '.rb', '.php', '.go', '.rs', '.java', '.c', '.h', '.cpp',
  '.hpp', '.swift', '.kt', '.kts', '.lua', '.bat', '.cmd', '.gitignore',
  '.gitattributes', '.editorconfig', '.dockerfile', '.properties',
]);

const IMAGE_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.webp', '.bmp', '.tif', '.tiff', '.heic', '.heif',
  '.avif', '.svg',
]);
const VIDEO_EXTENSIONS = new Set([
  '.mp4', '.mov', '.quicktime', '.webm', '.mkv', '.avi', '.m4v', '.hevc',
]);
const AUDIO_EXTENSIONS = new Set([
  '.mp3', '.wav', '.ogg', '.oga', '.opus', '.flac', '.m4a', '.aac', '.aiff',
  '.wma',
]);

function classifyAttachmentType(attachment) {
  const name = String(attachment?.name || '').toLowerCase();
  const contentType = String(attachment?.contentType || '').toLowerCase();
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.')) : '';

  if (
    contentType.startsWith('text/') ||
    contentType === 'application/json' ||
    contentType === 'application/javascript' ||
    contentType === 'application/xml' ||
    contentType === 'application/x-www-form-urlencoded' ||
    TEXT_EXTENSIONS.has(ext)
  ) {
    return 'text';
  }
  if (
    contentType.startsWith('image/') ||
    contentType.startsWith('video/') ||
    contentType.startsWith('audio/') ||
    contentType === 'application/pdf' ||
    IMAGE_EXTENSIONS.has(ext) ||
    VIDEO_EXTENSIONS.has(ext) ||
    AUDIO_EXTENSIONS.has(ext) ||
    ext === '.pdf' ||
    ext === '.gif'
  ) {
    return 'media';
  }
  return 'other';
}

async function fetchAttachmentBuffer(url, { timeoutMs = 15000 } = {}) {
  if (!url) throw new Error('missing attachment url');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const ab = await res.arrayBuffer();
    return Buffer.from(ab);
  } finally {
    clearTimeout(timer);
  }
}

function createAttachmentContextBuilder({
  extractCustomEmojiTokens = () => [],
  extractUnicodeEmojiTokens = () => [],
  textMaxBytes = DEFAULT_TEXT_MAX_BYTES,
  textMaxChars = DEFAULT_TEXT_MAX_CHARS,
  maxAttachments = DEFAULT_MAX_ATTACHMENTS,
} = {}) {
  return async function buildAttachmentContext(
    message,
    {
      analyzeImage,
      includeFileAttachments = true,
      allowStickerAnalysis = true,
      extraAttachments = [],
    } = {},
  ) {
    const result = {
      lines: [],
      count: 0,
      allowed: [],
      blocked: [],
      stickers: [],
      emoji: { custom: [], unicode: [] },
    };

    const fileAttachments = Array.isArray(message?.attachments)
      ? message.attachments
      : message?.attachments && typeof message.attachments.values === 'function'
        ? [...message.attachments.values()]
        : [];
    const allFileAttachments = [...fileAttachments, ...(Array.isArray(extraAttachments) ? extraAttachments : [])];

    const customEmojiTokens = (extractCustomEmojiTokens(message?.content || '') || []).filter(Boolean);
    const unicodeEmojiTokens = (extractUnicodeEmojiTokens(message?.content || '') || []).filter(Boolean);
    if (customEmojiTokens.length) result.emoji.custom = customEmojiTokens;
    if (unicodeEmojiTokens.length) result.emoji.unicode = unicodeEmojiTokens;
    if (customEmojiTokens.length) {
      result.lines.push(`custom emoji in message: ${customEmojiTokens.join(' ')}`);
    }

    if (includeFileAttachments === false) {
      result.count = allFileAttachments.length;
      return result;
    }

    let mediaProcessed = 0;
    for (const attachment of allFileAttachments) {
      if (!attachment || !attachment.url) continue;
      if (mediaProcessed >= maxAttachments) {
        result.blocked.push({ name: attachment.name || 'attachment', reason: 'max-attachments' });
        continue;
      }

      const type = classifyAttachmentType(attachment);
      if (type === 'other') {
        result.blocked.push({ name: attachment.name || 'attachment' });
        continue;
      }
      mediaProcessed += 1;
      result.count += 1;

      if (type === 'text') {
        let buf = null;
        try {
          buf = await fetchAttachmentBuffer(attachment.url);
        } catch (e) {
          console.error(`[attachments] failed to fetch text attachment ${attachment.name}:`, String(e?.message || e));
        }
        if (!buf) {
          result.blocked.push({ name: attachment.name || 'attachment' });
          continue;
        }
        const size = Number(attachment.size || buf.length);
        if (size > textMaxBytes) {
          result.blocked.push({ name: attachment.name || 'attachment', reason: 'too-large' });
          continue;
        }
        const preview = buf.toString('utf8').slice(0, textMaxChars);
        const entry = {
          info: {
            kind: 'text',
            name: attachment.name || 'text',
            size,
            text: preview,
            url: attachment.url,
          },
        };
        result.allowed.push(entry);
        result.lines.push(
          `[attachment text: ${attachment.name || 'text'} | chars: ${preview.length}]\n${preview}`,
        );
        continue;
      }

      const analysis =
        typeof analyzeImage === 'function'
          ? await analyzeImage(attachment).catch(() => null)
          : null;
      const caption = String(analysis?.caption || '').trim();
      const ocrText = String(analysis?.ocrText || '').trim();
      const ignoredMediaKind = String(analysis?.kind || '').trim();
      if (!caption && !ocrText && ignoredMediaKind !== 'video') {
        result.blocked.push({ name: attachment.name || 'attachment' });
        continue;
      }
      const entry = {
        info: {
          kind: 'media',
          name: attachment.name || 'attachment',
          size: Number(attachment.size || 0),
          caption,
          ocrText,
          url: attachment.url,
          contentType: attachment.contentType || '',
        },
      };
      result.allowed.push(entry);
      const label = String(analysis?.kind || '').trim() || 'media';
      const captionPart = caption ? ` | caption: ${caption}` : '';
      const ocrPart = ocrText ? ` | ocr: ${ocrText}` : '';
      result.lines.push(
        `[attachment ${label}: ${attachment.name || 'attachment'}${captionPart}${ocrPart}]`,
      );
    }

    const stickers =
      message?.stickers && typeof message.stickers.values === 'function'
        ? [...message.stickers.values()]
        : [];
    if (allowStickerAnalysis && typeof analyzeImage === 'function') {
      for (const sticker of stickers) {
        const analysis = await analyzeImage({
          url: sticker?.url || '',
          name: sticker?.name || 'sticker',
          contentType: 'image/webp',
          size: 0,
        }).catch(() => null);
        const caption = String(analysis?.caption || '').trim();
        if (!caption) {
          result.blocked.push({ name: sticker?.name || 'sticker' });
          continue;
        }
        result.stickers.push({
          info: { kind: 'sticker', name: sticker?.name || 'sticker', caption },
        });
        result.lines.push(`[sticker: ${sticker?.name || 'sticker'} | caption: ${caption}]`);
      }
    }

    return result;
  };
}

function detectMediaMimeType(buf) {
  if (!buf || buf.length < 12) return null;
  const head = buf.subarray(0, 12);
  if (head[0] === 0x47 && head[1] === 0x49 && head[2] === 0x46) return 'image/gif'; // GIF87a/GIF89a
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return 'image/png';
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46) return 'application/pdf';
  if (head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46) {
    const tag = head.subarray(8, 12).toString('latin1');
    if (tag === 'WEBP') return 'image/webp';
  }
  if (head.subarray(4, 8).toString('latin1') === 'ftyp') return 'video/mp4';
  if (head.subarray(4, 12).toString('latin1').startsWith('ftyp')) return 'video/quicktime';
  return null;
}

module.exports = {
  classifyAttachmentType,
  createAttachmentContextBuilder,
  fetchAttachmentBuffer,
  detectMediaMimeType,
};
