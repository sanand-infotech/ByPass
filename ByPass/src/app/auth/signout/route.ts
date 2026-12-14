import { NextResponse, type NextRequest } from "next/server"

import { createClient } from "@/lib/supabase/server"

/** Signs out (POST only, so a link or prefetch can't do it) and goes back to /login. */
export async function POST(req: NextRequest) {
  const supabase = await createClient()
  await supabase.auth.signOut()
  const error = req.nextUrl.searchParams.get("error")
  const url = new URL(error ? `/login?error=${encodeURIComponent(error)}` : "/login", req.url)
  return NextResponse.redirect(url, { status: 303 })
}
