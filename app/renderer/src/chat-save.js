// A chat kept on the server message by message (Canvas, 2026-12-22; the chat save contract).
//
// Each message has an id from its first save that never changes. A write sends only what is new or changed since the server
// last said it holds it (`put`), and the server merges by id; the whole chat is never sent again. One outbox per chat (a file's,
// or a design system's), kept apart from the chats the page shows: a chat is still tried after its tab is closed, until it is
// saved or Baker quits. A write that fails is tried again at the next change, when the window comes back, and on a slow timer.
// The designer hears of it once the first automatic retry has failed too (ux, canvas-chat-save-words.md), once per chat until
// a save succeeds; nothing is said while the server-stopped dialog shows, and nothing after a later success.
//
// Requests can overtake each other (one in flight per chat, but a keepalive at the page's end beside it): each write names this
// window (`window`, random for each page, never a person: D7) and each copy carries `v`, which only goes up in this window; the
// server takes a copy only if its v is above the last it took from this window. Across windows the last to arrive wins (accepted).
//
// A file's chat carries its file's mark (be-stale's fileMark, 2026-12-22): which file is at the address, so messages meant for a
// file that was deleted never land in another made later at the same address. It is taken once, from the chat's first read, or
// from the first write's answer if that read failed; never from a reread, which would read the new file's mark and defeat the
// check. A file moved, renamed or restored in Baker keeps it (the outbox follows the file). A design system's chat has none (an
// update replaces its folder). A write whose mark isn't the file's is refused (404, “replaced”): nothing was written, the chat
// stops at once with no second try, and it is said once.

export const BATCH = 60 * 1024; // a request's body at most, unless one message alone is bigger: it then goes by itself
// The browser lets about 64 KB go with keepalive, in flight together; Baker's log (postLog) uses it too, so the chats take 56.
export const KEEPALIVE = 56 * 1024;
export const WAITS = [2000, 10000, 60000]; // the slow timer between tries after a failure, the last repeated
const FILE_MARK = /^[a-f0-9]{16}$/; // the server's grammar (dev-server.mjs, FILE_MARK): anything else is never sent
const GONE_WAIT = 1000; // after a first “gone”, before the address is tried again (a move answered late)
const TELL_TOGETHER = 1000; // chats that fail within this of each other are told in one toast ("The chats in {n} files…")
const bytes = (s) => new TextEncoder().encode(s).length;
const bodyOf = (base, place, put, mark) => ({ ...base, place, put, window: WINDOW, ...(mark ? { mark } : {}) });
let made = 0;
const rand = (n) => { let out = ""; while (out.length < n) out += Math.random().toString(36).slice(2); return out.slice(0, n); };
/** A message's id: made once, in this page, never reused; a letter, then 15 letters or figures (the server's grammar: a letter,
 *  then 9 to 23). The server gives older messages theirs by their place (o0, o1, …). */
export const newId = () => `m${Date.now().toString(36).padStart(9, "0").slice(-9)}${(made++ % 1296).toString(36).padStart(2, "0")}${rand(4)}`;
/** This page's name for its writes: random, made once per page. */
export const WINDOW = rand(16);

/** Where a message from another window goes in a chat: after the last one whose `at` isn't later, as the server places it (a
 *  tie keeps the arrival order; one without a time is never passed over, and one without a time goes last). Returns the list. */
export function mergeIn(list, incoming) {
  const have = new Set(list.map((m) => m.id).filter(Boolean));
  for (const m of incoming) {
    if (!m?.id || have.has(m.id)) continue;
    have.add(m.id);
    let i = list.length;
    if (typeof m.at === "string") while (i > 0 && typeof list[i - 1].at === "string" && list[i - 1].at > m.at) i--;
    list.splice(i, 0, m);
  }
  return list;
}

