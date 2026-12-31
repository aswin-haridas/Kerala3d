const SPOT_GLIDE = 0.03;

export function noiseLoop(ctx) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  return buffer;
}

export function noiseBurst(t, start, decay) {
  return t < start ? 0 : (Math.random() * 2 - 1) * Math.exp(-(t - start) * decay);
}

export function shotBuffer(ctx, seconds, sampleAt) {
  const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * seconds), ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) {
    samples[i] = Math.tanh(sampleAt(i / ctx.sampleRate)) * (1 - i / samples.length);
  }
  return buffer;
}

export const between = (low, high) => low + Math.random() * (high - low);

export function playLoop(ctx, buffer) {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.start();
  return source;
}

export function filter(ctx, type, frequency, q, gain = 0) {
  const node = ctx.createBiquadFilter();
  node.type = type;
  node.frequency.value = frequency;
  node.Q.value = q;
  node.gain.value = gain;
  return node;
}

export const chain = (...nodes) => nodes.reduce((from, to) => from.connect(to));

export function createSpot(ctx, output, { near, far, rolloff = 1 }) {
  const panner = new PannerNode(ctx, { panningModel: 'equalpower', distanceModel: 'inverse', refDistance: near, maxDistance: far, rolloffFactor: rolloff });
  panner.connect(output);
  let lastX = NaN;
  let lastY = NaN;
  let lastZ = NaN;
  return {
    input: panner,
    moveTo(x, y, z) {
      const now = ctx.currentTime;
      if (Math.abs(x - lastX) > 0.01) {
        lastX = x;
        panner.positionX.setTargetAtTime(x, now, SPOT_GLIDE);
      }
      if (Math.abs(y - lastY) > 0.01) {
        lastY = y;
        panner.positionY.setTargetAtTime(y, now, SPOT_GLIDE);
      }
      if (Math.abs(z - lastZ) > 0.01) {
        lastZ = z;
        panner.positionZ.setTargetAtTime(z, now, SPOT_GLIDE);
      }
    },
    jumpTo(x, y, z) {
      lastX = x;
      lastY = y;
      lastZ = z;
      panner.positionX.value = x;
      panner.positionY.value = y;
      panner.positionZ.value = z;
    },
  };
}
