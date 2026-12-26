import React, { lazy, Suspense } from "react";
import ReactDOM from "react-dom/client";
import { isPhone } from "./shared/device";

// Phones get their own interface. Each side is a separate chunk, so a phone never
// downloads the desktop app (or its CSS, or maplibre) and vice versa.
const App = lazy(() => (isPhone() ? import("./phone/PhoneApp.jsx") : import("./App.jsx")));

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <Suspense fallback={null}>
      <App />
    </Suspense>
  </React.StrictMode>
);
