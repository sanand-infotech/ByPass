"use client"

import { guarded } from "@/lib/client/guard-action"

import { useMemo, useState } from "react"
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Loader2, Upload, X } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  importPassengersAction,
  importTripsAction,
  type ImportPassengerInput,
  type ImportTripInput,
} from "@/lib/actions/import-data"
import { EditablePreview } from "@/components/import/editable-preview"
import {
  extensionOf,
  headerScore,
  IMPORT_ACCEPT,
  parseDelimited,
  passengersFromTable,
  SPREADSHEET_EXTENSIONS,
  tripsFromTable,
} from "@/lib/import/table-file"
import { readXlsxSheets, sniffWorkbook, SpreadsheetError } from "@/lib/import/xlsx"
import {
  cleanRow,
  duplicateTripNumbers,
  PASSENGER_COLUMNS,
  rowIssues,
  TRIP_REVENUE_KEYS,
  tripColumnsFor,
} from "@/lib/import/rows"

type ReadTable = { matrix: string[][]; source: string }

/** Reads CSV/TSV text or an Excel workbook into rows; picks the sheet that best matches `kind`. */
async function readTableFile(file: File, kind: "trips" | "passengers"): Promise<ReadTable> {
  const ext = extensionOf(file.name)
  const bytes = new Uint8Array(await file.arrayBuffer())
  const isWorkbook = SPREADSHEET_EXTENSIONS.includes(ext) || sniffWorkbook(bytes) !== "other"
  if (!isWorkbook) {
    return { matrix: parseDelimited(new TextDecoder().decode(bytes)), source: ext === ".tsv" ? "TSV" : "CSV" }
  }
  const sheets = (await readXlsxSheets(bytes)).filter((sh) => sh.rows.length > 0)
  if (sheets.length === 0) throw new SpreadsheetError("This workbook has no sheet with data.")
  const best = [...sheets].sort(
    (a, b) => headerScore(b.rows, kind) - headerScore(a.rows, kind) || Number(a.hidden) - Number(b.hidden)
  )[0]
  return { matrix: best.rows, source: `Excel sheet "${best.name}"` }
}

const MAX_FILE_BYTES = 15 * 1024 * 1024
/** Stay under the 4 MB server-action body limit (next.config.ts), with headroom. */
const MAX_PAYLOAD_BYTES = 3.5 * 1024 * 1024

function tooBig(rows: unknown[]): boolean {
  return new Blob([JSON.stringify(rows)]).size > MAX_PAYLOAD_BYTES
}

