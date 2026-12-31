import { chain, noiseBurst } from '../sound/audio.js';

const MASTER_LEVEL = 0.3;
const GLIDE = 0.02;
const SILENT_BELOW_RPM = 500;
const FADE_OUT_SECONDS = 0.25;
const OUTDOOR_SECONDS = 0.55;
const OUTDOOR_LEVEL = 0.3;
const REFLECTIONS = 9;

const gain = (ctx, value) => new GainNode(ctx, { gain: value });

function outdoors(ctx) {
  const buffer = ctx.createBuffer(2, Math.round(ctx.sampleRate * OUTDOOR_SECONDS), ctx.sampleRate);
  for (const channel of [0, 1]) {
    const samples = buffer.getChannelData(channel);
    let dull = 0;
    for (let i = 0; i < samples.length; i++) {
      dull += (noiseBurst(i / ctx.sampleRate, 0.012, 11) - dull) * 0.3;
      samples[i] = dull * 0.25;
    }
    for (let i = 0; i < REFLECTIONS; i++) {
      const at = 0.006 + Math.random() ** 1.5 * 0.12;
      samples[Math.round(at * ctx.sampleRate)] += (Math.random() < 0.5 ? -1 : 1) * Math.exp(-at * 20);
    }
  }
  return new ConvolverNode(ctx, { buffer });
}

function limiter(ctx) {
  return new WaveShaperNode(ctx, { curve: Float32Array.from({ length: 2049 }, (_, i) => Math.tanh(i / 1024 - 1)) });
}

export const loadEngineProcessor = (ctx) => ctx.audioWorklet.addModule(new URL('./engineProcessor.js', import.meta.url));

export function createEngineVoice(ctx, profile) {
  const node = new AudioWorkletNode(ctx, 'engine', { numberOfInputs: 0, outputChannelCount: [1], processorOptions: { profile } });
  const master = gain(ctx, 0);
  const out = gain(ctx, 1);
  const rpmInput = node.parameters.get('rpm');
  const loadInput = node.parameters.get('load');
  chain(node, master, limiter(ctx), out, ctx.destination);
  chain(out, outdoors(ctx), gain(ctx, OUTDOOR_LEVEL), ctx.destination);

  return {
    profile,
    update({ rpm, load }, audible) {
      const glide = (param, value) => param.setTargetAtTime(value, ctx.currentTime, GLIDE);
      const revs = Math.min(1, rpm / profile.redline);
      const running = Math.min(1, rpm / SILENT_BELOW_RPM);
      glide(rpmInput, rpm);
      glide(loadInput, load);
      glide(master.gain, audible ? running * MASTER_LEVEL * profile.level * (0.6 + revs * 0.3 + load * 0.45) : 0);
    },
    stop() {
      master.gain.setTargetAtTime(0, ctx.currentTime, FADE_OUT_SECONDS / 5);
      setTimeout(() => {
        node.port.postMessage('stop');
        node.disconnect();
        out.disconnect();
      }, FADE_OUT_SECONDS * 1000);
    },
  };
}
