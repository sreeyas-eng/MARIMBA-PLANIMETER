(function (global) {
  "use strict";

  const MPP = (global.MPP = global.MPP || {});

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.width = 960;
      this.height = 640;
      this.dpr = 1;

      this.layout = {
        hudHeight: 74,
        footerHeight: 34,
        paddingX: 24,
        paddingY: 16,
        cellSize: 40,
        gridX: 40,
        gridY: 90,
        gridW: 640,
        gridH: 400,
        cols: 16,
        rows: 10
      };

      // Interactive UI hitboxes populated during drawHUD / drawOverlay
      this.hitButtons = [];
    }

    resize(cols, rows) {
      const parent = this.canvas.parentElement;
      const rect = parent
        ? parent.getBoundingClientRect()
        : this.canvas.getBoundingClientRect();

      const cssW = Math.max(320, Math.floor(rect.width || 960));
      const cssH = Math.max(300, Math.floor(rect.height || 640));
      const dpr = Math.min(global.devicePixelRatio || 1, 2);

      this.width = cssW;
      this.height = cssH;
      this.dpr = dpr;

      this.canvas.width = Math.round(cssW * dpr);
      this.canvas.height = Math.round(cssH * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      this.computeLayout(cols || this.layout.cols, rows || this.layout.rows);
    }

    computeLayout(cols, rows) {
      this.layout.cols = cols;
      this.layout.rows = rows;

      const compact = this.width < 680 || this.height < 480;
      const hudHeight = compact ? 64 : 76;
      const footerHeight = compact ? 28 : 34;
      const padX = compact ? 14 : 28;
      const padY = compact ? 10 : 36;

      const availW = Math.max(120, this.width - padX * 2);
      const availH = Math.max(120, this.height - hudHeight - footerHeight - padY * 2);

      const rawCell = Math.floor(Math.min(availW / cols, availH / rows));
      const cellSize = Math.max(14, Math.min(58, rawCell));

      const gridW = cellSize * cols;
      const gridH = cellSize * rows;
      const gridX = Math.floor((this.width - gridW) * 0.5);
      const gridY = Math.floor(hudHeight + (this.height - hudHeight - footerHeight - gridH) * 0.5);

      this.layout = {
        hudHeight,
        footerHeight,
        paddingX: padX,
        paddingY: padY,
        cellSize,
        gridX,
        gridY,
        gridW,
        gridH,
        cols,
        rows
      };
    }

    gridToScreen(nx, ny) {
      return {
        x: this.layout.gridX + nx * this.layout.cellSize,
        y: this.layout.gridY + ny * this.layout.cellSize
      };
    }

    screenToGridNode(px, py) {
      const { gridX, gridY, gridW, gridH, cellSize, cols, rows } = this.layout;
      const margin = cellSize * 0.75;
      if (
        px < gridX - margin ||
        px > gridX + gridW + margin ||
        py < gridY - margin ||
        py > gridY + gridH + margin
      ) {
        return null;
      }
      const nx = Math.max(0, Math.min(cols, Math.round((px - gridX) / cellSize)));
      const ny = Math.max(0, Math.min(rows, Math.round((py - gridY) / cellSize)));
      return { x: nx, y: ny };
    }

    findHitButton(px, py) {
      for (let i = this.hitButtons.length - 1; i >= 0; i--) {
        const b = this.hitButtons[i];
        if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) {
          return b;
        }
      }
      return null;
    }

    /**
     * Draw main frame in clean layered order.
     */
    render(state) {
      const ctx = this.ctx;
      this.hitButtons = [];

      ctx.save();
      if (state.shakeTime > 0) {
        const mag = state.shakeIntensity * (state.shakeTime / 0.28);
        const sx = (Math.random() - 0.5) * 2 * mag;
        const sy = (Math.random() - 0.5) * 2 * mag;
        ctx.translate(sx, sy);
      }

      this.drawAmphitheaterBackdrop(state);
      this.drawStageFrame(state);
      this.drawGrid(state);
      this.drawTideCurrents(state);
      this.drawCapturedPerimeter(state);
      this.drawPreviewPath(state);
      this.drawPlanimeterNetwork(state);
      this.drawActiveTrace(state);
      this.drawInvalidTrace(state);
      this.drawHazards(state);
      this.drawMalletPlayer(state);
      this.drawParticles(state);
      this.drawFloatingTexts(state);
      this.drawLevel1Hints(state);
      ctx.restore();

      this.drawHUD(state);
      this.drawFooter(state);

      if (state.phase !== "PLAYING") {
        this.drawOverlay(state);
      }
    }

    /**
     * Visualize active Flood / Ebb tide currents across playable cells with clear directional arrows.
     */
    drawTideCurrents(state) {
      const tide = state.tide;
      if (!tide || !tide.enabled) {
        return;
      }

      const ctx = this.ctx;
      const { grid, cols, rows } = state.level;
      const { gridX, gridY, cellSize } = this.layout;
      const CT = MPP.Levels.CELL_TYPE;
      const isFlood = tide.phase === "FLOOD";
      const baseColor = isFlood ? "56, 189, 248" : "192, 132, 252";
      const warnBoost = tide.warning ? 0.14 * Math.abs(Math.sin(state.elapsed * 8)) : 0;
      const flashBoost = tide.reversalFlash > 0 ? tide.reversalFlash * 0.25 : 0;
      const dir = tide.dx || 1;
      const flowShift = ((state.elapsed * 1.35 * dir) % 1 + 1) % 1;

      ctx.save();
      for (let cy = 0; cy < rows; cy++) {
        for (let cx = 0; cx < cols; cx++) {
          if (grid[cy][cx] !== CT.PLAYABLE) {
            continue;
          }
          const x = gridX + cx * cellSize;
          const y = gridY + cy * cellSize;

          // Subtle tidal tint wash
          ctx.fillStyle = `rgba(${baseColor}, ${0.06 + warnBoost + flashBoost})`;
          ctx.fillRect(x, y, cellSize, cellSize);

          // Flowing directional wave chevron every other cell for clarity without clutter
          if ((cx + cy) % 2 === 0) {
            const centerX = x + cellSize * (0.25 + 0.5 * flowShift);
            const centerY = y + cellSize * 0.5;
            const arrowSize = Math.max(3.5, cellSize * 0.14);

            ctx.strokeStyle = `rgba(${baseColor}, ${0.42 + warnBoost * 1.5})`;
            ctx.lineWidth = 1.6;
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            ctx.beginPath();
            ctx.moveTo(centerX - arrowSize * dir, centerY - arrowSize * 0.75);
            ctx.lineTo(centerX + arrowSize * 0.5 * dir, centerY);
            ctx.lineTo(centerX - arrowSize * dir, centerY + arrowSize * 0.75);
            ctx.stroke();
          }
        }
      }
      ctx.restore();
    }

    /**
     * Render simple visual guidance on Level 1, Level 3 Multi-Node Network, and Level 4 Off-Beat Dampers.
     */
    drawLevel1Hints(state) {
      if (state.phase !== "PLAYING" || !state.level) {
        return;
      }
      const isL1 = Boolean(state.level.showTutorialHints);
      const isMulti = state.network && state.network.mode === "MULTI_NODE";
      const isRhythm = state.rhythm && state.rhythm.enabled;
      if (!isL1 && !isMulti && !isRhythm) {
        return;
      }
      const ctx = this.ctx;
      const { width, layout } = this;
      const boxW = Math.min(680, width - 32);
      const boxH = 26;
      const boxX = (width - boxW) * 0.5;
      const boxY = Math.max(layout.hudHeight + 4, layout.gridY - boxH - 12);
      const canFitAbove = layout.gridY - layout.hudHeight >= boxH + 14;
      const yPos = canFitAbove ? boxY : layout.gridY + layout.gridH + 12;

      let hintText =
        "GUIDE: Move along the amber border (WASD/Arrows/Click), then step inside to trace a closed loop!";
      let accent = "#fde68a";

      if (isMulti && isRhythm) {
        const net = state.network;
        const evalRes = net.previewEvaluation;
        const st = state.rhythm.hazardStatus;
        hintText = `GRAND STAGE (N${net.activeNodeIndex + 1}/${net.nodeCount} · DAMPERS: ${st}): TAB / 1-${net.nodeCount} to switch • Align links or trace!`;
        accent = st === "ACTIVE" ? "#fb7185" : st === "WARNING" ? "#fbbf24" : "#67e8f9";
        if (net.traceState === "INVALID") {
          hintText = `INVALID: ${net.invalidMessage}`;
          accent = "#fca5a5";
        } else if (evalRes && evalRes.valid) {
          if (evalRes.area > state.remainingCells) {
            hintText = `NETWORK ENCLOSES ${evalRes.area} CELLS (> ${state.remainingCells} remaining) — Shrink before sealing!`;
            accent = "#fbbf24";
          } else {
            hintText = `NETWORK POLYGON READY (+${evalRes.area} cells) — Press SPACE to capture! (Dampers: ${st})`;
            accent = "#34d399";
          }
        }
      } else if (isRhythm) {
        const st = state.rhythm.hazardStatus;
        if (state.player.recoveryTimer > 0) {
          hintText = "RECOVERING FROM HAZARD — Wait a moment, then resume from the safe boundary!";
          accent = "#fca5a5";
        } else if (st === "ACTIVE") {
          hintText = "DAMPERS ACTIVE (Off-Beat)! Crimson zones are blocked — trace around or wait for release.";
          accent = "#fb7185";
        } else if (st === "WARNING") {
          hintText = "WARNING: Dampers arm on the upcoming off-beat! Clear purple damper lanes now!";
          accent = "#fbbf24";
        } else {
          hintText = "DAMPERS OPEN — Carve through lanes or capture damper tiles to disarm them permanently!";
          accent = "#c4b5fd";
        }
      } else if (isMulti) {
        const net = state.network;
        const evalRes = net.previewEvaluation;
        hintText = `MULTI-NODE (Controlling N${net.activeNodeIndex + 1}): TAB / 1-${net.nodeCount} or Click node to switch  •  Align links or trace loops!`;
        accent = "#67e8f9";
        if (net.traceState === "INVALID") {
          hintText = `INVALID: ${net.invalidMessage}`;
          accent = "#fca5a5";
        } else if (evalRes && evalRes.valid) {
          if (evalRes.area > state.remainingCells) {
            hintText = `NETWORK ENCLOSES ${evalRes.area} CELLS (> ${state.remainingCells} remaining) — Shrink shape before sealing!`;
            accent = "#fbbf24";
          } else {
            hintText = `NETWORK POLYGON READY (+${evalRes.area} cells) — Press SPACE to capture territory!`;
            accent = "#34d399";
          }
        }
      } else {
        if (state.network && state.network.traceState === "INVALID") {
          hintText = `TIP: ${state.network.invalidMessage} — Stay on orthogonal grid edges & avoid overshooting ${state.level.targetCells} cells.`;
          accent = "#fca5a5";
        } else if (state.activeTrace.length > 0) {
          hintText =
            "GUIDE: Return to your starting anchor or any amber border node to close the loop (Z retracts).";
          accent = "#67e8f9";
        } else if (state.capturedCount > 0) {
          hintText = `NICE CAPTURE! Enclose ${state.remainingCells} more cell${state.remainingCells === 1 ? "" : "s"} to complete Level 1.`;
          accent = "#34d399";
        }
      }

      ctx.save();
      ctx.fillStyle = "rgba(15, 23, 42, 0.86)";
      this.roundRect(ctx, boxX, yPos, boxW, boxH, 8);
      ctx.fill();
      ctx.strokeStyle = "rgba(51, 65, 85, 0.85)";
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = accent;
      ctx.font = `600 ${width < 680 ? 10 : 11.5}px Inter, Segoe UI, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(hintText, width * 0.5, yPos + boxH * 0.5 + 0.5);
      ctx.restore();
    }

    drawAmphitheaterBackdrop(state) {
      const ctx = this.ctx;
      const { width, height, layout } = this;

      const grad = ctx.createRadialGradient(
        width * 0.5,
        layout.gridY + layout.gridH * 0.45,
        20,
        width * 0.5,
        height * 0.55,
        Math.max(width, height) * 0.78
      );
      grad.addColorStop(0, "#192132");
      grad.addColorStop(0.55, "#111622");
      grad.addColorStop(1, "#090c12");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      // Concentric amphitheater acoustic tiers radiating around the stage
      const cx = layout.gridX + layout.gridW * 0.5;
      const cy = layout.gridY + layout.gridH * 0.5;
      const baseR = Math.max(layout.gridW, layout.gridH) * 0.48;
      const beatPulse = Math.max(0, 1 - state.beatProgress * 2.2) * 0.035;

      ctx.save();
      for (let i = 1; i <= 5; i++) {
        const r = baseR + i * 42;
        ctx.beginPath();
        ctx.arc(cx, cy, r, Math.PI * 0.88, Math.PI * 2.12);
        ctx.strokeStyle =
          i % 2 === 0
            ? `rgba(34, 211, 238, ${0.05 + beatPulse})`
            : `rgba(245, 176, 65, ${0.045 + beatPulse})`;
        ctx.lineWidth = i === 1 ? 2 : 1;
        ctx.stroke();
      }
      ctx.restore();
    }

    drawStageFrame(state) {
      const ctx = this.ctx;
      const { gridX, gridY, gridW, gridH } = this.layout;
      const pad = 10;

      ctx.save();
      ctx.fillStyle = "#0d121c";
      this.roundRect(ctx, gridX - pad, gridY - pad, gridW + pad * 2, gridH + pad * 2, 12);
      ctx.fill();

      const borderAlpha = state.exactFlashTimer > 0 ? 0.85 : 0.42;
      ctx.strokeStyle =
        state.exactFlashTimer > 0
          ? `rgba(245, 176, 65, ${borderAlpha})`
          : `rgba(100, 116, 139, ${borderAlpha})`;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    /**
     * Reusable primitive: Draw a single grid cell with clear visual distinction
     * between playable marimba bars, captured brass territory, dampers, and non-playable stone.
     */
    drawGridCell(cx, cy, cellType, state) {
      const ctx = this.ctx;
      const { gridX, gridY, cellSize } = this.layout;
      const CT = MPP.Levels.CELL_TYPE;
      const x = gridX + cx * cellSize;
      const y = gridY + cy * cellSize;
      const inset = Math.max(1, Math.floor(cellSize * 0.045));

      if (cellType === CT.VOID) {
        // Non-playable acoustic basalt / stage rim
        ctx.fillStyle = "#121722";
        ctx.fillRect(x, y, cellSize, cellSize);

        ctx.fillStyle = "#19202e";
        ctx.fillRect(x + inset, y + inset, cellSize - inset * 2, cellSize - inset * 2);

        // Subtle recessed diagonal architectural motif
        ctx.strokeStyle = "rgba(148, 163, 184, 0.08)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x + inset + 3, y + cellSize - inset - 3);
        ctx.lineTo(x + cellSize - inset - 3, y + inset + 3);
        ctx.stroke();
        return;
      }

      if (cellType === CT.CAPTURED) {
        // Captured resonant brass territory
        const shimmer = 0.05 * Math.sin(state.elapsed * 3.2 + (cx + cy) * 0.5);
        ctx.fillStyle = `rgba(245, 176, 65, ${0.24 + shimmer})`;
        ctx.fillRect(x, y, cellSize, cellSize);

        ctx.fillStyle = "rgba(251, 191, 36, 0.14)";
        ctx.fillRect(x + inset, y + inset, cellSize - inset * 2, cellSize - inset * 2);

        ctx.strokeStyle = "rgba(245, 176, 65, 0.45)";
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, cellSize - 1, cellSize - 1);

        // Harmonic center pip
        ctx.fillStyle = "rgba(253, 230, 138, 0.65)";
        ctx.beginPath();
        ctx.arc(x + cellSize * 0.5, y + cellSize * 0.5, Math.max(1.5, cellSize * 0.065), 0, Math.PI * 2);
        ctx.fill();
        return;
      }

      if (cellType === CT.DAMPER) {
        const locked = state.dampersActive;
        const warning = state.damperWarning;
        const pulse = 0.5 + 0.5 * Math.sin(state.elapsed * (locked ? 10 : 12));

        ctx.fillStyle = locked ? "#331222" : warning ? "#2b1b35" : "#1f2738";
        ctx.fillRect(x, y, cellSize, cellSize);

        ctx.fillStyle = locked
          ? `rgba(225, 29, 72, ${0.32 + pulse * 0.22})`
          : warning
          ? `rgba(245, 158, 11, ${0.18 + pulse * 0.22})`
          : "rgba(168, 85, 247, 0.14)";
        ctx.fillRect(x + inset, y + inset, cellSize - inset * 2, cellSize - inset * 2);

        ctx.strokeStyle = locked
          ? "#fb7185"
          : warning
          ? "#fbbf24"
          : "rgba(192, 132, 252, 0.55)";
        ctx.lineWidth = locked ? 2.2 : warning ? 1.8 : 1;
        ctx.strokeRect(x + inset + 0.5, y + inset + 0.5, cellSize - inset * 2 - 1, cellSize - inset * 2 - 1);

        // Damper acoustic symbol
        ctx.strokeStyle = locked
          ? "rgba(255, 228, 230, 0.9)"
          : warning
          ? "rgba(253, 230, 138, 0.85)"
          : "rgba(216, 180, 254, 0.55)";
        ctx.lineWidth = locked ? 1.8 : 1.4;
        const pad = cellSize * 0.28;
        ctx.beginPath();
        if (locked) {
          ctx.moveTo(x + pad, y + pad);
          ctx.lineTo(x + cellSize - pad, y + cellSize - pad);
          ctx.moveTo(x + cellSize - pad, y + pad);
          ctx.lineTo(x + pad, y + cellSize - pad);
        } else if (warning) {
          ctx.arc(x + cellSize * 0.5, y + cellSize * 0.5, cellSize * (0.16 + pulse * 0.08), 0, Math.PI * 2);
        } else {
          ctx.arc(x + cellSize * 0.5, y + cellSize * 0.5, cellSize * 0.16, 0, Math.PI * 2);
        }
        ctx.stroke();
        return;
      }

      // CELL_PLAYABLE: Warm rosewood marimba resonator bar
      const checker = (cx + cy) % 2 === 0;
      const colShade = (cx / Math.max(1, state.level.cols)) * 8;
      ctx.fillStyle = checker
        ? `rgb(${33 + colShade}, 41, 57)`
        : `rgb(${38 + colShade}, 47, 65)`;
      ctx.fillRect(x, y, cellSize, cellSize);

      // Inner bar highlight
      ctx.fillStyle = "rgba(255, 255, 255, 0.025)";
      ctx.fillRect(x + inset, y + inset, cellSize - inset * 2, Math.max(2, cellSize * 0.18));

      // Grid line
      ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, cellSize - 1, cellSize - 1);

      // Subtle marimba resonator dot
      ctx.fillStyle = "rgba(148, 163, 184, 0.18)";
      ctx.beginPath();
      ctx.arc(x + cellSize * 0.5, y + cellSize * 0.5, Math.max(1.2, cellSize * 0.048), 0, Math.PI * 2);
      ctx.fill();
    }

    drawGrid(state) {
      const { grid, cols, rows } = state.level;
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          this.drawGridCell(x, y, grid[y][x], state);
        }
      }

      // Subtle grid intersection anchor dots
      const ctx = this.ctx;
      const { cellSize } = this.layout;
      const dotR = Math.max(1.1, cellSize * 0.045);
      ctx.fillStyle = "rgba(148, 163, 184, 0.22)";
      for (let ny = 0; ny <= rows; ny++) {
        for (let nx = 0; nx <= cols; nx++) {
          if (MPP.Collision.isSafeBoundaryNode(grid, nx, ny, state.dampersActive)) {
            const p = this.gridToScreen(nx, ny);
            ctx.beginPath();
            ctx.arc(p.x, p.y, dotR, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }

    /**
     * Reusable primitive: Draw a boundary segment between two grid nodes.
     */
    drawBoundarySegment(x1, y1, x2, y2, options) {
      const ctx = this.ctx;
      const p1 = this.gridToScreen(x1, y1);
      const p2 = this.gridToScreen(x2, y2);
      const opts = options || {};

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.strokeStyle = opts.color || "#22d3ee";
      ctx.lineWidth = opts.width || 3;
      ctx.lineCap = "round";
      if (opts.dash) {
        ctx.setLineDash(opts.dash);
      }
      if (opts.glow) {
        ctx.shadowColor = opts.glow;
        ctx.shadowBlur = opts.glowBlur || 10;
      }
      ctx.stroke();
      ctx.restore();
    }

    /**
     * Reusable primitive: Draw a planimeter node at grid intersection (nx, ny).
     */
    drawPlanimeterNode(nx, ny, variant, pulsePhase) {
      const ctx = this.ctx;
      const p = this.gridToScreen(nx, ny);
      const rBase = Math.max(3, this.layout.cellSize * 0.11);

      ctx.save();
      if (variant === "trace") {
        const pulse = 1 + 0.15 * Math.sin((pulsePhase || 0) * 6);
        ctx.fillStyle = "#0e7490";
        ctx.beginPath();
        ctx.arc(p.x, p.y, rBase * 1.35 * pulse, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#67e8f9";
        ctx.beginPath();
        ctx.arc(p.x, p.y, rBase * 0.72, 0, Math.PI * 2);
        ctx.fill();
      } else if (variant === "anchor") {
        ctx.fillStyle = "#f5b041";
        ctx.strokeStyle = "#fef3c7";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rBase * 1.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (variant === "hover") {
        ctx.strokeStyle = "rgba(34, 211, 238, 0.85)";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rBase * 1.7, 0, Math.PI * 2);
        ctx.stroke();
      } else if (variant === "hoverInvalid") {
        ctx.strokeStyle = "rgba(239, 68, 68, 0.85)";
        ctx.lineWidth = 1.8;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.arc(p.x, p.y, rBase * 1.7, 0, Math.PI * 2);
        ctx.stroke();
      } else if (variant === "invalid") {
        const pulse = 1 + 0.18 * Math.sin((pulsePhase || 0) * 14);
        ctx.fillStyle = "rgba(239, 68, 68, 0.25)";
        ctx.strokeStyle = "#ef4444";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rBase * 1.6 * pulse, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    drawCapturedPerimeter(state) {
      const { grid, cols, rows } = state.level;
      const CT = MPP.Levels.CELL_TYPE;

      // Draw crisp border edges between playable and void/captured regions
      for (let ny = 0; ny <= rows; ny++) {
        for (let nx = 0; nx < cols; nx++) {
          const top = MPP.Collision.getCellType(grid, nx, ny - 1);
          const bot = MPP.Collision.getCellType(grid, nx, ny);
          const topCaptured = top === CT.CAPTURED;
          const botCaptured = bot === CT.CAPTURED;
          const topVoid = top === CT.VOID;
          const botVoid = bot === CT.VOID;

          if (topCaptured !== botCaptured) {
            this.drawBoundarySegment(nx, ny, nx + 1, ny, {
              color: "#f5b041",
              width: 2.5,
              glow: "rgba(245, 176, 65, 0.45)",
              glowBlur: 6
            });
          } else if (topVoid !== botVoid && !topCaptured && !botCaptured) {
            this.drawBoundarySegment(nx, ny, nx + 1, ny, {
              color: "#475569",
              width: 2
            });
          }
        }
      }

      for (let ny = 0; ny < rows; ny++) {
        for (let nx = 0; nx <= cols; nx++) {
          const left = MPP.Collision.getCellType(grid, nx - 1, ny);
          const right = MPP.Collision.getCellType(grid, nx, ny);
          const leftCaptured = left === CT.CAPTURED;
          const rightCaptured = right === CT.CAPTURED;
          const leftVoid = left === CT.VOID;
          const rightVoid = right === CT.VOID;

          if (leftCaptured !== rightCaptured) {
            this.drawBoundarySegment(nx, ny, nx, ny + 1, {
              color: "#f5b041",
              width: 2.5,
              glow: "rgba(245, 176, 65, 0.45)",
              glowBlur: 6
            });
          } else if (leftVoid !== rightVoid && !leftCaptured && !rightCaptured) {
            this.drawBoundarySegment(nx, ny, nx, ny + 1, {
              color: "#475569",
              width: 2
            });
          }
        }
      }
    }

    drawPreviewPath(state) {
      if (state.phase !== "PLAYING" || !state.hoverNode) {
        return;
      }

      const hoverVariant = state.previewValid ? "hover" : "hoverInvalid";
      this.drawPlanimeterNode(state.hoverNode.x, state.hoverNode.y, hoverVariant, state.elapsed);

      if (state.previewPath && state.previewPath.length > 0) {
        let prev = state.player.gridNode;
        for (const next of state.previewPath) {
          this.drawBoundarySegment(prev.x, prev.y, next.x, next.y, {
            color: "rgba(34, 211, 238, 0.35)",
            width: 2,
            dash: [4, 5]
          });
          prev = next;
        }
      }
    }

    /**
     * Draw the two-node planimeter network (Anchor Node A <-> Mallet Tracer Node B)
     * with distinct visual states for INACTIVE, ACTIVE, and INVALID.
     */
    drawPlanimeterNetwork(state) {
      const net = state.network;
      if (!net) {
        return;
      }

      if (net.mode === "MULTI_NODE") {
        this.drawMultiNodeNetwork(state);
        return;
      }

      const a = net.anchorRenderPos;
      const b = state.player.renderPos;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const hasSpan = dx * dx + dy * dy > 0.002;

      if (net.traceState === "INACTIVE") {
        if (hasSpan) {
          this.drawBoundarySegment(a.x, a.y, b.x, b.y, {
            color: "rgba(245, 176, 65, 0.72)",
            width: 3,
            dash: [6, 4],
            glow: "rgba(245, 176, 65, 0.35)",
            glowBlur: 6
          });
        }
        this.drawPlanimeterNode(a.x, a.y, "anchor", state.elapsed);
      } else if (net.traceState === "ACTIVE") {
        if (hasSpan) {
          // Planimeter geometric arm connecting Anchor A directly to Tracer B
          this.drawBoundarySegment(a.x, a.y, b.x, b.y, {
            color: "rgba(245, 176, 65, 0.36)",
            width: 1.8,
            dash: [5, 6]
          });
        }
        this.drawPlanimeterNode(a.x, a.y, "anchor", state.elapsed);
      } else if (net.traceState === "INVALID") {
        if (hasSpan) {
          this.drawBoundarySegment(a.x, a.y, b.x, b.y, {
            color: "rgba(239, 68, 68, 0.65)",
            width: 2.5,
            dash: [4, 4]
          });
        }
        this.drawPlanimeterNode(a.x, a.y, "invalid", state.elapsed);
      }
    }

    /**
     * Render Level 3's Multi-Node Planimeter Network: preview territory,
     * connection arms, boundary alignment indicators, and numbered nodes N1..Nk.
     */
    drawMultiNodeNetwork(state) {
      const ctx = this.ctx;
      const net = state.network;
      const nodes = net.nodes;
      const { gridX, gridY, cellSize } = this.layout;
      const isInvalid = net.traceState === "INVALID";
      const isReady = net.previewEvaluation && net.previewEvaluation.valid;

      // 1. Preview highlight on valid enclosed network polygon
      if (isReady && state.phase === "PLAYING") {
        const overshoot = net.previewEvaluation.area > state.remainingCells;
        const pulse = 0.14 + 0.06 * Math.sin(state.elapsed * 5);
        ctx.save();
        ctx.fillStyle = overshoot
          ? `rgba(239, 68, 68, ${pulse + 0.06})`
          : `rgba(34, 211, 238, ${pulse})`;
        for (const c of net.previewEvaluation.cells) {
          ctx.fillRect(
            gridX + c.x * cellSize + 1,
            gridY + c.y * cellSize + 1,
            cellSize - 2,
            cellSize - 2
          );
        }
        ctx.restore();
      }

      // 2. Draw all connected edges between network nodes
      for (const [uIdx, vIdx] of net.connections) {
        const u = nodes[uIdx];
        const v = nodes[vIdx];
        if (!u || !v) continue;

        const isOrthogonal = MPP.Collision.isOrthogonalSegmentTraversable(
          state.level.grid,
          { x: u.x, y: u.y },
          { x: v.x, y: v.y },
          state.dampersActive
        );

        if (isInvalid) {
          this.drawBoundarySegment(u.renderX, u.renderY, v.renderX, v.renderY, {
            color: "rgba(239, 68, 68, 0.78)",
            width: 2.8,
            dash: [5, 4]
          });
        } else if (isOrthogonal) {
          this.drawBoundarySegment(u.renderX, u.renderY, v.renderX, v.renderY, {
            color: isReady ? "#34d399" : "#22d3ee",
            width: isReady ? 3.8 : 3,
            glow: isReady ? "rgba(52, 211, 153, 0.75)" : "rgba(34, 211, 238, 0.5)",
            glowBlur: 8
          });
        } else {
          this.drawBoundarySegment(u.renderX, u.renderY, v.renderX, v.renderY, {
            color: "rgba(245, 176, 65, 0.78)",
            width: 2.4,
            dash: [6, 5]
          });
        }
      }

      // 3. Draw every planimeter node with active highlight & N1..Nk badge
      const rNode = Math.max(5, cellSize * 0.17);
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const p = this.gridToScreen(n.renderX, n.renderY);
        const isSelected = i === net.activeNodeIndex;
        const onBoundary = MPP.Collision.isSafeBoundaryNode(
          state.level.grid,
          n.x,
          n.y,
          state.dampersActive
        );

        if (!isSelected) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(p.x, p.y, rNode * 1.15, 0, Math.PI * 2);
          ctx.fillStyle = onBoundary ? "#f5b041" : "#0e7490";
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = onBoundary ? "#fef3c7" : "#67e8f9";
          ctx.stroke();

          ctx.fillStyle = "#090c12";
          ctx.font = `800 ${Math.max(9, Math.floor(cellSize * 0.24))}px Inter, Segoe UI, sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(`N${i + 1}`, p.x, p.y + 0.5);
          ctx.restore();
        } else {
          // Subtle active selection ring around the mallet-controlled node
          ctx.save();
          ctx.beginPath();
          ctx.arc(p.x, p.y, rNode * 1.85, 0, Math.PI * 2);
          ctx.strokeStyle = "rgba(34, 211, 238, 0.65)";
          ctx.lineWidth = 1.6;
          ctx.setLineDash([4, 3]);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    drawActiveTrace(state) {
      const trace = state.activeTrace;
      if (!trace || trace.length === 0) {
        return;
      }

      const isInvalid = state.network && state.network.traceState === "INVALID";
      const lineColor = isInvalid ? "#ef4444" : "#22d3ee";
      const glowColor = isInvalid ? "rgba(239, 68, 68, 0.8)" : "rgba(34, 211, 238, 0.75)";

      // Draw segments connecting planimeter nodes
      for (let i = 0; i < trace.length - 1; i++) {
        this.drawBoundarySegment(trace[i].x, trace[i].y, trace[i + 1].x, trace[i + 1].y, {
          color: lineColor,
          width: 3.5,
          glow: glowColor,
          glowBlur: 10
        });
      }

      // Connect last committed trace node to the tracing node's interpolated position
      const tail = trace[trace.length - 1];
      const net = state.network;
      const tipPos =
        net && net.mode === "MULTI_NODE" && net.tracingNodeIndex !== null && net.nodes[net.tracingNodeIndex]
          ? { x: net.nodes[net.tracingNodeIndex].renderX, y: net.nodes[net.tracingNodeIndex].renderY }
          : state.player.renderPos;

      if (
        Math.abs(tail.x - tipPos.x) > 0.01 ||
        Math.abs(tail.y - tipPos.y) > 0.01
      ) {
        this.drawBoundarySegment(
          tail.x,
          tail.y,
          tipPos.x,
          tipPos.y,
          {
            color: isInvalid ? "#fca5a5" : "#67e8f9",
            width: 3.5,
            glow: glowColor,
            glowBlur: 10
          }
        );
      }

      // Draw anchor node + connected trace nodes
      this.drawPlanimeterNode(trace[0].x, trace[0].y, isInvalid ? "invalid" : "anchor", state.elapsed);
      for (let i = 1; i < trace.length; i++) {
        this.drawPlanimeterNode(
          trace[i].x,
          trace[i].y,
          isInvalid ? "invalid" : "trace",
          state.elapsed + i * 0.2
        );
      }
    }

    drawInvalidTrace(state) {
      const net = state.network;
      if (!net || net.traceState !== "INVALID" || net.invalidTimer <= 0) {
        return;
      }

      if (net.invalidGhostTrace && net.invalidGhostTrace.length >= 2) {
        for (let i = 0; i < net.invalidGhostTrace.length - 1; i++) {
          const p1 = net.invalidGhostTrace[i];
          const p2 = net.invalidGhostTrace[i + 1];
          this.drawBoundarySegment(p1.x, p1.y, p2.x, p2.y, {
            color: "#ef4444",
            width: 3.5,
            dash: [6, 4],
            glow: "rgba(239, 68, 68, 0.75)",
            glowBlur: 10
          });
          this.drawPlanimeterNode(p1.x, p1.y, "invalid", state.elapsed);
        }
        const last = net.invalidGhostTrace[net.invalidGhostTrace.length - 1];
        this.drawPlanimeterNode(last.x, last.y, "invalid", state.elapsed);
      }

      if (net.invalidSegment) {
        this.drawBoundarySegment(
          net.invalidSegment.from.x,
          net.invalidSegment.from.y,
          net.invalidSegment.to.x,
          net.invalidSegment.to.y,
          {
            color: "#ef4444",
            width: 3.5,
            dash: [4, 4],
            glow: "rgba(239, 68, 68, 0.85)",
            glowBlur: 10
          }
        );
        this.drawPlanimeterNode(net.invalidSegment.to.x, net.invalidSegment.to.y, "invalid", state.elapsed);
      }
    }

    drawHazards(state) {
      const ctx = this.ctx;
      const { cellSize } = this.layout;

      // Expanding acoustic shock rings
      for (const ring of state.pulseRings) {
        const center = this.gridToScreen(ring.x, ring.y);
        const radiusPx = ring.radius * cellSize;
        const alpha = Math.max(0, 1 - ring.radius / ring.maxRadius);

        ctx.save();
        ctx.beginPath();
        ctx.arc(center.x, center.y, radiusPx, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(244, 114, 182, ${alpha * 0.8})`;
        ctx.lineWidth = 3;
        ctx.shadowColor = "rgba(244, 114, 182, 0.65)";
        ctx.shadowBlur = 12;
        ctx.stroke();
        ctx.restore();
      }

      // Emitter pads
      for (const em of state.level.pulseEmittersConfig) {
        const center = this.gridToScreen(em.x, em.y);
        ctx.save();
        ctx.fillStyle = "#3b0764";
        ctx.strokeStyle = "#e879f9";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(center.x, center.y, Math.max(6, cellSize * 0.22), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // Acoustic Sweepers (Metronome Orbs)
      for (const sw of state.sweepers) {
        const pos = this.gridToScreen(sw.x, sw.y);
        const r = Math.max(6, sw.radius * cellSize);

        ctx.save();
        // Outer resonance aura
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, r * 1.45, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(251, 113, 133, 0.18)";
        ctx.fill();

        // Core orb
        const orbGrad = ctx.createRadialGradient(
          pos.x - r * 0.25,
          pos.y - r * 0.25,
          r * 0.15,
          pos.x,
          pos.y,
          r
        );
        orbGrad.addColorStop(0, "#ffe4e6");
        orbGrad.addColorStop(0.45, sw.color || "#fb7185");
        orbGrad.addColorStop(1, "#9f1239");

        ctx.beginPath();
        ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
        ctx.fillStyle = orbGrad;
        ctx.shadowColor = sw.color || "#fb7185";
        ctx.shadowBlur = 12;
        ctx.fill();

        // Spinning tuning-fork cross inside orb
        ctx.translate(pos.x, pos.y);
        ctx.rotate(state.elapsed * 3.8);
        ctx.strokeStyle = "rgba(255, 255, 255, 0.75)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(-r * 0.55, 0);
        ctx.lineTo(r * 0.55, 0);
        ctx.moveTo(0, -r * 0.55);
        ctx.lineTo(0, r * 0.55);
        ctx.stroke();
        ctx.restore();
      }
    }

    /**
     * Reusable primitive: Draw the mallet-themed player marker.
     */
    drawMalletPlayer(state) {
      const ctx = this.ctx;
      const { player, activeTrace, elapsed } = state;
      const pos = this.gridToScreen(player.renderPos.x, player.renderPos.y);
      const { cellSize } = this.layout;
      const bounceScale = 1 + 0.14 * player.strikePulse;
      const headR = Math.max(6, cellSize * 0.24) * bounceScale;
      const traceState = state.network ? state.network.traceState : "INACTIVE";
      const isTracing = traceState === "ACTIVE" || activeTrace.length > 0;
      const isInvalid = traceState === "INVALID";

      // Invulnerability blink
      if (player.invulnTimer > 0 && Math.floor(elapsed * 16) % 2 === 0) {
        return;
      }

      ctx.save();

      // Strike ripple ring when landing on a node
      if (player.strikePulse > 0) {
        const ringR = headR * (1.2 + (1 - player.strikePulse) * 1.4);
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, ringR, 0, Math.PI * 2);
        ctx.strokeStyle = isTracing
          ? `rgba(34, 211, 238, ${player.strikePulse * 0.85})`
          : `rgba(245, 176, 65, ${player.strikePulse * 0.85})`;
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // Soft ground shadow
      ctx.beginPath();
      ctx.arc(pos.x, pos.y + 3, headR * 1.05, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(0, 0, 0, 0.42)";
      ctx.fill();

      // Rosewood mallet handle angled dynamically from movement direction
      const angle = player.tiltAngle;
      const handleLen = headR * 2.25;
      const hx = pos.x + Math.cos(angle) * handleLen;
      const hy = pos.y + Math.sin(angle) * handleLen;

      ctx.beginPath();
      ctx.moveTo(pos.x, pos.y);
      ctx.lineTo(hx, hy);
      ctx.strokeStyle = "#d4a373";
      ctx.lineWidth = Math.max(3, headR * 0.42);
      ctx.lineCap = "round";
      ctx.stroke();

      // Handle grip cap
      ctx.beginPath();
      ctx.arc(hx, hy, Math.max(2, headR * 0.24), 0, Math.PI * 2);
      ctx.fillStyle = "#fef3c7";
      ctx.fill();

      // Mallet felt head
      const headGrad = ctx.createRadialGradient(
        pos.x - headR * 0.3,
        pos.y - headR * 0.3,
        headR * 0.15,
        pos.x,
        pos.y,
        headR
      );
      if (isInvalid) {
        headGrad.addColorStop(0, "#fef2f2");
        headGrad.addColorStop(0.5, "#ef4444");
        headGrad.addColorStop(1, "#991b1b");
      } else if (isTracing) {
        headGrad.addColorStop(0, "#ecfeff");
        headGrad.addColorStop(0.5, "#22d3ee");
        headGrad.addColorStop(1, "#0e7490");
      } else {
        headGrad.addColorStop(0, "#fff1f2");
        headGrad.addColorStop(0.5, "#fb7185");
        headGrad.addColorStop(1, "#be123c");
      }

      ctx.beginPath();
      ctx.arc(pos.x, pos.y, headR, 0, Math.PI * 2);
      ctx.fillStyle = headGrad;
      ctx.shadowColor = isInvalid ? "#ef4444" : isTracing ? "#22d3ee" : "#f5b041";
      ctx.shadowBlur = 12;
      ctx.fill();

      ctx.lineWidth = 1.8;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();

      ctx.restore();
    }

    drawParticles(state) {
      const ctx = this.ctx;
      for (const p of state.particles) {
        const pos = this.gridToScreen(p.x, p.y);
        const alpha = Math.max(0, p.life / p.maxLife);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, p.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    drawFloatingTexts(state) {
      const ctx = this.ctx;
      for (const ft of state.floatingTexts) {
        const pos = this.gridToScreen(ft.x, ft.y);
        const alpha = Math.min(1, (ft.life / ft.maxLife) * 1.4);
        ctx.save();
        ctx.globalAlpha = Math.max(0, alpha);
        ctx.font = `700 ${ft.fontSize || 15}px Inter, Segoe UI, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#090c12";
        ctx.fillText(ft.text, pos.x + 1, pos.y + 1);
        ctx.fillStyle = ft.color || "#fde68a";
        ctx.fillText(ft.text, pos.x, pos.y);
        ctx.restore();
      }
    }

    /**
     * Reusable primitive: Draw clean arcade-style HUD bar and interactive buttons.
     */
    drawHUD(state) {
      const ctx = this.ctx;
      const { width, layout } = this;
      const h = layout.hudHeight;
      const compact = width < 720;

      ctx.save();
      ctx.fillStyle = "rgba(13, 18, 28, 0.92)";
      ctx.fillRect(0, 0, width, h);

      ctx.strokeStyle = "rgba(51, 65, 85, 0.8)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, h - 0.5);
      ctx.lineTo(width, h - 0.5);
      ctx.stroke();

      const pad = compact ? 10 : 20;
      const midY = h * 0.5;

      // 1. Level Progress & Stage Pill (left)
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      const pct = Math.min(1, state.capturedCount / Math.max(1, state.level.targetCells));
      const remaining = Math.max(0, state.level.targetCells - state.capturedCount);

      ctx.fillStyle = "#22d3ee";
      ctx.font = `700 ${compact ? 10 : 11}px Inter, Segoe UI, sans-serif`;
      ctx.fillText(
        `STAGE ${state.level.id}/${MPP.Levels.LEVEL_DEFINITIONS.length} · ${Math.round(pct * 100)}%`,
        pad,
        midY - 14
      );

      ctx.fillStyle = "#f8fafc";
      ctx.font = `700 ${compact ? 12 : 15}px Inter, Segoe UI, sans-serif`;
      ctx.fillText(state.level.name.toUpperCase(), pad, midY + 7, compact ? 130 : 210);

      // 2. Territory Telemetry: Captured, Target, Remaining & Progress Bar (center)
      const hasRhythm = state.rhythm && state.rhythm.enabled;
      const centerX = compact ? width * 0.41 : hasRhythm ? width * 0.335 : width * 0.42;
      const barW = compact ? Math.min(108, width * 0.2) : hasRhythm ? Math.min(176, width * 0.15) : Math.min(240, width * 0.24);
      const barH = 10;
      const barX = centerX - barW * 0.5;
      const barY = midY + 7;

      ctx.textAlign = "center";
      ctx.fillStyle = "#cbd5e1";
      ctx.font = `600 ${compact ? 10 : 11.5}px Inter, Segoe UI, sans-serif`;
      ctx.fillText(
        compact
          ? `CAP ${state.capturedCount} / TGT ${state.level.targetCells} · REM ${remaining}`
          : hasRhythm
          ? `CAPTURED ${state.capturedCount} / ${state.level.targetCells}  ·  REM ${remaining}`
          : `CAPTURED: ${state.capturedCount}  ·  TARGET: ${state.level.targetCells}  ·  REMAINING: ${remaining}`,
        centerX,
        midY - 12
      );

      ctx.fillStyle = "#1e293b";
      this.roundRect(ctx, barX, barY, barW, barH, 5);
      ctx.fill();

      if (pct > 0) {
        ctx.fillStyle = remaining === 0 ? "#34d399" : "#f5b041";
        this.roundRect(ctx, barX, barY, Math.max(8, barW * pct), barH, 5);
        ctx.fill();
      }

      // Tracing / Network Status Badge + Node Count
      const net = state.network || { traceState: "INACTIVE", nodeCount: 2, activeNodeIndex: 1, mode: "TWO_NODE" };
      const traceState = net.traceState || "INACTIVE";
      const nodeCount = net.nodeCount || 2;
      const badgeW = compact ? 76 : net.mode === "MULTI_NODE" ? 122 : hasRhythm ? 104 : 116;
      const badgeX = centerX + barW * 0.5 + (compact ? 48 : hasRhythm ? 74 : 84);
      const badgeH = 42;
      const badgeY = midY - badgeH * 0.5;

      const statusPalette =
        traceState === "INVALID"
          ? { bg: "rgba(239, 68, 68, 0.22)", border: "#ef4444", text: "#fca5a5" }
          : traceState === "READY"
          ? { bg: "rgba(52, 211, 153, 0.18)", border: "#34d399", text: "#6ee7b7" }
          : traceState === "ACTIVE"
          ? { bg: "rgba(34, 211, 238, 0.16)", border: "#22d3ee", text: "#67e8f9" }
          : { bg: "rgba(245, 176, 65, 0.14)", border: "rgba(245, 176, 65, 0.65)", text: "#fde68a" };

      ctx.fillStyle = statusPalette.bg;
      this.roundRect(ctx, badgeX - badgeW * 0.5, badgeY, badgeW, badgeH, 8);
      ctx.fill();
      ctx.strokeStyle = statusPalette.border;
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.fillStyle = "#94a3b8";
      ctx.font = `700 ${compact ? 8 : 9}px Inter, Segoe UI, sans-serif`;
      ctx.fillText(
        compact
          ? `NET ${nodeCount}N`
          : net.mode === "MULTI_NODE"
          ? `NODES: ${nodeCount} (N${net.activeNodeIndex + 1})`
          : `NETWORK (${nodeCount} NODES)`,
        badgeX,
        badgeY + 13
      );

      ctx.fillStyle = statusPalette.text;
      ctx.font = `800 ${compact ? 11 : 13.5}px Inter, Segoe UI, sans-serif`;
      ctx.fillText(traceState, badgeX, badgeY + 29);

      // Off-Beat Hazard Status & Rhythm Timing Bar (Level 4+)
      if (hasRhythm && !compact) {
        const r = state.rhythm;
        const rhyW = 148;
        const rhyH = 42;
        const rhyX = badgeX + badgeW * 0.5 + 14;
        const rhyY = midY - rhyH * 0.5;
        const st = r.hazardStatus;

        const hazColor =
          st === "ACTIVE" ? "#fb7185" : st === "WARNING" ? "#fbbf24" : "#c4b5fd";
        const hazBg =
          st === "ACTIVE"
            ? "rgba(225, 29, 72, 0.22)"
            : st === "WARNING"
            ? "rgba(245, 158, 11, 0.18)"
            : "rgba(139, 92, 246, 0.14)";

        ctx.fillStyle = hazBg;
        this.roundRect(ctx, rhyX, rhyY, rhyW, rhyH, 8);
        ctx.fill();
        ctx.strokeStyle = hazColor;
        ctx.lineWidth = 1.4;
        ctx.stroke();

        ctx.textAlign = "center";
        ctx.fillStyle = hazColor;
        ctx.font = "800 10px Inter, Segoe UI, sans-serif";
        ctx.fillText(`DAMPERS: ${st}`, rhyX + rhyW * 0.5, rhyY + 13);

        // Rhythm measure bar (0 .. cycleBeats) showing off-beat active zone
        const trackX = rhyX + 12;
        const trackW = rhyW - 24;
        const trackY = rhyY + 25;
        const trackH = 7;
        ctx.fillStyle = "#0f172a";
        this.roundRect(ctx, trackX, trackY, trackW, trackH, 3);
        ctx.fill();

        const warnX = trackX + (r.warningStartBeat / r.cycleBeats) * trackW;
        const actX = trackX + (r.activeStartBeat / r.cycleBeats) * trackW;
        const endX = trackX + (r.activeEndBeat / r.cycleBeats) * trackW;

        ctx.fillStyle = "rgba(245, 158, 11, 0.45)";
        ctx.fillRect(warnX, trackY, actX - warnX, trackH);
        ctx.fillStyle = "rgba(244, 63, 94, 0.7)";
        ctx.fillRect(actX, trackY, endX - actX, trackH);

        // Moving playhead needle synced to rhythm
        const playX = trackX + (r.measureBeat / r.cycleBeats) * trackW;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(playX - 1.5, trackY - 2, 3, trackH + 4);
      }

      // 3. Score, Integrity, Beat & Action Buttons (right)
      const rightEdge = width - pad;

      // Buttons: Mute & Pause
      const btnSize = 30;
      const btnY = midY - btnSize * 0.5;
      const pauseBtnX = rightEdge - btnSize;
      const muteBtnX = pauseBtnX - btnSize - 8;

      this.drawHudIconButton(
        muteBtnX,
        btnY,
        btnSize,
        btnSize,
        state.muted ? "MUTE" : "SND",
        !state.muted,
        "toggleMute"
      );
      this.drawHudIconButton(
        pauseBtnX,
        btnY,
        btnSize,
        btnSize,
        state.phase === "PAUSED" ? "▶" : "❚❚",
        state.phase === "PAUSED",
        "togglePause"
      );

      // Score & Integrity / Tide Indicator left of buttons
      const statsX = muteBtnX - 16;
      ctx.textAlign = "right";
      ctx.fillStyle = "#f8fafc";
      ctx.font = `800 ${compact ? 14 : 16}px Inter, Segoe UI, sans-serif`;
      ctx.fillText(String(state.score).padStart(5, "0"), statsX, midY - 11);

      ctx.fillStyle = state.combo > 1 ? "#34d399" : "#94a3b8";
      ctx.font = `700 11px Inter, Segoe UI, sans-serif`;
      ctx.fillText(`COMBO x${state.combo}`, statsX, midY + 7);

      if (!compact) {
        if (state.tide && state.tide.enabled) {
          // Tide Direction & Countdown Badge
          const tide = state.tide;
          const tideW = 118;
          const tideH = 42;
          const tideX = statsX - 88 - tideW;
          const tideY = midY - tideH * 0.5;
          const isFlood = tide.phase === "FLOOD";
          const tideBorder = tide.warning
            ? "#f59e0b"
            : isFlood
            ? "#38bdf8"
            : "#c084fc";
          const tideBg = tide.warning
            ? "rgba(245, 158, 11, 0.2)"
            : isFlood
            ? "rgba(56, 189, 248, 0.14)"
            : "rgba(192, 132, 252, 0.14)";

          ctx.fillStyle = tideBg;
          this.roundRect(ctx, tideX, tideY, tideW, tideH, 8);
          ctx.fill();
          ctx.strokeStyle = tideBorder;
          ctx.lineWidth = 1.4;
          ctx.stroke();

          ctx.textAlign = "center";
          ctx.fillStyle = "#94a3b8";
          ctx.font = "700 9px Inter, Segoe UI, sans-serif";
          ctx.fillText(
            tide.warning ? "REVERSING SOON" : "TIDE CURRENT",
            tideX + tideW * 0.5,
            tideY + 13
          );

          ctx.fillStyle = isFlood ? "#7dd3fc" : "#e9d5ff";
          ctx.font = "800 12px Inter, Segoe UI, sans-serif";
          ctx.fillText(
            `${tide.phase} ${tide.dx > 0 ? "→" : "←"} ${tide.remaining.toFixed(1)}s`,
            tideX + tideW * 0.5,
            tideY + 28
          );
        } else {
          // Mallet integrity pips & 4-beat metronome
          const pipsX = statsX - 96;
          for (let i = 0; i < state.maxIntegrity; i++) {
            const px = pipsX - i * 16;
            ctx.beginPath();
            ctx.arc(px, midY - 10, 5, 0, Math.PI * 2);
            ctx.fillStyle = i < state.integrity ? "#fb7185" : "#334155";
            ctx.fill();
          }
          // 4-beat metronome dots
          const activeBeat = state.beatCount % 4;
          for (let b = 0; b < 4; b++) {
            const bx = pipsX - (3 - b) * 11;
            const isCurrent = b === activeBeat;
            ctx.beginPath();
            ctx.arc(bx, midY + 10, isCurrent ? 3.8 : 2.4, 0, Math.PI * 2);
            ctx.fillStyle = isCurrent ? "#22d3ee" : "#334155";
            ctx.fill();
          }
        }
      }

      ctx.restore();
    }

    drawHudIconButton(x, y, w, h, label, active, actionId) {
      const ctx = this.ctx;
      ctx.save();
      ctx.fillStyle = active ? "rgba(34, 211, 238, 0.16)" : "rgba(30, 41, 59, 0.8)";
      this.roundRect(ctx, x, y, w, h, 7);
      ctx.fill();
      ctx.strokeStyle = active ? "rgba(34, 211, 238, 0.65)" : "rgba(71, 85, 105, 0.7)";
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.fillStyle = "#e2e8f0";
      ctx.font = "700 10px Inter, Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, x + w * 0.5, y + h * 0.5 + 0.5);
      ctx.restore();

      this.hitButtons.push({ x, y, w, h, action: actionId });
    }

    drawFooter(state) {
      const ctx = this.ctx;
      const { width, height, layout } = this;
      const fy = height - layout.footerHeight * 0.5;

      ctx.save();
      ctx.fillStyle = "rgba(13, 18, 28, 0.88)";
      ctx.fillRect(0, height - layout.footerHeight, width, layout.footerHeight);

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#94a3b8";
      ctx.font = `500 ${width < 680 ? 10 : 12}px Inter, Segoe UI, sans-serif`;

      let msg =
        "NETWORK: INACTIVE (On Boundary)  •  WASD/Arrows or Click Grid to move  •  Step inside to trace  •  Z: Retract  •  P: Pause";
      if (state.network && state.network.traceState === "INVALID") {
        msg = `TRACE: INVALID — ${state.network.invalidMessage || "Move rejected"}`;
        ctx.fillStyle = "#fca5a5";
      } else if (state.network && state.network.traceState === "READY" && state.network.previewEvaluation) {
        msg = `NETWORK READY (+${state.network.previewEvaluation.area} cells) — Press SPACE to capture enclosed territory!`;
        ctx.fillStyle = "#6ee7b7";
      } else if (state.activeTrace.length > 0) {
        msg = `TRACE: ACTIVE (${state.activeTrace.length} nodes) — Return to starting node or boundary to close loop`;
        ctx.fillStyle = "#67e8f9";
      } else if (state.lastCaptureSummary) {
        msg = state.lastCaptureSummary;
        ctx.fillStyle = "#fde68a";
      }
      ctx.fillText(msg, width * 0.5, fy);
      ctx.restore();
    }

    drawOverlay(state) {
      const ctx = this.ctx;
      const { width, height } = this;

      ctx.save();
      ctx.fillStyle = "rgba(7, 10, 16, 0.76)";
      ctx.fillRect(0, 0, width, height);

      const isVictory = state.phase === "VICTORY";
      const cardW = Math.min(isVictory || state.phase === "TITLE" ? 620 : 560, width - 32);
      const cardH = Math.min(isVictory ? 440 : 395, height - 36);
      const cardX = (width - cardW) * 0.5;
      const cardY = (height - cardH) * 0.5;

      ctx.fillStyle = "#131926";
      this.roundRect(ctx, cardX, cardY, cardW, cardH, 16);
      ctx.fill();
      ctx.strokeStyle = isVictory ? "rgba(245, 176, 65, 0.75)" : "rgba(34, 211, 238, 0.5)";
      ctx.lineWidth = 1.8;
      ctx.stroke();

      const cx = width * 0.5;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      let title = "MALLET-PITCH PLANIMETER";
      let subtitle = "Percussion Amphitheater Territory Capture";
      let bodyLines = [];
      let ctaLabel = "START PERFORMANCE";
      let ctaAction = "confirm";
      const sp = state.sessionProgress || { completedLevels: [], highestUnlockedIndex: 0 };
      const stats = state.sessionStats || { totalPlayTime: 0, totalCapturedCells: 0, hazardHits: 0 };

      if (state.phase === "TITLE") {
        bodyLines = [
          "Trace connected planimeter boundaries across the marimba deck.",
          `Reach the exact Target Territory (${state.level.targetCells} cells on Stage ${state.level.id}) to unlock the next stage.`,
          "Select an unlocked stage below or press SPACE to start:"
        ];
        ctaLabel = `PLAY STAGE ${state.level.id} (SPACE / CLICK)`;
      } else if (state.phase === "PAUSED") {
        title = "PERFORMANCE PAUSED";
        subtitle = `Stage ${state.level.id}: ${state.level.name}`;
        bodyLines = ["Take a breath between measures.", "Press P, ESC, or click Resume to continue."];
        ctaLabel = "RESUME (SPACE / P)";
      } else if (state.phase === "LEVEL_COMPLETE") {
        title = `LEVEL ${state.level.id} COMPLETED!`;
        subtitle = `${state.level.name} — Exact Target Reached`;
        bodyLines = [
          `Captured: ${state.capturedCount} / ${state.level.targetCells} cells · Score: ${state.score}`,
          `Session Progress: ${sp.completedLevels.length} / ${MPP.Levels.LEVEL_DEFINITIONS.length} Stages Completed`
        ];
        ctaLabel = "NEXT LEVEL →";
        ctaAction = "nextLevel";
      } else if (state.phase === "GAME_OVER") {
        title = "MALLETS SHATTERED";
        subtitle = `Stage ${state.level.id}: ${state.level.name}`;
        bodyLines = [
          `Final Score: ${state.score} · Exact Contracts: ${state.exactMatches}`,
          "Your planimeter trace took too many acoustic impacts."
        ];
        ctaLabel = "RETRY STAGE (SPACE / R)";
      } else if (state.phase === "VICTORY") {
        title = "GRAND AMPHITHEATER MASTERED!";
        subtitle = "ALL FIVE AMPHITHEATERS RESONATED — MASTER PLANIMETRIST!";
        bodyLines = [
          "You conquered multi-node networks, reversing tides, and off-beat dampeners."
        ];
        ctaLabel = "PLAY AGAIN →";
        ctaAction = "playAgain";
      }

      ctx.fillStyle = isVictory ? "#fde68a" : "#22d3ee";
      ctx.font = `800 ${width < 560 ? 20 : 25}px Inter, Segoe UI, sans-serif`;
      ctx.fillText(title, cx, cardY + 50);

      ctx.fillStyle = isVictory ? "#22d3ee" : "#f5b041";
      ctx.font = `600 13px Inter, Segoe UI, sans-serif`;
      ctx.fillText(subtitle, cx, cardY + 82);

      ctx.fillStyle = "#cbd5e1";
      ctx.font = `400 ${width < 560 ? 12 : 13}px Inter, Segoe UI, sans-serif`;
      bodyLines.forEach((line, idx) => {
        ctx.fillText(line, cx, cardY + 122 + idx * 24);
      });

      // Stage selector pills on TITLE & completed stage badges on VICTORY
      if (state.phase === "TITLE" || state.phase === "VICTORY") {
        const defs = MPP.Levels.LEVEL_DEFINITIONS;
        const pillGap = 8;
        const pillW = Math.min(108, (cardW - 56 - (defs.length - 1) * pillGap) / defs.length);
        const totalW = defs.length * pillW + (defs.length - 1) * pillGap;
        const startX = cx - totalW * 0.5;
        const pillY = state.phase === "VICTORY" ? cardY + 160 : cardY + 206;
        const pillH = 48;

        defs.forEach((def, idx) => {
          const unlocked = idx <= sp.highestUnlockedIndex;
          const completed = sp.completedLevels.includes(def.id);
          const selected = state.phase === "TITLE" && idx === state.levelIndex;
          const px = startX + idx * (pillW + pillGap);

          ctx.fillStyle = selected
            ? "rgba(34, 211, 238, 0.18)"
            : completed
            ? "rgba(52, 211, 153, 0.12)"
            : unlocked
            ? "rgba(30, 41, 59, 0.9)"
            : "rgba(15, 23, 42, 0.7)";
          this.roundRect(ctx, px, pillY, pillW, pillH, 8);
          ctx.fill();
          ctx.strokeStyle = selected
            ? "#22d3ee"
            : completed
            ? "#34d399"
            : unlocked
            ? "#475569"
            : "#1e293b";
          ctx.lineWidth = selected ? 1.8 : 1.1;
          ctx.stroke();

          ctx.fillStyle = unlocked || completed ? "#f8fafc" : "#64748b";
          ctx.font = "700 10.5px Inter, Segoe UI, sans-serif";
          ctx.fillText(`STAGE ${def.id}`, px + pillW * 0.5, pillY + 16);

          ctx.fillStyle = completed ? "#34d399" : unlocked ? "#94a3b8" : "#475569";
          ctx.font = "700 9.5px Inter, Segoe UI, sans-serif";
          ctx.fillText(
            completed ? `✓ ${def.targetCells} CELLS` : unlocked ? `${def.targetCells} CELLS` : "LOCKED",
            px + pillW * 0.5,
            pillY + 33
          );

          if (state.phase === "TITLE") {
            this.hitButtons.push({ x: px, y: pillY, w: pillW, h: pillH, action: `selectLevel:${idx}` });
          }
        });
      }

      // Performance Summary panel on VICTORY screen
      if (state.phase === "VICTORY") {
        const sumW = cardW - 56;
        const sumH = 74;
        const sumX = cx - sumW * 0.5;
        const sumY = cardY + 230;
        const secs = Math.round(stats.totalPlayTime || 0);
        const mm = String(Math.floor(secs / 60)).padStart(2, "0");
        const ss = String(secs % 60).padStart(2, "0");

        ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
        this.roundRect(ctx, sumX, sumY, sumW, sumH, 10);
        ctx.fill();
        ctx.strokeStyle = "rgba(71, 85, 105, 0.7)";
        ctx.lineWidth = 1;
        ctx.stroke();

        const metrics = [
          { label: "FINAL SCORE", val: String(state.score) },
          { label: "STAGES", val: `${sp.completedLevels.length} / ${MPP.Levels.LEVEL_DEFINITIONS.length}` },
          { label: "CELLS CAPTURED", val: String(stats.totalCapturedCells || state.capturedCount) },
          { label: "EXACT CONTRACTS", val: String(state.exactMatches) },
          { label: "TIME / HITS", val: `${mm}:${ss} · ${stats.hazardHits || 0}` }
        ];
        const colW = sumW / metrics.length;
        metrics.forEach((m, i) => {
          const mx = sumX + colW * (i + 0.5);
          ctx.fillStyle = "#94a3b8";
          ctx.font = "700 9px Inter, Segoe UI, sans-serif";
          ctx.fillText(m.label, mx, sumY + 24);

          ctx.fillStyle = "#fde68a";
          ctx.font = "800 14px Inter, Segoe UI, sans-serif";
          ctx.fillText(m.val, mx, sumY + 48);
        });
      }

      // CTA Button(s)
      if (state.phase === "LEVEL_COMPLETE" || state.phase === "VICTORY") {
        const btnH = 44;
        const btnY = cardY + cardH - 70;
        const secW = 152;
        const priW = Math.min(220, cardW - secW - 60);
        const gap = 14;
        const startX = cx - (secW + priW + gap) * 0.5;

        const secLabel = state.phase === "VICTORY" ? "RESTART GAME" : "REPLAY LEVEL";
        const secAction = state.phase === "VICTORY" ? "restartGame" : "replayLevel";

        ctx.fillStyle = "rgba(30, 41, 59, 0.95)";
        this.roundRect(ctx, startX, btnY, secW, btnH, 10);
        ctx.fill();
        ctx.strokeStyle = "#475569";
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.fillStyle = "#cbd5e1";
        ctx.font = "700 12px Inter, Segoe UI, sans-serif";
        ctx.fillText(secLabel, startX + secW * 0.5, btnY + btnH * 0.5 + 1);
        this.hitButtons.push({ x: startX, y: btnY, w: secW, h: btnH, action: secAction });

        const nextX = startX + secW + gap;
        const btnGrad = ctx.createLinearGradient(nextX, btnY, nextX + priW, btnY);
        btnGrad.addColorStop(0, "#0891b2");
        btnGrad.addColorStop(1, "#22d3ee");
        ctx.fillStyle = btnGrad;
        this.roundRect(ctx, nextX, btnY, priW, btnH, 10);
        ctx.fill();
        ctx.fillStyle = "#082f49";
        ctx.font = "800 13px Inter, Segoe UI, sans-serif";
        ctx.fillText(ctaLabel, nextX + priW * 0.5, btnY + btnH * 0.5 + 1);
        this.hitButtons.push({ x: nextX, y: btnY, w: priW, h: btnH, action: ctaAction });
      } else {
        const btnW = Math.min(320, cardW - 48);
        const btnH = 44;
        const btnX = cx - btnW * 0.5;
        const btnY = cardY + cardH - 72;

        const btnGrad = ctx.createLinearGradient(btnX, btnY, btnX + btnW, btnY);
        btnGrad.addColorStop(0, "#0891b2");
        btnGrad.addColorStop(1, "#22d3ee");

        ctx.fillStyle = btnGrad;
        this.roundRect(ctx, btnX, btnY, btnW, btnH, 10);
        ctx.fill();

        ctx.fillStyle = "#082f49";
        ctx.font = "800 13px Inter, Segoe UI, sans-serif";
        ctx.fillText(ctaLabel, cx, btnY + btnH * 0.5 + 1);

        this.hitButtons.push({ x: btnX, y: btnY, w: btnW, h: btnH, action: ctaAction });
      }
      ctx.restore();
    }

    roundRect(ctx, x, y, w, h, r) {
      const radius = Math.min(r, w * 0.5, h * 0.5);
      ctx.beginPath();
      ctx.moveTo(x + radius, y);
      ctx.arcTo(x + w, y, x + w, y + h, radius);
      ctx.arcTo(x + w, y + h, x, y + h, radius);
      ctx.arcTo(x, y + h, x, y, radius);
      ctx.arcTo(x, y, x + w, y, radius);
      ctx.closePath();
    }
  }

  MPP.Renderer = Renderer;
})(window);
