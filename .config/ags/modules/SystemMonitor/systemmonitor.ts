// System monitor: an island with the loads, temperature and network picked in
// the settings window (Bar > System monitor), and a popover with graphs, disks and
// the busiest processes, each in a card of its own. The pin keeps it open next
// to the windows. The island turns red while something runs hot or the
// memory is nearly full. Mission Center has everything beyond that.
// `ags request system` opens and closes the popover.
import { Gtk } from "ags/gtk4";
import { execAsync } from "ags/process";
import GLib from "gi://GLib?version=2.0";
import Pango from "gi://Pango?version=1.0";
import GObject from "gnim/gobject";
import IconLabel, { iconButton, tabular } from "../iconLabel";
import Island from "../island";
import { getSettings, onSettingsChanged } from "../Settings/store";
import Graph from "./graph";
import { toggleClass } from "../ui";
import { appName, Disk, endProcess, hasGpu, history, INTERVAL_MS, onSample, Power, Process, readDisks, readProcesses, Sample } from "./stats";

const ICON_MONITOR = "\u{F012A}";
const ICON_CPU = "\u{F0EE0}";
const ICON_MEMORY = "\u{EFC5}";
const ICON_GPU = "\u{F08AE}";
const ICON_TEMP = "\u{F050F}";
const ICON_NETWORK = "\u{F04E1}";
const ICON_POWER = "\u{F0241}";
const ICON_DISK = "\u{F02CA}";
const ICON_OPEN = "\u{F03CC}";
const ICON_CLOSE = "\u{F0156}";
const ICON_PROCESSES = "\u{F0279}";
const ICON_FOLDED = "\u{F0142}";
const ICON_UNFOLDED = "\u{F0140}";
const ICON_PIN = "\u{F0931}";
const ICON_PINNED = "\u{F0403}";

const MISSION_CENTER = "missioncenter";

// from here on the island warns (°C, and shares of the total)
const HOT_CPU = 87;
const HOT_GPU = 90;
const FULL_MEMORY = 0.9;
const FULL_DISK = 0.9;
// ... once it lasted this many samples: a short spike is normal
const WARN_SAMPLES = 3;

const PROCESS_ROWS = 6;
// the tiny graphs in the island show the last minute
const ISLAND_SAMPLES = 30;
// the network graph's top is at least this, so idle chatter stays flat (bytes/s)
const NET_MIN_SCALE = 100_000;
// the same for the power graph (W)
const POWER_MIN_SCALE = 200;

// ---- texts
function percent(share: number | null): string {
    return share === null ? "–" : `${Math.round(share * 100)}%`;
}

// a percentage without its sign, for the island
function share(value: number | null): string {
    return value === null ? "–" : `${Math.round(value * 100)}`;
}

function degrees(celsius: number | null): string {
    return celsius === null ? "–" : `${Math.round(celsius)}°`;
}

function watts(power: number | null | undefined): string {
    return power === null || power === undefined ? "–" : `${Math.round(power)} W`;
}

// the whole machine's power; only a battery measures it, otherwise it is an estimate
function totalPower(power: Power | null): string {
    return `${power?.parts ? "≈ " : ""}${watts(power?.total)}`;
}

function powerDetails(power: Power | null): string {
    if (!power) return "no reading while plugged in";
    if (!power.parts) return "measured by the battery";
    const { cpu, cpuMeasured, gpu, rest } = power.parts;
    const parts = [`CPU ${cpuMeasured ? "" : "≈ "}${watts(cpu)}`];
    if (hasGpu) parts.push(`GPU ${watts(gpu)}`);
    parts.push(`Rest ≈ ${watts(rest)}`);
    return parts.join("  ·  ");
}

function gib(bytes: number): string {
    return (bytes / 1024 ** 3).toFixed(1);
}

// disks and rates in steps of 1000, as the disk makers and the network count
function size(bytes: number): string {
    if (bytes >= 1e12) return `${(bytes / 1e12).toFixed(1)} TB`;
    if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(bytes < 1e10 ? 1 : 0)} GB`;
    if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`;
    return `${Math.round(bytes / 1e3)} KB`;
}

function rate(bytes: number): string {
    return `${size(bytes)}/s`;
}

