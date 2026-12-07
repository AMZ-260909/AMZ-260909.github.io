// Chapter tool for the one-page book at chunxiao/: paste chapters, compare, lock with the
// readers' password and publish chunxiao/book.json. Text logic lives in paste-core.js,
// the password lock in ../chunxiao/crypto.js.
(function () {
  "use strict";

  const C = window.PasteCore;
  const L = window.BookLock;
  const OWNER = "AMZ-260909";
  const REPO = "AMZ-260909.github.io";
  const BRANCH = "main";
  const BOOK_PATH = "chunxiao/book.json";
  const BOOK_TITLE = "春宵梦永";
  const API = "https://api.github.com";
  const KEY_TOKEN = "chapter-tool:token";
  const KEY_TYPO = "chapter-tool:fix-typography";

  const $ = (id) => document.getElementById(id);

  // ---------- small helpers ----------

  function store(key, value) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch (e) { /* private mode etc. */ }
  }

  function load(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }

  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v === undefined || v === null || v === false) continue;
        if (k === "class") node.className = v;
        else if (k === "text") node.textContent = v;
        else if (k in node && typeof v !== "string") node[k] = v;
        else node.setAttribute(k, v === true ? "" : v);
      }
    }
    for (const child of children.flat()) {
      if (child === null || child === undefined || child === false) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  function say(id, text, kind) {
    const node = $(id);
    node.textContent = text || "";
    node.className = "msg" + (kind ? " " + kind : "");
  }

  function chapterRange(numbers) {
    const list = numbers.slice().sort((a, b) => a - b);
    if (!list.length) return "";
    const contiguous = list.every((n, i) => i === 0 || n === list[i - 1] + 1);
    if (list.length === 1) return "chapter " + list[0];
    if (contiguous) return "chapters " + list[0] + "–" + list[list.length - 1];
    return "chapters " + list.join(", ");
  }

  function sameList(a, b) {
    return a.length === b.length && a.every((x, i) => x === b[i]);
  }

  const plural = (n, word) => n + " " + word + (n === 1 ? "" : "s");

  // ---------- GitHub ----------

  let token = load(KEY_TOKEN) || "";
  const repoPath = "/repos/" + OWNER + "/" + REPO;

  async function gh(path, opts) {
    const o = opts || {};
    const headers = {
      Authorization: "Bearer " + (o.token || token),
      Accept: o.raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
    };
    if (o.body) headers["Content-Type"] = "application/json";
    let res;
    try {
      res = await fetch(API + path, {
        method: o.method || "GET",
        headers,
        body: o.body ? JSON.stringify(o.body) : undefined,
        cache: "no-store",
      });
    } catch (e) {
      const err = new Error("Can’t reach GitHub. Check the internet connection and try again.");
      err.status = 0;
      throw err;
    }
    if (!res.ok) {
      let detail = "";
      try { detail = (await res.json()).message || ""; } catch (e) { /* not json */ }
      const err = new Error(detail || "GitHub returned " + res.status);
      err.status = res.status;
      throw err;
    }
    return o.raw ? res.text() : res.json();
  }

  function friendly(err) {
    if (err.status === 401) return "The key is wrong or has expired. Remove it above and add a new one.";
    if (err.status === 403) return "This key isn’t allowed to change the site. When creating the key, set Contents to Read and write. (" + err.message + ")";
    if (err.status === 404) return "This key can’t see the site’s repository. When creating the key, choose AMZ-260909.github.io under Repository access.";
    return err.message;
  }

  async function headCommit() {
    const ref = await gh(repoPath + "/git/ref/heads/" + BRANCH);
    const commit = await gh(repoPath + "/git/commits/" + ref.object.sha);
    return { commit: ref.object.sha, tree: commit.tree.sha };
  }

  // Returns the file's text, or null when it doesn't exist yet.
  async function readFile(path, ref) {
    const encoded = path.split("/").map(encodeURIComponent).join("/");
    try {
      return await gh(repoPath + "/contents/" + encoded + "?ref=" + ref, { raw: true });
    } catch (err) {
      if (err.status === 404) return null;
      throw err;
    }
  }

  async function moveBranch(sha) {
    try {
      await gh(repoPath + "/git/refs/heads/" + BRANCH, { method: "PATCH", body: { sha, force: false } });
    } catch (err) {
      if (err.status === 422 || err.status === 409) {
        const e = new Error("The site changed after you clicked “Split & compare” (maybe something was pushed from VS Code). Nothing was published. Click “Split & compare” again, then publish.");
        e.status = 422;
        throw e;
      }
      throw err;
    }
  }

  async function commitFiles(base, files, message) {
    const tree = await gh(repoPath + "/git/trees", {
      method: "POST",
      body: {
        base_tree: base.tree,
        tree: files.map((f) => ({ path: f.path, mode: "100644", type: "blob", content: f.content })),
      },
    });
    const commit = await gh(repoPath + "/git/commits", {
      method: "POST",
      body: { message, tree: tree.sha, parents: [base.commit] },
    });
    await moveBranch(commit.sha);
    return { commit: commit.sha, tree: tree.sha };
  }

  // ---------- step 1: the key ----------

  function showKeyState(user) {
    $("keySaved").hidden = !user;
    $("keyForm").hidden = Boolean(user);
    $("keyUser").textContent = user || "";
  }

  async function checkKey(candidate) {
    const me = await gh("/user", { token: candidate });
    await gh(repoPath, { token: candidate });
    return me.login;
  }

  $("keySave").addEventListener("click", async () => {
    const candidate = $("keyInput").value.trim();
    if (!candidate) { say("keyMsg", "Paste the key into the box first.", "bad"); return; }
    say("keyMsg", "Checking the key…");
    try {
      const login = await checkKey(candidate);
      token = candidate;
      store(KEY_TOKEN, token);
      $("keyInput").value = "";
      say("keyMsg", "");
      showKeyState(login);
      loadPublished();
    } catch (err) {
      say("keyMsg", friendly(err), "bad");
    }
  });

  $("keyForget").addEventListener("click", () => {
    token = "";
    store(KEY_TOKEN, null);
    showKeyState(null);
    setPass({ status: "nokey" });
  });

  // ---------- step 2: the readers' password ----------

  // status: nokey | loading | none (nothing published yet) | locked | unlocked | error
  let pw = { status: "nokey" };
  let published = null; // { text, file, book }

  function setPass(next) {
    pw = Object.assign({ changing: false }, next);
    const s = pw.status;
    $("passUnlock").hidden = s !== "locked";
    $("passNew").hidden = !(s === "none" || (s === "unlocked" && pw.changing));
    $("passActions").hidden = s !== "unlocked";
    $("changePassBtn").hidden = pw.changing;
    $("keepPassBtn").hidden = !pw.changing;
    const status = {
      nokey: "Add the GitHub key first.",
      loading: "Checking what’s published…",
      none: "Nothing is published yet, so this first publish sets the password.",
      locked: "",
      unlocked: pw.changing ? "The new password takes effect when you publish." : "Unlocked. Publishing keeps the same password, so readers don’t need to type it again.",
      error: "",
    }[s];
    $("passStatus").textContent = status;
    $("passStatus").hidden = !status;
    $("passNewHint").hidden = s !== "none";
    if (s !== "error") say("passMsg", "");
    if (state) renderPreview();
  }

  async function openFile(text) {
    const file = JSON.parse(text);
    if (!file.locked) return { file, book: file.book, key: null, lock: null };
    const saved = L.loadSavedKey(file.lock);
    if (saved) {
      try {
        const key = await L.importKey(saved);
        return { file, book: await L.unlockBook(file, key), key, lock: file.lock };
      } catch (e) {
        L.forgetKey(file.lock);
      }
    }
    if (pw.key && pw.lock && pw.lock.salt === file.lock.salt) {
      try {
        return { file, book: await L.unlockBook(file, pw.key), key: pw.key, lock: file.lock };
      } catch (e) { /* fall through */ }
    }
    return { file, book: null, key: null, lock: file.lock };
  }

  async function loadPublished() {
    if (!token) { setPass({ status: "nokey" }); return; }
    setPass({ status: "loading" });
    try {
      const base = await headCommit();
      const text = await readFile(BOOK_PATH, base.commit);
      if (text === null) {
        published = null;
        setPass({ status: "none" });
        return;
      }
      const opened = await openFile(text);
      published = { text, file: opened.file, book: opened.book };
      if (!opened.file.locked) setPass({ status: "none" });
      else if (opened.book) setPass({ status: "unlocked", key: opened.key, lock: opened.lock });
      else setPass({ status: "locked", lock: opened.lock });
    } catch (err) {
      setPass({ status: "error" });
      say("passMsg", friendly(err), "bad");
    }
  }

  $("unlockBtn").addEventListener("click", unlock);
  $("unlockInput").addEventListener("keydown", (e) => { if (e.key === "Enter") unlock(); });

  async function unlock() {
    const password = $("unlockInput").value;
    if (!password) { say("passMsg", "Type the password first.", "bad"); return; }
    if (!published || !published.file.locked) return;
    const btn = $("unlockBtn");
    btn.disabled = true;
    say("passMsg", "Unlocking…");
    try {
      const lock = published.file.lock;
      const key = await L.deriveKey(password, lock.salt, lock.iterations);
      published.book = await L.unlockBook(published.file, key);
      L.saveKey(lock, await L.exportKey(key));
      $("unlockInput").value = "";
      setPass({ status: "unlocked", key, lock });
    } catch (e) {
      say("passMsg", "That password didn’t work.", "bad");
    } finally {
      btn.disabled = false;
    }
  }

  $("changePassBtn").addEventListener("click", () => setPass(Object.assign({}, pw, { changing: true })));
  $("keepPassBtn").addEventListener("click", () => {
    $("newPass").value = "";
    $("newPass2").value = "";
    setPass(Object.assign({}, pw, { changing: false }));
  });

  function newPasswordWanted() {
    return pw.status === "none" || (pw.status === "unlocked" && pw.changing);
  }

  function readNewPassword() {
    const a = $("newPass").value;
    const b = $("newPass2").value;
    if (!a) return { error: "Choose the readers’ password in step 2 first." };
    if (a !== b) return { error: "The two passwords in step 2 don’t match." };
    if (Array.from(a).length < 8) return { error: "Use at least 8 characters for the readers’ password." };
    return { password: a };
  }

  // ---------- step 3: paste and compare ----------

  const fixBox = $("fixTypo");
  fixBox.checked = load(KEY_TYPO) !== "off";
  fixBox.addEventListener("change", () => {
    store(KEY_TYPO, fixBox.checked ? "on" : "off");
    if (state) renderPreview();
  });

  $("clearBtn").addEventListener("click", () => {
    $("pasteBox").value = "";
    $("previewPanel").hidden = true;
    state = null;
    say("compareMsg", "");
  });

  let state = null;

  $("compareBtn").addEventListener("click", compare);

  async function compare() {
    $("donePanel").hidden = true;
    if (!token) { say("compareMsg", "Add the GitHub key in step 1 first.", "bad"); return; }
    const split = C.splitNumberedChapters($("pasteBox").value);
    if (!split.chapters.length) {
      say("compareMsg", "No chapter headings found. Include each chapter’s heading line when copying: the chapter number, a space, then the name, on a line of its own.", "bad");
      return;
    }
    const button = $("compareBtn");
    button.disabled = true;
    say("compareMsg", "Reading the current version on the site…");
    try {
      const base = await headCommit();
      const text = await readFile(BOOK_PATH, base.commit);
      if (text === null) {
        published = null;
        if (pw.status !== "none") setPass({ status: "none" });
      } else if (!published || published.text !== text) {
        const opened = await openFile(text);
        published = { text, file: opened.file, book: opened.book };
        if (!opened.book) {
          setPass({ status: "locked", lock: opened.lock });
          say("compareMsg", "Unlock with the readers’ password in step 2 first.", "bad");
          return;
        }
        if (pw.status !== "unlocked") setPass({ status: "unlocked", key: opened.key, lock: opened.lock });
      }
      if (pw.status === "locked") {
        say("compareMsg", "Unlock with the readers’ password in step 2 first.", "bad");
        return;
      }

      const warnings = [];
      const leading = split.leading.trim();
      if (leading && leading !== BOOK_TITLE) {
        warnings.push("There’s text before the first chapter heading, and it was left out: “" + leading.slice(0, 40) + (leading.length > 40 ? "…" : "") + "”");
      }
      const oldChapters = new Map();
      for (const ch of (published && published.book && published.book.chapters) || []) oldChapters.set(ch.n, ch);
      const seen = new Set();
      const items = [];
      for (const ch of split.chapters) {
        if (seen.has(ch.number)) { warnings.push("Chapter " + ch.number + " was pasted twice; only the first copy is used."); continue; }
        seen.add(ch.number);
        const old = oldChapters.get(ch.number) || null;
        items.push({ number: ch.number, title: ch.title || (old ? old.title : ""), lines: ch.lines, old });
      }
      const missing = Array.from(oldChapters.keys()).filter((n) => !seen.has(n)).sort((a, b) => a - b);
      const all = new Set([...oldChapters.keys(), ...seen]);
      const max = Math.max(...all);
      const gaps = [];
      for (let n = 1; n <= max; n++) if (!all.has(n)) gaps.push(n);
      if (gaps.length) warnings.push("After publishing, the book would have no " + chapterRange(gaps) + ". Check the heading lines if that’s not intended.");

      state = { base, items, missing, warnings };
      $("removeMissing").checked = false;
      say("compareMsg", "");
      renderPreview();
      $("previewPanel").hidden = false;
      $("previewPanel").scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (err) {
      say("compareMsg", friendly(err), "bad");
    } finally {
      button.disabled = false;
    }
  }

  // ---------- step 4: preview ----------

  function compute(item) {
    const paragraphs = C.toParagraphs(item.lines, { fixTypography: fixBox.checked });
    const isNew = !item.old;
    const oldParas = isNew ? [] : item.old.paragraphs;
    const blocks = isNew ? [] : C.changeBlocks(oldParas, paragraphs);
    const textChanged = !sameList(oldParas, paragraphs);
    const titleChanged = !isNew && item.old.title !== item.title;
    const empty = paragraphs.length === 0;
    return { paragraphs, isNew, blocks, textChanged, titleChanged, empty, changed: !empty && (isNew || textChanged || titleChanged) };
  }

  function badgeFor(r) {
    if (r.empty) return el("span", { class: "badge skip", text: "no text · skipped" });
    if (!r.changed) return el("span", { class: "badge same", text: "no change" });
    if (r.isNew) return el("span", { class: "badge new", text: "new" });
    const parts = [];
    if (r.textChanged) parts.push(r.blocks.length + (r.blocks.length === 1 ? " text edit" : " text edits"));
    if (r.titleChanged) parts.push("title changed");
    return el("span", { class: "badge changed", text: parts.join(" · ") });
  }

  function renderPreview() {
    if (!state) return;
    $("warnings").replaceChildren(...state.warnings.map((w) => el("li", { text: w })));
    const box = $("chapters");
    box.replaceChildren();
    const results = new Map();
    let changedCount = 0;
    for (const item of state.items) {
      const r = compute(item);
      results.set(item, r);
      if (r.changed) changedCount++;
    }
    const openByDefault = changedCount <= 3;
    for (const item of state.items) {
      const r = results.get(item);
      const card = el("details", { class: "chapter-card", open: r.changed && openByDefault });
      card.append(el("summary", null, el("span", { class: "ch-name", text: item.number + " " + item.title }), badgeFor(r)));
      if (!r.empty) card.append(renderCard(item, r));
      box.append(card);
    }

    const removing = $("removeMissing").checked;
    for (const n of state.missing) {
      const old = (published.book.chapters || []).find((c) => c.n === n);
      box.append(el("details", { class: "chapter-card" },
        el("summary", null,
          el("span", { class: "ch-name", text: n + " " + (old ? old.title : "") }),
          el("span", { class: removing ? "badge skip" : "badge same", text: removing ? "will be removed" : "not pasted · kept" }))));
    }
    $("removeRow").hidden = state.missing.length === 0;
    $("removeText").textContent = "Also remove what isn’t in this paste: " + chapterRange(state.missing);

    const same = state.items.filter((i) => !results.get(i).changed).length;
    const bits = ["Found " + plural(state.items.length, "chapter")];
    if (changedCount) bits.push(changedCount + " to update");
    if (same) bits.push(same + " unchanged");
    if (state.missing.length) bits.push(state.missing.length + (removing ? " to remove" : " not pasted (kept)"));
    if (newPasswordWanted() && pw.status === "unlocked") bits.push("new password");
    $("summary").textContent = bits.join(" · ");

    state.results = results;
    updatePublishButton();
  }

  function renderCard(item, r) {
    const body = el("div", { class: "card-body" });
    if (r.titleChanged) body.append(el("p", { class: "note", text: "Title: “" + item.old.title + "” on the site becomes “" + item.title + "”." }));
    const unsafe = r.paragraphs.some((p) => p.length > 20000) ? "One paragraph is unusually long. Check that the paragraphs were copied with their line breaks." : "";
    if (unsafe) body.append(el("p", { class: "note warn", text: unsafe }));

    const diffBtn = el("button", { type: "button", class: "tab", text: "Changes" });
    const fullBtn = el("button", { type: "button", class: "tab", text: "Full text" });
    const pane = el("div", { class: "pane" });
    const show = (which) => {
      diffBtn.classList.toggle("on", which === "diff");
      fullBtn.classList.toggle("on", which === "full");
      pane.replaceChildren(which === "diff" ? renderDiff(item, r) : renderFull(r.paragraphs));
    };
    diffBtn.addEventListener("click", () => show("diff"));
    fullBtn.addEventListener("click", () => show("full"));
    body.append(el("div", { class: "tabs" }, diffBtn, fullBtn), pane);
    show(r.isNew ? "full" : "diff");
    return body;
  }

  function renderDiff(item, r) {
    const wrap = el("div", { class: "diff" });
    if (r.isNew) { wrap.append(el("p", { class: "note", text: "This chapter isn’t on the site yet, so all of it is new." })); return wrap; }
    if (!r.textChanged) { wrap.append(el("p", { class: "note", text: "The text is identical to the site." })); return wrap; }
    for (const block of r.blocks) {
      const group = el("div", { class: "diff-block" });
      group.append(el("p", { class: "context", text: block.before ? "…" + Array.from(block.before).slice(-24).join("") : "(start of chapter)" }));
      if (block.removed.length === 1 && block.added.length === 1) {
        const p = el("p", { class: "para" });
        for (const run of C.diffChars(block.removed[0], block.added[0])) {
          if (run.op === "=") p.append(run.value);
          else p.append(el(run.op === "-" ? "del" : "ins", { text: run.value }));
        }
        group.append(p);
      } else {
        for (const text of block.removed) group.append(el("p", { class: "para" }, el("del", { text })));
        for (const text of block.added) group.append(el("p", { class: "para" }, el("ins", { text })));
      }
      wrap.append(group);
    }
    return wrap;
  }

  function renderFull(paragraphs) {
    return el("article", { class: "reader preview-reader" }, paragraphs.map((p) => el("p", { text: p })));
  }

  // ---------- publish ----------

  const publishBtn = $("publishBtn");
  let armed = null;

  function plan() {
    const removing = $("removeMissing").checked;
    const chapters = new Map();
    for (const ch of (published && published.book && published.book.chapters) || []) chapters.set(ch.n, ch);
    const updated = [];
    for (const item of state.items) {
      const r = state.results.get(item);
      if (!r.changed) continue;
      updated.push(item.number);
      chapters.set(item.number, { n: item.number, title: item.title, paragraphs: r.paragraphs });
    }
    const removed = removing ? state.missing.slice() : [];
    removed.forEach((n) => chapters.delete(n));
    const passwordChange = newPasswordWanted() && pw.status === "unlocked";
    const book = { title: BOOK_TITLE, chapters: Array.from(chapters.values()).sort((a, b) => a.n - b.n) };
    return { book, updated, removed, passwordChange, first: !published };
  }

  function updatePublishButton() {
    disarm();
    const p = plan();
    const n = p.updated.length;
    const anything = n || p.removed.length || p.passwordChange;
    publishBtn.disabled = !anything || !p.book.chapters.length;
    if (n) publishBtn.textContent = "Publish " + plural(n, "chapter");
    else if (p.removed.length) publishBtn.textContent = "Remove " + plural(p.removed.length, "chapter");
    else if (p.passwordChange) publishBtn.textContent = "Publish with the new password";
    else publishBtn.textContent = "Nothing to publish";
  }

  function disarm() {
    if (armed) { clearTimeout(armed); armed = null; }
    publishBtn.classList.remove("armed");
  }

  $("removeMissing").addEventListener("change", () => { if (state) renderPreview(); });
  $("newPass").addEventListener("input", () => { if (state) updatePublishButton(); });

  publishBtn.addEventListener("click", async () => {
    if (!state) return;
    const p = plan();
    let newPass = null;
    if (newPasswordWanted()) {
      const got = readNewPassword();
      if (got.error) { say("publishMsg", got.error, "bad"); return; }
      newPass = got.password;
    } else if (pw.status !== "unlocked") {
      say("publishMsg", "Unlock with the readers’ password in step 2 first.", "bad");
      return;
    }
    if (!armed) {
      publishBtn.textContent = "Sure? Click again to publish";
      publishBtn.classList.add("armed");
      armed = setTimeout(updatePublishButton, 6000);
      return;
    }
    disarm();
    publishBtn.disabled = true;
    say("publishMsg", "Locking and publishing…");
    try {
      let lock = pw.lock;
      let key = pw.key;
      if (newPass !== null) {
        lock = L.newLock();
        key = await L.deriveKey(newPass, lock.salt, lock.iterations);
      }
      const file = await L.lockBook(p.book, key, lock);
      const content = JSON.stringify(file) + "\n";
      const parts = [];
      if (p.updated.length) parts.push((p.first ? "Publish" : "Update") + " chunxiao " + chapterRange(p.updated));
      if (p.removed.length) parts.push((parts.length ? "remove " : "Remove chunxiao ") + chapterRange(p.removed));
      if (p.passwordChange) parts.push(parts.length ? "change reader password" : "Change chunxiao reader password");
      const message = parts.join("; ") + " (chapter tool)";
      const done = await commitFiles(state.base, [{ path: BOOK_PATH, content }], message);
      L.saveKey(lock, await L.exportKey(key));
      lastPublish = { commit: done.commit, parentTree: state.base.tree, message };
      published = { text: content, file, book: p.book };
      $("newPass").value = "";
      $("newPass2").value = "";
      setPass({ status: "unlocked", key, lock });
      say("publishMsg", "");
      $("donePassNote").hidden = !p.passwordChange;
      $("doneCommit").href = "https://github.com/" + OWNER + "/" + REPO + "/commit/" + done.commit;
      $("undoBtn").hidden = false;
      $("undoBtn").disabled = false;
      $("undoBtn").textContent = "Undo this publish";
      say("undoMsg", "");
      $("previewPanel").hidden = true;
      state = null;
      $("donePanel").hidden = false;
      $("donePanel").scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (err) {
      say("publishMsg", friendly(err), "bad");
      publishBtn.disabled = false;
      updatePublishButton();
    }
  });

  // ---------- undo ----------

  let lastPublish = null;
  let undoArmed = null;

  $("undoBtn").addEventListener("click", async () => {
    const btn = $("undoBtn");
    if (!lastPublish) return;
    if (!undoArmed) {
      btn.textContent = "Sure? Click again to undo";
      btn.classList.add("armed");
      undoArmed = setTimeout(() => {
        undoArmed = null;
        btn.textContent = "Undo this publish";
        btn.classList.remove("armed");
      }, 6000);
      return;
    }
    clearTimeout(undoArmed);
    undoArmed = null;
    btn.classList.remove("armed");
    btn.disabled = true;
    say("undoMsg", "Undoing…");
    try {
      const ref = await gh(repoPath + "/git/ref/heads/" + BRANCH);
      if (ref.object.sha !== lastPublish.commit) {
        throw new Error("The site has changed again since this publish, so it can’t be undone with one click anymore. Nothing was changed.");
      }
      const commit = await gh(repoPath + "/git/commits", {
        method: "POST",
        body: { message: "Undo: " + lastPublish.message, tree: lastPublish.parentTree, parents: [lastPublish.commit] },
      });
      await moveBranch(commit.sha);
      lastPublish = null;
      btn.hidden = true;
      say("undoMsg", "Undone. The site will be back to how it was in a minute or two.", "good");
      published = null;
      loadPublished();
    } catch (err) {
      btn.disabled = false;
      btn.textContent = "Undo this publish";
      say("undoMsg", friendly(err), "bad");
    }
  });

  // ---------- start ----------

  if (token) {
    showKeyState("(checking…)");
    checkKey(token).then((login) => { showKeyState(login); loadPublished(); }, (err) => {
      if (err.status === 401 || err.status === 404) {
        token = "";
        store(KEY_TOKEN, null);
        showKeyState(null);
        say("keyMsg", friendly(err), "bad");
      } else {
        showKeyState("saved key");
        loadPublished();
      }
    });
  } else {
    showKeyState(null);
    setPass({ status: "nokey" });
  }
})();
