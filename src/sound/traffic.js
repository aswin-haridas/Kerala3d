import { between, chain, createSpot, filter, playLoop } from './audio.js';

const TRAFFIC_LEVEL = 1;
const WASH_LEVEL = 0.15;
const HORN_LEVEL = 0.2;
const VOICES = 6;
const VOICE_RANGE = 130;
const HORN_VOICES = 3;
const HORN_RANGE = 320;
const WASH_RANGE = 1500;
const HOLD_BIAS = 0.8;
const NOBODY = -1;
const REASSIGN_SECONDS = 0.25;
const FADE_SECONDS = 0.3;
const GLIDE = 0.06;
const TELEPORT_METRES = 12;
const SPEED_OF_SOUND = 343;
const FASTEST_LISTENER = 60;
const NOISE_SECONDS = 7;
const ENGINE_LOOP_SECONDS = 1.6;
const RASP_DECAY = 90;
const HORN_LOOP_SECONDS = 0.25;
const SATURATION = 2.6;
const BUSYNESS = { Morning: 1, Sunset: 1, Evening: 0.5, Monsoon: 0.7 };

const SPONTANEOUS_GAP = [5, 15];
const SPONTANEOUS_VOLUME = 0.7;
const FIRST_PATIENCE = [1.6, 3.4];
const PATIENCE_GAPS = [[3.5, 6], [5, 8], [14, 26]];
const CALM_SECONDS = 2;
const HUSH_SECONDS = 2.5;

const ENGINES = {
  auto: {
    firing: 24, idle: 0.48, cruise: 1.55, level: 0.062, tyres: 0.03,
    strokes: [1, 0.78, 0.94, 0.7], rasp: 0.35, tones: [[175, 30, 1], [430, 55, 0.7], [1150, 120, 0.4]],
  },
  bullet: {
    firing: 16, idle: 0.52, cruise: 1.5, level: 0.075, tyres: 0.03,
    strokes: [1, 0.9, 0.97, 0.84], rasp: 0.25, tones: [[92, 22, 1], [196, 34, 0.9], [520, 80, 0.55]],
  },
  commuter: {
    firing: 45, idle: 0.42, cruise: 1.35, level: 0.045, tyres: 0.03,
    strokes: [1, 0.92], rasp: 0.3, tones: [[240, 70, 1], [690, 120, 0.6], [1900, 260, 0.3]],
  },
  car: {
    firing: 62, idle: 0.42, cruise: 1.15, level: 0.022, tyres: 0.13,
    strokes: [1, 0.88, 0.96, 0.84], rasp: 0.3, tones: [[105, 50, 1], [230, 80, 0.9], [620, 150, 0.4]],
  },
  bus: {
    firing: 66, idle: 0.5, cruise: 1.2, level: 0.08, tyres: 0.13,
    strokes: [1, 0.72, 0.9, 0.62, 0.95, 0.78], rasp: 1, tones: [[70, 40, 0.8], [145, 50, 0.9], [410, 110, 0.7], [1450, 220, 1.1], [2500, 340, 0.8]],
  },
  truck: {
    firing: 54, idle: 0.52, cruise: 1.15, level: 0.09, tyres: 0.14,
    strokes: [1, 0.6, 0.92, 0.7, 0.85, 0.55], rasp: 1.1, tones: [[58, 34, 0.9], [122, 44, 1], [330, 90, 0.8], [1250, 190, 1.2], [2200, 300, 0.9]],
  },
};

