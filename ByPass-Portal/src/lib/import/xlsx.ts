// Dependency-free reader for Excel's Office Open XML workbooks: .xlsx, .xlsm,
// .xltx, .xltm and .xlam all share the same zip-of-XML layout (macros, if
// any, sit in a separate vbaProject.bin that is never read or run).
// Unzips with the platform's DecompressionStream (browsers and Node 18+).
// Pure: no imports, so the unit tests can load it directly.

export type SheetData = { name: string; hidden: boolean; rows: string[][] }

export class SpreadsheetError extends Error {}

const MAX_UNZIPPED_BYTES = 100 * 1024 * 1024
const MAX_ROWS = 20_000

/** What kind of file these bytes are, from their signature (not the name). */
export function sniffWorkbook(bytes: Uint8Array): "zip" | "cfb" | "other" {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) return "zip"
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) return "cfb"
  return "other"
}

export async function readXlsxSheets(bytes: Uint8Array): Promise<SheetData[]> {
  const kind = sniffWorkbook(bytes)
  if (kind === "cfb") {
    throw new SpreadsheetError(
      "This is an old Excel 97-2003 (.xls) file or a password-protected workbook. Open it in Excel and use File > Save As > Excel Workbook (.xlsx) or CSV, then upload that."
    )
  }
  if (kind !== "zip") throw new SpreadsheetError("This file isn't an Excel workbook.")

  const zip = readZip(bytes)
  if (zip.has("xl/workbook.bin")) {
    throw new SpreadsheetError(
      "This is an Excel Binary Workbook (.xlsb). Open it in Excel and use File > Save As > Excel Workbook (.xlsx) or CSV, then upload that."
    )
  }
  const workbookXml = await zip.text("xl/workbook.xml")
  if (!workbookXml) throw new SpreadsheetError("This workbook has no sheets Excel can read.")

  const workbook = parseXml(workbookXml)
  const date1904 = find(workbook, "workbookPr")?.attrs.date1904 === "1" || find(workbook, "workbookPr")?.attrs.date1904 === "true"
  const rels = new Map<string, string>()
  const relsXml = await zip.text("xl/_rels/workbook.xml.rels")
  if (relsXml) {
    for (const r of findAll(parseXml(relsXml), "Relationship")) rels.set(r.attrs.Id, r.attrs.Target)
  }
  const shared = await readSharedStrings(zip)
  const styles = await readStyles(zip)

  const sheets: SheetData[] = []
  let sheetIndex = 0
  for (const s of findAll(workbook, "sheet")) {
    sheetIndex++
    const target = rels.get(s.attrs.id ?? "") ?? `worksheets/sheet${sheetIndex}.xml`
    const path = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`
    const xml = await zip.text(path)
    if (xml == null) continue
    sheets.push({
      name: s.attrs.name ?? `Sheet${sheetIndex}`,
      hidden: s.attrs.state === "hidden" || s.attrs.state === "veryHidden",
      rows: readSheetRows(xml, shared, styles, date1904),
    })
  }
  return sheets
}

// ---------------------------------------------------------------- cells

type Styles = { numFmtIds: number[]; customFormats: Map<number, string> }

const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58])

export function isDateFormat(code: string): boolean {
  // Drop quoted text, escapes and [colour]/[locale] blocks, then look for date/time tokens.
  const bare = code.replace(/"[^"]*"/g, "").replace(/\\./g, "").replace(/\[[^\]]*\]/g, "")
  return /[dmyhs]/i.test(bare) && !/^[#0.,%E+\-\s]*$/i.test(bare)
}

/** Excel serial date (days since 1899-12-30, or 1904-01-01) to text: date, time or both. */
export function serialToText(serial: number, date1904 = false): string {
  const wholeDays = Math.floor(serial)
  let seconds = Math.round((serial - wholeDays) * 86400)
  let days = wholeDays
  if (seconds >= 86400) {
    days += 1
    seconds -= 86400
  }
  const hh = String(Math.floor(seconds / 3600)).padStart(2, "0")
  const mm = String(Math.floor((seconds % 3600) / 60)).padStart(2, "0")
  const time = `${hh}:${mm}`
  if (serial < 1 && !date1904) return time
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30)
  const date = new Date(epoch + days * 86_400_000).toISOString().slice(0, 10)
  return seconds === 0 ? date : `${date} ${time}`
}

function numberText(raw: string, format: string | null, date1904: boolean): string {
  const n = Number(raw)
  if (!Number.isFinite(n)) return raw
  if (format && isDateFormat(format)) return serialToText(n, date1904)
  if (format && /^0+$/.test(format) && Number.isInteger(n)) return String(n).padStart(format.length, "0")
  return Number.isInteger(n) ? String(n) : String(Number(n.toPrecision(15)))
}

function formatFor(styleIndex: string | undefined, styles: Styles): string | null {
  if (styleIndex == null) return null
  const id = styles.numFmtIds[Number(styleIndex)]
  if (id == null) return null
  if (styles.customFormats.has(id)) return styles.customFormats.get(id)!
  if (BUILTIN_DATE_FORMATS.has(id)) return "yyyy-mm-dd"
  return null
}

function readSheetRows(xml: string, shared: string[], styles: Styles, date1904: boolean): string[][] {
  const root = parseXml(xml)
  const data = find(root, "sheetData")
  const rows: string[][] = []
  if (!data) return rows
  for (const row of data.children) {
    if (row.name !== "row") continue
    if (rows.length >= MAX_ROWS) throw new SpreadsheetError(`This sheet has more than ${MAX_ROWS.toLocaleString()} rows. Split it into smaller files.`)
    const out: string[] = []
    let next = 0
    for (const c of row.children) {
      if (c.name !== "c") continue
      const col = c.attrs.r ? columnIndex(c.attrs.r) : next
      next = col + 1
      const t = c.attrs.t
      const v = c.children.find((x) => x.name === "v")
      const raw = v ? textOf(v) : ""
      let text: string
      if (t === "s") text = shared[Number(raw)] ?? ""
      else if (t === "inlineStr") text = richText(c.children.find((x) => x.name === "is"))
      else if (t === "str" || t === "e") text = t === "e" ? "" : raw
      else if (t === "b") text = raw === "1" ? "TRUE" : "FALSE"
      else text = raw === "" ? "" : numberText(raw, formatFor(c.attrs.s, styles), date1904)
      while (out.length < col) out.push("")
      out[col] = text.trim()
    }
    rows.push(out)
  }
  return rows
}

/** "B12" -> 1 */
export function columnIndex(ref: string): number {
  let n = 0
  for (const ch of ref) {
    const code = ch.charCodeAt(0)
    if (code < 65 || code > 90) break
    n = n * 26 + (code - 64)
  }
  return n - 1
}

async function readSharedStrings(zip: Zip): Promise<string[]> {
  const xml = await zip.text("xl/sharedStrings.xml")
  if (!xml) return []
  return parseXml(xml).children.flatMap((sst) => sst.children.filter((c) => c.name === "si").map(richText))
}

async function readStyles(zip: Zip): Promise<Styles> {
  const xml = await zip.text("xl/styles.xml")
  const styles: Styles = { numFmtIds: [], customFormats: new Map() }
  if (!xml) return styles
  const root = parseXml(xml)
  for (const f of findAll(root, "numFmt")) styles.customFormats.set(Number(f.attrs.numFmtId), f.attrs.formatCode ?? "")
  const cellXfs = find(root, "cellXfs")
  if (cellXfs) styles.numFmtIds = cellXfs.children.filter((x) => x.name === "xf").map((x) => Number(x.attrs.numFmtId ?? 0))
  return styles
}

/** Text of <si>/<is>: plain <t>, or the runs of rich text; phonetic hints (<rPh>) skipped. */
function richText(node: XmlNode | undefined): string {
  if (!node) return ""
  let s = ""
  for (const c of node.children) {
    if (c.name === "t") s += textOf(c)
    else if (c.name === "r") s += c.children.filter((x) => x.name === "t").map(textOf).join("")
  }
  // Excel escapes control characters as _xHHHH_.
  return s.replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
}

// ---------------------------------------------------------------- XML

export type XmlNode = { name: string; attrs: Record<string, string>; children: XmlNode[]; text: string }

const ENTITY: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" }

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : m
    }
    return ENTITY[e] ?? m
  })
}

const local = (name: string) => name.slice(name.indexOf(":") + 1)

/** Minimal XML tree builder for the well-formed XML Excel writes. Namespace prefixes are dropped. */
export function parseXml(xml: string): XmlNode {
  const root: XmlNode = { name: "#root", attrs: {}, children: [], text: "" }
  const stack: XmlNode[] = [root]
  const token = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>]*>|<(\/?)([^\s/>]+)([^>]*?)(\/?)>|([^<]+)/g
  const attr = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
  let m: RegExpExecArray | null
  while ((m = token.exec(xml))) {
    const top = stack[stack.length - 1]
    if (m[1] != null) top.text += m[1]
    else if (m[6] != null) top.text += decodeEntities(m[6])
    else if (m[3]) {
      if (m[2] === "/") {
        if (stack.length > 1) stack.pop()
        continue
      }
      const node: XmlNode = { name: local(m[3]), attrs: {}, children: [], text: "" }
      let a: RegExpExecArray | null
      attr.lastIndex = 0
      while ((a = attr.exec(m[4]))) node.attrs[local(a[1])] = decodeEntities(a[2] ?? a[3] ?? "")
      top.children.push(node)
      if (!m[5]) stack.push(node)
    }
  }
  return root
}

function textOf(node: XmlNode): string {
  return node.text + node.children.map(textOf).join("")
}

function find(node: XmlNode, name: string): XmlNode | undefined {
  for (const c of node.children) {
    if (c.name === name) return c
    const hit = find(c, name)
    if (hit) return hit
  }
  return undefined
}

function findAll(node: XmlNode, name: string, out: XmlNode[] = []): XmlNode[] {
  for (const c of node.children) {
    if (c.name === name) out.push(c)
    findAll(c, name, out)
  }
  return out
}

// ---------------------------------------------------------------- zip

type ZipEntry = { method: number; compressedSize: number; size: number; offset: number }
type Zip = { has(path: string): boolean; text(path: string): Promise<string | null> }

function readZip(bytes: Uint8Array): Zip {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let eocd = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new SpreadsheetError("This workbook is damaged or incomplete.")
  const count = view.getUint16(eocd + 10, true)
  let p = view.getUint32(eocd + 16, true)
  const entries = new Map<string, ZipEntry>()
  let total = 0
  const decoder = new TextDecoder()
  for (let i = 0; i < count; i++) {
    if (p + 46 > bytes.length || view.getUint32(p, true) !== 0x02014b50) {
      throw new SpreadsheetError("This workbook is damaged or incomplete.")
    }
    const method = view.getUint16(p + 10, true)
    const compressedSize = view.getUint32(p + 20, true)
    const size = view.getUint32(p + 24, true)
    const nameLen = view.getUint16(p + 28, true)
    const extraLen = view.getUint16(p + 30, true)
    const commentLen = view.getUint16(p + 32, true)
    const offset = view.getUint32(p + 42, true)
    const name = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLen))
    if (compressedSize === 0xffffffff || size === 0xffffffff) {
      throw new SpreadsheetError("This workbook is too large to read here. Split it into smaller files.")
    }
    total += size
    entries.set(name.replace(/\\/g, "/"), { method, compressedSize, size, offset })
    p += 46 + nameLen + extraLen + commentLen
  }
  if (total > MAX_UNZIPPED_BYTES) throw new SpreadsheetError("This workbook is too large to read here. Split it into smaller files.")

  const lookup = (path: string) => {
    if (entries.has(path)) return entries.get(path)
    const lower = path.toLowerCase()
    for (const [k, v] of entries) if (k.toLowerCase() === lower) return v
    return undefined
  }

  return {
    has: (path) => lookup(path) != null,
    async text(path) {
      const e = lookup(path)
      if (!e) return null
      if (view.getUint32(e.offset, true) !== 0x04034b50) throw new SpreadsheetError("This workbook is damaged or incomplete.")
      const start = e.offset + 30 + view.getUint16(e.offset + 26, true) + view.getUint16(e.offset + 28, true)
      const data = bytes.subarray(start, start + e.compressedSize)
      if (e.method === 0) return decoder.decode(data)
      if (e.method !== 8) throw new SpreadsheetError("This workbook uses a compression method that can't be read here.")
      return decoder.decode(await inflate(data, e.size))
    },
  }
}

async function inflate(data: Uint8Array, expected: number): Promise<Uint8Array> {
  const limit = Math.min(MAX_UNZIPPED_BYTES, Math.max(expected, 1) * 2 + 1024)
  let seen = 0
  const guard = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      seen += chunk.byteLength
      if (seen > limit) controller.error(new SpreadsheetError("This workbook is damaged or too large to read."))
      else controller.enqueue(chunk)
    },
  })
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw")).pipeThrough(guard)
  return new Uint8Array(await new Response(stream).arrayBuffer())
}
