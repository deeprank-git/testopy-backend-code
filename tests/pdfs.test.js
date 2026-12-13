import fs from "fs";
import mongoose from "mongoose";
import request from "supertest";
import { PDFDocument } from "pdf-lib";
import app from "../app.js";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import User from "../models/Users.js";
import Category from "../models/Category.js";
import Pdf from "../models/Pdf.js";
import generateToken from "../utils/generateToken.js";
import { uploadPathFromUrl } from "../middleware/upload.js";

const createUser = (role) =>
  User.create({ email: `${role}-${new mongoose.Types.ObjectId()}@example.com`, password: "Passw0rd!", role });
const bearer = (user) => `Bearer ${generateToken(user._id.toString(), user.role)}`;

const makePdf = async (pages = 2) => {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage();
  return Buffer.from(await doc.save());
};

// Seed a Pdf doc directly (no file on disk) for public-API tests.
const seedPdf = (category, overrides = {}) =>
  Pdf.create({
    title: "Sample",
    slug: `sample-${new mongoose.Types.ObjectId()}`,
    category: category._id,
    file: { url: "/uploads/pdfs/none.pdf", filePath: "pdfs/none.pdf", size: 1000, pages: 3 },
    ...overrides,
  });

const removeStoredFiles = async () => {
  for (const p of await Pdf.find().lean()) {
    for (const u of [p.file?.filePath, p.thumbnail]) {
      const abs = uploadPathFromUrl(u);
      if (abs && fs.existsSync(abs)) fs.unlinkSync(abs);
    }
  }
};

let admin, student, ssc;

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(async () => {
  admin = await createUser("admin");
  student = await createUser("student");
  ssc = await Category.create({ name: "SSC" });
});
afterEach(async () => {
  await removeStoredFiles();
  await clearTestDb();
});

const createViaApi = async (fields = {}, pdfBuffer) => {
  let req = request(app).post("/api/admin/pdfs").set("Authorization", bearer(admin));
  const all = {
    title: "SSC CGL 2025 Paper",
    category: String(ssc._id),
    language: "en",
    contentType: "pyq",
    year: "2025",
    tags: JSON.stringify(["cgl"]),
    ...fields,
  };
  for (const [k, v] of Object.entries(all)) req = req.field(k, v);
  return req.attach("pdfFile", pdfBuffer ?? (await makePdf(3)), { filename: "paper.pdf", contentType: "application/pdf" });
};

describe("admin PDFs", () => {
  it("creates a PDF: stores the file, counts pages, builds a slug", async () => {
    const res = await createViaApi();
    expect(res.status).toBe(201);
    const d = res.body.data;
    expect(d.slug).toBe("ssc-cgl-2025-paper");
    expect(d.file.pages).toBe(3);
    expect(d.file.size).toBeGreaterThan(0);
    expect(d.file.url).toMatch(/^\/uploads\/pdfs\/.+\.pdf$/);
    expect(d.year).toBe(2025);
    expect(d.tags).toEqual(["cgl"]);
    expect(fs.existsSync(uploadPathFromUrl(d.file.url))).toBe(true);
  });

  it("de-duplicates slugs", async () => {
    await createViaApi();
    const res = await createViaApi();
    expect(res.body.data.slug).toBe("ssc-cgl-2025-paper-2");
  });

  it("builds a Bengali slug", async () => {
    const res = await createViaApi({ title: "সাধারণ বিজ্ঞান" });
    expect(res.body.data.slug).toBe("সাধারণ-বিজ্ঞান");
  });

  it("rejects a missing file", async () => {
    const res = await request(app)
      .post("/api/admin/pdfs")
      .set("Authorization", bearer(admin))
      .field("title", "x")
      .field("category", String(ssc._id));
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/pdf file is required/i);
  });

  it("rejects a non-PDF in the pdfFile field and removes it", async () => {
    const res = await request(app)
      .post("/api/admin/pdfs")
      .set("Authorization", bearer(admin))
      .field("title", "x")
      .field("category", String(ssc._id))
      .attach("pdfFile", Buffer.from("png"), { filename: "a.png", contentType: "image/png" });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/only pdf/i);
    expect(await Pdf.countDocuments()).toBe(0);
  });

  it("rejects missing category and cleans up the upload", async () => {
    const res = await createViaApi({ category: "" });
    expect(res.status).toBe(400);
    expect(await Pdf.countDocuments()).toBe(0);
  });

  it("is admin-only", async () => {
    const res = await request(app).get("/api/admin/pdfs").set("Authorization", bearer(student));
    expect(res.status).toBe(403);
  });

  it("lists drafts for admins with status filter", async () => {
    await seedPdf(ssc, { title: "Live" });
    await seedPdf(ssc, { title: "Draft", isActive: false });
    const all = await request(app).get("/api/admin/pdfs").set("Authorization", bearer(admin));
    expect(all.body.total).toBe(2);
    const drafts = await request(app).get("/api/admin/pdfs?status=draft").set("Authorization", bearer(admin));
    expect(drafts.body.data.map((p) => p.title)).toEqual(["Draft"]);
  });

  it("updates fields and replaces the file, deleting the old one", async () => {
    const created = (await createViaApi()).body.data;
    const oldPath = uploadPathFromUrl(created.file.url);
    const res = await request(app)
      .patch(`/api/admin/pdfs/${created._id}`)
      .set("Authorization", bearer(admin))
      .field("isFeatured", "true")
      .field("isActive", "false")
      .attach("pdfFile", await makePdf(5), { filename: "v2.pdf", contentType: "application/pdf" });
    expect(res.status).toBe(200);
    expect(res.body.data.isFeatured).toBe(true);
    expect(res.body.data.isActive).toBe(false);
    expect(res.body.data.file.pages).toBe(5);
    expect(fs.existsSync(oldPath)).toBe(false);
  });

  it("deletes the doc and its file", async () => {
    const created = (await createViaApi()).body.data;
    const filePath = uploadPathFromUrl(created.file.url);
    const res = await request(app).delete(`/api/admin/pdfs/${created._id}`).set("Authorization", bearer(admin));
    expect(res.status).toBe(200);
    expect(await Pdf.countDocuments()).toBe(0);
    expect(fs.existsSync(filePath)).toBe(false);
  });

  it("lists distinct sub-categories", async () => {
    await seedPdf(ssc, { subCategory: "CGL" });
    await seedPdf(ssc, { subCategory: "CHSL" });
    await seedPdf(ssc, { subCategory: "CGL" });
    const res = await request(app).get("/api/admin/pdfs/sub-categories").set("Authorization", bearer(admin));
    expect(res.body.data).toEqual(["CGL", "CHSL"]);
  });
});

