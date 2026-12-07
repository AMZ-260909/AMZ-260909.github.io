// Password lock for book.json: PBKDF2-SHA-256 turns the password into an AES-GCM key.
// Used by the reader (to unlock) and by tools/chunxiao.html (to lock when publishing).
(function (root) {
  "use strict";

  const ITERATIONS = 600000;
  const KEY_PREFIX = "chunxiao:key:";

  const subtle = () => (root.crypto || globalThis.crypto).subtle;
  const random = (n) => (root.crypto || globalThis.crypto).getRandomValues(new Uint8Array(n));

  function toB64(bytes) {
    let s = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    return btoa(s);
  }

  function fromB64(text) {
    const s = atob(text);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  async function deriveKey(password, saltB64, iterations) {
    const base = await subtle().importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
    return subtle().deriveKey(
      { name: "PBKDF2", hash: "SHA-256", salt: fromB64(saltB64), iterations },
      base,
      { name: "AES-GCM", length: 256 },
      true,
      ["encrypt", "decrypt"]
    );
  }

  async function exportKey(key) {
    return toB64(new Uint8Array(await subtle().exportKey("raw", key)));
  }

  async function importKey(rawB64) {
    return subtle().importKey("raw", fromB64(rawB64), { name: "AES-GCM" }, true, ["encrypt", "decrypt"]);
  }

  function newLock() {
    return { name: "PBKDF2-SHA-256/AES-GCM", iterations: ITERATIONS, salt: toB64(random(16)) };
  }

  // Returns the object stored as book.json.
  async function lockBook(book, key, lock) {
    const iv = random(12);
    const plain = new TextEncoder().encode(JSON.stringify(book));
    const data = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv }, key, plain));
    return { v: 1, locked: true, lock, iv: toB64(iv), data: toB64(data) };
  }

  // Throws if the key is wrong.
  async function unlockBook(file, key) {
    const plain = await subtle().decrypt({ name: "AES-GCM", iv: fromB64(file.iv) }, key, fromB64(file.data));
    return JSON.parse(new TextDecoder().decode(plain));
  }

  function savedKeyName(lock) {
    return KEY_PREFIX + lock.salt;
  }

  function loadSavedKey(lock) {
    try { return localStorage.getItem(savedKeyName(lock)); } catch (e) { return null; }
  }

  function saveKey(lock, rawB64) {
    try { localStorage.setItem(savedKeyName(lock), rawB64); } catch (e) { /* private mode */ }
  }

  function forgetKey(lock) {
    try { localStorage.removeItem(savedKeyName(lock)); } catch (e) { /* private mode */ }
  }

  const api = { ITERATIONS, deriveKey, exportKey, importKey, newLock, lockBook, unlockBook, loadSavedKey, saveKey, forgetKey };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.BookLock = api;
})(typeof self !== "undefined" ? self : this);