const HORNS = {
  auto: {
    eagerness: 1.2, tones: [372], brightness: 1900, volume: 0.75,
    calls: [
      [[[0, 0.09], [0.16, 0.12]], [[0, 0.07], [0.13, 0.07], [0.26, 0.1]]],
      [[[0, 0.1], [0.17, 0.1], [0.36, 0.3]]],
      [[[0, 0.11], [0.18, 0.11], [0.36, 0.11], [0.56, 0.5]]],
    ],
  },
  bike: {
    eagerness: 1.2, tones: [468], brightness: 2700, volume: 0.65,
    calls: [
      [[[0, 0.07], [0.13, 0.1]], [[0, 0.14]]],
      [[[0, 0.08], [0.14, 0.08], [0.3, 0.2]]],
      [[[0, 0.08], [0.14, 0.08], [0.28, 0.08], [0.45, 0.42]]],
    ],
  },
  car: {
    eagerness: 0.7, tones: [408, 508], brightness: 2200, volume: 0.85,
    calls: [
      [[[0, 0.16]], [[0, 0.11], [0.2, 0.15]]],
      [[[0, 0.16], [0.27, 0.36]]],
      [[[0, 0.2], [0.3, 0.75]]],
    ],
  },
  bus: {
    eagerness: 2, tones: [312, 392], brightness: 1500, volume: 1,
    calls: [
      [
        [[0, 0.13], [0.15, 0.13, 1.26], [0.3, 0.13, 1.5], [0.45, 0.32, 1.26]],
        [[0, 0.14, 1.5], [0.16, 0.14, 1.26], [0.32, 0.14, 1.5], [0.48, 0.14, 1.26], [0.64, 0.34]],
        [[0, 0.12], [0.18, 0.4, 1.33]],
      ],
      [[[0, 0.12, 1.5], [0.14, 0.12, 1.26], [0.28, 0.12, 1.5], [0.42, 0.12, 1.26], [0.56, 0.5, 1.5]]],
      [[[0, 0.3], [0.33, 0.3, 1.26], [0.66, 0.8, 1.5]]],
    ],
  },
  truck: {
    eagerness: 0.8, tones: [184, 232, 276], brightness: 900, volume: 1,
    calls: [
      [[[0, 0.45]], [[0, 0.2], [0.32, 0.4]]],
      [[[0, 0.3], [0.45, 0.6]]],
      [[[0, 1.3]]],
    ],
  },
};

const clamp01 = (value) => Math.max(0, Math.min(1, value));
const within = ([low, high], random) => low + random() * (high - low);
const distanceTo = (listener, { x, y, z }) => Math.hypot(x - listener.x, y - listener.y, z - listener.z);
const fadeBy = (distance, range) => clamp01(1 - distance / range) ** 0.5;
const airCutoff = (distance) => 15000 / (1 + distance / 30);

export const engineFor = (kind, index) => (kind === 'bike' ? (index % 3 === 0 ? 'bullet' : 'commuter') : kind);
export const pitchFor = (index) => 0.93 + ((index * 0.618) % 1) * 0.14;

export const washLevel = (distance, time) => (
  (BUSYNESS[time] ?? 1) * clamp01(1 - distance / WASH_RANGE) / (1 + (Math.max(0, distance - 15) / 130) ** 1.1)
);
export const washCutoff = (distance) => 260 + 840 / (1 + (distance / 80) ** 1.5);

export function dopplerRate(listener, listenerVelocity, vehicle) {
  const dx = vehicle.x - listener.x;
  const dz = vehicle.z - listener.z;
  const distance = Math.max(1, Math.hypot(dx, dz));
  const approach = (listenerVelocity.x * dx + listenerVelocity.z * dz) / distance;
  const retreat = (vehicle.vx * dx + vehicle.vz * dz) / distance;
  return (SPEED_OF_SOUND + approach) / (SPEED_OF_SOUND + retreat);
}

export function chooseOwners(owners, traffic, listener) {
  const wanted = traffic
    .map((vehicle, index) => ({ index, distance: distanceTo(listener, vehicle) * (owners.includes(index) ? HOLD_BIAS : 1) }))
    .filter(({ distance }) => distance < VOICE_RANGE)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, owners.length)
    .map(({ index }) => index);
  const arriving = wanted.filter((index) => !owners.includes(index));
  return owners.map((owner) => (wanted.includes(owner) ? owner : arriving.shift() ?? NOBODY));
}

export function createMood() {
  return { hush: 0, spontaneousIn: 4, drivers: [] };
}

const calmDriver = (random) => ({ waited: 0, calm: 0, honks: 0, honkAt: within(FIRST_PATIENCE, random) });

function losesPatience(driver, dt, hushed, random) {
  driver.calm = 0;
  driver.waited += dt;
  if (hushed || driver.waited < driver.honkAt) return false;
  driver.honkAt = driver.waited + within(PATIENCE_GAPS[Math.min(driver.honks, PATIENCE_GAPS.length - 1)], random);
  driver.honks++;
  return true;
}

