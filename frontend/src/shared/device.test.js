import { choosePhone } from "./device";
test.each([
  [{ coarse: true,  shortSide: 390, override: null }, true],    // iPhone portrait or landscape
  [{ coarse: true,  shortSide: 768, override: null }, false],   // iPad
  [{ coarse: false, shortSide: 390, override: null }, false],   // narrow desktop window
  [{ coarse: true,  shortSide: 390, override: "desktop" }, false],
  [{ coarse: false, shortSide: 1200, override: "phone" }, true],
])("choosePhone(%o) -> %s", (input, want) => expect(choosePhone(input)).toBe(want));