describe("public PDFs", () => {
  it("lists only published PDFs, newest first, with pagination", async () => {
    for (let i = 0; i < 14; i++) await seedPdf(ssc, { title: `P${i}`, createdAt: new Date(2026, 0, i + 1) });
    await seedPdf(ssc, { title: "Draft", isActive: false });
    const res = await request(app).get("/api/pdfs?page=2");
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(14);
    expect(res.body.pages).toBe(2);
    expect(res.body.data.map((p) => p.title)).toEqual(["P1", "P0"]);
    expect(res.body.data[0].file.filePath).toBeUndefined();
    expect(res.body.data[0].category.name).toBe("SSC");
  });

  it("filters and searches", async () => {
    const wb = await Category.create({ name: "WBPSC" });
    await seedPdf(ssc, { title: "CGL Paper", language: "en", year: 2025, contentType: "pyq" });
    await seedPdf(wb, { title: "Clerkship GK", language: "bn", year: 2026, subCategory: "Clerkship", tags: ["gk"] });
    const q = async (qs) => (await request(app).get(`/api/pdfs?${qs}`)).body.data.map((p) => p.title);
    expect(await q("language=bn")).toEqual(["Clerkship GK"]);
    expect(await q(`category=${ssc._id}`)).toEqual(["CGL Paper"]);
    expect(await q("year=2025&contentType=pyq")).toEqual(["CGL Paper"]);
    expect(await q("subCategory=Clerkship")).toEqual(["Clerkship GK"]);
    expect(await q("q=gk")).toEqual(["Clerkship GK"]);
    expect(await q("q=(")).toEqual([]); // regex chars are escaped
  });

  it("sorts by downloads", async () => {
    await seedPdf(ssc, { title: "Low", downloads: 1 });
    await seedPdf(ssc, { title: "High", downloads: 50 });
    const res = await request(app).get("/api/pdfs?sort=downloads");
    expect(res.body.data.map((p) => p.title)).toEqual(["High", "Low"]);
  });

  it("returns facet counts over published PDFs", async () => {
    await seedPdf(ssc, { language: "en", year: 2026, subCategory: "CGL" });
    await seedPdf(ssc, { language: "bn", year: 2026 });
    await seedPdf(ssc, { language: "bn", isActive: false });
    const { facets } = (await request(app).get("/api/pdfs?language=bn")).body;
    expect(facets.category).toEqual([{ value: String(ssc._id), label: "SSC", count: 2 }]);
    expect(facets.language).toEqual(
      expect.arrayContaining([
        { value: "en", label: "en", count: 1 },
        { value: "bn", label: "bn", count: 1 },
      ])
    );
    expect(facets.year).toEqual([{ value: "2026", label: "2026", count: 2 }]);
    expect(facets.subCategory).toEqual([{ value: "CGL", label: "CGL", count: 1 }]);
  });

  it("gets one by slug, increments views, returns related", async () => {
    const a = await seedPdf(ssc, { slug: "a" });
    await seedPdf(ssc, { slug: "b" });
    const res = await request(app).get("/api/pdfs/a");
    expect(res.status).toBe(200);
    expect(res.body.data.views).toBe(1);
    expect(res.body.data.file.filePath).toBeUndefined();
    expect(res.body.related.map((p) => p.slug)).toEqual(["b"]);
    expect((await Pdf.findById(a._id)).views).toBe(1);
  });

  it("does not count a view with countView=false (server-rendered page titles)", async () => {
    const a = await seedPdf(ssc, { slug: "a" });
    const res = await request(app).get("/api/pdfs/a?countView=false");
    expect(res.status).toBe(200);
    expect(res.body.data.views).toBe(0);
    expect((await Pdf.findById(a._id)).views).toBe(0);
  });

  it("POST /:slug/view counts one view; 404 for drafts", async () => {
    const a = await seedPdf(ssc, { slug: "a" });
    await seedPdf(ssc, { slug: "d", isActive: false });
    expect((await request(app).post("/api/pdfs/a/view")).status).toBe(204);
    expect((await Pdf.findById(a._id)).views).toBe(1);
    expect((await request(app).post("/api/pdfs/d/view")).status).toBe(404);
    expect((await request(app).post("/api/pdfs/nope/view")).status).toBe(404);
  });

  it("finds a Bengali slug from an encoded URL", async () => {
    await seedPdf(ssc, { slug: "সাধারণ-বিজ্ঞান" });
    const res = await request(app).get(`/api/pdfs/${encodeURIComponent("সাধারণ-বিজ্ঞান")}`);
    expect(res.status).toBe(200);
  });

  it("404s drafts and unknown slugs", async () => {
    await seedPdf(ssc, { slug: "d", isActive: false });
    expect((await request(app).get("/api/pdfs/d")).status).toBe(404);
    expect((await request(app).get("/api/pdfs/nope")).status).toBe(404);
  });

  it("downloads the file and counts it", async () => {
    const created = (await createViaApi()).body.data;
    const res = await request(app).get(`/api/pdfs/${created.slug}/download`).buffer(true);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("application/pdf");
    expect(res.headers["content-disposition"]).toMatch(/attachment/);
    expect((await Pdf.findById(created._id)).downloads).toBe(1);
  });

  it("404s download when the file is missing on disk", async () => {
    await seedPdf(ssc, { slug: "gone" });
    expect((await request(app).get("/api/pdfs/gone/download")).status).toBe(404);
  });
});

