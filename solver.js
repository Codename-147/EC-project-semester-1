/* =========================================================================
   1. CIRCUIT SOLVER (Modified Nodal Analysis + Topological Node Identifier)
   ========================================================================= */
(() => {
  'use strict';

  function findRoot(parent, item) {
    if (parent.get(item) !== item) parent.set(item, findRoot(parent, parent.get(item)));
    return parent.get(item);
  }

  function union(parent, first, second) {
    const rootA = findRoot(parent, first);
    const rootB = findRoot(parent, second);
    if (rootA !== rootB) parent.set(rootA, rootB);
  }

  function solveLinearSystem(matrix, vector) {
    const n = vector.length;
    for (let index = 0; index < n; index++) {
      const row = matrix[index];
      const scale = Math.max(...row.map(Math.abs));
      if (scale === 0) {
        if (Math.abs(vector[index]) > 1e-12) {
          throw new Error('Circuit error: Conflicting ideal sources or invalid dependent source gain.');
        }
        continue;
      }
      for (let column = 0; column < n; column++) row[column] /= scale;
      vector[index] /= scale;
    }

    const columnScales = Array.from({ length: n }, (_, column) => {
      const scale = Math.max(...matrix.map((row) => Math.abs(row[column])));
      return scale === 0 ? 1 : scale;
    });
    for (let row = 0; row < n; row++) {
      for (let column = 0; column < n; column++) matrix[row][column] /= columnScales[column];
    }

    const pivotColumns = [];
    let pivotRow = 0;
    for (let column = 0; column < n && pivotRow < n; column++) {
      let pivot = pivotRow;
      let pivotScore = 0;
      for (let row = pivotRow; row < n; row++) {
        const score = Math.abs(matrix[row][column]);
        if (score > pivotScore) {
          pivot = row;
          pivotScore = score;
        }
      }
      if (pivotScore < 1e-12) continue;
      [matrix[pivotRow], matrix[pivot]] = [matrix[pivot], matrix[pivotRow]];
      [vector[pivotRow], vector[pivot]] = [vector[pivot], vector[pivotRow]];
      const divisor = matrix[pivotRow][column];
      for (let j = column; j < n; j++) matrix[pivotRow][j] /= divisor;
      vector[pivotRow] /= divisor;
      for (let row = 0; row < n; row++) {
        if (row === pivotRow) continue;
        const factor = matrix[row][column];
        if (factor === 0) continue;
        for (let j = column; j < n; j++) matrix[row][j] -= factor * matrix[pivotRow][j];
        vector[row] -= factor * vector[pivotRow];
      }
      pivotColumns.push(column);
      pivotRow++;
    }

    for (let row = pivotRow; row < n; row++) {
      const rowMagnitude = Math.max(...matrix[row].map(Math.abs));
      if (rowMagnitude < 1e-12 && Math.abs(vector[row]) > 1e-10) {
        throw new Error('Circuit error: Conflicting ideal voltage sources (loop) or conflicting current sources (cutset).');
      }
    }

    const freeColumns = new Set(
      Array.from({ length: n }, (_, index) => index).filter((column) => !pivotColumns.includes(column))
    );
    const solution = Array(n).fill(0);
    const undetermined = Array(n).fill(false);
    for (let row = 0; row < pivotColumns.length; row++) {
      const column = pivotColumns[row];
      solution[column] = vector[row] / columnScales[column];
      undetermined[column] = [...freeColumns].some((freeColumn) => Math.abs(matrix[row][freeColumn]) > 1e-10);
    }
    for (const column of freeColumns) undetermined[column] = true;
    return { solution, undetermined };
  }

  function pointToSegmentDist(p, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    let t = lenSq === 0 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));
    const proj = { x: a.x + t * dx, y: a.y + t * dy };
    return { dist: Math.hypot(p.x - proj.x, p.y - proj.y), proj, t };
  }

  function getConnectivityLinks(state, getTerminalPosition, terminalSides, terminalId) {
    const links = state.wires.map((wire) => [wire.from, wire.to]);
    const allTerminals = [];

    for (const component of state.components) {
      for (const side of terminalSides(component)) {
        const id = terminalId(component, side);
        const pos = getTerminalPosition(id);
        if (pos) allTerminals.push({ id, component, side, pos });
      }
    }

    for (let i = 0; i < allTerminals.length; i++) {
      for (let j = i + 1; j < allTerminals.length; j++) {
        if (allTerminals[i].component.id === allTerminals[j].component.id) continue;
        const d = Math.hypot(
          allTerminals[i].pos.x - allTerminals[j].pos.x,
          allTerminals[i].pos.y - allTerminals[j].pos.y
        );
        if (d < 6) links.push([allTerminals[i].id, allTerminals[j].id]);
      }
    }

    for (const term of allTerminals) {
      for (const wire of state.wires) {
        if (wire.from === term.id || wire.to === term.id) continue;
        const pA = getTerminalPosition(wire.from);
        const pB = getTerminalPosition(wire.to);
        if (!pA || !pB) continue;
        const { dist } = pointToSegmentDist(term.pos, pA, pB);
        if (dist < 6) links.push([term.id, wire.from]);
      }
    }

    return links;
  }

  function buildNodeNetwork(ctx) {
    const { state, componentById, terminalId, terminalSides, realComponents, getTerminalPosition } = ctx;
    const grounds = state.components.filter((component) => component.type === 'ground');
    const linkPairs = getConnectivityLinks(state, getTerminalPosition, terminalSides, terminalId);

    const parent = new Map();
    for (const component of state.components) {
      for (const side of terminalSides(component)) {
        const tid = terminalId(component, side);
        parent.set(tid, tid);
      }
    }
    for (const [from, to] of linkPairs) union(parent, from, to);
    for (const ground of grounds.slice(1)) {
      union(parent, terminalId(grounds[0], 'a'), terminalId(ground, 'a'));
    }

    const nodes = [...new Set([...parent.keys()].map((item) => findRoot(parent, item)))];
    const islands = new Map(nodes.map((node) => [node, node]));
    for (const comp of realComponents().filter((c) => c.type !== 'ground')) {
      union(islands, findRoot(parent, terminalId(comp, 'a')), findRoot(parent, terminalId(comp, 'b')));
    }

    const groundNode = grounds.length ? findRoot(parent, terminalId(grounds[0], 'a')) : null;
    const islandRoots = new Map();
    for (const node of nodes) {
      const island = findRoot(islands, node);
      if (!islandRoots.has(island)) islandRoots.set(island, node);
      if (groundNode && node === groundNode) islandRoots.set(island, groundNode);
    }

    const referenceNodes = new Set(islandRoots.values());
    const nodeIndex = new Map(
      nodes.filter((node) => !referenceNodes.has(node)).map((node, index) => [node, index])
    );

    const nodeMembers = new Map(nodes.map((node) => [node, []]));
    const nodeTerminals = new Map(nodes.map((node) => [node, []]));
    for (const terminal of parent.keys()) {
      const [componentId, side] = terminal.split(':');
      const comp = componentById(componentId);
      const node = findRoot(parent, terminal);
      if (comp && comp.type !== 'junction') {
        nodeMembers.get(node).push(`${comp.label}.${side}`);
      }
      nodeTerminals.get(node).push(terminal);
    }

    const visibleNodes = nodes.filter((node) => {
      const terms = nodeTerminals.get(node);
      const hasRealComp = terms.some((t) => componentById(t.split(':')[0])?.type !== 'junction');
      const wireDegree = state.wires.filter((w) => terms.includes(w.from) || terms.includes(w.to)).length;
      return hasRealComp || wireDegree >= 2;
    });

    let refCounter = 0;
    let nodeCounter = 0;
    const nodeNames = new Map();
    for (const node of visibleNodes) {
      if (groundNode && node === groundNode) {
        nodeNames.set(node, 'GND');
      } else if (referenceNodes.has(node)) {
        refCounter += 1;
        nodeNames.set(node, groundNode ? `REF${refCounter}` : `N${++nodeCounter}`);
      } else {
        nodeCounter += 1;
        nodeNames.set(node, `N${nodeCounter}`);
      }
    }

    const nodeList = visibleNodes.map((node) => ({
      root: node,
      name: nodeNames.get(node),
      isGround: Boolean(groundNode && node === groundNode),
      isReference: referenceNodes.has(node),
      members: nodeMembers.get(node).length ? nodeMembers.get(node) : ['Wire junction'],
      terminals: nodeTerminals.get(node)
    }));

    return {
      parent,
      nodes,
      groundNode,
      referenceNodes,
      nodeIndex,
      nodeNames,
      nodeMembers,
      nodeTerminals,
      nodeList,
      linkPairs
    };
  }

  function simulateCircuit(ctx) {
    const { state, componentById, terminalId, terminalSides, realComponents, getTerminalPosition } = ctx;
    const activeComps = realComponents();
    if (!activeComps.length) {
      throw new Error('Circuit error: The workspace is empty. Add components and connect them before running the simulation.');
    }

    const nonGroundComps = activeComps.filter((c) => c.type !== 'ground');
    if (!nonGroundComps.length) {
      throw new Error('Circuit error: Only Ground is placed. Add a power source and load components to form a circuit.');
    }

    const batteries = state.components.filter((component) => component.type === 'battery');
    const isources = state.components.filter((component) => component.type === 'isource');
    const vcvsList = state.components.filter((component) => component.type === 'vcvs');
    const ccvsList = state.components.filter((component) => component.type === 'ccvs');
    const vccsList = state.components.filter((component) => component.type === 'vccs');
    const cccsList = state.components.filter((component) => component.type === 'cccs');
    const loads = state.components.filter((component) => component.type === 'resistor' || component.type === 'lamp');
    const grounds = state.components.filter((component) => component.type === 'ground');
    const switches = state.components.filter((component) => component.type === 'switch');

    const net = buildNodeNetwork({ state, componentById, terminalId, terminalSides, realComponents, getTerminalPosition });
    const { parent, referenceNodes, nodeIndex, nodeMembers, nodeList, linkPairs } = net;

    if (!grounds.length) {
      throw new Error('Circuit error: Missing Ground (0 V reference). Add a Ground component and wire it to your circuit.');
    }

    const hasConnectedGround = grounds.some((ground) => {
      const gTerm = terminalId(ground, 'a');
      return linkPairs.some(([from, to]) => {
        const other = from === gTerm ? to : to === gTerm ? from : null;
        return other && componentById(other.split(':')[0])?.type !== 'ground';
      });
    });

    if (!hasConnectedGround) {
      throw new Error('Circuit error: Ground is not connected. Wire the Ground terminal to a node in your circuit.');
    }

    for (const load of loads) {
      if (!Number.isFinite(load.value) || load.value <= 0) {
        throw new Error(`Circuit error: ${load.label} must have a positive resistance greater than 0 Ω.`);
      }
    }

    for (const bat of batteries) {
      const nA = findRoot(parent, terminalId(bat, 'a'));
      const nB = findRoot(parent, terminalId(bat, 'b'));
      if (nA === nB && Math.abs(bat.value) > 1e-12) {
        throw new Error(`Circuit error: Voltage source ${bat.label} (${bat.value} V) is short-circuited directly across the same node.`);
      }
    }

    for (const isrc of isources) {
      const nA = findRoot(parent, terminalId(isrc, 'a'));
      const nB = findRoot(parent, terminalId(isrc, 'b'));
      if (Math.abs(isrc.value) > 1e-12) {
        const degA = linkPairs.filter(([f, t]) => findRoot(parent, f) === nA || findRoot(parent, t) === nA).length;
        const degB = linkPairs.filter(([f, t]) => findRoot(parent, f) === nB || findRoot(parent, t) === nB).length;
        const compsAtA = nodeMembers.get(nA)?.length || 0;
        const compsAtB = nodeMembers.get(nB)?.length || 0;
        if (compsAtA < 2 || compsAtB < 2 || degA === 0 || degB === 0) {
          throw new Error(`Circuit error: Current source ${isrc.label} (${isrc.value} A) is in an open branch. Current sources require a closed path.`);
        }
      }
    }

    const dependentSources = [...vcvsList, ...ccvsList, ...vccsList, ...cccsList];
    for (const dep of dependentSources) {
      const ctrl = componentById(dep.controlId);
      if (!ctrl || ctrl.type === 'ground' || ctrl.type === 'junction') {
        throw new Error(`Circuit error: Dependent source ${dep.label} has no valid controlling component selected in Properties.`);
      }
      if (ctrl.id === dep.id) {
        throw new Error(`Circuit error: Dependent source ${dep.label} cannot control itself.`);
      }
    }

    const allSources = [...batteries, ...isources, ...dependentSources];
    if (allSources.length > 0) {
      const anySourceConnected = allSources.some((src) => {
        const nA = findRoot(parent, terminalId(src, 'a'));
        const nB = findRoot(parent, terminalId(src, 'b'));
        return (nodeMembers.get(nA)?.length || 0) >= 2 && (nodeMembers.get(nB)?.length || 0) >= 2;
      });
      if (!anySourceConnected) {
        const hasOpenSwitch = switches.some((sw) => !sw.closed);
        throw new Error(
          hasOpenSwitch
            ? 'Circuit error: Open circuit detected (check if a switch is open or source terminals are unconnected).'
            : 'Circuit error: Open circuit detected. Connect both terminals of your source to form a complete closed loop.'
        );
      }
    }

    const voltageBranches = [
      ...batteries.map((component) => ({ component, kind: 'battery', voltage: component.value })),
      ...switches
        .filter((component) => component.closed)
        .map((component) => ({ component, kind: 'switch', voltage: 0 })),
      ...vcvsList.map((component) => ({ component, kind: 'vcvs', voltage: 0 })),
      ...ccvsList.map((component) => ({ component, kind: 'ccvs', voltage: 0 }))
    ];

    const extraSenseBranches = [];
    const senseBranchIndexMap = new Map();
    for (const dep of [...ccvsList, ...cccsList]) {
      const ctrl = componentById(dep.controlId);
      if (!voltageBranches.some((vb) => vb.component.id === ctrl.id) && !senseBranchIndexMap.has(ctrl.id)) {
        senseBranchIndexMap.set(ctrl.id, extraSenseBranches.length);
        extraSenseBranches.push(ctrl);
      }
    }

    const branchIndex = new Map(voltageBranches.map(({ component }, index) => [component.id, nodeIndex.size + index]));
    const senseStart = nodeIndex.size + voltageBranches.length;
    const size = senseStart + extraSenseBranches.length;
    const matrix = Array.from({ length: size }, () => Array(size).fill(0));
    const vector = Array(size).fill(0);

    const addConductance = (nodeA, nodeB, conductance) => {
      const i = nodeIndex.get(nodeA);
      const j = nodeIndex.get(nodeB);
      if (i !== undefined) matrix[i][i] += conductance;
      if (j !== undefined) matrix[j][j] += conductance;
      if (i !== undefined && j !== undefined) {
        matrix[i][j] -= conductance;
        matrix[j][i] -= conductance;
      }
    };

    for (const load of loads) {
      const nodeA = findRoot(parent, terminalId(load, 'a'));
      const nodeB = findRoot(parent, terminalId(load, 'b'));
      if (nodeA === nodeB) continue;
      addConductance(nodeA, nodeB, 1 / load.value);
    }

    for (const isrc of isources) {
      const nodeA = findRoot(parent, terminalId(isrc, 'a'));
      const nodeB = findRoot(parent, terminalId(isrc, 'b'));
      const aIdx = nodeIndex.get(nodeA);
      const bIdx = nodeIndex.get(nodeB);
      if (aIdx !== undefined) vector[aIdx] -= isrc.value;
      if (bIdx !== undefined) vector[bIdx] += isrc.value;
    }

    for (const vccs of vccsList) {
      const ctrl = componentById(vccs.controlId);
      const nodeA = findRoot(parent, terminalId(vccs, 'a'));
      const nodeB = findRoot(parent, terminalId(vccs, 'b'));
      const ctrlA = findRoot(parent, terminalId(ctrl, 'a'));
      const ctrlB = findRoot(parent, terminalId(ctrl, 'b'));
      const g = vccs.value;

      const aIdx = nodeIndex.get(nodeA);
      const bIdx = nodeIndex.get(nodeB);
      const caIdx = nodeIndex.get(ctrlA);
      const cbIdx = nodeIndex.get(ctrlB);

      if (aIdx !== undefined && caIdx !== undefined) matrix[aIdx][caIdx] += g;
      if (aIdx !== undefined && cbIdx !== undefined) matrix[aIdx][cbIdx] -= g;
      if (bIdx !== undefined && caIdx !== undefined) matrix[bIdx][caIdx] -= g;
      if (bIdx !== undefined && cbIdx !== undefined) matrix[bIdx][cbIdx] += g;
    }

    function getCurrentVarIndex(compId) {
      if (branchIndex.has(compId)) return branchIndex.get(compId);
      if (senseBranchIndexMap.has(compId)) return senseStart + senseBranchIndexMap.get(compId);
      return undefined;
    }

    extraSenseBranches.forEach((ctrl, sOffset) => {
      const sIdx = senseStart + sOffset;
      const ctrlA = findRoot(parent, terminalId(ctrl, 'a'));
      const ctrlB = findRoot(parent, terminalId(ctrl, 'b'));
      const caIdx = nodeIndex.get(ctrlA);
      const cbIdx = nodeIndex.get(ctrlB);
      if (ctrl.type === 'resistor' || ctrl.type === 'lamp') {
        matrix[sIdx][sIdx] = 1;
        if (caIdx !== undefined) matrix[sIdx][caIdx] -= 1 / ctrl.value;
        if (cbIdx !== undefined) matrix[sIdx][cbIdx] += 1 / ctrl.value;
      } else if (ctrl.type === 'isource') {
        matrix[sIdx][sIdx] = 1;
        vector[sIdx] = ctrl.value;
      } else if (ctrl.type === 'switch' && !ctrl.closed) {
        matrix[sIdx][sIdx] = 1;
        vector[sIdx] = 0;
      } else if (ctrl.type === 'vccs') {
        const subCtrl = componentById(ctrl.controlId);
        const subA = nodeIndex.get(findRoot(parent, terminalId(subCtrl, 'a')));
        const subB = nodeIndex.get(findRoot(parent, terminalId(subCtrl, 'b')));
        matrix[sIdx][sIdx] = 1;
        if (subA !== undefined) matrix[sIdx][subA] -= ctrl.value;
        if (subB !== undefined) matrix[sIdx][subB] += ctrl.value;
      } else if (ctrl.type === 'cccs') {
        matrix[sIdx][sIdx] = 1;
        const subIdx = getCurrentVarIndex(ctrl.controlId);
        if (subIdx !== undefined) matrix[sIdx][subIdx] -= ctrl.value;
      }
    });

    for (const cccs of cccsList) {
      const nodeA = findRoot(parent, terminalId(cccs, 'a'));
      const nodeB = findRoot(parent, terminalId(cccs, 'b'));
      const aIdx = nodeIndex.get(nodeA);
      const bIdx = nodeIndex.get(nodeB);
      const ctrlVarIdx = getCurrentVarIndex(cccs.controlId);
      if (ctrlVarIdx !== undefined) {
        if (aIdx !== undefined) matrix[aIdx][ctrlVarIdx] += cccs.value;
        if (bIdx !== undefined) matrix[bIdx][ctrlVarIdx] -= cccs.value;
      }
    }

    for (const item of voltageBranches) {
      const { component, kind, voltage } = item;
      const nodeA = findRoot(parent, terminalId(component, 'a'));
      const nodeB = findRoot(parent, terminalId(component, 'b'));
      const index = branchIndex.get(component.id);
      const aIndex = nodeIndex.get(nodeA);
      const bIndex = nodeIndex.get(nodeB);

      if (aIndex !== undefined) matrix[aIndex][index] += 1;
      if (bIndex !== undefined) matrix[bIndex][index] -= 1;
      if (aIndex !== undefined) matrix[index][aIndex] -= 1;
      if (bIndex !== undefined) matrix[index][bIndex] += 1;

      if (kind === 'battery' || kind === 'switch') {
        vector[index] = voltage;
      } else if (kind === 'vcvs') {
        const ctrl = componentById(component.controlId);
        const ctrlA = findRoot(parent, terminalId(ctrl, 'a'));
        const ctrlB = findRoot(parent, terminalId(ctrl, 'b'));
        const caIdx = nodeIndex.get(ctrlA);
        const cbIdx = nodeIndex.get(ctrlB);
        if (caIdx !== undefined) matrix[index][caIdx] -= component.value;
        if (cbIdx !== undefined) matrix[index][cbIdx] += component.value;
        vector[index] = 0;
      } else if (kind === 'ccvs') {
        const ctrlVarIdx = getCurrentVarIndex(component.controlId);
        if (ctrlVarIdx !== undefined) matrix[index][ctrlVarIdx] -= component.value;
        vector[index] = 0;
      }
    }

    const solved = size ? solveLinearSystem(matrix, vector) : { solution: [], undetermined: [] };
    const { solution, undetermined } = solved;

    const voltageAt = (node) => {
      if (referenceNodes.has(node)) return 0;
      const index = nodeIndex.get(node);
      return undetermined[index] ? null : solution[index];
    };

    const nodeRows = nodeList.map((n) => ({
      root: n.root,
      name: n.name,
      isGround: n.isGround,
      members: n.members,
      terminals: n.terminals,
      voltage: voltageAt(n.root)
    }));

    const branchMap = new Map();
    const rawBranches = nonGroundComps;

    for (const component of rawBranches) {
      const nodeA = findRoot(parent, terminalId(component, 'a'));
      const nodeB = findRoot(parent, terminalId(component, 'b'));
      const voltageA = voltageAt(nodeA);
      const voltageB = voltageAt(nodeB);
      const voltage = (voltageA === null || voltageB === null) ? null : voltageA - voltageB;
      let current = 0;

      if (branchIndex.has(component.id)) {
        const index = branchIndex.get(component.id);
        current = undetermined[index] ? null : solution[index];
      } else if (component.type === 'resistor' || component.type === 'lamp') {
        current = voltage === null ? null : voltage / component.value;
      } else if (component.type === 'isource') {
        current = component.value;
      } else if (component.type === 'switch' && !component.closed) {
        current = 0;
      }
      branchMap.set(component.id, { id: component.id, label: component.label, type: component.type, current, voltage, power: null, nodeA, nodeB });
    }

    for (let pass = 0; pass < 6; pass++) {
      for (const component of rawBranches) {
        const row = branchMap.get(component.id);
        if (component.type === 'vccs') {
          const ctrlRow = branchMap.get(component.controlId);
          row.current = (!ctrlRow || ctrlRow.voltage === null) ? null : component.value * ctrlRow.voltage;
        } else if (component.type === 'cccs') {
          const ctrlRow = branchMap.get(component.controlId);
          row.current = (!ctrlRow || ctrlRow.current === null) ? null : component.value * ctrlRow.current;
        }
      }
    }

    const branchRows = rawBranches.map((c) => {
      const row = branchMap.get(c.id);
      row.power = (row.voltage !== null && row.current !== null) ? Math.abs(row.voltage * row.current) : null;
      return row;
    });

    const scaleI = Math.max(1e-12, ...branchRows.map((b) => b.current === null ? 0 : Math.abs(b.current)));
    for (const branch of branchRows) {
      if (branch.current !== null && Math.abs(branch.current) < scaleI * 1e-10) branch.current = 0;
      if (branch.voltage !== null && Math.abs(branch.voltage) < 1e-9) branch.voltage = 0;
      if (branch.voltage !== null && branch.current !== null) branch.power = Math.abs(branch.voltage * branch.current);
    }
    for (const row of nodeRows) if (row.voltage !== null && Math.abs(row.voltage) < 1e-9) row.voltage = 0;

    const sourceCurrent = (batteries.length === 1 && isources.length === 0 && dependentSources.length === 0)
      ? branchRows.find((branch) => branch.type === 'battery').current
      : null;
    const equivalentResistance = sourceCurrent !== null && Math.abs(sourceCurrent) > 1e-12
      ? Math.abs(batteries[0].value / sourceCurrent)
      : null;
    const hasIndeterminateCurrent = branchRows.some((branch) => branch.current === null);
    const current = hasIndeterminateCurrent
      ? null
      : Math.max(0, ...branchRows.map((branch) => Math.abs(branch.current)));

    const loadBranches = branchRows.filter((b) => b.type === 'resistor' || b.type === 'lamp');
    const totalPower = loadBranches.some((b) => b.power === null)
      ? null
      : loadBranches.reduce((sum, b) => sum + (b.power || 0), 0);

    const activeNodes = new Set();
    for (const branch of branchRows) {
      if (branch.current === null || Math.abs(branch.current) < 1e-12) continue;
      const component = componentById(branch.id);
      activeNodes.add(findRoot(parent, terminalId(component, 'a')));
      activeNodes.add(findRoot(parent, terminalId(component, 'b')));
    }

    const activeWireIds = state.wires
      .filter((wire) => activeNodes.has(findRoot(parent, wire.from)))
      .map((wire) => wire.id);
    const sourceVoltages = [
      ...batteries.map(({ label, value }) => ({ label, value, unit: 'V' })),
      ...isources.map(({ label, value }) => ({ label, value, unit: 'A' }))
    ];

    return { current, totalPower, sourceVoltages, equivalentResistance, nodeRows, branchRows, activeWireIds, linkPairs };
  }

  function computeWireCurrents(ctx, branchRows) {
    const { state, getTerminalPosition, terminalSides, terminalId } = ctx;
    if (branchRows.some((branch) => branch.current === null)) return null;
    const injection = new Map();
    const add = (id, amount) => injection.set(id, (injection.get(id) || 0) + amount);
    for (const branch of branchRows) {
      add(`${branch.id}:a`, -branch.current);
      add(`${branch.id}:b`, branch.current);
    }

    const links = getConnectivityLinks(state, getTerminalPosition, terminalSides, terminalId);
    const wireMap = new Map();
    for (const wire of state.wires) {
      wireMap.set(`${wire.from}|${wire.to}`, wire);
      wireMap.set(`${wire.to}|${wire.from}`, wire);
    }

    const edges = links.map(([from, to]) => ({
      wire: wireMap.get(`${from}|${to}`) || null,
      from,
      to
    }));

    const adjacency = new Map();
    for (const edge of edges) {
      for (const id of [edge.from, edge.to]) if (!adjacency.has(id)) adjacency.set(id, []);
      adjacency.get(edge.from).push(edge);
      adjacency.get(edge.to).push(edge);
    }

    const currents = new Map();
    const visited = new Set();
    for (const root of adjacency.keys()) {
      if (visited.has(root)) continue;
      const order = [];
      const treeEdge = new Map();
      const stack = [root];
      visited.add(root);
      while (stack.length) {
        const id = stack.pop();
        order.push(id);
        for (const edge of adjacency.get(id)) {
          const other = edge.from === id ? edge.to : edge.from;
          if (visited.has(other)) continue;
          visited.add(other);
          treeEdge.set(other, { edge, parent: id });
          stack.push(other);
        }
      }
      const subtotal = new Map(order.map((id) => [id, injection.get(id) || 0]));
      for (const id of order.reverse()) {
        const link = treeEdge.get(id);
        if (!link) continue;
        const carried = subtotal.get(id);
        subtotal.set(link.parent, subtotal.get(link.parent) + carried);
        if (link.edge.wire) currents.set(link.edge.wire.id, link.edge.from === id ? carried : -carried);
      }
    }
    return currents;
  }

  window.CircuitSolver = {
    simulateCircuit,
    computeWireCurrents,
    getConnectivityLinks,
    buildNodeNetwork,
    pointToSegmentDist
  };
})();
