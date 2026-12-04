(function (global) {
  "use strict";

  const MPP = (global.MPP = global.MPP || {});

  class Game {
    constructor(renderer, input, audio) {
      this.renderer = renderer;
      this.input = input;
      this.audio = audio;

      this.state = {
        phase: "TITLE",
        levelIndex: 0,
        level: null,
        score: 0,
        combo: 1,
        exactMatches: 0,
        exactTargetIdx: 0,
        currentExactTarget: 6,
        integrity: 3,
        maxIntegrity: 3,
        capturedCount: 0,
        remainingCells: 12,
        activeTrace: [],
        network: {
          anchorNode: { x: 0, y: 0 },
          anchorRenderPos: { x: 0, y: 0 },
          traceState: "INACTIVE",
          invalidTimer: 0,
          invalidMessage: "",
          invalidSegment: null,
          invalidGhostTrace: []
        },
        autoPath: [],
        hoverNode: null,
        previewPath: [],
        previewValid: true,
        player: {
          gridNode: { x: 0, y: 0 },
          fromNode: { x: 0, y: 0 },
          targetNode: { x: 0, y: 0 },
          renderPos: { x: 0, y: 0 },
          moveProgress: 0,
          moving: false,
          moveSpeed: 9.5,
          activeStepSpeed: 9.5,
          tiltAngle: -Math.PI * 0.25,
          targetTiltAngle: -Math.PI * 0.25,
          strikePulse: 0,
          invulnTimer: 0,
          recoveryTimer: 0,
          bufferedDir: null
        },
        rhythm: {
          enabled: false,
          cycleBeats: 6,
          measureBeat: 0,
          warningStartBeat: 2.0,
          activeStartBeat: 3.5,
          activeEndBeat: 5.5,
          hazardStatus: "OPEN"
        },
        sweepers: [],
        pulseRings: [],
        tide: {
          enabled: false,
          phase: "NONE",
          dx: 0,
          dy: 0,
          label: "",
          timer: 0,
          duration: 6,
          remaining: 6,
          progress: 0,
          warning: false,
          reversalFlash: 0,
          driftTimer: 0,
          driftInterval: 1.8
        },
        sessionProgress: {
          completedLevels: [],
          highestUnlockedIndex: 0
        },
        sessionStats: {
          totalPlayTime: 0,
          totalCapturedCells: 0,
          hazardHits: 0
        },
        levelCompleteGuardTimer: 0,
        instructionsReturnPhase: "TITLE",
        hoverButtonAction: null,
        transitionAlpha: 0,
        dampersActive: false,
        damperWarning: false,
        beatTimer: 0,
        beatCount: 0,
        beatProgress: 0,
        elapsed: 0,
        shakeTime: 0,
        shakeIntensity: 0,
        exactFlashTimer: 0,
        lastCaptureSummary: "",
        particles: [],
        floatingTexts: [],
        muted: false
      };

      this.loadSessionProgress();
      this.loadLevel(0, false);
    }

    loadSessionProgress() {
      const sp = this.state.sessionProgress;
      try {
        const raw = global.sessionStorage && global.sessionStorage.getItem("mpp_session_progress");
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed.completedLevels)) {
            sp.completedLevels = parsed.completedLevels.filter((n) => Number.isInteger(n));
          }
          if (Number.isInteger(parsed.highestUnlockedIndex)) {
            sp.highestUnlockedIndex = Math.max(
              0,
              Math.min(MPP.Levels.LEVEL_DEFINITIONS.length - 1, parsed.highestUnlockedIndex)
            );
          }
        }
      } catch (_err) {
        // Ignore storage restrictions
      }
    }

    saveSessionProgress() {
      try {
        if (global.sessionStorage) {
          global.sessionStorage.setItem(
            "mpp_session_progress",
            JSON.stringify(this.state.sessionProgress)
          );
        }
      } catch (_err) {
        // Ignore storage restrictions
      }
    }

    isLevelUnlocked(index) {
      return index >= 0 && index <= this.state.sessionProgress.highestUnlockedIndex;
    }

    isLevelCompleted(levelId) {
      return this.state.sessionProgress.completedLevels.includes(levelId);
    }

    markLevelCompleted(levelIndex, levelId) {
      const sp = this.state.sessionProgress;
      if (!sp.completedLevels.includes(levelId)) {
        sp.completedLevels.push(levelId);
      }
      const maxIdx = MPP.Levels.LEVEL_DEFINITIONS.length - 1;
      if (levelIndex + 1 > sp.highestUnlockedIndex && levelIndex + 1 <= maxIdx) {
        sp.highestUnlockedIndex = levelIndex + 1;
      }
      this.saveSessionProgress();
    }

    loadLevel(levelIndex, keepScore) {
      const level = MPP.Levels.createLevelInstance(levelIndex);
      const s = this.state;

      s.levelIndex = levelIndex;
      s.level = level;
      if (!keepScore) {
        s.score = 0;
        s.exactMatches = 0;
      }
      s.combo = 1;
      s.exactTargetIdx = 0;
      s.currentExactTarget = level.exactTargets[0];
      s.integrity = s.maxIntegrity;
      s.capturedCount = 0;
      s.remainingCells = level.targetCells;
      s.activeTrace = [];
      s.autoPath = [];
      s.previewPath = [];
      s.previewValid = true;
      s.dampersActive = false;
      s.damperWarning = false;
      s.beatTimer = 0;
      s.beatCount = 0;
      s.beatProgress = 0;
      s.shakeTime = 0;
      s.exactFlashTimer = 0;
      s.lastCaptureSummary = "";
      s.particles = [];
      s.floatingTexts = [];
      s.pulseRings = [];

      let spawn = level.spawnNode;
      if (!MPP.Collision.isSafeBoundaryNode(level.grid, spawn.x, spawn.y, false)) {
        spawn = MPP.Collision.findSafeSpawnNode(level.grid, false);
      }

      const anchor = MPP.Collision.findAdjacentSafeNode(level.grid, spawn, false);
      const nCfg = level.networkConfig;
      if (nCfg && nCfg.nodeCount > 2) {
        const nodes = nCfg.initialNodes.map((n) => ({
          x: n.x,
          y: n.y,
          renderX: n.x,
          renderY: n.y
        }));
        const activeIdx = Math.max(0, Math.min(nodes.length - 1, nCfg.defaultActiveIndex || 0));
        spawn = { x: nodes[activeIdx].x, y: nodes[activeIdx].y };
        const neighborIdx = activeIdx > 0 ? activeIdx - 1 : 1;
        s.network = {
          mode: "MULTI_NODE",
          nodeCount: nodes.length,
          nodes,
          connections: nCfg.connections.map((c) => c.slice()),
          activeNodeIndex: activeIdx,
          tracingNodeIndex: null,
          maxSpan: nCfg.maxSpan || 7,
          previewEvaluation: null,
          anchorNode: { x: nodes[neighborIdx].x, y: nodes[neighborIdx].y },
          anchorRenderPos: { x: nodes[neighborIdx].x, y: nodes[neighborIdx].y },
          traceState: "INACTIVE",
          invalidTimer: 0,
          invalidMessage: "",
          invalidSegment: null,
          invalidGhostTrace: []
        };
      } else {
        s.network = {
          mode: "TWO_NODE",
          nodeCount: 2,
          nodes: [],
          connections: [[0, 1]],
          activeNodeIndex: 1,
          tracingNodeIndex: null,
          maxSpan: 99,
          previewEvaluation: null,
          anchorNode: { x: anchor.x, y: anchor.y },
          anchorRenderPos: { x: anchor.x, y: anchor.y },
          traceState: "INACTIVE",
          invalidTimer: 0,
          invalidMessage: "",
          invalidSegment: null,
          invalidGhostTrace: []
        };
      }

      s.player = {
        gridNode: { x: spawn.x, y: spawn.y },
        fromNode: { x: spawn.x, y: spawn.y },
        targetNode: { x: spawn.x, y: spawn.y },
        renderPos: { x: spawn.x, y: spawn.y },
        moveProgress: 0,
        moving: false,
        moveSpeed: 9.5,
        activeStepSpeed: 9.5,
        tiltAngle: -Math.PI * 0.25,
        targetTiltAngle: -Math.PI * 0.25,
        strikePulse: 0,
        invulnTimer: 0,
        recoveryTimer: 0,
        bufferedDir: null
      };

      const obCfg = level.offBeatDampers;
      s.rhythm = obCfg && obCfg.enabled
        ? {
            enabled: true,
            cycleBeats: obCfg.cycleBeats || 6,
            measureBeat: 0,
            warningStartBeat: obCfg.warningStartBeat || 2.0,
            activeStartBeat: obCfg.activeStartBeat || 3.5,
            activeEndBeat: obCfg.activeEndBeat || 5.5,
            hazardStatus: "OPEN"
          }
        : {
            enabled: false,
            cycleBeats: 4,
            measureBeat: 0,
            warningStartBeat: 0,
            activeStartBeat: 0,
            activeEndBeat: 0,
            hazardStatus: "OPEN"
          };

      s.sweepers = level.sweepersConfig.map((cfg) => ({ ...cfg }));

      // Initialize tide state from level configuration
      const tCfg = level.tideConfig;
      if (tCfg && tCfg.enabled) {
        s.tide = {
          enabled: true,
          phase: "FLOOD",
          dx: tCfg.floodDir.dx,
          dy: tCfg.floodDir.dy,
          label: tCfg.floodDir.label,
          timer: 0,
          duration: tCfg.floodDuration,
          remaining: tCfg.floodDuration,
          progress: 0,
          warning: false,
          reversalFlash: 0,
          driftTimer: 0,
          driftInterval: tCfg.driftInterval || 1.8
        };
      } else {
        s.tide = {
          enabled: false,
          phase: "NONE",
          dx: 0,
          dy: 0,
          label: "",
          timer: 0,
          duration: 6,
          remaining: 6,
          progress: 0,
          warning: false,
          reversalFlash: 0,
          driftTimer: 0,
          driftInterval: 1.8
        };
      }

      s.transitionAlpha = 0.45;
      this.renderer.resize(level.cols, level.rows);
      this.announceStatus(`Stage ${level.id}: ${level.name}`);
    }

    announceStatus(msg) {
      const sr = global.document && global.document.getElementById("sr-status");
      if (sr) {
        sr.textContent = msg;
      }
    }

    setPhase(nextPhase) {
      const prev = this.state.phase;
      this.state.phase = nextPhase;
      if (nextPhase === "LEVEL_COMPLETE") {
        this.state.levelCompleteGuardTimer = 0.45;
      } else if (nextPhase === "GAME_OVER" && prev !== "GAME_OVER") {
        this.audio.playGameOver();
      }
      if (prev !== nextPhase && (nextPhase === "PLAYING" || nextPhase === "LEVEL_INTRO")) {
        this.state.transitionAlpha = Math.max(this.state.transitionAlpha, 0.35);
      }
      this.announceStatus(`Game state: ${nextPhase}`);
    }

    update(dt) {
      const s = this.state;
      s.elapsed += dt;

      if (s.transitionAlpha > 0) {
        s.transitionAlpha = Math.max(0, s.transitionAlpha - dt * 1.8);
      }

      if (s.levelCompleteGuardTimer > 0) {
        s.levelCompleteGuardTimer = Math.max(0, s.levelCompleteGuardTimer - dt);
      }

      this.handleInputActions();
      this.updateHoverPreview();

      if (s.shakeTime > 0) {
        s.shakeTime = Math.max(0, s.shakeTime - dt);
      }
      if (s.exactFlashTimer > 0) {
        s.exactFlashTimer = Math.max(0, s.exactFlashTimer - dt);
      }
      if (s.tide.reversalFlash > 0) {
        s.tide.reversalFlash = Math.max(0, s.tide.reversalFlash - dt);
      }

      this.updateNetworkState(dt);
      this.updateParticles(dt);
      this.updateFloatingTexts(dt);

      if (s.phase !== "PLAYING") {
        return;
      }

      s.sessionStats.totalPlayTime += dt;

      if (s.player.invulnTimer > 0) {
        s.player.invulnTimer = Math.max(0, s.player.invulnTimer - dt);
      }
      if (s.player.strikePulse > 0) {
        s.player.strikePulse = Math.max(0, s.player.strikePulse - dt * 3.2);
      }

      this.updateMetronome(dt);
      this.updateTideSystem(dt);
      this.updatePlayerMovement(dt);
      this.updateSweepers(dt);
      this.updatePulseRings(dt);
    }

    handleInputActions() {
      const actions = this.input.consumeActions();
      const s = this.state;

      for (const act of actions) {
        if (act.type === "mute") {
          s.muted = this.audio.toggleMute();
          continue;
        }

        if (act.type === "pause") {
          if (s.phase === "PLAYING") {
            this.audio.playButtonClick();
            this.setPhase("PAUSED");
          } else if (s.phase === "PAUSED") {
            this.audio.playButtonClick();
            this.setPhase("PLAYING");
          } else if (s.phase === "INSTRUCTIONS") {
            this.audio.playButtonClick();
            this.setPhase(s.instructionsReturnPhase || "TITLE");
          } else if (s.phase === "LEVEL_SELECT" || s.phase === "LEVEL_INTRO") {
            this.audio.playButtonClick();
            this.setPhase("TITLE");
          }
          continue;
        }

        if (act.type === "restart") {
          if (s.phase === "PLAYING" || s.phase === "PAUSED" || s.phase === "GAME_OVER") {
            this.audio.playButtonClick();
            this.loadLevel(s.levelIndex, s.levelIndex > 0 && s.phase === "GAME_OVER");
            this.setPhase("PLAYING");
          }
          continue;
        }

        if (act.type === "confirm") {
          this.handleConfirmAction();
          continue;
        }

        if (act.type === "retract") {
          if (s.phase === "PLAYING") {
            this.retractLastTraceNode();
          }
          continue;
        }

        if (act.type === "cycleNode") {
          if (s.phase === "PLAYING" && s.network.mode === "MULTI_NODE") {
            const len = s.network.nodes.length;
            const nextIdx = (s.network.activeNodeIndex + act.dir + len) % len;
            this.selectNetworkNode(nextIdx);
          }
          continue;
        }

        if (act.type === "selectNode") {
          if (s.phase === "PLAYING" && s.network.mode === "MULTI_NODE") {
            this.selectNetworkNode(act.index);
          }
          continue;
        }

        if (act.type === "dirTap") {
          if (s.phase === "PLAYING") {
            const vec = MPP.DIR_VECTORS[act.dir];
            s.autoPath = [];
            if (!s.player.moving) {
              this.tryStepPlayer(vec.dx, vec.dy);
            } else {
              s.player.bufferedDir = { dx: vec.dx, dy: vec.dy };
            }
          }
          continue;
        }

        if (act.type === "pointerClick" || act.type === "pointerDrag") {
          this.audio.ensureContext();
          if (act.type === "pointerClick") {
            const btn = this.renderer.findHitButton(act.x, act.y);
            if (btn) {
              this.triggerUIButton(btn.action);
              continue;
            }
          }

          if (s.phase === "PLAYING") {
            const node = this.renderer.screenToGridNode(act.x, act.y);
            if (node) {
              // In MULTI_NODE mode, clicking directly on another network node selects it
              if (act.type === "pointerClick" && s.network.mode === "MULTI_NODE" && !s.player.moving) {
                const hitNodeIdx = s.network.nodes.findIndex(
                  (n, idx) => idx !== s.network.activeNodeIndex && n.x === node.x && n.y === node.y
                );
                if (hitNodeIdx !== -1) {
                  this.selectNetworkNode(hitNodeIdx);
                  continue;
                }
              }
              this.commandMoveToNode(node);
            }
          }
        }
      }
    }

    triggerUIButton(actionId) {
      const s = this.state;
      if (actionId === "toggleMute") {
        s.muted = this.audio.toggleMute();
        return;
      }
      this.audio.playButtonClick();

      if (actionId === "togglePause") {
        if (s.phase === "PLAYING") this.setPhase("PAUSED");
        else if (s.phase === "PAUSED") this.setPhase("PLAYING");
      } else if (actionId === "openLevelSelect") {
        this.setPhase("LEVEL_SELECT");
      } else if (actionId === "openInstructions") {
        if (s.phase !== "INSTRUCTIONS") {
          s.instructionsReturnPhase = s.phase;
        }
        this.setPhase("INSTRUCTIONS");
      } else if (actionId === "closeInstructions") {
        this.setPhase(s.instructionsReturnPhase || "TITLE");
      } else if (actionId === "backToMenu") {
        this.setPhase("TITLE");
      } else if (actionId === "beginStage") {
        this.setPhase("PLAYING");
      } else if (actionId === "startSelectedStage") {
        this.loadLevel(s.levelIndex, false);
        this.setPhase("LEVEL_INTRO");
      } else if (actionId === "confirm") {
        this.handleConfirmAction(true);
      } else if (actionId === "nextLevel") {
        this.goToNextLevel();
      } else if (actionId === "replayLevel") {
        this.loadLevel(s.levelIndex, false);
        this.setPhase("PLAYING");
      } else if (actionId === "playAgain") {
        s.sessionStats = { totalPlayTime: 0, totalCapturedCells: 0, hazardHits: 0 };
        this.loadLevel(0, false);
        this.setPhase("LEVEL_INTRO");
      } else if (actionId === "restartGame") {
        s.sessionProgress = { completedLevels: [], highestUnlockedIndex: 0 };
        this.saveSessionProgress();
        s.sessionStats = { totalPlayTime: 0, totalCapturedCells: 0, hazardHits: 0 };
        this.loadLevel(0, false);
        this.setPhase("TITLE");
      } else if (actionId.startsWith("selectLevel:")) {
        const idx = Number(actionId.split(":")[1]);
        this.selectLevel(idx);
      }
    }

    selectLevel(idx) {
      if (!Number.isInteger(idx) || idx < 0 || idx >= MPP.Levels.LEVEL_DEFINITIONS.length) {
        return false;
      }
      if (!this.isLevelUnlocked(idx)) {
        this.announceStatus(`Stage ${idx + 1} is locked. Complete previous stage first.`);
        this.audio.playInvalid();
        return false;
      }
      this.loadLevel(idx, false);
      this.setPhase("LEVEL_INTRO");
      return true;
    }

    goToNextLevel() {
      const s = this.state;
      const nextIdx = s.levelIndex + 1;
      if (nextIdx >= MPP.Levels.LEVEL_DEFINITIONS.length) {
        this.setPhase("VICTORY");
        return false;
      }
      if (!this.isLevelUnlocked(nextIdx)) {
        this.announceStatus(`Complete Stage ${s.level.id} before advancing.`);
        return false;
      }
      this.loadLevel(nextIdx, true);
      this.setPhase("LEVEL_INTRO");
      return true;
    }

    handleConfirmAction(fromButtonClick) {
      const s = this.state;
      this.audio.ensureContext();

      if (s.phase === "TITLE") {
        this.loadLevel(s.levelIndex, false);
        this.setPhase("LEVEL_INTRO");
      } else if (s.phase === "LEVEL_SELECT") {
        this.loadLevel(s.levelIndex, false);
        this.setPhase("LEVEL_INTRO");
      } else if (s.phase === "INSTRUCTIONS") {
        this.setPhase(s.instructionsReturnPhase || "TITLE");
      } else if (s.phase === "LEVEL_INTRO") {
        this.setPhase("PLAYING");
      } else if (s.phase === "PAUSED") {
        this.setPhase("PLAYING");
      } else if (s.phase === "LEVEL_COMPLETE") {
        // Prevent accidental key double-tap skipping past the completion screen
        if (!fromButtonClick && s.levelCompleteGuardTimer > 0) {
          return;
        }
        this.goToNextLevel();
      } else if (s.phase === "GAME_OVER") {
        this.loadLevel(s.levelIndex, false);
        this.setPhase("PLAYING");
      } else if (s.phase === "VICTORY") {
        s.sessionStats = { totalPlayTime: 0, totalCapturedCells: 0, hazardHits: 0 };
        this.loadLevel(0, false);
        this.setPhase("LEVEL_INTRO");
      } else if (s.phase === "PLAYING") {
        if (
          s.network.mode === "MULTI_NODE" &&
          s.network.previewEvaluation &&
          s.network.previewEvaluation.valid
        ) {
          this.captureMultiNodeNetwork();
          return;
        }
        // Mallet resonance ping
        s.player.strikePulse = 1;
        this.audio.playStep(s.player.gridNode.x, s.activeTrace.length > 0);
      }
    }

    selectNetworkNode(nextIdx) {
      const s = this.state;
      const net = s.network;
      if (net.mode !== "MULTI_NODE" || s.player.moving) {
        return false;
      }
      if (!Number.isInteger(nextIdx) || nextIdx < 0 || nextIdx >= net.nodes.length) {
        return false;
      }
      if (nextIdx === net.activeNodeIndex) {
        return true;
      }

      // Sync current active node coordinates before switching
      const currNode = net.nodes[net.activeNodeIndex];
      currNode.x = s.player.gridNode.x;
      currNode.y = s.player.gridNode.y;
      currNode.renderX = s.player.renderPos.x;
      currNode.renderY = s.player.renderPos.y;

      net.activeNodeIndex = nextIdx;
      const target = net.nodes[nextIdx];
      s.autoPath = [];
      s.player.gridNode = { x: target.x, y: target.y };
      s.player.fromNode = { x: target.x, y: target.y };
      s.player.targetNode = { x: target.x, y: target.y };
      s.player.renderPos = { x: target.x, y: target.y };
      s.player.strikePulse = 0.85;

      const adj = nextIdx > 0 ? net.nodes[nextIdx - 1] : net.nodes[1];
      if (adj) {
        net.anchorNode = { x: adj.x, y: adj.y };
      }

      this.refreshMultiNodePreview();
      this.audio.playStep(target.x, false);
      return true;
    }

    refreshMultiNodePreview() {
      const s = this.state;
      const net = s.network;
      if (net.mode !== "MULTI_NODE") {
        net.previewEvaluation = null;
        return;
      }
      net.previewEvaluation = MPP.Collision.evaluateMultiNodeNetworkBoundary(
        s.level.grid,
        net.nodes,
        s.dampersActive
      );
    }

    captureMultiNodeNetwork() {
      const s = this.state;
      const net = s.network;
      const evalRes = MPP.Collision.evaluateMultiNodeNetworkBoundary(
        s.level.grid,
        net.nodes,
        s.dampersActive
      );
      if (!evalRes.valid) {
        this.triggerInvalidTrace(evalRes.reason || "NETWORK NOT CLOSED", s.player.gridNode, null);
        return false;
      }
      const remaining = s.level.targetCells - s.capturedCount;
      if (evalRes.area > remaining) {
        this.triggerInvalidTrace(
          `OVERSHOOT: +${evalRes.area} EXCEEDS ${remaining} LEFT`,
          s.player.gridNode,
          null,
          evalRes.polygon
        );
        return false;
      }
      this.applyCapture(evalRes.cells, s.player.gridNode);
      s.activeTrace = [];
      s.autoPath = [];
      net.tracingNodeIndex = null;
      net.traceState = "INACTIVE";
      this.refreshMultiNodePreview();
      return true;
    }

    updateNetworkState(dt) {
      const s = this.state;
      const net = s.network;

      // Smoothly interpolate two-node planimeter anchor position
      const lerpRate = Math.min(1, dt * 12);
      net.anchorRenderPos.x += (net.anchorNode.x - net.anchorRenderPos.x) * lerpRate;
      net.anchorRenderPos.y += (net.anchorNode.y - net.anchorRenderPos.y) * lerpRate;

      if (net.mode === "MULTI_NODE") {
        for (let i = 0; i < net.nodes.length; i++) {
          const n = net.nodes[i];
          if (i === net.activeNodeIndex) {
            n.x = s.player.gridNode.x;
            n.y = s.player.gridNode.y;
            n.renderX = s.player.renderPos.x;
            n.renderY = s.player.renderPos.y;
          } else {
            n.renderX += (n.x - n.renderX) * lerpRate;
            n.renderY += (n.y - n.renderY) * lerpRate;
          }
        }
      }

      if (net.invalidTimer > 0) {
        net.invalidTimer = Math.max(0, net.invalidTimer - dt);
        net.traceState = "INVALID";
        if (net.invalidTimer === 0) {
          net.invalidSegment = null;
          net.invalidGhostTrace = [];
          net.invalidMessage = "";
          net.traceState =
            s.activeTrace.length > 0
              ? "ACTIVE"
              : net.previewEvaluation && net.previewEvaluation.valid
              ? "READY"
              : "INACTIVE";
        }
      } else {
        net.traceState =
          s.activeTrace.length > 0
            ? "ACTIVE"
            : net.previewEvaluation && net.previewEvaluation.valid
            ? "READY"
            : "INACTIVE";
      }
    }

    triggerInvalidTrace(reason, fromNode, toNode, ghostTrace) {
      const s = this.state;
      const net = s.network;
      net.traceState = "INVALID";
      net.invalidTimer = 0.55;
      net.invalidMessage = reason;
      net.invalidSegment = fromNode && toNode ? { from: { ...fromNode }, to: { ...toNode } } : null;
      net.invalidGhostTrace = Array.isArray(ghostTrace) ? ghostTrace.map((n) => ({ ...n })) : [];

      s.shakeTime = Math.max(s.shakeTime, 0.16);
      s.shakeIntensity = Math.max(s.shakeIntensity, 4);
      s.lastCaptureSummary = `INVALID TRACE: ${reason}`;

      const fxNode = toNode || fromNode || s.player.gridNode;
      this.spawnNodeSpark(fxNode.x, fxNode.y, "#ef4444", 6);
      s.floatingTexts.push({
        x: fxNode.x,
        y: Math.max(0.5, fxNode.y - 0.2),
        text: reason,
        color: "#fca5a5",
        fontSize: 13,
        life: 0.9,
        maxLife: 0.9
      });
      this.audio.playInvalid();
    }

    updateHoverPreview() {
      const s = this.state;
      const hoveredBtn = this.input.pointer.inside
        ? this.renderer.findHitButton(this.input.pointer.x, this.input.pointer.y)
        : null;
      s.hoverButtonAction = hoveredBtn ? hoveredBtn.action : null;
      if (this.renderer && this.renderer.canvas) {
        this.renderer.canvas.style.cursor = hoveredBtn
          ? "pointer"
          : s.phase === "PLAYING"
          ? "crosshair"
          : "default";
      }

      if (s.phase !== "PLAYING" || !this.input.pointer.inside || hoveredBtn) {
        s.hoverNode = null;
        s.previewPath = [];
        s.previewValid = true;
        return;
      }
      const node = this.renderer.screenToGridNode(
        this.input.pointer.x,
        this.input.pointer.y
      );
      if (!node) {
        s.hoverNode = null;
        s.previewPath = [];
        s.previewValid = true;
        return;
      }
      s.hoverNode = node;

      if (node.x === s.player.gridNode.x && node.y === s.player.gridNode.y) {
        s.previewPath = [];
        s.previewValid = true;
        return;
      }

      if (!MPP.Collision.isValidPlayableNode(s.level.grid, node.x, node.y, s.dampersActive)) {
        s.previewPath = [];
        s.previewValid = false;
        return;
      }

      const nodeTrace =
        s.network.mode === "MULTI_NODE" && s.network.tracingNodeIndex !== s.network.activeNodeIndex
          ? []
          : s.activeTrace;
      const path = MPP.Collision.findNodePath(
        s.level.grid,
        s.player.gridNode,
        node,
        nodeTrace,
        s.dampersActive
      );
      let validDest = path.length > 0;
      if (validDest && s.network.mode === "MULTI_NODE") {
        const stepCheck = MPP.Collision.validateNetworkNodeMove(
          s.level.grid,
          s.network.nodes,
          s.network.connections,
          s.network.maxSpan,
          s.network.activeNodeIndex,
          node,
          s.dampersActive
        );
        validDest = stepCheck.valid;
      }
      s.previewPath = path;
      s.previewValid = validDest;
    }

    commandMoveToNode(targetNode) {
      const s = this.state;
      const startNode = s.player.moving ? s.player.targetNode : s.player.gridNode;
      if (targetNode.x === startNode.x && targetNode.y === startNode.y) {
        return;
      }
      if (!MPP.Collision.isValidPlayableNode(s.level.grid, targetNode.x, targetNode.y, s.dampersActive)) {
        this.triggerInvalidTrace("OUTSIDE PLAYABLE GRID", startNode, targetNode);
        return;
      }
      const nodeTrace =
        s.network.mode === "MULTI_NODE" && s.network.tracingNodeIndex !== s.network.activeNodeIndex
          ? []
          : s.activeTrace;
      const path = MPP.Collision.findNodePath(
        s.level.grid,
        startNode,
        targetNode,
        nodeTrace,
        s.dampersActive
      );
      if (path.length > 0) {
        s.autoPath = path;
      } else {
        this.triggerInvalidTrace("CANNOT OVERLAP / BLOCKED", startNode, targetNode);
      }
    }

    retractLastTraceNode() {
      const s = this.state;
      if (s.player.moving || s.activeTrace.length === 0) {
        return;
      }
      if (s.network.mode === "MULTI_NODE" && s.network.tracingNodeIndex !== s.network.activeNodeIndex) {
        return;
      }
      s.autoPath = [];
      if (s.activeTrace.length === 1) {
        const origin = s.activeTrace.pop();
        s.player.gridNode = { ...origin };
        s.player.renderPos = { ...origin };
        s.network.tracingNodeIndex = null;
        s.network.traceState = "INACTIVE";
        if (s.network.mode === "MULTI_NODE") {
          s.network.nodes[s.network.activeNodeIndex].x = origin.x;
          s.network.nodes[s.network.activeNodeIndex].y = origin.y;
          this.refreshMultiNodePreview();
        } else {
          s.network.anchorNode = MPP.Collision.findAdjacentSafeNode(s.level.grid, origin, s.dampersActive);
        }
        return;
      }
      s.activeTrace.pop();
      const prev = s.activeTrace[s.activeTrace.length - 1];
      s.player.gridNode = { ...prev };
      s.player.renderPos = { ...prev };
      s.player.strikePulse = 0.8;
      if (s.network.mode === "MULTI_NODE") {
        s.network.nodes[s.network.activeNodeIndex].x = prev.x;
        s.network.nodes[s.network.activeNodeIndex].y = prev.y;
      }
      if (
        s.activeTrace.length === 1 &&
        MPP.Collision.isSafeBoundaryNode(s.level.grid, prev.x, prev.y, s.dampersActive)
      ) {
        s.activeTrace = [];
        s.network.tracingNodeIndex = null;
        s.network.traceState = "INACTIVE";
        if (s.network.mode === "TWO_NODE") {
          s.network.anchorNode = MPP.Collision.findAdjacentSafeNode(s.level.grid, prev, s.dampersActive);
        }
      }
      this.refreshMultiNodePreview();
      this.audio.playStep(prev.x, s.activeTrace.length > 0);
    }

    updatePlayerMovement(dt) {
      const s = this.state;
      const p = s.player;
      const grid = s.level.grid;

      // Smooth mallet handle tilt interpolation
      let angleDiff = p.targetTiltAngle - p.tiltAngle;
      while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
      while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
      p.tiltAngle += angleDiff * Math.min(1, dt * 14);

      if (p.recoveryTimer > 0) {
        p.recoveryTimer = Math.max(0, p.recoveryTimer - dt);
      }

      if (!p.moving && p.recoveryTimer <= 0) {
        const activeDir = this.input.getActiveDirection();
        if (activeDir) {
          p.bufferedDir = null;
          s.autoPath = [];
          this.tryStepPlayer(activeDir.dx, activeDir.dy);
        } else if (p.bufferedDir) {
          const b = p.bufferedDir;
          p.bufferedDir = null;
          this.tryStepPlayer(b.dx, b.dy);
        } else if (s.autoPath.length > 0) {
          const next = s.autoPath.shift();
          const dx = next.x - p.gridNode.x;
          const dy = next.y - p.gridNode.y;
          if (!this.tryStepPlayer(dx, dy)) {
            s.autoPath = [];
          }
        }
      }

      if (p.moving) {
        const stepSpeed = p.activeStepSpeed || p.moveSpeed;
        p.moveProgress += dt * stepSpeed;
        if (p.moveProgress >= 1) {
          p.moving = false;
          p.moveProgress = 0;
          p.gridNode = { x: p.targetNode.x, y: p.targetNode.y };
          p.renderPos = { x: p.targetNode.x, y: p.targetNode.y };
          p.strikePulse = 1;
          this.onArriveAtNode(p.gridNode);
        } else {
          const t = p.moveProgress;
          p.renderPos = {
            x: p.fromNode.x + (p.targetNode.x - p.fromNode.x) * t,
            y: p.fromNode.y + (p.targetNode.y - p.fromNode.y) * t
          };
          if (
            s.dampersActive &&
            s.player.invulnTimer <= 0 &&
            MPP.Collision.isEdgeHazardous(grid, p.fromNode.x, p.fromNode.y, p.targetNode.x, p.targetNode.y, true)
          ) {
            this.handleHazardCollision();
          }
        }
      }
    }

    tryStepPlayer(dx, dy) {
      const s = this.state;
      const p = s.player;
      const grid = s.level.grid;
      const nx = p.gridNode.x + dx;
      const ny = p.gridNode.y + dy;

      // Prevent diagonal or non-unit movement
      if (Math.abs(dx) + Math.abs(dy) !== 1) {
        this.triggerInvalidTrace("DIAGONAL MOVE BLOCKED", p.gridNode, { x: nx, y: ny });
        return false;
      }

      if (p.recoveryTimer > 0) {
        return false;
      }

      // Block moving across or onto active acoustic damper hazard zones
      if (
        MPP.Collision.isEdgeHazardous(grid, p.gridNode.x, p.gridNode.y, nx, ny, s.dampersActive) ||
        MPP.Collision.isNodeHazardous(grid, nx, ny, s.dampersActive)
      ) {
        this.triggerInvalidTrace("ACTIVE DAMPER HAZARD", p.gridNode, { x: nx, y: ny });
        return false;
      }

      if (!MPP.Collision.isEdgeTraversable(grid, p.gridNode.x, p.gridNode.y, nx, ny, s.dampersActive)) {
        this.triggerInvalidTrace("OUTSIDE PLAYABLE GRID", p.gridNode, { x: nx, y: ny });
        return false;
      }

      // Multi-node connection rules: prevent node overlap, span overflow, pillar blocking, & arm crossing
      if (s.network.mode === "MULTI_NODE") {
        const netCheck = MPP.Collision.validateNetworkNodeMove(
          grid,
          s.network.nodes,
          s.network.connections,
          s.network.maxSpan,
          s.network.activeNodeIndex,
          { x: nx, y: ny },
          s.dampersActive
        );
        if (!netCheck.valid) {
          this.triggerInvalidTrace(netCheck.reason, p.gridNode, { x: nx, y: ny });
          return false;
        }
      }

      const activeNodeOwnsTrace =
        s.network.mode !== "MULTI_NODE" ||
        s.network.tracingNodeIndex === null ||
        s.network.tracingNodeIndex === s.network.activeNodeIndex;

      // Disallow immediate 180-degree reversal or re-tracing an existing active trace edge
      if (activeNodeOwnsTrace && s.activeTrace.length >= 2) {
        const prev = s.activeTrace[s.activeTrace.length - 2];
        if (prev.x === nx && prev.y === ny) {
          this.triggerInvalidTrace("CANNOT BACKTRACK OVER TRACE", p.gridNode, { x: nx, y: ny });
          return false;
        }
        if (MPP.Collision.isEdgeInTrace(s.activeTrace, p.gridNode.x, p.gridNode.y, nx, ny)) {
          this.triggerInvalidTrace("CANNOT OVERLAP TRACE", p.gridNode, { x: nx, y: ny });
          return false;
        }
      }

      // Enforce starting trace only from a valid territory boundary
      const leavingIntoField = MPP.Collision.isEdgeInOpenField(
        grid,
        p.gridNode.x,
        p.gridNode.y,
        nx,
        ny,
        s.dampersActive
      );
      if (s.activeTrace.length === 0 && leavingIntoField) {
        if (!MPP.Collision.isSafeBoundaryNode(grid, p.gridNode.x, p.gridNode.y, s.dampersActive)) {
          this.triggerInvalidTrace("MUST START FROM BOUNDARY", p.gridNode, { x: nx, y: ny });
          return false;
        }
        s.activeTrace.push({ x: p.gridNode.x, y: p.gridNode.y });
        s.network.tracingNodeIndex = s.network.activeNodeIndex;
        if (s.network.mode === "TWO_NODE") {
          s.network.anchorNode = { x: p.gridNode.x, y: p.gridNode.y };
        }
        s.network.traceState = "ACTIVE";
        this.audio.playTraceStart();
      } else if (s.activeTrace.length === 0 && s.network.mode === "TWO_NODE") {
        // Repositioning two-node planimeter along valid boundary
        s.network.anchorNode = { x: p.gridNode.x, y: p.gridNode.y };
      }

      p.fromNode = { x: p.gridNode.x, y: p.gridNode.y };
      p.targetNode = { x: nx, y: ny };
      p.moveProgress = 0;
      p.moving = true;
      p.targetTiltAngle = Math.atan2(-dy, -dx) + 0.35;

      // Apply fair, predictable tidal speed modulation when tide currents are active
      const tCfg = s.level.tideConfig;
      if (s.tide.enabled && tCfg) {
        if (dx === s.tide.dx && dy === s.tide.dy) {
          p.activeStepSpeed = p.moveSpeed * (tCfg.speedBoostWithCurrent || 1.35);
        } else if (dx === -s.tide.dx && dy === -s.tide.dy) {
          p.activeStepSpeed = p.moveSpeed * (tCfg.speedAgainstCurrent || 0.72);
        } else {
          p.activeStepSpeed = p.moveSpeed;
        }
      } else {
        p.activeStepSpeed = p.moveSpeed;
      }

      // Manual movement resets passive boundary drift timer
      s.tide.driftTimer = 0;
      return true;
    }

    /**
     * Update alternating Flood/Ebb tide timers and safe boundary drift.
     * Guarantees tide reversals never corrupt or move active traces.
     */
    updateTideSystem(dt) {
      const s = this.state;
      const tide = s.tide;
      const tCfg = s.level.tideConfig;
      if (!tide.enabled || !tCfg) {
        return;
      }

      tide.timer += dt;
      tide.remaining = Math.max(0, tide.duration - tide.timer);
      tide.progress = Math.min(1, tide.timer / Math.max(0.1, tide.duration));
      tide.warning = tide.remaining <= (tCfg.warningSeconds || 1.5);

      if (tide.timer >= tide.duration) {
        // Reverse current direction (Flood <-> Ebb) without altering activeTrace
        tide.timer -= tide.duration;
        if (tide.phase === "FLOOD") {
          tide.phase = "EBB";
          tide.dx = tCfg.ebbDir.dx;
          tide.dy = tCfg.ebbDir.dy;
          tide.label = tCfg.ebbDir.label;
          tide.duration = tCfg.ebbDuration;
        } else {
          tide.phase = "FLOOD";
          tide.dx = tCfg.floodDir.dx;
          tide.dy = tCfg.floodDir.dy;
          tide.label = tCfg.floodDir.label;
          tide.duration = tCfg.floodDuration;
        }
        tide.remaining = Math.max(0, tide.duration - tide.timer);
        tide.progress = Math.min(1, tide.timer / Math.max(0.1, tide.duration));
        tide.warning = false;
        tide.reversalFlash = 0.85;
        tide.driftTimer = 0;

        s.floatingTexts.push({
          x: s.level.cols * 0.5,
          y: 1.3,
          text: `TIDE REVERSED: ${tide.label}`,
          color: tide.phase === "FLOOD" ? "#38bdf8" : "#c084fc",
          fontSize: 15,
          life: 1.3,
          maxLife: 1.3
        });
        this.audio.playTideShift(tide.phase);
      }

      // Consistent, fair tidal drift ONLY while idle on a safe boundary (never during active traces!)
      const isSafeIdleOnBoundary =
        s.activeTrace.length === 0 &&
        s.network.traceState === "INACTIVE" &&
        !s.player.moving &&
        s.autoPath.length === 0 &&
        !this.input.getActiveDirection();

      if (isSafeIdleOnBoundary) {
        tide.driftTimer += dt;
        if (tide.driftTimer >= tide.driftInterval) {
          tide.driftTimer -= tide.driftInterval;
          this.tryBoundaryTideDrift();
        }
      } else {
        tide.driftTimer = 0;
      }
    }

    /**
     * Nudge the mallet 1 valid step along a safe boundary edge in the tide direction.
     * Never steps into open playable field or corrupts traces.
     */
    tryBoundaryTideDrift() {
      const s = this.state;
      if (s.activeTrace.length > 0 || s.player.moving) {
        return false;
      }
      const p = s.player;
      const grid = s.level.grid;
      const nx = p.gridNode.x + s.tide.dx;
      const ny = p.gridNode.y + s.tide.dy;

      if (!MPP.Collision.isEdgeTraversable(grid, p.gridNode.x, p.gridNode.y, nx, ny, s.dampersActive)) {
        return false;
      }
      if (MPP.Collision.isEdgeInOpenField(grid, p.gridNode.x, p.gridNode.y, nx, ny, s.dampersActive)) {
        return false;
      }
      if (!MPP.Collision.isSafeBoundaryNode(grid, nx, ny, s.dampersActive)) {
        return false;
      }
      if (s.network.mode === "MULTI_NODE") {
        const netCheck = MPP.Collision.validateNetworkNodeMove(
          grid,
          s.network.nodes,
          s.network.connections,
          s.network.maxSpan,
          s.network.activeNodeIndex,
          { x: nx, y: ny },
          s.dampersActive
        );
        if (!netCheck.valid) {
          return false;
        }
      }

      if (s.network.mode === "TWO_NODE") {
        s.network.anchorNode = { x: p.gridNode.x, y: p.gridNode.y };
      }
      p.fromNode = { x: p.gridNode.x, y: p.gridNode.y };
      p.targetNode = { x: nx, y: ny };
      p.moveProgress = 0;
      p.moving = true;
      p.activeStepSpeed = p.moveSpeed * 0.85;
      p.targetTiltAngle = Math.atan2(-s.tide.dy, -s.tide.dx) + 0.35;
      return true;
    }

    onArriveAtNode(node) {
      const s = this.state;
      const grid = s.level.grid;

      if (s.network.mode === "MULTI_NODE") {
        const n = s.network.nodes[s.network.activeNodeIndex];
        n.x = node.x;
        n.y = node.y;
        n.renderX = node.x;
        n.renderY = node.y;
        this.refreshMultiNodePreview();
      }

      const activeOwnsTrace =
        s.network.mode !== "MULTI_NODE" ||
        s.network.tracingNodeIndex === s.network.activeNodeIndex;
      const isTracing = activeOwnsTrace && s.activeTrace.length > 0;

      this.audio.playStep(node.x, isTracing);
      this.spawnNodeSpark(node.x, node.y, isTracing ? "#22d3ee" : "#f5b041", 4);

      if (!isTracing) {
        return;
      }

      const isSelfLoopTarget = s.activeTrace
        .slice(0, Math.max(0, s.activeTrace.length - 2))
        .some((n) => n.x === node.x && n.y === node.y);
      const isBoundaryTarget = MPP.Collision.isSafeBoundaryNode(
        grid,
        node.x,
        node.y,
        s.dampersActive
      );

      if (isSelfLoopTarget || isBoundaryTarget) {
        const origin = s.activeTrace[0] || { x: node.x, y: node.y };
        const evaluation = MPP.Collision.evaluateClosedBoundary(
          grid,
          s.activeTrace,
          node,
          s.dampersActive
        );

        if (!evaluation.valid) {
          this.triggerInvalidTrace(evaluation.reason, node, null, evaluation.polygon);
          s.activeTrace = [];
          s.autoPath = [];
          s.network.tracingNodeIndex = null;
          if (!isBoundaryTarget) {
            s.player.gridNode = { x: origin.x, y: origin.y };
            s.player.targetNode = { x: origin.x, y: origin.y };
            s.player.renderPos = { x: origin.x, y: origin.y };
          }
          const safeNode = isBoundaryTarget ? node : origin;
          if (s.network.mode === "MULTI_NODE") {
            const activeN = s.network.nodes[s.network.activeNodeIndex];
            activeN.x = safeNode.x;
            activeN.y = safeNode.y;
            this.refreshMultiNodePreview();
          } else {
            s.network.anchorNode = MPP.Collision.findAdjacentSafeNode(
              grid,
              safeNode,
              s.dampersActive
            );
          }
          return;
        }

        const remaining = s.level.targetCells - s.capturedCount;
        if (evaluation.area > remaining) {
          this.triggerInvalidTrace(
            `OVERSHOOT: +${evaluation.area} EXCEEDS ${remaining} LEFT`,
            node,
            null,
            evaluation.polygon
          );
          s.activeTrace = [];
          s.autoPath = [];
          s.network.tracingNodeIndex = null;
          if (!isBoundaryTarget) {
            s.player.gridNode = { x: origin.x, y: origin.y };
            s.player.targetNode = { x: origin.x, y: origin.y };
            s.player.renderPos = { x: origin.x, y: origin.y };
          }
          const safeNode = isBoundaryTarget ? node : origin;
          if (s.network.mode === "MULTI_NODE") {
            const activeN = s.network.nodes[s.network.activeNodeIndex];
            activeN.x = safeNode.x;
            activeN.y = safeNode.y;
            this.refreshMultiNodePreview();
          } else {
            s.network.anchorNode = MPP.Collision.findAdjacentSafeNode(
              grid,
              safeNode,
              s.dampersActive
            );
          }
          return;
        }

        this.applyCapture(evaluation.cells, node);
        s.activeTrace = [];
        s.autoPath = [];
        s.network.tracingNodeIndex = null;
        s.network.traceState = "INACTIVE";
        if (s.network.mode === "MULTI_NODE") {
          this.refreshMultiNodePreview();
        } else {
          s.network.anchorNode = MPP.Collision.findAdjacentSafeNode(
            grid,
            node,
            s.dampersActive
          );
        }
        return;
      }

      // Still inside open playable space: append connected planimeter intersection
      const alreadyInTrace = s.activeTrace.some((n) => n.x === node.x && n.y === node.y);
      if (!alreadyInTrace) {
        s.activeTrace.push({ x: node.x, y: node.y });
      }
    }

    applyCapture(capturedCells, focalNode) {
      const s = this.state;
      const grid = s.level.grid;
      const CT = MPP.Levels.CELL_TYPE;

      const uniqueCells = MPP.Collision.sanitizeCapturedCells(
        grid,
        capturedCells,
        s.dampersActive
      );
      if (uniqueCells.length === 0) {
        return;
      }

      const area = uniqueCells.length;
      const remainingBefore = s.level.targetCells - s.capturedCount;
      if (area > remainingBefore) {
        this.triggerInvalidTrace(
          `OVERSHOOT: +${area} EXCEEDS ${remainingBefore} LEFT`,
          focalNode,
          null
        );
        return;
      }

      for (const cell of uniqueCells) {
        grid[cell.y][cell.x] = CT.CAPTURED;
      }

      s.capturedCount += area;
      s.remainingCells = Math.max(0, s.level.targetCells - s.capturedCount);
      s.sessionStats.totalCapturedCells += area;

      const isExactContract = area === s.currentExactTarget;
      const completedTarget = s.capturedCount === s.level.targetCells;
      let points = area * 25;

      if (isExactContract || completedTarget) {
        s.combo += 1;
        s.exactMatches += 1;
        points += 300 * s.combo;
        s.exactFlashTimer = 0.85;
        s.exactTargetIdx = (s.exactTargetIdx + 1) % s.level.exactTargets.length;
        s.currentExactTarget = s.level.exactTargets[s.exactTargetIdx];
      } else {
        s.combo = 1;
      }

      s.lastCaptureSummary =
        s.remainingCells === 0
          ? `TARGET REACHED! ${s.capturedCount} / ${s.level.targetCells} cells (+${points} pts)`
          : `Captured +${area} cells (${s.capturedCount}/${s.level.targetCells} · ${s.remainingCells} remaining)`;

      s.score += points;
      this.audio.playCapture(isExactContract || completedTarget);

      // Visual feedback at centroid of captured region
      let sumX = 0;
      let sumY = 0;
      for (const c of uniqueCells) {
        sumX += c.x + 0.5;
        sumY += c.y + 0.5;
        this.spawnNodeSpark(c.x + 0.5, c.y + 0.5, isExactContract ? "#fde68a" : "#f5b041", 3);
      }
      const cx = sumX / area;
      const cy = sumY / area;

      s.floatingTexts.push({
        x: cx,
        y: cy,
        text: completedTarget
          ? `EXACT TARGET! +${points}`
          : isExactContract
          ? `EXACT ${area}! +${points}`
          : `+${area} CELLS`,
        color: completedTarget || isExactContract ? "#67e8f9" : "#fde68a",
        fontSize: completedTarget || isExactContract ? 17 : 14,
        life: 1.35,
        maxLife: 1.35
      });

      // Eject any sweeper trapped inside newly captured cells
      this.relocateTrappedSweepers();

      // Exact level target completion check (never award victory for incorrect area)
      if (s.capturedCount === s.level.targetCells) {
        this.markLevelCompleted(s.levelIndex, s.level.id);
        const isFinal = s.levelIndex + 1 >= MPP.Levels.LEVEL_DEFINITIONS.length;
        if (isFinal) {
          this.audio.playVictoryFanfare();
        } else {
          this.audio.playLevelClear();
        }
        this.setPhase(isFinal ? "VICTORY" : "LEVEL_COMPLETE");
      }
    }

    relocateTrappedSweepers() {
      const s = this.state;
      const grid = s.level.grid;
      const openCells = [];
      for (let y = 0; y < s.level.rows; y++) {
        for (let x = 0; x < s.level.cols; x++) {
          if (MPP.Collision.isCellUncapturedPlayable(grid[y][x], s.dampersActive)) {
            openCells.push({ x: x + 0.5, y: y + 0.5 });
          }
        }
      }
      if (openCells.length === 0) {
        return;
      }

      for (const sw of s.sweepers) {
        const cx = Math.floor(sw.x);
        const cy = Math.floor(sw.y);
        const type = MPP.Collision.getCellType(grid, cx, cy);
        if (!MPP.Collision.isCellUncapturedPlayable(type, s.dampersActive)) {
          const pick = openCells[Math.floor(Math.random() * openCells.length)];
          sw.x = pick.x;
          sw.y = pick.y;
          this.spawnNodeSpark(sw.x, sw.y, "#fb7185", 10);
        }
      }
    }

    updateMetronome(dt) {
      const s = this.state;
      const beatDuration = 60 / s.level.bpm;
      s.beatTimer += dt;
      s.beatProgress = Math.min(1, s.beatTimer / beatDuration);

      if (s.beatTimer >= beatDuration) {
        s.beatTimer -= beatDuration;
        s.beatCount += 1;
        s.beatProgress = 0;

        this.audio.playBeat(s.beatCount % 4 === 0);

        // Legacy on-beat damper fallback when offBeatDampers is not enabled
        const dInt = s.level.damperIntervalBeats;
        if (dInt > 0 && !(s.rhythm && s.rhythm.enabled)) {
          const phaseBeat = s.beatCount % dInt;
          s.damperWarning = phaseBeat === dInt - 1;
          if (phaseBeat === 0) {
            s.dampersActive = !s.dampersActive;
            s.damperWarning = false;
            if (s.dampersActive) {
              this.relocateTrappedSweepers();
            }
          }
        }

        // Emit resonance pulse ring on beat interval
        const pInt = s.level.pulseIntervalBeats;
        if (pInt > 0 && s.beatCount % pInt === 0) {
          for (const em of s.level.pulseEmittersConfig) {
            s.pulseRings.push({
              x: em.x,
              y: em.y,
              radius: 0.35,
              maxRadius: em.maxRadius,
              speed: em.speed
            });
          }
        }
      }

      // Continuous off-beat acoustic damper rhythm cycle (Level 4+)
      if (s.rhythm && s.rhythm.enabled) {
        const r = s.rhythm;
        const prevStatus = r.hazardStatus;
        r.measureBeat = (s.beatCount % r.cycleBeats) + s.beatProgress;

        if (r.measureBeat >= r.activeStartBeat && r.measureBeat < r.activeEndBeat) {
          r.hazardStatus = "ACTIVE";
          s.dampersActive = true;
          s.damperWarning = false;
        } else if (r.measureBeat >= r.warningStartBeat && r.measureBeat < r.activeStartBeat) {
          r.hazardStatus = "WARNING";
          s.dampersActive = false;
          s.damperWarning = true;
        } else {
          r.hazardStatus = "OPEN";
          s.dampersActive = false;
          s.damperWarning = false;
        }

        if (r.hazardStatus !== prevStatus) {
          if (r.hazardStatus === "WARNING") {
            this.audio.playOffBeatCue(true);
          } else if (r.hazardStatus === "ACTIVE") {
            this.audio.playOffBeatCue(false);
            this.checkActiveDamperCollisions();
          } else if (r.hazardStatus === "OPEN") {
            this.audio.playStep(s.player.gridNode.x, false);
          }
        } else if (r.hazardStatus === "ACTIVE") {
          this.checkActiveDamperCollisions();
        }
      }
    }

    /**
     * Check whether player or active trace collides with newly active off-beat dampers.
     */
    checkActiveDamperCollisions() {
      const s = this.state;
      if (!s.dampersActive || s.player.invulnTimer > 0) {
        return;
      }
      const grid = s.level.grid;
      const traceHits = MPP.Collision.checkTraceHitsActiveDamper(
        grid,
        s.activeTrace,
        s.player.renderPos,
        true
      );
      const playerHits =
        MPP.Collision.isNodeHazardous(grid, s.player.gridNode.x, s.player.gridNode.y, true) ||
        (s.player.moving &&
          MPP.Collision.isEdgeHazardous(
            grid,
            s.player.fromNode.x,
            s.player.fromNode.y,
            s.player.targetNode.x,
            s.player.targetNode.y,
            true
          ));

      let multiNodeHits = false;
      if (s.network.mode === "MULTI_NODE") {
        for (const n of s.network.nodes) {
          if (MPP.Collision.isNodeHazardous(grid, n.x, n.y, true)) {
            multiNodeHits = true;
            break;
          }
        }
      }

      if (traceHits || playerHits || multiNodeHits) {
        this.handleHazardCollision();
      }
    }

    /**
     * Handle collision with an active acoustic damper: cancel unsafe trace,
     * provide visual/audio feedback, apply penalty, and safely recover player.
     */
    handleHazardCollision() {
      const s = this.state;
      const grid = s.level.grid;
      const origin = s.activeTrace[0] || s.level.spawnNode;
      const safePos = !MPP.Collision.isNodeHazardous(grid, origin.x, origin.y, true)
        ? origin
        : MPP.Collision.findSafeSpawnNode(grid, true);
      const brokenTrace = s.activeTrace.concat([{ x: s.player.gridNode.x, y: s.player.gridNode.y }]);

      this.spawnNodeSpark(s.player.renderPos.x, s.player.renderPos.y, "#ef4444", 12);
      for (const n of s.activeTrace) {
        this.spawnNodeSpark(n.x, n.y, "#fb7185", 5);
      }

      s.activeTrace = [];
      s.autoPath = [];
      s.network.tracingNodeIndex = null;
      s.combo = 1;
      s.integrity = Math.max(0, s.integrity - 1);
      s.score = Math.max(0, s.score - 100);
      s.sessionStats.hazardHits += 1;
      s.shakeTime = 0.3;
      s.shakeIntensity = 7;

      s.network.traceState = "INVALID";
      s.network.invalidTimer = 0.7;
      s.network.invalidMessage = "DAMPER HAZARD HIT (-100 PTS)";
      s.network.invalidGhostTrace = brokenTrace;
      s.network.invalidSegment = null;

      if (s.network.mode === "MULTI_NODE" && s.level.networkConfig) {
        const initNodes = s.level.networkConfig.initialNodes;
        for (let i = 0; i < s.network.nodes.length; i++) {
          const n = s.network.nodes[i];
          if (MPP.Collision.isNodeHazardous(grid, n.x, n.y, true)) {
            const fallback = initNodes[i] || safePos;
            n.x = fallback.x;
            n.y = fallback.y;
            n.renderX = fallback.x;
            n.renderY = fallback.y;
          }
        }
        const activeN = s.network.nodes[s.network.activeNodeIndex];
        s.player.gridNode = { x: activeN.x, y: activeN.y };
        s.player.targetNode = { x: activeN.x, y: activeN.y };
        s.player.renderPos = { x: activeN.x, y: activeN.y };
        this.refreshMultiNodePreview();
      } else {
        s.network.anchorNode = MPP.Collision.findAdjacentSafeNode(grid, safePos, s.dampersActive);
        s.player.gridNode = { x: safePos.x, y: safePos.y };
        s.player.targetNode = { x: safePos.x, y: safePos.y };
        s.player.renderPos = { x: safePos.x, y: safePos.y };
      }

      s.player.moving = false;
      s.player.moveProgress = 0;
      s.player.bufferedDir = null;
      s.player.recoveryTimer = 0.45;
      s.player.invulnTimer = 1.6;

      this.audio.playHazardHit();
      s.lastCaptureSummary = "DAMPER HAZARD HIT! Trace cancelled — wait for off-beat release.";

      s.floatingTexts.push({
        x: safePos.x,
        y: Math.max(0.8, safePos.y + 0.4),
        text: "DAMPER HIT! RECOVERING...",
        color: "#fca5a5",
        fontSize: 15,
        life: 1.3,
        maxLife: 1.3
      });

      if (s.integrity <= 0) {
        this.setPhase("GAME_OVER");
      }
    }

    updateSweepers(dt) {
      const s = this.state;
      const grid = s.level.grid;

      for (const sw of s.sweepers) {
        const nextX = sw.x + sw.vx * dt;
        if (this.circleHitsSolidCell(nextX, sw.y, sw.radius, grid, s.dampersActive)) {
          sw.vx = -sw.vx;
        } else {
          sw.x = nextX;
        }

        const nextY = sw.y + sw.vy * dt;
        if (this.circleHitsSolidCell(sw.x, nextY, sw.radius, grid, s.dampersActive)) {
          sw.vy = -sw.vy;
        } else {
          sw.y = nextY;
        }

        if (
          s.player.invulnTimer <= 0 &&
          s.activeTrace.length > 0 &&
          MPP.Collision.checkSweeperHitsTrace(sw, s.activeTrace, s.player.renderPos)
        ) {
          this.shatterTrace();
          break;
        }
      }
    }

    circleHitsSolidCell(px, py, r, grid, dampersActive) {
      const minCx = Math.floor(px - r);
      const maxCx = Math.floor(px + r);
      const minCy = Math.floor(py - r);
      const maxCy = Math.floor(py + r);

      for (let cy = minCy; cy <= maxCy; cy++) {
        for (let cx = minCx; cx <= maxCx; cx++) {
          const type = MPP.Collision.getCellType(grid, cx, cy);
          if (!MPP.Collision.isCellUncapturedPlayable(type, dampersActive)) {
            const closestX = Math.max(cx, Math.min(px, cx + 1));
            const closestY = Math.max(cy, Math.min(py, cy + 1));
            const dx = px - closestX;
            const dy = py - closestY;
            if (dx * dx + dy * dy < r * r) {
              return true;
            }
          }
        }
      }
      return false;
    }

    updatePulseRings(dt) {
      const s = this.state;
      for (let i = s.pulseRings.length - 1; i >= 0; i--) {
        const ring = s.pulseRings[i];
        ring.radius += ring.speed * dt;
        if (
          s.player.invulnTimer <= 0 &&
          s.activeTrace.length > 0 &&
          MPP.Collision.checkPulseRingHitsTrace(ring, s.activeTrace, s.player.renderPos)
        ) {
          this.shatterTrace();
        }
        if (ring.radius >= ring.maxRadius) {
          s.pulseRings.splice(i, 1);
        }
      }
    }

    shatterTrace() {
      const s = this.state;
      const origin = s.activeTrace[0] || s.player.gridNode;
      const brokenTrace = s.activeTrace.concat([{ x: s.player.gridNode.x, y: s.player.gridNode.y }]);

      for (const n of s.activeTrace) {
        this.spawnNodeSpark(n.x, n.y, "#fb7185", 7);
      }

      s.activeTrace = [];
      s.autoPath = [];
      s.combo = 1;
      s.integrity -= 1;
      s.shakeTime = 0.28;
      s.shakeIntensity = 7;

      s.network.traceState = "INVALID";
      s.network.invalidTimer = 0.65;
      s.network.invalidMessage = "TRACE INTERRUPTED";
      s.network.invalidGhostTrace = brokenTrace;
      s.network.invalidSegment = null;
      s.network.anchorNode = MPP.Collision.findAdjacentSafeNode(s.level.grid, origin, s.dampersActive);

      s.player.moving = false;
      s.player.moveProgress = 0;
      s.player.gridNode = { x: origin.x, y: origin.y };
      s.player.targetNode = { x: origin.x, y: origin.y };
      s.player.renderPos = { x: origin.x, y: origin.y };
      s.player.invulnTimer = 1.4;

      this.audio.playTraceBreak();
      s.lastCaptureSummary = "INVALID / INTERRUPTED TRACE! Return cleanly to boundary.";

      s.floatingTexts.push({
        x: origin.x,
        y: Math.max(0.6, origin.y),
        text: "TRACE SHATTERED!",
        color: "#fb7185",
        fontSize: 15,
        life: 1.2,
        maxLife: 1.2
      });

      if (s.integrity <= 0) {
        this.setPhase("GAME_OVER");
      }
    }

    spawnNodeSpark(gx, gy, color, count) {
      const s = this.state;
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 0.7 + Math.random() * 2.2;
        s.particles.push({
          x: gx,
          y: gy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: 2 + Math.random() * 2.5,
          color,
          life: 0.35 + Math.random() * 0.3,
          maxLife: 0.65
        });
      }
    }

    updateParticles(dt) {
      const list = this.state.particles;
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt;
        if (p.life <= 0) {
          list.splice(i, 1);
        }
      }
    }

    updateFloatingTexts(dt) {
      const list = this.state.floatingTexts;
      for (let i = list.length - 1; i >= 0; i--) {
        const ft = list[i];
        ft.y -= dt * 0.7;
        ft.life -= dt;
        if (ft.life <= 0) {
          list.splice(i, 1);
        }
      }
    }

    render() {
      this.renderer.render(this.state);
    }
  }

  MPP.Game = Game;
})(window);
