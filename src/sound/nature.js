import { between, chain, createSpot, filter, noiseLoop, playLoop } from './audio.js';

const LEVEL = 1;
const LEAVES_LEVEL = 0.035;
const AIR_LEVEL = 0.1;
const WIND_LEVEL = 0.08;
const RAIN_LEVEL = 0.085;
const INSECTS_LEVEL = 0.09;

const FULL_GREENNESS = 35;
const HIGHWAY_HUSH = { from: 30, to: 160, least: 0.25 };
const FROG_RANGE = 70;
const CALL_NEAR = 15;
const CALL_FADES_FROM = 80;
const CALL_SILENT_AT = 130;
const CALL_VOICES = 8;
const TOP_WIND_SPEED = 28;
const GUST_GLIDE = 0.3;
const DUSK_GLIDE = 2.5;
const CALL_GLIDE = 0.15;
const HUSH_GLIDE = 1.5;
const INSECT_LOOP_SECONDS = 5;

const SIDES = [
  { bearing: 0.4, rate: 1 },
  { bearing: 0.4 + (Math.PI * 2) / 3, rate: 0.89 },
  { bearing: 0.4 + (Math.PI * 4) / 3, rate: 0.94 },
];
const SIDE_DISTANCE = 12;

const INSECTS = { Morning: 0.04, Sunset: 0.4, Evening: 1, Monsoon: 0.25 };

const CALL_GAPS = {
  Morning: { koel: [16, 40], crow: [6, 16], bulbul: [6, 16], robin: [9, 24] },
  Sunset: { koel: [70, 150], crow: [1, 3.5], bulbul: [25, 60], robin: [25, 60], treeFrog: [12, 30] },
  Evening: { owlet: [80, 200], treeFrog: [2, 7], cricketFrog: [1.5, 6] },
  Monsoon: { crow: [20, 60], treeFrog: [1.5, 5], cricketFrog: [1.5, 5] },
};

const whistle = (phase) => Math.sin(phase) * 0.9 + Math.sin(phase * 2) * 0.1;
const hoot = (phase) => Math.sin(phase) * 0.75 + Math.sin(phase * 2) * 0.2 + Math.sin(phase * 3) * 0.05;

const CAW_PITCH = 440;
const CAW_HARMONICS = Array.from({ length: 9 }, (_, i) => 0.05 + 0.22 * Math.exp(-((((i + 1) * CAW_PITCH - 1650) / 750) ** 2)));
const caw = (phase) => CAW_HARMONICS.reduce((sum, strength, i) => sum + strength * Math.sin(phase * (i + 1)), 0);

const series = (count, noteAt) => Array.from({ length: count }, (_, i) => noteAt(i));

const cawNote = (seconds, from, to) => [{ at: 0, seconds, from, to, arch: 60, voice: caw, rasp: 0.5, skew: 0.7 }];

const owletNotes = () => {
  let at = 0;
  return series(13, (i) => {
    const note = { at, seconds: 0.12, from: 780 + i * 8, to: 720 + i * 8, arch: 90, level: 0.45 + i * 0.045, voice: hoot };
    at += 0.16 + 0.32 * 0.8 ** i;
    return note;
  });
};

