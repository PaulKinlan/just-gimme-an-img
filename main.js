import "./style.css";
import "file-drop-element";
import "prismjs/themes/prism-okaidia.css";
import Prism from "prismjs";
import { registerSW } from "virtual:pwa-register";
import { onCLS, onINP, onLCP } from "web-vitals";
import { initApp } from "./lib/controller.js";

function sendToGoogleAnalytics({ name, delta, value, id }) {
  // Assumes the global `gtag()` function exists, see:
  // https://developers.google.com/analytics/devguides/collection/ga4
  if (typeof gtag !== "function") {
    return;
  }
  gtag("event", name, {
    // Built-in params:
    value: delta, // Use `delta` so the value can be summed.
    // Custom params:
    metric_id: id, // Needed to aggregate events.
    metric_value: value, // Optional.
    metric_delta: delta, // Optional.
  });
}

window.addEventListener("load", () => {
  onCLS(sendToGoogleAnalytics);
  onINP(sendToGoogleAnalytics);
  onLCP(sendToGoogleAnalytics);
});

registerSW({
  onNeedRefresh() {
    // show a prompt to user
  },
  onOfflineReady() {
    // show a ready to work offline to user
  },
});

Prism.hooks.add("before-highlight", function (env) {
  env.code = env.element.textContent || env.element.innerText;
});

initApp({ Prism });
