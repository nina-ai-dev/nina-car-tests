# nina-car-tests

**Moved to [ivx-dev/ivx-testing](https://github.com/ivx-dev/ivx-testing)** on 27 December 2026, with its whole
history: the car's tests in one place. This repository is archived; change and run the tests there.

The automated tests of [nina-car](https://github.com/nina-ai-dev/nina-car): Nina in the car, as the IVX System UI
runs her. Her car side speaks gRPC only (panel.v1); these tests use no HTTP of hers, apart from the Qt view's desktop
specs that still sit on the fake panel through panel-bridge.

| project | what | against |
|---|---|---|
| `car` | `nina-car --ivx-control` as the IVX System UI's mandatory persona component (contract `ivx.persona/1`): her ready line, placements applied (shown: after a frame, exactly the region; hidden: at once), the newest revision winning, lines not the contract's ignored, nothing on her stdout but the contract's lines, an answer within 2 s, stdin closed: ended within 1 s. Her installed layout and her manifest as the IVX launcher accepts it (exactly its keys, an absolute exec, NINA_* env only), and the installed binary run with no library path of hers. | the car build (`-DNINA_QT_CAR=ON`), her panel faked from nina-car's protojson fixtures |
| `qt` | her Qt view (desktop `nina-qt`) through its test probe: her face and conversation, her pages, a plugin's card from its data, her settings, profiles, the core it starts; her Google setup page (`setup.spec`: a fake Google on 127.0.0.1, `NINA_GOOGLE_FAKE`; skipped on a build without Qt NetworkAuth) | fsttm-live's panel-bridge (gRPC) before the fake panel (`fake/panel.mjs`) |

`tests/car/core.spec.mjs`: nina-car's own core (`NINA_CAR_CORE`, nina-car core/) with a fake mind, CarPanel on it
(`NINA_CAR_VIEW`: the desktop build's nina-car, its probe) and her desktop view typing; skipped without the core.
Next: the cabin world with a fake vehicle feed, and audio focus.

## Run

Beside a nina-car checkout built in `qt/build` and `qt/build-car` (each path can be given instead):

    npm ci && npx playwright install chromium
    NINA_CAR_STAGE=/tmp/stage npx playwright test          # both projects; layout only with an installed stage
    npx playwright test --project=car

| variable | default |
|---|---|
| `NINA_CAR` | `../nina-car/qt/build-car/nina-car` |
| `NINA_CAR_FIXTURES` | `../nina-car/qt/tests/fixtures` |
| `NINA_CAR_STAGE` | none (`DESTDIR=… cmake --install build-car --prefix /usr`): the layout specs skip |
| `NINA_QT_APP` | `../nina-car/qt/build/nina-qt` |
| `NINA_FSTTM` | `../fsttm-live` (its `cmd/panel-bridge`, built once with `-tags grpc` before the tests) |
| `NINA_WWW` | `../nina-kiosk/ha-ui/www/nina` (the web view the "two views" specs open) |

A spec whose binary is missing skips and says why.

CI (`.github/workflows/ci.yml`) builds nina-car's main, installs it into a stage and runs both projects: on every push
here, every morning, and by hand for a given nina-car revision. nina-car's own CI runs this repository too.

The fake panel, its fixture and the qt project come from
[nina-testing](https://github.com/nina-ai-dev/nina-testing) 4b3189c (2026-12-22), the suite of nina-live's screens.
