// Keyboard + mouse-drag input, written by hand (no control add-ons).
export class Input {
  constructor(domElement) {
    this.down = new Set();     // keys currently held (KeyboardEvent.code)
    this.pressed = new Set();  // keys that went down THIS frame (edge-triggered)
    this.dragging = false;
    this.mouseDX = 0;          // accumulated drag delta since last frame
    this.mouseDY = 0;

    addEventListener('keydown', (e) => {
      if (e.repeat) return;    // ignore OS key-repeat so "pressed" is a true edge
      this.down.add(e.code);
      this.pressed.add(e.code);
      if (['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)) e.preventDefault(); // stop page scrolling
    });
    addEventListener('keyup', (e) => this.down.delete(e.code));
    addEventListener('blur', () => this.down.clear()); // avoid stuck keys

    domElement.addEventListener('mousedown', () => (this.dragging = true));
    addEventListener('mouseup', () => (this.dragging = false));
    addEventListener('mousemove', (e) => {
      if (!this.dragging) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });
  }

  isDown(code) { return this.down.has(code); }
  wasPressed(code) { return this.pressed.has(code); }

  /** Call at the END of every frame to clear per-frame state. */
  endFrame() { this.pressed.clear(); this.mouseDX = 0; this.mouseDY = 0; }
}