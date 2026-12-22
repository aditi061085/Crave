const CACHE = "crave-v1";

self.addEventListener("install", function (event) {
  self.skipWaiting();
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.map(function (key) {
          if (key !== CACHE) return caches.delete(key);
        }),
      );
    }),
  );
});

self.addEventListener("fetch", function (event) {
  if (event.request.method !== "GET" || new URL(event.request.url).origin !== self.location.origin)
    return;
  event.respondWith(
    fetch(event.request).catch(function () {
      return caches.match(event.request);
    }),
  );
});

// Firebase handles background notifications using the registered root worker.
try {
  importScripts("https://www.gstatic.com/firebasejs/10.11.0/firebase-app-compat.js");
  importScripts("https://www.gstatic.com/firebasejs/10.11.0/firebase-messaging-compat.js");
  firebase.initializeApp({
    apiKey: "AIzaSyDRnuZVkPgBhgWcFDIjthWnWS_oF1X0bSU",
    authDomain: "crave-2a568.firebaseapp.com",
    projectId: "crave-2a568",
    storageBucket: "crave-2a568.firebasestorage.app",
    messagingSenderId: "178391940261",
    appId: "1:178391940261:web:3764fb4efb07967feda14c",
  });
  firebase.messaging();
} catch {
  /* Check-ins remain available in the app offline or without push support. */
}
