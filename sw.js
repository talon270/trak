/* TRAK · SERVICE WORKER — keeps the app's own files, so it opens with no network.
   · Serves only files on the list. Requests to Supabase pass straight through and are never stored
   · Bump CACHE on every release: an old cache keeps serving the old app */
"use strict";
const CACHE = "trak-shell-v1";
const SHELL = ["./", "./index.html", "./css/fonts.css", "./css/trak.css", "./js/config.js", "./js/days.js", "./js/rules.js",
  "./js/store.js", "./js/habits.js", "./js/copies.js", "./js/supa.js", "./js/sources.js", "./js/sync.js", "./js/calendar.js", "./js/ui.js", "./js/setup.js", "./js/app.js",
  "./manifest.webmanifest", "./icons/icon.svg", "./icons/icon-192.png", "./icons/icon-512.png"];

self.addEventListener("install", e => {
  // cache: "reload" skips the HTTP cache: GitHub Pages sends max-age=600 (Docket A21).
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: "reload" })))));
  self.skipWaiting();
});
self.addEventListener("activate", e => {
  // Only this app's caches: every app on talon270.github.io shares one CacheStorage.
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith("trak-shell-") && k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request)).then(hit => hit || fetch(e.request)));
});
