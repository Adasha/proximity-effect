# Errors

Every argument and value is checked before anything changes, so a call that throws leaves the instance as it was.

| Error | Thrown when |
| --- | --- |
| `TypeError` | A value is the wrong type: `nodes` isn't an Element or list of Elements, `params` isn't an object, a number or boolean property is set to something else, `target` isn't an Element, or a style or keyframe is malformed. |
| `RangeError` | A value isn't allowed: `NaN` or `Infinity` (including `update(time)`), an empty node list, an unknown name for `direction`, `jitterMethod`, `reducedMotion`, `pointerLeave`, `easeBy` or a preset, an unsafe custom style, a negative `FPS` or `perspective`, a node or index the instance doesn't have, or a feature that isn't supported yet (more than two keyframes, per-style parameters). |
| `Error` | Constructing without a DOM, or, after `destroy()`, calling `resume()`, `addStyle()`, `removeStyle()`, `updateStyle()` or `setCenterPoints()`, or setting `nodes`. |

Numbers in range are clamped rather than rejected: a negative `threshold` becomes 0, and an `attack` above 1 becomes 1.

Each method's own errors are listed with it in [Methods](methods.md).
