const LINE = 8192;
const GAS_SPEED = 510;
const EXHAUST_OPEN = 0.36;
const INTAKE_AT = 0.42;
const INTAKE_OPEN = 0.33;
const VALVE_SHUT = 0.38;
const COMBUSTION_AT = 0.8;
const BLOCK_MODES = [[640, 90], [1180, 130], [1930, 210], [2870, 300], [4350, 420]];
const KNOCK_MODES = [[240, 95], [430, 120], [760, 170], [1250, 260], [1900, 420]];
const KNOCK_LEVEL = 3.4;
const KNOCK_SECONDS = 0.0005;

const mix = (from, to, share) => from + (to - from) * share;
const wrap = (value) => value - Math.floor(value);

function onePole(cutoff, sampleRate) {
  return 1 - Math.exp((-2 * Math.PI * Math.min(cutoff, sampleRate * 0.45)) / sampleRate);
}

function createResonator(sampleRate) {
  let first = 0;
  let second = 0;
  let turn = 0;
  let keep = 0;
  let scale = 0;
  return {
    tune(frequency, decay) {
      const radius = Math.exp(-decay / sampleRate);
      const angle = (2 * Math.PI * Math.min(frequency, sampleRate * 0.45)) / sampleRate;
      turn = 2 * radius * Math.cos(angle);
      keep = radius * radius;
      scale = (1 - keep) * Math.sin(angle);
    },
    push(input) {
      const out = input * scale + turn * first - keep * second;
      second = first;
      first = out;
      return out;
    },
  };
}

function createPipe(metres, reflection, brightness, sampleRate) {
  const line = new Float32Array(LINE);
  const trip = Math.max(4, Math.min(LINE - 2, (2 * metres * sampleRate) / GAS_SPEED));
  const whole = Math.floor(trip);
  const part = trip - whole;
  const damping = onePole(brightness, sampleRate);
  let at = 0;
  let returning = 0;
  return (input) => {
    const near = line[(at - whole + LINE) % LINE];
    const far = line[(at - whole - 1 + LINE) % LINE];
    returning += (near + (far - near) * part - returning) * damping;
    const out = input + returning * reflection;
    line[at] = out;
    at = (at + 1) % LINE;
    return out;
  };
}

