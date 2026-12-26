# 2D Vectors & Force Decomposition

A **vector** is simply a magnitude paired with a direction—written as `(x, y)` components:

```text
Fx = F × cos(θ)
Fy = F × sin(θ)
```

## Shallow-Angle Tension Amplification
When a rope supports weight `W` at a shallow sag angle `θ`, the vertical component `T × sin(θ)` must balance half the weight (`W / 2`), so:

```text
T = W / (2 × sin(θ))
```

As `θ` shrinks toward `5°`, `sin(5°) ≈ 0.087`, multiplying rope tension to nearly **6× the load weight**! The same `(x, y)` vector math drives every bridge truss and every 2D force-directed physics engine.
