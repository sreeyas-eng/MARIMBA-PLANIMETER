(function (global) {
  "use strict";

  const MPP = (global.MPP = global.MPP || {});

  const KEY_TO_DIR = {
    ArrowUp: "up",
    KeyW: "up",
    ArrowDown: "down",
    KeyS: "down",
    ArrowLeft: "left",
    KeyA: "left",
    ArrowRight: "right",
    KeyD: "right"
  };

  const DIR_VECTORS = {
    up: { dx: 0, dy: -1 },
    down: { dx: 0, dy: 1 },
    left: { dx: -1, dy: 0 },
    right: { dx: 1, dy: 0 }
  };

  class InputManager {
    constructor(canvas) {
      this.canvas = canvas;
      this.heldDirs = [];
      this.queuedActions = [];
      this.pointer = {
        x: 0,
        y: 0,
        inside: false,
        down: false,
        justPressed: false,
        justDraggedNode: false
      };

      this._onKeyDown = this.handleKeyDown.bind(this);
      this._onKeyUp = this.handleKeyUp.bind(this);
      this._onPointerMove = this.handlePointerMove.bind(this);
      this._onPointerDown = this.handlePointerDown.bind(this);
      this._onPointerUp = this.handlePointerUp.bind(this);
      this._onPointerLeave = this.handlePointerLeave.bind(this);
      this._onBlur = this.handleBlur.bind(this);

      this.attach();
    }

    attach() {
      global.addEventListener("keydown", this._onKeyDown);
      global.addEventListener("keyup", this._onKeyUp);
      global.addEventListener("blur", this._onBlur);

      this.canvas.addEventListener("pointermove", this._onPointerMove);
      this.canvas.addEventListener("pointerdown", this._onPointerDown);
      global.addEventListener("pointerup", this._onPointerUp);
      this.canvas.addEventListener("pointerleave", this._onPointerLeave);
    }

    destroy() {
      global.removeEventListener("keydown", this._onKeyDown);
      global.removeEventListener("keyup", this._onKeyUp);
      global.removeEventListener("blur", this._onBlur);

      this.canvas.removeEventListener("pointermove", this._onPointerMove);
      this.canvas.removeEventListener("pointerdown", this._onPointerDown);
      global.removeEventListener("pointerup", this._onPointerUp);
      this.canvas.removeEventListener("pointerleave", this._onPointerLeave);
    }

    handleBlur() {
      this.heldDirs.length = 0;
      this.pointer.down = false;
    }

    handleKeyDown(event) {
      const code = event.code;
      const dir = KEY_TO_DIR[code];
      if (dir) {
        event.preventDefault();
        if (!this.heldDirs.includes(dir)) {
          this.heldDirs.push(dir);
        }
        // Also push a single tap move so quick taps never feel dropped
        this.queuedActions.push({ type: "dirTap", dir });
        return;
      }

      if (code === "Space" || code === "Enter") {
        event.preventDefault();
        if (!event.repeat) {
          this.queuedActions.push({ type: "confirm" });
        }
      } else if (code === "KeyZ" || code === "Backspace") {
        event.preventDefault();
        if (!event.repeat) {
          this.queuedActions.push({ type: "retract" });
        }
      } else if (code === "KeyP" || code === "Escape") {
        event.preventDefault();
        if (!event.repeat) {
          this.queuedActions.push({ type: "pause" });
        }
      } else if (code === "KeyR") {
        event.preventDefault();
        if (!event.repeat) {
          this.queuedActions.push({ type: "restart" });
        }
      } else if (code === "KeyM") {
        event.preventDefault();
        if (!event.repeat) {
          this.queuedActions.push({ type: "mute" });
        }
      } else if (code === "Tab") {
        event.preventDefault();
        if (!event.repeat) {
          this.queuedActions.push({ type: "cycleNode", dir: event.shiftKey ? -1 : 1 });
        }
      } else if (
        code === "Digit1" ||
        code === "Digit2" ||
        code === "Digit3" ||
        code === "Digit4" ||
        code === "Digit5"
      ) {
        if (!event.repeat) {
          this.queuedActions.push({ type: "selectNode", index: Number(code.slice(5)) - 1 });
        }
      }
    }

    handleKeyUp(event) {
      const dir = KEY_TO_DIR[event.code];
      if (dir) {
        const idx = this.heldDirs.indexOf(dir);
        if (idx !== -1) {
          this.heldDirs.splice(idx, 1);
        }
      }
    }

    updatePointerPos(event) {
      const rect = this.canvas.getBoundingClientRect();
      this.pointer.x = event.clientX - rect.left;
      this.pointer.y = event.clientY - rect.top;
      this.pointer.inside =
        this.pointer.x >= 0 &&
        this.pointer.y >= 0 &&
        this.pointer.x <= rect.width &&
        this.pointer.y <= rect.height;
    }

    handlePointerMove(event) {
      this.updatePointerPos(event);
      if (this.pointer.down && this.pointer.inside) {
        this.queuedActions.push({
          type: "pointerDrag",
          x: this.pointer.x,
          y: this.pointer.y
        });
      }
    }

    handlePointerDown(event) {
      if (event.button !== 0 && event.pointerType === "mouse") {
        return;
      }
      this.canvas.focus({ preventScroll: true });
      this.updatePointerPos(event);
      this.pointer.down = true;
      this.pointer.justPressed = true;
      this.queuedActions.push({
        type: "pointerClick",
        x: this.pointer.x,
        y: this.pointer.y
      });
    }

    handlePointerUp() {
      this.pointer.down = false;
    }

    handlePointerLeave() {
      this.pointer.inside = false;
    }

    getActiveDirection() {
      if (this.heldDirs.length === 0) {
        return null;
      }
      const dirName = this.heldDirs[this.heldDirs.length - 1];
      return { name: dirName, ...DIR_VECTORS[dirName] };
    }

    consumeActions() {
      if (this.queuedActions.length === 0) {
        return [];
      }
      const copy = this.queuedActions.slice();
      this.queuedActions.length = 0;
      return copy;
    }
  }

  MPP.InputManager = InputManager;
  MPP.DIR_VECTORS = DIR_VECTORS;
})(window);
