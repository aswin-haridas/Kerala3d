import { between, chain, filter, noiseBurst, shotBuffer } from '../sound/audio.js';
import { ENGINES } from './engineProfiles.js';
import { createEngineVoice, loadEngineProcessor } from './engineVoice.js';

const UPSHIFT_SHARE = 0.9;
const DOWNSHIFT_SHARE = 0.386;
const LAUNCH_SHARE = 0.371;
const SHIFT_SECONDS = 0.16;
const RPM_RISE = 9;
const RPM_FALL = 6;
const CRACKLE_SHARE = 0.514;
const CRACKLE_SECONDS = 0.9;
const POPS_PER_SECOND = 16;
const UPSHIFT_BANG = 1;
const STOP_RATE = 5;
const START_FLARE_SHARE = 0.329;
export const STARTER_SECONDS = 0.78;

export function createEngine(profile = ENGINES.bmw) {
  return { profile, gear: 0, rpm: profile.idle, load: 0, shifting: 0, crackle: 0 };
}

export function fitEngine(engine, id) {
  engine.profile = ENGINES[id];
  engine.gear = Math.min(engine.gear, engine.profile.gearTops.length - 1);
}

const rpmInGear = ({ gearTops, redline }, speed, gear) => (speed / gearTops[gear]) * redline;

function changeGear(engine, speed) {
  const revs = speed / engine.profile.gearTops[engine.gear];
  const step = revs > UPSHIFT_SHARE ? 1 : revs < DOWNSHIFT_SHARE ? -1 : 0;
  const gear = Math.max(0, Math.min(engine.profile.gearTops.length - 1, engine.gear + step));
  if (gear === engine.gear) return;
  engine.gear = gear;
  engine.shifting = SHIFT_SECONDS;
}

function exhaustPop(engine, pushing, upshifted, dt, random) {
  if (!engine.profile.pops) return 0;
  if (pushing) engine.crackle = 0;
  else if (engine.load > 0.6 && engine.rpm > engine.profile.redline * CRACKLE_SHARE) engine.crackle = CRACKLE_SECONDS;
  engine.crackle = Math.max(0, engine.crackle - dt);
  if (upshifted && pushing) return UPSHIFT_BANG;
  const fade = engine.crackle / CRACKLE_SECONDS;
  return random() < POPS_PER_SECOND * fade * dt ? 0.3 + random() * 0.6 : 0;
}

export function fireUp(engine) {
  Object.assign(engine, createEngine(engine.profile), { rpm: engine.profile.redline * START_FLARE_SHARE, load: 0.6 });
}

function windDown(engine, dt) {
  const fade = Math.exp(-STOP_RATE * dt);
  Object.assign(engine, { gear: 0, shifting: 0, crackle: 0, rpm: engine.rpm * fade, load: engine.load * fade });
}

export function updateEngine(engine, { speed, throttle, running = true }, dt, random = Math.random) {
  if (!running) {
    windDown(engine, dt);
    return 0;
  }
  const { idle, redline } = engine.profile;
  const pace = Math.abs(speed);
  engine.shifting = Math.max(0, engine.shifting - dt);
  const gearBefore = engine.gear;
  if (engine.shifting === 0) changeGear(engine, pace);

  const pushing = throttle !== 0 && throttle * speed >= 0;
  const pop = exhaustPop(engine, pushing, engine.gear > gearBefore, dt, random);
  const slipping = pushing && engine.gear === 0 ? redline * LAUNCH_SHARE : idle;
  const target = Math.min(redline, Math.max(slipping, rpmInGear(engine.profile, pace, engine.gear)));
  const rate = target > engine.rpm ? RPM_RISE : RPM_FALL;
  engine.rpm += (target - engine.rpm) * (1 - Math.exp(-rate * dt));
  const load = pushing && engine.shifting === 0 ? 1 : 0;
  engine.load += (load - engine.load) * (1 - Math.exp(-14 * dt));
  return pop;
}

const POP_LEVEL = 0.5;
const POP_SECONDS = 0.42;
const POP_KINDS = 7;
const STARTER_LEVEL = 0.5;
const CRASH_LEVEL = 0.75;
const CRASH_SECONDS = 1.1;
const GLASS_FROM_STRENGTH = 0.45;

