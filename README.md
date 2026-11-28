# EC-project-semester-1

## Node Lab

A dependency-free DC circuit editor and nodal-analysis solver. Open `index.html`
in a browser to use the app.

- Choose a resistor, DC source, or wire tool, then click two grid nodes to add
  that branch. For a source, the first node is positive.
- Choose Ground and click a node to add or remove a ground reference.
- Edit resistor values in ohms and source values in volts in the parts list.
- Click **Run analysis** to see node voltages and branch currents. Ideal-wire
  currents are shown as indeterminate because nodal analysis does not uniquely
  determine individual currents through ideal wires.
- **Reset example** restores a 9 V source and two series resistors.

The app is split into three files: `index.html` defines the interface,
`style.css` provides the layout and circuit-symbol styling, and `script.js`
handles editing and modified nodal analysis.