// a rate for the island, as short as it gets: 340K, 1.2M, 56M
function shortRate(bytes: number): string {
    if (bytes >= 999.5e6) return `${(bytes / 1e9).toFixed(1)}G`;
    if (bytes >= 999.5e3) return `${(bytes / 1e6).toFixed(bytes < 9.95e6 ? 1 : 0)}M`;
    return `${Math.round(bytes / 1e3)}K`;
}

// the top of the network graphs: the busiest moment, both directions on one scale
function networkScale(): number {
    return Math.max(NET_MIN_SCALE, ...history.map(s => Math.max(s.netDown, s.netUp)));
}

function setClass(widget: Gtk.Widget, name: string, on: boolean) {
    if (on) widget.add_css_class(name);
    else widget.remove_css_class(name);
}

// true while all of the last samples are over the limit
function lasting(over: (sample: Sample) => boolean): boolean {
    return history.length >= WARN_SAMPLES && history.slice(-WARN_SAMPLES).every(over);
}

const cpuHot = () => lasting(s => (s.cpuTemp ?? 0) >= HOT_CPU);
const gpuHot = () => lasting(s => (s.gpuTemp ?? 0) >= HOT_GPU);
const memoryFull = () => lasting(s => s.memTotal > 0 && s.memUsed / s.memTotal >= FULL_MEMORY);

// ---- island: icon, a tiny graph and value of one number, kept narrow: two
// values sit on top of each other in small print, and units are left to the
// icon and the tooltip.
class IslandStat extends Gtk.Box {
    private graph = new Graph({ cssClasses: ["sm-island-graph"], valign: Gtk.Align.CENTER, overflow: Gtk.Overflow.HIDDEN }, ISLAND_SAMPLES)
    private icon: IconLabel
    private text = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, valign: Gtk.Align.CENTER, halign: Gtk.Align.CENTER })
    private lines: IconLabel[]

    // widest: the room kept for each line, so the islands next to it don't move
    // when 9 becomes 10. hasGraph: a load or the network, shown as a graph, a
    // number or both; otherwise always a number
    constructor(icon: string, widest: string[], private hasGraph: boolean) {
        super({ cssClasses: ["sm-island-stat"] });
        this.icon = new IconLabel(icon, { cssClasses: ["sm-icon"] });
        this.append(this.icon);
        this.lines = widest.map(room => {
            const line = new IconLabel("");
            line.set_use_markup(true);
            // a single value stays next to its icon, stacked ones line up on the right
            line.reserve([tabular(room)], widest.length > 1 ? "end" : "start");
            this.text.append(line);
            return line;
        });
        if (widest.length > 1) this.text.add_css_class("sm-stacked");
        this.append(this.graph);
        this.append(this.text);
    }

    public update(values: string[], warn: boolean, samples: Array<number | null> = [], max: number = 1, second: number[] = []) {
        const { monitorGraphs, monitorNumbers } = getSettings();
        const text = !this.hasGraph || monitorNumbers;
        this.graph.set_visible(this.hasGraph && monitorGraphs);
        this.graph.setValues(samples, max, second);
        this.text.set_visible(text);
        // the arrows of the stacked rates say what they are
        this.icon.set_visible(!(text && this.lines.length > 1));
        this.lines.forEach((line, index) => line.set_label(tabular(values[index])));
        setClass(this, "sm-warn", warn);
    }
}

GObject.registerClass({ GTypeName: "SystemMonitorIslandStat" }, IslandStat);

// ---- popover: a card with a value, a line of details and a graph
class StatCard extends Gtk.Box {
    private value = new Gtk.Label({ xalign: 1, cssClasses: ["sm-card-value"] })
    private details = new Gtk.Label({ xalign: 0, ellipsize: Pango.EllipsizeMode.END, cssClasses: ["sm-card-details"] })
    private graph = new Graph({ cssClasses: ["sm-card-graph"], hexpand: true, overflow: Gtk.Overflow.HIDDEN })
    private detailsText = ""
    private hovered: number | null = null