function popShot(ctx) {
  const boomPitch = between(58, 80);
  const boomDecay = between(24, 34);
  const crackDecay = between(70, 105);
  const pipePitch = between(185, 250);
  const echoAt = between(0.05, 0.085);
  let rumble = 0;
  return shotBuffer(ctx, POP_SECONDS, (t) => {
    const crack = noiseBurst(t, 0, crackDecay) * 1.3;
    const boom = Math.sin(Math.PI * 2 * (boomPitch * t + 2.2 * (1 - Math.exp(-t * 45)))) * Math.exp(-t * boomDecay) * 1.15;
    const pipe = Math.sin(Math.PI * 2 * pipePitch * t) * Math.exp(-t * 38) * 0.3 + Math.sin(Math.PI * 2 * pipePitch * 2.1 * t) * Math.exp(-t * 55) * 0.16;
    rumble += (noiseBurst(t, 0.008, 13) - rumble) * 0.09;
    const echo = noiseBurst(t, echoAt, 60) * 0.1;
    return (crack + boom + pipe + rumble * 1.1 + echo) * 1.6;
  });
}

function crunchShot(ctx) {
  const folds = Array.from({ length: 9 }, (_, i) => ({ start: i * 0.022 + Math.random() * 0.02, level: 0.9 * 0.8 ** i }));
  const panels = [[183, 9], [311, 12], [467, 15], [742, 19], [1130, 26]];
  return shotBuffer(ctx, CRASH_SECONDS, (t) => {
    const thud = Math.sin(Math.PI * 2 * (48 * t + 1.6 * (1 - Math.exp(-t * 30)))) * Math.exp(-t * 11) * 1.4;
    const crumple = folds.reduce((sum, { start, level }) => sum + noiseBurst(t, start, 48) * level, 0);
    const ring = panels.reduce((sum, [pitch, decay]) => sum + Math.sin(Math.PI * 2 * pitch * t) * Math.exp(-t * decay), 0) * 0.16;
    return thud + crumple + ring;
  });
}

function glassShot(ctx) {
  const shards = Array.from({ length: 26 }, () => ({
    start: 0.05 + Math.random() ** 1.6 * 0.65, pitch: 2600 + Math.random() * 4800, level: 0.08 + Math.random() * 0.2,
  }));
  return shotBuffer(ctx, CRASH_SECONDS, (t) => shards.reduce((sum, { start, pitch, level }) => (
    t < start ? sum : sum + Math.sin(Math.PI * 2 * pitch * (t - start)) * Math.exp(-(t - start) * 42) * level
  ), noiseBurst(t, 0.03, 26) * 0.25));
}

export function createEngineSound(ctx, starterRecording) {
  let voice = null;
  let ready = false;
  loadEngineProcessor(ctx).then(() => { ready = true; }).catch(console.error);
  const shots = Array.from({ length: POP_KINDS }, () => popShot(ctx));
  let lastShot = 0;
  const starter = starterRecording.then((bytes) => ctx.decodeAudioData(bytes));
  const crunch = crunchShot(ctx);
  const glass = glassShot(ctx);

  const playOnce = (buffer, { volume, brightness, rate = 1 }) => {
    const source = ctx.createBufferSource();
    const level = ctx.createGain();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    level.gain.value = volume;
    chain(source, filter(ctx, 'lowpass', brightness, 0.7), level, ctx.destination);
    source.start();
  };

  return {
    crank({ starterRate }) {
      starter.then((recording) => playOnce(recording, { volume: STARTER_LEVEL, brightness: 12000, rate: starterRate }));
    },
    crash(strength) {
      const rate = 1.25 - strength * 0.35 + Math.random() * 0.12;
      playOnce(crunch, { volume: (0.2 + strength * 0.8) * CRASH_LEVEL, brightness: 500 + strength * 5500, rate });
      if (strength > GLASS_FROM_STRENGTH) playOnce(glass, { volume: strength * CRASH_LEVEL * 0.6, brightness: 12000, rate });
    },
    pop(strength) {
      lastShot = (lastShot + 1 + Math.floor(Math.random() * (POP_KINDS - 1))) % POP_KINDS;
      playOnce(shots[lastShot], {
        volume: strength * POP_LEVEL,
        brightness: 1600 + strength * 4400,
        rate: 1.4 - strength * 0.5 + Math.random() * 0.2,
      });
    },
    update(engine, audible) {
      if (!ready) return;
      if (voice?.profile !== engine.profile) {
        voice?.stop();
        voice = createEngineVoice(ctx, engine.profile);
      }
      voice.update(engine, audible);
    },
  };
}
