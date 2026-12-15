import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { describeDbError } from "./db-errors.ts"

describe("describeDbError", () => {
  it("maps constraint errors to 409/400 without leaking constraint names", () => {
    const dup = describeDbError({ code: "23505", message: 'duplicate key value violates unique constraint "trips_unique_trip_number_key"' })
    assert.deepEqual(dup, { status: 409, code: "conflict", message: "That record already exists." })
    assert.equal(describeDbError({ code: "23503", message: "violates foreign key constraint" }).status, 409)
    const bad = describeDbError({ code: "22P02", message: 'invalid input syntax for type bigint: "1.5"' })
    assert.equal(bad.status, 400)
    assert.doesNotMatch(bad.message, /bigint/)
  })

  it("hides row-level security details but keeps guard-trigger messages written for people", () => {
    const rls = describeDbError({ code: "42501", message: 'new row violates row-level security policy for table "trips"' })
    assert.deepEqual(rls, { status: 403, code: "forbidden", message: "You don't have permission to do that." })
    const guard = describeDbError({ code: "42501", message: "Passengers can only cancel a trip before pickup" })
    assert.equal(guard.message, "Passengers can only cancel a trip before pickup")
    assert.equal(describeDbError({ code: "P0001", message: "This item is locked" }).message, "This item is locked")
  })

  it("reports missing tables and columns as a feature that isn't set up", () => {
    for (const e of [{ code: "42P01" }, { code: "PGRST205" }, { code: "42703" }, { code: "PGRST204" }, { message: 'relation "support_tickets" does not exist' }]) {
      assert.equal(describeDbError(e).status, 501)
    }
  })

  it("turns no-row errors into 404", () => {
    assert.equal(describeDbError({ code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" }).status, 404)
  })

  it("falls back to the caller's status with a generic message", () => {
    const e = describeDbError({ code: "XX000", message: "internal: column secret_x" }, 400, "storage_error")
    assert.deepEqual(e, { status: 400, code: "storage_error", message: "The request couldn't be completed." })
    assert.equal(describeDbError(null).status, 500)
    assert.doesNotMatch(describeDbError({ message: "boom" }).message, /boom/)
  })
})
