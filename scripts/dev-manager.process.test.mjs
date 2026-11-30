import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import { terminateProcessTree } from "./dev-manager-process.mjs";

test("termina davvero un processo figlio su Windows e Linux", async () => {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
    stdio: "ignore",
    windowsHide: true,
    detached: process.platform !== "win32"
  });
  assert.ok(child.pid);
  await terminateProcessTree(child, 1500);
  assert.ok(child.exitCode !== null || child.signalCode !== null, "il processo deve risultare terminato");
});

test("l'arresto attende la chiusura del processo invece di presumere che sia immediata", async () => {
  const child = spawn(process.execPath, ["-e", "setTimeout(() => process.exit(0), 250)"], {
    stdio: "ignore",
    windowsHide: true,
    detached: process.platform !== "win32"
  });
  await terminateProcessTree(child, 1500);
  assert.ok(child.exitCode !== null || child.signalCode !== null);
});

test("attende la terminazione dell'intero albero di processi", async () => {
  const source = [
    'const { spawn } = require("node:child_process");',
    'const descendant = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });',
    'console.log(descendant.pid);',
    'setInterval(() => {}, 1000);'
  ].join("\\n");
  const parent = spawn(process.execPath, ["-e", source], {
    stdio: ["ignore", "pipe", "ignore"],
    windowsHide: true,
    detached: process.platform !== "win32"
  });
  assert.ok(parent.pid);
  const descendantPid = await new Promise((resolve, reject) => {
    let output = "";
    const timer = setTimeout(() => reject(new Error("PID del processo discendente non ricevuto")), 5000);
    parent.stdout.setEncoding("utf8");
    parent.stdout.on("data", chunk => {
      output += chunk;
      const line = output.split(/\\r?\\n/, 1)[0].trim();
      if (line) {
        clearTimeout(timer);
        resolve(Number(line));
      }
    });
    parent.once("error", error => {
      clearTimeout(timer);
      reject(error);
    });
  });
  assert.ok(Number.isInteger(descendantPid) && descendantPid > 0);
  await terminateProcessTree(parent, 1500);
  assert.ok(parent.exitCode !== null || parent.signalCode !== null, "il processo radice deve essere terminato");

  const deadline = Date.now() + 5000;
  let descendantAlive = true;
  while (Date.now() < deadline) {
    try { process.kill(descendantPid, 0); }
    catch { descendantAlive = false; break; }
    await delay(50);
  }
  assert.equal(descendantAlive, false, "il processo discendente deve essere terminato");
});
