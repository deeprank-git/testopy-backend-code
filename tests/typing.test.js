import fs from "fs";
import mongoose from "mongoose";
import request from "supertest";
import app from "../app.js";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import User from "../models/Users.js";
import Category from "../models/Category.js";
import TypingTest from "../models/TypingTest.js";
import TypingAttempt from "../models/TypingAttempt.js";
import generateToken from "../utils/generateToken.js";
import { uploadPathFromUrl } from "../middleware/upload.js";

const createUser = (role, name = role) =>
  User.create({ name, email: `${role}-${new mongoose.Types.ObjectId()}@example.com`, password: "Passw0rd!", role });
const bearer = (user) => `Bearer ${generateToken(user._id.toString(), user.role)}`;

const PASSAGE = "the quick brown fox jumps over the lazy dog";

const seedTest = (overrides = {}) =>
  new TypingTest({
    title: "English 1",
    slug: `t-${new mongoose.Types.ObjectId()}`,
    language: "en",
    keyboardLayout: "qwerty",
    passage: PASSAGE,
    durationSeconds: 60,
    targetWpm: 5,
    passAccuracy: 90,
    ...overrides,
  }).save();

// Start, then move startedAt back so elapsed time is deterministic.
const startAt = async (test, user, secondsAgo) => {
  let req = request(app).post(`/api/typing-tests/${encodeURIComponent(test.slug)}/start`);
  if (user) req = req.set("Authorization", bearer(user));
  const res = await req;
  expect(res.status).toBe(201);
  await TypingAttempt.updateOne(
    { _id: res.body.data.attemptId },
    { startedAt: new Date(Date.now() - secondsAgo * 1000) }
  );
  return res.body.data.attemptId;
};

const submit = (id, typedText, user) => {
  let req = request(app).post(`/api/typing-attempts/${id}/submit`).send({ typedText });
  if (user) req = req.set("Authorization", bearer(user));
  return req;
};

const removeStoredFiles = async () => {
  for (const t of await TypingTest.find().lean()) {
    const abs = uploadPathFromUrl(t.thumbnail);
    if (abs && fs.existsSync(abs)) fs.unlinkSync(abs);
  }
};

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
afterEach(async () => {
  await removeStoredFiles();
  await clearTestDb();
});

describe("TypingTest model", () => {
  it("rejects a layout that the language doesn't support", async () => {
    await expect(seedTest({ language: "bn", keyboardLayout: "remington_gail" })).rejects.toThrow(
      /not available for this language/
    );
  });

  it("computes the word count", async () => {
    expect((await seedTest()).wordCount).toBe(9);
  });
});

describe("public typing tests", () => {
  it("lists only published tests, without the passage", async () => {
    await seedTest({ title: "Live" });
    await seedTest({ title: "Draft", isActive: false });
    const res = await request(app).get("/api/typing-tests");
    expect(res.status).toBe(200);
    expect(res.body.data.map((t) => t.title)).toEqual(["Live"]);
    expect(res.body.data[0].passage).toBeUndefined();
    expect(res.body.data[0].wordCount).toBe(9);
  });

  it("filters by language and search", async () => {
    await seedTest({ title: "English test", examName: "SSC CGL" });
    await seedTest({ title: "हिन्दी टेस्ट", language: "hi", keyboardLayout: "remington_gail", passage: "भारत एक देश है" });
    const titles = async (qs) => (await request(app).get(`/api/typing-tests?${qs}`)).body.data.map((t) => t.title);
    expect(await titles("language=hi")).toEqual(["हिन्दी टेस्ट"]);
    expect(await titles("q=cgl")).toEqual(["English test"]);
  });

  it("gets a test by slug, including a Bengali slug", async () => {
    await seedTest({ slug: "বাংলা-টাইপিং", language: "bn", keyboardLayout: "inscript", passage: "আমার সোনার বাংলা" });
    const res = await request(app).get(`/api/typing-tests/${encodeURIComponent("বাংলা-টাইপিং")}`);
    expect(res.status).toBe(200);
    expect(res.body.data.passage).toBe("আমার সোনার বাংলা");
  });

  it("404s drafts", async () => {
    const t = await seedTest({ isActive: false });
    expect((await request(app).get(`/api/typing-tests/${t.slug}`)).status).toBe(404);
    expect((await request(app).post(`/api/typing-tests/${t.slug}/start`)).status).toBe(404);
  });
});

