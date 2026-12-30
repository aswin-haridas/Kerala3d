const screen = document.getElementById('loading-screen');
const bar = document.getElementById('loading-bar');
const note = document.getElementById('loading-note');
const startBtn = document.getElementById('loading-start');
const LEAVE_MS = 700;
const STEPS = [
  [0, 'Drawing the map'],
  [0.25, 'Planting the coconut palms'],
  [0.45, 'Putting the metro on its tracks'],
  [0.65, 'Letting the traffic out'],
  [0.85, 'Warming up the engine'],
];
const stepAt = (share) => STEPS.findLast(([from]) => share >= from)[1];
const holdKey = (event) => event.stopImmediatePropagation();
const reportFailure = () => { note.textContent = 'The game could not load. Please reload the page.'; };

const averageShare = (shares) => shares.reduce((sum, share) => sum + share, 0) / shares.length;

/** The start screen. Its options are plain form fields, so they can be set before the game has loaded. */
export function createLoadingScreen() {
  let drawn = false;
  let active = !document.documentElement.classList.contains('reloaded');
  if (!active) {
    screen.remove();
    const ignore = () => {};
    return { isActive: () => active, onOption: ignore, showOption: ignore, onStart: ignore };
  }
  window.addEventListener('keydown', holdKey, true);
  window.addEventListener('error', reportFailure);

  function finish() {
    active = false;
    window.removeEventListener('keydown', holdKey, true);
    window.removeEventListener('error', reportFailure);
    screen.classList.add('done');
    setTimeout(() => screen.remove(), LEAVE_MS);
  }

  function setReady(ready) {
    if (startBtn.disabled !== ready) return;
    startBtn.disabled = !ready;
    if (ready && (document.activeElement === document.body || !document.activeElement)) startBtn.focus();
  }

  return {
    isActive: () => active,
    /** Calls back with the option's value now if it was already changed, and on every later change. */
    onOption(name, change) {
      const fields = [...screen.querySelectorAll(`[name="${name}"]`)];
      const read = (field) => (field.type === 'checkbox' ? field.checked : Number(field.value));
      fields.forEach((field) => {
        field.addEventListener('change', () => change(read(field)));
        if (field.checked !== field.defaultChecked && (field.checked || field.type === 'checkbox')) change(read(field));
      });
    },
    /** Shows the option the game already has, unless the player has picked one. */
    showOption(name, value) {
      const fields = [...screen.querySelectorAll(`[name="${name}"]`)];
      if (fields.some((field) => field.checked && field.defaultChecked)) fields[value].checked = true;
    },
    onStart(start) {
      startBtn.addEventListener('click', () => {
        finish();
        start();
      }, { once: true });
    },
    /** True when the world behind the screen should be drawn once, so the first moment of driving is smooth. */
    show(shares, carLoading) {
      const share = averageShare(shares);
      bar.value = Math.max(bar.value, share);
      if (share < 1 || carLoading) {
        drawn = false;
        setReady(false);
        note.textContent = share < 1
          ? `${stepAt(bar.value)} · ${Math.floor(bar.value * 100)}%`
          : `Bringing round the ${carLoading.label} · ${Math.floor(carLoading.share * 100)}%`;
        return false;
      }
      if (!drawn) return (drawn = true);
      setReady(true);
      note.textContent = 'Ready when you are';
      return false;
    },
  };
}
