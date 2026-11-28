"use strict";

const SVG_NS = "http://www.w3.org/2000/svg";
const GRID = { x: 70, y: 40, step: 80, columns: 9, rows: 5 };
const state = {
  branches: [],
  grounds: new Set(),
  groundRotations: new Map(),
  tool: "select",
  pendingNode: null,
  nextId: 1,
  solution: null,
  selectedBranchId: null,
  selectedGroundKey: null,
  draggingBranchId: null,
  dragOrigin: null
};

const canvas = document.querySelector("#circuit-canvas");
const branchLayer = document.querySelector("#branches");
const groundLayer = document.querySelector("#grounds");
const nodeLayer = document.querySelector("#nodes");
const partsList = document.querySelector("#parts-list");
const results = document.querySelector("#results");
const status = document.querySelector("#result-status");
const hint = document.querySelector("#tool-hint");

function nodeKey(row, column) {
  return `${row},${column}`;
}

function nodePosition(key) {
  const [row, column] = key.split(",").map(Number);
  return { x: GRID.x + column * GRID.step, y: GRID.y + row * GRID.step };
}

function nearestGridNode(clientX, clientY) {
  const point = canvasPoint(clientX, clientY);
  return nearestGridKey(point.x, point.y);
}

function canvasPoint(clientX, clientY) {
  const matrix = canvas.getScreenCTM();
  if (!matrix) throw new Error("The circuit canvas is not currently available.");
  const point = canvas.createSVGPoint();
  point.x = clientX;
  point.y = clientY;
  return point.matrixTransform(matrix.inverse());
}

function nearestGridKey(x, y) {
  const column = Math.max(0, Math.min(GRID.columns - 1, Math.round((x - GRID.x) / GRID.step)));
  const row = Math.max(0, Math.min(GRID.rows - 1, Math.round((y - GRID.y) / GRID.step)));
  return nodeKey(row, column);
}

