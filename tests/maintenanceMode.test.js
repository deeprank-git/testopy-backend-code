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
const setMaintenance = (on) =>
  request(app).put("/api/admin/settings").set("Authorization", bearer(admin)).send({ maintenanceMode: on });

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(async () => {
  admin = await createUser("admin");
});
afterEach(async () => {
  await setMaintenance(false);
  await clearTestDb();
});

describe("maintenance mode", () => {
  it("is off by default: the site works normally", async () => {
    const student = await createUser("student");
    expect((await request(app).get("/api/categories")).status).toBe(200);
    expect((await request(app).get("/api/users/me").set("Authorization", bearer(student))).status).toBe(200);
  });

  it("when on, answers 503 to visitors and students", async () => {
    const student = await createUser("student");
    expect((await setMaintenance(true)).status).toBe(200);

    const guest = await request(app).get("/api/categories");
    expect(guest.status).toBe(503);
    expect(guest.body).toMatchObject({ success: false, maintenance: true });
    expect(guest.body.message).toMatch(/maintenance/i);

    const me = await request(app).get("/api/users/me").set("Authorization", bearer(student));
    expect(me.status).toBe(503);
  });

  it("still lets admins use everything", async () => {
    await setMaintenance(true);
    expect((await request(app).get("/api/categories").set("Authorization", bearer(admin))).status).toBe(200);
    expect((await request(app).get("/api/admin/users").set("Authorization", bearer(admin))).status).toBe(200);
  });

  it("keeps settings, health and login open, so the site can show the notice and admins can sign in", async () => {
    await setMaintenance(true);
    const settings = await request(app).get("/api/settings");
    expect(settings.status).toBe(200);
    expect(settings.body.data.maintenanceMode).toBe(true);
    expect((await request(app).get("/api/health")).status).toBe(200);

    const login = await request(app).post("/api/auth/login").send({ email: admin.email, password: "Passw0rd!" });
    expect(login.status).toBe(200);
  });

  it("keeps the public CMS text open, so the maintenance page can show its edited text", async () => {
    await setMaintenance(true);
    const res = await request(app).get("/api/content?keys=system.maintenance");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ "system.maintenance": {} });
    // Saving CMS text is still admin-only, not opened by the exemption.
    const student = await createUser("student");
    const put = await request(app)
      .put("/api/admin/content/system.maintenance")
      .set("Authorization", bearer(student))
      .send({ data: {} });
    expect(put.status).toBe(503);
  });

  it("doesn't let a forged admin token through", async () => {
    await setMaintenance(true);
    const res = await request(app).get("/api/categories").set("Authorization", "Bearer not-a-real-token");
    expect(res.status).toBe(503);
  });

  it("turning it off restores the site straight away", async () => {
    await setMaintenance(true);
    expect((await request(app).get("/api/categories")).status).toBe(503);
    await setMaintenance(false);
    expect((await request(app).get("/api/categories")).status).toBe(200);
  });
});
