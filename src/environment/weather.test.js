import assert from 'node:assert/strict';
import test from 'node:test';
import { createWeather } from './weather.js';

const home = [119, -262];
const river = [1555, -4180];
const town = [1788, -3229];

test('hourly weather is linear and reaches the next preset exactly', () => {
  const w = createWeather(...home);
  assert.equal(w.hour, 10);
  assert.equal(w.name, 'Clear');
  w.advance(30, ...home);
  assert.equal(w.hour, 10.5);
  const midpoint = w.cloud;
  w.advance(30, ...home);
  assert.equal(w.name, 'Cloudy');
  assert.equal(w.cloud, midpoint * 2);
});

test('crossing regions replaces the forecast immediately and keeps the current atmosphere', () => {
  const w = createWeather(...home);
  w.advance(45, ...home);
  const previous = w.snapshot().values;
  w.advance(0, ...town);
  assert.equal(w.region, 'Urban');
  assert.deepEqual(w.snapshot().values, previous);
  w.advance(15, ...town);
  assert.equal(w.name, 'Haze');
  w.jump(0, ...river);
  w.advance(60, ...river);
  assert.equal(w.region, 'Periyar');
  assert.equal(w.name, 'Showers');
});

test('season changes at midnight and manual cycling keeps the local time', () => {
  const w = createWeather(...home);
  w.advance(840, ...home);
  assert.equal(w.hour, 0);
  assert.equal(w.season, 'SW Monsoon');
  for (const season of ['NE Monsoon', 'Winter', 'Summer']) {
    w.nextSeason();
    assert.equal(w.hour, 0);
    assert.equal(w.season, season);
  }
});

test('storm override has lightning and leaves wet roads when rain eases', () => {
  const w = createWeather(...home);
  w.jump(3, ...home);
  assert.equal(w.name, 'Storm');
  assert.equal(w.season, 'SW Monsoon');
  let flashed = false;
  for (let i = 0; i < 600; i++) {
    w.advance(0.1, ...home);
    if (w.flash > 0) flashed = true;
  }
  assert.ok(flashed);
  assert.ok(w.wetness > w.rain);
});

test('save and restore preserve an interrupted transition independent of update frequency', () => {
  const w = createWeather(...home);
  w.jump(3, ...home);
  w.advance(10, ...home);
  w.advance(11, ...town);
  const saved = JSON.parse(JSON.stringify(w.snapshot()));
  const loaded = createWeather(...home);
  assert.ok(loaded.restore(saved));
  assert.equal(loaded.restore({ ...saved, minute: -1 }), false);
  assert.deepEqual(loaded.snapshot(), saved);
  w.advance(95, ...town);
  for (let i = 0; i < 380; i++) loaded.advance(0.25, ...town);
  for (const key of ['hour', 'rain', 'mist', 'wind', 'wetness', 'cloud', 'storm', 'flash']) {
    assert.ok(Math.abs(w[key] - loaded[key]) < 1e-10, key);
  }
});
