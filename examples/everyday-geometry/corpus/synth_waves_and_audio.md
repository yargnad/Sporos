# Synth Oscillators & Sound Phase

How does a microcontroller or synthesizer turn code into a warm musical note?

It tracks a single angle `phase` spinning around the **unit circle** from `0` to `2π` radians at `frequency` turns per second, then sends `sin(phase)` to the speaker DAC:

```text
phase = (phase + 2π × freq / sampleRate) mod 2π
sample = sin(phase)
```

Stacking integer multiples of that circular speed (`2ω`, `3ω`, `4ω`) builds rich harmonics; offsetting phase by `π` radians cancels waves completely—the exact principle behind noise-canceling headphones!