describe("attempts", () => {
  it("starts a guest attempt and a user attempt", async () => {
    const t = await seedTest();
    const user = await createUser("student");
    const guestId = await startAt(t, null, 0);
    const userId = await startAt(t, user, 0);
    expect((await TypingAttempt.findById(guestId)).user).toBeNull();
    expect(String((await TypingAttempt.findById(userId)).user)).toBe(String(user._id));
  });

  it("scores on the server and counts the attempt", async () => {
    const t = await seedTest();
    const user = await createUser("student");
    const id = await startAt(t, user, 60);
    const res = await submit(id, PASSAGE, user);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: "submitted", netWpm: 9, accuracy: 100, passed: true });
    expect((await TypingTest.findById(t._id)).attemptCount).toBe(1);
    expect((await TypingAttempt.findById(id).lean()).expiresAt).toBeNull();
    expect((await TypingAttempt.findById(id)).expiresAt).toBeNull(); // default not re-applied on load
  });

  it("doesn't let a few fast words pass or reach the leaderboard", async () => {
    const t = await seedTest({ durationSeconds: 300 });
    const user = await createUser("student", "Speedy");
    const id = await startAt(t, user, 5);
    const res = await submit(id, "the quick brown", user);
    expect(res.body.data).toMatchObject({ qualified: false, passed: false, accuracy: 100 });
    expect(res.body.data.netWpm).toBeGreaterThan(30); // speed is still reported
    expect((await request(app).get(`/api/typing-tests/${t.slug}/leaderboard`)).body.data).toEqual([]);
  });

  it("doesn't count a whole passage pasted in through the API seconds after starting", async () => {
    const t = await seedTest({ durationSeconds: 300 });
    const id = await startAt(t, null, 2);
    expect((await submit(id, PASSAGE)).body.data).toMatchObject({ qualified: false, passed: false });
  });

  it("doesn't count a submit long after the time ran out", async () => {
    const t = await seedTest({ durationSeconds: 60 });
    const id = await startAt(t, null, 600);
    const res = await submit(id, PASSAGE);
    expect(res.body.data).toMatchObject({ qualified: false, passed: false, elapsedSeconds: 65 });
  });

  it("doesn't count humanly impossible speeds", async () => {
    const long = Array.from({ length: 300 }, (_, i) => `w${i}`).join(" ");
    const t = await seedTest({ passage: long, durationSeconds: 300, targetWpm: 5 });
    const id = await startAt(t, null, 60);
    expect((await submit(id, long)).body.data).toMatchObject({ qualified: false, passed: false, grossWpm: 300 });
  });

  it("qualifies after the minimum time on a short test", async () => {
    const t = await seedTest({ durationSeconds: 30 });
    const id = await startAt(t, null, 30);
    expect((await submit(id, "the quick brown")).body.data.qualified).toBe(true);
  });

  it("keeps the expiry on guest attempts", async () => {
    const t = await seedTest();
    const id = await startAt(t, null, 60);
    expect((await submit(id, PASSAGE)).status).toBe(200);
    expect((await TypingAttempt.findById(id)).expiresAt).toBeInstanceOf(Date);
  });

  it("caps the elapsed time at the duration plus grace", async () => {
    const t = await seedTest();
    const id = await startAt(t, null, 600);
    const res = await submit(id, PASSAGE);
    expect(res.body.data.elapsedSeconds).toBe(65);
  });

  it("rejects a second submit", async () => {
    const t = await seedTest();
    const id = await startAt(t, null, 30);
    await submit(id, PASSAGE);
    expect((await submit(id, PASSAGE)).status).toBe(409);
  });

  it("rejects someone else's attempt and unknown ids", async () => {
    const t = await seedTest();
    const owner = await createUser("student");
    const other = await createUser("student");
    const id = await startAt(t, owner, 30);
    expect((await submit(id, PASSAGE, other)).status).toBe(403);
    expect((await submit(id, PASSAGE)).status).toBe(403);
    expect((await submit(new mongoose.Types.ObjectId(), PASSAGE)).status).toBe(404);
    expect((await submit("not-an-id", PASSAGE)).status).toBe(404);
  });

  it("truncates very long input", async () => {
    const t = await seedTest();
    const id = await startAt(t, null, 30);
    const res = await submit(id, "x ".repeat(5000));
    expect(res.body.data.typedText.length).toBe(PASSAGE.length * 3);
  });

  it("returns an attempt to its owner with the test", async () => {
    const t = await seedTest();
    const owner = await createUser("student");
    const other = await createUser("student");
    const id = await startAt(t, owner, 30);
    await submit(id, PASSAGE, owner);
    const res = await request(app).get(`/api/typing-attempts/${id}`).set("Authorization", bearer(owner));
    expect(res.status).toBe(200);
    expect(res.body.data.test).toMatchObject({ title: "English 1", passage: PASSAGE });
    expect((await request(app).get(`/api/typing-attempts/${id}`).set("Authorization", bearer(other))).status).toBe(403);

    const guestId = await startAt(t, null, 30);
    expect((await request(app).get(`/api/typing-attempts/${guestId}`)).status).toBe(200);
  });
});

