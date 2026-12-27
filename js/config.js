/* Loaded in <head>: the one global, the Supabase projects, and the theme before first paint. */
"use strict";
window.Trak = {};

/* One entry per Supabase project: { name, url, key, holds: ["trak", "study", "helth"] }.
   The key is the publishable one, public by design: row level security is what protects a row.
   Filled in at B0, once it is known which project is alive. */
Trak.config = { projects: [] };

/* The theme belongs to this device, so it has its own key and never syncs. */
Trak.theme = {
  KEY: "trak.theme",
  get() { try { return localStorage.getItem(this.KEY) || "system"; } catch (e) { return "system"; } },
  set(choice) { try { localStorage.setItem(this.KEY, choice); } catch (e) {} this.apply(choice); },
  apply(choice) {
    if (choice === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = choice;
  }
};
Trak.theme.apply(Trak.theme.get());
