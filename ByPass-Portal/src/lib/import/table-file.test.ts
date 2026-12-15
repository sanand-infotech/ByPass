import assert from "node:assert/strict"
import { test } from "node:test"

import {
  headerScore,
  parseDelimited,
  passengersFromTable,
  splitAddress,
  toIsoDate,
  toTime,
  tripsFromTable,
} from "./table-file.ts"
import { readXlsxSheets, serialToText, sniffWorkbook, SpreadsheetError } from "./xlsx.ts"

// ------------------------------------------------------------ text tables

test("CSV: strips the BOM Excel adds, keeps quoted commas", () => {
  const rows = parseDelimited('﻿trip_number,name\r\n10042A,"Doe, Jane"\r\n')
  assert.deepEqual(rows, [["trip_number", "name"], ["10042A", "Doe, Jane"]])
})

test("CSV: detects semicolon and tab delimiters", () => {
  assert.deepEqual(parseDelimited("a;b\n1;2"), [["a", "b"], ["1", "2"]])
  assert.deepEqual(parseDelimited("a\tb\n1\t2"), [["a", "b"], ["1", "2"]])
})

test("dates and times normalise; Will Call becomes no time", () => {
  assert.equal(toIsoDate("10/15/2026"), "2026-10-15")
  assert.equal(toIsoDate("1/5/26"), "2026-01-05")
  assert.equal(toIsoDate("2026/12/08"), "2026-12-08")
  assert.equal(toIsoDate("2026-12-08 00:00"), "2026-12-08")
  assert.equal(toIsoDate("13/45/2026"), "13/45/2026")
  assert.equal(toTime("08:30 AM"), "08:30")
  assert.equal(toTime("12:15 PM"), "12:15")
  assert.equal(toTime("12:05 am"), "00:05")
  assert.equal(toTime("2:05 p.m."), "14:05")
  assert.equal(toTime("14:05:00"), "14:05")
  assert.equal(toTime("0830"), "08:30")
  assert.equal(toTime("Will Call"), "")
  assert.equal(toTime("will-call"), "")
})

test("one-line US addresses split into parts", () => {
  assert.deepEqual(splitAddress("120 N Main St, Austin, TX 78701"), {
    street: "120 N Main St",
    city: "Austin",
    state: "TX",
    zipcode: "78701",
  })
  assert.deepEqual(splitAddress("120 Main St, Apt 4, Round Rock, tx, 78664-1234"), {
    street: "120 Main St, Apt 4",
    city: "Round Rock",
    state: "TX",
    zipcode: "78664-1234",
  })
  assert.equal(splitAddress("Somewhere without commas").street, "Somewhere without commas")
})

test("broker layout A: one-line addresses, serial dates, Will Call pickup", () => {
  const matrix = [
    ["Business Unit Identifier", "Trip Number", "Name", "Pickup Address", "Pickup Address 2", "Member Phone", "Destination Name", "Destination Phone", "Destination Address", "Trip Date", "Appointment Time", "Pickup Time", "Mileage"],
    ["X", "M4ABC1A", "Jane Doe", "120 N Main St, Austin, TX 78701", "Apt 4", "5125550100", "City Clinic", "5125550199", "500 Medical Pkwy, Austin, TX 78705", "2026-10-15", "", "08:30 AM", "4.2"],
    ["X", "M4ABC1B", "Jane Doe", "500 Medical Pkwy, Austin, TX 78705", "", "5125550100", "Home", "", "120 N Main St, Austin, TX 78701", "2026-10-15", "", "Will Call", "4.2"],
    ["", "", "", "", "", "", "", "", "", "", "", "", ""],
  ]
  const out = tripsFromTable(matrix, "2026-01-01")!
  assert.equal(out.rows.length, 2)
  assert.deepEqual(out.rows[0], {
    tripNumber: "M4ABC1A",
    tripDate: "2026-10-15",
    name: "Jane Doe",
    memberPhone: "5125550100",
    street: "120 N Main St Apt 4",
    city: "Austin",
    state: "TX",
    zipcode: "78701",
    dropStreet: "500 Medical Pkwy",
    dropCity: "Austin",
    dropState: "TX",
    dropZipcode: "78705",
    pickupTime: "08:30",
    appointmentTime: "",
    destinationName: "City Clinic",
    destinationPhone: "5125550199",
    tripCost: "",
    tripMiles: "4.2",
  })
  assert.equal(out.rows[1].pickupTime, "")
  // The older 29-column MTM sheet has the leg's miles ("Mileage") but no price.
  assert.ok(!out.unusedHeaders.includes("Mileage"))
  assert.ok(out.missingFields.includes("tripCost"))
  assert.ok(!out.unusedHeaders.includes("Trip Number"))
})