    // describe: the text for a sample the pointer is on
    // folds: one row, a click on it unfolds the graph
    constructor(icon: string, title: string, private describe: (sample: Sample) => string, folds = false) {
        super({ orientation: Gtk.Orientation.VERTICAL, spacing: 4, hexpand: true, cssClasses: ["sm-card"] });
        const header = new Gtk.Box({ spacing: 8 });
        header.append(new IconLabel(icon, { cssClasses: ["sm-icon", "sm-card-icon"] }));
        header.append(new Gtk.Label({ label: title, xalign: 0, hexpand: !folds, cssClasses: ["sm-card-title"] }));
        if (folds) {
            this.details.set_hexpand(true);
            this.details.set_margin_start(4);
            header.append(this.details);
        }
        header.append(this.value);
        this.append(header);
        if (folds) {
            const arrow = new IconLabel(ICON_FOLDED, { cssClasses: ["qs-fold", "sm-card-icon"] });
            header.append(arrow);
            const revealer = new Gtk.Revealer({ child: this.graph, transitionType: Gtk.RevealerTransitionType.SLIDE_DOWN, transitionDuration: 200 });
            this.append(revealer);
            const button = new Gtk.GestureClick();
            button.connect("released", () => {
                const open = !revealer.get_reveal_child();
                revealer.set_reveal_child(open);
                arrow.set_label(open ? ICON_UNFOLDED : ICON_FOLDED);
            });
            header.add_controller(button);
            header.set_tooltip_text("Show or hide the graph");
            this.add_css_class("sm-folds");
            this.set_spacing(0);
        } else {
            this.append(this.details);
            this.append(this.graph);
        }
        this.graph.watchPointer(ago => {
            this.hovered = ago;
            this.syncDetails();
        });
    }

    public update(value: string, details: string, warn: boolean, values: Array<number | null>, max: number = 1, second: number[] = []) {
        this.value.set_label(value);
        this.detailsText = details;
        setClass(this, "sm-warn", warn);
        this.graph.setValues(values, max, second);
        this.syncDetails();
    }

    private syncDetails() {
        const sample = this.hovered === null ? undefined : history[history.length - 1 - this.hovered];
        if (!sample) {
            this.details.set_label(this.detailsText);
            return;
        }
        const seconds = Math.round(this.hovered! * INTERVAL_MS / 1000);
        this.details.set_label(`${seconds === 0 ? "now" : `${seconds} s ago`}: ${this.describe(sample)}`);
    }
}

GObject.registerClass({ GTypeName: "SystemMonitorCard" }, StatCard);

// the first line of the disks' and the processes' card, like the cards above
function cardHeader(icon: string, title: string): Gtk.Box {
    const header = new Gtk.Box({ spacing: 8, cssClasses: ["sm-card-header"] });
    header.append(new IconLabel(icon, { cssClasses: ["sm-icon", "sm-card-icon"] }));
    header.append(new Gtk.Label({ label: title, xalign: 0, hexpand: true, cssClasses: ["sm-card-title"] }));
    return header;
}

// ---- an app, and the question before it is ended in the same place
class ProcessRow extends Gtk.Stack {
    private process: Process | null = null
    private nameLabel = new Gtk.Label({ xalign: 0, ellipsize: Pango.EllipsizeMode.END })
    private count = new Gtk.Label({ xalign: 0, hexpand: true, cssClasses: ["sm-process-count"] })
    private cpu = new Gtk.Label({ xalign: 1, widthChars: 7, cssClasses: ["sm-process-value"] })
    private memory = new Gtk.Label({ xalign: 1, widthChars: 8, cssClasses: ["sm-process-value"] })
    private question = new Gtk.Label({ xalign: 0, hexpand: true, ellipsize: Pango.EllipsizeMode.END })
    private confirm = new Gtk.Button({ cssClasses: ["qs-pill", "sm-end"] })

    constructor(onAsk: (row: ProcessRow) => void, onAnswer: (process: Process | null) => void) {
        super({ transitionType: Gtk.StackTransitionType.CROSSFADE, transitionDuration: 120, cssClasses: ["sm-process"] });
        const row = new Gtk.Box({ spacing: 8 });
        const end = iconButton(ICON_CLOSE, { cssClasses: ["sm-process-close"], tooltipText: "End app", valign: Gtk.Align.CENTER });
        end.connect("clicked", () => onAsk(this));
        for (const child of [this.nameLabel, this.count, this.cpu, this.memory, end]) row.append(child);
        this.add_named(row, "process");

        const ask = new Gtk.Box({ spacing: 8 });
        const cancel = new Gtk.Button({ label: "Cancel", cssClasses: ["qs-pill"], valign: Gtk.Align.CENTER });
        cancel.connect("clicked", () => onAnswer(null));
        this.confirm.set_valign(Gtk.Align.CENTER);
        this.confirm.connect("clicked", () => onAnswer(this.process));
        for (const child of [this.question, cancel, this.confirm]) ask.append(child);
        this.add_named(ask, "ask");
    }

