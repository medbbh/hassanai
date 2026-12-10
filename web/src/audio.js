let context = null;

/** Phones only allow sound after a touch, so this is called on every press. */
export function wakeAudio() {
  if (!context) context = new (window.AudioContext || window.webkitAudioContext)();
  context.resume();
  return context;
}

export async function playUrl(url, onEnd) {
  wakeAudio();
  const data = await (await fetch(url)).arrayBuffer();
  const source = context.createBufferSource();
  source.buffer = await context.decodeAudioData(data);
  source.connect(context.destination);
  source.onended = onEnd || null;
  source.start();
}

/** Any phone recording -> mono samples at the wanted rate. */
async function toSamples(blob, rate) {
  const decoded = await wakeAudio().decodeAudioData(await blob.arrayBuffer());
  const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * rate)), rate);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start();
  return (await offline.startRendering()).getChannelData(0);
}

/** Samples -> the bytes of a 16 bit mono WAV file. */
function toWavBytes(samples, rate) {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const write = (at, text) => {
    for (let i = 0; i < text.length; i++) view.setUint8(at + i, text.charCodeAt(i));
  };
  write(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); write(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true);
  view.setUint16(34, 16, true); write(36, 'data'); view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
  }
  return new Uint8Array(view.buffer);
}

/**
 * For training a voice: a 24 kHz WAV, with its length in seconds and how loud the phone recorded it (0 to 1).
 * Phones record softly with their automatic volume off, so the sound is raised here.
 */
export async function toStudioWav(blob) {
  const samples = await toSamples(blob, 24000);
  const sizes = Float32Array.from(samples, Math.abs).sort();
  const peak = sizes[sizes.length - 1];
  // the loudest 0.1% do not count, so a tap on the screen cannot keep the voice quiet
  const loud = sizes[Math.floor(sizes.length * 0.999)];
  const gain = Math.min(30, 0.6 / Math.max(loud, 0.0001));  // never more than 30 times, silence stays silence
  const raised = samples.map(sample => sample * gain);
  const wav = new Blob([toWavBytes(raised, 24000)], { type: 'audio/wav' });
  return { wav, seconds: samples.length / 24000, peak };
}

/** For Hassan's ear: a 16 kHz WAV, base64. */
export async function toWavBase64(blob) {
  const bytes = toWavBytes(await toSamples(blob, 16000), 16000);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(binary);
}
