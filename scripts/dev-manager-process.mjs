import { spawn } from "node:child_process";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";

export function signalProcessTree(child, force = false, platform = process.platform) {
  if (!child?.pid) return Promise.resolve();
  if (platform === "win32") {
    // taskkill is itself asynchronous. Wait for it to finish so callers know
    // that the whole process tree (not just the root child) was targeted.
    return new Promise(resolve => {
      let killer;
      try {
        killer = spawn("taskkill.exe", ["/PID", String(child.pid), "/T", ...(force ? ["/F"] : [])], {
          stdio: "ignore", windowsHide: true
        });
      } catch {
        resolve();
        return;
      }
      killer.once("error", resolve);
      killer.once("close", resolve);
    });
  }
  try { process.kill(-child.pid, force ? "SIGKILL" : "SIGTERM"); }
  catch { try { child.kill(force ? "SIGKILL" : "SIGTERM"); } catch {} }
  return Promise.resolve();
}

export async function terminateProcessTree(child, timeoutMs = 5000, platform = process.platform) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const waitForExit = () => child.exitCode !== null || child.signalCode !== null
    ? Promise.resolve()
    : new Promise(resolve => child.once("exit", resolve));
  const gracefulExit = waitForExit();
  const gracefulSignal = signalProcessTree(child, false, platform);
  await Promise.race([Promise.all([gracefulExit, gracefulSignal]), delay(timeoutMs)]);
  if (child.exitCode === null && child.signalCode === null) {
    const forcedExit = waitForExit();
    const forcedSignal = signalProcessTree(child, true, platform);
    await Promise.all([
      Promise.race([forcedExit, delay(2000)]),
      Promise.race([forcedSignal, delay(2000)])
    ]);
  } else {
    // A Windows root process can exit before taskkill has finished walking
    // and terminating its descendants. Do not return on the root exit alone.
    await Promise.race([gracefulSignal, delay(2000)]);
  }
}