function svgElement(name, attributes = {}) {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

function addSvgText(parent, text, x, y, className) {
  const element = svgElement("text", { x, y, class: className });
  element.textContent = text;
  parent.append(element);
  return element;
}

function addBranch(type, a, b, value) {
  state.branches.push({
    id: state.nextId++,
    type,
    a,
    b,
    wireWidth: 2,
    value: type === "wire" || type === "switch" ? null : value,
    closed: type === "switch" ? true : undefined
  });
  splitWiresAtNodes(allNodeKeys());
  state.solution = null;
  status.textContent = "Circuit changed — run again";
  render();
}

function setTool(tool) {
  state.tool = tool;
  state.pendingNode = null;
  if (tool !== "select") {
    state.selectedBranchId = null;
    state.selectedGroundKey = null;
    updateCanvasActions();
  }
  document.querySelectorAll(".tool-card").forEach((button) => {
    const active = button.dataset.tool === tool;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });

  const descriptions = {
    select: "Choose a component or ground to inspect, move, or rotate with R.",
    resistor: "Click any two grid nodes to place a resistor.",
    variable: "Click any two grid nodes to place a variable resistor.",
    capacitor: "Click any two grid nodes to place a capacitor.",
    inductor: "Click any two grid nodes to place an inductor.",
    switch: "Click any two grid nodes to place a switch.",
    source: "Click any two grid nodes; the first is positive.",
    wire: "Click any two grid nodes to connect them with a wire.",
    ground: "Click a node to attach ground."
  };
  hint.textContent = descriptions[tool];
  canvas.style.cursor = tool === "select" ? "default" : "crosshair";
  renderCanvas();
}

function branchGeometry(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const angle = Math.atan2(dy, dx);
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const px = -uy;
  const py = ux;
  const cx = (a.x + b.x) / 2;
  const cy = (a.y + b.y) / 2;
  const point = (along, offset = 0) => ({
    x: cx + ux * along + px * offset,
    y: cy + uy * along + py * offset
  });
  return { ux, uy, px, py, cx, cy, point };
}

function drawResistor(group, a, b, branch) {
  const { ux, uy, px, py, cx, cy } = branchGeometry(a, b);
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const half = Math.min(20, length * 0.2);
  const bodyLength = half * 2;
  const start = { x: cx - ux * half, y: cy - uy * half };
  const end = { x: cx + ux * half, y: cy + uy * half };
  const leadA = svgElement("path", { d: `M ${a.x} ${a.y} L ${start.x} ${start.y}`, class: "branch-line" });
  const leadB = svgElement("path", { d: `M ${end.x} ${end.y} L ${b.x} ${b.y}`, class: "branch-line" });
  group.append(leadA, leadB);

  const points = [];
  const steps = 8;
  for (let i = 0; i <= steps; i++) {
    const along = i / steps;
    const offset = i === 0 || i === steps ? 0 : (i % 2 === 0 ? -7 : 7);
    points.push(`${start.x + ux * bodyLength * along + px * offset},${start.y + uy * bodyLength * along + py * offset}`);
  }
  group.append(svgElement("polyline", { points: points.join(" "), class: "symbol-resistor" }));
  addSvgText(group, `R${branch.id}`, cx + px * 18, cy + py * 18, "branch-label");
}

function drawSource(group, a, b, branch) {
  const { ux, uy, px, py, cx, cy } = branchGeometry(a, b);
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const radius = Math.min(17, length * 0.23);
  group.append(
    svgElement("path", { d: `M ${a.x} ${a.y} L ${cx - ux * radius} ${cy - uy * radius}`, class: "branch-line" }),
    svgElement("path", { d: `M ${cx + ux * radius} ${cy + uy * radius} L ${b.x} ${b.y}`, class: "branch-line" }),
    svgElement("circle", { cx, cy, r: radius, class: "symbol-source" })
  );
  addSvgText(group, "+", cx - ux * radius * 0.45, cy - uy * radius * 0.45, "symbol-mark");
  addSvgText(group, "−", cx + ux * radius * 0.45, cy + uy * radius * 0.45, "symbol-mark");
  addSvgText(group, `V${branch.id}`, cx - py * (radius + 7), cy + px * (radius + 7), "branch-label");
}

function drawBranch(branch) {
  const wireWidth = Number.isFinite(branch.wireWidth) ? branch.wireWidth : 2;
  const group = svgElement("g", {
    "data-branch-id": branch.id,
    "pointer-events": state.tool === "select" ? "auto" : "none"
  });
  group.style.setProperty("--branch-wire-width", `${wireWidth}px`);
  group.style.setProperty("--current-flow-width", `${Math.max(3, wireWidth + 1)}px`);
  const a = nodePosition(branch.a);
  const b = nodePosition(branch.b);

  if (branch.type === "wire") {
    group.append(svgElement("path", { d: `M ${a.x} ${a.y} L ${b.x} ${b.y}`, class: "branch-line wire" }));
    addSvgText(group, `W${branch.id}`, (a.x + b.x) / 2, (a.y + b.y) / 2 - 7, "branch-label");
  } else if (branch.type === "resistor" || branch.type === "variable") {
    drawResistor(group, a, b, branch);
  } else if (branch.type === "source") {
    drawSource(group, a, b, branch);
  } else if (branch.type === "capacitor") {
    const { point, cx, cy, px, py } = branchGeometry(a, b);
    const leadA = point(-8);
    const plateA = point(-3, -13);
    const plateB = point(-3, 13);
    const plateC = point(3, -13);
    const plateD = point(3, 13);
    const leadB = point(8);
    group.append(svgElement("path", {
      d: `M ${a.x} ${a.y} L ${leadA.x} ${leadA.y} M ${plateA.x} ${plateA.y} L ${plateB.x} ${plateB.y} M ${plateC.x} ${plateC.y} L ${plateD.x} ${plateD.y} M ${leadB.x} ${leadB.y} L ${b.x} ${b.y}`,
      class: "branch-line"
    }));
    addSvgText(group, `C${branch.id}`, cx - py * 20, cy + px * 20, "branch-label");
  } else if (branch.type === "inductor") {
    const { px, py, cx, cy, point } = branchGeometry(a, b);
    const start = point(-14);
    const first = point(-7, -13);
    const middle = point(7, -13);
    const end = point(14);
    group.append(svgElement("path", {
      d: `M ${a.x} ${a.y} L ${start.x} ${start.y} C ${point(-10, -13).x} ${point(-10, -13).y}, ${point(-8, -13).x} ${point(-8, -13).y}, ${first.x} ${first.y} C ${point(-3, -20).x} ${point(-3, -20).y}, ${point(3, -20).x} ${point(3, -20).y}, ${middle.x} ${middle.y} C ${point(10, -13).x} ${point(10, -13).y}, ${point(12, -13).x} ${point(12, -13).y}, ${end.x} ${end.y} L ${b.x} ${b.y}`,
      class: "branch-line"
    }));
    addSvgText(group, `L${branch.id}`, cx - py * 22, cy + px * 22, "branch-label");
  } else if (branch.type === "switch") {
    const { point, cx, cy, px, py } = branchGeometry(a, b);
    const closed = branch.closed !== false;
    const start = point(-14);
    const end = point(14, closed ? 0 : -15);
    const terminal = point(14);
    group.append(svgElement("path", {
      d: `M ${a.x} ${a.y} L ${start.x} ${start.y} M ${start.x} ${start.y} L ${end.x} ${end.y} M ${terminal.x} ${terminal.y} L ${b.x} ${b.y}`,
      class: "branch-line"
    }));
    addSvgText(group, `SW${branch.id}`, cx - py * 22, cy + px * 22, "branch-label");
  }

  const branchCurrent = state.solution?.branchCurrents.find((result) => result.branch.id === branch.id)?.current;
  if (Number.isFinite(branchCurrent) && branchCurrent !== 0) {
    const flowingFromA = branchCurrent > 0;
    const flow = svgElement("path", {
      d: flowingFromA
        ? `M ${a.x} ${a.y} L ${b.x} ${b.y}`
        : `M ${b.x} ${b.y} L ${a.x} ${a.y}`,
      class: "current-flow",
      "marker-end": "url(#current-arrow)"
    });
    const title = svgElement("title");
    const from = flowingFromA ? branch.a : branch.b;
    const to = flowingFromA ? branch.b : branch.a;
    title.textContent = `Current ${formatValue(Math.abs(branchCurrent), "A")} flowing from terminal ${from.replace(",", ":")} to ${to.replace(",", ":")}`;
    flow.append(title);
    const firstLabel = group.querySelector(".branch-label");
    group.insertBefore(flow, firstLabel || null);
  }

  const hit = svgElement("path", {
    d: `M ${a.x} ${a.y} L ${b.x} ${b.y}`,
    class: `branch-hit${state.selectedBranchId === branch.id ? " selected" : ""}`
  });
  group.append(hit);
  hit.addEventListener("pointerdown", (event) => {
    if (state.tool !== "select") return;
    event.stopPropagation();
    state.selectedBranchId = branch.id;
    state.selectedGroundKey = null;
    state.draggingBranchId = branch.id;
    state.dragOrigin = {
      branchId: branch.id,
      branchA: branch.a,
      branchB: branch.b,
      startPoint: canvasPoint(event.clientX, event.clientY),
      dx: 0,
      dy: 0,
      moved: false
    };
    hit.setPointerCapture?.(event.pointerId);
    updateCanvasActions();
    hit.classList.add("selected");
  });
  hit.addEventListener("pointermove", (event) => {
    const drag = state.dragOrigin;
    if (state.draggingBranchId !== branch.id || drag?.branchId !== branch.id) return;
    const pointer = canvasPoint(event.clientX, event.clientY);
    drag.dx = pointer.x - drag.startPoint.x;
    drag.dy = pointer.y - drag.startPoint.y;
    drag.moved = Math.hypot(drag.dx, drag.dy) >= 2;
    group.setAttribute("transform", `translate(${drag.dx} ${drag.dy})`);
  });
  const finishDrag = () => {
    if (state.draggingBranchId === branch.id) {
      state.draggingBranchId = null;
      const drag = state.dragOrigin;
      state.dragOrigin = null;
      if (!drag?.moved) {
        group.removeAttribute("transform");
        return;
      }

      const startA = nodePosition(drag.branchA);
      const targetA = nearestGridKey(startA.x + drag.dx, startA.y + drag.dy);
      const [targetRow, targetColumn] = targetA.split(",").map(Number);
      const [startARow, startAColumn] = drag.branchA.split(",").map(Number);
      const [startBRow, startBColumn] = drag.branchB.split(",").map(Number);
      const targetB = nodeKey(
        startBRow + targetRow - startARow,
        startBColumn + targetColumn - startAColumn
      );
      const [targetBRow, targetBColumn] = targetB.split(",").map(Number);
      if (targetBRow >= 0 && targetBRow < GRID.rows && targetBColumn >= 0 && targetBColumn < GRID.columns) {
        branch.a = targetA;
        branch.b = targetB;
        splitWiresAtNodes(allNodeKeys());
        state.solution = null;
        renderEmptyResults();
        status.textContent = "Component moved — run again";
      } else {
        status.textContent = "Cannot move component outside the grid";
      }
      renderCanvas();
      renderParts();
    }
  };
  const cancelDrag = () => {
    if (state.draggingBranchId !== branch.id) return;
    state.draggingBranchId = null;
    state.dragOrigin = null;
    renderCanvas();
  };
  hit.addEventListener("pointerup", finishDrag);
  hit.addEventListener("pointercancel", cancelDrag);
  hit.addEventListener("lostpointercapture", cancelDrag);
  hit.addEventListener("click", (event) => {
    if (state.tool !== "select") return;
    state.selectedBranchId = branch.id;
    state.selectedGroundKey = null;
    updateCanvasActions();
    const card = document.querySelector(`[data-card-id="${branch.id}"]`);
    if (card) {
      card.scrollIntoView({ behavior: "smooth", block: "nearest" });
      card.classList.add("part-highlight");
      window.setTimeout(() => card.classList.remove("part-highlight"), 700);
    }
    renderCanvas();
    event.stopPropagation();
  });
  branchLayer.append(group);
}

function drawGround(key) {
  const { x, y } = nodePosition(key);
  const rotation = state.groundRotations.get(key) || 0;
  const group = svgElement("g", {
    transform: `rotate(${rotation} ${x} ${y})`,
    "pointer-events": state.tool === "select" || state.tool === "ground" ? "auto" : "none"
  });
  group.append(svgElement("path", {
    d: `M ${x} ${y} L ${x} ${y + 9} M ${x - 10} ${y + 9} L ${x + 10} ${y + 9} M ${x - 7} ${y + 13} L ${x + 7} ${y + 13} M ${x - 3} ${y + 17} L ${x + 3} ${y + 17}`,
    class: `ground-symbol${state.selectedGroundKey === key ? " selected" : ""}`
  }));
  group.addEventListener("click", (event) => {
    if (state.tool === "ground") {
      state.grounds.delete(key);
      state.groundRotations.delete(key);
      if (state.selectedGroundKey === key) state.selectedGroundKey = null;
      state.solution = null;
      updateCanvasActions();
      render();
      event.stopPropagation();
    } else if (state.tool === "select") {
      state.selectedBranchId = null;
      state.selectedGroundKey = key;
      updateCanvasActions();
      renderCanvas();
      event.stopPropagation();
    }
  });
  groundLayer.append(group);
}

function allGridKeys() {
  const keys = [];
  for (let row = 0; row < GRID.rows; row++) {
    for (let column = 0; column < GRID.columns; column++) {
      keys.push(nodeKey(row, column));
    }
  }
  return keys;
}

function allNodeKeys() {
  const keys = new Set(state.grounds);
  state.branches.forEach((branch) => {
    keys.add(branch.a);
    keys.add(branch.b);
  });
  return [...keys].sort((a, b) => {
    const [ar, ac] = a.split(",").map(Number);
    const [br, bc] = b.split(",").map(Number);
    return ar - br || ac - bc;
  });
}

function splitWiresAtNodes(nodeKeys) {
  const splitBranches = [];
  state.branches.forEach((branch) => {
    if (branch.type !== "wire") {
      splitBranches.push(branch);
      return;
    }

    const start = nodePosition(branch.a);
    const end = nodePosition(branch.b);
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lengthSquared = dx * dx + dy * dy;
    const cuts = nodeKeys
      .map((key) => {
        const point = nodePosition(key);
        const px = point.x - start.x;
        const py = point.y - start.y;
        const t = (px * dx + py * dy) / lengthSquared;
        const cross = px * dy - py * dx;
        return Math.abs(cross) < 1e-6 && t > 1e-9 && t < 1 - 1e-9 ? { key, t } : null;
      })
      .filter(Boolean)
      .sort((a, b) => a.t - b.t);

    let segmentStart = branch.a;
    let segmentId = branch.id;
    cuts.forEach(({ key }) => {
      splitBranches.push({ ...branch, id: segmentId, a: segmentStart, b: key });
      segmentStart = key;
      segmentId = state.nextId++;
    });
    splitBranches.push({ ...branch, id: segmentId, a: segmentStart, b: branch.b });
  });
  state.branches = splitBranches;
}

function handleNodeClick(key) {
  if (state.tool === "ground") {
    if (state.grounds.has(key)) {
      state.grounds.delete(key);
      state.groundRotations.delete(key);
      if (state.selectedGroundKey === key) state.selectedGroundKey = null;
    } else {
      state.grounds.add(key);
      state.groundRotations.set(key, 0);
      splitWiresAtNodes(allNodeKeys());
    }
    state.solution = null;
    status.textContent = "Circuit changed — run again";
    updateCanvasActions();
    render();
    return;
  }
  if (state.tool === "select") {
    if (state.grounds.has(key)) {
      state.selectedBranchId = null;
      state.selectedGroundKey = key;
      updateCanvasActions();
      renderCanvas();
    } else if (state.selectedGroundKey !== null) {
      state.selectedGroundKey = null;
      updateCanvasActions();
      renderCanvas();
    }
    return;
  }
  if (state.pendingNode === null) {
    state.pendingNode = key;
    renderCanvas();
    return;
  }
  if (state.pendingNode === key) {
    state.pendingNode = null;
    renderCanvas();
    return;
  }

  const first = state.pendingNode;
  const tool = state.tool;
  state.pendingNode = null;
  const defaults = {
    wire: null,
    resistor: 1000,
    variable: 500,
    capacitor: 0.000001,
    inductor: 0.1,
    switch: null,
    source: 9
  };
  if (tool === "wire") {
    addBranch("wire", first, key);
  } else {
    const branchId = state.nextId;
    addBranch(tool, first, key, defaults[tool]);
    renderParts();
    const input = document.querySelector(`[data-value-id="${branchId}"]`);
    input?.focus();
    input?.select();
  }
  setTool("select");
}

function updateCanvasActions() {
  const selectedBranch = state.branches.find((branch) => branch.id === state.selectedBranchId);
  const hasSelection = Boolean(selectedBranch || (state.selectedGroundKey !== null && state.grounds.has(state.selectedGroundKey)));
  document.querySelector("#rotate-button")?.toggleAttribute("disabled", !hasSelection);
  document.querySelector("#delete-button")?.toggleAttribute("disabled", !hasSelection);
}

function rotateSelectedItem() {
  const branch = state.branches.find((item) => item.id === state.selectedBranchId);
  if (branch) {
    const a = nodePosition(branch.a);
    const b = nodePosition(branch.b);
    const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const angle = Math.PI / 4;
    const rotatePoint = (point) => {
      const dx = point.x - center.x;
      const dy = point.y - center.y;
      return {
        x: center.x + dx * Math.cos(angle) - dy * Math.sin(angle),
        y: center.y + dx * Math.sin(angle) + dy * Math.cos(angle)
      };
    };
    const rotatedA = rotatePoint(a);
    const rotatedB = rotatePoint(b);
    const newA = nearestGridKey(rotatedA.x, rotatedA.y);
    const newB = nearestGridKey(rotatedB.x, rotatedB.y);
    if (newA === newB) {
      status.textContent = "Cannot rotate: both terminals would snap to the same grid node";
      return;
    }
    branch.a = newA;
    branch.b = newB;
    splitWiresAtNodes(allNodeKeys());
    state.solution = null;
    status.textContent = "Branch rotated to new grid nodes — run again";
    render();
    return;
  }

  if (state.selectedGroundKey !== null && state.grounds.has(state.selectedGroundKey)) {
    const rotation = ((state.groundRotations.get(state.selectedGroundKey) || 0) + 45) % 360;
    state.groundRotations.set(state.selectedGroundKey, rotation);
    status.textContent = `Ground rotated to ${rotation}°`;
    renderCanvas();
  }
}

function deleteSelectedItem() {
  if (state.selectedBranchId !== null) {
    state.branches = state.branches.filter((branch) => branch.id !== state.selectedBranchId);
  } else if (state.selectedGroundKey !== null) {
    state.grounds.delete(state.selectedGroundKey);
    state.groundRotations.delete(state.selectedGroundKey);
  } else {
    return;
  }
  state.selectedBranchId = null;
  state.selectedGroundKey = null;
  state.solution = null;
  status.textContent = "Selection removed — run again";
  updateCanvasActions();
  render();
}

function renderCanvas() {
  branchLayer.replaceChildren();
  groundLayer.replaceChildren();
  nodeLayer.replaceChildren();
  state.branches.forEach(drawBranch);
  state.grounds.forEach(drawGround);
  const nodeLabels = new Map();
  if (state.solution) {
    state.solution.groundKeys.forEach((key) => nodeLabels.set(key, "GND"));
    state.solution.nodeVoltages.forEach((node, index) => {
      node.keys.forEach((key) => nodeLabels.set(key, String(index + 1)));
    });
  }
  const connectedNodes = new Set(allNodeKeys());
  allGridKeys().forEach((key) => {
    const { x, y } = nodePosition(key);
    const nodeGroup = svgElement("g");
    const point = svgElement("circle", {
      cx: x,
      cy: y,
      r: state.pendingNode === key ? 8 : 6,
      class: `node-point${connectedNodes.has(key) ? " connected" : ""}${state.pendingNode === key ? " pending" : ""}`,
      tabindex: "0",
      role: "button",
      "aria-label": `Node at row ${key.split(",")[0]}, column ${key.split(",")[1]}`
    });
    point.addEventListener("click", (event) => {
      event.stopPropagation();
      handleNodeClick(key);
    });
    point.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        handleNodeClick(key);
      }
    });
    nodeGroup.append(point);
    const label = nodeLabels.get(key);
    if (label) {
      const isGround = label === "GND";
      addSvgText(nodeGroup, label, x, y + (isGround ? 30 : -16), isGround ? "node-label ground-label" : "node-label");
    }
    nodeLayer.append(nodeGroup);
  });
}

