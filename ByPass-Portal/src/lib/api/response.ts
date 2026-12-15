import { NextResponse } from "next/server"

import { describeDbError } from "@/lib/api/db-errors"

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, x-api-key, x-supabase-token, x-supabase-access-token",
}

export function apiCorsPreflight() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS })
}

export function apiOk<T>(data: T, status = 200) {
  return NextResponse.json({ ok: true, data }, { status, headers: CORS_HEADERS })
}

/**
 * A failed Supabase (database or storage) call as an API error. The client gets a safe status, code and
 * message (see describeDbError); the real error is logged on the server. `status` and `code` are used
 * for errors that don't map to a known class.
 */
export function apiDbError(
  err: { code?: string | null; message?: string | null; details?: string | null } | null | undefined,
  status = 500,
  code = "db_error"
) {
  const d = describeDbError(err ?? null, status, code)
  if (d.status >= 500 || d.code === code) {
    console.error(`[api] ${d.status} ${d.code}:`, err?.code ?? "", err?.message ?? err)
  }
  return apiError(d.message, d.status, d.code)
}

export function apiError(
  message: string,
  status = 400,
  code?: string,
  extra?: Record<string, unknown>
) {
  return NextResponse.json(
    { ok: false, error: { message, ...(code ? { code } : {}), ...extra } },
    { status, headers: CORS_HEADERS }
  )
}
