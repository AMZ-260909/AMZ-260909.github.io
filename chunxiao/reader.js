// One-page reader for book.json: password gate, chapter list on the left, reading position.
(function () {
  "use strict";

  const L = window.BookLock;
  const POS_KEY = "chunxiao:position";
  const $ = (id) => document.getElementById(id);

  const gate = $("gate");
  const gateForm = $("gateForm");
  const gateMsg = $("gateMsg");
  const pass = $("gatePass");
  const remember = $("gateRemember");
  const book = $("book");
  const reader = $("reader");
  const tocList = $("tocList");
  const toc = $("toc");
  const toggle = $("tocToggle");
  const backdrop = $("tocBackdrop");

  let file = null;

  function say(text, bad) {
    gateMsg.textContent = text || "";
    gateMsg.classList.toggle("bad", Boolean(bad));
  }

  async function start() {
    say("Loading…");
    let res;
    try {
      res = await fetch("book.json", { cache: "no-cache" });
    } catch (e) {
      say("Couldn’t load the story. Check the internet connection and refresh.", true);
      return;
    }
    if (res.status === 404) {
      say("Nothing has been published here yet.");
      return;
    }
    if (!res.ok) {
      say("Couldn’t load the story (error " + res.status + "). Refresh to try again.", true);
      return;
    }
    file = await res.json();
    if (!file.locked) {
      say("");
      gateForm.hidden = false;
      pass.closest("label").hidden = true;
      remember.closest("label").hidden = true;
      gateForm.dataset.open = "1";
      return;
    }
    const saved = L.loadSavedKey(file.lock);
    if (saved) {
      try {
        const key = await L.importKey(saved);
        show(await L.unlockBook(file, key));
        return;
      } catch (e) {
        L.forgetKey(file.lock); // password was changed since
      }
    }
    say("");
    gateForm.hidden = false;
    pass.focus();
  }

  gateForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (gateForm.dataset.open) { show(file.book); return; }
    const password = pass.value;
    if (!password) { say("Enter the password first.", true); return; }
    const button = gateForm.querySelector("button");
    button.disabled = true;
    say("Unlocking…");
    try {
      const key = await L.deriveKey(password, file.lock.salt, file.lock.iterations);
      const opened = await L.unlockBook(file, key);
      if (remember.checked) L.saveKey(file.lock, await L.exportKey(key));
      pass.value = "";
      show(opened);
    } catch (err) {
      say("That password didn’t work.", true);
      pass.select();
    } finally {
      button.disabled = false;
    }
  });

  $("lockBtn").addEventListener("click", () => {
    if (file && file.lock) L.forgetKey(file.lock);
    try { localStorage.removeItem(POS_KEY); } catch (e) { /* ignore */ }
    location.replace(location.pathname);
  });

  // ---------- the book ----------

  let headings = [];
  let links = [];
  let paragraphs = [];

  function show(data) {
    const chapters = (data && data.chapters) || [];
    const frag = document.createDocumentFragment();
    const list = document.createDocumentFragment();
    chapters.forEach((ch) => {
      const id = "ch-" + ch.n;
      const h = document.createElement("h2");
      h.className = "book-chapter";
      h.id = id;
      const num = document.createElement("span");
      num.className = "ch-num";
      num.textContent = String(ch.n);
      h.append(num, " " + ch.title);
      frag.append(h);
      for (const text of ch.paragraphs) {
        const p = document.createElement("p");
        p.textContent = text;
        frag.append(p);
      }
      const a = document.createElement("a");
      a.href = "#" + id;
      const n = document.createElement("span");
      n.className = "toc-num";
      n.textContent = String(ch.n);
      const t = document.createElement("span");
      t.className = "toc-name";
      t.textContent = ch.title;
      a.append(n, t);
      a.addEventListener("click", () => closeToc());
      list.append(a);
    });
    reader.replaceChildren(frag);
    tocList.replaceChildren(list);
    headings = Array.from(reader.querySelectorAll("h2.book-chapter"));
    links = Array.from(tocList.querySelectorAll("a"));
    paragraphs = Array.from(reader.querySelectorAll("p"));

    gate.hidden = true;
    book.hidden = false;
    document.body.classList.add("is-open");

    if (!document.querySelector("script[data-chapter-feedback]")) {
      const s = document.createElement("script");
      s.dataset.chapterFeedback = "";
      s.src = "../feedback.js";
      document.head.appendChild(s);
    }

    restorePosition();
    markCurrent();
  }

  function restorePosition() {
    const target = location.hash && document.getElementById(location.hash.slice(1));
    if (target) {
      target.scrollIntoView({ block: "start" });
      return;
    }
    let saved = null;
    try { saved = Number(localStorage.getItem(POS_KEY)); } catch (e) { /* ignore */ }
    if (saved && paragraphs[saved]) {
      paragraphs[saved].scrollIntoView({ block: "start" });
      window.scrollBy(0, -80);
    }
  }

  // ---------- current chapter + reading position ----------

  let ticking = false;
  let saveTimer = null;

  function markCurrent() {
    ticking = false;
    if (!headings.length) return;
    const line = 120;
    let current = 0;
    for (let i = 0; i < headings.length; i++) {
      if (headings[i].getBoundingClientRect().top <= line) current = i;
      else break;
    }
    links.forEach((a, i) => {
      const on = i === current;
      a.classList.toggle("is-current", on);
      if (on) a.setAttribute("aria-current", "location");
      else a.removeAttribute("aria-current");
    });
    const a = links[current];
    if (a && !toc.classList.contains("open")) {
      const top = a.offsetTop - toc.clientHeight / 3;
      if (a.offsetTop < toc.scrollTop || a.offsetTop > toc.scrollTop + toc.clientHeight - 40) toc.scrollTop = top;
    }
  }

  function savePosition() {
    let first = 0;
    let lo = 0;
    let hi = paragraphs.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (paragraphs[mid].getBoundingClientRect().bottom > 80) { first = mid; hi = mid - 1; }
      else lo = mid + 1;
    }
    try { localStorage.setItem(POS_KEY, String(first)); } catch (e) { /* ignore */ }
  }

  window.addEventListener("scroll", () => {
    if (book.hidden) return;
    if (!ticking) { ticking = true; requestAnimationFrame(markCurrent); }
    clearTimeout(saveTimer);
    saveTimer = setTimeout(savePosition, 400);
  }, { passive: true });

  // ---------- chapter list on phones ----------

  function openToc() {
    toc.classList.add("open");
    backdrop.hidden = false;
    toggle.setAttribute("aria-expanded", "true");
    const current = tocList.querySelector(".is-current");
    if (current) current.focus({ preventScroll: true });
  }

  function closeToc() {
    if (!toc.classList.contains("open")) return;
    toc.classList.remove("open");
    backdrop.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
  }

  toggle.addEventListener("click", () => (toc.classList.contains("open") ? closeToc() : openToc()));
  backdrop.addEventListener("click", closeToc);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeToc(); });

  // ---------- heart at the end ----------

  const like = $("likeBtn");
  let likeTimer;
  like.addEventListener("click", () => {
    clearTimeout(likeTimer);
    like.classList.remove("is-celebrating");
    void like.offsetWidth;
    like.classList.add("is-celebrating");
    $("likeStatus").textContent = "Thanks for the love";
    likeTimer = setTimeout(() => like.classList.remove("is-celebrating"), 650);
  });

  start();
})();
