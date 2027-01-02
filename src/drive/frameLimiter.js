const LIMITED_FRAME = 1000 / 60;
const JITTER = 2;

export function createFrameLimiter(limited = false) {
  let scheduled = -Infinity;
  let lastTick = -Infinity;

  return {
    setLimited(on) {
      limited = on;
      scheduled = -Infinity;
    },
    next(now) {
      const sinceTick = now - lastTick;
      lastTick = now;
      if (!limited) return now;
      const due = scheduled + LIMITED_FRAME;
      if (now < due - JITTER) return null;
      const behind = sinceTick > LIMITED_FRAME + JITTER || now - due > LIMITED_FRAME;
      scheduled = behind ? now : due;
      return scheduled;
    },
  };
}
