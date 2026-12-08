# Getting started

- [Installation](#installation)
- [Setting up an effect](#setting-up-an-effect)
- [Controlling the effect](#controlling-the-effect)
- [TypeScript](#typescript)

## Installation

### npm and bundlers

Install from npm:

```sh
npm install proximity-effect
```

Then import it as an ES module:

```javascript
import ProximityEffect from "proximity-effect";
```

### Browser module

You can import the module straight from UNPKG without installing anything:

```html
<script type="module">
    import ProximityEffect from "https://unpkg.com/proximity-effect@4/dist/proximity-effect.mjs";
</script>
```

### Classic script

Embed the classic script build from UNPKG, which adds a global `ProximityEffect` class:

```html
<script src="https://unpkg.com/proximity-effect@4"></script>
```

`https://cdn.jsdelivr.net/npm/proximity-effect@4` works too. Or download [`proximity-effect.min.js`](https://unpkg.com/proximity-effect@4/dist/proximity-effect.min.js) and host it yourself.

The build files were renamed in 4.0. If you link to `dist/ProximityEffect.min.js` on GitHub, see the [changelog](../CHANGELOG.md#breaking-changes) for how to keep it working.

## Setting up an effect

```javascript
const myEffect = new ProximityEffect(elements, [params]);
myEffect.addStyle(property, keyframes, [params]);
```

This section covers the essentials. The [reference](README.md#reference) has every option, method and event in full.

### Elements

First, choose the elements to animate. This can be a single element, a NodeList, an HTMLCollection or an array of elements, for example:

```javascript
const elements = document.querySelectorAll(".foo");
```

You can set up the effect at any time, even before the page has finished loading. It measures the elements once the page has loaded.

### Parameters

Next, define the effect's parameters in an object. All of them are optional. These are the ones you'll use most:

| Parameter | Description |
| --- | --- |
| `threshold` | The distance from an element's centre within which its styles are at their near value, in pixels. Default is 0. |
| `runoff` | The distance beyond the threshold over which styles change from near to far, in pixels. 0 gives a hard edge. Default is 100. |
| `attack` and `decay` | How quickly styles change as the pointer approaches (`attack`) or moves away (`decay`), giving an effect of inertia. 1 is full speed, smaller values are slower. Default is 1. |
| `invert` | Swaps near and far. Default is `false`. |
| `jitter` | Moves each element's centre by a random amount, so the effect's edge looks less regular. Default is 0. |
| `target` | An element to track instead of the pointer. Default is `null` (the pointer). |

[Options and properties](options.md) lists them all, including direction, offsets, scaling, touch handling, frame rate, 3D perspective and reduced motion. For example:

```javascript
const params = {
    threshold: 40,
    runoff:   100,
    attack:     0.8,
    decay:      0.7,
    jitter:    35
};
```

### Create the instance

Then create the instance, giving it the elements and the parameters:

```javascript
const myEffect = new ProximityEffect(elements, params);
```

Every parameter except `primeDistances` is also a property, so it can be changed afterwards:

```javascript
myEffect.runoff = 250;
myEffect.invert = true;
```

### Add styles

Finally, add the styles to animate with `addStyle()`, giving the value nearest the pointer, then furthest from it:

```javascript
myEffect.addStyle("scale", [1.5, 1]);
myEffect.addStyle("blur",  [0,  10]);
```

The preset styles are the CSS transform and filter functions:

| Kind | Presets |
| --- | --- |
| Transforms | `translateX`, `translateY`, `translateZ`, `rotate`, `rotateX`, `rotateY`, `rotateZ`, `scale`, `scaleX`, `scaleY`, `scaleZ`, `skewX`, `skewY` |
| Filters | `blur`, `brightness`, `contrast`, `grayscale`, `hueRotate`, `invert`, `opacity`, `saturate`, `sepia` |

Translations and blur are in pixels, rotations and skews in degrees, scales have no unit, and the other filters are percentages. The `opacity` preset is the `filter: opacity()` function, from 0 to 100. [Preset styles](styles.md#preset-styles) lists each one's range.

To animate any other CSS property that takes one number, describe it with an object. `rule` is the CSS property, `func` an optional CSS function to wrap the value in, and `unit` an optional CSS unit:

```javascript
myEffect.addStyle({ rule: "letterSpacing", unit: "px" }, [4, 0]);
myEffect.addStyle({ rule: "transform", func: "perspective", unit: "px" }, [100, 50]);
```

`rule` can also be a CSS custom property. A unitless one from 0 to 1 lets your CSS do the rest, such as mixing colours, which a style can't animate by itself yet:

```javascript
myEffect.addStyle({ rule: "--proximity" }, [1, 0]);
```

```css
.tile { background: color-mix(in oklch, orange calc(var(--proximity, 0) * 100%), navy); }
```

A keyframe can also be an object with a `value` and a `scatter`, which gives each element a different random amount, up to half the scatter either way:

```javascript
myEffect.addStyle("translateX", [0, { value: 50, scatter: 15 }]);
```

[Styles](styles.md) covers custom styles, custom properties, keyframes and scatter in full.

## Controlling the effect

| Method | Description |
| --- | --- |
| `pause()` and `resume()` | Stop and restart the animation. |
| `destroy()` | Stops the effect for good, and gives the elements back their original values for the properties it set. |
| `setCoords(x, y)` and `clearCoords()` | Track a fixed point (relative to the viewport) instead of the pointer or target. |
| `clearTarget()` | Go back to tracking the pointer after setting `target`. |
| `hasStyle(name)` and `removeStyle(name)` | Find or remove styles by preset name, `func` or `id`. |
| `updateStyle(name, keyframes)` | Give matching styles new keyframes, keeping their place in the stack and each element's scatter. |
| `valueFrom(element)` and `valueFromIndex(index)` | An element's eased value from 0 (near) to 1 (far), the one its styles were drawn with, for driving anything else from the effect. |
| `update([time])` | Draw a frame now. With `autoUpdate: false`, call it from your own animation loop: see [Driving the effect from outside](integration.md#driving-the-effect-from-outside). |
| `setCenterPoints()` | Measure the elements again. Only needed if they move in a way the effect can't see, such as a CSS animation. |

[Methods](methods.md) has the details of each.

The effect also dispatches [events](events.md): `ready` once it has set up, `beforeupdate` and `redraw` around each frame it draws, `reflow` when it finds an element has moved, and `rest` and `wake` when the elements settle and start moving again (the `resting` property says which):

```javascript
myEffect.addEventListener("ready", () => console.log("Ready"));
```

Before you publish, read [Accessibility](accessibility.md): the effect keeps still for people who prefer reduced motion, but contrast, pausing and keyboard focus are up to you.

## TypeScript

The package includes type declarations, so importing the module is typed straight away. Along with the default export, `proximity-effect` exports these types:

| Type | Description |
| --- | --- |
| `ProximityEffectParams` | The constructor's `params`. |
| `ProximityEffectNodes` | What `nodes` accepts. |
| `PresetStyle` | The preset style names. |
| `CustomStyle` | A custom style object. |
| `Keyframe` and `Keyframes` | A keyframe, and the pair `addStyle()` takes. |
| `StyleParams` | The style parameters. |
| `Style` and `StyleKeyframe` | The objects in `styles`, and their keyframes. |
| `NodeData` and `NodeStyleValues` | Node data, and its `styles` entries. |
| `ProximityEffectEventMap` | The events, so `addEventListener()` is typed. |
| `Point`, `Direction`, `RandomMethod`, `ReducedMotion` | Smaller types used by the others. |

```typescript
import ProximityEffect, { type ProximityEffectParams } from "proximity-effect";
```

If you load the classic script and use the global `ProximityEffect` instead of importing it, add a reference to its declaration:

```typescript
/// <reference types="proximity-effect/global" />
```

This needs `"moduleResolution"` set to `"nodenext"` or `"bundler"` in your `tsconfig.json`.
