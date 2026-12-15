// Labels for an organisation's tickets to the ByPass team. Import-free: used by server pages and client components.

export const PLATFORM_CATEGORY_LABEL: Record<string, string> = {
  billing: "Billing",
  account: "Account & logins",
  technical: "Something isn't working",
  feature: "Feature request",
  other: "Other",
}

/** Status as the organisation sees it. */
export function orgTicketStatus(status: string): { label: string; waitingOnYou: boolean } {
  if (status === "answered") return { label: "ByPass replied", waitingOnYou: true }
  if (status === "closed") return { label: "Closed", waitingOnYou: false }
  return { label: "Waiting for ByPass", waitingOnYou: false }
}
