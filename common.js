// Shared code for the Memory Box website.
// The letters come from data.js, which memorybox.py writes from letters.db.

const LETTERS = (window.LETTERS || []).map(l => ({
  code: l.code,
  id: l.code,
  images: l.images || [],
  sender: (l.sender || "").trim() || "Unknown",
  recipient: (l.recipient || "").trim(),
  date: (l.date || "").trim(),
  year: /^\d{4}/.test(l.date || "") ? l.date.slice(0, 4) : "",
  text: l.text || "",
  modelText: l.model_text || ""
})).sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999") || a.code.length - b.code.length || a.code.localeCompare(b.code));
const BY_ID = {};
for (const l of LETTERS) BY_ID[l.code] = l;

const YOUR_NAME = (window.YOUR_NAME || "").trim();
const MODEL_URL = window.MODEL_URL || "http://127.0.0.1:8081";
// The online copy (GitHub Pages) has no model behind it: pages fall back to what code alone can do.
const DEMO = !!window.DEMO;

// ---------------- Words ----------------
const STOP = new Set(`a about above after again against all am an and any are as at be because been before
being below between both but by can could did do does doing down during each few for from further had has
have having he her here hers herself him himself his how i if in into is it its itself just me more most my
myself no nor not now of off on once only or other our ours ourselves out over own same she should so some
such than that the their theirs them themselves then there these they this those through to too under until
up very was we were what when where which while who whom why will with would you your yours yourself
yourselves im ive id ill dont didnt cant wont isnt its thats youre got get also really much one us oh well
let lets illegible dear`.split(/\s+/));

