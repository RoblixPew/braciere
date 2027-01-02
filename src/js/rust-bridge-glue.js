/* Braciere — glue del crate ponte Rust/WASM (crates/braciere-bridge,
 * pivot 5.0 «UI 4.3 identica, Rust sotto»).
 *
 * Superficie JSON-in/JSON-out (bc_call) sopra l'ABI bc_* 4.3. Ogni
 * operazione ha un flag proprio: flag spento, WASM assente o errore
 * del ponte => fallback JS 4.3 identico, mai rompere web/telefono.
 * Flag: BraciereBridge.flags / .setFlag(nome, on); override prima del
 * caricamento con window.__BRACIERE_BRIDGE_FLAGS = { nome: false }.
 * Stato: .ready (Promise<bool>), .usingWasm (bool, dopo ready).
 * Prima di ready le chiamate sincrone usano il fallback (esatto per
 * concentrazione/codice/seme; media formula resta null come in 4.3).
 *
 * Blocco net (docs/pivot/blocco-net.md): BraciereBridge.net espone
 * motore sessione sincrono/protocollo v5/crypto E2E/vista sanificata
 * di braciere-net dietro flag `netV5`, SPENTO di default: flag spento
 * o WASM assente => ogni operazione net ritorna null e la sessione
 * resta quella PeerJS 4.3 esistente, UI identica. Percorso utente
 * diretto zero-config (WebRTC, PeerJS solo segnalazione, STUN solo
 * scoperta; nessun relay da configurare): decisioni nel motore
 * Rust, trasporto guidato da questa colla. La derivazione stato
 * host (net.hostDeriva) e' pura e risponde anche a flag spento.
 */
