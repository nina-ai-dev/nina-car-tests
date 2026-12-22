// global-setup: fsttm-live's panel-bridge built once before any test (tests/qt/qt.mjs bridgeBin): built inside the
// first test, a cold build outlasted its 20 s (nina-car CI, 2026-12-22). Only when the qt project can run.
// NINA_REQUIRE_ALL=1 (CI): what a spec would skip for (a binary, its fixtures, the installed stage) fails the run
// instead: the first CI run was green with 32 of 35 skipped (the binaries' paths wrong); core.spec's six skipped for want of
// nina-car-core until CI built it (12-22).
import { absent as qtAbsent, bridgeBin } from "./tests/qt/qt.mjs";
import { absent as carAbsent, STAGE } from "./tests/car/car.mjs";
import { absent as coreAbsent } from "./tests/car/core.mjs";

export default async function () {
  if (process.env.NINA_REQUIRE_ALL) {
    const missing = [qtAbsent, carAbsent, coreAbsent, STAGE ? "" : "no installed stage (NINA_CAR_STAGE)"].filter(Boolean);
    if (missing.length) throw new Error("NINA_REQUIRE_ALL: " + missing.join("; "));
  }
  if (!qtAbsent) bridgeBin();
}
