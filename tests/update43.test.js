/* Braciere 4.3.0 — contratto aggiornamento automatico.
   Frontend (finestra dedicata + banner Archivio) ↔ guscio Rust:
   nomi invoke/eventi, niente popup se aggiornato/offline, niente
   auto-riavvio con sessione attiva, installazione automatica su
   macOS/Windows/Linux senza trascinamenti né chiusure manuali. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const updateWindow = require(path.join(ROOT, "src/js/update-window.js"));
const rust = read("src-tauri/src/update.rs");
const lib = read("src-tauri/src/lib.rs");
const diary = read("src/js/app-diary.js");
const template = read("src/index.template.html");

const baseCtx = {
  available: true, version: "4.3.0", isTauri: true, autoOn: true,
  hasAsset: true, hasReleaseUrl: true, dismissedVersion: "",
  sessionActive: false, playerPreviewOpen: false, otherModalOpen: false,
  playerMode: false, panelMode: false, manual: false,
  checkFailed: false, offline: false, installing: false,
};

test("decisione: aggiornato/offline/web/giocatori = nessuna finestra", () => {
  const d = updateWindow.v22UpdateDecide;
  assert.equal(d({ ...baseCtx, available: false }).action, "none");
  assert.equal(d({ ...baseCtx, offline: true }).action, "none");
  assert.equal(d({ ...baseCtx, checkFailed: true }).action, "none");
  assert.equal(d({ ...baseCtx, isTauri: false }).action, "none");
  assert.equal(d({ ...baseCtx, playerMode: true }).action, "none");
  assert.equal(d({ ...baseCtx, panelMode: true }).action, "none");
  assert.equal(d({ ...baseCtx, dismissedVersion: "4.3.0" }).action, "none");
});

test("decisione: sessione attiva = solo banner, mai auto-install", () => {
  const d = updateWindow.v22UpdateDecide;
  for (const k of ["sessionActive", "playerPreviewOpen", "otherModalOpen"]) {
    const r = d({ ...baseCtx, [k]: true });
    assert.equal(r.action, "banner", k);
    assert.equal(r.autoStart, false, k);
    assert.equal(r.countdownSec, 0, k);
  }
});

test("decisione: auto attivo = finestra con conto alla rovescia annullabile", () => {
  const r = updateWindow.v22UpdateDecide(baseCtx);
  assert.equal(r.action, "dialog");
  assert.equal(r.countdownSec, updateWindow.V22_UPDATE_COUNTDOWN_SEC);
  assert.equal(r.primary, "install");
  const off = updateWindow.v22UpdateDecide({ ...baseCtx, autoOn: false });
  assert.equal(off.action, "dialog");
  assert.equal(off.countdownSec, 0);
  const noAsset = updateWindow.v22UpdateDecide({ ...baseCtx, hasAsset: false });
  assert.equal(noAsset.primary, "release");
  assert.equal(noAsset.countdownSec, 0);
});

test("macchina a stati: tick avvia, Più tardi rimanda, Esc chiude soltanto", () => {
  const init = updateWindow.v22UpdateInitialState(
    updateWindow.v22UpdateDecide(baseCtx));
  assert.equal(init.phase, "countdown");
  let s = init;
  for (let i = 0; i < updateWindow.V22_UPDATE_COUNTDOWN_SEC; i++) {
    const out = updateWindow.v22UpdateReduce(s, { type: "tick" });
    s = out.state;
    if (i < updateWindow.V22_UPDATE_COUNTDOWN_SEC - 1)
      assert.deepEqual(out.effects, []);
    else assert.deepEqual(out.effects, ["start-install"]);
  }
  assert.equal(s.phase, "installing");
  // Durante installazione Esc/Più tardi non annullano nulla.
  assert.equal(updateWindow.v22UpdateReduce(s, { type: "esc" }).state.phase,
    "installing");
  const later = updateWindow.v22UpdateReduce(init, { type: "later" });
  assert.deepEqual(later.effects, ["dismiss", "close"]);
  const esc = updateWindow.v22UpdateReduce(init, { type: "esc" });
  assert.deepEqual(esc.effects, ["close"]);
  const now = updateWindow.v22UpdateReduce(init, { type: "now" });
  assert.deepEqual(now.effects, ["start-install"]);
});

test("contratto invoke/eventi frontend ↔ Rust", () => {
  for (const cmd of ["check_for_updates", "download_update",
                     "open_downloaded_update", "install_update_and_restart"]) {
    assert.ok(lib.includes("update::" + cmd), "registrato in lib.rs: " + cmd);
    assert.ok(diary.includes('"' + cmd + '"'), "invocato dal frontend: " + cmd);
    assert.ok(rust.includes("pub async fn " + cmd), "definito in update.rs: " + cmd);
  }
  assert.ok(rust.includes('"braciere://update-progress"'));
  assert.ok(diary.includes('"braciere://update-progress"'));
  assert.ok(lib.includes('"braciere:update-check"'));
  assert.ok(diary.includes('"braciere:update-check"'));
  assert.ok(diary.includes("window.__braciereUpdateHooks"));
  assert.ok(template.includes('id="autoUpdateToggle"'));
  assert.ok(template.includes('id="updateCheckBtn"'));
});

test("sicurezza: solo release ufficiale, niente downgrade, dimensione+hash", () => {
  assert.ok(rust.includes(
    '"https://github.com/RoblixPew/braciere/releases/download/"'));
  assert.ok(rust.includes("update_available(&current_version()?, &target)"));
  assert.ok(rust.includes("verify_file_sha256"));
  assert.ok(rust.includes("parse_asset_digest"));
  assert.ok(rust.includes("https_only(true)"));
});

test("installazione automatica: helper fuori bundle, backup/rollback, riapertura", () => {
  assert.ok(rust.includes("UPDATE_HELPER_FLAG"));
  assert.ok(lib.includes("run_update_helper_if_requested"));
  // macOS: monta DMG, ditto, quarantena solo sul bundle verificato,
  // sostituzione con backup/rollback e riapertura: niente trascinamento.
  for (const s of ["hdiutil", "ditto", "com.apple.quarantine",
                   "swap_app_bundle", "macos_install_from_dmg",
                   "macos_swap_privileged"])
    assert.ok(rust.includes(s), s);
  // Windows: installer silenzioso atteso dall'helper, poi riavvio.
  assert.ok(rust.includes("windows_install"));
  assert.ok(rust.includes('"/S"'));
  // Linux: AppImage atomico via script, deb/rpm pkexec dichiarato.
  assert.ok(rust.includes("linux_appimage_script"));
  assert.ok(rust.includes('"pkexec"'));
  assert.ok(rust.includes('"linux-rpm"'));
  // Nessun testo che chieda di trascinare/chiudere a mano.
  const win = read("src/js/update-window.js");
  assert.ok(!/dovrai trascinare|trascina l'app|chiudi questa finestra/i.test(win));
  assert.ok(!/apertura guidata|trascina in Applicazioni/i.test(rust));
});
