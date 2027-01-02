var cacheName = '狐面の夏-七日目の境界線-trial-v1';

/* Start the service worker and cache all of the app's content or use the existing one */
self.addEventListener('install', function (e) {
    console.log('Service worker installed.');
    self.skipWaiting();
});

self.addEventListener('activate', function (e) {
    e.waitUntil(
        caches.keys().then(function (keys) {
            return Promise.all(
                keys.filter(function (k) { return k !== cacheName; })
                    .map(function (k) { return caches.delete(k); })
            );
        }).then(function () {
            return self.clients.claim();
        })
    );
});


/**
 * True if the service worker should add the request to a persistent cache.
 */
let addToCache = false;

async function fetchWithRetry(fetchRequest) {
    const retryDelays = [300, 800, 1500];
    let lastError;
    for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
        try {
            const response = await fetch(fetchRequest.clone());
            if (response.status >= 500 && fetchRequest.method === 'GET' && attempt < retryDelays.length) {
                await new Promise(resolve => setTimeout(resolve, retryDelays[attempt]));
                continue;
            }
            return response;
        } catch (err) {
            lastError = err;
            if (fetchRequest.method !== 'GET' || attempt >= retryDelays.length) {
                throw err;
            }
            await new Promise(resolve => setTimeout(resolve, retryDelays[attempt]));
        }
    }
    throw lastError;
}

/**
 * Serves the cached version of the request if it exists, otherwise fetches the
 * request from the network and caches it. Fetch is used in the default mode,
 * which will use the cache for most network requests, freshening the cache
 * as required.
 */
async function fetchAndCache(request) {
    const cache = await caches.open(cacheName);
    const cachedResponse = await cache.match(request);

    const reqUrl = new URL(request.url);
    const isGameAsset = request.method === 'GET' && (
        reqUrl.pathname.includes('/game/images/') ||
        reqUrl.pathname.includes('/game/audio/')
    );

    try {

        if (request.url.endsWith("?cached")) {
            request = new Request(request.url.replace("?cached", "?uncached"), request);
            let rv = await cache.match(request);

            if (rv == null) {
                rv = new Response("Not found in cache.", { status: 404, statusText: "Not found in cache." });
            }

            return rv;
        }

        let fetchRequest = request;

        if (cachedResponse && request.mode !== 'navigate') {
            const headers = new Headers(request.headers);
            let hasConditionalHeader = false;
            if (cachedResponse.headers.get('Last-Modified')) {
                headers.set('If-Modified-Since', cachedResponse.headers.get('Last-Modified'));
                hasConditionalHeader = true;
            }
            if (cachedResponse.headers.get('ETag')) {
                headers.set('If-None-Match', cachedResponse.headers.get('ETag'));
                hasConditionalHeader = true;
            }
            if (hasConditionalHeader) {
                fetchRequest = new Request(request, { headers: headers });
            }
        }

        const response = await fetchWithRetry(fetchRequest);

        if (cachedResponse && response.status == 304) {
            return cachedResponse;
        }

        if ((addToCache || cachedResponse || isGameAsset) && request.method === 'GET' && response.status == 200) {
            try {
                await cache.put(request, response.clone());
            } catch (cacheErr) {
                console.warn('Cache put failed: ' + request.url, cacheErr);
            }
        }

        return response;

    } catch (e) {

        if (cachedResponse) {
            console.log('Served from cache: ' + request.url);
            return cachedResponse;
        }

        console.log('Not found in cache: ' + request.url);

        throw e;
    }
}


/* Serve cached content when offline */
self.addEventListener('fetch', function (e) {
    e.respondWith(fetchAndCache(e.request));
});

self.addEventListener('message', function (e) {
    if (e.data[0] == "clearCache") {
        caches.delete(cacheName);
        console.log("Cache cleared in service worker.");

        addToCache = false;
    } else if (e.data[0] == "loadCache") {
        addToCache = true;
    }
});
