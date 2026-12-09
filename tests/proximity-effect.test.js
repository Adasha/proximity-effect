import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import ProximityEffect from "../src/ProximityEffect.js";


// A fake animation clock: frames only run when step() is called.
let frames, frameId, now;

function step(ms = 16)
{
    now += ms;
    const callbacks = [...frames.values()];
    frames.clear();
    callbacks.forEach(cb => cb(now));
}

// A layout box centred on (x, y).
function boxAt(x, y, size = 10)
{
    const h = size/2;
    return { left: x-h, right: x+h, top: y-h, bottom: y+h, width: size, height: size, x: x-h, y: y-h };
}

// A node whose layout box is centred on (x, y).
function makeNode(x, y, size = 10)
{
    const el = document.createElement("div");
    el.getBoundingClientRect = () => boxAt(x, y, size);
    document.body.append(el);
    return el;
}

function movePointer(x, y, init = {})
{
    document.dispatchEvent(new PointerEvent("pointermove", { clientX: x, clientY: y, isPrimary: true, pointerType: "mouse", ...init }));
}

// A stand-in for matchMedia("(prefers-reduced-motion: reduce)") that can be flipped.
function fakeMotionQuery(matches)
{
    const query = new EventTarget();
    query.matches = matches;
    query.media = "(prefers-reduced-motion: reduce)";
    query.set = (value) =>
    {
        query.matches = value;
        const evt = new Event("change");
        evt.matches = value;
        query.dispatchEvent(evt);
    };
    vi.stubGlobal("matchMedia", (media) => { expect(media).toBe(query.media); return query; });
    return query;
}

// construction defers init to a microtask
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

function translateOf(el)
{
    const m = el.style.transform.match(/translateX\(([-\d.e]+)px\)/);
    return m ? Number(m[1]) : null;
}


let instances;

function create(nodes, params)
{
    const pe = new ProximityEffect(nodes, params);
    instances.push(pe);
    return pe;
}


beforeEach(() =>
{
    frames = new Map();
    frameId = 0;
    now = 0;
    instances = [];
    vi.stubGlobal("requestAnimationFrame", cb => { frames.set(++frameId, cb); return frameId; });
    vi.stubGlobal("cancelAnimationFrame", id => { frames.delete(id); });
    document.body.innerHTML = "";
});

afterEach(() =>
{
    instances.forEach(pe => pe.destroy());
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});



describe("initialisation", () =>
{
    it("initialises when created after the page has loaded", async () =>
    {
        expect(document.readyState).toBe("complete");
        const pe = create(makeNode(0, 0));
        const ready = vi.fn();
        pe.addEventListener("ready", ready);
        await settle();
        expect(ready).toHaveBeenCalledOnce();
        expect(frames.size).toBe(1);
    });

    it("waits for the load event while the page is still loading", async () =>
    {
        vi.spyOn(document, "readyState", "get").mockReturnValue("loading");
        const pe = create(makeNode(0, 0));
        const ready = vi.fn();
        pe.addEventListener("ready", ready);
        await settle();
        expect(ready).not.toHaveBeenCalled();
        window.dispatchEvent(new Event("load"));
        expect(ready).toHaveBeenCalledOnce();
    });

    it("never initialises if destroyed before load", async () =>
    {
        vi.spyOn(document, "readyState", "get").mockReturnValue("loading");
        const pe = create(makeNode(0, 0));
        const ready = vi.fn();
        pe.addEventListener("ready", ready);
        pe.destroy();
        window.dispatchEvent(new Event("load"));
        await settle();
        expect(ready).not.toHaveBeenCalled();
        expect(frames.size).toBe(0);
    });

    it("does not dispatch a synthetic mousemove on the document", async () =>
    {
        const listener = vi.fn();
        document.addEventListener("mousemove", listener);
        create(makeNode(0, 0));
        await settle();
        document.removeEventListener("mousemove", listener);
        expect(listener).not.toHaveBeenCalled();
    });
});



describe("nodes", () =>
{
    it("accepts a NodeList, an HTMLCollection, an array or a single Element", () =>
    {
        const a = makeNode(0, 0), b = makeNode(10, 10);
        expect(create(document.querySelectorAll("div")).nodes).toEqual([a, b]);
        expect(create(document.getElementsByTagName("div")).nodes).toEqual([a, b]);
        expect(create([a, b, a]).nodes).toEqual([a, b]);
        expect(create(a).nodes).toEqual([a]);
    });

    it("rejects other values", () =>
    {
        expect(() => new ProximityEffect()).toThrow(TypeError);
        expect(() => new ProximityEffect("div")).toThrow(TypeError);
        expect(() => new ProximityEffect([{}])).toThrow(TypeError);
        expect(() => new ProximityEffect([])).toThrow(RangeError);
        expect(() => new ProximityEffect(document.querySelectorAll("nothing"))).toThrow(RangeError);
    });

    it("gives nodes that are dropped their original inline style back", async () =>
    {
        const a = makeNode(0, 0), b = makeNode(500, 0);
        a.style.color = "red";
        const pe = create([a, b]);
        pe.addStyle("translateX", [0, 100]);
        await settle();
        step();
        expect(a.style.transform).not.toBe("");
        pe.nodes = [b];
        expect(a.style.cssText).toBe("color: red;");
    });

    it("keeps inline styles set after construction on nodes that are dropped", async () =>
    {
        const a = makeNode(0, 0), b = makeNode(500, 0);
        const pe = create([a, b], { zIndex: true });
        pe.addStyle("translateX", [0, 100]);
        await settle();
        movePointer(0, 0);
        step();
        a.style.color = "red";
        pe.nodes = [b];
        expect(a.style.cssText).toBe("color: red;");
    });

    it("builds style and jitter data for nodes added later", async () =>
    {
        const pe = create(makeNode(0, 0), { jitter: 20 });
        pe.addStyle("translateX", [0, 100]);
        const c = makeNode(0, 0);
        pe.nodes = [c];
        expect(pe.getNodeData(c, "styles")).toEqual([{ near: 0, far: 100 }]);
        expect(pe.getNodeData(c, "jitter")).toEqual({ x: expect.any(Number), y: expect.any(Number) });
        await settle();
        movePointer(0, 0);
        expect(() => step()).not.toThrow();
    });
});



describe("params", () =>
{
    it("does not store or change the caller's params object", () =>
    {
        const params = { threshold: 5 };
        const a = create(makeNode(0, 0), params);
        const b = create(makeNode(0, 0), params);
        a.threshold = 50;
        a.runoff = 0;
        expect(params).toEqual({ threshold: 5 });
        expect(b.threshold).toBe(5);
    });

    it("ignores inherited params", () =>
    {
        const params = Object.create({ threshold: 99 });
        expect(create(makeNode(0, 0), params).threshold).toBe(0);
    });

    it("defaults runoff to 100", () =>
    {
        expect(create(makeNode(0, 0)).runoff).toBe(100);
    });

    it("rejects a non-object params argument", () =>
    {
        expect(() => new ProximityEffect(makeNode(0, 0), 5)).toThrow(TypeError);
    });

    it("rejects an invalid direction", () =>
    {
        expect(() => create(makeNode(0, 0), { direction: "diagonal" })).toThrow(RangeError);
    });
});



describe("jitter", () =>
{
    it("is calculated from the constructor params", () =>
    {
        vi.spyOn(Math, "random").mockReturnValue(1);
        const pe = create(makeNode(0, 0), { jitter: 10, jitterX: 10 });
        // uniform: (1 - 0.5) * range
        expect(pe.getNodeIndexData(0, "jitter")).toEqual({ x: 10, y: 5 });
    });

    it("validates the jitter method", () =>
    {
        const pe = create(makeNode(0, 0));
        expect(pe.jitterMethod).toBe("uniform");
        expect(() => { pe.jitterMethod = "random"; }).toThrow(RangeError);
        expect(() => create(makeNode(0, 0), { jitterMethod: "bogus" })).toThrow(RangeError);
        pe.jitterMethod = "gaussian";
        expect(pe.jitterMethod).toBe("gaussian");
    });

    it("moves the node centres", async () =>
    {
        vi.spyOn(Math, "random").mockReturnValue(1);
        const pe = create(makeNode(100, 100), { jitter: 10 });
        await settle();
        expect(pe.getNodeIndexData(0, "center")).toEqual({ x: 105, y: 105 });
    });

    it("scales each node's roll when the size changes, without rolling again", () =>
    {
        const pe = create([makeNode(0, 0), makeNode(0, 0), makeNode(0, 0)], { jitter: 10 }),
              before = [0, 1, 2].map(i => pe.getNodeIndexData(i, "jitter")),
              random = vi.spyOn(Math, "random");
        pe.jitter = 20;
        expect(random).not.toHaveBeenCalled();
        before.forEach((j, i) =>
        {
            const after = pe.getNodeIndexData(i, "jitter");
            expect(after.x).toBeCloseTo(j.x*2);
            expect(after.y).toBeCloseTo(j.y*2);
        });
    });

    it("keeps the roll while jitter is 0, and uses it when jitter is turned on", () =>
    {
        vi.spyOn(Math, "random").mockReturnValue(0.75);
        const pe = create(makeNode(0, 0));
        expect(pe.getNodeIndexData(0, "jitter")).toEqual({ x: 0, y: 0 });
        Math.random.mockReturnValue(0);
        pe.jitterX = 8;
        pe.jitterY = 4;
        expect(pe.getNodeIndexData(0, "jitter")).toEqual({ x: 2, y: 1 });
    });

    it("moves the node centres when the size changes, without remeasuring", async () =>
    {
        vi.spyOn(Math, "random").mockReturnValue(1);
        const el = makeNode(100, 100),
              pe = create(el, { jitter: 10 });
        await settle();
        const measure = vi.spyOn(el, "getBoundingClientRect");
        pe.jitter = 30;
        expect(pe.getNodeIndexData(0, "center")).toEqual({ x: 115, y: 115 });
        expect(measure).not.toHaveBeenCalled();
    });

    it("picks new jitter when the method changes", () =>
    {
        vi.spyOn(Math, "random").mockReturnValue(1);
        const pe = create(makeNode(0, 0), { jitter: 10 });
        Math.random.mockReturnValue(0);
        pe.jitterMethod = "normal";
        expect(pe.getNodeIndexData(0, "jitter")).toEqual({ x: -5, y: -5 });
    });

    it("gives a node added later jitter at the current size", () =>
    {
        vi.spyOn(Math, "random").mockReturnValue(1);
        const pe = create(makeNode(0, 0), { jitter: 10 });
        pe.jitter = 40;
        const el = makeNode(0, 0);
        pe.nodes = [el];
        expect(pe.getNodeData(el, "jitter")).toEqual({ x: 20, y: 20 });
    });
});



describe("distance and easing", () =>
{
    it("getNodeData and distanceFrom find a node", async () =>
    {
        const a = makeNode(0, 0), b = makeNode(50, 0);
        const pe = create([a, b], { runoff: 100 });
        await settle();
        movePointer(0, 0);
        step();
        expect(pe.distanceFrom(a)).toBe(0);
        expect(pe.distanceFrom(b)).toBe(0.5);
        expect(pe.getNodeData(b).node).toBe(b);
        expect(() => pe.distanceFrom(document.body)).toThrow(RangeError);
    });

    it("valueFrom returns the eased value the styles were drawn with", async () =>
    {
        const a = makeNode(0, 0), b = makeNode(50, 0);
        const pe = create([a, b], { runoff: 100, attack: 0.5 });
        pe.addStyle("translateX", [0, 100]);
        await settle();
        step();
        expect(pe.valueFrom(a)).toBe(1);
        movePointer(0, 0);
        step();
        // distance jumps to the target, the eased value goes half way
        expect(pe.distanceFrom(a)).toBe(0);
        expect(pe.valueFrom(a)).toBe(0.5);
        expect(pe.valueFromIndex(0)).toBe(0.5);
        expect(pe.valueFromIndex(1)).toBe(0.75);
        expect(translateOf(a)).toBe(50);
        expect(translateOf(b)).toBe(75);
        expect(pe.valueFromIndex(1)).toBe(pe.getNodeIndexData(1, "lastDelta"));
    });

    it("valueFrom follows decay and has invert applied", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el, { runoff: 100, decay: 0.5, invert: true });
        pe.addStyle("translateX", [0, 100]);
        await settle();
        movePointer(0, 0);
        step();
        expect(pe.valueFrom(el)).toBe(1);
        movePointer(100, 0);
        step();
        expect(pe.distanceFrom(el)).toBe(0);
        expect(pe.valueFrom(el)).toBe(0.5);
        expect(translateOf(el)).toBe(50);
    });

    it("valueFrom is undefined before the first frame, even when primed", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el, { attack: 0.5, primeDistances: true });
        expect(pe.valueFrom(el)).toBeUndefined();
        expect(pe.valueFromIndex(0)).toBeUndefined();
        await settle();
        movePointer(0, 0);
        step();
        expect(pe.valueFrom(el)).toBe(0.5);
    });

    it("valueFrom and valueFromIndex reject what isn't in the node list", () =>
    {
        const pe = create(makeNode(0, 0));
        expect(() => pe.valueFrom(document.body)).toThrow(RangeError);
        expect(() => pe.valueFromIndex("0")).toThrow(TypeError);
        expect(() => pe.valueFromIndex(1)).toThrow(RangeError);
        expect(() => pe.valueFromIndex(0.5)).toThrow(RangeError);
    });

    it("rests at the far value before the pointer has moved", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el);
        pe.addStyle("translateX", [0, 100]);
        await settle();
        step();
        expect(pe.pointer).toBeNull();
        expect(translateOf(el)).toBe(100);
    });

    it("starts the first frame at the current distance, not from null", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el, { attack: 0.5, decay: 0.5 });
        pe.addStyle("translateX", [0, 100]);
        await settle();
        movePointer(0, 0);
        step();
        expect(pe.getNodeIndexData(0, "lastDelta")).toBe(0);
        expect(translateOf(el)).toBe(0);
    });

    it("primeDistances starts from the far value and eases in", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el, { attack: 0.5, primeDistances: true });
        pe.addStyle("translateX", [0, 100]);
        await settle();
        movePointer(0, 0);
        step();
        expect(translateOf(el)).toBe(50);
        step();
        expect(translateOf(el)).toBe(25);
    });

    it("easing snaps to the target once within the tolerance", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el, { attack: 0.5, tolerance: 0.01, primeDistances: true });
        pe.addStyle("translateX", [0, 100]);
        await settle();
        movePointer(0, 0);
        // halving from 1: 1/64 is still outside the tolerance, 1/128 is inside
        for (let i=0; i<6; i++)
        {
            step();
        }
        expect(pe.getNodeIndexData(0, "lastDelta")).toBe(1/64);
        step();
        expect(pe.getNodeIndexData(0, "lastDelta")).toBe(0);
        expect(translateOf(el)).toBe(0);
    });

    it("eased values are not quantised", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el, { attack: 0.3, primeDistances: true });
        pe.addStyle("translateX", [0, 100]);
        await settle();
        movePointer(0, 0);
        step();
        step();
        expect(pe.getNodeIndexData(0, "lastDelta")).toBeCloseTo(0.49, 10);
    });

    it("an attack of 0 never moves", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el, { attack: 0, primeDistances: true });
        pe.addStyle("translateX", [0, 100]);
        await settle();
        movePointer(0, 0);
        step();
        step();
        expect(translateOf(el)).toBe(100);
    });

    it("a runoff of 0 gives a hard edge instead of NaN", async () =>
    {
        const near = makeNode(0, 0), edge = makeNode(10, 0), far = makeNode(11, 0);
        const pe = create([near, edge, far], { threshold: 10, runoff: 0 });
        pe.addStyle("translateX", [0, 100]);
        await settle();
        movePointer(0, 0);
        step();
        expect([translateOf(near), translateOf(edge), translateOf(far)]).toEqual([0, 0, 100]);
    });

    it("reads data-offsetx and data-offsety as numbers", async () =>
    {
        const el = makeNode(100, 0);
        el.dataset.offsetx = "50";
        el.dataset.offsety = "nonsense";
        const pe = create(el);
        await settle();
        movePointer(50, 0);
        step();
        expect(pe.distanceFrom(el)).toBe(0);
    });

    it("draws without any styles", async () =>
    {
        const pe = create(makeNode(0, 0));
        await settle();
        movePointer(0, 0);
        expect(() => step()).not.toThrow();
        expect(pe.styles).toEqual([]);
    });
});



