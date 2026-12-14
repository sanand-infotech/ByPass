import { test } from "node:test"
import assert from "node:assert/strict"

import { missingColumn, selectWithOptionalColumns } from "./optional-columns.ts"

test("missingColumn reads Postgres and PostgREST wording", () => {
  assert.equal(missingColumn({ code: "42703", message: "column pull_in_out_history.address does not exist" }), "address")
  assert.equal(
    missingColumn({ code: "PGRST204", message: "Could not find the 'vehicle_id' column of 'pull_in_out_history' in the schema cache" }),
    "vehicle_id"
  )
  assert.equal(missingColumn({ message: "permission denied for table trips" }), null)
  assert.equal(missingColumn(null), null)
})

test("drops only the missing optional columns and keeps the rest", async () => {
  const exists = new Set(["id", "time", "vehicle_id"])
  const calls: string[] = []
  const res = await selectWithOptionalColumns<{ id: number }>(
    async (cols) => {
      calls.push(cols)
      const bad = cols.split(", ").find((c) => !exists.has(c))
      return bad
        ? { data: null, error: { code: "42703", message: `column pull_in_out_history.${bad} does not exist` } }
        : { data: [{ id: 1 }], error: null }
    },
    ["id", "time"],
    ["address", "vehicle_id"]
  )
  assert.deepEqual(res.data, [{ id: 1 }])
  assert.equal(res.error, null)
  assert.deepEqual(res.missing, ["address"])
  assert.deepEqual(calls, ["id, time, address, vehicle_id", "id, time, vehicle_id"])
})

test("a missing required column is still an error", async () => {
  const res = await selectWithOptionalColumns(
    async () => ({ data: null, error: { code: "42703", message: "column t.time does not exist" } }),
    ["id", "time"],
    ["address"]
  )
  assert.equal(res.data, null)
  assert.ok(res.error)
})
