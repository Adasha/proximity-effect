# Styles

- [Preset styles](#preset-styles)
- [Custom styles](#custom-styles), including [custom properties](#custom-properties)
- [Keyframes](#keyframes) and scatter
- [Style parameters](#style-parameters)
- [Style objects](#style-objects)

Styles are added with [`addStyle(property, keyframes, [params])`](methods.md#addstyleproperty-keyframes-params). `property` is a preset name or a custom style object, `keyframes` the near and far values, and `params` an optional object of style parameters:

```javascript
myEffect.addStyle("scale", [1.5, 1]);
myEffect.addStyle({ rule: "letterSpacing", unit: "px" }, [4, 0], { id: "spacing" });
```

## Preset styles

Each preset writes one function into the `transform` or `filter` property. Values outside a preset's range are clamped.

| Preset | CSS | Unit | Range | Default |
| --- | --- | --- | --- | --- |
| `translateX`, `translateY`, `translateZ` | `transform` | `px` | | 0 |
| `rotate`, `rotateX`, `rotateY`, `rotateZ` | `transform` | `deg` | | 0 |
| `scale`, `scaleX`, `scaleY`, `scaleZ` | `transform` | | | 1 |
| `skewX`, `skewY` | `transform` | `deg` | | 0 |
| `blur` | `filter` | `px` | 0 or more | 0 |
| `brightness`, `contrast`, `saturate` | `filter` | `%` | 0 or more | 100 |
| `grayscale`, `invert`, `sepia` | `filter` | `%` | 0 to 100 | 0 |
| `hueRotate` | `filter` | `deg` | | 0 |
| `opacity` | `filter` | `%` | 0 to 100 | 100 |

The `opacity` preset is the `filter: opacity()` function, from 0 to 100, not the CSS `opacity` property from 0 to 1. To animate the property itself, use a custom style: `{ rule: "opacity" }`.

Transforms and filters don't change the page's layout, so they're the cheapest properties to animate (see [Performance](performance.md)).

## Custom styles

Instead of a preset name, pass an object describing the CSS to write:

| Property | Type | Description |
| --- | --- | --- |
| `rule` | String | Required. The CSS property to write to, in camelCase (`"letterSpacing"`) or kebab-case (`"letter-spacing"`), or a custom property (`"--proximity"`). Both spellings of a regular property name the same property, so styles using either are combined and restored together. Custom property names are case-sensitive, as in CSS. |
| `func` | String | (optional) A CSS function to wrap the value in, such as `"perspective"`. Styles with a `func` and the same `rule` are combined, as the presets are. |
| `unit` | String | (optional) A CSS unit to add to the value, such as `"px"`, `"em"`, `"%"` or `"deg"`. |
| `min` and `max` | Number | (optional) Keyframe and scattered values are clamped to this range. |
| `default` | Number | (optional) The style's resting value. Stored as the Style's `defaultValue`, but not used by the effect yet. |

```javascript
myEffect.addStyle({ rule: "left", unit: "em" }, [10, 5]);
myEffect.addStyle({ rule: "transform", func: "perspective", unit: "px" }, [100, 50]);
myEffect.addStyle({ rule: "--proximity" }, [1, 0]);
```

Each frame writes exactly one number, plus the unit, to one CSS property. To keep it that way, custom styles are checked when added:

- `rule` must be a CSS property name. `cssText`, `CSSStyleDeclaration` methods and other members that aren't properties are rejected. A custom property name is `--` followed by ASCII letters, digits, `-` and `_`.
- `func` must be a plain CSS function name. Functions that load resources or read values from elsewhere (`url()`, `image-set()`, `attr()`, `var()` and similar) are rejected.
- `unit` must be a known CSS unit.

Only one numeric value per property is supported, so `rgb()` and other functions taking several values can't be used yet (planned for 4.3). Animating properties that change the layout, such as `width` or `fontSize`, works, but costs much more than transforms, since the page has to be laid out again on every frame.

### Custom properties

A style whose `rule` is a custom property writes a number (with its `unit` and `func`, if it has them) to that property on each node, and the page's CSS decides what it does. A unitless value from 0 to 1 is the most useful:

```javascript
myEffect.addStyle({ rule: "--proximity" }, [1, 0]);
```

```css
.node {
    /* colours, which a style can't animate by itself yet */
    background: color-mix(in oklch, orange calc(var(--proximity, 0) * 100%), navy);
    /* any calculation */
    scale: calc(1 + var(--proximity, 0) * 0.5);
    /* a paused animation, scrubbed by the value */
    animation: spin 1s linear paused both;
    animation-delay: calc(var(--proximity, 0) * -0.999s);
}
```

Since the effect writes only the one number, `attack` and `decay` ease everything that reads it together. The [Mix demo](../demos/mix.html) does all three.

The effect doesn't take custom properties off while it measures the nodes, since most pages use them for paint and taking them off would restyle everything that reads them. If your CSS uses one in layout (a `width` or `margin` worked out from it), the nodes are measured with it applied, so keep layout-changing uses off the animated nodes, or animate a regular property instead. `destroy()`, and dropping a node from `nodes`, give the property back the value it had when the instance was created, as for any other style.

## Keyframes

`keyframes` is an array of exactly two keyframes: the value nearest the tracked point, then the value furthest from it. Each is either a number, or an object:

| Property | Type | Description |
| --- | --- | --- |
| `value` | Number | Required. The style's value. |
| `scatter` | Number | (optional) Adds a random amount to each node's value, up to half this much either way, so the nodes don't all match. Must not be negative. |
| `scatterMethod` | String | (optional) How the scatter is distributed: `"uniform"` (the default) or `"normal"` (`"gaussian"` is accepted too), as for [`jitterMethod`](options.md#offsets-and-jitter). |

```javascript
myEffect.addStyle("translateX", [0, { value: 50, scatter: 15 }]);
myEffect.addStyle("rotateZ", [{ value: 0, scatter: 30 }, { value: 0, scatter: 90, scatterMethod: "normal" }]);
```

Each node's random scatter is picked once, when the style is added or the node is, and is kept when the keyframes change with [`updateStyle()`](methods.md#updatestylename-keyframes). It's kept as a share of the `scatter` amount rather than as a fixed value, so a node keeps its place in the spread if the amount changes later.

More than two keyframes, or a keyframe `distance`, throws a `RangeError` for now. Keyframes in between are planned for 4.3, and rejecting them until then means adding them won't change what existing code does.

## Style parameters

| Parameter | Type | Description |
| --- | --- | --- |
| `id` | String | A name for the style, which `hasStyle()`, `removeStyle()` and `updateStyle()` accept. |

Per-style `threshold`, `runoff`, `invert`, `attack` and `decay` are planned for 4.3, and throw a `RangeError` for now, for the same reason. Any other parameter is ignored.

## Style objects

The [`styles`](options.md#nodes-styles-and-state) property returns the styles that have been added, as read-only objects:

| Property | Description |
| --- | --- |
| `name` | The preset name, or a custom style's `func` (or `rule` if it has no `func`). |
| `rule`, `func`, `unit`, `min`, `max` | As described above. `undefined` if not set. |
| `defaultValue` | The style's `default`. |
| `near` and `far` | Copies of the keyframes, as `{value, distance, scatter, scatterMethod}`. `distance` is 0 for near and 1 for far. |
| `id` | The `id` from the style's params, if any. |
| `params` | A copy of the style's params. |
