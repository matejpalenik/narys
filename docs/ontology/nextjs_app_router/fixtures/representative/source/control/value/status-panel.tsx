"use client";
import { Status } from "./status";

export function StatusPanel({ initialLabel }: { initialLabel: string }) {
  const status = new Status(initialLabel);
  return <p>{status.label}</p>;
}
