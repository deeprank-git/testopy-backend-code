// tests/contentData.test.js
import { cleanContentData, isValidContentKey } from "../utils/contentData.js";

describe("isValidContentKey", () => {
  it("accepts dotted lowercase keys", () => {
    expect(isValidContentKey("home.hero")).toBe(true);
    expect(isValidContentKey("footer")).toBe(true);
    expect(isValidContentKey("seo.studyMaterial")).toBe(true);
  });
  it("rejects anything else", () => {
    for (const k of ["", "Home.hero", "home..hero", "home.hero.", "$where", "a".repeat(81), 5]) {
      expect(isValidContentKey(k)).toBe(false);
    }
  });
});

describe("cleanContentData", () => {
  it("keeps trimmed strings and booleans", () => {
    expect(cleanContentData({ title: "  Hi  ", enabled: true })).toEqual({
      ok: true,
      data: { title: "Hi", enabled: true },
    });
  });

  it("drops empty strings (empty means default)", () => {
    expect(cleanContentData({ title: "   " }).data).toEqual({});
  });

  it("leaves plain text alone (React escapes it)", () => {
    expect(cleanContentData({ title: "Tom & Jerry <3" }).data.title).toBe("Tom & Jerry <3");
  });

  it("sanitizes *Html fields", () => {
    const { data } = cleanContentData({ bodyHtml: '<p onclick="x()">Hi<script>alert(1)</script></p>' });
    expect(data.bodyHtml).toBe("<p>Hi</p>");
  });

  it("keeps safe links in *Html fields", () => {
    const { data } = cleanContentData({ bodyHtml: '<a href="https://a.com" target="_blank">a</a><a href="javascript:x">b</a>' });
    expect(data.bodyHtml).toContain('href="https://a.com"');
    expect(data.bodyHtml).not.toContain("javascript");
  });

  it("cleans lists of flat objects", () => {
    const { ok, data } = cleanContentData({ faqs: [{ q: " Q ", a: "A", hidden: false }, { q: "" }] });
    expect(ok).toBe(true);
    expect(data.faqs).toEqual([{ q: "Q", a: "A", hidden: false }, {}]);
  });

  it("link and image fields only accept safe links", () => {
    expect(cleanContentData({ linkHref: "javascript:alert(1)" }).ok).toBe(false);
    expect(cleanContentData({ items: [{ href: " JavaScript:x" }] }).ok).toBe(false);
    expect(cleanContentData({ backgroundImage: "data:text/html,x" }).ok).toBe(false);
    for (const ok of ["/exams", "https://a.com/x.png", "mailto:a@b.com", "tel:+911234", "#faq", "/uploads/a.png"]) {
      expect(cleanContentData({ linkHref: ok }).ok).toBe(true);
    }
  });

  it("plain text may start with 'javascript:' (only link fields are checked)", () => {
    expect(cleanContentData({ intro: "javascript: a language we teach" }).ok).toBe(true);
  });

  it("rejects data over the total size cap", () => {
    const big = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`f${i}`, "x".repeat(19000)]));
    expect(cleanContentData(big).ok).toBe(false);
  });

  it("rejects nesting, numbers, oversized values and bad field names", () => {
    expect(cleanContentData({ a: { b: "c" } }).ok).toBe(false);
    expect(cleanContentData({ a: [[1]] }).ok).toBe(false);
    expect(cleanContentData({ a: 5 }).ok).toBe(false);
    expect(cleanContentData({ hidden: false, a: [{ hidden: true }] }).ok).toBe(true);
    expect(cleanContentData({ a: "x".repeat(20001) }).ok).toBe(false);
    expect(cleanContentData({ $set: "x" }).ok).toBe(false);
    expect(cleanContentData({ list: new Array(101).fill({}) }).ok).toBe(false);
    expect(cleanContentData(null).ok).toBe(false);
    expect(cleanContentData([]).ok).toBe(false);
  });
});
