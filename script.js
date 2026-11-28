"use strict";

const SVG_NS = "http://www.w3.org/2000/svg";
const GRID = { x: 70, y: 40, step: 80, columns: 9, rows: 5 };
const state = {
  branches: [],
  grounds: new Set(),
  tool: "select",
  pendingNode: null,
  nextId: 1,
  solution: null,
  selectedBranchId: null,
  draggingBranchId: null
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
  const bounds = canvas.getBoundingClientRect();
  const viewX = ((clientX - bounds.left) / bounds.width) * 780;
  const viewY = ((clientY - bounds.top) / bounds.height) * 400;
  let nearestKey = null;
  let nearestDistance = Infinity;
  for (let row = 0; row < GRID.rows; row++) {
    for (let column = 0; column < GRID.columns; column++) {
      const position = nodePosition(`${row},${column}`);
      const distance = Math.hypot(position.x - viewX, position.y - viewY);
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearestKey = nodeKey(row, column);
      }
    }
  }
  return nearestKey;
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
    value: type === "wire" || type === "switch" ? null : value,
    closed: type === "switch" ? true : undefined
  });
  state.solution = null;
  status.textContent = "Circuit changed — run again";
  render();
}

function setTool(tool) {
  state.tool = tool;
  state.pendingNode = null;
  document.querySelectorAll(".tool-card").forEach((button) => {
    const active = button.dataset.tool === tool;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });

  const descriptions = {
    select: "Choose a component, then inspect or remove it.",
    resistor: "Click two grid nodes to place a resistor.",
    variable: "Click two grid nodes to place a variable resistor.",
    capacitor: "Click two grid nodes to place a capacitor.",
    inductor: "Click two grid nodes to place an inductor.",
    switch: "Click two grid nodes to place a switch.",
    source: "Click the positive node, then the negative node.",
    wire: "Click the two nodes you want to connect.",
    ground: "Click a node to attach ground."
  };
  hint.textContent = descriptions[tool];
  canvas.style.cursor = tool === "select" ? "default" : "crosshair";
  renderCanvas();
}

function drawResistor(group, a, b, branch) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  const ux = dx / length;
  const uy = dy / length;
  const px = -uy;
  const py = ux;
  const half = Math.min(20, length * 0.2);
  const bodyLength = half * 2;
  const start = { x: (a.x + b.x) / 2 - ux * half, y: (a.y + b.y) / 2 - uy * half };
  const end = { x: (a.x + b.x) / 2 + ux * half, y: (a.y + b.y) / 2 + uy * half };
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
  addSvgText(group, `R${branch.id}`, (a.x + b.x) / 2, (a.y + b.y) / 2 - 15, "branch-label");
}

function drawSource(group, a, b, branch) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  const ux = dx / length;
  const uy = dy / length;
  const radius = Math.min(17, length * 0.23);
  const cx = (a.x + b.x) / 2;
  const cy = (a.y + b.y) / 2;
  group.append(
    svgElement("path", { d: `M ${a.x} ${a.y} L ${cx - ux * radius} ${cy - uy * radius}`, class: "branch-line" }),
    svgElement("path", { d: `M ${cx + ux * radius} ${cy + uy * radius} L ${b.x} ${b.y}`, class: "branch-line" }),
    svgElement("circle", { cx, cy, r: radius, class: "symbol-source" })
  );
  addSvgText(group, "+", cx - ux * radius * 0.45, cy - uy * radius * 0.45, "symbol-mark");
  addSvgText(group, "−", cx + ux * radius * 0.45, cy + uy * radius * 0.45, "symbol-mark");
  addSvgText(group, `V${branch.id}`, cx, cy - radius - 7, "branch-label");
}

