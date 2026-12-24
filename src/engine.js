const IDLE_RPM = 950;
const REDLINE_RPM = 7000;
const UPSHIFT_RPM = 6300;
const DOWNSHIFT_RPM = 2700;
const LAUNCH_RPM = 2600;
const SHIFT_SECONDS = 0.16;
const GEAR_TOP_SPEEDS = [7.5, 12.5, 18, 25, 33];
const RPM_RISE = 9;
const RPM_FALL = 6;
const CRACKLE_RPM = 3600;
const CRACKLE_SECONDS = 0.9;
const POPS_PER_SECOND = 16;
const UPSHIFT_BANG = 1;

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

export function updateEngine(engine, { speed, throttle }, dt, random = Math.random) {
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
const POP_SECONDS = 0.16;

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

function popShot(ctx) {
  const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * POP_SECONDS), ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) {
    const t = i / ctx.sampleRate;
    const crack = (Math.random() * 2 - 1) * Math.exp(-t * 85);
    const boom = Math.sin(Math.PI * 2 * (70 * t + 2.2 * (1 - Math.exp(-t * 45)))) * Math.exp(-t * 32);
    const ending = 1 - i / samples.length;
    samples[i] = Math.tanh((crack * 1.3 + boom) * 1.6) * ending;
  }
  return buffer;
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

export function createEngineSound(ctx) {
  const firing = playLoop(ctx, firingLoop(ctx));
  const breath = playLoop(ctx, noiseLoop(ctx));
  const shot = popShot(ctx);
  const drive = ctx.createGain();
  const muffler = filter(ctx, 'lowpass', 700, 0.8);
  const intake = filter(ctx, 'bandpass', 900, 1.1);
  const intakeLevel = ctx.createGain();
  const master = ctx.createGain();
  intakeLevel.gain.value = 0;
  master.gain.value = 0;

  chain(firing, drive, softClip(ctx), filter(ctx, 'peaking', 170, 1.2, 5), filter(ctx, 'peaking', 1150, 1.4, 6), muffler, master, ctx.destination);
  chain(breath, intake, intakeLevel, master);

  return {
    pop(strength) {
      const source = ctx.createBufferSource();
      const level = ctx.createGain();
      source.buffer = shot;
      source.playbackRate.value = 1.5 - strength * 0.6 + Math.random() * 0.25;
      level.gain.value = strength * POP_LEVEL;
      chain(source, filter(ctx, 'lowpass', 1600 + strength * 3200, 0.7), level, ctx.destination);
      source.start();
    },
    update({ rpm, load }, audible) {
      const glide = (param, value) => param.setTargetAtTime(value, ctx.currentTime, GLIDE);
      const revs = rpm / REDLINE_RPM;
      glide(firing.playbackRate, rpm / RECORDED_RPM);
      glide(drive.gain, 0.6 + load * 0.9);
      glide(muffler.frequency, 420 + revs * 1500 + load * (700 + revs * 2600));
      glide(intake.frequency, 500 + revs * 1900);
      glide(intakeLevel.gain, 0.015 + load * revs * 0.22);
      glide(master.gain, audible ? MASTER_LEVEL * (0.3 + revs * 0.3 + load * 0.4) : 0);
    },
  };
}
