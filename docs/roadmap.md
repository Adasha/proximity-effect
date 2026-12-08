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

## 5.0

Breaking changes, together under one migration note:

- Time-based easing (`easeBy: "time"`) becomes the default, so effects ease at the same speed on every screen.
- `FPS` is removed. Use `easeBy: "time"`, or `autoUpdate: false` with your own loop.
