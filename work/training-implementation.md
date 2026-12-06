# Single-creature training implementation

Use test-driven development and the existing buildless HTML bundle. Keep the rule-based planet as the default view and preserve its simulation and save format.

- [x] Add a deterministic single-creature episode, fixed food schedule, action/reward transitions, baseline evaluation, and serializable browser Q-learning session. Validate against `check-training.cjs` and the original `check-world.cjs`.
- [x] Build a training page panel with single-step, live training, batch training, seeded baseline comparison, and checkpoint recovery. Bind to the shared episode and session functions. Verify through the bundled Chrome page.
- [x] Provide a Notebook that consumes the same packaged episode code through a local Node process and demonstrates `reset`, `step`, and resumable tabular training in Python. Execute the example using the generated HTML.

The independent UI and Notebook tasks consume the same contract. The root implementation owns the simulation, bundle integration, final browser and environment checks, and packaging.
