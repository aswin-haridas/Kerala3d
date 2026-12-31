import { neighbourhoodAt } from '../world/mapData.js';

// One real second per game minute. Each day represents one season.
const seasons = ['Summer', 'SW Monsoon', 'NE Monsoon', 'Winter'];
const fields = ['rain', 'wind', 'storm', 'cloud', 'mist', 'haze'];
const profiles = {
  Clear:   [0,    0.12, 0,    0,    0,    0],
  Haze:    [0,    0.08, 0,    0.12, 0.15, 1],
  Cloudy:  [0,    0.36, 0,    0.65, 0.18, 0.2],
  Fog:     [0,    0.05, 0,    0.43, 1,    0.2],
  Showers: [0.38, 0.54, 0,    0.72, 0.33, 0.1],
  Rain:    [0.8,  0.72, 0,    0.9,  0.6,  0],
  Storm:   [1,    1,    1,    1,    0.75, 0],
};

const PERIYAR_AREAS = new Set(['Aluva Manappuram', 'Periyar Nagar', 'Mangalapuzha']);
const URBAN_AREAS = new Set(['Aluva Town', 'Kalamassery', 'Edappally', 'Kakkanad', 'CUSAT']);

function regionAt(x, z) {
  const area = neighbourhoodAt(x, z);
  if (PERIYAR_AREAS.has(area)) return 'Periyar';
  if (URBAN_AREAS.has(area)) return 'Urban';
  return 'Lowlands';
}

// Repeated entries give each profile a weight. Afternoon storms are more
// common in summer and the retreating monsoon, with river fog around dawn.
const patterns = [
  ['Clear', 'Clear', 'Clear', 'Haze', 'Cloudy'],
  ['Showers', 'Rain', 'Rain', 'Storm', 'Cloudy', 'Cloudy', 'Clear'],
  ['Showers', 'Rain', 'Cloudy', 'Cloudy', 'Clear', 'Clear'],
  ['Clear', 'Clear', 'Clear', 'Cloudy', 'Haze'],
];
const regional = {
  Periyar: ['Cloudy', 'Showers'],
  Urban: ['Haze', 'Haze'],
  Lowlands: ['Clear', 'Cloudy'],
};

function forecast(day, hour, region) {
  const season = day % seasons.length;
  const list = patterns[season].concat(regional[region]);
  if (hour >= 4 && hour <= 8) {
    if (region === 'Periyar') list.push('Fog', 'Fog', 'Fog', 'Fog');
    if (season === 3) list.push('Fog', 'Fog');
  }
  if (hour >= 15 && hour <= 21 && (season === 0 || season === 2)) {
    list.push('Storm', 'Showers');
    if (season === 2) list.push('Storm', 'Rain');
  }
  // Stable hourly draw, independent of frame rate and unrelated random calls.
  const seed = day * 24 + hour + 5;
  const hash = Math.imul(seed ^ (seed >>> 16), 0x9e3779b1) >>> 0;
  return list[Math.floor(hash / 2 ** 32 * list.length)];
}

export function createWeather(x, z) {
  let day = 0;
  let minute = 600;
  let target;
  let lastRegionX = x;
  let lastRegionZ = z;
  const weather = {
    wetness: 0,
    region: regionAt(x, z),

    advance(seconds, x, z) {
      if (x !== lastRegionX || z !== lastRegionZ) {
        lastRegionX = x;
        lastRegionZ = z;
        const region = regionAt(x, z);
        if (region !== weather.region) {
          weather.region = region;
          selectTarget();
        }
      }
      if (!Number.isFinite(seconds)) return;
      while (seconds > 0) {
        const remaining = 60 - minute % 60;
        const dt = Math.min(remaining, seconds);
        const rain = weather.rain;
        // Rebase on the live values so a region change can replace the
        // destination immediately without changing the current appearance.
        const endValues = profiles[target];
        for (let i = 0; i < fields.length; i++) {
          const key = fields[i];
          const end = endValues[i];
          weather[key] = dt === remaining ? end : weather[key] + (end - weather[key]) * dt / remaining;
        }
        // Exact exponential response to a linear rainfall ramp. The road
        // wets quickly and retains moisture after the rain has stopped.
        const tau = weather.rain > rain ? 6 : 32;
        const decay = -Math.expm1(-dt / tau);
        weather.wetness += (rain - weather.wetness) * decay + (weather.rain - rain) * (1 - tau * decay / dt);
        seconds -= dt;
        minute += dt;
        if (dt === remaining || minute % 60 === 0) {
          if (minute >= 1440) {
            minute = 0;
            day++;
          }
          selectTarget();
        }
      }
      refresh();
    },

    jump(idx, x, z) {
      minute = [600, 1080, 1260, 600][idx];
      if (idx === 3) day += (5 - day % 4) % 4;
      lastRegionX = x;
      lastRegionZ = z;
      weather.region = regionAt(x, z);
      const profile = idx === 3 ? profiles.Storm : profiles.Clear;
      fields.forEach((key, i) => { weather[key] = profile[i]; });
      weather.wetness = weather.rain;
      selectTarget();
      refresh();
    },

    nextSeason() {
      day++;
      selectTarget();
      refresh();
    },

    snapshot() {
      const { region, wetness } = weather;
      return { day, minute, region, wetness, values: fields.map(key => weather[key]) };
    },

    restore(data) {
      const unit = n => Number.isFinite(n) && n >= 0 && n <= 1;
      if (!Number.isSafeInteger(data?.day) || data.day < 0 ||
          !Number.isFinite(data.minute) || data.minute < 0 || data.minute >= 1440 ||
          !Object.hasOwn(regional, data.region) || !unit(data.wetness) ||
          !Array.isArray(data.values) || data.values.length !== fields.length || !data.values.every(unit)) return false;
      day = data.day;
      minute = data.minute;
      lastRegionX = NaN;
      lastRegionZ = NaN;
      weather.region = data.region;
      weather.wetness = data.wetness;
      fields.forEach((key, i) => { weather[key] = data.values[i]; });
      selectTarget();
      refresh();
      return true;
    },
  };

  function selectTarget() {
    const next = Math.floor(minute / 60) + 1;
    target = forecast(day + (next === 24 ? 1 : 0), next % 24, weather.region);
  }

  function refresh() {
    weather.hour = minute / 60;
    weather.season = seasons[day % seasons.length];
    const { storm, rain, mist, haze, cloud } = weather;
    weather.name = storm >= 0.5 ? 'Storm' : rain >= 0.6 ? 'Rain' : rain >= 0.12 ? 'Showers'
      : mist >= 0.55 ? 'Fog' : haze >= 0.5 ? 'Haze' : cloud >= 0.32 ? 'Cloudy' : 'Clear';
    const elapsed = (1440 * day + minute + 4) % 17;
    weather.flash = storm * Math.max(0, 1 - elapsed / 0.22);
  }

  weather.jump(0, x, z);
  return weather;
}
