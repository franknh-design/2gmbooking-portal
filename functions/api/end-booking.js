// functions/api/end-booking.js
// v1.0 - Forespørsel om å avslutte / forkorte et opphold (motsatt av
//        extend-booking). PATCHer bookingen med Pending_Confirmation=true
//        og appender "[Avslutning forespurt YYYY-MM-DD: ny utflytting
//        YYYY-MM-DD]" til Notes så admin ser konteksten i Awaiting-panelet.
//        E-post sendes til admin som backup-varsel.
//
// POST /api/end-booking
// Body: {
//   token: "...",
//   bookingRef: "2GM-AB12CD",
//   requestedCheckOut: "2026-05-15"  // YYYY-MM-DD; må være >= i dag
// }
//
// Returnerer: { ok: true } | { ok: false, error: "..." }

import { findToken, getBookingsForCompany, updateBookingFields } from "../_utils/sharepoint.js";
import { sendEmail } from "../_utils/email.js";
import { sendPush } from "../_utils/push.js";
import { checkOutTimeFor } from "../_utils/checkout.js";

const NOTIFY_EMAIL = "frank@2gm.no";

export async function onRequestPost(context) {
  const { request, env } = context;

  try {
    const body = await request.json();
    const { token, bookingId, bookingRef, requestedCheckOut } = body || {};

    if (!token || typeof token !== "string") {
      return jsonResponse({ ok: false, error: "missing_token" }, 400);
    }
    // v3.14.15: bookingId (SharePoint item.id) er primær identifier. bookingRef
    // (Title) beholdes som fallback for bakoverkompat og for bookinger der
    // admin-appen ennå ikke har satt Title.
    const hasId = bookingId && typeof bookingId === "string";
    const hasRef = bookingRef && typeof bookingRef === "string";
    if (!hasId && !hasRef) {
      return jsonResponse({ ok: false, error: "missing_ref" }, 400);
    }
    if (!requestedCheckOut || isNaN(new Date(requestedCheckOut).getTime())) {
      return jsonResponse({ ok: false, error: "invalid_date" }, 400);
    }

    // Må være i dag eller fremtidig. Tidligere datoer gir ingen mening
    // (gjesten kan ikke "ha sjekket ut for to uker siden").
    const todayISO = new Date().toISOString().slice(0, 10);
    const reqISO = String(requestedCheckOut).slice(0, 10);
    if (reqISO < todayISO) {
      return jsonResponse({ ok: false, error: "invalid_date" }, 400);
    }

    const tokenRow = await findToken(env, token);
    if (!tokenRow) {
      return jsonResponse({ ok: false, error: "invalid_token" }, 401);
    }

    const company = tokenRow.fields.Firma || "";
    if (!company) {
      return jsonResponse({ ok: false, error: "not_your_booking" }, 403);
    }

    // v1.x: ID-først, ref-fallback. Tidligere OR-find feilmatchet på Title
    // ved gruppe-bookinger (flere gjester deler samme Ref → 2GM-UGEURM).
    // Se extend-booking.js v1.4 for full kontekst — samme rot-årsak.
    const items = await getBookingsForCompany(env, company);
    let match = null;
    if (hasId) {
      const idStr = String(bookingId).trim();
      match = items.find(it => String(it.id) === idStr) || null;
    }
    if (!match && hasRef) {
      const refStr = bookingRef.trim();
      match = items.find(it => (it.fields?.Title || "").trim() === refStr) || null;
    }
    if (!match) {
      return jsonResponse({ ok: false, error: "booking_not_found" }, 404);
    }

    const f = match.fields || {};
    // v3.14.15: Bruk faktisk Title fra match'en til alle utgående meldinger;
    // hvis Title er tom, bruk gjestens navn + rom som identifier.
    const refForDisplay = (f.Title || "").trim() ||
      [f.Person_Name, f.Property_Name].filter(Boolean).join(" – ") ||
      `id:${match.id}`;

    // v3.19.41: forkorting gjelder umiddelbart — Frank vil ikke godkjenne at en
    // kunde avslutter tidligere, bare få beskjed. Gjelder når ny dato ligger etter
    // innsjekk og før nåværende utsjekk (eller oppholdet er åpent). Alt annet
    // (dato = innsjekk, eller ikke tidligere enn i dag) går som før via godkjenning.
    const curOutISO = f.Check_Out ? String(f.Check_Out).slice(0, 10) : "";
    const ciISO = f.Check_In ? String(f.Check_In).slice(0, 10) : "";
    const isShorten = (!ciISO || reqISO > ciISO) && (!curOutISO || reqISO < curOutISO);
    if (isShorten) {
      const appliedNote = `[Utflytting endret av kunde ${todayISO}: ${curOutISO || "åpen"} → ${reqISO}]`;
      const existing = (f.Notes || "").trim();
      const applied = {
        Check_Out: `${reqISO}T12:00:00Z`,
        Requested_CheckOut: null,
        Notes: existing ? `${existing}\n${appliedNote}` : appliedNote,
      };
      // Opprinnelig dato fanges én gang, som når admin innvilger (Forlenget-merket
      // vises bare når ny dato er SENERE, så dette gir ikke feil merke).
      if (!f.Original_CheckOut && f.Check_Out) applied.Original_CheckOut = f.Check_Out;
      try {
        await updateBookingFields(env, match.id, applied);
      } catch (patchErr) {
        // eslint-disable-next-line no-console
        console.warn("[end-booking] direkte forkorting feilet, prøver uten valgfrie felt:", patchErr?.message || patchErr);
        const { Original_CheckOut, Requested_CheckOut, ...minimal } = applied;
        await updateBookingFields(env, match.id, minimal);
      }
      await sendEndNotice(env, {
        bookingRef: refForDisplay,
        tokenRow,
        booking: f,
        previousCheckOut: curOutISO,
        newCheckOut: reqISO,
      });
      return jsonResponse({ ok: true, applied: true, newCheckOut: reqISO, checkOutTime: checkOutTimeFor(match) });
    }

    // PATCH: marker som Pending_Confirmation, append notat med ønsket dato.
    const noteLine = `[Avslutning forespurt ${todayISO}: ny utflytting ${reqISO}]`;
    const existingNotes = (f.Notes || "").trim();
    const newNotes = existingNotes ? `${existingNotes}\n${noteLine}` : noteLine;
    // v3.19.40: ønsket dato også i Requested_CheckOut (som extend-booking) —
    // admin viser da «Avslutning forespurt» + «Innvilg avslutning» i stedet for
    // bare en notatlinje. Fallback uten feltet hvis PATCH-en avvises.
    const baseFields = { Pending_Confirmation: true, Notes: newNotes };
    try {
      await updateBookingFields(env, match.id, { ...baseFields, Requested_CheckOut: `${reqISO}T00:00:00Z` });
    } catch (patchErr) {
      // eslint-disable-next-line no-console
      console.warn("[end-booking] PATCH med Requested_CheckOut feilet, prøver uten:", patchErr?.message || patchErr);
      try {
        await updateBookingFields(env, match.id, baseFields);
      } catch (retryErr) {
        // eslint-disable-next-line no-console
        console.warn("[end-booking] PATCH failed, falling back to email-only:", retryErr?.message || retryErr);
      }
    }

    const emailResult = await sendEndRequest(env, {
      bookingRef: refForDisplay,
      tokenRow,
      booking: f,
      requestedCheckOut: reqISO,
    });

    return jsonResponse({ ok: true, mode: emailResult.mode || "sent" });

  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("end-booking error:", err);
    return jsonResponse({ ok: false, error: "internal_error" }, 500);
  }
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: corsHeaders() });
}

