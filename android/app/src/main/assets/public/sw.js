/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-maskable-512x512.png",
    "revision": "f9e53a9cabec13cf397cfff455e7beed"
  }, {
    "url": "pwa-512x512.png",
    "revision": "cd61161b1dc6831a1e396704d4288b1c"
  }, {
    "url": "pwa-192x192.png",
    "revision": "5eddc17d3e30b34d6e8ed187c465f332"
  }, {
    "url": "index.html",
    "revision": "d213cb5e73c9d91a7aca08c06dd4ab21"
  }, {
    "url": "icon.svg",
    "revision": "f698fdc8f18fd9b5e19e434e231c15db"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "3696753d71e3a83369f7ae6d081b0219"
  }, {
    "url": "assets/workbox-window.prod.es5-Bd17z0YL.js",
    "revision": null
  }, {
    "url": "assets/user-D43l8S19.js",
    "revision": null
  }, {
    "url": "assets/play-Cq4yOQ-R.js",
    "revision": null
  }, {
    "url": "assets/loader-circle-CClCpveY.js",
    "revision": null
  }, {
    "url": "assets/link-2-CwXPCLnC.js",
    "revision": null
  }, {
    "url": "assets/index-vvhnORtx.css",
    "revision": null
  }, {
    "url": "assets/index-2D9FW-XW.js",
    "revision": null
  }, {
    "url": "assets/WorkspaceViews-Bak2OOAD.js",
    "revision": null
  }, {
    "url": "assets/SongStudioModal-CC19IlIp.js",
    "revision": null
  }, {
    "url": "assets/ShareModal-BGbtYt0Q.js",
    "revision": null
  }, {
    "url": "assets/Modals-Cwljnp2O.js",
    "revision": null
  }, {
    "url": "assets/KaTeX_Typewriter-Regular-CO6r4hn1.woff2",
    "revision": null
  }, {
    "url": "assets/KaTeX_Typewriter-Regular-C0xS9mPB.woff",
    "revision": null
  }, {
    "url": "assets/KaTeX_Size4-Regular-Dl5lxZxV.woff2",
    "revision": null
  }, {
    "url": "assets/KaTeX_Size4-Regular-BF-4gkZK.woff",
    "revision": null
  }, {
    "url": "assets/KaTeX_Size3-Regular-CTq5MqoE.woff",
    "revision": null
  }, {
    "url": "assets/KaTeX_Size2-Regular-oD1tc_U0.woff",
    "revision": null
  }, {
    "url": "assets/KaTeX_Size2-Regular-Dy4dx90m.woff2",
    "revision": null
  }, {
    "url": "assets/KaTeX_Size1-Regular-mCD8mA8B.woff2",
    "revision": null
  }, {
    "url": "assets/KaTeX_Size1-Regular-C195tn64.woff",
    "revision": null
  }, {
    "url": "assets/KaTeX_Script-Regular-D5yQViql.woff",
    "revision": null
  }, {
    "url": "assets/KaTeX_Script-Regular-D3wIWfF6.woff2",
    "revision": null
  }, {
    "url": "assets/KaTeX_SansSerif-Regular-DDBCnlJ7.woff2",
    "revision": null
  }, {
    "url": "assets/KaTeX_SansSerif-Regular-CS6fqUqJ.woff",
    "revision": null
  }, {
    "url": "assets/KaTeX_SansSerif-Italic-DN2j7dab.woff",
    "revision": null
  }, {
    "url": "assets/KaTeX_SansSerif-Italic-C3H0VqGB.woff2",
    "revision": null
  }, {
    "url": "assets/KaTeX_SansSerif-Bold-DbIhKOiC.woff",
    "revision": null
  }, {
    "url": "assets/KaTeX_SansSerif-Bold-D1sUS0GD.woff2",
    "revision": null
  }, {
    "url": "assets/KaTeX_Math-Italic-t53AETM-.woff2",
    "revision": null
  }, {
    "url": "assets/KaTeX_Math-Italic-DA0__PXp.woff",
    "revision": null
  }, {
    "url": "assets/KaTeX_Math-BoldItalic-iY-2wyZ7.woff",
    "revision": null
  }, {
    "url": "assets/KaTeX_Math-BoldItalic-CZnvNsCZ.woff2",
    "revision": null
  }, {
    "url": "assets/KaTeX_Main-Regular-Dr94JaBh.woff",
    "revision": null
  }, {
    "url": "assets/KaTeX_Main-Regular-B22Nviop.woff2",
    "revision": null
  }, {
    "url": "assets/KaTeX_Main-Italic-NWA7e6Wa.woff2",
    "revision": null
  }, {
    "url": "assets/KaTeX_Main-Italic-BMLOBm91.woff",
    "revision": null
  }, {
    "url": "assets/KaTeX_Main-BoldItalic-SpSLRI95.woff",
    "revision": null
  }, {
    "url": "assets/KaTeX_Main-BoldItalic-DxDJ3AOS.woff2",
    "revision": null
  }, {
    "url": "assets/KaTeX_Main-Bold-Jm3AIy58.woff",
    "revision": null
  }, {
    "url": "assets/KaTeX_Main-Bold-Cx986IdX.woff2",
    "revision": null
  }, {
    "url": "assets/KaTeX_Fraktur-Regular-Dxdc4cR9.woff",
    "revision": null
  }, {
    "url": "assets/KaTeX_Fraktur-Regular-CTYiF6lA.woff2",
    "revision": null
  }, {
    "url": "assets/KaTeX_Fraktur-Bold-CL6g_b3V.woff2",
    "revision": null
  }, {
    "url": "assets/KaTeX_Fraktur-Bold-BsDP51OF.woff",
    "revision": null
  }, {
    "url": "assets/KaTeX_Caligraphic-Regular-Di6jR-x-.woff2",
    "revision": null
  }, {
    "url": "assets/KaTeX_Caligraphic-Regular-CTRA-rTL.woff",
    "revision": null
  }, {
    "url": "assets/KaTeX_Caligraphic-Bold-Dq_IR9rO.woff2",
    "revision": null
  }, {
    "url": "assets/KaTeX_Caligraphic-Bold-BEiXGLvX.woff",
    "revision": null
  }, {
    "url": "assets/KaTeX_AMS-Regular-DMm9YOAa.woff",
    "revision": null
  }, {
    "url": "assets/KaTeX_AMS-Regular-BQhdFMY1.woff2",
    "revision": null
  }, {
    "url": "assets/aistudio/image_ff7543ba.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_f4d9bb2e.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_eee59e5e.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_e7ccb7cc.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_e6d2a8d6.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_d7ef742b.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_d55acbc0.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_c901ef1b.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_b6429ef5.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_af6aee5e.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_99586652.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_93335d93.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_9252a590.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_74c76c1d.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_5326cc83.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_4f35e298.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_354c56d3.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_2503a775.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_1569b0fb.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_0e4972db.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_0aa58d38.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_0238a987.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_0006a86b.png",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "3696753d71e3a83369f7ae6d081b0219"
  }, {
    "url": "icon.svg",
    "revision": "f698fdc8f18fd9b5e19e434e231c15db"
  }, {
    "url": "pwa-192x192.png",
    "revision": "5eddc17d3e30b34d6e8ed187c465f332"
  }, {
    "url": "pwa-512x512.png",
    "revision": "cd61161b1dc6831a1e396704d4288b1c"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "f9e53a9cabec13cf397cfff455e7beed"
  }, {
    "url": "robots.txt",
    "revision": "5e0bd1c281a62a380d7a948085bfe2d1"
  }, {
    "url": "manifest.webmanifest",
    "revision": "e3d90a7389343ad4bab8f3eb6554189f"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html"), {
    denylist: [/^\/api\//]
  }));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
