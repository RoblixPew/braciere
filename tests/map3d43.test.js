/* Braciere 4.3.0 — mappa 3D + modelli: schema gesti unico
   DM=giocatori, isolamento eventi dal 2D, aure, classificazione
   bestiario (copertura), armi e oggetti di costruzione. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

/* THREE minimo per contare le mesh dei builder puri. */
class V {
  constructor() { this.x = 1; this.y = 1; this.z = 1; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; }
  setScalar(s) { this.x = this.y = this.z = s; }
  multiplyScalar(s) { this.x *= s; this.y *= s; this.z *= s; }
}
class Obj {
  constructor() {
    this.children = []; this.position = new V();
    this.scale = new V(); this.rotation = new V(); this.userData = {};
  }
  add(c) { this.children.push(c); }
  traverse(f) { f(this); this.children.forEach((c) => c.traverse && c.traverse(f)); }
}
class Mesh extends Obj {
  constructor(g, m) { super(); this.geometry = g; this.material = m; this.isMesh = true; }
}
const Geo = class { setAttribute() {} computeVertexNormals() {} };
global.THREE = {
  Group: class extends Obj {}, Mesh,
  BoxGeometry: Geo, CylinderGeometry: Geo, ConeGeometry: Geo,
  SphereGeometry: Geo, CapsuleGeometry: Geo, TorusGeometry: Geo,
  IcosahedronGeometry: Geo, BufferGeometry: Geo,
  Float32BufferAttribute: class {},
  MeshStandardMaterial: class { constructor(o) { Object.assign(this, o); } },
  Color: class { constructor(c) { this.c = c; } },
  DoubleSide: 2, FrontSide: 0
};
const map = require("../src/js/map3d.js");
const meshCount = (g) => {
  let n = 0;
  g.traverse((o) => { if (o.isMesh) n++; });
  return n;
};

test("4.3 gesti: schema unico DM=giocatori (pointerIntent)", () => {
  const I = map.pointerIntent;
  /* destro trascinato orbita, centrale pan, Maiusc+sinistro pan */
  assert.equal(I({ button: 2, audience: "dm" }), "orbit");
  assert.equal(I({ button: 2, audience: "giocatori", hitToken: true }), "orbit");
  assert.equal(I({ button: 1 }), "pan");
  assert.equal(I({ button: 0, shiftKey: true }), "pan");
  /* sinistro vuoto orbita (fallback), anche in build Seleziona */
  assert.equal(I({ button: 0, audience: "dm" }), "orbit");
  assert.equal(I({ button: 0, audience: "giocatori" }), "orbit");
  assert.equal(I({ button: 0, audience: "dm", buildOn: true,
                   buildTool: "seleziona" }), "orbit");
  /* build: strumento piazza, oggetto si trascina */
  assert.equal(I({ button: 0, audience: "dm", buildOn: true,
                   buildTool: "muro" }), "build-place");
  assert.equal(I({ button: 0, audience: "dm", buildOn: true,
                   buildTool: "seleziona", hitProp: true }), "build-drag");
  /* pedine: DM tutte, giocatori solo propria+permesso */
  assert.equal(I({ button: 0, audience: "dm", hitToken: true,
                   canDragToken: true }), "token-drag");
  assert.equal(I({ button: 0, audience: "giocatori", hitToken: true,
                   canDragToken: true }), "token-drag");
  assert.equal(I({ button: 0, audience: "giocatori", hitToken: true,
                   canDragToken: false }), "token-select");
  /* Maiusc su pedina: drag con aggancio invertito, non pan */
  assert.equal(I({ button: 0, shiftKey: true, hitToken: true,
                   canDragToken: true }), "token-drag");
  /* porte/scale solo DM, mai sopra una pedina */
  assert.equal(I({ button: 0, audience: "dm", propKind: "porta" }), "door");
  assert.equal(I({ button: 0, audience: "dm", propKind: "scala" }), "stairs");
  assert.equal(I({ button: 0, audience: "giocatori",
                   propKind: "porta" }), "orbit");
  assert.equal(I({ button: 0, audience: "dm", propKind: "porta",
                   hitToken: true, canDragToken: true }), "token-drag");
  /* touch: un dito orbita/drag consentito */
  assert.equal(I({ button: 0, pointerType: "touch" }), "orbit");
  assert.equal(I({ button: 0, pointerType: "touch", hitToken: true,
                   canDragToken: true }), "token-drag");
  /* ping solo DM */
  assert.equal(I({ button: 0, audience: "dm", pingTool: true }), "ping");
  assert.equal(I({ button: 0, audience: "giocatori",
                   pingTool: true }), "orbit");
});

