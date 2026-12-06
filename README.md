# FORMA-6 · robot cell & factory simulator in the browser

**Build a small robotic factory on a grid, script it in JavaScript or Python, and watch it run. No install, no backend: it is just one static web page.**

[![Visits](https://hits.sh/rawcommit-dev.github.io/robot-factory-sim.svg?view=total&label=demo%20visits&color=14b8a6)](https://hits.sh/rawcommit-dev.github.io/robot-factory-sim/)

[**▶ Live demo**](https://rawcommit-dev.github.io/robot-factory-sim/) · [Factory](https://rawcommit-dev.github.io/robot-factory-sim/factory.html) · [Desk cell](https://rawcommit-dev.github.io/robot-factory-sim/index.html)

![CNC machine tending: a robot on a linear rail serving two CNC machines](docs/factory_tending.jpg)

## What it is

A three.js simulator for a desktop 6-axis arm (FORMA-6, 470 mm reach) that grew into a mini factory sandbox:

- **Real kinematics.** Analytic IK/FK, joint limits, per-axis speed and acceleration limits, trapezoidal `moveJ`, straight-line `moveL` that slows near singularities.
- **A real controller.** It checks collisions between the arm and machines, the floor, its own base, parts and other robots, and stops the program with an error, the way a real one would.
- **Factory builder.** Drag & drop robots, robots on linear rails, CNC machines, conveyors with gates, a vision QC station, part trays, pallets and reject bins onto a 10 mm grid.
- **Scripting.** Async JavaScript, or Python in the browser via Pyodide, with the same API. Every machine on the floor is a variable in your script, under the name you gave it.
- **Live stats.** Parts produced, rejected, throughput per hour and simulated time, with a speed-up of up to 8×.
- **Desk cell.** A single arm with a teach pendant: jog the joints, drag the TCP, record points and export them to code, plus a joint torque / motor-load analysis for each run.
- **Studio look.** Image-based lighting, soft shadows, bloom, procedural surface detail (concrete, powder coat, brushed metal, wood, cardboard), and a cinema mode for recording (press `C`).

## Scenarios

| | |
|---|---|
| ![Assembly line](docs/factory_assembly.jpg) | ![Palletizing](docs/factory_palletizing.jpg) |
| **Assembly line.** Three robots at conveyor gates put housings and caps on base plates and stack finished products on a pallet. | **Palletizing.** Cartons from a conveyor go onto two pallets, 2 × 2 per layer, 3 layers. |

**CNC tending.** One robot on a 1.5 m rail keeps two CNC machines busy. Every part goes through the vision station, then to the outfeed (OK) or to the reject bin (defect).

## A script looks like this

```js
async function load(cnc) {
  const blank = await infeed.waitPart();
  await robot1.near(blank);          // drive the rail
  await robot1.pick(blank);          // chooses a safe approach and grip angle
  await cnc.openDoor();
  await robot1.near(cnc.fixture());
  await robot1.place(cnc.fixture());
  await robot1.retreat();
  await cnc.closeDoor();
  cnc.start();                       // no await: machine cuts while the robot does other work
}

const result = await vision.check();
if (!result.ok) await robot1.drop(rejects.dropPoint());
```

Python works the same way:

```python
await robot1.moveL(dict(x=300, y=0, z=150, rx=180), speed=200)
# three robots working in parallel
await asyncio.gather(station(robot1, housings, 0), station(robot2, caps, 1), unload())
```

The full API reference is on the **API** tab in the app.

![Desk cell with teach pendant](docs/desk_cell.jpg)

## Run locally

It's static files. Serve the folder with any HTTP server (ES modules don't load from `file://`):

```bash
python -m http.server 8000
# open http://localhost:8000
```

three.js, CodeMirror and Pyodide load from CDNs.

## Files

| File | |
|---|---|
| `index.html`, `app.js` | Desk cell: one arm, teach pendant, loads analysis |
| `factory.html`, `factory.js` | Factory builder, machines, scenarios, script runtime |
| `kin.js` | Kinematics: IK/FK, motion planning (joint and linear) |
| `look.js` | Shared stage: lighting, post-processing, procedural materials, cinema mode |
| `forma6.glb`, `model.js` | Robot model (the same GLB embedded as base64 so the page works from any host) |
| `model/forma6.forma` | Parametric source of the robot model |

## License

MIT
