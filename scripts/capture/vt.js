// Virtual time for frame-exact filming of the game (trailer capture only).
// Injected before the page's own scripts: clocks, timers and animation frames only move when the
// capture script calls window.__vt.advance(ms), and CSS animations are paused and stepped by hand.
(() => {
  if (window.__vt) return;
  const realRaf = window.requestAnimationFrame.bind(window);
  const RealDate = Date;
  const origin = RealDate.now();
  let now = 0;
  let rafQueue = [];
  let rafSeq = 0;
  const timers = new Map();
  let timerSeq = 1;
  performance.now = () => now;
  class VDate extends RealDate {
    constructor(...a) {
      if (a.length === 0) super(origin + now);
      else super(...a);
    }
    static now() {
      return origin + now;
    }
  }
  window.Date = VDate;
  window.requestAnimationFrame = (cb) => {
    const id = ++rafSeq;
    rafQueue.push({ id, cb });
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    rafQueue = rafQueue.filter((r) => r.id !== id);
  };
  window.setTimeout = (cb, ms, ...args) => {
    const id = timerSeq++;
    timers.set(id, { at: now + Math.max(0, Number(ms) || 0), cb, args, every: 0 });
    return id;
  };
  window.setInterval = (cb, ms, ...args) => {
    const every = Math.max(1, Number(ms) || 0);
    const id = timerSeq++;
    timers.set(id, { at: now + every, cb, args, every });
    return id;
  };
  window.clearTimeout = window.clearInterval = (id) => {
    timers.delete(id);
  };
  // Pause every CSS/Web animation as soon as it exists; advance() moves them on by hand.
  const owned = new WeakSet();
  const adopt = () => {
    for (const a of document.getAnimations()) {
      if (owned.has(a)) continue;
      owned.add(a);
      try {
        a.pause();
      } catch {}
    }
  };
  for (const ev of ["transitionrun", "transitionstart", "animationstart"]) document.addEventListener(ev, adopt, true);
  async function runTimers(end) {
    for (let guard = 0; guard < 20000; guard++) {
      let pick = null;
      for (const [id, t] of timers) if (t.at <= end && (!pick || t.at < pick.t.at || (t.at === pick.t.at && id < pick.id))) pick = { id, t };
      if (!pick) return;
      now = Math.max(now, pick.t.at);
      if (pick.t.every) pick.t.at += pick.t.every;
      else timers.delete(pick.id);
      try {
        if (typeof pick.t.cb === "function") pick.t.cb(...pick.t.args);
      } catch (e) {
        console.error(e);
      }
      await Promise.resolve();
      await Promise.resolve();
    }
  }
  window.__vt = {
    get now() {
      return now;
    },
    /** Move time on by `ms`: due timers, CSS animations, then one animation frame; resolves once painted. */
    async advance(ms) {
      const end = now + ms;
      await runTimers(end);
      now = end;
      adopt();
      for (const a of document.getAnimations()) {
        try {
          a.currentTime = (a.currentTime ?? 0) + ms;
        } catch {}
      }
      const q = rafQueue;
      rafQueue = [];
      for (const r of q) {
        try {
          r.cb(now);
        } catch (e) {
          console.error(e);
        }
      }
      await new Promise((res) => realRaf(() => realRaf(res)));
    },
  };
})();
