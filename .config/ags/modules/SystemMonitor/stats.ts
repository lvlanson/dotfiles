// The numbers behind the system monitor: CPU, memory, GPU, temperatures,
// network and disk throughput, read from /proc and /sys every INTERVAL. They
// are a handful of tiny files, so this runs all the time and the graphs are
// already filled when the popover opens. The process list and the disk usage
// cost more and are only read when asked for (readProcesses, readDisks).
import { execAsync } from "ags/process";
import GLib from "gi://GLib?version=2.0";

export const INTERVAL_MS = 2000;
// samples kept per graph: the last two minutes
export const HISTORY = 60;

export interface Sample {
    cpu: number                 // 0..1
    cpuTemp: number | null      // °C
    memUsed: number             // bytes
    memTotal: number
    swapUsed: number
    gpu: number | null          // 0..1, null: no card that tells, or it sleeps
    gpuTemp: number | null
    gpuPower: number | null     // W
    vramUsed: number | null     // bytes
    vramTotal: number | null
    netDown: number             // bytes per second
    netUp: number
    diskRead: number
    diskWrite: number
}

export interface Process {
    pid: number
    started: string             // start time: with the pid it names one process for good
    name: string
    cpu: number                 // 0..1 of the whole machine
    memory: number              // bytes (resident)
}

export interface Disk {
    mount: string
    used: number
    total: number
}

const decoder = new TextDecoder();

function read(path: string): string | null {
    try {
        const [ok, bytes] = GLib.file_get_contents(path);
        return ok ? decoder.decode(bytes) : null;
    } catch {
        return null;
    }
}

function readNumber(path: string): number | null {
    const text = read(path)?.trim();
    if (!text) return null;
    const value = Number(text);
    return Number.isFinite(value) ? value : null;
}

function list(path: string): string[] {
    const names: string[] = [];
    try {
        const dir = GLib.Dir.open(path, 0);
        for (let name = dir.read_name(); name !== null; name = dir.read_name()) names.push(name);
        dir.close();
    } catch {
        // not there on this machine
    }
    return names;
}

function scaled(value: number | null, factor: number): number | null {
    return value === null ? null : value / factor;
}

// ---- sensors: their numbers (hwmon3, card1) change between boots, so they are
// looked up by what they are

function findCpuTemp(): string | null {
    const dirs = list("/sys/class/hwmon").map(name => `/sys/class/hwmon/${name}`);
    // AMD, Intel, ARM, and the mainboard's sensor when there is nothing better
    for (const driver of ["k10temp", "zenpower", "coretemp", "cpu_thermal", "acpitz"]) {
        const dir = dirs.find(d => read(`${d}/name`)?.trim() === driver);
        if (dir) return `${dir}/temp1_input`;
    }
    return null;
}

// the card with the most memory: the graphics card, not the CPU's built-in one
function findGpu(): { dir: string, hwmon: string | null } | null {
    let best: string | null = null;
    let most = -1;
    for (const name of list("/sys/class/drm")) {
        if (!/^card\d+$/.test(name)) continue;
        const dir = `/sys/class/drm/${name}/device`;
        if (!GLib.file_test(`${dir}/gpu_busy_percent`, GLib.FileTest.EXISTS)) continue;
        const vram = readNumber(`${dir}/mem_info_vram_total`) ?? 0;
        if (vram > most) {
            most = vram;
            best = dir;
        }
    }
    if (!best) return null;
    const hwmon = list(`${best}/hwmon`)[0];
    return { dir: best, hwmon: hwmon ? `${best}/hwmon/${hwmon}` : null };
}

const cpuTempPath = findCpuTemp();
const gpu = findGpu();
export const hasGpu = gpu !== null;

// ---- counters that only ever grow; two readings make a rate
interface Counters { time: number, busy: number, total: number, down: number, up: number, read: number, write: number }

