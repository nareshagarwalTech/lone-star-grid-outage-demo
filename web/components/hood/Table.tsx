/** A small plain table for the drawer. The first column is the name of the row. */
export function HoodTable({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="scroll-x">
      <table className="w-full text-sm tabular-nums @max-xl:min-w-[30rem]">
        <thead className="text-left text-xs text-muted-foreground"><tr>{head.map((h, i) => <th key={h || i} className={`py-1 font-medium ${i ? "pl-3 text-right" : ""}`}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={i} className="border-t border-border">{r.map((c, j) => <td key={j} className={`py-1.5 align-top ${j ? "pl-3 text-right" : "text-foreground"}`}>{c}</td>)}</tr>))}</tbody>
      </table>
    </div>
  );
}
