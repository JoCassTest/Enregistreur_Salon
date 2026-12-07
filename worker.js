// Transcription Whisper 100 % dans le navigateur (Transformers.js + ONNX Runtime).
// Le modèle est téléchargé une seule fois depuis Hugging Face puis gardé en cache sur le téléphone.
import { pipeline, env } from './vendor/transformers.min.js';

env.allowLocalModels = false;
env.useBrowserCache = true;
env.backends.onnx.wasm.wasmPaths = new URL('./vendor/', self.location.href).href;

let asr = null;
let loadedKey = null;

function post(msg) { self.postMessage(msg); }

async function build(model, device) {
  const files = {};
  const progress_callback = (p) => {
    if (p.status === 'progress' && p.file) {
      files[p.file] = { loaded: p.loaded || 0, total: p.total || 0 };
      let loaded = 0, total = 0;
      for (const f of Object.values(files)) { loaded += f.loaded; total += f.total; }
      post({ type: 'download', loaded, total });
    }
  };
  const dtype = device === 'webgpu'
    ? { encoder_model: 'fp32', decoder_model_merged: 'q4' }
    : 'q8';
  return pipeline('automatic-speech-recognition', model, { device, dtype, progress_callback });
}

async function getPipeline(model, devicePref) {
  const key = model + '|' + devicePref;
  if (asr && loadedKey === key) return asr;
  if (asr && asr.dispose) { try { await asr.dispose(); } catch (_) { /* ignore */ } }
  asr = null;

  const canGPU = !!self.navigator.gpu;
  const tryOrder = devicePref === 'wasm' ? ['wasm']
    : devicePref === 'webgpu' ? ['webgpu']
    : canGPU ? ['webgpu', 'wasm'] : ['wasm'];

  let lastErr;
  for (const device of tryOrder) {
    try {
      post({ type: 'status', text: `Chargement du modèle (${device === 'webgpu' ? 'GPU' : 'CPU'})…` });
      const p = await build(model, device);
      // Petit test sur 1 s de silence pour vérifier que le moteur fonctionne vraiment.
      await p(new Float32Array(16000), { chunk_length_s: 30 });
      asr = p;
      loadedKey = key;
      post({ type: 'ready', device });
      return asr;
    } catch (e) {
      lastErr = e;
      post({ type: 'status', text: `Moteur ${device} indisponible, essai suivant…` });
    }
  }
  throw lastErr || new Error('Aucun moteur disponible');
}

self.onmessage = async (e) => {
  const msg = e.data;
  try {
    if (msg.type === 'load') {
      await getPipeline(msg.model, msg.device);
      post({ type: 'loaded' });
    } else if (msg.type === 'transcribe') {
      const p = await getPipeline(msg.model, msg.device);
      const opts = { task: 'transcribe', chunk_length_s: 30, stride_length_s: 5 };
      if (msg.language && msg.language !== 'auto') opts.language = msg.language;
      const results = [];
      for (let i = 0; i < msg.segments.length; i++) {
        const seg = msg.segments[i];
        post({ type: 'segment-start', index: i, count: msg.segments.length });
        let text = '';
        if (seg.audio.length >= 16000 * 0.5) {
          const out = await p(seg.audio, opts);
          text = (Array.isArray(out) ? out.map((o) => o.text).join(' ') : out.text || '').trim();
        }
        results.push(text);
        post({ type: 'segment-done', index: i, count: msg.segments.length, text });
      }
      post({ type: 'done', id: msg.id, results });
    }
  } catch (err) {
    post({ type: 'error', id: msg.id, message: String(err && err.message ? err.message : err) });
  }
};
