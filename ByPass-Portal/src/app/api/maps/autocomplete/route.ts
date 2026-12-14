import { handleInternalAutocomplete } from "@/lib/ola-maps/route-handlers"

export async function GET(request: Request) {
  return handleInternalAutocomplete(request)
}
