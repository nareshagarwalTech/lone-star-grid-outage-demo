// The chunks as dots on a flat picture, with the ones a search compared and the way it took.
import { fmtNum } from "@/lib/api";
import type { FlatMap, GraphWalk } from "@/lib/insideVectors";

const W = 640, H = 400, PAD = 10;

export function VectorMap({ map, walk, exact }: { map: FlatMap; walk: GraphWalk; exact: boolean }) {
  const at = (row: number): [number, number] => [PAD + map.points[row][0] * (W - 2 * PAD), PAD + map.points[row][1] * (H - 2 * PAD)];
  const compared = new Set(walk.compared), best = new Set(walk.exact.map((e) => e.row));
  const missed = new Set(exact ? [] : walk.exact.filter((e) => !e.found).map((e) => e.row));
  const seen = (row: number) => exact || compared.has(row);
  const rows = map.points.map((_, i) => i).filter((i) => !best.has(i)).sort((a, b) => Number(seen(a)) - Number(seen(b)));
  const down = walk.moves.filter((m, i) => m.level > 0 || i === walk.moves.findIndex((x) => x.level === 0)).map((m) => at(m.row));
  const key = [
    ["fill-muted-foreground", "Not compared"], ["fill-primary", "Compared"], ["fill-success", "Closest six, found"], ...(missed.size ? [["fill-destructive", "Closest six, missed"]] : []),
  ];
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" className="w-full rounded-lg bg-muted ring-1 ring-border"
        aria-label={exact ? `All ${fmtNum(walk.total)} chunks compared` : `${fmtNum(walk.compared.length)} of ${fmtNum(walk.total)} chunks compared`}>
        {rows.map((i) => { const [x, y] = at(i); return <circle key={i} cx={x} cy={y} r={seen(i) ? 2.6 : 1.8} className={seen(i) ? "fill-primary" : "fill-muted-foreground"} />; })}
        {!exact && down.length > 1 && <polyline points={down.map((p) => p.join(",")).join(" ")} className="fill-none stroke-foreground" strokeWidth={1.5} strokeDasharray="5 3" />}
        {!exact && <g><circle cx={down[0][0]} cy={down[0][1]} r={6} className="fill-background stroke-foreground" strokeWidth={2} /><text x={Math.min(down[0][0] + 10, W - 44)} y={down[0][1] + 5} className="fill-foreground stroke-background text-[14px] font-semibold [paint-order:stroke]" strokeWidth={4}>Start</text></g>}
        {[...best].map((i) => { const [x, y] = at(i); return <circle key={i} cx={x} cy={y} r={6} className={`${missed.has(i) ? "fill-destructive" : "fill-success"} stroke-background`} strokeWidth={1.5} />; })}
      </svg>
      <figcaption className="mt-2 text-sm text-foreground">
        <span className="flex flex-wrap gap-x-4 gap-y-1">
          {key.filter(([, label]) => !exact || label !== "Not compared").map(([fill, label]) => <span key={label} className="inline-flex items-center gap-1.5"><svg width="10" height="10" aria-hidden><circle cx="5" cy="5" r="4.5" className={fill} /></svg>{label}</span>)}
          {!exact && <span className="inline-flex items-center gap-1.5"><svg width="22" height="10" aria-hidden><line x1="0" x2="22" y1="5" y2="5" className="stroke-foreground" strokeWidth={1.5} strokeDasharray="5 3" /></svg>Way down through the levels</span>}
        </span>
        <span className="mt-1 block text-xs text-muted-foreground">Each dot is one chunk. The picture squeezes 384 numbers into 2, so neighbours here are only roughly neighbours in the search.</span>
      </figcaption>
    </figure>
  );
}
