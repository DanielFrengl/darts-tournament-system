"use client";

import dynamic from "next/dynamic";

/**
 * The counter keeps the leg in progress in localStorage, so it renders in the
 * browser only — no server HTML to disagree with what was saved.
 */
export const X01CounterClient = dynamic(
  () => import("./X01Counter").then((m) => m.X01Counter),
  { ssr: false, loading: () => <p className="text-muted-foreground">Načítám počítadlo…</p> }
);
