# Prompts Used to Create This Site

## Previous Session 1

### Prompt 1

```text
Build a single-page web app in plain HTML, CSS and JavaScript. Show a grid 
where I can place a DC voltage source, resistors, a ground and wires, connect 
them, and set their values. Add a Run button that solves the circuit with 
nodal analysis and prints every node voltage and branch current. Start with 
the simplest version that works for one source and two resistors in series, 
and explain the code structure before writing it.
```
### Prompt 2

```text
Make the circuit workspace interactable for the user.
The user should be able to make circuits with the components.
```

## Previous Session 2

### Prompt 1

```text
Label the nodes in the DC workspace when the circuit runs.
In the analysis, list each node's voltage with its assigned name, for example "N1: 9.0 V".
Draw resistors with the standard zigzag symbol that is most commonly used.

The wires should not curl up. They should be firmly attached at their connection points, while the rest of each wire can be slack.
```

### Prompt 2

```text
Place each node label closer to its point.
Wires should take the shortest path between the points they connect.
Add a ground component, and make the circuit not work unless ground is included in it.
```
### Prompt 3

```text
Make a file that contains the code for the DC circuit workspace.
```

### Prompt 4

```text
(Attached: style.css, script.js, README.md, index.html)
Change the circuit-building process used in our website to the one used in this attached website. Everything else should stay the same. Make the change in the dc-circuit-... folder.
Make sure everything works correctly.
```

### Prompt 5

```text
Open the web in local server.
```

## Prompt 6

```text
Solve the circuit using nodal analysis and print every node voltage and branch current. Make the website look like the attached screenshot.
Make sure that every resistor, wire, battery, and light is interactive, that wires join exactly at their connection points, and that the circuit runs correctly with accurate calculations.
The circuit should run whenever it forms a closed loop, even if unconnected (floating) components are present elsewhere.

```

## Prompt 7

```text
Check that the circuit works properly, and make the process smoother for the user.
```

## Prompt 8

```text
Launch the website.
```

## Prompt 9

```text
Circuits are not being solved correctly when multiple DC sources are used.
Make sure the calculations are accurate.
Make the components on the grid smoother to interact with.
```

## Prompt 10

```text
Launch the website.
```

## Prompt 11

```text
Show the current flow with a glow.
Give the website a dark theme.
Add a small panel that shows a graph.
```

## Prompt 12

```text
Make the connections between wires smooth and easy to see.
```

## Prompt 13

```text
Wires should not be pressed against each other. It should be clearly visible where wires are connected and where they are separate.
The circuit should be saved as a PDF, with all its data neatly and attractively arranged.
Recheck all the calculations.
Make sure the process is efficient.
The user's interaction with the panel should not lag.
```

## Prompt 14

```text
Make it possible to drag the workspace with a right-click.
Wires should not get tangled with one another.
```

## Prompt 15

```text
Make the whole process smoother and more efficient.
Make dragging work with the left mouse button.
Make sure the DC circuit workspace does not shake while the user interacts with it.
Recheck the whole code.
```
## Session 3

## Prompt 1

```text
in the pdf there should be a screen shot of the dc workspace circuit.
```
## Prompt 2

```text
Add Voltage dependent Current and voltage sources, and current dependent current and voltage sources.
Make sure that the components accuratewly perform there work.
The web should tell when there is an error in the circuit.
```