    public showProcess(process: Process | null) {
        this.process = process;
        this.set_visible_child_name("process");
        // empty rows keep their place, the popover doesn't change its height
        this.set_opacity(process ? 1 : 0);
        this.set_sensitive(process !== null);
        if (!process) return;
        const name = appName(process);
        const count = process.members.length;
        this.nameLabel.set_label(name);
        this.nameLabel.set_tooltip_text(`${process.name} (${process.pid})`);
        this.count.set_label(count > 1 ? `${count} processes` : "");
        this.cpu.set_label(`${(process.cpu * 100).toFixed(1)}%`);
        this.memory.set_label(size(process.memory));
    }

    // force: it was asked to quit before and is still there
    public ask(isForced: (process: Process) => boolean) {
        if (!this.process) return;
        const force = isForced(this.process);
        this.question.set_label(force ? `${this.nameLabel.get_label()} didn't quit` : `End ${this.nameLabel.get_label()}?`);
        this.confirm.set_label(force ? "Force" : "End");
        this.set_visible_child_name("ask");
    }
}

GObject.registerClass({ GTypeName: "SystemMonitorProcessRow" }, ProcessRow);

class ProcessList extends Gtk.Box {
    private rows: ProcessRow[] = []
    private processes: Process[] = []
    private sortBy: "cpu" | "memory" = "cpu"
    private sortButtons = new Map<"cpu" | "memory", Gtk.Button>()
    private error = new Gtk.Label({ xalign: 0, wrap: true, visible: false, cssClasses: ["sm-error"] })
    // the list holds still while a row asks, or the answer would hit another process
    private asking = false
    private loading = false
    // processes that were asked to quit already
    private asked = new Set<string>()

    constructor() {
        super({ orientation: Gtk.Orientation.VERTICAL, spacing: 2, cssClasses: ["sm-card"] });
        const header = cardHeader(ICON_PROCESSES, "Processes");
        for (const [key, label] of [["cpu", "CPU"], ["memory", "Memory"]] as const) {
            const button = new Gtk.Button({ label, cssClasses: ["qs-pill"], tooltipText: `Sort by ${label}` });
            button.connect("clicked", () => {
                this.sortBy = key;
                this.sync();
            });
            this.sortButtons.set(key, button);
            header.append(button);
        }
        this.append(header);

        const isForced = (process: Process) => this.asked.has(this.key(process));
        for (let i = 0; i < PROCESS_ROWS; i++) {
            const row = new ProcessRow(
                asking => {
                    this.reset();
                    this.asking = true;
                    asking.ask(isForced);
                },
                process => {
                    this.reset();
                    if (process) this.end(process);
                },
            );
            this.rows.push(row);
            this.append(row);
        }
        this.append(this.error);
        this.sync();
    }

    private key(process: Process): string {
        return `${process.pid}:${process.started}`;
    }

    // back to the plain list, also when the popover closes
    public reset() {
        this.asking = false;
        this.error.set_visible(false);
        this.sync();
    }

    public async load() {
        if (this.loading) return;
        this.loading = true;
        try {
            this.processes = await readProcesses();
            if (!this.asking) this.sync();
        } catch (err) {
            print("system monitor: reading the processes failed:", err);
        } finally {
            this.loading = false;
        }
    }

    private async end(process: Process) {
        const key = this.key(process);
        try {
            await endProcess(process, this.asked.has(key));
            this.asked.add(key);
        } catch (err) {
            // somebody else's, usually root's
            this.error.set_label(`${appName(process)} could not be ended: ${err instanceof Error ? err.message : err}`);
            this.error.set_visible(true);
        }
        this.load();
    }

    private sync() {
        this.asking = false;
        for (const [key, button] of this.sortButtons) setClass(button, "sm-sort-on", key === this.sortBy);
        const sorted = [...this.processes].sort((a, b) => b[this.sortBy] - a[this.sortBy] || b.memory - a.memory);
        this.rows.forEach((row, index) => row.showProcess(sorted[index] ?? null));
    }
}