describe("target and coords", () =>
{
    it("rejects a target that isn't an Element", () =>
    {
        const pe = create(makeNode(0, 0));
        expect(() => { pe.target = {}; }).toThrow(TypeError);
        expect(() => { pe.target = "div"; }).toThrow(TypeError);
        pe.target = makeNode(5, 5);
        pe.clearTarget();
        expect(pe.target).toBeNull();
    });

    it("tracks a target element", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el, { target: makeNode(0, 50) });
        await settle();
        step();
        expect(pe.distanceFrom(el)).toBe(0.5);
    });

    it("setCoords validates and takes priority", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el);
        expect(() => pe.setCoords("1", 2)).toThrow(TypeError);
        expect(() => pe.setCoords(NaN, 2)).toThrow(RangeError);
        expect(() => pe.setCoords(1, Infinity)).toThrow(RangeError);
        expect(pe.getCoords()).toBeNull();
        pe.setCoords(30, 40);
        expect(pe.getCoords()).toEqual({ x: 30, y: 40 });
        await settle();
        movePointer(500, 500);
        step();
        expect(pe.distanceFrom(el)).toBe(0.5);
        // the loop keeps running with coords set
        expect(frames.size).toBe(1);
        pe.clearCoords();
        expect(pe.getCoords()).toBeNull();
    });
});



describe("styles", () =>
{
    it("removeStyle removes every match and keeps the rest aligned", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el);
        pe.addStyle("translateX", [0, 10]);
        pe.addStyle("scale", [1, 2]);
        pe.addStyle("translateX", [0, 20]);
        pe.addStyle("rotate", [0, 90]);

        expect(pe.removeStyle("translateX")).toBe(true);
        expect(pe.hasStyle("translateX")).toBe(false);
        expect(pe.styles.map(s => s.name)).toEqual(["scale", "rotate"]);
        expect(pe.getNodeData(el, "styles")).toEqual([{ near: 1, far: 2 }, { near: 0, far: 90 }]);
        expect(pe.removeStyle("translateX")).toBe(false);

        await settle();
        step();
        expect(el.style.transform).toBe("scale(2) rotate(90deg)");
    });

    it("finds presets by name, including ones whose func differs", () =>
    {
        const pe = create(makeNode(0, 0));
        pe.addStyle("hueRotate", [0, 90]);
        expect(pe.hasStyle("hueRotate")).toBe(true);
        expect(pe.hasStyle("hue-rotate")).toBe(true);
        expect(pe.removeStyle("hueRotate")).toBe(true);
        expect(pe.styles).toEqual([]);
    });

    it("restores properties that nothing animates any more", async () =>
    {
        const el = makeNode(0, 0);
        el.style.transform = "rotate(5deg)";
        el.style.zIndex = "3";
        const pe = create(el);
        pe.addStyle("translateX", [0, 10]);
        await settle();
        step();
        expect(el.style.transform).toBe("translateX(10px)");
        pe.removeStyle("translateX");
        expect(el.style.transform).toBe("rotate(5deg)");
        expect(el.style.zIndex).toBe("3");
    });

    it("treats camelCase and kebab-case spellings of a property as one", async () =>
    {
        const el = makeNode(0, 0);
        el.style.letterSpacing = "1px";
        const pe = create(el);
        pe.addStyle({ rule: "letter-spacing", unit: "px" }, [0, 4], { id: "a" });
        pe.addStyle({ rule: "letterSpacing", unit: "px" }, [0, 2]);
        await settle();
        step();
        expect(el.style.letterSpacing).toBe("2px");
        // the other spelling still animates it, so it isn't restored
        pe.removeStyle("a");
        expect(el.style.letterSpacing).toBe("2px");
    });

    it("combines functions written to one property under different spellings", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el);
        pe.addStyle({ rule: "-webkit-filter", func: "blur", unit: "px" }, [0, 3]);
        pe.addStyle({ rule: "webkitFilter", func: "brightness", unit: "%" }, [100, 50]);
        await settle();
        step();
        // written with the first style's spelling
        expect(el.style["-webkit-filter"]).toBe("blur(3px) brightness(50%)");
    });

    it("clamps scattered values to the style's range", () =>
    {
        vi.spyOn(Math, "random").mockReturnValue(1);
        const pe = create(makeNode(0, 0));
        pe.addStyle("opacity", [{ value: 100, scatter: 50 }, 0]);
        expect(pe.getNodeIndexData(0, "styles")[0].near).toBe(100);
    });

    it("scatters by the frame's own amount and method", () =>
    {
        vi.spyOn(Math, "random").mockReturnValue(0);
        const pe = create(makeNode(0, 0));
        pe.addStyle("translateX", [{ value: 10, scatter: 4 }, { value: 50, scatter: 10, scatterMethod: "normal" }]);
        expect(pe.getNodeIndexData(0, "styles")).toEqual([{ near: 8, far: 45 }]);
    });

    it("reports only the resolved near and far values", () =>
    {
        const pe = create(makeNode(0, 0));
        pe.addStyle("translateX", [0, { value: 50, scatter: 10 }]);
        expect(Object.keys(pe.getNodeIndexData(0, "styles")[0])).toEqual(["near", "far"]);
    });
});



describe("custom properties", () =>
{
    it("writes a custom property with setProperty(), unitless or with a unit", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el, { runoff: 100 });
        pe.addStyle({ rule: "--proximity" }, [1, 0]);
        pe.addStyle({ rule: "--lift", unit: "px" }, [10, 0]);
        await settle();
        pe.setCoords(50, 0);
        step();
        expect(el.style.getPropertyValue("--proximity")).toBe("0.5");
        expect(el.style.getPropertyValue("--lift")).toBe("5px");
    });

    it("keeps custom property names case-sensitive and apart from regular properties", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el, { runoff: 100 });
        pe.addStyle({ rule: "--a-b" }, [1, 0]);
        pe.addStyle({ rule: "--aB" }, [2, 0]);
        pe.addStyle({ rule: "--opacity" }, [3, 0]);
        pe.addStyle("opacity", [100, 0]);
        await settle();
        pe.setCoords(0, 0);
        step();
        expect(el.style.getPropertyValue("--a-b")).toBe("1");
        expect(el.style.getPropertyValue("--aB")).toBe("2");
        expect(el.style.getPropertyValue("--opacity")).toBe("3");
        expect(el.style.filter).toBe("opacity(100%)");

        expect(pe.removeStyle("--aB")).toBe(true);
        expect(el.style.getPropertyValue("--aB")).toBe("");
        expect(el.style.getPropertyValue("--a-b")).toBe("1");
    });

    it("combines functions written to the same custom property", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el);
        pe.addStyle({ rule: "--t", func: "translateX", unit: "px" }, [0, 10]);
        pe.addStyle({ rule: "--t", func: "rotate", unit: "deg" }, [0, 90]);
        await settle();
        step();
        expect(el.style.getPropertyValue("--t")).toBe("translateX(10px) rotate(90deg)");
    });

    it("doesn't take custom properties off to measure", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el);
        pe.addStyle({ rule: "--proximity" }, [1, 0]);
        await settle();
        step();
        const rect = el.getBoundingClientRect;
        let seen;
        el.getBoundingClientRect = () => { seen = el.style.getPropertyValue("--proximity"); return rect(); };
        const setProperty = vi.spyOn(CSSStyleDeclaration.prototype, "setProperty");
        pe.setCenterPoints();
        expect(seen).toBe("0");
        expect(setProperty).not.toHaveBeenCalled();
    });

    it("gives back the original value on destroy() and keeps ones the page set", async () =>
    {
        const el = makeNode(0, 0), bare = makeNode(50, 0);
        el.style.setProperty("--proximity", "0.25");
        const pe = create([el, bare]);
        pe.addStyle({ rule: "--proximity" }, [1, 0]);
        await settle();
        pe.setCoords(0, 0);
        step();
        expect(el.style.getPropertyValue("--proximity")).toBe("1");
        el.style.setProperty("--theme", "dark");
        pe.destroy();
        expect(el.style.cssText).toBe("--proximity: 0.25; --theme: dark;");
        expect(bare.hasAttribute("style")).toBe(false);
    });

    it("gives back the original value when a node is dropped", async () =>
    {
        const a = makeNode(0, 0), b = makeNode(50, 0);
        a.style.setProperty("--proximity", "0.25");
        const pe = create([a, b]);
        pe.addStyle({ rule: "--proximity" }, [1, 0]);
        await settle();
        step();
        pe.nodes = [b];
        expect(a.style.cssText).toBe("--proximity: 0.25;");
        expect(b.style.getPropertyValue("--proximity")).not.toBe("");
    });
});



describe("updateStyle", () =>
{
    it("changes the keyframes in place, keeping the style's place and params", () =>
    {
        const pe = create(makeNode(0, 0));
        pe.addStyle("scale", [1, 2]);
        pe.addStyle("translateX", [0, 10], { id: "slide" });
        pe.addStyle("rotate", [0, 90]);

        expect(pe.updateStyle("slide", [5, 50])).toBe(true);
        expect(pe.styles.map(s => s.name)).toEqual(["scale", "translateX", "rotate"]);
        expect(pe.styles[1].id).toBe("slide");
        expect(pe.styles[1].near.value).toBe(5);
        expect(pe.styles[1].far.value).toBe(50);
        expect(pe.getNodeIndexData(0, "styles")).toEqual([{ near: 1, far: 2 }, { near: 5, far: 50 }, { near: 0, far: 90 }]);
    });

    it("keeps each node's scatter, without rolling again", () =>
    {
        const pe = create([makeNode(0, 0), makeNode(0, 0), makeNode(0, 0)]);
        pe.addStyle("translateX", [0, { value: 50, scatter: 10 }]);
        const before = [0, 1, 2].map(i => pe.getNodeIndexData(i, "styles")[0].far - 50),
              random = vi.spyOn(Math, "random");

        pe.updateStyle("translateX", [0, { value: 100, scatter: 20 }]);
        expect(random).not.toHaveBeenCalled();
        before.forEach((offset, i) =>
        {
            expect(pe.getNodeIndexData(i, "styles")[0].far - 100).toBeCloseTo(offset*2);
        });
    });

    it("uses the roll that's already there when a keyframe gains scatter", () =>
    {
        vi.spyOn(Math, "random").mockReturnValue(1);
        const pe = create(makeNode(0, 0));
        pe.addStyle("translateX", [0, 50]);
        Math.random.mockReturnValue(0);
        pe.updateStyle("translateX", [{ value: 0, scatter: 10 }, 50]);
        // the roll made when the style was added: (1 - 0.5) * 10
        expect(pe.getNodeIndexData(0, "styles")[0].near).toBe(5);
    });

    it("picks new scatter for a keyframe whose method changes", () =>
    {
        vi.spyOn(Math, "random").mockReturnValue(1);
        const pe = create(makeNode(0, 0));
        pe.addStyle("translateX", [{ value: 0, scatter: 10 }, { value: 50, scatter: 10, scatterMethod: "gaussian" }]);
        Math.random.mockReturnValue(0);
        // near changes method, far is given the same method under another name
        pe.updateStyle("translateX", [{ value: 0, scatter: 10, scatterMethod: "normal" }, { value: 50, scatter: 10, scatterMethod: "normal" }]);
        expect(pe.getNodeIndexData(0, "styles")).toEqual([{ near: -5, far: 55 }]);
    });

    it("clamps to the style's range", () =>
    {
        const pe = create(makeNode(0, 0));
        pe.addStyle({ rule: "opacity", min: 0, max: 1 }, [0, 1]);
        pe.updateStyle("opacity", [-1, 3]);
        expect(pe.getNodeIndexData(0, "styles")).toEqual([{ near: 0, far: 1 }]);
    });

    it("updates every match", () =>
    {
        const pe = create(makeNode(0, 0));
        pe.addStyle("translateX", [0, 10]);
        pe.addStyle("scale", [1, 2]);
        pe.addStyle("translateX", [0, 20]);
        expect(pe.updateStyle("translateX", [1, 30])).toBe(true);
        expect(pe.getNodeIndexData(0, "styles")).toEqual([{ near: 1, far: 30 }, { near: 1, far: 2 }, { near: 1, far: 30 }]);
    });

    it("keeps a preset known by its preset name", () =>
    {
        const pe = create(makeNode(0, 0));
        pe.addStyle("hueRotate", [0, 90]);
        pe.updateStyle("hueRotate", [0, 180]);
        expect(pe.styles[0].name).toBe("hueRotate");
        expect(pe.hasStyle("hueRotate")).toBe(true);
    });

    it("returns false when nothing matches", () =>
    {
        const pe = create(makeNode(0, 0));
        pe.addStyle("translateX", [0, 10]);
        expect(pe.updateStyle("blur", [0, 5])).toBe(false);
        expect(pe.getNodeIndexData(0, "styles")).toEqual([{ near: 0, far: 10 }]);
    });

    it("leaves every style as it was when a keyframe is bad", () =>
    {
        const pe = create(makeNode(0, 0));
        pe.addStyle("translateX", [0, 10]);
        pe.addStyle("translateX", [0, 20]);
        const styles = pe.styles;
        expect(() => pe.updateStyle("translateX", [0])).toThrow(TypeError);
        expect(() => pe.updateStyle("translateX", [0, "far"])).toThrow(TypeError);
        expect(() => pe.updateStyle("translateX", [0, { value: 1, scatter: -1 }])).toThrow(RangeError);
        expect(() => pe.updateStyle("translateX", [0, 5, 10])).toThrow(RangeError);
        expect(() => pe.updateStyle("translateX", [0, NaN])).toThrow(RangeError);
        expect(pe.styles).toEqual(styles);
        expect(pe.getNodeIndexData(0, "styles")).toEqual([{ near: 0, far: 10 }, { near: 0, far: 20 }]);
    });

    it("rejects a name that isn't a string", () =>
    {
        const pe = create(makeNode(0, 0));
        expect(() => pe.updateStyle(undefined, [0, 1])).toThrow(TypeError);
        expect(() => pe.updateStyle(null, [0, 1])).toThrow(TypeError);
    });

    it("redraws the nodes", async () =>
    {
        const el = makeNode(0, 0),
              pe = create(el);
        pe.addStyle("translateX", [0, 10]);
        pe.addStyle("scale", [1, 2]);
        await settle();
        step();
        expect(el.style.transform).toBe("translateX(10px) scale(2)");
        pe.updateStyle("translateX", [0, 40]);
        step();
        expect(el.style.transform).toBe("translateX(40px) scale(2)");
    });
});