describe("hardening", () => {
  it("rejects a file declared as PDF but named .html", async () => {
    const res = await request(app)
      .post("/api/admin/pdfs")
      .set("Authorization", bearer(admin))
      .field("title", "x")
      .field("category", String(ssc._id))
      .attach("pdfFile", await makePdf(1), { filename: "evil.html", contentType: "application/pdf" });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/only pdf/i);
    expect(await Pdf.countDocuments()).toBe(0);
  });

  it("rejects a .pdf whose content is not a PDF", async () => {
    const res = await request(app)
      .post("/api/admin/pdfs")
      .set("Authorization", bearer(admin))
      .field("title", "x")
      .field("category", String(ssc._id))
      .attach("pdfFile", Buffer.from("<script>alert(1)</script>"), {
        filename: "fake.pdf",
        contentType: "application/pdf",
      });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/not a valid pdf/i);
  });

  it("rejects a thumbnail without an image extension", async () => {
    const res = await createViaApi().then(() =>
      request(app)
        .post("/api/admin/pdfs")
        .set("Authorization", bearer(admin))
        .field("title", "y")
        .field("category", String(ssc._id))
        .attach("pdfFile", Buffer.from("%PDF-1.4\n"), { filename: "a.pdf", contentType: "application/pdf" })
        .attach("pdfThumbnail", Buffer.from("x"), { filename: "t.svg", contentType: "image/svg+xml" })
    );
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/thumbnail/i);
  });

  it("returns no related PDFs when the category was deleted", async () => {
    await seedPdf(ssc, { slug: "orphan" });
    const other = await Category.create({ name: "Other" });
    await seedPdf(other, { slug: "unrelated" });
    await Category.deleteOne({ _id: ssc._id });
    const res = await request(app).get("/api/pdfs/orphan");
    expect(res.status).toBe(200);
    expect(res.body.related).toEqual([]);
  });
});