/** deps:
 *  - send(url, body, keepalive) → a Response (throws when the server can't be reached, or, with keepalive, can't be asked);
 *  - place() → the files folder this page started on (a promise of a string, or null when it couldn't be read: read again then);
 *  - ready() → the page can send with keepalive now (its token is known);
 *  - quiet() → true while the server-stopped dialog shows: a failure then is not counted and nothing is said;
 *  - waiting(key) → true while the chat's own file has screens whose save was refused: the screens' message is told first;
 *  - reasonOf(res) → the server's reason in the designer's words, or "" (a promise);
 *  - final(res) → true when trying again can't help (a write the server can't read, or too large);
 *  - gone(res) → true when the chat's file or design system went away: stop trying;
 *  - goneWhy(system) → why, in the designer's words, said once when messages were still waiting;
 *  - forgot(res) → true when the page's token is out of date: read it again and try again, nothing counted;
 *  - tell(list) → say it: list of { key, title, system, reason, final };
 *  - saved(key) → a chat it told of is saved after all;
 *  - log(title, detail) → one line in Baker's log. */
export function makeChatSaver(deps) {
  const boxes = new Map(); // key → its outbox
  const telling = new Map(); // key → what waits to be told together
  let clock = 0, tellTimer = 0, inFlightKeepalive = 0, placeKnown = null;
  Promise.resolve(deps.place()).then((p) => { placeKnown = p ?? null; }, () => {}); // read when the page starts: the keepalive can't wait for it
  const stamp = () => ++clock; // goes up in this window (a new page is a new window: it starts again at 1)
  const boxOf = (key) => {
    if (!boxes.has(key)) boxes.set(key, { key, url: "", base: {}, title: "", system: false, reread: null, want: new Map(), sent: new Map(), gone: new Set(),
      rev: undefined, busy: null, fails: 0, told: false, dead: false, timer: 0, logged: false, lastReason: "", forgot: false, baseSent: undefined, baseWant: false, goneAt: "", mark: undefined, stopped: "" });
    return boxes.get(key);
  };
  const textOf = (data) => JSON.stringify(data);
  const pending = (b) => b.want.size > 0 || b.baseWant;
  const live = (b) => boxes.get(b.key) === b; // not dropped meanwhile (the Trash)

  /** What the server holds of a chat, as read (GET): its messages (each in the form `item` gives), its rev, for a design
   *  system the rest it keeps (`base`, with its open question), and for a file its mark, given only by the chat's first read
   *  (a reread passes none: took). */
  function loaded(key, items, rev, base, mark) {
    const b = boxOf(key);
    if (b.mark === undefined && typeof mark === "string" && FILE_MARK.test(mark)) b.mark = mark;
    for (const data of items) if (data?.id) { const t = textOf(data); b.sent.set(data.id, t); if (b.want.get(data.id)?.text === t) b.want.delete(data.id); }
    b.rev = rev;
    if (base) { b.baseSent = textOf(base); if (textOf(b.base) === b.baseSent) b.baseWant = false; }
  }
  /** Another window wrote: the chat as the server holds it now (`messages`, its `rev`) joins `list`, the chat this page shows.
   *  A message this page doesn't hold goes in where the server put it, and counts as saved. One it holds keeps this page's copy,
   *  and what the server last took from this page stays its record, so nothing is put back unless it changes here: another
   *  window's newer copy of it shows after a reload (taking it in on screen would replace a live message's parts). Returns
   *  whether the list grew. */
  function took(key, list, messages, rev, itemOf, base) {
    const held = new Set(list.map((m) => m.id).filter(Boolean)), had = list.length;
    mergeIn(list, messages);
    loaded(key, messages.filter((m) => m?.id && !held.has(m.id)).map(itemOf), rev, base);
    return list.length !== had;
  }
  /** The chat as it is now: each message not held, in its saved form with its id. What differs from what the server holds
   *  waits in the outbox; `cfg` is where it goes ({ url, base, title, system, reread }). A design system's `base` carries its
   *  open question, which is written when it alone changed. Sends nothing by itself. */
  function want(key, cfg, items) {
    const b = boxOf(key);
    Object.assign(b, { url: cfg.url, base: cfg.base || {}, title: cfg.title || b.title, system: !!cfg.system, reread: cfg.reread || b.reread });
    if (b.system && "open" in b.base) b.baseWant = textOf(b.base) !== b.baseSent;
    for (const data of items) {
      if (!data?.id || b.gone.has(data.id)) continue;
      const text = textOf(data);
      if (b.sent.get(data.id) === text) b.want.delete(data.id); // back as the server holds it
      else if (b.want.get(data.id)?.text !== text) b.want.set(data.id, { data, text });
    }
    // No message is ever taken out of a chat today, so none is deleted on the server. A feature that removes one would add a
    // `drop: [ids]` here and in the contract.
    return pending(b);
  }
  /** The batches of what waits, in the chat's order: at most `cap` bytes of body each; a message bigger than that goes alone. */
  function batchesOf(b, place, cap = BATCH) {
    const out = [], empty = bytes(textOf(bodyOf(b.base, place, [], b.mark)));
    let put = [], texts = [], size = empty;
    for (const [id, w] of b.want) {
      const n = bytes(w.text) + 30; // its v and a comma
      if (put.length && size + n > cap) { out.push({ put, texts, size }); put = []; texts = []; size = empty; }
      put.push({ ...w.data, v: stamp() }); texts.push([id, w.text]); size += n;
    }
    if (put.length || b.baseWant) out.push({ put, texts, size });
    return out;
  }
  /** Writes what waits, batch after batch, one request at a time for this chat. Resolves when it is all saved, or at the
   *  first failure (which sets the retry). */
  function go(key) {
    const b = boxes.get(key);
    if (!b || b.dead || !b.url || !pending(b)) return Promise.resolve();
    if (b.busy) return b.busy; // its loop takes what was added meanwhile
    clearTimeout(b.timer); b.timer = 0;
    b.busy = (async () => {
      await null; // so its end clears b.busy after it is set, even when nothing is left to do
      try { while (pending(b) && !b.dead && live(b)) if (!(await one(b))) return; } finally { b.busy = null; }
    })();
    return b.busy;
  }
  async function one(b) {
    const place = (await deps.place()) ?? null;
    if (!place) { failed(b, ""); return false; } // the folder couldn't be read: read again at the next try
    placeKnown = place;
    const url = b.url, base = b.base, baseText = textOf(base), mark = b.mark, { put, texts } = batchesOf(b, place)[0];
    const moved = () => textOf(b.base) !== baseText; // the file moved while this was on its way (by what the base holds: each put gives a new one)
    let res;
    try { res = await deps.send(url, bodyOf(base, place, put, mark), false); } catch { if (!live(b)) return false; if (moved()) return true; failed(b, ""); return false; }
    if (!live(b)) return false; // put in the Trash meanwhile: nothing more
    if (!res.ok && moved()) return true;
    if (res.status === 409 && res.headers.get("x-baker-reason") === "folder") {
      b.dead = true; // another files folder is open now: this page's chat can't go there. The folder change says it (Shell).
      deps.log("chat not saved: the files folder changed", b.title || b.key);
      return false;
    }
    if (res.status === 404 && res.headers.get("x-baker-reason") === "replaced") {
      // Another file is at this address now: the one these messages were meant for was deleted. Nothing was written, and no
      // try can help: stopped at once, said once (F6).
      b.dead = true; b.stopped = "replaced"; deps.log("chat not saved: its file was replaced", b.title || b.key);
      say(b, deps.goneWhy?.(b.system) || "", true);
      return false;
    }
    if (!res.ok) {
      if (deps.forgot(res) && !b.forgot) { b.forgot = true; failed(b, "", true); return false; } // tried once more with the token read again
      if (deps.gone?.(res)) { // moved or put away by another window or in Finder, with messages still waiting: said once (F6)
        // A move this page made can be answered after the server already refused the old address: the first “gone” waits a
        // moment for the page to hear of the move (flowMoved) and tries again; a second one at the same address is the file gone.
        if (b.goneAt !== baseText) { b.goneAt = baseText; clearTimeout(b.timer); b.timer = setTimeout(() => { b.timer = 0; go(b.key); }, GONE_WAIT); return false; }
        b.dead = true; b.stopped = "gone"; deps.log("chat not saved: its file is gone", b.title || b.key);
        if (pending(b)) say(b, deps.goneWhy?.(b.system) || "", true);
        return false;
      }
      if (deps.final(res)) { b.dead = true; deps.log("chat not saved, not tried again", `${b.title || b.key}: ${res.status}`); say(b, await deps.reasonOf(res), true); return false; }
      if (res.headers.get("x-baker-reason") === "write") b.goneAt = ""; // the server found the file there: a later “gone” is a new one, and waits its moment
      failed(b, await deps.reasonOf(res)); return false;
    }
    const out = await res.json().catch(() => ({}));
    if (!b.system && b.mark === undefined && typeof out.mark === "string" && FILE_MARK.test(out.mark)) b.mark = out.mark; // its first read failed
    const ids = new Set([...(Array.isArray(out.ids) ? out.ids : []), ...(Array.isArray(out.same) ? out.same : [])]), gone = new Set(Array.isArray(out.gone) ? out.gone : []);
    for (const [id, text] of texts) {
      if (gone.has(id)) { b.gone.add(id); b.want.delete(id); continue; } // trimmed by the server: never tried again, nothing said
      if (!ids.has(id)) { if (!b.logged) { b.logged = true; deps.log("chat message not taken", `${b.title || b.key}: ${id}`); } b.want.delete(id); continue; }
      b.sent.set(id, text);
      if (b.want.get(id)?.text === text) b.want.delete(id); // changed again meanwhile: the newer copy still waits
    }
    if (b.system && "open" in base) { b.baseSent = baseText; b.baseWant = textOf(b.base) !== baseText; }
    const other = b.rev === undefined ? !!out.before : out.before !== b.rev; // another window wrote since this page last read it
    b.rev = out.rev;
    if (b.told) deps.saved?.(b.key); // what still waits to be said of it is dropped
    b.fails = 0; b.told = false; b.forgot = false; b.lastReason = ""; b.goneAt = ""; telling.delete(b.key); // saved: nothing is said, and the next failure is told afresh
    if (other && b.reread) await Promise.resolve(b.reread()).catch((e) => deps.log("chat not read again", String(e?.message || e)));
    return true;
  }
  function failed(b, reason, uncounted = false) {
    if (!uncounted) b.lastReason = reason || "";
    if (!b.fails && !uncounted) deps.log("chat not saved", `${b.title || b.key}${reason ? `: ${reason}` : ""}`);
    if (!uncounted && !deps.quiet()) {
      b.fails++;
      if (b.fails >= 2 && !b.told && !deps.waiting(b.key)) say(b, reason, false);
    }
    clearTimeout(b.timer);
    b.timer = setTimeout(() => { b.timer = 0; go(b.key); }, uncounted ? 0 : WAITS[Math.min(Math.max(b.fails - 1, 0), WAITS.length - 1)]);
  }
  function say(b, reason, final) {
    b.told = true; b.lastReason = reason || "";
    telling.set(b.key, { key: b.key, title: b.title, system: b.system, reason: reason || "", final });
    if (!tellTimer) tellTimer = setTimeout(() => { tellTimer = 0; const list = [...telling.values()]; telling.clear(); if (list.length && !deps.quiet()) deps.tell(list); }, TELL_TOGETHER);
  }
  /** What the page's end would send with keepalive, and whether that is all of it (within the 56 KB, with the token and the
   *  folder known). */
  function plan() {
    const out = [];
    let room = KEEPALIVE - inFlightKeepalive, whole = true;
    const can = !!placeKnown && (deps.ready ? deps.ready() : true);
    for (const b of boxes.values()) {
      if (!pending(b) || b.dead || !b.url) continue;
      if (!can) { whole = false; continue; }
      for (const batch of batchesOf(b, placeKnown, Math.min(BATCH, room))) {
        if (batch.size > room) { whole = false; break; }
        out.push({ b, ...batch }); room -= batch.size;
      }
    }
    return { out, whole };
  }

  return {
    loaded, took, want, go, mergeIn,
    /** At focus: each chat with something waiting is tried now. */
    nudge() { for (const b of boxes.values()) if (pending(b) && !b.dead && !b.busy) go(b.key); },
    /** The server was started again under the page (Try Again): saved at once, and the toast's rule starts fresh. */
    restarted() { for (const b of boxes.values()) { b.fails = 0; b.told = false; if (pending(b) && !b.dead) go(b.key); } },
    /** Everything waiting, written now (the quit, the folder change). Resolves the chats still not saved, oldest first:
     *  [{ key, title, system, reason }]. A chat Baker has stopped trying is left out: it was said, and it would refuse every
     *  time (ux, “Changing the files folder”). The dialog or the folder row that says the rest counts as their toast. */
    async flush() {
      const left = [];
      for (const b of [...boxes.values()]) {
        if (!pending(b) || b.dead) continue;
        if (b.busy) await b.busy;
        if (pending(b) && !b.dead) await go(b.key); // one try of each batch: a failure ends it, and the slow timer goes on
        if (pending(b) && !b.dead && live(b)) left.push(b);
      }
      for (const b of left) { b.told = true; telling.delete(b.key); }
      return left.map((b) => ({ key: b.key, title: b.title, system: b.system, reason: b.lastReason || "" }));
    },
    /** Whether the page's end can send all that waits (beforeunload asks only when it can't). A chat whose last write failed can't
     *  count on one more, sent as the page goes with no try after it: it was lost with no question (found fault, 2026-12-27). */
    fits: () => plan().whole && ![...boxes.values()].some((b) => pending(b) && !b.dead && b.fails > 0),
    /** The page is going: what waits is sent with keepalive, within the chats' 56 KB for all of it in flight. */
    leave() {
      for (const { b, put, size } of plan().out) {
        inFlightKeepalive += size;
        try { Promise.resolve(deps.send(b.url, bodyOf(b.base, placeKnown, put, b.mark), true)).catch(() => {}).finally(() => { inFlightKeepalive -= size; }); } catch { inFlightKeepalive -= size; }
      }
    },
    /** A file has another address: its outbox follows it, with its mark. A move the page heard explains a “gone” at the old
     *  address, so none counts towards the next: a later “gone” waits its moment again. A chat stopped as “gone” goes on (the
     *  file is there, at the new address), and its notice, if still waiting to be shown, is withdrawn. A “replaced” stays: a mark
     *  that isn't the file's is never explained by a move. The retry's count and timer stay (the timer tries the new address). */
    move(from, to, base) {
      const b = boxes.get(from); if (!b) return;
      boxes.delete(from); b.key = to; if (base) b.base = base; boxes.set(to, b);
      b.goneAt = "";
      if (b.dead && b.stopped === "gone") {
        if (telling.get(from)?.final) telling.delete(from);
        Object.assign(b, { dead: false, stopped: "", fails: 0, told: false, lastReason: "" });
        deps.log("chat saved again: its file was moved", b.title || b.key);
        if (pending(b)) go(to);
      }
    },
    /** Files went to the Trash: their outboxes are dropped. */
    drop(test) { for (const [key, b] of [...boxes]) if (test(key)) { clearTimeout(b.timer); boxes.delete(key); telling.delete(key); } },
    /** Why a chat stopped, when its file (or system) went away, "gone", or another file took its address, "replaced"; else "". */
    stopped: (key) => { const b = boxes.get(key); return b?.dead ? b.stopped : ""; },
    /** Whether this page knows the file's mark, so that `reopen`'s "other" does say another file is there. */
    marked: (key) => !!boxes.get(key)?.mark,
    /** A chat stopped as `stopped` says, its address opened again and read afresh (`mark`, the read's): "same" when it is the
     *  same file back (its mark as before), and the chat goes on, its waiting messages tried again as before; else "other": its
     *  outbox is let go, and the page reads the new file's chat in its place (the old one's waiting messages were said when it
     *  stopped, and never go to another file). With no mark known, it can't be told the same: "other". null when not stopped. */
    reopen(key, mark) {
      const b = boxes.get(key);
      if (!b?.dead || !b.stopped) return null;
      if (!b.system && b.mark && mark === b.mark) {
        Object.assign(b, { dead: false, stopped: "", goneAt: "", fails: 0, told: false, lastReason: "" }); telling.delete(key);
        return "same";
      }
      // Its notice, if it still waits to be shown with others (TELL_TOGETHER), is shown as said: it names the old chat, and goes
      // under a key of its own, so nothing the new file's chat does at this address (a save, a drop) takes it away (F6).
      clearTimeout(b.timer); boxes.delete(key);
      if (telling.has(key)) { const note = telling.get(key); telling.delete(key); telling.set(Symbol(key), note); }
      return "other";
    },
    waitingAny: () => [...boxes.values()].some((b) => pending(b) && !b.dead),
    // Messages that wait, stopped chats included (one that can't be written: another folder, its file gone): what a reload of
    // the page would lose, so a refusal never advises one (Shell, 2026-12-23). stoppedAny: only those no send will take.
    heldAny: () => [...boxes.values()].some((b) => pending(b)),
    stoppedAny: () => [...boxes.values()].some((b) => pending(b) && b.dead),
    _boxes: boxes,
  };
}
