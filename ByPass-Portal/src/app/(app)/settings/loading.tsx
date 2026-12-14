import { PageSkeleton } from "@/components/shared/page-skeleton"

export default function Loading() {
  return <PageSkeleton stats={0} rows={4} toolbar={false} />
}