function drawBranch(branch) {
  const group = svgElement("g", { "data-branch-id": branch.id });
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
    const cx = (a.x + b.x) / 2;
    const cy = (a.y + b.y) / 2;
    group.append(svgElement("path", { d: `M ${a.x} ${a.y} L ${cx - 8} ${cy} M ${cx - 3} ${cy - 13} L ${cx - 3} ${cy + 13} M ${cx + 3} ${cy - 13} L ${cx + 3} ${cy + 13} M ${cx + 8} ${cy} L ${b.x} ${b.y}`, class: "branch-line" }));
    addSvgText(group, `C${branch.id}`, cx, cy - 20, "branch-label");
  } else if (branch.type === "inductor") {
    const cx = (a.x + b.x) / 2;
    const cy = (a.y + b.y) / 2;
    group.append(svgElement("path", { d: `M ${a.x} ${a.y} C ${a.x + (cx - a.x) * 0.3} ${a.y - 12}, ${cx - 22} ${cy - 12}, ${cx - 12} ${cy} C ${cx - 7} ${cy - 18}, ${cx + 7} ${cy - 18}, ${cx + 12} ${cy} C ${cx + 17} ${cy - 18}, ${cx + 31} ${cy - 12}, ${b.x} ${b.y}`, class: "branch-line" }));
    addSvgText(group, `L${branch.id}`, cx, cy - 22, "branch-label");
  } else if (branch.type === "switch") {
    const cx = (a.x + b.x) / 2;
    const cy = (a.y + b.y) / 2;
    const closed = branch.closed !== false;
    const armY = closed ? cy : cy - 15;
    group.append(svgElement("path", { d: `M ${a.x} ${a.y} L ${cx - 14} ${cy} M ${cx - 14} ${cy} L ${cx + 14} ${armY} M ${cx + 14} ${armY} L ${b.x} ${b.y}`, class: "branch-line" }));
    addSvgText(group, `SW${branch.id}`, cx, cy - 22, "branch-label");
  }

  const hit = svgElement("path", { d: `M ${a.x} ${a.y} L ${b.x} ${b.y}`, class: `branch-hit${state.selectedBranchId === branch.id ? " selected" : ""}` });
  group.append(hit);
  hit.addEventListener("pointerdown", (event) => {
    if (state.tool !== "select") return;
    event.stopPropagation();
    state.selectedBranchId = branch.id;
    state.draggingBranchId = branch.id;
    hit.setPointerCapture?.(event.pointerId);
    updateCanvasActions();
    hit.classList.add("selected");
  });
  hit.addEventListener("pointermove", (event) => {
    if (state.draggingBranchId !== branch.id) return;
    const target = nearestGridNode(event.clientX, event.clientY);
    if (!target) return;
    const [targetRow, targetColumn] = target.split(",").map(Number);
    const [sourceRow, sourceColumn] = branch.a.split(",").map(Number);
    const [bRow, bColumn] = branch.b.split(",").map(Number);
    const rowOffset = targetRow - sourceRow;
    const columnOffset = targetColumn - sourceColumn;
    const newA = nodeKey(targetRow, targetColumn);
    const newB = nodeKey(bRow + rowOffset, bColumn + columnOffset);
    const [newRowB, newColumnB] = newB.split(",").map(Number);
    if (newRowB >= 0 && newRowB < GRID.rows && newColumnB >= 0 && newColumnB < GRID.columns) {
      branch.a = newA;
      branch.b = newB;
      state.solution = null;
      const previewA = nodePosition(newA);
      const previewB = nodePosition(newB);
      hit.setAttribute("d", `M ${previewA.x} ${previewA.y} L ${previewB.x} ${previewB.y}`);
    }
  });
  hit.addEventListener("pointerup", () => {
    if (state.draggingBranchId === branch.id) {
      state.draggingBranchId = null;
      status.textContent = "Component moved — run again";
      renderCanvas();
      renderParts();
    }
  });
  hit.addEventListener("click", (event) => {
    if (state.tool !== "select") return;
    state.selectedBranchId = branch.id;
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
  const group = svgElement("g");
  group.append(svgElement("path", {
    d: `M ${x} ${y} L ${x} ${y + 9} M ${x - 10} ${y + 9} L ${x + 10} ${y + 9} M ${x - 7} ${y + 13} L ${x + 7} ${y + 13} M ${x - 3} ${y + 17} L ${x + 3} ${y + 17}`,
    class: "ground-symbol"
  }));
  group.addEventListener("click", (event) => {
    if (state.tool === "ground") {
      state.grounds.delete(key);
      state.solution = null;
      render();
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

function handleNodeClick(key) {
  if (state.tool === "ground") {
    if (state.grounds.has(key)) state.grounds.delete(key);
    else state.grounds.add(key);
    state.solution = null;
    status.textContent = "Circuit changed — run again";
    render();
    return;
  }
  if (state.tool === "select") return;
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
    addBranch(tool, first, key, defaults[tool]);
    renderParts();
    const input = document.querySelector(`[data-value-id="${state.nextId - 1}"]`);
    input?.focus();
    input?.select();
  }
  renderCanvas();
}

function updateCanvasActions() {
  const hasSelection = state.selectedBranchId !== null;
  document.querySelector("#rotate-button")?.toggleAttribute("disabled", !hasSelection);
  document.querySelector("#delete-button")?.toggleAttribute("disabled", !hasSelection);
}

function deleteSelectedBranch() {
  if (state.selectedBranchId === null) return;
  state.branches = state.branches.filter((branch) => branch.id !== state.selectedBranchId);
  state.selectedBranchId = null;
  state.solution = null;
  status.textContent = "Component removed — run again";
  updateCanvasActions();
  render();
}

function renderCanvas() {
  branchLayer.replaceChildren();
  groundLayer.replaceChildren();
  nodeLayer.replaceChildren();
  state.branches.forEach(drawBranch);
  state.grounds.forEach(drawGround);
  allGridKeys().forEach((key) => {
    const { x, y } = nodePosition(key);
    const nodeGroup = svgElement("g");
    const point = svgElement("circle", {
      cx: x,
      cy: y,
      r: state.pendingNode === key ? 8 : 6,
      class: `node-point${state.pendingNode === key ? " pending" : ""}`,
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
    const isGround = state.grounds.has(key);
    const isUsed = allNodeKeys().includes(key);
    addSvgText(nodeGroup, isGround ? "GND" : key.replace(",", ":"), x, y + (isGround ? 30 : 15), isGround ? "node-label ground-label" : "node-label");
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

      if (branch.type === "switch") {
        const toggle = document.createElement("label");
        toggle.className = "switch-control";
        const input = document.createElement("input");
        input.type = "checkbox";
        input.checked = branch.closed !== false;
        input.addEventListener("change", () => {
          branch.closed = input.checked;
          state.solution = null;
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
            state.solution = null;
            status.textContent = "Values changed — run again";
          } else {
            input.removeAttribute("aria-invalid");
            branch.value = value;
            state.solution = null;
            status.textContent = "Values changed — run again";
          }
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
        state.solution = null;
        status.textContent = "Circuit changed — run again";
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
    results.innerHTML = '<div class="empty-state"><span class="empty-icon" aria-hidden="true">⌁</span><strong>Nothing solved yet</strong><p>Click <b>Run analysis</b> to calculate node voltages and branch currents.</p></div>';
  }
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
  const a = matrix.map((row, i) => [...row, vector[i]]);
  for (let column = 0; column < n; column++) {
    let pivot = column;
    for (let row = column + 1; row < n; row++) {
      if (Math.abs(a[row][column]) > Math.abs(a[pivot][column])) pivot = row;
    }
    if (!Number.isFinite(a[pivot][column]) || a[pivot][column] === 0) {
      throw new Error("The circuit has no unique solution. Check for floating nodes, unconnected parts, or conflicting voltage sources.");
    }
    [a[column], a[pivot]] = [a[pivot], a[column]];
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
  return solution;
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
    if (branch.type === "resistor" || branch.type === "variable") current = (voltageOf(branch.a) - voltageOf(branch.b)) / branch.value;
    if (branch.type === "source") current = values[roots.length + sources.indexOf(branch)];
    if (branch.type === "switch") current = branch.closed === false ? 0 : null;
    if (branch.type === "capacitor") current = 0;
    if (branch.type === "inductor") current = null;
    return { branch, current };
  });
  const groundKeys = keys.filter((key) => netRoot(key) === groundRoot);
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
  const [row, column] = a.split(",").map(Number);

  if (tool === "ground") {
    state.grounds.add(a);
    state.solution = null;
    status.textContent = "Circuit changed — run again";
    render();
    return;
  }

  let endColumn = column + 1;
  if (endColumn >= GRID.columns) endColumn = Math.max(0, column - 1);
  const b = nodeKey(row, endColumn);
  const defaults = {
    wire: null,
    resistor: 1000,
    variable: 500,
    capacitor: 0.000001,
    inductor: 0.1,
    switch: null,
    source: 9
  };
  addBranch(tool, a, b, defaults[tool]);
  setTool("select");
  renderParts();
  const input = document.querySelector(`[data-value-id="${state.nextId - 1}"]`);
  input?.focus();
  input?.select();
});

document.querySelector("#run-button").addEventListener("click", () => {
  try {
    const solution = solveCircuit();
    state.solution = solution;
    renderResults(solution);
    status.textContent = "Solved successfully";
  } catch (error) {
    state.solution = null;
    showError(error instanceof Error ? error.message : "The circuit could not be solved.");
  }
});

document.querySelector("#reset-button").addEventListener("click", loadExample);

document.querySelector("#rotate-button").addEventListener("click", () => {
  const branch = state.branches.find((item) => item.id === state.selectedBranchId);
  if (!branch) return;
  const [rowA, columnA] = branch.a.split(",").map(Number);
  const [rowB, columnB] = branch.b.split(",").map(Number);
  const rowDelta = rowB - rowA;
  const columnDelta = columnB - columnA;
  const newRowB = rowA - columnDelta;
  const newColumnB = columnA + rowDelta;
  if (newRowB < 0 || newRowB >= GRID.rows || newColumnB < 0 || newColumnB >= GRID.columns) {
    status.textContent = "Cannot rotate outside the grid";
    return;
  }
  branch.b = nodeKey(newRowB, newColumnB);
  state.solution = null;
  status.textContent = "Component rotated — run again";
  render();
});

document.querySelector("#delete-button").addEventListener("click", deleteSelectedBranch);

document.querySelector("#clear-button").addEventListener("click", () => {
  state.branches = [];
  state.grounds = new Set();
  state.nextId = 1;
  state.solution = null;
  state.pendingNode = null;
  state.selectedBranchId = null;
  state.draggingBranchId = null;
  setTool("select");
  status.textContent = "Canvas cleared — ready to build";
  render();
});

document.addEventListener("keydown", (event) => {
  if ((event.key === "Delete" || event.key === "Backspace") && state.selectedBranchId !== null) {
    const target = event.target;
    if (target instanceof HTMLInputElement) return;
    event.preventDefault();
    deleteSelectedBranch();
  }
  if (event.key === "Escape") {
    state.selectedBranchId = null;
    state.draggingBranchId = null;
    updateCanvasActions();
    renderCanvas();
  }
});

function loadExample() {
  state.branches = [];
  state.grounds = new Set(["3,1"]);
  state.nextId = 1;
  state.solution = null;
  state.selectedBranchId = null;
  state.draggingBranchId = null;
  state.branches.push(
    { id: state.nextId++, type: "source", a: "1,1", b: "3,1", value: 9 },
    { id: state.nextId++, type: "resistor", a: "1,1", b: "1,4", value: 1000 },
    { id: state.nextId++, type: "resistor", a: "1,4", b: "1,7", value: 2000 },
    { id: state.nextId++, type: "wire", a: "1,7", b: "3,7", value: null },
    { id: state.nextId++, type: "wire", a: "3,7", b: "3,1", value: null }
  );
  setTool("select");
  status.textContent = "Ready when you are";
  render();
}

updateCanvasActions();
loadExample();
