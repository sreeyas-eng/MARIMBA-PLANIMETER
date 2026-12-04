(function (global) {
  "use strict";

  const MPP = (global.MPP = global.MPP || {});

  function getCellType(grid, cx, cy) {
    const rows = grid.length;
    const cols = rows > 0 ? grid[0].length : 0;
    if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) {
      return MPP.Levels.CELL_TYPE.VOID;
    }
    return grid[cy][cx];
  }

  function isCellSolid(cellType, dampersActive) {
    const CT = MPP.Levels.CELL_TYPE;
    return cellType === CT.VOID || (cellType === CT.DAMPER && dampersActive);
  }

  function isCellUncapturedPlayable(cellType, dampersActive) {
    const CT = MPP.Levels.CELL_TYPE;
    return cellType === CT.PLAYABLE || (cellType === CT.DAMPER && !dampersActive);
  }

  function isValidNode(grid, nx, ny) {
    const rows = grid.length;
    const cols = rows > 0 ? grid[0].length : 0;
    return nx >= 0 && ny >= 0 && nx <= cols && ny <= rows;
  }

  /**
   * A grid node is playable/reachable only if at least one of its 4 touching cells is non-solid.
   */
  function isValidPlayableNode(grid, nx, ny, dampersActive) {
    if (!isValidNode(grid, nx, ny)) {
      return false;
    }
    const neighbors = [
      getCellType(grid, nx - 1, ny - 1),
      getCellType(grid, nx, ny - 1),
      getCellType(grid, nx - 1, ny),
      getCellType(grid, nx, ny)
    ];
    return neighbors.some((t) => !isCellSolid(t, dampersActive));
  }

  /**
   * Returns the two cells adjacent to the unit edge (x1,y1)-(x2,y2).
   */
  function getEdgeAdjacentCellCoords(x1, y1, x2, y2) {
    if (y1 === y2) {
      const minX = Math.min(x1, x2);
      return [
        { cx: minX, cy: y1 - 1 },
        { cx: minX, cy: y1 }
      ];
    }
    const minY = Math.min(y1, y2);
    return [
      { cx: x1 - 1, cy: minY },
      { cx: x1, cy: minY }
    ];
  }

  /**
   * An edge is traversable if it is unit-length, within node bounds,
   * and touches at least one non-solid cell (playable, open damper, or captured).
   */
  function isEdgeTraversable(grid, x1, y1, x2, y2, dampersActive) {
    if (!isValidNode(grid, x1, y1) || !isValidNode(grid, x2, y2)) {
      return false;
    }
    if (Math.abs(x2 - x1) + Math.abs(y2 - y1) !== 1) {
      return false;
    }

    const [a, b] = getEdgeAdjacentCellCoords(x1, y1, x2, y2);
    const typeA = getCellType(grid, a.cx, a.cy);
    const typeB = getCellType(grid, b.cx, b.cy);

    return !isCellSolid(typeA, dampersActive) || !isCellSolid(typeB, dampersActive);
  }

  /**
   * An edge cuts through the open playable field if BOTH sides are uncaptured playable cells.
   */
  function isEdgeInOpenField(grid, x1, y1, x2, y2, dampersActive) {
    const [a, b] = getEdgeAdjacentCellCoords(x1, y1, x2, y2);
    const typeA = getCellType(grid, a.cx, a.cy);
    const typeB = getCellType(grid, b.cx, b.cy);
    return (
      isCellUncapturedPlayable(typeA, dampersActive) &&
      isCellUncapturedPlayable(typeB, dampersActive)
    );
  }

  /**
   * A node is a safe boundary node if at least one of its 4 touching cells is
   * VOID, CAPTURED, or locked DAMPER, while at least one touching cell is non-solid.
   */
  function isSafeBoundaryNode(grid, nx, ny, dampersActive) {
    if (!isValidNode(grid, nx, ny)) {
      return false;
    }
    const CT = MPP.Levels.CELL_TYPE;
    const neighbors = [
      getCellType(grid, nx - 1, ny - 1),
      getCellType(grid, nx, ny - 1),
      getCellType(grid, nx - 1, ny),
      getCellType(grid, nx, ny)
    ];

    let hasAnchor = false;
    let hasReachable = false;
    for (const t of neighbors) {
      if (t === CT.VOID || t === CT.CAPTURED || (t === CT.DAMPER && dampersActive)) {
        hasAnchor = true;
      }
      if (!isCellSolid(t, dampersActive)) {
        hasReachable = true;
      }
    }
    return hasAnchor && hasReachable;
  }

  /**
   * Canonical key for an undirected unit grid edge.
   */
  function edgeKey(x1, y1, x2, y2) {
    if (x1 < x2 || (x1 === x2 && y1 < y2)) {
      return `${x1},${y1}|${x2},${y2}`;
    }
    return `${x2},${y2}|${x1},${y1}`;
  }

  /**
   * Check whether an undirected unit edge already appears in the active trace.
   */
  function isEdgeInTrace(trace, x1, y1, x2, y2) {
    if (!Array.isArray(trace) || trace.length < 2) {
      return false;
    }
    const target = edgeKey(x1, y1, x2, y2);
    for (let i = 0; i < trace.length - 1; i++) {
      if (edgeKey(trace[i].x, trace[i].y, trace[i + 1].x, trace[i + 1].y) === target) {
        return true;
      }
    }
    return false;
  }

  /**
   * Internal BFS helper supporting optional boundary-only edge restriction.
   */
  function runNodePathBFS(grid, start, goal, activeTrace, dampersActive, boundaryEdgesOnly) {
    const goalKey = `${goal.x},${goal.y}`;
    const blockedNodes = new Set();
    const traceEdges = new Set();

    if (Array.isArray(activeTrace) && activeTrace.length > 0) {
      for (let i = 0; i < activeTrace.length - 1; i++) {
        traceEdges.add(
          edgeKey(activeTrace[i].x, activeTrace[i].y, activeTrace[i + 1].x, activeTrace[i + 1].y)
        );
      }
      if (activeTrace.length >= 2) {
        const prev = activeTrace[activeTrace.length - 2];
        if (`${prev.x},${prev.y}` === goalKey) {
          return [];
        }
        blockedNodes.add(`${prev.x},${prev.y}`);
      }
      for (let i = 0; i < activeTrace.length - 2; i++) {
        const n = activeTrace[i];
        const nKey = `${n.x},${n.y}`;
        if (nKey !== goalKey) {
          blockedNodes.add(nKey);
        }
      }
    }

    const queue = [start];
    const parent = new Map();
    const startKey = `${start.x},${start.y}`;
    parent.set(startKey, null);

    const dirs = [
      { dx: 1, dy: 0 },
      { dx: -1, dy: 0 },
      { dx: 0, dy: 1 },
      { dx: 0, dy: -1 }
    ];

    let head = 0;
    while (head < queue.length) {
      const curr = queue[head++];
      const currKey = `${curr.x},${curr.y}`;
      if (currKey === goalKey) {
        const path = [];
        let traceKey = goalKey;
        while (traceKey !== startKey) {
          const [px, py] = traceKey.split(",").map(Number);
          path.push({ x: px, y: py });
          traceKey = parent.get(traceKey);
        }
        path.reverse();
        return path;
      }

      for (const d of dirs) {
        const nx = curr.x + d.dx;
        const ny = curr.y + d.dy;
        const nKey = `${nx},${ny}`;
        if (parent.has(nKey) || blockedNodes.has(nKey)) {
          continue;
        }
        if (traceEdges.has(edgeKey(curr.x, curr.y, nx, ny))) {
          continue;
        }
        if (!isEdgeTraversable(grid, curr.x, curr.y, nx, ny, dampersActive)) {
          continue;
        }
        if (boundaryEdgesOnly && isEdgeInOpenField(grid, curr.x, curr.y, nx, ny, dampersActive)) {
          continue;
        }
        parent.set(nKey, currKey);
        queue.push({ x: nx, y: ny });
      }
    }

    return [];
  }

  /**
   * Shortest orthogonal path between two grid nodes for mouse click-to-move.
   * When repositioning between two safe boundary nodes in INACTIVE mode,
   * prefers staying along safe boundary edges before crossing open playable space.
   */
  function findNodePath(grid, start, goal, activeTrace, dampersActive) {
    if (start.x === goal.x && start.y === goal.y) {
      return [];
    }
    if (!isValidPlayableNode(grid, goal.x, goal.y, dampersActive)) {
      return [];
    }

    const isInactiveReposition =
      (!activeTrace || activeTrace.length === 0) &&
      isSafeBoundaryNode(grid, start.x, start.y, dampersActive) &&
      isSafeBoundaryNode(grid, goal.x, goal.y, dampersActive);

    if (isInactiveReposition) {
      const safePath = runNodePathBFS(grid, start, goal, activeTrace, dampersActive, true);
      if (safePath.length > 0) {
        return safePath;
      }
    }

    return runNodePathBFS(grid, start, goal, activeTrace, dampersActive, false);
  }

  /**
   * Exact polygon area via integer Shoelace formula (Green's theorem).
   */
  function computePolygonArea(nodes) {
    if (!Array.isArray(nodes) || nodes.length < 3) {
      return 0;
    }
    let sum = 0;
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      const b = nodes[(i + 1) % nodes.length];
      if (!a || !b || !Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(b.x) || !Number.isFinite(b.y)) {
        return 0;
      }
      sum += a.x * b.y - b.x * a.y;
    }
    return Math.abs(sum) / 2;
  }

  /**
   * Exact integer horizontal ray-cast for grid cell (cx, cy) inside an orthogonal
   * polygon on integer vertices. Avoids floating-point division/rounding errors.
   */
  function isCellInsideOrthogonalPolygon(cx, cy, polygon) {
    if (!Array.isArray(polygon) || polygon.length < 4) {
      return false;
    }
    let crossings = 0;
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i];
      const b = polygon[(i + 1) % polygon.length];
      // Only vertical edges (a.x === b.x) can cross horizontal scanline y = cy + 0.5
      if (a.x !== b.x) {
        continue;
      }
      const minY = a.y < b.y ? a.y : b.y;
      const maxY = a.y > b.y ? a.y : b.y;
      // Half-open [minY, maxY) avoids vertex double-counting; edge strictly right of cell center (a.x >= cx + 1)
      if (cy >= minY && cy < maxY && a.x > cx) {
        crossings++;
      }
    }
    return (crossings & 1) === 1;
  }

  /**
   * General ray-casting fallback for arbitrary polygons.
   */
  function isPointInPolygon(px, py, polygon) {
    if (!Array.isArray(polygon) || polygon.length < 3) {
      return false;
    }
    if (Number.isInteger(px - 0.5) && Number.isInteger(py - 0.5)) {
      const isOrthogonal = polygon.every((p, idx) => {
        const q = polygon[(idx + 1) % polygon.length];
        return p.x === q.x || p.y === q.y;
      });
      if (isOrthogonal) {
        return isCellInsideOrthogonalPolygon(Math.floor(px), Math.floor(py), polygon);
      }
    }
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const xi = polygon[i].x;
      const yi = polygon[i].y;
      const xj = polygon[j].x;
      const yj = polygon[j].y;
      if (yi === yj) continue;
      const intersect =
        yi > py !== yj > py &&
        px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
      if (intersect) {
        inside = !inside;
      }
    }
    return inside;
  }

  /**
   * Partition remaining uncaptured playable cells into connected components,
   * using trace edges as walls. Returns components sorted smallest-first.
   */
  function findPlayableComponentsWithTraceWalls(grid, traceNodes, dampersActive) {
    const rows = grid.length;
    const cols = rows > 0 ? grid[0].length : 0;

    const wallEdges = new Set();
    for (let i = 0; i < traceNodes.length - 1; i++) {
      const a = traceNodes[i];
      const b = traceNodes[i + 1];
      wallEdges.add(edgeKey(a.x, a.y, b.x, b.y));
    }

    const visited = Array.from({ length: rows }, () => new Array(cols).fill(false));
    const components = [];

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        if (visited[y][x] || !isCellUncapturedPlayable(grid[y][x], dampersActive)) {
          continue;
        }
        const comp = [];
        const queue = [{ x, y }];
        visited[y][x] = true;
        let head = 0;

        while (head < queue.length) {
          const cell = queue[head++];
          comp.push(cell);

          // Four orthogonal neighbor cells and the shared grid edge between them
          const steps = [
            { nx: cell.x + 1, ny: cell.y, ex1: cell.x + 1, ey1: cell.y, ex2: cell.x + 1, ey2: cell.y + 1 },
            { nx: cell.x - 1, ny: cell.y, ex1: cell.x, ey1: cell.y, ex2: cell.x, ey2: cell.y + 1 },
            { nx: cell.x, ny: cell.y + 1, ex1: cell.x, ey1: cell.y + 1, ex2: cell.x + 1, ey2: cell.y + 1 },
            { nx: cell.x, ny: cell.y - 1, ex1: cell.x, ey1: cell.y, ex2: cell.x + 1, ey2: cell.y }
          ];

          for (const s of steps) {
            if (s.nx < 0 || s.ny < 0 || s.nx >= cols || s.ny >= rows) {
              continue;
            }
            if (visited[s.ny][s.nx]) {
              continue;
            }
            if (!isCellUncapturedPlayable(grid[s.ny][s.nx], dampersActive)) {
              continue;
            }
            if (wallEdges.has(edgeKey(s.ex1, s.ey1, s.ex2, s.ey2))) {
              continue;
            }
            visited[s.ny][s.nx] = true;
            queue.push({ x: s.nx, y: s.ny });
          }
        }
        components.push(comp);
      }
    }

    components.sort((a, b) => a.length - b.length);
    return components;
  }

  /**
   * Solve which cells are captured when a boundary-to-boundary trace closes.
   * Captures all connected components smaller than the single largest component.
   */
  function solveBoundaryCapture(grid, traceNodes, dampersActive) {
    const components = findPlayableComponentsWithTraceWalls(grid, traceNodes, dampersActive);
    if (components.length < 2) {
      return { capturedCells: [], remainingCells: components[0] || [] };
    }

    const capturedCells = [];
    for (let i = 0; i < components.length - 1; i++) {
      for (const cell of components[i]) {
        capturedCells.push(cell);
      }
    }
    const remainingCells = components[components.length - 1];
    return { capturedCells, remainingCells };
  }

  /**
   * Deduplicate cell coordinates and filter out non-playable or already-captured cells.
   */
  function sanitizeCapturedCells(grid, cells, dampersActive) {
    if (!Array.isArray(cells) || cells.length === 0) {
      return [];
    }
    const rows = grid.length;
    const cols = rows > 0 ? grid[0].length : 0;
    const seen = new Set();
    const unique = [];

    for (const c of cells) {
      if (!c || !Number.isInteger(c.x) || !Number.isInteger(c.y)) {
        continue;
      }
      if (c.x < 0 || c.y < 0 || c.x >= cols || c.y >= rows) {
        continue;
      }
      if (!isCellUncapturedPlayable(grid[c.y][c.x], dampersActive)) {
        continue;
      }
      const key = `${c.x},${c.y}`;
      if (!seen.has(key)) {
        seen.add(key);
        unique.push({ x: c.x, y: c.y });
      }
    }
    return unique;
  }

  /**
   * Validate that a list of grid nodes forms a valid orthogonal grid-edge sequence.
   */
  function validateOrthogonalTrace(grid, nodes) {
    if (!Array.isArray(grid) || grid.length === 0 || !Array.isArray(nodes) || nodes.length < 2) {
      return { valid: false, reason: "INVALID TRACE LENGTH" };
    }
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (!n || !Number.isInteger(n.x) || !Number.isInteger(n.y) || !isValidNode(grid, n.x, n.y)) {
        return { valid: false, reason: "OUT-OF-BOUNDS POLYGON NODE" };
      }
      if (i > 0) {
        const prev = nodes[i - 1];
        if (Math.abs(n.x - prev.x) + Math.abs(n.y - prev.y) !== 1) {
          return { valid: false, reason: "NON-ORTHOGONAL POLYGON EDGE" };
        }
      }
    }
    return { valid: true, reason: "" };
  }

  /**
   * Solve which uncaptured playable cells lie strictly inside a closed self-loop polygon.
   */
  function solveSelfLoopCapture(grid, cycleNodes, dampersActive) {
    if (!Array.isArray(cycleNodes) || cycleNodes.length < 4) {
      return { capturedCells: [], shoelaceArea: 0 };
    }
    const rows = grid.length;
    const cols = rows > 0 ? grid[0].length : 0;

    let minX = cols;
    let maxX = 0;
    let minY = rows;
    let maxY = 0;
    for (const p of cycleNodes) {
      if (!p || !Number.isInteger(p.x) || !Number.isInteger(p.y)) {
        return { capturedCells: [], shoelaceArea: 0 };
      }
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }

    const rawCells = [];
    for (let y = Math.max(0, minY); y < Math.min(rows, maxY); y++) {
      for (let x = Math.max(0, minX); x < Math.min(cols, maxX); x++) {
        if (!isCellUncapturedPlayable(grid[y][x], dampersActive)) {
          continue;
        }
        if (isCellInsideOrthogonalPolygon(x, y, cycleNodes)) {
          rawCells.push({ x, y });
        }
      }
    }

    return {
      capturedCells: sanitizeCapturedCells(grid, rawCells, dampersActive),
      shoelaceArea: computePolygonArea(cycleNodes)
    };
  }

  /**
   * Convert a closed boundary trace + closing node into a validated region
   * and compute its exact enclosed integer grid-cell area safely.
   */
  function evaluateClosedBoundary(grid, traceNodes, closingNode, dampersActive) {
    if (!Array.isArray(traceNodes) || traceNodes.length < 2 || !closingNode) {
      return {
        valid: false,
        closureType: "NONE",
        reason: "INCOMPLETE BOUNDARY",
        polygon: [],
        cells: [],
        area: 0
      };
    }

    const fullTrace = traceNodes.concat([{ x: closingNode.x, y: closingNode.y }]);
    const check = validateOrthogonalTrace(grid, fullTrace);
    if (!check.valid) {
      return {
        valid: false,
        closureType: "INVALID",
        reason: check.reason,
        polygon: fullTrace,
        cells: [],
        area: 0
      };
    }

    // 1. Check for self-loop polygon closure onto starting point or earlier trace node
    let selfLoopIdx = -1;
    for (let i = 0; i <= traceNodes.length - 3; i++) {
      if (traceNodes[i].x === closingNode.x && traceNodes[i].y === closingNode.y) {
        selfLoopIdx = i;
        break;
      }
    }

    if (selfLoopIdx !== -1) {
      const polygon = traceNodes.slice(selfLoopIdx);
      const shoelace = computePolygonArea(polygon);
      if (shoelace <= 0) {
        return {
          valid: false,
          closureType: "SELF_LOOP",
          reason: "ZERO-AREA POLYGON",
          polygon,
          cells: [],
          area: 0
        };
      }
      const res = solveSelfLoopCapture(grid, polygon, dampersActive);
      if (res.capturedCells.length === 0) {
        return {
          valid: false,
          closureType: "SELF_LOOP",
          reason: "NO ENCLOSED PLAYABLE CELLS",
          polygon,
          cells: [],
          area: 0
        };
      }
      return {
        valid: true,
        closureType: "SELF_LOOP",
        reason: "",
        polygon,
        cells: res.capturedCells,
        area: res.capturedCells.length
      };
    }

    // 2. Check for boundary-to-boundary split closure
    if (isSafeBoundaryNode(grid, closingNode.x, closingNode.y, dampersActive)) {
      const split = solveBoundaryCapture(grid, fullTrace, dampersActive);
      const cleanCells = sanitizeCapturedCells(grid, split.capturedCells, dampersActive);
      if (cleanCells.length === 0) {
        return {
          valid: false,
          closureType: "BOUNDARY_SPLIT",
          reason: "UNCLOSED / ZERO-AREA TRACE",
          polygon: fullTrace,
          cells: [],
          area: 0
        };
      }
      return {
        valid: true,
        closureType: "BOUNDARY_SPLIT",
        reason: "",
        polygon: fullTrace,
        cells: cleanCells,
        area: cleanCells.length
      };
    }

    return {
      valid: false,
      closureType: "OPEN",
      reason: "BOUNDARY NOT CLOSED",
      polygon: fullTrace,
      cells: [],
      area: 0
    };
  }

  /**
   * Distance squared from point (px, py) to segment (ax, ay)-(bx, by).
   */
  function pointToSegmentDistSq(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) {
      const ex = px - ax;
      const ey = py - ay;
      return ex * ex + ey * ey;
    }
    let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
    if (t < 0) t = 0;
    if (t > 1) t = 1;
    const projX = ax + t * dx;
    const projY = ay + t * dy;
    const rx = px - projX;
    const ry = py - projY;
    return rx * rx + ry * ry;
  }

  /**
   * Check whether a circular sweeper collides with any segment of activeTrace
   * or the player's current interpolated position while tracing.
   */
  function checkSweeperHitsTrace(sweeper, activeTrace, playerPos) {
    if (!activeTrace || activeTrace.length === 0) {
      return false;
    }
    const hitRadiusSq = (sweeper.radius + 0.08) * (sweeper.radius + 0.08);

    for (let i = 0; i < activeTrace.length - 1; i++) {
      const a = activeTrace[i];
      const b = activeTrace[i + 1];
      if (pointToSegmentDistSq(sweeper.x, sweeper.y, a.x, a.y, b.x, b.y) <= hitRadiusSq) {
        return true;
      }
    }

    const tail = activeTrace[activeTrace.length - 1];
    if (
      pointToSegmentDistSq(
        sweeper.x,
        sweeper.y,
        tail.x,
        tail.y,
        playerPos.x,
        playerPos.y
      ) <= hitRadiusSq
    ) {
      return true;
    }

    return false;
  }

  /**
   * Check whether an expanding resonance ring crosses any active trace node.
   */
  function checkPulseRingHitsTrace(ring, activeTrace, playerPos) {
    if (!activeTrace || activeTrace.length < 2) {
      return false;
    }
    const band = 0.22;
    const checkPoint = (px, py) => {
      const dist = Math.hypot(px - ring.x, py - ring.y);
      return Math.abs(dist - ring.radius) <= band;
    };

    for (let i = 1; i < activeTrace.length; i++) {
      if (checkPoint(activeTrace[i].x, activeTrace[i].y)) {
        return true;
      }
    }
    return checkPoint(playerPos.x, playerPos.y);
  }

  /**
   * Find a valid fallback spawn node on the amphitheater boundary.
   */
  function findSafeSpawnNode(grid, dampersActive) {
    const rows = grid.length;
    const cols = rows > 0 ? grid[0].length : 0;
    for (let y = 0; y <= rows; y++) {
      for (let x = 0; x <= cols; x++) {
        if (isSafeBoundaryNode(grid, x, y, dampersActive)) {
          return { x, y };
        }
      }
    }
    return { x: 0, y: 0 };
  }

  /**
   * Find an adjacent safe boundary node for pairing the two-node planimeter anchor.
   */
  function findAdjacentSafeNode(grid, node, dampersActive) {
    const dirs = [
      { dx: -1, dy: 0 },
      { dx: 1, dy: 0 },
      { dx: 0, dy: -1 },
      { dx: 0, dy: 1 }
    ];
    for (const d of dirs) {
      const nx = node.x + d.dx;
      const ny = node.y + d.dy;
      if (
        isEdgeTraversable(grid, node.x, node.y, nx, ny, dampersActive) &&
        isSafeBoundaryNode(grid, nx, ny, dampersActive)
      ) {
        return { x: nx, y: ny };
      }
    }
    return { x: node.x, y: node.y };
  }

  MPP.Collision = {
    getCellType,
    isCellSolid,
    isCellUncapturedPlayable,
    isValidNode,
    isValidPlayableNode,
    getEdgeAdjacentCellCoords,
    isEdgeTraversable,
    isEdgeInOpenField,
    isSafeBoundaryNode,
    edgeKey,
    isEdgeInTrace,
    findNodePath,
    computePolygonArea,
    isCellInsideOrthogonalPolygon,
    isPointInPolygon,
    sanitizeCapturedCells,
    validateOrthogonalTrace,
    solveBoundaryCapture,
    solveSelfLoopCapture,
    evaluateClosedBoundary,
    checkSweeperHitsTrace,
    checkPulseRingHitsTrace,
    findSafeSpawnNode,
    findAdjacentSafeNode
  };
})(window);
