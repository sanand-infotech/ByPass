import { handleInternalDirections } from "@/lib/ola-maps/route-handlers"

export async function GET(request: Request) {
  return handleInternalDirections(request)
}

export async function POST(request: Request) {
  return handleInternalDirections(request)
}
