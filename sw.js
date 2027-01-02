'use strict';

const prefix = 'grevingbudgets:' + self.registration.scope + ':';
const cacheName = prefix + '1.2.3';
const files = ['./greving-ui.js','./greving-ui.css','./figtree.woff2','./','./index.html','./config.js','./app.js','./styles.css','./manifest.webmanifest',
  './icons/icon-blue-192.png','./icons/icon-blue-512.png'];
const assets = new Set(files.map(path => new URL(path, self.registration.scope).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(files.map(path => new Request(path,{cache:'reload'})))));
});
self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(caches.open(cacheName).then(async cache => await cache.match('./index.html') || fetch(request)));
  } else if (assets.has(request.url)) {
    event.respondWith(caches.open(cacheName).then(async cache => await cache.match(request) || fetch(request)));
  }
});