const SPECIES = {
  koel: {
    level: 0.2, count: [5, 9], spacing: [1.05, 1.35], rate: [0.8, 0.88], climb: 1.42, swell: 0.4,
    calls: [[
      { at: 0, seconds: 0.15, from: 1000, to: 1070, level: 0.45 },
      { at: 0.17, seconds: 0.44, from: 1130, to: 1430, arch: 70 },
    ]],
  },
  crow: {
    level: 0.24, count: [1, 3], spacing: [0.5, 0.75], rate: [0.9, 1.12], climb: 0.97, swell: 1,
    calls: [cawNote(0.36, 450, 390), cawNote(0.27, 480, 430), cawNote(0.44, 430, 360)],
  },
  bulbul: {
    level: 0.13, count: [1, 3], spacing: [0.7, 1.1], rate: [0.94, 1.08], climb: 1, swell: 1,
    calls: [[
      { at: 0, seconds: 0.09, from: 2200, to: 2700, level: 0.7 },
      { at: 0.13, seconds: 0.08, from: 2900, to: 2500, level: 0.8 },
      { at: 0.25, seconds: 0.18, from: 2650, to: 1900 },
    ], [
      { at: 0, seconds: 0.07, from: 2500, to: 2300, level: 0.7 },
      { at: 0.11, seconds: 0.11, from: 2000, to: 2500, level: 0.9 },
      { at: 0.26, seconds: 0.07, from: 2900, to: 2700, level: 0.8 },
      { at: 0.36, seconds: 0.16, from: 2300, to: 2750 },
    ]],
  },
  robin: {
    level: 0.12, count: [2, 5], spacing: [1.2, 1.9], rate: [0.92, 1.08], climb: 1, swell: 0.8,
    calls: [[
      { at: 0, seconds: 0.3, from: 2500, to: 3500, level: 0.9 },
      { at: 0.37, seconds: 0.1, from: 4100, to: 3500, level: 0.6 },
      { at: 0.51, seconds: 0.36, from: 3700, to: 2300 },
    ], [
      { at: 0, seconds: 0.12, from: 3300, to: 2900, level: 0.8 },
      { at: 0.17, seconds: 0.12, from: 3300, to: 2900, level: 0.8 },
      { at: 0.36, seconds: 0.42, from: 2400, to: 3100, arch: 500 },
    ], [
      { at: 0, seconds: 0.38, from: 3000, to: 2200, arch: 300 },
      { at: 0.46, seconds: 0.08, from: 3900, to: 4400, level: 0.55 },
      { at: 0.57, seconds: 0.08, from: 3900, to: 4400, level: 0.55 },
      { at: 0.7, seconds: 0.2, from: 2800, to: 3300, level: 0.9 },
    ]],
  },
  owlet: {
    level: 0.14, count: [1, 1], spacing: [1, 1], rate: [0.95, 1.05], climb: 1, swell: 1,
    calls: [owletNotes()],
  },
  treeFrog: {
    level: 0.16, count: [1, 2], spacing: [0.9, 1.6], rate: [0.88, 1.12], climb: 1, swell: 1,
    calls: [4, 6].map((knocks) => series(knocks, (i) => (
      { at: i * 0.1, seconds: 0.045, from: 1350, to: 1000, level: 1 - i * 0.08, voice: hoot, skew: 0.35 }
    ))),
  },
  cricketFrog: {
    level: 0.09, count: [2, 5], spacing: [0.75, 1], rate: [0.9, 1.1], climb: 1, swell: 0.7,
    calls: [series(15, (i) => (
      { at: i * 0.03, seconds: 0.018, from: 2700, to: 2900, level: 0.35 + i * 0.045, skew: 0.5 }
    ))],
  },
};
const SPECIES_NAMES = Object.keys(SPECIES);

const FIELD_CRICKETS = [
  { pitch: 4550, chirps: 11, start: 0.05, level: 0.5 },
  { pitch: 4820, chirps: 13, start: 0.21, level: 0.35 },
  { pitch: 5130, chirps: 12, start: 0.33, level: 0.22 },
];
const CRICKET_PULSES = 3;
const KATYDID_PULSES = 200;
const KATYDID_SWELLS = 3;

function insectNotes() {
  const chirps = FIELD_CRICKETS.flatMap(({ pitch, chirps: count, start, level }) => series(count * CRICKET_PULSES, (i) => ({
    at: start + Math.floor(i / CRICKET_PULSES) * (INSECT_LOOP_SECONDS / count) + (i % CRICKET_PULSES) * 0.034,
    seconds: 0.02, from: pitch * 1.01, to: pitch * 0.985, level: level * (0.75 + (i % CRICKET_PULSES) * 0.125),
  })));
  const buzz = series(KATYDID_PULSES, (i) => ({
    at: i * (INSECT_LOOP_SECONDS / KATYDID_PULSES), seconds: 0.019, from: 6900, to: 6600, rasp: 0.6,
    level: 0.05 + 0.13 * Math.sin((i / KATYDID_PULSES) * Math.PI * KATYDID_SWELLS) ** 2,
  }));
  return [...chirps, ...buzz];
}