function impatientHonk(mood, traffic, dt, random) {
  let honk = null;
  const drivers = mood.drivers;
  for (let index = 0; index < traffic.length; index++) {
    let driver = drivers[index];
    if (!driver) {
      driver = calmDriver(random);
      drivers[index] = driver;
    }
    if (!traffic[index].blocked) {
      driver.calm += dt;
      if (driver.waited > 0 && driver.calm > CALM_SECONDS) drivers[index] = calmDriver(random);
    } else if (losesPatience(driver, dt, honk || mood.hush > 0, random)) {
      honk = { index, urgency: Math.min(driver.honks - 1, 2), volume: 1 };
    }
  }
  return honk;
}

function spontaneousHonk(traffic, listener, random) {
  const urges = traffic.map((vehicle) => (
    vehicle.blocked ? 0 : HORNS[vehicle.kind].eagerness * clamp01(1 - distanceTo(listener, vehicle) / HORN_RANGE) ** 2
  ));
  let pick = random() * urges.reduce((sum, urge) => sum + urge, 0);
  const index = urges.findIndex((urge) => urge > 0 && (pick -= urge) <= 0);
  return index < 0 ? null : { index, urgency: 0, volume: SPONTANEOUS_VOLUME };
}

export function nextHonk(mood, { traffic, listener, time }, dt, random = Math.random) {
  mood.hush -= dt;
  mood.spontaneousIn -= dt;
  const impatient = impatientHonk(mood, traffic, dt, random);
  const honk = impatient ?? (mood.spontaneousIn <= 0 && mood.hush <= 0 ? spontaneousHonk(traffic, listener, random) : null);
  if (honk) mood.hush = HUSH_SECONDS;
  if (honk || mood.spontaneousIn <= 0) mood.spontaneousIn = within(SPONTANEOUS_GAP, random) / (BUSYNESS[time] ?? 1);
  return honk;
}

function whiteNoise(ctx) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * NOISE_SECONDS, ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  return buffer;
}

const mean = (samples, measure) => samples.reduce((sum, sample) => sum + measure(sample), 0) / samples.length;

function centreAndLevel(samples) {
  const centre = mean(samples, (sample) => sample);
  const loudness = Math.sqrt(mean(samples, (sample) => (sample - centre) ** 2));
  for (let i = 0; i < samples.length; i++) samples[i] = Math.tanh((samples[i] - centre) / loudness / SATURATION) * SATURATION;
}

function strokeShape(ctx, tones) {
  const slowest = Math.min(...tones.map(([, decay]) => decay));
  return Float32Array.from({ length: Math.round((ctx.sampleRate * 4) / slowest) }, (_, i) => {
    const t = i / ctx.sampleRate;
    return tones.reduce((sum, [pitch, decay, level]) => sum + Math.sin(Math.PI * 2 * pitch * t) * Math.exp(-t * decay) * level, 0);
  });
}

export function engineLoop(ctx, { firing, strokes, rasp, tones }) {
  const stroke = strokeShape(ctx, tones);
  const gap = Math.round(ctx.sampleRate / firing);
  const count = Math.ceil((firing * ENGINE_LOOP_SECONDS) / strokes.length) * strokes.length;
  const buffer = ctx.createBuffer(1, gap * count, ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  const hissFade = Math.exp(-RASP_DECAY / ctx.sampleRate);
  let hiss = 0;
  for (let shot = 0; shot < count; shot++) {
    const level = strokes[shot % strokes.length] * between(0.88, 1.12);
    const start = shot * gap + Math.round(between(0, gap * 0.05));
    hiss += rasp * level;
    for (let i = 0; i < gap; i++) {
      hiss *= hissFade;
      samples[(start + i) % samples.length] += (Math.random() * 2 - 1) * hiss;
    }
    for (let i = 0; i < stroke.length; i++) samples[(start + i) % samples.length] += stroke[i] * level;
  }
  centreAndLevel(samples);
  return buffer;
}

export function hornLoop(ctx, { tones, brightness }) {
  const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * HORN_LOOP_SECONDS), ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  const sine = samples.map((_, i) => Math.sin((Math.PI * 2 * i) / samples.length));
  tones.forEach((tone) => {
    for (let harmonic = 1; harmonic * tone < 7000; harmonic++) {
      const pitch = harmonic * tone;
      const level = 0.6 / harmonic + 0.5 * Math.exp(-(Math.log2(pitch / brightness) ** 2) * 1.6);
      const cycles = Math.round(pitch * HORN_LOOP_SECONDS);
      const offset = harmonic * harmonic * 1337;
      for (let i = 0; i < samples.length; i++) samples[i] += sine[(i * cycles + offset) % samples.length] * level;
    }
  });
  const peak = samples.reduce((highest, sample) => Math.max(highest, Math.abs(sample)), 0);
  for (let i = 0; i < samples.length; i++) samples[i] /= peak;
  return buffer;
}