function formatValue(value, unit) {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (unit === "Ω" && abs >= 1000) return `${(value / 1000).toPrecision(4)} kΩ`;
  if (unit === "V" && abs >= 1000) return `${(value / 1000).toPrecision(4)} kV`;
  if (unit === "A") {
    if (abs > 0 && abs < 0.001) return `${(value * 1e6).toPrecision(4)} µA`;
    if (abs > 0 && abs < 1) return `${(value * 1e3).toPrecision(4)} mA`;
  }
  return `${Number(value.toPrecision(5))} ${unit}`;
}

function branchName(branch) {
  const names = {
    wire: `Wire W${branch.id}`,
    source: `Source V${branch.id}`,
    resistor: `Resistor R${branch.id}`,
    variable: `Variable R${branch.id}`,
    capacitor: `Capacitor C${branch.id}`,
    inductor: `Inductor L${branch.id}`,
    switch: `Switch SW${branch.id}`
  };
  return names[branch.type] || `Component ${branch.id}`;
}

function renderParts() {
  if (state.branches.length === 0) {
    partsList.innerHTML = '<p class="empty-parts">No parts placed yet. Choose a tool and click two nodes on the grid.</p>';
  } else {
    partsList.replaceChildren();
    state.branches.forEach((branch) => {
      const card = document.createElement("div");
      card.className = "part-card";
      card.dataset.cardId = branch.id;
      const kind = document.createElement("span");
      kind.className = "part-kind";
      kind.textContent = ({ wire: "─", source: "V", resistor: "R", variable: "VR", capacitor: "C", inductor: "L", switch: "SW" })[branch.type] || "•";
      const meta = document.createElement("div");
      meta.className = "part-meta";
      const name = document.createElement("span");
      name.className = "part-name";
      name.textContent = `${branchName(branch)} · ${branch.a.replace(",", ":")} → ${branch.b.replace(",", ":")}`;
      meta.append(name);

      const thickness = document.createElement("label");
      thickness.className = "wire-thickness";
      const thicknessName = document.createElement("span");
      thicknessName.textContent = branch.type === "wire" ? "Wire thickness" : "Lead thickness";
      const thicknessInput = document.createElement("input");
      thicknessInput.type = "range";
      thicknessInput.min = "1";
      thicknessInput.max = "8";
      thicknessInput.step = "0.5";
      thicknessInput.value = String(Number.isFinite(branch.wireWidth) ? branch.wireWidth : 2);
      thicknessInput.setAttribute("aria-label", `${branchName(branch)} ${thicknessName.textContent.toLowerCase()}`);
      const thicknessValue = document.createElement("output");
      thicknessValue.textContent = `${thicknessInput.value} px`;
      thicknessInput.addEventListener("input", () => {
        const width = Number(thicknessInput.value);
        if (!Number.isFinite(width) || width < 1 || width > 8) return;
        branch.wireWidth = width;
        thicknessValue.textContent = `${width} px`;
        renderCanvas();
      });
      thickness.append(thicknessName, thicknessInput, thicknessValue);
      meta.append(thickness);

      if (branch.type === "switch") {
        const toggle = document.createElement("label");
        toggle.className = "switch-control";
        const input = document.createElement("input");
        input.type = "checkbox";
        input.checked = branch.closed !== false;
        input.addEventListener("change", () => {
          branch.closed = input.checked;
          state.solution = null;
          renderEmptyResults();
          status.textContent = "Values changed — run again";
          renderCanvas();
        });
        toggle.append(input, document.createTextNode(input.checked ? " Closed" : " Open"));
        input.addEventListener("change", () => toggle.lastChild.textContent = input.checked ? " Closed" : " Open");
        meta.append(toggle);
      } else if (branch.type !== "wire") {
        const valueWrap = document.createElement("label");
        valueWrap.className = "part-value";
        const input = document.createElement("input");
        input.type = "number";
        input.step = "any";
        input.min = "0";
        input.value = String(branch.value);
        const units = { source: "V", resistor: "Ω", variable: "Ω", capacitor: "F", inductor: "H" };
        input.setAttribute("aria-label", `${branchName(branch)} value in ${units[branch.type]}`);
        input.dataset.valueId = branch.id;
        input.addEventListener("input", () => {
          const value = Number(input.value);
          if (!Number.isFinite(value) || value <= 0) {
            input.setAttribute("aria-invalid", "true");
            branch.value = Number.NaN;
            state.solution = null;
            renderEmptyResults();
            status.textContent = "Values changed — run again";
          } else {
            input.removeAttribute("aria-invalid");
            branch.value = value;
            state.solution = null;
            renderEmptyResults();
            status.textContent = "Values changed — run again";
          }
          renderCanvas();
        });
        const unit = document.createElement("span");
        unit.textContent = units[branch.type];
        valueWrap.append(input, unit);
        meta.append(valueWrap);
      }

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "remove-part";
      remove.setAttribute("aria-label", `Remove ${branchName(branch)}`);
      remove.textContent = "×";
      remove.addEventListener("click", () => {
        state.branches = state.branches.filter((item) => item.id !== branch.id);
        if (state.selectedBranchId === branch.id) state.selectedBranchId = null;
        state.solution = null;
        status.textContent = "Circuit changed — run again";
        updateCanvasActions();
        render();
      });
      card.append(kind, meta, remove);
      partsList.append(card);
    });
  }
  const componentCount = state.branches.length;
  document.querySelector("#component-count").textContent = `${componentCount} ${componentCount === 1 ? "branch" : "branches"}`;
}

