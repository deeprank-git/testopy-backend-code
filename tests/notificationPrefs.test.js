import mongoose from "mongoose";
import request from "supertest";
import app from "../app.js";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import User from "../models/Users.js";
import Notification from "../models/Notification.js";
import generateToken from "../utils/generateToken.js";
import { notifyStudents } from "../utils/examAlertNotify.js";

const createStudent = () =>
  User.create({ email: `s-${new mongoose.Types.ObjectId()}@example.com`, password: "Passw0rd!", role: "student" });
const bearer = (user) => `Bearer ${generateToken(user._id.toString(), user.role)}`;

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
afterEach(clearTestDb);

const seed = async () => {
  await notifyStudents({ title: "SSC CGL form opens", date: new Date("2027-01-10") }, null);
  await Notification.create({ user: null, title: "New mock test added", message: "Try it", type: "info", source: "manual" });
};
const myNotifications = (user) => request(app).get("/api/notifications/me").set("Authorization", bearer(user));
const setPrefs = (user, body) =>
  request(app).patch("/api/users/me/notification-preferences").set("Authorization", bearer(user)).send(body);

describe("exam alert notification preference", () => {
  it("is on by default, and GET /users/me reports it", async () => {
    const user = await createStudent();
    const me = await request(app).get("/api/users/me").set("Authorization", bearer(user));
    expect(me.body.data.notificationPrefs).toEqual({ examAlerts: true });

    await seed();
    const res = await myNotifications(user);
    expect(res.body.data.map((n) => n.title).sort()).toEqual(["New mock test added", "SSC CGL form opens"]);
    expect(res.body.unreadCount).toBe(2);
  });

  it("hides exam alerts from the list and the unread count once turned off", async () => {
    const user = await createStudent();
    const saved = await setPrefs(user, { examAlerts: false });
    expect(saved.status).toBe(200);
    expect(saved.body.data).toEqual({ examAlerts: false });

    await seed();
    const res = await myNotifications(user);
    expect(res.body.data.map((n) => n.title)).toEqual(["New mock test added"]);
    expect(res.body.unreadCount).toBe(1);

    // Turning it back on shows them again.
    await setPrefs(user, { examAlerts: true });
    expect((await myNotifications(user)).body.unreadCount).toBe(2);
  });

  it("only changes the user's own preference", async () => {
    const a = await createStudent();
    const b = await createStudent();
    await setPrefs(a, { examAlerts: false });
    await seed();
    expect((await myNotifications(b)).body.unreadCount).toBe(2);
  });

  it("rejects a non-boolean value", async () => {
    const user = await createStudent();
    const res = await setPrefs(user, { examAlerts: "no" });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect((await User.findById(user._id)).notificationPrefs.examAlerts).toBe(true);
  });

  it("needs a login", async () => {
    const res = await request(app).patch("/api/users/me/notification-preferences").send({ examAlerts: false });
    expect(res.status).toBe(401);
  });
});
