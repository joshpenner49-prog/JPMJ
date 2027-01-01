// JP Pit Wall view layer: the timing tower's columns, defined once.
//
// The order, class names and header text of every tower column live here and nowhere else. The
// tower builds its header and its rows from this list, and sets the grid template from it: one track
// per column, each track's width read from a CSS custom property `--w-<key>` on `.pw-tower`.
// pitwall.css sets only those widths, per layout. A layout hides a column by giving its width an
// empty value (`--w-lap: ;`), which removes the track from the template, and `display: none` on
// the column's cells (both, because a hidden cell must neither take a track nor be drawn).
//
// head: header text, or a function of the session's gap headings (["INT", "GAP"] or ["BEST", "GAP"]).

export const TOWER_COLUMNS = [
  { key: "pos", cls: "c-pos", head: "P" },
  { key: "drv", cls: "c-drv", head: "Driver" },
  { key: "st", cls: "c-st", head: "" },
  { key: "a", cls: "c-a", head: (heads) => heads[0] },
  { key: "b", cls: "c-b", head: (heads) => heads[1] },
  { key: "lap", cls: "c-lap", head: "Lap" },
  { key: "last", cls: "c-last", head: "Last lap" },
  { key: "s1", cls: "c-s c-s1", head: "S1" },
  { key: "s2", cls: "c-s c-s2", head: "S2" },
  { key: "s3", cls: "c-s c-s3", head: "S3" },
  { key: "ty", cls: "c-ty", head: "Tyre" },
  { key: "pit", cls: "c-pit", head: "Pit" },
];

/** The grid template every header and row uses: `var(--w-pos) var(--w-drv) ...`. */
export const TOWER_TEMPLATE = TOWER_COLUMNS.map((c) => `var(--w-${c.key})`).join(" ");

/** Header text of a column for the session's gap headings. */
export const headText = (col, heads) => (typeof col.head === "function" ? col.head(heads) : col.head);