function render() {
  renderCanvas();
  renderParts();
  if (!state.solution) {
    renderEmptyResults();
  }
}

function renderEmptyResults() {
  results.innerHTML = '<div class="empty-state"><span class="empty-icon" aria-hidden="true">⌁</span><strong>Nothing solved yet</strong><p>Click <b>Run analysis</b> to calculate node voltages and branch currents.</p></div>';
}

function createUnionFind(keys) {
  const parent = new Map(keys.map((key) => [key, key]));
  function find(key) {
    const p = parent.get(key);
    if (p === undefined) throw new Error(`Unknown node ${key}.`);
    if (p !== key) parent.set(key, find(p));
    return parent.get(key);
  }
  function union(a, b) {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parent.set(rootB, rootA);
  }
  return { find, union };
}

function solveLinearSystem(matrix, vector) {
  const n = vector.length;
  if (
    matrix.length !== n ||
    matrix.some((row) => row.length !== n || row.some((value) => !Number.isFinite(value))) ||
    vector.some((value) => !Number.isFinite(value))
  ) {
    throw new Error("The circuit values are outside the solver's numeric range.");
  }
  const originalMatrix = matrix.map((row) => [...row]);
  const rowScales = matrix.map((row) => Math.max(...row.map(Math.abs)));
  const a = matrix.map((row, i) => [...row, vector[i]]);
  for (let column = 0; column < n; column++) {
    let pivot = column;
    let pivotRatio = 0;
    for (let row = column + 1; row < n; row++) {
      const ratio = rowScales[row] === 0 ? 0 : Math.abs(a[row][column]) / rowScales[row];
      if (ratio > pivotRatio) {
        pivot = row;
        pivotRatio = ratio;
      }
    }
    const currentRatio = rowScales[column] === 0 ? 0 : Math.abs(a[column][column]) / rowScales[column];
    if (currentRatio > pivotRatio) {
      pivot = column;
      pivotRatio = currentRatio;
    }
    if (!Number.isFinite(a[pivot][column]) || a[pivot][column] === 0) {
      throw new Error("The circuit has no unique solution. Check for floating nodes, unconnected parts, or conflicting voltage sources.");
    }
    [a[column], a[pivot]] = [a[pivot], a[column]];
    [rowScales[column], rowScales[pivot]] = [rowScales[pivot], rowScales[column]];
    const divisor = a[column][column];
    for (let j = column; j <= n; j++) a[column][j] /= divisor;
    for (let row = 0; row < n; row++) {
      if (row === column) continue;
      const factor = a[row][column];
      if (factor === 0) continue;
      for (let j = column; j <= n; j++) a[row][j] -= factor * a[column][j];
    }
  }
  const solution = a.map((row) => row[n]);
  if (solution.some((value) => !Number.isFinite(value))) {
    throw new Error("The circuit values are outside the solver's numeric range.");
  }
  for (let row = 0; row < n; row++) {
    const residual = originalMatrix[row].reduce((sum, value, column) => sum + value * solution[column], -vector[row]);
    const scale = originalMatrix[row].reduce((sum, value, column) => sum + Math.abs(value * solution[column]), Math.abs(vector[row]));
    if (
      !Number.isFinite(residual) ||
      !Number.isFinite(scale) ||
      Math.abs(residual) > Number.EPSILON * 128 * n * Math.max(scale, Number.MIN_VALUE)
    ) {
      throw new Error("The circuit solution is numerically unstable. Check component values for extreme differences.");
    }
  }
  return solution;
}

