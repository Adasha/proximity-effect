// Runs tests/bench.html in headless Chrome and prints the results.
//
//   node scripts/bench.js [--n 1000,5000] [--styles all|filter|layout] [--instances 1,5] [--target]
//                         [--baseline <dir>] [--chrome <path>]
//
// --instances splits the nodes between that many instances (a list runs each).
// --target has them follow a moving element instead of the pointer.
//
// --baseline serves another copy of src/ (for example a git worktree of an
// older commit) and benchmarks it alongside the current one.
// Chrome is found from --chrome, $CHROME_PATH, or the Puppeteer cache.
// No dependencies: it speaks the DevTools protocol over Node's WebSocket.

import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { serve, launch } from "./chrome.js";

const { values: args } = parseArgs({
    options: {
        n:        { type: "string", default: "1000,5000" },
        styles:   { type: "string", default: "all" },
        instances:{ type: "string", default: "1" },
        target:   { type: "boolean", default: false },
        baseline: { type: "string" },
        chrome:   { type: "string" },
    },
});

const root   = resolve(import.meta.dirname, "..");
const sizes  = args.n.split(",").map(Number);
const counts = args.instances.split(",").map(Number);
const libs   = { current: "/src/ProximityEffect.js" };
const mounts = { "/": root };
if (args.baseline)
{
    libs.baseline = "/baseline/ProximityEffect.js";
    mounts["/baseline/"] = args.baseline;
}

// the repo at /, and the baseline src at /baseline/
const server  = await serve(mounts);
const browser = await launch(args.chrome);


async function run(lib, n, instances)
{
    const page = await browser.open(`${server.origin}/tests/bench.html?n=${n}&styles=${args.styles}&instances=${instances}&target=${args.target ? 1 : 0}&lib=${lib}`);
    // poll rather than await a promise, so a page error can't hang the run
    for (let i=0; i<600; i++)
    {
        const value = JSON.parse(await page.evaluate("JSON.stringify(window.benchResult ?? null)") ?? "null");
        if (value)
        {
            await page.close();
            return value;
        }
        await new Promise(done => setTimeout(done, 100));
    }
    throw new Error(`Benchmark timed out (${lib}, n=${n}, instances=${instances}).`);
}


try
{
    for (const n of sizes)
    {
        for (const instances of counts)
        {
            for (const [name, lib] of Object.entries(libs))
            {
                const result = await run(lib, n, instances);
                console.log(`\n${name}, ${n} nodes, ${instances} instance${instances===1 ? "" : "s"}, ${args.styles} styles${args.target ? ", target" : ""}`);
                for (const [key, value] of Object.entries(result))
                {
                    if (["n", "lib", "styles", "instances", "target"].includes(key))
                    {
                        continue;
                    }
                    console.log(`  ${key.padEnd(24)} ${JSON.stringify(value)}`);
                }
            }
        }
    }
}
finally
{
    await browser.close();
    server.close();
}
