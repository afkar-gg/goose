const {
  createAttachmentContextBuilder,
  fetchAttachmentBuffer,
  detectMediaMimeType,
} = require('./attachmentContext');

const MAX_MEDIA_BYTES = 8 * 1024 * 1024;
const GEMINI_MEDIA_PROMPT = 'Describe this file in one detailed but concise paragraph. If it contains visible text, transcribe it exactly on a separate line starting with OCR: .';

function splitCaptionAndOcr(raw) {
  const text = String(raw?.text ?? raw ?? '').trim();
  const ocrIndex = text.search(/^OCR:/im);
  if (ocrIndex === -1) return { caption: text, ocrText: '' };
  return {
    caption: text.slice(0, ocrIndex).replace(/^Caption:\s*/i, '').trim(),
    ocrText: text.slice(ocrIndex).replace(/^OCR:\s*/i, '').replace(/^none$/i, '').trim(),
  };
}

function createMediaDescriber({
  getReadyKeys = () => [],
  isGeminiAllowed = () => true,
  geminiMediaAnalyze,
  groqImageCaption,
  huggingfaceImageCaption,
  fetchBuffer = fetchAttachmentBuffer,
} = {}) {
  async function tryKeys(provider, run) {
    for (const key of getReadyKeys(provider)) {
      try {
        const result = splitCaptionAndOcr(await run(key));
        if (result.caption || result.ocrText) return result;
      } catch (err) {
        console.error(`[media describer] ${provider} failed:`, err?.message || err);
      }
    }
    return null;
  }

  async function analyzeMedia(attachment) {
    if (Number(attachment?.size || 0) > MAX_MEDIA_BYTES) return null;
    const buf = await fetchBuffer(attachment.url);
    const mimeType = detectMediaMimeType(buf) || String(attachment.contentType || 'image/png');
    const isImage = mimeType.startsWith('image/');
    const kind = isImage ? 'image' : mimeType.split('/')[0] || 'file';

    if ((!isImage || isGeminiAllowed()) && typeof geminiMediaAnalyze === 'function') {
      const result = await tryKeys('gemini', (apiKey) => geminiMediaAnalyze({
        apiKey,
        media: [{ mimeType, base64: buf.toString('base64') }],
        prompt: GEMINI_MEDIA_PROMPT,
      }));
      if (result) return { kind, ...result };
    }
    if (!isImage) return null;

    const visionRunners = [
      ['groq', groqImageCaption],
      ['huggingface', huggingfaceImageCaption],
    ];
    for (const [provider, caption] of visionRunners) {
      if (typeof caption !== 'function') continue;
      const result = await tryKeys(provider, (apiKey) => caption({ apiKey, imageBuffer: buf, imageMimeType: mimeType }));
      if (result) return { kind, ...result };
    }
    return null;
  }

  const buildContext = createAttachmentContextBuilder();

  return async function describeAttachments(attachments = []) {
    const list = attachments.filter(Boolean);
    if (list.length === 0) return '';
    const context = await buildContext(
      { attachments: list, content: '' },
      { analyzeImage: analyzeMedia, allowStickerAnalysis: false },
    );
    const lines = [...context.lines];
    for (const blocked of context.blocked) {
      lines.push(`[attachment ${blocked.name}: could not be read]`);
    }
    return lines.join('\n');
  };
}

module.exports = {
  createMediaDescriber,
  splitCaptionAndOcr,
};