function wordsOf(text) {
  return ((text || "").toLowerCase().replace(/’/g, "'").match(/[a-z']+/g) || [])
    .map(w => w.replace(/^'+|'+$/g, "")).filter(Boolean);
}
function containsPhrase(letter, phrase) {
  return (" " + wordsOf(letter.text).join(" ") + " ").includes(" " + phrase + " ");
}
function esc(s) { return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
function fmtDate(d) {
  let m = (d || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
  m = (d || "").match(/^(\d{4})-(\d{2})$/);
  if (m) return new Date(+m[1], +m[2] - 1, 1).toLocaleDateString(undefined, { year: "numeric", month: "long" });
  return d || "Date unknown";
}
function highlight(text, mark) {
  let h = esc(text);
  if (!mark) return h;
  if (mark.sentence) {
    const s = esc(mark.sentence);
    return h.split(s).join("<mark>" + s + "</mark>");
  }
  if (mark.words && mark.words.length) {
    const ws = new Set(mark.words);
    return h.replace(/[A-Za-z’']+/g, w => ws.has(stem(w.toLowerCase().replace(/’/g, "'"))) ? "<mark>" + w + "</mark>" : w);
  }
  if (!mark.phrase) return h;
  const pattern = mark.phrase.split(" ").map(w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\s\\W]+");
  return h.replace(new RegExp("\\b(" + pattern + ")\\b", "gi"), "<mark>$1</mark>");
}
// Shown next to quotes and in hover cards: never the writer's name (that's only in the letter details).
function citeLabel(l) { return "A letter"; }
function photo(name) { return "photos/" + encodeURIComponent(name); }

// ---------------- Letter viewer (opens from anything clickable) ----------------
const viewer = document.createElement("dialog");
viewer.className = "viewer";
viewer.innerHTML = '<div class="dlg-head"><h2 id="v-title"></h2><button type="button" aria-label="Close">✕</button></div><div class="dlg-body" id="v-body"></div>';
document.body.appendChild(viewer);
viewer.querySelector(".dlg-head button").onclick = () => viewer.close();
viewer.addEventListener("click", e => { if (e.target === viewer) viewer.close(); });

function openLetters(title, letters, mark) {
  document.getElementById("v-title").textContent = title + " (" + letters.length + (letters.length === 1 ? " letter)" : " letters)");
  const body = document.getElementById("v-body");
  body.innerHTML = "";
  for (const l of letters) {
    const card = document.createElement("article");
    card.className = "src";
    card.innerHTML = '<div class="src-meta"><b></b><span></span><span class="code"></span></div>' +
      '<div class="src-body"><div class="src-pages"></div><p class="text"></p></div><a class="db-link"></a>';
    card.querySelector("b").textContent = "From " + l.sender;
    card.querySelectorAll("span")[0].textContent = fmtDate(l.date);
    card.querySelector(".code").textContent = l.images.length + (l.images.length === 1 ? " page" : " pages");
    const pages = card.querySelector(".src-pages");
    l.images.forEach((name, k) => {
      const img = document.createElement("img");
      img.src = photo(name);
      img.alt = "Page " + (k + 1) + " of the letter from " + l.sender + " (click to enlarge)";
      img.loading = "lazy";
      img.onerror = () => img.remove();
      img.onclick = () => img.classList.toggle("big");
      pages.appendChild(img);
    });
    card.querySelector(".text").innerHTML = l.text.trim() ? highlight(l.text, mark) : "<em>Not read yet.</em>";
    const link = card.querySelector(".db-link");
    link.href = "index.html";
    link.textContent = "Open this letter with its photos →";
    link.onclick = () => { try { sessionStorage.setItem("memorybox-open", l.code); } catch (e) {} };
    body.appendChild(card);
  }
  viewer.showModal();
  body.scrollTop = 0;
  const first = body.querySelector("mark");
  if (first) first.scrollIntoView({ block: "center" });
}
function opener(className, title, letters, mark) {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "opens " + (className || "");
  el.onclick = () => openLetters(title, letters, mark);
  return el;
}

// ---------------- The model (Qwen3.5 via llama.cpp) ----------------
async function modelOnline() {
  if (DEMO) return false;
  try { return (await fetch(MODEL_URL + "/health", { cache: "no-store" })).ok; } catch (e) { return false; }
}
async function askModelChat(messages, temperature, maxTokens) {
  let r;
  try {
    r = await fetch(MODEL_URL + "/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // A little randomness plus a repeat penalty keeps a small model from looping or pasting the letters back.
      body: JSON.stringify({ messages, temperature: temperature ?? 0.5, top_p: 0.9, min_p: 0.05,
        repeat_penalty: 1.15, repeat_last_n: 256, frequency_penalty: 0.3, presence_penalty: 0.2, max_tokens: maxTokens || 600 })
    });
  } catch (e) {
    throw new Error("Can’t reach the model. Start Qwen3.5 in Terminal (see START HERE), then try again.");
  }
  if (!r.ok) throw new Error("The model returned an error (" + r.status + "). Try again.");
  const j = await r.json();
  return (j.choices[0].message.content || "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}
function askModel(system, user, temperature, maxTokens) {
  return askModelChat([{ role: "system", content: system }, { role: "user", content: user }], temperature, maxTokens);
}
// Letters as the model sees them. Each has a code it can cite, like [B].
// The model never sees who wrote a letter (the name is swapped out of the sign-off too), so it can't name them.
function redacted(l) {
  let t = l.text.trim();
  if (l.sender && l.sender !== "Unknown") {
    const parts = [l.sender, ...l.sender.split(/\s+(?:and|&)\s+|\s+/)].map(x => x.trim()).filter(x => x.length >= 3 && !STOP.has(x.toLowerCase()));
    for (const name of [...new Set(parts)].sort((a, b) => b.length - a.length))
      t = t.replace(new RegExp("\\b" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "gi"), "the writer");
    t = t.replace(/the writer(?:\s+(?:and|&)\s+the writer)+/gi, "the writer");
  }
  return t;
}
function lettersForPrompt(list) {
  return list.filter(l => l.text.trim()).map(l =>
    "[" + l.code + "]:\n" + redacted(l)).join("\n\n----------\n\n");
}
// The model reads up to ~32K tokens at once; keep the letters well under that.
function pickLetters(list, question) {
  const total = list.reduce((t, l) => t + l.text.length, 0);
  if (total < 70000) return list;
  const q = new Set(wordsOf(question || "").filter(w => w.length > 3 && !STOP.has(w)));
  return list.map(l => [wordsOf(l.text).filter(w => q.has(w)).length, l])
    .sort((a, b) => b[0] - a[0]).slice(0, 25).map(s => s[1]);
}
// Each letter starts with a short tag like [B]. The model quotes exact words and adds the tag; the page finds the
// quote in that letter and turns it into a highlight. Tags are never shown to you.
const MARK_RULES =
  "Each letter starts with a tag in square brackets, like [B]. When you use something from a letter, copy a few of its " +
  "exact words inside double quotes and put the tag right after, like this: your grandma said she was \"so proud of you\" [D]. " +
  "Only quote words that really are in that letter. Never write the word \"letter\" next to a tag.";

// ---------------- Hover cards: which letter a phrase came from, and where ----------------
const pop = document.createElement("div");
pop.className = "pop";
pop.setAttribute("role", "tooltip");
pop.hidden = true;
document.body.appendChild(pop);
window.addEventListener("scroll", () => { pop.hidden = true; }, { passive: true, capture: true });

function sentencesOf(text) { return text.split(/(?<=[.!?])\s+|\n+/).map(s => s.trim()).filter(Boolean); }
function sentenceWith(letter, needle) {
  const n = wordsOf(needle).join(" ");
  if (!n) return null;
  return sentencesOf(letter.text).find(s => (" " + wordsOf(s).join(" ") + " ").includes(" " + n + " ")) || null;
}
function source(letter, needle, kind) {
  if (kind === "quote" && needle) {
    const at = letter.text.toLowerCase().indexOf(needle.toLowerCase());
    if (at >= 0) return { letter, mark: { sentence: letter.text.slice(at, at + needle.length) }, snippet: sentenceWith(letter, needle) || needle };
    // Small differences in spacing or punctuation: match on the words instead.
    const s = sentenceWith(letter, needle);
    if (s) return { letter, mark: { phrase: wordsOf(needle).join(" ") }, snippet: s };
  }
  const s = sentenceWith(letter, needle || "");
  if (s) return { letter, mark: { phrase: wordsOf(needle).join(" ") }, snippet: s };
  return { letter, mark: null, snippet: null };
}
function showPop(el, sources, heading) {
  pop.innerHTML = "";
  const head = document.createElement("p");
  head.className = "pop-head";
  head.textContent = heading || (sources.length === 1 ? "From 1 letter" : "From " + sources.length + " letters");
  pop.appendChild(head);
  for (const s of sources.slice(0, 3)) {
    const item = document.createElement("div");
    item.className = "pop-item";
    if (s.letter.images[0]) {
      const img = document.createElement("img");
      img.src = photo(s.letter.images[0]);
      img.alt = "";
      img.onerror = () => img.remove();
      item.appendChild(img);
    }
    const words = document.createElement("div");
    if (s.snippet) {
      const q = document.createElement("p");
      q.className = "pop-quote";
      q.innerHTML = "“" + (s.mark ? highlight(s.snippet, s.mark) : esc(s.snippet)) + "”";
      words.appendChild(q);
    }
    item.appendChild(words);
    pop.appendChild(item);
  }
  if (sources.length > 3) {
    const more = document.createElement("p");
    more.className = "pop-meta";
    more.textContent = "…and " + (sources.length - 3) + " more";
    pop.appendChild(more);
  }
  const hint = document.createElement("p");
  hint.className = "pop-hint";
  hint.textContent = "Click to read the full letter" + (sources.length > 1 ? "s" : "");
  pop.appendChild(hint);
  pop.hidden = false;
  const r = el.getBoundingClientRect();
  const w = pop.offsetWidth, h = pop.offsetHeight;
  const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
  let top = r.bottom + 8;
  if (top + h > window.innerHeight - 8) top = r.top - h - 8;
  pop.style.left = (left + window.scrollX) + "px";
  pop.style.top = (top + window.scrollY) + "px";
}
function hidePop() { pop.hidden = true; }

function key(text, sources, heading) {
  sources = (sources || []).filter(Boolean);
  if (!sources.length) return document.createTextNode(text);
  const a = document.createElement("a");
  a.href = "#";
  a.setAttribute("role", "button");
  a.className = "key";
  a.textContent = text;
  a.setAttribute("aria-label", text + " — from " + (sources.length === 1 ? "1 letter" : sources.length + " letters"));
  a.addEventListener("mouseenter", () => showPop(a, sources, heading));
  a.addEventListener("focus", () => showPop(a, sources, heading));
  a.addEventListener("mouseleave", hidePop);
  a.addEventListener("blur", hidePop);
  a.addEventListener("click", e => {
    e.preventDefault();
    hidePop();
    const marks = sources.map(s => s.mark).filter(Boolean);
    openLetters("Where “" + text + "” comes from", [...new Set(sources.map(s => s.letter))], marks[0] || null);
  });
  return a;
}

// Model text -> paragraphs with highlights. Understands:
//   "exact words" [B]          a quote (the page checks it really is in letter B, or in any letter if no tag)
//   <<shown words|B: quote>>   the older marking format
//   [B] or [B, E]              a small chip naming the person and year
// Letter codes are never shown.
function renderMarked(text, container, allowed) {
  container.innerHTML = "";
  const pool = allowed || LETTERS;
  const ok = new Set(pool.map(l => l.code));
  const codeOf = s => (s || "").replace(/^letter\s+/i, "").trim().toUpperCase();
  const tags = "((?:\\s*(?:[Ll]etter\\s+)?[A-Z]{1,3}\\s*,?)+)";
  // Tidy common small-model habits: "Letter B" in the text, bold markers, headings.
  text = text.replace(/\*\*/g, "").replace(/^#+\s*/gm, "")
    .replace(/\(\s*(?:[Ll]etters?\s+)([A-Z]{1,3}(?:\s*(?:,|and|&)\s*[A-Z]{1,3})*)\s*\)/g, (m, c) => "[" + c.replace(/\s*(?:and|&)\s*/g, ",") + "]")
    .replace(/\b([Ii]n|[Ff]rom)\s+[Ll]etter\s+([A-Z]{1,3})\b/g, (m, w, c) => ok.has(c) ? w + " one letter" : m)
    .replace(/\b[Ll]etter\s+([A-Z]{1,3})\b/g, (m, c) => ok.has(c) ? "a letter" : m)
    .trim();
  // Drop a title line the model sometimes adds ("Who You Are", "Biography of Rebecca").
  const paras = text.split(/\n\s*\n/);
  if (paras.length > 1 && paras[0].split(/\s+/).length <= 7 && !/[.!?]["”]?$/.test(paras[0].trim())) paras.shift();
  text = paras.join("\n\n");
  const chips = (codes, p) => {
    for (const c of codes) {
      const b = opener("cite", citeLabel(BY_ID[c]), [BY_ID[c]]);
      b.textContent = citeLabel(BY_ID[c]);
      p.append(" ", b);
    }
  };
  const codesIn = str => [...new Set((str || "").split(",").map(codeOf))].filter(c => ok.has(c));
  for (const raw of text.split(/\n\s*\n/)) {
    if (!raw.trim()) continue;
    const p = document.createElement("p");
    const re = new RegExp("<<([^|<>]+)\\|([^<>]+)>>|[“\"]([^”\"\\n]{2,240})[”\"](\\s*\\[" + tags + "\\])?|\\[" + tags + "\\]", "g");
    let last = 0, m;
    while ((m = re.exec(raw))) {
      p.append(raw.slice(last, m.index));
      if (m[1]) {
        const shown = m[1].trim();
        const sources = m[2].split(";").map(part => {
          const mm = part.trim().match(/^(?:letter\s+)?([A-Za-z]{1,3})\s*[:\-–]\s*([\s\S]*)$/i);
          if (!mm || !ok.has(codeOf(mm[1]))) return null;
          const l = BY_ID[codeOf(mm[1])];
          const quote = mm[2].trim().replace(/^["“'‘]+|["”'’]+$/g, "");
          const s = quote ? source(l, quote, "quote") : null;
          return s && s.mark ? s : source(l, shown, "phrase");
        }).filter(s => s && s.mark);
        p.append(key(shown, sources));
      } else if (m[3] !== undefined) {
        const quote = m[3].trim();
        const tagged = codesIn(m[5]);
        const where = tagged.length ? tagged.map(c => BY_ID[c]) : pool;
        let sources = where.map(l => source(l, quote, "quote")).filter(s => s.mark);
        if (!sources.length && tagged.length) sources = pool.map(l => source(l, quote, "quote")).filter(s => s.mark);
        if (sources.length) p.append("“", key(quote, sources), "”");
        else { p.append("“" + quote + "”"); chips(tagged, p); }
      } else {
        chips(codesIn(m[6]), p);
      }
      last = re.lastIndex;
    }
    p.append(raw.slice(last));
    container.appendChild(p);
  }
}


// ================================================================
// Cleaning up what the model writes
// ================================================================
function norm(s) { return wordsOf(s).join(" "); }
function cleanModelText(text) {
  text = (text || "").replace(/\*\*/g, "").replace(/^#+\s*/gm, "").replace(/^\s*(?:[-•]|\d+[.)])\s+/gm, "").trim();
  const paras = text.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  if (paras.length > 1 && paras[0].split(/\s+/).length <= 7 && !/[.!?]["”*]?$/.test(paras[0])) paras.shift();   // a title line
  // Every run of 8 words in the letters, to catch sentences pasted from them.
  const grams = new Set();
  for (const l of LETTERS) { const w = wordsOf(l.text); for (let i = 0; i + 8 <= w.length; i++) grams.add(w.slice(i, i + 8).join(" ")); }
  const pastedFrom = n => { const w = n.split(" "); for (let i = 0; i + 8 <= w.length; i++) if (grams.has(w.slice(i, i + 8).join(" "))) return true; return false; };
  const seen = [];
  const out = [];
  for (const para of paras) {
    const kept = [];
    for (const sent of para.split(/(?<=[.!?]["”*]?)\s+/)) {
      const n = norm(sent);
      if (!n) continue;
      const ws = new Set(n.split(" "));
      const dup = seen.some(o => { let c = 0; for (const w of ws) if (o.has(w)) c++; return c / Math.max(ws.size, 1) > 0.8; });
      const pasted = pastedFrom(n);
      if (dup || pasted) continue;
      seen.push(ws);
      kept.push(sent);
    }
    if (kept.length) out.push(kept.join(" "));
  }
  return out.slice(0, 4).join("\n\n");
}

// ================================================================
// Tracing a phrase back to the letters (it doesn't have to be word for word)
// ================================================================
function stem(w) {
  return w.replace(/'s$/, "").replace(/(?:ingly|edly|ness|ment|ings|ing|ies|ied|ed|ly|es|s)$/, m => m === "ies" || m === "ied" ? "y" : "")
    .replace(/(.)\1$/, "$1");
}
function keyStems(text) {
  return [...new Set(wordsOf(text).filter(w => w.length > 2 && !STOP.has(w.replace(/'/g, ""))).map(stem).filter(w => w.length > 2))];
}
// How rare each word is across the letters, so "portfolio" counts for more than "love".
const DF = {};
for (const l of LETTERS) for (const w of new Set(keyStems(l.text))) DF[w] = (DF[w] || 0) + 1;
const idf = w => Math.log(1 + LETTERS.length / (DF[w] || 0.5));
function overlap(aStems, bText) {
  const b = new Set(keyStems(bText));
  let score = 0; const hit = [];
  for (const w of aStems) if (b.has(w)) { score += idf(w); hit.push(w); }
  return { score, hit };
}
// Best passage in one letter for some words.
function bestPassage(letter, words) {
  const stems = keyStems(words);
  let best = null;
  for (const s of sentencesOf(letter.text)) {
    const o = overlap(stems, s);
    if (o.score > 0 && (!best || o.score > best.score)) best = { snippet: s, score: o.score, hit: o.hit };
  }
  return best;
}
// A source for the hover card: the letter, the passage, and the words to highlight in it.
function tracedSource(letter, words, quote) {
  if (quote) {
    const exact = source(letter, quote, "quote");
    if (exact.mark) return exact;
  }
  const b = bestPassage(letter, words + " " + (quote || ""));
  if (b) return { letter, snippet: b.snippet, mark: { words: b.hit } };
  const first = sentencesOf(letter.text).find(s => wordsOf(s).length >= 5);
  return { letter, snippet: first || null, mark: null };
}
// Letters that best support a phrase, when the model didn't say which.
function supportFor(phrase, letters, context) {
  const stems = keyStems(phrase).length ? keyStems(phrase) : keyStems(context || "");
  const scored = [];
  for (const l of letters) {
    const b = bestPassage(l, stems.join(" "));
    if (b && (b.score >= 2.2 || b.hit.length >= 2)) scored.push({ l, b });
  }
  scored.sort((x, y) => y.b.score - x.b.score);
  return scored.slice(0, 4).map(({ l, b }) => ({ letter: l, snippet: b.snippet, mark: { words: b.hit } }));
}

// ================================================================
// Notes: what each letter says about you, in the model's own words.
// Read once per letter and kept in this browser, so Who am I? and Chat share them.
// ================================================================
const NOTES_CACHE = "memorybox-notes-v3";
function textHash(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
function loadStore(k) { try { return JSON.parse(localStorage.getItem(k) || "{}"); } catch (e) { return {}; } }
function saveStore(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

// One describing word, cleaned up so "Hard-working", "hard working" and "hardworking" count as the same quality.
function normQuality(q) {
  q = (q || "").toLowerCase().replace(/[^a-z\s-]/g, " ").replace(/\s+/g, " ").trim()
    .replace(/^(?:very|really|so|super|incredibly|extremely|truly|deeply|a|an)\s+/, "");
  q = q.replace(/^hard[\s-]?working$/, "hardworking").replace(/^kind[\s-]?hearted$/, "kindhearted").replace(/^open[\s-]minded$/, "open-minded")
    .replace(/^big[\s-]hearted$/, "big-hearted").replace(/^well[\s-]loved$/, "well-loved");
  return q.split(" ").length <= 2 ? q : "";
}

async function notesForLetter(l) {
  const me = YOUR_NAME || "the reader";
  const system =
    "You read one letter written to " + me + ". List 3 to 6 qualities that describe " + me + ", based on the letter. " +
    "Each line has three parts separated by \" | \": one describing word (an adjective), a few of your own words on what in the " +
    "letter shows it, and 1 to 5 words copied from the letter.\n" +
    "Example:\n- creative | sends her drawings to family | the drawing you sent\n- loyal | always there when friends need her | always listening\n" +
    "Describe " + me + ", not the writer. Never use anyone's name or mention dates. Output only the lines.";
  const out = await askModel(system, "The letter:\n\n" + redacted(l), 0.3, 260);
  const notes = [], seen = new Set();
  for (const line of out.split("\n")) {
    const parts = line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").split("|").map(x => x.replace(/\*/g, "").trim());
    if (parts.length < 2) continue;
    const quality = normQuality(parts[0]);
    if (!quality || seen.has(quality) || STOP.has(quality)) continue;
    seen.add(quality);
    const why = parts.length >= 3 ? parts[1] : "";
    const quote = (parts.length >= 3 ? parts[2] : parts[1]).replace(/^["“'‘]+|["”'’.]+$/g, "");
    notes.push({ about: quality, why, quote, code: l.code });
  }
  return notes.slice(0, 6);
}
// All notes, numbered. onProgress(i, total) is called as letters are read.
async function getNotes(onProgress) {
  const read = LETTERS.filter(l => l.text.trim());
  const store = loadStore(NOTES_CACHE);
  const all = [];
  for (let i = 0; i < read.length; i++) {
    const l = read[i];
    const k = l.code + ":" + textHash(l.text);
    if (!store[k]) {
      if (onProgress) onProgress(i, read.length);
      store[k] = await notesForLetter(l);
      saveStore(NOTES_CACHE, store);
    }
    all.push(...store[k]);
  }
  return all.map((n, i) => ({ ...n, n: i + 1 }));
}
function notesReady() {
  const store = loadStore(NOTES_CACHE);
  return LETTERS.filter(l => l.text.trim()).every(l => store[l.code + ":" + textHash(l.text)]);
}
function clearNotes() { try { localStorage.removeItem(NOTES_CACHE); } catch (e) {} }
function notesForPrompt(notes) { return notes.map(n => n.n + ". " + n.about + (n.why ? " — " + n.why : "")).join("\n"); }

// Tally qualities across letters: [{ quality, letters: [...], notes: [...] }], most letters first.
function tallyQualities(notes) {
  const by = {};
  for (const n of notes) {
    const q = by[n.about] = by[n.about] || { quality: n.about, codes: new Set(), notes: [] };
    q.codes.add(n.code);
    q.notes.push(n);
  }
  return Object.values(by).map(q => ({ quality: q.quality, count: q.codes.size, notes: q.notes }))
    .sort((a, b) => b.count - a.count || a.quality.localeCompare(b.quality));
}
// Hover sources for a quality: each letter, with the passage that shows it.
function qualitySources(q) {
  const seen = new Set(), out = [];
  for (const n of q.notes) {
    const l = BY_ID[n.code];
    if (!l || seen.has(l.code)) continue;
    seen.add(l.code);
    out.push(tracedSource(l, n.why + " " + q.quality, n.quote));
  }
  return out;
}

// Rules for marking: the model marks key phrases with *asterisks* and the note numbers after them.
const TRACE_RULES =
  "Mark the most important phrases with asterisks, and right after each one put the numbers of the notes it comes from " +
  "in square brackets, like this: you are *the friend people call when they need to talk* [3, 8].";

// Render model text: *phrase* [3, 8] becomes a highlight traced to the letters behind notes 3 and 8.
// Without numbers, the phrase is matched to the notes (or the letters) by its words.
function renderTraced(text, container, opts) {
  opts = opts || {};
  const notes = opts.notes || [];
  const letters = opts.letters || LETTERS.filter(l => l.text.trim());
  container.innerHTML = "";
  text = cleanModelText(text);
  const byNum = {};
  for (const n of notes) byNum[n.n] = n;
  const fromNotes = (list, phrase) => {
    const out = [], seen = new Set();
    for (const n of list) {
      const l = BY_ID[n.code];
      if (!l || seen.has(l.code) || !letters.includes(l)) continue;
      seen.add(l.code);
      out.push(tracedSource(l, phrase + " " + n.about + " " + (n.why || ""), n.quote));
    }
    return out;
  };
  const trace = (phrase, nums, sentence) => {
    let used = (nums || []).map(x => byNum[x]).filter(Boolean);
    if (!used.length && notes.length) {
      const st = keyStems(phrase + " " + (sentence || ""));
      used = notes.map(n => ({ n, o: overlap(st, n.about + " " + (n.why || "") + " " + n.quote) })).filter(x => x.o.score >= 1.5)
        .sort((a, b) => b.o.score - a.o.score).slice(0, 4).map(x => x.n);
    }
    return used.length ? fromNotes(used, phrase) : supportFor(phrase, letters, sentence);
  };
  for (const para of text.split(/\n\s*\n/)) {
    const p = document.createElement("p");
    const re = /\*([^*\n]{2,160})\*(\s*\[([\d,\s]+)\])?|\s*\[([\d,\s]+)\]|\s*\[[A-Z]{1,3}(?:\s*,\s*[A-Z]{1,3})*\]/g;
    const marked = /\*[^*\n]{2,160}\*/.test(para);
    if (!marked) {
      // No asterisks: trace each sentence as a whole.
      for (const sent of para.split(/(?<=[.!?])\s+/)) {
        const clean = sent.replace(/\s*\[[\dA-Z,\s]+\]/g, "");
        const src = trace(clean, null, clean);
        p.append(src.length ? key(clean, src) : clean, " ");
      }
    } else {
      let last = 0, m;
      while ((m = re.exec(para))) {
        p.append(para.slice(last, m.index));
        if (m[1]) {
          const nums = m[3] ? m[3].split(",").map(x => parseInt(x, 10)) : null;
          const sentence = para.slice(Math.max(0, para.lastIndexOf(".", m.index) + 1), para.indexOf(".", m.index) + 1 || para.length);
          const src = trace(m[1], nums, sentence);
          p.append(src.length ? key(m[1].trim(), src) : m[1]);
        }
        last = re.lastIndex;   // note numbers and letter tags are never shown
      }
      p.append(para.slice(last).replace(/\*/g, ""));
    }
    container.appendChild(p);
  }
}

// ================================================================
// Describing words (shared by Who am I? and What would I do?)

// ================================================================
// Describing words, counted straight from the letters (no model).
// Each entry: the word, then other forms of it that count as the same thing.
// ================================================================
const LEXICON = {
  creative: ["creativity", "creatively"], artistic: [], talented: ["talent", "talents"], gifted: [], compassionate: ["compassion"],
  kind: ["kindness"], kindhearted: ["kind-hearted", "kind hearted"], caring: [], loving: [], thoughtful: ["thoughtfulness"],
  generous: ["generosity"], sweet: ["sweetest"], gentle: [], patient: ["patience"], warm: ["warmth"], selfless: [],
  considerate: [], empathetic: ["empathy"], understanding: [], supportive: [], encouraging: [], nurturing: [], helpful: [],
  funny: ["funniest", "hilarious"], witty: [], goofy: [], silly: [], playful: [], fun: [], clever: [], smart: ["smartest"],
  brilliant: [], intelligent: ["intelligence"], wise: ["wisdom"], curious: ["curiosity"], loyal: ["loyalty"], honest: ["honesty"],
  genuine: [], sincere: [], trustworthy: [], reliable: [], dependable: [], responsible: [], mature: [], humble: [],
  brave: ["bravery", "courage", "courageous"], strong: ["strength", "strongest"], resilient: ["resilience"], fearless: [], bold: [],
  hardworking: ["hard-working", "hard working"], determined: ["determination"], dedicated: ["dedication"], driven: [],
  ambitious: ["ambition"], motivated: [], passionate: ["passion"], independent: ["independence"], confident: ["confidence"],
  adventurous: [], "free-spirited": ["free spirited", "free spirit"], "open-minded": ["open minded"], optimistic: [], positive: ["positivity"],
  cheerful: [], joyful: ["joy"], bright: [], radiant: [], energetic: [], beautiful: ["beauty"], gorgeous: [], stylish: [],
  inspiring: ["inspiration", "inspire", "inspires"], amazing: [], wonderful: [], incredible: [], special: [], unique: [],
  grateful: [], friendly: [], outgoing: [], calm: []
};
// Words that only count in some uses ("kind of", "have fun").
const NOT_THIS = { kind: /\b(?:what|any|some|this|that|the|a|one|every|all|these|those)\s+kind\b|\bkind\s+(?:of|regards)\b/i, fun: /\bhave\s+(?:so\s+much\s+)?fun\b|\bfun\s+(?:time|day|night|trip)\b/i };

function formsOf(word) { return [word, ...(LEXICON[word] || [])]; }
function formPattern(f) { return f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[-\s]+/g, "[-\\s]?"); }
// Every place a word (any of its forms) is said: [{ letter, match, sentence }]
function occurrences(word, letters) {
  const re = new RegExp("\\b(" + formsOf(word).map(formPattern).join("|") + ")\\b", "gi");
  const out = [];
  for (const l of letters) for (const sent of sentencesOf(l.text)) {
    let m;
    re.lastIndex = 0;
    while ((m = re.exec(sent))) {
      if (NOT_THIS[word] && NOT_THIS[word].test(sent.slice(Math.max(0, m.index - 12), m.index + m[0].length + 12))) continue;
      out.push({ letter: l, match: m[0], sentence: sent });
    }
  }
  return out;
}
// Also pick up "you're so ___" / "you are such a ___" words that aren't in the list.
function extraWords(letters) {
  const found = new Set();
  const re = /\byou(?:'re|’re| are| were| look| looked)\s+(?:so|such|very|really|truly|always|the most|incredibly|super)\s+(?:a\s+|an\s+)?([a-z][a-z-]{3,})/gi;
  for (const l of letters) { let m; while ((m = re.exec(l.text))) {
    const w = m[1].toLowerCase();
    if (!STOP.has(w) && !LEXICON[w] && /(?:ive|ful|ous|ent|ant|ing|ic|al|ble|ish|est|y)$/.test(w)) found.add(w);
  } }
  return [...found];
}
function countWords(letters) {
  const words = [...Object.keys(LEXICON), ...extraWords(letters)];
  return words.map(w => {
    const occ = occurrences(w, letters);
    return { word: w, times: occ.length, letters: [...new Set(occ.map(o => o.letter))], occ };
  }).filter(x => x.times > 0).sort((a, b) => b.times - a.times || b.letters.length - a.letters.length || a.word.localeCompare(b.word));
}

// A describing word as a hover: "Said 6 times in 3 letters" and every passage where it's said.
function wordKey(shown, c) {
  const sources = c.letters.map(l => {
    const o = c.occ.find(o => o.letter === l);
    return { letter: l, snippet: o.sentence, mark: { phrase: wordsOf(o.match).join(" ") } };
  });
  const head = "Said " + (c.times === 1 ? "once" : c.times + " times") + (c.letters.length > 1 ? " in " + c.letters.length + " letters" : "");
  const k = key(shown, sources, head);
  k.classList.add("quality");
  if (c.times >= 3) k.classList.add("strong");
  return k;
}
// Turn every describing word (any form) in some text into a hover.
function renderWords(text, container, counts) {
  container.innerHTML = "";
  text = cleanModelText(text).replace(/\*/g, "").replace(/\s*\[[\dA-Z,\s]+\]/g, "");
  const targets = [];
  for (const c of counts) for (const f of formsOf(c.word)) targets.push({ f, c });
  targets.sort((a, b) => b.f.length - a.f.length);
  const re = targets.length ? new RegExp("\\b(" + targets.map(x => formPattern(x.f)).join("|") + ")\\b", "gi") : null;
  for (const para of text.split(/\n\s*\n/)) {
    const p = document.createElement("p");
    let last = 0, m;
    while (re && (m = re.exec(para))) {
      p.append(para.slice(last, m.index));
      const x = targets.find(x => new RegExp("^" + formPattern(x.f) + "$", "i").test(m[1]));
      p.append(x ? wordKey(m[1], x.c) : m[1]);
      last = re.lastIndex;
    }
    p.append(para.slice(last));
    container.appendChild(p);
  }
}
const usedWords = (text, counts) => counts.filter(c => new RegExp("\\b(" + formsOf(c.word).map(formPattern).join("|") + ")\\b", "i").test(text));

// ---------------- The box waits at the left edge: drag it back over to return ----------------
function boxPeek() {
  const peek = document.createElement("a");
  peek.href = "index.html";
  peek.className = "box-peek";
  peek.setAttribute("aria-label", "Back to my memory box (drag it over)");
  peek.title = "Drag the box back over";
  peek.innerHTML = '<span class="box-peek-label">My Memory Box</span><span class="box-peek-grip" aria-hidden="true"></span>';
  document.body.appendChild(peek);
  // Just came from the box: it finishes sliding into place at the edge.
  let slid = false;
  try { slid = !!sessionStorage.getItem("memorybox-slid"); sessionStorage.removeItem("memorybox-slid"); } catch (e) {}
  if (slid) {
    peek.style.transition = "none";
    peek.style.transform = "translateX(" + Math.round(innerWidth * 0.25) + "px)";
    requestAnimationFrame(() => requestAnimationFrame(() => { peek.style.transition = ""; peek.style.transform = ""; }));
  }
  const go = () => {
    try { sessionStorage.setItem("memorybox-pulled", "1"); } catch (e) {}
    peek.classList.add("covering");
    peek.style.transform = "";
    setTimeout(() => { location.href = "index.html"; }, 520);
  };
  let startX = null, dx = 0, moved = false;
  peek.addEventListener("pointerdown", e => {
    if (e.button !== 0) return;
    startX = e.clientX; dx = 0; moved = false;
    peek.setPointerCapture(e.pointerId);
    peek.classList.add("dragging");
  });
  peek.addEventListener("pointermove", e => {
    if (startX === null) return;
    dx = Math.max(0, e.clientX - startX);
    if (dx > 4) moved = true;
    peek.style.transform = "translateX(" + dx + "px)";
  });
  const end = () => {
    if (startX === null) return;
    startX = null;
    peek.classList.remove("dragging");
    if (dx > Math.min(220, innerWidth * 0.18)) go();
    else peek.style.transform = "";
  };
  peek.addEventListener("pointerup", end);
  peek.addEventListener("pointercancel", end);
  peek.addEventListener("click", e => { e.preventDefault(); if (!moved) go(); });
  peek.addEventListener("dragstart", e => e.preventDefault());
}

// ---------------- Little stats in the corner of the letters page ----------------
function letterStats() {
  const ls = LETTERS.filter(l => l.text.trim());
  const count = (re) => {
    const sources = [];
    let times = 0;
    for (const l of ls) {
      const hits = l.text.match(new RegExp(re.source, "gi")) || [];
      if (!hits.length) continue;
      times += hits.length;
      const sent = sentencesOf(l.text).find(s => re.test(s)) || null;
      sources.push({ letter: l, snippet: sent, mark: sent ? { phrase: wordsOf(sent.match(re)[0]).join(" ") } : null });
    }
    return { times, sources };
  };
  const timesText = n => n === 1 ? "once" : n === 2 ? "twice" : n + " times";
  // Things they say to you
  const said = [
    ["I love you", /\b(?:i )?love you\b/i]
  ].map(([label, re]) => ({ label, ...count(re) })).filter(x => x.times);
  // What they call you: the greeting at the top of each letter, plus pet names anywhere
  const writers = new Set(ls.map(l => (l.sender || "").toLowerCase().trim()).filter(Boolean));
  const names = new Set();
  for (const l of ls) {
    const g = (l.text.match(/^\s*(?:my\s+)?(?:dear|dearest|darling|hi|hey|hello|to)?\s*([A-Za-z][A-Za-z' ]{1,20}?)\s*[,!\n]/i) || [])[1];
    if (g && g.split(/\s+/).length <= 2 && !writers.has(g.toLowerCase())) names.add(g.trim().replace(/^(?:my|dear|dearest)\s+/i, ""));
  }
  for (const t of ["sweetheart", "sweetie", "sweet pea", "darling", "honey", "kiddo", "kid", "buddy", "pumpkin", "angel", "bestie",
    "babe", "bub", "love bug", "princess", "superstar", "favorite person", "favorite weirdo"]) names.add(t);
  const called = [...names].map(nm => ({ label: nm, ...count(new RegExp("\\b" + nm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "i")) }))
    .filter(x => x.times && !/^(?:dear|hi|hey|hello|to|my|love)$/i.test(x.label) && x.label.toLowerCase() !== (YOUR_NAME || "").toLowerCase())
    .sort((a, b) => b.times - a.times).slice(0, 5);
  // The describing words they use most
  const words = countWords(ls).slice(0, 5);
  if (!said.length && !called.length && !words.length) return null;

  const box = document.createElement("aside");
  box.className = "stats-cloud";
  box.setAttribute("aria-label", "From your letters");
  for (const s of said) {
    const row = document.createElement("p");
    row.className = "stat";
    row.append(key("“" + s.label + "”", s.sources, "Said " + timesText(s.times) + " in " + (s.sources.length === 1 ? "1 letter" : s.sources.length + " letters")));
    const n = document.createElement("span");
    n.className = "stat-n";
    n.textContent = "said " + timesText(s.times);
    row.append(" ", n);
    box.appendChild(row);
  }
  const group = (title, items, make) => {
    if (!items.length) return;
    const h = document.createElement("p");
    h.className = "stat-head";
    h.textContent = title;
    box.appendChild(h);
    const row = document.createElement("p");
    row.className = "stat called";
    for (const it of items) {
      const item = document.createElement("span");
      item.className = "called-item";
      item.append(make(it));
      const n = document.createElement("span");
      n.className = "stat-x";
      n.textContent = " ×" + it.times;
      item.append(n);
      row.append(item);
    }
    box.appendChild(row);
  };
  group("They say you’re", words, it => wordKey(it.word, it));
  return box;
}

// ---------------- Side column (instead of a top menu) ----------------
(function () {
  const page = document.body.dataset.page;
  const side = document.createElement("nav");
  side.className = "side";
  side.setAttribute("aria-label", "Memory Box");
  const links = [];
  if (page !== "letters") boxPeek();
  else { const st = letterStats(); if (st) document.body.appendChild(st); }
  links.push(["bio.html", "Who am I?", "bio", ""]);
  for (const [href, label, name, cls] of links) {
    const a = document.createElement("a");
    a.href = href;
    a.textContent = label;
    a.className = "side-btn nav-cloud " + cls;
    if (name === page) a.setAttribute("aria-current", "page");
    // From the letters, the box slides off to the left side first.
    if (page === "letters") a.addEventListener("click", e => {
      const frame = document.querySelector(".box-frame");
      if (!frame || e.metaKey || e.ctrlKey) return;
      e.preventDefault();
      try { sessionStorage.setItem("memorybox-slid", "1"); } catch (err) {}
      const r = frame.getBoundingClientRect();
      frame.style.transition = "transform .6s cubic-bezier(.6, 0, .2, 1)";
      frame.style.transform = "translateX(" + (-(r.right - 58)) + "px)";
      setTimeout(() => { location.href = href; }, 560);
    });
    side.appendChild(a);
  }
  const status = document.createElement("span");
  status.className = "model-status";
  status.textContent = "Checking model…";
  if (!DEMO) side.appendChild(status);
  document.body.appendChild(side);
  document.body.classList.add("has-side");
  modelOnline().then(ok => {
    status.textContent = ok ? "● Model connected" : "○ Model not running";
    status.title = ok ? "Qwen3.5 is ready" : "Start Qwen3.5 in Terminal: see START HERE.txt";
    status.classList.toggle("on", ok);
  });
})();


// ---------------- A faint glitter trail behind the cursor ----------------
(function () {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  if (!window.matchMedia("(pointer: fine)").matches) return;          // mouse or trackpad only
  const canvas = document.createElement("canvas");
  canvas.className = "glitter";
  canvas.setAttribute("aria-hidden", "true");
  document.body.appendChild(canvas);
  const ctx = canvas.getContext("2d");
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const size = () => { canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
  size();
  addEventListener("resize", size);
  const COLORS = ["187,160,255", "187,160,255", "216,200,255", "255,232,102", "255,255,255"];
  const bits = [];
  let last = 0, running = false;
  addEventListener("pointermove", e => {
    const now = performance.now();
    if (now - last < 28 || bits.length > 40) return;
    last = now;
    bits.push({ x: e.clientX + (Math.random() - .5) * 6, y: e.clientY + (Math.random() - .5) * 6,
      vx: (Math.random() - .5) * .25, vy: .15 + Math.random() * .35, r: 1 + Math.random() * 1.8,
      c: COLORS[(Math.random() * COLORS.length) | 0], born: now, life: 600 + Math.random() * 500, star: Math.random() < .3 });
    if (!running) { running = true; requestAnimationFrame(draw); }
  }, { passive: true });
  function draw(now) {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (let i = bits.length - 1; i >= 0; i--) {
      const b = bits[i], age = (now - b.born) / b.life;
      if (age >= 1) { bits.splice(i, 1); continue; }
      b.x += b.vx; b.y += b.vy;
      const a = .5 * (1 - age);                       // faint, and fading
      ctx.fillStyle = "rgba(" + b.c + "," + a + ")";
      if (b.star) {                                   // a tiny four-point sparkle
        const r = b.r * 1.8;
        ctx.beginPath();
        ctx.moveTo(b.x, b.y - r); ctx.lineTo(b.x + r * .25, b.y - r * .25); ctx.lineTo(b.x + r, b.y); ctx.lineTo(b.x + r * .25, b.y + r * .25);
        ctx.lineTo(b.x, b.y + r); ctx.lineTo(b.x - r * .25, b.y + r * .25); ctx.lineTo(b.x - r, b.y); ctx.lineTo(b.x - r * .25, b.y - r * .25);
        ctx.closePath(); ctx.fill();
      } else {
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (bits.length) requestAnimationFrame(draw); else { running = false; ctx.clearRect(0, 0, innerWidth, innerHeight); }
  }
})();