function resolveIdealBranchCurrents(branchCurrents, groundKeys) {
  const groundNodes = new Set(groundKeys);
  const groundVertex = Symbol("ground");
  const vertexOf = (key) => groundNodes.has(key) ? groundVertex : key;
  const adjacency = new Map();
  const netOutgoing = new Map();
  const ensureVertex = (vertex) => {
    if (!adjacency.has(vertex)) adjacency.set(vertex, []);
    if (!netOutgoing.has(vertex)) netOutgoing.set(vertex, 0);
  };
  const idealTypes = new Set(["wire", "inductor"]);

  branchCurrents.forEach((result) => {
    const { branch, current } = result;
    const from = vertexOf(branch.a);
    const to = vertexOf(branch.b);
    ensureVertex(from);
    ensureVertex(to);
    if (idealTypes.has(branch.type) || (branch.type === "switch" && branch.closed !== false)) {
      const edge = { result, from, to };
      adjacency.get(from).push(edge);
      if (from !== to) adjacency.get(to).push(edge);
    } else if (Number.isFinite(current)) {
      netOutgoing.set(from, netOutgoing.get(from) + current);
      netOutgoing.set(to, netOutgoing.get(to) - current);
    }
  });

  const discovery = new Map();
  const low = new Map();
  const bridges = new Set();
  let time = 0;
  function visit(vertex, parentEdge) {
    discovery.set(vertex, ++time);
    low.set(vertex, time);
    adjacency.get(vertex).forEach((edge) => {
      if (edge === parentEdge) return;
      const neighbor = edge.from === vertex ? edge.to : edge.from;
      if (!discovery.has(neighbor)) {
        visit(neighbor, edge);
        low.set(vertex, Math.min(low.get(vertex), low.get(neighbor)));
        if (low.get(neighbor) > discovery.get(vertex)) bridges.add(edge);
      } else {
        low.set(vertex, Math.min(low.get(vertex), discovery.get(neighbor)));
      }
    });
  }
  adjacency.forEach((_, vertex) => {
    if (!discovery.has(vertex)) visit(vertex, null);
  });

  bridges.forEach((bridge) => {
    const visited = new Set();
    function sumOutgoing(vertex) {
      visited.add(vertex);
      let total = netOutgoing.get(vertex);
      adjacency.get(vertex).forEach((edge) => {
        if (edge === bridge) return;
        const neighbor = edge.from === vertex ? edge.to : edge.from;
        if (!visited.has(neighbor)) total += sumOutgoing(neighbor);
      });
      return total;
    }
    bridge.result.current = -sumOutgoing(bridge.from);
  });
}

