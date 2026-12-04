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

      const twoRowHud = this.width < 1140;
      const compact = this.width < 680 || this.height < 500;
      const hudHeight = twoRowHud ? (compact ? 84 : 92) : 76;
      const footerHeight = compact ? 28 : 34;
      const padX = compact ? 12 : 26;
      const padY = compact ? 10 : 32;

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
        twoRowHud,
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

      if (state.transitionAlpha > 0) {
        ctx.save();
        ctx.fillStyle = `rgba(6, 9, 15, ${Math.min(0.85, state.transitionAlpha)})`;
        ctx.fillRect(0, 0, this.width, this.height);
        ctx.restore();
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
      // Twin subtle amphitheater stage spotlights illuminating the marimba deck
      const spotL = ctx.createLinearGradient(width * 0.18, 0, cx, cy);
      spotL.addColorStop(0, "rgba(34, 211, 238, 0.06)");
      spotL.addColorStop(1, "rgba(34, 211, 238, 0)");
      ctx.fillStyle = spotL;
      ctx.beginPath();
      ctx.moveTo(width * 0.12, 0);
      ctx.lineTo(width * 0.3, 0);
      ctx.lineTo(cx + baseR * 0.85, cy + baseR * 0.5);
      ctx.lineTo(cx - baseR * 0.9, cy + baseR * 0.5);
      ctx.closePath();
      ctx.fill();

      const spotR = ctx.createLinearGradient(width * 0.82, 0, cx, cy);
      spotR.addColorStop(0, "rgba(245, 176, 65, 0.055)");
      spotR.addColorStop(1, "rgba(245, 176, 65, 0)");
      ctx.fillStyle = spotR;
      ctx.beginPath();
      ctx.moveTo(width * 0.7, 0);
      ctx.lineTo(width * 0.88, 0);
      ctx.lineTo(cx + baseR * 0.9, cy + baseR * 0.5);
      ctx.lineTo(cx - baseR * 0.85, cy + baseR * 0.5);
      ctx.closePath();
      ctx.fill();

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
        if (typeof opts.dashOffset === "number") {
          ctx.lineDashOffset = opts.dashOffset;
        }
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

      // Draw segments connecting planimeter nodes with animated harmonic pulse
      for (let i = 0; i < trace.length - 1; i++) {
        this.drawBoundarySegment(trace[i].x, trace[i].y, trace[i + 1].x, trace[i + 1].y, {
          color: lineColor,
          width: 3.5,
          glow: glowColor,
          glowBlur: 10
        });
        if (!isInvalid) {
          this.drawBoundarySegment(trace[i].x, trace[i].y, trace[i + 1].x, trace[i + 1].y, {
            color: "rgba(236, 254, 255, 0.65)",
            width: 1.5,
            dash: [5, 7],
            dashOffset: -state.elapsed * 26
          });
        }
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
     * Supports spacious 1-row layout (>= 1140px) and crisp 2-row layout (< 1140px).
     */
    drawHUD(state) {
      const ctx = this.ctx;
      const { width, layout } = this;
      const h = layout.hudHeight;
      const twoRow = layout.twoRowHud;
      const compact = width < 680;

      ctx.save();
      ctx.fillStyle = "rgba(11, 16, 26, 0.94)";
      ctx.fillRect(0, 0, width, h);

      ctx.strokeStyle = "rgba(51, 65, 85, 0.85)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, h - 0.5);
      ctx.lineTo(width, h - 0.5);
      ctx.stroke();

      const pad = compact ? 10 : 18;
      const row1Y = twoRow ? 25 : h * 0.5;
      const row2Y = 67;
      const pct = Math.min(1, state.capturedCount / Math.max(1, state.level.targetCells));
      const remaining = Math.max(0, state.level.targetCells - state.capturedCount);

      // 1. Level Progress & Stage Name (Top-Left)
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#22d3ee";
      ctx.font = `700 ${compact ? 9.5 : 10.5}px Inter, Segoe UI, sans-serif`;
      ctx.fillText(
        `STAGE ${state.level.id}/${MPP.Levels.LEVEL_DEFINITIONS.length} · ${Math.round(pct * 100)}%`,
        pad,
        row1Y - (twoRow ? 10 : 13)
      );

      ctx.fillStyle = "#f8fafc";
      ctx.font = `700 ${compact ? 11.5 : twoRow ? 13.5 : 14.5}px Inter, Segoe UI, sans-serif`;
      ctx.fillText(
        state.level.name.toUpperCase(),
        pad,
        row1Y + (twoRow ? 8 : 8),
        twoRow ? Math.min(190, width * 0.27) : 178
      );

      // 2. Right Action Buttons (?, Mute, Pause) + Score + Lives
      const rightEdge = width - pad;
      const btnSize = twoRow ? 28 : 30;
      const btnGap = 6;
      const btnY = row1Y - btnSize * 0.5;
      const pauseBtnX = rightEdge - btnSize;
      const muteBtnX = pauseBtnX - btnSize - btnGap;
      const helpBtnX = muteBtnX - btnSize - btnGap;

      this.drawHudIconButton(helpBtnX, btnY, btnSize, btnSize, "?", state.phase === "INSTRUCTIONS", "openInstructions", state);
      this.drawHudIconButton(muteBtnX, btnY, btnSize, btnSize, state.muted ? "OFF" : "SND", !state.muted, "toggleMute", state);
      this.drawHudIconButton(pauseBtnX, btnY, btnSize, btnSize, state.phase === "PAUSED" ? "▶" : "❚❚", state.phase === "PAUSED", "togglePause", state);

      const scoreX = helpBtnX - (compact ? 10 : 14);
      ctx.textAlign = "right";
      ctx.fillStyle = "#f8fafc";
      ctx.font = `800 ${compact ? 13 : 15.5}px Inter, Segoe UI, sans-serif`;
      ctx.fillText(String(state.score).padStart(5, "0"), scoreX, row1Y - 8);

      ctx.fillStyle = state.combo > 1 ? "#34d399" : "#94a3b8";
      ctx.font = `700 ${compact ? 9.5 : 10.5}px Inter, Segoe UI, sans-serif`;
      ctx.fillText(`COMBO x${state.combo}`, scoreX, row1Y + 9);

      // Player Lives / Integrity Pill (ALWAYS visible on all levels)
      const livesW = compact ? 64 : 74;
      const livesH = twoRow ? 34 : 42;
      const livesX = scoreX - (compact ? 62 : 76) - livesW;
      const livesY = row1Y - livesH * 0.5;
      this.drawLivesPill(livesX, livesY, livesW, livesH, state);

      // 3. Territory Telemetry Pill (Captured / Exact Target / Remaining + Progress Bar)
      const terrW = twoRow
        ? Math.max(150, Math.min(250, livesX - (pad + (compact ? 120 : 186)) - 16))
        : 214;
      const terrX = twoRow
        ? Math.max(pad + (compact ? 120 : 186) + 8, (pad + 180 + livesX) * 0.5 - terrW * 0.5)
        : pad + 190;
      if (terrW >= 120) {
        const barH = 8;
        const terrCenter = terrX + terrW * 0.5;
        ctx.textAlign = "center";
        ctx.fillStyle = "#cbd5e1";
        ctx.font = `600 ${compact ? 9.5 : 11}px Inter, Segoe UI, sans-serif`;
        ctx.fillText(
          compact
            ? `CAP ${state.capturedCount}/${state.level.targetCells} · REM ${remaining}`
            : `CAP ${state.capturedCount}  ·  TGT ${state.level.targetCells}  ·  REM ${remaining}`,
          terrCenter,
          row1Y - 9,
          terrW
        );

        ctx.fillStyle = "#1e293b";
        this.roundRect(ctx, terrX, row1Y + 5, terrW, barH, 4);
        ctx.fill();
        if (pct > 0) {
          ctx.fillStyle = remaining === 0 ? "#34d399" : "#f5b041";
          this.roundRect(ctx, terrX, row1Y + 5, Math.max(8, terrW * pct), barH, 4);
          ctx.fill();
        }
      }

      // 4. Status Telemetry Pills: Network, Tide Phase, Dampers Status
      const netW = twoRow ? Math.min(114, width * 0.25) : 112;
      const tideW = twoRow ? Math.min(116, width * 0.25) : 114;
      const damW = twoRow ? Math.min(138, width * 0.31) : 136;
      const statusGap = twoRow ? 8 : 10;
      const pillH = twoRow ? 34 : 42;
      const statusTotalW = netW + tideW + damW + statusGap * 2;

      let statusStartX;
      let statusY;
      if (twoRow) {
        statusStartX = Math.max(pad, (width - statusTotalW) * 0.5);
        statusY = row2Y - pillH * 0.5;
        ctx.strokeStyle = "rgba(30, 41, 59, 0.9)";
        ctx.beginPath();
        ctx.moveTo(pad, 46);
        ctx.lineTo(width - pad, 46);
        ctx.stroke();
      } else {
        const freeStart = terrX + terrW + 12;
        const freeSpan = Math.max(0, livesX - 12 - freeStart);
        statusStartX = freeStart + Math.max(0, (freeSpan - statusTotalW) * 0.5);
        statusY = row1Y - pillH * 0.5;
      }

      this.drawNetworkPill(statusStartX, statusY, netW, pillH, state);
      this.drawTidePill(statusStartX + netW + statusGap, statusY, tideW, pillH, state);
      this.drawDamperPill(statusStartX + netW + tideW + statusGap * 2, statusY, damW, pillH, state);

      ctx.restore();
    }

    drawLivesPill(x, y, w, h, state) {
      const ctx = this.ctx;
      const low = state.integrity <= 1;
      ctx.save();
      ctx.fillStyle = low ? "rgba(225, 29, 72, 0.16)" : "rgba(15, 23, 42, 0.72)";
      this.roundRect(ctx, x, y, w, h, 8);
      ctx.fill();
      ctx.strokeStyle = low ? "rgba(251, 113, 133, 0.65)" : "rgba(51, 65, 85, 0.85)";
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.textAlign = "center";
      ctx.fillStyle = "#94a3b8";
      ctx.font = "700 8.5px Inter, Segoe UI, sans-serif";
      ctx.fillText("LIVES", x + w * 0.5, y + (h < 38 ? 10 : 12));

      const spacing = 15;
      const startPipX = x + w * 0.5 - ((state.maxIntegrity - 1) * spacing) * 0.5;
      const pipY = y + (h < 38 ? 23 : 28);
      for (let i = 0; i < state.maxIntegrity; i++) {
        const px = startPipX + i * spacing;
        const alive = i < state.integrity;
        ctx.beginPath();
        ctx.arc(px, pipY, alive ? 4.8 : 4.2, 0, Math.PI * 2);
        ctx.fillStyle = alive ? "#fb7185" : "#1e293b";
        ctx.fill();
        if (alive) {
          ctx.strokeStyle = "#ffe4e6";
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    drawNetworkPill(x, y, w, h, state) {
      const ctx = this.ctx;
      const net = state.network || { traceState: "INACTIVE", nodeCount: 2, activeNodeIndex: 1, mode: "TWO_NODE" };
      const traceState = net.traceState || "INACTIVE";
      const nodeCount = net.nodeCount || 2;
      const pal =
        traceState === "INVALID"
          ? { bg: "rgba(239, 68, 68, 0.22)", border: "#ef4444", text: "#fca5a5" }
          : traceState === "READY"
          ? { bg: "rgba(52, 211, 153, 0.18)", border: "#34d399", text: "#6ee7b7" }
          : traceState === "ACTIVE"
          ? { bg: "rgba(34, 211, 238, 0.16)", border: "#22d3ee", text: "#67e8f9" }
          : { bg: "rgba(245, 176, 65, 0.14)", border: "rgba(245, 176, 65, 0.65)", text: "#fde68a" };

      ctx.save();
      ctx.fillStyle = pal.bg;
      this.roundRect(ctx, x, y, w, h, 8);
      ctx.fill();
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = 1.3;
      ctx.stroke();

      ctx.textAlign = "center";
      ctx.fillStyle = "#94a3b8";
      ctx.font = "700 8.5px Inter, Segoe UI, sans-serif";
      ctx.fillText(
        net.mode === "MULTI_NODE" ? `NODES: ${nodeCount} (N${net.activeNodeIndex + 1})` : `NET (${nodeCount} NODES)`,
        x + w * 0.5,
        y + (h < 38 ? 10 : 13),
        w - 8
      );

      ctx.fillStyle = pal.text;
      ctx.font = `800 ${h < 38 ? 11 : 12.5}px Inter, Segoe UI, sans-serif`;
      ctx.fillText(traceState, x + w * 0.5, y + (h < 38 ? 24 : 29), w - 8);
      ctx.restore();
    }

    drawTidePill(x, y, w, h, state) {
      const ctx = this.ctx;
      const tide = state.tide;
      const enabled = tide && tide.enabled;

      ctx.save();
      if (enabled) {
        const isFlood = tide.phase === "FLOOD";
        const border = tide.warning ? "#f59e0b" : isFlood ? "#38bdf8" : "#c084fc";
        const bg = tide.warning
          ? "rgba(245, 158, 11, 0.2)"
          : isFlood
          ? "rgba(56, 189, 248, 0.14)"
          : "rgba(192, 132, 252, 0.14)";

        ctx.fillStyle = bg;
        this.roundRect(ctx, x, y, w, h, 8);
        ctx.fill();
        ctx.strokeStyle = border;
        ctx.lineWidth = 1.3;
        ctx.stroke();

        ctx.textAlign = "center";
        ctx.fillStyle = tide.warning ? "#fde68a" : "#94a3b8";
        ctx.font = "700 8.5px Inter, Segoe UI, sans-serif";
        ctx.fillText(tide.warning ? "REVERSING SOON" : "TIDE CURRENT", x + w * 0.5, y + (h < 38 ? 10 : 13), w - 8);

        ctx.fillStyle = isFlood ? "#7dd3fc" : "#e9d5ff";
        ctx.font = `800 ${h < 38 ? 10.5 : 11.5}px Inter, Segoe UI, sans-serif`;
        ctx.fillText(
          `${tide.phase} ${tide.dx > 0 ? "→" : "←"} ${tide.remaining.toFixed(1)}s`,
          x + w * 0.5,
          y + (h < 38 ? 24 : 29),
          w - 8
        );
      } else {
        ctx.fillStyle = "rgba(15, 23, 42, 0.65)";
        this.roundRect(ctx, x, y, w, h, 8);
        ctx.fill();
        ctx.strokeStyle = "rgba(51, 65, 85, 0.7)";
        ctx.lineWidth = 1.1;
        ctx.stroke();

        ctx.textAlign = "center";
        ctx.fillStyle = "#64748b";
        ctx.font = "700 8.5px Inter, Segoe UI, sans-serif";
        ctx.fillText("TIDE CURRENT", x + w * 0.5, y + (h < 38 ? 10 : 13));
        ctx.fillStyle = "#94a3b8";
        ctx.font = `700 ${h < 38 ? 10.5 : 11.5}px Inter, Segoe UI, sans-serif`;
        ctx.fillText("CALM STAGE", x + w * 0.5, y + (h < 38 ? 24 : 29));
      }
      ctx.restore();
    }

    drawDamperPill(x, y, w, h, state) {
      const ctx = this.ctx;
      const r = state.rhythm;
      const enabled = r && r.enabled;

      ctx.save();
      if (enabled) {
        const st = r.hazardStatus;
        const hazColor = st === "ACTIVE" ? "#fb7185" : st === "WARNING" ? "#fbbf24" : "#c4b5fd";
        const hazBg =
          st === "ACTIVE"
            ? "rgba(225, 29, 72, 0.22)"
            : st === "WARNING"
            ? "rgba(245, 158, 11, 0.18)"
            : "rgba(139, 92, 246, 0.14)";

        ctx.fillStyle = hazBg;
        this.roundRect(ctx, x, y, w, h, 8);
        ctx.fill();
        ctx.strokeStyle = hazColor;
        ctx.lineWidth = 1.3;
        ctx.stroke();

        ctx.textAlign = "center";
        ctx.fillStyle = hazColor;
        ctx.font = `800 ${h < 38 ? 9 : 9.5}px Inter, Segoe UI, sans-serif`;
        ctx.fillText(`DAMPERS: ${st}`, x + w * 0.5, y + (h < 38 ? 10 : 13), w - 8);

        const trackX = x + 10;
        const trackW = w - 20;
        const trackY = y + (h < 38 ? 20 : 25);
        const trackH = h < 38 ? 6 : 7;
        ctx.fillStyle = "#0f172a";
        this.roundRect(ctx, trackX, trackY, trackW, trackH, 3);
        ctx.fill();

        const warnX = trackX + (r.warningStartBeat / r.cycleBeats) * trackW;
        const actX = trackX + (r.activeStartBeat / r.cycleBeats) * trackW;
        const endX = trackX + (r.activeEndBeat / r.cycleBeats) * trackW;

        ctx.fillStyle = "rgba(245, 158, 11, 0.45)";
        ctx.fillRect(warnX, trackY, actX - warnX, trackH);
        ctx.fillStyle = "rgba(244, 63, 94, 0.72)";
        ctx.fillRect(actX, trackY, endX - actX, trackH);

        const playX = trackX + (r.measureBeat / r.cycleBeats) * trackW;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(playX - 1.5, trackY - 2, 3, trackH + 4);
      } else {
        ctx.fillStyle = "rgba(15, 23, 42, 0.65)";
        this.roundRect(ctx, x, y, w, h, 8);
        ctx.fill();
        ctx.strokeStyle = "rgba(51, 65, 85, 0.7)";
        ctx.lineWidth = 1.1;
        ctx.stroke();

        ctx.textAlign = "center";
        ctx.fillStyle = "#64748b";
        ctx.font = "700 8.5px Inter, Segoe UI, sans-serif";
        ctx.fillText("DAMPENERS", x + w * 0.5, y + (h < 38 ? 10 : 13));
        ctx.fillStyle = "#94a3b8";
        ctx.font = `700 ${h < 38 ? 10.5 : 11.5}px Inter, Segoe UI, sans-serif`;
        ctx.fillText("CLEAR", x + w * 0.5, y + (h < 38 ? 24 : 29));
      }
      ctx.restore();
    }

    drawHudIconButton(x, y, w, h, label, active, actionId, state) {
      const ctx = this.ctx;
      const hovered = state && state.hoverButtonAction === actionId;
      ctx.save();
      ctx.fillStyle = hovered
        ? "rgba(34, 211, 238, 0.28)"
        : active
        ? "rgba(34, 211, 238, 0.16)"
        : "rgba(30, 41, 59, 0.85)";
      this.roundRect(ctx, x, y, w, h, 7);
      ctx.fill();
      ctx.strokeStyle = hovered
        ? "#67e8f9"
        : active
        ? "rgba(34, 211, 238, 0.65)"
        : "rgba(71, 85, 105, 0.75)";
      ctx.lineWidth = hovered ? 1.6 : 1.2;
      ctx.stroke();

      ctx.fillStyle = "#f1f5f9";
      ctx.font = "700 10px Inter, Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, x + w * 0.5, y + h * 0.5 + 0.5);
      ctx.restore();

      if (!state || state.phase === "PLAYING" || state.phase === "PAUSED") {
        this.hitButtons.push({ x, y, w, h, action: actionId });
      }
    }

    /**
     * Reusable interactive button renderer with hover highlight and hitbox registration.
     */
    drawButton(opts, state) {
      const ctx = this.ctx;
      const { x, y, w, h, label, action, variant, disabled } = opts;
      const hovered = !disabled && state && state.hoverButtonAction === action;
      const v = variant || "secondary";

      ctx.save();
      if (v === "primary") {
        const grad = ctx.createLinearGradient(x, y, x + w, y);
        grad.addColorStop(0, hovered ? "#06b6d4" : "#0891b2");
        grad.addColorStop(1, hovered ? "#67e8f9" : "#22d3ee");
        ctx.fillStyle = grad;
        if (hovered) {
          ctx.shadowColor = "rgba(34, 211, 238, 0.45)";
          ctx.shadowBlur = 14;
        }
        this.roundRect(ctx, x, y, w, h, 10);
        ctx.fill();
        ctx.fillStyle = "#06202c";
        ctx.font = `800 ${opts.fontSize || 13}px Inter, Segoe UI, sans-serif`;
      } else if (v === "accent") {
        ctx.fillStyle = hovered ? "rgba(245, 176, 65, 0.24)" : "rgba(245, 176, 65, 0.14)";
        this.roundRect(ctx, x, y, w, h, 10);
        ctx.fill();
        ctx.strokeStyle = hovered ? "#fde68a" : "#f5b041";
        ctx.lineWidth = hovered ? 1.8 : 1.3;
        ctx.stroke();
        ctx.fillStyle = "#fde68a";
        ctx.font = `700 ${opts.fontSize || 12}px Inter, Segoe UI, sans-serif`;
      } else {
        ctx.fillStyle = disabled
          ? "rgba(15, 23, 42, 0.65)"
          : hovered
          ? "rgba(51, 65, 85, 0.95)"
          : "rgba(30, 41, 59, 0.92)";
        this.roundRect(ctx, x, y, w, h, 10);
        ctx.fill();
        ctx.strokeStyle = disabled ? "#1e293b" : hovered ? "#22d3ee" : "#475569";
        ctx.lineWidth = hovered ? 1.7 : 1.3;
        ctx.stroke();
        ctx.fillStyle = disabled ? "#64748b" : "#e2e8f0";
        ctx.font = `700 ${opts.fontSize || 12}px Inter, Segoe UI, sans-serif`;
      }

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.shadowBlur = 0;
      ctx.fillText(label, x + w * 0.5, y + h * 0.5 + 0.5, w - 16);
      ctx.restore();

      if (!disabled && action) {
        this.hitButtons.push({ x, y, w, h, action });
      }
    }

    drawFooter(state) {
      const ctx = this.ctx;
      const { width, height, layout } = this;
      const fy = height - layout.footerHeight * 0.5;

      ctx.save();
      ctx.fillStyle = "rgba(11, 16, 26, 0.92)";
      ctx.fillRect(0, height - layout.footerHeight, width, layout.footerHeight);

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#94a3b8";
      ctx.font = `500 ${width < 680 ? 10 : 11.5}px Inter, Segoe UI, sans-serif`;

      let msg =
        "NETWORK: INACTIVE (On Boundary)  •  WASD/Arrows or Click Grid to move  •  Step inside to trace  •  Z: Retract  •  P: Pause  •  M: Sound";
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
      ctx.fillText(msg, width * 0.5, fy, width - 24);
      ctx.restore();
    }

    drawOverlay(state) {
      const ctx = this.ctx;
      const { width, height } = this;

      ctx.save();
      ctx.fillStyle = "rgba(6, 9, 15, 0.8)";
      ctx.fillRect(0, 0, width, height);

      if (state.phase === "TITLE") {
        this.drawMainMenuOverlay(state);
      } else if (state.phase === "LEVEL_SELECT") {
        this.drawLevelSelectOverlay(state);
      } else if (state.phase === "INSTRUCTIONS") {
        this.drawInstructionsOverlay(state);
      } else if (state.phase === "LEVEL_INTRO") {
        this.drawLevelIntroOverlay(state);
      } else if (state.phase === "PAUSED") {
        this.drawPauseOverlay(state);
      } else if (state.phase === "LEVEL_COMPLETE") {
        this.drawLevelCompleteOverlay(state);
      } else if (state.phase === "GAME_OVER") {
        this.drawGameOverOverlay(state);
      } else if (state.phase === "VICTORY") {
        this.drawVictoryOverlay(state);
      }

      ctx.restore();
    }

    drawCardShell(cardW, cardH, accentColor) {
      const ctx = this.ctx;
      const cardX = (this.width - cardW) * 0.5;
      const cardY = (this.height - cardH) * 0.5;

      ctx.save();
      ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
      ctx.shadowBlur = 32;
      ctx.fillStyle = "#111827";
      this.roundRect(ctx, cardX, cardY, cardW, cardH, 16);
      ctx.fill();
      ctx.shadowBlur = 0;

      ctx.strokeStyle = accentColor || "rgba(34, 211, 238, 0.55)";
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Subtle inner stage-curtain header sheen
      const sheen = ctx.createLinearGradient(cardX, cardY, cardX, cardY + 90);
      sheen.addColorStop(0, "rgba(34, 211, 238, 0.08)");
      sheen.addColorStop(1, "rgba(17, 24, 39, 0)");
      ctx.fillStyle = sheen;
      this.roundRect(ctx, cardX + 2, cardY + 2, cardW - 4, 90, 14);
      ctx.fill();
      ctx.restore();

      return { cardX, cardY, cx: this.width * 0.5 };
    }

    drawMalletCrest(cx, cy, elapsed) {
      const ctx = this.ctx;
      const pulse = 1 + 0.06 * Math.sin(elapsed * 3.5);
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, 22 * pulse, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(34, 211, 238, 0.12)";
      ctx.fill();
      ctx.strokeStyle = "rgba(34, 211, 238, 0.5)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Crossed mallet shafts
      ctx.lineCap = "round";
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = "#d4a373";
      ctx.beginPath();
      ctx.moveTo(cx - 12, cy + 12);
      ctx.lineTo(cx + 8, cy - 8);
      ctx.moveTo(cx + 12, cy + 12);
      ctx.lineTo(cx - 8, cy - 8);
      ctx.stroke();

      // Glowing mallet heads
      ctx.fillStyle = "#fb7185";
      ctx.beginPath();
      ctx.arc(cx + 9, cy - 9, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#f5b041";
      ctx.beginPath();
      ctx.arc(cx - 9, cy - 9, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    drawMainMenuOverlay(state) {
      const ctx = this.ctx;
      const cardW = Math.min(620, this.width - 28);
      const cardH = Math.min(448, this.height - 28);
      const { cardY, cx } = this.drawCardShell(cardW, cardH, "rgba(34, 211, 238, 0.55)");

      this.drawMalletCrest(cx, cardY + 46, state.elapsed);

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#22d3ee";
      ctx.font = `800 ${this.width < 560 ? 22 : 28}px Inter, Segoe UI, sans-serif`;
      ctx.fillText("MALLET-PITCH PLANIMETER", cx, cardY + 92, cardW - 36);

      ctx.fillStyle = "#f5b041";
      ctx.font = "700 12px Inter, Segoe UI, sans-serif";
      ctx.fillText("PERCUSSION AMPHITHEATER TERRITORY ARCADE", cx, cardY + 118, cardW - 36);

      ctx.fillStyle = "#cbd5e1";
      ctx.font = "400 13px Inter, Segoe UI, sans-serif";
      ctx.fillText(
        "Trace connected boundaries across marimba decks to capture exact target areas.",
        cx,
        cardY + 150,
        cardW - 44
      );

      // Selected stage status pill
      const sp = state.sessionProgress || { completedLevels: [], highestUnlockedIndex: 0 };
      const pillW = Math.min(390, cardW - 56);
      const pillH = 38;
      const pillY = cardY + 174;
      ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
      this.roundRect(ctx, cx - pillW * 0.5, pillY, pillW, pillH, 9);
      ctx.fill();
      ctx.strokeStyle = "rgba(71, 85, 105, 0.7)";
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = "#fde68a";
      ctx.font = "700 12px Inter, Segoe UI, sans-serif";
      ctx.fillText(
        `ACTIVE STAGE ${state.level.id}: ${state.level.name.toUpperCase()}  ·  TARGET ${state.level.targetCells} CELLS`,
        cx,
        pillY + 13,
        pillW - 20
      );
      ctx.fillStyle = "#94a3b8";
      ctx.font = "600 10.5px Inter, Segoe UI, sans-serif";
      ctx.fillText(
        `Campaign Progress: ${sp.completedLevels.length} / ${MPP.Levels.LEVEL_DEFINITIONS.length} Amphitheaters Mastered`,
        cx,
        pillY + 28,
        pillW - 20
      );

      // Action buttons
      const mainBtnW = Math.min(360, cardW - 56);
      const mainBtnH = 46;
      const playY = cardY + 230;
      this.drawButton(
        {
          x: cx - mainBtnW * 0.5,
          y: playY,
          w: mainBtnW,
          h: mainBtnH,
          label: `PLAY STAGE ${state.level.id}  (SPACE)`,
          action: "confirm",
          variant: "primary",
          fontSize: 14
        },
        state
      );

      const gap = 12;
      const halfW = (mainBtnW - gap) * 0.5;
      const row2Y = playY + mainBtnH + 12;
      this.drawButton(
        {
          x: cx - mainBtnW * 0.5,
          y: row2Y,
          w: halfW,
          h: 42,
          label: "LEVEL SELECT",
          action: "openLevelSelect",
          variant: "secondary"
        },
        state
      );
      this.drawButton(
        {
          x: cx - mainBtnW * 0.5 + halfW + gap,
          y: row2Y,
          w: halfW,
          h: 42,
          label: "HOW TO PLAY",
          action: "openInstructions",
          variant: "secondary"
        },
        state
      );

      const row3Y = row2Y + 54;
      this.drawButton(
        {
          x: cx - mainBtnW * 0.5,
          y: row3Y,
          w: mainBtnW,
          h: 38,
          label: `SOUND: ${state.muted ? "OFF (MUTE)" : "ON (WEB AUDIO MARIMBA)"}  ·  [M]`,
          action: "toggleMute",
          variant: state.muted ? "secondary" : "accent",
          fontSize: 11.5
        },
        state
      );

      ctx.fillStyle = "#64748b";
      ctx.font = "600 11px Inter, Segoe UI, sans-serif";
      ctx.fillText(
        "WASD / Arrows / Mouse to Move  •  TAB / 1–5 Switch Nodes  •  Z Retract  •  P Pause",
        cx,
        cardY + cardH - 20,
        cardW - 36
      );
    }

    drawLevelSelectOverlay(state) {
      const ctx = this.ctx;
      const defs = MPP.Levels.LEVEL_DEFINITIONS;
      const sp = state.sessionProgress || { completedLevels: [], highestUnlockedIndex: 0 };
      const cardW = Math.min(720, this.width - 28);
      const cardH = Math.min(470, this.height - 28);
      const { cardX, cardY, cx } = this.drawCardShell(cardW, cardH, "rgba(34, 211, 238, 0.55)");

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#22d3ee";
      ctx.font = "800 22px Inter, Segoe UI, sans-serif";
      ctx.fillText("AMPHITHEATER STAGE SELECT", cx, cardY + 38);

      ctx.fillStyle = "#94a3b8";
      ctx.font = "500 12px Inter, Segoe UI, sans-serif";
      ctx.fillText("Choose any unlocked percussion amphitheater to begin your performance.", cx, cardY + 62);

      const listX = cardX + 26;
      const listW = cardW - 52;
      const startY = cardY + 84;
      const rowH = Math.min(58, (cardH - 160) / defs.length - 6);

      defs.forEach((def, idx) => {
        const ry = startY + idx * (rowH + 7);
        const unlocked = idx <= sp.highestUnlockedIndex;
        const completed = sp.completedLevels.includes(def.id);
        const selected = idx === state.levelIndex;
        const action = unlocked ? `selectLevel:${idx}` : null;
        const hovered = unlocked && state.hoverButtonAction === action;

        ctx.save();
        ctx.fillStyle = hovered
          ? "rgba(34, 211, 238, 0.16)"
          : selected
          ? "rgba(34, 211, 238, 0.1)"
          : unlocked
          ? "rgba(15, 23, 42, 0.85)"
          : "rgba(15, 23, 42, 0.45)";
        this.roundRect(ctx, listX, ry, listW, rowH, 10);
        ctx.fill();
        ctx.strokeStyle = hovered
          ? "#22d3ee"
          : completed
          ? "rgba(52, 211, 153, 0.65)"
          : selected
          ? "rgba(34, 211, 238, 0.5)"
          : unlocked
          ? "#334155"
          : "#1e293b";
        ctx.lineWidth = hovered ? 1.8 : 1.2;
        ctx.stroke();

        // Stage number badge
        ctx.fillStyle = completed ? "#34d399" : unlocked ? "#22d3ee" : "#475569";
        ctx.font = "800 12px Inter, Segoe UI, sans-serif";
        ctx.textAlign = "left";
        ctx.fillText(`STAGE ${def.id}`, listX + 16, ry + rowH * 0.35);

        ctx.fillStyle = unlocked ? "#f8fafc" : "#64748b";
        ctx.font = "700 13.5px Inter, Segoe UI, sans-serif";
        ctx.fillText(def.name, listX + 86, ry + rowH * 0.35, listW - 240);

        // Mechanics tags line
        const tags = [`${def.cols}×${def.rows} GRID`, `TARGET: ${def.targetCells} CELLS`];
        const nodes = def.networkConfig ? def.networkConfig.nodeCount : 2;
        tags.push(`${nodes}-NODE NET`);
        if (def.tideConfig && def.tideConfig.enabled) tags.push("TIDE CURRENTS");
        if (def.offBeatDampers && def.offBeatDampers.enabled) tags.push(`OFF-BEAT DAMPERS`);

        ctx.fillStyle = unlocked ? "#94a3b8" : "#475569";
        ctx.font = "600 10.5px Inter, Segoe UI, sans-serif";
        ctx.fillText(tags.join("  ·  "), listX + 16, ry + rowH * 0.72, listW - 140);

        // Right status badge
        ctx.textAlign = "right";
        ctx.fillStyle = completed ? "#34d399" : unlocked ? "#fde68a" : "#64748b";
        ctx.font = "800 11.5px Inter, Segoe UI, sans-serif";
        ctx.fillText(
          completed ? "✓ COMPLETED" : unlocked ? "PLAY →" : "LOCKED",
          listX + listW - 16,
          ry + rowH * 0.5
        );
        ctx.restore();

        if (unlocked) {
          this.hitButtons.push({ x: listX, y: ry, w: listW, h: rowH, action });
        }
      });

      const botY = cardY + cardH - 58;
      const lsSpan = Math.min(360, cardW - 44);
      const lsGap = 12;
      const lsW = (lsSpan - lsGap) * 0.5;
      const lsLeft = cx - lsSpan * 0.5;
      this.drawButton(
        {
          x: lsLeft,
          y: botY,
          w: lsW,
          h: 40,
          label: "← MAIN MENU (ESC)",
          action: "backToMenu",
          variant: "secondary"
        },
        state
      );
      this.drawButton(
        {
          x: lsLeft + lsW + lsGap,
          y: botY,
          w: lsW,
          h: 40,
          label: `PLAY STAGE ${state.level.id} →`,
          action: "startSelectedStage",
          variant: "primary"
        },
        state
      );
    }

    drawInstructionsOverlay(state) {
      const ctx = this.ctx;
      const cardW = Math.min(760, this.width - 28);
      const cardH = Math.min(485, this.height - 28);
      const { cardX, cardY, cx } = this.drawCardShell(cardW, cardH, "rgba(34, 211, 238, 0.55)");

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#22d3ee";
      ctx.font = "800 22px Inter, Segoe UI, sans-serif";
      ctx.fillText("HOW TO PLAY & CONTROLS GUIDE", cx, cardY + 36);

      const pad = 24;
      const colGap = 18;
      const colW = (cardW - pad * 2 - colGap) * 0.5;
      const panelY = cardY + 62;
      const panelH = cardH - 134;

      // Left Panel: Rules & Mechanics
      ctx.save();
      ctx.fillStyle = "rgba(15, 23, 42, 0.8)";
      this.roundRect(ctx, cardX + pad, panelY, colW, panelH, 12);
      ctx.fill();
      ctx.strokeStyle = "rgba(51, 65, 85, 0.85)";
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.textAlign = "left";
      ctx.fillStyle = "#f5b041";
      ctx.font = "800 12px Inter, Segoe UI, sans-serif";
      ctx.fillText("PERFORMANCE RULES", cardX + pad + 16, panelY + 22);

      const rules = [
        ["1. Trace From Borders", "Start on any amber border or stone edge. Step into open rosewood tiles to draw a glowing cyan path."],
        ["2. Close & Capture Exact Area", "Return to a border node to seal the polygon. Match the EXACT Target cells — overshooting is rejected!"],
        ["3. Multi-Node Planimeters", "In Stages 3 & 5, position N1–N5 around territory within link span limits, then press SPACE to seal."],
        ["4. Tides & Off-Beat Dampers", "Tides boost/slow speed and nudge idle border nodes. Clear violet zones before dampers lock crimson!"]
      ];
      let ry = panelY + 46;
      const lineStep = Math.max(54, (panelH - 54) / rules.length);
      for (const [heading, desc] of rules) {
        ctx.fillStyle = "#e2e8f0";
        ctx.font = "700 11.5px Inter, Segoe UI, sans-serif";
        ctx.fillText(heading, cardX + pad + 16, ry, colW - 32);

        ctx.fillStyle = "#94a3b8";
        ctx.font = "400 10.5px Inter, Segoe UI, sans-serif";
        this.drawWrappedText(desc, cardX + pad + 16, ry + 16, colW - 32, 14);
        ry += lineStep;
      }

      // Right Panel: Keyboard & Mouse Controls
      const rightX = cardX + pad + colW + colGap;
      ctx.fillStyle = "rgba(15, 23, 42, 0.8)";
      this.roundRect(ctx, rightX, panelY, colW, panelH, 12);
      ctx.fill();
      ctx.strokeStyle = "rgba(51, 65, 85, 0.85)";
      ctx.stroke();

      ctx.fillStyle = "#22d3ee";
      ctx.font = "800 12px Inter, Segoe UI, sans-serif";
      ctx.fillText("KEYBOARD & MOUSE CONTROLS", rightX + 16, panelY + 22);

      const bindings = [
        ["WASD / ARROWS", "Move mallet or active node along grid edges"],
        ["CLICK / DRAG", "Pathfind along grid · Click node to switch"],
        ["SPACE / ENTER", "Seal multi-node polygon or confirm screens"],
        ["TAB / 1 – 5", "Cycle or select specific network node"],
        ["Z / BACKSPACE", "Retract last active trace step cleanly"],
        ["P / ESC", "Pause game or close menus"],
        ["R", "Quick-restart current stage"],
        ["M", "Toggle Web Audio marimba sound ON/OFF"]
      ];
      let by = panelY + 46;
      const bStep = Math.max(30, (panelH - 56) / bindings.length);
      for (const [keyLabel, actionDesc] of bindings) {
        ctx.fillStyle = "rgba(30, 41, 59, 0.95)";
        this.roundRect(ctx, rightX + 16, by - 9, 98, 20, 5);
        ctx.fill();
        ctx.strokeStyle = "#475569";
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.textAlign = "center";
        ctx.fillStyle = "#fde68a";
        ctx.font = "700 9.5px Inter, Segoe UI, sans-serif";
        ctx.fillText(keyLabel, rightX + 16 + 49, by + 1, 90);

        ctx.textAlign = "left";
        ctx.fillStyle = "#cbd5e1";
        ctx.font = "500 10.5px Inter, Segoe UI, sans-serif";
        ctx.fillText(actionDesc, rightX + 124, by + 1, colW - 138);
        by += bStep;
      }
      ctx.restore();

      const botY = cardY + cardH - 54;
      const fromGame = state.instructionsReturnPhase === "PLAYING" || state.instructionsReturnPhase === "PAUSED";
      const totalSpan = Math.min(460, cardW - 44);
      const bGap = 10;
      const bW = (totalSpan - bGap * 2) / 3;
      const bLeft = cx - totalSpan * 0.5;
      this.drawButton(
        {
          x: bLeft,
          y: botY,
          w: bW,
          h: 38,
          label: fromGame ? "← RESUME" : "← BACK (ESC)",
          action: "closeInstructions",
          variant: "secondary"
        },
        state
      );
      this.drawButton(
        {
          x: bLeft + bW + bGap,
          y: botY,
          w: bW,
          h: 38,
          label: `SOUND: ${state.muted ? "OFF" : "ON"} (M)`,
          action: "toggleMute",
          variant: state.muted ? "secondary" : "accent"
        },
        state
      );
      this.drawButton(
        {
          x: bLeft + (bW + bGap) * 2,
          y: botY,
          w: bW,
          h: 38,
          label: fromGame ? "MAIN MENU" : `PLAY STAGE ${state.level.id}`,
          action: fromGame ? "backToMenu" : "startSelectedStage",
          variant: "primary"
        },
        state
      );
    }

    drawLevelIntroOverlay(state) {
      const ctx = this.ctx;
      const lvl = state.level;
      const cardW = Math.min(580, this.width - 28);
      const cardH = Math.min(390, this.height - 28);
      const { cardX, cardY, cx } = this.drawCardShell(cardW, cardH, "rgba(245, 176, 65, 0.6)");

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#f5b041";
      ctx.font = "800 12px Inter, Segoe UI, sans-serif";
      ctx.fillText(`STAGE ${lvl.id} OF ${MPP.Levels.LEVEL_DEFINITIONS.length}  ·  STAGE BRIEFING`, cx, cardY + 38);

      ctx.fillStyle = "#f8fafc";
      ctx.font = `800 ${this.width < 560 ? 20 : 25}px Inter, Segoe UI, sans-serif`;
      ctx.fillText(lvl.name.toUpperCase(), cx, cardY + 70, cardW - 44);

      ctx.fillStyle = "#22d3ee";
      ctx.font = "600 12.5px Inter, Segoe UI, sans-serif";
      ctx.fillText(lvl.subtitle || "Exact Territory Performance", cx, cardY + 98, cardW - 44);

      // Mechanics badges row
      const nodes = lvl.networkConfig ? lvl.networkConfig.nodeCount : 2;
      const badges = [
        { k: "EXACT TARGET", v: `${lvl.targetCells} CELLS`, c: "#fde68a" },
        { k: "PLANIMETER", v: `${nodes} NODES`, c: "#67e8f9" },
        { k: "TIDE CURRENT", v: lvl.tideConfig && lvl.tideConfig.enabled ? `${lvl.tideConfig.floodDuration}s CYCLE` : "CALM", c: "#7dd3fc" },
        { k: "DAMPENERS", v: lvl.offBeatDampers && lvl.offBeatDampers.enabled ? `${lvl.bpm} BPM` : "NONE", c: "#fda4af" }
      ];
      const gap = 10;
      const bw = (cardW - 56 - gap * (badges.length - 1)) / badges.length;
      const by = cardY + 132;
      badges.forEach((b, i) => {
        const bx = cardX + 28 + i * (bw + gap);
        ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
        this.roundRect(ctx, bx, by, bw, 58, 9);
        ctx.fill();
        ctx.strokeStyle = "rgba(71, 85, 105, 0.75)";
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = "#94a3b8";
        ctx.font = "700 9px Inter, Segoe UI, sans-serif";
        ctx.fillText(b.k, bx + bw * 0.5, by + 19, bw - 8);

        ctx.fillStyle = b.c;
        ctx.font = "800 13px Inter, Segoe UI, sans-serif";
        ctx.fillText(b.v, bx + bw * 0.5, by + 40, bw - 8);
      });

      const tips = [
        "Trace loops from the outer amber boundary and return cleanly without overshooting 12 cells.",
        "Tide currents reverse every 6s between FLOOD and EBB — use tailwinds to sweep faster!",
        "Reposition all 4 nodes (TAB / 1–4 / Click) into a closed shape or trace loops around corners.",
        "Watch the rhythmic beat bar: purple dampers flash amber before locking crimson off-beat!",
        "Combine 5-node shaping, reversing tides, and off-beat damper timing to claim 36 exact cells."
      ];
      ctx.fillStyle = "#cbd5e1";
      ctx.font = "500 12.5px Inter, Segoe UI, sans-serif";
      this.drawWrappedText(tips[state.levelIndex] || tips[0], cx, cardY + 232, cardW - 72, 18);

      const botY = cardY + cardH - 64;
      const introSpan = Math.min(392, cardW - 44);
      const introGap = 12;
      const introSecW = Math.round((introSpan - introGap) * 0.37);
      const introPriW = introSpan - introGap - introSecW;
      const introLeft = cx - introSpan * 0.5;
      this.drawButton(
        { x: introLeft, y: botY, w: introSecW, h: 42, label: "MAIN MENU", action: "backToMenu", variant: "secondary" },
        state
      );
      this.drawButton(
        { x: introLeft + introSecW + introGap, y: botY, w: introPriW, h: 42, label: "BEGIN STAGE → (SPACE)", action: "beginStage", variant: "primary" },
        state
      );
    }

    drawPauseOverlay(state) {
      const ctx = this.ctx;
      const cardW = Math.min(540, this.width - 28);
      const cardH = Math.min(390, this.height - 28);
      const { cardX, cardY, cx } = this.drawCardShell(cardW, cardH, "rgba(34, 211, 238, 0.55)");

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#22d3ee";
      ctx.font = "800 24px Inter, Segoe UI, sans-serif";
      ctx.fillText("PERFORMANCE PAUSED", cx, cardY + 42);

      ctx.fillStyle = "#f5b041";
      ctx.font = "600 12.5px Inter, Segoe UI, sans-serif";
      ctx.fillText(`Stage ${state.level.id}: ${state.level.name}`, cx, cardY + 70);

      // Current progress box
      const boxW = cardW - 56;
      ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
      this.roundRect(ctx, cardX + 28, cardY + 94, boxW, 66, 10);
      ctx.fill();
      ctx.strokeStyle = "rgba(71, 85, 105, 0.7)";
      ctx.lineWidth = 1;
      ctx.stroke();

      const stats = [
        ["CAPTURED", `${state.capturedCount} / ${state.level.targetCells}`],
        ["REMAINING", `${state.remainingCells} CELLS`],
        ["LIVES", `${state.integrity} / ${state.maxIntegrity}`],
        ["SCORE", String(state.score)]
      ];
      const sw = boxW / stats.length;
      stats.forEach(([k, v], i) => {
        const sx = cardX + 28 + sw * (i + 0.5);
        ctx.fillStyle = "#94a3b8";
        ctx.font = "700 9px Inter, Segoe UI, sans-serif";
        ctx.fillText(k, sx, cardY + 115);
        ctx.fillStyle = "#fde68a";
        ctx.font = "800 14px Inter, Segoe UI, sans-serif";
        ctx.fillText(v, sx, cardY + 139);
      });

      ctx.fillStyle = "#94a3b8";
      ctx.font = "500 11.5px Inter, Segoe UI, sans-serif";
      ctx.fillText("WASD/Arrows or Click: Move  ·  Space: Capture  ·  Tab/1–5: Node  ·  Z: Retract", cx, cardY + 186, boxW);

      const btnW = Math.min(340, cardW - 56);
      this.drawButton(
        { x: cx - btnW * 0.5, y: cardY + 210, w: btnW, h: 44, label: "RESUME PERFORMANCE (SPACE / P)", action: "confirm", variant: "primary" },
        state
      );

      const halfW = (btnW - 12) * 0.5;
      this.drawButton(
        { x: cx - btnW * 0.5, y: cardY + 266, w: halfW, h: 38, label: `SOUND: ${state.muted ? "OFF" : "ON"} (M)`, action: "toggleMute", variant: state.muted ? "secondary" : "accent" },
        state
      );
      this.drawButton(
        { x: cx - btnW * 0.5 + halfW + 12, y: cardY + 266, w: halfW, h: 38, label: "CONTROLS GUIDE", action: "openInstructions", variant: "secondary" },
        state
      );

      this.drawButton(
        { x: cx - btnW * 0.5, y: cardY + 316, w: halfW, h: 38, label: "RESTART STAGE", action: "replayLevel", variant: "secondary" },
        state
      );
      this.drawButton(
        { x: cx - btnW * 0.5 + halfW + 12, y: cardY + 316, w: halfW, h: 38, label: "MAIN MENU", action: "backToMenu", variant: "secondary" },
        state
      );
    }

    drawLevelCompleteOverlay(state) {
      const ctx = this.ctx;
      const sp = state.sessionProgress || { completedLevels: [] };
      const cardW = Math.min(560, this.width - 28);
      const cardH = Math.min(365, this.height - 28);
      const { cardX, cardY, cx } = this.drawCardShell(cardW, cardH, "rgba(52, 211, 153, 0.7)");

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#34d399";
      ctx.font = "800 24px Inter, Segoe UI, sans-serif";
      ctx.fillText(`STAGE ${state.level.id} COMPLETED!`, cx, cardY + 46);

      ctx.fillStyle = "#fde68a";
      ctx.font = "600 13px Inter, Segoe UI, sans-serif";
      ctx.fillText(`${state.level.name} — Exact Target Resonated`, cx, cardY + 76);

      const boxW = cardW - 56;
      ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
      this.roundRect(ctx, cardX + 28, cardY + 104, boxW, 74, 10);
      ctx.fill();
      ctx.strokeStyle = "rgba(52, 211, 153, 0.45)";
      ctx.lineWidth = 1;
      ctx.stroke();

      const metrics = [
        ["CAPTURED", `${state.capturedCount} / ${state.level.targetCells}`],
        ["SCORE", String(state.score)],
        ["EXACT CONTRACTS", String(state.exactMatches)],
        ["CAMPAIGN", `${sp.completedLevels.length} / ${MPP.Levels.LEVEL_DEFINITIONS.length}`]
      ];
      const cw = boxW / metrics.length;
      metrics.forEach(([k, v], i) => {
        const mx = cardX + 28 + cw * (i + 0.5);
        ctx.fillStyle = "#94a3b8";
        ctx.font = "700 9px Inter, Segoe UI, sans-serif";
        ctx.fillText(k, mx, cardY + 127);
        ctx.fillStyle = "#f8fafc";
        ctx.font = "800 15px Inter, Segoe UI, sans-serif";
        ctx.fillText(v, mx, cardY + 153);
      });

      ctx.fillStyle = "#cbd5e1";
      ctx.font = "500 12.5px Inter, Segoe UI, sans-serif";
      ctx.fillText("Next percussion amphitheater unlocked! Press SPACE or click Next Level.", cx, cardY + 216, boxW);

      const btnY = cardY + cardH - 68;
      const lcSpan = Math.min(448, cardW - 44);
      const lcGap = 10;
      const lcSideW = Math.round((lcSpan - lcGap * 2) * 0.28);
      const lcPriW = lcSpan - lcGap * 2 - lcSideW * 2;
      const lcLeft = cx - lcSpan * 0.5;
      this.drawButton({ x: lcLeft, y: btnY, w: lcSideW, h: 42, label: "MAIN MENU", action: "backToMenu", variant: "secondary" }, state);
      this.drawButton({ x: lcLeft + lcSideW + lcGap, y: btnY, w: lcSideW, h: 42, label: "REPLAY LEVEL", action: "replayLevel", variant: "secondary" }, state);
      this.drawButton({ x: lcLeft + (lcSideW + lcGap) * 2, y: btnY, w: lcPriW, h: 42, label: "NEXT LEVEL →", action: "nextLevel", variant: "primary" }, state);
    }

    drawGameOverOverlay(state) {
      const ctx = this.ctx;
      const cardW = Math.min(540, this.width - 28);
      const cardH = Math.min(350, this.height - 28);
      const { cardX, cardY, cx } = this.drawCardShell(cardW, cardH, "rgba(251, 113, 133, 0.7)");

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#fb7185";
      ctx.font = "800 25px Inter, Segoe UI, sans-serif";
      ctx.fillText("MALLETS SHATTERED", cx, cardY + 48);

      ctx.fillStyle = "#f5b041";
      ctx.font = "600 13px Inter, Segoe UI, sans-serif";
      ctx.fillText(`Stage ${state.level.id}: ${state.level.name}`, cx, cardY + 78);

      const boxW = cardW - 56;
      ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
      this.roundRect(ctx, cardX + 28, cardY + 106, boxW, 70, 10);
      ctx.fill();
      ctx.strokeStyle = "rgba(251, 113, 133, 0.4)";
      ctx.lineWidth = 1;
      ctx.stroke();

      const stats = [
        ["CAPTURED", `${state.capturedCount} / ${state.level.targetCells}`],
        ["FINAL SCORE", String(state.score)],
        ["EXACT CONTRACTS", String(state.exactMatches)]
      ];
      const cw = boxW / stats.length;
      stats.forEach(([k, v], i) => {
        const mx = cardX + 28 + cw * (i + 0.5);
        ctx.fillStyle = "#94a3b8";
        ctx.font = "700 9px Inter, Segoe UI, sans-serif";
        ctx.fillText(k, mx, cardY + 128);
        ctx.fillStyle = "#ffe4e6";
        ctx.font = "800 15px Inter, Segoe UI, sans-serif";
        ctx.fillText(v, mx, cardY + 152);
      });

      ctx.fillStyle = "#cbd5e1";
      ctx.font = "400 12.5px Inter, Segoe UI, sans-serif";
      ctx.fillText("Your planimeter trace absorbed too many acoustic impacts.", cx, cardY + 214, boxW);

      const btnY = cardY + cardH - 68;
      const goSpan = Math.min(376, cardW - 44);
      const goGap = 12;
      const goSecW = Math.round((goSpan - goGap) * 0.4);
      const goPriW = goSpan - goGap - goSecW;
      const goLeft = cx - goSpan * 0.5;
      this.drawButton({ x: goLeft, y: btnY, w: goSecW, h: 42, label: "MAIN MENU", action: "backToMenu", variant: "secondary" }, state);
      this.drawButton({ x: goLeft + goSecW + goGap, y: btnY, w: goPriW, h: 42, label: "RETRY STAGE (SPACE / R)", action: "confirm", variant: "primary" }, state);
    }

    drawVictoryOverlay(state) {
      const ctx = this.ctx;
      const sp = state.sessionProgress || { completedLevels: [] };
      const stats = state.sessionStats || { totalPlayTime: 0, totalCapturedCells: 0, hazardHits: 0 };
      const cardW = Math.min(640, this.width - 28);
      const cardH = Math.min(450, this.height - 28);
      const { cardY, cx } = this.drawCardShell(cardW, cardH, "rgba(245, 176, 65, 0.8)");

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#fde68a";
      ctx.font = `800 ${this.width < 560 ? 20 : 25}px Inter, Segoe UI, sans-serif`;
      ctx.fillText("GRAND AMPHITHEATER MASTERED!", cx, cardY + 46);

      ctx.fillStyle = "#22d3ee";
      ctx.font = "700 12.5px Inter, Segoe UI, sans-serif";
      ctx.fillText("ALL FIVE AMPHITHEATERS RESONATED — MASTER PLANIMETRIST!", cx, cardY + 76, cardW - 36);

      ctx.fillStyle = "#cbd5e1";
      ctx.font = "400 12.5px Inter, Segoe UI, sans-serif";
      ctx.fillText(
        "You conquered multi-node networks, reversing tides, and off-beat dampeners.",
        cx,
        cardY + 110,
        cardW - 44
      );

      // Stage mastery pills
      const defs = MPP.Levels.LEVEL_DEFINITIONS;
      const pillGap = 8;
      const pillW = Math.min(108, (cardW - 56 - (defs.length - 1) * pillGap) / defs.length);
      const totalW = defs.length * pillW + (defs.length - 1) * pillGap;
      const startX = cx - totalW * 0.5;
      const pillY = cardY + 144;
      const pillH = 48;

      defs.forEach((def, idx) => {
        const completed = sp.completedLevels.includes(def.id);
        const px = startX + idx * (pillW + pillGap);
        ctx.fillStyle = completed ? "rgba(52, 211, 153, 0.14)" : "rgba(30, 41, 59, 0.8)";
        this.roundRect(ctx, px, pillY, pillW, pillH, 8);
        ctx.fill();
        ctx.strokeStyle = completed ? "#34d399" : "#475569";
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.fillStyle = "#f8fafc";
        ctx.font = "700 10.5px Inter, Segoe UI, sans-serif";
        ctx.fillText(`STAGE ${def.id}`, px + pillW * 0.5, pillY + 16);
        ctx.fillStyle = completed ? "#34d399" : "#94a3b8";
        ctx.font = "700 9.5px Inter, Segoe UI, sans-serif";
        ctx.fillText(completed ? `✓ ${def.targetCells} CELLS` : `${def.targetCells} CELLS`, px + pillW * 0.5, pillY + 33);
      });

      // Performance Summary
      const sumW = cardW - 56;
      const sumH = 74;
      const sumX = cx - sumW * 0.5;
      const sumY = cardY + 216;
      const secs = Math.round(stats.totalPlayTime || 0);
      const mm = String(Math.floor(secs / 60)).padStart(2, "0");
      const ss = String(secs % 60).padStart(2, "0");

      ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
      this.roundRect(ctx, sumX, sumY, sumW, sumH, 10);
      ctx.fill();
      ctx.strokeStyle = "rgba(71, 85, 105, 0.75)";
      ctx.lineWidth = 1;
      ctx.stroke();

      const metrics = [
        { label: "FINAL SCORE", val: String(state.score) },
        { label: "STAGES", val: `${sp.completedLevels.length} / ${defs.length}` },
        { label: "CELLS CAPTURED", val: String(stats.totalCapturedCells || state.capturedCount) },
        { label: "EXACT CONTRACTS", val: String(state.exactMatches) },
        { label: "TIME / HITS", val: `${mm}:${ss} · ${stats.hazardHits || 0}` }
      ];
      const colW = sumW / metrics.length;
      metrics.forEach((m, i) => {
        const mx = sumX + colW * (i + 0.5);
        ctx.fillStyle = "#94a3b8";
        ctx.font = "700 9px Inter, Segoe UI, sans-serif";
        ctx.fillText(m.label, mx, sumY + 24, colW - 8);
        ctx.fillStyle = "#fde68a";
        ctx.font = "800 14px Inter, Segoe UI, sans-serif";
        ctx.fillText(m.val, mx, sumY + 48, colW - 8);
      });

      const btnY = cardY + cardH - 68;
      const vSpan = Math.min(468, cardW - 44);
      const vGap = 10;
      const vMenuW = Math.round((vSpan - vGap * 2) * 0.27);
      const vResW = Math.round((vSpan - vGap * 2) * 0.33);
      const vPlayW = vSpan - vGap * 2 - vMenuW - vResW;
      const vLeft = cx - vSpan * 0.5;
      this.drawButton({ x: vLeft, y: btnY, w: vMenuW, h: 42, label: "MAIN MENU", action: "backToMenu", variant: "secondary" }, state);
      this.drawButton({ x: vLeft + vMenuW + vGap, y: btnY, w: vResW, h: 42, label: "RESTART GAME", action: "restartGame", variant: "secondary" }, state);
      this.drawButton({ x: vLeft + vMenuW + vResW + vGap * 2, y: btnY, w: vPlayW, h: 42, label: "PLAY AGAIN →", action: "playAgain", variant: "primary" }, state);
    }

    drawWrappedText(text, x, y, maxWidth, lineHeight) {
      const ctx = this.ctx;
      const words = String(text).split(/\s+/);
      let line = "";
      let curY = y;
      for (const word of words) {
        const test = line ? `${line} ${word}` : word;
        if (ctx.measureText(test).width > maxWidth && line) {
          ctx.fillText(line, x, curY);
          line = word;
          curY += lineHeight;
        } else {
          line = test;
        }
      }
      if (line) {
        ctx.fillText(line, x, curY);
      }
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
