// ABOUTME: Runs the flood test against the stand-in app, which has no limits at all.
// ABOUTME: It must report that nothing stopped the fake evenings, and that guesses and junk got nowhere.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { flood } from "../src/flood.ts";
import { startFakeApp } from "./fake-app.ts";

test("an app without limits fails the flood test for that reason alone", async () => {
  const app = await startFakeApp();
  const out = mkdtempSync(join(tmpdir(), "blind-flood-"));
  try {
    const { attacks, couples, passed } = await flood({ base: app.base, world: app.world, starts: 400, out, log: () => {} });
    assert.equal(passed, false);
    const verdict = (name: string) => attacks.find((a) => a.name.startsWith(name))?.verdict;
    assert.equal(verdict("Starting evenings from one address"), "NOT STOPPED");
    assert.equal(verdict("Starting evenings from 400 addresses"), "NOT STOPPED");
    assert.equal(verdict("Guessing codes from one address"), "stopped");
    assert.equal(verdict("Reading with invented cookies"), "stopped");
    assert.ok(couples.every((c) => c.includes("finished")), couples.join("\n"));
  } finally {
    await app.close();
    rmSync(out, { recursive: true, force: true });
  }
});
