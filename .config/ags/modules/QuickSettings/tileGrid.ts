// Arranges tiles by how many there are: spread evenly over as few rows as
// possible, the fuller rows on top. With three per row: 3 -> 3, 4 -> 2+2,
// 5 -> 3+2, 7 -> 3+2+2. Every row fills the panel's width, so there are no gaps.
import { Gtk } from "ags/gtk4";
import GObject from "gnim/gobject";
import { clearBox } from "../ui";

const SPACING = 8;

// the number of tiles in each row
export function rowSizes(count: number, perRow: number): number[] {
    const rows = Math.ceil(count / perRow);
    return Array.from({ length: rows }, (_, row) => Math.floor(count / rows) + (row < count % rows ? 1 : 0));
}

export default class TileGrid extends Gtk.Box {
    constructor() {
        super({ orientation: Gtk.Orientation.VERTICAL, spacing: SPACING });
    }

    public setTiles(tiles: Gtk.Widget[], perRow: number) {
        for (let row = this.get_first_child(); row; row = row.get_next_sibling()) clearBox(row as Gtk.Box);
        clearBox(this);
        const left = [...tiles];
        for (const size of rowSizes(tiles.length, perRow)) {
            const row = new Gtk.Box({ spacing: SPACING, homogeneous: true });
            for (const tile of left.splice(0, size)) row.append(tile);
            this.append(row);
        }
        // without tiles no empty gap in the panel
        this.set_visible(tiles.length > 0);
    }
}

GObject.registerClass({ GTypeName: "TileGrid" }, TileGrid);
