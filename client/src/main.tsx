import { useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

const CHUNK_RELOAD_KEY = "oc_chunk_reload_at";

function reloadOnceForStaleChunk() {
  try {
    const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || "0");
    if (Date.now() - last < 15_000) return;
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
  } catch {
    // ignore storage errors
  }
  window.location.reload();
}

window.addEventListener("vite:preloadError", (event) => {
  event.preventDefault();
  reloadOnceForStaleChunk();
});

function Portal() {
  // Reveal the page only after React has replaced the server markup.
  useLayoutEffect(() => {
    document.documentElement.classList.remove("js-hydrating");
  }, []);
  return <App />;
}

createRoot(document.getElementById("root")!).render(<Portal />);
