/* ==================== PARTE UI (solo DM, sezione Diario) ==================== */

var v22StatsScope = "ultimo";
var v22StatsRecapDirty = false;
var v22UiReady = false;

function v22State() {
  return (typeof state !== "undefined" && state &&
          typeof state === "object") ? state : null;
}
function v22Save() {
  var st = v22State();
  if (st && st.prep) st.prep.updatedAt = Date.now();
  if (typeof save === "function") save();
}
function v22Toast(msg, isErr) {
  if (typeof showGlobalToast === "function") showGlobalToast(msg, isErr);
}
function v22Confirm(title, text, okLabel) {
  if (typeof confirmDialog === "function")
    return confirmDialog(title, text, okLabel);
  return Promise.resolve(
    typeof window !== "undefined" && window.confirm
      ? window.confirm(title + "\n\n" + text) : false);
}
function v22El(id) { return document.getElementById(id); }

function v22BuildCards(tab) {
  if (v22El("v22PrepCard")) return;
  var prepCard = document.createElement("div");
  prepCard.className = "section-card v22-card";
  prepCard.id = "v22PrepCard";
  prepCard.setAttribute("aria-label", "Preparazione sessione");
  prepCard.innerHTML =
    '<h3 class="section-title" style="margin-top:0">Preparazione ' +
    'sessione <span class="hint">8 passi, solo per il DM: mai nella ' +
    'vista giocatori</span></h3>' +
    '<div class="field"><label for="v22PrepTitle">Titolo della ' +
    'prossima sessione</label>' +
    '<input id="v22PrepTitle" type="text" maxlength="' +
    V22_PREP_CAPS.title + '" autocomplete="off" ' +
    'placeholder="Es. La cripta, parte 3"></div>' +
    '<div class="v22-progress-row">' +
    '<div class="v22-progress" role="progressbar" aria-label="Passi ' +
    'di preparazione completati" aria-valuemin="0" aria-valuemax="8" ' +
    'aria-valuenow="0" id="v22PrepProgress"><i></i></div>' +
    '<span class="v22-progress-label" id="v22PrepProgressLabel"></span>' +
    "</div>" +
    '<div class="v22-steps" id="v22PrepSteps"></div>' +
    '<div class="diary-actions">' +
    '<button type="button" class="btn primary" id="v22PrepNewBtn">' +
    "Nuova preparazione</button></div>" +
    '<p class="dice-hint">«Nuova preparazione» archivia questa nel ' +
    "diario (segreti compresi, marcati rivelato/non rivelato) e " +
    "riparte da zero. La preparazione si salva da sola con la " +
    "campagna e non compare mai ai giocatori.</p>";
  tab.insertBefore(prepCard, tab.firstChild);

  var screenCard = document.createElement("div");
  screenCard.className = "section-card v22-card";
  screenCard.id = "v22ScreenCard";
  screenCard.setAttribute("aria-label", "Schermo del DM stampabile");
  screenCard.innerHTML =
    '<h3 class="section-title" style="margin-top:0">Schermo del DM ' +
    '<span class="hint">componi e stampa: solo per te</span></h3>' +
    '<div class="v22-screen-opts" id="v22ScreenOpts" role="group" ' +
    'aria-label="Sezioni dello schermo del DM"></div>' +
    '<div class="v22-sheet" id="v22ScreenSheet"></div>' +
    '<div class="diary-actions">' +
    '<button type="button" class="btn primary" id="v22PrintBtn">' +
    "Stampa schermo DM</button></div>" +
    '<p class="dice-hint">La stampa contiene solo questo foglio, ' +
    "in bianco e nero pulito. Personaggi e iniziativa sono quelli " +
    "di adesso: ricontrolla PV e turno prima di stampare.</p>";

  var statsCard = document.createElement("div");
  statsCard.className = "section-card v22-card";
  statsCard.id = "v22StatsCard";
  statsCard.setAttribute("aria-label", "Statistiche di sessione");
  statsCard.innerHTML =
    '<h3 class="section-title" style="margin-top:0">Statistiche ' +
    'sessione <span class="hint">solo DM, dai dati registrati</span></h3>' +
    '<div class="recap-row">' +
    '<label class="sr-only" for="v22StatsScope">Ambito delle ' +
    'statistiche</label>' +
    '<select id="v22StatsScope">' +
    '<option value="ultimo">Ultimo giorno con tiri registrati</option>' +
    '<option value="oggi">Oggi</option>' +
    '<option value="tutte">Tutta la cronologia (ultimi 60 tiri)</option>' +
    "</select>" +
    '<button type="button" class="btn" id="v22StatsRefreshBtn">' +
    "Aggiorna</button></div>" +
    '<div id="v22StatsBody"></div>' +
    '<label class="sr-only" for="v22StatsRecap">Recap automatico, ' +
    "modificabile prima di copiarlo</label>" +
    '<textarea class="v22-recap" id="v22StatsRecap" ' +
    'placeholder="Qui compare il recap automatico dai dati reali: ' +
    'controllalo e modificalo prima di copiarlo."></textarea>' +
    '<div class="diary-actions">' +
    '<button type="button" class="btn" id="v22StatsRegenBtn">' +
    "Rigenera recap</button>" +
    '<button type="button" class="btn primary" id="v22StatsCopyBtn">' +
    "Copia recap</button></div>" +
    '<p class="dice-hint">Numeri dalla cronologia tiri (che tiene ' +
    "gli ultimi 60) e dall'iniziativa attuale: niente viene " +
    "inventato. Dei segreti entrano solo quelli già rivelati. " +
    "Le statistiche non vanno mai nella vista giocatori.</p>";

  /* Schermo e statistiche dopo il recap esistente, prima dei
     generatori; se l'ancora manca, in fondo alla sezione. */
  var recapBox = tab.querySelector(".recap-box");
  if (recapBox && recapBox.parentNode === tab) {
    tab.insertBefore(statsCard, recapBox.nextSibling);
    tab.insertBefore(screenCard, statsCard);
  } else {
    tab.appendChild(screenCard);
    tab.appendChild(statsCard);
  }
}

