import type { Metadata } from "next";
import { ShieldAlert } from "lucide-react";
import { notFound } from "next/navigation";

import { DatabaseQueryView } from "@/components/database-query/database-query-view";
import { requireCurrentUser } from "@/lib/auth/current-user";

export const metadata: Metadata = { title: "Run Database Query" };

// Hidden from the portal for now: the page answers 404 and its sidebar link is commented out in
// src/components/app-shell/nav-data.ts. Set to false (and restore the link) to bring it back.
const PAGE_HIDDEN = true;

export default async function DatabaseQueryPage() {
  if (PAGE_HIDDEN) notFound();
  const user = await requireCurrentUser();

  if (!user.isOrgAdmin) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <div className="bg-card flex max-w-md flex-col items-center gap-3 rounded-2xl border p-8 text-center">
          <span className="bg-destructive/10 text-destructive flex size-12 items-center justify-center rounded-xl">
            <ShieldAlert className="size-6" />
          </span>
          <h1 className="text-lg font-bold">Org Admin Required</h1>
          <p className="text-muted-foreground text-sm">
            Only the organization administrator can request database queries.
          </p>
        </div>
      </div>
    );
  }

  return <DatabaseQueryView />;
}
