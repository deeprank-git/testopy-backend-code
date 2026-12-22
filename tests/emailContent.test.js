// tests/emailContent.test.js — editable email text: defaults, saved slots,
// placeholders and the never-throw fallback.
import { jest } from "@jest/globals";
import { connectTestDb, disconnectTestDb, clearTestDb } from "./testDb.js";
import SiteContent from "../models/SiteContent.js";
import { clearContentCache } from "../utils/siteContentStore.js";
import { EMAIL_SECTIONS } from "../config/emailContent.js";
import { getEmailText, placeholderErrors, renderPlaceholders } from "../utils/emailContent.js";

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
afterEach(async () => {
  jest.restoreAllMocks();
  await clearTestDb();
  clearContentCache();
});

const defaults = (key) =>
  Object.fromEntries(Object.entries(EMAIL_SECTIONS[key].fields).map(([k, f]) => [k, f.default]));

describe("getEmailText", () => {
  it("uses the defaults when nothing is saved", async () => {
    expect(await getEmailText("email.signupOtp")).toEqual(defaults("email.signupOtp"));
  });

  it("lets saved slots override the defaults; empty ones keep the default", async () => {
    await SiteContent.create({
      key: "email.signupOtp",
      data: { subject: "Your code", heading: "  ", unknown: "x" },
    });
    const t = await getEmailText("email.signupOtp");
    expect(t.subject).toBe("Your code");
    expect(t.heading).toBe("Verify Your Email");
    expect(t).not.toHaveProperty("unknown");
  });

  it("falls back to the defaults when the database fails", async () => {
    jest.spyOn(SiteContent, "findOne").mockImplementation(() => {
      throw new Error("db down");
    });
    jest.spyOn(console, "error").mockImplementation(() => {});
    expect(await getEmailText("email.passwordResetOtp")).toEqual(defaults("email.passwordResetOtp"));
  });
});

describe("renderPlaceholders", () => {
  it("replaces placeholders, escaping values (and the text) for HTML", () => {
    expect(renderPlaceholders("In {{minutes}} min & <b>", { minutes: 10 })).toBe("In 10 min & <b>");
    expect(renderPlaceholders("Hi {{name}} & co", { name: "<A&B>" }, { html: true })).toBe(
      "Hi &lt;A&amp;B&gt; &amp; co",
    );
  });

  it("turns new lines into <br> in HTML", () => {
    expect(renderPlaceholders("Best,\nThe Team", {}, { html: true })).toBe("Best,<br>The Team");
  });

  it("leaves a placeholder with no value as empty", () => {
    expect(renderPlaceholders("[{{minutes}}]", {})).toBe("[]");
  });
});

describe("placeholderErrors", () => {
  it("reports unknown placeholders, once each", () => {
    expect(
      placeholderErrors("email.signupOtp", { intro: "{{minutes}} {{otp}}", expiry: "{{otp}} {{ code }}" }),
    ).toEqual(["otp", "code"]);
    expect(placeholderErrors("email.signupOtp", { expiry: "In {{minutes}}" })).toEqual([]);
    expect(placeholderErrors("email.confirmation", { intro: "{{minutes}}" })).toEqual(["minutes"]);
  });
});
