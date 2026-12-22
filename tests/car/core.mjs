// core.mjs: what core.spec runs on (nina-car-core, the desktop build's nina-car with its probe, the desktop view), and
// whether it is there: a module of its own so global-setup can fail the run on it (NINA_REQUIRE_ALL) without loading the
// spec.
//
//   NINA_CAR_CORE   nina-car-core (cd core && go build -tags grpc ./cmd/nina-car-core); none: core.spec skips. Its
//                   metis runtime from the environment (LD_LIBRARY_PATH) or its rpath, as it is built
//   NINA_CAR_VIEW   the desktop build's nina-car, with the probe (default ../nina-car/build/nina-car)
//   NINA_QT_APP     the desktop view (tests/qt/qt.mjs's), for typing
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { APP as QT_APP } from "../qt/qt.mjs";

const here = path.dirname(fileURLToPath(import.meta.url)), repo = path.resolve(here, "..", "..");
export const CORE = process.env.NINA_CAR_CORE || "";
export const VIEW = process.env.NINA_CAR_VIEW || path.resolve(repo, "..", "nina-car", "build", "nina-car");
export { QT_APP };
export const absent = !CORE || !fs.existsSync(CORE) ? `nina-car-core is not built (NINA_CAR_CORE: ${CORE || "unset"})`
  : !fs.existsSync(VIEW) ? `no desktop nina-car with the probe (no ${VIEW}; NINA_CAR_VIEW)`
  : !fs.existsSync(QT_APP) ? `no desktop view to type in (no ${QT_APP}; NINA_QT_APP)` : "";