export function createEngineCore(profile, sampleRate, random = Math.random) {
  const { idle, redline, firing, pipe, brightness, rasp, valves, knock, lope, turbo, fan } = profile;
  const count = firing.length;
  const noise = () => random() * 2 - 1;
  const spread = () => noise() + noise() + noise();
  const cylinders = Array.from(firing, (bank, i) => ({
    offset: i / count, far: bank === 'B', strength: 1 + noise() * 0.07,
    header: Math.round(((0.35 + random() * 0.35) / GAS_SPEED) * sampleRate),
    power: 1, timing: 0, before: 1, ticks: 1, bang: 1,
  }));
  const headers = [new Float32Array(LINE), new Float32Array(LINE)];
  const mains = [createPipe(pipe, -0.62, 1500, sampleRate), createPipe(pipe * 1.13 + 0.12, -0.58, 1300, sampleRate)];
  const chambers = [createPipe(0.1 * pipe, 0.32, 1800, sampleRate), createPipe(0.17 * pipe + 0.05, -0.36, 1400, sampleRate), createPipe(0.055 * pipe + 0.03, 0.25, 3200, sampleRate)];
  const block = BLOCK_MODES.map(([frequency, decay]) => {
    const mode = createResonator(sampleRate);
    mode.tune(frequency * (0.93 + random() * 0.14), decay);
    return mode;
  });
  const knocking = KNOCK_MODES.map(([frequency, decay]) => {
    const mode = createResonator(sampleRate);
    mode.tune(frequency, decay);
    return mode;
  });
  const knockFade = Math.exp(-1 / (KNOCK_SECONDS * sampleRate));
  const throat = createResonator(sampleRate);
  const whine = createResonator(sampleRate);
  const shroud = createResonator(sampleRate);
  shroud.tune(780, 900);
  const smoothing = onePole(12, sampleRate);
  const slowly = onePole(1.6, sampleRate);
  const spooling = onePole(0.35, sampleRate);
  const bodyLow = onePole(140, sampleRate);
  const settling = onePole(22, sampleRate);
  const flowSmoothing = onePole(900, sampleRate);
  let phase = random();
  let at = 0;
  let rpm = idle;
  let load = 0;
  let wander = 0;
  let wanderTarget = 0;
  let surge = 0;
  let boost = 0;
  let vent = 0;
  let before = 0;
  let mellow = 0;
  let mellower = 0;
  let body = 0;
  let rest = 0;
  let flowing = 0;
  let hush = 0;
  let clatter = 0;
  let clatterEnergy = 0;
  let pressure = 0;

  function fire(cylinder) {
    const calm = mix(1, 0.35, Math.max(load, (rpm - idle) / (redline - idle)));
    const weak = random() < lope * calm * 1.5 ? 0.55 : 1;
    cylinder.power = Math.max(0.2, cylinder.strength * weak * (1 + spread() * (0.05 + lope * 1.6) * calm));
    cylinder.timing = spread() * 0.0035 * calm;
    surge += (cylinder.power - 1) * 0.02 * calm;
  }

  return (out, targetRpm, targetLoad) => {
    const revs = Math.min(1, Math.max(0, rpm / redline));
    const cutoff = (1900 + revs * 1500 + load * (900 + revs * 3600)) * (0.35 + brightness * 0.65);
    const dulling = onePole(cutoff, sampleRate);
    const spin = Math.max(rpm, 60);
    const longest = Math.min(0.0017, 24 / (6 * spin));
    const push = mix(0.62, 1, load);
    const presence = 1 / (0.3 + revs * 0.9 + load * 0.35);
    throat.tune(230 + revs * 260, 420);
    whine.tune(2300 + boost * 5200, 160);
    if (random() < 0.06) wanderTarget = spread() * lope * 0.35;
    if (turbo && load < 0.35 && boost > 0.4) {
      vent = boost;
      boost = 0;
    }
    for (let i = 0; i < out.length; i++) {
      rpm += (targetRpm - rpm) * smoothing;
      load += (targetLoad - load) * smoothing;
      boost += (load * revs - boost) * spooling;
      wander += (wanderTarget - wander) * slowly;
      surge *= 0.9996;
      phase = wrap(phase + (rpm * (1 + (wander + surge) * (1.2 - revs))) / (120 * sampleRate));
      let intake = 0;
      let struck = 0;
      const hiss = noise();
      hush += (hiss - hush) * 0.22;
      for (const cylinder of cylinders) {
        const turnAt = wrap(phase - cylinder.offset - cylinder.timing);
        if (turnAt < cylinder.before - 0.5) {
          fire(cylinder);
          cylinder.ticks = 0;
          cylinder.bang = 0;
        }
        cylinder.before = turnAt;
        if (turnAt < EXHAUST_OPEN) {
          const seconds = (turnAt * 120) / spin;
          const blowdown = (1 - Math.exp(-seconds / 0.00022)) * Math.exp(-seconds / longest);
          const stroke = Math.sin((Math.PI * turnAt) / EXHAUST_OPEN) ** 2 * 0.16;
          const flow = (blowdown + stroke) * push * cylinder.power * Math.min(1, (EXHAUST_OPEN - turnAt) * 40);
          headers[cylinder.far ? 1 : 0][(at + cylinder.header) % LINE] += flow * (1 + hush * rasp * 1.3);
        }
        const drawn = turnAt - INTAKE_AT;
        if (drawn > 0 && drawn < INTAKE_OPEN) intake += Math.sin((Math.PI * drawn) / INTAKE_OPEN) ** 2;
        if (cylinder.ticks === 0 && turnAt > VALVE_SHUT) {
          cylinder.ticks = 1;
          struck += valves * (0.4 + random() * 0.9);
        }
        if (cylinder.bang === 0 && turnAt > COMBUSTION_AT) {
          cylinder.bang = 1;
          pressure += knock * (0.8 + random() * 0.4) * mix((1 - revs) ** 2 * 1.4, 0.65 - revs * 0.3, load);
        }
      }

      const near = mains[0](headers[0][at]);
      const far = mains[1](headers[1][at]);
      headers[0][at] = 0;
      headers[1][at] = 0;
      at = (at + 1) % LINE;
      const gas = near + far * 0.85;
      flowing += (Math.abs(gas) - flowing) * flowSmoothing;
      const steep = Math.tanh(gas * (0.7 + load * 0.9));
      const muffled = steep + (chambers[0](steep) + chambers[1](steep) + chambers[2](steep)) * 0.4;
      const radiated = (muffled - before) * (sampleRate / 9000);
      before = muffled;
      body += (muffled - body) * bodyLow;
      const turbulence = hush * flowing * rasp * (0.9 + load * 1.6);
      mellow += (radiated + body * 0.5 + (muffled - body) * (0.75 - load * 0.35) + turbulence - mellow) * dulling;
      mellower += (mellow - mellower) * dulling;

      clatterEnergy = clatterEnergy * 0.985 + struck;
      clatter = 0;
      const strike = clatterEnergy * noise() + struck * 2;
      for (const mode of block) clatter += mode.push(strike);
      let thump = 0;
      if (knock) {
        pressure *= knockFade;
        const blow = pressure * (1 + hush * 0.5);
        for (const mode of knocking) thump += mode.push(blow);
      }
      const drag = throat.push(hiss * intake) * (0.15 + load * (0.6 + revs * 2.4)) * 0.9;
      const cooling = fan ? shroud.push(noise() * (0.7 + 0.3 * intake)) * fan * revs * revs * 0.9 : 0;
      let charge = 0;
      if (turbo) {
        vent *= 0.99982;
        charge = whine.push(noise()) * boost * boost * turbo * 0.35 + (hiss - hush) * vent * vent * turbo * 0.12;
      }
      const sound = mellower * presence + clatter * 2.2 + thump * KNOCK_LEVEL + drag + cooling + charge;
      rest += (sound - rest) * settling;
      out[i] = (sound - rest) * 1.15;
    }
  };
}

if (typeof registerProcessor === 'function') {
  registerProcessor('engine', class extends AudioWorkletProcessor {
    static get parameterDescriptors() {
      return [{ name: 'rpm', defaultValue: 0, minValue: 0, maxValue: 12000, automationRate: 'k-rate' }, { name: 'load', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' }];
    }

    constructor({ processorOptions }) {
      super();
      this.render = createEngineCore(processorOptions.profile, sampleRate);
      this.running = true;
      this.port.onmessage = () => { this.running = false; };
    }

    process(_, [[channel]], { rpm, load }) {
      this.render(channel, rpm[0], load[0]);
      return this.running;
    }
  });
}
