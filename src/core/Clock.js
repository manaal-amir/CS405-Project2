// Game clock. PAUSE = the game receives dt = 0; the render loop keeps running.
export class Clock {
  constructor() {
    this._last = performance.now();
    this.paused = false;   // when true, tick() returns 0 for game updates
    this.elapsed = 0;      // game time in seconds (frozen while paused)
    this.realDt = 0;       // real frame time, NOT zeroed by pause (used by the God-mode camera)
  }

  /** Call once per rendered frame. Returns the dt to use for GAME updates. */
  tick() {
    const now = performance.now();
    let dt = (now - this._last) / 1000;
    this._last = now;
    // Clamp: after a tab switch dt could be seconds long and teleport objects.
    // Changing 0.05 only affects behaviour below 20 fps.
    dt = Math.min(dt, 0.05);
    this.realDt = dt;
    if (this.paused) return 0;
    this.elapsed += dt;
    return dt;
  }

  reset() { this.elapsed = 0; this._last = performance.now(); }
}