function v22PartyReviewHTML(st) {
  var chars = Array.isArray(st.characters) ? st.characters : [];
  if (!chars.length)
    return '<p class="v22-hint">Nessun personaggio in scheda.</p>';
  return '<ul class="v22-party">' + chars.map(function (c) {
    var slots = (Array.isArray(c.spellSlots) ? c.spellSlots : [])
      .map(function (s, i) {
        return s && s.max ? "slot " + (i + 1) + "° " +
          (s.max - s.used) + "/" + s.max : "";
      }).filter(Boolean).join(" · ");
    var note = String(c.notes || "").split("\n")[0].trim();
    return "<li><b>" + v22Esc(c.name) + "</b> · " +
      v22Esc(c.cls || "Personaggio") + " liv. " + v22Esc(c.level || 1) +
      " · PV " + v22Esc(c.hp) + "/" + v22Esc(c.hpMax) +
      " · CA " + v22Esc(c.ac) +
      " · percezione passiva " + v22PassivePerception(c) +
      (c.conditions && c.conditions.length
        ? " · " + v22Esc(c.conditions.join(", ")) : "") +
      (slots ? "<br><span class=\"v22-hint\">" + v22Esc(slots) +
        "</span>" : "") +
      (note ? "<br><span class=\"v22-hint\">" +
        v22Esc(v22Slice(note, 140)) + "</span>" : "") + "</li>";
  }).join("") + "</ul>";
}

function v22SecretsHTML(prep) {
  if (!prep.secrets.length)
    return '<p class="v22-hint">Nessun segreto ancora: aggiungine ' +
      "uno qui sotto. Non legarlo a un luogo: lo rivelerai dove " +
      "capita.</p>";
  return '<ul class="v22-secrets">' + prep.secrets.map(function (x) {
    return '<li class="' + (x.revealed ? "v22-revealed" : "") + '">' +
      '<label class="v22-secret-main">' +
      '<input type="checkbox" data-v22-secret-toggle="' +
      v22Esc(x.id) + '"' + (x.revealed ? " checked" : "") + "> " +
      "<span>" + v22Esc(x.text) + "</span></label>" +
      '<span class="v22-secret-state">' +
      (x.revealed ? "rivelato" : "non rivelato") + "</span>" +
      '<button type="button" class="btn small danger" ' +
      'data-v22-secret-del="' + v22Esc(x.id) +
      '" aria-label="Elimina segreto: ' + v22Esc(x.text) +
      '">×</button></li>';
  }).join("") + "</ul>";
}

