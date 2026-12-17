import { test } from "node:test"
import assert from "node:assert/strict"

import { readXlsxSheets } from "../import/xlsx.ts"
import { buildXlsx, columnName, crc32 } from "./xlsx-writer.ts"

test("column names run A..Z then AA", () => {
  assert.equal(columnName(0), "A")
  assert.equal(columnName(25), "Z")
  assert.equal(columnName(26), "AA")
  assert.equal(columnName(27), "AB")
})

test("crc32 matches the standard check value", () => {
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926)
})

test("a workbook reads back with the same header, text and numbers", async () => {
  const bytes = buildXlsx(
    "Driver earnings",
    [{ header: "Driver" }, { header: "Pickup" }, { header: "Pay ($)", money: true }],
    [
      ["Eric Okezie", "88 Ikot Ekpene <Rd> & Co, Aba", 12.5],
      ["Ana Muñoz", "=HYPERLINK(\"x\")", 0],
      ["", null, undefined],
    ]
  )
  const [sheet] = await readXlsxSheets(bytes)
  assert.equal(sheet.name, "Driver earnings")
  assert.deepEqual(sheet.rows[0], ["Driver", "Pickup", "Pay ($)"])
  assert.equal(sheet.rows[1][0], "Eric Okezie")
  assert.equal(sheet.rows[1][1], "88 Ikot Ekpene <Rd> & Co, Aba")
  assert.equal(Number(sheet.rows[1][2]), 12.5)
  assert.equal(sheet.rows[2][0], "Ana Muñoz")
  // Text that would run as a formula is neutralised.
  assert.equal(sheet.rows[2][1], "'=HYPERLINK(\"x\")")
})
