import assert from 'node:assert/strict';
import test from 'node:test';
import { choosePlace, clock, createTrips, fareFor, secondsFor, tipFor } from './trips.js';

const HERE = { x: 0, z: 0, name: 'Here' };
const PALACE = { x: 2000, z: 0, name: 'Palace' };
const FAR = { x: 90000, z: 0, name: 'Far' };

function play(saved = null) {
  let target = null;
  let metres;
  let kept = saved;
  const shown = {};
  const state = { x: 0, z: 0, mapView: false };
  const trips = createTrips({
    places: [HERE, PALACE, FAR],
    waypoint: { set: (place) => { target = place; metres = undefined; }, target: () => target, metresLeft: () => metres },
    state,
    storage: { getItem: () => kept, setItem: (_, value) => { kept = value; } },
    toast: () => {},
    celebrate: () => {},
    show: (values) => Object.assign(shown, values),
  });
  return { trips, state, shown, saved: () => JSON.parse(kept), target: () => target, retarget: (place) => { target = place; }, route: (length) => { metres = length; } };
}

test('a passenger never asks for a place next door or across the state', () => {
  assert.equal(choosePlace([HERE, PALACE, FAR], HERE, () => 0.99), PALACE);
  assert.equal(choosePlace([HERE, FAR], HERE), undefined);
});

test('the clock starts once the route is known and a quick trip earns a tip', () => {
  const game = play();
  game.trips.toggle();
  game.trips.update(5);
  game.route(2400);
  game.trips.update(5);
  assert.match(game.shown.status, new RegExp(`₹${fareFor(2400)} · ${clock(secondsFor(2400))} left`));
  game.trips.update(60);
  game.trips.arrived(PALACE);
  const fare = fareFor(2400);
  const limit = secondsFor(2400);
  assert.deepEqual(game.saved(), { earned: fare + tipFor(fare, limit - 60, limit) });
  assert.equal(game.shown.active, false);
});

test('a late trip pays the fare without a tip', () => {
  const game = play('{"earned":100}');
  game.trips.toggle();
  game.route(2400);
  game.trips.update(0);
  game.trips.update(9999);
  game.trips.arrived(PALACE);
  assert.deepEqual(game.saved(), { earned: 100 + fareFor(2400) });
});

test('fast travel or a new waypoint ends the trip without pay', () => {
  const jumped = play();
  jumped.trips.toggle();
  jumped.state.x = 1900;
  jumped.trips.update(0.02);
  assert.equal(jumped.target(), null);
  jumped.trips.arrived(PALACE);
  assert.equal(jumped.shown.earned, 0);

  const changed = play();
  changed.trips.toggle();
  changed.retarget(HERE);
  changed.trips.update(0.02);
  assert.equal(changed.shown.active, false);
  assert.equal(changed.target(), HERE);
});

test('a place without a road there is swapped for another, or no trip starts', () => {
  const game = play();
  game.trips.toggle();
  game.route(Infinity);
  game.trips.update(0.02);
  assert.equal(game.shown.active, false);
  assert.equal(game.target(), null);
});

test('damaged savings start again from zero', () => {
  assert.equal(play('{"earned":"lots"}').shown.earned, 0);
});
