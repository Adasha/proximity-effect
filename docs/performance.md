# Performance

The animation loop only runs while something is changing, and stops while the tab is hidden, so an idle effect costs nothing. A few things help keep it smooth with lots of elements:

- **Animate transforms and filters where you can.** They're much cheaper than properties that change the layout, such as a custom `width`, `fontSize` or `letterSpacing`, which make the browser lay the page out again on every frame.
- **Hint the browser.** For many elements, `will-change: transform` (or `filter`) in your CSS can help the browser further, and `contain: layout` can stop changes inside an element affecting the rest of the page. Neither is applied automatically, since they cost memory for every element.
- **Split effects between instances freely.** Instances on a page share one animation frame and lay the page out once between them, so several instances cost about what one with all their elements would. See [Several instances](integration.md#several-instances).
- **Leave measuring to the effect.** It measures the elements again after scrolling, resizing, or anything changing their size. `setCenterPoints()` is only needed for movement it can't see, such as a CSS animation of the elements' positions.

`npm run bench` times the animation with 1,000 and 5,000 elements in headless Chrome (see [CONTRIBUTING.md](../CONTRIBUTING.md#setting-up)).