function addNote(samples, sampleRate, { at, seconds, from, to, arch = 0, level = 1, voice = whistle, rasp = 0, skew = 1 }) {
  const first = Math.round(at * sampleRate);
  const length = Math.round(seconds * sampleRate);
  let phase = 0;
  for (let i = 0; i < length; i++) {
    const progress = i / length;
    const swell = Math.sin(progress ** skew * Math.PI);
    phase += ((from + (to - from) * progress + arch * Math.sin(progress * Math.PI)) * Math.PI * 2) / sampleRate;
    samples[(first + i) % samples.length] += voice(phase) * swell * level * (1 - rasp * Math.random());
  }
}

export function renderNotes(ctx, seconds, notes) {
  const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * seconds), ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  notes.forEach((note) => addNote(samples, ctx.sampleRate, note));
  return buffer;
}

const endOf = (notes) => Math.max(...notes.map(({ at, seconds }) => at + seconds));

export function renderNature(ctx) {
  return {
    insects: renderNotes(ctx, INSECT_LOOP_SECONDS, insectNotes()),
    calls: Object.fromEntries(SPECIES_NAMES.map((name) => [
      name, SPECIES[name].calls.map((notes) => renderNotes(ctx, endOf(notes) + 0.01, notes)),
    ])),
  };
}

const clamp01 = (value) => Math.max(0, Math.min(1, value));
const isFrog = (name) => name.endsWith('Frog');
const pick = (list) => list[Math.floor(Math.random() * list.length)];

export function greennessAt({ x, z }, trees) {
  const shade = trees.reduce((sum, tree) => sum + 1 / (1 + ((tree.x - x) ** 2 + (tree.z - z) ** 2) / 400), 0);
  return clamp01(shade / FULL_GREENNESS);
}

export function calmAt(highwayDistance) {
  const { from, to, least } = HIGHWAY_HUSH;
  return least + (1 - least) * clamp01((highwayDistance - from) / (to - from));
}

export function callActivity(name, greenness, { highwayDistance, waterDistance }) {
  const habitat = isFrog(name) ? clamp01(1.3 - waterDistance / FROG_RANGE) : greenness;
  return habitat * calmAt(highwayDistance);
}

export const isHeard = (name, time) => name in CALL_GAPS[time];
export const gapBefore = (name, time) => between(...CALL_GAPS[time][name]);

export function phraseOf(name) {
  const { count, spacing, rate, climb, swell } = SPECIES[name];
  const total = Math.floor(between(count[0], count[1] + 1));
  const pitch = between(...rate);
  let at = 0;
  return series(total, (i) => {
    const progress = total > 1 ? i / (total - 1) : 1;
    const call = {
      at,
      rate: pitch * climb ** progress * between(0.985, 1.015),
      level: (swell + (1 - swell) * progress) * between(0.85, 1),
    };
    at += between(...spacing);
    return call;
  });
}

export const gustAt = (seconds) => clamp01(
  0.5 + 0.28 * Math.sin(seconds * 0.31) + 0.2 * Math.sin(seconds * 0.83 + 1.7) + 0.1 * Math.sin(seconds * 2.9 + 0.6),
);

export const carryAt = (distance) => clamp01((CALL_SILENT_AT - distance) / (CALL_SILENT_AT - CALL_FADES_FROM));