function solveCircuit() {
  const keys = allNodeKeys();
  if (state.grounds.size === 0) throw new Error("Add a ground symbol before running the analysis.");
  if (!state.branches.some((branch) => branch.type !== "wire")) throw new Error("Place at least one resistor or DC source to solve the circuit.");
  for (const branch of state.branches) {
    if (branch.type !== "wire" && branch.type !== "switch" && (!Number.isFinite(branch.value) || branch.value <= 0)) {
      throw new Error(`${branchName(branch)} must have a value greater than zero.`);
    }
  }

  const sets = createUnionFind(keys);
  state.branches.filter((branch) => branch.type === "wire" || branch.type === "inductor" || (branch.type === "switch" && branch.closed !== false)).forEach((wire) => sets.union(wire.a, wire.b));
  const groundNodes = [...state.grounds];
  groundNodes.slice(1).forEach((key) => sets.union(groundNodes[0], key));
  const groundRoot = sets.find(groundNodes[0]);
  const roots = [...new Set(keys.map((key) => sets.find(key)))].filter((root) => root !== groundRoot);
  const nodeIndex = new Map(roots.map((root, index) => [root, index]));
  const sources = state.branches.filter((branch) => branch.type === "source");
  const size = roots.length + sources.length;
  if (size === 0) throw new Error("There are no unknown node voltages. Add a component away from ground.");

  const matrix = Array.from({ length: size }, () => Array(size).fill(0));
  const vector = Array(size).fill(0);
  const netRoot = (key) => sets.find(key);
  const addConductance = (aKey, bKey, conductance) => {
    const a = nodeIndex.get(netRoot(aKey));
    const b = nodeIndex.get(netRoot(bKey));
    if (a !== undefined) matrix[a][a] += conductance;
    if (b !== undefined) matrix[b][b] += conductance;
    if (a !== undefined && b !== undefined) {
      matrix[a][b] -= conductance;
      matrix[b][a] -= conductance;
    }
  };

  state.branches.filter((branch) => branch.type === "resistor" || branch.type === "variable").forEach((branch) => {
    addConductance(branch.a, branch.b, 1 / branch.value);
  });

  sources.forEach((source, sourceIndex) => {
    const row = roots.length + sourceIndex;
    const a = nodeIndex.get(netRoot(source.a));
    const b = nodeIndex.get(netRoot(source.b));
    if (a !== undefined) {
      matrix[a][row] += 1;
      matrix[row][a] += 1;
    }
    if (b !== undefined) {
      matrix[b][row] -= 1;
      matrix[row][b] -= 1;
    }
    vector[row] = source.value;
  });

  const values = solveLinearSystem(matrix, vector);
  const voltageOf = (key) => {
    const root = netRoot(key);
    return root === groundRoot ? 0 : values[nodeIndex.get(root)];
  };
  const nodeVoltages = roots.map((root) => ({
    root,
    keys: keys.filter((key) => netRoot(key) === root),
    voltage: values[nodeIndex.get(root)]
  }));
  const branchCurrents = state.branches.map((branch) => {
    let current = null;
    if (branch.type === "resistor" || branch.type === "variable") {
      const voltageA = voltageOf(branch.a);
      const voltageB = voltageOf(branch.b);
      const voltageDifference = voltageA - voltageB;
      const roundoffTolerance = Number.EPSILON * 32 * Math.max(Math.abs(voltageA), Math.abs(voltageB));
      current = Math.abs(voltageDifference) <= roundoffTolerance ? 0 : voltageDifference / branch.value;
    }
    if (branch.type === "source") current = values[roots.length + sources.indexOf(branch)];
    if (branch.type === "switch") current = branch.closed === false ? 0 : null;
    if (branch.type === "capacitor") current = 0;
    if (branch.type === "inductor") current = null;
    return { branch, current };
  });
  const groundKeys = keys.filter((key) => netRoot(key) === groundRoot);
  resolveIdealBranchCurrents(branchCurrents, [...state.grounds]);
  return { nodeVoltages, branchCurrents, groundKeys };
}

