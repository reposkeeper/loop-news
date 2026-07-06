/**
 * 密码哈希:PBKDF2-SHA256,零依赖(Web Crypto;Workers 对 PBKDF2 迭代上限 100k)。
 * 存储格式:pbkdf2$<迭代次数>$<盐 hex>$<哈希 hex>,自带参数便于将来升级迭代数。
 */
import { constEq } from "./otp.js";

const ITERATIONS = 100000;

const toHex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (s) => new Uint8Array((s.match(/.{2}/g) || []).map((h) => parseInt(h, 16)));

async function derive(password, salt, iterations) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
  return toHex(new Uint8Array(bits));
}

export function passwordOk(pw) {
  return typeof pw === "string" && pw.length >= 8 && pw.length <= 128;
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITERATIONS}$${toHex(salt)}$${await derive(password, salt, ITERATIONS)}`;
}

export async function verifyPassword(password, stored) {
  const parts = String(stored || "").split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iterations = parseInt(parts[1], 10);
  if (!(iterations > 0 && iterations <= 1000000)) return false;
  const salt = fromHex(parts[2]);
  if (salt.length < 8) return false;
  return constEq(parts[3], await derive(password, salt, iterations));
}
