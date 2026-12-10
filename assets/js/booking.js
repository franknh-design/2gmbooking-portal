/* =========================================================
   Bestillingsskjema.
   v3.1
   - Innsending kaller ekte /api/submit-booking
   - Overbooking-validering henter ekte tilgjengelighet via
     Api.getAvailability (fjernet siste MockData-avhengighet)
   - Etter vellykket innsending: lås portal, vis takk-skjerm
   - Generisk feilmelding ved feil (peker til telefonsupport)
   ========================================================= */
(function () {
  "use strict";

  function tx(key, vars) { return window.I18n ? window.I18n.t(key, vars) : key; }

  // v3.19.32: tidligere gjester for firmaet — forslag i navnefeltet + autoutfylling
  // av mobil/e-post når et kjent navn velges. Hentes én gang per sidevisning.
  let _guestsPromise = null;
  const _guestsByName = new Map();
  function _normName(v) { return String(v || "").replace(/\s+/g, " ").trim().toLowerCase(); }
  function _loadCompanyGuests() {
    if (_guestsPromise) return _guestsPromise;
    const token = (window.Auth && window.Auth.token) || null;
    if (!token || !window.Api || !window.Api.getCompanyGuests) return Promise.resolve([]);
    _guestsPromise = window.Api.getCompanyGuests(token).then((res) => {
      const guests = (res && res.guests) || [];
      let dl = document.getElementById("company-guest-list");
      if (!dl) { dl = document.createElement("datalist"); dl.id = "company-guest-list"; document.body.appendChild(dl); }
      dl.innerHTML = "";
      guests.forEach((g) => {
        if (!g || !g.name) return;
        _guestsByName.set(_normName(g.name), g);
        const opt = document.createElement("option");
        opt.value = g.name;
        dl.appendChild(opt);
      });
      // v3.19.33: tidligere Prosjektnr/referanser som forslag i #f-project.
      const refs = (res && res.references) || [];
      const proj = document.getElementById("f-project");
      if (proj && refs.length) {
        let rl = document.getElementById("company-ref-list");
        if (!rl) { rl = document.createElement("datalist"); rl.id = "company-ref-list"; document.body.appendChild(rl); }
        rl.innerHTML = "";
        refs.forEach((r) => { const o = document.createElement("option"); o.value = r; rl.appendChild(o); });
        proj.setAttribute("list", "company-ref-list");
      }
      return guests;
    }).catch(() => []);
    return _guestsPromise;
  }

  const Booking = {
    customer: null,
    onLocationChange: null,
    onDateChange: null,

    init({ customer, preferredLocId, onLocationChange, onDateChange }) {
      this.customer = customer;
      this.preferredLocId = preferredLocId || null;
      this.onLocationChange = onLocationChange;
      this.onDateChange = onDateChange;

      this._populateLocations();
      this._wireUp();
      this._prefillProjectNo();
      this._renderGuests(this._getRooms());
      _loadCompanyGuests();
      this._setMinDates();
      this._applyOpenEndedState();
      this._refreshAvailabilityBadge();
    },

    OPEN_ENDED_DAYS: 90,

    // v3.19.11: firmaets standardreferanse (Customer_Tokens.Prosjektnr) som
    // utgangspunkt. Kun når feltet er tomt — kunden skal kunne overstyre per
    // bestilling, og en tom verdi er et gyldig valg de har tatt selv.
    _prefillProjectNo() {
      const el = document.getElementById("f-project");
      if (!el || el.value.trim()) return;
      const def = (this.customer && this.customer.projectNo) || "";
      if (def) el.value = def;
    },

    isOpenEnded() {
      const cb = document.getElementById("f-open-ended");
      return !!(cb && cb.checked);
    },

    _applyOpenEndedState() {
      const open = this.isOpenEnded();
      const toEl = document.getElementById("f-to");
      toEl.disabled = open;
      if (open) toEl.value = "";
    },

    _emitDateChange() {
      this._refreshGuestSummaries();
      this._renderPriceSummary();
      if (typeof this.onDateChange === "function") {
        this.onDateChange(this.getDateRange());
      }
      // v3.9.1: hint kunden om å fylle inn navn når perioden er komplett.
      this._maybeNudgeEmptyGuestName();
    },

    // v3.9.1: når begge datoer er satt (eller fra+open-ended) og første gjest
    // mangler navn → auto-fokus + 2 raske amber pulses som visuell hint.
    // Stjeler ikke fokus hvis kunden er midt i å skrive et annet sted.
    // Re-nudger ikke samme felt innen 5 sek (unngår å mase ved små edits).
    _maybeNudgeEmptyGuestName() {
      const { from, to } = this.getDateRange();
      if (!from) return;
      const openEnded = this.isOpenEnded();
      if (!openEnded && !to) return;
      // Ikke avbryt aktiv input — med mindre fokus ER på datofeltene
      // (i så fall er datovalget akkurat fullført og navne-fokus er trygt).
      const active = document.activeElement;
      if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA")) {
        if (active.id !== "f-from" && active.id !== "f-to") return;
      }
      const rows = document.querySelectorAll("#guests-list .guest-row");
      for (const row of rows) {
        const nameInp = row.querySelector("[data-field='name']");
        if (!nameInp || nameInp.value.trim()) continue;
        // Throttle: ikke re-nudg samme felt innenfor 5 sek
        const lastNudge = Number(nameInp.dataset.nudgedAt || 0);
        if (lastNudge && (Date.now() - lastNudge) < 5000) return;
        nameInp.dataset.nudgedAt = String(Date.now());
        nameInp.classList.add("name-nudge");
        nameInp.focus();
        setTimeout(() => nameInp.classList.remove("name-nudge"), 1200);
        return;
      }
    },

    /**
     * v3.19.15: status for en rigg som ikke er operativ ("kommer"/"stengt"),
     * eller "" når den kan bestilles. Kommer fra Properties.PortalStatus via
     * validate-token.
     */
    locationStatusOf(locId) {
      const map = (this.customer && this.customer.locationStatus) || {};
      return map[String(locId || "").toLowerCase()] || "";
    },

    /**
     * v3.19.21: kunden kjenner ikke «Rigg Botnhågen» — de kjenner adressen.
     * Full postadresse fra SharePoint (Properties.Adress) når vi har den,
     * ellers navnet fra MockData-lista.
     */
    locationLabelOf(locId, fallbackName) {
      const map = (this.customer && this.customer.locationAddress) || {};
      const addr = String(map[String(locId || "").toLowerCase()] || "").trim();
      if (addr) return addr;
      if (fallbackName) return fallbackName;
      const loc = window.MockData && window.MockData.getLocation
        ? window.MockData.getLocation(locId) : null;
      return (loc && loc.name) || String(locId || "");
    },

    _statusLabel(status) {
      return status === "kommer"
        ? (tx("booking.locComing")  || "kommer snart")
        : (tx("booking.locClosed")  || "midlertidig stengt");
    },

    /**
     * Merknad under lokasjonsvelgeren når kunden ikke har én operativ rigg.
     * Settes inn dynamisk så markupen ikke må bære et element som nesten
     * alltid er skjult.
     */
    _renderLocationNote(text) {
      const sel = document.getElementById("f-location");
      if (!sel) return;
      let note = document.getElementById("f-location-note");
      if (!text) { if (note) note.remove(); return; }
      if (!note) {
        note = document.createElement("p");
        note.id = "f-location-note";
        note.className = "hint";
        sel.parentNode.appendChild(note);
      }
      note.textContent = text;
    },

    _populateLocations() {
      const sel = document.getElementById("f-location");
      sel.innerHTML = "";

      const locations = window.MockData.getLocationsForCustomer(this.customer);
      if (locations.length === 0) {
        const opt = document.createElement("option");
        opt.value = "";
        opt.textContent = tx("booking.noLocations");
        sel.appendChild(opt);
        sel.disabled = true;
        return;
      }

      for (const loc of locations) {
        const opt = document.createElement("option");
        opt.value = loc.id;
        // v3.19.15: riggen VISES selv når den ikke er operativ — kunden skal
        // se at den finnes og er på vei — men den kan ikke velges.
        const status = this.locationStatusOf(loc.id);
        const label = this.locationLabelOf(loc.id, loc.name);
        opt.textContent = status
          ? `${label} — ${this._statusLabel(status)}`
          : label;
        opt.disabled = !!status;
        sel.appendChild(opt);
      }

      const open = locations.filter(l => !this.locationStatusOf(l.id));
      if (!open.length) {
        // Ingen operativ rigg for denne kunden. La lista stå synlig, men
        // steng valget så skjemaet ikke kan sendes.
        sel.disabled = true;
        this._renderLocationNote(tx("booking.locNoneOpen")
          || "Ingen av lokasjonene dine er klare for bestilling ennå.");
        return;
      }
      sel.disabled = false;
      this._renderLocationNote(
        open.length < locations.length
          ? (tx("booking.locSomeClosed") || "Lokasjoner som ikke er operative ennå kan ikke bestilles.")
          : ""
      );

      // v3.8.7: sett foretrukket default (typisk Rigg 44, valgt i app.js).
      // v3.19.15: aldri stå igjen med en ikke-operativ rigg som valgt verdi.
      const preferred = (this.preferredLocId && open.some(l => l.id === this.preferredLocId))
        ? this.preferredLocId
        : open[0].id;
      sel.value = preferred;
    },

    getSelectedLocationId() {
      return document.getElementById("f-location").value || null;
    },

    /**
     * Sett dato-feltene programmatisk.
     * Pass undefined for å la et felt være urørt; "" eller null for å tømme.
     */
    setDateRange(fromIso, toIso) {
      const fromEl = document.getElementById("f-from");
      const toEl   = document.getElementById("f-to");
      if (fromIso !== undefined) fromEl.value = fromIso || "";
      if (toIso   !== undefined) toEl.value   = toIso   || "";
      // Hold til-dato sin min-attributt i synk slik at manuell redigering oppfører seg likt
      toEl.min = fromEl.value || "";
      this._refreshAvailabilityBadge();
      this._refreshGuestSummaries();
    },

    getDateRange() {
      return {
        from: document.getElementById("f-from").value || null,
        to:   document.getElementById("f-to").value || null
      };
    },

    _wireUp() {
      const locEl    = document.getElementById("f-location");
      const fromEl   = document.getElementById("f-from");
      const toEl     = document.getElementById("f-to");
      const roomsEl  = document.getElementById("f-rooms");
      const minus    = document.getElementById("rooms-minus");
      const plus     = document.getElementById("rooms-plus");
      const form     = document.getElementById("booking-form");
      const openEnd  = document.getElementById("f-open-ended");

      openEnd.addEventListener("change", () => {
        this._applyOpenEndedState();
        this._refreshAvailabilityBadge();
        this._emitDateChange();
      });

      locEl.addEventListener("change", () => {
        if (typeof this.onLocationChange === "function") {
          this.onLocationChange(locEl.value);
        }
        this._refreshAvailabilityBadge();
      });

      fromEl.addEventListener("change", () => {
        // Hold til-dato >= fra-dato
        if (toEl.value && toEl.value < fromEl.value) {
          toEl.value = fromEl.value;
        }
        toEl.min = fromEl.value || "";
        this._refreshAvailabilityBadge();
        this._emitDateChange();
      });

      toEl.addEventListener("change", () => {
        this._refreshAvailabilityBadge();
        this._emitDateChange();
      });

      minus.addEventListener("click", () => this._stepRooms(-1));
      plus.addEventListener("click",  () => this._stepRooms(+1));
      roomsEl.addEventListener("change", () => {
        const n = this._clampRooms(parseInt(roomsEl.value, 10) || 1);
        roomsEl.value = String(n);
        this._renderGuests(n);
      });

      form.addEventListener("submit", (e) => {
        e.preventDefault();
        this._submit();
      });
    },

    _setMinDates() {
      const today = new Date();
      const iso = today.toISOString().slice(0, 10);
      document.getElementById("f-from").min = iso;
      document.getElementById("f-to").min = iso;
    },

    _stepRooms(delta) {
      const el = document.getElementById("f-rooms");
      const next = this._clampRooms((parseInt(el.value, 10) || 1) + delta);
      el.value = String(next);
      this._renderGuests(next);
    },

    // v3.19.43: ingen sperre per firma — taket er serverens sikkerhetsgrense
    // (MAX_GUESTS_PER_BOOKING = 50 i submit-booking.js).
    _clampRooms(n) {
      if (isNaN(n)) n = 1;
      return Math.max(1, Math.min(50, n));
    },

    _getRooms() {
      return this._clampRooms(parseInt(document.getElementById("f-rooms").value, 10) || 1);
    },

    _renderGuests(count) {
      const list = document.getElementById("guests-list");

      // Behold tidligere data per gjest når antallet endrer seg
      const existing = {};
      list.querySelectorAll(".guest-row").forEach((row) => {
        const idx = row.dataset.guestIdx;
        existing[idx] = {
          name: row.querySelector("[data-field='name']").value,
          phone: (row.querySelector("[data-field='phone']") || {}).value || "",
          email: (row.querySelector("[data-field='email']") || {}).value || "",
          from: row.querySelector("[data-field='from']").value,
          to: row.querySelector("[data-field='to']").value,
          openEnded: row.querySelector("[data-field='openEnded']").checked,
          expanded: row.classList.contains("is-expanded")
        };
      });

      list.innerHTML = "";
      for (let i = 1; i <= count; i++) {
        list.appendChild(this._buildGuestRow(i, existing[String(i)] || {}, count));
      }
      this._refreshGuestSummaries();
      // v3.16.9: med kun 1 rom finnes ingen fellesperiode å avvike fra — skjul
      // hjelpeteksten + mobil-knappen som refererer «Avvikende datoer».
      const _single = count <= 1;
      const _hint = document.querySelector(".guests-hint");
      if (_hint) _hint.hidden = _single;
      const _mDev = document.getElementById("m-deviating-link");
      if (_mDev) _mDev.hidden = _single;
      // Rom-antall påvirker både rad-antall og pris (rom × natt + utvask/gjest).
      this._renderPriceSummary();
    },

    _buildGuestRow(idx, prev, count) {
      const row = document.createElement("div");
      row.className = "guest-row";
      row.dataset.guestIdx = String(idx);

      // hasOwn er rent avledet av om noen av feltene har verdi.
      // expanded er en separat visuell tilstand — panelet kan være kollapset
      // selv om gjesten har egne datoer, så det blir mer oversiktlig.
      const hasOwn = !!(prev.from || prev.to || prev.openEnded);
      // Default: utvid hvis vi rendrer på nytt og brukeren tidligere
      // hadde panelet åpent; eller hvis det er første gang og det
      // allerede ligger verdier inne.
      const expanded = prev.expanded ?? hasOwn;
      if (hasOwn) row.classList.add("has-own-dates");
      if (expanded) row.classList.add("is-expanded");

      // Hovedlinje: nummer + navn + toggle
      const main = document.createElement("div");
      main.className = "guest-row-main";

      const numEl = document.createElement("span");
      numEl.className = "guest-num";
      numEl.textContent = tx("booking.guestRoom", { n: idx });

      // v3.14.0: navn + telefon stables vertikalt i et inputs-wrapper så
      // grid-strukturen (70 / 1fr / auto) holder seg uforandret.
      const inputs = document.createElement("div");
      inputs.className = "guest-inputs";

      const nameEl = document.createElement("input");
      nameEl.type = "text";
      nameEl.placeholder = tx("booking.guestName");
      nameEl.dataset.field = "name";
      nameEl.value = prev.name || "";
      nameEl.required = true;

      // v3.14.2: forfylt "+47 "-prefiks så kunden visuelt skjønner at det
      // skal være norsk nummer. "(Norsk)"-etiketten ligger absolute til
      // høyre i input-en og er alltid synlig — placeholder forsvinner når
      // feltet har innhold, så vi kan ikke stole på den alene.
      const phoneWrap = document.createElement("div");
      phoneWrap.className = "phone-wrap";

      const phoneEl = document.createElement("input");
      phoneEl.type = "tel";
      phoneEl.placeholder = tx("booking.guestPhone");
      phoneEl.dataset.field = "phone";
      phoneEl.value = prev.phone || "";
      phoneEl.autocomplete = "tel";
      phoneEl.inputMode = "tel";
      phoneEl.required = true;
      // v3.16.9: ikke forhåndsfyll "+47" — gjesten kan være utenlandsk. Tom = tom-tilstand.
      const isEffectivelyEmpty = (v) => !/\d/.test(String(v || ""));
      phoneEl.addEventListener("input", () => {
        const v = phoneEl.value.trim();
        if (!v || isEffectivelyEmpty(v)) { phoneEl.classList.remove("invalid"); return; }
        phoneEl.classList.toggle("invalid", !isValidNoPhone(v));
      });
      phoneEl.addEventListener("blur", () => {
        const v = phoneEl.value.trim();
        phoneEl.classList.toggle("invalid", !!v && !isEffectivelyEmpty(v) && !isValidNoPhone(v));
      });
      // Sett cursor etter "+47 " så kunden bare kan begynne å taste sifrene.
      phoneEl.addEventListener("focus", () => {
        if (phoneEl.value === "+47 " || phoneEl.value === "+47") {
          const end = phoneEl.value.length;
          try { phoneEl.setSelectionRange(end, end); } catch (_) {}
        }
      });

      // v3.14.13: "(Norsk)"-hinten fjernet — kunden ser allerede "+47"-prefiks
      // i feltet, og etiketten ble visuelt redundant.
      phoneWrap.append(phoneEl);

      // E-post (valgfritt). Følger samme placement-mønster som phone, men er
      // simpler — ingen prefiks-wrapper, kun input + live regex-validering.
      // Tom verdi er gyldig; en utfylt verdi som ikke matcher regex'en
      // markeres .invalid både underveis (input) og ved blur.
      const emailEl = document.createElement("input");
      emailEl.type = "email";
      emailEl.placeholder = tx("booking.guestEmail");
      emailEl.dataset.field = "email";
      emailEl.value = prev.email || "";
      emailEl.autocomplete = "email";
      emailEl.inputMode = "email";
      const validateEmail = () => {
        const v = emailEl.value.trim();
        if (!v) { emailEl.classList.remove("invalid"); return; }
        emailEl.classList.toggle("invalid", !isValidEmail(v));
      };
      emailEl.addEventListener("input", validateEmail);
      emailEl.addEventListener("blur", validateEmail);

      inputs.append(nameEl, phoneWrap, emailEl);

      // v3.19.32: forslag fra tidligere opphold. Kun tomme felt fylles, så det
      // bestilleren selv har skrevet aldri overskrives.
      nameEl.setAttribute("list", "company-guest-list");
      nameEl.autocomplete = "off";
      const hint = document.createElement("div");
      hint.className = "guest-autofill-hint";
      hint.hidden = true;
      inputs.append(hint);
      const tryAutofill = () => {
        const g = _guestsByName.get(_normName(nameEl.value));
        if (!g) { hint.hidden = true; return; }
        let filled = false;
        const phoneEmpty = !/\d/.test(phoneEl.value || "");
        if (phoneEmpty && g.phone) { phoneEl.value = g.phone; phoneEl.dispatchEvent(new Event("input", { bubbles: true })); filled = true; }
        if (!emailEl.value.trim() && g.email) { emailEl.value = g.email; emailEl.dispatchEvent(new Event("input", { bubbles: true })); filled = true; }
        if (filled) {
          hint.textContent = tx("booking.guestAutofilled", { date: g.lastStay ? g.lastStay.split("-").reverse().join(".") : "" });
          hint.hidden = false;
        }
      };
      nameEl.addEventListener("change", tryAutofill);
      nameEl.addEventListener("input", () => { if (_guestsByName.has(_normName(nameEl.value))) tryAutofill(); });

      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "guest-toggle";
      // v3.16.9: med kun 1 rom finnes ingen «fellesperiode» å avvike fra —
      // skjul «Avvikende datoer».
      toggle.hidden = count <= 1;

      main.append(numEl, inputs, toggle);

      // Sammendrag (vises når panelet er kollapset)
      const summary = document.createElement("p");
      summary.className = "guest-summary";
      summary.dataset.role = "summary";

      // Datopanel
      const dates = document.createElement("div");
      dates.className = "guest-dates";
      dates.hidden = !expanded;

      const fromLabel = document.createElement("label");
      fromLabel.className = "field";
      fromLabel.innerHTML = `<span class="field-label">${tx("booking.from")}</span>`;
      const fromInp = document.createElement("input");
      fromInp.type = "date";
      fromInp.dataset.field = "from";
      fromInp.value = prev.from || "";
      fromLabel.appendChild(fromInp);

      const toLabel = document.createElement("label");
      toLabel.className = "field";
      toLabel.innerHTML = `<span class="field-label">${tx("booking.to")}</span>`;
      const toInp = document.createElement("input");
      toInp.type = "date";
      toInp.dataset.field = "to";
      toInp.value = prev.to || "";
      toLabel.appendChild(toInp);

      const openLabel = document.createElement("label");
      openLabel.className = "checkbox";
      const openInp = document.createElement("input");
      openInp.type = "checkbox";
      openInp.dataset.field = "openEnded";
      openInp.checked = !!prev.openEnded;
      const openText = document.createElement("span");
      openText.textContent = tx("booking.dontKnowOut");
      openLabel.append(openInp, openText);

      const reset = document.createElement("button");
      reset.type = "button";
      reset.className = "guest-reset";
      reset.textContent = tx("booking.useShared");

      dates.append(fromLabel, toLabel, openLabel, reset);

      // Wiring: toggle = ren expand/collapse, ingen sletting av verdier
      toggle.addEventListener("click", () => {
        const exp = !row.classList.contains("is-expanded");
        row.classList.toggle("is-expanded", exp);
        dates.hidden = !exp;
        this._updateGuestRowVisual(row);
      });

      reset.addEventListener("click", () => {
        fromInp.value = "";
        toInp.value = "";
        openInp.checked = false;
        toInp.disabled = false;
        // Kollaps automatisk siden det ikke er noe å vise lenger
        row.classList.remove("is-expanded");
        dates.hidden = true;
        this._updateGuestRowVisual(row);
        this._refreshGuestSummaries();
      });

      const refresh = () => {
        this._applyGuestOpenEnded(row);
        this._updateGuestRowVisual(row);
        this._refreshGuestSummaries();
      };
      fromInp.addEventListener("change", () => {
        if (toInp.value && toInp.value < fromInp.value) toInp.value = fromInp.value;
        toInp.min = fromInp.value || "";
        refresh();
      });
      toInp.addEventListener("change", refresh);
      openInp.addEventListener("change", refresh);

      row.append(main, summary, dates);
      this._applyGuestOpenEnded(row);
      this._updateGuestRowVisual(row);
      return row;
    },

    /**
     * Synkroniserer toggle-knappens tekst og has-own-dates-klassen ut
     * fra om feltene har verdi (semantisk) og om panelet er åpent
     * (visuelt). Skiller bevisst de to dimensjonene.
     */
    _updateGuestRowVisual(row) {
      const fromInp = row.querySelector("[data-field='from']");
      const toInp   = row.querySelector("[data-field='to']");
      const openInp = row.querySelector("[data-field='openEnded']");
      const toggle  = row.querySelector(".guest-toggle");

      const hasOwn   = !!(fromInp.value || toInp.value || openInp.checked);
      const expanded = row.classList.contains("is-expanded");
      row.classList.toggle("has-own-dates", hasOwn);

      const label = hasOwn ? tx("booking.tabOwn") : tx("booking.tabDeviating");
      const arrow = expanded ? "▴" : "▾";
      toggle.textContent = `${label} ${arrow}`;
    },

    _applyGuestOpenEnded(row) {
      const openInp = row.querySelector("[data-field='openEnded']");
      const toInp = row.querySelector("[data-field='to']");
      toInp.disabled = openInp.checked;
      if (openInp.checked) toInp.value = "";
    },

    _refreshGuestSummaries() {
      const { from: topFrom, to: topTo } = this.getDateRange();
      const topOpen = this.isOpenEnded();
      document.querySelectorAll("#guests-list .guest-row").forEach((row) => {
        const sum = row.querySelector("[data-role='summary']");
        const period = this._effectivePeriodForRow(row, topFrom, topTo, topOpen);

        if (period.hasOwn) {
          sum.classList.add("is-custom");
          sum.textContent = tx("booking.summaryOwn", { period: this._formatPeriodNo(period) });
        } else {
          sum.classList.remove("is-custom");
          sum.textContent = topFrom
            ? tx("booking.summaryShared", { period: this._formatPeriodNo(period) })
            : tx("booking.summaryNotPicked");
        }
      });
    },

    _effectivePeriodForRow(row, topFrom, topTo, topOpen) {
      const fromInp = row.querySelector("[data-field='from']");
      const toInp   = row.querySelector("[data-field='to']");
      const openInp = row.querySelector("[data-field='openEnded']");
      // hasOwn er rent avledet fra om feltene har verdi — uavhengig av
      // om panelet er åpent eller ikke.
      const hasOwn = !!(fromInp.value || toInp.value || openInp.checked);

      if (hasOwn) {
        return {
          hasOwn: true,
          from: fromInp.value || null,
          to: openInp.checked ? null : (toInp.value || null),
          openEnded: openInp.checked
        };
      }
      return {
        hasOwn: false,
        from: topFrom || null,
        to: topOpen ? null : (topTo || null),
        openEnded: topOpen
      };
    },

    _formatPeriodNo(period) {
      if (!period.from) return tx("booking.periodNotPicked");
      const fromStr = formatDdMm(period.from);
      if (period.openEnded) return tx("booking.openPeriod", { from: fromStr, days: this.OPEN_ENDED_DAYS });
      if (!period.to) return tx("booking.fromOnly", { from: fromStr });
      return tx("booking.fullPeriod", { from: fromStr, to: formatDdMm(period.to) });
    },

    /**
     * Live pris-estimat under skjemaet (og i mobil-sheet'et). Bruker den
     * flate prisen Calendar.pricing fikk fra availability-API-et. Skjules
     * når det ikke finnes pris, ingen rate, eller perioden er ufullstendig
     * (open-ended eller manglende datoer ⇒ ingen hele netter å regne på).
     */
    _renderPriceSummary() {
      const desktop = document.getElementById("price-summary");
      const mobile  = document.getElementById("m-price-summary");
      const hide = () => {
        [desktop, mobile].forEach(el => {
          if (el) { el.hidden = true; el.innerHTML = ""; }
        });
      };

      const pricing = window.Calendar && window.Calendar.pricing;
      if (!pricing || !(pricing.rate > 0)) return hide();

      const rooms  = this._getRooms();
      const guests = rooms; // 1 gjest pr. rom
      const { from, to } = this.getDateRange();
      const openEnded = this.isOpenEnded();

      // Hele netter mellom fra og til. 0 ved open-ended eller manglende dato.
      let nights = 0;
      if (!openEnded && from && to) {
        nights = Math.round(
          (parseIsoLocal(to) - parseIsoLocal(from)) / (24 * 60 * 60 * 1000)
        );
      }
      if (nights <= 0) return hide();

      const rate        = Math.round(pricing.rate);
      // 1-natt-opphold bruker rabattert utvask-sats; ellers normal sats.
      const normalFee   = Math.round(pricing.checkoutFee || 0);
      const byN = pricing.checkoutFeeByNights || {};
      const checkoutFee = Math.round(
        (byN[nights] != null ? byN[nights]
          : (nights === 1 ? pricing.checkoutFee1 : pricing.checkoutFee)) || 0
      );
      const subtotal    = rooms * nights * rate;
      const utvaskSum   = checkoutFee * guests;
      const totalEx     = subtotal + utvaskSum;
      const totalInc    = Math.round(totalEx * 1.25);

      // v3.14.14: vis rabatt-prosent inline når 1-natts-rabatten faktisk slår
      // inn (checkoutFee1 < normal). Beregner mot normalFee — så kunden ser
      // hvor mye rabatten er verdt uten å gjette.
      const isDiscounted = nights >= 1 && normalFee > 0 && checkoutFee < normalFee;
      const discountPct  = isDiscounted ? Math.round(100 * (normalFee - checkoutFee) / normalFee) : 0;
      const discountSuffix = isDiscounted
        ? ` <span class="ps-discount">(${discountPct}% rabatt, ${nights === 1 ? "1-natts" : nights + "-netters"} opphold)</span>`
        : "";

      const html =
        `<span class="ps-line">${rooms} rom × ${nights} netter × ${formatKr(rate)} kr `
          + `= ${formatKr(subtotal)} kr</span>`
        + `<span class="ps-line">+ utvask ${formatKr(checkoutFee)} kr × ${guests} `
          + `gjest(er) = ${formatKr(utvaskSum)} kr${discountSuffix}</span>`
        + `<span class="ps-total">Total: ${formatKr(totalEx)} kr eks. mva `
          + `· ${formatKr(totalInc)} kr inkl. mva</span>`
        + `<span class="ps-note">Med forbehold om feil. Endelig faktura kan avvike.</span>`;

      [desktop, mobile].forEach(el => {
        if (el) { el.innerHTML = html; el.hidden = false; }
      });
    },

    _refreshAvailabilityBadge() {
      const badge = document.getElementById("avail-badge");
      const locId  = this.getSelectedLocationId();
      const fromEl = document.getElementById("f-from");

      badge.classList.remove("lvl-green", "lvl-amber", "lvl-red");

      if (!locId || !fromEl.value) {
        badge.textContent = tx("booking.pickDate");
        return;
      }

      // Bruk samme cache som kalenderen via window.Api.getAvailability
      // Vi henter måneden valgt fra-dato ligger i, og slår opp eksakt dag.
      const date = new Date(fromEl.value);
      const year  = date.getFullYear();
      const month = date.getMonth();

      // Vis "Henter…" mens vi venter
      badge.textContent = tx("booking.fetching");

      // v3.19.19: er hele perioden valgt, er dag-tallet uinteressant — vi
      // spør bare om rom som er ledige HELE perioden. Sparer én full
      // gjennomlesning av booking-lista, og halverer ventetiden på første
      // datovalg (målt 6,1 s → ~3 s).
      const fullPeriod = this.isOpenEnded()
        || !!document.getElementById("f-to").value;
      if (fullPeriod) {
        this._refreshWholePeriodBadge(locId, fromEl.value, null);
        return;
      }

      window.Api.getAvailability(locId, year, month).then(res => {
        // Brukeren kan ha endret dato eller lokasjon mens vi ventet —
        // sjekk at vi fortsatt viser samme valg
        if (this.getSelectedLocationId() !== locId) return;
        if (fromEl.value !== isoLocal(date)) return;

        // v3.13.x: getAvailability returnerer nå {byDate, pricing} (eller null).
        if (!res) {
          badge.textContent = tx("booking.unknown");
          return;
        }
        const map = res.byDate;

        const entry = map.get(isoLocal(date)) || { available: 0, totalActive: 0 };
        const total = entry.totalActive;
        const available = entry.available;

        let level = "green";
        if (total === 0 || available === 0) level = "red";
        else if (available / total < 0.30) level = "amber";

        const suffix = this.isOpenEnded()
          ? tx("booking.openSuffix", { days: this.OPEN_ENDED_DAYS })
          : "";

        badge.classList.add(`lvl-${level}`);
        if (level === "red") badge.textContent = tx("booking.full") + suffix;
        else if (level === "amber") badge.textContent = tx("booking.fewLeft", { n: available }) + suffix;
        else badge.textContent = tx("booking.nFree", { n: available }) + suffix;
      }).catch(err => {
        // eslint-disable-next-line no-console
        console.error("[BOOKING] availability-feil:", err);
        badge.textContent = tx("booking.unknown");
      });
    },

    /**
     * Overskriver badge-teksten med hele-perioden-tallet når både fra og til
     * (eller open-ended) er satt. Feiler stille: uten svar står dagens tall,
     * og serveren avviser uansett en ikke-leverbar bestilling.
     */
    _refreshWholePeriodBadge(locId, fromIso, fallback) {
      const badge = document.getElementById("avail-badge");
      const open = this.isOpenEnded();
      const toIso = open ? null : (document.getElementById("f-to").value || null);
      const showFallback = () => {
        badge.classList.remove("lvl-green", "lvl-amber", "lvl-red");
        if (!fallback) { badge.textContent = tx("booking.unknown"); return; }
        badge.classList.add(`lvl-${fallback.level}`);
        badge.textContent = fallback.text;
      };
      if (!open && !toIso) { showFallback(); return; }
      if (!window.Api || typeof window.Api.getPeriodAvailability !== "function") {
        showFallback();
        return;
      }

      window.Api.getPeriodAvailability(locId, fromIso, toIso).then(res => {
        if (!res) { showFallback(); return; }
        // Valget kan ha endret seg mens vi ventet.
        if (this.getSelectedLocationId() !== locId) return;
        if (document.getElementById("f-from").value !== fromIso) return;
        const curOpen = this.isOpenEnded();
        const curTo = curOpen ? null : (document.getElementById("f-to").value || null);
        if (curOpen !== open || curTo !== toIso) return;

        const n = res.roomsFreeWholePeriod;
        const rooms = this._getRooms();
        badge.classList.remove("lvl-green", "lvl-amber", "lvl-red");
        const suffix = curOpen ? tx("booking.openSuffix", { days: this.OPEN_ENDED_DAYS }) : "";
        if (n === 0) {
          badge.classList.add("lvl-red");
          badge.textContent = (tx("booking.noneWholePeriod")
            || "Ingen rom ledig hele perioden") + suffix;
        } else if (n < rooms) {
          badge.classList.add("lvl-amber");
          badge.textContent = (tx("booking.someWholePeriod", { n: n, needed: rooms })
            || (n + " av " + rooms + " rom ledig hele perioden")) + suffix;
        } else {
          badge.classList.add(n <= 2 ? "lvl-amber" : "lvl-green");
          badge.textContent = (tx("booking.nFreeWholePeriod", { n: n })
            || (n + " rom ledig hele perioden")) + suffix;
        }
      }).catch(() => { showFallback(); });
    },

    /**
     * Samler gjester med faktisk navn + effektiv periode (faller tilbake
     * til fellesperioden hvis gjesten ikke har egne datoer).
     */
    _collectGuests(topFrom, topTo, topOpen) {
      const rows = document.querySelectorAll("#guests-list .guest-row");
      return Array.from(rows).map((row, i) => {
        const period = this._effectivePeriodForRow(row, topFrom, topTo, topOpen);
        const name = row.querySelector("[data-field='name']").value.trim();
        const phoneRaw = (row.querySelector("[data-field='phone']") || {}).value || "";
        const emailRaw = (row.querySelector("[data-field='email']") || {}).value || "";
        return {
          index: i + 1,
          name,
          phoneRaw: phoneRaw.trim(),
          phone: normalizeNoPhone(phoneRaw),
          email: emailRaw.trim(),
          from: period.from,
          to: period.to,
          openEnded: period.openEnded,
          hasOwnDates: period.hasOwn
        };
      });
    },

    /**
     * Sjekk per-dag etterspørsel mot tilgjengelig kapasitet. For hver dag
     * i unionen av alle gjesters perioder telles antall gjester på huset
     * den dagen. Hvis tallet overstiger ledige rom, registreres mangel.
     * Open-ended-perioder iterereres 90 dager frem.
     *
     * Henter ekte tilgjengelighet via Api.getAvailability (cachet per
     * propertyId+måned). Server-siden gjør sin egen kapasitetssjekk i
     * tillegg, så hvis vi mangler data for en dag (API-feil), skipper vi
     * den her — Frank får uansett varsel hvis det finnes konflikt.
     */
    async _collectShortfalls(locationId, guests) {
      if (!guests.length) return [];
      const periods = guests.map((g) => ({
        from: g.from,
        end:  g.to || addDaysIso(g.from, this.OPEN_ENDED_DAYS - 1),
        guest: g
      }));

      let minFrom = periods[0].from;
      let maxEnd  = periods[0].end;
      for (const p of periods) {
        if (p.from < minFrom) minFrom = p.from;
        if (p.end  > maxEnd)  maxEnd  = p.end;
      }

      const monthsNeeded = new Set();
      for (let d = parseIsoLocal(minFrom); d <= parseIsoLocal(maxEnd); d = addDaysDate(d, 1)) {
        monthsNeeded.add(`${d.getFullYear()}-${d.getMonth()}`);
      }

      const availabilityByDate = new Map();
      await Promise.all(Array.from(monthsNeeded).map(async (key) => {
        const [y, m] = key.split("-").map(Number);
        // v3.13.x: getAvailability returnerer {byDate, pricing} (eller null).
        const res = await window.Api.getAvailability(locationId, y, m);
        const monthMap = res ? res.byDate : null;
        if (monthMap) {
          for (const [iso, info] of monthMap.entries()) {
            availabilityByDate.set(iso, info);
          }
        }
      }));

      const out = [];
      for (let d = parseIsoLocal(minFrom); d <= parseIsoLocal(maxEnd); d = addDaysDate(d, 1)) {
        const iso = isoLocal(d);
        const onSite = periods.filter((p) => iso >= p.from && iso <= p.end);
        const needed = onSite.length;
        if (needed === 0) continue;

        const info = availabilityByDate.get(iso);
        if (!info) continue;

        if (info.available < needed) {
          out.push({
            date: iso,
            available: info.available,
            needed,
            missing: needed - info.available,
            guests: onSite.map((p) => p.guest.name || `Rom ${p.guest.index}`)
          });
        }
      }
      return out;
    },

    async _submit() {
      const msg = document.getElementById("form-message");
      msg.hidden = true;
      msg.classList.remove("is-ok", "is-error");

      const locId    = this.getSelectedLocationId();
      const topFrom  = document.getElementById("f-from").value;
      const topToRaw = document.getElementById("f-to").value;
      const topOpen  = this.isOpenEnded();
      const topTo    = topOpen ? null : (topToRaw || null);
      const rooms    = this._getRooms();
      const guests   = this._collectGuests(topFrom, topTo, topOpen);

      if (!locId) return this._showMsg(tx("booking.errPickLoc"), "error");

      // v3.19.15: riggen er synlig men ikke operativ. Serveren avviser også
      // (409 location_closed) — dette sparer kunden for en runde.
      const locStatus = this.locationStatusOf(locId);
      if (locStatus) {
        return this._showMsg(
          tx("booking.errLocClosed") || "Denne lokasjonen kan ikke bestilles ennå.",
          "error"
        );
      }

      if (guests.some((g) => !g.name)) {
        return this._showMsg(tx("booking.errAllNames"), "error");
      }

      // v3.14.0: telefonvalidering — alle gjester må ha norsk mobil/fasttelefon.
      // v3.14.2: kun "+47 "/"+47" (uten sifre) regnes som tom — gir
      // "fyll inn"-feil, ikke "ugyldig", siden kunden ikke har skrevet noe.
      for (const g of guests) {
        if (!g.phone || /^(\+47|0047|47)?$/.test(g.phone)) {
          this._focusGuestField(g.index, "phone");
          return this._showMsg(tx("booking.errAllPhones"), "error");
        }
        if (!isValidNoPhone(g.phoneRaw)) {
          this._focusGuestField(g.index, "phone");
          return this._showMsg(tx("booking.errPhoneInvalid", { n: g.index, name: g.name }), "error");
        }
      }

      // E-post er valgfritt, men hvis satt må den passere regex'en. Speiler
      // phone-mønsteret men uten "fyll inn"-grenen siden tom verdi er gyldig.
      for (const g of guests) {
        if (g.email && !isValidEmail(g.email)) {
          this._focusGuestField(g.index, "email");
          return this._showMsg(tx("booking.errEmailInvalid", { n: g.index, name: g.name }), "error");
        }
      }

      // Hver gjest må ha en gyldig effektiv periode (egen eller felles)
      for (const g of guests) {
        if (!g.from) {
          const who = g.hasOwnDates
            ? tx("booking.guestRoom", { n: g.index }) + ` («${g.name}»)`
            : tx("booking.sharedPeriod");
          return this._showMsg(tx("booking.errNoFrom", { who }), "error");
        }
        if (!g.openEnded && !g.to) {
          return this._showMsg(tx("booking.errNoTo", { n: g.index, name: g.name }), "error");
        }
        if (g.to && g.to < g.from) {
          return this._showMsg(tx("booking.errBadOrder", { n: g.index, name: g.name }), "error");
        }
      }

      const submitBtn = document.getElementById("submit-btn");
      submitBtn.disabled = true;
      submitBtn.textContent = tx("booking.sending");

      // Sjekk tilgjengelighet per dag basert på hvor mange gjester som er
      // på huset hver dag. Bestillingen blokkeres ikke ved mangel — i
      // stedet bygges advarsel som vises til kunden og legges ved
      // e-postvarselet til Frank.
      // v3.12.6: Hvis shortfall → vis bekreftelse-dialog før submit. Kunde
      // må eksplisitt klikke "Send likevel" for å overstyre. Setter rett
      // forventning: 2GM forsøker å finne løsning, men ikke garantert.
      const shortfalls = await this._collectShortfalls(locId, guests);
      const warning = shortfalls.length
        ? buildWarningMessage(shortfalls)
        : null;
      if (warning) {
        const proceed = await _confirmOverbooking(warning);
        if (!proceed) {
          submitBtn.disabled = false;
          submitBtn.textContent = tx("booking.submit");
          return;
        }
      }

      // Alle bestillinger opprettes som Upcoming + Pending_Confirmation i
      // SharePoint, uavhengig av kapasitet. Frank løser konflikter manuelt
      // ved bekreftelse. Advarselen er rent informasjonell.
      const hasMixedDates = guests.some((g) => g.hasOwnDates);
      const payload = {
        customer: this.customer.id,
        location: locId,
        from: topFrom || null,        // fellesperioden, brukes som default for gjester uten egne datoer
        to: topTo,                    // null ved open-ended → Check_Out = null i SharePoint
        openEnded: topOpen,
        estimatedDays: (topOpen || guests.some((g) => g.openEnded))
          ? this.OPEN_ENDED_DAYS
          : null,
        rooms,
        guests,                       // [{ index, name, from, to, openEnded, hasOwnDates }]
        hasMixedDates,
        status: "Upcoming",           // SharePoint: Status
        pendingConfirmation: true,    // SharePoint: Pending_Confirmation
        shortfalls,                   // [{ date, available, needed, missing, guests:[names] }]
        warning                       // ferdig formatert tekst eller null
      };

      // Bygg gjeste-payload til ekte API. Hver gjest får checkIn/checkOut
      // basert på sin effektive periode (egen eller fellesperioden).
      // E-post sendes med dersom kunden har fylt den ut; tom verdi → null
      // så submit-booking.js slipper å gjette på falsy strings.
      const apiGuests = guests.map(g => ({
        name: g.name,
        phone: g.phone,
        email: g.email || null,
        checkIn: g.from,
        checkOut: g.openEnded ? null : g.to
      }));

      // v3.19.7: kundens eget prosjektnr/ref følger bestillingen inn i
      // Bookings.Prosjektnr (samme kolonne admin fyller manuelt).
      const projEl = document.getElementById("f-project");
      const projectNo = projEl ? String(projEl.value || "").trim().slice(0, 50) : "";

      const res = await window.Api.submitBooking({
        token: window.Auth?.token || null,
        property: locId,
        guests: apiGuests,
        projectNo: projectNo || null
      });

      submitBtn.disabled = false;
      submitBtn.textContent = tx("booking.submit");

      if (res.ok) {
        // v3.8.4: bytt til "Kommende"-filter FØR refresh så den nye bookingen
        // (Status: Upcoming + Pending_Confirmation) er synlig direkte når
        // listen oppdateres — uten denne lander den under default "Aktive"
        // som ikke matcher pending-statusen.
        if (window.MyBookings && typeof window.MyBookings.setFilter === "function") {
          window.MyBookings.setFilter("upcoming");
        }
        // Oppdater "Mine bookinger"-listen så den nye bestillingen vises
        if (window.MyBookings && typeof window.MyBookings.refresh === "function") {
          window.MyBookings.refresh();
        }
        // Lås portalen og vis takk-skjerm
        this._lockPortalAndShowThanks(res.bookingRef, res.capacityWarning || warning);
      } else {
        // eslint-disable-next-line no-console
        console.error("[BOOKING] Innsending feilet:", res);
        // v3.14.15: spesifikke feil-koder fra server (capacity_exceeded /
        // capacity_check_failed) gir tydeligere beskjed enn errGeneric.
        if (res.error === "capacity_exceeded") {
          const worst = res.worst || (res.conflicts && res.conflicts[0]) || {};
          const detail = res.message ||
            (`Bare ${worst.available} ledige, bestilling krever ${worst.needed}.`);
          this._showMsg(
            tx("booking.errCapacityExceeded") || ("Ikke nok ledige rom: " + detail),
            "error"
          );
        } else if (res.error === "no_room_for_whole_period") {
          this._showMsg(
            res.message || tx("booking.errNoRoomWholePeriod")
              || "Ingen rom er ledige hele perioden. Prøv andre datoer.",
            "error"
          );
        } else if (res.error === "location_closed" || res.error === "location_check_failed") {
          this._showMsg(
            tx("booking.errLocClosed") || "Denne lokasjonen kan ikke bestilles ennå.",
            "error"
          );
        } else if (res.error === "capacity_check_failed") {
          this._showMsg(
            tx("booking.errCapacityCheckFailed") || "Kunne ikke verifisere ledighet akkurat nå. Prøv igjen om et øyeblikk.",
            "error"
          );
        } else if (res.error === "too_many_guests") {
          this._showMsg(tx("booking.errTooMany", { max: res.max || 50 }), "error");
        } else if (res.error && res.error.indexOf("guest_") === 0) {
          // v3.19.43: serveren sier hvilken gjest og hva som er galt.
          const n = res.guestIndex || "?";
          const name = res.guestName || "";
          if (res.guestIndex) this._focusGuestField(res.guestIndex, res.error === "guest_invalid_email" ? "email" : (res.error === "guest_invalid_phone" ? "phone" : "name"));
          const key = {
            guest_missing_name: "booking.errSrvName",
            guest_invalid_phone: "booking.errPhoneInvalid",
            guest_invalid_email: "booking.errEmailInvalid",
            guest_invalid_checkin: "booking.errSrvCheckIn",
            guest_invalid_checkout: "booking.errSrvCheckOut",
          }[res.error];
          this._showMsg(key ? tx(key, { n, name }) : tx("booking.errGeneric"), "error");
        } else if (res.error === "property_not_allowed" || res.error === "invalid_property") {
          this._showMsg(tx("booking.errNotAllowed"), "error");
        } else if (res.error === "invalid_token" || res.error === "missing_token") {
          this._showMsg(tx("booking.errSession"), "error");
        } else if (res.error === "save_failed" || res.error === "internal_error") {
          this._showMsg(tx("booking.errSaveFailed"), "error");
        } else {
          this._showMsg(tx("booking.errGeneric") + (res.error ? ` (${res.error})` : ""), "error");
        }
      }
    },

    _showMsg(text, kind) {
      const msg = document.getElementById("form-message");
      msg.textContent = text;
      msg.classList.remove("is-ok", "is-error", "has-warning");
      msg.classList.add(kind === "ok" ? "is-ok" : "is-error");
      msg.hidden = false;
    },

    _showConfirmation(reference, warning) {
      const msg = document.getElementById("form-message");
      msg.classList.remove("is-ok", "is-error", "has-warning");
      msg.classList.add("is-ok");
      msg.innerHTML = "";

      const head = document.createElement("strong");
      head.textContent = `Bestilling mottatt. Referanse: ${reference}`;
      msg.appendChild(head);

      const sub = document.createElement("p");
      sub.className = "form-submsg";
      sub.textContent = "Avventer bekreftelse fra 2GM Eiendom.";
      msg.appendChild(sub);

      if (warning) {
        msg.classList.add("has-warning");
        const warn = document.createElement("p");
        warn.className = "form-warning";
        warn.textContent = warning;
        msg.appendChild(warn);
      }

      msg.hidden = false;
    },

    /**
     * Vellykket innsending: skjul bestillingsskjemaet, vis stor takk-melding
     * med booking-referansen. Kalenderen blir fortsatt synlig (lesetilgang).
     */
    _lockPortalAndShowThanks(bookingRef, warning) {
      // Skjul hele formen
      const form = document.getElementById("booking-form");
      if (form) form.hidden = true;

      // Bytt panel-tittel
      const panelHead = document.querySelector(".panel-form .panel-head");
      if (panelHead) {
        panelHead.innerHTML = `<h2 class="panel-title">${tx("booking.thanksTitle")}</h2>`;
      }

      const panel = document.querySelector(".panel-form");
      if (!panel) return;

      const existing = panel.querySelector(".thanks-screen");
      if (existing) existing.remove();

      const thanks = document.createElement("div");
      thanks.className = "thanks-screen";
      thanks.innerHTML = `
        <div class="thanks-icon" aria-hidden="true">✓</div>
        <p class="thanks-lead">${tx("booking.thanksLead")}</p>
        <p class="thanks-ref">${tx("booking.thanksRef", { ref: escapeHtml(bookingRef) })}</p>
        <p class="thanks-sub">${tx("booking.thanksSub")}</p>
        ${warning ? `<p class="thanks-warning">${escapeHtml(warning)}</p>` : ""}
        <button type="button" class="thanks-see-booking-btn" id="thanks-see-booking">
          ${escapeHtml(tx("booking.thanksSeeBooking"))}
        </button>
        <button type="button" class="thanks-see-booking-btn" id="thanks-new-booking">
          ${escapeHtml(tx("booking.thanksNewBooking"))}
        </button>
        <p class="thanks-foot">${tx("booking.thanksFoot")}</p>
        <button type="button" class="thanks-close-btn" id="thanks-close">
          ${escapeHtml(tx("booking.close"))}
        </button>
      `;
      panel.appendChild(thanks);

      // v3.12.2: åpne Mine bookinger-panelet via tab-raden (accordion-modus
       // gjør at panelet er kollapset som default — bare scrollIntoView holdt
       // ikke; kunden så bare headeren). Bruker eksisterende portal-nav-knapp
       // så vi får panel-bytte + collapse-de-andre + scroll i én operasjon.
      const seeBtn = thanks.querySelector("#thanks-see-booking");
      if (seeBtn) {
        seeBtn.addEventListener("click", () => {
          const navBtn = document.querySelector('.portal-nav-btn[data-target="mybookings-panel"]');
          if (navBtn) {
            navBtn.click();
            return;
          }
          // Fallback hvis tab-raden ikke finnes (eldre layout).
          const mb = document.getElementById("mybookings-panel");
          if (mb) {
            mb.classList.remove("collapsed");
            if (typeof mb.scrollIntoView === "function") {
              mb.scrollIntoView({ behavior: "smooth", block: "start" });
            }
          }
        });
      }

      // v3.14.4: "Ny bestilling" — full reload tilbakestiller portalen til et
      // friskt skjema. _lockPortalAndShowThanks skjuler #booking-form og bytter
      // panel-tittelen, og det finnes ingen ren invers — reload er sikrest.
      // Token ligger i URL-en, så økten beholdes.
      const newBtn = thanks.querySelector("#thanks-new-booking");
      if (newBtn) {
        newBtn.addEventListener("click", () => { window.location.reload(); });
      }

      // v3.12.12: "Lukk"-knapp kollapser hele Bestilling-seksjonen
      // (kunden klaget over at "Du kan lukke vinduet"-teksten ikke hadde
      // noen knapp). Kunden kan re-åpne via toggle eller +Ny bestilling
      // i top-navet.
      const closeBtn = thanks.querySelector("#thanks-close");
      if (closeBtn) {
        closeBtn.addEventListener("click", () => {
          const section = document.getElementById("bestilling-panel");
          const toggle  = document.getElementById("bestilling-toggle");
          if (section) section.classList.add("collapsed");
          if (toggle)  toggle.setAttribute("aria-expanded", "false");
        });
      }
    }
  };

  // ---------- telefonvalidering (norsk) ----------

  // v3.14.0: norsk telefonnummer.
  // Aksepterer formater som "+47 912 34 567", "0047 91234567", "91234567",
  // "22 12 34 56" osv. Strips bort mellomrom, bindestrek, parenteser før
  // sjekken. Krever 8 sifre med ledende 2-9 (gyldig norsk start: 2-7=fast/
  // service, 4=mobil/IP, 8=spesial, 9=mobil). Tillater +47/0047/47-prefiks.
  function normalizeNoPhone(s) {
    return String(s || "").replace(/[\s\-()./]/g, "");
  }
  // v3.16.9: internasjonalt vennlig (gjester kan være utenlandske) — valgfri +,
  // 6–15 siffer. Speiler isValidPhone i private-/company-sidene.
  function isValidNoPhone(s) {
    const cleaned = normalizeNoPhone(s);
    return /^\+?\d{6,15}$/.test(cleaned);
  }

  // Enkel e-post-regex — bevisst lett (ingen RFC 5322-compliance). Krever
  // ett @-tegn, ingen whitespace, og minst ett punktum i domain-delen. Tom
  // verdi håndteres av kalleren før denne kalles.
  function isValidEmail(s) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s || "").trim());
  }

  // Eksponer for _buildGuestRow's live-validering — moduleskoperte funksjoner
  // er ikke synlige inni metoden via `this`.
  Booking._focusGuestField = function _focusGuestField(idx, field) {
    const row = document.querySelector(`#guests-list .guest-row[data-guest-idx='${idx}']`);
    if (!row) return;
    const el = row.querySelector(`[data-field='${field}']`);
    if (!el) return;
    el.classList.add("invalid");
    if (typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    el.focus();
  };

  // ---------- date- og tekst-hjelpere ----------

  function parseIsoLocal(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  function isoLocal(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function addDaysDate(date, n) {
    const out = new Date(date);
    out.setDate(out.getDate() + n);
    return out;
  }

  function addDaysIso(iso, n) {
    return isoLocal(addDaysDate(parseIsoLocal(iso), n));
  }

  function formatDdMm(iso) {
    return iso.slice(8, 10) + "." + iso.slice(5, 7);
  }

  // nb-NO-formatert heltall (tusenskille), uten "kr"-suffiks — kalleren
  // legger på "kr". Speiler formatKr() i invoices.js.
  function formatKr(amount) {
    return Number(amount).toLocaleString("nb-NO");
  }

  function joinNo(items) {
    const and = ` ${tx("booking.joinAnd")} `;
    if (items.length <= 1) return items.join("");
    if (items.length === 2) return items.join(and);
    return items.slice(0, -1).join(", ") + and + items[items.length - 1];
  }

  /**
   * Liten HTML-escape for å trygt sette inn tekst (bookingRef, warning) i
   * innerHTML uten XSS-risiko, selv om innholdet kommer fra vårt eget API.
   */
  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  /**
   * Bygger advarselsteksten. Grupperer datoer som har samme (available,
   * needed)-kombinasjon, slik at sammenhengende dager med samme
   * kapasitetsbilde slås sammen til én setning.
   */
  function buildWarningMessage(shortfalls) {
    const groups = new Map(); // "avail|needed" → [iso, ...]
    for (const s of shortfalls) {
      const key = `${s.available}|${s.needed}`;
      if (!groups.has(key)) groups.set(key, { available: s.available, needed: s.needed, dates: [] });
      groups.get(key).dates.push(s.date);
    }

    const sentences = Array.from(groups.values())
      .sort((a, b) => a.available - b.available)
      .map((g) => {
        const dates = g.dates.map(formatDdMm);
        return tx("booking.warningSentence", {
          dates: joinNo(dates),
          available: g.available,
          needed: g.needed,
        });
      });

    return `${tx("booking.warningPrefix")} ${sentences.join(" ")} ${tx("booking.warningSuffix")}`;
  }

  // v3.12.6: Bekreftelse-dialog ved kapasitetskonflikt. Kunden får tydelig
  // beskjed om at det ikke er nok ledig nå, men oppfordres til å sende
  // v3.14.15: hard avvisning av overbooking. Tidligere lot vi kunden klikke
  // "Send likevel" som genererte uleverbare bookinger admin måtte rydde i.
  // Nå viser vi bare informasjon + Avbryt-knapp så kunden må redusere antall
  // eller velge en annen periode. Returnerer alltid false så _submit() aborter.
  function _confirmOverbooking(warningText) {
    const leadMsg = tx("booking.overbookingLead") ||
      "Reduser antall rom eller velg en annen periode. Trenger du å bestille flere rom enn det er ledig — ta kontakt med 2GM Eiendom direkte på +47 99 10 10 41.";
    const title = tx("booking.overbookingTitle") || "Ikke nok ledige rom på valgt periode";
    const closeBtn = tx("booking.overbookingClose") || "OK, jeg endrer";
    return new Promise((resolve) => {
      if (typeof HTMLDialogElement === "undefined") {
        window.alert(title + "\n\n" + warningText + "\n\n" + leadMsg);
        resolve(false);
        return;
      }
      const dlg = document.createElement("dialog");
      dlg.className = "overbooking-confirm-dlg";
      dlg.innerHTML = `
        <div class="overbooking-dlg-body">
          <h3 class="overbooking-dlg-title">${escapeHtml(title)}</h3>
          <p class="overbooking-dlg-warn">${escapeHtml(warningText)}</p>
          <p class="overbooking-dlg-lead">${escapeHtml(leadMsg)}</p>
          <div class="overbooking-dlg-actions">
            <button type="button" class="overbooking-dlg-cancel">${escapeHtml(closeBtn)}</button>
          </div>
        </div>
      `;
      document.body.appendChild(dlg);
      const cleanup = () => {
        try { dlg.close(); } catch (_) {}
        dlg.remove();
        resolve(false);
      };
      dlg.querySelector(".overbooking-dlg-cancel").addEventListener("click", cleanup);
      dlg.addEventListener("cancel", (e) => { e.preventDefault(); cleanup(); });
      dlg.showModal();
    });
  }

  // Re-rendre dynamisk innhold ved språkbytte (badge, gjeste-rader, summaries).
  document.addEventListener("i18n:change", () => {
    if (typeof Booking._refreshAvailabilityBadge === "function") {
      Booking._refreshAvailabilityBadge();
    }
    if (typeof Booking._renderGuests === "function") {
      Booking._renderGuests(Booking._getRooms());
    }
  });

  window.Booking = Booking;
})();
