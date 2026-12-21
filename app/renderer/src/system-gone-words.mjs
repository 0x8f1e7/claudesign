// The words for a file whose design system isn't in this Baker (ux, 2026-12-21): the toast on open (app.js, tellSystemGone) and
// a shared link's line (app.js, sharedGoneLine). A module of its own that imports nothing, so any page module can use the words
// with no circle through app.js.
// With the system's recorded name, or without one when none was recorded (W3).
export const SYSTEM_GONE = {
  named: (system) => `${system} isn’t in this Claudesign, so this file shows without its look. Add it from Design systems, and it comes back.`,
  unnamed: "This file’s design system isn’t in this Claudesign, so the file shows without its look. Add the system from Design systems, and its look comes back.",
};
// A shared link's standing line in its top bar (ux, 2026-12-21): its viewer can't add a system, so it only says why the file
// shows plain.
export const SHARED_GONE = {
  named: (system) => `${system}, this file’s design system, isn’t available, so the file shows without its look.`,
  unnamed: "This file’s design system isn’t available, so the file shows without its look.",
};