function downloadTemplate(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

const TRIPS_TEMPLATE =
  "trip_number,trip_date,passenger_name,member_phone,pickup_street,pickup_city,pickup_state,pickup_zipcode,drop_street,drop_city,drop_state,drop_zipcode,pickup_time,appointment_time,destination_name,destination_phone\n" +
  "10042A,2026-12-08,Jane Doe,+15551234567,120 Main St,Austin,TX,78701,500 Medical Pkwy,Austin,TX,78705,08:30,09:00,City Clinic,+15559876543\n" +
  "10042B,2026-12-08,Jane Doe,+15551234567,500 Medical Pkwy,Austin,TX,78705,120 Main St,Austin,TX,78701,11:00,11:30,Home,\n"

const PASSENGERS_TEMPLATE =
  "name,phone,street,city,state,zipcode,email,dob\n" +
  "Jane Doe,+15551234567,120 Main St,Austin,TX,78701,jane@example.com,1980-05-14\n"

export function ImportView({
  canImportTrips,
  canImportPassengers,
  canImportRevenue,
  olaConfigured,
}: {
  canImportTrips: boolean
  canImportPassengers: boolean
  /** Trip cost and miles columns (office-only revenue): shown and imported for people who can change billing. */
  canImportRevenue: boolean
  olaConfigured: boolean
}) {
  const tripColumns = useMemo(() => tripColumnsFor(canImportRevenue), [canImportRevenue])
  const [tripRows, setTripRows] = useState<ImportTripInput[]>([])
  const [passengerRows, setPassengerRows] = useState<ImportPassengerInput[]>([])
  const [geocodeWithOla, setGeocodeWithOla] = useState(olaConfigured)
  const [submitting, setSubmitting] = useState(false)
  const [summary, setSummary] = useState<string | null>(null)
  const [reading, setReading] = useState(false)
  const [fileInfo, setFileInfo] = useState<{ kind: "trips" | "passengers"; text: string; unused: string[] } | null>(null)

  async function loadFile(
    e: React.ChangeEvent<HTMLInputElement>,
    kind: "trips" | "passengers"
  ) {
    const file = e.target.files?.[0]
    e.target.value = ""
    if (!file) return
    setSummary(null)
    if (file.size > MAX_FILE_BYTES) {
      toast.error("That file is over 15 MB. Split it into smaller files.")
      return
    }
    setReading(true)
    try {
      const { matrix, source } = await readTableFile(file, kind)
      const today = new Date().toISOString().slice(0, 10)
      const trips = kind === "trips" ? tripsFromTable(matrix, today) : null
      const passengers = kind === "passengers" ? passengersFromTable(matrix) : null
      const mapped = trips ?? passengers
      if (!mapped) {
        toast.error(
          kind === "trips"
            ? "Couldn't find the column headers (for example Trip Number, Name, Pickup Address). Check the first rows of the file."
            : "Couldn't find the column headers (for example Name, Phone). Check the first rows of the file."
        )
        return
      }
      if (mapped.rows.length === 0) {
        toast.error("The file has headers but no rows to import.")
        return
      }
      // Keep every row, even incomplete ones: the preview flags them for fixing.
      if (trips) {
        // Without billing access the cost and miles stay in the file: they aren't shown or sent.
        setTripRows(
          canImportRevenue
            ? trips.rows
            : trips.rows.map((r) => ({ ...r, ...Object.fromEntries(TRIP_REVENUE_KEYS.map((k) => [k, ""])) }))
        )
      }
      if (passengers) setPassengerRows(passengers.rows)
      setFileInfo({
        kind,
        text: `Read ${mapped.rows.length} row${mapped.rows.length === 1 ? "" : "s"} from ${source}.`,
        unused: mapped.unusedHeaders,
      })
    } catch (err) {
      toast.error(err instanceof SpreadsheetError ? err.message : "Couldn't read that file. Save it as .xlsx or CSV and try again.")
    } finally {
      setReading(false)
    }
  }

  const tripIssues = useMemo(() => tripRows.map((r) => rowIssues(r, tripColumns)), [tripRows, tripColumns])
  const tripDupes = useMemo(() => duplicateTripNumbers(tripRows), [tripRows])
  const tripDupeIssue = (r: ImportTripInput) =>
    tripDupes.has(r.tripNumber.trim().toUpperCase()) ? "This trip number is on more than one row" : null
  const badTrips = tripRows.filter((r, i) => Object.keys(tripIssues[i]).length > 0 || tripDupeIssue(r)).length
  const passengerIssues = useMemo(() => passengerRows.map((r) => rowIssues(r, PASSENGER_COLUMNS)), [passengerRows])
  const badPassengers = passengerIssues.filter((i) => Object.keys(i).length > 0).length

  const editTrip = (index: number, key: keyof ImportTripInput, value: string) =>
    setTripRows((rows) => rows.map((r, i) => (i === index ? { ...r, [key]: value } : r)))
  const editPassenger = (index: number, key: keyof ImportPassengerInput, value: string) =>
    setPassengerRows((rows) => rows.map((r, i) => (i === index ? { ...r, [key]: value } : r)))
  const blankTrip = (): ImportTripInput => ({
    ...(Object.fromEntries(tripColumns.map((c) => [c.key, ""])) as ImportTripInput),
    // A new row usually belongs to the same day as the one above it.
    tripDate: tripRows.at(-1)?.tripDate ?? new Date().toISOString().slice(0, 10),
  })
  const blankPassenger = () => Object.fromEntries(PASSENGER_COLUMNS.map((c) => [c.key, ""])) as ImportPassengerInput

  async function submitTrips() {
    if (tooBig(tripRows)) {
      toast.error(`${tripRows.length} trips is more than one import can send. Split the file and import it in parts.`)
      return
    }
    setSubmitting(true)
    setSummary(null)
    const res = await guarded(importTripsAction)(tripRows.map(cleanRow), { geocodeWithOlaMaps: geocodeWithOla })
    setSubmitting(false)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    const msg = `Imported ${res.inserted} trip(s), skipped ${res.skippedDuplicates} duplicate(s).`
    setSummary(msg)
    toast.success(msg)
    setTripRows([])
    setFileInfo(null)
  }

  async function submitPassengers() {
    if (tooBig(passengerRows)) {
      toast.error(`${passengerRows.length} passengers is more than one import can send. Split the file and import it in parts.`)
      return
    }
    setSubmitting(true)
    setSummary(null)
    const res = await guarded(importPassengersAction)(passengerRows.map(cleanRow))
    setSubmitting(false)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    const msg = `Imported ${res.imported} new passenger(s).`
    setSummary(msg)
    toast.success(msg)
    setPassengerRows([])
    setFileInfo(null)
  }

  return (
    <Tabs defaultValue="trips" className="gap-4">
      <TabsList>
        <TabsTrigger value="trips">Import Trips</TabsTrigger>
        <TabsTrigger value="passengers">Import Passengers</TabsTrigger>
      </TabsList>

      {summary ? (
        <div className="bg-success/10 text-success flex items-center gap-2 rounded-xl border border-success/30 px-4 py-3 text-sm">
          <CheckCircle2 className="size-4 shrink-0" />
          <span>{summary}</span>
        </div>
      ) : null}

      <TabsContent value="trips" className="grid gap-4">
        <Card>
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>Upload trips</CardTitle>
              <CardDescription>
                CSV, TSV or Excel (.xlsx, .xlsm, .xltx, .xltm, .xlam). Works with broker exports as they are (Trip Number, Name, Pickup
                Address, Destination Address, Trip Date, Pickup Time…). Groups leg A/T and leg B/R/C by
                trip number and skips duplicates.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => downloadTemplate("trips-import-template.csv", TRIPS_TEMPLATE)}
            >
              <Download className="size-4" />
              Sample CSV
            </Button>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <label className="border-input hover:border-primary/50 flex cursor-pointer items-center gap-2.5 rounded-xl border border-dashed px-4 py-3 text-sm transition-colors">
                <FileSpreadsheet className="text-primary size-5" />
                {reading ? <Loader2 className="size-4 animate-spin" /> : null}
                <span>{reading ? "Reading file…" : "Choose a trips file (CSV or Excel)"}</span>
                <input
                  type="file"
                  accept={IMPORT_ACCEPT}
                  onChange={(e) => void loadFile(e, "trips")}
                  className="hidden"
                  disabled={!canImportTrips || submitting || reading}
                />
              </label>

              <div className="flex items-center gap-2.5">
                <Switch
                  id="ola-geo"
                  checked={geocodeWithOla}
                  onCheckedChange={setGeocodeWithOla}
                  disabled={!olaConfigured || submitting}
                />
                <Label htmlFor="ola-geo" className="text-sm">
                  Geocode addresses via Ola Maps{" "}
                  {!olaConfigured ? (
                    <span className="text-muted-foreground text-xs">(set OLA_MAPS_API_KEY)</span>
                  ) : null}
                </Label>
              </div>
            </div>

            {fileInfo?.kind === "trips" ? <FileInfoNote info={fileInfo} /> : null}
            {tripRows.length > 0 ? (
              <>
                <ImportBar
                  count={tripRows.length}
                  bad={badTrips}
                  noun="trip row"
                  submitting={submitting}
                  disabled={!canImportTrips}
                  onImport={submitTrips}
                  onClear={() => setTripRows([])}
                />
                <EditablePreview
                  label="Trips to import"
                  columns={tripColumns}
                  rows={tripRows}
                  issues={tripIssues}
                  extraIssue={tripDupeIssue}
                  onChange={editTrip}
                  onRemove={(index) => setTripRows((rows) => rows.filter((_, i) => i !== index))}
                  onAdd={() => setTripRows((rows) => [...rows, blankTrip()])}
                  disabled={submitting}
                />
              </>
            ) : null}
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="passengers" className="grid gap-4">
        <Card>
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>Upload passengers</CardTitle>
              <CardDescription>
                CSV, TSV or Excel (.xlsx, .xlsm, .xltx, .xltm, .xlam). Matches existing passengers by phone number and adds only new ones.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                downloadTemplate("passengers-import-template.csv", PASSENGERS_TEMPLATE)
              }
            >
              <Download className="size-4" />
              Sample CSV
            </Button>
          </CardHeader>
          <CardContent className="grid gap-4">
            <label className="border-input hover:border-primary/50 flex w-fit cursor-pointer items-center gap-2.5 rounded-xl border border-dashed px-4 py-3 text-sm transition-colors">
              <FileSpreadsheet className="text-primary size-5" />
              {reading ? <Loader2 className="size-4 animate-spin" /> : null}
              <span>{reading ? "Reading file…" : "Choose a passengers file (CSV or Excel)"}</span>
              <input
                type="file"
                accept={IMPORT_ACCEPT}
                onChange={(e) => void loadFile(e, "passengers")}
                className="hidden"
                disabled={!canImportPassengers || submitting || reading}
              />
            </label>
            {fileInfo?.kind === "passengers" ? <FileInfoNote info={fileInfo} /> : null}

            {passengerRows.length > 0 ? (
              <>
                <ImportBar
                  count={passengerRows.length}
                  bad={badPassengers}
                  noun="passenger row"
                  submitting={submitting}
                  disabled={!canImportPassengers}
                  onImport={submitPassengers}
                  onClear={() => setPassengerRows([])}
                />
                <EditablePreview
                  label="Passengers to import"
                  columns={PASSENGER_COLUMNS}
                  rows={passengerRows}
                  issues={passengerIssues}
                  onChange={editPassenger}
                  onRemove={(index) => setPassengerRows((rows) => rows.filter((_, i) => i !== index))}
                  onAdd={() => setPassengerRows((rows) => [...rows, blankPassenger()])}
                  disabled={submitting}
                />
              </>
            ) : null}
          </CardContent>
        </Card>
      </TabsContent>
    </Tabs>
  )
}

