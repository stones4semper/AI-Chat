import { useEffect, useRef, useState } from 'react';
import { Download, ImageIcon, Loader2, StopCircle } from 'lucide-react';
import { providerHeaders, providerPath } from '@/services/providers';

const MODELS = [
  { id: 'gpt-image-2.6-flare', label: 'GPT Image 2.6 Flare' },
  { id: 'gpt-image-2.6-sunburst', label: 'GPT Image 2.6 Sunburst' },
] as const;
const SIZES = [
  { id: '1024x1024', label: 'Square · 1024 × 1024' },
  { id: '1024x1536', label: 'Portrait · 1024 × 1536' },
  { id: '1536x1024', label: 'Landscape · 1536 × 1024' },
] as const;
const MAX_PNG_BYTES = 12 * 1024 * 1024;
const PNG = [137, 80, 78, 71, 13, 10, 26, 10];

async function readImage(response: Response) {
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(typeof result?.error === 'string' ? result.error : 'Image generation did not complete.');
  }
  if (response.headers.get('content-type')?.split(';')[0].trim() !== 'image/png' ||
      Number(response.headers.get('content-length') || '0') > MAX_PNG_BYTES || !response.body) {
    await response.body?.cancel().catch(() => {});
    throw new Error('Image generation returned an unsupported format or size.');
  }
  const reader = response.body.getReader();
  const chunks: ArrayBuffer[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_PNG_BYTES) {
        await reader.cancel().catch(() => {});
        throw new Error('Generated image exceeded the size limit.');
      }
      const chunk = new Uint8Array(value.byteLength);
      chunk.set(value);
      chunks.push(chunk.buffer);
    }
  } finally { reader.releaseLock(); }
  const blob = new Blob(chunks, { type: 'image/png' });
  const prefix = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
  if (prefix.length !== PNG.length || !PNG.every((v, index) => v === prefix[index]))
    throw new Error('Image generation returned invalid PNG data.');
  return blob;
}

/** An explicit, separately authorized cloud media request. Never reads chat history or attachments. */
export function ImageGenerationPanel() {
  const [model, setModel] = useState<string>(MODELS[0].id);
  const [size, setSize] = useState<string>(SIZES[0].id);
  const [prompt, setPrompt] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [image, setImage] = useState<{ url: string; name: string } | null>(null);
  const active = useRef<AbortController | null>(null);
  const urlRef = useRef<string | null>(null);
  const clearImage = () => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
    setImage(null);
  };
  useEffect(() => () => {
    active.current?.abort();
    active.current = null;
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
  }, []);

  async function generate() {
    if (active.current || !consent || !prompt.trim() || prompt.length > 4096) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setConsent(false);
    setError('');
    clearImage();
    try {
      const response = await fetch(providerPath('openai', 'image'), {
        method: 'POST', headers: providerHeaders, cache: 'no-store', signal: controller.signal,
        body: JSON.stringify({ model, size, prompt, consent: true }),
      });
      const blob = await readImage(response);
      if (controller.signal.aborted || active.current !== controller) return;
      const url = URL.createObjectURL(blob);
      urlRef.current = url;
      setImage({ url, name: 'stonecontext-image-' + Date.now() + '.png' });
    } catch (error) {
      if (active.current !== controller) return;
      setError(controller.signal.aborted
        ? 'Stopped waiting. The submitted OpenAI request may still be processed or billed.'
        : error instanceof Error ? error.message : 'Image generation did not complete.');
    } finally {
      if (active.current === controller) { active.current = null; setBusy(false); }
    }
  }

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4" aria-label="OpenAI image generation">
      <div className="flex items-center gap-2">
        <ImageIcon className="h-5 w-5 text-teal-700" aria-hidden="true" />
        <h3 className="font-semibold text-slate-800">Generate image · OpenAI cloud</h3>
      </div>
      <p className="text-sm text-slate-600">Requires your own OpenAI API key and access to the chosen image model. This request can incur charges. Keys stay on the local server; only the image prompt and selected settings are sent, never your chat history or files.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm text-slate-700">Image model
          <select className="block w-full rounded-lg border border-slate-200 bg-white p-2" value={model} disabled={busy} onChange={e => {setModel(e.target.value);setConsent(false);}}>
            {MODELS.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <label className="space-y-1 text-sm text-slate-700">Image size
          <select className="block w-full rounded-lg border border-slate-200 bg-white p-2" value={size} disabled={busy} onChange={e => {setSize(e.target.value);setConsent(false);}}>
            {SIZES.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
      </div>
      <label className="block space-y-1 text-sm text-slate-700">Image prompt
        <textarea className="block w-full resize-y rounded-lg border border-slate-200 p-3" rows={4} placeholder="Describe the image you want to generate..." value={prompt} maxLength={4096} disabled={busy} onChange={e => {setPrompt(e.target.value);setConsent(false);}} />
      </label>
      <p className="text-xs text-slate-500">One PNG image, low quality. {prompt.length}/4096 characters.</p>
      <label className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
        <input type="checkbox" className="mt-1" checked={consent} disabled={busy} onChange={e => setConsent(e.target.checked)} />
        <span>I agree to send this image prompt to OpenAI and understand this request may incur charges.</span>
      </label>
      <div className="flex gap-2">
        <button type="button" onClick={generate} disabled={busy || !consent || !prompt.trim()} className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImageIcon className="h-4 w-4" />}
          {busy ? 'Generating image…' : 'Generate image'}
        </button>
        {busy && <button type="button" onClick={() => active.current?.abort()} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm"><StopCircle className="h-4 w-4" />Stop waiting</button>}
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {image && <div className="space-y-3" aria-live="polite">
        <img src={image.url} alt="Generated image preview" className="max-h-[420px] w-full rounded-lg border border-slate-200 object-contain" />
        <a href={image.url} download={image.name} className="inline-flex items-center gap-2 rounded-lg border border-teal-300 bg-teal-50 px-3 py-2 text-sm font-medium text-teal-800"><Download className="h-4 w-4" />Download PNG</a>
      </div>}
    </section>
  );
}

export default ImageGenerationPanel;