function v22RenderSteps(st) {
  var box = v22El("v22PrepSteps");
  if (!box) return;
  var active = document.activeElement;
  var activeKey = active && active.getAttribute
    ? active.getAttribute("data-v22-step-text") : null;
  var secretDraft = active && active.id === "v22SecretInput"
    ? active.value : null;
  var prep = st.prep;
  box.innerHTML = V22_PREP_STEPS.map(function (s) {
    var step = prep.steps[s.key];
    var extra = "";
    if (s.key === "personaggi") extra = v22PartyReviewHTML(st);
    if (s.key === "segreti") {
      extra = '<div id="v22SecretsBox">' + v22SecretsHTML(prep) +
        "</div>" +
        '<div class="v22-secret-add">' +
        '<input type="text" id="v22SecretInput" maxlength="' +
        V22_PREP_CAPS.secretText + '" autocomplete="off" ' +
        'placeholder="Nuovo segreto o indizio (senza luogo)…" ' +
        'aria-label="Nuovo segreto o indizio">' +
        '<button type="button" class="btn" id="v22SecretAddBtn">' +
        "Aggiungi segreto</button></div>";
    }
    return '<fieldset class="v22-step' + (step.done ? " v22-done" : "") +
      '"><legend><label class="v22-step-check">' +
      '<input type="checkbox" data-v22-step-done="' + s.key + '"' +
      (step.done ? " checked" : "") + "> " + v22Esc(s.title) +
      "</label></legend>" +
      '<p class="v22-hint">' + v22Esc(s.hint) + "</p>" + extra +
      (s.key === "segreti" ? "" :
        '<textarea data-v22-step-text="' + s.key + '" maxlength="' +
        V22_PREP_CAPS.stepText + '" rows="3" placeholder="' +
        v22Esc(s.placeholder) + '" aria-label="' + v22Esc(s.title) +
        '">' + v22Esc(step.text) + "</textarea>") +
      "</fieldset>";
  }).join("");
  /* Non rubare il testo che il DM sta scrivendo in un'altra
     finestra/scheda: se il campo attivo è uno step, ripristinalo. */
  if (activeKey) {
    var el = box.querySelector(
      '[data-v22-step-text="' + activeKey + '"]');
    if (el && active.value !== el.value) {
      el.value = active.value;
      el.focus();
    }
  }
  if (secretDraft !== null) {
    var secretEl = v22El("v22SecretInput");
    if (secretEl) { secretEl.value = secretDraft; secretEl.focus(); }
  }
  v22BindStepEvents(st);
}

function v22RenderProgress(st) {
  var prog = v22PrepProgress(st.prep);
  var bar = v22El("v22PrepProgress");
  var label = v22El("v22PrepProgressLabel");
  if (bar) {
    bar.setAttribute("aria-valuenow", String(prog.done));
    var fill = bar.querySelector("i");
    if (fill) fill.style.width = prog.pct + "%";
  }
  if (label) {
    label.textContent = prog.done + "/" + prog.total + " passi (" +
      prog.pct + "%)" + (prog.secretsTotal
        ? " · segreti rivelati " + prog.secretsRevealed + "/" +
          prog.secretsTotal : "");
  }
}

function v22RenderScreen(st) {
  var opts = v22El("v22ScreenOpts");
  var sheet = v22El("v22ScreenSheet");
  if (!opts || !sheet) return;
  opts.innerHTML = V22_SCREEN_SECTIONS.map(function (s) {
    return '<label class="v22-opt"><input type="checkbox" ' +
      'data-v22-screen="' + s.key + '"' +
      (st.prep.screen[s.key] ? " checked" : "") + "> " +
      v22Esc(s.label) + "</label>";
  }).join("");
  Array.prototype.forEach.call(
    opts.querySelectorAll("[data-v22-screen]"), function (cb) {
      cb.addEventListener("change", function () {
        st.prep.screen[cb.getAttribute("data-v22-screen")] = cb.checked;
        v22Save();
        v22RenderSheet(st);
      });
    });
  v22RenderSheet(st);
}

function v22RenderSheet(st) {
  var sheet = v22El("v22ScreenSheet");
  if (!sheet) return;
  sheet.innerHTML = v22ScreenSheetHTML({
    campaignName: st.campaignName,
    characters: st.characters,
    initiativeRows: v22ResolveInitiative(st),
    round: st.initiative ? st.initiative.round : 1,
    screen: st.prep.screen
  });
}

