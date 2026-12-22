// 输入层：把键鼠事件翻译成引擎无关的 cmd 意图，游戏核心只认 cmd。

export function createInput(canvas, handlers = {}) {
  const keys = new Set();
  const state = {
    locked: false,
    dragging: false,
    lookX: 0,
    lookY: 0,
    fire: false,
    pendingSwitch: null,
    enabled: false,
  };

  const isTextField = (target) =>
    target instanceof HTMLElement &&
    (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

  function onKeyDown(event) {
    if (isTextField(event.target)) return;
    const code = event.code;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft'].includes(code)) {
      event.preventDefault();
    }
    if (event.repeat) return;
    keys.add(code);

    if (code === 'Digit1') state.pendingSwitch = 'pistol';
    if (code === 'Digit2') state.pendingSwitch = 'shotgun';
    if (code === 'KeyR') handlers.onRestart?.();
    if (code === 'KeyM') handlers.onMute?.();
    if (code === 'Escape') handlers.onEscape?.();
  }

  function onKeyUp(event) {
    keys.delete(event.code);
  }

  function onMouseDown(event) {
    if (event.button !== 0) return;
    state.dragging = true;
    if (state.enabled) state.fire = true;
  }

  function onMouseUp() {
    state.dragging = false;
    state.fire = false;
  }

  function onMouseMove(event) {
    if (!state.enabled) return;
    if (state.locked) {
      state.lookX += event.movementX;
      state.lookY += event.movementY;
    } else if (state.dragging) {
      // 指针锁定不可用时（例如 iframe 限制）退化为拖拽转向
      state.lookX += event.movementX;
      state.lookY += event.movementY;
    }
  }

  function onPointerLockChange() {
    state.locked = document.pointerLockElement === canvas;
    if (!state.locked) state.fire = false;
    handlers.onLockChange?.(state.locked);
  }

  function onBlur() {
    keys.clear();
    state.fire = false;
    state.dragging = false;
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('blur', onBlur);
  document.addEventListener('pointerlockchange', onPointerLockChange);
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  function axis() {
    let forward = 0;
    let strafe = 0;
    if (keys.has('KeyW')) forward += 1;
    if (keys.has('KeyS')) forward -= 1;
    if (keys.has('KeyD')) strafe += 1;
    if (keys.has('KeyA')) strafe -= 1;
    return {
      forward,
      strafe,
      sprint: keys.has('ShiftLeft'),
    };
  }

  return {
    state,

    setEnabled(enabled) {
      state.enabled = enabled;
      if (!enabled) {
        keys.clear();
        state.fire = false;
        state.lookX = 0;
        state.lookY = 0;
        state.pendingSwitch = null;
      }
    },

    // 每帧取一次意图；turn 由鼠标增量与灵敏度换算
    consume(settings) {
      const { forward, strafe, sprint } = axis();
      const sensitivity = settings?.sensitivity ?? 1;
      const invert = settings?.invertY ? -1 : 1;
      const cmd = {
        forward,
        strafe,
        sprint,
        turn: this.state.lookX * 0.0022 * sensitivity * invert,
        fire: this.state.fire,
        switchTo: this.state.pendingSwitch,
      };
      this.state.lookX = 0;
      this.state.lookY = 0;
      this.state.pendingSwitch = null;
      return cmd;
    },

    requestLock() {
      try {
        const result = canvas.requestPointerLock();
        if (result && typeof result.catch === 'function') result.catch(() => {});
      } catch {
        /* 某些环境不支持指针锁定，自动退化为拖拽瞄准 */
      }
    },

    exitLock() {
      if (document.pointerLockElement === canvas) document.exitPointerLock();
    },

    dispose() {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
    },
  };
}
