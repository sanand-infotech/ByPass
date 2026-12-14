import { test } from "node:test"
import assert from "node:assert/strict"

import { isTyping, resolveShortcut } from "./shortcuts.ts"

test("single keys map to actions", () => {
  assert.deepEqual(resolveShortcut({ key: "n" }, false).action, { type: "new-trip" })
  assert.deepEqual(resolveShortcut({ key: "N" }, false).action, { type: "new-trip" })
  assert.deepEqual(resolveShortcut({ key: "/" }, false).action, { type: "search" })
  assert.deepEqual(resolveShortcut({ key: "?" }, false).action, { type: "help" })
  assert.deepEqual(resolveShortcut({ key: "]" }, false).action, { type: "next-period" })
  assert.deepEqual(resolveShortcut({ key: "3" }, false).action, { type: "status-group", index: 3 })
  assert.equal(resolveShortcut({ key: "7" }, false).action, null)
  assert.equal(resolveShortcut({ key: "x" }, false).action, null)
})

test("g then a letter navigates; an unknown letter cancels", () => {
  const first = resolveShortcut({ key: "g" }, false)
  assert.equal(first.action, null)
  assert.equal(first.pendingGo, true)
  assert.deepEqual(resolveShortcut({ key: "s" }, true).action, { type: "go", href: "/schedule" })
  assert.deepEqual(resolveShortcut({ key: "z" }, true), { action: null, pendingGo: false })
})

test("typing, modifier keys and open dialogs are left alone", () => {
  assert.equal(resolveShortcut({ key: "n", targetTag: "INPUT" }, false).action, null)
  assert.equal(resolveShortcut({ key: "n", targetEditable: true }, false).action, null)
  assert.equal(resolveShortcut({ key: "n", metaKey: true }, false).action, null)
  assert.equal(resolveShortcut({ key: "n", overlayOpen: true }, false).action, null)
  assert.equal(isTyping({ targetTag: "textarea" }), true)
  assert.equal(isTyping({ targetTag: "BUTTON" }), false)
})
