/** Fixed OpenAI Image API adapter. No external URL, provider fallback, chat context or retries. */
export const IMAGE_MODELS = Object.freeze(['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst']);
export const IMAGE_SIZES = Object.freeze(['1024x1024', '1024x1536', '1536x1024']);
const MAX_JSON = 16 * 1024 * 1024;
const MAX_PNG = 12 * 1024 * 1024;
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
export class CloudImageError extends Error {
  constructor(status, message) { super(message); this.name = 'CloudImageError'; this.status = status; }
}

function fail(status, message) { throw new CloudImageError(status, message); }

async function boundedResponse(response, limit) {
  const declared = Number(response.headers?.get('content-length') || '0');
  if (declared > limit) {
    await response.body?.cancel().catch(() => {});
    fail(502, 'Image service returned more data than the allowed response size.');
  }
  if (!response.body) fail(502, 'Image service returned an empty response.');
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        await reader.cancel().catch(() => {});
        fail(502, 'Image service returned more data than the allowed response size.');
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, bytes);
}

/** The v1 Image API returns raster image bytes as base64; never retrieve returned URLs. */
function pngFromBase64(value, size) {
  if (typeof value !== 'string' || !value || value.length > Math.ceil(MAX_PNG / 3) * 4 ||
      value.length % 4 || /[^A-Za-z0-9+/=]/.test(value) ||
      /=[^=]/.test(value) || value.endsWith('===')) {
    fail(502, 'Image service did not return valid base64 PNG data.');
  }
  const png = Buffer.from(value, 'base64');
  if (png.length > MAX_PNG || png.length < 45 || !png.subarray(0, 8).equals(PNG_SIGNATURE) ||
      png.toString('base64') !== value) {
    fail(502, 'Image service returned invalid or unsupported image bytes.');
  }
  if (png.readUInt32BE(8) !== 13 || png.toString('ascii', 12, 16) !== 'IHDR') {
    fail(502, 'Image service returned an invalid PNG header.');
  }
  const [width, height] = size.split('x').map(Number);
  if (png.readUInt32BE(16) !== width || png.readUInt32BE(20) !== height) {
    fail(502, 'Image service returned an unexpected image size.');
  }
  // Check all chunk boundaries, require actual image data and exact IEND. This
  // avoids serving a PNG signature alone, truncated data, or appended payload.
  let position = 8;
  let chunks = 0;
  let hasData = false;
  while (position + 12 <= png.length && ++chunks <= 20000) {
    const length = png.readUInt32BE(position);
    const type = png.toString('ascii', position + 4, position + 8);
    const next = position + length + 12;
    if (next > png.length || !/^[A-Za-z]{4}$/.test(type)) break;
    if (type === 'IDAT' && length > 0) hasData = true;
    if (type === 'IEND') {
      if (length === 0 && hasData && next === png.length) return png;
      break;
    }
    position = next;
  }
  fail(502, 'Image service returned a truncated or invalid PNG.');
}

function providerFailure(status) {
  if (status === 401 || status === 403) return 'OpenAI rejected this API key or the key does not have image-model access. Check provider Settings and your account.';
  if (status === 429) return 'OpenAI image generation is rate-limited or has insufficient quota. Check the provider account before retrying.';
  if (status === 400 || status === 404) return 'OpenAI rejected this image request or the selected model is unavailable for this account.';
  return 'OpenAI image generation did not complete. No image was received; check the provider account before retrying.';
}

export async function generateCloudImage({ payload, key, fetchImpl = fetch, signal }) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload))
    fail(400, 'Choose an image model, size, and prompt.');
  if (payload.consent !== true)
    fail(403, 'Confirm that this prompt will be sent to OpenAI and may incur API charges.');
  if (!IMAGE_MODELS.includes(payload.model))
    fail(400, 'Choose a supported GPT Image model.');
  if (!IMAGE_SIZES.includes(payload.size))
    fail(400, 'Choose a supported image size.');
  if (typeof payload.prompt !== 'string' || !payload.prompt.trim() || payload.prompt.length > 4096)
    fail(400, 'Enter an image prompt of 1–4096 characters.');
  if (typeof key !== 'string' || !key.trim() || /[\r\n]/.test(key))
    fail(401, 'Configure an OpenAI API key in provider Settings first.');
  try {
    const response = await fetchImpl('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ model: payload.model, prompt: payload.prompt.trim(), size: payload.size,
        n: 1, quality: 'low', output_format: 'png' }),
      signal, redirect: 'error',
    });
    if (!response.ok) {
      // Do not relay provider bodies, which may contain input, credentials or internal details.
      await response.body?.cancel().catch(() => {});
      fail([400, 401, 403, 404, 429].includes(response.status) ? response.status : 502, providerFailure(response.status));
    }
    if (!(response.headers.get('content-type') || '').toLowerCase().includes('application/json')) {
      await response.body?.cancel().catch(() => {});
      fail(502, 'Image service returned an unexpected response format.');
    }
    const raw = await boundedResponse(response, MAX_JSON);
    let parsed;
    try { parsed = JSON.parse(raw.toString('utf8')); }
    catch { fail(502, 'Image service returned invalid JSON.'); }
    if (!Array.isArray(parsed?.data) || parsed.data.length !== 1)
      fail(502, 'Image service did not return exactly one image.');
    return pngFromBase64(parsed.data[0]?.b64_json, payload.size);
  } catch (error) {
    if (error instanceof CloudImageError) throw error;
    if (signal?.aborted || error?.name === 'AbortError')
      fail(499, 'Stopped waiting for image generation. OpenAI may still process or charge a submitted request.');
    fail(502, 'Could not reach OpenAI image generation. Check your network and provider account.');
  }
}
