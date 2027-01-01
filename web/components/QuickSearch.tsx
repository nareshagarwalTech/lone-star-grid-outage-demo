"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { openHood } from "@/lib/hood";
import { HOW_IT_WORKS } from "@/lib/howItWorks";
import { LAYERS } from "@/lib/inside";
import { LAYER_FIND, LAYER_STEPS } from "@/lib/insideSteps";
import { NAV_GROUPS } from "@/lib/nav";
import { HOOD_TOPICS } from "@/lib/underHood";
import { useApp } from "./AppState";

type Hit = { id: string; icon: string; label: string; note?: string; run: () => void };
const SEGMENTS = 1200; // SEG-0001 to SEG-1200

/** Ctrl/⌘ + K: jump to a page, open a power line, or hand the text to Ask. Type, arrow keys, Enter. */
export function QuickSearch({ onClose, onSegment, onAsk }: { onClose: () => void; onSegment: (id: string) => void; /** Left out on the Ask page itself. */ onAsk?: (q: string) => void }) {
  const { learning } = useApp();
  const router = useRouter();
  const path = usePathname();
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLUListElement>(null);

  // A native modal dialog keeps the keyboard inside it, closes on Escape and gives the focus back.
  useEffect(() => { const d = dialog.current; d?.showModal(); return () => d?.close(); }, []);
  useEffect(() => { list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" }); }, [at]);

  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const pages: Hit[] = NAV_GROUPS.filter((g) => !g.learning || learning).flatMap((g) => g.items.map((n) => ({ n, g })))
    .map(({ n, g }) => {
      const label = n.label.toLowerCase(), all = `${label} ${g.label.toLowerCase()} ${n.find ?? ""}`;
      return { n, g, score: !words.every((w) => all.includes(w)) ? 0 : words.every((w) => label.includes(w)) ? 2 : 1 };
    })
    .filter((x) => x.score > 0).sort((a, b) => b.score - a.score)
    .map(({ n }) => ({ id: n.href, icon: n.icon, label: n.label, note: HOW_IT_WORKS[n.href]?.what, run: () => router.push(n.href) }));
  const topics: Hit[] = !words.length ? [] : HOOD_TOPICS
    .map((t) => {
      const label = t.label.toLowerCase(), all = `${label} ${t.find}`;
      return { t, score: !words.every((w) => all.includes(w)) ? 0 : words.every((w) => label.includes(w)) ? 2 : 1 };
    })
    .filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 6)
    .map(({ t }) => ({ id: `topic-${t.id}`, icon: "⚙", label: t.label, note: t.lead, run: () => { if (path === t.href) openHood(t.id); else router.push(`${t.href}?hood=${t.id}`); } }));
  const layerName = (id: string) => LAYERS.find((l) => l.id === id)!.label;
  const inside: Hit[] = !words.length ? [] : [
    ...LAYERS.map((l) => ({ id: l.id, label: l.label, note: l.what, find: LAYER_FIND[l.id] ?? "", href: `/inside?layer=${l.id}` })),
    ...LAYER_STEPS.map((s) => ({ id: `${s.layer}-${s.id}`, label: s.title, note: `${layerName(s.layer)}: ${s.label}`, find: `${s.label} ${s.find ?? ""}`, href: `/inside?layer=${s.layer}&step=${s.id}` })),
  ].map((x) => {
    const label = x.label.toLowerCase(), all = `${label} ${x.find.toLowerCase()}`;
    return { x, score: !words.every((w) => all.includes(w)) ? 0 : words.every((w) => label.includes(w)) ? 2 : 1 };
  })
    .filter((h) => h.score > 0).sort((a, b) => b.score - a.score).slice(0, 6)
    .map(({ x }) => ({ id: `inside-${x.id}`, icon: "▤", label: x.label, note: x.note, run: () => router.push(x.href) }));
  const num = Number(q.trim().match(/^(?:seg[-\s]?)?(\d{1,4})$/i)?.[1]);
  const seg = num >= 1 && num <= SEGMENTS ? `SEG-${String(num).padStart(4, "0")}` : null;
  const hits: Hit[] = [
    ...(seg ? [{ id: "seg", icon: "ϟ", label: `Power line ${seg}`, note: "Its outage chance and the reasons behind it", run: () => onSegment(seg) }] : []),
    ...pages,
    ...topics,
    ...inside,
    ...(q.trim() && onAsk ? [{ id: "ask", icon: "✦", label: `Ask: “${q.trim()}”`, note: "Puts the question in the Ask panel", run: () => onAsk(q.trim()) }] : []),
  ];
  const cur = Math.min(at, hits.length - 1);
  const pick = (h?: Hit) => { if (h) { onClose(); h.run(); } };

  return (
    <dialog ref={dialog} onClose={onClose} onClick={(e) => { if (e.target === dialog.current) onClose(); }} aria-label="Search"
      className="mx-auto mt-[12vh] w-[min(36rem,calc(100vw-1.5rem))] rounded-xl bg-card p-0 text-foreground shadow-lg backdrop:bg-foreground/50 max-sm:mt-3 short:mt-2">
      <div className="flex items-center gap-2 border-b border-border px-4">
        <span aria-hidden className="text-lg text-muted-foreground">⌕</span>
        <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }} placeholder="Search pages and topics, or a power line like 487"
          role="combobox" aria-label="Search pages, topics and power lines" aria-expanded aria-controls="quick-hits" aria-activedescendant={hits[cur] ? `hit-${cur}` : undefined}
          autoComplete="off" spellCheck={false}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setAt((cur + 1) % hits.length); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setAt((cur - 1 + hits.length) % hits.length); }
            else if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); pick(hits[cur]); }
          }}
          className="min-w-0 flex-1 bg-transparent py-3.5 text-base outline-none focus-visible:outline-none!" />
        <button onClick={onClose} aria-label="Close search" className="rounded-md px-2 py-1 text-muted-foreground hover:bg-muted max-lg:px-3 max-lg:py-2">✕</button>
      </div>
      <ul ref={list} id="quick-hits" role="listbox" aria-label="Results" className="max-h-[min(24rem,55dvh)] overflow-y-auto overscroll-contain p-2">
        {hits.map((h, i) => (
          <li key={h.id} id={`hit-${i}`} role="option" aria-selected={i === cur} onClick={() => pick(h)} onPointerMove={() => { if (i !== cur) setAt(i); }}
            className={`flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 ${i === cur ? "bg-info-soft" : ""}`}>
            <span aria-hidden className="grid h-6 w-6 shrink-0 place-items-center rounded bg-muted text-xs text-muted-foreground">{h.icon}</span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{h.label}</span>
              {h.note && <span className="block truncate text-xs text-muted-foreground">{h.note}</span>}
            </span>
          </li>
        ))}
      </ul>
      <div className="border-t border-border px-4 py-2 text-[11px] text-muted-foreground max-lg:hidden">↑ ↓ to move · Enter to open · Esc to close</div>
    </dialog>
  );
}