/** Row count, problems, and the import / clear buttons above a preview. */
function ImportBar({
  count,
  bad,
  noun,
  submitting,
  disabled,
  onImport,
  onClear,
}: {
  count: number
  bad: number
  noun: string
  submitting: boolean
  disabled: boolean
  onImport: () => void
  onClear: () => void
}) {
  const plural = (n: number) => `${n} ${noun}${n === 1 ? "" : "s"}`
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary">{plural(count)}</Badge>
        {bad > 0 ? (
          <span className="text-destructive flex items-center gap-1.5 text-sm" role="status">
            <AlertCircle className="size-4" />
            Fix or remove {bad} row{bad === 1 ? "" : "s"} before importing
          </span>
        ) : (
          <span className="text-success flex items-center gap-1.5 text-sm" role="status">
            <CheckCircle2 className="size-4" /> Ready to import
          </span>
        )}
      </div>
      <div className="flex items-center gap-2">
        <Button variant="ghost" onClick={onClear} disabled={submitting}>
          <X className="size-4" /> Clear
        </Button>
        <Button onClick={onImport} disabled={disabled || submitting || bad > 0}>
          {submitting ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
          {submitting ? "Importing…" : `Import ${plural(count)}`}
        </Button>
      </div>
    </div>
  )
}

function FileInfoNote({ info }: { info: { text: string; unused: string[] } }) {
  return (
    <p className="text-muted-foreground text-xs">
      {info.text}
      {info.unused.length ? (
        <>
          {" "}
          Not imported (no matching field): {info.unused.slice(0, 12).join(", ")}
          {info.unused.length > 12 ? ` and ${info.unused.length - 12} more` : ""}.
        </>
      ) : null}
    </p>
  )
}
