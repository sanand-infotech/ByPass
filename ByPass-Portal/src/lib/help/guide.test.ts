import assert from "node:assert/strict"
import { test } from "node:test"

import {
  GUIDE_ARTICLES,
  GUIDE_CATEGORIES,
  POPULAR_ARTICLES,
  SETUP_PATH,
  articlesForAudience,
  articlesInCategory,
  getGuideArticle,
  searchGuide,
} from "./guide.ts"

test("article slugs are unique and URL-safe", () => {
  const slugs = GUIDE_ARTICLES.map((a) => a.slug)
  assert.equal(new Set(slugs).size, slugs.length)
  for (const slug of slugs) assert.match(slug, /^[a-z0-9]+(-[a-z0-9]+)*$/)
})

test("every article has a known category, an audience and a body", () => {
  const categoryIds = new Set(GUIDE_CATEGORIES.map((c) => c.id))
  for (const a of GUIDE_ARTICLES) {
    assert.ok(categoryIds.has(a.category), `${a.slug}: unknown category ${a.category}`)
    assert.ok(a.audience.length > 0, `${a.slug}: no audience`)
    assert.ok(a.body.length > 0, `${a.slug}: empty body`)
    assert.ok(a.title.trim() && a.summary.trim(), `${a.slug}: missing title or summary`)
  }
})

test("every category has at least one article", () => {
  for (const c of GUIDE_CATEGORIES) assert.ok(articlesInCategory(c.id).length > 0, c.id)
})

test("related, setup-path and popular slugs all point at real articles", () => {
  for (const a of GUIDE_ARTICLES) {
    for (const r of a.related) {
      assert.ok(getGuideArticle(r), `${a.slug} links to missing ${r}`)
      assert.notEqual(r, a.slug, `${a.slug} links to itself`)
    }
  }
  for (const slug of [...SETUP_PATH, ...POPULAR_ARTICLES]) assert.ok(getGuideArticle(slug), slug)
})

test("each audience has articles", () => {
  assert.ok(articlesForAudience("dispatcher").length > 0)
  assert.ok(articlesForAudience("admin").length > 0)
  assert.ok(articlesForAudience("driver").length > 0)
})

test("search ranks title matches first and needs every word", () => {
  assert.deepEqual(searchGuide(""), [])
  assert.deepEqual(searchGuide("   "), [])

  const results = searchGuide("will call")
  assert.equal(results[0]?.slug, "round-trips-and-will-calls")

  assert.equal(searchGuide("IMPORT excel")[0]?.slug, "import-trips-from-a-spreadsheet")
  assert.equal(searchGuide("odometer")[0]?.slug, "driver-start-your-day")
  assert.deepEqual(searchGuide("zzzz-not-a-word"), [])
  // "import" alone matches several articles, but adding an unrelated word drops them all.
  assert.ok(searchGuide("import").length > 1)
  assert.deepEqual(searchGuide("import zzzz"), [])
})
