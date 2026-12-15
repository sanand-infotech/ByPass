import assert from "node:assert/strict"
import { test } from "node:test"

import { orgTicketStatus } from "./platform-format.ts"

test("organisation ticket status labels", () => {
  assert.deepEqual(orgTicketStatus("answered"), { label: "ByPass replied", waitingOnYou: true })
  assert.equal(orgTicketStatus("open").label, "Waiting for ByPass")
  assert.equal(orgTicketStatus("replied").label, "Waiting for ByPass")
  assert.equal(orgTicketStatus("closed").waitingOnYou, false)
})
