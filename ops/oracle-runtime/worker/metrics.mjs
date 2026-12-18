// Real host measurements for the heartbeat. /proc/stat, meminfo, loadavg and uptime show the whole VM even
// inside the container; net/dev shows this container's own traffic (all the worker's work). Disk use is the
// VM's root filesystem, read through one empty read-only folder mounted at /host/root. Never estimated: a
// value that can't be read is left out.
import { readFile, statfs } from "node:fs/promises";

const PROC = process.env.ATLAS_HOST_PROC ?? "/proc";
const ROOT = process.env.ATLAS_HOST_ROOT ?? "/host/root";

export function parseCpu(stat) {
  const line = stat.split("\n").find((l) => l.startsWith("cpu "));
  if (!line) return null;
  const v = line.trim().split(/\s+/).slice(1).map(Number);
  const idle = (v[3] ?? 0) + (v[4] ?? 0);
  const total = v.reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
  return { idle, total };
}

export function parseMem(meminfo) {
  const kb = (k) => Number((meminfo.match(new RegExp(`^${k}:\\s+(\\d+)`, "m")) ?? [])[1]);
  const total = kb("MemTotal");
  const avail = kb("MemAvailable");
  if (!Number.isFinite(total) || !Number.isFinite(avail)) return null;
  return { mem_total_mb: total / 1024, mem_used_mb: (total - avail) / 1024 };
}

export function parseNet(netdev) {
  let rx = 0;
  let tx = 0;
  for (const line of netdev.split("\n").slice(2)) {
    const [name, rest] = line.split(":");
    if (!rest || name.trim() === "lo") continue;
    const f = rest.trim().split(/\s+/).map(Number);
    rx += f[0] || 0;
    tx += f[8] || 0;
  }
  return { net_rx_bytes: rx, net_tx_bytes: tx };
}

const read = (p) => readFile(`${PROC}/${p}`, "utf8").catch(() => null);

let last = null;

/** One reading. CPU % is measured between this reading and the previous one. */
export async function sample(extra = {}) {
  const out = { ...extra };
  const [stat, mem, load, net, up] = await Promise.all([read("stat"), read("meminfo"), read("loadavg"), read("net/dev"), read("uptime")]);
  const cpu = stat && parseCpu(stat);
  if (cpu && last && cpu.total > last.total) out.cpu_pct = (100 * (1 - (cpu.idle - last.idle) / (cpu.total - last.total)));
  if (cpu) last = cpu;
  if (mem) Object.assign(out, parseMem(mem) ?? {});
  if (load) out.load_1m = Number(load.split(" ")[0]);
  if (net) Object.assign(out, parseNet(net));
  if (up) out.uptime_s = Number(up.split(" ")[0]);
  try {
    const s = await statfs(ROOT);
    out.disk_total_gb = (s.blocks * s.bsize) / 1e9;
    out.disk_used_gb = ((s.blocks - s.bfree) * s.bsize) / 1e9;
  } catch {
    // left out, not guessed
  }
  for (const k of Object.keys(out)) if (!Number.isFinite(out[k])) delete out[k];
  return out;
}
