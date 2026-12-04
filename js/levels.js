(function (global) {
  "use strict";

  const MPP = (global.MPP = global.MPP || {});

  const CELL_TYPE = Object.freeze({
    VOID: -1,
    PLAYABLE: 0,
    CAPTURED: 1,
    DAMPER: 2
  });

  /**
   * Build a 2D grid (rows x cols) initialized to PLAYABLE, then apply masks.
   */
  function createGrid(cols, rows, voidRects, voidCells, damperCells) {
    const grid = [];
    for (let y = 0; y < rows; y++) {
      const row = new Array(cols).fill(CELL_TYPE.PLAYABLE);
      grid.push(row);
    }

    if (Array.isArray(voidRects)) {
      for (const rect of voidRects) {
        for (let y = rect.y; y < rect.y + rect.h; y++) {
          for (let x = rect.x; x < rect.x + rect.w; x++) {
            if (y >= 0 && y < rows && x >= 0 && x < cols) {
              grid[y][x] = CELL_TYPE.VOID;
            }
          }
        }
      }
    }

    if (Array.isArray(voidCells)) {
      for (const [x, y] of voidCells) {
        if (y >= 0 && y < rows && x >= 0 && x < cols) {
          grid[y][x] = CELL_TYPE.VOID;
        }
      }
    }

    if (Array.isArray(damperCells)) {
      for (const [x, y] of damperCells) {
        if (y >= 0 && y < rows && x >= 0 && x < cols && grid[y][x] !== CELL_TYPE.VOID) {
          grid[y][x] = CELL_TYPE.DAMPER;
        }
      }
    }

    return grid;
  }

  /**
   * Count total playable (non-void) cells in a grid.
   */
  function countPlayableCells(grid) {
    let total = 0;
    for (let y = 0; y < grid.length; y++) {
      for (let x = 0; x < grid[y].length; x++) {
        if (grid[y][x] !== CELL_TYPE.VOID) {
          total++;
        }
      }
    }
    return total;
  }

  const LEVEL_DEFINITIONS = [
    {
      id: 1,
      name: "Prelude: Planimeter",
      subtitle: "Introduction to Planimeter · Basic Boundary Tracing",
      cols: 16,
      rows: 10,
      bpm: 92,
      targetCells: 12,
      exactTargets: [4, 6, 8, 12],
      damperIntervalBeats: 0,
      pulseIntervalBeats: 0,
      showTutorialHints: true,
      tideConfig: null,
      spawnNode: { x: 8, y: 0 },
      sweepers: [],
      pulseEmitters: [],
      buildGrid() {
        // Beginner percussion amphitheater with clean stepped corners
        const voidCells = [
          [0, 0], [1, 0], [0, 1],
          [14, 0], [15, 0], [15, 1],
          [0, 8], [0, 9], [1, 9],
          [15, 8], [14, 9], [15, 9]
        ];
        return createGrid(this.cols, this.rows, [], voidCells, []);
      }
    },
    {
      id: 2,
      name: "Reversing Tide Currents",
      subtitle: "Alternating Flood & Ebb Currents · Complex Amphitheater",
      cols: 18,
      rows: 11,
      bpm: 104,
      targetCells: 18,
      exactTargets: [6, 8, 9, 12],
      damperIntervalBeats: 0,
      pulseIntervalBeats: 0,
      showTutorialHints: false,
      tideConfig: {
        enabled: true,
        floodDuration: 6.0,
        ebbDuration: 6.0,
        floodDir: { dx: 1, dy: 0, label: "FLOOD → EAST" },
        ebbDir: { dx: -1, dy: 0, label: "EBB ← WEST" },
        driftInterval: 1.8,
        speedBoostWithCurrent: 1.35,
        speedAgainstCurrent: 0.72,
        warningSeconds: 1.5
      },
      spawnNode: { x: 9, y: 0 },
      sweepers: [],
      pulseEmitters: [],
      buildGrid() {
        const voidCells = [
          // Curved amphitheater corners and stepped inner alcoves
          [0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [0, 2],
          [15, 0], [16, 0], [17, 0], [16, 1], [17, 1], [17, 2],
          [0, 9], [0, 10], [1, 10],
          [17, 9], [16, 10], [17, 10]
        ];
        // Acoustic stone columns creating asymmetric & irregular territory channels
        const voidRects = [
          { x: 4, y: 4, w: 2, h: 2 },
          { x: 12, y: 4, w: 2, h: 2 },
          { x: 8, y: 7, w: 2, h: 1 }
        ];
        return createGrid(this.cols, this.rows, voidRects, voidCells, []);
      }
    },
    {
      id: 3,
      name: "Multi-Node Network",
      subtitle: "Advanced Amphitheater · 4-Node Planimeter & Reversing Tides",
      cols: 20,
      rows: 12,
      bpm: 112,
      targetCells: 26,
      exactTargets: [6, 8, 12, 16],
      damperIntervalBeats: 0,
      pulseIntervalBeats: 0,
      showTutorialHints: false,
      networkConfig: {
        nodeCount: 4,
        initialNodes: [
          { x: 7, y: 0 },
          { x: 9, y: 0 },
          { x: 11, y: 0 },
          { x: 13, y: 0 }
        ],
        connections: [
          [0, 1],
          [1, 2],
          [2, 3]
        ],
        defaultActiveIndex: 1,
        maxSpan: 7
      },
      tideConfig: {
        enabled: true,
        floodDuration: 6.0,
        ebbDuration: 6.0,
        floodDir: { dx: 1, dy: 0, label: "FLOOD → EAST" },
        ebbDir: { dx: -1, dy: 0, label: "EBB ← WEST" },
        driftInterval: 2.2,
        speedBoostWithCurrent: 1.32,
        speedAgainstCurrent: 0.74,
        warningSeconds: 1.5
      },
      spawnNode: { x: 9, y: 0 },
      sweepers: [],
      pulseEmitters: [],
      buildGrid() {
        const voidCells = [
          [0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [0, 2],
          [17, 0], [18, 0], [19, 0], [18, 1], [19, 1], [19, 2],
          [0, 9], [0, 10], [0, 11], [1, 10], [1, 11], [2, 11],
          [19, 9], [18, 10], [19, 10], [17, 11], [18, 11], [19, 11]
        ];
        const voidRects = [
          { x: 9, y: 5, w: 2, h: 2 },
          { x: 4, y: 3, w: 1, h: 2 },
          { x: 15, y: 7, w: 1, h: 2 }
        ];
        return createGrid(this.cols, this.rows, voidRects, voidCells, []);
      }
    },
    {
      id: 4,
      name: "Off-Beat Dampeners",
      subtitle: "Syncopated Acoustic Hazards · Reversing Tide Currents",
      cols: 20,
      rows: 12,
      bpm: 80,
      targetCells: 28,
      exactTargets: [6, 8, 10, 14],
      damperIntervalBeats: 6,
      offBeatDampers: {
        enabled: true,
        cycleBeats: 6,
        warningStartBeat: 2.0,
        activeStartBeat: 3.5, // Exact off-beat (+ of beat 4)
        activeEndBeat: 5.5    // Exact off-beat (+ of beat 6)
      },
      pulseIntervalBeats: 0,
      showTutorialHints: false,
      networkConfig: null,
      tideConfig: {
        enabled: true,
        floodDuration: 6.5,
        ebbDuration: 6.5,
        floodDir: { dx: 1, dy: 0, label: "FLOOD → EAST" },
        ebbDir: { dx: -1, dy: 0, label: "EBB ← WEST" },
        driftInterval: 2.4,
        speedBoostWithCurrent: 1.3,
        speedAgainstCurrent: 0.74,
        warningSeconds: 1.5
      },
      spawnNode: { x: 10, y: 0 },
      sweepers: [],
      pulseEmitters: [],
      buildGrid() {
        const voidCells = [
          [0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [0, 2],
          [17, 0], [18, 0], [19, 0], [18, 1], [19, 1], [19, 2],
          [0, 9], [0, 10], [0, 11], [1, 10], [1, 11], [2, 11],
          [19, 9], [18, 10], [19, 10], [17, 11], [18, 11], [19, 11]
        ];
        const voidRects = [
          { x: 9, y: 5, w: 2, h: 2 }
        ];
        // Four symmetric acoustic damper hazard zones positioned fairly inside open lanes
        const damperCells = [
          [5, 3], [6, 3],
          [13, 3], [14, 3],
          [5, 8], [6, 8],
          [13, 8], [14, 8]
        ];
        return createGrid(this.cols, this.rows, voidRects, voidCells, damperCells);
      }
    },
    {
      id: 5,
      name: "Grand Percussion Amphitheater",
      subtitle: "Final Challenge · 5-Node Network, Tides & Off-Beat Dampeners",
      cols: 22,
      rows: 13,
      bpm: 86,
      targetCells: 36,
      exactTargets: [8, 10, 12, 16],
      damperIntervalBeats: 6,
      offBeatDampers: {
        enabled: true,
        cycleBeats: 6,
        warningStartBeat: 2.0,
        activeStartBeat: 3.5,
        activeEndBeat: 5.5
      },
      pulseIntervalBeats: 0,
      showTutorialHints: false,
      networkConfig: {
        nodeCount: 5,
        initialNodes: [
          { x: 7, y: 0 },
          { x: 9, y: 0 },
          { x: 11, y: 0 },
          { x: 13, y: 0 },
          { x: 15, y: 0 }
        ],
        connections: [
          [0, 1],
          [1, 2],
          [2, 3],
          [3, 4]
        ],
        defaultActiveIndex: 2,
        maxSpan: 7
      },
      tideConfig: {
        enabled: true,
        floodDuration: 6.0,
        ebbDuration: 6.0,
        floodDir: { dx: 1, dy: 0, label: "FLOOD → EAST" },
        ebbDir: { dx: -1, dy: 0, label: "EBB ← WEST" },
        driftInterval: 2.2,
        speedBoostWithCurrent: 1.32,
        speedAgainstCurrent: 0.74,
        warningSeconds: 1.5
      },
      spawnNode: { x: 11, y: 0 },
      sweepers: [],
      pulseEmitters: [],
      buildGrid() {
        const voidCells = [
          // Curved amphitheater outer rim corners
          [0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [0, 2],
          [19, 0], [20, 0], [21, 0], [20, 1], [21, 1], [21, 2],
          [0, 10], [0, 11], [1, 11], [0, 12], [1, 12], [2, 12],
          [21, 10], [20, 11], [21, 11], [19, 12], [20, 12], [21, 12]
        ];
        // Three acoustic stone baffles creating multi-path territory channels
        const voidRects = [
          { x: 5, y: 5, w: 2, h: 2 },
          { x: 15, y: 5, w: 2, h: 2 },
          { x: 10, y: 8, w: 2, h: 2 }
        ];
        // Carefully placed off-beat acoustic dampener zones with safe bypass lanes
        const damperCells = [
          [5, 3], [6, 3],
          [15, 3], [16, 3],
          [10, 4], [11, 4],
          [6, 9], [7, 9],
          [14, 9], [15, 9]
        ];
        return createGrid(this.cols, this.rows, voidRects, voidCells, damperCells);
      }
    }
  ];

  function createLevelInstance(levelIndex) {
    const def = LEVEL_DEFINITIONS[levelIndex % LEVEL_DEFINITIONS.length];
    const grid = def.buildGrid();
    const totalPlayable = countPlayableCells(grid);
    const targetCells = Math.min(
      totalPlayable,
      Math.max(1, Math.round(def.targetCells || totalPlayable * (def.targetRatio || 0.45)))
    );

    return {
      index: levelIndex,
      id: def.id,
      name: def.name,
      subtitle: def.subtitle,
      cols: def.cols,
      rows: def.rows,
      bpm: def.bpm,
      targetCells,
      totalPlayable,
      exactTargets: def.exactTargets.slice(),
      damperIntervalBeats: def.damperIntervalBeats,
      offBeatDampers: def.offBeatDampers ? { ...def.offBeatDampers } : null,
      pulseIntervalBeats: def.pulseIntervalBeats,
      showTutorialHints: Boolean(def.showTutorialHints),
      networkConfig: def.networkConfig
        ? {
            nodeCount: def.networkConfig.nodeCount,
            initialNodes: def.networkConfig.initialNodes.map((n) => ({ ...n })),
            connections: def.networkConfig.connections.map((c) => c.slice()),
            defaultActiveIndex: def.networkConfig.defaultActiveIndex || 0,
            maxSpan: def.networkConfig.maxSpan || 7
          }
        : null,
      tideConfig: def.tideConfig ? { ...def.tideConfig } : null,
      spawnNode: { x: def.spawnNode.x, y: def.spawnNode.y },
      sweepersConfig: def.sweepers.map((s) => ({ ...s })),
      pulseEmittersConfig: def.pulseEmitters.map((p) => ({ ...p })),
      grid
    };
  }

  MPP.Levels = {
    CELL_TYPE,
    LEVEL_DEFINITIONS,
    createLevelInstance,
    countPlayableCells
  };
})(window);