const mapValues = (record, change) => Object.fromEntries(Object.entries(record).map(([key, value]) => [key, change(value)]));

function gainNode(ctx, value = 0) {
  const node = ctx.createGain();
  node.gain.value = value;
  return node;
}

function createWash(ctx, output, noise) {
  const sides = [[-0.7, 0.83], [0.7, 1]].map(([pan, rate]) => {
    const source = playLoop(ctx, noise);
    const tone = filter(ctx, 'lowpass', 300, 0.5);
    const level = gainNode(ctx);
    const place = ctx.createStereoPanner();
    source.playbackRate.value = rate;
    place.pan.value = pan;
    chain(source, filter(ctx, 'highpass', 45, 0.7), tone, level, place, output);
    return { tone, level, swell: 1, swellIn: 0, lastLevel: -1, lastFreq: -1 };
  });
  return ({ highwayDistance, time }, dt) => {
    const now = ctx.currentTime;
    for (let i = 0; i < sides.length; i++) {
      const side = sides[i];
      side.swellIn -= dt;
      if (side.swellIn <= 0) {
        side.swellIn = between(2, 6);
        side.swell = between(0.6, 1.25);
      }
      const targetLevel = washLevel(highwayDistance, time) * side.swell * WASH_LEVEL;
      if (Math.abs(targetLevel - side.lastLevel) > 1e-4) {
        side.lastLevel = targetLevel;
        side.level.gain.setTargetAtTime(targetLevel, now, 1.4);
      }
      const targetFreq = washCutoff(highwayDistance) * side.swell;
      if (Math.abs(targetFreq - side.lastFreq) > 1) {
        side.lastFreq = targetFreq;
        side.tone.frequency.setTargetAtTime(targetFreq, now, 1.4);
      }
    }
  };
}

