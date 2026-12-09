# 4.2 plan

**Done:** released as 4.2.0 on 2026-12-09 (#39 to #70). Stages 1 (#39), 2 (#40), 3 (#43), 4 (#45), 5 (#48), 6 (#50), 7 (#55), 8 (#59) and 9 (#61) were built first, with fixes from a review of the branch in #62. Stage 10, the release, merged master in (#67), cut the README down to an introduction with the full docs split by topic in `docs/` (#68), and bumped the version and added the Driven demo (#70). Stage 7 was cut down to a warning on 2026-11-29, with stacking instances on one node to be discussed after 4.3. Stage 8 was measured and planned on 2026-11-29, and built the same day. 4.2 is about **fixing known issues and letting other code work with the effect**. New effects (colours, `steps`, per-style params and the other ideas below) move to 4.3. No breaking changes. This is kept as a record of how it was planned, so line links point at the code as it was then.

As with 4.1, each stage is its own PR into a `release/4.2` branch, with its own tests, types and doc changes.

| Stage | Item | Kind | Depends on | Size |
| --- | --- | --- | --- | --- |
| 1 | `destroy()` and dropped nodes give back only what the instance wrote | Fix | none | S |
| 2 | `resting` getter, `wake`/`rest` and `beforeupdate` events | API | none | S |
| 3 | Read a node's eased value cheaply | API | none | S |
| 4 | CSS custom property output (`--name`) | Fix + API | none | S |
| 5 | Drive the effect from outside: `autoUpdate: false` and `update(time)` | API | 2 | M |
| 6 | Easing that doesn't depend on frame rate (opt-in), and deprecate `FPS` | API | 5 | S |
| 7 | Warn when several instances share an element | Fix | none | S |
| 8 | One shared frame for every instance on a page | Fix (perf) | 2, 5 | M |
| 9 | Look again at the two layout known issues | Fix | none | S each |
| 10 | Release: docs, types, demos, changelog | | 1–9 | S |

Stages 1 to 4 are small and independent, so they can go in any order or side by side. Stage 8 was a stretch that could slip to 4.3, but measuring showed it was worth doing in 4.2, and it's done.

## Stage 1: give back only what was written

**Known issue:** `destroy()` puts back each node's whole original `cssText`, so inline styles the page's own code set since then are lost ([README.md:340](https://github.com/Adasha/proximity-effect/blob/ba82aaf7c162d3161e31cc558b7e74e9848883cd/README.md#L340)). Dropping nodes from `nodes` does the same ([#restoreInlineStyle()](../../src/ProximityEffect.js#L2196)).

**Change:** put back, property by property, only the properties the instance has written (its style groups' rules, plus `z-index`, `touch-action`, and `perspective-origin` on the parent), using the per-rule originals that [#originalValue()](../../src/ProximityEffect.js#L2183) already keeps. Remove the `style` attribute only if the node had none *and* it's empty afterwards. A property the page and the instance both write (such as `transform`) still goes back to its original: document that.

**Why first:** stacking instances on one node needs `destroy()` to give back one instance's part and leave the others' alone. Stacking has since moved to after 4.3 ([Stacking instances on one node](#stacking-instances-on-one-node-the-full-design)), and this stands on its own as a fix.

**Tests:** an inline style set after construction survives `destroy()` and being dropped from `nodes`; a node with no `style` attribute is left with none; a property the instance wrote goes back to its original.

## Stage 2: rest state and a pre-frame hook

From the Dandelion gaps ([section 3](#3-hooks-for-outside-code) below):

- `resting`, a read-only getter. (Not from the old private `#resting()`, which was the reduced-motion `"rest"` check and is now `#reducedToRest()`. The loop tracks its own settled state.)
- `wake` when the loop starts after resting, and `rest` when it settles and stops. Not dispatched by `pause()` and `resume()`, which already have `paused`.
- `beforeupdate`, dispatched at the start of each loop frame, before anything is read, so outside code (such as Dandelion's wind) can call `updateStyle()` or `setCoords()` and have it drawn that frame. A listener can't keep a resting effect awake: it can call `update()` or change something that wakes it.

**Tests:** event order over wake, frames and rest; no `rest` straight after `wake` when something keeps changing; `resting` matches the events.

## Stage 3: a node's eased value

`distanceFrom()` returns the value *before* easing ([API.md:243](https://github.com/Adasha/proximity-effect/blob/ba82aaf7c162d3161e31cc558b7e74e9848883cd/docs/API.md#L243)), so code built on it ignores `attack` and `decay`, and `getNodeIndexData(i, "lastDelta")` copies on every call.

- `valueFrom(node)` and `valueFromIndex(index)`: the eased value the styles were drawn with, with `invert` applied, no copying. `undefined` before the first frame, even with `primeDistances`.
- Keep `distanceFrom()` as it is, and say plainly in API.md which one to use for what.
- Both read through one private `#easedValue()`, so a per-style form (`valueFrom(node, { style: id })`) fits there when 4.3's per-style params arrive, and so can the stepped value once `steps` exists.

## Stage 4: CSS custom property output

**Known issue:** custom properties (`--foo`) can't be animated ([README.md:339](https://github.com/Adasha/proximity-effect/blob/ba82aaf7c162d3161e31cc558b7e74e9848883cd/README.md#L339)). Let a custom style's `rule` be `--name`: accept it in `CSS_PROPERTY` ([StyleClass.mjs:18](../../src/StyleClass.mjs#L18)), and write it with `style.setProperty()` in [#writeStyles()](../../src/ProximityEffect.js#L2477), since `style[rule] = value` doesn't work for custom properties. Keep 4.0's validation: the name must be a valid custom property name, and the value is still a number plus a known unit.

This is the main integration hook for CSS: a unitless `--proximity` from 0 to 1 lets a page do the rest with `calc()`, scrub a paused `@keyframes` (see [Frame-driven animation](#frame-driven-animation-what-it-needs)), and do **colours** with `color-mix(in oklch, red calc(var(--proximity) * 100%), blue)`. That workaround is why multi-value properties can wait for 4.3. Add a demo for it.

Custom properties don't take part in measuring (they're paint-only unless the page uses them in layout, which is the page's business: documented in API.md), and `destroy()` gives back their original values (stage 1). They count as resizing, so the `ResizeObserver` ignores size changes they make, as for `width`. The cost is that a page scroll remeasures every node, not only the fixed and sticky ones, when there are any of those.

## Stage 5: driving it from outside

**What it's for.** Each instance runs its own `requestAnimationFrame` loop. Pages that already have a loop (a GSAP ticker, a game loop, a scheduler that keeps several things in step) want to say "draw now" themselves, so the effect's frames line up with everything else and nothing runs twice. `autoUpdate: false` (constructor param and setter) stops the instance running its own loop, and `update(time)` draws a frame for it.

**How a frame works today.** The loop only runs while something is changing, and stops with `rest` when a frame changes nothing. Each loop frame ([#frame()](../../src/ProximityEffect.js#L1637)) does more than draw:

1. checks the `FPS` limit, and skips the frame if it's too soon;
2. remeasures nodes if a resize or scroll asked for it (and may dispatch `reflow`);
3. skips drawing if the only reason for the frame was a `target` that hasn't moved;
4. dispatches `wake` (if it was resting), then `beforeupdate`;
5. draws;
6. dispatches `redraw`, then `rest` if nothing changed.

The public `update()` is only step 5: no measuring, no events, no change to `resting`. Its documented use is drawing while paused.

**Where the first draft didn't hold.**

- **"Easing needs the time step." It doesn't, today.** `attack` and `decay` move a node a fixed fraction of the way *per drawn frame* ([update()](../../src/ProximityEffect.js#L2529)). The rAF timestamp is only used for `FPS`. So with `FPS` doing nothing in driven mode (proposed below), `time` would do nothing at all, until stage 6 gives it a real job.
- **`update()` would mean two things.** A driven frame has to do steps 1 to 6, or a driven instance never remeasures after a resize and never dispatches `rest`. Today's `update()` only draws.
- **`wake` can't tell the driver it has work to do as things stand.** It's dispatched *inside* a frame (step 4). A driver that stops calling `update()` on `rest` never runs another frame, so it never hears `wake`.
- **`pause()` wasn't worked out.** "Call `update()` while paused" is the documented way to draw a paused effect. A driver calling it every frame would either keep a paused effect animating or, if paused instances ignored it, break that documented use.
- **A driver that sleeps on `rest` misses a moving `target`.** The instance rests while it follows a still `target`, because it keeps checking it every frame itself. Nothing reports a target moving, so a sleeping driver misses it.

**Decided:**

- With `autoUpdate` off, `update(time)` runs the whole frame (steps 1 to 6), so listeners don't care who drives it. With it on, `update()` keeps today's behaviour. `time` defaults to `performance.now()`.
- `FPS` does nothing while `autoUpdate` is off: the driver sets the rate. The `FPS` check stays in `#frame()` only, and nothing new depends on it, since stage 6 deprecates it.
- With `autoUpdate` off, a resting instance dispatches `wake` as soon as something changes (pointer, setter, resize), deferred to a microtask so it never fires from inside a setter, so the driver can sleep on `rest` and start again on `wake`.
- While paused, `update()` draws once with no events, in both modes, as it does today.
- Document: with a `target`, keep calling `update()`. Turning `autoUpdate` on restarts the loop if the effect isn't resting, and turning it off cancels the pending frame. `update(time)` before `ready` does nothing. The driver decides what happens while the tab is hidden.
- Added while building it: a driven `update()` while the effect rests with nothing new draws nothing and dispatches nothing, so a driver can call it every frame. Without this, each idle call dispatched a `wake`/`rest` pair and rewrote every node.

**Groundwork for stage 6** (no change in behaviour):

- **A real time step.** `#frame()` and a driven `update(time)` work out `dt`, the ms since the last drawn frame *of the same awake run*. The frame that wakes the loop counts as one nominal frame (1000/60 ms), since the gap since the last rest can be seconds. `dt` is capped (about 100 ms), so a hitch or a returning tab doesn't jump. A plain `update()` with no clock also counts as one nominal frame. Today's `#lastFrameTime` is kept across rests and is only for `FPS`, so it can't be reused as it is.
- **One easing step.** Move the easing into a private `#ease()`. As built, `dt` goes into the per-frame rate table (`#rates(dt)`, below) rather than into `#ease()`, so stage 6's `**` runs once a frame, not once a node, and stage 6 changes only `#rates()`. It has the same shape as the "pluggable step function `(last, target, dt) => next`" and spring ideas below, and 4.3's per-style channels would call it too.
- **Rates worked out once per frame,** not per node: a small per-frame table for the attack and decay factors, ready for stage 6's powers.
- **Tests that pin today's easing:** drive the loop with fake rAF timestamps at 60 Hz and 120 Hz and record the eased values, so the groundwork provably changes nothing, and stage 6 has a 120 Hz case to check against.
- **Docs:** one line in API.md saying `attack` and `decay` apply per drawn frame, so they depend on the screen's refresh rate and `FPS`. That's true and undocumented now, and it makes stage 6 easier to explain.

## Stage 6: easing that doesn't depend on frame rate

**The problem.** A node moves `rate` of the remaining way each drawn frame (`d = last + (target - last) * rate`). On a 120 Hz screen that's twice as many steps a second as on 60 Hz, so the same effect eases about twice as fast. On 144 Hz it's faster still, and `FPS: 30` halves it.

**The fix.** Read `rate` as "the fraction per frame at 60 Hz", and scale it by the time that has passed:

```js
const keep = (1 - rate) ** (dt / (1000/60));   // dt from stage 5
d = target + (last - target) * keep;
```

- At 60 Hz, `dt / (1000/60)` is 1, so it's the same as today.
- At 120 Hz, `decay: 0.1` keeps `0.9 ** 0.5 ≈ 0.949` a frame instead of `0.9`, so after a second the node is where it would be at 60 Hz.
- `rate: 1` gives `keep = 0` (straight to the target), and `rate: 0` gives `keep = 1` (no movement), as now.
- `tolerance` snapping, reduced motion (no easing) and the `invert` symmetry (inverted easing is `1 -` uninverted easing) all hold, since the formula has the same shape.
- Cost: `keep` depends only on `dt` and the rate, so it's two `**` per frame (attack and decay), not one per node.
- `FPS` then changes how smooth an effect looks, not how fast it eases.

**Opt-in for 4.x.** It changes what existing effects look like on anything but a 60 Hz screen, and with `FPS` set: effects tuned on 120 Hz screens slow down, and `FPS`-limited ones speed up. So it's a new param, default off, with the default flipping in 5.0. Named `easeBy: "frame" | "time"`, default `"frame"`. Not plain `easing`, which the falloff curve idea below would want for CSS easing strings.

**Deprecate `FPS`.** Time-based easing makes it redundant:

- **Evening out refresh rates.** It only caps the rate, so it never did this well: on a 144 Hz screen `FPS: 60` draws every third frame, 48 fps, and easing still runs at a different speed. The new param does this job properly.
- **Cutting cost, matching other page elements, or a deliberately choppy look.** Real, but niche, and `autoUpdate: false` with the page's own driver covers all three, better: the driver knows the page's real clock, whereas `FPS` guesses from rAF timestamps.
- **What it costs to keep.** A 1 ms tolerance hack in the loop, a `#lastFrameTime` that can't double as the easing `dt`, a question in every scheduling design (stage 5, stage 8), and easing speed that depends on the cap. No demo uses it.

It can't go before 5.0 (no breaking changes in 4.x), and it can't be deprecated before this stage ships, since until then it's the only built-in way to rein in fast easing on high-refresh screens. So, in this stage: mark `FPS` deprecated in API.md, the README and the `.d.ts` (`@deprecated`), pointing to the new param for even easing across screens and to `autoUpdate: false` for capping or syncing the frame rate. It keeps working, with no console warning. If this stage slips to 4.3, the deprecation goes with it.

**Added while building it:**

- A driver calling `update(t)` twice with the same `t` gave a 0 ms step, so nothing moved and the effect dispatched `rest` before it arrived. Easing by time treats a step as at least 1 ms.
- The frame that wakes the effect from rest counts as one 60 Hz frame at any refresh rate (stage 5's design), so at 120 Hz it's about 8 ms ahead once per wake. Left as it is.

**Tests:** the 60 Hz and 120 Hz cases from stage 5 match over the same time with the param on and still differ with it off; a long gap after `rest` doesn't jump; a capped hitch doesn't jump; `primeDistances` and reduced motion are unaffected.

**Size:** about 20 lines plus tests and docs, once stage 5's groundwork is in. If it slips, it moves to 4.3 without blocking anything.

## Stage 7: warn when instances share an element

**Decided 2026-11-29:** 4.2 takes the fallback. The full fix (combining writes, shared originals, counted claims) is M–L, and most of the reason for it goes away with 4.3's per-style params, which let one instance give the styles on a set of nodes different params. So 4.2 spots the clash and points to the workaround, and the full design ([Stacking instances on one node](#stacking-instances-on-one-node-the-full-design)) is to be discussed once 4.3 lands, when the cases left (mainly different `target`s) are clearer.

**What counts as sharing.** Any element two instances both write to:

- a node in both instances' `nodes` (this covers `touchDrag: true`, which writes on the nodes)
- an element passed as `touchDrag`
- the parent that `perspectiveOrigin` writes on.

**Change:**

- A module-level `WeakMap` from element to the set of instances using it. An instance adds itself when it takes an element on (the constructor and the `nodes` setter, setting `touchDrag` to an element, turning `perspectiveOrigin` on) and removes itself when it lets go (a node dropped from `nodes`, `touchDrag` or `perspectiveOrigin` turned off or changed, `destroy()`).
- When an instance takes on an element another instance already uses, it calls `console.warn` once per instance, not per element, so a shared list of 100 nodes warns once. The message names the clash and the workaround: instances on the same element overwrite each other's styles, so give each its own element, such as a wrapper.
- Nothing else changes. Instances sharing an element still clash as they do today.
- Cost with one instance: a `WeakMap` lookup per element when it's taken on, and nothing per frame.

**Document:**

- A known issue in the README, with the wrapper workaround (as Dandelion does): instances sharing an element overwrite each other's `transform`, `filter` and other properties, measure the element with the other's output on it, and on `destroy()` can put back the other's output, or take away a `touch-action` or `perspective-origin` the other still needs.
- The same in API.md, in a "Several instances" subsection under the constructor (it's about more than `destroy()`).
- The warning is best effort: two copies of the module on one page (the ESM and global builds both loaded, or a bundler that duplicates the package) don't see each other's instances.
- README roadmap: drop "several instances on the same element" from the 4.2 fixes, and list stacking as to be discussed after 4.3.

**Added while building it:**

- The roles are kept apart, so an element only clashes with another instance's use of it in the same role. Otherwise the wrapper workaround itself would warn: one instance's node (the wrapper) is the other's `perspectiveOrigin` parent.
- A constructor that throws after taking on its nodes (a bad `touchDrag` or `perspectiveOrigin`) left them recorded, so the next valid instance on them warned. It now destroys itself before rethrowing.

**Tests:**

- Two instances sharing nodes warn once, whether the sharing comes from the constructor or the `nodes` setter.
- A shared `touchDrag` element and a shared `perspectiveOrigin` parent warn.
- One instance, or instances on separate elements, don't warn.
- Letting go clears the record: after `destroy()`, or after dropping the nodes, a new instance on the same elements doesn't warn.
- A page with one instance writes exactly what it does today.

**Size:** S.

## Stage 8: one frame for every instance

**Measured first (2026-11-29).** `npm run bench` has a multi-instance case now: `--instances 1,5,20` splits the nodes between that many instances, and `--target` has them follow a moving element instead of the pointer. To see what a shared frame would gain before building one, a throwaway harness drove every instance from one rAF callback in two ways: as today, and with the reads done once up front (the page scroll read once and handed to every instance, the target read once and passed in with `setCoords()`). Script time per frame, median, headless Chrome, all nodes following a moving target:

| Styles | Nodes | Instances | Today | Reads first | Layouts per frame, today → reads first |
| --- | --- | --- | --- | --- | --- |
| paint only (`scale`, `rotate`, `blur`, `opacity`) | 1000 | 1 | 1.6 ms | 1.6 ms | 0 → 0 |
| | 1000 | 5 | 3.1 ms | 1.5 ms | 0 → 0 |
| | 1000 | 20 | 4.7 ms | 1.7 ms | 0 → 0 |
| | 5000 | 20 | 4.1 ms | 1.3 ms | 0 → 0 |
| plus `width` | 1000 | 5 | 4.8 ms | 1.5 ms | 4 → 1 |
| | 1000 | 20 | 11.7 ms | 1.5 ms | 14 → 1 |
| | 5000 | 20 | 16.5 ms | 1.4 ms | 4 → 1 |

What it shows:

- **The gain is real, so it stays in 4.2.** With reads first, any number of instances costs what one does. With a style that changes layout, 20 instances spend a whole frame's budget today.
- **It isn't only the target.** The plan said the forced layout came from `getBoundingClientRect()` on the target. Reading `window.scrollX`/`scrollY` ([#followScroll()](../../src/ProximityEffect.js#L2209), [#heldPoint()](../../src/ProximityEffect.js#L2618)) forces it too, so instances following the pointer pay the same as ones following a target.
- **With paint-only styles it's style recalcs, not layouts.** Chrome lays out once either way, but recalculates style once per instance per frame (15 a frame with 20 instances). The cost is smaller, but there's still about 3 ms to win.
- **Shared listeners, `ResizeObserver` and `matchMedia` gain nothing per frame.** Every instance still has to handle each event, and they only cost at setup. So they move to 4.3 (see [section 2](#2-a-shared-scheduler-for-all-instances-on-a-page)), and stage 8 is about the frame only. Size goes from M–L to M.

**How a frame works today** (stage 5's list): each instance's own rAF callback runs `#frame()`, then `#runFrame()`. That checks `FPS`, remeasures if asked, reads the point to see whether the frame is idle, dispatches `wake` and `beforeupdate`, then [#draw()](../../src/ProximityEffect.js#L2813) reads the scroll and the point again and writes the styles, then `redraw` and `rest`. Instance B's reads come after instance A's writes, so every instance after the first forces a style recalc (and a layout, if a style changes layout).

**Change:**

- **One rAF for the module.** A module-level set of instances due a frame, in the order they asked for one, and one pending `requestAnimationFrame`. `#schedule()` adds the instance and asks for the frame if none is pending. `#stop()` takes it out and cancels the frame once the set is empty. The callback takes the set and clears it, so anything that asks for a frame while it runs goes into the next one.
- **The frame runs in phases across every due instance**, each phase for all of them before the next:
  1. **Begin:** the `FPS` check. An instance whose frame isn't due yet is skipped and asks for the next frame, as now. Then remeasure if asked, and dispatch `reflow`.
  2. **Read:** the page scroll once, and each instance's point, with a target's rect read once per element per phase. Then the idle check.
  3. **Before:** `wake` and `beforeupdate` for each instance that isn't idle.
  4. **Read again**, for the instances that will draw, since `beforeupdate` listeners can change `target`, coords or the page. Done for all of them before any writes, so a listener that writes to the page costs one layout, not one per instance.
  5. **Write:** `#draw()` for each, with the scroll and point from phase 4 passed in instead of read.
  6. **After:** `redraw` and `rest` for each, and ask for the next frame if still awake.
- **Measuring in phase 1 stays per instance** (write, read, write back). Each measuring instance forces a layout, but only on frames after a resize or scroll, or a page scroll with fixed or sticky nodes. Doing it in three passes across instances is the same split again; it waits until the bench says it's worth it. (Measuring a shared node once for all its owners is still part of the stacking design, after 4.3.)
- **One code path.** The phases are private methods, run by a private static method that takes a list of instances. The shared loop passes the set, and a driven `update(time)` passes `[this]`. The autoUpdate-on `update()` (draw only) reads the scroll and point itself, as now.
- **Instances stay independent:**
  - An instance paused, destroyed, or with `autoUpdate` turned off by another instance's listener during the frame is skipped in the phases left. One that asks for a frame during it gets the next frame.
  - Each instance's step in each phase is wrapped, so an exception in one instance is reported with `reportError()` (or rethrown in a microtask where that's missing) and the others still draw. Listener exceptions don't need this, since `dispatchEvent` reports them already.
  - A hidden tab: rAF doesn't fire, as now. Each instance still runs its own `#visibilityChange()`.
- **Driven instances** (`autoUpdate: false`) never join the shared set. Turning `autoUpdate` off takes the instance out, and turning it on adds it if it isn't resting.
- **Two copies of the module on one page** (the ESM and global builds, or a bundler duplicating the package) each have their own loop. Both work; they just don't batch with each other, as with stage 7's warning.
- **Cost with one instance:** the same reads and writes as today, plus a `Set` add and a short loop per frame.

**What changes for listeners.** Per instance, the events come in the same order as now. Across instances, they used to run instance by instance (A's `wake`, `beforeupdate`, `redraw`, then B's). Now every instance's `beforeupdate` comes before any instance draws, and every `redraw` after they all have. So a `redraw` listener on A that reads B's `valueFrom()` sees B's value for this frame, not the last one. That's better, but it's a change, so it goes in the changelog. Nothing in the API changes.

**Open:**

- **Driving several instances with one call.** A driver with several instances calls `update(time)` on each, which still interleaves reads and writes. A static `ProximityEffect.update(time)` that runs every driven instance as one phased frame would be little more than the shared loop's own call. But it's new API, and it has to decide which instances it covers when a page has two drivers. Suggest 4.3, noting that the code is ready for it.

**Document:**

- API.md, [Several instances](../integration.md#several-instances): instances on a page share one animation frame, read the page before any of them writes, and cost about what one instance with all the nodes would.
- API.md, [Events](../events.md): the order across instances (every `beforeupdate`, then the draws, then every `redraw` and `rest`).
- API.md, [Driving the effect from outside](../integration.md#driving-the-effect-from-outside): driven instances aren't part of the shared frame, so calling `update(time)` on several of them costs a forced style recalc (or layout) each.
- Changelog: the perf fix and the event order across instances.

**Added while building it:**

- The bench timed each instance from its `beforeupdate` to its `redraw` and added them up. With phases, each of those spans covers every instance's draw, so N instances counted about N² draws. It now times the library's rAF callbacks, which is fair to both versions and also counts the reads made before `beforeupdate`. Measured that way (1000 nodes, 20 instances, moving target): 4.0 → 1.5 ms with paint-only styles, 11.8 → 1.5 ms with `width`. One instance is unchanged.
- A driven `update(time)` still throws its exceptions to the caller rather than reporting them, since there's no other instance to protect.
- An instance taken out of a frame it had begun (paused, destroyed or switched driver by another's listener) asks for a frame again, so the change that woke it isn't lost: it draws on `resume()`, in the shared loop's next frame, or tells its new driver with `wake`.

**Tests** (jsdom, with the stubbed `requestAnimationFrame` the suites already use):

- Several awake instances ask for one rAF per frame, and it's cancelled once they all rest.
- Reads come before writes: stub the target's `getBoundingClientRect()` and the scroll getters to fail if any node's inline style has changed since the frame began.
- Two instances on one target read its rect once per read phase.
- Across instances, every `beforeupdate` comes before any `redraw`. Per instance, the event order is the same as now (the existing suites).
- An instance paused or destroyed by another's `beforeupdate` listener doesn't draw. One woken by another's `redraw` listener draws in the next frame.
- One instance with `FPS: 30` doesn't slow another one down.
- A driven instance is never in the shared frame. Switching `autoUpdate` either way mid-run moves it out or in.
- An exception in one instance's draw is reported, and the other instances still draw.
- With one instance the existing suites pass unchanged, and `npm run bench` (1 instance, against `--baseline`) stays within noise.

**Size:** M.

## Stage 9: the two layout known issues

Both were looked at in headless Chrome on 2026-11-29. The size change is fixed, apart from custom properties. The filter one stays listed, with clearer wording and a workaround.

**Size change made elsewhere in the same frame** ([known issues](../known-issues.md)).

- **Why it's missed.** The effect marks each node it resizes (`#ownResizes`), and [#resized()](../../src/ProximityEffect.js) skips reports for marked nodes, since `#measure` takes the effect's styles off first. The `ResizeObserver` gives one entry per element per frame, so when other code resizes the same node in that frame, its change is skipped with the effect's. In the test page, other code widening node 0 in the effect's `redraw` left node 1's stored centre at 136 while it sat at 192, until the next trigger. The same change one frame later was caught.
- **Fixed, at a cost that's fine.** The effect's own resizes now count too, and the remeasure still waits until the nodes settle, so a size-changing effect is measured once each time it goes still. That's about 15 ms for 1000 nodes animating `width`, taking that frame from about 17 ms to 33 ms. It's the first frame with nothing left to draw, so only other animation on the page could show it, and pages where the effect's resizing changes the page's size already paid for it.
- **Except custom properties.** They're left on while measuring, so if the page lays out with one, counting its resizes could measure, move and ease again in a loop. Nodes a custom property resized are still skipped for that frame (`#customResizes`), so the same-frame case stays listed for them, with the workaround: call `setCenterPoints()` after changing a node's size.
- **Found on the way, and fixed.** The nodes were observed by content box, so other code changing a node's padding or border, which moves the nodes after it, was never noticed, in any frame. They're observed by border box now (`observe(node, { box: "border-box" })`), which catches it, and costs nothing more. The page (`document.documentElement`) is still observed by content box.

**`position: fixed` inside a filtered node** ([known issues](../known-issues.md)).

- **What really happens.** It isn't measuring slightly out of place. Any `filter` other than `none` makes the element the containing block for `position: fixed` elements inside it, so the fixed node is drawn somewhere else (300 px away in the test page). The first measure comes before the filter is written, so the centre is the old place. The next remeasure (any scroll, since a fixed node is remeasured on scroll) finds the new one, and from then on it's right.
- **Taking `filter` off while measuring** would make the two measures agree, but on the place where the node isn't drawn, so the pointer would have to be away from it. And with only paint styles, `#measure` writes nothing today, so it would add a layout on every measuring frame. It only helps when the same instance writes the filter, too: when a wrapper's instance writes it (the usual case), this instance can't see the change.
- **So, docs only.** The known issue says what happens, with the workaround: give the element a filter in CSS from the start (`filter: blur(0)`), so the fixed node is in its place when first measured, or call `setCenterPoints()` after the first frame.

**Tests** (jsdom, with the stubbed `ResizeObserver`): the nodes are observed by border box; a `width` effect is measured once when it settles, not while it eases; other code resizing a node in the same frame as the effect is noticed; custom properties still skip their own.

## Moved to 4.3

- Multi-value CSS properties such as colours (#13). Stage 4 covers colours through CSS until then.
- `steps` (posterise), and per-style parameters (#14). The design notes below stay for 4.3. Stage 3 is designed with them in mind.
- Reading a missing keyframe from the element's own style (#12).
- If stage 6 slips: time-based easing and the `FPS` deprecation, together.
- Shared listeners, `ResizeObserver` and `matchMedia` for several instances (stage 8 measured no gain per frame), and maybe a static `ProximityEffect.update(time)` to drive several instances as one frame.
- From the further ideas below: pointer velocity, falloff curve, distance metric, several points, spring easing, pluggable outputs, pausing when off-screen, and a Web Animations scrub mode. Points without DOM nodes is probably 5.0.

On 2026-12-08 these further ideas, apart from several points, moved to after 4.3, and points without DOM nodes to a "maybe" for 5.0 (see the [roadmap](../roadmap.md)).

## Kept for 5.0

Breaking changes this plan sets up, to do together in 5.0 under one migration note ("the loop follows real time"):

- Time-based easing becomes the default (stage 6's param flips), so effects ease at the same speed on every screen. Effects tuned on high-refresh screens will ease more slowly.
- `FPS` is removed (deprecated in stage 6). Use `autoUpdate: false` and drive `update(time)` to cap or sync the frame rate.
- Points without DOM nodes, if it comes.

## Design notes

These are the notes the agenda came from. The frame-driven, `steps` and per-style notes are now mostly for 4.3, apart from the per-node value (stage 3) and custom property output (stage 4).

## Design principle

Prefer general building blocks that allow several approaches over features that build one technique into the code. Each feature below should be useful on its own, and frame-style animation should come from combining them, not from a dedicated "sprite" or "Lottie" mode.

## Frame-driven animation: what it needs

The Flash version could call `gotoAndStop()` on a movieclip from the proximity value. The web equivalents all come down to "pause an animation and set its playhead":

| Approach | How it's driven | What the library needs |
| --- | --- | --- |
| Sprite sheet | `background-position` stepped by frame width | `steps` (per style), see below |
| CSS `@keyframes` | paused animation with `animation-delay: calc(var(--proximity) * -1s)` | custom property output |
| Web Animations API | `animation.currentTime = d * duration` on `element.getAnimations()` | per-node value hook, or a later built-in scrub |
| Lottie, Rive, SVG SMIL, `<video>`, canvas sequences | `goToAndStop(frame)`, a state machine input, `setCurrentTime()`, `currentTime`, draw frame N | per-node value hook |

No browser has a pointer-driven animation timeline (only scroll- and view-driven ones), which is the gap this library fills.

The three building blocks, in order of how much they enable:

1. **Per-node value hook.** Gives user code each node's **eased** value, so it can drive anything. Today `redraw` plus `distanceFrom()` comes close, but `distanceFrom()` is the value *before* easing ([API.md:243](https://github.com/Adasha/proximity-effect/blob/ba82aaf7c162d3161e31cc558b7e74e9848883cd/docs/API.md#L243)), so a hook built on it ignores `attack` and `decay`. Options: expose the eased value (for example in node data or a `distanceFrom(node, { eased: true })`), and/or a per-node callback called from `#writeStyles()`. Decide whether it reports the posterised value when `steps` is on (it probably should, so everything driven from the effect steps together).
2. **CSS custom property output.** Let a custom style write to `--name`. That needs two changes: `CSS_PROPERTY` in [StyleClass.mjs:18](../../src/StyleClass.mjs#L18) has to accept `--name`, and `#writeStyles()` ([ProximityEffect.js:2477](../../src/ProximityEffect.js#L2477)) has to use `style.setProperty()`, since `style[rule] = value` doesn't work for custom properties. A unitless `--proximity` from 0 to 1 then lets CSS do the rest with `calc()`, including scrubbing paused `@keyframes`. Lifts the "custom properties aren't supported" limit in [README.md:339](https://github.com/Adasha/proximity-effect/blob/ba82aaf7c162d3161e31cc558b7e74e9848883cd/README.md#L339).
3. **`steps` (posterise).** See below. Combined with 1 and 2, it gives stepped versions of every approach in the table.

A built-in Web Animations scrub mode (point a style at a named CSS animation and set `currentTime`) could follow later. It's the one place where the library doing the work beats a hook, since it would handle multi-step keyframes, colours and easing without the single-number limit. But it isn't needed for 4.2 if the hook exists.

## `steps` (posterise): design notes

The 4.0 proposal (in the untracked PLAN.md, Session 10 handoff) was a global integer `steps`, 0 = off, snapping the eased distance to N even steps. Sprite sheets show what the design has to get right:

```js
// F frames of width W in a horizontal strip
effect.addStyle({ rule: "backgroundPositionX", unit: "px" },
                { near: -(F - 1) * W, far: 0, steps: F });
```

- **Count levels, ends included.** A sprite with F frames needs exactly F levels, from 0 to 1 inclusive. Say clearly what `steps: N` means. CSS `steps(n, jump-none)` already means this, so follow CSS's terms or at least match it. Consider allowing the other CSS jump terms later rather than now.
- **Per style as well as global.** A sprite style steps while scale or blur stays smooth, so `steps` belongs with 4.2's per-style params. A global `steps` can stay as the default that per-style values override.
- **Snap after easing.** Snap the eased distance (as proposed), so `attack` and `decay` still decide *when* the value changes, but no in-between values reach the property. Easing has to keep running on the unsnapped value, or it would stick at a step. Snap only the copy that's written. Only write when the snapped value changes, which also means fewer writes than smooth output.
- **Stay on the grid.** Two linear keyframes land on step boundaries. A non-zero `scatter` on a stepped style moves each node off the grid, and 4.3's multi-point keyframes could too if their stops aren't on step boundaries. Document both. Decide whether stepping applies to the distance (simple, as now) or to the output value. Distance is the general choice. Output-value stepping is only worth it if multi-point keyframes make it necessary.
- **Round stepped px output.** Float drift such as `-383.9999px` can show a one-pixel sliver of the next frame.
- **`zIndex`.** It's derived from the same distance ([ProximityEffect.js:2502](../../src/ProximityEffect.js#L2502)). Decide whether it follows the global `steps`.
- **Performance note for the docs.** `background-position` repaints, unlike transforms and filters, but stepping means it repaints only at step boundaries.

## Per-style parameters: design notes

Per-style `threshold`, `runoff`, `invert`, `attack`, `decay` (and `steps`, above) are rejected today by `FUTURE_PARAMS` in [StyleClass.mjs:132](../../src/StyleClass.mjs#L132). The cost is in semantics, not speed: the per-frame maths is tiny next to building style strings and the browser's restyle.

**Two kinds of parameter.** Today [update()](../../src/ProximityEffect.js#L2388) works out one `hypot`, one normalised distance and one eased value (`lastDelta`) per node, then lerps each style in [#writeStyles()](../../src/ProximityEffect.js#L2477).

| Param | Acts on | Needs its own easing state? |
| --- | --- | --- |
| `threshold`, `runoff` | the target distance `td` | Yes: a different `td` eases separately |
| `attack`, `decay`, `tolerance` | how `d` follows `td` | Yes |
| `invert` | the eased value | No: the `xor(td>last, invert)` rate choice makes inverted easing equal `1 - (uninverted easing)`, so it can be a flip at write time. Check how `primeDistances` interacts. |
| `steps` | the eased value | No: snap only the written copy |

**Channels.** Group styles by their resolved `(threshold, runoff, attack, decay, tolerance)`. Each distinct set is a channel with its own `lastDelta` per node. `hypot` still runs once per node. Each channel adds a subtract, divide, clamp and easing step.

- With no per-style params there's one channel, so the loop does exactly what it does now.
- Cost is about nodes x channels x ~10 flops: microseconds for 1,000 nodes and 3 channels. Memory is one number per channel per node.
- Writes can drop: only rewrite a rule group (such as the combined `transform`) if one of its members' channels changed, instead of rewriting the whole node.
- A slow-decay channel keeps its node, and the rAF loop, awake until it settles. That's the user's choice, but say so in the docs.

**Open questions.**

1. **Inheritance.** An unset per-style value follows the global one live, so `effect.runoff = 300` still reaches styles that don't set it. Rebuild the channel table in [#groupStyles()](../../src/ProximityEffect.js#L1965) and when a relevant global setter runs. `scaleEffect` applies to per-style `threshold` and `runoff` too.
2. **Distance APIs.** `distanceFrom()`, `getNodeData("distance" | "lastDelta")` and `zIndex` assume one distance per node. Simplest: they report the global channel, plus a per-style form such as `distanceFrom(node, { style: id })`. Design this with the per-node value hook above.
3. **Rest and change detection.** `#changed` and `#resting()` must cover every channel. Mostly falls out of setting `changed` per channel in the loop.
4. **`updateStyle()` moving a style between channels.** Seed the new channel from the style's current eased value to avoid a jump, or accept and document the jump.
5. **Per-style `direction`?** Not in the list, but cheap: compute `hypot` or the single axis lazily per channel.

**Size.** Roughly 60 to 100 lines for the loop and channel table, a similar amount for validation, inheritance and API changes (including `.d.ts`, the API.md limit at [API.md:290](https://github.com/Adasha/proximity-effect/blob/ba82aaf7c162d3161e31cc558b7e74e9848883cd/docs/API.md#L290) and the `RangeError` row), and more again in tests: inheritance, live global changes, mixed channels in one transform group, and rest detection.

## Stacking instances on one node: the full design

**Status:** planned as 4.2's stage 7, then put off on 2026-11-29 in favour of a warning (stage 7). To be discussed once 4.3 lands: with per-style params, the same nodes with the same `target` should be one instance, so check which stacking cases are left before building this. Line references are from when it was planned.

**What it's for.** Stacking effects on one set of nodes: one instance scales towards the pointer while another leans away from a `target`, or two instances with different `threshold`s. Today that only works if each instance gets its own elements (Dandelion puts the lean on a wrapper). Until 4.3's per-style params arrive, stacking is the only way to give styles on the same node different params.

**What breaks today.** The bug in [section 1](#1-several-instances-on-the-same-node-a-bug-before-an-optimisation) below covers two problems: writes clobber each other's `transform` and `filter`, and each instance measures the node with the other's output on it. Checking the code turned up more:

- **Originals are saved too late.** [#createNodeData()](../../src/ProximityEffect.js#L2308) saves the node's `cssText` when each instance takes the node on. If B arrives after A has drawn, B's "original" `transform` is A's output. B's `destroy()` then puts A's old output back, and B's measuring pass writes it on as though it were the rest state.
- **Shared clean-up isn't counted.** With `touchDrag: true` on both, A's `destroy()` gives the nodes their original `touch-action` back while B still needs `pinch-zoom`, so B's drags scroll the page. `perspectiveOrigin` on a shared parent and a shared `touchDrag` element have the same problem, and the second instance also saves the first's value as the original.
- **The `ResizeObserver` is fooled.** `#ownResizes` (now `#customResizes`) belongs to one instance ([#resized()](../../src/ProximityEffect.js#L1711)), so B treats A's `width` writes as size changes made elsewhere and remeasures every time A animates.
- **Any func group can clash, not just `transform` and `filter`.** Every rule whose styles have a `func` is written as one string, so a custom style on `backdropFilter` with `func: "blur"` clashes too.
- **Plain properties can't be combined.** Two instances writing `opacity`, `width` or the same `--name` can only have one value.
- **`perspective` has to come first.** Each instance puts its own `perspective()` at the front of its transform. A combined string can only have one there.
- **Taking a style away wipes the other owner's part.** [removeStyle()](../../src/ProximityEffect.js#L1177), dropping a node from `nodes` and `destroy()` all put the original value back, which also removes the other instance's part of the same property.

**Decided:**

- **A module-level registry:** a `WeakMap` from node to an entry holding the node's owners, in the order the instances were created, and anything they share. A node with one owner keeps today's write path, so single-instance pages cost nothing extra.
- **One set of originals per node.** The first instance to take a node on saves its inline style in the registry entry, and every owner reads and restores from that copy. The last owner to let go removes an empty `style` attribute if the node had none (stage 1's rule).
- **Combine every func group.** Each instance always caches the string it last built for each group on each node, even as the only owner. A write to a shared node joins the cached strings of every owner of that rule, in creation order. In a `transform`, order changes the result, so document it. Caching always means a second instance can join without forcing the first to redraw.
- **Plain properties: the first owner wins.** For a plain rule (`opacity`, `width`, `--name`) written by more than one owner, only the first owner's value is written, with one console warning per instance pair. The same goes for `zIndex`.
- **One `perspective()` per combined transform,** taken from the first owner that has `perspective` set, with a console warning if another owner's value differs.
- **Counted claims.** `touch-action` on the nodes, `perspective-origin` on a shared parent and `touch-action` on a shared `touchDrag` element are given back only when the last instance using them lets go. The first claim saves the original.
- **Measure without any owner's output.** Each instance's measuring pass takes off the non-paint rules of every owner of the node, putting them back to the shared originals, so no instance follows another's output. Each instance still measures on its own schedule. Measuring a shared node once for all its owners needs one shared loop, so that moves to stage 8.
- **Shared own-resize record.** "This size change was made by an owner" lives in the registry entry, so no instance remeasures because of another's writes.
- **Letting go rebuilds the node.** When an instance stops writing a rule on a node (`removeStyle()`, the node dropped from `nodes`, `destroy()`), it removes its cached string, then rewrites that property from the owners left. If none are left, it puts back the shared original, as it does today.
- **Not shared:** the distance maths. Owners sharing nodes and `target` would save very little, since the maths is tiny next to the writes.

**Document:**

- Combining follows the order the instances were created.
- Plain properties, `zIndex` and `perspective` go to the first owner, with a warning.
- The registry belongs to one copy of the module. Two copies on one page (the ESM and global builds both loaded, or a bundler that duplicates the package) don't see each other's instances, so they still clash. Not fixed by putting the registry on `globalThis`, since two different versions sharing one registry would be worse.
- Once 4.3's per-style params exist: the same nodes with the same `target` should be one instance with per-style params. Stacking is then mainly for different targets.

**Tests:**

- Two instances' transform functions and filter functions both show, in creation order, and keep showing as each redraws alone.
- An instance created after another has drawn restores the true original on `destroy()`, in either destroy order.
- A filter-only instance measures a node where it sits before another instance's `transform` moves it.
- `destroy()`, `removeStyle()` and dropping a node each leave the other owner's part in place.
- `touchDrag` and `perspectiveOrigin` survive the first instance's `destroy()` and go back after the last.
- One instance animating `width` doesn't make the other remeasure.
- Warnings for a shared plain property, `zIndex` and differing `perspective`.
- A page with one instance writes exactly what it does today.

**Size:** M–L, mostly in the registry and in moving originals and claims into it.

## Further ideas: several instances, outside code, broader features

**Status:** ideas only, not yet prioritised or put into stages. Gathered 2026-11-28 after building the lab's Dandelion demo (five instances, pointer-speed "wind" fed in through `updateStyle()`). Suggested order: 1, then 2, then 3's rest events and pre-frame hook; the rest when they fit.

### 1. Several instances on the same node (a bug before an optimisation)

Two instances on one node break each other today:

- **Writes clobber.** [#writeStyles()](../../src/ProximityEffect.js#L2477) sets `style[group.rule]` to a whole string, so for `transform` and `filter` the last instance to write wins: one instance's `scale` and another's `rotate` never show together. Dandelion avoided this by giving each instance its own elements (the flower's lean is on a wrapper).
- **Measuring sees the other's output.** [#measure()](../../src/ProximityEffect.js#L1646) takes off only its own box-moving rules. If A animates only `filter` and B animates `transform` on the same node, A measures the node where B has moved it, so A's effect follows B's output and can feed back on itself.

Fix with a module-level registry, a `WeakMap` from node to the instances on it:

- **Compose writes.** For a node with several owners, build one `transform` and one `filter` from every instance's pieces, in the order the instances were created (stacking means adding up). One instance per node keeps today's path.
- **Measure once per node**, with every owner's box-moving rules taken off: correct, and shared nodes are measured once instead of once per instance. (Worked out in [Stacking instances on one node](#stacking-instances-on-one-node-the-full-design), to be discussed after 4.3. Measuring once needs stage 8's shared loop.)
- **`destroy()`** gives back only that instance's part, and rewrites the node from the instances that are left.
- **Docs:** once per-style params (channels, above) exist, say that same nodes plus same target should be one instance with per-style params. Stacking is then mainly for different targets.

Open: whether `perspective` and `zIndex` compose (probably the first owner's wins, with a warning), and whether shared nodes also share the distance maths. Only worth it when instances share nodes *and* target, since the maths is tiny next to the writes.

### 2. A shared scheduler for all instances on a page

No API change. Each instance has its own rAF loop ([#start()](../../src/ProximityEffect.js#L1457)), seven document/window listeners, a `ResizeObserver` ([line 1400](../../src/ProximityEffect.js#L1400)) and a `matchMedia` query. With several instances, each reads then writes in turn. With a `target`, [update()](../../src/ProximityEffect.js#L2388) reads `getBoundingClientRect()` after another instance has already written that frame, which forces a fresh layout per instance per frame.

- One loop does every awake instance's reads (scroll, target rects, measurements), then every instance's writes.
- Shared listeners, `ResizeObserver` and `matchMedia`. Each instance registers with the scheduler and leaves it on `destroy()`. **Moved to 4.3:** measuring showed they gain nothing per frame (see stage 8). A shared `ResizeObserver` also needs care: observing an element twice gives no second first report, so the skip-the-first-report logic has to move from the instance to the element.
- Keep each instance's own sleep/wake: the shared loop runs only while some instance is awake. `FPS` is deprecated (stage 6) and goes in 5.0, so until then a simple per-instance check is enough: don't design around it.
- Measure with several instances and with one, using `npm run bench` with an extra multi-instance case. Done: see stage 8.

### 3. Hooks for outside code

Gaps hit while building Dandelion:

- **Rest state.** The demo polls every node's `lastDelta` each frame to see whether an instance is moving, which is O(n) per instance per frame in user code. The instance already knows ([#resting()](../../src/ProximityEffect.js#L1618)): add a `resting` getter and `wake`/`rest` events (stage 2).
- **Pre-frame hook.** The demo's wind loop runs in its own rAF, so its `updateStyle()` calls land a frame before or after the effect's frame. A `beforeupdate` event, or the shared scheduler (2) offering a tick to subscribe to, keeps outside code in step.
- **Driving it from outside.** `autoUpdate: false` plus `update(time)`, for GSAP tickers, game loops or a page's own scheduler. Check how this works with `pause()` and the sleep logic.
- **Pointer velocity.** Momentum and wind effects all work out pointer speed themselves. Expose `pointerVelocity` (px/ms, smoothed), on the instance or the shared input.
- **Fewer copies in hot paths.** `nodes` and `getNodeIndexData()` return copies, which is fine for safety but allocates per call when used every frame. The rest events above remove the main reason to call them each frame. Otherwise use the cheap read `valueFromIndex(i)` (stage 3).

### 4. Broader features

- **Falloff curve.** Between `threshold` and `threshold + runoff`, the value changes linearly. A `falloff` option, a CSS easing string (`"ease-in"`, `cubic-bezier()`, `linear()`) or `t => t`, would reshape any effect cheaply. Overlaps with 4.3's multi-point keyframes but is much lighter. Decide whether it applies before or after easing (before, to the target distance, seems right).
- **Distance metric.** Distance to the node's box edge instead of its centre (large buttons and paragraphs feel wrong measured from the centre), elliptical distance, or a `distance(dx, dy, rect)` function. Box-edge needs the measured size as well as the centre.
- **Several points.** Follow several touches, or several targets, combined with `combine: "nearest" | "max" | "sum"`. Today only the primary touch counts. (Different from 4.3's multi-point *keyframes*.)
- **Spring easing.** Stiffness and damping as an alternative to `attack`/`decay`, so values can overshoot and settle. Or make easing a pluggable step function `(last, target, dt) => next`, which covers springs and anything else. It needs velocity per node (per channel) and its own rest test.
- **Pluggable outputs.** `ProximityEffect.registerStyle(name, definition)` for new presets (validated like custom styles), and a per-style `write(node, value)` for outputs that aren't CSS, such as SVG attributes (`r`, `stroke-dashoffset`). With the per-node value hook, narrow uses can then live outside the library. Keep 4.0's security rule: built-in writes stay validated, and a user `write` is the user's own code.
- **Points without DOM nodes.** Accept `{ x, y }` points (canvas or WebGL particles) and report values back, with no DOM writes. This means splitting the distance "field" from the DOM writer. It's the largest change here, so it's probably 5.0, but designing 1 to 3 with this split in mind keeps it possible.
- **Pause when off-screen.** An `IntersectionObserver` stops an instance's loop while none of its nodes are in view. It helps pages with several effects below the fold.
