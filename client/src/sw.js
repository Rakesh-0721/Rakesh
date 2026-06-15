self.addEventListener("install", (e) => {
  console.log("Service Worker: Installed");
});

self.addEventListener("fetch", (e) => {
  e.respondWith(
    caches.open("ldp-cache").then(async (cache) => {
      const cachedResponse = await cache.match(e.request);
      const networkResponse = await fetch(e.request).catch(() => cachedResponse);
      if (networkResponse) cache.put(e.request, networkResponse.clone());
      return cachedResponse || networkResponse;
    })
  );
});
