import { between, chain, createSpot, filter, noiseBurst, playLoop, shotBuffer } from './audio.js';

const TRAINS_LEVEL = 1;
const METRO_ROLL_LEVEL = 0.05;
const WHINE_LEVEL = 0.03;
const HISS_LEVEL = 0.12;
const CHIME_LEVEL = 0.07;
const RAIL_ROLL_LEVEL = 0.045;
const LOCO_LEVEL = 0.035;
const HORN_LEVEL = 0.08;
const WARM_UP_SECONDS = 0.25;
const LOOP_CEILING = 3.2;

const METRO_RANGE = { near: 14, far: 400 };
const STATION_RANGE = { near: 20, far: 170 };
const RAIL_RANGE = { near: 14, far: 600 };
const LOCO_RANGE = { near: 18, far: 700 };
const HORN_RANGE = { near: 160, far: 1000 };
const HORN_CALL_NEAREST = 130;
const HORN_CALL_FARTHEST = 900;
const EDGE_FADE = 0.3;

const GLIDE = 0.05;
const SOUND_SPEED = 343;
const FASTEST_CLOSING = 70;
const CLOSING_RESPONSE = 8;
const TAU = Math.PI * 2;

const METRO_TOP_SPEED = 18;
const METRO_ACCELERATION = 4.5;
const METRO_BRAKING = 10;
const HISS_SPEED = 4;
const WHINE_STEP_SPEED = 2.6;
const CRUISING_WHINE = 0.22;
const METRO_LOOP_SECONDS = 3;
const METRO_BANDS = [[62, 1.5, 0.75], [128, 2, 0.8], [245, 3, 0.5], [530, 9, 0.34], [1130, 12, 0.14], [2300, 1, 0.07]];

const RAIL_SPEED = 24;
const COACH_SPACING = 24.16;
const JOINT_SPACING = 13;
const COACHES = 5;
const BOGIES = [4.7, 19.5];
const AXLES = [-1.3, 1.3];
const JOINTS = [{ offset: 0, level: 1 }, { offset: JOINT_SPACING, level: 0.35 }];
const CLACK_SECONDS = 0.13;
const CLACK_LOUDNESS = 9;
const RAIL_BANDS = [[70, 1.2, 0.7], [165, 1.5, 0.7], [410, 2, 0.4], [920, 2, 0.2], [2400, 0.8, 0.12]];

const LOCO_LOOP_SECONDS = 2;
const LOCO_FIRING_HZ = 38;
const LOCO_BANDS = [[85, 1.2, 0.7], [240, 1.5, 0.6], [700, 1.2, 0.3]];

const HORN_TONES = [{ hz: 311, late: 0 }, { hz: 373, late: 0.22 }];
const HORN_HARMONICS = [0, 0.8, 1, 0.75, 0.6, 0.42, 0.3, 0.2, 0.13, 0.08, 0.05];
const HORN_CALLS = [[2.8], [3.6], [0.7, 2.6], [2.3, 1.3]];
const HORN_GAP_SECONDS = 0.45;
const HORN_FIRST_REST = 6;

const CHIME_NOTES = [{ hz: 494, start: 0 }, { hz: 740, start: 0.2 }, { hz: 659, start: 0.42 }];

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

export function loudnessAt(distance, { near, far }) {
  if (distance >= far) return 0;
  return (near / Math.max(near, distance)) * Math.min(1, (1 - distance / far) / EDGE_FADE);
}

export const airCutoff = (distance) => 400 + 13000 * Math.exp(-distance / 300);
export const dopplerRate = (closing) => SOUND_SPEED / (SOUND_SPEED - closing);

export const createTrack = () => ({ x: 0, y: 0, z: 0, distance: Infinity, closing: 0 });

function moveToNearestPoint(track, cars, count, listener) {
  track.distance = Infinity;
  for (let i = 0; i < count; i++) {
    const from = cars[i];
    const to = cars[Math.min(i + 1, count - 1)];
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const reach = (listener.x - from.x) * dx + (listener.y - from.y) * dy + (listener.z - from.z) * dz;
    const along = clamp(reach / (dx * dx + dy * dy + dz * dz || 1), 0, 1);
    const x = from.x + dx * along;
    const y = from.y + dy * along;
    const z = from.z + dz * along;
    const distance = Math.hypot(x - listener.x, y - listener.y, z - listener.z);
    if (distance < track.distance) {
      track.x = x;
      track.y = y;
      track.z = z;
      track.distance = distance;
    }
  }
}

