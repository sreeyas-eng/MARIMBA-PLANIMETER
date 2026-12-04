(function (global) {
  "use strict";

  const MPP = (global.MPP = global.MPP || {});

  function bootstrap() {
    const canvas = global.document.getElementById("game-canvas");
    if (!canvas) {
      return;
    }

    const audio = new MPP.AudioEngine();
    const input = new MPP.InputManager(canvas);
    const renderer = new MPP.Renderer(canvas);
    const game = new MPP.Game(renderer, input, audio);

    // Expose controller reference cleanly for diagnostics and debugging
    MPP.app = { canvas, audio, input, renderer, game };

    const handleResize = () => {
      const level = game.state.level;
      renderer.resize(level ? level.cols : 16, level ? level.rows : 10);
      game.render();
    };

    global.addEventListener("resize", handleResize);
    if (typeof global.ResizeObserver === "function" && canvas.parentElement) {
      const observer = new global.ResizeObserver(handleResize);
      observer.observe(canvas.parentElement);
    }

    handleResize();

    let lastTimestamp = 0;
    let rafId = 0;

    function frame(timestamp) {
      if (lastTimestamp === 0) {
        lastTimestamp = timestamp;
      }
      // Clamp delta time to avoid huge jumps after tab switching
      const dt = Math.min(0.05, Math.max(0.001, (timestamp - lastTimestamp) / 1000));
      lastTimestamp = timestamp;

      game.update(dt);
      game.render();

      rafId = global.requestAnimationFrame(frame);
    }

    rafId = global.requestAnimationFrame(frame);
    MPP.app.stop = () => global.cancelAnimationFrame(rafId);
  }

  if (global.document.readyState === "loading") {
    global.document.addEventListener("DOMContentLoaded", bootstrap);
  } else {
    bootstrap();
  }
})(window);