describe("scaleEffect", () =>
{
    it("defaults to 1, and getters return the values that were set", () =>
    {
        const pe = create(makeNode(0, 0), { threshold: 10, runoff: 50, offsetX: 4, jitter: 6 });
        expect(pe.scaleEffect).toBe(1);
        pe.scaleEffect = 2;
        expect(pe.scaleEffect).toBe(2);
        expect([pe.threshold, pe.runoff, pe.offsetX, pe.jitter, pe.boundary]).toEqual([10, 50, 4, 6, 60]);
        expect(create(makeNode(0, 0), { scaleEffect: 0.5 }).scaleEffect).toBe(0.5);
    });

    it("moves the threshold and runoff edges", async () =>
    {
        const inside = makeNode(15, 0), near = makeNode(30, 0), mid = makeNode(60, 0), far = makeNode(120, 0);
        const pe = create([inside, near, mid, far], { threshold: 10, runoff: 50, scaleEffect: 2 });
        await settle();
        pe.setCoords(0, 0);
        step();
        // threshold 20, runoff 100
        expect(pe.distanceFrom(inside)).toBe(0);
        expect(pe.distanceFrom(near)).toBeCloseTo(0.1);
        expect(pe.distanceFrom(mid)).toBeCloseTo(0.4);
        expect(pe.distanceFrom(far)).toBe(1);

        pe.scaleEffect = 0.5;
        step();
        // threshold 5, runoff 25
        expect(pe.distanceFrom(inside)).toBeCloseTo(0.4);
        expect(pe.distanceFrom(near)).toBe(1);
    });

    it("scales the offsets and jitter, without rolling again or remeasuring", async () =>
    {
        vi.spyOn(Math, "random").mockReturnValue(1);
        const el = makeNode(100, 100),
              pe = create(el, { offsetX: 10, offsetY: -4, jitter: 10 });
        await settle();
        expect(pe.getNodeIndexData(0, "center")).toEqual({ x: 95, y: 109 });

        const measure = vi.spyOn(el, "getBoundingClientRect");
        Math.random.mockClear();
        pe.scaleEffect = 3;
        expect(pe.getNodeIndexData(0, "jitter")).toEqual({ x: 15, y: 15 });
        expect(pe.getNodeIndexData(0, "center")).toEqual({ x: 85, y: 127 });
        expect(Math.random).not.toHaveBeenCalled();
        expect(measure).not.toHaveBeenCalled();
    });

    it("scales px style values and their scatter, and redraws", async () =>
    {
        vi.spyOn(Math, "random").mockReturnValue(1);
        const el = makeNode(0, 0),
              pe = create(el);
        pe.addStyle("translateX", [{ value: 10, scatter: 4 }, 0]);
        pe.addStyle("blur", [2, 0]);
        pe.addStyle({ rule: "marginLeft", unit: "PX" }, [8, 0]);
        await settle();
        pe.setCoords(0, 0);
        step();
        expect(el.style.transform).toBe("translateX(12px)");

        pe.scaleEffect = 0.5;
        expect(pe.getNodeIndexData(0, "styles")).toEqual([{ near: 6, far: 0 }, { near: 1, far: 0 }, { near: 4, far: 0 }]);
        step();
        expect(el.style.transform).toBe("translateX(6px)");
        expect(el.style.filter).toBe("blur(1px)");
        expect(el.style.marginLeft).toBe("4px");
    });

    it("leaves deg, %, unitless values and perspective alone", async () =>
    {
        const el = makeNode(0, 0),
              pe = create(el, { perspective: 500, scaleEffect: 2 });
        pe.addStyle("rotate", [45, 0]);
        pe.addStyle("scale", [1.5, 1]);
        pe.addStyle("opacity", [50, 100]);
        pe.addStyle({ rule: "width", unit: "%" }, [20, 10]);
        await settle();
        pe.setCoords(0, 0);
        step();
        expect(el.style.transform).toBe("perspective(500px) rotate(45deg) scale(1.5)");
        expect(el.style.filter).toBe("opacity(50%)");
        expect(el.style.width).toBe("20%");
    });

    it("clamps to min and max before scaling", () =>
    {
        vi.spyOn(Math, "random").mockReturnValue(0);
        const pe = create(makeNode(0, 0), { scaleEffect: 2 });
        // blur has a min of 0: 1 + (0 - 0.5) * 10 = -4, clamped to 0
        pe.addStyle("blur", [{ value: 1, scatter: 10 }, 3]);
        // 6 + (0 - 0.5) * 10 = 1, clamped to 5
        pe.addStyle({ rule: "marginLeft", unit: "px", min: 5, max: 20 }, [{ value: 6, scatter: 10 }, 10]);
        expect(pe.getNodeIndexData(0, "styles")).toEqual([{ near: 0, far: 6 }, { near: 10, far: 20 }]);
    });

    it("applies to styles added and updated later", () =>
    {
        const pe = create(makeNode(0, 0), { scaleEffect: 2 });
        pe.addStyle("translateY", [5, 0]);
        expect(pe.getNodeIndexData(0, "styles")).toEqual([{ near: 10, far: 0 }]);
        pe.updateStyle("translateY", [7, 1]);
        expect(pe.getNodeIndexData(0, "styles")).toEqual([{ near: 14, far: 2 }]);
    });

    it("works at 0, and turns negative values into 0", async () =>
    {
        const el = makeNode(50, 0),
              pe = create(el, { threshold: 10, runoff: 50 });
        pe.addStyle("translateX", [10, 0]);
        pe.scaleEffect = -1;
        expect(pe.scaleEffect).toBe(0);
        await settle();
        pe.setCoords(50, 0);
        step();
        // a runoff of 0 is a hard edge at a threshold of 0
        expect(pe.distanceFrom(el)).toBe(0);
        expect(el.style.transform).toBe("translateX(0px)");
    });

    it("rejects an invalid value, keeping the old one", () =>
    {
        const pe = create(makeNode(0, 0), { scaleEffect: 2 });
        expect(() => { pe.scaleEffect = "2"; }).toThrow(TypeError);
        expect(() => { pe.scaleEffect = NaN; }).toThrow(RangeError);
        expect(() => { pe.scaleEffect = Infinity; }).toThrow(RangeError);
        expect(pe.scaleEffect).toBe(2);
        expect(() => new ProximityEffect(makeNode(0, 0), { scaleEffect: "big" })).toThrow(TypeError);
    });
});



describe("lifecycle", () =>
{
    it("destroy() keeps inline styles the page set after construction", async () =>
    {
        const el = makeNode(0, 0), bare = makeNode(50, 0);
        el.style.color = "blue";
        const pe = create([el, bare], { zIndex: true, touchDrag: true });
        pe.addStyle("translateX", [0, 100]);
        pe.addStyle("blur", [0, 4]);
        await settle();
        movePointer(0, 0);
        step();
        el.style.marginTop = "3px";
        bare.style.color = "red";
        pe.destroy();
        expect(el.style.cssText).toBe("color: blue; margin-top: 3px;");
        expect(bare.style.cssText).toBe("color: red;");
    });

    it("destroy() gives a property the page and the effect both set its original value", async () =>
    {
        const el = makeNode(0, 0);
        el.style.transform = "rotate(5deg)";
        const pe = create(el);
        pe.addStyle("translateX", [0, 100]);
        await settle();
        movePointer(0, 0);
        step();
        pe.destroy();
        expect(el.style.cssText).toBe("transform: rotate(5deg);");
    });

    it("destroy() gives back !important with the original value", async () =>
    {
        const el = makeNode(0, 0);
        el.style.cssText = "opacity: 0.5 !important; --p: 2 !important;";
        const pe = create(el);
        pe.addStyle("opacity", [1, 0]);
        pe.addStyle({ rule: "--p" }, [1, 0]);
        await settle();
        movePointer(0, 0);
        step();
        pe.destroy();
        expect(el.style.getPropertyValue("opacity")).toBe("0.5");
        expect(el.style.getPropertyPriority("opacity")).toBe("important");
        expect(el.style.getPropertyValue("--p")).toBe("2");
        expect(el.style.getPropertyPriority("--p")).toBe("important");
    });

    it("destroy() leaves alone properties the effect already gave back", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el, { zIndex: true, touchDrag: true });
        pe.addStyle({ rule: "letterSpacing", unit: "px" }, [2, 0]);
        pe.addStyle("translateX", [0, 100]);
        await settle();
        movePointer(0, 0);
        step();
        pe.removeStyle("letterSpacing");
        pe.zIndex = false;
        pe.touchDrag = false;
        el.style.letterSpacing = "1px";
        el.style.zIndex = "7";
        el.style.touchAction = "none";
        pe.destroy();
        expect(el.style.cssText).toBe("letter-spacing: 1px; z-index: 7; touch-action: none;");
    });

    it("destroy() gives back z-index when every style was removed and one added again", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el, { zIndex: true });
        pe.addStyle("translateX", [0, 100]);
        pe.removeStyle("translateX");
        pe.addStyle("blur", [0, 4]);
        await settle();
        movePointer(0, 0);
        step();
        expect(el.style.zIndex).not.toBe("");
        pe.destroy();
        expect(el.hasAttribute("style")).toBe(false);
    });

    it("destroy() stops the loop, removes listeners and restores styles", async () =>
    {
        const el = makeNode(0, 0);
        el.style.color = "blue";
        const pe = create(el);
        pe.addStyle("translateX", [0, 100]);
        await settle();
        movePointer(0, 0);
        step();
        expect(el.style.transform).not.toBe("");

        const reflow = vi.fn();
        pe.addEventListener("reflow", reflow);
        pe.destroy();

        expect(pe.destroyed).toBe(true);
        expect(frames.size).toBe(0);
        expect(el.style.cssText).toBe("color: blue;");
        movePointer(99, 99);
        expect(pe.pointer).toEqual({ x: 0, y: 0 });
        document.dispatchEvent(new Event("scroll"));
        window.dispatchEvent(new Event("resize"));
        step();
        expect(reflow).not.toHaveBeenCalled();

        expect(() => pe.destroy()).not.toThrow();
        expect(() => pe.resume()).toThrow(Error);
        // nothing can touch the nodes or start listening again
        expect(() => { pe.nodes = [el, makeNode(0, 0)]; }).toThrow(Error);
        expect(() => pe.addStyle("blur", [0, 1])).toThrow(Error);
        expect(() => pe.removeStyle("translateX")).toThrow(Error);
        expect(() => pe.updateStyle("translateX", [0, 1])).toThrow(Error);
        expect(() => pe.setCenterPoints()).toThrow(Error);
        expect(pe.nodes).toEqual([el]);
        expect(pe.styles).toHaveLength(1);
        pe.update();
        expect(el.style.cssText).toBe("color: blue;");
    });

    it("pause() and resume() stop and restart the loop", async () =>
    {
        const pe = create(makeNode(0, 0));
        await settle();
        expect(frames.size).toBe(1);
        pe.pause();
        expect(pe.paused).toBe(true);
        expect(frames.size).toBe(0);
        pe.resume();
        expect(pe.paused).toBe(false);
        expect(frames.size).toBe(1);
        pe.resume();
        expect(frames.size).toBe(1);
    });

    it("stays paused through initialisation if paused first", async () =>
    {
        const pe = create(makeNode(0, 0));
        pe.pause();
        await settle();
        expect(frames.size).toBe(0);
        pe.resume();
        expect(frames.size).toBe(1);
    });

    it("multiple instances keep their listeners separate", async () =>
    {
        const a = create(makeNode(0, 0));
        const b = create(makeNode(0, 0));
        await settle();
        a.destroy();
        movePointer(7, 8);
        expect(a.pointer).toBeNull();
        expect(b.pointer).toEqual({ x: 7, y: 8 });
    });

    it("FPS throttles the one animation clock instead of adding a timer", async () =>
    {
        const setInterval = vi.spyOn(window, "setInterval");
        const pe = create(makeNode(0, 0), { FPS: 30 });
        const redraw = vi.fn();
        pe.addEventListener("redraw", redraw);
        await settle();
        for (let i=0; i<6; i++)
        {
            movePointer(i*10, 0);
            step(1000/60);
        }
        expect(redraw).toHaveBeenCalledTimes(3);
        expect(setInterval).not.toHaveBeenCalled();
        expect(frames.size).toBe(1);

        pe.FPS = null;
        movePointer(100, 0);
        step();
        movePointer(110, 0);
        step();
        expect(redraw).toHaveBeenCalledTimes(5);
    });

    it("follows the screen refresh for falsy FPS values and rejects invalid ones", () =>
    {
        const pe = create(makeNode(0, 0), { FPS: 30 });
        for (const value of [0, null, undefined, false])
        {
            pe.FPS = 30;
            pe.FPS = value;
            expect(pe.FPS).toBeNull();
        }
        pe.FPS = 30;
        expect(() => { pe.FPS = "30"; }).toThrow(TypeError);
        for (const value of [-5, NaN, Infinity])
        {
            expect(() => { pe.FPS = value; }).toThrow(RangeError);
        }
        expect(pe.FPS).toBe(30);
    });
});



describe("hardening", () =>
{
    const NUMERIC = ["threshold", "runoff", "attack", "decay", "tolerance", "offsetX", "offsetY", "jitter", "jitterX", "jitterY", "scaleEffect"];

    it("rejects non-numbers and non-finite numbers in every numeric setter, leaving the value unchanged", () =>
    {
        const pe = create(makeNode(0, 0));
        for (const key of NUMERIC)
        {
            const before = pe[key];
            expect(() => { pe[key] = "5"; }, key).toThrow(TypeError);
            expect(() => { pe[key] = null; }, key).toThrow(TypeError);
            expect(() => { pe[key] = NaN; }, key).toThrow(RangeError);
            expect(() => { pe[key] = Infinity; }, key).toThrow(RangeError);
            expect(() => { pe[key] = -Infinity; }, key).toThrow(RangeError);
            expect(pe[key], key).toBe(before);
        }
    });

    it("rejects invalid numeric params at construction", () =>
    {
        for (const key of NUMERIC)
        {
            expect(() => new ProximityEffect(makeNode(0, 0), { [key]: "5" }), key).toThrow(TypeError);
            expect(() => new ProximityEffect(makeNode(0, 0), { [key]: NaN }), key).toThrow(RangeError);
        }
    });

    it("clamps numbers that are out of range", () =>
    {
        const pe = create(makeNode(0, 0), { threshold: -5, runoff: -1, attack: 2, decay: -1, tolerance: 5, jitter: -3 });
        expect(pe.threshold).toBe(0);
        expect(pe.runoff).toBe(0);
        expect(pe.attack).toBe(1);
        expect(pe.decay).toBe(0);
        expect(pe.tolerance).toBe(1);
        expect(pe.jitter).toBe(0);
    });

    it("requires real booleans for invert, zIndex and primeDistances", () =>
    {
        const pe = create(makeNode(0, 0));
        expect(() => { pe.invert = "false"; }).toThrow(TypeError);
        expect(() => { pe.zIndex = 1; }).toThrow(TypeError);
        expect(pe.invert).toBe(false);
        expect(() => new ProximityEffect(makeNode(0, 0), { primeDistances: "yes" })).toThrow(TypeError);
        expect(() => new ProximityEffect(makeNode(0, 0), { invert: 0 })).toThrow(TypeError);
    });

    it("leaves the style stack unchanged when addStyle fails", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el);
        pe.addStyle("translateX", [0, 10]);
        expect(() => pe.addStyle({ rule: "cssText", unit: "px" }, [0, 1])).toThrow(RangeError);
        expect(() => pe.addStyle("blur", [0, { value: 1, scatter: 1, scatterMethod: "bogus" }])).toThrow(RangeError);
        expect(pe.styles).toHaveLength(1);
        expect(pe.getNodeIndexData(0, "styles")).toHaveLength(1);
        await settle();
        step();
        expect(el.style.transform).toBe("translateX(10px)");
    });

    it("writes kebab-case custom properties", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el);
        pe.addStyle({ rule: "letter-spacing", unit: "px" }, [0, 4]);
        await settle();
        step();
        expect(el.style.letterSpacing).toBe("4px");
    });

    it("validates node indexes and reads only own data properties", () =>
    {
        const pe = create([makeNode(0, 0), makeNode(10, 0)]);
        expect(() => pe.getNodeIndexData("0", "distance")).toThrow(TypeError);
        for (const i of [-1, 2, 0.5, NaN])
        {
            expect(() => pe.getNodeIndexData(i, "distance"), String(i)).toThrow(RangeError);
            expect(() => pe.hasNodeIndexData(i, "distance"), String(i)).toThrow(RangeError);
        }
        expect(() => pe.distanceFromIndex(5)).toThrow(RangeError);
        expect(pe.getNodeIndexData(1, "constructor")).toBeUndefined();
        expect(pe.getNodeData(pe.nodes[0], "__proto__")).toBeUndefined();
        expect(pe.getNodeIndexData(0).node).toBe(pe.nodes[0]);
    });

    it("ignores unusable data-offsetx and data-offsety values", async () =>
    {
        const el = makeNode(0, 0);
        el.dataset.offsetx = "Infinity";
        el.dataset.offsety = "abc";
        const pe = create(el, { threshold: 0, runoff: 100 });
        await settle();
        pe.setCoords(50, 0);
        step();
        expect(pe.distanceFrom(el)).toBe(0.5);
    });
});



