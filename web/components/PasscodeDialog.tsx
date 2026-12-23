"use client";

import { useEffect, useRef, useState } from "react";
import { setPasscodePrompt } from "@/lib/passcode";

/** Opens when the server says that an action needs the presenter passcode, then the action goes on by itself. */
export function PasscodeDialog() {
  const [waiting, setWaiting] = useState<{ message: string; done: (v: string | null) => void } | null>(null);
  const [value, setValue] = useState("");
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    setPasscodePrompt((message) => new Promise((done) => { setValue(""); setWaiting({ message, done }); }));
    return () => setPasscodePrompt(null);
  }, []);
  useEffect(() => { if (waiting) box.current?.showModal(); }, [waiting]);
  const finish = (v: string | null) => { waiting?.done(v); setWaiting(null); box.current?.close(); };
  return (
    <dialog ref={box} onCancel={(e) => { e.preventDefault(); finish(null); }} aria-label="Presenter passcode"
      className="m-auto w-[min(22rem,calc(100vw-2rem))] rounded-xl bg-white p-5 text-sm text-slate-700 shadow-xl backdrop:bg-slate-900/40">
      <form onSubmit={(e) => { e.preventDefault(); if (value.trim()) finish(value.trim()); }}>
        <div className="font-semibold text-slate-900">Presenter passcode</div>
        <p className="mt-1 text-slate-600">{waiting?.message}</p>
        <input type="password" autoFocus autoComplete="off" aria-label="Passcode" value={value} onChange={(e) => setValue(e.target.value)}
          className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2" />
        <div className="mt-3 flex justify-end gap-2">
          <button type="button" onClick={() => finish(null)} className="rounded-lg px-3 py-1.5 text-slate-600 hover:bg-slate-100">Cancel</button>
          <button type="submit" disabled={!value.trim()} className="rounded-lg bg-slate-900 px-3 py-1.5 font-medium text-white disabled:opacity-40">Continue</button>
        </div>
      </form>
    </dialog>
  );
}