function createVoice(ctx, output, noise, engineLoops) {
  const spot = createSpot(ctx, output, { near: 5, far: VOICE_RANGE });
  const air = filter(ctx, 'lowpass', 8000, 0.5);
  const level = gainNode(ctx);
  const engineLevel = gainNode(ctx);
  const tyreTone = filter(ctx, 'bandpass', 800, 0.5);
  const tyreLevel = gainNode(ctx);
  const tyres = playLoop(ctx, noise);
  let engineSource = null;
  let owner = NOBODY;
  let engine = null;
  let fading = 0;
  let speed = 0;
  let age = 0;
  const last = { x: 0, z: 0 };
  let lastEngRate = NaN;
  let lastEngGain = NaN;
  let lastTyreRate = NaN;
  let lastTyreFreq = NaN;
  let lastTyreGain = NaN;
  let lastAirFreq = NaN;
  let lastLevel = NaN;
  chain(engineLevel, level, air, spot.input);
  chain(tyres, tyreTone, tyreLevel, level);

  const glide = (param, value) => param.setTargetAtTime(value, ctx.currentTime, GLIDE);

  const letGo = () => {
    owner = NOBODY;
    fading = FADE_SECONDS;
    if (lastLevel !== 0) {
      lastLevel = 0;
      glide(level.gain, 0);
    }
  };

  const adopt = (index, vehicle) => {
    owner = index;
    engine = ENGINES[engineFor(vehicle.kind, index)];
    speed = Math.hypot(vehicle.vx, vehicle.vz);
    engineSource?.stop();
    engineSource?.disconnect();
    engineSource = playLoop(ctx, engineLoops[engineFor(vehicle.kind, index)]);
    engineSource.connect(engineLevel);
    lastEngRate = NaN;
    lastEngGain = NaN;
    lastTyreRate = NaN;
    lastTyreFreq = NaN;
    lastTyreGain = NaN;
    lastAirFreq = NaN;
    lastLevel = NaN;
    spot.jumpTo(vehicle.x, vehicle.y, vehicle.z);
    last.x = vehicle.x;
    last.z = vehicle.z;
  };

  const follow = (vehicle, listener, listenerVelocity, dt) => {
    const actual = Math.hypot(vehicle.vx, vehicle.vz);
    speed += (actual - speed) * (1 - Math.exp(-(actual > speed ? 1.1 : 4) * dt));
    age += dt;
    const topSpeed = vehicle.topSpeed || 12;
    const effort = clamp01(speed / topSpeed);
    const pull = clamp01((actual - speed) / topSpeed);
    const doppler = dopplerRate(listener, listenerVelocity, vehicle);
    const wander = 1 + Math.sin(age * 1.1 + owner) * 0.012 + Math.sin(age * 2.9) * 0.008;
    const distance = distanceTo(listener, vehicle);
    const engRate = (engine.idle + (engine.cruise - engine.idle) * effort) * pitchFor(owner) * wander * doppler;
    if (!(Math.abs(engRate - lastEngRate) <= 0.002)) {
      lastEngRate = engRate;
      glide(engineSource.playbackRate, engRate);
    }
    const engGain = engine.level * (0.5 + effort * 0.4 + pull * 0.4);
    if (!(Math.abs(engGain - lastEngGain) <= 1e-4)) {
      lastEngGain = engGain;
      glide(engineLevel.gain, engGain);
    }
    const tyreRate = pitchFor(owner) * doppler;
    if (!(Math.abs(tyreRate - lastTyreRate) <= 0.002)) {
      lastTyreRate = tyreRate;
      glide(tyres.playbackRate, tyreRate);
    }
    const tyreFreq = 450 + speed * 40;
    if (!(Math.abs(tyreFreq - lastTyreFreq) <= 2)) {
      lastTyreFreq = tyreFreq;
      glide(tyreTone.frequency, tyreFreq);
    }
    const tyreGain = engine.tyres * (speed / 15) ** 1.5;
    if (!(Math.abs(tyreGain - lastTyreGain) <= 1e-4)) {
      lastTyreGain = tyreGain;
      glide(tyreLevel.gain, tyreGain);
    }
    const airFreq = airCutoff(distance);
    if (!(Math.abs(airFreq - lastAirFreq) <= 5)) {
      lastAirFreq = airFreq;
      glide(air.frequency, airFreq);
    }
    const vol = fadeBy(distance, VOICE_RANGE);
    if (!(Math.abs(vol - lastLevel) <= 1e-3)) {
      lastLevel = vol;
      glide(level.gain, vol);
    }
    spot.moveTo(vehicle.x, vehicle.y, vehicle.z);
    last.x = vehicle.x;
    last.z = vehicle.z;
  };

  return (index, { traffic, listener }, listenerVelocity, dt) => {
    const vehicle = traffic[index];
    fading -= dt;
    if (owner !== NOBODY && (owner !== index || Math.hypot(vehicle.x - last.x, vehicle.z - last.z) > TELEPORT_METRES)) letGo();
    if (owner === NOBODY && vehicle && fading <= 0) adopt(index, vehicle);
    if (owner !== NOBODY) follow(vehicle, listener, listenerVelocity, dt);
  };
}

