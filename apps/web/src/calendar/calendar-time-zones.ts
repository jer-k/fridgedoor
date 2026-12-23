const zoneChoices = [...new Set(["UTC", ...Intl.supportedValuesOf("timeZone")])];

/** Includes the device zone when the runtime recognizes it as an alias. */
export function calendarTimeZones(deviceTimeZone: string) {
  return zoneChoices.includes(deviceTimeZone) ? zoneChoices : [deviceTimeZone, ...zoneChoices];
}

/** A repeated wall time needs its offset to distinguish the two instants. */
export function repeatedCalendarTime(value: Temporal.ZonedDateTime) {
  const local = value.toPlainDateTime();
  const first = local.toZonedDateTime(value.timeZoneId, { disambiguation: "earlier" });
  const last = local.toZonedDateTime(value.timeZoneId, { disambiguation: "later" });

  return !first.equals(last);
}