function createSide(ctx, output, { hiss, insects }, { bearing, rate }) {
  const spot = createSpot(ctx, output, { near: SIDE_DISTANCE * 3, far: 100 });
  const offsetX = Math.cos(bearing) * SIDE_DISTANCE;
  const offsetZ = Math.sin(bearing) * SIDE_DISTANCE;
  const leaves = ctx.createGain();
  const air = ctx.createGain();
  const chorus = ctx.createGain();
  const rain = ctx.createGain();
  const airTone = filter(ctx, 'lowpass', 280, 0.4);
  [leaves, air, chorus, rain].forEach(({ gain }) => { gain.value = 0; });

  const noise = playLoop(ctx, hiss);
  const singers = playLoop(ctx, insects);
  noise.playbackRate.value = rate;
  singers.playbackRate.value = rate * 1.04;
  chain(noise, filter(ctx, 'highpass', 1500, 0.5), filter(ctx, 'lowpass', 5200, 0.5), leaves, spot.input);
  chain(noise, airTone, air, spot.input);
  chain(noise, filter(ctx, 'highpass', 450, 0.5), filter(ctx, 'lowpass', 6500, 0.5), rain, spot.input);
  chain(singers, chorus, spot.input);

  let lastRain = -1;
  let lastLeaves = -1;
  let lastAir = -1;
  let lastAirFreq = -1;
  let lastChorus = -1;

  return ({ listener, time, speed, inside, weather }, elapsed, greenness, calm) => {
    const now = ctx.currentTime;
    const gust = gustAt(elapsed + bearing * 1.3);
    const wind = (weather?.wind ?? 0) * (0.4 + 0.6 * gust);
    const rainTarget = RAIN_LEVEL * (weather?.rain ?? 0) * (0.9 + 0.2 * gust);
    if (Math.abs(rainTarget - lastRain) > 1e-4) {
      lastRain = rainTarget;
      rain.gain.setTargetAtTime(rainTarget, now, GUST_GLIDE);
    }
    const rush = clamp01(speed / TOP_WIND_SPEED) ** 1.5 * (inside ? 0.35 : 1);
    spot.moveTo(listener.x + offsetX, listener.y, listener.z + offsetZ);
    const leavesTarget = LEAVES_LEVEL * greenness * (0.2 + 0.8 * gust + wind);
    if (Math.abs(leavesTarget - lastLeaves) > 1e-4) {
      lastLeaves = leavesTarget;
      leaves.gain.setTargetAtTime(leavesTarget, now, GUST_GLIDE);
    }
    const airTarget = AIR_LEVEL * (0.5 + 0.5 * gust) + WIND_LEVEL * (rush + wind);
    if (Math.abs(airTarget - lastAir) > 1e-4) {
      lastAir = airTarget;
      air.gain.setTargetAtTime(airTarget, now, GUST_GLIDE);
    }
    const airFreqTarget = 280 + 500 * rush + 300 * wind;
    if (Math.abs(airFreqTarget - lastAirFreq) > 1) {
      lastAirFreq = airFreqTarget;
      airTone.frequency.setTargetAtTime(airFreqTarget, now, GUST_GLIDE);
    }
    const chorusTarget = INSECTS_LEVEL * INSECTS[time] * (0.3 + 0.7 * greenness) * calm;
    if (Math.abs(chorusTarget - lastChorus) > 1e-4) {
      lastChorus = chorusTarget;
      chorus.gain.setTargetAtTime(chorusTarget, now, DUSK_GLIDE);
    }
  };
}

// Schedule on the audio clock so pausing the context also pauses the delay.
export function createThunder(ctx, output, hiss) {
  let nextStrike = 0;
  let flashing = false;
  return ({ flash = 0, storm = 0 } = {}) => {
    const strike = flash > 0 && !flashing;
    flashing = flash > 0;
    if (!strike || !storm || ctx.currentTime < nextStrike) return;
    nextStrike = ctx.currentTime + 1;
    const at = ctx.currentTime + between(0.8, 3.2);
    const source = ctx.createBufferSource();
    source.buffer = hiss;
    source.loop = true;
    source.playbackRate.value = between(0.48, 0.65);
    const tone = filter(ctx, 'lowpass', 420, 0.6);
    tone.frequency.setValueAtTime(420, at);
    tone.frequency.exponentialRampToValueAtTime(95, at + 1);
    const envelope = ctx.createGain();
    const gain = envelope.gain;
    gain.setValueAtTime(0, at);
    gain.linearRampToValueAtTime(0.85 * storm, at + 0.04);
    gain.linearRampToValueAtTime(0.24 * storm, at + 0.3);
    gain.linearRampToValueAtTime(0.6 * storm, at + 0.72);
    gain.exponentialRampToValueAtTime(0.0001, at + 4);
    chain(source, tone, envelope, output);
    source.onended = () => {
      source.disconnect();
      tone.disconnect();
      envelope.disconnect();
    };
    source.start(at);
    source.stop(at + 4);
  };
}