describe("zIndex", () =>
{
    it("leaves z-index alone by default", async () =>
    {
        const el = makeNode(0, 0);
        el.style.zIndex = "7";
        const pe = create(el);
        pe.addStyle("translateX", [0, 10]);
        await settle();
        pe.setCoords(0, 0);
        step();
        expect(pe.zIndex).toBe(false);
        expect(el.style.zIndex).toBe("7");
    });

    it("doesn't touch the nodes when turned off after destroy()", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el, { zIndex: true });
        pe.addStyle("translateX", [0, 10]);
        await settle();
        step();
        pe.destroy();
        el.style.zIndex = "5";
        pe.zIndex = false;
        expect(el.style.zIndex).toBe("5");
    });

    it("sets z-index from distance when enabled, and restores it when turned off", async () =>
    {
        const near = makeNode(0, 0);
        const far  = makeNode(200, 0);
        far.style.zIndex = "7";
        const pe = create([near, far], { zIndex: true, runoff: 100 });
        pe.addStyle("translateX", [0, 10]);
        await settle();
        pe.setCoords(0, 0);
        step();
        expect(near.style.zIndex).toBe("1000");
        expect(far.style.zIndex).toBe("0");

        pe.zIndex = false;
        expect(near.style.zIndex).toBe("");
        expect(far.style.zIndex).toBe("7");
        step();
        expect(far.style.zIndex).toBe("7");
    });

    it("restores z-index when the last style is removed", async () =>
    {
        const el = makeNode(0, 0);
        el.style.zIndex = "3";
        const pe = create(el, { zIndex: true });
        pe.addStyle("translateX", [0, 10]);
        await settle();
        pe.setCoords(0, 0);
        step();
        expect(el.style.zIndex).toBe("1000");
        pe.removeStyle("translateX");
        expect(el.style.zIndex).toBe("3");
    });
});



describe("perspective", () =>
{
    it("puts perspective() in front of the transform functions", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el, { perspective: 500 });
        pe.addStyle("rotateX", [45, 0]);
        pe.addStyle("translateZ", [20, 0]);
        await settle();
        pe.setCoords(0, 0);
        step();
        expect(pe.perspective).toBe(500);
        expect(el.style.transform).toBe("perspective(500px) rotateX(45deg) translateZ(20px)");
    });

    it("is left out of other properties, and off by default", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el, { perspective: 500 });
        pe.addStyle("blur", [4, 0]);
        await settle();
        step();
        expect(el.style.filter).toBe("blur(0px)");
        expect(el.style.transform).toBe("");

        const other = makeNode(0, 0);
        const plain = create(other);
        plain.addStyle("translateZ", [20, 0]);
        await settle();
        step();
        expect(plain.perspective).toBeNull();
        expect(other.style.transform).toBe("translateZ(0px)");
    });

    it("rewrites resting nodes when it changes, and turns off for falsy values", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el);
        pe.addStyle("translateZ", [20, 0]);
        await settle();
        step();
        pe.perspective = 300;
        step();
        expect(el.style.transform).toBe("perspective(300px) translateZ(0px)");

        for (const value of [null, undefined, false, 0])
        {
            pe.perspective = 300;
            pe.perspective = value;
            expect(pe.perspective).toBeNull();
        }
        step();
        expect(el.style.transform).toBe("translateZ(0px)");
    });

    it("rejects invalid values and keeps the old one", () =>
    {
        const pe = create(makeNode(0, 0), { perspective: 400 });
        expect(() => { pe.perspective = "400"; }).toThrow(TypeError);
        for (const value of [-1, NaN, Infinity])
        {
            expect(() => { pe.perspective = value; }).toThrow(RangeError);
        }
        expect(pe.perspective).toBe(400);
        expect(() => create(makeNode(0, 0), { perspective: -5 })).toThrow(RangeError);
    });
});



describe("perspectiveOrigin", () =>
{
    // a parent at (left, top), size w x h, holding nodes centred on the given points
    function group(left, top, w, h, points)
    {
        const parent = document.createElement("div");
        parent.getBoundingClientRect = () => ({ left, top, right: left+w, bottom: top+h, width: w, height: h, x: left, y: top });
        document.body.append(parent);
        const nodes = points.map(([x, y]) => { const el = makeNode(x, y); parent.append(el); return el; });
        return { parent, nodes };
    }

    it("puts the parent's perspective-origin at the centre of the nodes", async () =>
    {
        // nodes span 0-100 x 0-50, in the top-left of a 400 x 1000 parent
        const { parent, nodes } = group(0, 0, 400, 1000, [[5, 5], [95, 45]]);
        parent.style.perspectiveOrigin = "10px 20px";
        const pe = create(nodes, { perspectiveOrigin: true });
        expect(parent.style.perspectiveOrigin).toBe("10px 20px");
        await settle();
        expect(pe.perspectiveOrigin).toBe(true);
        expect(parent.style.perspectiveOrigin).toBe("12.5% 2.5%");

        pe.perspectiveOrigin = false;
        expect(parent.style.perspectiveOrigin).toBe("10px 20px");
    });

    it("follows the nodes when they're measured again", async () =>
    {
        const { parent, nodes } = group(0, 0, 400, 400, [[100, 100]]);
        const pe = create(nodes, { perspectiveOrigin: true });
        await settle();
        expect(parent.style.perspectiveOrigin).toBe("25% 25%");
        nodes[0].getBoundingClientRect = () => boxAt(200, 300);
        pe.setCenterPoints();
        expect(parent.style.perspectiveOrigin).toBe("50% 75%");
    });

    it("leaves parents alone by default, and gives the parent back on destroy()", async () =>
    {
        const { parent, nodes } = group(0, 0, 400, 400, [[100, 100]]);
        const pe = create(nodes);
        await settle();
        expect(pe.perspectiveOrigin).toBe(false);
        expect(parent.style.perspectiveOrigin).toBe("");

        pe.perspectiveOrigin = true;
        step();
        expect(parent.style.perspectiveOrigin).toBe("25% 25%");
        pe.destroy();
        expect(parent.getAttribute("style")).toBe("");
        pe.perspectiveOrigin = false;
        pe.perspectiveOrigin = true;
        expect(parent.style.perspectiveOrigin).toBe("");
    });

    it("warns and sets nothing when the nodes have different parents", async () =>
    {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const a = group(0, 0, 400, 400, [[100, 100]]),
              b = group(0, 0, 400, 400, [[300, 300]]);
        const pe = create([...a.nodes, ...b.nodes], { perspectiveOrigin: true });
        await settle();
        step();
        expect(warn).toHaveBeenCalledOnce();
        expect(warn.mock.calls[0][0]).toMatch(/perspectiveOrigin/);
        expect(a.parent.style.perspectiveOrigin).toBe("");
        expect(b.parent.style.perspectiveOrigin).toBe("");

        // narrowing the nodes to one parent starts using it
        pe.nodes = b.nodes;
        step();
        expect(b.parent.style.perspectiveOrigin).toBe("75% 75%");
        // and moving to another gives the first one back
        pe.nodes = a.nodes;
        expect(b.parent.style.perspectiveOrigin).toBe("");
        step();
        expect(a.parent.style.perspectiveOrigin).toBe("25% 25%");
        expect(warn).toHaveBeenCalledOnce();
    });

    it("requires a boolean", () =>
    {
        const pe = create(makeNode(0, 0));
        expect(() => { pe.perspectiveOrigin = 1; }).toThrow(TypeError);
        expect(pe.perspectiveOrigin).toBe(false);
    });
});



