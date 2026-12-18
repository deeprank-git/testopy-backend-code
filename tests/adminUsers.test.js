import mongoose from "mongoose";
import request from "supertest";
import app from "../app.js";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import User from "../models/Users.js";
import generateToken from "../utils/generateToken.js";

const createUser = (role, over = {}) =>
  User.create({
    email: `${role}-${new mongoose.Types.ObjectId()}@example.com`,
    password: "Passw0rd!",
    role,
    ...over,
  });
const bearer = (user) => `Bearer ${generateToken(user._id.toString(), user.role)}`;

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
afterEach(clearTestDb);

describe("GET /api/admin/users search and limit", () => {
  const get = (admin, qs) =>
    request(app).get(`/api/admin/users${qs}`).set("Authorization", bearer(admin));
  const emails = (res) => res.body.data.map((u) => u.email).sort();

  it("returns every matching user when no search or limit is given", async () => {
    const admin = await createUser("admin");
    await Promise.all([1, 2, 3].map(() => createUser("student")));
    const res = await get(admin, "?role=student");
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(3);
  });

  it("searches name and email, case-insensitively", async () => {
    const admin = await createUser("admin");
    await createUser("student", { name: "Asha Verma", email: "asha@example.com" });
    await createUser("student", { name: "Ravi", email: "VERMA.r@example.com" });
    await createUser("student", { name: "Kiran", email: "kiran@example.com" });

    expect(emails(await get(admin, "?role=student&search=verma"))).toEqual([
      "asha@example.com",
      "verma.r@example.com",
    ]);
  });

  it("treats the search as literal text, not a regex", async () => {
    const admin = await createUser("admin");
    await createUser("student", { email: "a.b@example.com" });
    await createUser("student", { email: "axb@example.com" });
    expect(emails(await get(admin, "?role=student&search=a.b"))).toEqual(["a.b@example.com"]);
  });

  it("caps results with limit (1..100)", async () => {
    const admin = await createUser("admin");
    await Promise.all([1, 2, 3].map(() => createUser("student")));
    expect((await get(admin, "?role=student&limit=2")).body.data).toHaveLength(2);
    expect((await get(admin, "?role=student&limit=0")).body.data).toHaveLength(1);
  });
});

describe("GET /api/admin/users?page= (paged)", () => {
  const get = (admin, qs) =>
    request(app).get(`/api/admin/users${qs}`).set("Authorization", bearer(admin));

  it("returns one page with total, page and pages", async () => {
    const admin = await createUser("admin");
    await Promise.all([1, 2, 3, 4, 5].map(() => createUser("student")));
    const res = await get(admin, "?role=student&page=2&limit=2");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 5, page: 2, pages: 3 });
    expect(res.body.data).toHaveLength(2);
  });

  it("searches mobile numbers too", async () => {
    const admin = await createUser("admin");
    await createUser("student", { email: "m@example.com", mobile: "9876543210" });
    await createUser("student", { email: "n@example.com", mobile: "9123456780" });
    const res = await get(admin, "?page=1&search=98765");
    expect(res.body.total).toBe(1);
    expect(res.body.data[0].email).toBe("m@example.com");
  });
});

describe("PATCH /api/admin/users/:id keeps an admin able to sign in", () => {
  const patch = (admin, id, body) =>
    request(app).patch(`/api/admin/users/${id}`).set("Authorization", bearer(admin)).send(body);

  it("refuses to demote yourself", async () => {
    const admin = await createUser("admin");
    await createUser("admin"); // another admin exists, still refused
    const res = await patch(admin, admin._id, { role: "student" });
    expect(res.status).toBe(400);
    expect((await User.findById(admin._id)).role).toBe("admin");
  });

  it("refuses to deactivate yourself", async () => {
    const admin = await createUser("admin");
    const res = await patch(admin, admin._id, { isActive: false });
    expect(res.status).toBe(400);
    expect((await User.findById(admin._id)).isActive).not.toBe(false);
  });

  it("lets an admin demote another admin", async () => {
    const admin = await createUser("admin");
    const other = await createUser("admin");
    const res = await patch(admin, other._id, { role: "student" });
    expect(res.status).toBe(200);
    expect((await User.findById(other._id)).role).toBe("student");
  });

  it("still lets an admin change their own name", async () => {
    const admin = await createUser("admin");
    const res = await patch(admin, admin._id, { name: "New Name", role: "admin" });
    expect(res.status).toBe(200);
  });
});
