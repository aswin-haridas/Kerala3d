const IDLE_RPM = 950;
const REDLINE_RPM = 7000;
const UPSHIFT_RPM = 6300;
const DOWNSHIFT_RPM = 2700;
const LAUNCH_RPM = 2600;
const SHIFT_SECONDS = 0.16;
const GEAR_TOP_SPEEDS = [9, 15, 22, 30, 40];
const RPM_RISE = 9;
const RPM_FALL = 6;
const CRACKLE_RPM = 3600;
const CRACKLE_SECONDS = 0.9;
const POPS_PER_SECOND = 16;
const UPSHIFT_BANG = 1;
const STOP_RATE = 5;
const START_FLARE_RPM = 2300;
const SILENT_BELOW_RPM = 500;
export const STARTER_SECONDS = 0.78;

export function createEngine() {
  return { gear: 0, rpm: IDLE_RPM, load: 0, shifting: 0, crackle: 0 };
}

const rpmInGear = (speed, gear) => (speed / GEAR_TOP_SPEEDS[gear]) * REDLINE_RPM;

function changeGear(engine, speed) {
  const rpm = rpmInGear(speed, engine.gear);
  const step = rpm > UPSHIFT_RPM ? 1 : rpm < DOWNSHIFT_RPM ? -1 : 0;
  const gear = Math.max(0, Math.min(GEAR_TOP_SPEEDS.length - 1, engine.gear + step));
  if (gear === engine.gear) return;
  engine.gear = gear;
  engine.shifting = SHIFT_SECONDS;
}

function exhaustPop(engine, pushing, upshifted, dt, random) {
  if (pushing) engine.crackle = 0;
  else if (engine.load > 0.6 && engine.rpm > CRACKLE_RPM) engine.crackle = CRACKLE_SECONDS;
  engine.crackle = Math.max(0, engine.crackle - dt);
  if (upshifted && pushing) return UPSHIFT_BANG;
  const fade = engine.crackle / CRACKLE_SECONDS;
  return random() < POPS_PER_SECOND * fade * dt ? 0.3 + random() * 0.6 : 0;
}

export function fireUp(engine) {
  Object.assign(engine, createEngine(), { rpm: START_FLARE_RPM, load: 0.6 });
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
  const pace = Math.abs(speed);
  engine.shifting = Math.max(0, engine.shifting - dt);
  const gearBefore = engine.gear;
  if (engine.shifting === 0) changeGear(engine, pace);

  const pushing = throttle !== 0 && throttle * speed >= 0;
  const pop = exhaustPop(engine, pushing, engine.gear > gearBefore, dt, random);
  const slipping = pushing && engine.gear === 0 ? LAUNCH_RPM : IDLE_RPM;
  const target = Math.min(REDLINE_RPM, Math.max(slipping, rpmInGear(pace, engine.gear)));
  const rate = target > engine.rpm ? RPM_RISE : RPM_FALL;
  engine.rpm += (target - engine.rpm) * (1 - Math.exp(-rate * dt));
  const load = pushing && engine.shifting === 0 ? 1 : 0;
  engine.load += (load - engine.load) * (1 - Math.exp(-14 * dt));
  return pop;
}

const RECORDED_RPM = 3000;
const CYCLES = 12;
const CYLINDER_LEVELS = [1, 0.86, 0.95, 0.8];
const MASTER_LEVEL = 0.32;
const GLIDE = 0.03;
const POP_LEVEL = 0.5;
const POP_SECONDS = 0.42;
const POP_KINDS = 7;
const STARTER_LEVEL = 0.5;
const CRASH_LEVEL = 0.75;
const CRASH_SECONDS = 1.1;
const GLASS_FROM_STRENGTH = 0.45;

function firingLoop(ctx) {
  const firing = Math.round((ctx.sampleRate * 60) / (RECORDED_RPM * 2));
  const length = firing * 4 * CYCLES;
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let shot = 0; shot < 4 * CYCLES; shot++) {
    const level = CYLINDER_LEVELS[shot % 4] * (0.92 + Math.random() * 0.16);
    const late = Math.round(Math.random() * firing * 0.02);
    for (let i = 0; i < firing * 2; i++) {
      const t = i / firing;
      const thump = Math.sin(t * Math.PI * 2) * Math.exp(-t * 2.6);
      const crack = Math.sin(t * Math.PI * 7) * Math.exp(-t * 7) * 0.55;
      const rasp = (Math.random() * 2 - 1) * Math.exp(-t * 9) * 0.35;
      samples[(shot * firing + late + i) % length] += (thump + crack + rasp) * level * 0.5;
    }
  }
  return buffer;
}

function noiseLoop(ctx) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  return buffer;
}

function noiseBurst(t, start, decay) {
  return t < start ? 0 : (Math.random() * 2 - 1) * Math.exp(-(t - start) * decay);
}

function shotBuffer(ctx, seconds, sampleAt) {
  const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * seconds), ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) {
    samples[i] = Math.tanh(sampleAt(i / ctx.sampleRate)) * (1 - i / samples.length);
  }
  return buffer;
}

const between = (low, high) => low + Math.random() * (high - low);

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

function playLoop(ctx, buffer) {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.start();
  return source;
}

function filter(ctx, type, frequency, q, gain = 0) {
  const node = ctx.createBiquadFilter();
  node.type = type;
  node.frequency.value = frequency;
  node.Q.value = q;
  node.gain.value = gain;
  return node;
}

function softClip(ctx) {
  const shaper = ctx.createWaveShaper();
  shaper.curve = Float32Array.from({ length: 1024 }, (_, i) => Math.tanh((i / 511.5 - 1) * 2.4));
  return shaper;
}

const chain = (...nodes) => nodes.reduce((from, to) => from.connect(to));

export function createEngineSound(ctx, starterRecording) {
  const firing = playLoop(ctx, firingLoop(ctx));
  const breath = playLoop(ctx, noiseLoop(ctx));
  const shots = Array.from({ length: POP_KINDS }, () => popShot(ctx));
  let lastShot = 0;
  const starter = starterRecording.then((bytes) => ctx.decodeAudioData(bytes));
  const crunch = crunchShot(ctx);
  const glass = glassShot(ctx);
  const drive = ctx.createGain();
  const muffler = filter(ctx, 'lowpass', 700, 0.8);
  const intake = filter(ctx, 'bandpass', 900, 1.1);
  const intakeLevel = ctx.createGain();
  const master = ctx.createGain();
  intakeLevel.gain.value = 0;
  master.gain.value = 0;

  chain(firing, drive, softClip(ctx), filter(ctx, 'peaking', 170, 1.2, 5), filter(ctx, 'peaking', 1150, 1.4, 6), muffler, master, ctx.destination);
  chain(breath, intake, intakeLevel, master);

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
    crank() {
      starter.then((recording) => playOnce(recording, { volume: STARTER_LEVEL, brightness: 12000 }));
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
    update({ rpm, load }, audible) {
      const glide = (param, value) => param.setTargetAtTime(value, ctx.currentTime, GLIDE);
      const revs = rpm / REDLINE_RPM;
      glide(firing.playbackRate, rpm / RECORDED_RPM);
      glide(drive.gain, 0.6 + load * 0.9);
      glide(muffler.frequency, 420 + revs * 1500 + load * (700 + revs * 2600));
      glide(intake.frequency, 500 + revs * 1900);
      glide(intakeLevel.gain, 0.015 + load * revs * 0.22);
      glide(master.gain, audible ? Math.min(1, rpm / SILENT_BELOW_RPM) * MASTER_LEVEL * (0.3 + revs * 0.3 + load * 0.4) : 0);
    },
  };
}
