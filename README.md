# ProximityEffect.js

v4.1.0

Bulk modify CSS properties on elements based on mouse pointer or other arbitrary element proximity. Very customisable, definitely overdeveloped. A fun pet project originally from the Flash days, remade in JS for practice.

Give it a set of elements and some styles, and each element moves between a "near" and a "far" value of each style as the pointer (or a touch, a pen, or another element) gets closer. Transforms and filters come built in, and you can animate any other CSS property that takes a single number. No dependencies, and about 25KB minified (8.5KB gzipped).

[View live demos](http://lab.adasha.com/components/proximity-effect), or open the ones in [`demos/`](demos/).

## Installation

Install from npm and import it as an ES module:

```sh
npm install proximity-effect
```

```javascript
import ProximityEffect from "proximity-effect";
```

Or load it from a CDN without installing anything:

```html
<!-- as a module -->
<script type="module">
    import ProximityEffect from "https://unpkg.com/proximity-effect@4/dist/proximity-effect.mjs";
</script>

<!-- or as a classic script, which adds a global ProximityEffect class -->
<script src="https://unpkg.com/proximity-effect@4"></script>
```

Type declarations are included. See [Getting started](docs/getting-started.md#installation) for self-hosting, TypeScript with the global build, and the build files renamed in 4.0.

## Quick start

Save this as an HTML file and open it in a browser:

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>ProximityEffect quick start</title>
<style>
    #dots { display: flex; flex-wrap: wrap; gap: 10px; max-width: 600px; margin: 50px auto; }
    #dots div { width: 50px; height: 50px; border-radius: 50%; background: #333; }
</style>
</head>
<body>
<div id="dots"></div>

<script type="module">
    import ProximityEffect from "https://unpkg.com/proximity-effect@4/dist/proximity-effect.mjs";

    const dots = document.getElementById("dots");
    for (let i = 0; i < 60; i++) {
        dots.append(document.createElement("div"));
    }

    const effect = new ProximityEffect(dots.children, { threshold: 20, runoff: 150, decay: 0.1 });
    effect.addStyle("scale", [1.5, 1]);
    effect.addStyle("brightness", [300, 100]);
</script>
</body>
</html>
```

Move the pointer over the dots, and the nearest ones grow and light up, then fade slowly as it moves away.

## Documentation

The full documentation is in [`docs/`](docs/README.md):

- [Getting started](docs/getting-started.md): installing, then setting up an effect step by step.
- [How it works](docs/how-it-works.md): how distance becomes a style value, and when the effect draws.
- Reference: [options and properties](docs/options.md), [styles](docs/styles.md), [methods](docs/methods.md), [events](docs/events.md) and [errors](docs/errors.md).
- [Working with other code](docs/integration.md): several instances, driving the effect from your own loop, and reading its values.
- [Accessibility](docs/accessibility.md), [performance](docs/performance.md) and [known issues](docs/known-issues.md).

Upgrading from 2.x? Version 4 has some breaking changes: see the [changelog](CHANGELOG.md#upgrading-from-2x).

## Browser support

Any browser that supports ES2022: Chrome and Edge 93+, Firefox 92+, Safari 15.4+.

## Contributing

Bug reports, fixes, demos and documentation improvements are all welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for how to set up, test and make a change, the [roadmap](docs/roadmap.md) for what's planned, and the [changelog](CHANGELOG.md) for what's changed in each version.

## Licence

Released under the [Mozilla Public License 2.0](LICENSE). You can use it in any project, under any licence. If you change ProximityEffect's own files and share the result, those files must stay under the MPL 2.0 and their source must be available. Copyright and credit notices must be left intact.

## AI usage disclosure

This project has used AI since v4.0 to assist with fixes, hardening, performance, accessibility and documentation. All AI contributions are reviewed by a human.
