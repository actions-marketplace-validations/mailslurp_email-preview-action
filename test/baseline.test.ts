import { test } from "node:test";
import assert from "node:assert/strict";
import { compareVersion, groups } from "../src/baseline.ts";
import type { FilePreview } from "../src/report.ts";
const id = "00000000-0000-4000-9000-000000000001";
const p = { runId: "run" } as FilePreview;
test("groups must be explicit for multiple emails", () => {
  assert.throws(() => groups(id, ["a", "b"]));
  assert.equal(groups(JSON.stringify({ a: id }), ["a", "b"]).get("a"), id);
  assert.equal(groups("", ["a"]).size, 0);
});
test("group once, redact private source and report incomplete pairs separately", async () => {
  const replies = [
    { version: null },
    { groupId: id, baselineId: "base" },
    {
      baselineId: "base",
      source: [{ before: "secret" }],
      pairs: [
        { label: "A", regions: [{}] },
        { label: "B", regions: [], unchecked: "Missing" },
      ],
    },
  ];
  const calls: string[] = [];
  const res = await compareVersion(p, id, "key", async (_, init) => {
    calls.push(init!.method!);
    return Response.json(replies.shift());
  });
  assert.deepEqual(calls, ["GET", "POST", "GET"]);
  assert.deepEqual(
    res.clients.map((i) => i.result),
    ["Changed", "Unchecked"],
  );
  assert.equal(JSON.stringify(res).includes("secret"), false);
});
test("no reference, different group and failed reads are never matches", async () => {
  for (const [version, status] of [
    [{ groupId: id }, "no baseline"],
    [{ groupId: "other" }, "unavailable"],
  ] as const) {
    const res = await compareVersion(p, id, "key", async () => Response.json({ version }));
    assert.equal(res.status, status);
  }
  assert.equal(
    (
      await compareVersion(p, id, "key", async () => {
        throw Error("secret");
      })
    ).status,
    "unavailable",
  );
});
