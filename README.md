# Living Planet Lab

[Play online](https://fengxiaolong886.github.io/living-planet-lab/)

A browser-based artificial life simulator where creatures forage, reproduce, and evolve, with a separate sandbox for reinforcement learning experiments.

## Run locally

Build with Node.js 22 or newer, then serve the generated site with Python 3.

```sh
node work/cloud-build.mjs
python -m http.server 3000 --directory dist
```

Open `http://localhost:3000` to use the planet and training sandbox. The build also writes an HTML file next to the Jupyter notebook in `outputs/`.

## Checks

```sh
node work/check-world.cjs
node work/check-ecology.cjs
node work/check-training.cjs
node work/check-training-experiment.cjs
python work/check-training-notebook.py
```

Browser checks are in `work/` and use Python Playwright with Chrome. The browser stores simulation and training progress locally.