describe("performance", () =>
{
    // settle the loop: draw frames until it stops asking for more
    function runUntilIdle(limit = 100)
    {
        let count = 0;
        while (frames.size>0 && count<limit)
        {
            step();
            count++;
        }
        return count;
    }

    it("stops the loop once every node has settled, and wakes on pointer movement", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el, { attack: 0.5, decay: 0.5 });
        pe.addStyle("translateX", [0, 100]);
        await settle();
        movePointer(1000, 0);
        runUntilIdle();
        movePointer(0, 0);
        const count = runUntilIdle();
        expect(count).toBeGreaterThan(2);
        expect(count).toBeLessThan(100);
        expect(frames.size).toBe(0);
        expect(translateOf(el)).toBe(0);

        movePointer(50, 0);
        expect(frames.size).toBe(1);
        runUntilIdle();
        expect(translateOf(el)).toBe(50);
    });

    it("draws no frames while idle", async () =>
    {
        const pe = create(makeNode(0, 0));
        const redraw = vi.fn();
        pe.addEventListener("redraw", redraw);
        await settle();
        runUntilIdle();
        redraw.mockClear();
        step();
        step();
        expect(redraw).not.toHaveBeenCalled();
    });

    it("wakes when a setting that changes the output is set", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el, { runoff: 100 });
        pe.addStyle("translateX", [0, 100]);
        await settle();
        pe.setCoords(50, 0);
        runUntilIdle();
        expect(translateOf(el)).toBe(50);

        const changes = [
            [() => { pe.threshold = 25; }, 25],
            [() => { pe.runoff = 50; }, 50],
            [() => { pe.invert = true; }, 50],
            [() => { pe.direction = "vertical"; }, 100],
            // centre moves to y -60: (60 - 25) / 50 = 0.7, inverted
            [() => { pe.offsetY = 60; }, 30],
            [() => { pe.setCoords(0, -60); }, 100],
        ];
        for (const [change, expected] of changes)
        {
            change();
            expect(frames.size).toBe(1);
            runUntilIdle();
            expect(translateOf(el)).toBeCloseTo(expected, 10);
        }
    });

    it("rewrites every node when the style stack changes, even if nothing moved", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el);
        pe.addStyle("translateX", [0, 100]);
        await settle();
        pe.setCoords(0, 0);
        runUntilIdle();

        pe.addStyle("rotate", [0, 90]);
        expect(frames.size).toBe(1);
        runUntilIdle();
        expect(el.style.transform).toBe("translateX(0px) rotate(0deg)");

        pe.removeStyle("translateX");
        runUntilIdle();
        expect(el.style.transform).toBe("rotate(0deg)");
    });

    it("keeps running while following a target element, which can move without an event", async () =>
    {
        const target = makeNode(0, 0);
        const pe = create(makeNode(0, 0), { target });
        await settle();
        for (let i=0; i<5; i++)
        {
            step();
        }
        expect(frames.size).toBe(1);
        pe.clearTarget();
        runUntilIdle();
        expect(frames.size).toBe(0);
    });

    it("skips drawing while a followed target stays still, and draws when it moves", async () =>
    {
        let at = 0;
        const target = makeNode(0, 0);
        target.getBoundingClientRect = () => boxAt(at, 0);
        const el = makeNode(0, 0);
        const pe = create(el, { target });
        pe.addStyle("translateX", [0, 100]);
        await settle();
        runUntilIdle(5);
        const update = vi.fn();
        pe.addEventListener("beforeupdate", update);
        const redraw = vi.fn();
        pe.addEventListener("redraw", redraw);

        step();
        step();
        expect(update).not.toHaveBeenCalled();
        expect(redraw).not.toHaveBeenCalled();
        expect(frames.size).toBe(1);

        at = 50;
        step();
        expect(update).toHaveBeenCalledOnce();
        expect(translateOf(el)).toBe(50);
        // one more frame confirms nothing is still easing, then it rests again
        step();
        step();
        expect(update).toHaveBeenCalledTimes(2);
    });

    it("still draws for other changes while following a still target", async () =>
    {
        const target = makeNode(0, 0);
        const el = makeNode(50, 0);
        const pe = create(el, { target });
        pe.addStyle("translateX", [0, 100]);
        await settle();
        runUntilIdle(5);
        pe.runoff = 200;
        step();
        expect(translateOf(el)).toBe(25);
    });

    it("stops following the target while coordinates are set", async () =>
    {
        const target = makeNode(0, 0);
        const pe = create(makeNode(0, 0), { target });
        await settle();
        pe.setCoords(100, 100);
        runUntilIdle();
        expect(frames.size).toBe(0);
        pe.clearCoords();
        step();
        step();
        expect(frames.size).toBe(1);
    });

    it("only writes styles for nodes whose distance changed", async () =>
    {
        const near = makeNode(0, 0), far = makeNode(1000, 0);
        const pe = create([near, far], { runoff: 100 });
        pe.addStyle("translateX", [0, 100]);
        await settle();
        movePointer(0, 0);
        runUntilIdle();
        expect(translateOf(far)).toBe(100);

        far.style.transform = "none";
        movePointer(10, 0);
        runUntilIdle();
        expect(translateOf(near)).toBe(10);
        // still out of range, so it wasn't written
        expect(far.style.transform).toBe("none");
    });

    it("measures every node in one pass, with layout-moving styles taken off", async () =>
    {
        const nodes = [makeNode(0, 0), makeNode(50, 0)];
        nodes[0].style.transform = "rotate(1deg)";
        const log = [];
        for (const el of nodes)
        {
            const rect = el.getBoundingClientRect;
            el.getBoundingClientRect = () => { log.push(nodes.map(n => n.style.transform)); return rect(); };
        }
        const pe = create(nodes);
        pe.addStyle("translateX", [0, 100]);
        await settle();
        pe.setCoords(0, 0);
        step();
        expect(nodes.map(translateOf)).toEqual([0, 50]);

        log.length = 0;
        const cssText = vi.spyOn(CSSStyleDeclaration.prototype, "cssText", "set");
        pe.setCenterPoints();
        // every node is back to its original transform before any is measured
        expect(log).toEqual([["rotate(1deg)", ""], ["rotate(1deg)", ""]]);
        expect(cssText).not.toHaveBeenCalled();
        expect(nodes.map(translateOf)).toEqual([0, 50]);
    });

    it("measures without touching the nodes when the styles can't move them", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el);
        pe.addStyle("blur", [0, 4]);
        pe.addStyle("opacity", [100, 50]);
        await settle();
        step();
        const rect = el.getBoundingClientRect;
        let filter;
        el.getBoundingClientRect = () => { filter = el.style.filter; return rect(); };
        pe.setCenterPoints();
        expect(filter).toBe("blur(4px) opacity(50%)");
    });

    it("shifts nodes by the page scroll instead of remeasuring them", async () =>
    {
        const el = makeNode(100, 100);
        const pe = create(el, { runoff: 100 });
        await settle();
        pe.setCoords(100, 100);
        step();
        expect(pe.distanceFrom(el)).toBe(0);

        const measure = vi.spyOn(el, "getBoundingClientRect");
        const reflow = vi.fn();
        pe.addEventListener("reflow", reflow);
        vi.spyOn(window, "scrollY", "get").mockReturnValue(50);
        document.dispatchEvent(new Event("scroll"));
        expect(frames.size).toBe(1);
        step();
        expect(measure).not.toHaveBeenCalled();
        expect(reflow).not.toHaveBeenCalled();
        expect(pe.getNodeIndexData(0, "center")).toEqual({ x: 100, y: 50 });
        expect(pe.distanceFrom(el)).toBe(0.5);
    });

    it("remeasures fixed and sticky nodes, and only them, when the page scrolls", async () =>
    {
        const bar = document.createElement("nav");
        bar.style.position = "fixed";
        document.body.append(bar);
        const pinned = makeNode(0, 0), sticky = makeNode(0, 0), flow = makeNode(0, 0);
        bar.append(pinned);
        sticky.style.position = "sticky";
        const pe = create([pinned, sticky, flow]);
        await settle();

        const measured = [pinned, sticky, flow].map(el => vi.spyOn(el, "getBoundingClientRect"));
        const reflow = vi.fn();
        pe.addEventListener("reflow", reflow);
        vi.spyOn(window, "scrollY", "get").mockReturnValue(30);
        document.dispatchEvent(new Event("scroll"));
        step();
        expect(measured.map(spy => spy.mock.calls.length)).toEqual([1, 1, 0]);
        // they're pinned, so they didn't move
        expect(reflow).not.toHaveBeenCalled();
        expect(pe.getNodeData(pinned, "center").y).toBe(0);
        expect(pe.getNodeData(flow, "center").y).toBe(-30);
    });

    it("takes a controlled parent's transform off while remeasuring a sticky node inside it", async () =>
    {
        const card = makeNode(0, 0);
        const sticky = document.createElement("div");
        sticky.style.position = "sticky";
        card.append(sticky);
        // the child moves with the card's current translateX
        sticky.getBoundingClientRect = () => boxAt(translateOf(card) ?? 0, 0);
        const pe = create([card, sticky]);
        pe.addStyle("translateX", [0, 100]);
        await settle();
        movePointer(1000, 0);
        step();
        expect(translateOf(card)).toBe(100);

        const measured = [card, sticky].map(el => vi.spyOn(el, "getBoundingClientRect"));
        vi.spyOn(window, "scrollY", "get").mockReturnValue(30);
        document.dispatchEvent(new Event("scroll"));
        step();
        expect(measured.map(spy => spy.mock.calls.length)).toEqual([1, 1]);
        expect(pe.getNodeData(sticky, "center").x).toBe(0);
        // the card was measured at the new scroll, so it isn't shifted by it again
        expect(pe.getNodeData(card, "center").y).toBe(0);
        expect(translateOf(card)).toBe(100);
    });

    it("remeasures every node after a page scroll when layout styles could move the pinned ones", async () =>
    {
        const sticky = makeNode(0, 0), flow = makeNode(0, 0);
        sticky.style.position = "sticky";
        const pe = create([sticky, flow]);
        pe.addStyle({ rule: "width", unit: "px" }, [20, 10]);
        await settle();
        const measured = [sticky, flow].map(el => vi.spyOn(el, "getBoundingClientRect"));
        vi.spyOn(window, "scrollY", "get").mockReturnValue(30);
        document.dispatchEvent(new Event("scroll"));
        step();
        expect(measured.map(spy => spy.mock.calls.length)).toEqual([1, 1]);
    });

    it("doesn't remeasure every node after a page scroll for a custom property", async () =>
    {
        const sticky = makeNode(0, 0), flow = makeNode(0, 0);
        sticky.style.position = "sticky";
        const pe = create([sticky, flow]);
        pe.addStyle({ rule: "--p" }, [1, 0]);
        await settle();
        const measured = [sticky, flow].map(el => vi.spyOn(el, "getBoundingClientRect"));
        vi.spyOn(window, "scrollY", "get").mockReturnValue(30);
        document.dispatchEvent(new Event("scroll"));
        step();
        expect(measured.map(spy => spy.mock.calls.length)).toEqual([1, 0]);
    });

    it("knows any spelling of a paint-only property can't move the pinned nodes", async () =>
    {
        const sticky = makeNode(0, 0), flow = makeNode(0, 0);
        sticky.style.position = "sticky";
        const pe = create([sticky, flow]);
        pe.addStyle({ rule: "-webkit-filter", func: "blur", unit: "px" }, [0, 2]);
        pe.addStyle({ rule: "backdrop-filter", func: "blur", unit: "px" }, [0, 2]);
        await settle();
        const measured = [sticky, flow].map(el => vi.spyOn(el, "getBoundingClientRect"));
        vi.spyOn(window, "scrollY", "get").mockReturnValue(30);
        document.dispatchEvent(new Event("scroll"));
        step();
        expect(measured.map(spy => spy.mock.calls.length)).toEqual([1, 0]);
    });

    it("ignores scrolling in containers that hold none of its nodes", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el);
        await settle();
        runUntilIdle();
        const other = document.createElement("div");
        document.body.append(other);
        other.dispatchEvent(new Event("scroll"));
        expect(frames.size).toBe(0);
        expect(pe.paused).toBe(false);
    });

    describe("shadow DOM", () =>
    {
        // a host in the page, a scrolling box inside its shadow root, and a node in the box
        function shadowNode(parent = document.body)
        {
            const host = document.createElement("div");
            parent.append(host);
            const root = host.attachShadow({ mode: "closed" });
            const box = document.createElement("div");
            root.append(box);
            const el = makeNode(0, 0);
            box.append(el);
            return { host, root, box, el };
        }

        // scroll events don't bubble or leave their shadow root
        const scroll = el => el.dispatchEvent(new Event("scroll"));

        it("remeasures when a container inside a shadow root scrolls", async () =>
        {
            const { box, el } = shadowNode();
            create(el);
            await settle();
            runUntilIdle();
            const measure = vi.spyOn(el, "getBoundingClientRect");
            scroll(box);
            step();
            expect(measure).toHaveBeenCalledOnce();
        });

        it("remeasures when a page container scrolls a host whose shadow root holds a node", async () =>
        {
            const outer = document.createElement("div");
            document.body.append(outer);
            const { el } = shadowNode(outer);
            create(el);
            await settle();
            runUntilIdle();
            const measure = vi.spyOn(el, "getBoundingClientRect");
            scroll(outer);
            step();
            expect(measure).toHaveBeenCalledOnce();
        });

        it("listens through nested shadow roots", async () =>
        {
            const outer = shadowNode();
            const inner = shadowNode(outer.box);
            create(inner.el);
            await settle();
            runUntilIdle();
            const measure = vi.spyOn(inner.el, "getBoundingClientRect");
            scroll(outer.box);
            step();
            expect(measure).toHaveBeenCalledOnce();
        });

        it("stops listening in shadow roots that no longer hold a node, and on destroy", async () =>
        {
            const a = shadowNode(), b = shadowNode();
            const pe = create(a.el);
            await settle();
            pe.nodes = [b.el];
            runUntilIdle();
            scroll(a.box);
            expect(frames.size).toBe(0);
            scroll(b.box);
            expect(frames.size).toBe(1);
            pe.destroy();
            frames.clear();
            scroll(b.box);
            expect(frames.size).toBe(0);
        });
    });

    it("batches resize and container scroll events into one measurement on the next frame", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el);
        await settle();
        runUntilIdle();

        const measure = vi.spyOn(el, "getBoundingClientRect").mockReturnValue(boxAt(20, 0));
        const reflow = vi.fn();
        pe.addEventListener("reflow", reflow);
        const timer = vi.spyOn(window, "setTimeout");

        window.dispatchEvent(new Event("resize"));
        window.dispatchEvent(new Event("resize"));
        // scrolling inside a container doesn't bubble, but is still seen
        const box = document.createElement("div");
        document.body.append(box);
        box.append(el);
        box.dispatchEvent(new Event("scroll"));

        expect(measure).not.toHaveBeenCalled();
        expect(frames.size).toBe(1);
        step();
        expect(measure).toHaveBeenCalledOnce();
        expect(reflow).toHaveBeenCalledOnce();
        expect(timer).not.toHaveBeenCalled();
    });

    it("applies offsets and jitter without remeasuring", async () =>
    {
        vi.spyOn(Math, "random").mockReturnValue(1);
        const el = makeNode(100, 100);
        const pe = create(el);
        await settle();
        const measure = vi.spyOn(el, "getBoundingClientRect");
        pe.offsetX = 10;
        pe.jitter = 10;
        expect(measure).not.toHaveBeenCalled();
        expect(pe.getNodeIndexData(0, "center")).toEqual({ x: 95, y: 105 });
    });

    it("measures nodes added later on the next frame", async () =>
    {
        const pe = create(makeNode(0, 0));
        await settle();
        runUntilIdle();
        const added = makeNode(40, 0);
        pe.nodes = [pe.nodes[0], added];
        expect(pe.getNodeData(added, "center")).toBeUndefined();
        pe.setCoords(0, 0);
        step();
        expect(pe.distanceFrom(added)).toBe(0.4);
    });

    describe("ResizeObserver", () =>
    {
        let observer;

        beforeEach(() =>
        {
            vi.stubGlobal("ResizeObserver", class
            {
                constructor(callback) { this.callback = callback; this.observed = new Set(); observer = this; }
                observe(el) { this.observed.add(el); }
                unobserve(el) { this.observed.delete(el); }
                disconnect() { this.observed.clear(); this.disconnected = true; }
            });
        });

        // the observer reports sizes after layout, in the same frame as the writes
        const report = (...targets) => observer.callback(targets.map(target => ({ target })));
        // as a browser does, report every element's size when observing begins
        const reportInitial = () => report(...observer.observed);

        it("observes the page and the nodes, and disconnects on destroy", async () =>
        {
            const a = makeNode(0, 0), b = makeNode(10, 0);
            const pe = create([a, b]);
            await settle();
            expect(observer.observed).toEqual(new Set([document.documentElement, a, b]));
            pe.nodes = [b];
            expect(observer.observed.has(a)).toBe(false);
            pe.destroy();
            expect(observer.disconnected).toBe(true);
        });

        it("observes the nodes by border box, so padding and border changes count", async () =>
        {
            const el = makeNode(0, 0);
            const observe = vi.spyOn(globalThis.ResizeObserver.prototype, "observe");
            create(el);
            await settle();
            expect(observe).toHaveBeenCalledWith(el, { box: "border-box" });
        });

        it("only starts observing the nodes that are new to the list", async () =>
        {
            const a = makeNode(0, 0), b = makeNode(10, 0);
            const pe = create(a);
            await settle();
            const observe = vi.spyOn(observer, "observe");
            pe.nodes = [a, b];
            expect(observe.mock.calls).toEqual([[b, { box: "border-box" }]]);
        });

        it("remeasures after an outside size change, dispatching reflow only if a node moved", async () =>
        {
            const el = makeNode(0, 0);
            const pe = create(el);
            await settle();
            reportInitial();
            runUntilIdle();
            const measure = vi.spyOn(el, "getBoundingClientRect");
            const reflow = vi.fn();
            pe.addEventListener("reflow", reflow);

            report(el);
            step();
            expect(measure).toHaveBeenCalledOnce();
            expect(reflow).not.toHaveBeenCalled();

            measure.mockReturnValue(boxAt(20, 0));
            report(document.documentElement);
            step();
            expect(measure).toHaveBeenCalledTimes(2);
            expect(reflow).toHaveBeenCalledOnce();
            expect(pe.getNodeIndexData(0, "center")).toEqual({ x: 20, y: 0 });
        });

        it("measures a size-changing effect once it settles, not while it eases", async () =>
        {
            const el = makeNode(0, 0);
            const pe = create(el, { attack: 0.5, decay: 0.5 });
            pe.addStyle({ rule: "width", unit: "px" }, [20, 10]);
            await settle();
            reportInitial();
            runUntilIdle();
            const measure = vi.spyOn(el, "getBoundingClientRect");

            pe.setCoords(0, 0);
            step();
            report(el);
            step();
            report(el);
            expect(measure).not.toHaveBeenCalled();

            expect(runUntilIdle()).toBeGreaterThan(0);
            expect(measure).toHaveBeenCalledOnce();
            expect(runUntilIdle()).toBe(0);
            expect(measure).toHaveBeenCalledOnce();
        });

        it("notices other code resizing a node in the same frame as the effect", async () =>
        {
            const a = makeNode(0, 0), b = makeNode(10, 0);
            const pe = create([a, b]);
            pe.addStyle({ rule: "width", unit: "px" }, [20, 10]);
            await settle();
            reportInitial();
            runUntilIdle();

            // the effect widens a, and other code widens it too, moving b
            pe.setCoords(0, 0);
            step();
            vi.spyOn(b, "getBoundingClientRect").mockReturnValue(boxAt(30, 0));
            report(a);
            runUntilIdle();
            expect(pe.getNodeIndexData(1, "center")).toEqual({ x: 30, y: 0 });
        });

        it("ignores size changes a custom property makes, in case the page lays out with it", async () =>
        {
            const el = makeNode(0, 0);
            const pe = create(el);
            pe.addStyle({ rule: "--w", unit: "px" }, [20, 10]);
            await settle();
            reportInitial();
            runUntilIdle();
            const measure = vi.spyOn(el, "getBoundingClientRect");

            pe.setCoords(0, 0);
            step();
            report(el);
            expect(runUntilIdle()).toBe(1);
            expect(measure).not.toHaveBeenCalled();
        });

        it("still counts a layout style's resizes alongside a custom property", async () =>
        {
            const el = makeNode(0, 0);
            const pe = create(el, { attack: 1, decay: 1 });
            pe.addStyle({ rule: "--p" }, [1, 0]);
            pe.addStyle({ rule: "width", unit: "px" }, [20, 10]);
            await settle();
            reportInitial();
            runUntilIdle();
            const measure = vi.spyOn(el, "getBoundingClientRect");

            pe.setCoords(0, 0);
            step();
            report(el);
            runUntilIdle();
            expect(measure).toHaveBeenCalled();
        });

        it("ignores a custom property's resize reported after a driver's later frame", async () =>
        {
            const el = makeNode(0, 0);
            const pe = create(el, { autoUpdate: false, attack: 1, decay: 1 });
            pe.addStyle({ rule: "--w", unit: "px" }, [20, 10]);
            await settle();
            reportInitial();
            let time = 1000;
            for (let i=0; i<3; i++) { pe.update(time += 16); }
            const measure = vi.spyOn(el, "getBoundingClientRect");

            // two frames before layout: the first writes, the second changes nothing
            pe.setCoords(0, 0);
            pe.update(time += 16);
            pe.update(time += 16);
            report(el);
            for (let i=0; i<3; i++) { pe.update(time += 16); }
            expect(measure).not.toHaveBeenCalled();
        });

        it("still counts nodes resized only by a transform", async () =>
        {
            const el = makeNode(0, 0);
            const pe = create(el);
            pe.addStyle("scale", [2, 1]);
            await settle();
            reportInitial();
            runUntilIdle();
            const measure = vi.spyOn(el, "getBoundingClientRect");
            pe.setCoords(0, 0);
            step();
            report(el);
            runUntilIdle();
            expect(measure).toHaveBeenCalledOnce();
        });

        it("waits for nodes to settle before remeasuring", async () =>
        {
            const el = makeNode(0, 0);
            const pe = create(el, { attack: 0.5 });
            pe.addStyle("translateX", [0, 100]);
            await settle();
            reportInitial();
            runUntilIdle();
            const measure = vi.spyOn(el, "getBoundingClientRect");

            pe.setCoords(0, 0);
            step();
            report(document.documentElement);
            step();
            step();
            expect(measure).not.toHaveBeenCalled();
            runUntilIdle();
            expect(measure).toHaveBeenCalledOnce();
        });

        it("measures straight away for a window resize, even while nodes are moving", async () =>
        {
            const el = makeNode(0, 0);
            const pe = create(el, { attack: 0.5 });
            pe.addStyle("translateX", [0, 100]);
            await settle();
            runUntilIdle();
            const measure = vi.spyOn(el, "getBoundingClientRect");
            pe.setCoords(0, 0);
            step();
            window.dispatchEvent(new Event("resize"));
            step();
            expect(measure).toHaveBeenCalledOnce();
        });

        it("skips the first report for each element, which only gives its starting size", async () =>
        {
            const a = makeNode(0, 0), b = makeNode(10, 0);
            const pe = create(a);
            await settle();
            const measure = vi.spyOn(a, "getBoundingClientRect");
            reportInitial();
            runUntilIdle();
            expect(measure).not.toHaveBeenCalled();

            // nodes added later are measured once, by the nodes setter
            pe.nodes = [a, b];
            reportInitial();
            runUntilIdle();
            expect(measure).toHaveBeenCalledOnce();

            // a node dropped and added back starts again
            pe.nodes = [b];
            pe.nodes = [a, b];
            reportInitial();
            runUntilIdle();
            expect(measure).toHaveBeenCalledTimes(2);
        });
    });

    it("stops while the page is hidden and remeasures when it's shown again", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el);
        await settle();
        expect(frames.size).toBe(1);

        const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
        document.dispatchEvent(new Event("visibilitychange"));
        expect(frames.size).toBe(0);
        movePointer(5, 5);
        expect(frames.size).toBe(0);

        visibility.mockReturnValue("visible");
        el.getBoundingClientRect = () => boxAt(20, 0);
        const reflow = vi.fn();
        pe.addEventListener("reflow", reflow);
        document.dispatchEvent(new Event("visibilitychange"));
        expect(frames.size).toBe(1);
        step();
        expect(reflow).toHaveBeenCalledOnce();
    });
});