GObject.registerClass({ GTypeName: "SystemMonitorProcessList" }, ProcessList);

// ---- disks: a usage bar per disk, the throughput of all of them on top
class DiskList extends Gtk.Box {
    private throughput = new Gtk.Label({ xalign: 1, cssClasses: ["sm-card-details"] })
    private list = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6 })

    constructor() {
        super({ orientation: Gtk.Orientation.VERTICAL, spacing: 6, cssClasses: ["sm-card"] });
        const header = cardHeader(ICON_DISK, "Disks");
        header.append(this.throughput);
        this.append(header);
        this.append(this.list);
    }

    public setThroughput(sample: Sample) {
        this.throughput.set_label(`Read ${rate(sample.diskRead)}  ·  Write ${rate(sample.diskWrite)}`);
    }

    public async load() {
        try {
            const disks = await readDisks();
            for (let child = this.list.get_first_child(); child; child = this.list.get_first_child()) this.list.remove(child);
            for (const disk of disks) this.list.append(this.row(disk));
        } catch (err) {
            print("system monitor: reading the disks failed:", err);
        }
    }

    private row(disk: Disk): Gtk.Box {
        const share = disk.total > 0 ? disk.used / disk.total : 0;
        const row = new Gtk.Box({ spacing: 8, cssClasses: ["sm-disk-row"], tooltipText: `${disk.mount}\n${size(disk.total - disk.used)} free` });
        // the last folder says which disk it is, the whole path is in the tooltip
        row.append(new Gtk.Label({ label: disk.mount === "/" ? "System" : GLib.path_get_basename(disk.mount), xalign: 0, widthChars: 11, maxWidthChars: 11, ellipsize: Pango.EllipsizeMode.END }));
        row.append(new Gtk.ProgressBar({ fraction: share, hexpand: true, valign: Gtk.Align.CENTER, cssClasses: ["sm-disk"] }));
        row.append(new Gtk.Label({ label: `${size(disk.used)} / ${size(disk.total)}`, xalign: 1, widthChars: 16, cssClasses: ["sm-process-value"] }));
        setClass(row, "sm-warn", share >= FULL_DISK);
        return row;
    }
}

GObject.registerClass({ GTypeName: "SystemMonitorDiskList" }, DiskList);

let instance: SystemMonitor | null = null;

export function toggleSystemMonitor() {
    instance?.toggle();
}

export default class SystemMonitor extends Island {
    // the island's numbers, in place of the plain icon
    private stats = new Gtk.Box({ cssClasses: ["sm-island"] })
    private cpuStat = new IslandStat(ICON_CPU, ["99"], true)
    private memoryStat = new IslandStat(ICON_MEMORY, ["99"], true)
    private gpuStat = new IslandStat(ICON_GPU, ["99"], true)
    private tempStat = new IslandStat(ICON_TEMP, ["99°"], false)
    private powerStat = new IslandStat(ICON_POWER, ["999W"], false)
    private networkStat = new IslandStat(ICON_NETWORK, ["↑999K", "↓999K"], true)

    private cpuCard = new StatCard(ICON_CPU, "CPU", s => [percent(s.cpu), degrees(s.cpuTemp)].join("  ·  "))
    private gpuCard = new StatCard(ICON_GPU, "GPU", s => [percent(s.gpu), degrees(s.gpuTemp)].join("  ·  "))
    private memoryCard = new StatCard(ICON_MEMORY, "Memory", s => `${gib(s.memUsed)} GiB`)
    private networkCard = new StatCard(ICON_NETWORK, "Network", s => `↓ ${rate(s.netDown)}  ↑ ${rate(s.netUp)}`)
    private powerCard = new StatCard(ICON_POWER, "Power", s => totalPower(s.power), true)
    private disks = new DiskList()
    private processes = new ProcessList()
    private missionCenter = new Gtk.Button({ cssClasses: ["qs-pill", "qs-head-pill"], valign: Gtk.Align.CENTER })
    private pin = iconButton(ICON_PIN, { cssClasses: ["qs-power"], tooltipText: "Keep it open" })
    private pinning = false

