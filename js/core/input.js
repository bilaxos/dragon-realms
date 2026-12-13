// Keyboard + mouse (pointer lock) + touch input.

const BLOCK = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab']);

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.justPressed = new Set();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.mouseButtons = new Set();
    this.mouseJust = new Set();
    this.locked = false;
    this.enabled = false;
    this.touch = { active: false, x: 0, y: 0, fire: false, ability: false, boost: false, up: false, down: false };
    this.touchJust = new Set();
    this.lastMouseMove = 0;

    addEventListener('keydown', (e) => {
      if (BLOCK.has(e.code) && this.enabled) e.preventDefault();
      if (!this.keys.has(e.code)) this.justPressed.add(e.code);
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.mouseButtons.clear(); });
    addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
      this.lastMouseMove = performance.now();
    });
    canvas.addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      if (!this.locked && !this.isTouch) this.requestLock();
      this.mouseButtons.add(e.button);
      this.mouseJust.add(e.button);
    });
    addEventListener('mouseup', (e) => this.mouseButtons.delete(e.button));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      this.onLockChange?.(this.locked);
    });
    this.isTouch = matchMedia('(pointer: coarse)').matches;
  }

  requestLock() {
    if (this.isTouch) return;
    try {
      const p = this.canvas.requestPointerLock({ unadjustedMovement: false });
      if (p && p.catch) p.catch(() => {});
    } catch { /* ignore */ }
  }

  exitLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  down(...codes) {
    return codes.some((c) => this.keys.has(c));
  }

  pressed(...codes) {
    return codes.some((c) => this.justPressed.has(c));
  }

  mouseDown(b) {
    return this.mouseButtons.has(b);
  }

  mousePressed(b) {
    return this.mouseJust.has(b);
  }

  consumeMouse() {
    const d = [this.mouseDX, this.mouseDY];
    this.mouseDX = 0;
    this.mouseDY = 0;
    return d;
  }

  /** Call at the end of each frame. */
  endFrame() {
    this.justPressed.clear();
    this.mouseJust.clear();
    this.touchJust.clear();
  }

  /** Hook up on-screen touch controls (joystick + buttons). */
  bindTouch(root) {
    const stick = root.querySelector('.touch-stick');
    const knob = root.querySelector('.touch-knob');
    let id = null, cx = 0, cy = 0;
    const R = 60;
    stick.addEventListener('touchstart', (e) => {
      const t = e.changedTouches[0];
      id = t.identifier;
      const r = stick.getBoundingClientRect();
      cx = r.left + r.width / 2;
      cy = r.top + r.height / 2;
      this.touch.active = true;
      if (e.cancelable) e.preventDefault();
    }, { passive: false });
    const move = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier !== id) continue;
        let dx = t.clientX - cx, dy = t.clientY - cy;
        const l = Math.hypot(dx, dy);
        if (l > R) { dx *= R / l; dy *= R / l; }
        this.touch.x = dx / R;
        this.touch.y = dy / R;
        knob.style.transform = `translate(${dx}px, ${dy}px)`;
      }
      if (e.cancelable) e.preventDefault();
    };
    const end = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier !== id) continue;
        id = null;
        this.touch.x = this.touch.y = 0;
        this.touch.active = false;
        knob.style.transform = '';
      }
    };
    stick.addEventListener('touchmove', move, { passive: false });
    stick.addEventListener('touchend', end);
    stick.addEventListener('touchcancel', end);
    for (const btn of root.querySelectorAll('[data-touch]')) {
      const k = btn.dataset.touch;
      btn.addEventListener('touchstart', (e) => { this.touch[k] = true; this.touchJust.add(k); btn.classList.add('on'); if (e.cancelable) e.preventDefault(); }, { passive: false });
      const off = () => { this.touch[k] = false; btn.classList.remove('on'); };
      btn.addEventListener('touchend', off);
      btn.addEventListener('touchcancel', off);
    }
  }
}
