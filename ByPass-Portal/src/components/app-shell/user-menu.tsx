"use client"

import { LogOut, ShieldCheck } from "lucide-react"

import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { signOut } from "@/lib/auth/actions"

function initials(name: string | null, email: string | null) {
  const source = name?.trim() || email?.trim() || "?"
  const parts = source.split(/\s+/).filter(Boolean)
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase()
  return source.slice(0, 2).toUpperCase()
}

export function UserMenu({
  name,
  email,
  orgName,
  isOrgAdmin,
}: {
  name: string | null
  email: string | null
  orgName: string | null
  isOrgAdmin: boolean
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="hover:bg-accent/60 h-8.5 gap-2 rounded-full pl-1.5 sm:pr-2.5"
        >
          <Avatar className="size-6.5">
            <AvatarFallback className="bg-primary/15 text-primary text-[10px] font-bold">
              {initials(name, email)}
            </AvatarFallback>
          </Avatar>
          <span className="hidden max-w-32 truncate text-xs font-semibold sm:inline">
            {name || email}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="font-normal">
          <div className="flex flex-col gap-0.5 py-0.5">
            <span className="truncate text-sm font-semibold">{name || "—"}</span>
            <span className="text-muted-foreground truncate text-xs">{email}</span>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-muted-foreground flex items-center gap-1.5 text-xs font-normal">
          <ShieldCheck className="size-3.5 shrink-0" />
          <span className="truncate">{orgName || "No organization"}</span>
          {isOrgAdmin ? (
            <span className="bg-primary/15 text-primary ml-auto rounded-full px-2 py-0.5 text-[10px] font-bold">
              Admin
            </span>
          ) : null}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <form action={signOut}>
          <DropdownMenuItem asChild variant="destructive">
            <button type="submit" className="w-full">
              <LogOut className="size-4" />
              Sign out
            </button>
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
