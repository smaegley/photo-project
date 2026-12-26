// The phone interface. Imports only from ../api, ../shared/ and this folder, so
// the desktop components and maplibre stay out of its bundle
// (scripts/check-bundles.mjs enforces it).
import { setUi } from "../shared/device";
import "./phone.css";

export default function PhoneApp() {
  return (
    <main className="phone">
      <h1>Phone</h1>
      <button className="phone-button" onClick={() => setUi("desktop")}>Desktop version</button>
    </main>
  );
}
