import fs from "fs";
import os from "os";
import path from "path";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import Category from "../models/Category.js";
import TestSeries from "../models/TestSeries.js";
import { clearCopiedLogos } from "../scripts/clearCopiedSeriesLogos.js";

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
afterEach(clearTestDb);

let uploads;
beforeEach(() => {
  uploads = fs.mkdtempSync(path.join(os.tmpdir(), "uploads-"));
});
afterEach(() => fs.rmSync(uploads, { recursive: true, force: true }));

// Writes a file under the temp uploads dir and returns its /uploads/... URL.
const upload = (rel, body) => {
  const file = path.join(uploads, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
  return `/uploads/${rel}`;
};
const exists = (url) => fs.existsSync(path.join(uploads, url.slice("/uploads/".length)));
const imageOf = async (s) => (await TestSeries.findById(s._id).lean()).image;

const seed = async () => {
  const catLogo = upload("category_image/ssc.png", "ssc-logo");
  const ssc = await Category.create({ name: "SSC Exams", image: catLogo });
  const copy = await TestSeries.create({
    name: "SSC CHSL",
    category: ssc._id,
    image: upload("testseries_image/chsl.png", "ssc-logo"),
  });
  const own = await TestSeries.create({
    name: "SSC CGL",
    category: ssc._id,
    image: upload("testseries_image/cgl.png", "cgl-logo"),
  });
  return { catLogo, ssc, copy, own };
};

describe("clearCopiedLogos", () => {
  it("only previews by default: changes nothing, reports what it would clear", async () => {
    const { copy, own } = await seed();
    const before = await imageOf(copy);
    const r = await clearCopiedLogos({ uploadDir: uploads });
    expect(r.cleared.map((c) => c.series)).toEqual(["SSC CHSL"]);
    expect(r.applied).toBe(false);
    expect(await imageOf(copy)).toBe(before);
    expect(exists(before)).toBe(true);
    expect(await imageOf(own)).not.toBe("");
  });

  it("with apply, clears exact copies of the category logo and deletes their files", async () => {
    const { copy, own, catLogo } = await seed();
    const copyUrl = await imageOf(copy);
    const ownUrl = await imageOf(own);
    const r = await clearCopiedLogos({ uploadDir: uploads, apply: true });
    expect(r.cleared.map((c) => c.series)).toEqual(["SSC CHSL"]);
    expect(await imageOf(copy)).toBe("");
    await new Promise((res) => setTimeout(res, 50));
    expect(exists(copyUrl)).toBe(false);
    // A different logo, and the category's own file, are left alone.
    expect(await imageOf(own)).toBe(ownUrl);
    expect(exists(ownUrl)).toBe(true);
    expect(exists(catLogo)).toBe(true);
  });

  it("skips series whose file is missing, and categories without a logo file", async () => {
    const ssc = await Category.create({ name: "SSC Exams", image: upload("category_image/ssc.png", "x") });
    const gone = await TestSeries.create({
      name: "SSC GD",
      category: ssc._id,
      image: "/uploads/testseries_image/missing.png",
    });
    const noFile = await Category.create({ name: "Banking", image: "/uploads/category_image/missing.png" });
    const po = await TestSeries.create({
      name: "IBPS PO",
      category: noFile._id,
      image: upload("testseries_image/po.png", "x"),
    });
    const r = await clearCopiedLogos({ uploadDir: uploads, apply: true });
    expect(r.cleared).toEqual([]);
    expect(r.missingSeriesFiles).toEqual(["SSC GD"]);
    expect(r.missingCategoryFiles).toEqual(["Banking"]);
    expect(await imageOf(gone)).not.toBe("");
    expect(await imageOf(po)).not.toBe("");
  });

  it("never reads outside the uploads folder", async () => {
    const ssc = await Category.create({ name: "SSC Exams", image: "/uploads/../../etc/passwd" });
    await TestSeries.create({ name: "SSC CGL", category: ssc._id, image: "/uploads/../../etc/passwd" });
    const r = await clearCopiedLogos({ uploadDir: uploads, apply: true });
    expect(r.cleared).toEqual([]);
  });
});