test("MTM 41-column sheet: Trip Cost and Trip Mileage are read per leg and tidied", () => {
  const matrix = [
    ["Appointment Date", "Delivery Address", "Delivery City", "Member's First Name", "Member's Last Name", "Member's Phone Number", "Pickup Address", "Pickup City", "Time", "Trip Cost", "Trip Mileage", "Trip Number", "Trip Status", "Trip Type"],
    ["10/22/2026", "500 Medical Pkwy", "Austin", "Jane", "Doe", "5125550100", "120 N Main St", "Austin", "08:30 AM", "113.14", "50.08", "M4ABC1A", "Scheduled", "Standard"],
    ["10/22/2026", "120 N Main St", "Austin", "Jane", "Doe", "5125550100", "500 Medical Pkwy", "Austin", "11:00 AM", "$1,113.14", "8.4600000000000009", "M4ABC1B", "Scheduled", "Standard"],
    ["10/22/2026", "120 N Main St", "Austin", "Jane", "Doe", "5125550100", "500 Medical Pkwy", "Austin", "11:00 AM", "", "", "M4ABC2A", "Scheduled", "Standard"],
  ]
  const out = tripsFromTable(matrix, "2026-01-01")!
  assert.deepEqual(
    out.rows.map((r) => [r.tripNumber, r.tripCost, r.tripMiles]),
    [
      ["M4ABC1A", "113.14", "50.08"],
      ["M4ABC1B", "1113.14", "8.46"],
      ["M4ABC2A", "", ""],
    ]
  )
  assert.ok(!out.unusedHeaders.includes("Trip Cost"))
  assert.ok(!out.unusedHeaders.includes("Trip Mileage"))
  // "Time" is still the pickup time and "Trip Type" / "Trip Status" aren't mistaken for anything.
  assert.equal(out.rows[0].pickupTime, "08:30")
  assert.ok(out.unusedHeaders.includes("Trip Type"))
  assert.ok(out.unusedHeaders.includes("Trip Status"))
})

test("cost aliases: a bare Rate column is not read as the trip price", () => {
  const out = tripsFromTable(
    [
      ["Trip Number", "Name", "Pickup Address", "Rate", "Miles"],
      ["1A", "Jane Doe", "120 Main St, Austin, TX 78701", "2.50", "12 mi"],
    ],
    "2026-01-01"
  )!
  assert.equal(out.rows[0].tripCost, "")
  assert.equal(out.rows[0].tripMiles, "12")
  assert.ok(out.unusedHeaders.includes("Rate"))
})

test("broker layout B: first/last name, split addresses, MM/DD/YYYY, will-call flag", () => {
  const matrix = [
    ["Appointment Date", "Delivery Address", "Delivery City", "Delivery Name", "Delivery Phone Number", "Delivery State", "Delivery Zip Code", "Member's First Name", "Member's Last Name", "Member's Phone Number", "Pickup Address", "Pickup City", "Pickup State", "Pickup Zip Code", "Time", "Trip Number", "Will Call Flag"],
    ["10/15/2026", "500 Medical Pkwy", "Austin", "City Clinic", "5125550199", "TX", "78705", "Jane", "Doe", "5125550100", "120 N Main St", "Austin", "TX", "78701", "08:30 AM", "M4ABC1A", "N"],
    ["10/15/2026", "120 N Main St", "Austin", "Home", "", "TX", "78701", "Jane", "Doe", "5125550100", "500 Medical Pkwy", "Austin", "TX", "78705", "Will Call", "M4ABC1B", "Y"],
  ]
  const out = tripsFromTable(matrix, "2026-01-01")!
  assert.equal(out.rows.length, 2)
  assert.equal(out.rows[0].name, "Jane Doe")
  assert.equal(out.rows[0].tripDate, "2026-10-15")
  assert.equal(out.rows[0].city, "Austin")
  assert.equal(out.rows[0].dropStreet, "500 Medical Pkwy")
  assert.equal(out.rows[0].destinationName, "City Clinic")
  assert.equal(out.rows[0].pickupTime, "08:30")
  assert.equal(out.rows[1].pickupTime, "")
})

