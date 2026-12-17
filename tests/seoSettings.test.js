import mongoose from "mongoose";
import request from "supertest";
import app from "../app.js";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import User from "../models/Users.js";
import generateToken from "../utils/generateToken.js";

const createUser = (role) =>
  User.create({ email: `${role}-${new mongoose.Types.ObjectId()}@example.com`, password: "Passw0rd!", role });
const bearer = (user) => `Bearer ${generateToken(user._id.toString(), user.role)}`;

let admin;
const putSeo = (seo, user = admin) =>
  request(app).put("/api/admin/settings").set("Authorization", bearer(user)).send({ seo });

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(async () => {
  admin = await createUser("admin");
});
afterEach(clearTestDb);

describe("site SEO settings", () => {
  it("are empty by default", async () => {
    const res = await request(app).get("/api/settings");
    expect(res.status).toBe(200);
    expect(res.body.data.seo).toEqual({ metaTitle: "", metaDescription: "", ogImage: "" });
  });

  it("are saved trimmed and returned by the public settings", async () => {
    const res = await putSeo({ metaTitle: "  Testopy — Exams  ", metaDescription: " Free mock tests. " });
    expect(res.status).toBe(200);
    expect(res.body.data.seo).toMatchObject({ metaTitle: "Testopy — Exams", metaDescription: "Free mock tests." });

    const pub = await request(app).get("/api/settings");
    expect(pub.body.data.seo).toMatchObject({ metaTitle: "Testopy — Exams", metaDescription: "Free mock tests." });
  });

  it("update one field without clearing the other", async () => {
    await putSeo({ metaTitle: "Title", metaDescription: "Description" });
    const res = await putSeo({ metaTitle: "New title" });
    expect(res.body.data.seo).toMatchObject({ metaTitle: "New title", metaDescription: "Description" });
  });

  it("leave other settings alone", async () => {
    await request(app)
      .put("/api/admin/settings")
      .set("Authorization", bearer(admin))
      .send({ contactEmail: "hi@example.com" });
    const res = await putSeo({ metaTitle: "Title" });
    expect(res.body.data.contactEmail).toBe("hi@example.com");
  });

  it("reject values that are too long or not text", async () => {
    expect((await putSeo({ metaTitle: "x".repeat(201) })).status).toBe(400);
    expect((await putSeo({ metaDescription: "x".repeat(501) })).status).toBe(400);
    expect((await putSeo({ metaTitle: 42 })).status).toBe(400);
    expect((await putSeo("nope")).status).toBe(400);
    const pub = await request(app).get("/api/settings");
    expect(pub.body.data.seo).toEqual({ metaTitle: "", metaDescription: "", ogImage: "" });
  });

  it("save a share image given as an upload path or a full URL", async () => {
    let res = await putSeo({ ogImage: " /uploads/share-1.png " });
    expect(res.status).toBe(200);
    expect(res.body.data.seo.ogImage).toBe("/uploads/share-1.png");

    res = await putSeo({ ogImage: "https://cdn.example.com/share.JPG?v=2" });
    expect(res.status).toBe(200);
    expect(res.body.data.seo.ogImage).toBe("https://cdn.example.com/share.JPG?v=2");

    // Empty clears it.
    res = await putSeo({ ogImage: "" });
    expect(res.body.data.seo.ogImage).toBe("");
  });

  it("reject share images that sharing apps can't show or that aren't links", async () => {
    for (const ogImage of ["/uploads/share.webp", "/uploads/share.svg", "javascript:alert(1).png", "share.png", 7]) {
      expect((await putSeo({ ogImage })).status).toBe(400);
    }
    expect((await putSeo({ ogImage: `https://x.com/${"a".repeat(1000)}.png` })).status).toBe(400);
  });

  it("can only be changed by an admin", async () => {
    const student = await createUser("student");
    expect((await putSeo({ metaTitle: "Hacked" }, student)).status).toBe(403);
  });
});
