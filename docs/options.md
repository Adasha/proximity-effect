# Options and properties

- [Constructor](#constructor)
- [Properties](#properties): [tracking](#tracking), [distance](#distance), [easing](#easing), [offsets and jitter](#offsets-and-jitter), [scale](#scale), [drawing](#drawing), [nodes, styles and state](#nodes-styles-and-state)
- [HTML attributes](#html-attributes)

## Constructor

```javascript
new ProximityEffect(nodes, [params]);
```

| Argument | Type | Description |
| --- | --- | --- |
| `nodes` | Element, NodeList, HTMLCollection or array of Elements | The elements to animate. Duplicates are ignored. |
| `params` | Object | (optional) Initial values for the properties below, all optional. `null` or a missing value means the default. |

The `params` object can contain any of the read-write [properties](#properties), plus one that's only available here:

| Parameter | Type | Description |
| --- | --- | --- |
| `primeDistances` | Boolean | If `true`, every node starts at its far value and eases into place on the first frames, so the effect appears to spring into its starting position. Default is `false`. |

The object is copied, and only its own properties are read, so changing it later has no effect on the instance.

The instance measures its nodes and starts listening for events once the document has loaded, and dispatches [`ready`](events.md) when it has. If the document has already loaded, this happens straight after the constructor returns, so a listener added on the next line still hears it.

Throws an `Error` if there's no DOM (for example during server-side rendering; importing the module there is fine), and a `TypeError` or `RangeError` for a bad argument (see [Errors](errors.md)).

Give each instance its own elements: two instances on the same node overwrite each other's styles. See [Several instances](integration.md#several-instances).

## Properties

All read-write properties can also be set through the constructor's `params`. Setting one checks the value first, and throws without changing anything if it isn't allowed.

### Tracking

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `target` | Element or `null` | `null` | An element to track instead of the pointer. Its centre is checked every frame, so it can move freely. Set a falsy value, or call `clearTarget()`, to go back to the pointer. |
| `pointer` | `{x, y}` or `null` | | Read-only. The last pointer position, relative to the viewport, in pixels. `null` before the pointer first moves, and after it leaves the page, a touch lifts off or the window loses focus. With `pointerLeave: "hold"`, it's the held point after a touch or pen lifts, so it isn't `null` then. |
| `pointerLeave` | String | `"rest"` | What to do when a touch or pen lifts off: `"rest"` lets the nodes ease back to rest, and `"hold"` keeps the last point until the next pointer event. A held point is kept relative to the page, so it stays on the same spot as the page scrolls. A mouse leaving the page, or the window losing focus, always rests. Setting `"rest"` drops a held point. |
| `touchDrag` | Boolean or Element | `false` | Keeps a touch dragging over the effect for the effect, so the point follows the finger instead of the page scrolling (which would also cancel the pointer). It sets `touch-action: pinch-zoom`, so people can still zoom. `true` sets it on each node, so a drag that starts in a gap between nodes still scrolls. An element, such as the nodes' container, sets it on that element, so its gaps count too; keep it smaller than the screen, or the page can't be scrolled by touching it. `false` or `null` gives the original `touch-action` back, as does `destroy()`. |
| `direction` | String | `"both"` | Which distance to measure: `"both"` (straight-line distance), `"horizontal"` or `"vertical"`. |

### Distance

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `threshold` | Number | `0` | The distance from a node's centre within which its styles are at their near value, in pixels. Negative values become 0. |
| `runoff` | Number | `100` | The distance beyond the threshold over which styles change from near to far, in pixels. 0 gives a hard edge at the threshold. Negative values become 0. |
| `boundary` | Number | | Read-only. `threshold + runoff`: the distance beyond which styles are at their far value (before [`scaleEffect`](#scale)). |
| `invert` | Boolean | `false` | Swaps near and far, so styles are at their far value close to the pointer. |

### Easing

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `attack` | Number | `1` | The easing rate as the tracked point gets nearer, from 0 to 1. 1 follows straight away, smaller values ease in more slowly, and 0 doesn't move at all. Values outside 0 to 1 are clamped. |
| `decay` | Number | `1` | The same, as the tracked point moves away. A slow `decay` leaves a trail behind the pointer. |
| `easeBy` | String | `"frame"` | What `attack` and `decay` are measured by: `"frame"` moves a node that fraction of the remaining way each drawn frame, and `"time"` moves it that fraction each 60th of a second, however often frames are drawn. |
| `tolerance` | Number | `0.0001` | How close (0 to 1) an eased value must get to its target before it snaps there, letting the animation come to rest. Larger values settle sooner, with a bigger final step. Values outside 0 to 1 are clamped. |

With `easeBy: "frame"`, the default, `attack` and `decay` apply once per drawn frame, so easing depends on the frame rate: it's about twice as fast on a 120 Hz screen as on a 60 Hz one, and slower with an `FPS` limit or a driver that draws less often.

With `easeBy: "time"`, easing takes the same time on any screen, with any `FPS` and from any driver: a 120 Hz frame moves a node about half as far as a 60 Hz one, so after a second it's in the same place. At 60 Hz the two are the same, so an effect tuned there looks the same with either. A long pause in drawing counts as 100 ms at most, so a hitch or a tab coming back doesn't make the nodes jump, and the first frame after the effect wakes from rest counts as one 60 Hz frame. `"time"` becomes the default in 5.0.

### Offsets and jitter

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `offsetX` and `offsetY` | Number | `0` | Shift every node's centre, in pixels. A positive `offsetX` moves the centres left, and a positive `offsetY` moves them up. Stacks with each node's [`data-offsetx` and `data-offsety`](#html-attributes). |
| `jitter` | Number | `0` | Moves each node's centre by a random amount on both axes, up to half this many pixels either way, so the effect's edge looks less regular. Negative values become 0. |
| `jitterX` and `jitterY` | Number | `0` | The same for one axis only. They add to `jitter`. |
| `jitterMethod` | String | `"uniform"` | How the jitter is distributed: `"uniform"` (any amount equally likely) or `"normal"` (mostly small amounts, clustered around the centre). `"gaussian"` is accepted as another name for `"normal"`. |

Each node picks its random amount once, when it's added. Changing `jitter`, `jitterX` or `jitterY` makes every node move further or less far in the same direction, so you can grow or shrink the jitter without the nodes jumping about. Changing `jitterMethod` picks new random amounts, since the new method has a different spread. Offsets and jitter don't need the nodes to be measured again.

### Scale

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `scaleEffect` | Number | `1` | Multiplies every pixel distance in the effect, so it can grow or shrink with its container. Negative values become 0. |

`scaleEffect` is applied when the effect is drawn, to `threshold`, `runoff`, `offsetX`, `offsetY`, jitter, and the values of styles in pixels: `translateX`, `translateY`, `translateZ`, `blur` and custom styles with a `px` unit, scatter included. Their getters, and `boundary`, still return the values you set. A style's `min` and `max` are applied before scaling, since they're in the style's units at the size it was written for. Styles in other units, `perspective` and the `data-offsetx` and `data-offsety` attributes aren't scaled. Changing it doesn't pick new random amounts or measure the nodes again.

To scale an effect with its container, set it from a `ResizeObserver`:

```javascript
new ResizeObserver(() => { myEffect.scaleEffect = container.clientWidth / 800; }).observe(container);
```

### Drawing

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `FPS` | Number or `null` | `null` | **Deprecated**, and removed in 5.0. A frame rate limit. `null`, `undefined`, `false` or 0 follows the screen's refresh rate. Frames can't be drawn faster than the screen refreshes. Does nothing while `autoUpdate` is off, since the driver sets the rate. For the same easing speed on every screen, use [`easeBy: "time"`](#easing) instead. To draw less often, or in step with other animation on the page, use [`autoUpdate: false`](integration.md#driving-the-effect-from-outside) and draw from your own loop. It still works in 4.x, with no warning. |
| `autoUpdate` | Boolean | `true` | Whether the effect runs its own animation loop. `false` leaves it to your code to call [`update(time)`](methods.md#updatetime) every frame. Turning it off cancels the pending frame; turning it on starts the loop again if the effect isn't resting. See [Driving the effect from outside](integration.md#driving-the-effect-from-outside). |
| `zIndex` | Boolean | `false` | Sets each node's `z-index` from its distance, so the nearest nodes sit on top. Turning it off gives the nodes their original `z-index` back. |
| `perspectiveOrigin` | Boolean | `false` | Sets the nodes' parent's `perspective-origin` to the centre of the nodes at rest, so a `perspective` on the parent is viewed from the middle of the nodes rather than the middle of the parent. Useful when the parent is much bigger than the nodes, such as the page itself. It follows the nodes when they're measured again. The nodes must share a parent; if they don't, it logs a warning and sets nothing. Turning it off, or `destroy()`, gives the parent its original `perspective-origin` back. |
| `perspective` | Number or `null` | `null` | A perspective distance in pixels, put at the front of each node's transform as `perspective()`. A `perspective` on the parent is viewed from the parent's `perspective-origin`, so 3D transforms on nodes far from it are seen at an angle; this views every node from the centre of its own box at rest instead, wherever it sits on the page. Use it instead of a perspective on the parent, not as well, or the two stack. It does nothing without a transform style, and moves with `transform-origin` if you change that. `null`, `undefined`, `false` or 0 turns it off. |
| `reducedMotion` | String | `"rest"` | What to do when the user prefers reduced motion (the `prefers-reduced-motion` media query, which is followed as it changes): `"rest"` keeps the nodes at rest, `"snap"` follows the tracked point without easing, and `"ignore"` animates as normal. See [Reduced motion](accessibility.md#reduced-motion). |
| `motionReduced` | Boolean | | Read-only. Whether motion is being reduced right now: the user prefers reduced motion, and `reducedMotion` isn't `"ignore"`. |

### Nodes, styles and state

| Property | Type | Description |
| --- | --- | --- |
| `nodes` | Array of Elements | A copy of the nodes being animated. Set it to a new Element, NodeList, HTMLCollection or array to change them. Nodes that stay keep their random values; nodes that are dropped get their original values back for the properties the effect set, and keep their other inline styles. |
| `totalNodes` | Number | Read-only. The number of nodes. |
| `styles` | Array of [Style objects](styles.md#style-objects) | Read-only. A copy of the styles added with `addStyle()`, in the order they were added. |
| `paused` | Boolean | Read-only. `true` between `pause()` and `resume()`. |
| `resting` | Boolean | Read-only. `true` once the nodes have settled, between the `rest` and `wake` events. Pausing doesn't change it. Use it, or the events, instead of checking every node's `lastDelta` each frame. |
| `destroyed` | Boolean | Read-only. `true` once `destroy()` has been called. |

## HTML attributes

| Attribute | Description |
| --- | --- |
| `data-offsetx` and `data-offsety` | Shift one node's centre, in pixels. As with `offsetX` and `offsetY`, a positive value moves it left or up. Read when the node is measured. Values that aren't finite numbers count as 0. |
