import { describe, it, expect } from "vitest";
import { hashPassword, verifyPassword, passwordOk } from "./password.js";

describe("password", () => {
  it("hash → verify 往返成功,错密码失败", async () => {
    const h = await hashPassword("correct horse battery");
    expect(h).toMatch(/^pbkdf2\$100000\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
    expect(await verifyPassword("correct horse battery", h)).toBe(true);
    expect(await verifyPassword("wrong password!", h)).toBe(false);
  });
  it("同一密码两次哈希盐不同、互不相等但都可验证", async () => {
    const a = await hashPassword("password123");
    const b = await hashPassword("password123");
    expect(a).not.toBe(b);
    expect(await verifyPassword("password123", a)).toBe(true);
    expect(await verifyPassword("password123", b)).toBe(true);
  });
  it("畸形存储值一律 false,不抛错", async () => {
    for (const bad of ["", null, undefined, "plaintext", "pbkdf2$abc$zz$zz", "pbkdf2$0$aa$bb", "pbkdf2$9999999$aabbccdd$ee", "md5$1$aa$bb"]) {
      expect(await verifyPassword("whatever!", bad)).toBe(false);
    }
  });
  it("passwordOk 边界:8~128 位", () => {
    expect(passwordOk("1234567")).toBe(false);
    expect(passwordOk("12345678")).toBe(true);
    expect(passwordOk("x".repeat(128))).toBe(true);
    expect(passwordOk("x".repeat(129))).toBe(false);
    expect(passwordOk(12345678)).toBe(false);
  });
});