function v22StatsScopeLabel() {
  return v22StatsScope === "oggi" ? "oggi"
    : v22StatsScope === "tutte"
      ? "tutta la cronologia (ultimi 60 tiri)"
      : "ultimo giorno con tiri registrati";
}

function v22RenderStats(st) {
  var body = v22El("v22StatsBody");
  if (!body) return;
  var history = v22FilterHistoryByScope(st.history, v22StatsScope);
  var stats = v22SessionStats(history, st.initiative, st.characters);
  var html = "";
  if (!stats.totalRolls && !stats.participants) {
    html = '<p class="v22-hint">Nessun dato in questo ambito: ' +
      "nessun tiro in cronologia e nessuno in iniziativa.</p>";
  } else {
    html = '<div class="v22-stat-chips">' +
      '<span class="v22-chip">Tiri <b>' + stats.totalRolls + "</b></span>" +
      '<span class="v22-chip">20 naturali <b>' + stats.nat20 +
      "</b></span>" +
      '<span class="v22-chip">1 naturali <b>' + stats.nat1 +
      "</b></span>" +
      '<span class="v22-chip">Importanti ★ <b>' +
      stats.importantRolls + "</b></span>" +
      (stats.participants
        ? '<span class="v22-chip">Round <b>' + stats.round +
          "</b> · " + stats.participants + " in iniziativa</span>"
        : '<span class="v22-chip">Nessuno in iniziativa</span>') +
      "</div>";
    var rows = stats.perCharacter.concat(stats.otherNames.map(
      function (e) {
        return { name: e.name + " (altro nome)", rolls: e.rolls,
                 nat20: e.nat20, nat1: e.nat1, avg: e.avg,
                 best: e.best };
      }));
    if (rows.length && stats.totalRolls) {
      html += '<table class="v22-table"><thead><tr><th>Chi</th>' +
        "<th>Tiri</th><th>20 nat.</th><th>1 nat.</th>" +
        "<th>Totale medio</th><th>Più alto</th></tr></thead><tbody>" +
        rows.map(function (r) {
          return "<tr><td>" + v22Esc(r.name) + "</td><td>" + r.rolls +
            "</td><td>" + r.nat20 + "</td><td>" + r.nat1 + "</td><td>" +
            (r.rolls ? String(r.avg).replace(".", ",") : "—") +
            "</td><td>" + (r.best === null ? "—" : r.best) +
            "</td></tr>";
        }).join("") + "</tbody></table>";
    }
    if (stats.unnamedRolls)
      html += '<p class="v22-hint">Tiri senza nome registrato: ' +
        stats.unnamedRolls + " (non attribuibili a un personaggio).</p>";
    if (stats.important.length) {
      html += '<p class="v22-hint">Tiri importanti: ' +
        stats.important.slice(0, 10).map(function (h) {
          return v22Esc((h.name ? h.name + " — " : "") + h.label +
            ": " + h.total);
        }).join(" · ") + "</p>";
    }
  }
  body.innerHTML = html;
  var recapEl = v22El("v22StatsRecap");
  if (recapEl && !v22StatsRecapDirty &&
      document.activeElement !== recapEl) {
    recapEl.value = v22StatsRecapText(stats, {
      campaignName: st.campaignName,
      scopeLabel: v22StatsScopeLabel(),
      revealedSecrets: v22RevealedSecrets(st.prep)
    });
  }
}

function v22RenderAll() {
  var st = v22State();
  if (!st || !v22UiReady) return;
  v22EnsurePrep(st);
  var title = v22El("v22PrepTitle");
  if (title && document.activeElement !== title)
    title.value = st.prep.title;
  v22RenderSteps(st);
  v22RenderProgress(st);
  v22RenderScreen(st);
  v22RenderStats(st);
}