describe("history", () => {
  it("requires login", async () => {
    expect((await request(app).get("/api/typing-attempts/me")).status).toBe(401);
  });

  it("lists own submitted attempts and best per test", async () => {
    const t1 = await seedTest({ title: "One" });
    const t2 = await seedTest({ title: "Two" });
    const me = await createUser("student");
    const other = await createUser("student");
    const a = await startAt(t1, me, 60);
    await submit(a, "the quick brown", me); // 3 wpm
    const b = await startAt(t1, me, 60);
    await submit(b, PASSAGE, me); // 9 wpm
    const c = await startAt(t2, me, 60);
    await submit(c, "the quick", me);
    await startAt(t2, me, 10); // never submitted
    const d = await startAt(t1, other, 60);
    await submit(d, PASSAGE, other);

    const res = await request(app).get("/api/typing-attempts/me").set("Authorization", bearer(me));
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(3);
    expect(res.body.data[0].test.title).toBe("Two");
    const bestOne = res.body.bests.find((x) => x.test.title === "One");
    expect(bestOne).toMatchObject({ netWpm: 9, attempts: 2 });
  });
});

describe("leaderboard", () => {
  const attempt = (test, user, netWpm, accuracy) =>
    TypingAttempt.create({
      test: test._id,
      user: user?._id ?? null,
      status: "submitted",
      startedAt: new Date(),
      submittedAt: new Date(),
      netWpm,
      accuracy,
      qualified: true,
    });

  it("ranks the best qualifying attempt per user", async () => {
    const t = await seedTest();
    const a = await createUser("student", "Asha");
    const b = await createUser("student", "Bimal");
    await attempt(t, a, 20, 95);
    await attempt(t, a, 30, 92);
    await attempt(t, b, 40, 80); // below pass accuracy
    await attempt(t, null, 50, 99); // guest
    const res = await request(app).get(`/api/typing-tests/${t.slug}/leaderboard`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([expect.objectContaining({ rank: 1, name: "Asha", netWpm: 30, accuracy: 92 })]);
  });

  it("returns at most 20 rows", async () => {
    const t = await seedTest();
    for (let i = 0; i < 22; i++) await attempt(t, await createUser("student", `U${i}`), i + 1, 95);
    const res = await request(app).get(`/api/typing-tests/${t.slug}/leaderboard`);
    expect(res.body.data).toHaveLength(20);
    expect(res.body.data[0].netWpm).toBe(22);
  });

  it("404s for a draft test", async () => {
    const t = await seedTest({ isActive: false });
    expect((await request(app).get(`/api/typing-tests/${t.slug}/leaderboard`)).status).toBe(404);
  });
});

describe("admin typing tests", () => {
  const PNG = Buffer.from(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082",
    "hex"
  );
  const fields = (overrides = {}) => ({
    title: "SSC English Typing",
    language: "en",
    keyboardLayout: "qwerty",
    passage: PASSAGE,
    durationSeconds: "300",
    targetWpm: "30",
    passAccuracy: "92",
    allowBackspace: "false",
    ...overrides,
  });
  const create = async (admin, overrides = {}, thumb) => {
    let req = request(app).post("/api/admin/typing-tests").set("Authorization", bearer(admin));
    for (const [k, v] of Object.entries(fields(overrides))) req = req.field(k, v);
    if (thumb) req = req.attach("typingThumbnail", thumb.buffer, { filename: thumb.name, contentType: thumb.type });
    return req;
  };

  it("is admin-only", async () => {
    const student = await createUser("student");
    expect((await request(app).get("/api/admin/typing-tests").set("Authorization", bearer(student))).status).toBe(403);
  });

  it("creates a test with coerced fields, slug and thumbnail", async () => {
    const admin = await createUser("admin");
    const res = await create(admin, {}, { buffer: PNG, name: "t.png", type: "image/png" });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      slug: "ssc-english-typing",
      durationSeconds: 300,
      targetWpm: 30,
      passAccuracy: 92,
      allowBackspace: false,
      wordCount: 9,
    });
    expect(res.body.data.thumbnail).toMatch(/^\/uploads\/typing_thumbnails\/.+\.png$/);
    expect(fs.existsSync(uploadPathFromUrl(res.body.data.thumbnail))).toBe(true);
  });

  it("builds Bengali slugs and de-duplicates", async () => {
    const admin = await createUser("admin");
    const bn = { title: "বাংলা টাইপিং", language: "bn", keyboardLayout: "inscript", passage: "আমার সোনার বাংলা" };
    expect((await create(admin, bn)).body.data.slug).toBe("বাংলা-টাইপিং");
    expect((await create(admin, bn)).body.data.slug).toBe("বাংলা-টাইপিং-2");
  });

  it("rejects an invalid layout for the language, and a missing passage", async () => {
    const admin = await createUser("admin");
    const bad = await create(admin, { language: "bn", keyboardLayout: "remington_gail" });
    expect(bad.status).toBe(400);
    expect(bad.body.message).toMatch(/not available for this language/);
    expect((await create(admin, { passage: "" })).status).toBe(400);
    expect(await TypingTest.countDocuments()).toBe(0);
  });

  it("rejects a non-image thumbnail and removes the upload", async () => {
    const admin = await createUser("admin");
    const res = await create(admin, {}, { buffer: Buffer.from("<svg/>"), name: "t.svg", type: "image/svg+xml" });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/thumbnail/i);
    expect(await TypingTest.countDocuments()).toBe(0);
  });

  it("lists drafts with filters", async () => {
    const admin = await createUser("admin");
    await seedTest({ title: "Live" });
    await seedTest({ title: "Draft", isActive: false });
    await seedTest({ title: "Hindi", language: "hi", keyboardLayout: "inscript", passage: "भारत" });
    const titles = async (qs) =>
      (await request(app).get(`/api/admin/typing-tests?${qs}`).set("Authorization", bearer(admin))).body.data.map((t) => t.title);
    expect((await titles("")).sort()).toEqual(["Draft", "Hindi", "Live"]);
    expect(await titles("status=draft")).toEqual(["Draft"]);
    expect(await titles("language=hi")).toEqual(["Hindi"]);
  });

  it("updates fields, language + layout together, and replaces the thumbnail", async () => {
    const admin = await createUser("admin");
    const created = (await create(admin, {}, { buffer: PNG, name: "a.png", type: "image/png" })).body.data;
    const oldThumb = uploadPathFromUrl(created.thumbnail);
    const res = await request(app)
      .patch(`/api/admin/typing-tests/${created._id}`)
      .set("Authorization", bearer(admin))
      .field("language", "hi")
      .field("keyboardLayout", "remington_gail")
      .field("passage", "भारत एक महान देश है")
      .field("isActive", "false")
      .attach("typingThumbnail", PNG, { filename: "b.png", contentType: "image/png" });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ language: "hi", keyboardLayout: "remington_gail", wordCount: 5, isActive: false });
    expect(fs.existsSync(oldThumb)).toBe(false);
  });

  it("rejects an update to an invalid combination", async () => {
    const admin = await createUser("admin");
    const t = await seedTest();
    const res = await request(app)
      .patch(`/api/admin/typing-tests/${t._id}`)
      .set("Authorization", bearer(admin))
      .field("language", "bn");
    expect(res.status).toBe(400);
    expect((await TypingTest.findById(t._id)).language).toBe("en");
  });

  it("deletes the test, its attempts and its thumbnail", async () => {
    const admin = await createUser("admin");
    const created = (await create(admin, {}, { buffer: PNG, name: "a.png", type: "image/png" })).body.data;
    const thumb = uploadPathFromUrl(created.thumbnail);
    await startAt({ slug: created.slug }, null, 10);
    const res = await request(app).delete(`/api/admin/typing-tests/${created._id}`).set("Authorization", bearer(admin));
    expect(res.status).toBe(200);
    expect(await TypingTest.countDocuments()).toBe(0);
    expect(await TypingAttempt.countDocuments()).toBe(0);
    expect(fs.existsSync(thumb)).toBe(false);
  });
});

describe("admin get one", () => {
  it("returns the full test including drafts and the passage", async () => {
    const admin = await createUser("admin");
    const t = await seedTest({ isActive: false });
    const res = await request(app).get(`/api/admin/typing-tests/${t._id}`).set("Authorization", bearer(admin));
    expect(res.status).toBe(200);
    expect(res.body.data.passage).toBe(PASSAGE);
    const missing = await request(app)
      .get(`/api/admin/typing-tests/${new mongoose.Types.ObjectId()}`)
      .set("Authorization", bearer(admin));
    expect(missing.status).toBe(404);
  });
});