function resultRow(label, detail, value, unit, current = false) {
  const row = document.createElement("div");
  row.className = "result-row";
  const labelElement = document.createElement("span");
  labelElement.className = "result-label";
  labelElement.textContent = label;
  const detailElement = document.createElement("small");
  detailElement.textContent = detail;
  labelElement.append(detailElement);
  const valueElement = document.createElement("span");
  valueElement.className = "result-value";
  if (current && value === null) {
    valueElement.classList.add("na");
    valueElement.textContent = "Not uniquely defined";
  } else {
    valueElement.textContent = formatValue(value, unit);
    if (value > 1e-12) valueElement.classList.add("positive");
    if (value < -1e-12) valueElement.classList.add("negative");
  }
  row.append(labelElement, valueElement);
  return row;
}

function resultSection(title, count) {
  const section = document.createElement("section");
  section.className = "result-section";
  const heading = document.createElement("div");
  heading.className = "result-section-title";
  const titleText = document.createElement("span");
  titleText.textContent = title;
  const countText = document.createElement("span");
  countText.textContent = String(count);
  heading.append(titleText, countText);
  section.append(heading);
  return section;
}

function renderResults(solution) {
  results.replaceChildren();
  const nodeSection = resultSection("Node voltages", solution.nodeVoltages.length + 1);
  const groundDescription = solution.groundKeys.map((key) => key.replace(",", ":")).join(", ");
  nodeSection.append(resultRow("Ground", `0 V · ${groundDescription}`, 0, "V"));
  solution.nodeVoltages.forEach((node, index) => {
    const coordinates = node.keys.map((key) => key.replace(",", ":")).join(", ");
    nodeSection.append(resultRow(`Node ${index + 1}`, coordinates, node.voltage, "V"));
  });

  const currentSection = resultSection("Branch currents", solution.branchCurrents.length);
  solution.branchCurrents.forEach(({ branch, current }) => {
    const detail = `${branch.a.replace(",", ":")} → ${branch.b.replace(",", ":")}`;
    currentSection.append(resultRow(branchName(branch), detail, current, "A", true));
  });
  results.append(nodeSection, currentSection);
}