describe("accessibility", () =>
{
    describe("pointer events", () =>
    {
        it("follows touch and pen as well as the mouse", async () =>
        {
            const el = makeNode(0, 0);
            const pe = create(el, { runoff: 100 });
            await settle();
            movePointer(50, 0, { pointerType: "touch" });
            step();
            expect(pe.distanceFrom(el)).toBe(0.5);
            movePointer(0, 25, { pointerType: "pen" });
            step();
            expect(pe.distanceFrom(el)).toBe(0.25);
        });

        it("starts following a touch on pointerdown", async () =>
        {
            const el = makeNode(0, 0);
            const pe = create(el, { runoff: 100 });
            await settle();
            document.dispatchEvent(new PointerEvent("pointerdown", { clientX: 0, clientY: 50, isPrimary: true, pointerType: "touch" }));
            step();
            expect(pe.pointer).toEqual({ x: 0, y: 50 });
            expect(pe.distanceFrom(el)).toBe(0.5);
        });

        it("ignores all but the primary pointer", async () =>
        {
            const pe = create(makeNode(0, 0));
            await settle();
            movePointer(10, 10);
            movePointer(90, 90, { isPrimary: false, pointerType: "touch" });
            expect(pe.pointer).toEqual({ x: 10, y: 10 });
        });

        it("no longer listens for mousemove", async () =>
        {
            const pe = create(makeNode(0, 0));
            await settle();
            document.dispatchEvent(new MouseEvent("mousemove", { clientX: 10, clientY: 10 }));
            expect(pe.pointer).toBeNull();
        });

        it("settles to rest when the pointer leaves the page", async () =>
        {
            const el = makeNode(0, 0);
            const pe = create(el, { decay: 0.5 });
            pe.addStyle("translateX", [0, 100]);
            await settle();
            movePointer(0, 0);
            step();
            expect(translateOf(el)).toBe(0);

            // moving between elements isn't leaving
            el.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, isPrimary: true, relatedTarget: document.body }));
            expect(pe.pointer).not.toBeNull();

            el.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, isPrimary: true, relatedTarget: null }));
            expect(pe.pointer).toBeNull();
            step();
            expect(translateOf(el)).toBe(50);
            for (let i=0; i<40; i++) step();
            expect(translateOf(el)).toBe(100);
            expect(frames.size).toBe(0);
        });

        it("ignores a secondary touch lifting off", async () =>
        {
            const pe = create(makeNode(0, 0));
            await settle();
            movePointer(10, 10);
            document.dispatchEvent(new PointerEvent("pointerout", { isPrimary: false, pointerType: "touch", relatedTarget: null }));
            expect(pe.pointer).toEqual({ x: 10, y: 10 });
        });

        it("settles to rest when the window loses focus", async () =>
        {
            const el = makeNode(0, 0);
            const pe = create(el);
            pe.addStyle("translateX", [0, 100]);
            await settle();
            movePointer(0, 0);
            step();
            window.dispatchEvent(new Event("blur"));
            expect(pe.pointer).toBeNull();
            step();
            expect(translateOf(el)).toBe(100);
        });

        it("removes the pointer listeners on destroy", async () =>
        {
            const pe = create(makeNode(0, 0));
            await settle();
            movePointer(10, 10);
            pe.destroy();
            movePointer(20, 20);
            document.dispatchEvent(new PointerEvent("pointerout", { isPrimary: true, relatedTarget: null }));
            window.dispatchEvent(new Event("blur"));
            expect(pe.pointer).toEqual({ x: 10, y: 10 });
        });
    });


    describe("pointerLeave", () =>
    {
        // a touch or pen lifting off: pointerout with nowhere to go
        const lift = (pointerType = "touch") =>
            document.dispatchEvent(new PointerEvent("pointerout", { isPrimary: true, pointerType, relatedTarget: null }));

        it("defaults to 'rest' and validates the mode", () =>
        {
            const pe = create(makeNode(0, 0));
            expect(pe.pointerLeave).toBe("rest");
            pe.pointerLeave = "hold";
            expect(pe.pointerLeave).toBe("hold");
            expect(create(makeNode(0, 0), { pointerLeave: "hold" }).pointerLeave).toBe("hold");
            for (const bad of ["Hold", "keep", "", null, 1])
            {
                expect(() => { pe.pointerLeave = bad; }).toThrow(RangeError);
            }
            expect(pe.pointerLeave).toBe("hold");
            expect(() => create(makeNode(0, 0), { pointerLeave: "keep" })).toThrow(RangeError);
        });

        it("keeps the point when a touch or pen lifts", async () =>
        {
            const el = makeNode(0, 0);
            const pe = create(el, { runoff: 100, pointerLeave: "hold" });
            pe.addStyle("translateX", [0, 100]);
            await settle();
            movePointer(50, 0, { pointerType: "touch" });
            step();
            lift("touch");
            expect(pe.pointer).toEqual({ x: 50, y: 0 });
            for (let i=0; i<5; i++) step();
            expect(pe.distanceFrom(el)).toBe(0.5);
            expect(translateOf(el)).toBe(50);

            movePointer(0, 25, { pointerType: "pen" });
            lift("pen");
            step();
            expect(pe.pointer).toEqual({ x: 0, y: 25 });
            expect(pe.distanceFrom(el)).toBe(0.25);
        });

        it("keeps the held point on the same spot on the page as it scrolls", async () =>
        {
            const flow = makeNode(0, 100);
            const bar = document.createElement("nav");
            bar.style.position = "fixed";
            document.body.append(bar);
            const pinned = makeNode(0, 100);
            bar.append(pinned);
            const pe = create([flow, pinned], { runoff: 100, pointerLeave: "hold" });
            await settle();
            movePointer(0, 100, { pointerType: "touch" });
            lift();
            step();
            expect(pe.distanceFrom(flow)).toBe(0);
            expect(pe.distanceFrom(pinned)).toBe(0);

            vi.spyOn(window, "scrollY", "get").mockReturnValue(50);
            document.dispatchEvent(new Event("scroll"));
            expect(frames.size).toBe(1);
            step();
            expect(pe.pointer).toEqual({ x: 0, y: 50 });
            // the held point and the page both moved up, the fixed node didn't
            expect(pe.distanceFrom(flow)).toBe(0);
            expect(pe.distanceFrom(pinned)).toBe(0.5);
        });

        it("still rests when a mouse leaves the page", async () =>
        {
            const el = makeNode(0, 0);
            const pe = create(el, { pointerLeave: "hold" });
            await settle();
            movePointer(10, 10);
            lift("mouse");
            expect(pe.pointer).toBeNull();
        });

        it("still rests when the window loses focus", async () =>
        {
            const el = makeNode(0, 0);
            const pe = create(el, { pointerLeave: "hold" });
            pe.addStyle("translateX", [0, 100]);
            await settle();
            movePointer(0, 0, { pointerType: "touch" });
            lift();
            step();
            expect(translateOf(el)).toBe(0);
            window.dispatchEvent(new Event("blur"));
            expect(pe.pointer).toBeNull();
            step();
            expect(translateOf(el)).toBe(100);
        });

        it("replaces the held point with the next pointer event", async () =>
        {
            const pe = create(makeNode(0, 0), { pointerLeave: "hold" });
            await settle();
            movePointer(10, 10, { pointerType: "touch" });
            lift();
            vi.spyOn(window, "scrollY", "get").mockReturnValue(50);
            document.dispatchEvent(new PointerEvent("pointerdown", { clientX: 30, clientY: 30, isPrimary: true, pointerType: "touch" }));
            expect(pe.pointer).toEqual({ x: 30, y: 30 });
            movePointer(40, 40);
            expect(pe.pointer).toEqual({ x: 40, y: 40 });
        });

        it("leaves 'rest' mode as it was", async () =>
        {
            const pe = create(makeNode(0, 0));
            await settle();
            movePointer(10, 10, { pointerType: "touch" });
            lift();
            expect(pe.pointer).toBeNull();
        });

        it("drops a held point when set back to 'rest'", async () =>
        {
            const el = makeNode(0, 0);
            const pe = create(el, { pointerLeave: "hold" });
            pe.addStyle("translateX", [0, 100]);
            await settle();
            movePointer(0, 0, { pointerType: "touch" });
            lift();
            step();
            expect(translateOf(el)).toBe(0);
            pe.pointerLeave = "rest";
            expect(pe.pointer).toBeNull();
            expect(frames.size).toBe(1);
            step();
            expect(translateOf(el)).toBe(100);
        });

        it("gives way to setCoords() and the target", async () =>
        {
            const el = makeNode(0, 0);
            const pe = create(el, { runoff: 100, pointerLeave: "hold" });
            await settle();
            movePointer(50, 0, { pointerType: "touch" });
            lift();
            pe.setCoords(0, 0);
            step();
            expect(pe.distanceFrom(el)).toBe(0);
            pe.clearCoords();
            step();
            expect(pe.distanceFrom(el)).toBe(0.5);
        });

        it("still rests under reduced motion 'rest'", async () =>
        {
            const query = fakeMotionQuery(false);
            const el = makeNode(0, 0);
            const pe = create(el, { pointerLeave: "hold" });
            pe.addStyle("translateX", [0, 100]);
            await settle();
            movePointer(0, 0, { pointerType: "touch" });
            lift();
            step();
            expect(translateOf(el)).toBe(0);
            query.set(true);
            step();
            expect(translateOf(el)).toBe(100);
        });
    });


    describe("touchDrag", () =>
    {
        it("defaults to false and validates the value", () =>
        {
            const pe = create(makeNode(0, 0));
            expect(pe.touchDrag).toBe(false);
            for (const bad of ["yes", 1, {}, document])
            {
                expect(() => { pe.touchDrag = bad; }).toThrow(TypeError);
            }
            pe.touchDrag = null;
            expect(pe.touchDrag).toBe(false);
            expect(() => create(makeNode(0, 0), { touchDrag: "stage" })).toThrow(TypeError);
        });

        it("leaves touch-action alone by default", () =>
        {
            const el = makeNode(0, 0);
            create(el);
            expect(el.style.touchAction).toBe("");
        });

        it("with true, claims drags on each node and gives them back", () =>
        {
            const a = makeNode(0, 0), b = makeNode(20, 0), c = makeNode(40, 0);
            b.style.touchAction = "none";
            const pe = create([a, b], { touchDrag: true });
            expect(pe.touchDrag).toBe(true);
            expect([a.style.touchAction, b.style.touchAction]).toEqual(["pinch-zoom", "pinch-zoom"]);

            // nodes that join get it, and nodes that leave get their own back
            pe.nodes = [a, c];
            expect(c.style.touchAction).toBe("pinch-zoom");
            expect(b.style.touchAction).toBe("none");

            pe.touchDrag = false;
            expect(a.style.touchAction).toBe("");
            expect(c.style.touchAction).toBe("");
            expect(a.hasAttribute("style")).toBe(true);
        });

        it("with an element, claims drags on it so the gaps count too", () =>
        {
            const stage = document.createElement("div");
            stage.style.touchAction = "pan-y";
            document.body.append(stage);
            const el = makeNode(0, 0);
            stage.append(el);
            const pe = create(el, { touchDrag: stage });
            expect(pe.touchDrag).toBe(stage);
            expect(stage.style.touchAction).toBe("pinch-zoom");
            expect(el.style.touchAction).toBe("");

            // switching gives the first element back
            const other = document.createElement("div");
            pe.touchDrag = other;
            expect(stage.style.touchAction).toBe("pan-y");
            expect(other.style.touchAction).toBe("pinch-zoom");

            pe.touchDrag = true;
            expect(other.style.touchAction).toBe("");
            expect(el.style.touchAction).toBe("pinch-zoom");

            pe.touchDrag = stage;
            expect(el.style.touchAction).toBe("");
            expect(stage.style.touchAction).toBe("pinch-zoom");
        });

        it("gives everything back on destroy", () =>
        {
            const stage = document.createElement("div");
            document.body.append(stage);
            const a = makeNode(0, 0), b = makeNode(20, 0);
            const onNodes = create(a, { touchDrag: true });
            const onStage = create(b, { touchDrag: stage });
            onNodes.destroy();
            onStage.destroy();
            expect(a.style.touchAction).toBe("");
            expect(stage.style.touchAction).toBe("");
            // and does nothing once destroyed
            onStage.touchDrag = stage;
            expect(stage.style.touchAction).toBe("");
        });
    });


    describe("reduced motion", () =>
    {
        it("defaults to 'rest' and validates the mode", () =>
        {
            const pe = create(makeNode(0, 0));
            expect(pe.reducedMotion).toBe("rest");
            for (const mode of ["snap", "ignore", "rest"])
            {
                pe.reducedMotion = mode;
                expect(pe.reducedMotion).toBe(mode);
            }
            expect(() => { pe.reducedMotion = "off"; }).toThrow(RangeError);
            expect(() => { pe.reducedMotion = true; }).toThrow(RangeError);
            expect(pe.reducedMotion).toBe("rest");
            expect(() => create(makeNode(0, 0), { reducedMotion: "none" })).toThrow(RangeError);
        });

        it("works without matchMedia", async () =>
        {
            vi.stubGlobal("matchMedia", undefined);
            const el = makeNode(0, 0);
            const pe = create(el, { runoff: 100 });
            await settle();
            movePointer(50, 0);
            step();
            expect(pe.motionReduced).toBe(false);
            expect(pe.distanceFrom(el)).toBe(0.5);
        });

        it("'rest' keeps nodes at rest and ignores the pointer, target and coords", async () =>
        {
            fakeMotionQuery(true);
            const el = makeNode(0, 0);
            const pe = create(el, { attack: 0.1, target: makeNode(0, 0) });
            pe.addStyle("translateX", [0, 100]);
            await settle();
            expect(pe.motionReduced).toBe(true);
            movePointer(0, 0);
            step();
            expect(translateOf(el)).toBe(100);
            pe.setCoords(0, 0);
            step();
            expect(translateOf(el)).toBe(100);
            // nothing to follow, so the loop rests even with a target set
            expect(frames.size).toBe(0);
        });

        it("'rest' with invert rests at the near value, as with nothing tracked", async () =>
        {
            fakeMotionQuery(true);
            const el = makeNode(0, 0);
            const pe = create(el, { invert: true });
            pe.addStyle("translateX", [0, 100]);
            await settle();
            movePointer(500, 500);
            step();
            expect(translateOf(el)).toBe(0);
        });

        it("'snap' follows the pointer without easing", async () =>
        {
            fakeMotionQuery(true);
            const el = makeNode(0, 0);
            const pe = create(el, { attack: 0.1, decay: 0.1, reducedMotion: "snap", primeDistances: true });
            pe.addStyle("translateX", [0, 100]);
            await settle();
            movePointer(50, 0);
            step();
            expect(translateOf(el)).toBe(50);
            movePointer(0, 0);
            step();
            expect(translateOf(el)).toBe(0);
            step();
            expect(frames.size).toBe(0);
        });

        it("'ignore' eases as normal", async () =>
        {
            fakeMotionQuery(true);
            const el = makeNode(0, 0);
            const pe = create(el, { attack: 0.5, reducedMotion: "ignore", primeDistances: true });
            pe.addStyle("translateX", [0, 100]);
            await settle();
            expect(pe.motionReduced).toBe(false);
            movePointer(0, 0);
            step();
            expect(translateOf(el)).toBe(50);
        });

        it("follows the preference as it changes", async () =>
        {
            const query = fakeMotionQuery(false);
            const el = makeNode(0, 0);
            const pe = create(el, { attack: 0.5, decay: 0.5 });
            pe.addStyle("translateX", [0, 100]);
            await settle();
            movePointer(0, 0);
            step();
            expect(translateOf(el)).toBe(0);

            // turning it on snaps straight to rest, without easing
            query.set(true);
            expect(pe.motionReduced).toBe(true);
            expect(frames.size).toBe(1);
            step();
            expect(translateOf(el)).toBe(100);

            // turning it off picks the pointer up again, eased
            query.set(false);
            step();
            expect(translateOf(el)).toBe(50);
        });

        it("changing reducedMotion while reduced takes effect straight away", async () =>
        {
            fakeMotionQuery(true);
            const el = makeNode(0, 0);
            const pe = create(el);
            pe.addStyle("translateX", [0, 100]);
            await settle();
            movePointer(0, 0);
            step();
            expect(translateOf(el)).toBe(100);
            pe.reducedMotion = "snap";
            step();
            expect(translateOf(el)).toBe(0);
        });

        it("stops listening for preference changes on destroy", async () =>
        {
            const query = fakeMotionQuery(false);
            const pe = create(makeNode(0, 0));
            await settle();
            pe.destroy();
            query.set(true);
            expect(pe.motionReduced).toBe(false);
        });
    });


    it("only ever changes the nodes' style attribute", async () =>
    {
        const host = document.createElement("div");
        host.innerHTML = `<button aria-label="One" tabindex="0">One</button><a href="#" aria-hidden="false">Two</a><p hidden>Three</p>`;
        document.body.append(host);
        const nodes = [...host.children];
        nodes.forEach((el, i) => { el.getBoundingClientRect = () => boxAt(i*20, 0); });
        const before = host.innerHTML;

        const records = [];
        const observer = new MutationObserver(list => records.push(...list));
        observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });

        const pe = create(nodes, { runoff: 50, zIndex: true });
        pe.addStyle("opacity", [100, 40]);
        pe.addStyle("translateY", [-5, 0]);
        pe.addStyle({ rule: "letterSpacing", unit: "px" }, [2, 0]);
        await settle();
        for (let i=0; i<5; i++)
        {
            movePointer(i*10, 0);
            step();
        }
        pe.removeStyle("opacity");
        step();
        pe.destroy();
        await settle();
        observer.disconnect();
        records.push(...observer.takeRecords());

        expect(records.length).toBeGreaterThan(0);
        for (const record of records)
        {
            expect(record.type).toBe("attributes");
            expect(record.attributeName).toBe("style");
            expect(nodes).toContain(record.target);
        }
        // and destroy leaves the markup exactly as it was
        expect(host.innerHTML).toBe(before);
    });
});



