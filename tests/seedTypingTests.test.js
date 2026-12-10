import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import TypingTest, { LAYOUTS_BY_LANGUAGE } from "../models/TypingTest.js";
import { TYPING_SEED } from "../scripts/data/typingPassages.js";
import { seedTypingTests } from "../scripts/seedTypingTests.js";

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
afterEach(clearTestDb);

describe("TYPING_SEED data", () => {
  it("has 5 tests per language with valid layouts", () => {
    for (const lang of ["en", "hi", "bn"]) {
      const tests = TYPING_SEED.filter((t) => t.language === lang);
      expect(tests).toHaveLength(5);
      for (const t of tests) expect(LAYOUTS_BY_LANGUAGE[lang]).toContain(t.keyboardLayout);
    }
  });

  it("has unique ASCII slugs", () => {
    const slugs = TYPING_SEED.map((t) => t.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const s of slugs) expect(s).toMatch(/^[a-z0-9-]+$/);
  });

  it.each(TYPING_SEED.map((t) => [t.slug, t]))("%s has a 150–250 word passage without digits", (_slug, t) => {
    const words = t.passage.trim().split(/\s+/).length;
    expect(words).toBeGreaterThanOrEqual(150);
    expect(words).toBeLessThanOrEqual(250);
    expect(t.passage).not.toMatch(/[0-9०-९০-৯]/);
  });

  it("keeps Remington passages to characters that layout can type", () => {
    for (const t of TYPING_SEED.filter((x) => x.keyboardLayout === "remington_gail")) {
      // ज्ञ has its own key (Shift+K); a lone ञ or ङ has none.
      expect(t.passage.replaceAll("ज्ञ", "")).not.toMatch(/[ञङ]/);
    }
  });
});

describe("seedTypingTests", () => {
  it("adds all tests once and leaves existing ones untouched", async () => {
    const first = await seedTypingTests();
    expect(first.added).toHaveLength(15);
    expect(await TypingTest.countDocuments()).toBe(15);

    await TypingTest.updateOne({ slug: TYPING_SEED[0].slug }, { title: "Edited by admin" });
    const second = await seedTypingTests();
    expect(second).toEqual({ added: [], skipped: 15 });
    expect((await TypingTest.findOne({ slug: TYPING_SEED[0].slug })).title).toBe("Edited by admin");
  });

  it("writes nothing on a dry run", async () => {
    const r = await seedTypingTests({ dryRun: true });
    expect(r.added).toHaveLength(15);
    expect(await TypingTest.countDocuments()).toBe(0);
  });
});
