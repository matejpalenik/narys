"use client";

export default function Page() {
  return <button onClick={() => fetch("/api/auth/login", { method: "POST" })}>Start session</button>;
}
