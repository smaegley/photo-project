import React, { Component, lazy, Suspense } from "react";
import ReactDOM from "react-dom/client";
import { isPhone } from "./shared/device";

// Phones get their own interface. Each side is a separate chunk, so a phone never
// downloads the desktop app (or its CSS, or maplibre) and vice versa.
const App = lazy(() => (isPhone() ? import("./phone/PhoneApp.jsx") : import("./App.jsx")));

// Without this a chunk that fails to load (weak connection, a deploy since the page was
// opened) leaves a blank page. Styled inline: neither side's CSS may have arrived.
class LoadBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" style={{ padding: "30vh 24px 0", textAlign: "center", font: "17px/1.5 system-ui, sans-serif" }}>
        <p>The photo album couldn’t load.</p>
        <button style={{ font: "inherit", minHeight: 44, padding: "0 24px" }}
                onClick={() => window.location.reload()}>Reload</button>
      </div>
    );
  }
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <LoadBoundary>
      <Suspense fallback={null}>
        <App />
      </Suspense>
    </LoadBoundary>
  </React.StrictMode>
);
