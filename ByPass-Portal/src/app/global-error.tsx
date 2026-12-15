"use client"

import { useEffect } from "react"

/**
 * Last resort for errors in the root layout itself. It replaces the whole document, so it can't use the
 * app's styles, fonts or providers: plain inline styles that read well in light and dark mode.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error)
  }, [error])
  const digest =
    error && typeof error === "object" && "digest" in error && typeof (error as { digest?: unknown }).digest === "string"
      ? (error as { digest: string }).digest
      : null

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
          colorScheme: "light dark",
        }}
      >
        <title>Something went wrong · ByPass</title>
        <div role="alert" style={{ maxWidth: 420, padding: 32, textAlign: "center" }}>
          <h1 style={{ fontSize: 20, margin: "0 0 8px" }}>Something went wrong</h1>
          <p style={{ opacity: 0.75, fontSize: 14, lineHeight: 1.5, margin: "0 0 20px" }}>
            The app couldn&apos;t load. Your data is safe. Try again, or reload the page.
          </p>
          <button
            type="button"
            onClick={() => retry()}
            style={{
              padding: "10px 18px",
              borderRadius: 10,
              border: "none",
              background: "#6d3aa6",
              color: "white",
              fontSize: 14,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Try again
          </button>
          {digest ? <p style={{ opacity: 0.6, fontSize: 11, marginTop: 16, fontFamily: "monospace" }}>Reference: {digest}</p> : null}
        </div>
      </body>
    </html>
  )
}
