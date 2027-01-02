// The numbers behind the system monitor: CPU, memory, GPU, temperatures,
// network and disk throughput, read from /proc and /sys every INTERVAL. They
// are a handful of tiny files, so this runs all the time and the graphs are
// already filled when the popover opens. The process list and the disk usage
// cost more and are only read when asked for (readProcesses, readDisks).
import { execAsync } from "ags/process";
import Gio from "gi://Gio?version=2.0";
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
    power: Power | null         // the whole machine, null: nothing to tell it by
    netDown: number             // bytes per second
    netUp: number
    diskRead: number
    diskWrite: number
}

export interface Power {
    total: number               // W
    // where it goes; null when the battery measured the total
    parts: { cpu: number, cpuMeasured: boolean, gpu: number, rest: number } | null
}

// an app: the process that was started and the ones it started for itself
export interface Process {
    pid: number
    started: string             // start time: with the pid it names one process for good
    name: string
    cpu: number                 // 0..1 of the whole machine
    memory: number              // bytes (resident)
    members: { pid: number, started: string }[]     // with itself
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

// The CPU's energy counters (RAPL, also on AMD), one per socket. Only root may
// read them unless a tmpfiles rule allows it; without them the load has to do.
function findCpuEnergy(): Array<{ path: string, range: number }> {
    return list("/sys/class/powercap")
        .filter(name => /^intel-rapl:\d+$/.test(name))
        .map(name => `/sys/class/powercap/${name}`)
        .filter(dir => read(`${dir}/name`)?.startsWith("package") && readNumber(`${dir}/energy_uj`) !== null)
        .map(dir => ({ path: `${dir}/energy_uj`, range: readNumber(`${dir}/max_energy_range_uj`) ?? 0 }));
}

// the laptop's own batteries, not the ones in a mouse or headset
function findBatteries(): string[] {
    return list("/sys/class/power_supply")
        .map(name => `/sys/class/power_supply/${name}`)
        .filter(dir => read(`${dir}/type`)?.trim() === "Battery" && read(`${dir}/scope`)?.trim() !== "Device");
}

const cpuEnergy = findCpuEnergy();
const batteries = findBatteries();
const cpuTempPath = findCpuTemp();
const gpu = findGpu();
export const hasGpu = gpu !== null;

// ---- counters that only ever grow; two readings make a rate
interface Counters { time: number, energy: number[], busy: number, total: number, down: number, up: number, read: number, write: number }

function cpuTimes(): { busy: number, total: number } {
    // user nice system idle iowait irq softirq steal (guest is part of user)
    const times = (read("/proc/stat") ?? "").split("\n", 1)[0].trim().split(/\s+/).slice(1, 9).map(Number);
    const total = times.reduce((sum, time) => sum + time, 0);
    return { busy: total - (times[3] ?? 0) - (times[4] ?? 0), total };
}

function readCounters(): Counters {
    const counters: Counters = { time: GLib.get_monotonic_time() / 1e6, ...cpuTimes(), energy: cpuEnergy.map(({ path }) => readNumber(path) ?? NaN), down: 0, up: 0, read: 0, write: 0 };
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

// ---- power: only the graphics card always tells what it draws, the rest is
// estimated (W). Made for a big desktop (Ryzen 9 7950X3D). The power supply's
// losses are left out: a wall meter shows more.
const CPU_IDLE_POWER = 25;
const CPU_FULL_POWER = 140;
// the first busy cores clock highest: half the load takes more than half the power
const CPU_POWER_CURVE = 0.6;
// mainboard, memory, SSDs and fans
const REST_POWER = 35;

// what the batteries give, null while they don't (plugged in, or none there)
function batteryPower(): number | null {
    let total = 0;
    for (const dir of batteries) {
        if (read(`${dir}/status`)?.trim() !== "Discharging") continue;
        const power = readNumber(`${dir}/power_now`);
        const current = readNumber(`${dir}/current_now`);
        const voltage = readNumber(`${dir}/voltage_now`);
        if (power !== null) total += Math.abs(power) / 1e6;
        else if (current !== null && voltage !== null) total += Math.abs(current) * voltage / 1e12;
    }
    return total > 0 ? total : null;
}

// the CPU's measured power between two readings
function cpuPower(now: Counters, before: Counters, seconds: number): number | null {
    if (cpuEnergy.length === 0) return null;
    const joules = cpuEnergy.reduce((sum, { range }, index) => {
        const used = now.energy[index] - before.energy[index];
        // the counter starts over at the end of its range
        return sum + (used < 0 ? used + range : used) / 1e6;
    }, 0);
    return Number.isFinite(joules) && joules >= 0 ? joules / seconds : null;
}

function estimatePower(load: number, measuredCpu: number | null, gpuPower: number | null): Power | null {
    if (batteries.length > 0) {
        // the desktop's numbers don't fit a laptop: only what its battery says
        const total = batteryPower();
        return total === null ? null : { total, parts: null };
    }
    const cpu = measuredCpu ?? CPU_IDLE_POWER + (CPU_FULL_POWER - CPU_IDLE_POWER) * load ** CPU_POWER_CURVE;
    const card = gpuPower ?? 0;
    return {
        total: cpu + card + REST_POWER,
        parts: { cpu, cpuMeasured: measuredCpu !== null, gpu: card, rest: REST_POWER },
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
    const cpu = total > 0 ? Math.min(1, Math.max(0, (now.busy - last.busy) / total)) : 0;
    const gpuSample = readGpu();
    history.push({
        cpu,
        cpuTemp: cpuTempPath ? scaled(readNumber(cpuTempPath), 1000) : null,
        ...readMemory(),
        ...gpuSample,
        power: estimatePower(cpu, cpuPower(now, last, seconds), gpuSample.gpuPower),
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

function parseStat(line: string): { process: Process, parent: number, time: number, kernel: boolean } | null {
    // "pid (name) state ppid ...": the name can hold spaces and brackets
    const match = line.match(/^(\d+) \((.*)\) (\S .*)$/);
    if (!match) return null;
    const fields = match[3].split(" ");
    const pid = Number(match[1]);
    return {
        process: { pid, started: fields[19], name: match[2], cpu: 0, memory: Number(fields[21]) * PAGE_SIZE, members: [{ pid, started: fields[19] }] },
        parent: Number(fields[1]),
        time: Number(fields[11]) + Number(fields[12]),
        // kthreadd and its children
        kernel: pid === 2 || fields[1] === "2",
    };
}

const SHELLS = new Set(["bash", "zsh", "fish", "sh", "dash"]);
const folder = (file: string) => file.slice(0, file.lastIndexOf("/"));
// a folder many programs share says nothing about what belongs together
const isShared = (dir: string) => dir === "" || dir === "/usr/lib" || /\/s?bin$/.test(dir);

// The app a process belongs to: the outermost one above it that runs a program
// from the same private folder (Steam, browsers, Discord), or its direct parent
// if that is the same program. What runs in a terminal and the games of Steam
// stay apart, so ending them doesn't end the rest.
function leaderOf(pid: number, parents: Map<number, number>, programs: Map<number, string>): number {
    let leader = pid;
    for (let above = parents.get(pid); above !== undefined && above > 1; above = parents.get(above)) {
        const own = programs.get(leader), other = programs.get(above);
        if (!own || !other) continue;
        const isSame = own === other && parents.get(leader) === above && !SHELLS.has(own.slice(own.lastIndexOf("/") + 1));
        if (isSame || (!isShared(folder(own)) && folder(own) === folder(other))) leader = above;
    }
    return leader;
}

// All processes, one entry per app. The CPU share is the one since the previous
// call, so the first call after a while only sets the start. `cat` and `find` do
// the reading: hundreds of files, which would hold up the bar for a moment if it
// read them itself.
export async function readProcesses(): Promise<Process[]> {
    const out = await execAsync(["sh", "-c", "cat /proc/[0-9]*/stat 2>/dev/null; find /proc/[0-9]* -maxdepth 1 -name exe -printf '%h %l\\n' 2>/dev/null; true"]);
    const { total } = cpuTimes();
    const elapsed = total - lastTotal;
    const times = new Map<string, number>();
    const processes = new Map<number, Process>();
    const parents = new Map<number, number>();
    const programs = new Map<number, string>();
    for (const line of out.split("\n")) {
        const program = line.match(/^\/proc\/(\d+) (.+?)( \(deleted\))?$/);
        if (program) programs.set(Number(program[1]), program[2]);
        const parsed = parseStat(line);
        if (!parsed || parsed.kernel) continue;
        const { process, time } = parsed;
        const key = `${process.pid}:${process.started}`;
        times.set(key, time);
        const before = lastTimes.get(key);
        if (before !== undefined && elapsed > 0) process.cpu = Math.min(1, Math.max(0, (time - before) / elapsed));
        processes.set(process.pid, process);
        parents.set(process.pid, parsed.parent);
    }
    lastTimes = times;
    lastTotal = total;
    const apps: Process[] = [];
    for (const process of processes.values()) {
        const leader = processes.get(leaderOf(process.pid, parents, programs)) ?? process;
        if (leader === process) {
            apps.push(process);
            continue;
        }
        leader.cpu = Math.min(1, leader.cpu + process.cpu);
        leader.memory += process.memory;
        leader.members.push({ pid: process.pid, started: process.started });
    }
    return apps;
}

// the kernel cuts names after 15 characters, the command line has the rest
export function fullName(process: Process): string {
    if (process.name.length < 15) return process.name;
    const command = (read(`/proc/${process.pid}/cmdline`) ?? "").split("\0")[0];
    const base = command.slice(command.lastIndexOf("/") + 1);
    return base.startsWith(process.name) ? base : process.name;
}

// "zen-bin" is "Zen Browser" in the launcher. Only names that contain the
// program's: a script is started by python too, but it isn't called that
const appNames = new Map<string, string>();
export function appName(process: Process): string {
    const name = fullName(process);
    const known = appNames.get(name);
    if (known) return known;
    const short = name.toLowerCase().replace(/[-_.](bin|gui|wrapped)$/, "");
    const names = short.length < 3 ? [] : Gio.AppInfo.get_all()
        .filter(app => app.should_show())
        .map(app => app.get_name())
        .filter(title => title.toLowerCase().split(/\s+/).includes(short))
        .sort((a, b) => a.length - b.length);
    const found = names[0] ?? name;
    appNames.set(name, found);
    return found;
}

// asks the app to quit, which ends its own processes itself, or kills all of them
// with force. A pid may belong to another process by now: only the ones that were
// meant are touched.
export async function endProcess(process: Process, force: boolean) {
    const isThere = ({ pid, started }: { pid: number, started: string }) =>
        parseStat((read(`/proc/${pid}/stat`) ?? "").trim())?.process.started === started;
    const targets = (force ? process.members : process.members.slice(0, 1)).filter(isThere);
    if (targets.length === 0) return;
    await execAsync(["kill", "-s", force ? "KILL" : "TERM", ...targets.map(target => String(target.pid))]);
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
