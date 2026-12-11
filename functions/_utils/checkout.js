// v3.19.52: utsjekk 11:00 for bookinger opprettet etter omleggingen (Frank 11.12.2026); eldre beholder 12:00.
export const CHECK_OUT_CHANGED_AT = Date.parse("2026-12-11T21:00:00+01:00");
export function checkOutTimeFor(item) {
  const c = (item && (item.createdDateTime || (item.fields && item.fields.Created))) || "";
  const t = Date.parse(c);
  return (!isNaN(t) && t < CHECK_OUT_CHANGED_AT) ? "12:00" : "11:00";
}
