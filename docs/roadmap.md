# Roadmap

What's planned, roughly in order. The detailed plan for each version, with design notes, is in [`roadmaps/`](roadmaps/). For what's already changed, see the [changelog](../CHANGELOG.md).

## 4.2 (in progress)

Fixing known issues and letting other code work with the effect. No breaking changes. See the [4.2 plan](roadmaps/ROADMAP-4.2.md).

- Fixes: `destroy()` keeping inline styles set since, a warning when several instances share an element, one shared animation frame for every instance on a page, and noticing size changes made in the same frame.
- Working with other code: CSS custom property output, rest events, a pre-frame hook, each element's eased value, driving the effect from your own loop, and easing that doesn't depend on the frame rate.

## 4.3

- Multiple-value CSS properties, such as colours.
- A posterise option (`steps`), snapping the effect to a set number of even steps.
- Per-style parameters (`threshold`, `runoff`, `invert`, `attack` and `decay`).
- More keyframes: values in between near and far, so a style can pass through several stops.
- Several points: following several touches or targets at once, combined by nearest, strongest or sum. Today only the first touch counts.

## After 4.3

- Stacking several instances on the same elements.

Ideas, not yet put in order:

- Pointer velocity: the pointer's speed, smoothed, for momentum and wind effects.
- A falloff curve: shaping how the value changes across the `runoff` with a CSS easing (`ease-in`, `cubic-bezier()`, `linear()`) or a function, instead of a straight line.
- Distance metrics: measuring to an element's edge instead of its centre, so large elements feel right, or an elliptical or custom distance.
- Spring easing: stiffness and damping as an alternative to `attack` and `decay`, so values can overshoot and settle.
- Pluggable outputs: registering new preset styles, and writing to things that aren't CSS, such as SVG attributes.
- Pausing when off-screen: stopping an effect's loop while none of its elements are in view.
- A Web Animations scrub mode: pointing a style at a named CSS animation and setting its playhead from the effect, including multi-step keyframes and colours.

## 5.0

Breaking changes, together under one migration note:

- Time-based easing (`easeBy: "time"`) becomes the default, so effects ease at the same speed on every screen.
- `FPS` is removed. Use `easeBy: "time"`, or `autoUpdate: false` with your own loop.
- Maybe points without elements: tracking plain `{ x, y }` points, such as canvas or WebGL particles, and reporting their values back without writing to the page.