function createHorn(ctx, output, hornLoops) {
  const spot = createSpot(ctx, output, { near: 12, far: HORN_RANGE, rolloff: 0.9 });
  const air = filter(ctx, 'lowpass', 8000, 0.5);
  const level = gainNode(ctx);
  let owner = NOBODY;
  let lastLevel = NaN;
  let lastAirFreq = NaN;
  chain(level, air, spot.input);

  return {
    isFree: () => owner === NOBODY,
    sound({ index, urgency, volume }, vehicle, listener, listenerVelocity) {
      const { calls, volume: loudness } = HORNS[vehicle.kind];
      const choices = calls[urgency];
      const notes = choices[Math.floor(Math.random() * choices.length)];
      const pace = between(0.92, 1.15);
      const pitch = pitchFor(index) * dopplerRate(listener, listenerVelocity, vehicle);
      const envelope = gainNode(ctx);
      const source = playLoop(ctx, hornLoops[vehicle.kind]);
      const distance = distanceTo(listener, vehicle);
      const begin = ctx.currentTime + 0.03;
      const peak = loudness * volume * between(0.85, 1) * HORN_LEVEL;
      owner = index;
      spot.jumpTo(vehicle.x, vehicle.y, vehicle.z);
      lastLevel = fadeBy(distance, HORN_RANGE);
      lastAirFreq = airCutoff(distance);
      level.gain.setValueAtTime(lastLevel, ctx.currentTime);
      air.frequency.setValueAtTime(lastAirFreq, ctx.currentTime);
      chain(source, envelope, level);
      notes.forEach(([start, length, step = 1]) => {
        const at = begin + start * pace;
        source.playbackRate.setValueAtTime(pitch * step * 0.965, at);
        source.playbackRate.setTargetAtTime(pitch * step, at, 0.012);
        envelope.gain.setTargetAtTime(peak, at, 0.006);
        envelope.gain.setTargetAtTime(0, at + length * pace, 0.018);
      });
      const [lastStart, lastLength] = notes.at(-1);
      source.stop(begin + (lastStart + lastLength) * pace + 0.2);
      source.onended = () => {
        source.disconnect();
        envelope.disconnect();
        owner = NOBODY;
      };
    },
    follow({ traffic, listener }) {
      const vehicle = traffic[owner];
      if (!vehicle) return;
      const distance = distanceTo(listener, vehicle);
      spot.moveTo(vehicle.x, vehicle.y, vehicle.z);
      const vol = fadeBy(distance, HORN_RANGE);
      if (!(Math.abs(vol - lastLevel) <= 1e-3)) {
        lastLevel = vol;
        level.gain.setTargetAtTime(vol, ctx.currentTime, GLIDE);
      }
      const freq = airCutoff(distance);
      if (!(Math.abs(freq - lastAirFreq) <= 5)) {
        lastAirFreq = freq;
        air.frequency.setTargetAtTime(freq, ctx.currentTime, GLIDE);
      }
    },
  };
}

function createListenerMotion() {
  const velocity = { x: 0, z: 0 };
  let last = null;
  return ({ x, z }, dt) => {
    let vx = 0;
    let vz = 0;
    if (last && dt > 0) {
      vx = (x - last.x) / dt;
      vz = (z - last.z) / dt;
    }
    if (!last) last = { x, z };
    else {
      last.x = x;
      last.z = z;
    }
    if (Math.hypot(vx, vz) > FASTEST_LISTENER) return velocity;
    const ease = 1 - Math.exp(-6 * dt);
    velocity.x += (vx - velocity.x) * ease;
    velocity.z += (vz - velocity.z) * ease;
    return velocity;
  };
}

export function createTrafficSound(ctx, output) {
  const noise = whiteNoise(ctx);
  const engineLoops = mapValues(ENGINES, (engine) => engineLoop(ctx, engine));
  const hornLoops = mapValues(HORNS, (horn) => hornLoop(ctx, horn));
  const master = gainNode(ctx, TRAFFIC_LEVEL);
  master.connect(output);
  const updateWash = createWash(ctx, master, noise);
  const voices = Array.from({ length: VOICES }, () => createVoice(ctx, master, noise, engineLoops));
  const horns = Array.from({ length: HORN_VOICES }, () => createHorn(ctx, master, hornLoops));
  const listenerMotion = createListenerMotion();
  const mood = createMood();
  let owners = voices.map(() => NOBODY);
  let reassignIn = 0;

  return {
    update(world, dt) {
      if (ctx.state !== 'running') return;
      const { traffic, listener } = world;
      const listenerVelocity = listenerMotion(listener, dt);
      reassignIn -= dt;
      if (reassignIn <= 0) {
        owners = chooseOwners(owners, traffic, listener);
        reassignIn = REASSIGN_SECONDS;
      }
      updateWash(world, dt);
      for (let i = 0; i < voices.length; i++) voices[i](owners[i], world, listenerVelocity, dt);
      for (let i = 0; i < horns.length; i++) horns[i].follow(world);
      const honk = nextHonk(mood, world, dt);
      if (honk) {
        for (let i = 0; i < horns.length; i++) {
          if (horns[i].isFree()) {
            horns[i].sound(honk, traffic[honk.index], listener, listenerVelocity);
            break;
          }
        }
      }
    },
  };
}
