"use client";
import type { Status } from "./status";

export function StatusPanel({ initialLabel }: { initialLabel: string }) {
  const status: Pick<Status, "label"> = { label: initialLabel };
  return <p>{status.label}</p>;
}