function cpuTimes(): { busy: number, total: number } {
    // user nice system idle iowait irq softirq steal (guest is part of user)
    const times = (read("/proc/stat") ?? "").split("\n", 1)[0].trim().split(/\s+/).slice(1, 9).map(Number);
    const total = times.reduce((sum, time) => sum + time, 0);
    return { busy: total - (times[3] ?? 0) - (times[4] ?? 0), total };
}

function readCounters(): Counters {
    const counters: Counters = { time: GLib.get_monotonic_time() / 1e6, ...cpuTimes(), down: 0, up: 0, read: 0, write: 0 };
    for (const line of (read("/proc/net/dev") ?? "").split("\n")) {
        const match = line.match(/^\s*([^:\s]+):\s*(.*)$/);
        // real adapters only: a VPN's traffic goes through one of them as well
        if (!match || !GLib.file_test(`/sys/class/net/${match[1]}/device`, GLib.FileTest.EXISTS)) continue;
        const fields = match[2].split(/\s+/).map(Number);
        counters.down += fields[0];
        counters.up += fields[8];
    }
    for (const line of (read("/proc/diskstats") ?? "").split("\n")) {
        const fields = line.trim().split(/\s+/);
        // whole disks, their partitions are counted in them; sectors are always 512 bytes
        if (!/^(nvme\d+n\d+|mmcblk\d+|(sd|vd)[a-z]+)$/.test(fields[2] ?? "")) continue;
        counters.read += Number(fields[5]) * 512;
        counters.write += Number(fields[9]) * 512;
    }
    return counters;
}

function readMemory(): Pick<Sample, "memUsed" | "memTotal" | "swapUsed"> {
    const kib = new Map<string, number>();
    for (const line of (read("/proc/meminfo") ?? "").split("\n")) {
        const match = line.match(/^(\w+):\s+(\d+)/);
        if (match) kib.set(match[1], Number(match[2]));
    }
    const get = (key: string) => (kib.get(key) ?? 0) * 1024;
    return {
        memTotal: get("MemTotal"),
        // the cache is free memory in use, "available" counts it as free
        memUsed: get("MemTotal") - get("MemAvailable"),
        swapUsed: get("SwapTotal") - get("SwapFree"),
    };
}

function readGpu(): Pick<Sample, "gpu" | "gpuTemp" | "gpuPower" | "vramUsed" | "vramTotal"> {
    // reading a laptop's sleeping graphics card would wake it up
    if (!gpu || read(`${gpu.dir}/power/runtime_status`)?.trim() === "suspended") {
        return { gpu: null, gpuTemp: null, gpuPower: null, vramUsed: null, vramTotal: null };
    }
    const { dir, hwmon } = gpu;
    return {
        gpu: scaled(readNumber(`${dir}/gpu_busy_percent`), 100),
        gpuTemp: hwmon ? scaled(readNumber(`${hwmon}/temp1_input`), 1000) : null,
        gpuPower: hwmon ? scaled(readNumber(`${hwmon}/power1_average`) ?? readNumber(`${hwmon}/power1_input`), 1e6) : null,
        vramUsed: readNumber(`${dir}/mem_info_vram_used`),
        vramTotal: readNumber(`${dir}/mem_info_vram_total`),
    };
}

// ---- sampling
export const history: Sample[] = [];
const listeners: Array<() => void> = [];
let last = readCounters();
let timer = 0;

function sample() {
    const now = readCounters();
    const seconds = Math.max(0.001, now.time - last.time);
    // an adapter or disk that was unplugged takes its count along: not below 0
    const rate = (key: "down" | "up" | "read" | "write") => Math.max(0, now[key] - last[key]) / seconds;
    const total = now.total - last.total;
    history.push({
        cpu: total > 0 ? Math.min(1, Math.max(0, (now.busy - last.busy) / total)) : 0,
        cpuTemp: cpuTempPath ? scaled(readNumber(cpuTempPath), 1000) : null,
        ...readMemory(),
        ...readGpu(),
        netDown: rate("down"),
        netUp: rate("up"),
        diskRead: rate("read"),
        diskWrite: rate("write"),
    });
    if (history.length > HISTORY) history.shift();
    last = now;
    for (const listener of listeners) listener();
}