function showError(message) {
  results.replaceChildren();
  const error = document.createElement("p");
  error.className = "error-message";
  error.setAttribute("role", "alert");
  error.textContent = message;
  results.append(error);
  status.textContent = "Could not solve circuit";
}

document.querySelectorAll(".tool-card").forEach((button) => {
  const tool = button.dataset.tool;
  button.draggable = tool !== "select";
  button.addEventListener("click", () => setTool(tool));
  button.addEventListener("dragstart", (event) => {
    setTool(tool);
    event.dataTransfer.effectAllowed = "copy";
    event.dataTransfer.setData("text/plain", tool);
  });
});

canvas.addEventListener("dragover", (event) => {
  event.preventDefault();
  event.dataTransfer.dropEffect = "copy";
});

canvas.addEventListener("drop", (event) => {
  event.preventDefault();
  const tool = event.dataTransfer.getData("text/plain") || state.tool;
  if (!tool || tool === "select") return;
  const a = nearestGridNode(event.clientX, event.clientY);
  if (!a) return;

  if (tool === "ground") {
    state.grounds.add(a);
    state.groundRotations.set(a, state.groundRotations.get(a) || 0);
    splitWiresAtNodes(allNodeKeys());
    state.solution = null;
    status.textContent = "Circuit changed — run again";
    render();
    return;
  }

  setTool(tool);
  state.pendingNode = a;
  hint.textContent = "Start node selected. Click any other grid node to connect its other terminal.";
  renderCanvas();
});

document.querySelector("#run-button").addEventListener("click", () => {
  try {
    const solution = solveCircuit();
    state.solution = solution;
    renderCanvas();
    renderResults(solution);
    status.textContent = "Solved successfully";
  } catch (error) {
    state.solution = null;
    renderCanvas();
    showError(error instanceof Error ? error.message : "The circuit could not be solved.");
  }
});

document.querySelector("#reset-button").addEventListener("click", loadExample);

document.querySelector("#print-button").addEventListener("click", () => window.print());

document.querySelector("#rotate-button").addEventListener("click", rotateSelectedItem);

document.querySelector("#delete-button").addEventListener("click", deleteSelectedItem);

document.querySelector("#clear-button").addEventListener("click", () => {
  state.branches = [];
  state.grounds = new Set();
  state.groundRotations = new Map();
  state.nextId = 1;
  state.solution = null;
  state.pendingNode = null;
  state.selectedBranchId = null;
  state.selectedGroundKey = null;
  state.draggingBranchId = null;
  state.dragOrigin = null;
  setTool("select");
  updateCanvasActions();
  status.textContent = "Canvas cleared — ready to build";
  render();
});

document.addEventListener("keydown", (event) => {
  const target = event.target;
  const isEditing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target?.isContentEditable;
  const selectedBranch = state.branches.find((branch) => branch.id === state.selectedBranchId);
  const hasSelection = selectedBranch || (state.selectedGroundKey !== null && state.grounds.has(state.selectedGroundKey));
  if (event.key.toLowerCase() === "r" && !isEditing && hasSelection) {
    event.preventDefault();
    rotateSelectedItem();
  }
  if ((event.key === "Delete" || event.key === "Backspace") && hasSelection) {
    if (isEditing) return;
    event.preventDefault();
    deleteSelectedItem();
  }
  if (event.key === "Escape") {
    state.selectedBranchId = null;
    state.selectedGroundKey = null;
    state.draggingBranchId = null;
    state.dragOrigin = null;
    state.pendingNode = null;
    updateCanvasActions();
    renderCanvas();
  }
});

function loadExample() {
  state.branches = [];
  state.grounds = new Set(["3,1"]);
  state.groundRotations = new Map([["3,1", 0]]);
  state.nextId = 1;
  state.solution = null;
  state.selectedBranchId = null;
  state.selectedGroundKey = null;
  state.draggingBranchId = null;
  state.dragOrigin = null;
  state.branches.push(
    { id: state.nextId++, type: "source", a: "1,1", b: "3,1", value: 9 },
    { id: state.nextId++, type: "resistor", a: "1,1", b: "1,4", value: 1000 },
    { id: state.nextId++, type: "resistor", a: "1,4", b: "1,7", value: 2000 },
    { id: state.nextId++, type: "wire", a: "1,7", b: "3,7", value: null },
    { id: state.nextId++, type: "wire", a: "3,7", b: "3,1", value: null }
  );
  splitWiresAtNodes(allNodeKeys());
  setTool("select");
  updateCanvasActions();
  status.textContent = "Ready when you are";
  render();
}

updateCanvasActions();
loadExample();
