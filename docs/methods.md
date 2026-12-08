# Methods

- [Style methods](#style-methods): `addStyle()`, `hasStyle()`, `removeStyle()`, `updateStyle()`
- [Tracking methods](#tracking-methods): `clearTarget()`, `setCoords()`, `getCoords()`, `clearCoords()`
- [Lifecycle methods](#lifecycle-methods): `pause()`, `resume()`, `destroy()`, `update()`, `setCenterPoints()`
- [Node data methods](#node-data-methods): `getNodeData()`, `getNodeIndexData()`, `hasNodeIndexData()`, `valueFrom()`, `distanceFrom()`
- [Node data](#node-data)

The instance is also an `EventTarget`, so it has `addEventListener()` and the rest: see [Events](events.md).

## Style methods

### `addStyle(property, keyframes, [params])`

Adds a style to animate. `property` is the name of a [preset style](styles.md#preset-styles) or a [custom style](styles.md#custom-styles) object, `keyframes` is an array of the near and far [keyframes](styles.md#keyframes), and `params` is an optional object of [style parameters](styles.md#style-parameters).

```javascript
myEffect.addStyle("scale", [1.5, 1]);
myEffect.addStyle({ rule: "letterSpacing", unit: "px" }, [4, 0], { id: "spacing" });
```

The same style can be added more than once. Styles with a CSS function that write to the same property (such as the `transform` and `filter` presets) are combined, in the order they were added. A style without a function writes the whole property, so don't give it a property that another style also writes. Everything is checked before anything changes, so a failed call leaves the instance as it was.

### `hasStyle(name)`

Returns `true` if a matching style has been added. `name` can be a preset name (`"hueRotate"`), a custom style's `func` (or its `rule`, if it has no `func`), or the `id` given in its params. Throws a `TypeError` if `name` isn't a string.

### `removeStyle(name)`

Removes every style matching `name` (as for `hasStyle()`), and returns `true` if anything was removed. Any CSS property no longer animated by another style gets the nodes' original inline value back.

### `updateStyle(name, keyframes)`

Gives every style matching `name` (as for `hasStyle()`) new [keyframes](styles.md#keyframes), and returns `true` if anything was updated. Each style keeps its place in the stack and its params, so it's still drawn in the same order and found by the same `id`.

```javascript
myEffect.addStyle("translateY", [0, { value: 20, scatter: 10 }], { id: "drift" });
myEffect.updateStyle("drift", [0, { value: 40, scatter: 20 }]);
```

Each node keeps its random scatter, so with twice the `scatter` it moves twice as far in the same direction, and a keyframe that gains scatter uses the random amount the node already has. A keyframe whose `scatterMethod` changes picks new random amounts, since the new method has a different spread.

The keyframes are checked against each matching style's `min` and `max`, as `addStyle()` checks them, and all of them are checked before anything changes, so a failed call leaves every style as it was. To animate a different property, remove the style and add a new one.

## Tracking methods

### `clearTarget()`

Clears `target`, going back to tracking the pointer.

### `setCoords(x, y)`

Tracks a fixed point instead of the target or pointer, relative to the viewport, in pixels. Throws a `TypeError` for a non-number, and a `RangeError` for `NaN` or `Infinity`.

### `getCoords()`

Returns a copy of the coordinates set with `setCoords()` as `{x, y}`, or `null` if none are set.

### `clearCoords()`

Clears the coordinates, going back to the target or pointer.

## Lifecycle methods

### `pause()`

Stops the animation. Nodes keep their current styles.

### `resume()`

Restarts a paused animation. Throws an `Error` if the instance has been destroyed.

### `destroy()`

Stops the effect for good: removes every event listener and observer, stops the animation loop, and gives each node back its original inline value for each property the effect set (the animated properties, plus `z-index` and `touch-action` if it set them). Other inline styles are left alone, including any your own code set since the instance was created. A property that both your code and the effect set, such as `transform`, goes back to the value it had when the instance was created. A node that had no `style` attribute is left with none, unless your own code has given it inline styles since. Safe to call more than once. Afterwards, anything that would touch the nodes again (`nodes`, `addStyle()`, `removeStyle()`, `updateStyle()`, `setCenterPoints()`, `resume()`) throws an `Error`.

### `update([time])`

Draws a frame now. What else it does depends on [`autoUpdate`](options.md#drawing):

- **On** (the default): it only draws. The animation loop calls it by itself, so it's only needed to draw while paused, or to draw straight away. It doesn't measure the nodes again, doesn't dispatch `redraw` or any other event, and doesn't change `resting`. `time` isn't used.
- **Off**: it runs the whole frame the loop would have run: measuring the nodes again if a scroll or resize asked for it, and dispatching `reflow`, `wake`, `beforeupdate`, `redraw` and `rest` as the loop does, so listeners don't need to know who drives it. `time` is the frame's time in milliseconds, on the same clock as `performance.now()` and `requestAnimationFrame` timestamps, and defaults to `performance.now()`. It does nothing before `ready`. See [Driving the effect from outside](integration.md#driving-the-effect-from-outside).

While paused, it draws once with no events, in both modes. It does nothing once the instance is destroyed. Throws a `TypeError` or `RangeError` if `time` is given and isn't a finite number.

### `setCenterPoints()`

Measures every node's centre now. The instance already measures again after scrolling and resizing, after the nodes or the page change size (including a node's padding or border), after `nodes` changes, and when the tab becomes visible, so this is only needed when nodes move in a way it can't detect, such as a CSS animation of their position.

## Node data methods

### `getNodeData(node, [prop])`

Returns a copy of one node's [node data](#node-data), or just the field named `prop`. Returns `undefined` for a `prop` that isn't a node data field. Throws a `RangeError` if the instance doesn't animate `node`.

### `getNodeIndexData(index, [prop])`

The same, for the node at `index` in `nodes`. Throws a `TypeError` if `index` isn't a number, and a `RangeError` if it isn't a whole number within the node list.

### `hasNodeIndexData(index, prop)`

Returns `true` if `prop` is a node data field with a value for the node at `index`. Throws as for `getNodeIndexData()`.

### `valueFrom(node)` and `valueFromIndex(index)`

Return a node's eased value as of the last frame, from 0 (near) to 1 (far): the value its styles were drawn with, after `attack` and `decay`, with `invert` applied. `undefined` before the first frame, even with `primeDistances`. Nothing is copied, so they're cheap enough to call for every node in a `redraw` listener. They throw as for `getNodeData()` and `getNodeIndexData()`.

Use these to drive anything else from the effect (a Web Animations `currentTime`, a Lottie frame, a canvas, an SVG attribute) so it moves with the styles, easing and all. See [Using the effect's values](integration.md#using-the-effects-values).

### `distanceFrom(node)` and `distanceFromIndex(index)`

Return a node's distance from the tracked point as of the last frame, from 0 (near) to 1 (far), with `invert` applied and before easing. `undefined` before the first frame. They throw as for `getNodeData()` and `getNodeIndexData()`.

Use these for where the tracked point is now, such as to tell which nodes are in range, whatever `attack` and `decay` are doing. To follow what the styles show, use `valueFrom()` instead. With `attack` and `decay` both 1 (or with reduced motion), the two are the same.

## Node data

`getNodeData()` and `getNodeIndexData()` return a snapshot of a node's data. It's a copy, so changing it has no effect. Fields without a value yet (before the node is measured, or before the first frame) are left out.

| Field | Type | Description |
| --- | --- | --- |
| `node` | Element | The node. |
| `measured` | `{x, y}` | The node's measured centre, relative to the viewport, with any `data-offsetx` and `data-offsety` applied. |
| `center` | `{x, y}` | The centre used for distances: `measured` with the global offsets and jitter applied, scaled by `scaleEffect`. |
| `jitter` | `{x, y}` | The node's random jitter, in pixels, scaled by `scaleEffect`. |
| `distance` | Number | The distance as of the last frame, from 0 to 1, before easing (as `distanceFrom()` returns). |
| `lastDelta` | Number | The eased distance as of the last frame, which the styles were drawn with. `valueFrom()` reads it without copying the node data. |
| `styles` | Array of `{near, far}` | The node's near and far values for each style, after scatter and `scaleEffect`, in the same order as `styles`. |
