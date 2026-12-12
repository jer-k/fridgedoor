const zoneChoices = [...new Set(["UTC", ...Intl.supportedValuesOf("timeZone")])];

/** Includes the device zone when the runtime recognizes it as an alias. */
export function calendarTimeZones(deviceTimeZone: string) {
  return zoneChoices.includes(deviceTimeZone) ? zoneChoices : [deviceTimeZone, ...zoneChoices];
}
