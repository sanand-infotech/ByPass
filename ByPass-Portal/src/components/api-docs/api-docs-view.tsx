"use client"

import { useMemo, useState } from "react"
import { toast } from "sonner"
import {
  Check,
  Code2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Play,
  Search,
  Server,
  ShieldCheck,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import {
  API_CATEGORIES,
  API_ENDPOINTS,
  type ApiCategory,
  type ApiEndpointDoc,
  type HttpMethod,
} from "@/lib/api/docs-catalog"
import { createClient } from "@/lib/supabase/client"
import { cn } from "@/lib/utils"
import { PageHeader, PageShell } from "@/components/shared/page-header"

function methodBadgeStyle(method: HttpMethod) {
  switch (method) {
    case "GET":
      return "bg-success/12 text-success border-success/25"
    case "POST":
      return "bg-blue-500/12 text-blue-600 dark:text-blue-400 border-blue-500/25"
    case "PATCH":
      return "bg-warning/12 text-warning border-warning/25"
    case "EDGE":
      return "bg-violet-500/12 text-violet-600 dark:text-violet-400 border-violet-500/25"
  }
}

function CopyButton({
  value,
  label = "Copy",
}: {
  value: string
  label?: string
}) {
  const [copied, setCopied] = useState(false)

  function handleCopy() {
    void navigator.clipboard.writeText(value)
    setCopied(true)
    toast.success("Copied to clipboard")
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      onClick={handleCopy}
      className="text-muted-foreground hover:text-foreground gap-1 rounded-md"
    >
      {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
      <span>{copied ? "Copied" : label}</span>
    </Button>
  )
}

function buildCurlSnippet(doc: ApiEndpointDoc, baseUrl: string): string {
  const method = doc.method === "EDGE" ? "POST" : doc.method
  const url = doc.path.startsWith("http") || doc.path.startsWith("<")
    ? doc.path
    : `${baseUrl}${doc.path}`

  const sampleQs =
    doc.queryParams && doc.queryParams.length > 0 && method === "GET"
      ? `?${doc.queryParams
          .filter((p) => p.example || p.required)
          .slice(0, 2)
          .map((p) => `${p.name}=${encodeURIComponent(p.example ?? "<value>")}`)
          .join("&")}`
      : ""

  const lines = [`curl -X ${method} "${url}${sampleQs}" \\`]
  doc.headers.forEach((h, i) => {
    const isLast = i === doc.headers.length - 1 && !doc.sampleRequestBody
    lines.push(`  -H "${h.name}: ${h.valuePlaceholder}"${isLast ? "" : " \\"}`)
  })
  if (doc.sampleRequestBody) {
    lines.push(`  -d '${doc.sampleRequestBody.replace(/\n/g, " ")}'`)
  }
  return lines.join("\n")
}

function buildDartSnippet(doc: ApiEndpointDoc, baseUrl: string): string {
  const method = doc.method === "EDGE" ? "POST" : doc.method
  const isExternalV1 = doc.path.startsWith("/api/v1")
  const fullUrl = doc.path.startsWith("<") ? doc.path : `${baseUrl}${doc.path}`

  return `final uri = Uri.parse('${fullUrl}');
final headers = {
${doc.headers
  .map((h) => {
    const val = h.name.toLowerCase() === "authorization" && isExternalV1
      ? "'Bearer \$supabaseAccessToken'"
      : `'${h.valuePlaceholder}'`
    return `  '${h.name}': ${val},`
  })
  .join("\n")}
};

${
  method === "GET"
    ? "final response = await http.get(uri, headers: headers);"
    : `final response = await http.${method.toLowerCase()}(
  uri,
  headers: headers,
  body: ${doc.sampleRequestBody ? "jsonEncode(payload)" : "jsonEncode({})"},
);`
}
final decoded = jsonDecode(response.body);`
}

export function ApiDocsView({
  origin,
  restKeysConfigured,
  olaMapsConfigured,
}: {
  origin: string
  restKeysConfigured: boolean
  olaMapsConfigured: boolean
}) {
  const [query, setQuery] = useState("")
  const [category, setCategory] = useState<ApiCategory | "All">("All")
  const [selectedId, setSelectedId] = useState<string>(API_ENDPOINTS[0].id)

  // Session-only test credentials kept strictly in component memory (never stored/persisted)
  const [testApiKey, setTestApiKey] = useState("")
  const [testBearerToken, setTestBearerToken] = useState("")
  const [showSecrets, setShowSecrets] = useState(false)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return API_ENDPOINTS.filter((ep) => {
      if (category !== "All" && ep.category !== category) return false
      if (!q) return true
      return (
        ep.path.toLowerCase().includes(q) ||
        ep.title.toLowerCase().includes(q) ||
        ep.description.toLowerCase().includes(q) ||
        ep.category.toLowerCase().includes(q)
      )
    })
  }, [query, category])

  const selected =
    filtered.find((e) => e.id === selectedId) ??
    filtered[0] ??
    API_ENDPOINTS[0]

  const baseUrl = origin || "https://your-portal-domain.com"
  const curlSnippet = buildCurlSnippet(selected, baseUrl)
  const dartSnippet = buildDartSnippet(selected, baseUrl)

  return (
    <PageShell>
      <PageHeader
        icon={Code2}
        eyebrow="Admin"
        title="API Reference"
        description={<>Mobile REST v1 endpoints, web map proxy routes, and Supabase Edge Functions. Secret keys are redacted.</>}
        actions={<><div className="flex flex-wrap items-center gap-2">
          <Badge
            variant="outline"
            className={cn(
              "gap-1.5 py-1",
              restKeysConfigured
                ? "border-success/30 bg-success/10 text-success"
                : "border-warning/30 bg-warning/10 text-warning"
            )}
          >
            <KeyRound className="size-3" />
            REST API Key: {restKeysConfigured ? "Configured on server" : "Not set"}
          </Badge>
          <Badge
            variant="outline"
            className={cn(
              "gap-1.5 py-1",
              olaMapsConfigured
                ? "border-success/30 bg-success/10 text-success"
                : "border-warning/30 bg-warning/10 text-warning"
            )}
          >
            <Server className="size-3" />
            Ola Maps Server Key: {olaMapsConfigured ? "Active" : "Not set"}
          </Badge>
        </div></>}
      />

      {/* Security & Mobile Auth Banner (zero raw secrets rendered) */}
      <Card>
        <CardContent className="grid gap-4 pt-4 md:grid-cols-3">
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-bold tracking-wider uppercase text-primary">
              <Lock className="size-3.5" />
              Step 1 Â· App Authorization
            </div>
            <p className="text-muted-foreground text-xs leading-relaxed">
              Send <code className="bg-muted rounded px-1 py-0.5 font-mono text-foreground">x-api-key: &lt;YOUR_PORTAL_REST_API_KEY&gt;</code> on every <code className="font-mono">/api/v1/*</code> call. Keys are verified constant-time on the server against <code className="font-mono">PORTAL_REST_API_KEYS</code>.
            </p>
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-bold tracking-wider uppercase text-primary">
              <ShieldCheck className="size-3.5" />
              Step 2 Â· User Session Token
            </div>
            <p className="text-muted-foreground text-xs leading-relaxed">
              Authenticate via Supabase Auth in the mobile app and forward <code className="bg-muted rounded px-1 py-0.5 font-mono text-foreground">Authorization: Bearer &lt;SUPABASE_ACCESS_TOKEN&gt;</code> (or <code className="font-mono">x-supabase-token</code>). All queries honor Supabase RLS &amp; <code className="font-mono">org_id</code>.
            </p>
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-bold tracking-wider uppercase text-primary">
              <Code2 className="size-3.5" />
              Confidentiality Notice
            </div>
            <p className="text-muted-foreground text-xs leading-relaxed">
              Raw credentials (<code className="font-mono">PORTAL_REST_API_KEYS</code>, <code className="font-mono">OLA_MAPS_API_KEY</code>, <code className="font-mono">OLA_MAPS_CLIENT_SECRET</code>) never leave the server and are omitted from this portal page.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Search & Category Filter */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-sm">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search endpoints, paths, parameters…"
            className="pl-9"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          <Button
            type="button"
            variant={category === "All" ? "default" : "outline"}
            size="xs"
            className="rounded-full"
            onClick={() => setCategory("All")}
          >
            All ({API_ENDPOINTS.length})
          </Button>
          {API_CATEGORIES.map((cat) => (
            <Button
              key={cat}
              type="button"
              variant={category === cat ? "default" : "outline"}
              size="xs"
              className="rounded-full"
              onClick={() => setCategory(cat)}
            >
              {cat}
            </Button>
          ))}
        </div>
      </div>

      {/* Split Explorer */}
      <div className="grid gap-5 lg:grid-cols-[340px_1fr]">
        {/* Endpoint Directory */}
        <Card className="h-fit max-h-[75vh] overflow-hidden p-0">
          <div className="border-b px-4 py-3 text-xs font-bold tracking-wider uppercase text-muted-foreground">
            Endpoints ({filtered.length})
          </div>
          <div className="max-h-[calc(75vh-42px)] divide-y divide-border/60 overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="text-muted-foreground p-6 text-center text-sm">
                No endpoints match your search.
              </div>
            ) : (
              filtered.map((ep) => {
                const isSelected = ep.id === selected.id
                return (
                  <button
                    key={ep.id}
                    type="button"
                    onClick={() => setSelectedId(ep.id)}
                    className={cn(
                      "hover:bg-accent/50 flex w-full cursor-pointer flex-col gap-1 px-3.5 py-2.5 text-left transition-colors",
                      isSelected && "bg-accent/70 border-l-primary border-l-2"
                    )}
                  >
                    <div className="flex items-center gap-2">
                      <Badge
                        variant="outline"
                        className={cn("h-5 rounded px-1.5 font-mono text-[10px] font-bold", methodBadgeStyle(ep.method))}
                      >
                        {ep.method}
                      </Badge>
                      <span className="truncate font-mono text-xs font-semibold">
                        {ep.path}
                      </span>
                    </div>
                    <span className="text-muted-foreground truncate text-xs">
                      {ep.title}
                    </span>
                  </button>
                )
              })
            )}
          </div>
        </Card>

        {/* Endpoint Detail Inspector */}
        <Card key={selected.id} className="animate-subtle-pop">
          <CardHeader className="border-b pb-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant="outline"
                  className={cn("rounded-md px-2 py-0.5 font-mono text-xs font-bold", methodBadgeStyle(selected.method))}
                >
                  {selected.method}
                </Badge>
                <code className="bg-muted rounded-md px-2 py-0.5 font-mono text-sm font-semibold">
                  {selected.path}
                </code>
                <CopyButton
                  value={
                    selected.path.startsWith("<")
                      ? selected.path
                      : `${baseUrl}${selected.path}`
                  }
                  label="Copy URL"
                />
              </div>
              <Badge variant="secondary" className="text-xs">
                {selected.access}
              </Badge>
            </div>
            <CardTitle className="mt-2 text-lg">{selected.title}</CardTitle>
            <CardDescription>{selected.description}</CardDescription>
          </CardHeader>

          <CardContent className="pt-4">
            <Tabs defaultValue="params" className="w-full">
              <TabsList>
                <TabsTrigger value="params">Headers &amp; Params</TabsTrigger>
                <TabsTrigger value="response">Sample Response</TabsTrigger>
                <TabsTrigger value="try">Try Live</TabsTrigger>
                <TabsTrigger value="code">cURL / Flutter</TabsTrigger>
              </TabsList>

              <TabsContent value="params" className="mt-4 space-y-5">
                {/* Headers */}
                <div className="space-y-2">
                  <h3 className="text-muted-foreground text-xs font-bold tracking-wider uppercase">
                    Request Headers
                  </h3>
                  <div className="divide-y rounded-xl border">
                    {selected.headers.map((h) => (
                      <div key={h.name} className="grid gap-1 p-3 sm:grid-cols-[180px_1fr]">
                        <div className="flex items-center gap-1.5">
                          <code className="font-mono text-xs font-semibold">{h.name}</code>
                          {h.required ? (
                            <span className="text-destructive text-[10px] font-bold">required</span>
                          ) : null}
                        </div>
                        <div className="space-y-0.5">
                          <code className="bg-muted block w-fit rounded px-1.5 py-0.5 font-mono text-[11px]">
                            {h.valuePlaceholder}
                          </code>
                          <p className="text-muted-foreground text-xs">{h.description}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Path Params */}
                {selected.pathParams && selected.pathParams.length > 0 ? (
                  <ParamSection title="Path Parameters" params={selected.pathParams} />
                ) : null}

                {/* Query Params */}
                {selected.queryParams && selected.queryParams.length > 0 ? (
                  <ParamSection title="Query Parameters" params={selected.queryParams} />
                ) : null}

                {/* Body Schema + Sample Body */}
                {selected.bodyFields && selected.bodyFields.length > 0 ? (
                  <ParamSection title="JSON Body Fields" params={selected.bodyFields} />
                ) : null}

                {selected.sampleRequestBody ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h3 className="text-muted-foreground text-xs font-bold tracking-wider uppercase">
                        Sample Request Payload
                      </h3>
                      <CopyButton value={selected.sampleRequestBody} label="Copy JSON" />
                    </div>
                    <pre className="bg-muted/60 overflow-x-auto rounded-xl border p-3.5 font-mono text-xs leading-relaxed">
                      {selected.sampleRequestBody}
                    </pre>
                  </div>
                ) : null}
              </TabsContent>

              <TabsContent value="response" className="mt-4 space-y-5">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <h3 className="text-muted-foreground text-xs font-bold tracking-wider uppercase">
                        Sample Output
                      </h3>
                      <Badge variant="outline" className="border-success/30 bg-success/10 text-success">
                        HTTP {selected.sampleResponseStatus}
                      </Badge>
                    </div>
                    <CopyButton value={selected.sampleResponse} label="Copy JSON" />
                  </div>
                  <pre className="bg-muted/60 overflow-x-auto rounded-xl border p-3.5 font-mono text-xs leading-relaxed">
                    {selected.sampleResponse}
                  </pre>
                </div>

                <div className="space-y-2">
                  <h3 className="text-muted-foreground text-xs font-bold tracking-wider uppercase">
                    Error Responses
                  </h3>
                  <div className="divide-y rounded-xl border">
                    {selected.errors.map((err) => (
                      <div key={`${err.status}-${err.code}`} className="flex flex-wrap items-center gap-3 p-3 text-xs">
                        <Badge variant="destructive" className="font-mono">
                          {err.status}
                        </Badge>
                        <code className="font-mono font-semibold">{err.code}</code>
                        <span className="text-muted-foreground">{err.meaning}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="try" className="mt-4">
                <LiveRequestTester
                  doc={selected}
                  apiKey={testApiKey}
                  setApiKey={setTestApiKey}
                  bearerToken={testBearerToken}
                  setBearerToken={setTestBearerToken}
                  showSecrets={showSecrets}
                  setShowSecrets={setShowSecrets}
                />
              </TabsContent>

              <TabsContent value="code" className="mt-4 space-y-5">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-muted-foreground text-xs font-bold tracking-wider uppercase">
                      cURL
                    </h3>
                    <CopyButton value={curlSnippet} label="Copy cURL" />
                  </div>
                  <pre className="bg-muted/60 overflow-x-auto rounded-xl border p-3.5 font-mono text-xs leading-relaxed">
                    {curlSnippet}
                  </pre>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-muted-foreground text-xs font-bold tracking-wider uppercase">
                      Flutter / Dart
                    </h3>
                    <CopyButton value={dartSnippet} label="Copy Dart" />
                  </div>
                  <pre className="bg-muted/60 overflow-x-auto rounded-xl border p-3.5 font-mono text-xs leading-relaxed">
                    {dartSnippet}
                  </pre>
                </div>
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      </div>
    </PageShell>
  )
}

type LiveResult = {
  status: number
  elapsedMs: number
  bodyText: string
  keyDiff: { missingFromLive: string[]; extraInLive: string[] } | null
}

function compareDataKeys(sampleJson: string, liveJsonText: string) {
  try {
    const sample = JSON.parse(sampleJson) as Record<string, unknown>
    const live = JSON.parse(liveJsonText) as Record<string, unknown>
    const sampleData = sample?.data
    const liveData = live?.data
    if (
      !sampleData ||
      !liveData ||
      typeof sampleData !== "object" ||
      typeof liveData !== "object" ||
      Array.isArray(sampleData) ||
      Array.isArray(liveData)
    ) {
      return null
    }
    const sKeys = Object.keys(sampleData as Record<string, unknown>)
    const lKeys = Object.keys(liveData as Record<string, unknown>)
    return {
      missingFromLive: sKeys.filter((k) => !lKeys.includes(k)),
      extraInLive: lKeys.filter((k) => !sKeys.includes(k)),
    }
  } catch {
    return null
  }
}

function LiveRequestTester({
  doc,
  apiKey,
  setApiKey,
  bearerToken,
  setBearerToken,
  showSecrets,
  setShowSecrets,
}: {
  doc: ApiEndpointDoc
  apiKey: string
  setApiKey: (v: string) => void
  bearerToken: string
  setBearerToken: (v: string) => void
  showSecrets: boolean
  setShowSecrets: (v: boolean) => void
}) {
  const pathTokens = useMemo(
    () => Array.from(doc.path.matchAll(/:([A-Za-z0-9_]+)/g)).map((m) => m[1]),
    [doc.path]
  )

  const defaultQueryString = useMemo(() => {
    if (!doc.queryParams?.length || doc.method !== "GET") return ""
    const pairs = doc.queryParams
      .filter((p) => p.example)
      .slice(0, 3)
      .map((p) => `${p.name}=${encodeURIComponent(p.example ?? "")}`)
    return pairs.join("&")
  }, [doc])

  const [pathValues, setPathValues] = useState<Record<string, string>>({})
  const [queryString, setQueryString] = useState(defaultQueryString)
  const [bodyText, setBodyText] = useState(doc.sampleRequestBody ?? "")
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<LiveResult | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const isEdge = doc.method === "EDGE"
  const needsUserJwt = doc.path.startsWith("/api/v1") && doc.path !== "/api/v1/health"
  const needsApiKey = doc.path.startsWith("/api/v1")

  async function fillCurrentJwt() {
    try {
      const supabase = createClient()
      const { data } = await supabase.auth.getSession()
      const token = data.session?.access_token
      if (!token) {
        toast.error("No active browser Supabase session found.")
        return
      }
      setBearerToken(token)
      toast.success("Loaded current portal session JWT into memory.")
    } catch {
      toast.error("Failed to read browser session.")
    }
  }

  async function runRequest() {
    setErrorMsg(null)
    setResult(null)

    let resolvedPath = doc.path
    for (const token of pathTokens) {
      const val = pathValues[token]?.trim()
      if (!val) {
        setErrorMsg(`Please provide a value for path parameter :${token}.`)
        return
      }
      resolvedPath = resolvedPath.replace(`:${token}`, encodeURIComponent(val))
    }

    const qs = queryString.trim().replace(/^\?/, "")
    const url = qs ? `${resolvedPath}?${qs}` : resolvedPath

    const headers: Record<string, string> = {}
    if (needsApiKey && apiKey.trim()) headers["x-api-key"] = apiKey.trim()
    if (needsUserJwt && bearerToken.trim()) {
      headers["Authorization"] = `Bearer ${bearerToken.trim()}`
    }
    if (doc.method !== "GET" && bodyText.trim()) {
      try {
        JSON.parse(bodyText)
      } catch {
        setErrorMsg("Request body is not valid JSON.")
        return
      }
      headers["Content-Type"] = "application/json"
    }

    setRunning(true)
    const started = performance.now()
    try {
      const res = await fetch(url, {
        method: doc.method === "EDGE" ? "POST" : doc.method,
        headers,
        body: doc.method !== "GET" && bodyText.trim() ? bodyText : undefined,
      })
      const elapsedMs = Math.round(performance.now() - started)
      const contentType = res.headers.get("content-type") ?? ""
      let formatted = ""
      if (contentType.includes("application/json")) {
        const raw = await res.text()
        try {
          formatted = JSON.stringify(JSON.parse(raw), null, 2)
        } catch {
          formatted = raw
        }
      } else {
        formatted = `[${contentType || "non-json"} response, ${res.status}]`
      }
      setResult({
        status: res.status,
        elapsedMs,
        bodyText: formatted,
        keyDiff: contentType.includes("application/json")
          ? compareDataKeys(doc.sampleResponse, formatted)
          : null,
      })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Network request failed.")
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="space-y-4">
      {isEdge ? (
        <div className="text-muted-foreground rounded-xl border p-4 text-xs">
          External Supabase Edge Functions run directly on your Supabase project host (`&lt;SUPABASE_URL&gt;/functions/v1/*`). Test this endpoint via `/api/v1/notifications/trip` or directly with `cURL`.
        </div>
      ) : (
        <>
          <div className="space-y-3 rounded-xl border p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-muted-foreground text-xs font-bold tracking-wider uppercase">
                Session-Only Test Credentials
              </span>
              <div className="flex items-center gap-2">
                {needsUserJwt ? (
                  <Button type="button" variant="outline" size="xs" onClick={fillCurrentJwt}>
                    Use Current Login JWT
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => setShowSecrets(!showSecrets)}
                >
                  {showSecrets ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                  <span className="ml-1">{showSecrets ? "Hide" : "Show"}</span>
                </Button>
              </div>
            </div>

            {needsApiKey ? (
              <div className="grid gap-1.5">
                <label className="text-xs font-medium">x-api-key</label>
                <Input
                  type={showSecrets ? "text" : "password"}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="Enter your PORTAL_REST_API_KEYS value (memory only)"
                  className="font-mono text-xs"
                />
              </div>
            ) : null}

            {needsUserJwt ? (
              <div className="grid gap-1.5">
                <label className="text-xs font-medium">Authorization Bearer Token</label>
                <Input
                  type={showSecrets ? "text" : "password"}
                  value={bearerToken}
                  onChange={(e) => setBearerToken(e.target.value)}
                  placeholder="Paste Supabase session access_token or click Use Current Login JWT"
                  className="font-mono text-xs"
                />
              </div>
            ) : null}
          </div>

          {pathTokens.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {pathTokens.map((token) => (
                <div key={token} className="grid gap-1.5">
                  <label className="font-mono text-xs font-medium">:{token}</label>
                  <Input
                    value={pathValues[token] ?? ""}
                    onChange={(e) =>
                      setPathValues((prev) => ({ ...prev, [token]: e.target.value }))
                    }
                    placeholder={`Enter ${token}`}
                    className="font-mono text-xs"
                  />
                </div>
              ))}
            </div>
          ) : null}

          <div className="grid gap-1.5">
            <label className="text-xs font-medium">Query String (optional)</label>
            <Input
              value={queryString}
              onChange={(e) => setQueryString(e.target.value)}
              placeholder="e.g. from=2026-12-01&limit=10"
              className="font-mono text-xs"
            />
          </div>

          {doc.method !== "GET" ? (
            <div className="grid gap-1.5">
              <label className="text-xs font-medium">JSON Request Body</label>
              <Textarea
                rows={7}
                value={bodyText}
                onChange={(e) => setBodyText(e.target.value)}
                placeholder="{}"
                className="font-mono text-xs"
              />
            </div>
          ) : null}

          <div className="flex items-center gap-3">
            <Button type="button" onClick={runRequest} disabled={running} className="gap-1.5">
              {running ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Play className="size-3.5" />
              )}
              Send Live {doc.method}
            </Button>
          </div>

          {errorMsg ? (
            <div className="border-destructive/40 bg-destructive/10 text-destructive rounded-xl border p-3 text-xs">
              {errorMsg}
            </div>
          ) : null}

          {result ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    variant="outline"
                    className={cn(
                      result.status >= 200 && result.status < 300
                        ? "border-success/30 bg-success/10 text-success"
                        : "border-destructive/40 bg-destructive/10 text-destructive"
                    )}
                  >
                    HTTP {result.status}
                  </Badge>
                  <span className="text-muted-foreground font-mono text-xs">
                    {result.elapsedMs} ms
                  </span>
                  {result.keyDiff &&
                  result.keyDiff.missingFromLive.length === 0 &&
                  result.keyDiff.extraInLive.length === 0 ? (
                    <Badge variant="secondary" className="text-[11px]">
                      Data keys match docs
                    </Badge>
                  ) : null}
                  {result.keyDiff &&
                  (result.keyDiff.missingFromLive.length > 0 ||
                    result.keyDiff.extraInLive.length > 0) ? (
                    <Badge variant="outline" className="border-warning/40 text-warning text-[11px]">
                      Keys differ:
                      {result.keyDiff.missingFromLive.length
                        ? ` missing [${result.keyDiff.missingFromLive.join(", ")}]`
                        : ""}
                      {result.keyDiff.extraInLive.length
                        ? ` extra [${result.keyDiff.extraInLive.join(", ")}]`
                        : ""}
                    </Badge>
                  ) : null}
                </div>
                <CopyButton value={result.bodyText} label="Copy Live JSON" />
              </div>
              <pre className="bg-muted/60 max-h-[380px] overflow-auto rounded-xl border p-3.5 font-mono text-xs leading-relaxed">
                {result.bodyText}
              </pre>
            </div>
          ) : null}
        </>
      )}
    </div>
  )
}

function ParamSection({
  title,
  params,
}: {
  title: string
  params: Array<{
    name: string
    type: string
    required?: boolean
    description: string
    example?: string
  }>
}) {
  return (
    <div className="space-y-2">
      <h3 className="text-muted-foreground text-xs font-bold tracking-wider uppercase">
        {title}
      </h3>
      <div className="divide-y rounded-xl border">
        {params.map((p) => (
          <div key={p.name} className="grid gap-1 p-3 sm:grid-cols-[200px_1fr]">
            <div className="flex flex-wrap items-center gap-1.5">
              <code className="font-mono text-xs font-semibold">{p.name}</code>
              <Badge variant="secondary" className="h-4.5 px-1.5 font-mono text-[10px]">
                {p.type}
              </Badge>
              {p.required ? (
                <span className="text-destructive text-[10px] font-bold">required</span>
              ) : null}
            </div>
            <div className="text-muted-foreground text-xs">
              {p.description}
              {p.example ? (
                <span className="ml-1.5 font-mono text-[11px] text-foreground/80">
                  e.g. {p.example}
                </span>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
