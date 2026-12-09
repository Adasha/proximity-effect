# Working with other code

- [Several instances](#several-instances)
- [Driving the effect from outside](#driving-the-effect-from-outside)
- [Using the effect's values](#using-the-effects-values)

## Several instances

Give each instance its own elements. Two instances on the same node overwrite each other's styles: one's `transform` or `filter` replaces the other's, and each measures the node with the other's output on it. On `destroy()`, one can put back the other's output, or take away a `touch-action` the other still needs. The same goes for an element passed to both as `touchDrag`, and for a parent both set `perspective-origin` on. To stack effects on the same elements, wrap each node and give one instance the wrappers, so each instance writes on its own layer:

```html
<div class="wrap"><div class="tile"></div></div>
```

```javascript
const glow = new ProximityEffect(document.querySelectorAll(".wrap"), { target: comet });
glow.addStyle("brightness", [200, 100]);

const grow = new ProximityEffect(document.querySelectorAll(".tile"));
grow.addStyle("scale", [1.5, 1]);
```

The wrapper keeps the instances from overwriting each other, but a node is measured with its ancestors' transforms applied, so the inner instance measures its nodes wherever the outer one has moved them. Put the styles that only paint (`filter`, `opacity`, custom properties) on the wrappers, and the ones that move or resize the box (`transform`, `width` and so on) on the inner nodes. If both layers move the box, the inner instance's centres are off by the outer's offset whenever it measures (when it starts, and after a resize or scroll). Nested transforms combine as usual: the inner one is applied inside the outer one.

When an instance takes on an element another instance already uses in the same way, it logs one warning. It only sees instances from the same copy of the module: if the page loads two copies (the ESM and global builds, or a bundler that duplicates the package), they don't see each other.

Instances on a page share one animation frame. Every instance reads the page (the scroll, a `target`'s position) before any of them writes a style, so the page is laid out once a frame however many instances there are, and splitting nodes between instances costs about what one instance with all of them would. The same two-copies caveat applies: each copy of the module has its own frame, so they work side by side but don't share the saving. Instances driven with `autoUpdate: false` aren't part of it (see below). [Events](events.md#order-across-instances) describes the order their events come in.

## Driving the effect from outside

The instances on a page share one `requestAnimationFrame` loop. If your page already has one (a GSAP ticker, a game loop, a scheduler that keeps several things in step), set `autoUpdate: false` and call [`update(time)`](methods.md#updatetime) from it, so the effect's frames line up with everything else and nothing runs twice. A driven frame does everything the loop's frame would, events included.

The effect still only needs frames while something is changing. To sleep when it's idle, stop calling `update()` on `rest` and start again on `wake`:

```javascript
const myEffect = new ProximityEffect(nodes, { autoUpdate: false });
let running = true;

myEffect.addEventListener("rest", () => { running = false; });
myEffect.addEventListener("wake", () => { running = true; });

myLoop.add((time) => {
    if (running) myEffect.update(time);
});
```

Or just call `update()` every frame: a frame with nothing to do costs very little.

The [Driven demo](../demos/driven.html) does this with a `requestAnimationFrame` loop of its own, at a rate you can lower, and moves a crosshair in step from a `beforeupdate` listener.

- **With a `target`, keep calling `update()`.** Nothing reports a target element moving, so the effect checks it every frame, and rests while it's still. A driver that sleeps on `rest` won't see it move.
- **`FPS` does nothing.** The driver sets the rate. With `easeBy: "frame"`, easing applies once per drawn frame, so it follows the driver's rate. With `easeBy: "time"`, it follows the `time` you pass, so easing takes the same time however often the driver draws.
- **Hidden tabs are up to the driver.** The built-in loop stops while the tab is hidden; a driven effect draws whenever it's told to.
- **`pause()`** still works: `update()` then draws once with no events, as it does with the loop, and `resume()` dispatches `wake` if anything changed meanwhile.
- **Switching back** with `autoUpdate = true` starts the built-in loop again if the effect isn't resting.
- **Several driven instances** each draw separately when you call their `update(time)`, so each one after the first reads the page after the one before it has written, and forces a style recalculation (or a layout, with styles such as `width`). Instances on the built-in loop share one frame and avoid this (see [Several instances](#several-instances)).

## Using the effect's values

The effect can drive more than the styles it writes. There are two ways to pass its value on, and both follow `attack` and `decay`, so everything moves together:

- **To CSS**, with a [custom property](styles.md#custom-properties) such as `--proximity`. The page's CSS can then mix colours, do any `calc()`, or scrub a paused `@keyframes` animation.
- **To script**, with [`valueFrom()` and `valueFromIndex()`](methods.md#valuefromnode-and-valuefromindexindex) in a `redraw` listener. They return each node's eased value from 0 (near) to 1 (far), and copy nothing, so they're cheap to call for every node.

```javascript
// each node has a paused one-second CSS animation
const animations = myEffect.nodes.map(node => node.getAnimations()[0]);

myEffect.addEventListener("redraw", () => {
    animations.forEach((animation, i) => {
        animation.currentTime = myEffect.valueFromIndex(i) * 1000;
    });
});
```

The same pattern drives a Lottie frame, a canvas, an SVG attribute or anything else that takes a number. Use [`beforeupdate`](events.md) instead to change the effect itself (its coordinates or keyframes) in step with other animation, so the change shows in the same frame.