// Easing today moves a node a fixed fraction of the way per drawn frame, so
// it depends on the refresh rate. These pin that, so moving to a time step
// changes nothing until it's asked for.
describe("easing per frame", () =>
{
    // the eased value after each frame, with frames ms apart
    async function easeAt(ms, count, params = {})
    {
        const pe = create(makeNode(50, 0), { attack: 0.5, decay: 0.25, ...params });
        pe.addStyle("translateX", [0, 100]);
        await settle();
        step(ms);
        pe.setCoords(50, 0);
        const values = [];
        for (let i=0; i<count; i++)
        {
            step(ms);
            values.push(pe.valueFromIndex(0));
        }
        return values;
    }

    it("approaches by attack each frame, the same at 60 Hz and 120 Hz", async () =>
    {
        const expected = [0.5, 0.25, 0.125, 0.0625];
        expect(await easeAt(1000/60, 4)).toEqual(expected);
        expect(await easeAt(1000/120, 4)).toEqual(expected);
    });

    it("so it eases twice as far in the same time at 120 Hz", async () =>
    {
        expect((await easeAt(1000/60, 3)).at(-1)).toBe(0.125);
        expect((await easeAt(1000/120, 6)).at(-1)).toBe(0.015625);
    });

    it("moves away by decay each frame", async () =>
    {
        const pe = create(makeNode(50, 0), { attack: 1, decay: 0.25 });
        pe.addStyle("translateX", [0, 100]);
        pe.setCoords(50, 0);
        await settle();
        step();
        expect(pe.valueFromIndex(0)).toBe(0);
        pe.clearCoords();
        const values = [];
        for (let i=0; i<3; i++)
        {
            step(1000/120);
            values.push(pe.valueFromIndex(0));
        }
        expect(values).toEqual([0.25, 0.4375, 0.578125]);
    });

    it("doesn't jump after a long gap, a hitch or a skipped FPS frame", async () =>
    {
        const pe = create(makeNode(50, 0), { attack: 0.5, FPS: 30 });
        pe.addStyle("translateX", [0, 100]);
        await settle();
        step(5000);
        pe.setCoords(50, 0);
        step(5000);
        expect(pe.valueFromIndex(0)).toBe(0.5);
        step(500);
        expect(pe.valueFromIndex(0)).toBe(0.25);
        // too soon for 30fps, so not drawn
        step(1000/60);
        expect(pe.valueFromIndex(0)).toBe(0.25);
        step(1000/60);
        expect(pe.valueFromIndex(0)).toBe(0.125);
    });

    it("is the same driven from outside", async () =>
    {
        const pe = create(makeNode(50, 0), { attack: 0.5, autoUpdate: false });
        pe.addStyle("translateX", [0, 100]);
        await settle();
        pe.update(0);
        pe.setCoords(50, 0);
        const values = [];
        for (const time of [1000/120, 1000/120*2, 5000, 5001])
        {
            pe.update(time);
            values.push(pe.valueFromIndex(0));
        }
        // a clock going backwards
        pe.update(0);
        values.push(pe.valueFromIndex(0));
        // and no clock
        pe.update();
        values.push(pe.valueFromIndex(0));
        expect(values).toEqual([0.5, 0.25, 0.125, 0.0625, 0.03125, 0.015625]);
    });
});



// easeBy "time" reads attack and decay as the step for a 60 Hz frame, scaled
// by each frame's time step, so easing takes the same time on any screen.
describe("easing by time", () =>
{
    // the eased value after each frame, with frames ms apart
    async function easeAt(ms, count, params = {})
    {
        const pe = create(makeNode(50, 0), { attack: 0.5, decay: 0.25, easeBy: "time", ...params });
        pe.addStyle("translateX", [0, 100]);
        await settle();
        step(ms);
        pe.setCoords(50, 0);
        const values = [];
        for (let i=0; i<count; i++)
        {
            step(ms);
            values.push(pe.valueFromIndex(0));
        }
        return values;
    }

    const closeTo = (values) => values.map(v => expect.closeTo(v, 10));

    it("doesn't ease faster when update() is called between frames", async () =>
    {
        const expected = await easeAt(16, 4);
        vi.spyOn(performance, "now").mockImplementation(() => now);
        const pe = create(makeNode(50, 0), { attack: 0.5, decay: 0.25, easeBy: "time" });
        pe.addStyle("translateX", [0, 100]);
        await settle();
        step(16);
        pe.setCoords(50, 0);
        const values = [];
        for (let i=0; i<4; i++)
        {
            // halfway to the next frame
            now += 8;
            if (i>0)
            {
                pe.update();
            }
            step(8);
            values.push(pe.valueFromIndex(0));
        }
        expect(values).toEqual(closeTo(expected));
    });

    it("is off by default, and checks its value", () =>
    {
        const pe = create(makeNode(0, 0));
        expect(pe.easeBy).toBe("frame");
        pe.easeBy = "time";
        expect(pe.easeBy).toBe("time");
        expect(() => { pe.easeBy = "seconds"; }).toThrow(RangeError);
        expect(pe.easeBy).toBe("time");
        expect(() => new ProximityEffect(makeNode(0, 0), { easeBy: true })).toThrow(RangeError);
        expect(create(makeNode(0, 0), { easeBy: null }).easeBy).toBe("frame");
    });

    it("is the same as easing by frame at 60 Hz", async () =>
    {
        expect(await easeAt(1000/60, 4)).toEqual(closeTo([0.5, 0.25, 0.125, 0.0625]));
    });

    it("matches over the same time at 60 Hz and 120 Hz", async () =>
    {
        // each 120 Hz frame is half a 60 Hz one
        const at60  = await easeAt(1000/60, 4),
              at120 = await easeAt(1000/120, 8);
        expect([at120[1], at120[3], at120[5], at120[7]]).toEqual(closeTo(at60));
        expect(at120[0]).toBeCloseTo(Math.SQRT1_2, 10);
    });

    it("eases at the same speed with an FPS limit", async () =>
    {
        // every other 60 Hz frame is drawn, as two 60 Hz frames' worth, so it
        // ends up where 60 Hz would
        const values = await easeAt(1000/60, 5, { FPS: 30 });
        expect(values).toEqual(closeTo([1, 0.25, 0.25, 0.0625, 0.0625]));
    });

    it("moves away by decay over time", async () =>
    {
        const pe = create(makeNode(50, 0), { attack: 1, decay: 0.25, easeBy: "time" });
        pe.addStyle("translateX", [0, 100]);
        pe.setCoords(50, 0);
        await settle();
        step();
        expect(pe.valueFromIndex(0)).toBe(0);
        pe.clearCoords();
        // two 120 Hz frames move as far as one 60 Hz frame
        step(1000/120);
        step(1000/120);
        expect(pe.valueFromIndex(0)).toBeCloseTo(0.25, 10);
        step(1000/120);
        step(1000/120);
        expect(pe.valueFromIndex(0)).toBeCloseTo(1 - 0.75**2, 10);
    });

    it("keeps invert symmetrical", async () =>
    {
        const plain    = await easeAt(1000/120, 3),
              inverted = await easeAt(1000/120, 3, { invert: true });
        expect(inverted).toEqual(closeTo(plain.map(v => 1-v)));
    });

    it("doesn't jump after a long gap or a hitch", async () =>
    {
        const pe = create(makeNode(50, 0), { attack: 0.5, easeBy: "time" });
        pe.addStyle("translateX", [0, 100]);
        await settle();
        step();
        step();
        expect(pe.resting).toBe(true);
        step(5000);
        pe.setCoords(50, 0);
        // the waking frame after resting for seconds is one 60 Hz frame
        step(5000);
        expect(pe.valueFromIndex(0)).toBeCloseTo(0.5, 10);
        // a hitch counts as 100ms at most: six 60 Hz frames
        step(500);
        expect(pe.valueFromIndex(0)).toBeCloseTo(0.5 * 0.5**6, 10);
    });

    it("follows a driver's clock", async () =>
    {
        const pe = create(makeNode(50, 0), { attack: 0.5, easeBy: "time", autoUpdate: false });
        pe.addStyle("translateX", [0, 100]);
        await settle();
        pe.update(0);
        pe.update(1);
        expect(pe.resting).toBe(true);
        pe.setCoords(50, 0);
        const values = [];
        // waking frame, two 60 Hz frames at once, and a hitch
        for (const time of [1000, 1000 + 2000/60, 5000])
        {
            pe.update(time);
            values.push(pe.valueFromIndex(0));
        }
        expect(values).toEqual(closeTo([0.5, 0.125, 0.125 * 0.5**6]));
    });

    it("still moves, and doesn't rest, on a frame drawn twice at the same time", async () =>
    {
        const pe = create(makeNode(50, 0), { attack: 0.5, easeBy: "time", autoUpdate: false });
        pe.addStyle("translateX", [0, 100]);
        await settle();
        pe.update(0);
        const rest = vi.fn();
        pe.addEventListener("rest", rest);
        pe.setCoords(50, 0);
        pe.update(100);
        const woken = pe.valueFromIndex(0);
        pe.update(100);
        expect(pe.valueFromIndex(0)).toBeLessThan(woken);
        expect(pe.resting).toBe(false);
        expect(rest).not.toHaveBeenCalled();
    });

    it("leaves attack 1 and 0 as they are", async () =>
    {
        expect(await easeAt(1000/120, 2, { attack: 1 })).toEqual([0, 0]);
        expect(await easeAt(1000/120, 2, { attack: 0 })).toEqual([1, 1]);
    });

    it("starts primeDistances from the far value and eases in", async () =>
    {
        const el = makeNode(0, 0);
        const pe = create(el, { attack: 0.5, easeBy: "time", primeDistances: true });
        pe.addStyle("translateX", [0, 100]);
        await settle();
        movePointer(0, 0);
        step(1000/60);
        expect(translateOf(el)).toBeCloseTo(50, 8);
        step(1000/60);
        expect(translateOf(el)).toBeCloseTo(25, 8);
    });

    it("doesn't ease with reduced motion 'snap'", async () =>
    {
        fakeMotionQuery(true);
        const el = makeNode(0, 0);
        const pe = create(el, { attack: 0.1, decay: 0.1, easeBy: "time", reducedMotion: "snap", primeDistances: true });
        pe.addStyle("translateX", [0, 100]);
        await settle();
        movePointer(50, 0);
        step(1000/120);
        expect(translateOf(el)).toBe(50);
        movePointer(0, 0);
        step(1000/120);
        expect(translateOf(el)).toBe(0);
    });
});