export function followTrain(track, cars, count, listener, dt) {
  const before = track.distance;
  moveToNearestPoint(track, cars, Math.min(count, cars.length), listener);
  const closing = (before - track.distance) / dt;
  const believable = Math.abs(closing) < FASTEST_CLOSING ? closing : 0;
  track.closing += (believable - track.closing) * (1 - Math.exp(-CLOSING_RESPONSE * dt));
}

export const createMetroMotion = (speed = METRO_TOP_SPEED) => ({ speed, pulling: false, hiss: false, chime: false });

export function updateMetroMotion(motion, { speed, waiting }, dt) {
  const target = waiting ? 0 : speed;
  const before = motion.speed;
  motion.speed += clamp(target - before, -METRO_BRAKING * dt, METRO_ACCELERATION * dt);
  motion.pulling = motion.speed !== target;
  motion.hiss = target === 0 && before >= HISS_SPEED && motion.speed < HISS_SPEED;
  motion.chime = before > 0 && motion.speed === 0;
}

export const whinePitch = (speed) => 230 + Math.floor(speed / WHINE_STEP_SPEED) * 74 + speed * 15;

export function hornDue(horn, { distance, closing }, dt, random = Math.random) {
  if (horn.rest > 0 || distance < HORN_CALL_NEAREST || distance > HORN_CALL_FARTHEST) return false;
  if (random() > (closing > 0 ? 0.16 : 0.03) * dt) return false;
  horn.rest = 45 + random() * 60;
  return true;
}

export function clackTimes() {
  const travelTimes = [];
  for (let coach = 0; coach < COACHES; coach++) {
    BOGIES.forEach((bogie) => AXLES.forEach((axle) => JOINTS.forEach(({ offset, level }) => {
      const travelled = (coach * COACH_SPACING + bogie + axle + offset) % (COACHES * COACH_SPACING);
      travelTimes.push({ at: travelled / RAIL_SPEED, level });
    })));
  }
  return travelTimes;
}

function addBand(samples, noise, sampleRate, [pitch, q, level]) {
  const turn = (TAU * pitch) / sampleRate;
  const width = Math.sin(turn) / (2 * q);
  const feedback = (2 * Math.cos(turn)) / (1 + width);
  const damping = (1 - width) / (1 + width);
  const gain = level * Math.sqrt((3 * sampleRate * q) / (Math.PI * pitch));
  const drive = (gain * width) / (1 + width);
  const length = noise.length;
  let last = 0;
  let older = 0;
  let lastNoise = 0;
  let olderNoise = 0;
  for (let i = -Math.round(sampleRate * WARM_UP_SECONDS); i < length; i++) {
    const fresh = noise[i < 0 ? i + length : i];
    const next = drive * (fresh - olderNoise) + feedback * last - damping * older;
    olderNoise = lastNoise;
    lastNoise = fresh;
    older = last;
    last = next;
    if (i >= 0) samples[i] += next;
  }
}