// calls the listener after every new sample; the first one starts the sampling
export function onSample(listener: () => void) {
    listeners.push(listener);
    if (timer) return;
    timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, INTERVAL_MS, () => {
        sample();
        return GLib.SOURCE_CONTINUE;
    });
}

// ---- processes
const PAGE_SIZE = 4096;
let lastTimes = new Map<string, number>();
let lastTotal = 0;

function parseStat(line: string): { process: Process, time: number, kernel: boolean } | null {
    // "pid (name) state ppid ...": the name can hold spaces and brackets
    const match = line.match(/^(\d+) \((.*)\) (\S .*)$/);
    if (!match) return null;
    const fields = match[3].split(" ");
    const pid = Number(match[1]);
    return {
        process: { pid, started: fields[19], name: match[2], cpu: 0, memory: Number(fields[21]) * PAGE_SIZE },
        time: Number(fields[11]) + Number(fields[12]),
        // kthreadd and its children
        kernel: pid === 2 || fields[1] === "2",
    };
}

// All processes. The CPU share is the one since the previous call, so the first
// call after a while only sets the start. `cat` does the reading: hundreds of
// files, which would hold up the bar for a moment if it read them itself.
export async function readProcesses(): Promise<Process[]> {
    const out = await execAsync(["sh", "-c", "cat /proc/[0-9]*/stat 2>/dev/null; true"]);
    const { total } = cpuTimes();
    const elapsed = total - lastTotal;
    const times = new Map<string, number>();
    const processes: Process[] = [];
    for (const line of out.split("\n")) {
        const parsed = parseStat(line);
        if (!parsed || parsed.kernel) continue;
        const { process, time } = parsed;
        const key = `${process.pid}:${process.started}`;
        times.set(key, time);
        const before = lastTimes.get(key);
        if (before !== undefined && elapsed > 0) process.cpu = Math.min(1, Math.max(0, (time - before) / elapsed));
        processes.push(process);
    }
    lastTimes = times;
    lastTotal = total;
    return processes;
}

// the kernel cuts names after 15 characters, the command line has the rest
export function fullName(process: Process): string {
    if (process.name.length < 15) return process.name;
    const command = (read(`/proc/${process.pid}/cmdline`) ?? "").split("\0")[0];
    const base = command.slice(command.lastIndexOf("/") + 1);
    return base.startsWith(process.name) ? base : process.name;
}

// asks the process to quit, or kills it with force. The pid may belong to
// another process by now: only the one that was meant is touched.
export async function endProcess(process: Process, force: boolean) {
    const now = parseStat((read(`/proc/${process.pid}/stat`) ?? "").trim());
    if (now?.process.started !== process.started) return;
    await execAsync(["kill", "-s", force ? "KILL" : "TERM", String(process.pid)]);
}

// ---- disks: one per device (btrfs subvolumes share theirs), without /boot
export async function readDisks(): Promise<Disk[]> {
    const out = await execAsync(["sh", "-c", "df -B1 --output=source,used,avail,target 2>/dev/null; true"]);
    const disks = new Map<string, Disk>();
    for (const line of out.split("\n")) {
        const match = line.match(/^(\/dev\/\S+)\s+(\d+)\s+(\d+)\s+(.+)$/);
        if (!match || /^\/(boot|efi)(\/|$)/.test(match[4]) || match[1].startsWith("/dev/loop")) continue;
        const known = disks.get(match[1]);
        if (known && known.mount.length <= match[4].length) continue;
        const used = Number(match[2]);
        disks.set(match[1], { mount: match[4], used, total: used + Number(match[3]) });
    }
    return [...disks.values()].sort((a, b) => a.mount.localeCompare(b.mount));
}