function createVoice(ctx, output) {
  const spot = createSpot(ctx, output, { near: CALL_NEAR, far: CALL_SILENT_AT });
  const reach = ctx.createGain();
  const place = { x: 0, y: 0, z: 0 };
  let singer = null;
  let freeAt = 0;
  let lastReach = 0;
  reach.gain.value = 0;
  reach.connect(spot.input);

  const carry = ({ x, y, z }) => carryAt(Math.hypot(place.x - x, place.y - y, place.z - z));

  function sing(buffer, { at, rate, level }) {
    const source = ctx.createBufferSource();
    const loudness = ctx.createGain();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    loudness.gain.value = level * SPECIES[singer].level;
    chain(source, loudness, reach);
    source.onended = () => {
      source.disconnect();
      loudness.disconnect();
    };
    source.start(ctx.currentTime + at);
    freeAt = Math.max(freeAt, ctx.currentTime + at + buffer.duration / rate + 0.1);
  }

  return {
    isFree: () => ctx.currentTime >= freeAt,
    start(name, buffers, { x, y, z }, listener) {
      singer = name;
      place.x = x; place.y = y; place.z = z;
      spot.jumpTo(x, y, z);
      lastReach = carry(listener);
      reach.gain.value = lastReach;
      phraseOf(name).forEach((call) => sing(pick(buffers), call));
    },
    update({ listener, time }) {
      if (ctx.currentTime >= freeAt) return;
      const heard = isHeard(singer, time);
      const target = heard ? carry(listener) : 0;
      if (Math.abs(target - lastReach) > 1e-3) {
        lastReach = target;
        reach.gain.setTargetAtTime(target, ctx.currentTime, heard ? CALL_GLIDE : HUSH_GLIDE);
      }
    },
  };
}

function bankNear({ listener, waterDistance }) {
  const bearing = between(0, Math.PI * 2);
  const distance = Math.max(8, waterDistance) + between(0, 10);
  return { x: listener.x + Math.cos(bearing) * distance, y: listener.y - 1, z: listener.z + Math.sin(bearing) * distance };
}

export function createNatureSound(ctx, output) {
  const { insects, calls } = renderNature(ctx);
  const master = ctx.createGain();
  master.gain.value = LEVEL;
  master.connect(output);
  const loops = { hiss: noiseLoop(ctx), insects };
  const thunder = createThunder(ctx, master, loops.hiss);
  const sides = SIDES.map((side) => createSide(ctx, master, loops, side));
  const voices = Array.from({ length: CALL_VOICES }, () => createVoice(ctx, master));
  const waits = {};
  let elapsed = between(0, 100);
  let surveyedTrees = null;
  let greenness = 0;
  let currentTime = null;
  let lastHighwayDist = NaN;
  let calm = 1;
  let sideUpdateIn = 0;

  function resetWaits(time) {
    currentTime = time;
    SPECIES_NAMES.forEach((name) => { waits[name] = isHeard(name, time) ? gapBefore(name, time) * Math.random() : Infinity; });
  }

  function call(name, world) {
    const voice = voices.find(({ isFree }) => isFree());
    const place = isFrog(name) ? bankNear(world) : pick(world.trees);
    if (voice && place) voice.start(name, calls[name], place, world.listener);
  }

  function countDown(name, world, dt) {
    if (!isHeard(name, world.time)) return;
    waits[name] -= dt * callActivity(name, greenness, world);
    if (waits[name] > 0) return;
    waits[name] = gapBefore(name, world.time);
    call(name, world);
  }

  return {
    update(world, dt) {
      if (ctx.state !== 'running') return;
      elapsed += dt;
      thunder(world.weather);
      if (world.time !== currentTime) resetWaits(world.time);
      if (world.trees !== surveyedTrees) {
        surveyedTrees = world.trees;
        greenness = greennessAt(world.listener, world.trees);
      }
      if (world.highwayDistance !== lastHighwayDist) {
        lastHighwayDist = world.highwayDistance;
        calm = calmAt(lastHighwayDist);
      }
      sideUpdateIn -= dt;
      if (sideUpdateIn <= 0) {
        sideUpdateIn = 0.05;
        for (let i = 0; i < sides.length; i++) sides[i](world, elapsed, greenness, calm);
      }
      for (let i = 0; i < voices.length; i++) voices[i].update(world);
      for (let i = 0; i < SPECIES_NAMES.length; i++) countDown(SPECIES_NAMES[i], world, dt);
    },
  };
}