test("broker layout A (older): Address 2 holds 'City ST 12345'", () => {
  const out = tripsFromTable(
    [
      ["Trip Number", "Name", "Pickup Address", "Pickup Address 2", "Member Phone", "Destination Address", "Destination Address 2", "Trip Date"],
      ["M4ABC1A", "Jane Doe", "120 N Main St", "Round Rock TX 78664", "5125550100", "500 Medical Pkwy", "Austin, TX 78705", "2026-10-15"],
    ],
    "2026-01-01"
  )!
  assert.deepEqual(
    [out.rows[0].street, out.rows[0].city, out.rows[0].state, out.rows[0].zipcode],
    ["120 N Main St", "Round Rock", "TX", "78664"]
  )
  assert.deepEqual([out.rows[0].dropCity, out.rows[0].dropZipcode], ["Austin", "78705"])
})

test("our own template still maps, with a title row above the headers", () => {
  const matrix = [
    ["Trips for December"],
    ["trip_number", "trip_date", "passenger_name", "member_phone", "pickup_street", "pickup_city", "pickup_state", "pickup_zipcode", "drop_street", "drop_city", "drop_state", "drop_zipcode", "pickup_time", "appointment_time"],
    ["10042A", "2026-12-08", "Jane Doe", "+15551234567", "120 Main St", "Austin", "TX", "78701", "500 Medical Pkwy", "Austin", "TX", "78705", "08:30", "09:00"],
  ]
  const out = tripsFromTable(matrix, "2026-01-01")!
  assert.equal(out.rows[0].tripNumber, "10042A")
  assert.equal(out.rows[0].appointmentTime, "09:00")
  assert.equal(out.unusedHeaders.length, 0)
})

test("passengers: first/last name, one-line address, DOB", () => {
  const out = passengersFromTable([
    ["Member's First Name", "Member's Last Name", "Member Phone", "Pickup Address", "Member DOB"],
    ["Jane", "Doe", "5125550100", "120 N Main St, Austin, TX 78701", "05/14/1980"],
  ])!
  assert.deepEqual(out.rows[0], {
    name: "Jane Doe",
    phone: "5125550100",
    street: "120 N Main St",
    city: "Austin",
    state: "TX",
    zipcode: "78701",
    email: "",
    dob: "1980-05-14",
  })
})

test("a table with no recognisable headers is rejected", () => {
  assert.equal(tripsFromTable([["foo", "bar"], ["1", "2"]], "2026-01-01"), null)
  assert.equal(headerScore([["foo", "bar"]], "trips"), 0)
})

