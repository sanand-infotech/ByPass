import { NextResponse } from "next/server"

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
