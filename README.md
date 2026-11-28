# EC-project-semester-1

## Node Lab

A dependency-free DC circuit editor and nodal-analysis solver. Open `index.html`
in a browser to use the app.

- Choose a component or wire tool, then click any two grid nodes to connect its
  terminals. For a source, the first node is positive. Dragging a tool onto the
  canvas selects the first node; click any other grid node to finish. The editor
  switches back to Select after placing a branch. Wires split automatically at
  component terminals, wire endpoints, and grounds along their length so those
  points form electrical junctions.
- Choose Ground and click a node to add or remove a ground reference.
- Edit resistor values in ohms and source values in volts in the parts list.
- Select a component, wire, or ground and press **R** or use the rotate button
  to rotate it by 45°. Rotating a branch snaps its terminals to nearby grid
  nodes; rotating ground changes its symbol orientation.
- Adjust each branch's **Wire thickness** or component **Lead thickness** in
  the placed-components list. The visual adjustment does not affect circuit
  calculations.
- Click **Run analysis** to see node voltages and branch currents. Animated
  arrows show conventional current direction. Currents through ideal branches
  are reported when uniquely determined and marked indeterminate otherwise.
- Click **Print** to print the circuit canvas, component values, and analysis
  results together.
- Node numbers appear on the canvas after a successful analysis; the ground
  reference is labeled **GND**.
- **Reset example** restores a 9 V source and two series resistors.

The app is split into three files: `index.html` defines the interface,
`style.css` provides the layout and circuit-symbol styling, and `script.js`
handles editing and modified nodal analysis.