describe("instances sharing an element", () =>
{
    const sharedWarnings = (warn) => warn.mock.calls.filter(([message]) => /another instance/.test(message));

    function container(...nodes)
    {
        const parent = document.createElement("div");
        parent.getBoundingClientRect = () => boxAt(50, 50, 100);
        document.body.append(parent);
        parent.append(...nodes);
        return parent;
    }

    it("warns once, with the element, when a second instance takes on the same nodes", () =>
    {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const nodes = [makeNode(0, 0), makeNode(20, 0), makeNode(40, 0)];
        create(nodes);
        expect(sharedWarnings(warn)).toHaveLength(0);

        create(nodes);
        expect(sharedWarnings(warn)).toHaveLength(1);
        expect(sharedWarnings(warn)[0][1]).toBe(nodes[0]);
    });

    it("warns when the nodes setter brings in another instance's node, but only once per instance", () =>
    {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const a = makeNode(0, 0), b = makeNode(20, 0), c = makeNode(40, 0);
        create([a, b]);
        const second = create(c);
        expect(sharedWarnings(warn)).toHaveLength(0);

        second.nodes = [b, c];
        second.nodes = [a, b, c];
        expect(sharedWarnings(warn)).toHaveLength(1);
        expect(sharedWarnings(warn)[0][1]).toBe(b);

        // a third instance warns for itself
        create(a);
        expect(sharedWarnings(warn)).toHaveLength(2);
    });

    it("doesn't warn for one instance, or for instances on separate elements", () =>
    {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const pe = create([makeNode(0, 0), makeNode(20, 0)], { touchDrag: true });
        pe.nodes = [...pe.nodes, makeNode(40, 0)];
        create([makeNode(60, 0), makeNode(80, 0)], { touchDrag: true });
        expect(warn).not.toHaveBeenCalled();
    });

    it("doesn't warn when one instance's node is another's perspectiveOrigin parent (a wrapper)", () =>
    {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const inner   = makeNode(50, 50),
              wrapper = container(inner);
        container(wrapper);
        create(wrapper, { perspectiveOrigin: true });
        create(inner, { perspectiveOrigin: true });
        expect(warn).not.toHaveBeenCalled();
    });

    it("forgets elements an instance lets go of", () =>
    {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const a = makeNode(0, 0), b = makeNode(20, 0);

        create(a).destroy();
        create(a);
        expect(warn).not.toHaveBeenCalled();

        const first = create(b);
        first.nodes = makeNode(40, 0);
        create(b);
        expect(warn).not.toHaveBeenCalled();
    });

    it("forgets the nodes of a constructor that throws", () =>
    {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const node = makeNode(0, 0);
        expect(() => new ProximityEffect(node, { touchDrag: "yes" })).toThrow(TypeError);
        expect(() => new ProximityEffect(node, { perspectiveOrigin: 1 })).toThrow(TypeError);
        expect(node.getAttribute("style")).toBeNull();
        create(node);
        expect(warn).not.toHaveBeenCalled();
    });

    it("warns for a shared touchDrag element, and forgets it when let go", () =>
    {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const area = container();
        const first = create(makeNode(0, 0), { touchDrag: area });
        first.touchDrag = false;
        const second = create(makeNode(20, 0), { touchDrag: area });
        expect(warn).not.toHaveBeenCalled();

        first.touchDrag = area;
        expect(sharedWarnings(warn)).toHaveLength(1);
        expect(sharedWarnings(warn)[0][1]).toBe(area);

        first.destroy();
        second.destroy();
        warn.mockClear();
        create(makeNode(40, 0), { touchDrag: area });
        expect(warn).not.toHaveBeenCalled();
    });

    it("warns for a shared perspectiveOrigin parent, and forgets it when let go", () =>
    {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const a = makeNode(0, 0), b = makeNode(20, 0),
              parent = container(a, b);
        const first = create(a, { perspectiveOrigin: true });
        first.perspectiveOrigin = false;
        create(b, { perspectiveOrigin: true });
        expect(warn).not.toHaveBeenCalled();

        first.perspectiveOrigin = true;
        expect(sharedWarnings(warn)).toHaveLength(1);
        expect(sharedWarnings(warn)[0][1]).toBe(parent);
    });

    it("leaves a page with one instance writing what it did before", async () =>
    {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const node = makeNode(0, 0);
        const pe = create(node, { touchDrag: true });
        pe.addStyle("scale", [2, 1]);
        await settle();
        movePointer(0, 0);
        step();
        expect(node.style.transform).toBe("scale(2)");
        expect(node.style.touchAction).toBe("pinch-zoom");
        pe.destroy();
        expect(node.getAttribute("style")).toBeNull();
        expect(warn).not.toHaveBeenCalled();
    });
});



// Every instance on the page shares one animation frame, run in phases: all
// of them read the page before any of them writes to it.
describe("one frame for every instance", () =>
{
    // log each instance's loop events as "name:event"
    function logEvents(log, entries)
    {
        for (const [name, pe] of Object.entries(entries))
        {
            for (const type of ["wake", "beforeupdate", "redraw", "rest"])
            {
                pe.addEventListener(type, () => log.push(`${name}:${type}`));
            }
        }
    }

    // the frame after ready draws the nodes for the first time; the next finds nothing changed
    function settleFrames()
    {
        step();
        step();
    }

    it("asks for one animation frame for all the awake instances, and cancels it once they all rest", async () =>
    {
        const all = [0, 1, 2].map(i => create(makeNode(i*20, 0), { attack: 0.5 }));
        all.forEach(pe => pe.addStyle("translateX", [0, 100]));
        await settle();
        expect(frames.size).toBe(1);
        movePointer(0, 0);
        for (let i=0; i<40 && frames.size>0; i++)
        {
            step();
            expect(frames.size).toBeLessThanOrEqual(1);
        }
        expect(all.every(pe => pe.resting)).toBe(true);
        expect(frames.size).toBe(0);

        // pausing all but one keeps the frame; pausing the last cancels it
        movePointer(500, 0);
        all[0].pause();
        all[1].pause();
        expect(frames.size).toBe(1);
        all[2].pause();
        expect(frames.size).toBe(0);
    });

    it("reads the page scroll and the target before any instance writes a style", async () =>
    {
        const nodes  = [makeNode(0, 0), makeNode(20, 0), makeNode(40, 0), makeNode(60, 0)],
              target = makeNode(0, 0);
        create(nodes.slice(0, 2), { target, attack: 0.5 }).addStyle("translateX", [0, 100]);
        create(nodes.slice(2), { attack: 0.5 }).addStyle("translateX", [0, 100]);
        create(makeNode(80, 0), { target, attack: 0.5, pointerLeave: "hold" }).addStyle("translateX", [0, 100]);
        await settle();
        movePointer(0, 0);

        const styles = () => nodes.map(node => node.style.cssText);
        let start = styles(), reads = 0, late = 0;
        const check = () =>
        {
            reads++;
            if (styles().some((css, i) => css!==start[i]))
            {
                late++;
            }
        };
        const box = target.getBoundingClientRect;
        target.getBoundingClientRect = () => { check(); return box(); };
        vi.spyOn(window, "scrollX", "get").mockImplementation(() => { check(); return 0; });
        vi.spyOn(window, "scrollY", "get").mockImplementation(() => { check(); return 0; });

        for (let i=0; i<5; i++)
        {
            start = styles();
            step();
        }
        expect(reads).toBeGreaterThan(0);
        expect(nodes.every(node => node.style.transform!=="")).toBe(true);
        expect(late).toBe(0);
    });

    it("reads a target shared by two instances once per read phase", async () =>
    {
        const target = makeNode(0, 0), node = makeNode(0, 0);
        const a = create(node, { target }),
              b = create(makeNode(20, 0), { target });
        a.addStyle("translateX", [0, 100]);
        b.addStyle("translateX", [0, 100]);
        await settle();
        settleFrames();
        expect(a.resting && b.resting).toBe(true);

        const box = vi.spyOn(target, "getBoundingClientRect");
        // resting, following a still target: one read to see that it hasn't moved
        step();
        expect(box).toHaveBeenCalledTimes(1);

        // once it moves, one more read to draw with
        box.mockClear();
        box.mockReturnValue(boxAt(30, 0));
        step();
        expect(box).toHaveBeenCalledTimes(2);
        expect(a.distanceFrom(node)).not.toBe(0);
    });

    it("dispatches every instance's beforeupdate before any draws, and every redraw after", async () =>
    {
        const a = create(makeNode(0, 0), { attack: 0.5 }),
              b = create(makeNode(20, 0), { attack: 0.5 });
        a.addStyle("translateX", [0, 100]);
        b.addStyle("translateX", [0, 100]);
        await settle();
        settleFrames();
        const log = [];
        logEvents(log, { a, b });

        // a redraw listener sees the other instance's value for this frame
        const seen = [];
        a.addEventListener("redraw", () => seen.push(b.valueFromIndex(0)));

        movePointer(0, 0);
        step();
        expect(log).toEqual(["a:wake", "a:beforeupdate", "b:wake", "b:beforeupdate", "a:redraw", "b:redraw"]);
        expect(seen).toEqual([b.valueFromIndex(0)]);
        expect(seen[0]).not.toBeUndefined();
    });

    it("leaves out an instance another one's listener pauses or destroys, and draws it once resumed", async () =>
    {
        const nodes = [makeNode(0, 0), makeNode(20, 0), makeNode(40, 0)];
        const [a, b, c] = nodes.map(node => create(node));
        [a, b, c].forEach(pe => pe.addStyle("translateX", [0, 100]));
        await settle();
        settleFrames();
        const log = [];
        logEvents(log, { a, b, c });
        a.addEventListener("beforeupdate", () => { b.pause(); c.destroy(); }, { once: true });

        movePointer(0, 0);
        step();
        // b is paused before its turn in the same phase
        expect(log).toEqual(["a:wake", "a:beforeupdate", "a:redraw"]);
        expect(a.distanceFrom(nodes[0])).toBe(0);
        expect(b.distanceFrom(nodes[1])).toBe(1);

        b.resume();
        step();
        expect(b.distanceFrom(nodes[1])).not.toBe(1);
    });

    it("draws an instance another's redraw listener wakes in the next frame", async () =>
    {
        const nodeB = makeNode(20, 0);
        const a = create(makeNode(0, 0)),
              b = create(nodeB);
        a.addStyle("translateX", [0, 100]);
        b.addStyle("translateX", [0, 100]);
        await settle();
        settleFrames();
        expect(a.resting && b.resting).toBe(true);
        const log = [];
        logEvents(log, { a, b });
        a.addEventListener("redraw", () => b.setCoords(20, 0), { once: true });

        a.setCoords(0, 0);
        step();
        expect(log).toEqual(["a:wake", "a:beforeupdate", "a:redraw"]);
        expect(frames.size).toBe(1);
        // b asked for this frame first; a is still settling
        step();
        expect(log.slice(3, 6)).toEqual(["b:wake", "b:beforeupdate", "a:beforeupdate"]);
        expect(b.distanceFrom(nodeB)).toBe(0);
    });

    it("doesn't let one instance's FPS slow another down", async () =>
    {
        const slow = create(makeNode(0, 0), { attack: 0.1, FPS: 30 }),
              fast = create(makeNode(20, 0), { attack: 0.1 });
        await settle();
        settleFrames();
        let slowFrames = 0, fastFrames = 0;
        slow.addEventListener("redraw", () => slowFrames++);
        fast.addEventListener("redraw", () => fastFrames++);
        slow.setCoords(0, 0);
        fast.setCoords(20, 0);
        for (let i=0; i<6; i++)
        {
            step(1000/60);
        }
        expect(fastFrames).toBe(6);
        expect(slowFrames).toBe(3);
    });

    it("never runs a driven instance in the shared frame, and moves one in or out when autoUpdate changes", async () =>
    {
        const driven = create(makeNode(0, 0), { attack: 0.5, autoUpdate: false }),
              looped = create(makeNode(20, 0), { attack: 0.5 });
        await settle();
        let drivenFrames = 0, loopedFrames = 0;
        driven.addEventListener("redraw", () => drivenFrames++);
        looped.addEventListener("redraw", () => loopedFrames++);

        movePointer(0, 0);
        step();
        step();
        expect([drivenFrames, loopedFrames]).toEqual([0, 2]);
        driven.update(32);
        expect(drivenFrames).toBe(1);

        // switched mid-run, each way
        driven.autoUpdate = true;
        looped.autoUpdate = false;
        step();
        expect([drivenFrames, loopedFrames]).toEqual([2, 2]);

        // the one left driven was the only one awake, so the frame is cancelled
        driven.autoUpdate = false;
        expect(frames.size).toBe(0);
    });

    it("reports an exception in one instance's frame and still draws the others", async () =>
    {
        const report = vi.fn();
        vi.stubGlobal("reportError", report);
        const bad = makeNode(0, 0), good = makeNode(20, 0);
        create(bad).addStyle("translateX", [0, 100]);
        create(good).addStyle("translateX", [0, 100]);
        await settle();

        const error = new Error("boom");
        Object.defineProperty(bad, "style", { configurable: true, get: () => { throw error; } });
        movePointer(0, 0);
        step();
        delete bad.style;
        expect(report).toHaveBeenCalledExactlyOnceWith(error);
        expect(good.style.transform).not.toBe("");
    });

    it("retries an instance whose frame threw once, so it doesn't freeze mid-ease", async () =>
    {
        vi.stubGlobal("reportError", vi.fn());
        const bad = makeNode(0, 0);
        create(bad).addStyle("translateX", [0, 100]);
        await settle();

        let throws = 1;
        const style = bad.style;
        Object.defineProperty(bad, "style", { configurable: true, get: () =>
        {
            if (throws-- > 0)
            {
                throw new Error("boom");
            }
            return style;
        } });
        movePointer(0, 0);
        step();
        expect(frames.size).toBe(1);
        step();
        delete bad.style;
        expect(bad.style.transform).not.toBe("");
    });

    it("stops retrying an instance that keeps throwing, until the next change", async () =>
    {
        const report = vi.fn();
        vi.stubGlobal("reportError", report);
        const bad = makeNode(0, 0);
        create(bad).addStyle("translateX", [0, 100]);
        await settle();

        Object.defineProperty(bad, "style", { configurable: true, get: () => { throw new Error("boom"); } });
        movePointer(0, 0);
        for (let i=0; i<10; i++)
        {
            step();
        }
        // the first try and three retries
        expect(report).toHaveBeenCalledTimes(4);
        expect(frames.size).toBe(0);

        // an outside change gets one more try
        movePointer(5, 0);
        step();
        step();
        expect(report).toHaveBeenCalledTimes(5);
        delete bad.style;
    });

    it("throws a driven instance's exception from update(time)", async () =>
    {
        const node = makeNode(0, 0);
        const pe = create(node, { autoUpdate: false });
        pe.addStyle("translateX", [0, 100]);
        await settle();
        const error = new Error("boom");
        Object.defineProperty(node, "style", { configurable: true, get: () => { throw error; } });
        pe.setCoords(0, 0);
        expect(() => pe.update(16)).toThrow(error);
        delete node.style;
    });
});