// ------------------------------------------------------------ Excel workbooks

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream("deflate-raw"))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** Builds a zip (CRC left 0: the reader doesn't check it). */
async function zip(files: Record<string, string>, compress = true): Promise<Uint8Array> {
  const enc = new TextEncoder()
  const locals: Uint8Array[] = []
  const centrals: Uint8Array[] = []
  let offset = 0
  for (const [name, text] of Object.entries(files)) {
    const raw = enc.encode(text)
    const data = compress ? await deflate(raw) : raw
    const nameBytes = enc.encode(name)
    const local = new Uint8Array(30 + nameBytes.length + data.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(8, compress ? 8 : 0, true)
    lv.setUint32(18, data.length, true)
    lv.setUint32(22, raw.length, true)
    lv.setUint16(26, nameBytes.length, true)
    local.set(nameBytes, 30)
    local.set(data, 30 + nameBytes.length)
    const central = new Uint8Array(46 + nameBytes.length)
    const cv = new DataView(central.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(10, compress ? 8 : 0, true)
    cv.setUint32(20, data.length, true)
    cv.setUint32(24, raw.length, true)
    cv.setUint16(28, nameBytes.length, true)
    cv.setUint32(42, offset, true)
    central.set(nameBytes, 46)
    locals.push(local)
    centrals.push(central)
    offset += local.length
  }
  const cdSize = centrals.reduce((n, c) => n + c.length, 0)
  const eocd = new Uint8Array(22)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(8, centrals.length, true)
  ev.setUint16(10, centrals.length, true)
  ev.setUint32(12, cdSize, true)
  ev.setUint32(16, offset, true)
  const out = new Uint8Array(offset + cdSize + 22)
  let p = 0
  for (const part of [...locals, ...centrals, eocd]) {
    out.set(part, p)
    p += part.length
  }
  return out
}

const WORKBOOK = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="Notes" sheetId="1" state="hidden" r:id="rId1"/><sheet name="Trips &amp; legs" sheetId="2" r:id="rId2"/></sheets></workbook>`
const RELS = `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="ws" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="ws" Target="/xl/worksheets/sheet2.xml"/></Relationships>`
const STYLES = `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="[$-409]h:mm\\ AM/PM;@"/><numFmt numFmtId="165" formatCode="00000"/></numFmts>
<cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>`
const SHARED = `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="4" uniqueCount="4">
<si><t>Trip Number</t></si><si><t>Trip Date</t></si><si><r><t>Pickup</t></r><r><t xml:space="preserve"> Time</t></r></si><si><t>Line_x000D_break &amp; more</t></si></sst>`
// Prefixed elements (x:) as some non-Excel writers produce; cells out of order gaps (no C1).
const SHEET2 = `<x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheetData>
<x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="B1" t="s"><x:v>1</x:v></x:c><x:c r="D1" t="s"><x:v>2</x:v></x:c><x:c r="E1" t="inlineStr"><x:is><x:t>Zip</x:t></x:is></x:c></x:row>
<x:row r="2"><x:c r="A2" t="str"><x:v>M4ABC1A</x:v></x:c><x:c r="B2" s="1"><x:v>46310</x:v></x:c><x:c r="D2" s="2"><x:v>0.354166666666667</x:v></x:c><x:c r="E2" s="3"><x:v>2134</x:v></x:c><x:c r="F2" t="b"><x:v>1</x:v></x:c><x:c r="G2"><x:v>5125550100</x:v></x:c><x:c r="H2"><x:v>4.2000000000000002</x:v></x:c><x:c r="I2" t="s"><x:v>3</x:v></x:c></x:row>
</x:sheetData></x:worksheet>`
const SHEET1 = `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>hidden</t></is></c></row></sheetData></worksheet>`

const WORKBOOK_FILES = {
  "[Content_Types].xml": "<Types/>",
  "xl/workbook.xml": WORKBOOK,
  "xl/_rels/workbook.xml.rels": RELS,
  "xl/styles.xml": STYLES,
  "xl/sharedStrings.xml": SHARED,
  "xl/worksheets/sheet1.xml": SHEET1,
  "xl/worksheets/sheet2.xml": SHEET2,
}

test("Excel: reads sheets, shared/inline/rich strings, dates, times, zip codes, booleans, numbers", async () => {
  for (const compress of [true, false]) {
    const sheets = await readXlsxSheets(await zip(WORKBOOK_FILES, compress))
    assert.deepEqual(sheets.map((s) => [s.name, s.hidden]), [["Notes", true], ["Trips & legs", false]])
    const [header, row] = sheets[1].rows
    assert.deepEqual(header, ["Trip Number", "Trip Date", "", "Pickup Time", "Zip"])
    assert.deepEqual(row, ["M4ABC1A", "2026-10-15", "", "08:30", "02134", "TRUE", "5125550100", "4.2", "Line\rbreak & more"])
  }
})

test("Excel: macro-enabled, template and add-in workbooks read the same way", async () => {
  // .xlsm/.xltx/.xltm/.xlam differ only in [Content_Types].xml (and an unread vbaProject.bin).
  const files = {
    ...WORKBOOK_FILES,
    "[Content_Types].xml": '<Types><Override PartName="/xl/workbook.xml" ContentType="application/vnd.ms-excel.sheet.macroEnabled.main+xml"/></Types>',
    "xl/vbaProject.bin": "binary macro storage, never read",
  }
  const sheets = await readXlsxSheets(await zip(files))
  assert.equal(sheets[1].rows[1][0], "M4ABC1A")
})

test("Excel: .xls, .xlsb and non-workbooks get a clear message", async () => {
  const cfb = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
  assert.equal(sniffWorkbook(cfb), "cfb")
  await assert.rejects(readXlsxSheets(cfb), (e: unknown) => e instanceof SpreadsheetError && /Save As/.test(e.message))
  const xlsb = await zip({ "xl/workbook.bin": "x" })
  await assert.rejects(readXlsxSheets(xlsb), /Excel Binary Workbook/)
  await assert.rejects(readXlsxSheets(new TextEncoder().encode("a,b\n1,2")), SpreadsheetError)
})

test("Excel serial numbers: dates, times, both, 1904 system", () => {
  assert.equal(serialToText(46310), "2026-10-15")
  assert.equal(serialToText(0.5), "12:00")
  assert.equal(serialToText(46310.75), "2026-10-15 18:00")
  assert.equal(serialToText(44848, true), "2026-10-15")
})