    constructor() {
        super(ICON_MONITOR);
        instance = this;

        // the tooltip belongs to the content: on the island itself it would also
        // show up over the popover, which is a child of it
        for (const stat of [this.cpuStat, this.memoryStat, this.gpuStat, this.tempStat, this.powerStat, this.networkStat]) this.stats.append(stat);
        this.append(this.stats);

        this.buildPopover();
        this.popover!.connect("show", () => this.onOpen());
        this.popover!.connect("closed", () => {
            this.processes.reset();
            // closed for good: the next time it behaves like the other panels
            if (!this.pinning) this.syncPin(false);
        });

        onSample(() => {
            this.syncIsland();
            if (!this.popover!.get_visible()) return;
            this.syncCards();
            this.processes.load();
        });
        onSettingsChanged((_settings, changed) => {
            if (changed.some(key => key.startsWith("monitor"))) this.syncIsland();
        });
        this.syncIsland();
    }

    public toggle() {
        if (this.popover!.get_visible()) this.popover!.popdown();
        else this.popover!.popup();
    }

    // pinned: a click elsewhere or another panel leaves it open. GTK only looks
    // at this while opening, so the panel is opened again
    private setPinned(pinned: boolean) {
        this.pinning = true;
        this.popover!.popdown();
        this.syncPin(pinned);
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this.pinning = false;
            this.popover!.popup();
            return GLib.SOURCE_REMOVE;
        });
    }

    private syncPin(pinned: boolean) {
        this.popover!.set_autohide(!pinned);
        this.pin.icon.set_label(pinned ? ICON_PINNED : ICON_PIN);
        this.pin.set_tooltip_text(pinned ? "Unpin" : "Keep it open");
        toggleClass(this.pin, "qs-power-on", pinned);
    }

    private buildPopover() {
        const panel = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 8, cssClasses: ["sm-panel"] });
        const header = new Gtk.Box({ spacing: 8, marginBottom: 4 });
        header.append(new Gtk.Label({ label: "System", xalign: 0, hexpand: true, cssClasses: ["qs-title"] }));
        const label = new Gtk.Box({ spacing: 8 });
        label.append(new Gtk.Label({ label: "Mission Center" }));
        label.append(new IconLabel(ICON_OPEN));
        this.missionCenter.set_child(label);
        this.missionCenter.connect("clicked", () => this.openMissionCenter());
        header.append(this.missionCenter);
        this.pin.connect("clicked", () => this.setPinned(this.popover!.get_autohide()));
        header.append(this.pin);
        panel.append(header);

        const cards = new Gtk.Grid({ columnSpacing: 8, rowSpacing: 8, columnHomogeneous: true });
        cards.attach(this.cpuCard, 0, 0, 1, 1);
        if (hasGpu) {
            cards.attach(this.gpuCard, 1, 0, 1, 1);
            cards.attach(this.memoryCard, 0, 1, 1, 1);
            cards.attach(this.networkCard, 1, 1, 1, 1);
        } else {
            cards.attach(this.memoryCard, 1, 0, 1, 1);
            cards.attach(this.networkCard, 0, 1, 2, 1);
        }
        cards.attach(this.powerCard, 0, 2, 2, 1);
        panel.append(cards);
        panel.append(this.disks);
        panel.append(this.processes);
        this.popoverBox!.append(panel);
    }

    private onOpen() {
        const installed = GLib.find_program_in_path(MISSION_CENTER) !== null;
        this.missionCenter.set_sensitive(installed);
        this.missionCenter.set_tooltip_text(installed ? "Open Mission Center" : "Not installed: sudo pacman -S mission-center");
        this.syncCards();
        this.disks.load();
        // a CPU share needs two readings: the second one soon, not a whole interval later
        this.processes.load();
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, () => {
            this.processes.load();
            return GLib.SOURCE_REMOVE;
        });
    }

    // started by Hyprland, so it doesn't close when the bar restarts
    private openMissionCenter() {
        this.popover!.popdown();
        execAsync(["hyprctl", "dispatch", `hl.dsp.exec_cmd("${MISSION_CENTER}")`])
            .catch(err => print("system monitor: starting Mission Center failed:", err));
    }

    private syncIsland() {
        const now = history[history.length - 1];
        // the CPU's temperature, or the graphics card's while only that one is too hot
        const [hotCpu, hotGpu, full] = [cpuHot(), gpuHot(), memoryFull()];
        const hot = hotCpu || hotGpu;
        const memory = (sample: Sample) => sample.memTotal > 0 ? sample.memUsed / sample.memTotal : 0;
        this.cpuStat.update([share(now?.cpu ?? null)], false, history.map(s => s.cpu));
        this.memoryStat.update([share(now ? memory(now) : null)], full, history.map(memory));
        this.gpuStat.update([share(now?.gpu ?? null)], false, history.map(s => s.gpu));
        this.tempStat.update([degrees((hotGpu && !hotCpu ? now?.gpuTemp : now?.cpuTemp) ?? null)], hot);
        this.powerStat.update([now?.power ? `${Math.round(now.power.total)}W` : "–"], false);
        this.networkStat.update([`↑${shortRate(now?.netUp ?? 0)}`, `↓${shortRate(now?.netDown ?? 0)}`], false,
            history.map(s => s.netDown), networkScale(), history.map(s => s.netUp));

        // what is switched off still shows up while it warns
        const settings = getSettings();
        const loads = settings.monitorGraphs || settings.monitorNumbers;
        const shown: Array<[IslandStat, boolean]> = [
            [this.cpuStat, settings.monitorCpu && loads],
            [this.memoryStat, (settings.monitorMemory && loads) || full],
            [this.gpuStat, settings.monitorGpu && loads && hasGpu],
            [this.tempStat, (settings.monitorTemp && (!now || now.cpuTemp !== null)) || hot],
            [this.powerStat, settings.monitorPower && (!now || now.power !== null)],
            [this.networkStat, settings.monitorNetwork && loads],
        ];
        for (const [stat, visible] of shown) stat.set_visible(visible);
        const any = shown.some(([, visible]) => visible);
        this.stats.set_visible(any);
        toggleClass(this, "island-warn", hot || full);
        this.islandLabel.set_visible(!any);
        if (!now) return;

        const lines = [`CPU ${percent(now.cpu)}, ${degrees(now.cpuTemp)}${hotCpu ? " (hot)" : ""}`];
        if (now.gpu !== null) lines.push(`GPU ${percent(now.gpu)}, ${degrees(now.gpuTemp)}${hotGpu ? " (hot)" : ""}`);
        lines.push(`Memory ${gib(now.memUsed)} of ${gib(now.memTotal)} GiB${full ? " (nearly full)" : ""}`);
        if (now.power) lines.push(`Power ${totalPower(now.power)}`);
        lines.push(`Network ↓ ${rate(now.netDown)}, ↑ ${rate(now.netUp)}`);
        this.stats.set_tooltip_text(lines.join("\n"));
        this.islandLabel.set_tooltip_text(lines.join("\n"));
    }

    private syncCards() {
        const now = history[history.length - 1];
        if (!now) return;
        this.cpuCard.update(percent(now.cpu), degrees(now.cpuTemp), cpuHot(), history.map(s => s.cpu));

        const gpuDetails = now.gpu === null ? ["asleep"] : [degrees(now.gpuTemp)];
        if (now.gpuPower !== null) gpuDetails.push(`${Math.round(now.gpuPower)} W`);
        if (now.vramUsed !== null && now.vramTotal !== null) gpuDetails.push(`${gib(now.vramUsed)} / ${gib(now.vramTotal)} GiB`);
        this.gpuCard.update(percent(now.gpu), gpuDetails.join("  ·  "), gpuHot(), history.map(s => s.gpu));

        let memory = `${gib(now.memUsed)} / ${gib(now.memTotal)} GiB`;
        if (now.swapUsed > 1024 ** 3 / 10) memory += `  ·  Swap ${gib(now.swapUsed)}`;
        const total = now.memTotal || 1;
        this.memoryCard.update(percent(now.memUsed / total), memory, memoryFull(), history.map(s => s.memUsed / total));

        this.networkCard.update(`↓ ${rate(now.netDown)}`, `↑ ${rate(now.netUp)}`, false,
            history.map(s => s.netDown), networkScale(), history.map(s => s.netUp));
        const powers = history.map(s => s.power?.total ?? 0);
        this.powerCard.update(totalPower(now.power), powerDetails(now.power), false, powers, Math.max(POWER_MIN_SCALE, ...powers));
        this.disks.setThroughput(now);
    }
}

GObject.registerClass({ GTypeName: "SystemMonitor" }, SystemMonitor);