(function () {
  "use strict";
  var exportsWasm = null;
  var memory = null;

  var flags = {
    concentrazioneCd: true,
    formulaValida: true,
    formulaMedia: true,
    codiceSessione: true,
    sottoDaSeme: true,
    /* blocco data: parse/migrazione .braciere + salvataggio 4.x */
    campagnaData: true,
    /* blocco net: sessione v5 (motore Rust) dietro flag, spento di
     * default finche' resa snapshot v5/prova su reti diverse non
     * sono reali: fallback = sessione diretta PeerJS esistente. */
    netV5: false
  };
  var override = (typeof window !== "undefined" &&
    window.__BRACIERE_BRIDGE_FLAGS) || {};
  Object.keys(flags).forEach(function (k) {
    if (k in override) flags[k] = !!override[k];
  });

  /* ---------- fallback JS 4.3 (identici, dichiarati) ---------- */
  function fallbackFormulaValid(s) {
    return /^\s*\d*d\d+(kh|kl)?\d*(\s*[+-]\s*(\d*d\d+(kh|kl)?\d*|\d+))*\s*$/i
      .test(String(s || ""));
  }
  function fallbackConcentrationDc(damage) {
    return Math.max(10, Math.floor(damage / 2));
  }
  function fallbackSessionCodeValid(s) {
    return /^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/i.test(String(s || "").trim());
  }
  /* SplitMix64 + FNV-1a identici al core Rust: fallback esatto. */
  function fallbackSeededBelow(seed, n) {
    if (typeof BigInt === "undefined" || !(n > 0)) return n > 0 ? null : 0;
    var M = (1n << 64n) - 1n;
    var h = 0xcbf29ce484222325n;
    var bytes = new TextEncoder().encode(String(seed || ""));
    for (var i = 0; i < bytes.length; i++) {
      h ^= BigInt(bytes[i]);
      h = (h * 0x100000001b3n) & M;
    }
    var state = (h ^ 0x9E3779B97F4A7C15n) & M;
    state = (state + 0x9E3779B97F4A7C15n) & M;
    var z = state;
    z = ((z ^ (z >> 30n)) * 0xBF58476D1CE4E5B9n) & M;
    z = ((z ^ (z >> 27n)) * 0x94D049BB133111EBn) & M;
    z = z ^ (z >> 31n);
    return Number(z % BigInt(n >>> 0));
  }

  /* ---------- campagna .braciere: fallback JS del contratto data ----
   * Specchio di crates/braciere-data (stessi formati letti, stessi
   * extra preservati, stessi messaggi 4.3): gira se il flag e' spento
   * o il WASM non c'e', cosi' aprire/salvare non si rompe mai e i
   * campi sconosciuti si preservano in entrambi i percorsi. Le liste
   * campi devono coincidere con CAMPI_NOTI/CAMPI_RUNTIME/
   * CAMPI_ENVELOPE_NOTI in formato.rs (test di parita'). */
  var CAMPI_NOTI = ["v", "characters", "selectedId", "map",
    "baseBackup", "drawing", "grid", "adv", "history", "diceSet",
    "diceCustom", "spellFavs", "autosaveOn", "diceSound", "diceShake",
    "initiative", "sessionNotes", "diary", "prep", "homebrewSpells",
    "tables", "effects", "campaignName", "monsters",
    "selectedMonsterId", "npcs", "selectedNpcId", "handouts",
    "factions", "loot", "clock", "creatures", "fog", "templates",
    "dmPins", "maps", "currentMapId", "unit", "encounter",
    "campiSconosciuti50"];
  var CAMPI_RUNTIME = ["scene", "activeFloorId"];
  var CAMPI_ENVELOPE_NOTI = ["app", "formatVersion", "name", "savedAt",
    "state", "format", "version", "appVersion"];
  function setOwn(obj, k, v) {
    /* __proto__ & co. da file ostile: proprieta' propria, mai prototipo */
    Object.defineProperty(obj, k, { value: v, enumerable: true,
      writable: true, configurable: true });
  }
  function extraDi(obj, noti, runtime) {
    var out = {};
    Object.keys(obj || {}).forEach(function (k) {
      if (noti.indexOf(k) < 0 && (!runtime || runtime.indexOf(k) < 0))
        setOwn(out, k, obj[k]);
    });
    return out;
  }
  function messaggioErroreCampagna(codice, dettaglio) {
    switch (codice) {
      case "json_non_valido":
        return "Il file non è un JSON leggibile: non sembra una " +
          "campagna di Braciere.";
      case "vuoto":
        return "Il file è vuoto o non contiene una campagna di Braciere.";
      case "versione_illeggibile":
        return "File .braciere danneggiato: versione del formato " +
          "illeggibile.";
      case "versione_futura":
        return "Questa campagna usa un formato più recente (versione " +
          dettaglio + "): aggiorna Braciere per aprirla.";
      case "senza_stato":
        return "File .braciere danneggiato: manca lo stato della campagna.";
      case "troppo_grande":
        return "File .braciere troppo grande (oltre 50 MB): " +
          "non sembra una campagna di Braciere.";
      default:
        return "File non riconosciuto: serve un file .braciere o un " +
          "vecchio export di Braciere.";
    }
  }
  function erroreCampagna(codice, dettaglio) {
    return { errore: codice, dettaglio: dettaglio || "",
      messaggio: messaggioErroreCampagna(codice, dettaglio) };
  }
  function fallbackCampagnaLeggi(testo) {
    var raw = String(testo == null ? "" : testo);
    if (raw.length > 50 * 1024 * 1024)
      return erroreCampagna("troppo_grande", String(raw.length));
    if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1);
    if (!raw.trim()) return erroreCampagna("vuoto", "");
    var data;
    try { data = JSON.parse(raw); }
    catch (e) { return erroreCampagna("json_non_valido", ""); }
    if (!data || typeof data !== "object" || Array.isArray(data))
      return erroreCampagna("vuoto", "");
    if (data.kind === "personaggio" && data.character)
      return { kind: "personaggio", character: data.character };
    function campagna(stato, formato, nome, envelope) {
      return { kind: "campagna",
        name: String(nome || stato.campaignName || "Campagna"),
        nome: String(nome || stato.campaignName || "Campagna"),
        formato: formato, state: stato, stato: stato,
        extraStato: extraDi(stato, CAMPI_NOTI, CAMPI_RUNTIME),
        extraEnvelope: envelope
          ? extraDi(envelope, CAMPI_ENVELOPE_NOTI, null) : {} };
    }
    if (data.format === "braciere") {
      if (typeof data.version === "number" && data.version > 1)
        return erroreCampagna("versione_futura", String(data.version));
      if (data.version === 1 && data.state &&
          typeof data.state === "object" && !Array.isArray(data.state))
        return campagna(data.state, "envelope-5.0", data.name, data);
      if (data.version === 1) return erroreCampagna("senza_stato", "");
      return erroreCampagna("non_riconosciuto", "");
    }
    if (data.app === "braciere" && "formatVersion" in data) {
      if (typeof data.formatVersion !== "number" ||
          !isFinite(data.formatVersion))
        return erroreCampagna("versione_illeggibile", "");
      if (data.formatVersion > 1)
        return erroreCampagna("versione_futura",
          String(data.formatVersion));
      if (!data.state || !Array.isArray(data.state.characters))
        return erroreCampagna("senza_stato", "");
      return campagna(data.state, "4.3",
        data.name || "Campagna", data);
    }
    if (data.state && Array.isArray(data.state.characters))
      return campagna(data.state, "legacy",
        data.name || data.state.campaignName || "Campagna importata",
        data);
    if (Array.isArray(data.characters))
      return campagna(data, "legacy",
        data.campaignName || "Campagna importata", null);
    var noti = CAMPI_NOTI.filter(function (c) { return c in data; });
    if (noti.length >= 2)
      return campagna(data, "legacy",
        data.campaignName || "Campagna importata", null);
    return erroreCampagna("non_riconosciuto", "");
  }
  function fallbackCampagnaScrivi4x(opts) {
    var stato = {};
    Object.keys(opts.stato || {}).forEach(function (k) {
      if (k === "campiSconosciuti50" ||
          CAMPI_RUNTIME.indexOf(k) >= 0) return;
      setOwn(stato, k, opts.stato[k]);
    });
    Object.keys(opts.extraStato || {}).forEach(function (k) {
      if (k === "campiSconosciuti50" ||
          CAMPI_RUNTIME.indexOf(k) >= 0 || k in stato) return;
      setOwn(stato, k, opts.extraStato[k]);
    });
    var envelope = { app: "braciere", formatVersion: 1,
      name: opts.nome || "Campagna senza nome",
      savedAt: opts.salvatoIl || "" };
    Object.keys(opts.extraEnvelope || {}).forEach(function (k) {
      if (CAMPI_ENVELOPE_NOTI.indexOf(k) >= 0) return;
      setOwn(envelope, k, opts.extraEnvelope[k]);
    });
    envelope.state = stato;
    return JSON.stringify(envelope, null, opts.indentato ? 2 : 0);
  }

  /* ---------- trasporto JSON sul ponte ---------- */
  function callEnvelope(op, payload) {
    if (!exportsWasm) return null;
    var enc = new TextEncoder();
    var opBytes = enc.encode(op);
    var inBytes = enc.encode(JSON.stringify(payload || {}));
    var opPtr = exportsWasm.bc_alloc(opBytes.length);
    var inPtr = exportsWasm.bc_alloc(inBytes.length);
    if (!opPtr || !inPtr) {
      if (opPtr) exportsWasm.bc_free(opPtr, opBytes.length);
      if (inPtr) exportsWasm.bc_free(inPtr, inBytes.length);
      return null;
    }
    try {
      /* memory.buffer va riletto: bc_alloc puo' far crescere la memoria */
      new Uint8Array(memory.buffer, opPtr, opBytes.length).set(opBytes);
      new Uint8Array(memory.buffer, inPtr, inBytes.length).set(inBytes);
      var okFlag = exportsWasm.bc_call(
        opPtr, opBytes.length, inPtr, inBytes.length);
      var outBytes = new Uint8Array(
        memory.buffer, exportsWasm.bc_result_ptr(),
        exportsWasm.bc_result_len()).slice();
      var envelope = JSON.parse(new TextDecoder().decode(outBytes));
      if (!envelope || typeof envelope.ok !== "boolean") return null;
      if (!okFlag && envelope.ok) return null;
      return envelope;
    } catch (e) {
      return null;
    } finally {
      exportsWasm.bc_free(opPtr, opBytes.length);
      exportsWasm.bc_free(inPtr, inBytes.length);
    }
  }
  function callRaw(op, payload) {
    var envelope = callEnvelope(op, payload);
    return envelope && envelope.ok ? envelope.valore : null;
  }

  function normalizeDamage(damage) {
    var d = Math.floor(Number(damage));
    return isFinite(d) && d > 0 ? d : 0;
  }

  /* ---------- blocco net: sessione v5 dietro flag netV5 ----------
   * Tutte le operazioni ritornano null con flag spento/WASM assente/
   * errore: il chiamante resta sul percorso PeerJS 4.3 esistente.
   * info/classificaHello/negozia/hostDeriva sono puri (nessuno
   * stato) e rispondono anche a flag spento: hostDeriva e' la
   * macchina a stati anti «forse chiusa» usata dalla scheda
   * Partita anche sul percorso diretto legacy. */
  function netCall(op, payload, sempre) {
    if (!sempre && !flags.netV5) return null;
    return callRaw(op, payload || {});
  }
  /* Adattatore stato app 4.3 -> DTO motore (quadretti, non pixel).
   * Solo campi ammessi: note/diario/seme/nomi veri NON vengono
   * copiati (il ponte Rust li ignorerebbe comunque: doppia difesa).
   * Limiti dichiarati: piano = 0 per il piano attivo, -1 per pedine
   * su altro piano (lo snapshot le filtra); celle nebbia vuote (la
   * nebbia 4.3 e' a operazioni grafiche, non a celle: la vista
   * nebbia piena resta quella dello snapshot legacy finche' il flag
   * e' spento). */
  function netStatoDaApp(state, opts) {
    state = state || {};
    opts = opts || {};
    var grid = (state.grid && state.grid.size) || 50;
    var mappa = state.currentMapId ||
      (state.map && state.map.name) || "mappa";
    var floorId = opts.floorId || "esterno";
    function pedina(o, tipo) {
      var tok = (o && o.token) || {};
      var loc = tok.loc && typeof tok.loc === "object" ? tok.loc : null;
      var x = loc && isFinite(loc.x) ? +loc.x
        : (isFinite(tok.x) ? tok.x : 0);
      var y = loc && isFinite(loc.y) ? +loc.y
        : (isFinite(tok.y) ? tok.y : 0);
      var altroPiano = loc && loc.floorId && loc.floorId !== floorId;
      return {
        id: String(o.id || ""), nome: String(o.name || ""),
        tipo: tipo,
        proprietario: tipo === "personaggio" ? String(o.id || "") : null,
        mappa: (loc && loc.mapId) || mappa,
        piano: altroPiano ? -1 : 0,
        x: x / grid, y: y / grid,
        rotazione: tok.rot || 0,
        scala: (tok.scalePct || 100) / 100,
        pv: Math.round(o.hp || 0), pv_max: Math.round(o.hpMax || 0),
        condizioni: Array.isArray(o.conditions) ? o.conditions.slice() : [],
        nascosta: o.visible === false,
        sotto_nebbia: false
      };
    }
    var pedine = (state.characters || []).map(function (c) {
      return pedina(c, "personaggio");
    }).concat((state.creatures || []).map(function (c) {
      return pedina(c, "creatura");
    })).filter(function (p) { return p.id; });
    var porte = ((state.drawing && state.drawing.objects) || [])
      .filter(function (o) { return o && o.type === "porta" && o.id; })
      .map(function (o) {
        return { id: String(o.id), x: (o.x || 0) / grid,
          y: (o.y || 0) / grid, aperta: !!o.open,
          segreta: !!(o.secret || o.hidden) };
      });
    var iniziativa = state.initiative || {};
    var turnoDi = null;
    (iniziativa.entries || state.initiativeList || []).forEach(function (en) {
      if (en && en.id === iniziativa.activeId)
        turnoDi = en.charId || en.creatureId || null;
    });
    return {
      nome_campagna: state.campaignName || "Campagna",
      mappa: mappa, piano: 0,
      round: iniziativa.round || 1, turno_di: turnoDi,
      pedine: pedine, porte: porte, celle_rivelate: []
    };
  }
  /* Contesto motore legato alla sessione DM esistente (dmSession):
   * creato pigro al primo messaggio v5 con flag acceso, mai a flag
   * spento. I peer v5 ricevono id numerici stabili per connessione;
   * le uscite del motore vengono instradate sul trasporto esistente
   * (PeerJS diretto oggi). */
  function netContestoDm(dmSession, state) {
    if (!flags.netV5 || !exportsWasm || !dmSession) return null;
    if (dmSession._netV5) return dmSession._netV5;
    var creata = netCall("net.dm.nuova", {
      stato: netStatoDaApp(state),
      trasporto_connesso: true, ora_ms: Date.now()
    });
    if (!creata || typeof creata.sessione !== "number") return null;
    dmSession._netV5 = {
      sessione: creata.sessione, prossimoPeer: 1, playerDiPeer: {}
    };
    return dmSession._netV5;
  }
  function netPeerId(ctx, player) {
    if (!player._netV5PeerId) {
      player._netV5PeerId = ctx.prossimoPeer++;
      ctx.playerDiPeer[player._netV5PeerId] = player;
    }
    return player._netV5PeerId;
  }
  function netInviaUscite(ctx, risposta, send) {
    if (!risposta || !Array.isArray(risposta.uscite)) return;
    risposta.uscite.forEach(function (uscita) {
      var bersagli = uscita.a === "peer"
        ? [ctx.playerDiPeer[uscita.peer]]
        : Object.keys(ctx.playerDiPeer).map(function (k) {
            return ctx.playerDiPeer[k];
          });
      bersagli.forEach(function (player) {
        if (!player) return;
        if (typeof send === "function") send(player, uscita.messaggio);
        if (uscita.chiudi && player.conn) {
          try { player.conn.close(); } catch (e) {}
        }
      });
    });
  }
  var netApi = {
    attivo: function () { return !!flags.netV5 && !!exportsWasm; },
    info: function () { return netCall("net.info", {}, true); },
    /* Stato host unico da ack/eta' (Rust): input
     * {locale, ackStato, ackEtaMs, sondaInCorso, sondaFallita};
     * null se WASM assente (fallback JS identico in session-core). */
    hostDeriva: function (input) {
      input = input || {};
      return netCall("net.host.deriva", {
        locale: input.locale || null,
        ack_stato: input.ackStato || null,
        ack_eta_ms: (typeof input.ackEtaMs === "number")
          ? Math.max(0, Math.floor(input.ackEtaMs)) : null,
        sonda_in_corso: !!input.sondaInCorso,
        sonda_fallita: !!input.sondaFallita
      }, true);
    },
    classificaHello: function (messaggio) {
      return netCall("net.classifica_hello",
        { messaggio: messaggio }, true);
    },
    negozia: function (protocollo, protocolloMin, capacita) {
      return netCall("net.negozia", { protocollo: protocollo,
        protocollo_min: protocolloMin, capacita: capacita || [] }, true);
    },
    invitoNuova: function (baseUrl) {
      return netCall("net.invito.nuova",
        { base_url: String(baseUrl || "") });
    },
    statoDaApp: netStatoDaApp,
    dmNuova: function (stato, opts) {
      opts = opts || {};
      return netCall("net.dm.nuova", { stato: stato,
        config: opts.config,
        trasporto_connesso: !!opts.trasportoConnesso,
        ora_ms: Date.now() });
    },
    dmStato: function (sessione, stato) {
      return netCall("net.dm.stato", { sessione: sessione,
        stato: stato, ora_ms: Date.now() });
    },
    dmGestisci: function (sessione, peer, messaggio) {
      return netCall("net.dm.gestisci", { sessione: sessione,
        peer: peer, messaggio: messaggio, ora_ms: Date.now() });
    },
    dmGestisciLegacy: function (sessione, peer, legacy, contesto) {
      return netCall("net.dm.gestisci_legacy", { sessione: sessione,
        peer: peer, legacy: legacy, contesto: contesto || {},
        ora_ms: Date.now() });
    },
    /* Scheda Partita: azione = approva|spettatore|banna|espelli. */
    dmControllo: function (sessione, peer, azione) {
      return netCall("net.dm.controllo", { sessione: sessione,
        peer: peer, azione: azione, ora_ms: Date.now() });
    },
    dmPermessi: function (sessione, peer, permessi) {
      return netCall("net.dm.permessi", { sessione: sessione,
        peer: peer, permessi: permessi, ora_ms: Date.now() });
    },
    dmComando: function (sessione, comando, campi) {
      var payload = { sessione: sessione, comando: comando,
        ora_ms: Date.now() };
      Object.keys(campi || {}).forEach(function (k) {
        payload[k] = campi[k];
      });
      return netCall("net.dm.comando", payload);
    },
    dmPartita: function (sessione) {
      return netCall("net.dm.partita", { sessione: sessione,
        ora_ms: Date.now() });
    },
    canaleNuovo: function (codice, chiaveFragment) {
      return netCall("net.canale.nuovo", { codice: codice,
        chiave_fragment: chiaveFragment || null });
    },
    canaleSigilla: function (canale, messaggio) {
      return netCall("net.canale.sigilla", { canale: canale,
        messaggio: messaggio });
    },
    canaleApri: function (canale, frame) {
      return netCall("net.canale.apri", { canale: canale,
        frame: frame });
    },
    vistaNuova: function () { return netCall("net.vista.nuova", {}); },
    vistaApplica: function (vista, messaggio) {
      return netCall("net.vista.applica", { vista: vista,
        messaggio: messaggio });
    },
    chiudi: function (maniglie) {
      return netCall("net.chiudi", maniglie || {});
    },
    /* Gancio DM (09-dm.js): messaggio v5 ({tipo:…}) sul trasporto
     * esistente. Ritorna true se gestito dal motore; false = percorso
     * legacy 4.3 intatto (flag spento, messaggio v1, WASM assente). */
    gestisciDm: function (dmSession, player, data, send, state) {
      if (!data || typeof data.tipo !== "string") return false;
      var ctx = netContestoDm(dmSession, state);
      if (!ctx) return false;
      /* Stato fresco prima di decidere (pedine/porte correnti). */
      netCall("net.dm.stato", { sessione: ctx.sessione,
        stato: netStatoDaApp(state), ora_ms: Date.now() });
      var risposta = netApi.dmGestisci(
        ctx.sessione, netPeerId(ctx, player), data);
      if (!risposta) return false;
      netInviaUscite(ctx, risposta, send);
      return true;
    },
    /* Gancio scheda Partita esistente (approva da scelta personaggio,
     * Espelli = banna): agisce solo se un contesto v5 esiste gia',
     * mai crea motore per un peer legacy. */
    controlloPartita: function (dmSession, player, azione, send) {
      if (!flags.netV5 || !dmSession || !dmSession._netV5 ||
          !player || !player._netV5PeerId) return false;
      var ctx = dmSession._netV5;
      var risposta = netApi.dmControllo(
        ctx.sessione, player._netV5PeerId, azione);
      if (!risposta) return false;
      netInviaUscite(ctx, risposta, send);
      return true;
    },
    chiudiSessione: function (dmSession) {
      if (!dmSession || !dmSession._netV5) return false;
      netCall("net.chiudi",
        { sessione: dmSession._netV5.sessione }, true);
      dmSession._netV5 = null;
      return true;
    }
  };

  var api = {
    usingWasm: false,
    flags: flags,
    setFlag: function (name, on) {
      if (name in flags) flags[name] = !!on;
      return flags[name];
    },
    /* Chiamata generica al ponte: valore JSON o null (fallback a carico
     * del chiamante). Le operazioni tipizzate sotto hanno gia' flag e
     * fallback propri: preferirle. */
    call: function (op, payload) { return callRaw(op, payload); },
    concentrationDc: function (damage) {
      var d = normalizeDamage(damage);
      if (flags.concentrazioneCd) {
        var v = callRaw("concentrazione.cd", { danno: d });
        if (v && typeof v.cd === "number") return v.cd;
      }
      return fallbackConcentrationDc(d);
    },
    formulaValid: function (s) {
      if (flags.formulaValida) {
        var v = callRaw("formula.valida", { formula: String(s || "") });
        if (v && typeof v.valida === "boolean") return v.valida;
      }
      return fallbackFormulaValid(s);
    },
    formulaMean: function (s) {
      if (flags.formulaMedia) {
        var v = callRaw("formula.media", { formula: String(s || "") });
        if (v && typeof v.media_x100 === "number") return v.media_x100 / 100;
        if (exportsWasm) return null; /* formula non valida: come 4.3 */
      }
      return null; // media esatta solo dal nucleo Rust (4.3)
    },
    sessionCodeValid: function (s) {
      if (flags.codiceSessione) {
        var v = callRaw("sessione.codice_valido", { codice: String(s || "") });
        if (v && typeof v.valido === "boolean") return v.valido;
      }
      return fallbackSessionCodeValid(s);
    },
    seededBelow: function (seed, n) {
      var nn = n >>> 0;
      if (flags.sottoDaSeme) {
        var v = callRaw("generatori.sotto_da_seme",
          { seme: String(seed || ""), n: nn });
        if (v && typeof v.valore === "number") return v.valore;
      }
      return fallbackSeededBelow(seed, nn);
    },
    /* Campagna .braciere (blocco data): parse tollerante con extra
     * preservati; salvataggio ancora formato 4.x. Ritorna sempre un
     * oggetto: {kind,...} oppure {errore, dettaglio, messaggio} con
     * messaggio identico alla 4.3. Flag spento/WASM assente/errore
     * di trasporto => fallback JS specchio del contratto Rust. */
    campagnaLeggi: function (testo) {
      if (flags.campagnaData) {
        var envelope = callEnvelope("campagna.leggi",
          { testo: String(testo == null ? "" : testo) });
        if (envelope && envelope.ok) {
          var v = envelope.valore;
          /* alias 4.3 per i consumatori esistenti */
          if (v.kind === "campagna") { v.name = v.nome; v.state = v.stato; }
          return v;
        }
        if (envelope && !envelope.ok)
          return erroreCampagna(envelope.errore, envelope.dettaglio);
      }
      return fallbackCampagnaLeggi(testo);
    },
    campagnaScrivi4x: function (opts) {
      opts = opts || {};
      if (!opts.stato || typeof opts.stato !== "object") return null;
      if (flags.campagnaData) {
        var v = callRaw("campagna.scrivi_4x", {
          nome: String(opts.nome || ""),
          salvatoIl: String(opts.salvatoIl || ""),
          stato: opts.stato,
          extraStato: opts.extraStato || {},
          extraEnvelope: opts.extraEnvelope || {},
          indentato: opts.indentato !== false
        });
        if (v && typeof v.contenuti === "string") return v.contenuti;
      }
      return fallbackCampagnaScrivi4x(opts);
    },
    /* Liste campi del contratto data (parita' con formato.rs). */
    campiCampagna: { noti: CAMPI_NOTI, runtime: CAMPI_RUNTIME,
      envelopeNoti: CAMPI_ENVELOPE_NOTI },
    /* Blocco net: sessione v5 dietro flag netV5 (spento = PeerJS 4.3). */
    net: netApi
  };

  /* Import WASM per getrandom/wasm_js (blocco net): il modulo grezzo
   * importa le funzioni placeholder di wasm-bindgen; senza CLI
   * wasm-bindgen le forniamo qui. L'unica vera e' getRandomValues
   * (crypto.getRandomValues sulla memoria del modulo, riletta a ogni
   * chiamata); le altre sono contabilita' externref che nel percorso
   * di successo non viene chiamata. Senza WebCrypto (contesto non
   * sicuro, es. pagina http su LAN) l'errore va nello store eccezioni
   * e getrandom fallisce come valore: core/data restano attivi, le
   * sole operazioni net con entropia ritornano null (fallback). */
  var heapWasm = [undefined, null, true, false];
  function importiWasm(modulo) {
    var placeholder = {}, xform = {};
    WebAssembly.Module.imports(modulo).forEach(function (imp) {
      var dest = imp.module === "__wbindgen_externref_xform__"
        ? xform : placeholder;
      if (imp.name.indexOf("__wbg_getRandomValues") === 0) {
        dest[imp.name] = function (ptr, len) {
          try {
            var cryptoObj = (typeof window !== "undefined" &&
              window.crypto) ||
              (typeof globalThis !== "undefined" && globalThis.crypto);
            if (!cryptoObj || !cryptoObj.getRandomValues)
              throw new Error("WebCrypto assente");
            cryptoObj.getRandomValues(
              new Uint8Array(memory.buffer, ptr, len));
          } catch (e) {
            if (exportsWasm && exportsWasm.__wbindgen_exn_store)
              exportsWasm.__wbindgen_exn_store(heapWasm.push(e) - 1);
            else throw e;
          }
        };
      } else if (imp.name === "__wbindgen_object_drop_ref") {
        dest[imp.name] = function (i) {
          if (i >= 4) heapWasm[i] = undefined;
        };
      } else {
        /* describe / externref table grow+set_null+statics: nel
         * percorso getrandom di successo non servono valori veri. */
        dest[imp.name] = function () { return 0; };
      }
    });
    return { "__wbindgen_placeholder__": placeholder,
      "__wbindgen_externref_xform__": xform };
  }

  api.ready = (async function () {
    try {
      var b64 = window.__BRACIERE_BRIDGE_WASM_B64;
      if (!b64 || typeof WebAssembly === "undefined") return false;
      var bin = atob(b64);
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      var modulo = await WebAssembly.compile(bytes);
      var instance = await WebAssembly.instantiate(
        modulo, importiWasm(modulo));
      var e = instance.exports;
      if (e.bc_abi_version() !== 1 || e.bc_bridge_version() !== 1) {
        return false;
      }
      exportsWasm = e;
      memory = e.memory;
      api.usingWasm = true;
      return true;
    } catch (err) {
      exportsWasm = null;
      api.usingWasm = false;
      return false;
    }
  })();

  window.BraciereBridge = api;
  /* Alias compatibilita' 4.3: stessa API, superficie nuova sotto. */
  window.BraciereRustCore = api;
})();
