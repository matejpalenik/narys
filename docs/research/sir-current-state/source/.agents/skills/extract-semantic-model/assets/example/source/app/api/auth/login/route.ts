import { NextResponse } from "next/server";
import { Authentication } from "../../../../src/auth/authentication";
import { SessionRepository } from "../../../../src/auth/session";

export async function POST(request: Request) {
  const user = await Authentication.requireUser(request);
  SessionRepository.save(user.id);
  return NextResponse.json({ ok: true });
}
