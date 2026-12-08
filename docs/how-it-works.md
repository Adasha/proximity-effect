# How it works

## From distance to value

Each element you give the effect (a *node*) has a centre point. On every frame that something changes, the effect measures the distance from each node's centre to the point it's tracking, and turns it into a number from 0 to 1:

- **0** (near) when the distance is up to `threshold` pixels.
- **1** (far) when the distance is `threshold + runoff` (the `boundary`) or more.
- In between, it rises in a straight line across the `runoff`.

```text
value
1 (far)                               ______________
                                     /
                                   /
                                 /
                               /
0 (near) ____________________/
         |                   |        |
         0           threshold        boundary   distance →
                             |<runoff>|
```

`invert` swaps 0 and 1. The value is then eased towards its new position by `attack` (when getting nearer) or `decay` (when getting further away), and each style is set to a mix of its near and far keyframes in that proportion. See [Easing](options.md#easing) for how the rate is measured.

## What it tracks

The tracked point is, in order of priority:

1. Coordinates set with `setCoords()`.
2. The centre of the `target` element.
3. The pointer (mouse, pen or touch).

With nothing to track (before the pointer first moves, or after it leaves the page), every node rests as though the point were infinitely far away: at its far value, or its near value with `invert`.

## When it draws

The animation loop only runs while something is changing. It wakes on pointer movement, scrolling, resizing and any property or method that changes the output, and stops again once every node has settled, dispatching [`rest`](events.md). It also stops while the tab is hidden.

Instances on a page share one animation frame, so several effects cost about what one would (see [Several instances](integration.md#several-instances)). A page with its own animation loop can turn the built-in one off with `autoUpdate: false` and draw the frames itself: see [Driving the effect from outside](integration.md#driving-the-effect-from-outside).

## Measuring

The effect measures each node's centre once the page has loaded, then again after scrolling and resizing, after the nodes or the page change size, after `nodes` changes, and when the tab becomes visible. The styles that can move a node's box, such as transforms and `width`, are taken off while it measures, so a node's centre is where it sits at rest. Paint-only styles (filters, `opacity`) and custom properties are left on. Call `setCenterPoints()` only when nodes move in a way it can't detect, such as a CSS animation of their position.
