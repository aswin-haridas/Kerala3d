const SAVE_KEY = 'kerala3d_taxi';
const NEAREST = 400;
const FURTHEST = 9000;
const JUMP = 60;
const PASSENGERS = ['Ammu', 'Rajan', 'Fathima', 'Joseph', 'Lakshmi', 'Suresh', 'Mariam', 'Unni', 'Anjali', 'Basheer'];

const roundTo5 = (rupees) => Math.round(rupees / 5) * 5;
export const fareFor = (metres) => roundTo5(40 + metres * 0.025);
export const secondsFor = (metres) => Math.round(40 + metres / 7);
export const tipFor = (fare, left, limit) => (left > 0 ? roundTo5(fare * 0.5 * (left / limit)) : 0);
export const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

export function choosePlace(places, from, random = Math.random) {
  const options = places.filter(({ x, z }) => {
    const metres = Math.hypot(x - from.x, z - from.z);
    return metres > NEAREST && metres < FURTHEST;
  });
  return options[Math.floor(random() * options.length)];
}

function loadEarnings(storage) {
  try {
    const { earned } = JSON.parse(storage.getItem(SAVE_KEY));
    if (Number.isFinite(earned)) return { earned };
  } catch {}
  return { earned: 0 };
}

export function createTrips({ places, waypoint, state, storage, toast, celebrate, show }) {
  const total = loadEarnings(storage);
  let trip = null;
  let last = { x: state.x, z: state.z };

  const status = () => {
    if (!trip) return '';
    if (!trip.limit) return `${trip.passenger} · finding the way`;
    return `${trip.passenger} · ₹${trip.fare} · ${trip.left > 0 ? `${clock(trip.left)} left` : 'late, no tip'}`;
  };
  const refresh = () => show({ status: status(), active: !!trip, ...total });

  function cancel() {
    trip = null;
    toast('Taxi trip ended');
    refresh();
  }

  function begin(unreachable = []) {
    const place = choosePlace(places.filter((option) => !unreachable.includes(option)), state);
    if (!place) {
      if (trip) waypoint.set(null);
      trip = null;
      refresh();
      toast('No passengers around here. Try Aluva or Kochi.');
      return;
    }
    trip = { place, unreachable, passenger: PASSENGERS[Math.floor(Math.random() * PASSENGERS.length)] };
    last = { x: state.x, z: state.z };
    waypoint.set(place);
    toast(`${trip.passenger} wants to go to ${place.name}`);
    refresh();
  }

  refresh();
  return {
    toggle() {
      if (!trip) begin();
      else {
        waypoint.set(null);
        cancel();
      }
    },
    arrived(place) {
      if (place !== trip?.place) return;
      const fare = trip.fare ?? fareFor(0);
      const tip = trip.limit ? tipFor(fare, trip.left, trip.limit) : 0;
      total.earned += fare + tip;
      try {
        storage.setItem(SAVE_KEY, JSON.stringify(total));
      } catch {}
      toast(`${trip.passenger} paid ₹${fare}${tip ? ` and a ₹${tip} tip` : ''}. Total ₹${total.earned}`);
      trip = null;
      celebrate();
      refresh();
    },
    update(dt) {
      if (!trip) return;
      const jumped = Math.hypot(state.x - last.x, state.z - last.z) > JUMP;
      last = { x: state.x, z: state.z };
      if (jumped && waypoint.target() === trip.place) waypoint.set(null);
      if (waypoint.target() !== trip.place) {
        cancel();
        return;
      }
      if (trip.limit) {
        if (!state.mapView) trip.left = Math.max(0, trip.left - dt);
      } else {
        const metres = waypoint.metresLeft();
        if (metres === undefined) return;
        if (metres === Infinity) {
          begin([...trip.unreachable, trip.place]);
          return;
        }
        trip.fare = fareFor(metres);
        trip.limit = trip.left = secondsFor(metres);
      }
      refresh();
    },
  };
}