test("4.3 isolamento: eventi 3D non bubblano nel 2D, niente teletrasporto", () => {
  const m = read("src/js/map3d.js");
  assert.ok(!m.includes("pendingTokenMove"), "teletrasporto rimosso");
  assert.ok(!m.includes("moveSelectedTo"), "moveSelectedTo rimosso");
  for (const ev of ["pointerdown", "pointermove", "pointerup",
                    "pointercancel", "dblclick", "wheel",
                    "contextmenu", "click"]) {
    const re = new RegExp(
      'canvas\\.addEventListener\\("' + ev + '"[\\s\\S]{0,220}?stopPropagation');
    assert.match(m, re, "canvas " + ev + " deve fare stopPropagation");
  }
  /* soglia clic porta/scala identica */
  assert.match(m, /CLICK_PX = 7/);
  assert.equal((m.match(/< CLICK_PX/g) || []).length, 2);
  /* guardie difensive lato 2D */
  for (const f of ["src/js/map/03-editor.js",
                   "src/js/session/05-vista-giocatori.js",
                   "src/js/session/11-ui.js"]) {
    assert.match(read(f), /b3d-wrap/, f + ": guardia 3D");
  }
  /* tastiera: solo superficie visibile/focalizzata, niente rami morti */
  assert.match(m, /focusedIn3d\(\)/);
  assert.match(m, /Maiusc\+frecce/);
  assert.ok(!/else if \(k === "ArrowLeft"\)/.test(m),
    "rami frecce morti rimossi");
});

test("4.3 aura: sanitize, override, particelle con tetto", () => {
  assert.equal(map.sanitizeAura(null), null);
  assert.equal(map.sanitizeAura({ kind: "nessuna" }), null);
  assert.equal(map.sanitizeAura({ kind: "boh" }), null);
  assert.deepEqual(map.sanitizeAura({ kind: "fiamme", intensity: 50 }),
    { kind: "fiamme", color: "#ff7a2a", intensity: 0.5 });
  assert.deepEqual(
    map.sanitizeAura({ kind: "ombra", color: "#112233", intensity: 9 }),
    { kind: "ombra", color: "#112233", intensity: 0.09 });
  const look = map.lookOverride(
    { aura: { kind: "sacro", intensity: 0.8 } });
  assert.equal(look.aura.kind, "sacro");
  assert.equal(map.sanitizeLook({}).aura, null);
  /* builder: anello+disco sempre, particelle solo non-Bassa */
  const base = meshCount(map.buildModel("eroe", "#888888", false,
    { weapon: "nessuna", offhand: "nessuna" }));
  const full = meshCount(map.buildModel("eroe", "#888888", false,
    { weapon: "nessuna", offhand: "nessuna",
      aura: { kind: "fiamme", intensity: 1 } }));
  const bassa = meshCount(map.buildModel("eroe", "#888888", false,
    { weapon: "nessuna", offhand: "nessuna", auraQuality: "bassa",
      aura: { kind: "fiamme", intensity: 1 } }));
  assert.equal(bassa - base, 2, "Bassa: solo anello+disco");
  assert.ok(full - base <= 2 + map.AURA_MAX_PARTICLES,
    "particelle con tetto");
  assert.ok(full > bassa);
  /* propagazione snapshot/sanitize giocatori */
  assert.match(read("src/js/session/05-vista-giocatori.js"), /look\.aura/);
  assert.match(read("src/js/giocatori-32.js"), /out\.aura/);
});

test("4.3 classificazione: fix ordine/regex e ripiego per tipo", () => {
  const C = (name, type) =>
    map.classifyToken({ name, monsterName: name, monsterType: type });
  assert.equal(C("Ratto gigante", "Bestia piccola"), "ratto");
  assert.equal(C("Scimmia gigante", "Bestia grande"), "scimmia");
  assert.equal(C("Troll", "Gigante grande"), "troll");
  assert.equal(C("Ogre", "Gigante grande"), "ogre");
  assert.equal(C("Gigante delle colline", "Gigante enorme"), "gigante");
  assert.equal(C("Gladiatore", "Umanoide medio"), "cavaliere");
  assert.equal(C("Cavaliere", "Umanoide medio"), "cavaliere");
  assert.equal(C("Nobile", "Umanoide medio"), "nobile");
  assert.equal(C("Strega del mare", "Fatato medio"), "strega");
  assert.equal(C("Mephit di vapore", "Elementale piccolo"), "mephit");
  assert.equal(C("Fungo viola", "Pianta media"), "fungo");
  assert.equal(C("Miconide adulto", "Pianta media"), "fungo");
  assert.equal(C("Treant", "Pianta enorme"), "pianta");
  assert.equal(C("Lich", "Non morto medio"), "lich");
  assert.equal(C("Occhio tiranno", "Aberrazione grande"), "occhio");
  assert.equal(C("Sconosciuto", "Bestia media"), "bestia");
  assert.equal(C("Sconosciuto", "Umanoide medio"), "npc");
  assert.equal(C("Sconosciuto", "Non morto medio"), "fantasma");
  assert.equal(C("Sconosciuto", "Aberrazione grande"), "occhio");
  /* scala da taglia */
  assert.equal(map.sizeScaleFor("x", "Bestia enorme"), 1.8);
  assert.equal(map.sizeScaleFor("x", "Bestia minuscola"), 0.45);
  assert.ok(map.tokenSizeFactor("x", "Mostruosità gargantuesca") <= 1.38);
  assert.ok(map.tokenSizeFactor("Ratto", "Bestia minuscola") >= 0.62);
});

