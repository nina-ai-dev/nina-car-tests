// global-setup: fsttm-live's panel-bridge built once before any test (tests/qt/qt.mjs bridgeBin): built inside the
// first test, a cold build outlasted its 20 s (nina-car CI, 2026-12-22). Only when the qt project can run.
import { absent, bridgeBin } from "./tests/qt/qt.mjs";

export default async function () {
  if (!absent) bridgeBin();
}