function v22BindStepEvents(st) {
  var box = v22El("v22PrepSteps");
  if (!box) return;
  Array.prototype.forEach.call(
    box.querySelectorAll("[data-v22-step-done]"), function (cb) {
      cb.addEventListener("change", function () {
        st.prep.steps[cb.getAttribute("data-v22-step-done")].done =
          cb.checked;
        v22Save();
        v22RenderProgress(st);
        var fs = cb.closest ? cb.closest(".v22-step") : null;
        if (fs) fs.classList.toggle("v22-done", cb.checked);
      });
    });
  Array.prototype.forEach.call(
    box.querySelectorAll("[data-v22-step-text]"), function (ta) {
      ta.addEventListener("input", function () {
        st.prep.steps[ta.getAttribute("data-v22-step-text")].text =
          v22Slice(ta.value, V22_PREP_CAPS.stepText);
        v22Save();
      });
    });
  var addBtn = v22El("v22SecretAddBtn");
  var input = v22El("v22SecretInput");
  function addSecret() {
    var text = input ? input.value.trim() : "";
    if (!text) {
      v22Toast("Scrivi prima il segreto o l'indizio.", true);
      if (input) input.focus();
      return;
    }
    if (st.prep.secrets.length >= V22_PREP_CAPS.secrets) {
      v22Toast("Limite raggiunto: al massimo " +
        V22_PREP_CAPS.secrets + " segreti. Togline qualcuno prima " +
        "di aggiungerne altri.", true);
      return;
    }
    st.prep.secrets.push({ id: v22Uid(),
      text: v22Slice(text, V22_PREP_CAPS.secretText),
      revealed: false });
    v22Save();
    v22RenderSteps(st);
    v22RenderProgress(st);
    var next = v22El("v22SecretInput");
    if (next) next.focus();
  }
  if (addBtn) addBtn.addEventListener("click", addSecret);
  if (input) input.addEventListener("keydown", function (e) {
    if (e.key === "Enter") { e.preventDefault(); addSecret(); }
  });
  Array.prototype.forEach.call(
    box.querySelectorAll("[data-v22-secret-toggle]"), function (cb) {
      cb.addEventListener("change", function () {
        var id = cb.getAttribute("data-v22-secret-toggle");
        st.prep.secrets.forEach(function (x) {
          if (x.id === id) x.revealed = cb.checked;
        });
        v22Save();
        v22RenderSteps(st);
        v22RenderProgress(st);
        v22RenderStats(st); /* recap: solo segreti rivelati */
      });
    });
  Array.prototype.forEach.call(
    box.querySelectorAll("[data-v22-secret-del]"), function (btn) {
      btn.addEventListener("click", function () {
        var id = btn.getAttribute("data-v22-secret-del");
        st.prep.secrets = st.prep.secrets.filter(function (x) {
          return x.id !== id;
        });
        v22Save();
        v22RenderSteps(st);
        v22RenderProgress(st);
        v22RenderStats(st);
      });
    });
}

function v22NewPreparation(st) {
  if (v22PrepIsEmpty(st.prep)) {
    v22Toast("La preparazione è già vuota: niente da archiviare.");
    return;
  }
  var entries = v22PrepArchiveEntries(st.prep);
  var diary = Array.isArray(st.diary) ? st.diary : (st.diary = []);
  var cap = (typeof CAPS !== "undefined" && CAPS && CAPS.diary)
    ? CAPS.diary : 500;
  if (diary.length + entries.length > cap) {
    v22Toast("Diario pieno (" + cap + " voci): elimina qualcosa " +
      "prima di archiviare la preparazione. Niente è stato perso.",
      true);
    return;
  }
  v22Confirm("Nuova preparazione?",
    "Questa preparazione viene archiviata nel diario (" +
    entries.length + (entries.length === 1 ? " voce" : " voci") +
    ", segreti compresi marcati rivelato/non rivelato) e la scheda " +
    "riparte vuota. Le sezioni scelte per lo schermo DM restano.",
    "Archivia e ricomincia").then(function (ok) {
    if (!ok) return;
    var now = Date.now();
    var session = st.prep.title ||
      ("Preparazione del " + v22FmtDay(now));
    entries.forEach(function (text, i) {
      diary.push({
        id: v22Uid(), at: now,
        session: v22Slice(session +
          (entries.length > 1 ? " (" + (i + 1) + "/" +
            entries.length + ")" : ""), 80),
        text: text.slice(0, 4000), tags: "preparazione",
        people: "", places: "",
        createdAt: now, updatedAt: now
      });
    });
    var screen = st.prep.screen;
    st.prep = v22DefaultPrep();
    st.prep.screen = screen;
    v22StatsRecapDirty = false;
    v22Save();
    v22RenderAll();
    if (typeof window !== "undefined" &&
        window.__braciereRenderDiario)
      window.__braciereRenderDiario();
    v22Toast("Preparazione archiviata nel diario: si riparte.");
  });
}

