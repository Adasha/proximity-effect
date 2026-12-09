# Events

The instance is an `EventTarget`, so listen with `addEventListener()`:

```javascript
myEffect.addEventListener("ready", () => console.log("Ready"));
```

| Event | Dispatched when |
| --- | --- |
| `ready` | The instance has measured its nodes and started listening, once the document has loaded. Always dispatched asynchronously, so a listener added straight after the constructor hears it. |
| `beforeupdate` | A frame is about to be drawn, before it works out the nodes' distances. Changes made in a listener, such as `updateStyle()` or `setCoords()`, show in that frame, so code with its own animation (wind, say) can keep in step with the effect. It comes with every `redraw`, so an idle effect dispatches neither. A listener can't keep a resting effect running by itself: to draw again, change something or call `update()`. |
| `redraw` | A frame has been drawn. Since the loop stops when nothing is changing, an idle effect dispatches nothing. Calling `update()` yourself doesn't dispatch it, unless `autoUpdate` is off. |
| `reflow` | Measuring the nodes again found that at least one had moved (after a resize, a container scroll, a change of nodes, and so on). Dispatched before that frame is drawn. |
| `rest` | The nodes have settled: the loop drew a frame that changed nothing, and nothing is waiting to be drawn. Dispatched after that frame's `redraw`. A followed `target` is still checked every frame, but the effect rests while the target stays still. |
| `wake` | The loop is drawing again after `rest`, because something changed (the pointer, a setter, a resize). Dispatched before that frame's `beforeupdate`. If the change turns out to move nothing, `rest` follows in the same frame. `pause()` and `resume()` dispatch neither `wake` nor `rest`: see `paused`. With `autoUpdate` off, it's dispatched as soon as something changes, in a microtask (never from inside the setter or event that caused it), so a driver that stopped on `rest` knows to start calling `update()` again. A change made while paused wakes it on `resume()`. |

## Order across instances

With several instances, the loop runs one frame for all of them, in phases: first every instance's `reflow`, `wake` and `beforeupdate`, then every instance draws, then every instance's `redraw` and `rest`. Each instance's own events come in the order above. So a `beforeupdate` listener can change any instance before any of them draws, and a `redraw` listener sees every instance's values for this frame. An instance paused or destroyed by another's listener is left out of the rest of that frame, and one woken by a listener draws in the next frame.

## Event objects

Events are plain `Event` objects. They don't bubble (an instance has no parent), can't be cancelled and carry no details. Read what you need from the instance itself, as in this `redraw` listener:

```javascript
myEffect.addEventListener("redraw", () => {
    myEffect.nodes.forEach((node, i) => {
        node.dataset.near = myEffect.valueFromIndex(i) < 0.5;
    });
});
```
