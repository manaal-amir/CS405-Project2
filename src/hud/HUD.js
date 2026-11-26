// HUD (G7): lives, score, distance to planet. Plain DOM overlay styled like race telemetry.
// It is shown in EVERY state (start, paused, god mode, game over, win), i.e. always visible.
const CSS = `
.hud{position:fixed;inset:0;pointer-events:none;font-family:'Courier New',monospace;color:#fff}
.hud .panel{position:absolute;top:14px;padding:6px 14px;background:rgba(0,0,0,.55);
  border-left:4px solid #e10600;min-width:120px}
.hud .label{font-size:11px;letter-spacing:2px;color:#e10600}
.hud .value{font-size:26px;font-weight:bold}
.hud .pips span{display:inline-block;width:18px;height:18px;margin-right:6px;border-radius:50%;
  border:2px solid #e10600;box-sizing:border-box}
.hud .pips span.on{background:#e10600;box-shadow:0 0 8px #e10600}
`;

export class HUD {
  constructor(maxLives) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    this.root = document.createElement('div');
    this.root.className = 'hud';
    this.root.innerHTML = `
      <div class="panel" style="left:14px"><div class="label">LIVES</div>
        <div class="pips" id="hud-lives"></div></div>
      <div class="panel" style="left:50%;transform:translateX(-50%);text-align:center">
        <div class="label">DIST TO ISTANBUL PARK</div><div class="value" id="hud-dist">0 m</div></div>
      <div class="panel" style="right:14px;text-align:right"><div class="label">SCORE</div>
        <div class="value" id="hud-score">0</div></div>
      <div class="panel" style="left:14px;top:auto;bottom:34px"><div class="label">SPEED</div>
        <div class="value" id="hud-speed">0 km/h</div></div>`;
    document.body.appendChild(this.root);

    this.livesEl = this.root.querySelector('#hud-lives');
    this.distEl = this.root.querySelector('#hud-dist');
    this.scoreEl = this.root.querySelector('#hud-score');
    this.speedEl = this.root.querySelector('#hud-speed');
    this.pips = [];
    for (let i = 0; i < maxLives; i++) {
      const s = document.createElement('span');
      this.livesEl.appendChild(s);
      this.pips.push(s);
    }
  }

  update(lives, score, distance, speed) {
    this.pips.forEach((p, i) => p.classList.toggle('on', i < lives));
    this.scoreEl.textContent = score;
    this.distEl.textContent = `${Math.max(0, distance).toFixed(0)} m`;
    // Cosmetic unit only: 1 world unit/s is shown as 10 km/h so the number "feels" like racing.
    this.speedEl.textContent = `${(speed * 10).toFixed(0)} km/h`;
  }
}