function v22PrintScreen(st) {
  var sheet = v22El("v22ScreenSheet");
  if (!sheet) return;
  v22RenderSheet(st);
  /* Il foglio va spostato in <body> per la stampa: dentro la
     sezione Diario, contenitori con overflow lo taglierebbero. */
  var placeholder = document.createComment("v22-sheet-home");
  sheet.parentNode.insertBefore(placeholder, sheet);
  document.body.appendChild(sheet);
  document.body.classList.add("v22-printing");
  var restored = false;
  function restore() {
    if (restored) return;
    restored = true;
    document.body.classList.remove("v22-printing");
    if (placeholder.parentNode)
      placeholder.parentNode.insertBefore(sheet, placeholder);
    if (placeholder.parentNode)
      placeholder.parentNode.removeChild(placeholder);
    window.removeEventListener("afterprint", restore);
  }
  window.addEventListener("afterprint", restore);
  try {
    window.print();
  } catch (e) {
    restore();
    v22Toast("Stampa non disponibile in questa finestra: prova " +
      "dal browser o esporta la campagna.", true);
    return;
  }
  /* Alcune webview non emettono afterprint: ripristina comunque. */
  setTimeout(restore, 1500);
}

function v22CopyText(text, okMsg) {
  function fail() {
    v22Toast("Copia automatica non riuscita: seleziona il testo " +
      "e copialo a mano.", true);
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(function () {
      v22Toast(okMsg);
    }, fail);
  } else {
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand && document.execCommand("copy");
      ta.remove();
      if (ok) v22Toast(okMsg); else fail();
    } catch (e) { fail(); }
  }
}

function v22InitPrepRecap() {
  if (typeof document === "undefined") return;
  if (typeof window !== "undefined" &&
      window.__BRACIERE_PLAYER_MODE__) return; /* mai ai giocatori */
  var tab = v22El("tab-diario");
  var st = v22State();
  if (!tab || !st) return;
  v22EnsurePrep(st); /* migrazione stati vecchi senza prep */
  v22BuildCards(tab);
  v22UiReady = true;
  var title = v22El("v22PrepTitle");
  if (title) title.addEventListener("input", function () {
    st.prep.title = v22Slice(title.value.trim(), V22_PREP_CAPS.title);
    v22Save();
  });
  var newBtn = v22El("v22PrepNewBtn");
  if (newBtn) newBtn.addEventListener("click", function () {
    v22NewPreparation(st);
  });
  var printBtn = v22El("v22PrintBtn");
  if (printBtn) printBtn.addEventListener("click", function () {
    v22PrintScreen(st);
  });
  var scope = v22El("v22StatsScope");
  if (scope) {
    scope.value = v22StatsScope;
    scope.addEventListener("change", function () {
      v22StatsScope = scope.value;
      v22StatsRecapDirty = false;
      v22RenderStats(st);
    });
  }
  var refresh = v22El("v22StatsRefreshBtn");
  if (refresh) refresh.addEventListener("click", function () {
    v22RenderAll();
    v22Toast("Statistiche e schermo DM aggiornati.");
  });
  var recapEl = v22El("v22StatsRecap");
  if (recapEl) recapEl.addEventListener("input", function () {
    v22StatsRecapDirty = true;
  });
  var regen = v22El("v22StatsRegenBtn");
  if (regen) regen.addEventListener("click", function () {
    v22StatsRecapDirty = false;
    v22RenderStats(st);
    v22Toast("Recap rigenerato dai dati registrati.");
  });
  var copyBtn = v22El("v22StatsCopyBtn");
  if (copyBtn) copyBtn.addEventListener("click", function () {
    var text = recapEl ? recapEl.value.trim() : "";
    if (!text) {
      v22Toast("Nessun recap da copiare: aggiorna le statistiche.",
        true);
      return;
    }
    v22CopyText(recapEl.value,
      "Recap copiato: incollalo dove vuoi mandarlo al gruppo.");
  });
  v22RenderAll();
  if (typeof window !== "undefined") {
    window.__braciereV22B = {
      render: v22RenderAll,
      sanitizePrep: v22SanitizePrep,
      defaultPrep: v22DefaultPrep,
      sessionStats: v22SessionStats,
      statsRecapText: v22StatsRecapText
    };
  }
}

if (typeof document !== "undefined" &&
    typeof window !== "undefined" &&
    !window.__BRACIERE_PLAYER_MODE__) {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", v22InitPrepRecap);
  } else {
    v22InitPrepRecap();
  }
}

