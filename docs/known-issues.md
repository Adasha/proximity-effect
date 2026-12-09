# Known issues

- Only CSS properties that take a single number can be animated, so colours and other multi-value properties can't be used yet (planned for 4.3). Until then, animate a custom property such as `--proximity` and mix colours from it in CSS (see [Custom properties](styles.md#custom-properties)).
- A `filter` on an element makes it the containing block for any `position: fixed` element inside it, so animating `filter` on an element (such as a wrapper) that contains a fixed node moves that node. The node is first measured before the filter is written, so its centre is out until the next scroll or resize. Give the element a filter in your CSS from the start, such as `filter: blur(0)`, so the node is already in its place when it's measured, or call `setCenterPoints()` after the first frame.
- When a custom property style resizes a node (because the page lays out with it), a size change that other code makes to the same node in the same frame isn't noticed until the next scroll, resize or `setCenterPoints()`. Call `setCenterPoints()` after changing it.
- Two instances on the same elements overwrite each other's styles, and the second logs a warning. Give each instance its own elements, for example by wrapping the nodes for one of them (see [Several instances](integration.md#several-instances)). Stacking instances on the same elements is to be looked at after 4.3.
- Tiles that sit edge to edge and turn in 3D (`rotateX`, `rotateY`) can show faint lines between them. The browser softens each tile's edges separately, so where two meet the background shows through. It happens when the edges fall between device pixels, at sizes that don't come out whole under fractional display scaling (such as 125%) or with tiles sized from the page. It's a browser drawing quirk, not something the effect can change, but it's easy to hide in your CSS: make each tile's faces 1px bigger on every side, so neighbours overlap, and move any background image back 1px to keep it in line:

  ```css
  .tile > div { position: absolute; inset: -1px; backface-visibility: hidden; }
  ```

  The [Flip](../demos/flip.html) and [Playground](../demos/playground.html) demos do this.