test("4.3 copertura bestiario: generico sotto il 5% su 331", () => {
  const src = read("src/js/guide-bestiary.js");
  const m = src.match(/BESTIARY\s*=\s*(\[[\s\S]*?\]);/);
  assert.ok(m, "BESTIARY trovata");
  const bestiary = eval(m[1]); /* dati locali del repo */
  assert.equal(bestiary.length, 331);
  let generic = 0;
  for (const mon of bestiary) {
    const model = map.classifyToken(
      { name: mon.name, monsterName: mon.name, monsterType: mon.type });
    assert.ok(map.MODELS.includes(model),
      mon.name + " -> modello noto " + model);
    if (model === "mostro") generic++;
  }
  assert.ok(generic / bestiary.length < 0.05,
    "generici " + generic + "/331");
});

test("4.3 modelli nuovi: builder leggeri <=15 mesh", () => {
  const news = ["ratto", "coccodrillo", "elefante", "scimmia",
    "sciame", "gnoll", "lucertoloide", "mephit", "genio", "aboleth",
    "verme", "chimera", "manticora", "yeti", "spaventapasseri",
    "armatura-animata", "strega", "driade", "rakshasa", "xorn",
    "roper", "bulette", "basilisco", "sfinge", "kraken", "tarrasque",
    "bestia", "lucertola", "polpo"];
  for (const k of news) {
    assert.ok(map.MODELS.includes(k), k + " in catalogo");
    const n = meshCount(map.buildModel(k, "#888888", false, {}));
    assert.ok(n <= 15, k + " mesh=" + n);
    assert.ok(n >= 5, k + " non vuoto");
  }
});

test("4.3 armi SRD: silhouette nuove in WEAPONS/handWeapon", () => {
  const ids = map.WEAPONS.map((w) => w[0]);
  const news = ["randello", "ascia-mano", "giavellotto", "falcetto",
    "picca", "lancia-cavaliere", "tridente", "stocco", "scimitarra",
    "spada-corta", "maglio", "piccone", "martello-guerra",
    "cerbottana", "dardo", "rete", "balestra-mano",
    "balestra-pesante", "arco-corto", "arco-lungo"];
  const base = meshCount(map.buildModel("eroe", "#888888", false,
    { weapon: "nessuna", offhand: "nessuna" }));
  for (const id of news) {
    assert.ok(ids.includes(id), id + " in WEAPONS");
    const n = meshCount(map.buildModel("eroe", "#888888", false,
      { weapon: id, offhand: "nessuna" }));
    assert.ok(n > base, id + " disegna qualcosa in mano");
    /* sanitize accetta l'id (propagazione look3d) */
    assert.equal(map.sanitizeLook({ weapon: id }).weapon, id);
  }
});

test("4.3 costruzione: oggetti extra e pannelli richiudibili", () => {
  const ids = map.BUILD_TOOLS.map((t) => t.id);
  for (const id of ["finestra", "tetto", "camino", "pozzo",
                    "bancarella", "letto", "tavolo", "libreria",
                    "altare", "statua", "ponte", "recinzione",
                    "lampione"]) {
    assert.ok(ids.includes(id), id + " in palette");
    const tool = map.buildTool(id);
    const n = meshCount(map.buildProp(tool.kind || id, tool.col,
                                      tool.mat, {}));
    assert.ok(n >= 3 && n <= 20, id + " mesh=" + n);
  }
  const m = read("src/js/map3d.js");
  assert.match(m, /btnBuildClose/, "build richiudibile");
  assert.match(m, /b3d-panel-body\{display:none/,
    "pannello pedina collassato di default");
  assert.match(m, /Solo DM/, "aiuto con sezione Solo DM");
  assert.match(m, /anteprima sospesa/,
    "render anteprima sospeso se non visibile");
});
