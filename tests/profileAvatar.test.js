import fs from "fs";
import path from "path";
import mongoose from "mongoose";
import request from "supertest";
import app from "../app.js";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import User from "../models/Users.js";
import generateToken from "../utils/generateToken.js";

const createStudent = (extra = {}) =>
  User.create({
    email: `s-${new mongoose.Types.ObjectId()}@example.com`,
    password: "Passw0rd!",
    role: "student",
    ...extra,
  });
const bearer = (user) => `Bearer ${generateToken(user._id.toString(), user.role)}`;
const updateMe = (user, fields) => {
  const req = request(app).put("/api/users/me").set("Authorization", bearer(user));
  Object.entries(fields).forEach(([k, v]) => req.field(k, v));
  return req;
};

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
afterEach(clearTestDb);

describe("PUT /users/me avatar and gender", () => {
  it("saves a chosen avatar and returns it", async () => {
    const user = await createStudent();
    const res = await updateMe(user, { avatar: "f00" });
    expect(res.status).toBe(200);
    expect(res.body.data.avatar).toBe("f00");

    const me = await request(app).get("/api/users/me").set("Authorization", bearer(user));
    expect(me.body.data.avatar).toBe("f00");
  });

  it("choosing an avatar replaces an uploaded photo", async () => {
    const dir = path.join(process.cwd(), "uploads");
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `test-photo-${Date.now()}.png`);
    fs.writeFileSync(file, "x");
    const rel = `/uploads/${path.basename(file)}`;
    const user = await createStudent({ profilePicture: rel });

    const res = await updateMe(user, { avatar: "m00" });
    expect(res.status).toBe(200);
    expect(res.body.data.profilePicture).toBe("");
    expect((await User.findById(user._id)).profilePicture).toBe("");
    await new Promise((r) => setTimeout(r, 50));
    expect(fs.existsSync(file)).toBe(false);
  });

  it("refuses an unknown or retired avatar id", async () => {
    const user = await createStudent();
    for (const avatar of ["../../etc", "m05", "n02"]) {
      const res = await updateMe(user, { avatar });
      expect(res.status).toBe(400);
    }
    expect((await User.findById(user._id)).avatar).toBe("");
  });

  it("saves gender and refuses an unknown one", async () => {
    const user = await createStudent();
    const ok = await updateMe(user, { gender: "female", name: "Asha" });
    expect(ok.status).toBe(200);
    expect(ok.body.data.gender).toBe("female");
    expect(ok.body.data.name).toBe("Asha");

    const bad = await updateMe(user, { gender: "robot" });
    expect(bad.status).toBe(400);
    expect((await User.findById(user._id)).gender).toBe("female");
  });

  it("login returns the saved avatar and gender", async () => {
    const user = await createStudent({ avatar: "f00", gender: "unspecified" });
    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: user.email, password: "Passw0rd!" });
    expect(res.status).toBe(200);
    expect(res.body.user.avatar).toBe("f00");
    expect(res.body.user.gender).toBe("unspecified");
  });
});
