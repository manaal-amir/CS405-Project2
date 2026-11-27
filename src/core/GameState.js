// Finite state machine for G8. Transitions are listed explicitly so the
// allowed moves are easy to read and explain.
export const State = Object.freeze({
  START: 'start',
  PLAYING: 'playing',
  PAUSED: 'paused',
  GOD: 'god',
  GAME_OVER: 'gameover',
  WIN: 'win',
});

export class GameState {
  constructor(onChange) {
    this.current = State.START;
    this.onChange = onChange;   // callback(newState, oldState)
  }

  is(s) { return this.current === s; }

  set(next) {
    if (next === this.current) return;
    const prev = this.current;
    this.current = next;
    this.onChange?.(next, prev);
  }

  // Key-driven transitions (called by the runner with edge-triggered keys).
  startPressed() { if (this.is(State.START)) this.set(State.PLAYING); }
  togglePause() {
    if (this.is(State.PLAYING)) this.set(State.PAUSED);
    else if (this.is(State.PAUSED)) this.set(State.PLAYING);
  }
  // PLAYING -> GOD on the first G press. GOD -> PLAYING is called by the runner only AFTER the
  // camera has flown back along its Bezier curve (so a second G press does not resume at once).
  toggleGod() {
    if (this.is(State.PLAYING)) this.set(State.GOD);
    else if (this.is(State.GOD)) this.set(State.PLAYING);
  }
  // Win / game over are triggered by game logic (Phase B).
  restart() { this.set(State.PLAYING); }
}