function rollingLoop(ctx, seconds, bands, swell, addDetail = () => {}) {
  const length = Math.round(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  const noise = new Float32Array(length);
  for (let i = 0; i < length; i++) noise[i] = Math.random() * 2 - 1;
  bands.forEach((band) => addBand(samples, noise, ctx.sampleRate, band));
  for (let i = 0; i < length; i++) samples[i] *= swell(i / length);
  addDetail(samples, ctx.sampleRate);
  let power = 0;
  for (let i = 0; i < length; i++) power += samples[i] * samples[i];
  const loudness = Math.sqrt(power / length);
  for (let i = 0; i < length; i++) samples[i] = Math.tanh(samples[i] / loudness / LOOP_CEILING) * LOOP_CEILING;
  return buffer;
}

const metroLoop = (ctx) => rollingLoop(ctx, METRO_LOOP_SECONDS, METRO_BANDS, (turn) => (
  1 + Math.sin(TAU * 20 * turn) * 0.1 + Math.sin(TAU * 2 * turn) * 0.12
));

function addClack(samples, sampleRate, { at, level }) {
  const start = Math.round((at + between(-0.004, 0.004)) * sampleRate);
  const loudness = level * between(0.75, 1.1) * CLACK_LOUDNESS;
  const thud = between(105, 125);
  const ring = between(560, 700);
  for (let i = 0; i < CLACK_SECONDS * sampleRate; i++) {
    const t = i / sampleRate;
    const knock = Math.sin(TAU * thud * t) * Math.exp(-t * 34);
    const steel = Math.sin(TAU * ring * t) * Math.exp(-t * 60) * 0.5 + noiseBurst(t, 0, 95) * 0.6;
    samples[(start + i + samples.length) % samples.length] += (knock + steel) * loudness * Math.min(1, t * 900);
  }
}

const railLoop = (ctx) => rollingLoop(ctx, (COACHES * COACH_SPACING) / RAIL_SPEED, RAIL_BANDS, (turn) => (
  1 + Math.sin(TAU * COACHES * turn) * 0.18
), (samples, sampleRate) => clackTimes().forEach((clack) => addClack(samples, sampleRate, clack)));

function addFiring(samples, sampleRate) {
  for (let harmonic = 1; harmonic <= 7; harmonic++) {
    const phase = Math.random() * TAU;
    const turn = (TAU * LOCO_FIRING_HZ * harmonic) / sampleRate;
    const level = [0, 0.5, 0.9, 0.7, 0.5, 0.35, 0.22, 0.14][harmonic];
    for (let i = 0; i < samples.length; i++) samples[i] += Math.sin(turn * i + phase) * level;
  }
}

const locoLoop = (ctx) => rollingLoop(ctx, LOCO_LOOP_SECONDS, LOCO_BANDS, (turn) => (
  1 + Math.sin(TAU * 19 * turn) * 0.45 + Math.sin(TAU * turn) * 0.1
), addFiring);

function brakeShot(ctx) {
  let bright = 0;
  let dull = 0;
  return shotBuffer(ctx, 1.1, (t) => {
    bright += (Math.random() * 2 - 1 - bright) * 0.55;
    dull += (bright - dull) * 0.25;
    return (bright - dull) * 1.6 * Math.min(1, t * 25) * Math.exp(-t * 3.2) + Math.sin(TAU * 130 * t) * Math.exp(-t * 40) * 0.2;
  });
}

const chimeShot = (ctx) => shotBuffer(ctx, 1.3, (t) => CHIME_NOTES.reduce((sum, { hz, start }) => {
  const age = t - start;
  if (age < 0) return sum;
  const tone = Math.sin(TAU * hz * age) + Math.sin(TAU * hz * 2 * age) * 0.22 + Math.sin(TAU * hz * 3.01 * age) * 0.06;
  return sum + tone * Math.min(1, age * 90) * Math.exp(-age * 5.5) * 0.5;
}, 0));

const harmonicWave = (ctx, levels) => ctx.createPeriodicWave(new Float32Array(levels.length), Float32Array.from(levels));

function tone(ctx, wave, frequency) {
  const oscillator = ctx.createOscillator();
  oscillator.setPeriodicWave(wave);
  oscillator.frequency.value = frequency;
  return oscillator;
}

function silentGain(ctx) {
  const level = ctx.createGain();
  level.gain.value = 0;
  return level;
}

const glide = (ctx, param, value) => param.setTargetAtTime(value, ctx.currentTime, GLIDE);

function createVoice(ctx, output, reach) {
  const air = filter(ctx, 'lowpass', airCutoff(reach), 0.5);
  const spot = createSpot(ctx, output, { near: 1, far: 10000, rolloff: 0 });
  const track = createTrack();
  let audible = false;
  let lastAirFreq = NaN;
  air.connect(spot.input);
  return {
    input: air,
    track,
    follow(cars, count, listener, dt) {
      const wasAudible = audible;
      followTrain(track, cars, count, listener, dt);
      audible = track.distance < reach;
      if (!audible) return wasAudible;
      if (wasAudible) spot.moveTo(track.x, track.y, track.z);
      else spot.jumpTo(track.x, track.y, track.z);
      const freq = airCutoff(track.distance);
      if (!(Math.abs(freq - lastAirFreq) <= 5)) {
        lastAirFreq = freq;
        glide(ctx, air.frequency, freq);
      }
      return true;
    },
  };
}

function playShot(ctx, destination, buffer, volume) {
  if (volume <= 0) return;
  const source = ctx.createBufferSource();
  const level = ctx.createGain();
  source.buffer = buffer;
  source.playbackRate.value = between(0.98, 1.02);
  level.gain.value = volume;
  chain(source, level, destination);
  source.onended = () => {
    source.disconnect();
    level.disconnect();
  };
  source.start();
}

function createMetroVoice(ctx, output, sounds) {
  const voice = createVoice(ctx, output, METRO_RANGE.far);
  const motion = createMetroMotion();
  const roll = playLoop(ctx, sounds.metroRoll);
  const rollLevel = silentGain(ctx);
  const whine = tone(ctx, sounds.whineWave, whinePitch(motion.speed));
  const whineLevel = silentGain(ctx);
  let lastRollRate = NaN;
  let lastRollGain = NaN;
  let lastWhineFreq = NaN;
  let lastWhineGain = NaN;
  whine.start();
  chain(roll, rollLevel, voice.input);
  chain(whine, whineLevel, voice.input);

  return (train, listener, dt) => {
    updateMetroMotion(motion, train, dt);
    if (!voice.follow(train.cars, train.cars.length, listener, dt)) return;
    const { distance, closing } = voice.track;
    const loudness = loudnessAt(distance, METRO_RANGE);
    const pace = motion.speed / METRO_TOP_SPEED;
    const doppler = dopplerRate(closing);
    const rollRate = (0.45 + pace * 0.55) * doppler;
    if (!(Math.abs(rollRate - lastRollRate) <= 0.002)) {
      lastRollRate = rollRate;
      glide(ctx, roll.playbackRate, rollRate);
    }
    const rollGain = METRO_ROLL_LEVEL * pace ** 1.3 * loudness;
    if (!(Math.abs(rollGain - lastRollGain) <= 1e-4)) {
      lastRollGain = rollGain;
      glide(ctx, rollLevel.gain, rollGain);
    }
    const whineFreq = whinePitch(motion.speed) * doppler;
    if (!(Math.abs(whineFreq - lastWhineFreq) <= 1)) {
      lastWhineFreq = whineFreq;
      glide(ctx, whine.frequency, whineFreq);
    }
    const whineGain = WHINE_LEVEL * Math.min(1, motion.speed / 2) * (motion.pulling ? 1 : CRUISING_WHINE) * loudness;
    if (!(Math.abs(whineGain - lastWhineGain) <= 1e-4)) {
      lastWhineGain = whineGain;
      glide(ctx, whineLevel.gain, whineGain);
    }
    const nearby = loudnessAt(distance, STATION_RANGE);
    if (motion.hiss) playShot(ctx, voice.input, sounds.brake, HISS_LEVEL * nearby * between(0.8, 1.1));
    if (motion.chime) playShot(ctx, voice.input, sounds.chime, CHIME_LEVEL * nearby);
  };
}

function shapeCall(ctx, envelope, call) {
  let at = ctx.currentTime;
  envelope.gain.setValueAtTime(0, at);
  call.forEach((base) => {
    const seconds = base * between(0.88, 1.12);
    envelope.gain.setTargetAtTime(1, at, 0.05);
    envelope.gain.setTargetAtTime(0, at + seconds, 0.13);
    at += seconds + HORN_GAP_SECONDS;
  });
  return at + 1;
}

function blowHorn(ctx, destination, wave, doppler) {
  const envelope = silentGain(ctx);
  const end = shapeCall(ctx, envelope, HORN_CALLS[Math.floor(Math.random() * HORN_CALLS.length)]);
  const tones = HORN_TONES.map(({ hz, late }) => {
    const oscillator = tone(ctx, wave, hz * doppler * 0.95);
    oscillator.connect(envelope);
    oscillator.start(ctx.currentTime + late);
    oscillator.stop(end);
    return oscillator;
  });
  envelope.connect(destination);
  tones[0].onended = () => {
    tones.forEach((oscillator) => oscillator.disconnect());
    envelope.disconnect();
  };
  return tones;
}

function createRailVoice(ctx, output, sounds, horn) {
  const coaches = createVoice(ctx, output, RAIL_RANGE.far);
  const loco = createVoice(ctx, output, HORN_RANGE.far);
  const roll = playLoop(ctx, sounds.railRoll);
  const rollLevel = silentGain(ctx);
  const engine = playLoop(ctx, sounds.loco);
  const engineLevel = silentGain(ctx);
  const hornLevel = silentGain(ctx);
  const hornTuning = between(0.985, 1.015);
  let hornTones = [];
  let lastRollRate = NaN;
  let lastRollGain = NaN;
  let lastEngRate = NaN;
  let lastEngGain = NaN;
  let lastHornGain = NaN;
  let lastHornDoppler = NaN;
  chain(roll, rollLevel, coaches.input);
  chain(engine, engineLevel, loco.input);
  chain(hornLevel, loco.input);

  return ({ cars, speed }, listener, dt) => {
    const pace = speed / RAIL_SPEED;
    if (coaches.follow(cars, cars.length, listener, dt)) {
      const rollRate = pace * dopplerRate(coaches.track.closing);
      if (!(Math.abs(rollRate - lastRollRate) <= 0.002)) {
        lastRollRate = rollRate;
        glide(ctx, roll.playbackRate, rollRate);
      }
      const rollGain = RAIL_ROLL_LEVEL * Math.min(1, pace) * loudnessAt(coaches.track.distance, RAIL_RANGE);
      if (!(Math.abs(rollGain - lastRollGain) <= 1e-4)) {
        lastRollGain = rollGain;
        glide(ctx, rollLevel.gain, rollGain);
      }
    }
    if (!loco.follow(cars, 1, listener, dt)) return;
    const { distance, closing } = loco.track;
    const doppler = dopplerRate(closing);
    const engRate = (0.7 + pace * 0.3) * doppler;
    if (!(Math.abs(engRate - lastEngRate) <= 0.002)) {
      lastEngRate = engRate;
      glide(ctx, engine.playbackRate, engRate);
    }
    const engGain = LOCO_LEVEL * loudnessAt(distance, LOCO_RANGE);
    if (!(Math.abs(engGain - lastEngGain) <= 1e-4)) {
      lastEngGain = engGain;
      glide(ctx, engineLevel.gain, engGain);
    }
    const hornGain = HORN_LEVEL * loudnessAt(distance, HORN_RANGE);
    if (!(Math.abs(hornGain - lastHornGain) <= 1e-4)) {
      lastHornGain = hornGain;
      glide(ctx, hornLevel.gain, hornGain);
    }
    if (hornDue(horn, loco.track, dt)) {
      hornTones = blowHorn(ctx, hornLevel, sounds.hornWave, doppler * hornTuning);
      lastHornDoppler = NaN;
    }
    if (hornTones.length && !(Math.abs(doppler - lastHornDoppler) <= 0.002)) {
      lastHornDoppler = doppler;
      for (let i = 0; i < hornTones.length; i++) {
        glide(ctx, hornTones[i].frequency, HORN_TONES[i].hz * doppler * hornTuning);
      }
    }
  };
}

export const createTrainBuffers = (ctx) => ({
  metroRoll: metroLoop(ctx), railRoll: railLoop(ctx), loco: locoLoop(ctx), brake: brakeShot(ctx), chime: chimeShot(ctx),
});

export function createTrainSound(ctx, output) {
  const sounds = {
    ...createTrainBuffers(ctx),
    whineWave: harmonicWave(ctx, [0, 1, 0.45, 0.12, 0.2, 0.05, 0.08]),
    hornWave: harmonicWave(ctx, HORN_HARMONICS),
  };
  const master = ctx.createGain();
  const horn = { rest: HORN_FIRST_REST };
  const metroVoices = [];
  const railVoices = [];
  master.gain.value = TRAINS_LEVEL;
  master.connect(output);

  return {
    update({ listener, metroTrains, railTrains }, dt) {
      if (ctx.state !== 'running' || dt <= 0) return;
      horn.rest -= dt;
      for (let i = 0; i < metroTrains.length; i++) {
        if (!metroVoices[i]) metroVoices[i] = createMetroVoice(ctx, master, sounds);
        metroVoices[i](metroTrains[i], listener, dt);
      }
      for (let i = 0; i < railTrains.length; i++) {
        if (!railVoices[i]) railVoices[i] = createRailVoice(ctx, master, sounds, horn);
        railVoices[i](railTrains[i], listener, dt);
      }
    },
  };
}