async function sendEndRequest(env, data) {
  const { bookingRef, tokenRow, booking, requestedCheckOut } = data;

  const customer = tokenRow.fields.Firma || "Ukjent kunde";
  const contact  = tokenRow.fields.Kontaktperson || "(ukjent)";
  const phone    = tokenRow.fields.Telefon || "(ukjent)";
  const email    = tokenRow.fields.Epost || "(ukjent)";

  const guest    = booking.Person_Name || "(ukjent gjest)";
  const property = booking.Property_Name || "(ukjent lokasjon)";
  const checkIn  = booking.Check_In ? booking.Check_In.slice(0, 10) : "(ukjent)";
  const current  = booking.Check_Out ? booking.Check_Out.slice(0, 10) : "open-ended";

  const subject = `[2GM] Forespørsel om avslutning — ${bookingRef} (${customer})`;

  const lines = [
    `Kunden ber om å avslutte / forkorte oppholdet på en aktiv booking.`,
    ``,
    `Referanse:        ${bookingRef}`,
    `Kunde:            ${customer}`,
    `Kontakt:          ${contact}`,
    `Telefon:          ${phone}`,
    `E-post:           ${email}`,
    `Lokasjon:         ${property}`,
    `Gjest:            ${guest}`,
    `Innsjekk:         ${checkIn}`,
    `Nåværende utflytting:  ${current}`,
    `Ønsket ny utflytting:  ${requestedCheckOut}`,
    ``,
    `Avgjør i admin-appen — oppdater Check_Out og bekreft mot kunden.`,
    ``,
    `--`,
    `2GM Booking Portal`,
  ];

  const pushP = sendPush(env, {
    title: "Ønsker avslutning: " + customer,
    message: `${guest} · ${property}\nUtflytting ${current} → ${requestedCheckOut}\n${bookingRef}`,
    tags: ["calendar"],
  });
  const res = await sendEmail(env, {
    to: NOTIFY_EMAIL,
    subject,
    text: lines.join("\n"),
  });
  await pushP;
  return res;
}

// v3.19.41: ren beskjed til Frank når kunden har forkortet selv — ingenting å godkjenne.
async function sendEndNotice(env, data) {
  const { bookingRef, tokenRow, booking, previousCheckOut, newCheckOut } = data;
  const customer = tokenRow.fields.Firma || "Ukjent kunde";
  const contact  = tokenRow.fields.Kontaktperson || "(ukjent)";
  const guest    = booking.Person_Name || "(ukjent gjest)";
  const property = booking.Property_Name || "(ukjent lokasjon)";
  const prev     = previousCheckOut || "åpen";

  const lines = [
    `Kunden har forkortet oppholdet i portalen. Ny utflytting er lagret — ingenting å godkjenne.`,
    ``,
    `Referanse:        ${bookingRef}`,
    `Kunde:            ${customer}`,
    `Kontakt:          ${contact}`,
    `Lokasjon:         ${property}`,
    `Gjest:            ${guest}`,
    `Utflytting:       ${prev} → ${newCheckOut}`,
    ``,
    `--`,
    `2GM Booking Portal`,
  ];
  try {
    const pushP = sendPush(env, {
      title: "Forkortet: " + customer,
      message: `${guest} · ${property}\nUtflytting ${prev} → ${newCheckOut}\n${bookingRef}`,
      tags: ["calendar"],
    });
    await sendEmail(env, {
      to: NOTIFY_EMAIL,
      subject: `[2GM] Opphold forkortet — ${bookingRef} (${customer})`,
      text: lines.join("\n"),
    });
    await pushP;
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn("[end-booking] varsel feilet:", e?.message || e);
  }
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders() },
  });
}

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}
